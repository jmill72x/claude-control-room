// "Tell the device in my hand first" (lib/front.mjs, lib/front-routes.mjs; NEXT §193): which
// device counts as in use, how long a card's push waits for the others, and everything that ends
// the wait early. Every device, name and endpoint here is invented, the clocks are the test's
// own (the wall clock and the running one apart), and nothing touches :8322 or data/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, symlink, mkdir, stat, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makePushEnv } from './helpers/push-env.mjs';
import { createFront, createCardHold, createOwedFile, FRESH_MS, TOUCH_MS, HOLD_MS, LOOK_MS, SKEW_MS, MARK_EVERY_MS, OWED_KEEP_MS } from '../lib/front.mjs';
import { createFrontRoutes } from '../lib/front-routes.mjs';
import { createPushService, APPROVAL_REPEAT_MS, CARD_TEXT_MAX_MS } from '../lib/chat-push.mjs';
import { vapidKeys, newVapidKeys } from '../lib/webpush.mjs';
import { cardId } from '../lib/approval-wait.mjs';
import { cardTag } from '../lib/card-notices.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const BODY = 'Jarvis needs an approval';
const tick = () => new Promise(r => setImmediate(r));

// An iPhone and an iPad that take pushes and may approve, the switch, both clocks and timers.
async function rig({ on = true, file = null, more = {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'front-'));
  const s = { on, mono: 1000, streams: new Map(), told: [], quiet: false, timers: [], dir, path: join(dir, 'owed-pushes.json'), failing: new Set() };
  const setTimer = (fn, ms) => { const t = { fn, at: s.mono + ms, done: false }; s.timers.push(t); return t; };
  const r = await makePushEnv({
    answer: url => (s.failing.has(url) ? 500 : 201),
    more: env => {
      s.front = createFront({ devices: env.devices, lastStream: id => s.streams.get(id) ?? null, enabled: () => s.on, now: env.now, mono: () => s.mono });
      return { front: s.front, owedFile: file ?? createOwedFile(s.path, { now: env.now }), quiet: () => s.quiet, mono: () => s.mono, setTimer, clearTimer: t => { t.done = true; }, onPushed: e => s.told.push(e), ...more };
    }
  });
  const phone = await r.device('iPhone'), pad = await r.device('iPad');
  for (const d of [phone, pad]) await r.env.devices.setApprover(d.id, true);
  r.counted.push(phone.id);
  // Time passes on both clocks, each timer at its own moment.
  const advance = async ms => {
    const end = s.mono + ms;
    for (;;) {
      const next = s.timers.filter(t => !t.done && t.at <= end).sort((a, b) => a.at - b.at)[0];
      const to = next ? Math.max(next.at, s.mono) : end;
      r.env.clock.t += to - s.mono;
      s.mono = to;
      if (!next) break;
      next.done = true;
      next.fn();
      await r.svc.idle();
      await tick();
    }
    await r.svc.idle();
    await tick();
  };
  const touch = (d, ago = 0) => s.front.note(d.id, { sent: r.env.clock.t, ago });
  const card = async id => { const c = await r.card(id); await r.svc.idle(); await tick(); return { ...c, id: cardId({ requestId: id, relayedAt: c.since }) }; };
  const got = d => d.opened().map(x => x.notification.body);
  const lines = () => r.logs.filter(l => /^push: (a card|an approval reminder) went to .* first;/.test(l));
  let shut = false;
  const close = async () => { if (shut) return; shut = true; await r.close(); await rm(dir, { recursive: true, force: true }); };
  rigs.push(close);
  return { ...r, s, phone, pad, advance, touch, card, got, lines, close };
}
// A test that fails before its own close must not leave its server open: the file would hang.
const rigs = [];
test.afterEach(async () => { while (rigs.length) await rigs.pop()(); });
// In use for as long as it lasts: a mark every 20 s, touched each time.
async function using(t, d, ms) { for (let left = ms; left > 0; left -= MARK_EVERY_MS) { t.touch(d); await t.advance(Math.min(left, MARK_EVERY_MS)); } }

test('off, and with nobody in hand, a card goes to every device at once, as before', async () => {
  for (const [on, mark] of [[false, true], [true, false]]) {
    const t = await rig({ on });
    if (mark) t.touch(t.pad);
    await t.card('aaaaa');
    assert.deepEqual([t.got(t.phone), t.got(t.pad)], [[BODY], [BODY]], `on ${on}, mark ${mark}`);
    assert.deepEqual(t.lines(), []);
    assert.equal(existsSync(t.s.path), false, 'no file');
    await t.advance(5 * 60e3);
    assert.deepEqual([t.got(t.phone).length, t.got(t.pad).length], [1, 1]);
    await t.close();
  }
});

