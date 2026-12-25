// A night card doesn't wait (docs/next/2026-12-25-a-night-card-does-not-wait.md), the server's half: when nobody is here,
// the channel's second number, a card's own limit and window, and what puts a card back to the
// ordinary one. The real store, gate, device store, socket router and page routes, over loopback
// ports, with a stubbed wall clock and a stubbed clock that nobody sets. Every name, id, command
// and time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { EventEmitter } from 'node:events';
import { chmod, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore, PERMISSIONS_FILE } from '../lib/chat-store.mjs';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { createChatRoutes } from '../lib/chat-routes.mjs';
import { createApprovals, shownHash } from '../lib/approvals.mjs';
import { cardId, cardWaits, createApprovalReminders, reminderBody, AWAKE_MS } from '../lib/approval-wait.mjs';
import { createRefusedCards, LINES_MAX, OPEN_MAX, REFUSED_FILE } from '../lib/refused-cards.mjs';
import { ASK_AGAIN_MAX, askAgainNote, askAgainRef } from '../lib/refused-note.mjs';
import { awayLimit, createNightCard, isCardNight, CLOCK_STEP_MS, FRESH_MS, NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR, UNSEEN_MS } from '../lib/night-card.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const SEC = 1e3, MIN = 60e3, HOUR = 60 * MIN;
const LIMIT = 15 * MIN, SHORT = 2 * MIN, OFF = 12 * HOUR + 3 * MIN;
const NIGHT = new Date(2031, 5, 11, 2, 38).getTime();
const at = (h, m = 0, s = 0) => new Date(2031, 5, 11, h, m, s).getTime();

// ---- the second number ----

test('the second number: whole minutes from 2 to 15, only beside a limit, and only when it is the smaller', () => {
  for (const m of [2, 3, 14]) assert.equal(awayLimit(m * MIN, LIMIT), m * MIN, `${m} min`);
  assert.equal(awayLimit(15 * MIN, 20 * MIN), 15 * MIN);
  for (const v of [undefined, null, 0, -SHORT, MIN, 16 * MIN, SHORT + 1, SHORT + SEC, 2, '120000', NaN, Infinity, true, [SHORT], { ms: SHORT }]) assert.equal(awayLimit(v, 240 * MIN), null, String(v));
  assert.equal(awayLimit(SHORT, null), null, 'the channel refuses no card at all');
  // The smaller wins: one that is not under the ordinary limit shortens nothing.
  assert.equal(awayLimit(5 * MIN, 5 * MIN), null);
  assert.equal(awayLimit(10 * MIN, 5 * MIN), null);
  assert.equal(awayLimit(4 * MIN, 5 * MIN), 4 * MIN);
});

// ---- when nobody is here ----

const phone = (seen, extra = {}) => ({ id: 'aaaaaaaaaaaaaaaa', lastSeenAt: seen, push: true, revokedAt: null, ...extra });
// `up`: how long the server has been up, on the clock that nobody sets.
function look({ wall = NIGHT, devices = [phone(NIGHT - 3 * HOUR)], streams = {}, up = 2 * HOUR, ...more } = {}) {
  const c = { wall: wall - up, mono: 1000 };
  const n = createNightCard({ devices: () => devices, lastStream: id => streams[id] ?? null, now: () => c.wall, mono: () => c.mono, ...more });
  c.wall += up; c.mono += up;
  return Object.assign(n, { c });
}

test('the hours: 10:59 and 11:00 PM, 6:59 and 7:00 AM', () => {
  const seen = [phone(at(0) - 24 * HOUR)];
  for (const [t, is] of [[at(22, 59, 59), false], [at(23), true], [at(23, 59), true], [at(0), true], [at(6, 59, 59), true], [at(7), false], [at(12), false], [at(22), false]]) {
    assert.equal(isCardNight(t), is, new Date(t).toString());
    assert.equal(look({ wall: t, devices: seen }).nobodyHere(), is, new Date(t).toString());
  }
  assert.deepEqual([NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR], [23, 7]);
});

