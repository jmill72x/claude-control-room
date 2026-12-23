// Remind me (lib/reminders.mjs, lib/reminders-routes.mjs, the push service's `remind`; board
// 54b42be4). Every item, id, device and key is invented; the board is a list here, the file is in
// a temp folder, the pushes go to the test's own fetch, and nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, stat, mkdir, unlink } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createReminders, createReminderFile, refOf, dayTime, wasDue, AGAIN_MS, TRIES_MAX, MAX_DAYS, MAX_AHEAD_MS, MAX_REMINDERS, MAX_STORED, LATE_MS, PASS_MS,
  GONE_KEEP_MS, BOARD_EVERY_MS, REMIND_TAG, REMIND_WORDS, WAS_DUE
} from '../lib/reminders.mjs';
import { createRemindersRoutes, REMINDERS_PATH } from '../lib/reminders-routes.mjs';
import { payloadFor, ttlFor, ALERT_TTL_S, TOPICS } from '../lib/chat-push.mjs';
import { REPUSH_KINDS } from '../lib/repush.mjs';
import { pageConfig } from '../routes.mjs';
import * as page from '../../web/src/lib/orbit/reminders.js';
import { makePushEnv } from './helpers/push-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NY = 'America/New_York';
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const [A, B, C] = [ID(1), ID(2), ID(3)];
const SECRET = 'Buy the MARKER boots';
const item = (id, over = {}) => ({ id, lane: 'idea', text: 'x', title: SECRET, ...over });
const T0 = Date.UTC(2026, 4, 6, 17, 0); // Wed, May 6, 2026, 1:00 PM in New York
const T3 = T0 + 2 * HOUR;               // 3:00 PM there

// The parts a server is made of, over one file and one board, so that `start()` is a restart.
async function make(t, { devices = ['A phone', 'A tablet'], now = T0, answer = () => 201 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'remind-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'data', 'reminders.json');
  const state = { answer };
  const p = await makePushEnv({ answer: url => state.answer(url) });
  t.after(() => p.close());
  const dev = {};
  for (const name of devices) dev[name] = await p.device(name);
  const w = { todos: [item(A), item(B), item(C)], killed: false, boardFails: false, reads: 0, diskFails: false, onPush: null };
  const clock = { t: now };
  const logs = [];
  const start = async () => {
    const file = createReminderFile(path);
    const store = { ...file, write: async v => { if (w.diskFails) throw Object.assign(new Error('private words'), { code: 'ENOSPC' }); return file.write(v); } };
    await store.sweep();
    const s = createReminders({
      store, now: () => clock.t, log: l => logs.push(l), killed: () => w.killed,
      board: async () => { w.reads++; if (w.boardFails) throw new Error('private words'); return { todos: w.todos }; },
      push: async (body, opts) => { await w.onPush?.(); return p.svc.remind(body, opts); },
      targets: () => p.env.devices.pushTargets()
    });
    await s.load();
    return s;
  };
  const say = (s, id, at, was = null, zone = NY, by = 'A phone') => s.set({ item: id, at, zone, was }, by);
  const got = name => dev[name].opened().map(o => o.notification);
  const file = async () => JSON.parse(await readFile(path, 'utf8'));
  return { w, clock, logs, start, say, got, file, path, p, dev, state };
}

// ---- once, at the time, on every device ----

test('at the time he chose both devices get one notification, and never another', async t => {
  const m = await make(t);
  const s = await m.start();
  assert.equal((await m.say(s, A, T3)).status, 200);
  for (const at of [T0, T3 - PASS_MS, T3 - 1]) { m.clock.t = at; await s.pass(); }
  assert.deepEqual([m.got('A phone'), m.got('A tablet')], [[], []]);
  m.clock.t = T3;
  await s.pass();
  const n = { title: 'JarvisOS', body: 'A reminder you set', navigate: `${'http://127.0.0.1'}`, tag: `jos-remind-${refOf(A, T3)}` };
  for (const name of ['A phone', 'A tablet']) {
    const [one, ...rest] = m.got(name);
    assert.deepEqual([one.title, one.body, one.tag, rest.length], [n.title, n.body, n.tag, 0], name);
    assert.ok(one.navigate.endsWith(`/#reminder/${refOf(A, T3)}`));
  }
  for (let i = 1; i < 200; i++) { m.clock.t = T3 + i * 5 * MIN; await s.pass(); }
  assert.deepEqual([m.got('A phone').length, m.got('A tablet').length], [1, 1]);
  // It stays in Needs you until he is done with it, on any device.
  const [e] = (await s.list()).items;
  assert.deepEqual(e, { item: A, at: T3, ref: refOf(A, T3), due: true, told: true, trying: false });
  assert.equal((await m.say(s, A, null, T3, undefined, 'A tablet')).status, 200);
  assert.deepEqual((await s.list()).items, []);
});

test('at night too: nothing holds it', async t => {
  const night = Date.UTC(2026, 4, 7, 7, 0); // 3:00 AM in New York
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, night);
  m.clock.t = night;
  await s.pass();
  assert.equal(m.got('A phone').length, 1);
  assert.equal(m.p.sent[0].init.headers.Urgency, 'high');
});