test('a card goes to the device in use, and to the other a minute later while it is still open', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  assert.deepEqual([t.got(t.phone), t.got(t.pad)], [[], [BODY]]);
  assert.deepEqual(JSON.parse(await readFile(t.s.path, 'utf8')).owed, [t.phone.id], 'who waits is on file while it lasts');
  assert.equal((await stat(t.s.path)).mode & 0o777, 0o600);
  await using(t, t.pad, HOLD_MS - 1);
  assert.deepEqual(t.got(t.phone), [], 'one moment before the minute is up');
  await t.advance(1);
  assert.deepEqual([t.got(t.phone), t.got(t.pad)], [[BODY], [BODY]], 'told at the minute, and the first not again');
  assert.deepEqual(t.lines(), ['push: a card went to iPad first; it was still open 60 s later, so iPhone was told too']);
  assert.equal(existsSync(t.s.path), false, 'nothing is owed any more');
  await using(t, t.pad, 5 * 60e3);
  assert.equal(t.got(t.phone).length, 1, 'once');
  await t.close();
});

test('the page left open and untouched, and a device whose marks stop, are not in use', async () => {
  const t = await rig();
  t.touch(t.pad, TOUCH_MS - 1000);
  assert.equal(t.s.front.inUse().length, 1);
  await t.advance(1000);
  assert.equal(t.s.front.inUse().length, 0);
  t.touch(t.pad);
  await t.card('aaaaa');
  await t.advance(FRESH_MS - 1);
  assert.deepEqual(t.got(t.phone), []);
  await t.advance(LOOK_MS);
  assert.deepEqual(t.got(t.phone), [BODY], 'told within one look of the last mark going stale');
  await t.close();
});

test('put down right after a touch: the others are told at once, and a mark that was under way counts for nothing', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  await t.advance(3e3);
  const late = t.env.clock.t;
  t.s.front.down(t.pad.id, { sent: late + 5 });
  await t.svc.idle();
  assert.deepEqual(t.got(t.phone), [BODY]);
  assert.equal(t.s.front.note(t.pad.id, { sent: late, ago: 0 }), false, 'sent before it was put down');
  await t.close();
});

test('a mark that arrives late, from a clock that is off, or that is no mark counts for nothing', async () => {
  const t = await rig();
  const at = t.env.clock.t;
  for (const [sent, ago] of [[at - FRESH_MS, 0], [at + SKEW_MS + 1, 0], [NaN, 0], [at, -1], [at, Infinity], ['x', 0]]) assert.equal(t.s.front.note(t.pad.id, { sent, ago }), false, `${sent} ${ago}`);
  assert.deepEqual(t.s.front.inUse(), []);
  await t.close();
});

test('the wall clock may jump either way: the other device is still told at the minute', async () => {
  // (Forward by less than a card's own time: one past that is over, and tells nobody.)
  for (const jump of [-3600e3, 2 * 60e3]) {
    const t = await rig();
    await t.card('aaaaa'); // both were pushed to, so the 15 s cap has a time on the old clock
    await t.advance(APPROVAL_REPEAT_MS);
    t.touch(t.pad);
    await t.card('bbbbb');
    assert.deepEqual([t.got(t.phone).length, t.got(t.pad).length], [1, 2]);
    t.env.clock.t += jump;
    await using(t, t.pad, HOLD_MS + LOOK_MS);
    assert.equal(t.got(t.phone).length, 2, `jump ${jump}: ${t.lines().join('; ')}`);
    await t.close();
  }
});

test('the push to the device in use fails, or finds no room in the queue: the others are told at once', async () => {
  const t = await rig();
  t.s.failing.add(t.pad.url);
  t.touch(t.pad);
  await t.card('aaaaa');
  await t.svc.idle();
  await tick();
  assert.deepEqual(t.got(t.phone), [BODY]);
  assert.deepEqual(t.lines(), ['push: a card went to iPad first; the push there failed, so iPhone was told at once']);
  await t.close();
});

test('two cards close together: each waits its own minute, and one push tells of both', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  await using(t, t.pad, 40e3);
  t.touch(t.pad);
  await t.card('bbbbb');
  assert.deepEqual([t.got(t.phone).length, t.got(t.pad).length], [0, 2], 'the second is held while the first is');
  await using(t, t.pad, 20e3);
  assert.equal(t.got(t.phone).length, 1, 'at the first one\'s minute');
  await using(t, t.pad, 3 * 60e3);
  assert.equal(t.got(t.phone).length, 1, 'that push told of the second too');
  await t.close();
});

