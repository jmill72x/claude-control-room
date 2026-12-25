// A tap is coming (lib/coming.mjs, lib/coming-note.mjs, lib/coming-routes.mjs, the ingest socket's
// route, the push service's `coming`; NEXT §203). Every time, device and card is invented; the file is
// in a temp folder, the pushes go to the test's own fetch, and nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, stat, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { AHEAD_MS, BUZZ_MS, CHANGED, checkComing, COMING_BODY_MAX, COMING_FILE_MAX_BYTES, COMING_ROUTE, COMING_WORDS, createComing, DAY_MAX, FIRST_LOOK_MS, GAP_MS, GRACE_MS, LAST_MS, LOG_MAX, PASS_MS, STAYS_MS, TOO_FAR } from '../lib/coming.mjs';
import { COUNT_MAX, HOUR_MS, HOUR_SAY, hourNote, hourOf, KIND_WORDS, UNDO_SAY, undoOf } from '../lib/coming-note.mjs';
import { COMING_PATH, createComingRoutes } from '../lib/coming-routes.mjs';
import { NOT_AN_OK } from '../lib/answers.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { createFront } from '../lib/front.mjs';
import { createFrontRoutes } from '../lib/front-routes.mjs';
import { isQuiet } from '../lib/events.mjs';
import { leadText } from '../lib/chat-late.mjs';
import { payloadFor, ttlFor, TOPICS } from '../lib/chat-push.mjs';
import { BELL_TAG } from '../lib/tell-when.mjs';
import { REPUSH_KINDS } from '../lib/repush.mjs';
import { createIngestHandler, INGEST_ROUTES, pageConfig } from '../routes.mjs';
import * as page from '../../web/src/lib/orbit/coming.js';
import { makePushEnv } from './helpers/push-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3;
const T0 = new Date(2026, 4, 6, 15, 0).getTime(); // 3 PM on this machine's clock, whatever its zone
const DAY = 24 * HOUR_MS;