test('the hours are the server\'s own, in two time zones, and on the days the clocks change', () => {
  const was = process.env.TZ;
  try {
    for (const [zone, utc, is] of [
      ['America/New_York', '2031-06-11T02:59:59Z', false], ['America/New_York', '2031-06-11T03:00:00Z', true],
      ['America/New_York', '2031-06-11T10:59:59Z', true], ['America/New_York', '2031-06-11T11:00:00Z', false],
      ['Asia/Tokyo', '2031-06-11T13:59:59Z', false], ['Asia/Tokyo', '2031-06-11T14:00:00Z', true],
      ['Asia/Tokyo', '2031-06-11T21:59:59Z', true], ['Asia/Tokyo', '2031-06-11T22:00:00Z', false],
      // Back an hour on 2 November (1 AM comes twice), on an hour on 9 March (2 AM never comes).
      ['America/New_York', '2031-11-02T05:30:00Z', true], ['America/New_York', '2031-11-02T06:30:00Z', true],
      ['America/New_York', '2031-11-02T11:59:59Z', true], ['America/New_York', '2031-11-02T12:00:00Z', false],
      ['America/New_York', '2031-03-09T06:59:59Z', true], ['America/New_York', '2031-03-09T07:00:00Z', true],
      ['America/New_York', '2031-03-09T10:59:59Z', true], ['America/New_York', '2031-03-09T11:00:00Z', false]
    ]) {
      process.env.TZ = zone;
      const t = Date.parse(utc);
      assert.equal(look({ wall: t, devices: [phone(t - 5 * HOUR)] }).nobodyHere(), is, `${zone} ${utc}`);
      // The change itself is no time that passed: a device in use 29 minutes ago is still here.
      assert.equal(look({ wall: t, devices: [phone(t - 29 * MIN)] }).nobodyHere(), false, `${zone} ${utc}`);
    }
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test('a device in use 29 minutes ago is here, one 31 minutes ago is not; the record may trail the use by a minute', () => {
  assert.equal(AWAKE_MS, 30 * MIN);
  const ago = (ms, extra) => look({ devices: [phone(NIGHT - ms)], ...extra }).nobodyHere();
  assert.equal(ago(29 * MIN), false);
  assert.equal(ago(30 * MIN + 59 * SEC), false, 'it may have been in use 29 min 59 s ago');
  assert.equal(ago(31 * MIN), true);
  // One of two is enough to be here.
  assert.equal(look({ devices: [phone(NIGHT - 3 * HOUR), phone(NIGHT - 29 * MIN, { id: 'b' })] }).nobodyHere(), false);
  assert.equal(look({ devices: [phone(NIGHT - 3 * HOUR), phone(NIGHT - 31 * MIN, { id: 'b' })] }).nobodyHere(), true);
  // An open Chat tab, and one that closed a while ago.
  const id = phone(0).id;
  assert.equal(ago(5 * HOUR, { streams: { [id]: 'open' } }), false);
  assert.equal(ago(5 * HOUR, { streams: { [id]: NIGHT - 29 * MIN } }), false);
  assert.equal(ago(5 * HOUR, { streams: { [id]: NIGHT - 31 * MIN } }), true);
  assert.equal(ago(29 * MIN, { streams: { [id]: NIGHT - 5 * HOUR } }), false, 'the Chat tab closed long ago, and the Overview was read since');
});

test('the Mac mini\'s own page, a device with no notifications and a revoked one never count as somebody', () => {
  const away = phone(NIGHT - 5 * HOUR);
  const mini = phone(NIGHT - SEC, { id: 'mini', push: false });
  assert.equal(look({ devices: [away, mini], streams: { mini: 'open' } }).nobodyHere(), true);
  assert.equal(look({ devices: [away, phone(NIGHT - SEC, { id: 'old', revokedAt: NIGHT - HOUR })], streams: { old: 'open' } }).nobodyHere(), true);
  // With no other device there is nothing to go by.
  assert.equal(look({ devices: [mini] }).nobodyHere(), false);
  assert.equal(look({ devices: [phone(NIGHT - 5 * HOUR, { revokedAt: NIGHT - HOUR })] }).nobodyHere(), false);
  assert.equal(look({ devices: [] }).nobodyHere(), false);
});

test('the phone he counts, once its notifications have ended: he may be on it, so somebody may be here', () => {
  const pad = phone(NIGHT - 5 * HOUR, { id: 'pad' }), his = extra => phone(NIGHT - 5 * HOUR, { push: false, ...extra });
  const id = his().id;
  assert.equal(look({ devices: [pad, his()], counted: () => [id] }).nobodyHere(), false);
  assert.equal(look({ devices: [pad, his()], counted: () => [] }).nobodyHere(), true, 'one he does not count, as before');
  assert.equal(look({ devices: [pad, his({ push: true })], counted: () => [id] }).nobodyHere(), true, 'one that takes them is asked for its use');
  assert.equal(look({ devices: [pad, his({ revokedAt: NIGHT - HOUR })], counted: () => [id] }).nobodyHere(), true);
  assert.equal(look({ devices: [pad], counted: () => [id] }).nobodyHere(), true, 'no longer paired');
  for (const counted of [() => { throw new Error('x'); }, () => null]) assert.equal(look({ counted }).nobodyHere(), false);
});

test('a clock that was set is logged only while the shorter limit is on offer, and counts either way', () => {
  for (const offered of [false, true]) {
    const log = [], n = look({ offered: () => offered, log: l => log.push(l) });
    n.c.wall += HOUR; n.look();
    assert.equal(n.nobodyHere(), false);
    assert.deepEqual(log.map(l => l.slice(0, 23)), offered ? ['chat: the clock was set'] : []);
  }
});

test('every doubt means that somebody may be here', () => {
  for (const seen of [null, undefined, NaN, '0', NIGHT + SEC, NIGHT + 24 * HOUR]) assert.equal(look({ devices: [phone(seen)] }).nobodyHere(), false, String(seen));
  for (const s of ['closed', NaN, NIGHT + MIN, {}]) assert.equal(look({ streams: { [phone(0).id]: s } }).nobodyHere(), false, String(s));
  for (const devices of [null, {}, [null], [phone(NIGHT - HOUR), null]]) assert.equal(look({ devices }).nobodyHere(), false);
  const parts = { now: () => NIGHT, mono: () => 0 };
  assert.equal(createNightCard({ ...parts, devices: () => { throw new Error('x'); }, lastStream: () => null }).nobodyHere(), false);
  const n = look(); assert.equal(n.nobodyHere(), true);
  const t = look({ streams: new Proxy({}, { get() { throw new Error('x'); } }) });
  assert.equal(t.nobodyHere(), false);
});

test('a server that has just started can\'t know, and neither can one whose clock was set', () => {
  assert.equal(look({ up: UNSEEN_MS - 1 }).nobodyHere(), false, 'when a stream closed is not on file');
  assert.equal(look({ up: UNSEEN_MS }).nobodyHere(), true);
  for (const jump of [2 * HOUR, -2 * HOUR, CLOCK_STEP_MS + 1, -CLOCK_STEP_MS - 1]) {
    const n = look();
    assert.equal(n.nobodyHere(), true);
    n.c.wall += jump;
    n.look();
    assert.equal(n.nobodyHere(), false, `${jump}`);
    n.c.wall += UNSEEN_MS - 1; n.c.mono += UNSEEN_MS - 1;
    assert.equal(n.nobodyHere(), false, `${jump}`);
    n.c.wall += 1; n.c.mono += 1;
    assert.equal(n.nobodyHere(), true, `${jump}`);
  }
  // Two clocks that drift, a little at each look, are no clock that was set.
  const slow = look();
  for (let i = 0; i < 60; i++) { slow.c.wall += MIN + SEC; slow.c.mono += MIN; slow.look(); }
  assert.equal(slow.nobodyHere(), true);
  const bad = look(); bad.c.mono = NaN;
  assert.equal(bad.nobodyHere(), false);
});

// ---- the whole way ----

const HOST = 'jos.example.test', COMMAND = 'count-things --all', PREVIEW = JSON.stringify({ command: COMMAND });
const CHANNEL = { pid: 4301, startedAt: NIGHT - 5 * HOUR };
const NEW = { version: '0.4.18', permHoldMs: LIMIT, awayHoldMs: SHORT };
const TODAY = { version: '0.4.17', permHoldMs: LIMIT };
const call = (port, method, path, body, headers = {}) => new Promise((ok, no) => {
  const raw = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const q = request({ host: '127.0.0.1', port, method, path, headers: { ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': raw.length } : {}), ...headers } }, s => { let t = ''; s.on('data', c => { t += c; }); s.on('end', () => ok({ status: s.statusCode, text: t, json: t === '' ? null : JSON.parse(t) })); });
  q.on('error', no); q.end(raw ?? undefined);
});

async function world({ dir = null, clock = { wall: NIGHT - 2 * HOUR, mono: 1000 }, channel = NEW, night = true } = {}) {
  const folder = dir ?? await mkdtemp(join(tmpdir(), 'night-card-'));
  const now = () => clock.wall;
  const log = [], events = [];
  const store = createChatStore({ dir: join(folder, 'chat'), now, log: l => log.push(l) });
  await store.load();
  const devices = createDeviceStore({ path: join(folder, 'devices.json'), now });
  await devices.load();
  const approvals = createApprovals({ mode: 'on', rules: 'parity', killPath: join(folder, 'off'), home: '/home/owner', cards: store, isLead: () => true, now });
  store.setRelayMode(() => 'allow');
  store.subscribe(e => events.push({ type: e.type, id: e.request?.requestId, redraw: e.redraw === true }));
  let routes = null, real = 0, extra = null;
  // As server.mjs puts it together. The list says which device takes notifications: the phone alone.
  const card = createNightCard({ devices: () => devices.list().map(d => ({ ...d, push: d.name === 'phone' })), lastStream: id => routes.lastStream(id), now, mono: () => clock.mono, log: l => log.push(l) });
  const socket = createSocketRouter({ store, now, log: l => log.push(l), approvals, verifyRestart: async () => ({ ok: true, startedAt: CHANNEL.startedAt }), verifyEveryHello: true, ...(night ? { nobodyHere: () => { real++; extra?.(); return card.nobodyHere(); } } : {}) });
  routes = createChatRoutes({ store, devices, socket, config: { allowedHosts: [HOST] }, now, log: l => log.push(l), approvals });
  const servers = [createServer((q, s) => socket.handler(q, s)), createServer((q, s) => routes.handler(q, s))];
  for (const x of servers) await new Promise(ok => x.listen(0, '127.0.0.1', ok));
  const [sp, wp] = servers.map(x => x.address().port);
  let token = null;
  const w = {
    dir: folder, clock, store, log, events, devices, socket, cookies: {}, port: sp,
    get asked() { return real; }, set during(fn) { extra = fn; }, get token() { return token; },
    pass(ms) { for (let left = ms; left > 0; left -= MIN) { const n = Math.min(MIN, left); clock.wall += n; clock.mono += n; card.look(); store.noteChannelAlive(); } },
    set(ms) { clock.wall += ms; },
    channel: (path, body, headers = null) => call(sp, 'POST', path, body, headers ?? (token ? { [SESSION_HEADER]: token } : {})),
    async hello(what = NEW, who = CHANNEL) { const r = await w.channel('/v1/hello', { ...who, relay: 'allow', test: false, ...what }); assert.equal(r.status, 200, r.text); token = r.json.token; return r; },
    body: (requestId, relayedAt = clock.wall, more = {}) => ({ requestId, tool: 'Bash', description: 'Count the invented things', inputPreview: PREVIEW, relayedAt, ...more }),
    async ask(requestId, relayedAt = clock.wall, more = {}) { const r = await w.channel('/v1/permission-request', w.body(requestId, relayedAt, more)); assert.equal(r.status, 200, r.text); return r; },
    refuse: (requestId, relayedAt, limitMs = SHORT, more = {}) => w.channel('/v1/permission-refused', { requestId, reason: 'unanswered', refusedAt: relayedAt + limitMs, relayedAt, limitMs, restored: false, ...more }),
    async pair(name) {
      const st = await devices.start(name); await devices.approve(st.code, { by: 'test' });
      const got = await devices.status(`${PAIR_COOKIE_NAME}=${st.pairToken}`);
      await devices.setApprover(devices.list().find(d => d.name === name).id, true);
      w.cookies[name] = `${COOKIE_NAME}=${got.token}`;
    },
    page: (method, path, body, device = 'phone') => call(wp, method, path, body, { Host: HOST, ...(method === 'POST' ? { Origin: `https://${HOST}` } : {}), Cookie: w.cookies[device] }),
    // Read as the mini's page does, which counts for nobody.
    status: async (device = 'mini') => (await w.page('GET', '/api/chat/status', undefined, device)).json,
    tap: (requestId, behavior = 'allow') => w.page('POST', `/api/chat/permission/${requestId}`, { behavior, shown: shownHash('Bash', 'Count the invented things', PREVIEW) }),
    async stop() { await store.flushPermissions(); await store.flushRefused(); for (const x of servers) { x.closeAllConnections(); await new Promise(ok => x.close(ok)); } }
  };
  if (dir === null) { await w.pair('phone'); await w.pair('mini'); w.pass(2 * HOUR); }
  if (channel) await w.hello(channel);
  return w;
}
const run = (name, fn, opts) => test(name, async () => {
  let w = await world(opts);
  try {
    await fn(w, async () => { const was = w; await was.stop(); w = await world({ dir: was.dir, clock: was.clock, channel: null }); w.cookies = was.cookies; return w; });
  } finally { await w.stop().catch(() => {}); await rm(w.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
});
const times = p => [p.refusesAt - p.relayedAt, p.expiresAt - p.relayedAt, p.away === true];
const ORDINARY = [LIMIT, LIMIT - MIN, false], SHORTER = [SHORT, SHORT - MIN, true];

run('with today\'s channel nothing is any different: the answer, the card, the status, the log, letter for letter', async w => {
  // The same night, over a router that was never given the question.
  const old = await world({ channel: TODAY, night: false });
  try {
    const seen = [];
    for (const x of [w, old]) {
      const r = await x.ask('ozbmq');
      assert.deepEqual(Object.keys(r.json), ['requestId', 'state', 'openedAt']);
      const s = await x.status();
      x.pass(2 * MIN);
      const waits = cardWaits(x.store.closablePermissions(), { threadsOf: () => null, pastOf: () => false, leadName: 'Inventlead', typeOf: () => null, rosterName: () => null, sessionAt: x.store.permissionSessionAt });
      await x.store.flushPermissions();
      const file = JSON.parse(await readFile(join(x.dir, 'chat', PERMISSIONS_FILE), 'utf8'));
      const plain = v => JSON.stringify(v).replace(/"(?:messageId|epoch|id)":"[^"]*"/g, '"id":"x"');
      seen.push([r.text, plain({ ...s, device: null }), plain(waits), plain(file.cards), x.log.join('\n')]);
      assert.deepEqual(times(s.openPermission), ORDINARY);
      x.pass(12 * MIN - 1);
      assert.equal((await x.tap('ozbmq')).status, 200, 'answered up to a minute before');
    }
    assert.deepEqual(seen[0], seen[1]);
    assert.equal(w.asked, 0, 'the question is not even asked');
    assert.doesNotMatch(seen[0].join('\n'), /away|nightCard|night/);
  } finally { await old.stop(); await rm(old.dir, { recursive: true, force: true }); }
}, { channel: TODAY });

for (const [name, what] of [['0', { awayHoldMs: 0 }], ['1 minute', { awayHoldMs: MIN }], ['16 minutes', { awayHoldMs: 16 * MIN }], ['no whole minute', { awayHoldMs: SHORT + 1 }], ['text', { awayHoldMs: '120000' }], ['a number not under the ordinary one', { awayHoldMs: LIMIT }], ['a channel that refuses no card', { permHoldMs: OFF }], ['a channel too old to refuse one', { version: '0.4.15' }]]) {
  run(`a second number that is no use (${name}): no field in the answer, and the ordinary time`, async w => {
    const r = await w.ask('ozbmq');
    assert.deepEqual(Object.keys(r.json), ['requestId', 'state', 'openedAt']);
    const s = await w.status();
    assert.ok(!('nightCard' in s) && !('away' in s.openPermission));
    assert.equal(w.asked, 0);
    assert.equal(s.openPermission.refusesAt ?? null, what.permHoldMs === OFF || what.version ? null : s.openPermission.relayedAt + LIMIT);
  }, { channel: { ...NEW, ...what } });
}

run('a night card with nobody here: away, two minutes, one to answer in here, and every place says that time', async w => {
  const t = w.clock.wall;
  const r = await w.ask('ozbmq');
  assert.deepEqual(r.json, { requestId: 'ozbmq', state: 'open', openedAt: t, away: true });
  let s = await w.status();
  assert.deepEqual(times(s.openPermission), SHORTER);
  assert.equal(s.cardLimit, LIMIT, 'the ordinary limit is what it was');
  assert.deepEqual(s.nightCard, { limitMs: SHORT, from: 23, until: 7 });
  const waits = cardWaits(w.store.closablePermissions(), { threadsOf: () => null, pastOf: () => false, leadName: 'Inventlead', typeOf: () => null, rosterName: () => null, sessionAt: w.store.permissionSessionAt });
  assert.equal(waits[0]?.refusesAt ?? w.store.closablePermissions()[0].refusesAt, t + SHORT);
  assert.match(reminderBody([{ since: t, who: 'Inventlead', refusesAt: w.store.closablePermissions()[0].refusesAt }], t + SEC, { card: true }), / It refuses itself at 2:40 am\./);
  w.pass(MIN - 1);
  assert.equal((await w.status()).openPermissions, 1, 'the last moment');
  w.pass(1);
  s = await w.status();
  assert.deepEqual([s.openPermissions, w.store.permission('ozbmq').state], [0, 'expired']);
  assert.deepEqual([(await w.tap('ozbmq')).status, w.store.permission('ozbmq').state], [409, 'expired']);
  w.pass(MIN);
  assert.equal((await w.refuse('ozbmq', t)).status, 200);
  assert.equal(w.store.permission('ozbmq').state, 'refused');
  s = await w.status();
  assert.deepEqual(s.refused.map(x => [x.minutes, x.away]), [[2, true]]);
  await w.store.flushRefused();
  assert.equal(JSON.parse(await readFile(join(w.dir, 'chat', REFUSED_FILE), 'utf8')).cards[0].away, true, 'the line says why also after a restart');
  assert.ok(w.log.includes('chat: at night, with no device in use, the channel refuses one within 2 min'));
  assert.ok(w.log.includes('chat: card ozbmq came with no device in use at night: the channel refuses it after 2 min'));
});

run('he comes back while it waits: he answers as ever, that card keeps its time, and the next one is ordinary', async w => {
  await w.ask('ozbmq');
  w.pass(50 * SEC);
  assert.equal((await w.page('GET', '/api/chat/status')).status, 200); // the phone, in his hand
  assert.deepEqual(times((await w.status()).openPermission), SHORTER);
  const next = await w.ask('ozbmr');
  assert.equal(next.json.away, false);
  assert.equal((await w.tap('ozbmq')).status, 200);
  assert.equal(w.store.permission('ozbmq').state, 'allowed');
  assert.deepEqual(times((await w.status()).openPermission), ORDINARY);
  w.pass(29 * MIN);
  assert.equal((await w.ask('ozbms')).json.away, false, 'half an hour since the phone, less a minute');
  w.pass(2 * MIN);
  assert.equal((await w.ask('ozbmt')).json.away, true);
});

run('two cards: each has its own limit, and one refusal ends only its own', async w => {
  const t = w.clock.wall;
  await w.ask('ozbmq');
  w.pass(30 * SEC);
  await w.ask('ozbmr');
  assert.deepEqual(['ozbmq', 'ozbmr'].map(id => w.store.publicPermission(w.store.permission(id)).refusesAt), [t + SHORT, t + 30 * SEC + SHORT]);
  w.pass(90 * SEC);
  await w.refuse('ozbmq', t);
  assert.deepEqual(['ozbmq', 'ozbmr'].map(id => w.store.permission(id).state), ['refused', 'expired']);
});

run('nothing the page, the body or the channel says makes a card short', async w => {
  await w.page('GET', '/api/chat/status'); // the phone is here
  for (const [id, more] of [['ozbmq', { away: true }], ['ozbmr', { awayHoldMs: SHORT, limitMs: SHORT }], ['ozbms', { nobodyHere: true, devices: [] }]]) {
    assert.equal((await w.ask(id, undefined, more)).json.away, false, id);
    assert.deepEqual(times(w.store.publicPermission(w.store.permission(id))), ORDINARY);
  }
  await w.hello({ ...NEW, away: true, nobodyHere: true });
  assert.equal((await w.ask('ozbmt')).json.away, false);
});

run('a card that was held up on its way has the ordinary time: its two minutes may be over', async w => {
  const t = w.clock.wall;
  assert.equal(FRESH_MS, 10 * SEC);
  assert.equal((await w.ask('ozbmq', t - FRESH_MS)).json.away, true);
  assert.equal((await w.ask('ozbmr', t - FRESH_MS - 1)).json.away, false);
  assert.equal((await w.ask('ozbms', t + SEC)).json.away, false, 'a time ahead of this clock');
  assert.equal((await w.ask('ozbmt', null)).json.away, false, 'no time at all');
});

run('any hello puts the waiting card back to the ordinary time, from the same start, on every page', async w => {
  const t = w.clock.wall;
  await w.ask('ozbmq');
  w.pass(40 * SEC);
  const n = w.events.length;
  await w.hello(NEW); // the same words again
  assert.deepEqual(w.events.slice(n), [{ type: 'permission', id: 'ozbmq', redraw: true }], 'sent again once, and as no new card');
  let p = (await w.status()).openPermission;
  assert.deepEqual([p.relayedAt, ...times(p)], [t, ...ORDINARY]);
  w.pass(5 * MIN);
  assert.equal((await w.tap('ozbmq')).status, 200, 'answered after its two minutes');
  // The second number goes, or the whole rule: the card follows as it does without this build.
  await w.ask('ozbmr'); // (the phone was here a moment ago)
  w.pass(40 * MIN);
  for (const [id, what, want] of [['ozbms', TODAY, ORDINARY], ['ozbmt', { ...NEW, permHoldMs: 30 * MIN }, [30 * MIN, 29 * MIN, false]], ['ozbmu', { ...NEW, permHoldMs: OFF }, [NaN, 12 * HOUR, false]]]) {
    await w.hello(NEW);
    assert.equal((await w.ask(id)).json.away, true, id);
    await w.hello(what);
    assert.deepEqual(times(w.store.publicPermission(w.store.permission(id))), want, id);
  }
});

run('a hello in the card\'s last minute: too late to answer here still, and the time it says is the one it has', async w => {
  await w.ask('ozbmq');
  w.pass(70 * SEC);
  await w.hello(NEW);
  const p = w.store.publicPermission(w.store.permission('ozbmq'));
  assert.deepEqual([p.state, p.refusesAt - p.relayedAt, p.away], ['expired', LIMIT, undefined]);
});

run('this server restarts while a short card waits: it comes back with the ordinary time', async (w, restart) => {
  const t = w.clock.wall;
  await w.ask('ozbmq');
  await w.store.flushPermissions();
  assert.equal(JSON.parse(await readFile(join(w.dir, 'chat', PERMISSIONS_FILE), 'utf8')).cards[0].windowMs, LIMIT - MIN, 'on file it has no short time');
  w.pass(90 * SEC); // longer than its short window
  w = await restart();
  await w.hello(NEW);
  assert.deepEqual(w.store.restoringPermissions().map(r => r.requestId), ['ozbmq']);
  w.store.settleRestored(new Map([['ozbmq', true]]));
  const p = (await w.status()).openPermission;
  assert.deepEqual([p.relayedAt, ...times(p)], [t, ...ORDINARY]);
  // It posts the card again: that is the same card, and not a short one.
  assert.deepEqual([(await w.ask('ozbmq', t)).json.state, (await w.ask('ozbmq', t)).json.away], ['restored', false]);
  // And for half an hour nothing is short: when the phone's page closed is not known.
  assert.equal((await w.ask('ozbmr')).json.away, false);
  w.pass(UNSEEN_MS);
  assert.equal((await w.ask('ozbms')).json.away, true);
});

run('the channel restarts: its cards end, and none keeps a time', async w => {
  await w.ask('ozbmq');
  assert.equal((await w.channel('/v1/bye', {})).status, 200);
  assert.equal(w.store.permission('ozbmq').state, 'expired');
  // One the channel held over its restart is refused after the ordinary limit, and its line claims nothing of who was here.
  await w.hello(NEW, { pid: 4302, startedAt: CHANNEL.startedAt });
  await w.refuse('ozbmq', NIGHT, LIMIT, { restored: true });
  const [l] = (await w.status()).refused;
  assert.deepEqual([l.as, l.minutes, l.away], ['restart', 15, undefined]);
});

run('the clock is set while the server runs: no short card for half an hour', async w => {
  w.set(HOUR);
  assert.equal((await w.ask('ozbmq')).json.away, false);
  w.pass(UNSEEN_MS);
  assert.equal((await w.ask('ozbmr')).json.away, true);
});

run('the same request posted twice: the second answer is "not away", and the card has the ordinary time', async w => {
  assert.equal((await w.ask('ozbmq')).json.away, true);
  const first = w.store.permission('ozbmq');
  const again = await w.ask('ozbmq');
  assert.deepEqual([again.json.state, again.json.away], ['repeat', false]);
  assert.deepEqual([first.away, first.refuses, first.windowMs], [false, LIMIT, LIMIT - MIN]);
  assert.deepEqual(times(w.store.publicPermission(w.store.permission('ozbmq'))), ORDINARY);
});

run('a hello while the card is being written, and one just before it: neither leaves it short', async w => {
  // Between the token's check and the card, another hello is answered: this post's answer is from before it.
  const headers = { [SESSION_HEADER]: w.token };
  const raw = Buffer.from(JSON.stringify(w.body('ozbmq')));
  const sent = new Promise((ok, no) => {
    const q = request({ host: '127.0.0.1', port: w.port, method: 'POST', path: '/v1/permission-request', headers: { 'Content-Type': 'application/json', 'Content-Length': raw.length, ...headers } }, s => { let t = ''; s.on('data', c => { t += c; }); s.on('end', () => ok(JSON.parse(t))); });
    q.on('error', no);
    q.write(raw.subarray(0, 10));
    setTimeout(() => w.hello(NEW).then(() => q.end(raw.subarray(10)), no), 60);
  });
  assert.deepEqual([(await sent).away, w.store.permission('ozbmq').away], [false, undefined]);
  // And in the middle of the card's own write.
  const p = w.store.openPermission({ ...w.body('ozbmr') }, { nobodyHere: () => true });
  w.store.setPermissionHold(LIMIT, { refuses: LIMIT, away: SHORT });
  assert.deepEqual(times(w.store.publicPermission(await p)), ORDINARY);
});

run('an answer that never got to the channel: the card has the ordinary time here too', async w => {
  const raw = JSON.stringify(w.body('ozbmq'));
  let s = null;
  const gone = new Promise(ok => { w.during = () => { s.destroy(); ok(); }; });
  s = connect(w.port, '127.0.0.1', () => s.write(`POST /v1/permission-request HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n${SESSION_HEADER}: ${w.token}\r\nContent-Length: ${Buffer.byteLength(raw)}\r\n\r\n${raw}`));
  s.on('error', () => {});
  await gone;
  w.during = null;
  for (let i = 0; i < 100 && w.store.permission('ozbmq')?.away !== false; i++) await new Promise(ok => setTimeout(ok, 10));
  assert.deepEqual(times(w.store.publicPermission(w.store.permission('ozbmq'))), ORDINARY);
});

run('the connection ends with the answer half written: the ordinary time; written whole, the short one stays', async w => {
  for (const [id, whole] of [['ozbmq', false], ['ozbmr', true]]) {
    const q = Object.assign(Readable.from([Buffer.from(JSON.stringify(w.body(id)))]), { method: 'POST', url: '/v1/permission-request', headers: { 'content-type': 'application/json', [SESSION_HEADER]: w.token } });
    let text = '';
    const s = Object.assign(new EventEmitter(), { destroyed: false, writableFinished: false, headersSent: false, setHeader() {}, writeHead() { return s; }, end(t) { text = String(t); s.writableFinished = whole; s.emit('close'); } });
    await w.socket.handler(q, s);
    assert.equal(JSON.parse(text).away, true, id);
    assert.deepEqual(times(w.store.publicPermission(w.store.permission(id))), whole ? SHORTER : ORDINARY, id);
  }
});

run('a card that can\'t be written is refused to the channel, which keeps the ordinary limit, and so does this side', async w => {
  await w.ask('ozbmq');
  const dir = join(w.dir, 'chat'), [file] = (await readdir(dir)).filter(n => n.startsWith('messages-'));
  await chmod(join(dir, file), 0o400);
  try {
    assert.equal((await w.channel('/v1/permission-request', w.body('ozbmr'))).status, 400);
    assert.deepEqual(times(w.store.publicPermission(w.store.permission('ozbmr'))), ORDINARY);
  } finally { await chmod(join(dir, file), 0o600); }
});

// `n` cards that came and refused themselves, two minutes apart.
const refuseMany = async (w, n, name = 'c') => {
  for (let i = 0; i < n; i++) {
    const t = w.clock.wall, id = `${name}${i}`;
    assert.equal((await w.ask(id)).json.away, true, id);
    w.pass(SHORT);
    assert.equal((await w.refuse(id, t)).status, 200);
  }
};
run('a night of more cards than a line lists: none is dropped unsaid, over a restart too, and one tap ends them all', async (w, restart) => {
  const first = w.clock.wall + SHORT;
  await refuseMany(w, LINES_MAX);
  let s = await w.status();
  assert.equal(s.refused.length, LINES_MAX);
  assert.ok(!('refusedOlder' in s), 'all of them listed');
  await refuseMany(w, 12, 'd');
  const last = w.clock.wall;
  const check = x => {
    assert.equal(x.refused.length, LINES_MAX);
    assert.deepEqual({ ...x.refusedOlder, key: null }, { count: 12, first, last: first + 11 * SHORT, key: null, away: true, plain: true, sure: false });
    assert.equal(x.refused[0].refusedAt, first + 12 * SHORT);
    assert.equal(x.refused.at(-1).refusedAt, last);
  };
  s = await w.status(); check(s);
  // The channel says the oldest again: still one card.
  await w.refuse('c0', first - SHORT); check(await w.status());
  w = await restart(); check(await w.status());
  await w.hello();
  const cards = s.refused.map(r => ({ id: r.id, relayedAt: r.relayedAt })), older = { key: s.refusedOlder.key, last: s.refusedOlder.last };
  const post = body => w.page('POST', '/api/chat/refused', { act: 'ask', cards, composedAt: w.clock.wall, ...body });
  for (const bad of [{ key: 'x', last: older.last }, { key: older.key }, 7, [], { key: older.key, last: '1' }]) assert.equal((await post({ older: bad })).status, 400);
  assert.equal((await post({ older })).status, 200);
  s = await w.status();
  assert.ok(!('refused' in s) && !('refusedOlder' in s));
  const sent = JSON.parse((await readFile(join(w.dir, 'chat', (await readdir(join(w.dir, 'chat'))).find(n => n.startsWith('messages-'))), 'utf8')).trim().split('\n').findLast(l => l.includes('"refused"') && l.includes('"count"')));
  const msg = sent.message ?? sent;
  assert.deepEqual([msg.meta.ref.count, msg.meta.ref.cards.length, msg.meta.ref.first], [62, ASK_AGAIN_MAX, first]);
  const note = askAgainNote(msg);
  assert.ok(note.includes(`, and 52 older, the first of them refused ${new Date(first).toISOString()}: this message has no ids for those, so it can't say which they were.`), note);
});

run('a tap ends only what its line counted: with other cards among the older ones they stay, and are listed next', async w => {
  await refuseMany(w, LINES_MAX + 3);
  const s = await w.status();
  const cards = s.refused.map(r => ({ id: r.id, relayedAt: r.relayedAt })), older = { key: s.refusedOlder.key, last: s.refusedOlder.last };
  // One the server hears of only now, with a time before those: he has not seen it.
  await w.refuse('late1', older.last - 3 * MIN, SHORT);
  // Two that came since push two listed ones out: those he did see.
  await refuseMany(w, 2, 'n');
  const tap = () => w.page('POST', '/api/chat/refused', { act: 'leave', cards, older, composedAt: w.clock.wall });
  assert.equal((await tap()).status, 200);
  assert.deepEqual((await w.status()).refused.map(r => r.id).sort(), ['c0', 'c1', 'c2', 'late1', 'n0', 'n1']);
});

run('cards that come after the line was drawn do not keep a tap from ending the ones it counted', async w => {
  await refuseMany(w, LINES_MAX + 3);
  const s = await w.status();
  await refuseMany(w, 2, 'n');
  await w.page('POST', '/api/chat/refused', { act: 'leave', cards: s.refused.map(r => ({ id: r.id, relayedAt: r.relayedAt })), older: { key: s.refusedOlder.key, last: s.refusedOlder.last }, composedAt: w.clock.wall });
  assert.deepEqual((await w.status()).refused.map(r => r.id), ['n0', 'n1']);
});

test('the first time is in the message only for a night\'s short cards, or ones the line only counted', () => {
  const many = (n, away) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, relayedAt: NIGHT + i, refusedAt: NIGHT + SHORT + i, away }));
  assert.equal(askAgainRef(many(11, true)).first, NIGHT + SHORT);
  assert.equal(askAgainRef(many(60, false), { counted: true }).first, NIGHT + SHORT);
  for (const r of [askAgainRef(many(11, false)), askAgainRef(many(10, true), { counted: true })]) assert.ok(!('first' in r));
});

test('a short card gets no reminder; one with the ordinary limit, or back to it, gets its own', async () => {
  const sent = [], short = new Set(), p = { requestId: 'ozbmq', relayedAt: NIGHT };
  const r = createApprovalReminders({ short: id => short.has(id), push: async b => { sent.push(b); return { tried: 1, reached: 1, counted: 1 }; }, log: () => {} });
  const wait = [{ key: `card:${p.requestId}`, requestId: p.requestId, since: NIGHT, who: 'Inventlead', run: null, own: true, tool: 'Bash' }];
  short.add(cardId(p));
  await r.step(wait, NIGHT + MIN); await r.step(wait, NIGHT + 11 * MIN);
  assert.equal(sent.length, 0);
  short.clear();
  await r.step(wait, NIGHT + 12 * MIN);
  assert.equal(sent.length, 1);
});

test('past what the file keeps, a word is not taken and the log says so', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'night-full-')), path = join(dir, REFUSED_FILE), log = [];
  try {
    const word = i => ({ id: `c${i}`, relayedAt: NIGHT + i * MIN, refusedAt: NIGHT + i * MIN + SHORT, limitMs: SHORT, unanswered: true, restored: false });
    const r = createRefusedCards({ path, now: () => NIGHT + 90 * 24 * HOUR, log: l => log.push(l) });
    for (let i = 0; i < OPEN_MAX; i++) r.add(word(i), { away: true, tool: 'mcp__invented__a_tool_with_a_long_name', run: 'A name of forty letters, or nearly that' });
    const over = r.add(word(OPEN_MAX));
    assert.deepEqual([over.is, await over.saved, log.length], ['full', false, 1]);
    assert.equal(r.older().count, OPEN_MAX - LINES_MAX);
    await r.flush();
    const again = createRefusedCards({ path, now: () => NIGHT + 90 * 24 * HOUR });
    await again.load();
    assert.deepEqual(again.older(), r.older(), 'and the file is read back whole');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

run('a question that fails, or answers anything but true, costs no card and shortens none', async w => {
  for (const [id, nobodyHere] of [['ozbmq', () => { throw new Error('x'); }], ['ozbmr', () => 1], ['ozbms', () => Promise.resolve(true)], ['ozbmt', undefined]]) {
    const p = await w.store.openPermission(w.body(id), { nobodyHere });
    assert.deepEqual([p.state, ...times(w.store.publicPermission(p))], ['open', ...ORDINARY], id);
  }
});

test('server.mjs puts them together as the tests above do', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const nightCard = createNightCard\(\{ devices: \(\) => chatDevices\.list\(\), lastStream: id => chat\.lastStream\(id\), counted: \(\) => countedDevices\(\), offered: \(\) => chatStore\.awayLimit !== null, log: line => console\.log\(line\) \}\);\n {2}setInterval\(\(\) => nightCard\.look\(\), 60e3\)\.unref\(\);/);
  assert.match(src, /createSocketRouter\(\{ store: chatStore,[^\n]* nobodyHere: nightCard\.nobodyHere,/);
  assert.match(src, /const countedDevices = \(\) => \[\.\.\.counted\.ids, \.\.\.chatDevices\.countedIds\(\)\];/);
  assert.match(src, /createApprovalReminders\(\{ short: id => push\.shortCard\(id\), /);
});

guardLivePort(test, assert);
