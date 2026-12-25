// Taps that aren't taken (lib/taps-refused.mjs, lib/taps-refused-text.mjs, `tapsRefused` in events.mjs, `taps` in
// proactive-routes.mjs; docs/readme/taps-that-arent-taken.md). Cards, devices, counts and times are invented, the
// files are in a temp folder, and nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { join } from 'node:path';
import { createTapsRefused, KEPT_MAX, SHOW_MS, TAPS_REFUSED_ON, TELL_EVERY_MS, WINDOW_MS } from '../lib/taps-refused.mjs';
import { CARD_REASONS, FACE_REASONS, isReason, REASONS, RUN_OF, storeWhy, tapsText } from '../lib/taps-refused-text.mjs';
import { createEvents, DAILY_TOTAL, isReservedSource, TAPS_DAILY, TAPS_LEDGER } from '../lib/events.mjs';
import { createApprovals, shownHash, REFUSALS_FOR_LOCKOUT, VERDICTS_PER_HOUR, VERDICTS_PER_MINUTE } from '../lib/approvals.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createChatRoutes, VERDICT_BODY_MAX } from '../lib/chat-routes.mjs';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createProactiveRoutes, PROACTIVE_PATH } from '../lib/proactive-routes.mjs';
import { createStepUp, CHALLENGE_TTL_MS } from '../lib/stepup.mjs';
import { KIND_COOKIE } from '../lib/proven.mjs';
import { toInbound } from '../lib/chat-socket.mjs';
import * as page from '../../web/src/lib/orbit/taps-refused.js';
import { authenticator, direct, enrol, HOST, ORIGIN, PAGE } from './helpers/passkey.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const T0 = new Date(2031, 2, 5, 11, 2).getTime(); // 5 March 2031, 11:02, local
const SECRET = 'open-the-shed --now';
const WRONG = '0'.repeat(64);
const PHONE = { id: 'dev_fern', approver: true }, PAD = { id: 'dev_moss', approver: true };

// The counts with a clock of their own, and a `tell` that makes one event an hour for a reason.
function counts({ enabled = true, tell = null } = {}) {
  const w = { t: T0, told: [], logs: [] };
  w.taps = createTapsRefused({ now: () => w.t, enabled, log: l => w.logs.push(l), tell: tell ?? (async r => { w.told.push(r); return { status: 'made' }; }) });
  w.taps.from(PHONE.id, 'iphone');
  w.taps.from(PAD.id, 'ipad');
  w.tap = async (n, device, why, every = MIN) => { for (let i = 0; i < n; i++) { if (i > 0) w.t += every; await w.taps.refused(device, why); } };
  return w;
}

// ---- when it is told ----

test('four refusals tell nobody; the fifth of one reason in ten minutes does, with the count and both times', async () => {
  const w = counts();
  await w.tap(4, PHONE, 'minute');
  assert.deepEqual([w.told, w.taps.view()], [[], null]);
  w.t += MIN;
  await w.tap(1, PHONE, 'minute');
  assert.deepEqual(w.told, [{ kind: 'iphone', why: 'minute', n: 5, first: T0, last: T0 + 4 * MIN }]);
  assert.deepEqual(w.taps.view(), [{ kind: 'iphone', why: 'minute', n: 5, first: T0, last: T0 + 4 * MIN, told: T0 + 4 * MIN, heard: null }]);
  assert.deepEqual([RUN_OF, WINDOW_MS, TELL_EVERY_MS], [5, 10 * MIN, HOUR]);
});

test('five spread over ten minutes or more are none; inside it by a millisecond they are', async () => {
  const w = counts();
  await w.tap(5, PHONE, 'changed', 2.5 * MIN);
  assert.deepEqual([w.told, w.taps.view()], [[], null]);
  await w.tap(20, PHONE, 'changed', 0);
  assert.equal(w.told.length, 1);
  assert.equal(w.told[0].first, T0, 'the run is counted from its first');
  const near = counts();
  await near.tap(4, PHONE, 'changed', 2.5 * MIN);
  near.t = T0 + WINDOW_MS - 1;
  await near.tap(1, PHONE, 'changed');
  assert.equal(near.told.length, 1);
});

test('two reasons mixed are counted apart, and so are two devices', async () => {
  const w = counts();
  for (let i = 0; i < 4; i++) { await w.tap(1, PHONE, 'over'); await w.tap(1, PHONE, 'gone'); await w.tap(1, PAD, 'over'); w.t += 1000; }
  assert.deepEqual(w.told, []);
  await w.tap(1, PAD, 'over');
  assert.deepEqual(w.told.map(r => [r.kind, r.why, r.n]), [['ipad', 'over', 5]]);
  await w.tap(1, PHONE, 'gone');
  assert.deepEqual(w.told.map(r => [r.kind, r.why, r.n]), [['ipad', 'over', 5], ['iphone', 'gone', 5]]);
  assert.deepEqual(w.taps.view().map(r => `${r.kind} ${r.why}`), ['iphone gone', 'ipad over']);
});

