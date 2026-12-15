// Board 89248590 (2026-11-20): two iPad messages written at 12:10 reached the
// server at 15:38 with no tap, were stored as new and read as new. These tests
// replay that: a send whose body was made hours before it lands is held for the
// owner's tap, a tap sends it, and the lead's inbound line says when it was written.
// Every name and message is invented; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { importAway, awayFromAccount } from './helpers/channel-away.mjs';
import { request, createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { toInbound, historyMessage, createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
// Names added on pepper/catchup-late, read through the namespace so the file loads (and
// fails by test) on a server without them.
import * as sock from '../lib/chat-socket.mjs';
import * as late from '../lib/chat-late.mjs';
import { STALE_SEND_MS, composedAtOf, staleSend, lateMeta, lateNote, lateBy, when, badTime, lateComposedAt } from '../lib/chat-late.mjs';
// Read through the namespace so the file loads, and fails by test, before leadText exists.
const leadText = m => late.leadText(m);

const MIN = 60e3, HOUR = 3600e3;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
// The note's clock, made a second way (the locale's own formatter): 12:10 PM EST, in
// whatever zone this run is in. The zone-pinned literals are in the test further down.
const hm = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).replace(/\s+/g, ' ');
// The page's clientId (web lib/orbit/chat.js newClientId): the Send tap's ms in base 36.
const pageId = (t, tail) => `p_${t.toString(36)}_${tail}`;

const send = (env, cookie, body) => env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie }, body });

test('the 11-20 re-send: two sends made 8 s apart, landing 3.5 h later 8 ms apart, are held, not stored, and say when they were written', async () => {
  const lines = [];
  const env = await makeChatEnv({ routes: { log: l => lines.push(l) } });
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    // The bodies as the page built them at the Send taps.
    const first = { clientId: pageId(T0, 'ac9dil'), text: 'pasted terminal check', composedAt: T0, confirmed: false };
    const second = { clientId: pageId(T0 + 8000, 'h20vr1'), text: 'did not seem to work', composedAt: T0 + 8000, confirmed: false };
    env.clock.t = T0 + 3 * HOUR + 28 * MIN;
    const a = await send(env, ipad.cookie, first);
    env.clock.t += 8;
    const b = await send(env, ipad.cookie, second);
    for (const [r, body] of [[a, first], [b, second]]) {
      assert.equal(r.status, 409, r.text);
      assert.equal(r.json.stale, true);
      assert.equal(r.json.composedAt, body.composedAt);
      assert.ok(r.json.error.includes(` ${hm(body.composedAt)} and reached`), r.json.error);
      assert.ok(!r.text.includes(body.text), 'the text is never echoed');
    }
    assert.equal(env.store.size, 0, 'neither was stored, so nothing reached the lead');
    assert.deepEqual(lines, ['chat: a message from ipad written 3 h 28 min ago was held for a tap, not stored', 'chat: a message from ipad written 3 h 28 min ago was held for a tap, not stored']);
  } finally { await env.close(); }
});

test('a page built before the change (no composedAt) is caught by the time in its clientId', async () => {
  const env = await makeChatEnv();
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    env.clock.t = T0 + 2 * HOUR;
    const r = await send(env, ipad.cookie, { clientId: pageId(T0, 'ac9dil'), text: 'old page' });
    assert.equal(r.status, 409, r.text);
    assert.equal(r.json.composedAt, T0);
    // An id of another shape carries no time: sent as before.
    const other = await send(env, ipad.cookie, { clientId: 'page-1', text: 'no time known' });
    assert.equal(other.status, 200, other.text);
    assert.equal(env.store.byClientId('page-1').meta, null);
  } finally { await env.close(); }
});

test('Send now (confirmed) stores it, marks it late, and the lead\'s line starts with when it was written; the uploads held for it still go', async () => {
  const env = await makeChatEnv();
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    const up = await env.call({ method: 'POST', path: '/api/chat/attachments?name=shot.jpg', headers: { cookie: ipad.cookie, 'content-type': 'image/jpeg' }, body: JPEG });
    assert.equal(up.status, 200, up.text);
    const body = { clientId: pageId(T0, 'ac9dil'), text: 'held message', composedAt: T0, attachmentIds: [up.json.id] };
    env.clock.t = T0 + 3 * HOUR + 28 * MIN;
    assert.equal((await send(env, ipad.cookie, { ...body, confirmed: false })).status, 409);
    env.clock.t += 20e3;
    const ok = await send(env, ipad.cookie, { ...body, confirmed: true });
    assert.equal(ok.status, 200, ok.text);
    const m = env.store.byClientId(body.clientId);
    assert.deepEqual(m.meta, { composedAt: T0, tappedAt: T0 });
    assert.equal(m.text, 'held message', 'the stored text stays as typed');
    assert.equal(m.attachments.length, 1, 'the upload waited for the tap');
    const line = toInbound(m);
    assert.equal(line.composedAt, T0);
    assert.equal(line.at, m.at);
    assert.equal(line.text, `[Written ${hm(T0)}, delivered ${hm(m.at)}: 3 h 28 min late. Read it as of when it was written.]\n\nheld message`);
    // A Retry of the same message after its answer was lost: the dedup still answers first.
    const again = await send(env, ipad.cookie, { ...body, confirmed: false });
    assert.deepEqual(again.json, { id: m.id, seq: m.seq, duplicate: true });
    assert.equal(env.store.size, 1);
  } finally { await env.close(); }
});

test('the dedup comes before the age: a message already stored answers 200 even when its retry is old and untapped', async () => {
  const env = await makeChatEnv();
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    const body = { clientId: pageId(T0, 'aaaaaa'), text: 'took', composedAt: T0 };
    const sent = await send(env, ipad.cookie, body);
    assert.equal(sent.status, 200);
    env.clock.t += 2 * HOUR;
    const late = await send(env, ipad.cookie, body);
    assert.deepEqual(late.json, { id: sent.json.id, seq: sent.json.seq, duplicate: true });
  } finally { await env.close(); }
});

test('the window: 5 minutes is still sent unmarked, a millisecond more is held; a clock ahead counts as now', async () => {
  const env = await makeChatEnv();
  try {
    const ipad = await env.pair('ipad');
    const T = env.clock.t;
    const edge = await send(env, ipad.cookie, { clientId: 'edge', text: 'x', composedAt: T - STALE_SEND_MS });
    assert.equal(edge.status, 200, edge.text);
    assert.deepEqual(env.store.byClientId('edge').meta, { tappedAt: T - STALE_SEND_MS }, 'not late, so no composedAt: only the tap (L2)');
    assert.equal(toInbound(env.store.byClientId('edge')).text, 'x');
    assert.ok(!('composedAt' in toInbound(env.store.byClientId('edge'))));
    assert.equal((await send(env, ipad.cookie, { clientId: 'past', text: 'x', composedAt: T - STALE_SEND_MS - 1 })).status, 409);
    const ahead = await send(env, ipad.cookie, { clientId: 'ahead', text: 'x', composedAt: T + HOUR });
    assert.equal(ahead.status, 200, 'a device clock ahead of the server is taken as now');
    assert.deepEqual(env.store.byClientId('ahead').meta, { tappedAt: T }, 'the tap kept as now too');
  } finally { await env.close(); }
});

test('the timing fields are typed: a composedAt that is not ms and a confirmed that is not a boolean are refused', async () => {
  const env = await makeChatEnv();
  try {
    const ipad = await env.pair('ipad');
    // Before 2020 too (board f8e1ea1b): it would read as no time and skip the clientId's.
    const before2020 = [['1 ms', { composedAt: 1 }], ['the last ms of 2019', { composedAt: Date.UTC(2020, 0, 1) - 1 }], ['in seconds, not ms', { composedAt: Math.floor(Date.UTC(2026, 10, 20) / 1000) }]];
    for (const [why, extra] of [['string', { composedAt: '12:10' }], ['float', { composedAt: 1.5 }], ['negative', { composedAt: -5 }], ['zero', { composedAt: 0 }], ...before2020, ['confirmed string', { confirmed: 'yes' }]]) {
      const r = await send(env, ipad.cookie, { clientId: 'typed', text: 'x', ...extra });
      assert.equal(r.status, 400, why);
      if ('composedAt' in extra) assert.equal(r.json.error, 'composedAt must be a time in ms, from 2020 on', why);
    }
    assert.equal(env.store.size, 0);
  } finally { await env.close(); }
});