// One file and one world; `start()` is a restart. `m.at(t)` moves the clock and looks once.
async function make(t, { devices = ['A phone', 'A tablet'], now = T0, answer = () => 201 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'coming-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const path = join(dir, 'data', 'coming.json');
  const p = await makePushEnv({ answer });
  t.after(() => p.close());
  const dev = {};
  for (const name of devices) dev[name] = await p.device(name);
  const w = { on: true, hand: false, diskFails: false, online: true, said: [], sayFails: false };
  const clock = { t: now };
  const logs = [];
  const start = async ({ begin = true } = {}) => {
    const file = createReminderFile(path, { maxBytes: COMING_FILE_MAX_BYTES });
    const store = { ...file, write: async v => { if (w.diskFails) throw Object.assign(new Error('private words'), { code: 'ENOSPC' }); return file.write(v); } };
    await store.sweep();
    const s = createComing({ store, on: () => w.on, quiet: at => isQuiet(at), now: () => clock.t, log: l => logs.push(l) });
    await s.load();
    if (begin) s.begin({
      push: body => p.svc.coming(body), targets: () => p.env.devices.pushTargets(), inHand: () => w.hand, online: () => w.online,
      say: async m => { if (w.sayFails) throw new Error('private words'); w.said.push(m); }
    });
    return s;
  };
  const m = { path, p, dev, w, clock, logs, start, got: (name = 'A phone') => dev[name].opened().map(o => o.notification), file: async () => JSON.parse(await readFile(path, 'utf8')) };
  m.at = async (s, at) => { clock.t = at; await s.pass(); };
  return m;
}
const tell = (s, m, at, over = {}) => { const c = checkComing({ kind: 'land', at, count: 1, ...over }, m.clock.t); assert.ok(c.ok, c.error); return s.post(c.value); };

// ---- what may be told ----

test('a fixed kind, a time from now to twelve hours ahead and a count of 1 to 9; nothing else, and a refusal repeats none of it', () => {
  const ok = (over = {}) => checkComing({ kind: 'land', at: T0, count: 1, ...over }, T0);
  for (const kind of ['land', 'restart', 'agent', 'commit', 'other']) assert.deepEqual(ok({ kind }), { ok: true, value: { kind, at: T0, count: 1 } });
  assert.deepEqual(Object.keys(KIND_WORDS), ['land', 'restart', 'agent', 'commit', 'other']);
  for (const at of [T0 - GRACE_MS, T0 + AHEAD_MS]) assert.equal(ok({ at }).ok, true);
  for (const count of [1, COUNT_MAX]) assert.equal(ok({ count }).ok, true);
  assert.equal(AHEAD_MS, 12 * HOUR_MS);
  const SECRET = 'MARKER words';
  for (const bad of [
    { kind: SECRET }, { kind: 'constructor' }, { kind: '__proto__' }, { kind: ['land'] }, { kind: null }, { kind: 'Land' },
    { at: T0 - GRACE_MS - 1 }, { at: T0 + AHEAD_MS + 1 }, { at: T0 + 0.5 }, { at: String(T0) }, { at: NaN }, { at: 9e15 }, { at: 0 }, { at: null },
    { count: 0 }, { count: 10 }, { count: 1.5 }, { count: '1' }, { count: null }, { note: SECRET }, { clear: true }, { clear: false }
  ]) {
    const r = ok(bad);
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.ok(!r.error.includes('MARKER'), r.error);
  }
  for (const body of [null, [], 'land', 5, {}, { clear: false }, { clear: 'yes' }, { clear: true, note: SECRET }, { kind: 'land', at: T0 }]) assert.equal(checkComing(body, T0).ok, false, JSON.stringify(body));
  assert.deepEqual(checkComing({ clear: true }, T0), { ok: true, value: { clear: true } });
});

test('the route is the ingest socket\'s: checked there, refused through a proxy, and small', async () => {
  assert.ok(INGEST_ROUTES.has(COMING_ROUTE)); // which the TCP port refuses unread (ingest-tcp.test.mjs)
  const seen = [], logs = [];
  const deps = { cache: { set() {} }, log: l => logs.push(l), clock: () => T0 };
  const handler = createIngestHandler({ ...deps, onComing: async v => { seen.push(v); return { ok: true }; } });
  const call = async (body, { headers = {}, method = 'POST', h = handler } = {}) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const req = Object.assign(Readable.from([Buffer.from(text)]), { method, url: COMING_ROUTE, socket: {}, headers: { host: 'localhost', 'content-type': 'application/json', ...headers } });
    let status = null, out = '';
    await h(req, { headersSent: false, writeHead(c) { status = c; return this; }, setHeader() {}, end: b => { out = String(b ?? ''); } });
    return { status, body: out === '' ? null : JSON.parse(out) };
  };
  assert.equal((await call({ kind: 'land', at: T0 + MIN, count: 2 })).status, 200);
  assert.equal((await call({ clear: true })).status, 200);
  assert.deepEqual(seen, [{ kind: 'land', at: T0 + MIN, count: 2 }, { clear: true }]);
  const no = await call({ kind: 'MARKER', at: T0 + MIN, count: 2 });
  assert.deepEqual([no.status, no.body.error], [400, 'kind must be one of land, restart, agent, commit, other']);
  assert.equal((await call({ kind: 'land', at: T0 + 13 * HOUR_MS, count: 1 })).status, 400, 'against the server\'s clock');
  assert.equal((await call('{')).status, 400);
  assert.equal((await call({ clear: true, pad: 'x'.repeat(COMING_BODY_MAX) })).status, 413);
  assert.equal((await call({ clear: true }, { headers: { 'content-type': 'text/plain' } })).status, 415);
  const proxied = await call({ clear: true }, { headers: { 'x-forwarded-for': '100.64.0.9' } });
  assert.equal(proxied.status, 403);
  assert.ok(logs.some(l => /proxy \(x-forwarded-for\)/.test(l)) && !logs.some(l => /100\.64/.test(l)));
  assert.equal((await call({ clear: true }, { h: createIngestHandler(deps) })).status, 503);
  assert.equal(seen.length, 2);
});

test('one line: the next call takes its place, the same call again changes nothing, a clear removes it', async t => {
  const m = await make(t);
  const s = await m.start();
  assert.deepEqual(await tell(s, m, T0 + 40 * MIN, { count: 3 }), { ok: true, replaced: false, kind: 'land', at: T0 + 40 * MIN, count: 3, until: T0 + 70 * MIN, askedUntil: null });
  const first = s.list().line;
  assert.deepEqual(first, { id: first.id, kind: 'land', at: T0 + 40 * MIN, count: 3 });
  assert.equal((await tell(s, m, T0 + 40 * MIN, { count: 3 })).replaced, false);
  assert.equal(s.list().line.id, first.id);
  assert.equal((await tell(s, m, T0 + 50 * MIN, { kind: 'restart' })).replaced, true);
  assert.deepEqual([s.list().line.kind, s.list().line.count, s.list().line.id === first.id], ['restart', 1, false]);
  assert.deepEqual(await s.post({ clear: true }), { ok: true, cleared: true, askedUntil: null });
  assert.deepEqual(await s.post({ clear: true }), { ok: true, cleared: false, askedUntil: null });
  assert.equal(s.list().line, null);
});

// ---- when it goes ----

test('a card that opens ends it, whichever card it is and with others still to come; one from before it, or drawn again, does not', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 40 * MIN, { count: 2 });
  await s.cardOpened(T0 - 1);
  await s.cardOpened(undefined);
  assert.ok(s.list().line);
  m.clock.t = T0 + MIN;
  await s.cardOpened(T0 + MIN);
  assert.equal(s.list().line, null);
  assert.equal((await m.file()).line, null, 'on disk too');
  await m.at(s, T0 + 38 * MIN);
  assert.equal(m.p.sent.length, 0, 'and no notification for a card that is here');
});