test('a device that may not approve is never counted, nor a reason that is none', async () => {
  const w = counts();
  for (const device of [{ id: 'dev_reed', approver: false }, { id: 'dev_reed' }, { id: 'dev_reed', approver: 'true' }]) await w.tap(9, device, 'minute', 0);
  for (const why of [SECRET, '', 'toString', '__proto__', undefined, null, 7, {}]) await w.tap(6, PHONE, why, 0);
  assert.deepEqual([w.told, w.taps.view(), w.logs], [[], null, []]);
});

test('a run goes on until ten minutes pass without another, and is told again only an hour after the last time', async () => {
  const w = counts();
  await w.tap(5, PHONE, 'lockout', 0);
  for (let i = 0; i < 14; i++) { w.t += 4 * MIN; await w.tap(1, PHONE, 'lockout'); }
  assert.equal(w.told.length, 1);
  assert.deepEqual([w.taps.view()[0].n, w.taps.view()[0].last], [19, T0 + 56 * MIN], 'the line counts on');
  // The hour is up, but only three are inside ten minutes: the event comes with two more.
  w.t += 4 * MIN; await w.tap(1, PHONE, 'lockout');
  assert.equal(w.told.length, 1);
  await w.tap(4, PHONE, 'lockout', 0);
  assert.deepEqual(w.told.map(r => r.n), [5, 22], 'the second hour');
  // Ten minutes of nothing end it: the next one starts at one, and the line keeps the last run.
  w.t += WINDOW_MS;
  await w.tap(1, PHONE, 'lockout');
  assert.equal(w.taps.view()[0].n, 24);
  await w.tap(4, PHONE, 'lockout', 0);
  assert.deepEqual([w.taps.view().length, w.taps.view()[0].n], [1, 5]);
});

test('Heads up has a run for a day after its last refusal, the newest first', async () => {
  const w = counts();
  await w.tap(5, PHONE, 'place', 0);
  w.t += MIN;
  await w.tap(5, PAD, 'form', 0);
  assert.deepEqual(w.taps.view().map(r => r.why), ['form', 'place']);
  w.t = T0 + SHOW_MS;
  assert.deepEqual(w.taps.view().map(r => r.why), ['form']);
  w.t += MIN;
  assert.equal(w.taps.view(), null);
});

test('an event that could not be made: nothing is thrown or tried by itself, and the next refusal offers it again', async () => {
  let answer = () => { throw new Error(SECRET); };
  const w = counts({ tell: async () => answer() });
  await w.tap(5, PHONE, 'gone', 0);
  assert.deepEqual(w.logs, ['taps refused: an event could not be made (Error)']);
  assert.equal(w.taps.view()[0].told, null);
  for (const status of ['off', 'failed', 'held', undefined]) { answer = () => ({ status }); await w.tap(1, PHONE, 'gone'); assert.deepEqual([w.taps.view()[0].told, w.taps.view()[0].heard], [null, null], String(status)); }
  answer = () => ({ status: 'held', at: T0 - MIN });
  await w.tap(1, PHONE, 'gone');
  assert.equal(w.taps.view()[0].heard, T0 - MIN);
  answer = () => ({ status: 'made' });
  await w.tap(1, PHONE, 'gone');
  assert.deepEqual([w.taps.view()[0].told, w.taps.view()[0].heard], [T0, null]);
});

test('while one event is being made no second one is asked for, and a clock put back harms nothing', async () => {
  let go; let asked = 0;
  const w = counts({ tell: () => { asked++; return new Promise(ok => { go = () => ok({ status: 'made' }); }); } });
  const all = Array.from({ length: 40 }, () => w.taps.refused(PHONE, 'minute'));
  await new Promise(ok => setImmediate(ok));
  assert.equal(asked, 1);
  go();
  await Promise.all(all);
  assert.equal(w.taps.view()[0].n, 40);
  const back = counts();
  await back.tap(3, PHONE, 'minute', 0);
  back.t -= MIN;
  await back.tap(2, PHONE, 'minute', 0);
  assert.deepEqual([back.told.length, back.told[0].first <= back.told[0].last], [1, true]);
  assert.notEqual(tapsText(back.told[0]), null);
});

