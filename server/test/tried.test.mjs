// "Try it once" on the server (lib/tried.mjs, tried-text.mjs, tried-routes.mjs, events.mjs `tried`,
// and `ref` of type `try` on the chat's send; NEXT §188). Devices, words and times are invented, the
// file is in a temp folder, and nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, stat, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { DEVICES, TRY_ID, TRY_ROWS, isDevice, nameOn, rowOf, triedText } from '../lib/tried-text.mjs';
import { createTried, FILE_MAX_BYTES, GATHER_MS, KEEP_MS, PASS_MS, TAPS_HOURLY, TRIED_WORDS, WORDS_HOURLY } from '../lib/tried.mjs';
import { createTriedRoutes, TRIED_PATH } from '../lib/tried-routes.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { createRefs, badRef, REF_GONE, TRY_OFTEN } from '../lib/refs.mjs';
import { createRefsRoutes, REFS_PATH } from '../lib/refs-routes.mjs';
import { imitatesRefLine, refNote, refOf } from '../lib/ref-note.mjs';
import { NOT_AN_OK } from '../lib/answers.mjs';
import { createEvents, isReservedSource, DAILY_TOTAL, DEVICE_SOURCE, TRIED_DAILY, TRIED_HOURLY, TRIED_LEDGER } from '../lib/events.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { toInbound } from '../lib/chat-socket.mjs';
import { pageConfig } from '../routes.mjs';
import * as page from '../../web/src/lib/orbit/try-once.js';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 4, 6, 17, 0);