test('30 minutes after its time it is over', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 10 * MIN);
  await m.at(s, T0 + 10 * MIN + STAYS_MS - 1);
  assert.ok(s.list().line);
  m.clock.t = T0 + 10 * MIN + STAYS_MS;
  assert.equal(s.list().line, null, 'at once, before the next look');
  await s.pass();
  assert.equal((await m.file()).line, null);
  assert.equal(STAYS_MS, 30 * MIN);
});

test('a restart keeps the line and his hour; one whose time went by meanwhile is not shown', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 40 * MIN, { count: 2 });
  const { line } = s.list();
  await s.hour({ id: line.id, device: 'A phone' });
  const again = await m.start();
  assert.deepEqual([again.list().line, again.list().hour], [line, { at: T0, until: T0 + HOUR_MS }]);
  m.clock.t = T0 + 71 * MIN;
  const late = await m.start();
  assert.deepEqual([late.list().line, late.list().hour], [null, null]);
});

test('the file: 0600, fixed kinds, times and counts; a damaged one stops nothing and is set aside', async t => {
  const m = await make(t, { devices: [] });
  const s = await m.start();
  await tell(s, m, T0 + 40 * MIN);
  assert.equal((await stat(m.path)).mode & 0o777, 0o600);
  const good = await m.file();
  assert.deepEqual(good, { v: 1, line: { id: good.line.id, kind: 'land', at: T0 + 40 * MIN, count: 1, setAt: T0, told: false }, hour: null, sent: null });
  assert.deepEqual(await readdir(join(m.path, '..')), ['coming.json']);
  const line = over => JSON.stringify({ ...good, line: { ...good.line, ...over } });
  const files = [['cut short', '{"v":1,"line":{', false], ['another version', JSON.stringify({ ...good, v: 2 }), false], ['too long', ' '.repeat(COMING_FILE_MAX_BYTES + 1), false],
    ...[{ kind: 'x' }, { id: 'x' }, { at: 'soon' }, { at: T0 + 13 * HOUR_MS }, { count: 10 }, { setAt: null }, { told: 1 }].map(b => [JSON.stringify(b), line(b), false]),
    ['his hour is not one', JSON.stringify({ ...good, hour: { at: T0, until: T0 + DAY } }), true], ['the count is not one', JSON.stringify({ ...good, sent: { day: 'today', n: 0, at: T0 } }), true], ['no time of the last', JSON.stringify({ ...good, sent: { day: '2026-05-06', n: 1 } }), true]];
  for (const [what, text, stays] of files) {
    const n = await make(t, { devices: [] });
    await mkdir(join(n.path, '..'), { recursive: true });
    await writeFile(n.path, text);
    const r = await n.start();
    assert.deepEqual([r.list().line !== null, r.list().hour], [stays, null], what);
    assert.equal(await readFile(`${n.path}.damaged`, 'utf8'), text, what);
    await n.start();
    assert.equal(n.logs.filter(l => /could not be read whole/.test(l)).length, 1, `${what}: said once`);
  }
});

test('a disk that takes nothing: the call fails and nothing changes; a card that opens still ends the line', async t => {
  const m = await make(t, { devices: [] });
  const s = await m.start();
  await tell(s, m, T0 + 40 * MIN);
  m.w.diskFails = true;
  await assert.rejects(tell(s, m, T0 + 50 * MIN), /private/);
  await assert.rejects(s.post({ clear: true }), /private/);
  assert.equal(s.list().line.at, T0 + 40 * MIN);
  await s.cardOpened(T0 + 1);
  assert.equal(s.list().line, null);
  assert.ok(m.logs.some(l => /could not be written \(ENOSPC\)/.test(l)) && !m.logs.some(l => /private/.test(l)));
});

// ---- the notification ----