test('what is kept has a bound, and a device that never said what it is is "a device"', async () => {
  const w = counts();
  for (const kind of [null, undefined, SECRET, 'toString', 'watch']) w.taps.from('dev_new', kind);
  await w.tap(5, { id: 'dev_new', approver: true }, 'minute', 0);
  assert.equal(w.told[0].kind, 'other');
  w.taps.from('dev_new', 'mac');
  await w.tap(1, { id: 'dev_new', approver: true }, 'minute');
  assert.equal(w.taps.view()[0].kind, 'mac');
  for (let i = 0; i < KEPT_MAX + 3; i++) await w.tap(5, { id: `dev_${i}`, approver: true }, 'minute', 0);
  assert.equal(w.taps.view().length, KEPT_MAX);
});

test('the one switch: off, nothing is counted, told or shown', async () => {
  const w = counts({ enabled: false });
  await w.tap(9, PHONE, 'minute', 0);
  assert.deepEqual([w.told, w.taps.view(), w.taps.on], [[], null, false]);
  assert.equal(TAPS_REFUSED_ON, true);
});

// ---- the words ----

const RUN = Object.freeze({ kind: 'iphone', why: 'minute', n: 7, first: T0, last: T0 + 6 * MIN });

test('the event\'s words: fixed, what it is not second, and no field can bring a word in', () => {
  assert.equal(tapsText(RUN), 'Taps refused: the server refused 7 answers to approval cards from the owner\'s iPhone on Mar 5 between 11:02 and 11:08, each for one reason: too many answers in a minute.'
    + ' This is the server\'s own count, not a message from him and no OK for anything: each refusal stands, and no tap is sent again.'
    + ' More may have been refused since; the server\'s log may say more.');
  assert.match(tapsText({ ...RUN, why: 'face-late', kind: 'ipad', last: T0 }), /^Taps refused: the server refused 7 Face ID steps from the owner's iPad on Mar 5 at 11:02, each for one reason: the Face ID check had run out\. /);
  assert.match(tapsText({ ...RUN, kind: 'other', last: T0 + 24 * HOUR }), /from the owner's device between Mar 5 at 11:02 and Mar 6 at 11:02, each/);
  const values = [SECRET, '', 'toString', '__proto__', null, undefined, {}, [], ['iphone'], true, NaN, Infinity, 1.5, -1, '7'];
  for (const field of Object.keys(RUN)) for (const v of values) if (!(['first', 'last'].includes(field) && Number.isFinite(v))) assert.equal(tapsText({ ...RUN, [field]: v }), null, `${field}: ${String(v)}`);
  assert.equal(tapsText({ ...RUN, n: 4 }), null);
  assert.equal(tapsText({ ...RUN, first: RUN.last + 1 }), null);
  for (const v of [null, undefined, SECRET, 7]) assert.equal(tapsText(v), null);
  assert.doesNotMatch(tapsText({ ...RUN, command: SECRET, card: SECRET, device: SECRET, name: SECRET }), /shed/);
  assert.doesNotMatch(Object.values(REASONS).join(' '), /\d|jeff/i, 'no reason has a figure or a name');
});

test('the page has the same reasons in the same words, and reads what the server sends', async () => {
  assert.deepEqual([page.CARD_REASONS, page.FACE_REASONS], [CARD_REASONS, FACE_REASONS]);
  const w = counts();
  await w.tap(5, PHONE, 'minute');
  assert.match(page.tapsRow(w.taps.view(), w.t).line, /^were refused between 11:02 and 11:06 AM: too many answers in a minute$/);
});

// ---- the events ----

async function eventWorld(t) {
  const dir = await mkdtemp(join(tmpdir(), 'taps-refused-'));
  const w = { dir, t: T0, kill: join(dir, 'events-off'), logs: [], fails: false, held: null };
  // An event is made after its tap was answered, by itself, and waits for the disk behind the ones before
  // it. So this waits for each of them, however long that is, and the folder goes only after them.
  const offered = [];
  w.settle = () => Promise.all(offered);
  t.after(async () => { await w.settle(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  w.store = createChatStore({ dir: join(dir, 'chat'), now: () => w.t });
  await w.store.load();
  const shown = new Proxy(w.store, { get(o, k) { if (k === 'append' && w.fails) return async () => { throw new Error(SECRET); }; if (k === 'append' && w.held) return async m => { await w.held; return o.append(m); }; const v = o[k]; return typeof v === 'function' ? v.bind(o) : v; } });
  w.start = async () => {
    w.events = createEvents({ store: shown, ledgerPath: join(dir, 'events.json'), killSwitchPath: w.kill, clock: () => w.t, log: l => w.logs.push(l), setTimer: () => 0 });
    await w.events.load();
    const taps = createTapsRefused({ tell: r => w.events.tapsRefused(r), now: () => w.t, log: l => w.logs.push(l) });
    w.taps = { ...taps, refused: (...a) => { const p = taps.refused(...a); offered.push(p); return p; } };
  };
  await w.start();
  w.messages = () => w.store.list({ after: 0, limit: 200 }).filter(m => m.kind === 'event');
  w.made = async () => JSON.parse(await readFile(join(dir, 'events.json'), 'utf8')).made.map(e => e.source);
  return w;
}

test('one event an hour for a reason, whichever device it was; another reason has its own', async t => {
  const w = await eventWorld(t);
  assert.deepEqual(await w.events.tapsRefused(RUN), { status: 'made' });
  const m = w.messages()[0];
  assert.deepEqual([m.from, m.text, m.meta.event.source, m.meta.event.type], ['system', tapsText(RUN), 'device', 'heads-up']);
  assert.equal(toInbound(m, { eventOk: x => w.events.deliverable(x) })?.text, tapsText(RUN), 'the channel takes it');
  w.t += MIN;
  assert.deepEqual(await w.events.tapsRefused({ ...RUN, kind: 'ipad' }), { status: 'held', at: T0 });
  assert.deepEqual(await w.events.tapsRefused({ ...RUN, why: 'over' }), { status: 'made' });
  w.t = T0 + HOUR - 1;
  assert.deepEqual(await w.events.tapsRefused(RUN), { status: 'held', at: T0 });
  w.t += 1;
  assert.deepEqual(await w.events.tapsRefused(RUN), { status: 'made' });
  assert.deepEqual(await w.made(), ['proactive-taps-minute', 'proactive-taps-over', 'proactive-taps-minute']);
  assert.ok(isReservedSource(`${TAPS_LEDGER}minute`), 'no socket can post under it');
  assert.deepEqual(w.logs, ['minute', 'over', 'minute'].map(why => `events: one made for the lead: taps refused (${why})`));
});

test('at most twelve in a day, and none counts toward anybody else\'s day', async t => {
  const w = await eventWorld(t);
  const whys = Object.keys(REASONS);
  for (const why of whys.slice(0, TAPS_DAILY)) assert.equal((await w.events.tapsRefused({ ...RUN, why })).status, 'made', why);
  w.t += 2 * HOUR;
  for (const why of [whys[TAPS_DAILY], whys[0]]) assert.deepEqual(await w.events.tapsRefused({ ...RUN, why }), { status: 'held' });
  const others = createEvents({ store: w.store, ledgerPath: join(w.dir, 'events.json'), killSwitchPath: w.kill, clock: () => w.t, log: () => {}, setTimer: () => 0, sources: new Map(Array.from({ length: DAILY_TOTAL }, (_, i) => [`shed-${i}`, {}])) });
  await others.load();
  let made = 0;
  for (let i = 0; i < DAILY_TOTAL; i++) if ((await others.post({ source: `shed-${i}`, count: 1 })).status === 'made') made++;
  assert.equal(made, DAILY_TOTAL, 'the others have their whole day');
  w.t = T0 + 24 * HOUR;
  assert.equal((await w.events.tapsRefused(RUN)).status, 'made');
});

test('the kill switch, a store that fails and a run that is none make no event and count nothing', async t => {
  const w = await eventWorld(t);
  await writeFile(w.kill, '');
  assert.deepEqual(await w.events.tapsRefused(RUN), { status: 'off' });
  await rm(w.kill);
  w.fails = true;
  assert.deepEqual(await w.events.tapsRefused(RUN), { status: 'failed' });
  assert.deepEqual(w.logs, ['events: an event about refused taps failed (Error)']);
  w.fails = false;
  assert.deepEqual(await w.events.tapsRefused({ ...RUN, why: SECRET }), { status: 'refused' });
  assert.deepEqual(w.messages(), []);
  assert.deepEqual(await w.events.tapsRefused(RUN), { status: 'made' });
});

test('a restart between: the count starts afresh, and the hour of a reason that was told holds', async t => {
  const w = await eventWorld(t);
  const tap = async n => { for (let i = 0; i < n; i++) { await w.taps.refused(PHONE, 'over'); w.t += 1000; } };
  await tap(4);
  await w.start();
  await tap(4);
  assert.deepEqual([w.messages().length, w.taps.view()], [0, null], 'four before and four after are no run');
  await tap(1);
  assert.equal(w.messages().length, 1);
  await w.start();
  assert.equal(w.taps.view(), null);
  await tap(6);
  assert.equal(w.messages().length, 1, 'told within the hour, by the server before');
  assert.equal(w.taps.view()[0].heard, T0 + 8000, 'and the line knows when');
  assert.deepEqual((await readdir(w.dir)).sort(), ['chat', 'events.json'], 'no file of its own');
});

// ---- where a tap is refused ----

// The real routes, gate, store, devices and Face ID over a temp folder, with no socket in between.
async function routes(t, { gate = {}, taps: given } = {}) {
  const w = await eventWorld(t);
  const now = () => w.t;
  w.alerts = [];
  const onEvent = e => { w.alerts.push(e); };
  w.devices = createDeviceStore({ path: join(w.dir, 'devices.json'), now, onEvent });
  await w.devices.load();
  w.gate = createApprovals({ mode: 'on', rules: 'parity', killPath: join(w.dir, 'off'), now, onEvent, home: '/home/owner', cards: w.store, ...gate });
  w.gate.noteChannelRelay('allow');
  if (given !== undefined) w.taps = given;
  w.router = createChatRoutes({ store: w.store, devices: w.devices, socket: { status: () => ({}), handler: () => {} }, config: { allowedHosts: [HOST] }, now, onEvent, log: () => {}, approvals: w.gate, taps: w.taps });
  w.pair = async (name, approver, kind) => {
    const s = await w.devices.start(name);
    await w.devices.approve(s.code, { by: 'test' });
    const r = await w.devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`);
    const id = w.devices.list().find(d => d.name === name).id;
    if (approver) await w.devices.setApprover(id, true);
    return { id, name, cookie: `${COOKIE_NAME}=${r.token}${kind ? `; ${KIND_COOKIE}=${kind}` : ''}` };
  };
  w.phone = await w.pair('Fern phone', true, 'iphone');
  let next = 0;
  w.card = async (id = `card${String.fromCharCode(97 + Math.floor(next / 25), 97 + (next++ % 25)).replace('l', 'z')}`) => {
    const p = await w.store.openPermission({ requestId: id, tool: 'Read', description: SECRET, inputPreview: `{"file_path":"/tmp/${SECRET}"}`, relayedAt: now() }, { assess: x => w.gate.assess(x) });
    return { id, shown: shownHash(p.tool, p.description, p.inputPreview) };
  };
  w.tap = (card, { device = w.phone, behavior = 'allow', shown = card.shown, headers = PAGE, body = { behavior, shown } } = {}) => direct(w.router.handler, { path: `/api/chat/permission/${card.id}`, headers: { ...headers, cookie: device.cookie }, body });
  return w;
}
const reasons = w => w.taps.view()?.map(r => `${r.n} ${r.kind} ${r.why}`) ?? null;

test('each thing a card\'s answer is refused for is counted under its own reason, and told without a word of the card', async t => {
  const cases = {
    place: [403, () => ({ headers: { ...PAGE, origin: `http://${HOST}` } })],
    form: [400, () => ({ behavior: 'maybe' })],
    changed: [409, () => ({ shown: WRONG })],
    gone: [404, () => ({}), async () => ({ id: 'zzzzz', shown: WRONG })],
    over: [409, () => ({}), async w => { const c = await w.card(); assert.equal((await w.tap(c)).status, 200); return c; }],
    denyonly: [403, () => ({}), async w => { const c = await w.card(); w.gate.noteChannelRelay('deny'); return c; }]
  };
  for (const [why, [status, opts, cardOf]] of Object.entries(cases)) {
    const w = await routes(t);
    const card = cardOf ? await cardOf(w) : await w.card();
    for (let i = 0; i < 4; i++) { const r = await w.tap(card, opts()); assert.equal(r.status, status, `${why}: ${JSON.stringify(r.json)}`); }
    assert.equal(reasons(w), null, why);
    await w.tap(card, opts());
    assert.deepEqual(reasons(w), [`5 iphone ${why}`]);
    await w.settle();
    const [event, ...others] = w.messages();
    assert.deepEqual([others.length, event.text.includes(REASONS[why])], [0, true], why);
    assert.doesNotMatch(`${event.text} ${JSON.stringify(w.taps.view())}`, /shed|zzzzz|card[a-z]{2}|Fern|dev_|Read/, 'no command, no card, no name');
  }
});

test('a card that config keeps Deny only, one that changed under the tap, and bodies that can\'t be read', async t => {
  const w = await routes(t, { gate: { patterns: ['shed'] } });
  const card = await w.card();
  for (let i = 0; i < 5; i++) assert.equal((await w.tap(card)).status, 403);
  assert.deepEqual(reasons(w), ['5 iphone terminal']);
  const c = await routes(t);
  const moved = await c.card();
  const real = c.store.answerPermission;
  const routed = createChatRoutes({ store: new Proxy(c.store, { get: (o, k) => (k === 'answerPermission' ? async () => ({ ok: false, status: 409, error: 'the request changed; reload', changed: true, request: c.store.openPermissions()[0] }) : typeof o[k] === 'function' ? o[k].bind(o) : o[k]) }), devices: c.devices, socket: { status: () => ({}), handler: () => {} }, config: { allowedHosts: [HOST] }, now: () => c.t, log: () => {}, approvals: c.gate, taps: c.taps });
  assert.equal(typeof real, 'function');
  for (let i = 0; i < 5; i++) { const r = await direct(routed.handler, { path: `/api/chat/permission/${moved.id}`, headers: { ...PAGE, cookie: c.phone.cookie }, body: { behavior: 'allow', shown: moved.shown } }); assert.deepEqual([r.status, r.json.changed], [409, true]); }
  assert.deepEqual(reasons(c), ['5 iphone changed']);
  assert.equal(c.alerts.filter(e => e.kind === 'approvals-lockout').length, 0);
  // Inside the pace such a body counts toward no lock-out, as before; it is counted here all the same.
  const b = await routes(t);
  for (let i = 0; i < 12; i++) assert.equal((await b.tap(await b.card(), { body: { pad: 'x'.repeat(VERDICT_BODY_MAX) } })).status, 413);
  assert.deepEqual(reasons(b), ['12 iphone form']);
  assert.equal(b.alerts.filter(e => e.kind === 'approvals-lockout').length, 0);
  // Past the pace too, and once for each tap.
  for (let i = 0; i < VERDICTS_PER_MINUTE - 12; i++) assert.equal((await b.tap(await b.card())).status, 200);
  assert.equal((await b.tap(await b.card(), { body: { pad: 'x'.repeat(VERDICT_BODY_MAX) } })).status, 413);
  assert.deepEqual(reasons(b), ['13 iphone form']);
});

test('a refusal of the store that says nothing is still a refusal: its own status, a reason, and counted toward the lock-out', async t => {
  assert.deepEqual([{ status: 409 }, { status: 409, error: null }, { status: 409, error: 7 }, {}, null, undefined].map(storeWhy), ['over', 'over', 'over', 'over', 'over', 'over']);
  assert.deepEqual([storeWhy({ status: 404 }), storeWhy({ status: 403 }), storeWhy({ status: 409, error: 'the request changed; reload' })], ['gone', 'terminal', 'changed']);
  const w = await routes(t);
  const card = await w.card();
  const routed = createChatRoutes({ store: new Proxy(w.store, { get: (o, k) => (k === 'answerPermission' ? async () => ({ ok: false, status: 409 }) : typeof o[k] === 'function' ? o[k].bind(o) : o[k]) }), devices: w.devices, socket: { status: () => ({}), handler: () => {} }, config: { allowedHosts: [HOST] }, now: () => w.t, log: () => {}, approvals: w.gate, taps: w.taps });
  const tap = () => direct(routed.handler, { path: `/api/chat/permission/${card.id}`, headers: { ...PAGE, cookie: w.phone.cookie }, body: { behavior: 'allow', shown: card.shown } });
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) assert.equal((await tap()).status, 409, 'the store\'s own status, and no fault of the server');
  assert.deepEqual(reasons(w), [`${REFUSALS_FOR_LOCKOUT} iphone over`]);
  assert.equal((await tap()).json.limit, 'lockout', 'each one counted');
});

test('taps that are only too fast, for the minute and for the hour, and a lock-out: each under its own reason', async t => {
  const w = await routes(t);
  for (let i = 0; i < VERDICTS_PER_MINUTE; i++) assert.equal((await w.tap(await w.card())).status, 200);
  const waits = await w.card();
  for (let i = 0; i < 7; i++) assert.equal((await w.tap(waits)).json.limit, 'minute');
  assert.deepEqual(reasons(w), ['7 iphone minute']);
  w.t += 2 * MIN;
  for (let i = 0; i < VERDICTS_PER_HOUR - VERDICTS_PER_MINUTE; i++) assert.equal((await w.tap(await w.card())).status, 200);
  for (let i = 0; i < 5; i++) assert.equal((await w.tap(waits)).json.limit, 'hour');
  assert.deepEqual(reasons(w), ['5 iphone hour', '7 iphone minute']);
  w.t += 2 * MIN;
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) assert.equal((await w.tap(waits, { shown: WRONG })).status, 409);
  for (let i = 0; i < 6; i++) assert.equal((await w.tap(waits)).json.limit, 'lockout');
  assert.deepEqual(reasons(w).slice(0, 2), ['6 iphone lockout', `${REFUSALS_FOR_LOCKOUT} iphone changed`]);
  await w.settle();
  assert.deepEqual(w.messages().map(m => /reason: ([^.]+)\./.exec(m.text)[1]), [REASONS.minute, REASONS.hour, REASONS.changed, REASONS.lockout]);
});

test('a disk that stands still holds no tap back; every event comes after it, once and in the order of the refusals', async t => {
  const w = await routes(t);
  const card = await w.card();
  let go; w.held = new Promise(ok => { go = ok; });
  try {
    for (let i = 0; i < 5; i++) assert.equal((await w.tap(card, { shown: WRONG })).status, 409);
    for (let i = 0; i < REFUSALS_FOR_LOCKOUT - 5; i++) assert.equal((await w.tap(card, { behavior: 'maybe' })).status, 400);
    for (let i = 0; i < 8; i++) assert.equal((await w.tap(card)).json.limit, 'lockout');
    assert.deepEqual([w.messages(), w.taps.view().map(r => r.told)], [[], [null, null, null]], 'all three wait');
  } finally { go(); }
  await w.settle();
  assert.deepEqual(w.messages().map(m => /refused (\d+) .* reason: ([^.]+)\./.exec(m.text).slice(1)), [['5', REASONS.changed], ['5', REASONS.form], ['5', REASONS.lockout]]);
  assert.deepEqual(w.taps.view().map(r => [r.why, r.n, r.told]), [['lockout', 8, T0], ['form', REFUSALS_FOR_LOCKOUT - 5, T0], ['changed', 5, T0]]);
});

test('no hash of what the card showed, and taps already on their way when the lock-out came', async t => {
  const w = await routes(t);
  const card = await w.card();
  for (let i = 0; i < 5; i++) assert.equal((await w.tap(card, { shown: null })).status, 400);
  assert.deepEqual(reasons(w), ['5 iphone form']);
  let go; const gate = new Promise(ok => { go = ok; });
  const parked = Array.from({ length: 5 }, () => new Promise((ok, no) => {
    async function* body() { await gate; yield Buffer.from(JSON.stringify({ behavior: 'allow', shown: card.shown })); }
    const req = Object.assign(Readable.from(body()), { method: 'POST', url: `/api/chat/permission/${card.id}`, headers: { ...PAGE, 'content-type': 'application/json', cookie: w.phone.cookie } });
    const res = { headersSent: false, writeHead(code) { this.status = code; this.headersSent = true; return this; }, end(text) { ok([this.status, JSON.parse(text).limit]); } };
    Promise.resolve(w.router.handler(req, res)).catch(no);
  }));
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT - 5; i++) assert.equal((await w.tap(card, { shown: WRONG })).status, 409);
  go();
  assert.deepEqual(await Promise.all(parked), Array(5).fill([429, 'lockout']));
  assert.deepEqual(reasons(w).sort(), ['5 iphone changed', '5 iphone form', '5 iphone lockout']);
});

test('a guest\'s taps and a caller\'s with no device are not counted; a tap that is taken is none', async t => {
  const w = await routes(t);
  const guest = await w.pair('Reed tablet', false, 'ipad');
  for (let i = 0; i < 6; i++) assert.equal((await w.tap(await w.card(), { device: guest })).status, 403);
  for (let i = 0; i < 6; i++) assert.equal((await w.tap(await w.card(), { device: { cookie: '' } })).status, 401);
  for (let i = 0; i < 9; i++) assert.equal((await w.tap(await w.card(), { behavior: i % 2 ? 'allow' : 'deny' })).status, 200);
  await w.settle();
  assert.deepEqual([reasons(w), w.messages()], [null, []]);
});

test('it changes no answer and no limit: the same taps with it, without it, and with one that throws', async t => {
  const run = async more => {
    const w = await routes(t, more);
    const out = [];
    const card = await w.card();
    for (let i = 0; i < 12; i++) out.push(await w.tap(card, { shown: WRONG }));
    w.t += 11 * MIN;
    for (let i = 0; i < 23; i++) out.push(await w.tap(await w.card()));
    return [out.map(r => [r.status, r.json.error, r.json.limit, r.headers['Retry-After']]), w.alerts.map(e => e.kind).filter(k => k.startsWith('approvals'))];
  };
  const as = await run({});
  assert.deepEqual(as[1], ['approvals-lockout', 'approvals-burst']);
  assert.deepEqual(await run({ taps: null }), as);
  assert.deepEqual(await run({ taps: createTapsRefused({ tell: () => { throw new Error('no'); }, now: () => { throw new Error('no'); }, log: () => {} }) }), as);
  assert.deepEqual(await run({ taps: createTapsRefused({ tell: () => new Promise(() => {}) }) }), as, 'nor is an answer held back for it');
});

test('a Face ID step that is refused is told with its reason, and its answer goes on as it was', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'taps-face-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  let at = T0, shut = null; const heard = [];
  const list = [{ id: PHONE.id, name: 'Fern phone', approver: true }, { id: PAD.id, name: 'Moss tablet', approver: true }];
  const make = onRefused => createStepUp({ path: join(dir, 'passkeys.json'), now: () => at, closed: () => shut, ...(onRefused ? { onRefused } : {}) });
  const s = make((id, why) => heard.push([id, why]));
  await s.load();
  const auth = await enrol(s, { list: () => list }, list[0], authenticator());
  const opened = (purpose = 'a') => s.challenge(PHONE.id, purpose, ORIGIN).publicKey.challenge;
  assert.deepEqual(await s.verifyAssertion(PHONE.id, 'a', auth.get({ challenge: opened() }), ORIGIN), { ok: true });
  assert.deepEqual(heard, [], 'one that goes through is none');
  const late = opened(); at += CHALLENGE_TTL_MS + 1;
  assert.deepEqual(await s.verifyAssertion(PHONE.id, 'a', auth.get({ challenge: late }), ORIGIN), { ok: false, status: 403, error: 'the Face ID check expired; try again' });
  assert.equal((await s.verifyAssertion(PHONE.id, 'b', auth.get({ challenge: opened() }), ORIGIN)).error, 'the Face ID check was for something else');
  assert.equal((await s.verifyAssertion(PHONE.id, 'a', null, ORIGIN)).status, 400);
  assert.deepEqual(s.challenge(PAD.id, 'a', ORIGIN), { ok: false, status: 403, error: 'set up Face ID on this device first' });
  assert.deepEqual(s.challenge(PHONE.id, 'a', 'https://other.example.test'), { ok: false, status: 403, error: 'this page is not where Face ID was set up' });
  shut = 'closed for now';
  assert.deepEqual(s.challenge(PAD.id, 'a', ORIGIN), { ok: false, status: 503, closed: true, error: 'closed for now' });
  assert.deepEqual(heard, [[PHONE.id, 'face-late'], [PHONE.id, 'face-wrong'], [PHONE.id, 'face-wrong'], [PAD.id, 'face-none'], [PHONE.id, 'face-place'], [PAD.id, 'face-shut']]);
  assert.ok(heard.every(([, why]) => isReason(why)));
  shut = null;
  // One gone while its Face ID was up.
  const mid = opened();
  const answer = auth.get({ challenge: mid });
  const throws = make(() => { throw new Error('no'); });
  await throws.load({ isApprover: () => true });
  assert.equal(throws.challenge(PAD.id, 'a', ORIGIN).status, 403, 'one that throws changes no answer');
  assert.equal((await throws.verifyAssertion(PHONE.id, 'a', answer, ORIGIN)).status, 403);
});