test('several at one minute: each has its own notification, and none is dropped', async t => {
  const m = await make(t);
  m.w.todos = Array.from({ length: 30 }, (_, i) => item(ID(i + 1)));
  const s = await m.start();
  for (const it of m.w.todos) assert.equal((await m.say(s, it.id, T3)).status, 200);
  m.clock.t = T3;
  await s.pass();
  const tags = m.got('A phone').map(n => n.tag);
  assert.deepEqual([tags.length, new Set(tags).size, m.got('A tablet').length], [30, 30, 30]);
});

// ---- a restart ----

test('a restart before the time loses nothing and sends nothing early', async t => {
  const m = await make(t);
  await m.say(await m.start(), A, T3);
  m.clock.t = T3 - 5 * MIN;
  const s = await m.start();
  await s.pass();
  assert.deepEqual(m.got('A phone'), []);
  m.clock.t = T3 + PASS_MS;
  await s.pass();
  assert.deepEqual(m.got('A phone').map(n => n.body), ['A reminder you set']);
});

test('down at the time: the next start sends it once, with when it was due', async t => {
  for (const [late, body] of [[LATE_MS - 1, 'A reminder you set'], [LATE_MS, 'A reminder you set (was due 3:00 PM)'], [8 * HOUR, 'A reminder you set (was due 3:00 PM)'],
    [9 * HOUR, 'A reminder you set (was due Wed, May 6, 3:00 PM)'], [8 * DAY, 'A reminder you set (was due Wed, May 6, 3:00 PM)']]) {
    const m = await make(t, { devices: ['A phone'] });
    await m.say(await m.start(), A, T3);
    m.clock.t = T3 + late;
    const s = await m.start();
    await s.pass();
    await s.pass();
    assert.deepEqual(m.got('A phone').map(n => n.body), [body], String(late));
  }
});

test('a restart after it was sent repeats nothing, however many', async t => {
  const m = await make(t);
  let s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3;
  await s.pass();
  for (let i = 1; i < 6; i++) { m.clock.t += i * HOUR; s = await m.start(); await s.pass(); }
  assert.deepEqual([m.got('A phone').length, m.got('A tablet').length], [1, 1]);
  assert.equal((await s.list()).items.length, 1, 'and Needs you still has it');
});

test('a server killed while the push is on its way: sent again at the start under the same tag, never lost', async t => {
  const m = await make(t, { devices: ['A phone'] });
  const s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3;
  // The old process: its push landed, and it never got to write that down.
  const file = await new Promise(resolve => { m.w.onPush = async () => { const f = await m.file(); m.w.onPush = null; resolve(f); m.w.diskFails = true; }; s.pass(); });
  assert.deepEqual([file.items[A].tries, file.items[A].sent], [1, null], 'tried is on disk before the push goes');
  await new Promise(ok => setTimeout(ok, 50));
  m.w.diskFails = false;
  await writeFile(m.path, JSON.stringify(file));
  m.clock.t = T3 + 20e3;
  const next = await m.start();
  await next.pass();
  await next.pass();
  const tags = m.got('A phone').map(n => n.tag);
  assert.deepEqual(tags, [tags[0], tags[0]]);
  assert.match(tags[0], REMIND_TAG);
  assert.equal((await m.file()).items[A].sent, m.clock.t);
});

// ---- two devices, and none ----

test('a device that missed it is tried alone; the other one is not rung again', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3;
  m.state.answer = url => (url === m.dev['A phone'].url ? 500 : 201);
  await s.pass();
  assert.equal(m.p.sent.length, 2);
  m.clock.t += AGAIN_MS[0] - 1; await s.pass();
  assert.equal(m.p.sent.length, 2, 'not before its wait is over');
  m.state.answer = () => 201;
  m.clock.t += 1; await s.pass();
  assert.deepEqual(m.p.sent.map(x => x.url === m.dev['A phone'].url), [true, false, true]);
  for (let i = 0; i < 50; i++) { m.clock.t += 10 * MIN; await s.pass(); }
  assert.equal(m.p.sent.length, 3);
});

