// Ultron's 12-15 review of the re-sends (board a75fa56b; NEXT.md 113): the day's count of
// entries that ended unsent (M1), the Topics (M2, L6, S1), the push service's reason in
// the log (S1), a read that never waits or follows a link (L2), what the file may say of
// urgency and keys (L3), and the kill file (L4). M1's own rule (only a device that takes
// pushes counts as a look) and the one timer (L1) are in repush.test.mjs.
// Every name, key and time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, rmdir, symlink, unlink, writeFile, stat } from 'node:fs/promises';
import { openSync, closeSync, constants } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createECDH, randomBytes } from 'node:crypto';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { createRepush, FILE_VERSION, FILE_MAX_BYTES, REPUSH_KILL_FILE, ENDED_EVERY_MS, ENDED_MAX } from '../lib/repush.mjs';
import { createSentStore, READ_MAX_BYTES } from '../lib/sent-store.mjs';
import { killSwitch } from '../lib/kill-file.mjs';
import { createPushService, TOPICS, REPUSH_TOPICS } from '../lib/chat-push.mjs';
import { vapidKeys, newVapidKeys, b64u, pushReason, sendPush, REASON_BODY_MAX } from '../lib/webpush.mjs';

const run = promisify(execFile);
const MIN = 60e3;
const NOON = new Date(2026, 11, 15, 12, 0).getTime();
const K = n => `local:other:${String(n).padStart(12, '0')}`;
const bytes = s => new TextEncoder().encode(s).buffer;

const memStore = (initial = {}) => {
  const s = { value: initial };
  s.read = async () => s.value;
  s.write = async next => { s.value = JSON.parse(JSON.stringify(next)); };
  return s;
};
const kit = ({ store = memStore(), ack = () => null, killed } = {}) => {
  const logs = [];
  const sends = [];
  const r = createRepush({ store, send: async (kind, opts) => { sends.push({ kind, ...opts }); return { tried: 1, reached: 1 }; }, acknowledged: async e => ack(e), log: l => logs.push(l), ...(killed ? { killed } : {}) });
  return { r, logs, sends, store };
};
async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), 'repush-review-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

// ---- M1: the day's count ----

test('entries that ended before any re-send are counted by kind and reason, and the count is logged once a day', async () => {
  const why = { chat: 'opened', approval: 'answered', alert: 'seen' };
  const t = kit({ ack: e => why[e.kind] });
  t.r.note({ kind: 'chat', at: NOON });
  await t.r.step(NOON + MIN);
  t.r.note({ kind: 'approval', at: NOON + 2 * MIN });
  await t.r.step(NOON + 3 * MIN);
  t.r.note({ kind: 'chat', at: NOON + 4 * MIN });
  t.r.note({ kind: 'alert', key: K(1), at: NOON + 4 * MIN });
  await t.r.step(NOON + 5 * MIN);
  assert.equal(t.r.size(), 0);
  assert.deepEqual(t.logs, [], 'none has a line of its own');
  assert.deepEqual(t.r.view().ended, { since: NOON + MIN, n: { 'chat:opened': 2, 'approval:answered': 1, 'alert:seen': 1 } });
  assert.deepEqual(t.store.value.ended, t.r.view().ended, 'and the file has it');
  await t.r.step(NOON + MIN + ENDED_EVERY_MS - MIN);
  assert.deepEqual(t.logs, []);
  await t.r.step(NOON + MIN + ENDED_EVERY_MS);
  assert.deepEqual(t.logs, ['repush: in the last day 4 pushes needed no re-send: approval answered 1, chat opened 2, alert seen 1']);
  assert.deepEqual(t.r.view().ended, { since: null, n: {} });
  assert.deepEqual(t.store.value.ended, { since: null, n: {} }, 'the file too, so a restart does not say the day again');
  // A day with none says nothing, and the next count starts its own day.
  await t.r.step(NOON + 3 * ENDED_EVERY_MS);
  assert.equal(t.logs.length, 1);
  t.r.note({ kind: 'chat', at: NOON + 3 * ENDED_EVERY_MS });
  await t.r.step(NOON + 3 * ENDED_EVERY_MS + MIN);
  await t.r.step(NOON + 4 * ENDED_EVERY_MS + MIN);
  assert.equal(t.logs[1], 'repush: in the last day 1 push needed no re-send: chat opened 1');
  assert.equal(ENDED_EVERY_MS, 24 * 60 * MIN);
});

