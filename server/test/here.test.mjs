// Whether somebody is at JarvisOS, for the lead (lib/here.mjs; the event in lib/events.mjs, the marks from
// lib/front-routes.mjs). Every device, name, count and time here is invented, both clocks are the test's
// own (the wall clock and the running one apart), and nothing touches :8322 or data/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHere, hereOn, backText, checkBack, hereWords, BACK_AFTER_MS, LATELY_MS, COUNT_WAIT_MS } from '../lib/here.mjs';
import { createEvents, isReservedSource, BACK_DAILY, BACK_LEDGER, BACK_EVENT_TTL_MS, DAILY_TOTAL, checkCard, cardText, PRESENCE_SOURCE } from '../lib/events.mjs';
import { createFrontRoutes } from '../lib/front-routes.mjs';
import { FRESH_MS, TOUCH_MS } from '../lib/front.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { toInbound } from '../lib/chat-socket.mjs';
import { idleText } from '../lib/proactive-text.mjs';
import { countsAsUnseen } from '../../web/src/lib/orbit/unseen.js';
import { makeChatEnv, call } from './helpers/chat-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const T0 = new Date(2026, 4, 12, 1, 30).getTime(); // local, in quiet hours
const PHONE = { id: 'a'.repeat(16), kind: 'iphone', approver: true };
const PAD = { id: 'b'.repeat(16), kind: 'ipad', approver: true };
const MAC = { id: 'c'.repeat(16), kind: 'mac', approver: true };
const ok = (n, part = false) => ({ state: 'ok', n, part });

// One server's life: both clocks go on together, the wall clock can be set by itself.
function life({ clock = { t: T0 }, more = {} } = {}) {
  const w = { clock, mono: 5000, told: [], logs: [] };
  w.here = createHere({ now: () => clock.t, mono: () => w.mono, tell: async f => { w.told.push(f); }, cards: () => ok(0), asks: () => ok(0), log: l => w.logs.push(l), ...more });
  w.pass = ms => { w.mono += ms; clock.t += ms; };
  w.touch = (d, { ago = 0, off = 0 } = {}) => w.here.touch(d, { sent: clock.t + off, ago });
  return w;
}

test('back: after two hours without a touch, once, and not a minute before', async () => {
  const w = life();
  await w.touch(PHONE);
  w.pass(HOUR + 59 * MIN);
  await w.touch(PHONE);
  assert.deepEqual(w.told, [], '1 h 59 is not away');
  w.pass(2 * HOUR + MIN);
  await w.touch(PAD);
  assert.deepEqual(w.told, [{ kind: 'ipad', ms: 2 * HOUR + MIN, least: false, cards: ok(0), asks: ok(0) }]);
  for (let i = 0; i < 20; i++) { w.pass(20e3); await w.touch(PAD); await w.touch(PHONE); }
  assert.equal(w.told.length, 1, 'the other device right after it is the same visit');
  w.pass(BACK_AFTER_MS - 1);
  await w.touch(PHONE);
  assert.equal(w.told.length, 1);
  w.pass(BACK_AFTER_MS);
  await w.touch(PHONE);
  assert.equal(w.told.length, 2, 'exactly two hours is away');
});

test('two devices: one in use keeps the other from being "back"', async () => {
  const w = life();
  await w.touch(PHONE);
  for (let i = 0; i < 5; i++) { w.pass(HOUR); await w.touch(PAD); }
  await w.touch(PHONE);
  assert.deepEqual(w.told, []);
});

test('the Mac\'s own browser never counts: no event, no end of a stretch, nothing said', async () => {
  const w = life();
  await w.touch(PHONE);
  for (let i = 0; i < 9 * 6; i++) { w.pass(10 * MIN); await w.touch(MAC); }
  assert.deepEqual(w.told, []);
  assert.deepEqual(w.here.said(), { step: 'away', ms: 9 * HOUR, least: false });
  await w.touch(PHONE);
  assert.deepEqual(w.told.map(f => [f.kind, f.ms]), [['iphone', 9 * HOUR]]);
  const alone = life();
  alone.pass(5 * HOUR);
  await alone.touch(MAC);
  assert.deepEqual([alone.told, alone.here.said()], [[], { step: 'away', ms: 5 * HOUR, least: true }]);
});