test('no device took it: tried again on a schedule that ends, across restarts too, and the card can say so', async t => {
  const m = await make(t, { devices: ['A phone'], answer: () => 503 });
  let s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3;
  await s.pass();
  assert.deepEqual((await s.list()).items.map(e => [e.told, e.trying]), [[false, true]]);
  for (const [i, wait] of AGAIN_MS.entries()) {
    m.clock.t += wait - 1; await s.pass();
    assert.equal(m.p.sent.length, i + 1, `try ${i + 2} waits its time`);
    m.clock.t += 1; await s.pass();
    assert.equal(m.p.sent.length, i + 2);
  }
  assert.equal(m.p.sent.length, TRIES_MAX);
  for (let i = 0; i < 5; i++) { m.clock.t += DAY; s = await m.start(); await s.pass(); await s.pass(); }
  assert.equal(m.p.sent.length, TRIES_MAX, 'the tries are counted in the file');
  assert.deepEqual((await s.list()).items.map(e => [e.told, e.trying]), [[false, false]]);
  assert.equal(m.logs.filter(l => /no device took one/.test(l)).length, 1);
});

test('a restart between the tries adds none to them', async t => {
  const m = await make(t, { devices: ['A phone'], answer: () => 503 });
  let s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3;
  for (let i = 0; i < 4; i++) { await s.pass(); m.clock.t += 30e3; s = await m.start(); }
  for (let i = 0; i < 40; i++) { await s.pass(); m.clock.t += HOUR; }
  assert.equal(m.p.sent.length, TRIES_MAX);
});

test('moved after one device missed it: at the new time it goes to both', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3;
  m.state.answer = url => (url === m.dev['A phone'].url ? 500 : 201);
  await s.pass();
  m.state.answer = () => 201;
  assert.equal((await m.say(s, A, T3 + HOUR, T3)).status, 200);
  const before = m.p.sent.length;
  m.clock.t = T3 + HOUR;
  await s.pass();
  assert.equal(m.p.sent.length - before, 2);
});

test('no device takes notifications: the list says so, and one turned on soon after still gets it', async t => {
  const m = await make(t, { devices: [] });
  const s = await m.start();
  assert.deepEqual((await s.list()).to, []);
  assert.equal((await m.say(s, A, T3)).status, 200, 'Needs you still shows it then');
  m.clock.t = T3;
  await s.pass();
  m.dev['A phone'] = await m.p.device('A phone');
  assert.deepEqual((await s.list()).to, ['A phone']);
  m.clock.t += AGAIN_MS[0];
  await s.pass();
  assert.equal(m.got('A phone').length, 1);
});

test('the kill file holds every push and loses none; the list says no device gets one', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  m.w.killed = true;
  m.clock.t = T3;
  await s.pass();
  assert.deepEqual([m.p.sent.length, (await s.list()).to], [0, []]);
  m.w.killed = false;
  m.clock.t = T3 + HOUR;
  await s.pass();
  assert.deepEqual(m.got('A phone').map(n => n.body), ['A reminder you set (was due 3:00 PM)']);
});

// ---- the item ----

test('finished: the reminder goes with it, and does not come back when the item is opened again', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  await m.say(s, B, T3);
  m.w.todos = [item(A, { lane: 'done' }), item(B, { lane: 'doing' })];
  m.clock.t += BOARD_EVERY_MS;
  await s.pass();
  m.w.todos = [item(A), item(B)];
  assert.deepEqual((await s.list()).items.map(e => e.item), [B]);
  assert.deepEqual(Object.keys((await m.file()).items), [B]);
  m.clock.t = T3;
  await s.pass();
  assert.deepEqual(m.got('A phone').map(n => n.tag), [`jos-remind-${refOf(B, T3)}`]);
});

test('finished in the last minute before its time: still not sent', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3 - 1000; await s.pass();
  m.w.todos = [item(A, { lane: 'done' })];
  m.clock.t = T3; await s.pass();
  assert.equal(m.p.sent.length, 0);
});

test('deleted or archived: nothing shows and nothing goes; a board written without it by mistake and put back has it again', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  await m.say(s, B, T3);
  m.w.todos = [item(C)];
  m.clock.t = T3;
  await s.pass();
  assert.deepEqual([m.p.sent.length, (await s.list()).items], [0, []]);
  m.w.todos = [item(B), item(C)];
  m.clock.t = T3 + HOUR;
  await s.pass();
  assert.deepEqual(m.got('A phone').map(n => n.body), ['A reminder you set (was due 3:00 PM)']);
  m.clock.t = T3 + GONE_KEEP_MS;
  await s.list();
  assert.deepEqual(Object.keys((await m.file()).items), [B], 'gone for good a day after its time');
});