test('the count leaves out an entry that had a re-send (it has its own line) and one that just aged out', async () => {
  let why = null;
  const t = kit({ ack: () => why });
  t.r.note({ kind: 'chat', at: NOON });
  await t.r.step(NOON + 10 * MIN);
  why = 'opened';
  await t.r.step(NOON + 11 * MIN);
  assert.equal(t.logs.at(-1), 'repush: the unread chat message needs no more re-sends after 1 (the Chat was opened on a device)');
  assert.deepEqual(t.r.view().ended, { since: null, n: {} });
});

test('the count goes on from the file across a restart, taking only its own names and whole counts; a clock set back never holds the line past a day', async () => {
  const ended = { since: NOON, n: { 'chat:opened': 3, 'approval:answered': 2.5, 'alert:seen': -1, 'limit:opened': 4, 'chat:rm -rf the secret folder': 5, 'alert:gone': ENDED_MAX + 7, constructor: 1 } };
  const t = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: [], ended }) });
  await t.r.load(NOON + MIN);
  assert.deepEqual(t.r.view().ended, { since: NOON, n: { 'chat:opened': 3, 'alert:gone': ENDED_MAX } });
  await t.r.step(NOON + ENDED_EVERY_MS);
  // A name's count stops at its cap.
  const more = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: [], ended }), ack: () => 'gone' });
  await more.r.load(NOON + MIN);
  more.r.note({ kind: 'alert', key: K(1), at: NOON + MIN });
  await more.r.step(NOON + 2 * MIN);
  assert.deepEqual(more.r.view().ended.n, { 'chat:opened': 3, 'alert:gone': ENDED_MAX });
  assert.deepEqual(t.logs, [`repush: in the last day ${ENDED_MAX + 3} pushes needed no re-send: chat opened 3, alert gone ${ENDED_MAX}`]);
  for (const bad of [null, 'x', { since: 'x', n: { 'chat:opened': 3 } }, { since: NOON, n: null }, { n: { 'chat:opened': 3 } }]) {
    const none = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: [], ended: bad }) });
    await none.r.load(NOON);
    assert.deepEqual(none.r.view().ended, { since: null, n: {} }, JSON.stringify(bad));
  }
  // A count this process already began is kept over the file's.
  const older = { v: FILE_VERSION, entries: [], sent: [], ended: { since: NOON - 60 * MIN, n: { 'chat:opened': 9 } } };
  const mine = kit({ store: { read: async () => older, write: async () => {} }, ack: () => 'opened' });
  mine.r.note({ kind: 'chat', at: NOON });
  await mine.r.step(NOON + MIN);
  await mine.r.load(NOON + MIN);
  assert.deepEqual(mine.r.view().ended, { since: NOON + MIN, n: { 'chat:opened': 1 } });
  // The clock went back a day: the count's start is read as now, so its line comes a day on.
  const back = kit({ store: memStore({ v: FILE_VERSION, entries: [], sent: [], ended: { since: NOON, n: { 'chat:opened': 1 } } }) });
  await back.r.load(NOON - ENDED_EVERY_MS);
  await back.r.step(NOON - ENDED_EVERY_MS);
  assert.equal(back.r.view().ended.since, NOON - ENDED_EVERY_MS);
  await back.r.step(NOON - MIN);
  assert.deepEqual(back.logs, []);
  await back.r.step(NOON);
  assert.equal(back.logs.length, 1);
});

// ---- M2, L6, S1: the Topics ----

test('every Topic is base64url letters, at most 32 of them and a multiple of 4; the limit warning has a new one; a re-send that says something of its own has a Topic of its own', () => {
  for (const topic of [...Object.values(TOPICS), ...Object.values(REPUSH_TOPICS)]) {
    assert.match(topic, /^[A-Za-z0-9_-]{4,32}$/);
    assert.equal(topic.length % 4, 0, topic);
  }
  assert.deepEqual(TOPICS, { chat: 'jos-chat', landings: 'jos-landings', approval: 'jos-approval', reminder: 'jos-approval', offline: 'jos-chat', limit: 'jos-at-limit', question: 'jos-question', 'not-read': 'jos-no-usage' });
  assert.deepEqual(REPUSH_TOPICS, { approval: 'jos-approval', chat: 'jos-chat-re-send', alert: 'jos-re-alert' });
  for (const own of [REPUSH_TOPICS.chat, REPUSH_TOPICS.alert]) assert.ok(!Object.values(TOPICS).includes(own), own);
  assert.notEqual(REPUSH_TOPICS.chat, REPUSH_TOPICS.alert);
  assert.ok(Object.isFrozen(TOPICS) && Object.isFrozen(REPUSH_TOPICS));
});