test('one notification about two minutes before, to every device, in fixed words; never again, over a restart too', async t => {
  const m = await make(t);
  let s = await m.start();
  const at = T0 + 40 * MIN;
  await tell(s, m, at, { count: 4 });
  await m.at(s, at - BUZZ_MS - 1);
  assert.equal(m.p.sent.length, 0);
  await m.at(s, at - BUZZ_MS);
  assert.equal(m.p.sent.length, 2);
  const n = m.got()[0];
  assert.deepEqual([n.title, n.body, n.navigate.replace(/^.*#/, '#'), n.app_badge, BELL_TAG.test(n.tag)], ['JarvisOS', 'A card is coming in about 2 minutes', '#overview', undefined, true]);
  const { headers } = m.p.sent[0].init;
  assert.deepEqual([headers.Urgency, headers.Topic, headers.TTL], ['high', undefined, '120']);
  s = await m.start();
  for (const ms of [90e3, 70e3, 60e3, 0]) await m.at(s, at - ms);
  assert.equal(m.p.sent.length, 2);
  assert.ok(PASS_MS <= 10e3);
});

test('it is on disk as told before it goes', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 10 * MIN);
  let told = null;
  s.begin({ push: async () => { told = (await m.file()).line.told; }, targets: () => [1], inHand: () => false, say: async () => {}, online: () => true });
  await m.at(s, T0 + 8 * MIN);
  assert.equal(told, true);
});

test('no second one within ten minutes of the last, whatever the call changed, a clear or a restart between them included', async t => {
  const m = await make(t, { devices: ['A phone'] });
  let s = await m.start();
  // A caller that corrects its time by a minute each minute, and another part of the call besides.
  await tell(s, m, T0 + 10 * MIN);
  await m.at(s, T0 + 8 * MIN);
  assert.equal(m.p.sent.length, 1);
  for (let i = 9; i < 18; i++) {
    m.clock.t = T0 + i * MIN;
    if (i % 3 === 0) await s.post({ clear: true });
    if (i === 14) s = await m.start();
    await tell(s, m, m.clock.t + BUZZ_MS, { kind: i % 2 ? 'land' : 'restart', count: 1 + (i % 4) });
    await s.pass();
  }
  assert.equal(m.p.sent.length, 1);
  assert.equal(GAP_MS, 10 * MIN);
  assert.equal((await m.file()).sent.n, 1, 'and none of the day\'s six is used up');
  // The gap ends inside the line's own minute: it goes then.
  await tell(s, m, T0 + 18 * MIN + 90e3);
  await m.at(s, T0 + 18 * MIN - 1);
  assert.equal(m.p.sent.length, 1);
  await m.at(s, T0 + 18 * MIN);
  assert.equal(m.p.sent.length, 2);
});

test('its calls write 30 lines an hour in the log at most, then one that counts the rest', async t => {
  const m = await make(t, { devices: [] });
  const s = await m.start();
  for (let i = 0; i < 100; i++) await tell(s, m, T0 + 40 * MIN + i);
  await s.post({ clear: true });
  assert.equal(m.logs.length, LOG_MAX);
  assert.equal(s.list().line, null, 'a call that is not logged counts as any other');
  m.clock.t = T0 + HOUR_MS;
  await tell(s, m, m.clock.t + 40 * MIN);
  assert.deepEqual(m.logs.slice(LOG_MAX), ['coming: 71 more calls in the last 60 minutes, past the 30 lines logged one by one (70 said, 1 cleared)', m.logs.at(-1)]);
  assert.match(m.logs.at(-1), /^coming: a tap was said to come/);
  assert.equal(LOG_MAX, 30);
});

test('never late: not after a restart that missed it, nor for a card told of with under a minute to go', async t => {
  const m = await make(t);
  let s = await m.start();
  await tell(s, m, T0 + 10 * MIN);
  m.clock.t = T0 + 10 * MIN - LAST_MS + 1;
  s = await m.start();
  for (let i = 0; i < 40; i++) await m.at(s, m.clock.t + PASS_MS);
  await tell(s, m, m.clock.t + 50e3);
  for (let i = 0; i < 20; i++) await m.at(s, m.clock.t + PASS_MS);
  assert.equal(m.p.sent.length, 0);
  // A restart that is back in time still tells it.
  await tell(s, m, m.clock.t + 10 * MIN);
  const { at } = s.list().line;
  m.clock.t = at - 90e3;
  s = await m.start();
  await s.pass();
  assert.equal(m.p.sent.length, 2);
});

test('none with a device in his hand; put down before the last minute, it goes', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 10 * MIN);
  m.w.hand = true;
  await m.at(s, T0 + 8 * MIN);
  await m.at(s, T0 + 8 * MIN + 30e3);
  assert.equal(m.p.sent.length, 0);
  m.w.hand = false;
  await m.at(s, T0 + 8 * MIN + 40e3);
  assert.equal(m.p.sent.length, 2);
  await tell(s, m, T0 + 20 * MIN);
  m.w.hand = true;
  for (let t2 = T0 + 18 * MIN; t2 <= T0 + 21 * MIN; t2 += PASS_MS) await m.at(s, t2);
  assert.equal(m.p.sent.length, 2, 'and in his hand all the way, none');
});

test('never from 10 PM to 7 AM, by the moment it would go', async t => {
  for (const [h, min, sent] of [[22, 1, 2], [22, 2, 0], [22, 30, 0], [3, 0, 0], [7, 1, 0], [7, 2, 2]]) {
    const at = new Date(2026, 4, 6, h, min).getTime();
    const m = await make(t, { now: at - 60 * MIN });
    const s = await m.start();
    await tell(s, m, at);
    await m.at(s, at - BUZZ_MS);
    assert.equal(m.p.sent.length, sent, `a card at ${h}:${min}`);
    assert.ok(s.list().line, 'the page still says it');
  }
});