test('the switch turned off, or quiet hours: nothing waits', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  t.s.on = false;
  await t.advance(LOOK_MS);
  assert.deepEqual(t.got(t.phone), [BODY]);
  assert.deepEqual(t.lines(), ['push: a card went to iPad first; the switch went off, so iPhone was told at once']);
  await t.close();
  const n = await rig();
  n.s.quiet = true;
  n.touch(n.pad);
  await n.card('aaaaa');
  assert.deepEqual(n.got(n.phone), [BODY]);
  await n.close();
});

test('the server stops while a push is held: the next start sends it, once', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  t.svc.stop();
  const start = async () => {
    const sent = [];
    const svc = createPushService({ devices: t.env.devices, store: { subscribe: () => () => {}, openPermissions: () => [] }, socket: { status: () => ({ channelConnected: true }) }, lastStream: () => null, vapid: { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' }, now: t.env.now, log: () => {}, front: createFront({ devices: t.env.devices, now: t.env.now }), owedFile: createOwedFile(t.s.path, { now: t.env.now }), fetchImpl: async url => { sent.push(url); return { status: 201, arrayBuffer: async () => new ArrayBuffer(0) }; } });
    svc.sendOwed();
    await svc.idle();
    await tick();
    svc.stop();
    return sent;
  };
  assert.deepEqual(await start(), [t.phone.url], 'the one that waited, though the switch is off by now');
  assert.deepEqual(await start(), []);
  await t.close();
});

test('a hold that can\'t be saved is no hold', async () => {
  const t = await rig({ file: { write: () => { throw Object.assign(new Error('x'), { code: 'ENOSPC' }); }, read: () => [] } });
  t.touch(t.pad);
  await t.card('aaaaa');
  assert.deepEqual([t.got(t.phone).length, t.got(t.pad).length], [1, 1]);
  await t.close();
});

test('the file: never read through a link, and nothing but device ids of the last day is taken from it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'owed-'));
  const path = join(dir, 'owed.json'), now = () => 10 * OWED_KEEP_MS, f = createOwedFile(path, { now }), id = 'a'.repeat(16);
  f.write([id]);
  assert.deepEqual(f.read(), [id]);
  assert.deepEqual(await readdir(dir), ['owed.json'], 'no temp file left');
  for (const bad of ['{', '[]', JSON.stringify({ v: 1, at: now() - OWED_KEEP_MS, owed: [id] }), JSON.stringify({ v: 1, at: now(), owed: ['../x', 4] })]) { await writeFile(path, bad); assert.deepEqual(f.read(), []); }
  f.write([]);
  assert.equal(existsSync(path), false);
  await writeFile(join(dir, 'real.json'), JSON.stringify({ v: 1, at: now(), owed: [id] }));
  await symlink(join(dir, 'real.json'), path);
  assert.deepEqual(f.read(), []);
  await rm(path);
  await mkdir(path);
  assert.throws(() => f.write([id]));
  await rm(dir, { recursive: true });
});

test('the alert for a longer wait is not made to ring by a hold, and is once the held push failed', async () => {
  const t = await rig();
  t.touch(t.pad);
  const c = await t.card('aaaaa');
  assert.equal(t.svc.approvalReached(c.since), true, 'the phone\'s is on its way');
  assert.equal(t.svc.approvalReached(c.since + 1), false, 'for no card relayed later');
  t.s.failing.add(t.phone.url);
  await using(t, t.pad, HOLD_MS);
  assert.equal(t.svc.approvalReached(c.since), false);
  await t.close();
});

test('`pushed` stays a no until the counted phone took it, and the backup ping\'s reader looks after the wait is over', async () => {
  const t = await rig();
  t.touch(t.pad);
  const c = await t.card('aaaaa');
  assert.equal(t.svc.cardLanded(c.id), false, 'the iPad is not counted');
  await using(t, t.pad, HOLD_MS);
  assert.equal(t.svc.cardLanded(c.id), true);
  await t.close();
  // jarvis/prompt_wait.py: no ping before 300 s, for a card up to 120 s younger than the wait;
  // the file it reads is written once a minute.
  assert.ok(CARD_TEXT_MAX_MS + HOLD_MS + LOOK_MS + APPROVAL_REPEAT_MS + 60e3 < (300 - 120) * 1000);
});

test('the re-sends: an entry already there moves when a hold begins, and none starts', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  assert.deepEqual(t.s.told.map(e => e.kind), ['reminder', 'approval'], 'a move at the start, then the iPad\'s landing');
  await t.close();
});