test('chat-late helpers: the time comes from composedAt, else the page clientId; staleness needs no tap; the note words', () => {
  const now = Date.UTC(2026, 10, 20, 20, 38, 49);
  assert.equal(composedAtOf({ composedAt: now - 1000, clientId: pageId(now - 9e6, 'abcdef') }, now), now - 1000, 'composedAt wins');
  assert.equal(composedAtOf({ clientId: pageId(now - 9e6, 'abcdef') }, now), now - 9e6);
  assert.equal(composedAtOf({ clientId: 'p_zz_abcdef' }, now), null, 'before 2020 is no time');
  assert.equal(composedAtOf({ clientId: 'c_0123456789abcdef01234567' }, now), null);
  assert.equal(composedAtOf({ composedAt: now + 5000 }, now), now);
  assert.equal(composedAtOf({}, now), null);
  assert.equal(staleSend({ composedAt: now - STALE_SEND_MS - 1 }, now), true);
  assert.equal(staleSend({ composedAt: now - STALE_SEND_MS - 1, confirmed: true }, now), false);
  assert.equal(staleSend({ composedAt: null }, now), false);
  assert.equal(staleSend({ composedAt: now - STALE_SEND_MS }, now), false);
  assert.equal(lateMeta(now - STALE_SEND_MS, now), null);
  assert.deepEqual(lateMeta(now - STALE_SEND_MS - 1, now), { composedAt: now - STALE_SEND_MS - 1 });
  assert.equal(lateMeta(null, now), null);
  assert.equal(lateComposedAt({ at: now, meta: { composedAt: now - HOUR } }), now - HOUR);
  assert.equal(lateComposedAt({ at: now, meta: { composedAt: now - MIN } }), null, 'a mark inside the window is no mark');
  assert.equal(lateComposedAt({ at: now, meta: null }), null);
  assert.equal(badTime({}), null);
  assert.equal(badTime({ composedAt: null, confirmed: null }), null);
  assert.equal(badTime({ composedAt: now, confirmed: true }), null);
  assert.equal(badTime({ composedAt: Date.UTC(2020, 0, 1) }), null, 'the first ms of 2020 is a time');
  assert.equal(badTime({ composedAt: Date.UTC(2020, 0, 1) - 1 }), 'composedAt must be a time in ms, from 2020 on');
  assert.equal(lateBy(6 * MIN), '6 min');
  assert.equal(lateBy(3 * HOUR + 28 * MIN), '3 h 28 min');
  assert.equal(lateBy(2 * HOUR), '2 h');
  assert.equal(lateBy(50 * HOUR), '2 days');
  // A different day puts the day in front of the time.
  const yesterday = now - 24 * HOUR;
  const d = new Date(yesterday);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  assert.equal(when(yesterday, now), `${months[d.getMonth()]} ${d.getDate()} ${hm(yesterday)}`);
  assert.equal(when(now - MIN, now), hm(now - MIN));
  assert.equal(lateNote(now - 3 * HOUR - 28 * MIN, now), `[Written ${hm(now - 3 * HOUR - 28 * MIN)}, delivered ${hm(now)}: 3 h 28 min late. Read it as of when it was written.]`);
  // A late message of files only still says so; the lead's other lines are untouched.
  const filesOnly = toInbound({ seq: 1, id: 'm_x', at: now, from: 'jeff', kind: 'chat', text: '', meta: { composedAt: now - HOUR }, attachments: [] });
  assert.equal(filesOnly.text, lateNote(now - HOUR, now));
  const lead = toInbound({ seq: 2, id: 'm_y', at: now, from: 'jarvis', kind: 'chat', text: 'hi', meta: { composedAt: now - HOUR } });
  assert.equal(lead, null, 'the lead\'s own messages never go down the inbound stream');
});

// ---- Ultron's M1 (board cd4d7dc3, 2026-11-20 review): every way the lead reads the owner's
// message says when it was written: the inbound stream, the restart catch-up
// (/v1/unanswered) and the history call (/v1/history). Before, only the stream did, so a
// message caught up after a restart read as new.

const viaSocket = (sockPath, method, path, payload, token) => new Promise((resolve, reject) => {
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const req = request({ socketPath: sockPath, method, path, agent: false, headers: { host: 'localhost', 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...(token ? { [SESSION_HEADER]: token } : {}) } }, res => {
    let text = '';
    res.on('data', c => { text += c; });
    res.on('end', () => resolve({ status: res.statusCode, text }));
  });
  req.on('error', reject);
  req.end(body);
});

// The inbound stream never ends by itself: read it until `want` message lines have
// come, or until the deadline (counted from the request, not the answer), then hang
// up. Settles once, on an error too; at the deadline it gives what it has, so the
// comparison below names what was missing (Ultron's L2).
const readMessages = (sockPath, path, token, { want, deadlineMs = 5000 }) => new Promise((resolve, reject) => {
  const messages = [];
  let settled = false, buf = '';
  const settle = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); req.destroy(); fn(v); };
  const timer = setTimeout(() => settle(resolve, messages), deadlineMs);
  const req = request({ socketPath: sockPath, method: 'GET', path, agent: false, headers: { host: 'localhost', [SESSION_HEADER]: token } }, res => {
    if (res.statusCode !== 200) return settle(reject, new Error(`inbound answered ${res.statusCode}`));
    res.on('data', c => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line) continue;
        let l;
        try { l = JSON.parse(line); } catch (err) { return settle(reject, err); }
        if (l.type === 'message') messages.push(l);
        if (messages.length >= want) return settle(resolve, messages);
      }
    });
    res.on('end', () => settle(resolve, messages));
    res.on('error', err => settle(reject, err));
  });
  req.on('error', err => settle(reject, err));
  req.end();
});