test('the board can\'t be read: what is due waits for it, once said, and then goes', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  m.w.boardFails = true;
  m.clock.t = T3;
  for (let i = 0; i < 5; i++) { await s.pass(); m.clock.t += PASS_MS; }
  assert.equal(m.p.sent.length, 0);
  assert.equal(m.logs.filter(l => /the board could not be read/.test(l)).length, 1);
  m.w.boardFails = false;
  await s.pass();
  assert.equal(m.got('A phone').length, 1);
});

test('with nothing set the board is never read, and with nothing due once a minute', async t => {
  const m = await make(t);
  const s = await m.start();
  for (let i = 0; i < 20; i++) { m.clock.t += PASS_MS; await s.pass(); }
  assert.equal(m.w.reads, 0);
  await m.say(s, A, m.clock.t + DAY - ((m.clock.t + DAY) % MIN));
  m.w.reads = 0;
  for (let i = 0; i < 30; i++) { m.clock.t += PASS_MS; await s.pass(); }
  assert.equal(m.w.reads, 5);
});

// ---- setting, changing, taking away ----

test('one an item: a new time takes the old one\'s place, and only the new one goes', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  const r = await m.say(s, A, T3 + HOUR, T3);
  assert.deepEqual(r.body.reminders.items.map(e => e.at), [T3 + HOUR]);
  m.clock.t = T3; await s.pass();
  assert.equal(m.p.sent.length, 0);
  m.clock.t = T3 + HOUR; await s.pass();
  assert.deepEqual(m.got('A phone').map(n => n.tag), [`jos-remind-${refOf(A, T3 + HOUR)}`]);
  // In 1 hour, on one that was sent: it goes again then, under another tag.
  await m.say(s, A, T3 + 2 * HOUR, T3 + HOUR);
  assert.deepEqual((await s.list()).items.map(e => [e.due, e.told]), [[false, false]]);
  m.clock.t = T3 + 2 * HOUR; await s.pass();
  assert.equal(m.got('A phone').length, 2);
});

test('two devices: a tap on an old page changes nothing, and is told what is set now', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  await m.say(s, A, T3 + HOUR, T3, NY, 'A tablet');
  // The phone still shows 3:00 PM: neither its OK nor its new time undoes the tablet's.
  for (const r of [await m.say(s, A, null, T3), await m.say(s, A, T3 + 5 * HOUR, T3), await m.say(s, A, T3 + 5 * HOUR, null)]) {
    assert.deepEqual([r.status, r.body.reminders.items.map(e => e.at)], [409, [T3 + HOUR]]);
    assert.match(r.body.error, /changed on another device/);
  }
  // A tap whose answer was lost, tapped again: done already, both ways.
  assert.equal((await m.say(s, A, T3 + HOUR, T3)).status, 200);
  assert.equal((await m.say(s, A, null, T3 + HOUR)).status, 200);
  assert.equal((await m.say(s, A, null, T3 + HOUR)).status, 200);
});

test('taken away or moved while its push is on the way: that stands', async t => {
  for (const at of [null, T3 + HOUR]) {
    const m = await make(t);
    const s = await m.start();
    await m.say(s, A, T3);
    m.clock.t = T3;
    m.w.onPush = async () => { m.w.onPush = null; assert.equal((await m.say(s, A, at, T3)).status, 200); };
    await s.pass();
    const list = (await s.list()).items;
    assert.deepEqual(list.map(e => [e.at, e.told]), at === null ? [] : [[at, false]]);
  }
});