test('POST /api/front: a paired device\'s touch counts; anyone else is refused and told nothing', async () => {
  const t = await rig();
  const routes = createFrontRoutes({ front: () => t.s.front, devices: t.env.devices, login: 'owner@example.com', log: () => {} });
  const { createServer } = await import('node:http');
  const { call } = await import('./helpers/chat-env.mjs');
  const server = createServer((req, res) => routes.handler(req, res));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const me = { cookie: t.pad.cookie, 'sec-fetch-site': 'same-origin', 'tailscale-user-login': 'owner@example.com' };
  const body = { sent: t.env.clock.t, ago: 0 };
  const post = headers => call({ port: server.address().port, method: 'POST', path: '/api/front', headers, body });
  for (const [change, status] of [[{ cookie: 'x=y' }, 401], [{ 'tailscale-user-login': 'guest@example.com' }, 403], [{ authorization: 'Bearer x' }, 403], [{ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }, 403]]) {
    const r = await post({ ...me, ...change });
    assert.equal(r.status, status, JSON.stringify(change));
    assert.doesNotMatch(r.text, /iPhone|iPad|"on"/);
  }
  assert.deepEqual(t.s.front.inUse(), []);
  assert.deepEqual((await post(me)).json, { on: true, first: true, waits: ['iPhone'] });
  await t.env.devices.setApprover(t.pad.id, false);
  assert.deepEqual((await post(me)).json, { on: false }, 'one that may not approve is told to stop asking');
  await t.env.devices.setApprover(t.pad.id, true);
  t.s.on = false;
  assert.deepEqual((await post(me)).json, { on: false });
  server.closeAllConnections();
  await new Promise(r => server.close(r));
  await t.close();
});

// ---- the reminders ----

const REMINDER = 'Jarvis has waited 10 min on an approval card. Answer it in Needs you in JarvisOS.';

test('a reminder goes the same way when its card has not waited before, and its counts are only of those told', async () => {
  const t = await rig();
  const c = await t.card('aaaaa'); // nobody in hand: both told, nothing waited
  await t.advance(5 * 60e3); // (the test's store closes a card at ten minutes)
  t.touch(t.pad);
  assert.deepEqual(await t.svc.approvalReminder(REMINDER, { cards: [c.id] }), { tried: 2, reached: 1, counted: 0 });
  assert.deepEqual([t.got(t.phone), t.got(t.pad)], [[BODY], [BODY, REMINDER]]);
  assert.deepEqual(JSON.parse(await readFile(t.s.path, 'utf8')).owed, [t.phone.id]);
  const moved = t.s.told.length;
  await using(t, t.pad, HOLD_MS);
  assert.deepEqual([t.got(t.phone), t.got(t.pad)], [[BODY, REMINDER], [BODY, REMINDER]]);
  for (const d of [t.phone, t.pad]) assert.deepEqual(d.opened().map(x => x.notification.tag), [cardTag([c.id]), cardTag([c.id])], 'each names its card, the late one too');
  assert.deepEqual(t.lines(), ['push: an approval reminder went to iPad first; it was still open 60 s later, so iPhone was told too']);
  assert.ok(t.logs.includes('push: an approval reminder went to iPhone'));
  assert.deepEqual(t.s.told.slice(moved).map(e => e.kind), ['reminder'], 'its landing moves the re-sends as any reminder\'s');
  assert.equal(existsSync(t.s.path), false);
  // A second reminder of that card waits for nobody: one wait a card.
  t.touch(t.pad);
  assert.deepEqual(await t.svc.approvalReminder(REMINDER, { cards: [c.id] }), { tried: 2, reached: 2, counted: 1 });
  await t.close();
});

test('a reminder waits for nobody when its card waited already, has no card here, or is answered in the minute', async () => {
  const t = await rig();
  t.touch(t.pad);
  const c = await t.card('aaaaa');
  await using(t, t.pad, HOLD_MS);
  t.touch(t.pad);
  assert.equal((await t.svc.approvalReminder(REMINDER, { cards: [c.id] })).reached, 2);
  assert.equal((await t.svc.approvalReminder(REMINDER, { cards: [null] })).reached, 2, 'a prompt with no card in the chat');
  assert.equal((await t.svc.approvalReminder(REMINDER)).reached, 2, 'no word of its cards');
  await t.close();
  const n = await rig();
  const d = await n.card('bbbbb');
  await n.advance(60e3);
  n.touch(n.pad);
  assert.equal((await n.svc.approvalReminder(REMINDER, { cards: [d.id] })).reached, 1);
  await n.env.store.answerPermission('bbbbb', 'deny', 'iPad');
  await using(n, n.pad, 2 * HOLD_MS);
  assert.deepEqual(n.got(n.phone), [BODY], 'over: the phone hears no more of it');
  await n.close();
});