test('M1: the late note is the same on the inbound stream, the restart catch-up and the history call; on time and the page\'s copy stay as typed', async () => {
  const env = await makeChatEnv();
  const sockDir = await mkdtemp(join(tmpdir().length <= 60 ? tmpdir() : '/tmp', 'late-'));
  const sockPath = join(sockDir, 'c.sock');
  const router = createSocketRouter({ store: env.store, now: env.now, log: () => {}, pingMs: 60e3 });
  const server = createServer((req, res) => router.handler(req, res));
  await new Promise(r => server.listen(sockPath, r));
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    // One written at T0 and sent with a tap 3 h 28 min later; one on time; one of files only, late.
    env.clock.t = T0 + 3 * HOUR + 28 * MIN;
    const late = await send(env, ipad.cookie, { clientId: pageId(T0, 'ac9dil'), text: 'pasted terminal check', composedAt: T0, confirmed: true });
    assert.equal(late.status, 200, late.text);
    const onTime = await send(env, ipad.cookie, { clientId: 'on-time', text: 'and this one is new', composedAt: env.clock.t });
    assert.equal(onTime.status, 200, onTime.text);
    const up = await env.call({ method: 'POST', path: '/api/chat/attachments?name=shot.jpg', headers: { cookie: ipad.cookie, 'content-type': 'image/jpeg' }, body: JPEG });
    const filesOnly = await send(env, ipad.cookie, { clientId: pageId(T0 + 1000, 'bbbbbb'), text: '', composedAt: T0 + 1000, confirmed: true, attachmentIds: [up.json.id] });
    assert.equal(filesOnly.status, 200, filesOnly.text);
    const at = env.store.get(late.json.id).at;
    const note = `[Written ${hm(T0)}, delivered ${hm(at)}: 3 h 28 min late. Read it as of when it was written.]`;
    const want = new Map([[late.json.id, `${note}\n\npasted terminal check`], [onTime.json.id, 'and this one is new'], [filesOnly.json.id, lateNote(T0 + 1000, env.store.get(filesOnly.json.id).at)]]);

    const token = JSON.parse((await viaSocket(sockPath, 'POST', '/v1/hello', { pid: 1 })).text).token;
    const lines = await readMessages(sockPath, '/v1/inbound?after=0', token, { want: 3 });
    await env.store.ack(env.store.seq); // handed over, so the catch-up lists them (lib/chat-catchup.mjs)
    const unanswered = JSON.parse((await viaSocket(sockPath, 'GET', '/v1/unanswered', undefined, token)).text).messages;
    const history = JSON.parse((await viaSocket(sockPath, 'GET', '/v1/history?limit=10', undefined, token)).text).messages;
    const before = JSON.parse((await viaSocket(sockPath, 'GET', `/v1/history?before=${filesOnly.json.id}&limit=10`, undefined, token)).text).messages;
    // All paths compared at once, so a failure names every path that went wrong.
    const texts = list => list.map(m => [m.id, m.text]);
    const all = [late.json.id, onTime.json.id, filesOnly.json.id].map(id => [id, want.get(id)]);
    assert.deepEqual(
      { stream: texts(lines), unanswered: texts(unanswered), history: texts(history), historyBefore: texts(before) },
      { stream: all, unanswered: all, history: all, historyBefore: all.slice(0, 2) }
    );
    // The page reads its own copy: the text as typed, with meta.composedAt for its "written" line.
    const page = await env.call({ path: '/api/chat/messages', headers: { cookie: ipad.cookie } });
    const pageLate = page.json.messages.find(m => m.id === late.json.id);
    assert.equal(pageLate.text, 'pasted terminal check');
    assert.deepEqual(pageLate.meta, { composedAt: T0, tappedAt: T0 });
    assert.equal(env.store.get(late.json.id).text, 'pasted terminal check', 'the store keeps the text as typed');
  } finally {
    await new Promise(r => server.close(r));
    await rm(sockDir, { recursive: true, force: true });
    await env.close();
  }
});

test('M1: leadText is the one place the lead\'s copy of the owner\'s words is made', () => {
  const now = Date.UTC(2026, 10, 20, 20, 38, 49);
  const m = { seq: 1, id: 'm_x', at: now, from: 'jeff', kind: 'chat', text: 'hi', meta: { composedAt: now - HOUR }, attachments: [] };
  assert.equal(leadText(m), `${lateNote(now - HOUR, now)}\n\nhi`);
  assert.equal(leadText({ ...m, text: '' }), lateNote(now - HOUR, now));
  assert.equal(leadText({ ...m, meta: null }), 'hi');
  assert.equal(leadText({ ...m, meta: { composedAt: now - MIN } }), 'hi', 'inside the window: no note');
  // Only the owner's chat: the lead's own words and anything else are never rewritten.
  assert.equal(leadText({ ...m, from: 'jarvis' }), 'hi');
  assert.equal(leadText({ ...m, kind: 'event', from: 'system' }), 'hi');
  // The owner's, late, but not chat (Ultron's L1): the kind alone keeps the text as stored,
  // so a check on `from` alone fails here. A verdict's history line is one such.
  for (const kind of ['verdict', 'notice', 'stop']) {
    const x = { ...m, kind };
    assert.equal(leadText(x), 'hi', kind);
    assert.equal(historyMessage(x).text, 'hi', `${kind} in history`);
  }
  for (const x of [m, { ...m, text: '' }, { ...m, meta: null }]) {
    assert.equal(toInbound(x).text, leadText(x));
    assert.equal(historyMessage(x).text, leadText(x));
  }
});