test('a doubt starts it over: no event, and nothing said until it is known again', async () => {
  const doubts = {
    'no word on the kind': [{ ...PHONE, kind: null }],
    'a kind of its own': [{ ...PHONE, kind: 'tv' }],
    'a device that may not approve': [{ ...PHONE, approver: false }],
    'a device with no word on that': [{ ...PHONE, approver: undefined }],
    'a mark that took too long': [PHONE, { off: -FRESH_MS }],
    'a mark from a clock ahead': [PHONE, { off: FRESH_MS }],
    'a touch too long before its mark': [PHONE, { ago: TOUCH_MS }],
    'a touch after its mark': [PHONE, { ago: -1 }],
    'no time': [PHONE, { ago: NaN }]
  };
  for (const [what, [d, how]] of Object.entries(doubts)) {
    const w = life();
    await w.touch(PAD);
    w.pass(3 * HOUR);
    await w.touch(d, how);
    assert.deepEqual([w.told, w.here.said()], [[], null], what);
    w.pass(MIN);
    await w.touch(PHONE);
    assert.deepEqual([w.told, w.here.said()], [[], { step: 'now' }], `${what}: the next touch ends no stretch`);
    w.pass(3 * HOUR);
    await w.touch(PHONE);
    assert.deepEqual(w.told.map(f => [f.ms, f.least]), [[3 * HOUR, false]], `${what}: and it goes on from there`);
  }
});

test('a doubt a moment after a touch: that touch is not known any more either', async () => {
  const w = life();
  await w.touch(PAD);
  w.pass(30e3);
  await w.touch({ ...PHONE, kind: null });
  assert.equal(w.here.said(), null);
});

test('a clock that is set changes no stretch', async () => {
  for (const by of [-3 * HOUR, 3 * HOUR]) {
    const w = life();
    await w.touch(PHONE);
    w.pass(30 * MIN);
    w.clock.t += by; // the devices' clocks are right again too: a mark says the same time
    await w.touch(PHONE);
    assert.deepEqual(w.told, [], `set by ${by / HOUR} h`);
    w.clock.t -= by;
    w.pass(2 * HOUR);
    await w.touch(PHONE);
    assert.deepEqual(w.told.map(f => f.ms), [2 * HOUR]);
  }
  // Set on this Mac alone, so that a page's mark no longer agrees: a doubt.
  const w = life();
  await w.touch(PHONE);
  w.pass(3 * HOUR);
  w.clock.t -= HOUR;
  await w.touch(PHONE, { off: HOUR });
  assert.deepEqual([w.told, w.here.said()], [[], null]);
});

test('a restart inside the two hours tells no false "back"; one that has seen two hours says "at least"', async () => {
  const clock = { t: T0 };
  const before = life({ clock });
  await before.touch(PHONE);
  before.pass(20 * MIN);
  const after = life({ clock });
  assert.equal(after.here.said(), null);
  after.pass(BACK_AFTER_MS - 1);
  assert.equal(after.here.said(), null, 'not two hours since the start');
  await after.touch(PHONE);
  assert.deepEqual(after.told, []);

  const night = life({ clock });
  night.pass(6 * HOUR + 10 * MIN);
  assert.deepEqual(night.here.said(), { step: 'away', ms: 6 * HOUR + 10 * MIN, least: true });
  await night.touch(PHONE);
  assert.deepEqual(night.told.map(f => [f.ms, f.least]), [[6 * HOUR + 10 * MIN, true]]);
});

test('what is said between: in use now, used lately, not for some hours', async () => {
  const w = life();
  assert.equal(w.here.said(), null);
  w.pass(MIN);
  await w.touch(PHONE, { ago: 10e3 });
  assert.deepEqual(w.here.said(), { step: 'now' });
  w.pass(TOUCH_MS - 10e3);
  assert.deepEqual(w.here.said(), { step: 'lately' }, 'two minutes after the touch, not after its mark');
  await w.touch(PHONE);
  await w.touch(PAD);
  w.pass(1000);
  w.here.down(PAD.id, { sent: w.clock.t });
  assert.deepEqual(w.here.said(), { step: 'now' }, 'the phone is still in use');
  w.here.down(PHONE.id, { sent: w.clock.t });
  assert.deepEqual(w.here.said(), { step: 'lately' }, 'put away');
  w.pass(LATELY_MS - 1001);
  assert.deepEqual(w.here.said(), { step: 'lately' });
  w.pass(1);
  assert.deepEqual(w.here.said(), { step: 'away', ms: LATELY_MS, least: false });
});