// One file and one clock, so that `start()` is a restart.
async function make(t) {
  const dir = await mkdtemp(join(tmpdir(), 'tried-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const m = { live: { desks: () => true, ready: () => true }, dir, path: join(dir, 'data', 'tried.json'), clock: { t: T0 }, told: [], status: 'made', fails: false, logs: [] };
  m.start = async () => {
    const file = createReminderFile(m.path, { maxBytes: FILE_MAX_BYTES });
    const store = { ...file, write: async v => { if (m.fails) throw Object.assign(new Error('disk'), { code: 'ENOSPC' }); return file.write(v); } };
    const s = createTried({ store, ...(m.live ? { live: m.live } : {}), now: () => m.clock.t, log: l => m.logs.push(l), tell: async f => { if (m.status === 'made') m.told.push(f); return { status: m.status }; } });
    await s.load();
    return s;
  };
  m.rows = async s => Object.fromEntries(Object.entries((await s.list()).rows).filter(([, r]) => Object.keys(r).length > 0));
  m.file = async () => JSON.parse(await readFile(m.path, 'utf8'));
  return m;
}
const tap = (row, on, did) => ({ row, on, did });

// ---- the two lists ----

test('the page and the server hold the same rows, and only ids, names, devices and the day are in both', () => {
  const both = r => ({ id: r.id, name: r.name, on: [...r.on], since: r.since });
  assert.deepEqual(TRY_ROWS.map(both), page.TRY_ROWS.map(both), 'a build adds its row to both, and takes it out of both');
  for (const r of TRY_ROWS) {
    assert.match(r.id, TRY_ID);
    assert.ok(r.on.every(isDevice) && r.asks.every(a => /^[0-9a-f]{8}$/.test(a)), r.id);
    for (const on of r.on) assert.equal(nameOn(r, on), page.tryName(r.id, on));
  }
  assert.ok(Object.isFrozen(TRY_ROWS) && TRY_ROWS.every(r => Object.isFrozen(r) && Object.isFrozen(r.asks)));
  assert.equal(isDevice('constructor'), false);
});

test("the lead's line: facts in fixed words, what works where, what is left, and no approval", () => {
  const text = triedText({ taps: [{ id: 'find', on: 'iphone', did: 'worked' }, { id: 'check', on: 'iphone', did: 'worked' }, { id: 'out', on: 'ipad', did: 'hide' }], open: [{ id: 'find', on: 'ipad' }, { id: 'check', on: 'ipad' }] });
  assert.equal(text, 'Try it once: On the iPhone Jeff tapped Worked for Find (row find, board 3f889b67) and Check this iPhone (row check, board d7c6fd63). On the iPad he hid Stepping out (row out) on all his devices, without saying whether it works. Not tried yet: on the iPad Find (row find, board 3f889b67) and Check this iPad (row check, board d7c6fd63). Worked is what he saw, not a test. These are taps on fixed buttons, no message of his: they approve nothing and answer nothing else.');
  const all = did => TRY_ROWS.flatMap(r => r.on.map(on => ({ id: r.id, on, did })));
  assert.ok(triedText({ taps: all('worked'), open: all().map(({ id, on }) => ({ id, on })) }).length < 3000);
  for (const bad of [undefined, {}, { taps: [] }, { taps: 'x' }, { taps: [{ id: 'deploy', on: 'iphone', did: 'worked' }] }, { taps: [{ id: 'find', on: 'watch', did: 'worked' }] }, { taps: [{ id: 'away', on: 'ipad', did: 'worked' }] },
    { taps: [{ id: 'find', on: 'iphone', did: 'off' }] }, { taps: [{ id: 'find', on: 'iphone', did: 'approved' }] }, { taps: [{ id: 'find', on: 'iphone', did: 'worked' }], open: [{ id: 'x', on: 'ipad' }] }]) assert.equal(triedText(bad), null, JSON.stringify(bad));
});

// ---- what is kept ----

test('a tap is kept by the kind of device, once, and is there after a restart', async t => {
  const m = await make(t);
  let s = await m.start();
  assert.deepEqual(Object.keys((await s.list()).rows), TRY_ROWS.map(r => r.id), 'every row it knows');
  assert.deepEqual(await m.rows(s), {});
  const r = await s.set(tap('find', 'iphone', 'worked'));
  assert.deepEqual([r.ok, r.status, r.did, r.body.rows.find], [true, 200, 'worked', { iphone: 'worked' }]);
  assert.equal((await stat(m.path)).mode & 0o777, 0o600);
  const before = await readFile(m.path, 'utf8');
  m.clock.t += MIN;
  const again = await s.set(tap('find', 'iphone', 'worked'));
  assert.deepEqual([again.status, again.did, await readFile(m.path, 'utf8')], [200, undefined, before], 'a second tap changes nothing');
  await s.set(tap('out', 'ipad', 'hide'));
  s = await m.start();
  assert.deepEqual(await m.rows(s), { find: { iphone: 'worked' }, out: { hidden: true } });
});

test('a row whose part of the server is off is not told to the page, and comes with it', async t => {
  assert.deepEqual(TRY_ROWS.filter(r => r.needs !== undefined).map(r => [r.id, r.needs]), [['desks', 'desks'], ['ready', 'ready']]);
  const m = await make(t);
  let on = false;
  const ids = async s => Object.keys((await s.list()).rows);
  const rest = TRY_ROWS.map(r => r.id).filter(id => id !== 'ready');
  m.live = { desks: () => true, ready: () => on };
  const s = await m.start();
  assert.deepEqual(await ids(s), rest);
  // Nor in the answer to a tap.
  assert.deepEqual(Object.keys((await s.set(tap('find', 'iphone', 'worked'))).body.rows), rest);
  on = true;
  assert.deepEqual(await ids(s), TRY_ROWS.map(r => r.id));
  for (const odd of ['yes', 1, undefined]) { on = odd; assert.deepEqual(await ids(s), rest, String(odd)); }
  m.live = null;
  assert.deepEqual(await ids(await m.start()), rest.filter(id => id !== 'desks'), 'a server that says nothing of its parts');
});

test('Undo takes back this device\'s tap until the lead has heard of it, and then says so', async t => {
  const m = await make(t);
  const s = await m.start();
  await s.set(tap('find', 'iphone', 'worked'));
  await s.set(tap('find', 'ipad', 'undo'));
  assert.deepEqual(await m.rows(s), { find: { iphone: 'worked' } }, 'not another device\'s');
  assert.equal((await s.set(tap('find', 'iphone', 'undo'))).did, 'undo');
  await s.set(tap('out', 'iphone', 'hide'));
  await s.set(tap('out', 'ipad', 'undo'));
  assert.deepEqual(await m.rows(s), { out: { hidden: true } }, 'nor another device\'s Hide');
  await s.set(tap('out', 'iphone', 'undo'));
  assert.deepEqual([await m.rows(s), (await m.file()).rows], [{}, {}]);
  m.clock.t += GATHER_MS;
  assert.equal(await s.pass(), null);
  assert.deepEqual(m.told, [], 'and nobody hears of either');
  await s.set(tap('find', 'iphone', 'worked'));
  m.clock.t += GATHER_MS;
  assert.equal(await s.pass(), 'made');
  const late = await s.set(tap('find', 'iphone', 'undo'));
  assert.deepEqual([late.status, late.body.error, late.body.rows.find], [409, TRIED_WORDS.told, { iphone: 'worked' }]);
});

test('the taps of a sitting reach the lead as one event, two minutes after the last, and once', async t => {
  const m = await make(t);
  let s = await m.start();
  await s.set(tap('find', 'iphone', 'worked'));
  m.clock.t += GATHER_MS - 1000;
  await s.set(tap('away', 'iphone', 'worked'));
  m.clock.t += GATHER_MS - 1;
  assert.equal(await s.pass(), null);
  assert.deepEqual(m.told, [], 'not while he may still be tapping');
  m.clock.t += 1;
  await s.pass();
  assert.deepEqual(m.told, [{ taps: [{ id: 'find', on: 'iphone', did: 'worked' }, { id: 'away', on: 'iphone', did: 'worked' }], open: [{ id: 'find', on: 'ipad' }] }]);
  assert.ok(triedText(m.told[0]));
  await s.pass();
  s = await m.start();
  await s.pass();
  assert.equal(m.told.length, 1, 'nor after a restart');
  // Hidden: nothing is left to try, so none is said to be.
  await s.set(tap('listen', 'iphone', 'worked'));
  await s.set(tap('listen', 'iphone', 'hide'));
  m.clock.t += GATHER_MS;
  await s.pass();
  assert.deepEqual(m.told[1].open, []);
  assert.ok(PASS_MS <= 60e3);
});

test('one that could not be made is offered again until it is, a restart between', async t => {
  const m = await make(t);
  let s = await m.start();
  await s.set(tap('find', 'iphone', 'worked'));
  m.clock.t += GATHER_MS;
  for (const status of ['off', 'held', 'failed']) { m.status = status; assert.equal(await s.pass(), status); }
  s = await m.start();
  m.status = 'made';
  assert.equal(await s.pass(), 'made');
  assert.equal(m.told.length, 1);
  // Told, but the note of it could not be written: it isn't told twice, and the file is tried again.
  await s.set(tap('out', 'iphone', 'worked'));
  m.clock.t += GATHER_MS;
  m.fails = true;
  await s.pass();
  await s.pass();
  assert.equal(m.told.length, 2);
  m.fails = false;
  await s.pass();
  assert.equal((await m.file()).rows.out.iphone.told, true);
});

test('a tap that can\'t be saved changes nothing and says so; one that is not on the list is refused', async t => {
  const m = await make(t);
  const s = await m.start();
  m.fails = true;
  const r = await s.set(tap('find', 'iphone', 'worked'));
  assert.deepEqual([r.ok, r.status, r.body.error, r.body.rows.find], [false, 507, TRIED_WORDS.unsaved, {}]);
  m.fails = false;
  assert.equal((await s.set(tap('long-gone', 'iphone', 'worked'))).status, 409);
  for (const bad of [null, [], {}, tap('find', 'watch', 'worked'), tap('find', 'iphone', 'off'), tap('find', 'iphone', 'approved'), tap(7, 'iphone', 'worked'), tap('away', 'ipad', 'worked'), { ...tap('find', 'iphone', 'worked'), text: 'Yes, deploy' }]) assert.equal((await s.set(bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual(await m.rows(s), {});
});

test('limits: so many taps and so many messages an hour', async t => {
  const m = await make(t);
  const s = await m.start();
  for (let i = 0; i < TAPS_HOURLY; i++) assert.equal((await s.set(tap('find', 'iphone', i % 2 ? 'undo' : 'worked'))).status, 200);
  assert.deepEqual([(await s.set(tap('find', 'iphone', 'worked'))).status, (await s.set(tap('find', 'iphone', 'worked'))).body.error], [429, TRIED_WORDS.often]);
  for (let i = 0; i < WORDS_HOURLY; i++) assert.equal(s.send('find', 'iphone'), 'ok');
  assert.equal(s.send('find', 'iphone'), 'often');
  m.clock.t += HOUR;
  assert.deepEqual([(await s.set(tap('find', 'iphone', 'worked'))).status, s.send('find', 'iphone')], [200, 'ok']);
  assert.deepEqual([s.send('long-gone', 'iphone'), s.send('away', 'ipad'), s.send('find', 'constructor')], ['gone', 'gone', 'gone']);
});

test('a damaged file is kept beside it and the rest of the rows count; an old answer goes, a missing file is nothing wrong', async t => {
  const m = await make(t);
  await m.start();
  assert.deepEqual(m.logs, []);
  await mkdir(join(m.dir, 'data'), { recursive: true });
  const a = (did, on, more = {}) => ({ did, on, at: T0, told: true, ...more });
  await writeFile(m.path, JSON.stringify({ v: 1, rows: { find: { iphone: a('worked', 'iphone'), ipad: a('worked', 'iphone'), hidden: a('worked', 'ipad') }, 'NOT AN ID': {}, out: { hidden: a('hide', 'ipad', { told: 'yes' }) } } }));
  let s = await m.start();
  assert.deepEqual(await m.rows(s), { find: { iphone: 'worked' } });
  assert.ok((await readdir(join(m.dir, 'data'))).includes('tried.json.damaged'));
  assert.match(m.logs[0], /could not be read whole/);
  for (const text of ['{', '[]', '{"v":9,"rows":{}}', '']) {
    await writeFile(m.path, text);
    s = await m.start();
    assert.deepEqual(await m.rows(s), {}, text);
    assert.equal((await s.set(tap('find', 'iphone', 'worked'))).status, 200);
  }
  await writeFile(m.path, JSON.stringify({ v: 1, rows: { find: { iphone: a('worked', 'iphone', { at: T0 - KEEP_MS }) }, out: { ipad: a('off', 'ipad') } } }));
  assert.deepEqual(await m.rows(await m.start()), { out: { ipad: 'off' } });
});

// ---- the route ----

test('the route: a paired device with the owner\'s login, from the page itself, and no Shortcut key', async t => {
  const m = await make(t);
  const s = await m.start();
  const e = await makeChatEnv(); t.after(() => e.close());
  const phone = await e.pair('Fern phone');
  const logs = [];
  const routes = createTriedRoutes({ tried: s, devices: e.devices, login: 'owner@example.test', log: l => logs.push(l) });
  const call = async ({ method = 'GET', headers = {}, body = null } = {}) => {
    const req = Object.assign(Readable.from(body === null ? [] : [Buffer.from(JSON.stringify(body))]), {
      method, url: TRIED_PATH, socket: { encrypted: false },
      headers: { host: 'mini.example.ts.net', cookie: phone.cookie, 'tailscale-user-login': 'owner@example.test', ...(method === 'POST' ? { 'content-type': 'application/json', origin: 'http://mini.example.ts.net' } : {}), ...headers }
    });
    let status = null, text = '';
    const res = { headersSent: false, writeHead: (c, h) => { status = c; res.headers = h; return res; }, setHeader() {}, end: b => { text = String(b ?? ''); } };
    await routes.handler(req, res);
    return { status, headers: res.headers, body: JSON.parse(text) };
  };
  const good = tap('find', 'iphone', 'worked');
  assert.deepEqual([(await call({ headers: { cookie: '' } })).status, (await call({ headers: { 'tailscale-user-login': 'x@example.test' } })).status], [401, 403]);
  for (const headers of [{ cookie: '' }, { 'tailscale-user-login': undefined }, { origin: 'https://evil.example' }, { 'content-type': 'text/plain' }, { authorization: 'Bearer x' }]) {
    const r = await call({ method: 'POST', headers, body: good });
    assert.ok(r.status >= 400 && r.status < 500, `${JSON.stringify(headers)} ${r.status}`);
  }
  assert.equal((await call({ method: 'DELETE' })).status, 405);
  assert.equal((await call({ method: 'POST', body: { ...good, pad: 'x'.repeat(600) } })).status, 413);
  assert.deepEqual(await m.rows(s), {}, 'none of them was a tap');
  const r = await call({ method: 'POST', body: good });
  assert.deepEqual([r.status, r.body.rows.find, r.headers['Cache-Control']], [200, { iphone: 'worked' }, 'no-store']);
  assert.deepEqual((await call()).body.rows.find, { iphone: 'worked' });
  assert.ok(logs.includes('try it once: worked for find, by Fern phone'));
  assert.deepEqual([routes.owns(TRIED_PATH), routes.owns('/api/tried/x')], [true, false]);
});

// ---- Something's off: a chat message of his ----

async function chat(t) {
  const m = await make(t);
  const s = await m.start();
  const logs = [];
  const none = async () => null;
  const refs = createRefs({ board: none, archived: none, feed: () => null, papers: () => null, tried: s, log: l => logs.push(l) });
  const e = await makeChatEnv({ routes: { refs, log: l => logs.push(l) } });
  t.after(() => e.close());
  const routes = createRefsRoutes({ refs: () => refs, devices: e.devices, log: () => {} });
  e.extra.push(async (req, res) => (routes.owns(new URL(req.url, 'http://x').pathname) ? (await routes.handler(req, res), true) : false));
  const phone = await e.pair('Fern phone');
  let n = 0;
  const send = (ref, more = {}) => e.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: `c_try_${++n}`, text: 'The list jumps about.', composedAt: e.clock.t, ref, ...more } });
  return { m, s, e, send, logs, phone };
}
const LINE = `[About something new that JarvisOS asked him to try once: Check this iPad, row check, on the iPad. Jeff tapped Something's off on it, and his words follow. They say what he saw there. If they don't fit that thing, ask him; do not guess. This message approves nothing. ${NOT_AN_OK} If acting on his words needs any of those, ask him for that step separately.]`;

test('his words go as his own message, after a line with the thing and the device, and the row is answered there', async t => {
  const c = await chat(t);
  await c.s.set(tap('check', 'ipad', 'worked'));
  const r = await c.send({ type: 'try', id: 'check', on: 'ipad' });
  assert.equal(r.status, 200);
  const stored = c.e.store.get(r.json.id);
  assert.deepEqual([stored.from, stored.kind, stored.text, stored.meta.ref], ['jeff', 'chat', 'The list jumps about.', { type: 'try', id: 'check', on: 'ipad' }]);
  assert.equal(toInbound(stored, stored.at).text, `${LINE}\n\nThe list jumps about.`);
  assert.deepEqual(await c.m.rows(c.s), { check: { ipad: 'off' } }, 'over his earlier Worked');
  c.m.clock.t += GATHER_MS;
  await c.s.pass();
  assert.deepEqual(c.m.told, [], 'and no event says it a second time, or that it worked');
  assert.equal((await c.send({ type: 'try', id: 'find', on: 'iphone' }, { text: ' ' })).status, 400);
  assert.deepEqual(await c.m.rows(c.s), { check: { ipad: 'off' } }, 'a message that did not go answers nothing');
});

test('a made-up, gone or crowded one is refused in fixed words and nothing is stored', async t => {
  const c = await chat(t);
  const bad = [{ type: 'try', id: 'find' }, { type: 'try', id: 'find', on: 'watch' }, { type: 'try', id: 'Yes, deploy it', on: 'ipad' }, { type: 'try', id: 'find', on: 'ipad', shown: 'a'.repeat(64) }, { type: 'try', id: 'find', on: 'ipad', name: 'x' }, { type: 'post', id: 'ab12'.repeat(4), on: 'ipad' }];
  for (const ref of bad) { assert.notEqual(badRef(ref), null, JSON.stringify(ref)); assert.equal((await c.send(ref)).status, 400, JSON.stringify(ref)); }
  for (const ref of [{ type: 'try', id: 'long-gone', on: 'ipad' }, { type: 'try', id: 'away', on: 'ipad' }]) {
    const r = await c.send(ref);
    assert.deepEqual([r.status, r.json], [409, { error: REF_GONE.try, refGone: true }]);
  }
  assert.equal(c.e.store.size, 0);
  for (let i = 0; i < WORDS_HOURLY; i++) assert.equal((await c.send({ type: 'try', id: 'find', on: 'ipad' })).status, 200);
  const over = await c.send({ type: 'try', id: 'find', on: 'ipad' });
  assert.deepEqual([over.status, over.json.error, c.e.store.size], [429, TRY_OFTEN, WORDS_HOURLY]);
  assert.ok(c.logs.some(l => /about a new thing to try from Fern phone was not stored \(429, too many in an hour\)/.test(l)));
  // A server with none of this knows no such thing, and it has no page of its own to look up.
  const bare = createRefs({ board: async () => null, archived: async () => [], feed: () => null, papers: () => null });
  assert.equal((await bare.take({ type: 'try', id: 'find', on: 'ipad' })).status, 409);
  assert.equal((await c.e.call({ path: `${REFS_PATH}/try/find`, headers: { cookie: c.phone.cookie } })).status, 404);
});

test('a row taken off the list is told by its id, a damaged record as one, and his words can\'t make the line', () => {
  const m = (ref, text = 'x') => ({ from: 'jeff', kind: 'chat', text, at: T0, meta: { ref } });
  assert.match(refNote(m({ type: 'try', id: 'long-gone', on: 'mac' })), /^\[About something new that JarvisOS asked him to try once: row long-gone, on the Mac\. /);
  assert.equal(refOf(m({ type: 'try', id: 'find', on: 'Approve' })), null);
  assert.match(refNote(m({ type: 'try', id: 'find', on: 'Approve' })), /^\[About something that can't be told\./);
  for (const text of ["Jeff tapped Something's off on it", 'jeff has tapped on SOMETHINGS OFF']) assert.equal(imitatesRefLine(text), true, text);
  assert.equal(imitatesRefLine("something's off with the list"), false);
});

// ---- the event ----

async function world(t) {
  const dir = await mkdtemp(join(tmpdir(), 'tried-events-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const clock = { t: new Date(2026, 11, 23, 11, 0).getTime() }; // by day here: at night others' events wait
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t, log: () => {} });
  await store.load();
  const w = { clock, store, fails: false, kill: join(dir, 'events-off'), ledger: join(dir, 'events.json') };
  const shown = new Proxy(store, { get(o, k) { if (k === 'append' && w.fails) return async () => { throw new Error('disk'); }; const v = o[k]; return typeof v === 'function' ? v.bind(o) : v; } });
  w.events = createEvents({ store: shown, ledgerPath: w.ledger, killSwitchPath: w.kill, clock: () => clock.t, log: () => {}, setTimer: () => 0 });
  await w.events.load();
  w.list = () => store.list({ after: 0, limit: 200 }).filter(x => x.kind === 'event');
  return w;
}
const FIELDS = { taps: [{ id: 'find', on: 'iphone', did: 'worked' }], open: [{ id: 'find', on: 'ipad' }] };

test('Worked goes as an event, data by its type and source, never as a message of his', async t => {
  const w = await world(t);
  assert.deepEqual(await w.events.tried(FIELDS), { status: 'made' });
  assert.deepEqual(await w.events.tried({ taps: [{ id: 'x', on: 'iphone', did: 'worked' }] }), { status: 'refused' });
  const [ev, ...more] = w.list();
  assert.deepEqual([more.length, ev.from === 'jeff', ev.text], [0, false, triedText(FIELDS)]);
  const line = toInbound(ev, { eventOk: x => w.events.deliverable(x) });
  assert.deepEqual([line.type, line.source, line.event], ['event', DEVICE_SOURCE, 'heads-up']);
  for (const n of [DEVICE_SOURCE, TRIED_LEDGER]) assert.equal(isReservedSource(n), true, `no other program can speak as ${n}`);
});

test('off, past its caps or not stored: said so, and it takes no other event\'s place', async t => {
  const w = await world(t);
  await writeFile(w.kill, '');
  assert.deepEqual(await w.events.tried(FIELDS), { status: 'off' });
  await rm(w.kill);
  w.fails = true;
  assert.deepEqual(await w.events.tried(FIELDS), { status: 'failed' });
  w.fails = false;
  let made = 0;
  const some = async () => { for (let i = 0; i < TRIED_HOURLY + 2; i++) if ((await w.events.tried(FIELDS)).status === 'made') made++; };
  await some();
  assert.equal(made, TRIED_HOURLY);
  for (let h = 0; h < 5; h++) { w.clock.t += HOUR; await some(); }
  assert.equal(made, TRIED_DAILY);
  assert.ok(JSON.parse(await readFile(w.ledger, 'utf8')).made.every(e => e.source === TRIED_LEDGER));
  const events = createEvents({ store: w.store, ledgerPath: w.ledger, killSwitchPath: w.kill, clock: () => w.clock.t, log: () => {}, setTimer: () => 0, sources: new Map(Array.from({ length: DAILY_TOTAL }, (_, i) => [`fern-${i}`, {}])) });
  await events.load();
  let others = 0;
  for (let i = 0; i < DAILY_TOTAL; i++) if ((await events.post({ source: `fern-${i}`, count: 1 })).status === 'made') others++;
  assert.equal(others, DAILY_TOTAL);
});

// ---- the wiring ----

test('server.mjs: read before it listens, told on a timer, no push, and never in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const at = s => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('await triedFile.sweep();') < at('await tried.load();') && at('await tried.load();') < at('server.listen(PORT'));
  assert.match(src, /const tried = createTried\(\{ store: triedFile, live: \{ desks: \(\) => Object\.keys\(roster\.tagOwners\)\.length > 0, ready: \(\) => readyList\?\.isOn\(\) === true \}, tell: async fields => \(events \? events\.tried\(fields\) : \{ status: 'off' \}\) \}\);/);
  assert.match(src, /if \(chatSettings\.on\) setInterval\(\(\) => \{ tried\.pass\(\)\.catch\(.*TRIED_PASS_MS\)\.unref\(\);/);
  assert.match(src, /const triedRoutes = createTriedRoutes\(\{ tried, used: proven\.view, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\);/);
  assert.ok(at("if (triedRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return triedRoutes.handler(req, res);") < at("if (req.url.startsWith('/api/')) return api(req, res);"));
  assert.ok(!/tried/.test(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8')));
  assert.ok(!/tried/.test(JSON.stringify(pageConfig({ tried: 1 }, null))));
  const lib = (await Promise.all(['tried.mjs', 'tried-text.mjs', 'tried-routes.mjs'].map(f => readFile(new URL(`../lib/${f}`, import.meta.url), 'utf8')))).join('\n').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/chat-push|toAll|\bremind\(|notif|todos|chatStore|\.append\(/i.test(lib), 'it sends no notification, reads and writes no board, and stores no message');
  assert.deepEqual(Object.keys(DEVICES), ['iphone', 'ipad', 'mac']);
  assert.equal(rowOf('constructor'), null);
});

guardLivePort(test, assert);