// ---- S1: the push service's reason ----

test('pushReason: the service\'s one word, from a small JSON body; anything else is no reason', () => {
  assert.equal(pushReason(bytes('{"reason":"BadWebPushTopic"}')), 'BadWebPushTopic');
  assert.equal(pushReason(bytes(`{"reason":"${'a'.repeat(40)}"}`)), 'a'.repeat(40));
  assert.equal(pushReason(Buffer.from('{"reason":"Gone410"}')), 'Gone410');
  const big = `{"reason":"BadJwtToken","pad":"${'x'.repeat(REASON_BODY_MAX)}"}`;
  for (const bad of ['', 'x', '{}', 'null', '{"reason":7}', '{"reason":""}', '{"reason":"rm -rf the secret folder"}', '{"reason":"Bad\\nTopic"}', '{"reason":"7up"}', `{"reason":"${'a'.repeat(41)}"}`, '["BadJwtToken"]', big]) {
    assert.equal(pushReason(bytes(bad)), null, bad.slice(0, 40));
  }
  assert.equal(pushReason(null), null);
  assert.equal(pushReason(undefined), null);
  const fits = `{"reason":"BadJwtToken","pad":"${'x'.repeat(REASON_BODY_MAX - 33)}"}`;
  assert.equal(fits.length, REASON_BODY_MAX);
  assert.equal(pushReason(bytes(fits)), 'BadJwtToken');
});

const receiver = () => {
  const e = createECDH('prime256v1');
  e.generateKeys();
  return { endpoint: `https://web.push.apple.com/${randomBytes(6).toString('hex')}`, expirationTime: null, keys: { p256dh: b64u(e.getPublicKey()), auth: b64u(randomBytes(16)) } };
};

test('sendPush carries the reason on any answer that is not 2xx, and none on one that is', async () => {
  const vapid = { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' };
  const answer = (status, body) => async () => ({ status, arrayBuffer: async () => bytes(body) });
  const send = fetchImpl => sendPush({ subscription: receiver(), payload: { a: 1 }, vapid, fetchImpl });
  assert.deepEqual(await send(answer(400, '{"reason":"BadWebPushTopic"}')), { status: 400, outcome: 'failed', reason: 'BadWebPushTopic' });
  assert.deepEqual(await send(answer(403, '{"reason":"BadJwtToken"}')), { status: 403, outcome: 'forbidden', reason: 'BadJwtToken' });
  assert.deepEqual(await send(answer(410, '{"reason":"Unregistered"}')), { status: 410, outcome: 'gone', reason: 'Unregistered' });
  assert.deepEqual(await send(answer(404, '')), { status: 404, outcome: 'gone' });
  assert.deepEqual(await send(answer(500, 'rm -rf the secret folder')), { status: 500, outcome: 'failed' });
  assert.deepEqual(await send(answer(201, '{"reason":"BadWebPushTopic"}')), { status: 201, outcome: 'sent' });
  assert.deepEqual(await send(async () => ({ status: 400, arrayBuffer: async () => { throw new Error('cut'); } })), { status: 400, outcome: 'failed' });
  assert.deepEqual(await send(async () => ({ status: 400 })), { status: 400, outcome: 'failed' });
});

test('a refused push is logged with its status and the service\'s reason, whatever its kind; a body that is no reason adds nothing', async () => {
  const reply = { status: 400, body: '{"reason":"BadWebPushTopic"}' };
  const env = await makeChatEnv({ routes: { push: { on: () => true, publicKey: () => keys.publicKey, testHosts: null }, config: {} } });
  const keys = { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' };
  const logs = [];
  const svc = createPushService({
    devices: env.devices, store: env.store, socket: env.socket, lastStream: () => null, vapid: keys, now: env.now, log: l => logs.push(l), startedAt: env.clock.t,
    fetchImpl: async () => ({ status: reply.status, arrayBuffer: async () => bytes(reply.body) }), setTimer: () => ({}), clearTimer: () => {}, checkMs: 3600e3
  });
  try {
    const d = await env.pair('phone');
    const res = await env.call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: d.cookie, origin: `http://127.0.0.1:${env.port}` }, body: receiver() });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(await svc.limitWarning('Claude session at 80%, resets 5:30 pm'), { tried: 1, reached: 0, missed: [d.id] });
    assert.equal(logs[0], 'push: a limit push to phone failed (400 BadWebPushTopic)');
    assert.deepEqual(await svc.resend('chat'), { tried: 1, reached: 0 });
    assert.equal(logs.at(-1), 'push: a repush push to phone failed (400 BadWebPushTopic)');
    reply.body = 'rm -rf the secret folder';
    await svc.resend('chat');
    assert.equal(logs.at(-1), 'push: a repush push to phone failed (400)');
    Object.assign(reply, { status: 403, body: '{"reason":"BadJwtToken"}' });
    await svc.resend('chat');
    assert.equal(logs.at(-1), 'push: the push service refused the key for phone (403 BadJwtToken)');
    Object.assign(reply, { status: 410, body: '{"reason":"Unregistered"}' });
    await svc.resend('chat');
    assert.equal(logs.at(-1), 'push: phone\'s subscription is gone (410 Unregistered); removed');
    for (const l of logs) assert.ok(!l.includes('secret'));
  } finally { svc.stop(); await env.close(); }
});