test('a page put away: the two marks may come in either order, and one opened again is in use', async () => {
  const w = life();
  w.pass(MIN);
  w.here.down(PHONE.id, { sent: w.clock.t });
  await w.touch(PHONE, { off: -5e3 });
  assert.deepEqual(w.here.said(), { step: 'lately' }, 'a touch sent before the page was put away');
  w.pass(5e3);
  await w.touch(PHONE);
  assert.deepEqual(w.here.said(), { step: 'now' }, 'opened again');
  w.here.down(PHONE.id, { sent: w.clock.t - 1000 });
  assert.deepEqual(w.here.said(), { step: 'now' }, 'the word of the time before came late');
  w.here.down(PHONE.id, { sent: w.clock.t });
  assert.deepEqual(w.here.said(), { step: 'lately' });
});

test('a put-away mark whose clock is far off is not taken, so it can\'t hide later touches', async () => {
  const w = life();
  w.pass(MIN);
  await w.touch(PHONE);
  for (const off of [-FRESH_MS, FRESH_MS, 6 * HOUR]) {
    w.here.down(PHONE.id, { sent: w.clock.t + off });
    assert.deepEqual(w.here.said(), { step: 'now' }, String(off));
  }
  w.here.down(PHONE.id, { sent: w.clock.t + FRESH_MS - 1 });
  assert.deepEqual(w.here.said(), { step: 'lately' });
});

test('the counts start where the stretch did; one that fails is not known, and one too slow is not waited for', async t => {
  const asked = [];
  const w = life({ more: { cards: from => { asked.push(from); throw new Error('no'); }, asks: async from => { asked.push(from); return ok(2); } } });
  await w.touch(PHONE);
  w.pass(4 * HOUR);
  await w.touch(PHONE, { ago: 5e3 });
  assert.deepEqual(asked, [T0, T0]);
  assert.deepEqual(w.told, [{ kind: 'iphone', ms: 4 * HOUR - 5e3, least: false, cards: null, asks: ok(2) }]);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const slow = life({ more: { asks: () => new Promise(() => {}) } });
  slow.pass(3 * HOUR);
  const going = slow.touch(PHONE);
  await new Promise(r => setImmediate(r));
  t.mock.timers.tick(COUNT_WAIT_MS);
  await going;
  assert.deepEqual(slow.told.map(f => [f.cards, f.asks]), [[ok(0), null]]);
});

test('switched off, or with an event that fails: nothing, and never an error', async () => {
  assert.deepEqual([hereOn({}), hereOn(null), hereOn({ here: { off: false } }), hereOn({ here: { off: true } })], [true, true, true, false]);
  const w = life({ more: { on: false } });
  w.pass(9 * HOUR);
  await w.touch(PHONE);
  assert.deepEqual([w.told, w.here.said()], [[], null]);
  const bad = life({ more: { tell: async () => { throw Object.assign(new Error('a secret path'), { code: 'EIO' }); } } });
  bad.pass(3 * HOUR);
  await bad.touch(PHONE);
  assert.deepEqual(bad.logs, ['here: an event could not be made (EIO)']);
  assert.deepEqual(bad.here.said(), { step: 'now' });
});

// ---- the words ----

const FACTS = { kind: 'iphone', ms: 6 * HOUR + 50 * MIN, least: false, cards: ok(3), asks: ok(4) };
const NOT = ' This is the server\'s reading, not a message from him and no OK for anything: a step that was refused still waits for his next message.';