test('Heads up: the runs come with its answer, only while there are any', async t => {
  const w = await routes(t);
  const r = createProactiveRoutes({ view: () => ({ status: 'off' }), taps: w.taps.view, devices: w.devices });
  const read = () => direct(r.handler, { method: 'GET', path: PROACTIVE_PATH, headers: { cookie: w.phone.cookie } });
  assert.deepEqual((await read()).json, { status: 'off' }, 'as from a server without it');
  for (let i = 0; i < 5; i++) await w.tap(await w.card(), { shown: WRONG });
  await w.settle();
  assert.deepEqual((await read()).json, { status: 'off', taps: [{ kind: 'iphone', why: 'changed', n: 5, first: T0, last: T0, told: T0, heard: null }] });
});

// ---- the wiring ----

test('server.mjs: the routes and Face ID tell it, the events are its only listener, and only Heads up reads it', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.match(src, /const tapsRefused = createTapsRefused\(\{ tell: async run => \(events \? events\.tapsRefused\(run\) : \{ status: 'off' \}\) \}\);/);
  assert.match(src, /onRefused: \(id, why\) => \{ tapsRefused\.refused\(\{ id, approver: isPairedApprover\(chatDevices\.list\(\), id\) \}, why\); \} \}\);/);
  assert.match(src, /chat = createChatRoutes\(\{ [^\n]*, taps: tapsRefused, [^\n]*\}\);/);
  assert.match(src, /\n {2}taps: tapsRefused\.view,\n/);
  assert.equal(src.match(/\btapsRefused\b/g).length, 5, 'and nowhere else');
  assert.ok(src.indexOf('const tapsRefused = ') < src.indexOf('const stepUp = createStepUp('));
  // It keeps no file and sets no timer, and the gate knows nothing of it.
  const own = (await readFile(new URL('../lib/taps-refused.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(own, /node:fs|writeFile|setTimeout|setInterval|sendAlert|\.name\b(?! \?\?)/);
  assert.doesNotMatch(await readFile(new URL('../lib/approvals.mjs', import.meta.url), 'utf8'), /taps-refused|tapsRefused/);
});

guardLivePort(test, assert);