test('a reminder no device in use took goes to the others at once, and counts there', async () => {
  const t = await rig();
  const c = await t.card('aaaaa');
  await t.advance(60e3);
  t.s.failing.add(t.pad.url);
  t.touch(t.pad);
  assert.deepEqual(await t.svc.approvalReminder(REMINDER, { cards: [c.id] }), { tried: 2, reached: 1, counted: 1 });
  assert.deepEqual(t.got(t.phone), [BODY, REMINDER]);
  await using(t, t.pad, 2 * HOLD_MS);
  assert.equal(t.got(t.phone).length, 2, 'once');
  assert.equal(existsSync(t.s.path), false);
  await t.close();
});

test('a reminder is never left to a device in use that takes no pushes', async () => {
  const t = await rig();
  const c = await t.card('aaaaa');
  await t.advance(60e3);
  const mac = await t.env.pair('Mac');
  await t.env.devices.setApprover(mac.id, true);
  t.s.streams.set(mac.id, 'open');
  t.touch(mac);
  assert.equal(t.s.front.inUse().length, 1);
  assert.equal((await t.svc.approvalReminder(REMINDER, { cards: [c.id] })).reached, 2);
  assert.deepEqual(t.lines(), [], 'nothing waited at all');
  await t.close();
});

test('the alert\'s question is of the cards relayed since: a device that waits for an older one is not about to be told of a newer', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  await using(t, t.pad, 20e3);
  t.touch(t.pad);
  const b = await t.card('bbbbb');
  assert.equal(t.svc.approvalReached(b.since), true);
  await t.env.store.answerPermission('bbbbb', 'deny', 'iPad');
  await using(t, t.pad, LOOK_MS);
  assert.deepEqual([t.got(t.phone).length, t.svc.approvalReached(b.since)], [0, false]);
  await t.close();
});

test('a push already on its way to a device as its wait ends is not sent twice; if it fails, it is sent again', async () => {
  for (const [status, want] of [[201, 1], [500, 2]]) {
    const urls = [];
    let give = null;
    const slow = new Promise(r => { give = r; });
    const t = await rig({ more: { fetchImpl: async url => { urls.push(url); const mine = urls.filter(u => u === url).length; if (url === t.phone.url && mine === 1) await slow; return { status: url === t.phone.url && mine === 1 ? status : 201, arrayBuffer: async () => new ArrayBuffer(0) }; } } });
    // Time passes with nobody waiting for the slow push.
    const pass = async ms => { const end = t.s.mono + ms; for (;;) { const next = t.s.timers.filter(x => !x.done && x.at <= end).sort((a, b) => a.at - b.at)[0]; const to = next ? next.at : end; t.env.clock.t += to - t.s.mono; t.s.mono = to; if (!next) break; next.done = true; next.fn(); await tick(); } await tick(); };
    t.touch(t.pad);
    await t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '{}', relayedAt: t.env.clock.t });
    await pass(20e3); t.touch(t.pad); await pass(20e3);
    t.touch(t.pad); t.touch(t.phone); // picked up: its push goes, and hangs
    await pass(20e3);
    await pass(LOOK_MS);
    const phone = () => urls.filter(u => u === t.phone.url).length;
    assert.equal(phone(), 1);
    give();
    await t.svc.idle();
    await tick();
    await pass(2 * APPROVAL_REPEAT_MS);
    assert.equal(phone(), want, `answered ${status}`);
    await t.close();
  }
});

test('a list of open cards that can\'t be read is no hold, and in the middle of one it ends nothing', () => {
  const s = { mono: 0, broken: true, sends: [], timer: null, on: true };
  const front = { on: () => true, inUse: () => [{ id: 'b', name: 'iPad', push: true }], watch: () => () => {} };
  const hold = createCardHold({ front, openIds: () => { if (s.broken) throw new Error('x'); return ['c1']; }, file: { write: () => {}, read: () => [] }, mono: () => s.mono, setTimer: fn => { s.timer = fn; return 1; }, clearTimer: () => { s.timer = null; }, log: () => {} });
  const start = () => hold.start({ cards: ['c1'], targets: [{ id: 'a', name: 'iPhone' }, { id: 'b', name: 'iPad' }], send: id => { s.sends.push(id); return true; } });
  assert.equal(start().size, 0);
  s.broken = false;
  assert.deepEqual([...start()], ['a']);
  s.broken = true;
  s.mono = HOLD_MS;
  s.timer();
  assert.deepEqual(s.sends, ['a'], 'read as still open: told');
  hold.stop();
});