test('at most six in a day, counted over restarts; the next day starts afresh', async t => {
  const m = await make(t, { devices: ['A phone'], now: new Date(2026, 4, 6, 10, 0).getTime() });
  let s = await m.start();
  for (let i = 1; i <= DAY_MAX + 2; i++) {
    const at = m.clock.t + 15 * MIN;
    await tell(s, m, at);
    await m.at(s, at - BUZZ_MS);
    s = await m.start();
    assert.equal(m.p.sent.length, Math.min(i, DAY_MAX));
  }
  assert.equal(DAY_MAX, 6);
  assert.equal(m.logs.filter(l => /6 notifications went today/.test(l)).length, 2);
  m.clock.t += DAY;
  await tell(s, m, m.clock.t + 10 * MIN);
  await m.at(s, m.clock.t + 8 * MIN);
  assert.equal(m.p.sent.length, DAY_MAX + 1);
});

test('its row in Switches turns off the notification and nothing else; no device to tell is no notification used up', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 10 * MIN);
  m.w.on = false;
  await m.at(s, T0 + 8 * MIN);
  assert.deepEqual([m.p.sent.length, s.list().line !== null], [0, true]);
  const none = await make(t, { devices: [] });
  const s2 = await none.start();
  await tell(s2, none, T0 + 10 * MIN);
  await none.at(s2, T0 + 8 * MIN);
  assert.equal((await none.file()).sent, null);
});

test('its own kind of push: fixed words whatever is handed over, no Topic, kept two minutes at most, and no part of the re-sends', () => {
  assert.deepEqual([undefined, NaN, 5, 90.7, 1e9].map(left => ttlFor('coming', { left })), [30, 30, 30, 90, 120]);
  assert.ok(!Object.hasOwn(TOPICS, 'coming') && !REPUSH_KINDS.includes('coming'));
  assert.deepEqual(payloadFor('coming', 'https://mini.example.ts.net', { body: 'MARKER', tag: 'jos-chat', navigate: 'x' }).notification, { title: 'JarvisOS', body: COMING_WORDS, navigate: 'https://mini.example.ts.net/#overview' });
});

// ---- Not for an hour ----

test('Not for an hour: one message of his in fixed words, once, and no notification inside the hour', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 40 * MIN, { count: 3 });
  const { id } = s.list().line;
  const r = await s.hour({ id, device: 'A phone', meta: { tappedAt: T0 } });
  assert.deepEqual([r.status, r.sent, r.body.coming.hour], [200, true, { at: T0, until: T0 + HOUR_MS }]);
  assert.deepEqual(m.w.said, [{ clientId: `hour:${id}:${T0}`, text: HOUR_SAY, device: 'A phone', meta: { tappedAt: T0, ref: { type: 'hour', kind: 'land', at: T0 + 40 * MIN, count: 3, until: T0 + HOUR_MS } } }]);
  m.clock.t += MIN;
  assert.deepEqual([(await s.hour({ id, device: 'A tablet' })).sent, m.w.said.length], [false, 1], 'the other device asks for nothing twice');
  await m.at(s, T0 + 38 * MIN);
  assert.equal(m.p.sent.length, 0);
  // The program is told, for a new line and for a clear; one inside the hour still says he asked.
  assert.equal((await tell(s, m, T0 + 55 * MIN)).askedUntil, T0 + HOUR_MS);
  assert.ok(s.list().hour);
  await m.at(s, T0 + 53 * MIN);
  assert.equal(m.p.sent.length, 0);
  assert.equal((await s.post({ clear: true })).askedUntil, T0 + HOUR_MS);
  // One after the hour is told as any other, and may be put off again.
  await tell(s, m, T0 + 70 * MIN);
  const later = await s.hour({ id: s.list().line.id, device: 'A phone' });
  assert.deepEqual([later.sent, m.w.said.length], [true, 2]);
});

test('Undo: the hour ends at once for the page and the caller, one message says so, and the notification goes again', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 40 * MIN, { count: 3 });
  const { id } = s.list().line;
  assert.deepEqual([(await s.undo({ id, device: 'A phone' })).sent, m.w.said.length], [false, 0], 'with no hour there is nothing to take back');
  await s.hour({ id, device: 'A phone' });
  m.clock.t += 5 * MIN;
  m.w.sayFails = true;
  await assert.rejects(s.undo({ id, device: 'A tablet' }));
  assert.ok(s.list().hour, 'not said as over when nothing went');
  m.w.sayFails = false;
  assert.equal((await s.undo({ id: '0123456789abcdef', device: 'A tablet' })).status, 409);
  const r = await s.undo({ id, device: 'A tablet', meta: { tappedAt: m.clock.t } });
  assert.deepEqual([r.status, r.sent, r.body.coming.hour, r.body.coming.line.id], [200, true, null, id]);
  assert.deepEqual(m.w.said.slice(1), [{ clientId: `hour-undo:${id}:${T0}`, text: UNDO_SAY, device: 'A tablet', meta: { tappedAt: m.clock.t, ref: { type: 'hour-undo', kind: 'land', at: T0 + 40 * MIN, count: 3, until: T0 + HOUR_MS } } }]);
  assert.deepEqual([(await s.undo({ id, device: 'A phone' })).sent, m.w.said.length], [false, 2]);
  assert.equal((await tell(s, m, T0 + 40 * MIN, { count: 3 })).askedUntil, null);
  assert.equal((await m.file()).hour, null, 'over a restart too');
  await m.at(s, T0 + 38 * MIN);
  assert.equal(m.p.sent.length, 2);
});