test('what is refused: a past time, more than 30 days, a done or missing item, too many, and anything odd', async t => {
  const m = await make(t);
  const s = await m.start();
  m.w.todos = [item(A), item(B, { lane: 'done' })];
  const status = async (...a) => (await m.say(s, ...a)).status;
  assert.deepEqual([await status(A, T0), await status(A, T0 - MIN), await status(B, T3), await status(C, T3)], [409, 409, 409, 409]);
  assert.deepEqual([await status(A, T0 + MAX_AHEAD_MS + MIN), MAX_DAYS], [409, 30]);
  assert.equal(await status(A, T0 + MAX_AHEAD_MS), 200);
  await m.say(s, A, null, T0 + MAX_AHEAD_MS);
  for (const at of [T3 + 1, 'soon', NaN, undefined, 1.5, [T3]]) assert.equal(await status(A, at), 400, String(at));
  for (const zone of [undefined, null, '', 'Mars/Base', '../etc', 'x'.repeat(65), 7]) assert.equal((await s.set({ item: A, at: T3, zone, was: null })).status, 400, String(zone));
  for (const body of [null, [], 'x', { item: 'an odd id', at: T3, zone: NY, was: null }, { item: A, at: T3, zone: NY }, { item: A, at: T3, zone: NY, was: null, text: 'words' }, { lost: 'x' }]) {
    assert.equal((await s.set(body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual((await s.list()).items, []);
  m.w.todos = Array.from({ length: MAX_REMINDERS + 1 }, (_, i) => item(ID(i + 1)));
  for (let i = 1; i <= MAX_REMINDERS; i++) assert.equal(await status(ID(i), T3), 200);
  const full = await m.say(s, ID(MAX_REMINDERS + 1), T3);
  assert.deepEqual([full.status, /30 reminders/.test(full.body.error)], [409, true]);
  assert.equal(await status(ID(1), T3 + HOUR, T3), 200, 'one that is there can still move');
  // Those of deleted items take no room.
  m.w.todos = m.w.todos.slice(5);
  assert.equal(await status(ID(MAX_REMINDERS + 1), T3), 200);
});

test('however many of missing items are kept, a restart loses none of an item on the board, and damages no file', async t => {
  const m = await make(t, { devices: [] });
  let s = await m.start();
  const batch = from => Array.from({ length: MAX_REMINDERS - 1 }, (_, i) => item(ID(from + i)));
  // Three boards one after another, as when old items are archived and new ones come. The very
  // first one set is on all three.
  assert.equal((await m.say(s, A, T3)).status, 200);
  for (const from of [100, 200, 300]) {
    m.w.todos = [item(A), ...batch(from)];
    for (const t of m.w.todos.slice(1)) assert.equal((await m.say(s, t.id, T3)).status, 200);
  }
  const ids = async () => Object.keys((await m.file()).items);
  assert.equal((await ids()).length, MAX_STORED);
  s = await m.start();
  const list = await s.list();
  assert.deepEqual([list.items.map(e => e.item), list.lost], [m.w.todos.map(t => t.id), null]);
  // Of the missing ones the first set made room, and those of the second board are back with it.
  assert.deepEqual((await ids()).filter(id => id < ID(200)), [A, ID(100 + MAX_REMINDERS - 2)]);
  m.w.todos = [item(A), ...batch(200)];
  assert.equal((await s.list()).items.length, MAX_REMINDERS);
  // All of them on the board again: more than there can be, so no new one, and none is lost.
  m.w.todos = [item(A), ...batch(100), ...batch(200), ...batch(300), item(B)];
  assert.equal((await m.say(s, B, T3)).status, 409);
  s = await m.start();
  assert.equal((await s.list()).items.length, MAX_STORED);
});

test('a tap that can\'t be saved is refused and changes nothing', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  m.w.diskFails = true;
  await assert.rejects(m.say(s, A, T3 + HOUR, T3));
  await assert.rejects(m.say(s, B, T3));
  assert.deepEqual((await s.list()).items.map(e => [e.item, e.at]), [[A, T3]]);
  // The disk full at the time: it goes all the same, is not repeated, and is written down once it can be.
  m.clock.t = T3;
  await s.pass(); await s.pass();
  assert.equal(m.got('A phone').length, 1);
  assert.equal(m.logs.filter(l => /could not be written/.test(l)).length, 1);
  m.w.diskFails = false;
  m.clock.t += BOARD_EVERY_MS; await s.pass();
  assert.equal((await m.file()).items[A].sent, T3);
  assert.ok(!m.logs.some(l => /private/.test(l)));
});

// ---- the clocks ----

test('a change of the clocks in between leaves the time he chose on the wall, both ways, on the page and here', () => {
  // The page's own choices in a zone that changes its clocks, in a child: this process keeps its own.
  const src = `import { dayTime, wasDue } from ${JSON.stringify(new URL('../lib/reminders.mjs', import.meta.url).href)};
    import * as page from ${JSON.stringify(new URL('../../web/src/lib/orbit/reminders.js', import.meta.url).href)};
    const z = 'America/New_York', out = [];
    // Clocks go forward on Sun, Mar 14, 2027 and back on Sun, Nov 7, 2027, both at 2 AM.
    for (const [now, picked] of [[new Date(2027, 2, 13, 14, 0), '2027-03-14T15:00'], [new Date(2027, 10, 6, 14, 0), '2027-11-07T15:00'], [new Date(2027, 2, 13, 14, 0), '2027-03-14T02:30'], [new Date(2027, 10, 6, 14, 0), '2027-11-07T01:30']]) {
      const at = page.pickedAt(picked);
      out.push([(at - now) / 3600e3, page.dayTime(at), dayTime(at, z), wasDue(at, z, at + 3 * 3600e3)]);
    }
    const hour = page.quickTimes(new Date(2027, 10, 7, 1, 30).getTime())[0].at - new Date(2027, 10, 7, 1, 30).getTime();
    const morning = [new Date(2027, 2, 13, 21, 0), new Date(2027, 10, 6, 21, 0)].map(d => page.quickTimes(d.getTime()).find(c => c.label === 'Tomorrow morning')).map(c => page.dayTime(c.at));
    const last = [page.lastAt(new Date(2027, 1, 20, 9, 0).getTime()), page.lastAt(new Date(2027, 9, 20, 9, 0).getTime())].map((x, i) => [page.dayTime(x), (x - [new Date(2027, 1, 20, 9, 0), new Date(2027, 9, 20, 9, 0)][i]) / 86400e3]);
    console.log(JSON.stringify([out, hour / 3600e3, morning, last]));`;
  const [out, hour, morning, last] = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', src], { env: { ...process.env, TZ: NY }, encoding: 'utf8' }));
  assert.deepEqual(out[0], [24, 'Sun, Mar 14, 3:00 PM', 'Sun, Mar 14, 3:00 PM', '3:00 PM']);
  assert.deepEqual(out[1], [26, 'Sun, Nov 7, 3:00 PM', 'Sun, Nov 7, 3:00 PM', '3:00 PM']);
  // 2:30 AM does not happen that night: the page says 3:30, which is when it goes. 1:30 AM twice: the first, and it says which.
  assert.deepEqual([out[2][1], out[2][2]], ['Sun, Mar 14, 3:30 AM', 'Sun, Mar 14, 3:30 AM']);
  assert.deepEqual([out[3][1], out[3][0]], ['Sun, Nov 7, 1:30 AM EDT', 11.5]);
  assert.equal(hour, 1, 'In 1 hour is an hour, also in the hour that comes twice');
  assert.deepEqual(morning, ['Sun, Mar 14, 8:00 AM', 'Sun, Nov 7, 8:00 AM']);
  // The last time the page offers is one the server takes, on either side of a change.
  assert.deepEqual(last.map(l => l[0]), ['Mon, Mar 22, 9:00 AM', 'Fri, Nov 19, 9:00 AM']);
  assert.ok(last.every(l => l[1] * DAY <= MAX_AHEAD_MS) && last[0][1] < 30 && last[1][1] > 30);
});

test('the words of a late one: in the zone he set it in, in the one fixed shape', () => {
  assert.equal(dayTime(T3, NY), 'Wed, May 6, 3:00 PM');
  assert.equal(dayTime(T3, 'Asia/Tokyo'), 'Thu, May 7, 4:00 AM');
  assert.equal(dayTime(Date.UTC(2026, 4, 6, 4, 5), NY), 'Wed, May 6, 12:05 AM');
  assert.equal(dayTime(Date.UTC(2026, 4, 6, 16, 5), NY), 'Wed, May 6, 12:05 PM');
  assert.equal(wasDue(T3, NY, T3 + LATE_MS - 1), null);
  for (const now of [T3 + LATE_MS, T3 + DAY, T3 + 400 * DAY]) assert.match(wasDue(T3, NY, now), WAS_DUE);
  assert.equal(wasDue(T3, NY, T3 + DAY), 'Wed, May 6, 3:00 PM');
  for (let h = 0; h < 24 * 40; h += 5) assert.match(dayTime(T0 + h * HOUR, NY), WAS_DUE);
});

// ---- the notification ----

test('it never names the item, whatever the item is called; the words are fixed and odd ones are left out', async t => {
  const site = 'https://mini.example.ts.net';
  const tag = `jos-remind-${refOf(A, T3)}`;
  assert.deepEqual(payloadFor('remind', site, { tag, was: null }), { web_push: 8030, notification: { title: 'JarvisOS', body: REMIND_WORDS, navigate: `${site}/#reminder/${refOf(A, T3)}`, tag } });
  assert.equal(payloadFor('remind', site, { tag, was: 'Tue, Dec 22, 3:00 PM' }).notification.body, 'A reminder you set (was due Tue, Dec 22, 3:00 PM)');
  for (const was of [SECRET, '3:00 PM\nmore', '3:00 PM ', 7, ['3:00 PM']]) assert.equal(payloadFor('remind', site, { tag, was }).notification.body, REMIND_WORDS, String(was));
  for (const bad of [undefined, 'jos-approval', `${tag}0`, `${tag}\n`, 'jos-remind-/../x']) {
    assert.deepEqual(payloadFor('remind', site, { tag: bad }).notification, { title: 'JarvisOS', body: REMIND_WORDS, navigate: `${site}/#overview` });
  }
  assert.equal(payloadFor('remind', 'https://x.example/evil', { tag }).notification.navigate, `/#reminder/${refOf(A, T3)}`);
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3 + HOUR;
  await s.pass();
  const said = JSON.stringify([m.got('A phone'), m.logs, m.p.logs, await m.file()]);
  assert.ok(!/MARKER|boots/.test(said), said);
  assert.ok(!JSON.stringify([m.got('A phone'), m.logs, m.p.logs]).includes(A), 'and no id in the notification or the log');
});

test('its own kind: no Topic, kept as long as an alert, and the re-sends of unopened pushes know nothing of it', async t => {
  assert.equal(ttlFor('remind'), ALERT_TTL_S);
  assert.ok(!Object.hasOwn(TOPICS, 'remind') && !REPUSH_KINDS.includes('remind'));
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  m.clock.t = T3;
  await s.pass();
  assert.deepEqual([m.p.sent[0].init.headers.Topic, m.p.sent[0].init.headers.TTL], [undefined, String(ALERT_TTL_S)]);
  const src = await readFile(new URL('../lib/chat-push.mjs', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('  async function toAll('), src.indexOf('  // A local alert (lib/local-alerts.mjs) to every paired device'));
  assert.ok(fn.length > 100 && !/pushed\(|onPushed/.test(fn), 'it tells the re-sends nothing');
});

// ---- the file ----

test('the file: 0600, no words of the item, gitignored, and gone temp files', async t => {
  const m = await make(t);
  const s = await m.start();
  await m.say(s, A, T3);
  assert.equal((await stat(m.path)).mode & 0o777, 0o600);
  assert.deepEqual(await m.file(), { v: 1, items: { [A]: { at: T3, zone: NY, device: 'A phone', tries: 0, sent: null } } });
  assert.deepEqual(await readdir(join(m.path, '..')), ['reminders.json']);
  assert.match(await readFile(new URL('../../.gitignore', import.meta.url), 'utf8'), /^server\/data\/$/m);
});

test('a damaged file stops nothing: what can be read is kept, the rest is said once he looks, and until he has read it', async t => {
  const good = { at: T3, zone: NY, device: 'A phone', tries: 0, sent: null };
  const files = [['cut short', '{"v":1,"items":{"0a1b', []], ['empty', '', []], ['a list', '[]', []], ['another version', JSON.stringify({ v: 2, items: { [A]: good } }), []], ['too long', ' '.repeat(70_000), []],
    ['one bad time', JSON.stringify({ v: 1, items: { [A]: good, [B]: { ...good, at: 'soon' } } }), [A]],
    ['a bad zone, sent, tries and id', JSON.stringify({ v: 1, items: { [A]: good, [B]: { ...good, zone: 'Mars/Base' }, [C]: { ...good, sent: 'x' }, [ID(4)]: { ...good, tries: -1 }, odd: good } }), [A]]];
  for (const [what, text, left] of files) {
    const m = await make(t, { devices: [] });
    await mkdir(join(m.path, '..'), { recursive: true });
    await writeFile(m.path, text);
    m.clock.t = T0 + HOUR;
    let s = await m.start();
    let list = await s.list();
    assert.deepEqual([list.items.map(e => e.item), list.lost], [left, T0 + HOUR], what);
    assert.equal(await readFile(`${m.path}.damaged`, 'utf8'), text, 'the old file is kept');
    assert.equal(m.logs.filter(l => /could not be read/.test(l)).length, 1);
    m.clock.t += HOUR;
    s = await m.start();
    assert.equal((await s.list()).lost, T0 + HOUR, 'a restart before he looked does not hide it');
    assert.equal((await m.say(s, B, T3 + HOUR)).status, 200, 'and new ones can be set');
    assert.equal((await s.set({ lost: 5 })).status, 200);
    assert.equal((await s.list()).lost, T0 + HOUR, 'not by a tap on another line');
    list = (await s.set({ lost: T0 + HOUR })).body.reminders;
    assert.equal(list.lost, null);
    s = await m.start();
    assert.deepEqual([(await s.list()).lost, (await s.list()).items.length], [null, left.length + 1]);
  }
});

test('a folder, or a file that can\'t be moved, in the file\'s place: the server starts, and says so', async t => {
  const m = await make(t, { devices: [] });
  await mkdir(join(m.path, 'x'), { recursive: true });
  const s = await m.start();
  assert.equal((await s.list()).lost, T0);
  assert.equal((await m.say(s, A, T3)).status, 200);
  // A missing file is nothing wrong.
  await unlink(m.path);
  const again = await m.start();
  assert.deepEqual([(await again.list()).lost, (await again.list()).items], [null, []]);
});

// ---- the route ----

test('the route: a paired device with the owner\'s login, from the page itself, and no Shortcut key', async t => {
  const m = await make(t, { now: Date.now() });
  const s = await m.start();
  const logs = [];
  const routes = createRemindersRoutes({ reminders: s, devices: m.p.env.devices, login: 'owner@example.test', log: l => logs.push(l) });
  const at = m.clock.t - (m.clock.t % MIN) + HOUR;
  const call = async ({ method = 'GET', headers = {}, body = null } = {}) => {
    const { Readable } = await import('node:stream');
    const req = Object.assign(Readable.from(body === null ? [] : [Buffer.from(JSON.stringify(body))]), {
      method, url: REMINDERS_PATH, socket: { encrypted: false },
      headers: { host: 'mini.example.ts.net', cookie: m.dev['A phone'].cookie, 'tailscale-user-login': 'owner@example.test', ...(method === 'POST' ? { 'content-type': 'application/json', origin: 'http://mini.example.ts.net' } : {}), ...headers }
    });
    let status = null, text = '';
    const res = { headersSent: false, writeHead: (c, h) => { status = c; res.headers = h; return res; }, setHeader() {}, end: b => { text = String(b ?? ''); } };
    await routes.handler(req, res);
    return { status, headers: res.headers, body: JSON.parse(text) };
  };
  const set = { item: A, at, zone: NY, was: null };
  assert.deepEqual([(await call({ headers: { cookie: '' } })).status, (await call({ headers: { 'tailscale-user-login': 'x@example.test' } })).status], [401, 403]);
  for (const headers of [{ cookie: '' }, { 'tailscale-user-login': undefined }, { origin: 'https://evil.example' }, { 'content-type': 'text/plain' }, { authorization: 'Bearer x' }]) {
    const r = await call({ method: 'POST', headers, body: set });
    assert.ok(r.status >= 400 && r.status < 500, `${JSON.stringify(headers)} ${r.status}`);
  }
  assert.equal((await call({ method: 'DELETE' })).status, 405);
  assert.deepEqual((await call()).body.reminders.items, []);
  const r = await call({ method: 'POST', body: set });
  assert.deepEqual([r.status, r.body.reminders.items.map(e => e.at), r.body.reminders.to], [200, [at], ['A phone', 'A tablet']]);
  assert.equal(r.headers['Cache-Control'], 'no-store');
  assert.equal((await m.file()).items[A].device, 'A phone');
  m.w.boardFails = true;
  const failed = await call();
  assert.deepEqual([failed.status, /private/.test(JSON.stringify([failed, logs]))], [500, false]);
  assert.ok(logs.some(l => /^reminders: one set for .* by A phone$/.test(l)));
  assert.ok(!logs.some(l => l.includes(A) || /MARKER/.test(l)));
  assert.deepEqual([routes.owns(REMINDERS_PATH), routes.owns('/api/reminders/x')], [true, false]);
});

test('server.mjs: read before it listens, sent once the push is set up, and never in the dashboard; it writes no board and tells the lead nothing', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const at = s => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('await remindersFile.sweep();') < at('await reminders.load();') && at('await reminders.load();') < at('server.listen(PORT'));
  assert.ok(at('remindPush = (body, opts) => push.remind(body, opts);') < at('  remindersPass();'));
  assert.match(src, /remindTargets = \(\) => \(push\.on\(\) \? chatDevices\.pushTargets\(\) : \[\]\);/);
  assert.match(src, /setInterval\(remindersPass, REMINDERS_PASS_MS\)\.unref\(\);/);
  assert.match(src, /const remindersRoutes = createRemindersRoutes\(\{ reminders, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\);/);
  assert.ok(at("if (remindersRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return remindersRoutes.handler(req, res);") < at("if (req.url.startsWith('/api/')) return api(req, res);"));
  const open = (await readFile(new URL('../routes.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/reminders\.mjs|reminders\.json/.test(open) && !/reminders/.test(JSON.stringify(pageConfig({ reminders: 1 }, null))));
  const lib = (await readFile(new URL('../lib/reminders.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/chatStore|append|events|\.save\(|todos\.write|title|\.text\b/i.test(lib));
});

test('the page and the server say the same: the tag, the address, the limits and the words', async () => {
  const sw = await readFile(new URL('../../web/public/sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes(`const REMIND_TAG = ${REMIND_TAG};`));
  assert.deepEqual([page.MAX_DAYS, page.HOLD_MS >= 500], [MAX_DAYS, true]);
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (let h = 0; h < 48; h++) assert.equal(page.dayTime(T0 + h * HOUR), dayTime(T0 + h * HOUR, here));
});

guardLivePort(test, assert);