// ---- Ultron's L3 (board b547ea09, 2026-11-24): the note's times carry their zone. It used
// to say "15:10", the server's local time with no zone, beside the channel's UTC `ts`.
// Each case runs the module in a child with its own TZ, so these literals hold whatever
// zone the suite runs in (the service runs in US Eastern).
const LATE_MODULE = new URL('../lib/chat-late.mjs', import.meta.url).href;
function notesIn(tz, cases) {
  const script = `const { lateNote, when } = await import(${JSON.stringify(LATE_MODULE)});
    const cases = JSON.parse(process.argv[1]);
    process.stdout.write(JSON.stringify(cases.map(([w, a]) => a === undefined ? when(w) : lateNote(w, a))));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(cases)], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const TAIL = 'Read it as of when it was written.]';

test('L3: the 11-20 pair in US Eastern reads "12:10 PM EST, delivered 3:38 PM EST", the page\'s clock with the zone', () => {
  const written = Date.UTC(2026, 10, 20, 17, 10, 52);  // 12:10 PM EST
  const at = Date.UTC(2026, 10, 20, 20, 38, 49);       // 3:38 PM EST, the channel's ts 20:38:49Z
  const summer = Date.UTC(2026, 6, 4, 13, 5);          // 9:05 AM EDT
  const [pair, july, overnight, midnight, noon] = notesIn('America/New_York', [
    [written, at], [summer - 2 * HOUR, summer],
    [Date.UTC(2026, 10, 20, 3, 30), Date.UTC(2026, 10, 20, 13, 0)], // 10:30 PM the night before, 8:00 AM
    [Date.UTC(2026, 10, 20, 5, 0)], [Date.UTC(2026, 10, 20, 17, 0)]
  ]);
  assert.equal(pair, `[Written 12:10 PM EST, delivered 3:38 PM EST: 3 h 28 min late. ${TAIL}`);
  assert.equal(july, `[Written 7:05 AM EDT, delivered 9:05 AM EDT: 2 h late. ${TAIL}`);
  assert.equal(overnight, `[Written Nov 19 10:30 PM EST, delivered 8:00 AM EST: 9 h 30 min late. ${TAIL}`);
  assert.equal(midnight, '12:00 AM EST');
  assert.equal(noon, '12:00 PM EST');
  // What Jarvis's style keys on ("[Written …, delivered …") is unchanged.
  assert.match(pair, /^\[Written [^,\]]+, delivered /);
});

test('L3: across a clock change each time keeps its own zone, so the note never reads backwards or long', () => {
  // Fall back, 2026-11-01: 2:00 AM EDT became 1:00 AM EST at 06:00Z. Without zones this
  // read "Written 01:50, delivered 01:20: 30 min late".
  const [fall, spring] = notesIn('America/New_York', [
    [Date.UTC(2026, 10, 1, 5, 50), Date.UTC(2026, 10, 1, 6, 20)],
    // Spring forward, 2026-03-08: 2:00 AM EST became 3:00 AM EDT at 07:00Z ("01:50 to 03:10" read as 80 min).
    [Date.UTC(2026, 2, 8, 6, 50), Date.UTC(2026, 2, 8, 7, 10)]
  ]);
  assert.equal(fall, `[Written 1:50 AM EDT, delivered 1:20 AM EST: 30 min late. ${TAIL}`);
  assert.equal(spring, `[Written 1:50 AM EST, delivered 3:10 AM EDT: 20 min late. ${TAIL}`);
});

test('L3: in a zone with no short English name the offset is the name; under UTC it says UTC', () => {
  const written = Date.UTC(2026, 10, 20, 17, 10, 52), at = Date.UTC(2026, 10, 20, 20, 38, 49);
  assert.deepEqual(notesIn('Asia/Tokyo', [[written, at], [Date.UTC(2026, 10, 20, 14, 0), Date.UTC(2026, 10, 20, 16, 0)]]), [
    `[Written 2:10 AM GMT+9, delivered 5:38 AM GMT+9: 3 h 28 min late. ${TAIL}`,
    `[Written Nov 20 11:00 PM GMT+9, delivered 1:00 AM GMT+9: 2 h late. ${TAIL}` // Tokyo's day, not UTC's
  ]);
  assert.deepEqual(notesIn('UTC', [[written, at]]), [`[Written 5:10 PM UTC, delivered 8:38 PM UTC: 3 h 28 min late. ${TAIL}`]);
  // The longest it gets: a day in front, a two-part offset on both sides, 47 h 59 min.
  const [longest] = notesIn('Pacific/Chatham', [[at - 47 * HOUR - 59 * MIN, at]]);
  assert.match(longest, /^\[Written [A-Z][a-z]{2} \d{1,2} \d{1,2}:\d\d [AP]M GMT\+13:45, delivered \d{1,2}:\d\d [AP]M GMT\+13:45: 47 h 59 min late\./);
  assert.ok(longest.length <= 130, `${longest.length}: within what lib/chat-catchup.mjs's comment allows`);
});

// ---- Ultron's M1 on channel 0.4.12 (board dacb4f5d, 2026-11-30): a message stored on time
// while Jarvis's session or channel was down waited in the store, and the replay sent it
// down with only the time it reached the server: no `composedAt`, so no late="1" in the
// channel's tag and no note, and it could read as a fresh go. The channel (0.4.12 on) marks
// a line late when `at - composedAt` is over 5 minutes (its LATE_AFTER_MS, the same as
// STALE_SEND_MS), and shows `at` as ts.

// The channel's own code, not a copy (Ultron's L4, board 52301e7b): the release the
// mini runs (jarvis-release, jarvis-local/plugins/jarvis-channel/server.mjs), imported
// (it starts nothing unless run as the main module). Where it isn't on the machine, the
// checks that need it are skipped and the server-side ones still run. Its path is read
// under the real home; the import itself runs with $HOME a temp folder and no JARVIS_
// variables (helpers/channel-away.mjs), so a channel whose isMain guard broke can't
// reach the live socket (Ultron's low on §103, board 52301e7b).
const REAL_HOME = homedir();
const CHANNEL_SRC = join(REAL_HOME, 'Projects/.worktrees/jarvis-release/jarvis-local/plugins/jarvis-channel/server.mjs');
const channel = existsSync(CHANNEL_SRC) ? await importAway(pathToFileURL(CHANNEL_SRC).href) : null;
const NO_CHANNEL = channel ? false : 'the jarvis channel source is not on this machine';
// Whether the channel's tag marks a line late="1" (its lateFields, through the tag it builds).
const channelMarks = l => (channel ? channel.messageNotification(l).params.meta.late === '1' : NO_CHANNEL);
const MARKED = channel ? true : NO_CHANNEL, UNMARKED = channel ? false : NO_CHANNEL;

// Ultron's low on §103 (52301e7b): the import above trusted the channel's isMain guard
// with the real $HOME and environment, so a release whose guard broke would have run
// main() in this process and dialled the live channel socket. A stand-in channel with
// its guard "broken" (it takes its config at import, as main() would) proves where it
// would dial; the real channel's own makeConfig, asked here, agrees. Fails on 57b7acc.
test('52301e7b: the channel is imported with $HOME a temp folder and no JARVIS_ variables, so a broken isMain guard dials no live socket', async () => {
  const away = awayFromAccount();
  assert.notEqual(away, REAL_HOME);
  assert.equal(homedir(), away, 'this file runs away from the account');
  assert.ok(away.startsWith(tmpdir()), away);
  // Variables a test runner, a shell or a session could carry: dropped at the import.
  process.env.JARVIS_OS_SOCKET = join(REAL_HOME, '.local/state/jarvis-os/channel.sock');
  process.env.JARVIS_CHANNEL_TEST = '1';
  const dir = await mkdtemp(join(tmpdir(), 'broken-guard-'));
  try {
    const file = join(dir, 'server.mjs');
    await writeFile(file, [
      "import os from 'node:os';",
      "import path from 'node:path';",
      '// What a main() run on import would take: the socket from the variable, else under $HOME.',
      'const asked = process.env.JARVIS_OS_SOCKET;',
      "export const seen = { home: os.homedir(), socket: asked ?? path.join(os.homedir(), '.local', 'state', 'jarvis-os', 'channel.sock'), vars: Object.keys(process.env).filter(k => k.startsWith('JARVIS_')) };",
      ''
    ].join('\n'));
    const { seen } = await importAway(pathToFileURL(file).href);
    assert.deepEqual(seen, { home: away, socket: join(away, '.local/state/jarvis-os/channel.sock'), vars: [] });
    assert.ok(!seen.socket.startsWith(REAL_HOME), seen.socket);
  } finally { await rm(dir, { recursive: true, force: true }); }
  // The released channel's own config, as its main() would make it now: not the account's socket.
  if (channel && typeof channel.makeConfig === 'function') {
    const cfg = channel.makeConfig();
    assert.equal(cfg.socket, join(away, '.local/state/jarvis-os/channel.sock'));
    assert.equal(cfg.test, false);
    if (typeof channel.isAccountSocket === 'function') assert.equal(channel.isAccountSocket(cfg.socket), false, 'never the live socket');
  }
});

test('M1 (dacb4f5d): a replay sends a message that waited more than 5 minutes with its arrival as composedAt and the send time as at, and the note; on time, and 5 minutes exactly, go as stored', async () => {
  const env = await makeChatEnv();
  const sockDir = await mkdtemp(join(tmpdir().length <= 60 ? tmpdir() : '/tmp', 'replay-'));
  const sockPath = join(sockDir, 'c.sock');
  const router = createSocketRouter({ store: env.store, now: env.now, log: () => {}, pingMs: 60e3 });
  const server = createServer((req, res) => router.handler(req, res));
  await new Promise(r => server.listen(sockPath, r));
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    const T1 = T0 + 3 * HOUR + 28 * MIN; // when the channel is back and the replay runs
    const at = async (t, body) => { env.clock.t = t; const r = await send(env, ipad.cookie, body); assert.equal(r.status, 200, r.text); return env.store.get(r.json.id); };
    // Stored on time at T0, while nobody read the stream: "C&P" is the worst case.
    const waited = await at(T0, { clientId: pageId(T0, 'aaaaaa'), text: 'C&P', composedAt: T0 });
    // Stored late already (Send now on a held send) and then waited too.
    const both = await at(T0, { clientId: pageId(T0 - 2 * HOUR, 'bbbbbb'), text: 'written earlier still', composedAt: T0 - 2 * HOUR, confirmed: true });
    // The edge, both ways: a millisecond over 5 minutes in the store is late; 5 minutes is not.
    const over = await at(T1 - STALE_SEND_MS - 1, { clientId: 'over', text: 'just over', composedAt: T1 - STALE_SEND_MS - 1 });
    const edge = await at(T1 - STALE_SEND_MS, { clientId: 'edge', text: 'five minutes', composedAt: T1 - STALE_SEND_MS });
    // Stored just as the channel came back: replayed at once, as stored.
    const fresh = await at(T1, { clientId: 'fresh', text: 'new now', composedAt: T1 });
    assert.deepEqual(waited.meta, { tappedAt: T0 }, 'stored on time: the tap only, no late mark in the store');

    const token = JSON.parse((await viaSocket(sockPath, 'POST', '/v1/hello', { pid: 1 })).text).token;
    const lines = await readMessages(sockPath, '/v1/inbound?after=0', token, { want: 5 });
    const got = Object.fromEntries(lines.map(l => [l.id, { at: l.at, composedAt: l.composedAt ?? null, text: l.text, marked: channelMarks(l) }]));
    const late = (m, written) => ({ at: T1, composedAt: written, text: `${lateNote(written, T1)}\n\n${m.text}`, marked: MARKED });
    const asStored = m => ({ at: m.at, composedAt: null, text: m.text, marked: UNMARKED });
    assert.deepEqual(got, {
      [waited.id]: late(waited, T0),
      [both.id]: late(both, T0 - 2 * HOUR),
      [over.id]: late(over, T1 - STALE_SEND_MS - 1),
      [edge.id]: asStored(edge),
      [fresh.id]: asStored(fresh)
    });
    // The words the lead reads, as the 11-20 note reads: written when it reached the server.
    assert.ok(got[waited.id].text.startsWith(`[Written ${hm(T0)}, delivered ${hm(T1)}: 3 h 28 min late. Read it as of when it was written.]`), got[waited.id].text);
    assert.equal(lines.map(l => l.seq).join(), [waited, both, over, edge, fresh].map(m => m.seq).join(), 'seq order holds');
    // Only the line changed: the store, the page and the history call keep when it reached the server.
    assert.equal(env.store.get(waited.id).at, T0);
    assert.deepEqual(env.store.get(waited.id).meta, { tappedAt: T0 });
    const history = JSON.parse((await viaSocket(sockPath, 'GET', '/v1/history?limit=10', undefined, token)).text).messages;
    assert.deepEqual(history.filter(m => m.id === waited.id).map(m => [m.at, m.text]), [[T0, 'C&P']]);
  } finally {
    await new Promise(r => server.close(r));
    await rm(sockDir, { recursive: true, force: true });
    await env.close();
  }
});

test('M1 (dacb4f5d): leadTimes and toInbound mark by the send time; without one, or with a send time not later, nothing changes', () => {
  const T = Date.UTC(2026, 10, 30, 15, 0);
  const m = { seq: 1, id: 'm_x', at: T, from: 'jeff', kind: 'chat', text: 'go', meta: null, attachments: [] };
  const storedLate = { ...m, meta: { composedAt: T - HOUR } };
  assert.deepEqual(late.leadTimes(m), { at: T, composedAt: null });
  assert.deepEqual(late.leadTimes(m, T + STALE_SEND_MS), { at: T, composedAt: null }, '5 minutes exactly: on time');
  assert.deepEqual(late.leadTimes(m, T + STALE_SEND_MS + 1), { at: T + STALE_SEND_MS + 1, composedAt: T });
  assert.deepEqual(late.leadTimes(m, T - HOUR), { at: T, composedAt: null }, 'a send time before the arrival (a clock set back) marks nothing');
  assert.deepEqual(late.leadTimes(m, String(T + HOUR)), { at: T, composedAt: null }, 'a send time that is not ms marks nothing');
  assert.deepEqual(late.leadTimes({ ...m, at: String(T) }, T + HOUR), { at: String(T), composedAt: null }, 'nor does an arrival that is not ms');
  assert.deepEqual(late.leadTimes(storedLate), { at: T, composedAt: T - HOUR });
  assert.deepEqual(late.leadTimes(storedLate, T + 2 * HOUR), { at: T + 2 * HOUR, composedAt: T - HOUR }, 'stored late and waited: the tap time stays');
  // toInbound: the line's at and composedAt are leadTimes', its text leadText's at the same time.
  const sent = T + 2 * HOUR;
  const line = toInbound(m, { sentAt: sent });
  assert.deepEqual([line.at, line.composedAt, line.text], [sent, T, `${lateNote(T, sent)}\n\ngo`]);
  assert.equal(line.text, late.leadText(m, sent));
  assert.deepEqual([toInbound(m).at, 'composedAt' in toInbound(m), toInbound(m).text], [T, false, 'go'], 'no send time: as stored');
  // Only the owner's chat: an event, a stop or a verdict replayed late keeps its own rules.
  assert.equal(late.leadText({ ...m, from: 'jarvis' }, sent), 'go');
  const verdict = toInbound({ seq: 2, id: 'm_v', at: T, from: 'jeff', kind: 'verdict', meta: { requestId: 'abcde', behavior: 'allow', answeredAt: T } }, { sentAt: sent });
  assert.deepEqual(verdict, { type: 'verdict', seq: 2, requestId: 'abcde', behavior: 'allow', answeredAt: T, device: null });
});

// ---- Ultron's 12-15 M1 (board a5824874): the restart catch-up (/v1/unanswered) lists the
// owner's messages a previous channel acked but the lead never answered. Jarvis's session
// can be alive but not working (a login lapse, a usage stop, a hang) while its channel
// stays up and acks; the owner types "C&P"; hours later Jarvis restarts and the catch-up
// listed that "C&P" as something to answer, marked only by the ISO time on its line. Now
// the catch-up gives each owner message as of the time it answers (chat-socket
// leadMessage), so one that waited more than 5 minutes starts with the late note. The
// history call is a record and keeps the time each reached the server.

// A socket router on its own temp socket over a chat env, with its log lines kept.
async function socketEnv() {
  const env = await makeChatEnv();
  const logs = [];
  const sockDir = await mkdtemp(join(tmpdir().length <= 60 ? tmpdir() : '/tmp', 'catchup-'));
  const sockPath = join(sockDir, 'c.sock');
  const router = createSocketRouter({ store: env.store, now: env.now, log: l => logs.push(l), pingMs: 60e3 });
  const server = createServer((req, res) => router.handler(req, res));
  await new Promise(r => server.listen(sockPath, r));
  return {
    env, logs, sockPath,
    hello: async pid => JSON.parse((await viaSocket(sockPath, 'POST', '/v1/hello', { pid })).text).token,
    get: async (path, token) => JSON.parse((await viaSocket(sockPath, 'GET', path, undefined, token)).text),
    close: async () => {
      await new Promise(r => server.close(r));
      await rm(sockDir, { recursive: true, force: true });
      await env.close();
    }
  };
}

test('12-15 M1 (a5824874): the catch-up marks an owner message that waited more than 5 minutes since it reached the server; 5 minutes exactly, and fresh, go as stored; history keeps the arrival', async () => {
  const s = await socketEnv();
  const { env } = s;
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    const T1 = T0 + 3 * HOUR + 28 * MIN; // the restart, after the lead's session stalled
    const at = async (t, body) => { env.clock.t = t; const r = await send(env, ipad.cookie, body); assert.equal(r.status, 200, r.text); return env.store.get(r.json.id); };
    const waited = await at(T0, { clientId: pageId(T0, 'aaaaaa'), text: 'C&P', composedAt: T0 });
    const both = await at(T0, { clientId: pageId(T0 - 2 * HOUR, 'bbbbbb'), text: 'written earlier still', composedAt: T0 - 2 * HOUR, confirmed: true });
    const over = await at(T1 - STALE_SEND_MS - 1, { clientId: 'over', text: 'just over', composedAt: T1 - STALE_SEND_MS - 1 });
    const edge = await at(T1 - STALE_SEND_MS, { clientId: 'edge', text: 'five minutes', composedAt: T1 - STALE_SEND_MS });
    const fresh = await at(T1, { clientId: 'fresh', text: 'new now', composedAt: T1 });
    // The stalled session's channel handed them all over and acked them: the catch-up's list.
    await env.store.ack(env.store.seq);
    const token = await s.hello(2);
    const caught = await s.get('/v1/unanswered', token);
    const lateText = (m, written) => `${lateNote(written, T1)}\n\n${m.text}`;
    assert.deepEqual(caught.messages.map(m => [m.id, m.at, m.text]), [
      [waited.id, T0, lateText(waited, T0)],
      [both.id, T0, lateText(both, T0 - 2 * HOUR)],
      [over.id, over.at, lateText(over, T1 - STALE_SEND_MS - 1)],
      [edge.id, edge.at, 'five minutes'],
      [fresh.id, T1, 'new now']
    ], 'the note on what waited; `at` (the channel\'s line time) stays when each reached the server');
    assert.equal(caught.omitted, 0);
    assert.ok(caught.messages[0].text.startsWith(`[Written ${hm(T0)}, delivered ${hm(T1)}: 3 h 28 min late. Read it as of when it was written.]\n\nC&P`), caught.messages[0].text);
    // The history call is unchanged: as of arrival, so only the late send carries a note.
    const history = await s.get('/v1/history?limit=10', token);
    assert.deepEqual(history.messages.map(m => [m.id, m.text]), [
      [waited.id, 'C&P'],
      [both.id, `${lateNote(T0 - 2 * HOUR, T0)}\n\nwritten earlier still`],
      [over.id, 'just over'],
      [edge.id, 'five minutes'],
      [fresh.id, 'new now']
    ]);
    // Nothing changed in the store or for the page.
    assert.equal(env.store.get(waited.id).text, 'C&P');
    assert.deepEqual(env.store.get(waited.id).meta, { tappedAt: T0 });
    assert.deepEqual(s.logs.filter(l => /clock/.test(l)), [], 'no clock line when the clock moved forward');
  } finally { await s.close(); }
});

test('12-15 M1 (a5824874): leadMessage puts the note on a waited owner message; ten of them fit the catch-up\'s room with their notes counted; the lead\'s own, and no send time, stay as history', async () => {
  const T = Date.UTC(2026, 11, 15, 15, 0);
  const owner = i => ({ seq: i, id: `m_${i}`, at: T + i, from: 'jeff', kind: 'chat', text: 'y'.repeat(600), meta: null, attachments: [] });
  const sentAt = T + 20 * HOUR;
  const list = Array.from({ length: 10 }, (_, i) => sock.leadMessage(owner(i + 1), sentAt));
  assert.ok(list.every(m => m.text.startsWith(lateNote(m.at, sentAt))), 'each starts with the note');
  const { fitCatchUp, lineFrame, channelCost, CATCHUP_CHARS, HEADER_RESERVE } = await import('../lib/chat-catchup.mjs');
  const fit = fitCatchUp(list);
  // Ten notes and 6,000 characters are over the room: the oldest give way, and what is listed
  // is counted with its note (lib/chat-catchup.mjs).
  assert.ok(fit.omitted > 0 && fit.messages.length > 0, JSON.stringify({ omitted: fit.omitted }));
  const used = fit.messages.reduce((n, m) => n + lineFrame(m) + channelCost(m.text), 0);
  assert.ok(used <= CATCHUP_CHARS - HEADER_RESERVE, `${used} within the room`);
  assert.ok(fit.messages.at(-1).text.startsWith(lateNote(T + 10, sentAt)), 'the newest keeps its note first');
  // The lead's own messages and anything not the owner's chat are never rewritten.
  const lead = sock.leadMessage({ ...owner(11), from: 'jarvis', text: 'done' }, sentAt);
  assert.equal(lead.text, 'done');
  // No send time: exactly the history call's copy.
  assert.deepEqual(sock.leadMessage(owner(1)), historyMessage(owner(1)));
});

test('12-15 M1 + L4 (a5824874, 52301e7b): with the channel\'s own code, a stalled session\'s "C&P" is late="1" when replayed and carries the note in the catch-up line the channel builds', { skip: NO_CHANNEL }, async () => {
  assert.equal(channel.LATE_AFTER_MS, STALE_SEND_MS, 'the channel marks late past the same 5 minutes');
  const s = await socketEnv();
  const { env } = s;
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    const T1 = T0 + 3 * HOUR + 28 * MIN;
    // The stalled session's channel is up and reading: "C&P" goes down at once, on time.
    const token1 = await s.hello(1);
    const stream = readMessages(s.sockPath, '/v1/inbound?after=0', token1, { want: 1 });
    await new Promise(r => setTimeout(r, 50));
    const cp = await send(env, ipad.cookie, { clientId: pageId(T0, 'cccccc'), text: 'C&P', composedAt: T0 });
    assert.equal(cp.status, 200, cp.text);
    const [live] = await stream;
    assert.equal(live.id, cp.json.id);
    const liveTag = channel.messageNotification(live).params.meta;
    assert.equal(liveTag.late, undefined, 'live and on time: not late');
    assert.equal(liveTag.ts, channel.isoOf(T0));
    assert.equal((await viaSocket(s.sockPath, 'POST', '/v1/ack', { seq: live.seq, epoch: env.store.epoch }, token1)).status, 200);
    // While it stays stalled its channel goes down; a second message waits in the store.
    const queued = await send(env, ipad.cookie, { clientId: pageId(T0, 'dddddd'), text: 'and push it', composedAt: T0 });
    assert.equal(queued.status, 200, queued.text);
    assert.equal(env.store.get(queued.json.id).at, T0);

    // Hours later Jarvis restarts. The new channel says hello, asks for the catch-up (it
    // lists only what a channel was handed: seq at or under the cursor), then replays.
    env.clock.t = T1;
    const token2 = await s.hello(2);
    const caught = await s.get('/v1/unanswered', token2);
    assert.deepEqual(caught.messages.map(m => m.id), [cp.json.id], 'the acked one; the queued one comes on the stream');
    // The catch-up line, as the channel's catchUpContent builds it from its own isoOf and
    // foldLine (the template's drift is checked in chat-catchup.test.mjs).
    const m = caught.messages[0];
    const line = `[${channel.isoOf(m.at)}] jeff: ${channel.foldLine(m.text)} (id: ${m.id})`;
    assert.equal(line, `[${new Date(T0).toISOString()}] jeff: [Written ${hm(T0)}, delivered ${hm(T1)}: 3 h 28 min late. Read it as of when it was written.] ⏎ C&P (id: ${cp.json.id})`);
    const replay = await readMessages(s.sockPath, `/v1/inbound?after=${live.seq}`, token2, { want: 1 });
    assert.deepEqual(replay.map(l => l.id), [queued.json.id]);
    const tag = channel.messageNotification(replay[0]).params.meta;
    assert.deepEqual([tag.late, tag.written, tag.ts], ['1', new Date(T0).toISOString(), new Date(T1).toISOString()]);
    assert.ok(channel.messageNotification(replay[0]).params.content.startsWith('[Written '), 'the replayed line starts with the note too');
  } finally { await s.close(); }
});

test('L3 (52301e7b): a clock set back since a message was stored marks nothing and says so, once per catch-up', async () => {
  const s = await socketEnv();
  const { env } = s;
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    for (const [i, text] of ['one', 'two'].entries()) {
      const r = await send(env, ipad.cookie, { clientId: `back-${i}`, text, composedAt: T0 });
      assert.equal(r.status, 200, r.text);
    }
    await env.store.ack(env.store.seq);
    // Not handed over yet: the stream replays it (and logs for itself), so it is not counted here.
    assert.equal((await send(env, ipad.cookie, { clientId: 'back-2', text: 'three', composedAt: T0 })).status, 200);
    env.clock.t = T0 - HOUR; // stepped back an hour
    const token = await s.hello(3);
    const caught = await s.get('/v1/unanswered', token);
    assert.deepEqual(caught.messages.map(m => m.text), ['one', 'two'], 'no wait measured, no note');
    assert.deepEqual(s.logs.filter(l => /clock/.test(l)), ['chat: the restart catch-up: the server\'s clock reads up to 3600 s before the arrival of 2 owner messages, set back since they were stored, so no wait can be measured and none is marked late']);
    // clockBehind counts only the owner's chat with times it can read.
    const base = { from: 'jeff', kind: 'chat', at: T0 };
    assert.deepEqual(sock.clockBehind([base, { ...base, from: 'jarvis' }, { ...base, kind: 'event' }, { ...base, at: String(T0) }, { ...base, at: T0 - 3000 }], T0 - 2000), { count: 1, most: 2000 });
    assert.deepEqual(sock.clockBehind([base], T0), { count: 0, most: 0 }, 'the same ms is not behind');
    assert.deepEqual(sock.clockBehind([base], undefined), { count: 0, most: 0 });
  } finally { await s.close(); }
});

// ---- Ultron's L2 on §102 (board 52301e7b, 2026-12-15): the page's Send tap is kept on
// every stored owner message (meta.tappedAt), and the lead's copy is judged late from it.
// Before, a send up to 5 minutes on the way was stored on time, and a line up to 5
// minutes in the store went on time, so the two could add up to about 10 minutes with no
// mark. Every name and message here is invented.

test('L2 (52301e7b): 4 minutes on the way and 4 in the store is late from the tap, on the replay and the catch-up, with written= the tap; 5 minutes from the tap is not; no tap known is measured from the arrival; history is unchanged', async () => {
  const s = await socketEnv();
  const { env } = s;
  try {
    const ipad = await env.pair('ipad');
    const T0 = env.clock.t;
    const T1 = T0 + 8 * MIN; // when the channel is back and the replay runs
    const at = async (t, body) => { env.clock.t = t; const r = await send(env, ipad.cookie, body); assert.equal(r.status, 200, r.text); return env.store.get(r.json.id); };
    // Tapped at T0, 4 minutes on the way: stored on time, the tap kept.
    const slow = await at(T0 + 4 * MIN, { clientId: pageId(T0, 'eeeeee'), text: 'C&P', composedAt: T0 });
    assert.deepEqual(slow.meta, { tappedAt: T0 }, 'stored on time: the tap, no late mark');
    // From the tap, both ways: 5 minutes exactly is on time, a millisecond more is late.
    const edge = await at(T1 - 2 * MIN, { clientId: 'edge2', text: 'five from the tap', composedAt: T1 - STALE_SEND_MS });
    const over = await at(T1 - 1 * MIN, { clientId: 'over2', text: 'just over from the tap', composedAt: T1 - STALE_SEND_MS - 1 });
    // No tap time known (an id with no stamp, as a Shortcut's): measured from the arrival.
    const blind = await at(T1 - 4 * MIN, { clientId: 'no-stamp', text: 'no tap known' });
    assert.equal(blind.meta, null);

    env.clock.t = T1;
    const token = await s.hello(1);
    const lines = await readMessages(s.sockPath, '/v1/inbound?after=0', token, { want: 4 });
    const got = Object.fromEntries(lines.map(l => [l.id, { at: l.at, composedAt: l.composedAt ?? null, text: l.text, marked: channelMarks(l) }]));
    const late = (m, tap) => ({ at: T1, composedAt: tap, text: `${lateNote(tap, T1)}\n\n${m.text}`, marked: MARKED });
    const asStored = m => ({ at: m.at, composedAt: null, text: m.text, marked: UNMARKED });
    assert.deepEqual(got, {
      [slow.id]: late(slow, T0),
      [edge.id]: asStored(edge),
      [over.id]: late(over, T1 - STALE_SEND_MS - 1),
      [blind.id]: asStored(blind)
    });
    assert.ok(got[slow.id].text.startsWith(`[Written ${hm(T0)}, delivered ${hm(T1)}: 8 min late. Read it as of when it was written.]\n\nC&P`), got[slow.id].text);
    if (channel) {
      const tag = channel.messageNotification(lines.find(l => l.id === slow.id)).params.meta;
      assert.deepEqual([tag.late, tag.written, tag.ts], ['1', new Date(T0).toISOString(), new Date(T1).toISOString()], 'written= is the tap itself');
    }

    // The catch-up, once a channel was handed them all and acked: the same marks, at the same time.
    await env.store.ack(env.store.seq);
    const caught = await s.get('/v1/unanswered', token);
    assert.deepEqual(caught.messages?.map(m => [m.id, m.at, m.text]), [
      [slow.id, slow.at, `${lateNote(T0, T1)}\n\nC&P`],
      [edge.id, edge.at, 'five from the tap'],
      [over.id, over.at, `${lateNote(T1 - STALE_SEND_MS - 1, T1)}\n\njust over from the tap`],
      [blind.id, blind.at, 'no tap known']
    ], '`at` stays the arrival; the note carries the tap');

    // The history call is a record as of arrival: no note on any of them.
    const history = await s.get('/v1/history?limit=10', token);
    assert.deepEqual(history.messages.map(m => m.text), ['C&P', 'five from the tap', 'just over from the tap', 'no tap known']);
  } finally { await s.close(); }
});

test('L2 (52301e7b): sendMeta keeps the tap on every timed send; leadTimes and tappedAtOf measure from it, and ignore a tap that is not a time or is after the arrival', () => {
  const T = Date.UTC(2026, 11, 15, 15, 0);
  // sendMeta: nothing without a time; the tap alone on time; the tap and composedAt when late.
  assert.equal(late.sendMeta(null, T), null);
  assert.equal(late.sendMeta(undefined, T), null);
  assert.deepEqual(late.sendMeta(T - 4 * MIN, T), { tappedAt: T - 4 * MIN });
  assert.deepEqual(late.sendMeta(T - STALE_SEND_MS, T), { tappedAt: T - STALE_SEND_MS });
  assert.deepEqual(late.sendMeta(T - STALE_SEND_MS - 1, T), { composedAt: T - STALE_SEND_MS - 1, tappedAt: T - STALE_SEND_MS - 1 });

  const m = { seq: 1, id: 'm_t', at: T, from: 'jeff', kind: 'chat', text: 'go', meta: { tappedAt: T - 4 * MIN }, attachments: [] };
  assert.equal(late.tappedAtOf(m), T - 4 * MIN);
  assert.deepEqual(late.leadTimes(m), { at: T, composedAt: null }, 'no send time: as stored');
  assert.deepEqual(late.leadTimes(m, T), { at: T, composedAt: null }, 'live, 4 minutes after the tap');
  assert.deepEqual(late.leadTimes(m, T + MIN), { at: T, composedAt: null }, '5 minutes from the tap exactly: on time');
  assert.deepEqual(late.leadTimes(m, T + MIN + 1), { at: T + MIN + 1, composedAt: T - 4 * MIN }, 'a millisecond more: late, written at the tap');
  assert.deepEqual(late.leadTimes(m, T + 2 * HOUR), { at: T + 2 * HOUR, composedAt: T - 4 * MIN }, 'long in the store: written at the tap, not the arrival');
  assert.deepEqual(late.leadTimes(m, T - HOUR), { at: T, composedAt: null }, 'a clock set back marks nothing');
  assert.equal(late.leadText(m, T + MIN + 1), `${lateNote(T - 4 * MIN, T + MIN + 1)}\n\ngo`);
  assert.equal(late.leadText(m, T + MIN), 'go');
  // A tap that can't be right is not used: the arrival stands in, as before.
  for (const bad of [T + 1, String(T - 4 * MIN), T - 4 * MIN + 0.5, null]) {
    const b = { ...m, meta: { tappedAt: bad } };
    assert.equal(late.tappedAtOf(b), T, String(bad));
    assert.deepEqual(late.leadTimes(b, T + MIN + 1), { at: T, composedAt: null }, String(bad));
  }
  // Stored before tappedAt existed, or from a Shortcut: from the arrival.
  for (const meta of [null, { shortcut: { key: 'k', via: 'shortcut' } }]) {
    const old = { ...m, meta };
    assert.equal(late.tappedAtOf(old), T);
    assert.deepEqual(late.leadTimes(old, T + STALE_SEND_MS), { at: T, composedAt: null });
    assert.deepEqual(late.leadTimes(old, T + STALE_SEND_MS + 1), { at: T + STALE_SEND_MS + 1, composedAt: T });
  }
  // Stored late (both fields) and stored late before tappedAt (composedAt only): as before.
  for (const meta of [{ composedAt: T - HOUR, tappedAt: T - HOUR }, { composedAt: T - HOUR }]) {
    const lateOne = { ...m, meta };
    assert.equal(late.tappedAtOf(lateOne), T - HOUR);
    assert.deepEqual(late.leadTimes(lateOne), { at: T, composedAt: T - HOUR });
    assert.deepEqual(late.leadTimes(lateOne, T + MIN), { at: T, composedAt: T - HOUR }, 'handed over at once: at stays the arrival');
    assert.deepEqual(late.leadTimes(lateOne, T + 2 * HOUR), { at: T + 2 * HOUR, composedAt: T - HOUR });
  }
  // The lead's own messages and events carry no note whatever their meta.
  assert.equal(late.leadText({ ...m, from: 'jarvis' }, T + HOUR), 'go');
});

// ---- Ultron's lows on §104 (board d057ed73, 2026-12-15) ----

// L1: the late-note shape at the start of a catch-up text had three open runs, so text the
// owner typed as "[Written " and then many ", delivered " and ": " with no "]" backtracked
// about cubically (about 1 s for 7,250 characters, on every catch-up while it waited). The
// bounded shape must still know every note lateNote writes, in the widest zones and the
// longest lateness, and must take about the same time per character on a big crafted text
// as on ten small ones. Equal work, best of several samples, the two kinds alternating
// (the markdown parser's linear-time test, web/test/orbit-markdown.test.js): a cubic match
// scores about 100 here, a bounded one under 1. Fails on 30e3779.
test('L1 (§104): lateNoteStart still knows the long forms: a two-part offset with a day in front, 26 days, 7305 days, 47 h 59 min, in eight zones', () => {
  const nov19 = Date.UTC(2026, 10, 19, 6, 40);
  const cases = [[nov19, nov19 + 26 * 24 * HOUR], [Date.UTC(2020, 0, 1), Date.UTC(2040, 0, 1)], [nov19, nov19 + 47 * HOUR + 59 * MIN], [nov19, nov19 + 6 * MIN]];
  for (const tz of ['Asia/Kolkata', 'Pacific/Chatham', 'America/St_Johns', 'Asia/Kathmandu', 'Pacific/Marquesas', 'America/Adak', 'America/New_York', 'UTC']) {
    for (const note of notesIn(tz, cases)) {
      assert.equal(late.lateNoteStart(note), note, `${tz}: ${note}`);
      assert.equal(late.lateNoteStart(`${note}\n\nC&P`), `${note}\n\n`, `${tz}: ${note}`);
    }
  }
  const [kolkata] = notesIn('Asia/Kolkata', cases);
  assert.equal(kolkata, `[Written Nov 19 12:10 PM GMT+5:30, delivered 12:10 PM GMT+5:30: 26 days late. ${TAIL}`);
});

test('L1 (§104): lateNoteStart takes bounded time on "[Written " with many ", delivered " and ": " and no "]"', () => {
  const craft = n => `[Written ${', delivered '.repeat(n)}${': '.repeat(n)}`;
  const big = craft(520);   // 7,289 characters, Ultron's shape
  const small = craft(52);
  const timed = fn => { const t0 = performance.now(); fn(); return performance.now() - t0; };
  const one = () => late.lateNoteStart(big);
  const ten = () => { for (let k = 0; k < 10; k++) late.lateNoteStart(small); };
  assert.equal(late.lateNoteStart(big), '');
  const perChar = (10 * small.length) / big.length; // about 1
  const reps = Math.max(1, Math.ceil(5 / Math.max(timed(ten), 0.001)));
  let bestBig = Infinity, bestTen = Infinity, spent = 0, samples = 0;
  while (samples < 30 && spent < 5000) {
    const s = timed(() => { for (let r = 0; r < reps; r++) ten(); });
    const b = timed(() => { for (let r = 0; r < reps; r++) one(); });
    bestTen = Math.min(bestTen, s); bestBig = Math.min(bestBig, b);
    spent += s + b; samples++;
    if (samples >= 3 && bestBig * perChar < bestTen * 4) break;
  }
  const ratio = (bestBig * perChar) / bestTen;
  assert.ok(ratio < 4, `${(bestBig / reps).toFixed(2)} ms for ${big.length} characters vs ${(bestTen / reps).toFixed(2)} ms for ten times ${small.length}: ${ratio.toFixed(1)} times per character, best of ${samples}`);
  assert.ok(bestBig / reps < 50, `${(bestBig / reps).toFixed(1)} ms for one crafted catch-up text`);
});

// L3: tappedAtOf took any tappedAt not after the arrival, so a record with one before 2020
// (damaged or hand-made: sendMeta stores only composedAtOf's, which has the floor) was
// marked late by decades, "Written Jan 1 …". The floor is composedAtOf's and badTime's.
// Fails on 30e3779.
test('L3 (§104): tappedAtOf and leadTimes ignore a tappedAt before 2020, as composedAtOf does', () => {
  const T = Date.UTC(2026, 11, 15, 15, 0);
  const m = { seq: 1, id: 'm_f', at: T, from: 'jeff', kind: 'chat', text: 'go', meta: { tappedAt: T - 4 * MIN }, attachments: [] };
  for (const old of [0, 1000, Date.UTC(2019, 11, 31, 23, 59, 59, 999)]) {
    const b = { ...m, meta: { tappedAt: old } };
    assert.equal(late.tappedAtOf(b), T, String(old));
    assert.deepEqual(late.leadTimes(b, T + MIN + 1), { at: T, composedAt: null }, String(old));
    assert.equal(late.leadText(b, T + MIN + 1), 'go', String(old));
  }
  // The floor itself is a time: 2020-01-01T00:00Z counts.
  const floor = { ...m, at: Date.UTC(2020, 0, 1, 0, 1), meta: { tappedAt: Date.UTC(2020, 0, 1) } };
  assert.equal(late.tappedAtOf(floor), Date.UTC(2020, 0, 1));
});

// Ultron's 12-15 low 2 on §105: lateComposedAt had no 2020 floor, and a composedAt below
// -8.64e15 (a safe integer, but past what a Date holds) made when() throw a RangeError, so
// leadText threw for that record. Fails on 5c7ab1b.
test('12-15 low 2: lateComposedAt ignores a composedAt before 2020, and when() answers fixed words for a moment no Date holds', () => {
  const T = Date.UTC(2026, 11, 15, 15, 0);
  const m = { seq: 1, id: 'm_g', at: T, from: 'jeff', kind: 'chat', text: 'go', attachments: [] };
  for (const old of [-9e15, -Number.MAX_SAFE_INTEGER, 0, 1000, Date.UTC(2019, 11, 31, 23, 59, 59, 999)]) {
    const b = { ...m, meta: { composedAt: old } };
    assert.equal(lateComposedAt(b), null, String(old));
    assert.doesNotThrow(() => late.leadText(b, T + MIN), String(old));
    assert.equal(late.leadText(b, T + MIN), 'go', String(old));
    assert.deepEqual(late.leadTimes(b, T + MIN), { at: T, composedAt: null }, String(old));
  }
  // The floor itself counts.
  const floor = { ...m, at: Date.UTC(2020, 0, 1, 0, 10), meta: { composedAt: Date.UTC(2020, 0, 1) } };
  assert.equal(lateComposedAt(floor), Date.UTC(2020, 0, 1));
  // when() itself, on either side of what a Date holds: fixed words, never a throw.
  assert.equal(late.UNKNOWN_TIME, 'an unknown time');
  for (const bad of [8.64e15 + 1, -8.64e15 - 1, 9e15, NaN, Infinity]) assert.equal(when(bad), 'an unknown time', String(bad));
  assert.notEqual(when(8.64e15), 'an unknown time', 'the last moment a Date holds is a time');
  assert.equal(when(T, NaN).includes('an unknown time'), false, 'a bad reference only adds the day');
  // An arrival past the range (a damaged record) still gives a lead line, with the words.
  const far = { ...m, at: 9e15, meta: { composedAt: T } };
  assert.doesNotThrow(() => late.leadText(far, 9e15));
  assert.match(late.leadText(far, 9e15), /^\[Written .+, delivered an unknown time: \d+ days late\./);
});