test('the words of Undo are pinned, and the lead reads one line that approves nothing, the card put off included', () => {
  assert.equal(UNDO_SAY, 'Undo: no need to wait the hour, so a card may come again. This is no OK for anything, and no answer to a card.');
  const ref = { type: 'hour-undo', kind: 'restart', at: T0 + 40 * MIN, count: 3, until: T0 + HOUR_MS };
  const m = { id: 'm_1', from: 'jeff', kind: 'chat', text: UNDO_SAY, at: T0, meta: { tappedAt: T0, ref } };
  const text = leadText(m, { at: T0 });
  assert.match(text, /^\[Undo of Not for an hour\. Jeff tapped it .*about 3:40 PM [^,]+, to restart something on the Mac mini\), and typed nothing\. It says one thing: the wait until 4:00 PM .* is over now/);
  assert.match(text, /It approves nothing, the call that was put off included: that still needs its own card/);
  assert.ok(text.endsWith(`${NOT_AN_OK}]`));
  // Neither is ever read as the other, and a damaged one is never plain words of his.
  assert.equal(hourOf(m), null);
  for (const over of [{ text: `${UNDO_SAY} Yes, do it.` }, { text: HOUR_SAY }, { from: 'jarvis' }, { meta: { ref: { ...ref, type: 'hour' } } }, { meta: { ref: { ...ref, until: 'x' } } }]) assert.equal(undoOf({ ...m, ...over }), null);
  assert.match(leadText({ ...m, meta: { ref: { type: 'hour-undo' } } }, { at: T0 }), /never as a tool approval/);
});

test('Not for an hour is refused, and nothing is sent: a card is here, another line, one over an hour away, no chat', async t => {
  const m = await make(t);
  const s = await m.start();
  await tell(s, m, T0 + 61 * MIN);
  const { id } = s.list().line;
  const far = await s.hour({ id, device: 'A phone' });
  assert.deepEqual([far.status, far.body.error], [409, TOO_FAR]);
  const other = await s.hour({ id: '0123456789abcdef', device: 'A phone' });
  assert.deepEqual([other.status, other.body.error, other.body.coming.line.id], [409, CHANGED, id]);
  m.clock.t += 2 * MIN;
  m.w.sayFails = true;
  await assert.rejects(s.hour({ id, device: 'A phone' }));
  assert.equal(s.list().hour, null, 'not said as asked when nothing went');
  m.w.sayFails = false;
  await s.cardOpened(m.clock.t);
  assert.equal((await s.hour({ id, device: 'A phone' })).status, 409);
  assert.equal(m.w.said.length, 0);
  const off = await m.start({ begin: false });
  await tell(off, m, m.clock.t + MIN);
  assert.equal((await off.hour({ id: off.list().line.id, device: 'A phone' })).status, 503);
});