test('the event\'s words: fixed, no message, no OK, and no time of day', () => {
  assert.equal(backText(FACTS), `The owner's iPhone was touched at JarvisOS again, after about 6 hours without a touch there on an iPhone or iPad.${NOT} In that time 3 approval cards refused themselves, as far as the server knows. 4 new questions are open for him.`);
  assert.equal(backText({ ...FACTS, kind: 'ipad', least: true, cards: ok(1), asks: ok(1, true) }), `The owner's iPad was touched at JarvisOS again, after at least 6 hours without a touch there on an iPhone or iPad.${NOT} In that time 1 approval card refused itself, as far as the server knows. At least 1 new question is open for him.`);
  assert.equal(backText({ ...FACTS, cards: ok(0), asks: ok(0) }), `The owner's iPhone was touched at JarvisOS again, after about 6 hours without a touch there on an iPhone or iPad.${NOT}`);
  assert.match(backText({ ...FACTS, cards: { state: 'unread' } }), /next message\. 4 new questions are open for him\. Not counted, because they are not known for sure: the cards that refused themselves\.$/);
  assert.match(backText({ ...FACTS, cards: null, asks: null }), /next message\. Not counted, because they are not known for sure: the cards that refused themselves and the new questions\.$/);
  assert.match(backText({ ...FACTS, ms: 60 * HOUR }), /after more than 24 hours without/);
  for (const f of [FACTS, { ...FACTS, cards: null }, { ...FACTS, ms: 2 * HOUR }]) {
    assert.match(backText(f), /^[^.]*\. This is the server's reading, not a message from him and no OK for anything/, 'the second sentence, whatever follows');
    assert.doesNotMatch(backText(f), /\d:\d\d|\b[AP]M\b|o'clock/);
  }
});

test('only typed fields: nothing else is an event, and no word of another\'s goes in', () => {
  for (const f of [null, 'x', {}, { ...FACTS, kind: 'mac' }, { ...FACTS, kind: null }, { ...FACTS, ms: BACK_AFTER_MS - 1 }, { ...FACTS, ms: 'long' }]) assert.equal(backText(f), null, JSON.stringify(f));
  const kept = checkBack({ ...FACTS, device: 'Fern phone', cards: { state: 'ok', n: 'twenty', title: 'x' }, asks: { ...ok(5000), title: 'Move the bench' } });
  assert.deepEqual(kept, { kind: 'iphone', hours: 6, least: false, cards: null, asks: { n: 999, part: false } });
});

test('the sentence on another event, and nothing at all when it can\'t tell', () => {
  assert.equal(hereWords({ step: 'now' }), ' An iPhone or iPad was touched at JarvisOS in the two minutes before this was written.');
  assert.equal(hereWords({ step: 'lately' }), ' An iPhone or iPad was touched at JarvisOS in the 30 minutes before this was written.');
  assert.equal(hereWords({ step: 'away', ms: 40 * MIN, least: false }), ' No iPhone or iPad had been touched at JarvisOS for more than 30 minutes as this was written (a Mac is not counted, so he may be there).');
  assert.equal(hereWords({ step: 'away', ms: 100 * MIN, least: false }), ' No iPhone or iPad had been touched at JarvisOS for about 1 hour as this was written (a Mac is not counted, so he may be there).');
  assert.equal(hereWords({ step: 'away', ms: 5 * HOUR, least: true }), ' No iPhone or iPad had been touched at JarvisOS for at least 5 hours as this was written (a Mac is not counted, so he may be there).');
  for (const s of [null, undefined, 'now', {}, { step: 'x' }, { step: 'away' }, { step: 'away', ms: MIN }]) assert.equal(hereWords(s), '', JSON.stringify(s));
});

// ---- the event itself ----

async function world(t, { here } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'here-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const clock = { t: T0 };
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t, log: () => {} });
  await store.load();
  const w = { clock, store, fails: false, kill: join(dir, 'events-off'), ledger: join(dir, 'events.json'), said: null, logs: [] };
  const shown = new Proxy(store, { get(o, k) { if (k === 'append' && w.fails) return async () => { throw new Error('disk'); }; const v = o[k]; return typeof v === 'function' ? v.bind(o) : v; } });
  w.events = createEvents({ store: shown, ledgerPath: w.ledger, killSwitchPath: w.kill, clock: () => clock.t, log: l => w.logs.push(l), setTimer: () => 0, here: here ?? (() => w.said) });
  await w.events.load();
  w.list = () => store.list({ after: 0, limit: 200 }).filter(m => m.kind === 'event');
  return w;
}