// ---- L2: the read ----

test('a store\'s read never follows a link, never waits on a FIFO, and takes only a regular file within its cap', async t => {
  const dir = await scratch(t);
  const path = join(dir, 'repush.json');
  const store = createSentStore(path, { maxBytes: 64 });
  assert.deepEqual(await store.read(), {}, 'no file');
  // A link to a good file elsewhere: not read.
  const real = join(dir, 'real.json');
  await writeFile(real, '{"v":1}');
  await symlink(real, path);
  assert.deepEqual(await store.read(), {});
  assert.deepEqual(await createSentStore(real).read(), { v: 1 }, 'the file itself reads');
  await unlink(path);
  // A folder.
  await mkdir(path);
  assert.deepEqual(await store.read(), {});
  await rmdir(path);
  // A FIFO with no writer: a plain read would wait for one for ever. A writer is opened
  // every 0.7 s so a read that did block ends, and the time the two reads took tells the
  // two apart.
  await run('/usr/bin/mkfifo', [path]);
  const release = setInterval(() => { try { closeSync(openSync(path, constants.O_WRONLY | constants.O_NONBLOCK)); } catch { /* no reader is waiting */ } }, 700);
  t.after(() => clearInterval(release));
  const began = Date.now();
  assert.deepEqual(await store.read(), {});
  const ledger = createRepush({ store, send: async () => ({ tried: 0, reached: 0 }), log: () => {} });
  assert.equal(await ledger.load(NOON), 0);
  assert.ok(Date.now() - began < 1000, 'the read did not wait for a writer');
  clearInterval(release);
  await unlink(path);
  // The cap: a file of exactly the cap reads, one byte more does not.
  const fits = JSON.stringify({ v: 1, pad: 'x'.repeat(64 - 16) });
  assert.equal(Buffer.byteLength(fits), 64);
  await writeFile(path, fits);
  assert.deepEqual(await store.read(), JSON.parse(fits));
  await writeFile(path, JSON.stringify({ v: 1, pad: 'x'.repeat(64 - 15) }));
  assert.equal((await stat(path)).size, 65);
  assert.deepEqual(await store.read(), {});
  assert.equal(READ_MAX_BYTES, 1024 * 1024);
  assert.equal(FILE_MAX_BYTES, 64 * 1024);
});

// ---- L3: what the file may say ----