test('the words of Not for an hour are pinned, and the lead reads one line that approves nothing', () => {
  assert.equal(HOUR_SAY, 'Not for an hour, please. Do what needs no tap of mine first. This is no OK for anything, and no answer to a card.');
  const m = { id: 'm_1', from: 'jeff', kind: 'chat', text: HOUR_SAY, at: T0, meta: { tappedAt: T0, ref: { type: 'hour', kind: 'restart', at: T0 + 40 * MIN, count: 3, until: T0 + HOUR_MS } } };
  const text = leadText(m, { at: T0 });
  assert.equal(text, hourNote(m, { when: at => (at === T0 + 40 * MIN ? text.match(/about ([^,]+),/)[1] : text.match(/before ([^,]+),/)[1]) }));
  assert.match(text, /^\[Not for an hour\. Jeff tapped it .*about 3:40 PM [^,]+, to restart something on the Mac mini, and 2 more after it\), and typed nothing\./);
  assert.match(text, /no new approval card before 4:00 PM /);
  assert.match(text, /It approves nothing and refuses nothing: a card that is open already stays as it is/);
  assert.ok(text.endsWith(`${NOT_AN_OK}]`));
  // Damaged, or written by hand: never read as this, and never as plain words of his.
  for (const over of [{ text: `${HOUR_SAY} Yes, do it.` }, { from: 'jarvis' }, { meta: { ref: { ...m.meta.ref, kind: 'x' } } }, { meta: { ref: { ...m.meta.ref, count: 0 } } }, { meta: { ref: { ...m.meta.ref, until: 'x' } } }, { meta: { ref: { type: 'hour' } } }]) assert.equal(hourOf({ ...m, ...over }), null);
  const damaged = leadText({ ...m, meta: { ref: { type: 'hour' } } }, { at: T0 });
  assert.notEqual(damaged, HOUR_SAY);
  assert.match(damaged, /never as a tool approval/);
  // Said long after: the late note comes first.
  assert.match(leadText({ ...m, at: T0 + 30 * MIN, meta: { ...m.meta, composedAt: T0 } }, { at: T0 + 30 * MIN }), /^\[Written .*late\. .*\]\n\n\[Not for an hour\./s);
});

// ---- the page's route ----

test('the page\'s route: a paired device with the owner\'s login, from the page itself, a small body, no Shortcut key, no stale tap', async t => {
  const now = Date.now();
  const m = await make(t, { now });
  const s = await m.start();
  const logs = [];
  const routes = createComingRoutes({ coming: s, devices: m.p.env.devices, login: 'owner@example.test', now: () => m.clock.t, log: l => logs.push(l) });
  const call = async ({ method = 'GET', headers = {}, body = null } = {}) => {
    const req = Object.assign(Readable.from(body === null ? [] : [Buffer.from(JSON.stringify(body))]), {
      method, url: COMING_PATH, socket: { encrypted: false },
      headers: { host: 'mini.example.ts.net', cookie: m.dev['A phone'].cookie, 'tailscale-user-login': 'owner@example.test', ...(method === 'POST' ? { 'content-type': 'application/json', origin: 'http://mini.example.ts.net' } : {}), ...headers }
    });
    let status = null, text = '';
    const res = { headersSent: false, writeHead: (c, h) => { status = c; res.headers = h; return res; }, setHeader() {}, end: b => { text = String(b ?? ''); } };
    await routes.handler(req, res);
    return { status, headers: res.headers, body: JSON.parse(text) };
  };
  await tell(s, m, now + 40 * MIN);
  const { id } = s.list().line;
  const tap = { id, composedAt: now };
  assert.deepEqual([(await call({ headers: { cookie: '' } })).status, (await call({ headers: { 'tailscale-user-login': 'x@example.test' } })).status], [401, 403]);
  for (const headers of [{ cookie: '' }, { 'tailscale-user-login': undefined }, { origin: 'https://evil.example' }, { 'content-type': 'text/plain' }, { authorization: 'Bearer x' }]) {
    const r = await call({ method: 'POST', headers, body: tap });
    assert.ok(r.status >= 400 && r.status < 500, `${JSON.stringify(headers)} ${r.status}`);
  }
  for (const body of [{}, { id }, { ...tap, text: 'MARKER' }, { ...tap, id: 'x' }, { ...tap, composedAt: 'now' }, { ...tap, undo: false }, { ...tap, undo: 'yes' }, []]) assert.equal((await call({ method: 'POST', body })).status, 400, JSON.stringify(body));
  assert.equal((await call({ method: 'POST', body: { ...tap, pad: 'x'.repeat(300) } })).status, 413);
  assert.equal((await call({ method: 'DELETE' })).status, 405);
  const stale = await call({ method: 'POST', body: { id, composedAt: now - 6 * MIN } });
  assert.deepEqual([stale.status, stale.body.coming.line.id, m.w.said.length], [409, id, 0]);
  const got = await call();
  assert.deepEqual([got.body, got.headers['Cache-Control']], [{ coming: { line: { id, kind: 'land', at: now + 40 * MIN, count: 1 }, hour: null, online: true } }, 'no-store']);
  assert.deepEqual(page.readComing(got.body), got.body.coming, 'the page reads what the server sends');
  const r = await call({ method: 'POST', body: tap });
  assert.deepEqual([r.status, m.w.said.length, m.w.said[0].device, m.w.said[0].meta.tappedAt], [200, 1, 'A phone', now]);
  // Undo, on any paired device; a late one is refused as well.
  assert.deepEqual([(await call({ method: 'POST', body: { id, undo: true, composedAt: now - 6 * MIN } })).status, (await call({ method: 'POST', headers: { authorization: 'Bearer x' }, body: { ...tap, undo: true } })).status, m.w.said.length], [409, 403, 1]);
  const back = await call({ method: 'POST', headers: { cookie: m.dev['A tablet'].cookie }, body: { ...tap, undo: true } });
  assert.deepEqual([back.status, back.body.coming.hour, m.w.said.length, m.w.said[1].text, m.w.said[1].device], [200, null, 2, UNDO_SAY, 'A tablet']);
  assert.ok(logs.includes('coming: Undo of Not for an hour, tapped on A tablet'));
  m.w.sayFails = true;
  await tell(s, m, now + 62 * MIN);
  m.clock.t = now + 3 * MIN;
  const failed = await call({ method: 'POST', body: { id: s.list().line.id, composedAt: m.clock.t } });
  assert.deepEqual([failed.status, /private/.test(JSON.stringify([failed, logs]))], [500, false]);
  assert.ok(logs.includes('coming: Not for an hour, tapped on A phone'));
  assert.deepEqual([routes.owns(COMING_PATH), routes.owns(`${COMING_PATH}/x`), INGEST_ROUTES.has(COMING_PATH)], [true, false, false]);
});

test('the page has the same kinds and the same half hour', () => {
  assert.deepEqual(page.KIND_WORDS, KIND_WORDS);
  assert.equal(page.STAYS_MS, STAYS_MS);
});

// ---- the device in his hand ----

test('the marks reach this one too with the other switch off, and no card waits because of it', async t => {
  const m = await make(t, { now: Date.now() });
  const phone = m.dev['A phone'];
  await m.p.env.devices.setApprover(phone.id, true);
  const set = { front: false, hand: true };
  const front = createFront({ devices: m.p.env.devices, enabled: () => set.front });
  const hand = createFront({ devices: m.p.env.devices, enabled: () => set.hand });
  const mark = async (body, h = () => hand, f = () => front) => {
    const routes = createFrontRoutes({ front: f, hand: h, devices: m.p.env.devices, login: 'owner@example.test' });
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: '/api/front', socket: { encrypted: false }, headers: { host: 'mini.example.ts.net', cookie: phone.cookie, 'tailscale-user-login': 'owner@example.test', 'content-type': 'application/json', origin: 'http://mini.example.ts.net' } });
    let text = '';
    await routes.handler(req, { headersSent: false, writeHead() { return this; }, setHeader() {}, end: b => { text = String(b); } });
    return JSON.parse(text);
  };
  const here = () => ({ sent: Date.now(), ago: 0 });
  assert.deepEqual(await mark(here(), () => null), { on: false }, 'as before this, without one');
  assert.deepEqual(await mark(here()), { on: true, first: false, waits: [] });
  assert.deepEqual(await mark(here(), () => hand, () => null), { on: true, first: false, waits: [] });
  assert.deepEqual([hand.inUse().map(d => d.name), front.inUse()], [['A phone'], []]);
  set.front = true;
  assert.deepEqual([(await mark(here())).first, front.inUse().length], [true, 1]);
  assert.deepEqual(await mark({ sent: Date.now(), down: true }), { on: true, first: false, waits: [] });
  assert.deepEqual([hand.inUse(), front.inUse()], [[], []]);
  set.front = set.hand = false;
  assert.deepEqual(await mark(here()), { on: false });
});