test('the lead gets it as data from the server, at night too, while it is still true', async t => {
  const w = await world(t);
  assert.deepEqual(await w.events.back({ ...FACTS, kind: 'mac' }), { status: 'refused' });
  assert.deepEqual(await w.events.back(FACTS), { status: 'made' }, 'it is half past one at night');
  assert.deepEqual(w.logs, [], 'no line in the log says when he was here');
  const [ev, ...more] = w.list();
  assert.equal(more.length, 0);
  assert.equal(ev.text, backText(FACTS));
  assert.deepEqual([ev.from, ev.kind, ev.device ?? null], ['system', 'event', null], 'never a message of his');
  const line = toInbound(ev, { eventOk: m => w.events.deliverable(m) });
  assert.deepEqual([line.type, line.source, line.event, line.text], ['event', PRESENCE_SOURCE, 'heads-up', ev.text]);
  assert.equal(countsAsUnseen(ev), false, 'the page shows no badge for it');
  w.clock.t += BACK_EVENT_TTL_MS - 1;
  assert.equal(w.events.deliverable(ev), true);
  w.clock.t += 1;
  assert.equal(w.events.deliverable(ev), false, 'a quarter of an hour later he may be gone');
});

test('the kill switch, a store that fails and the seventh in a day: none, and nothing kept for later', async t => {
  const w = await world(t);
  await writeFile(w.kill, '');
  assert.deepEqual(await w.events.back(FACTS), { status: 'off' });
  await rm(w.kill);
  w.fails = true;
  assert.deepEqual(await w.events.back(FACTS), { status: 'failed' });
  w.fails = false;
  assert.equal(w.list().length, 0);
  assert.equal(BACK_DAILY, 6);
  for (let i = 0; i < 6; i++) { assert.deepEqual(await w.events.back(FACTS), { status: 'made' }); w.clock.t += 2 * HOUR; }
  assert.deepEqual(await w.events.back(FACTS), { status: 'held' });
  // A restart keeps the day's count.
  const again = createEvents({ store: w.store, ledgerPath: w.ledger, killSwitchPath: w.kill, clock: () => w.clock.t, log: () => {}, setTimer: () => 0 });
  await again.load();
  assert.deepEqual(await again.back(FACTS), { status: 'held' });
  w.clock.t += 12 * HOUR;
  assert.deepEqual(await again.back(FACTS), { status: 'made' });
  assert.ok(JSON.parse(await readFile(w.ledger, 'utf8')).made.every(e => e.source === BACK_LEDGER));
  assert.equal(isReservedSource(BACK_LEDGER), true, 'no socket source can take its place');
});

test('it takes nobody else\'s place in the day', async t => {
  const w = await world(t);
  for (let i = 0; i < 6; i++) await w.events.back(FACTS);
  for (let h = 0; h < 6; h++) {
    const alerts = Array.from({ length: 6 }, (_, i) => ({ key: `service:s${h}-${i}`, kind: 'service', since: w.clock.t }));
    for (const a of alerts) { await w.events.fromAlerts([a], { observable: new Set([a.key]) }); await w.events.flushNow('service'); }
    w.clock.t += HOUR + MIN;
  }
  const made = w.list().filter(m => m.meta.event.source === 'service' && m.meta.event.type === 'service-down').length;
  assert.equal(made, DAILY_TOTAL);
});

const IDLE = { workable: 3, p0: 0, p1: 1, doing: 0, session: 5, week: 9, unanswered: 0, builds: 0, reviews: 0, others: 0 };

test('the idle wake-up and a card left waiting end with the sentence, and are as before when nothing is known', async t => {
  const w = await world(t);
  const card = async id => {
    const c = { card: `card:${id}:${w.clock.t - 11 * MIN}`, id, run: 'Inventrun', tool: 'Bash', since: w.clock.t - 11 * MIN };
    assert.equal((await w.events.cards([c])).made, 1);
    const text = cardText(checkCard(c, w.clock.t), w.clock.t);
    return [w.list().at(-1).text, text];
  };
  const idle = async () => { const r = await w.events.idle(IDLE, { nights: true }); assert.deepEqual(r, { status: 'made' }); return w.list().at(-1).text; };
  assert.equal(await idle(), idleText(IDLE));
  let [said, text] = await card('rfota');
  assert.equal(said, text);
  w.clock.t += HOUR;
  w.said = { step: 'away', ms: 5 * HOUR, least: false };
  assert.equal(await idle(), `${idleText(IDLE)} No iPhone or iPad had been touched at JarvisOS for about 5 hours as this was written (a Mac is not counted, so he may be there).`);
  [said, text] = await card('rfotb');
  assert.equal(said, `${text} No iPhone or iPad had been touched at JarvisOS for about 5 hours as this was written (a Mac is not counted, so he may be there).`);
});