test('a revoked row still marked as an approver is no device in use', () => {
  const row = { id: 'a', name: 'iPad', approver: true, push: true, revokedAt: null };
  const front = createFront({ devices: { list: () => [row] }, enabled: () => true, now: () => 5, mono: () => 5 });
  front.note('a', { sent: 5, ago: 0 });
  assert.equal(front.inUse().length, 1);
  row.revokedAt = 4;
  assert.equal(front.inUse().length, 0);
});

// ---- who counts as in use, and who is told meanwhile ----

test('a device with no pushes counts only while its Chat is in view: the card is on its screen', async () => {
  for (const [stream, phone] of [['open', []], [null, [BODY]], [1794380000000, [BODY]]]) {
    const t = await rig();
    const mac = await t.env.pair('Mac');
    await t.env.devices.setApprover(mac.id, true);
    t.s.streams.set(mac.id, stream);
    t.touch(mac);
    await t.card('aaaaa');
    assert.deepEqual([t.got(t.phone), t.got(t.pad)], [phone, phone], String(stream));
    // Its Chat left: it can't show the card any more.
    t.s.streams.set(mac.id, null);
    await t.advance(LOOK_MS);
    assert.deepEqual([t.got(t.phone), t.got(t.pad)], [[BODY], [BODY]]);
    await t.close();
  }
});

test('a device that may not approve, or was revoked, is never the one told first', async () => {
  const t = await rig();
  await t.env.devices.setApprover(t.pad.id, false);
  t.touch(t.pad);
  await t.card('aaaaa');
  assert.deepEqual(t.got(t.phone), [BODY]);
  await t.env.devices.setApprover(t.pad.id, true);
  await t.advance(APPROVAL_REPEAT_MS);
  t.touch(t.pad);
  await t.card('bbbbb');
  assert.equal(t.got(t.phone).length, 1);
  await t.env.devices.revoke(t.pad.id);
  await t.advance(LOOK_MS);
  assert.equal(t.got(t.phone).length, 2, 'the device in use went: the other is told at the next look');
  await t.close();
});

test('the waiting device is picked up: it is told then', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  await t.advance(10e3);
  t.touch(t.pad);
  t.touch(t.phone);
  await t.svc.idle();
  assert.deepEqual(t.got(t.phone), [BODY]);
  await using(t, t.phone, 2 * HOLD_MS);
  assert.deepEqual([t.got(t.phone).length, t.got(t.pad).length], [1, 1], 'once each');
  await t.close();
});

test('answered in the minute: the other device never buzzes, and the log says so', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa');
  await t.advance(20e3);
  assert.equal((await t.env.store.answerPermission('aaaaa', 'deny', 'iPad')).ok, true);
  await using(t, t.pad, 5 * 60e3);
  assert.deepEqual([t.got(t.phone), t.got(t.pad)], [[], [BODY]]);
  assert.match(t.lines().join('\n'), /^push: a card went to iPad first; iPhone was not needed \(it was over within 2\d s\)$/);
  assert.equal(existsSync(t.s.path), false);
  await t.close();
});