// server.mjs starts `claude -p` and can't run in a test: its lines are read.
test('server.mjs: read before the ingest socket listens, set up with the chat, and never in the dashboard; it opens, answers and holds no card', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  const at = s => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('await comingFile.sweep();') < at('await coming.load();') && at('await coming.load();') < at('const ingestSocket = startIngestSocket({'));
  at("const coming = createComing({ store: comingFile, on: () => switches.get('coming') !== 'off', quiet: at => isQuiet(at) });");
  at('onComing: value => coming.post(value), ');
  at("if (e?.type === 'permission' && e.redraw !== true && e.request?.state === 'open') coming.cardOpened(e.request.relayedAt)");
  at("if (vapid) comingHand = createFront({ devices: chatDevices, lastStream: id => chat?.lastStream(id) ?? null, enabled: () => switches.get('coming') !== 'off' });");
  at('inHand: () => comingHand !== null && comingHand.inUse().length > 0,');
  at("say: ({ clientId, text, device, meta }) => chatStore.append({ from: 'jeff', kind: 'chat', text, device, clientId, state: 'queued', meta }),");
  // The first look waits for the pages' marks: longer than the 20 s between two of them.
  assert.ok(at('coming.begin({') < at('  setTimeout(() => { comingPass(); setInterval(comingPass, COMING_PASS_MS).unref(); }, COMING_FIRST_LOOK_MS).unref();'));
  assert.equal(src.split('comingPass').length - 1, 3, 'and nothing else looks');
  assert.ok(FIRST_LOOK_MS > 20e3 && FIRST_LOOK_MS + PASS_MS < BUZZ_MS - LAST_MS, 'and a line\'s minute is longer than the wait');
  at('const comingRoutes = createComingRoutes({ coming, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });');
  assert.ok(at("if (comingRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return comingRoutes.handler(req, res);") < at("if (req.url.startsWith('/api/')) return api(req, res);"));
  assert.ok(!/coming/.test(JSON.stringify(pageConfig({ coming: 1 }, null))));
  for (const f of ['coming', 'coming-note', 'coming-routes']) {
    const lib = (await readFile(new URL(`../lib/${f}.mjs`, import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(lib, /openPermission|answerPermission|verdict|todos|child_process|\.save\(/i, f);
  }
  assert.match(await readFile(new URL('../../.gitignore', import.meta.url), 'utf8'), /^server\/data\/?$/m);
});

guardLivePort(test, assert);