test('urgency is the kind\'s own: a chat entry is never urgent, an approval always, an alert as told, whatever a caller or the file says', async () => {
  const t = kit();
  t.r.note({ kind: 'chat', urgent: true, at: NOON });
  assert.equal(t.r.view().entries[0].urgent, false);
  const at = { since: NOON, lastAt: NOON, count: 0, misses: 0, nextAt: NOON + 10 * MIN };
  const file = {
    v: FILE_VERSION,
    entries: [{ kind: 'chat', key: 'chat', urgent: true, ...at }, { kind: 'approval', key: 'approval', urgent: false, ...at }, { kind: 'alert', key: K(1), urgent: true, ...at }, { kind: 'alert', key: K(2), urgent: 'yes', ...at }],
    sent: [{ at: NOON - 5 * MIN, key: 'chat', urgent: true }, { at: NOON - 4 * MIN, key: 'approval', urgent: false }, { at: NOON - 3 * MIN, key: K(1), urgent: true }, { at: NOON - 2 * MIN, key: K(2) }, { at: NOON - MIN, key: 'limit', urgent: true }, { at: NOON - MIN, key: 'local:other:XYZ' }, { at: NOON - MIN, key: 7 }, { at: NOON - MIN }]
  };
  const l = kit({ store: memStore(file) });
  assert.equal(await l.r.load(NOON), 4);
  assert.deepEqual(l.r.view().entries.map(e => [e.key, e.urgent]), [['chat', false], ['approval', true], [K(1), true], [K(2), false]]);
  assert.deepEqual(l.r.view().sent, [{ at: NOON - 5 * MIN, key: 'chat', urgent: false }, { at: NOON - 4 * MIN, key: 'approval', urgent: true }, { at: NOON - 3 * MIN, key: K(1), urgent: true }, { at: NOON - 2 * MIN, key: K(2), urgent: false }]);
});

// ---- L4: the kill file ----

test('the kill file: nothing is re-sent while it is there, said once a spell; entries are still acknowledged; taken away, what is still unopened goes', async () => {
  let off = true;
  let why = null;
  const t = kit({ killed: () => off, ack: e => (e.kind === 'approval' ? why : null) });
  t.r.note({ kind: 'chat', at: NOON });
  t.r.note({ kind: 'approval', at: NOON });
  for (let m = 0; m <= 9; m++) assert.equal((await t.r.step(NOON + m * MIN)).status, 'none', 'nothing due, nothing said');
  assert.deepEqual(t.logs, []);
  for (let m = 10; m <= 14; m++) assert.equal((await t.r.step(NOON + m * MIN)).status, 'off');
  assert.deepEqual(t.logs, ['repush: the kill file (repush-off) is there; nothing is re-sent while it is']);
  assert.deepEqual(t.sends, []);
  // The card is answered while the switch is on: its entry ends, unsent.
  why = 'answered';
  await t.r.step(NOON + 15 * MIN);
  assert.deepEqual(t.r.view().entries.map(e => e.key), ['chat']);
  off = false;
  assert.equal((await t.r.step(NOON + 16 * MIN)).status, 'sent');
  assert.deepEqual(t.sends, [{ kind: 'chat', urgent: false }]);
  // On again: a new spell, said again.
  off = true;
  assert.equal((await t.r.step(NOON + 26 * MIN)).status, 'off');
  assert.equal(t.logs.filter(l => l.includes('the kill file')).length, 2);
  assert.equal(REPUSH_KILL_FILE, 'repush-off');
});

test('the kill file fails closed: a check that throws, or answers anything but false, reads as there', async () => {
  for (const killed of [() => { throw new Error('no folder'); }, () => true, () => undefined, () => null, () => 'no', () => 0]) {
    const t = kit({ killed });
    t.r.note({ kind: 'approval', at: NOON });
    assert.equal((await t.r.step(NOON + 10 * MIN)).status, 'off', String(killed));
    assert.deepEqual(t.sends, []);
  }
});

test('the kill file through the server\'s own switch: a file named repush-off, read on every pass', async t => {
  const dir = await scratch(t);
  const file = join(dir, REPUSH_KILL_FILE);
  const k = kit({ killed: killSwitch(file, { name: REPUSH_KILL_FILE, log: () => {} }) });
  k.r.note({ kind: 'approval', at: NOON });
  await writeFile(file, '');
  assert.equal((await k.r.step(NOON + 10 * MIN)).status, 'off');
  await unlink(file);
  assert.equal((await k.r.step(NOON + 11 * MIN)).status, 'sent');
  await symlink(join(dir, 'nothing-there'), file);
  assert.equal((await k.r.step(NOON + 21 * MIN)).status, 'off', 'a dangling link is still the switch');
});