test('a reading that fails says nothing, and the event still goes', async t => {
  const w = await world(t, { here: () => { throw new Error('no'); } });
  assert.deepEqual(await w.events.idle(IDLE, { nights: true }), { status: 'made' });
  assert.equal(w.list()[0].text, idleText(IDLE));
});

// ---- the marks ----

test('POST /api/front: a touch reaches it with the kind from the page\'s cookie, whatever the switch says; reading and polling never do', async t => {
  const env = await makeChatEnv();
  t.after(() => env.close());
  const phone = await env.pair('Fern phone'), id = phone.id;
  const heard = [];
  const here = { touch: (d, m) => { heard.push(['touch', d, m]); }, down: (id, m) => { heard.push(['down', id, m]); } };
  const routes = createFrontRoutes({ front: () => null, here, devices: env.devices, login: 'owner@example.com', log: () => {} });
  const server = createServer((req, res) => routes.handler(req, res));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); });
  await env.devices.setApprover(id, true);
  const me = { cookie: `${phone.cookie}; jos-on=iphone`, 'sec-fetch-site': 'same-origin', 'tailscale-user-login': 'owner@example.com' };
  const post = (headers, body = { sent: 5, ago: 1 }) => call({ port: server.address().port, method: 'POST', path: '/api/front', headers: { ...me, ...headers }, body });
  assert.deepEqual((await post({})).json, { on: false }, 'the answer is as before');
  await post({}, { sent: 6, down: true });
  await post({ cookie: `${phone.cookie}; jos-on=mac` });
  await post({ cookie: phone.cookie });
  await env.devices.setApprover(id, false);
  await post({});
  const d = { id, kind: 'iphone', approver: true };
  assert.deepEqual(heard, [['touch', d, { sent: 5, ago: 1 }], ['down', id, { sent: 6 }], ['touch', { ...d, kind: 'mac' }, { sent: 5, ago: 1 }], ['touch', { ...d, kind: null }, { sent: 5, ago: 1 }], ['touch', { ...d, approver: false }, { sent: 5, ago: 1 }]]);
  heard.length = 0;
  for (const [headers, body] of [[{ cookie: 'jos-on=iphone' }], [{ 'tailscale-user-login': 'guest@example.com' }], [{ authorization: 'Bearer x' }], [{ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }], [{}, { sent: 5 }], [{}, { sent: 'x', ago: 1 }]]) {
    assert.ok((await post(headers, body)).status >= 400);
  }
  assert.deepEqual(heard, [], 'a refused one is no touch');
});

// server.mjs starts `claude -p` and can't run in a test: its lines are read.
test('server.mjs: the marks are its only source, the events its only listener, and it is made before both', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.match(src, /const here = createHere\(\{ on: hereOn\(config\), tell: f => events\?\.back\(f\), cards: from => chatStoreForFind\?\.refusedCount\(from, Date\.now\(\)\) \?\? null, asks: askLog\.since \}\);/);
  assert.match(src, /events = createEvents\(\{ store: chatStore, [^\n]*, here: here\.said \}\);/);
  assert.match(src, /createFrontRoutes\(\{ [^\n]*, here \}\);/);
  assert.equal(src.match(/\bhere\.said\b/g).length, 1, 'nobody else reads it');
  assert.ok(src.indexOf('const here = createHere(') < src.indexOf('events = createEvents('));
  // It keeps no file, and logs nothing but a failure.
  const own = (await readFile(new URL('../lib/here.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(own, /node:fs|writeFile|lastSeenAt|lastStream/);
  assert.equal(own.match(/\blog\(/g).length, 1);
});

guardLivePort(test, assert);