test('a card a restart brought back waits for nobody', async () => {
  let as = [];
  const n = await rig();
  n.touch(n.pad);
  // The store says `restored` of such a card (lib/chat-store.mjs): the same card, with that mark.
  const heard = [];
  const store = { subscribe: fn => { heard.push(fn); return () => {}; }, openPermissions: () => as };
  const sent = [];
  const svc = createPushService({ devices: n.env.devices, store, socket: { status: () => ({ channelConnected: true }) }, lastStream: () => null, vapid: { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' }, now: n.env.now, log: () => {}, front: n.s.front, owedFile: createOwedFile(join(n.s.dir, 'b.json')), mono: () => n.s.mono, setTimer: () => 0, clearTimer: () => {}, fetchImpl: async url => { sent.push(url); return { status: 201, arrayBuffer: async () => new ArrayBuffer(0) }; } });
  for (const [restored, want] of [[true, [n.phone.url, n.pad.url]], [undefined, [n.pad.url]]]) {
    const request = { requestId: restored ? 'ccccc' : 'ddddd', tool: 'Bash', state: 'open', relayedAt: n.env.clock.t, ...(restored ? { restored } : {}) };
    as = [request];
    sent.length = 0;
    for (const fn of heard) fn({ type: 'permission', request });
    await svc.idle();
    assert.deepEqual(sent.sort(), [...want].sort(), `restored ${restored}`);
    n.env.clock.t += APPROVAL_REPEAT_MS;
    n.touch(n.pad);
  }
  svc.stop();
  await n.close();
});

test('no room in the queue for the push to the device in use: the others don\'t wait for it', async () => {
  let open = null;
  const gate = new Promise(r => { open = r; });
  const urls = [];
  const t = await rig({ more: { sendConcurrency: 1, sendQueueMax: 1, fetchImpl: async url => { urls.push(url); await gate; return { status: 201, arrayBuffer: async () => new ArrayBuffer(0) }; } } });
  // One push is going and one waits: there is no room for a third.
  t.svc.limitWarning('Session limit at 90%. It resets at 3:00 pm.');
  const other = t.svc.checkPush(t.phone.id, 'x'), more = t.svc.checkPush(t.phone.id, 'y');
  t.touch(t.pad);
  await t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '{}', relayedAt: t.env.clock.t });
  assert.deepEqual(t.lines(), ['push: a card went to iPad first; the push there failed, so iPhone was told at once']);
  open();
  await Promise.all([other, more]);
  t.touch(t.pad);
  await t.advance(APPROVAL_REPEAT_MS);
  for (const d of [t.phone, t.pad]) assert.ok(urls.slice(-2).includes(d.url), 'both, as soon as the queue takes them');
  await t.close();
});

test('the 15 s cap\'s own timer tells nobody of a card that waits, and still tells of one that doesn\'t', async () => {
  for (const [close, early] of [[true, 1], [false, 2]]) {
    const t = await rig();
    await t.card('aaaaa');            // both told: the cap runs to 15 s
    await t.advance(5e3);
    await t.card('bbbbb');            // under the cap: held for both till 15 s
    if (close) for (const id of ['aaaaa', 'bbbbb']) await t.env.store.answerPermission(id, 'deny', 'iPad');
    t.touch(t.pad);
    await t.card('ccccc');            // the phone waits for this one
    await t.advance(11e3);
    assert.equal(t.got(t.phone).length, early, close ? 'only the waiting card is open: nothing yet' : 'the second card is told at its own time');
    await using(t, t.pad, HOLD_MS + LOOK_MS);
    assert.equal(t.got(t.phone).length, 2, 'told in the end, and once');
    await t.close();
  }
});

test('only an approval card waits: every other push goes to every device at once', async () => {
  const t = await rig();
  t.touch(t.pad);
  await t.card('aaaaa'); // the phone waits for it all the while
  const n = d => t.got(d).length;
  const was = [n(t.phone), n(t.pad)];
  await t.svc.alertCopy(null);
  await t.svc.boardTokenOff();
  await t.svc.remind({ tag: 'jos-remind-0123456789abcdef', was: null });
  await t.svc.resend('approval');
  assert.deepEqual([n(t.phone) - was[0] > 0, n(t.phone) - was[0]], [true, n(t.pad) - was[1]], 'as many to each');
  // Nor does the hold know of any other kind.
  const src = (await readFile(new URL('../lib/chat-push.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual(src.match(/whoWaits\([^)]{0,30}/g).map(s => s.slice(9)), ['{ kind: \'reminder\', cards, tar', '{ cards: [id], since: p.relaye']);
  await t.close();
});

// ---- the one that matters: no card buzzes nowhere ----

// Whatever happens, a card that stays open is told to every device whose pushes work, no later
// than the wait, one look, the 15 s cap and nothing more. Invented days of touches, devices put
// down, cards that come and go, the switch and the night going on and off, and a device whose
// pushes fail.
function dice(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const LONGEST = HOLD_MS + LOOK_MS + APPROVAL_REPEAT_MS + 1000;

test('whatever happens, no open card is left untold on a device whose pushes work', async () => {
  let held = 0, spared = 0, told = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const roll = dice(seed), pick = list => list[Math.floor(roll() * list.length)];
    const sends = [];
    const t = await rig({ more: { fetchImpl: async url => { const ok = !t.s.failing.has(url); sends.push({ url, at: t.s.mono, ok }); return { status: ok ? 201 : 500, arrayBuffer: async () => new ArrayBuffer(0) }; } } });
    const devices = [t.phone, t.pad];
    const broken = seed % 4 === 0 ? pick(devices) : null;
    if (broken) t.s.failing.add(broken.url);
    const cards = [];
    const letters = 'abcdefghijkmnopqrstuvwxyz';
    const look = what => {
      const open = t.env.store.openPermissions().map(p => p.requestId);
      for (const c of cards) {
        if (!open.includes(c.id)) { if (!c.over) { c.over = true; if (devices.some(d => d !== broken && !sends.some(s => s.url === d.url && s.ok && s.at >= c.at))) spared++; } continue; }
        if (t.s.mono - c.at < LONGEST) continue;
        for (const d of devices) if (d !== broken) { told++; assert.ok(sends.some(s => s.url === d.url && s.ok && s.at >= c.at), `seed ${seed}, ${what}: card ${c.id}, open ${Math.round((t.s.mono - c.at) / 1000)} s, never reached ${d === t.phone ? 'the iPhone' : 'the iPad'}`); }
      }
    };
    for (let i = 0; i < 40; i++) {
      const what = pick(['touch', 'touch', 'touch', 'touch', 'card', 'card', 'answer', 'down', 'time', 'time', 'time', 'long', 'switch', 'quiet']);
      if (what === 'touch') t.touch(pick(devices), pick([0, 0, 1000, 60e3]));
      else if (what === 'card') { const id = Array.from({ length: 5 }, () => pick(letters)).join(''); cards.push({ id, at: t.s.mono, over: false }); await t.card(id); } else if (what === 'answer') { const open = t.env.store.openPermissions(); if (open.length) await t.env.store.answerPermission(pick(open).requestId, 'deny', 'iPad'); } else if (what === 'down') t.s.front.down(pick(devices).id, { sent: t.env.clock.t });
      else if (what === 'switch') { t.s.on = roll() < 0.8; } else if (what === 'quiet') { t.s.quiet = roll() < 0.2; } else await t.advance(what === 'long' ? 70e3 : Math.ceil(roll() * 20e3));
      await t.svc.idle();
      await tick();
      look(what);
    }
    await t.advance(LONGEST);
    look('the end');
    held += t.lines().length;
    await t.close();
  }
  // The days had something to show: waits, cards that ended with a device spared, and cards told.
  assert.ok(held > 60 && spared > 5 && told > 500, `${held} waits, ${spared} spared, ${told} told`);
});

// ---- the page's word, at night; and the wiring ----

test('at night the page is told that nothing waits, whoever is in use', async () => {
  const t = await rig();
  t.touch(t.pad);
  assert.deepEqual(t.s.front.said(t.pad.id), { first: true, waits: ['iPhone'] });
  assert.deepEqual(t.s.front.said(t.phone.id), { first: false, waits: [] });
  const night = createFront({ devices: t.env.devices, enabled: () => true, quiet: () => true, now: t.env.now, mono: () => t.s.mono });
  night.note(t.pad.id, { sent: t.env.clock.t, ago: 0 });
  assert.deepEqual(night.said(t.pad.id), { first: true, waits: [], night: true });
  const broken = createFront({ devices: t.env.devices, enabled: () => true, quiet: () => { throw new Error('x'); }, now: t.env.now, mono: () => t.s.mono });
  broken.note(t.pad.id, { sent: t.env.clock.t, ago: 0 });
  assert.equal(broken.said(t.pad.id).night, true, 'as the wait itself reads it');
  await t.close();
});

// server.mjs starts `claude -p` and can't run in a test: its lines are read.
test('server.mjs: off by default, asked at each use, made only with push on; what is owed is sent at the start, and the route is served', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(src.includes("let front = null;"));
  assert.ok(src.includes('front: () => front !== null } });'), 'the row can\'t be turned on with push off');
  assert.ok(src.includes("if (vapid) front = createFront({ devices: chatDevices, lastStream: id => chat?.lastStream(id) ?? null, enabled: () => switches.get('front') === 'on', quiet: at => isQuiet(at) });"));
  assert.deepEqual(src.match(/switches\.get\('front'\)/g).length, 1);
  assert.match(src, /const push = createPushService\(\{[^\n]*countedDevices, front, owedFile: createOwedFile\(join\(HERE, 'data', OWED_FILE\)\), quiet: at => isQuiet\(at\), /);
  assert.equal(src.match(/push\.sendOwed\(\);/g).length, 1);
  assert.ok(src.indexOf('const push = createPushService(') < src.indexOf('push.sendOwed();'));
  assert.match(src, /const frontRoutes = createFrontRoutes\(\{ front: \(\) => front, hand: \(\) => comingHand, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null, here \}\);/);
  assert.match(src, /if \(frontRoutes\.owns\([^\n]*\) return frontRoutes\.handler\(req, res\);/);
  // server/data is ignored by git, the file in it too.
  assert.match(await readFile(new URL('../../.gitignore', import.meta.url), 'utf8'), /^server\/data\/?$/m);
});

guardLivePort(test, assert);
