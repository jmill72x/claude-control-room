// Nothing waits a day unseen (lib/waited.mjs, lib/waited-routes.mjs, the ask log's `open`, the
// push service's `waited`; NEXT §201). Every item, draft, name and word is invented; the file is in
// a temp folder, the pushes go to the test's own stand-in, and nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, stat, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createWaited, waitedWords, isWaitedPush, dayStart, draftSince, asksHim, inHours,
  DAY_MS, PASS_MS, FROM_HOUR, TO_HOUR, TRIES_A_DAY, WAITED_TAG, WAITED_FALLBACK
} from '../lib/waited.mjs';
import { createWaitedRoutes, WAITED_PATH } from '../lib/waited-routes.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { createAskLog } from '../lib/ask-log.mjs';
import { payloadFor, ttlFor, ALERT_TTL_S, TOPICS } from '../lib/chat-push.mjs';
import { REPUSH_KINDS } from '../lib/repush.mjs';
import { SWITCH_ROWS } from '../lib/switches.mjs';
import { pageConfig } from '../routes.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { makePushEnv } from './helpers/push-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const [A, B, C] = [ID(1), ID(2), ID(3)];
const SECRET = 'Tulips by the SHED door';
const ask = (id, kind = 'decide', over = {}) => ({ id, lane: 'idea', text: 'x', title: SECRET, ask: { kind, what: 'Tulips or roses by the shed?', why: 'The bed is dug.' }, ...over });
// Local times, so the hours are this machine's whatever its zone.
const at = (d, h = 0, min = 0) => new Date(2031, 2, d, h, min).getTime();
const NOON = at(5, 12);
const draft = (id, over = {}) => ({ id, title: SECRET, text: 'A post about the shed', created: NOON, editedAt: null, dryRun: false, media: null, held: false, ...over });

// The parts over one file and one world, so that `start()` is a restart.
async function make(t, { now = NOON } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'waited-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const path = join(dir, 'data', 'waited.json');
  const w = { asks: [], queue: { status: 'ok', drafts: [], unreadable: 0, more: 0 }, answered: [], off: new Set(), on: true, devices: 2, reached: 2, diskFails: false };
  const clock = { t: now };
  const logs = [], pushes = [];
  const start = async () => {
    const file = createReminderFile(path);
    const store = { ...file, write: async v => { if (w.diskFails) throw Object.assign(new Error('private words'), { code: 'ENOSPC' }); return file.write(v); } };
    const s = createWaited({
      store, asks: async () => w.asks, drafts: async () => w.queue, answered: async () => w.answered, holds: item => w.off.has(item.id), on: () => w.on,
      push: async body => { pushes.push(body); return { tried: w.devices, reached: w.reached }; }, targets: () => Array.from({ length: w.devices }, (_, i) => ({ id: `d${i}` })),
      now: () => clock.t, log: l => logs.push(l)
    });
    await s.load();
    return s;
  };
  const file = async () => JSON.parse(await readFile(path, 'utf8'));
  return { w, clock, logs, pushes, start, file, path };
}
const lookAt = async (m, s, when) => { m.clock.t = when; await s.pass(); };

// ---- the words ----

test('the words: a count and nothing else, and only these go out', () => {
  assert.equal(waitedWords({ posts: 1 }), 'A post has waited a day for your review.');
  assert.equal(waitedWords({ posts: 3 }), '3 posts have waited a day for your review.');
  assert.equal(waitedWords({ asks: 1 }), 'A question has waited a day for your answer.');
  assert.equal(waitedWords({ asks: 12 }), '12 questions have waited a day for your answer.');
  assert.equal(waitedWords({ posts: 1, asks: 1 }), 'A post and a question have waited a day for you.');
  assert.equal(waitedWords({ posts: 2, asks: 5 }), '2 posts and 5 questions have waited a day for you.');
  assert.equal(waitedWords({ posts: 500, asks: 1000 }), '99 posts and 99 questions have waited a day for you.');
  assert.equal(waitedWords({}), WAITED_FALLBACK);
  assert.equal(waitedWords(), WAITED_FALLBACK);
  for (const [posts, asks] of [[1, 0], [2, 0], [99, 0], [0, 1], [0, 2], [0, 99], [1, 1], [1, 7], [10, 1], [45, 60]]) assert.ok(isWaitedPush(waitedWords({ posts, asks })), `${posts}, ${asks}`);
  assert.ok(isWaitedPush(WAITED_FALLBACK));
  for (const odd of [null, 7, '', SECRET, '1 posts have waited a day for your review.', '100 posts have waited a day for your review.', '0 questions have waited a day for your answer.',
    'A post has waited a day for your review. Buy now', 'x A question has waited a day for your answer.', 'A post has waited a day for your review.\n', `A post and ${SECRET} have waited a day for you.`]) assert.equal(isWaitedPush(odd), false, String(odd));
});

test("the push: titled JarvisOS, one tag, the Overview, no badge, kept like an alert, and never another's words", () => {
  const site = 'https://mini.example.ts.net';
  const good = waitedWords({ posts: 1, asks: 2 });
  assert.deepEqual(payloadFor('waited', site, { tag: WAITED_TAG, body: good }), { web_push: 8030, notification: { title: 'JarvisOS', body: good, navigate: `${site}/#overview`, tag: 'jos-waited' } });
  for (const odd of [SECRET, null, 5, { x: 1 }]) {
    const n = payloadFor('waited', site, { tag: 'jos-approval', body: odd }).notification;
    assert.deepEqual([n.body, n.tag, n.navigate, n.app_badge], [WAITED_FALLBACK, 'jos-waited', `${site}/#overview`, undefined]);
  }
  assert.equal(payloadFor('waited', site).notification.body, WAITED_FALLBACK);
  assert.equal(ttlFor('waited'), ALERT_TTL_S);
  assert.ok(!Object.hasOwn(TOPICS, 'waited') && !REPUSH_KINDS.includes('waited'));
});

test('the push service sends it to every device with normal urgency and no Topic', async t => {
  const p = await makePushEnv();
  t.after(() => p.close());
  const [phone, tablet] = [await p.device('A phone'), await p.device('A tablet')];
  const r = await p.svc.waited({ tag: WAITED_TAG, body: waitedWords({ asks: 1 }) });
  assert.deepEqual([r.tried, r.reached, r.missed], [2, 2, []]);
  for (const d of [phone, tablet]) {
    const [got] = d.opened();
    assert.deepEqual(got.notification, { title: 'JarvisOS', body: 'A question has waited a day for your answer.', navigate: got.notification.navigate, tag: 'jos-waited' });
    assert.match(got.notification.navigate, /\/#overview$/);
    assert.deepEqual([got.headers.Urgency, got.headers.Topic, got.headers.TTL], ['normal', undefined, String(ALERT_TTL_S)]);
  }
  assert.ok(p.logs.some(l => l === 'push: the word that something waited a day went to 2 of 2 devices'));
});

// ---- the clocks ----

test("a draft's own day: the start of the date its id names, here, or none", () => {
  assert.equal(dayStart('2031-03-05'), at(5));
  assert.equal(dayStart('2031-12-31'), new Date(2031, 11, 31).getTime());
  for (const odd of ['2031-02-30', '2031-13-01', '2031-00-10', '0099-03-05', 'a1', '2031-3-5', '2031-03-05x', '', null, undefined, 20310305]) assert.equal(dayStart(odd), null, String(odd));
});

test('since when a draft waits: its filing, or its own day when that is later', () => {
  const seen = at(1, 9);
  assert.equal(draftSince({ id: '2031-03-12', created: NOON }, seen, at(6)), at(12), 'filed a week early');
  assert.equal(draftSince({ id: '2031-03-05', created: NOON }, seen, at(6)), NOON, 'filed on its day');
  assert.equal(draftSince({ id: '2031-03-01', created: NOON }, seen, at(6)), NOON, 'filed after its day');
  assert.equal(draftSince({ id: 'a1', created: NOON }, seen, at(6)), NOON, 'no date in its id');
  assert.equal(draftSince({ id: 'a1', created: null }, seen, at(6)), seen, 'no time in its file');
  assert.equal(draftSince({ id: 'a1', created: at(9) }, seen, at(6)), seen, 'a time ahead of the clock');
  assert.equal(draftSince({ id: 'a1', created: at(6) }, seen, at(6)), at(6), 'a time that is now');
});

test('the hours a notification may go: from 8 until 9 in the evening', () => {
  assert.deepEqual([[7, 59], [8, 0], [12, 0], [20, 59], [21, 0], [23, 30], [0, 0]].map(([h, m]) => inHours(at(5, h, m))), [false, true, true, true, false, false, false]);
  assert.deepEqual([FROM_HOUR, TO_HOUR, DAY_MS, PASS_MS], [8, 21, 24 * HOUR, 5 * MIN]);
});

test('which questions count: one to decide and one that waits on his word, never a thing to do', () => {
  assert.deepEqual(['decide', 'word', 'do', 'other'].map(kind => asksHim(ask(A, kind))), [true, true, false, false]);
  assert.equal(asksHim(ask(A, 'decide', { lane: 'done' })), false);
  assert.equal(asksHim({ id: A, lane: 'idea' }), false);
  assert.equal(asksHim(ask('../x')), false);
});

// ---- a draft ----

test('a draft filed early is told once, the morning after its own day has gone by', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('2031-03-12')];
  const s = await m.start();
  for (const when of [NOON, at(6, 13), at(11, 13), at(12, 9), at(12, 20, 59)]) await lookAt(m, s, when);
  assert.deepEqual([m.pushes, s.view()], [[], { on: true, posts: [], asks: [] }]);
  await lookAt(m, s, at(13, 0));
  assert.deepEqual([m.pushes, s.view().posts], [[], ['2031-03-12']], 'a day, but the night');
  await lookAt(m, s, at(13, 7, 59));
  assert.equal(m.pushes.length, 0);
  await lookAt(m, s, at(13, 8));
  assert.deepEqual(m.pushes, [{ tag: 'jos-waited', body: 'A post has waited a day for your review.' }]);
  for (const when of [at(13, 8, 5), at(13, 15), at(14, 9), at(20, 9)]) await lookAt(m, s, when);
  assert.equal(m.pushes.length, 1, 'told once');
  assert.deepEqual(s.view().posts, ['2031-03-12'], 'and it still says so on its card');
  assert.deepEqual(m.logs, ['waited: told of 1 post']);
});

test('a draft with no date in its id waits from its filing; held and dry-run drafts never count', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('a1'), draft('b2', { held: true }), draft('c3', { dryRun: true })];
  const s = await m.start();
  await lookAt(m, s, at(6, 11, 59));
  assert.equal(m.pushes.length, 0);
  await lookAt(m, s, at(6, 12));
  assert.deepEqual([m.pushes.map(p => p.body), s.view().posts], [['A post has waited a day for your review.'], ['a1']]);
  // Let go by the review page a day later: it has waited since it was filed, and tomorrow says so.
  m.w.queue.drafts = [draft('a1'), draft('b2'), draft('c3', { dryRun: true })];
  await lookAt(m, s, at(6, 15));
  assert.equal(m.pushes.length, 1, 'one a day');
  await lookAt(m, s, at(7, 8));
  assert.deepEqual([m.pushes.map(p => p.body)[1], s.view().posts], ['A post has waited a day for your review.', ['a1', 'b2']]);
});

test('a draft whose file names no time waits from when it was first seen, and that is kept over a restart', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('a1', { created: null })];
  let s = await m.start();
  await lookAt(m, s, NOON);
  assert.deepEqual((await m.file()).drafts, { a1: { at: NOON, told: false } });
  s = await m.start();
  await lookAt(m, s, at(6, 11, 59));
  assert.equal(m.pushes.length, 0);
  await lookAt(m, s, at(6, 12));
  assert.equal(m.pushes.length, 1);
});

test('what passes its day after the notification joins the next day; a draft that went is forgotten', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('a1'), draft('b2', { created: NOON + 2 * HOUR })];
  const s = await m.start();
  await lookAt(m, s, at(6, 12));
  await lookAt(m, s, at(6, 14));
  assert.deepEqual([m.pushes.map(p => p.body), s.view().posts], [['A post has waited a day for your review.'], ['a1', 'b2']]);
  m.w.queue.drafts = [draft('b2', { created: NOON + 2 * HOUR }), draft('d4', { created: NOON + 3 * HOUR })];
  await lookAt(m, s, at(7, 8));
  assert.equal(m.pushes[1].body, '2 posts have waited a day for your review.');
  assert.deepEqual((await m.file()).drafts, { b2: { at: at(6, 12), told: true }, d4: { at: at(7, 8), told: true }, a1: { at: at(6, 12), told: true, went: at(7, 8) } }, 'one that went keeps its entry, with when it went');
  // The same id filed anew, after it went, is a new draft.
  m.w.queue.drafts = [];
  await lookAt(m, s, at(7, 9));
  m.w.queue.drafts = [draft('b2', { created: at(7, 10) })];
  await lookAt(m, s, at(8, 10));
  assert.equal(m.pushes[2].body, 'A post has waited a day for your review.');
  assert.deepEqual(Object.keys((await m.file()).drafts), ['b2'], 'a day after they went the others are forgotten');
});

test('a folder empty for one look, or with a file it can not read, makes no draft new (Ultron 12-24)', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('a1')];
  const s = await m.start();
  await lookAt(m, s, at(6, 12));
  assert.equal(m.pushes.length, 1);
  // Empty, and read whole: the entry keeps a day from the first look that missed it.
  m.w.queue.drafts = [];
  await lookAt(m, s, at(6, 13));
  await lookAt(m, s, at(6, 14));
  assert.deepEqual([(await m.file()).drafts, s.view().posts], [{ a1: { at: at(6, 12), told: true, went: at(6, 13) } }, []]);
  // Back as it was filed, it is the same draft, across a restart too.
  m.w.queue.drafts = [draft('a1')];
  const again = await m.start();
  await lookAt(m, again, at(7, 9));
  assert.deepEqual([m.pushes.length, (await m.file()).drafts, again.view().posts], [1, { a1: { at: at(6, 12), told: true } }, ['a1']]);
  // Gone again, it is kept until a day after the first look that missed it.
  m.w.queue.drafts = [];
  await lookAt(m, again, at(7, 10));
  await lookAt(m, again, at(8, 9, 55));
  assert.deepEqual((await m.file()).drafts, { a1: { at: at(6, 12), told: true, went: at(7, 10) } });
  // One whose file names the minute it went was not filed after it.
  m.w.queue.drafts = [draft('a1', { created: at(7, 10) })];
  await lookAt(m, again, at(8, 9, 56));
  assert.deepEqual((await m.file()).drafts, { a1: { at: at(6, 12), told: true } });
  m.w.queue.drafts = [];
  await lookAt(m, again, at(8, 10));
  await lookAt(m, again, at(8, 10) + DAY_MS - MIN);
  assert.deepEqual(Object.keys((await m.file()).drafts), ['a1']);
  await lookAt(m, again, at(8, 10) + DAY_MS);
  assert.deepEqual([(await m.file()).drafts, m.pushes.length], [{}, 1], 'gone a full day, it is forgotten');
  // A file that can't be read may be the draft: every entry is kept as it is, however long.
  const n = await make(t);
  n.w.queue.drafts = [draft('a1')];
  const u = await n.start();
  await lookAt(n, u, at(6, 12));
  n.w.queue = { status: 'ok', drafts: [], unreadable: 1, more: 0 };
  for (const when of [at(6, 13), at(7, 14), at(9, 9)]) await lookAt(n, u, when);
  assert.deepEqual((await n.file()).drafts, { a1: { at: at(6, 12), told: true } });
  n.w.queue = { status: 'ok', drafts: [draft('a1')], unreadable: 0, more: 0 };
  await lookAt(n, u, at(9, 10));
  assert.deepEqual([n.pushes.length, u.view().posts], [1, ['a1']], 'readable again, it is not told again');
});

test('a folder that can not be read keeps what was known, and with more files than are read no entry is dropped', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('a1')];
  const s = await m.start();
  await lookAt(m, s, at(6, 12));
  for (const queue of [{ status: 'refused', drafts: [] }, { status: 'missing', drafts: [] }, null, { status: 'ok', drafts: 'x' }]) {
    m.w.queue = queue;
    await lookAt(m, s, at(6, 13));
    assert.deepEqual([s.view().posts, (await m.file()).drafts], [['a1'], { a1: { at: at(6, 12), told: true } }], JSON.stringify(queue));
  }
  m.w.queue = { status: 'ok', drafts: [draft('b2')], unreadable: 0, more: 3 };
  await lookAt(m, s, at(6, 14));
  assert.deepEqual((await m.file()).drafts, { a1: { at: at(6, 12), told: true }, b2: { at: at(6, 14), told: false } }, 'kept as it is: it may be among the files not read');
  m.w.queue = { status: 'off', drafts: [] };
  await lookAt(m, s, at(6, 15));
  assert.deepEqual(s.view().posts, []);
  // A draft that is no draft, or twice in the list, is passed over.
  m.w.queue = { status: 'ok', drafts: [null, { id: '../x', created: 1 }, draft('a1'), draft('a1')], unreadable: 0, more: 0 };
  await lookAt(m, s, at(6, 16));
  assert.deepEqual(s.view().posts, ['a1']);
});

// ---- a question ----

test('the questions that had waited their day at the first look are from before, and never told', async t => {
  const m = await make(t);
  m.w.asks = [{ item: ask(A), at: NOON - 3 * DAY_MS }, { item: ask(B), at: 0 }, { item: ask(C), at: NOON - 2 * HOUR }];
  const s = await m.start();
  await lookAt(m, s, NOON);
  assert.deepEqual([m.pushes, s.view().asks], [[], []], 'nobody is told, and no card of theirs is marked');
  assert.deepEqual([(await m.file()).asks, (await m.file()).old], [{}, { [A]: NOON - 3 * DAY_MS, [B]: 0 }]);
  await lookAt(m, s, at(6, 9, 59));
  assert.equal(m.pushes.length, 0);
  await lookAt(m, s, at(6, 10));
  assert.deepEqual([m.pushes.map(p => p.body), s.view().asks], [['A question has waited a day for your answer.'], [C]], 'the one asked two hours before is told at its day, and marked alone');
  assert.deepEqual([(await m.file()).asks, (await m.file()).old], [{ [C]: NOON - 2 * HOUR }, { [A]: NOON - 3 * DAY_MS, [B]: 0 }]);
  await lookAt(m, s, at(7, 10));
  assert.equal(m.pushes.length, 1);
  // Across a restart they are still from before, and one of them that went is kept for a day.
  m.w.asks = [{ item: ask(A), at: NOON - 3 * DAY_MS }, { item: ask(C), at: NOON - 2 * HOUR }];
  const again = await m.start();
  await lookAt(m, again, at(8, 10));
  assert.deepEqual([m.pushes.length, again.view().asks, (await m.file()).old, (await m.file()).went], [1, [C], { [A]: NOON - 3 * DAY_MS, [B]: 0 }, { [B]: at(8, 10) }]);
  // From before is of that asking: with another time, though no look saw it young, it is a
  // question like any other.
  m.w.asks = [{ item: ask(A), at: NOON - 2 * DAY_MS }];
  await lookAt(m, again, at(8, 10) + DAY_MS);
  assert.deepEqual([m.pushes.length, again.view().asks, (await m.file()).old, (await m.file()).asks, (await m.file()).went], [2, [A], {}, { [A]: NOON - 2 * DAY_MS, [C]: NOON - 2 * HOUR }, { [C]: at(8, 10) + DAY_MS }], 'and the one gone a full day is forgotten');
});

test('a board written without its questions and put back makes none of them new (Ultron 12-24)', async t => {
  const m = await make(t);
  const all = [{ item: ask(A), at: NOON - 3 * DAY_MS }, { item: ask(B), at: NOON - 2 * DAY_MS }, { item: ask(C), at: NOON - 2 * HOUR }];
  m.w.asks = all;
  let s = await m.start();
  await lookAt(m, s, NOON);
  await lookAt(m, s, at(6, 10));
  assert.deepEqual(m.pushes.map(p => p.body), ['A question has waited a day for your answer.']);
  const kept = { asks: { [C]: NOON - 2 * HOUR }, old: { [A]: NOON - 3 * DAY_MS, [B]: NOON - 2 * DAY_MS } };
  // One look with no question at all, then two more: what was told and what is from before is kept.
  m.w.asks = [];
  for (const min of [5, 10, 15]) await lookAt(m, s, at(6, 10, min));
  let f = await m.file();
  assert.deepEqual([f.asks, f.old, f.went, s.view().asks], [kept.asks, kept.old, { [A]: at(6, 10, 5), [B]: at(6, 10, 5), [C]: at(6, 10, 5) }, []]);
  m.w.asks = all;
  await lookAt(m, s, at(7, 9));
  f = await m.file();
  assert.deepEqual([m.pushes.length, f.asks, f.old, f.went, s.view().asks], [1, kept.asks, kept.old, {}, [C]], 'back, none is told and only the one that was told is marked');
  // The same across a restart while they are gone.
  m.w.asks = [];
  await lookAt(m, s, at(7, 9, 5));
  s = await m.start();
  await lookAt(m, s, at(7, 9, 10));
  assert.deepEqual((await m.file()).went, { [A]: at(7, 9, 5), [B]: at(7, 9, 5), [C]: at(7, 9, 5) }, 'the day runs from the first look that missed them');
  m.w.asks = all;
  await lookAt(m, s, at(8, 9));
  assert.equal(m.pushes.length, 1);
  // Gone a full day they are forgotten, a minute less they are not.
  m.w.asks = [];
  await lookAt(m, s, at(8, 10));
  await lookAt(m, s, at(8, 10) + DAY_MS - MIN);
  assert.deepEqual((await m.file()).old, kept.old);
  await lookAt(m, s, at(8, 10) + DAY_MS);
  f = await m.file();
  assert.deepEqual([f.asks, f.old, f.went], [{}, {}, {}]);
});

test('a question changed to a thing to do and back is told once, and one from before stays from before (Ultron 12-24)', async t => {
  const m = await make(t);
  m.w.asks = [{ item: ask(A), at: NOON }, { item: ask(B), at: NOON - 3 * DAY_MS }];
  const s = await m.start();
  await lookAt(m, s, NOON);
  await lookAt(m, s, at(6, 12));
  assert.deepEqual([m.pushes.length, s.view().asks], [1, [A]]);
  m.w.asks = [{ item: ask(A, 'do'), at: NOON }, { item: ask(B, 'do'), at: NOON - 3 * DAY_MS }];
  await lookAt(m, s, at(6, 13));
  await lookAt(m, s, at(7, 14));
  let f = await m.file();
  assert.deepEqual([s.view().asks, f.asks, f.old, f.went], [[], { [A]: NOON }, { [B]: NOON - 3 * DAY_MS }, {}], 'still on the board, so kept however long');
  m.w.asks = [{ item: ask(A), at: NOON }, { item: ask(B), at: NOON - 3 * DAY_MS }];
  await lookAt(m, s, at(8, 9));
  f = await m.file();
  assert.deepEqual([m.pushes.length, s.view().asks, f.asks, f.old], [1, [A], { [A]: NOON }, { [B]: NOON - 3 * DAY_MS }]);
});

test('after the ask log starts over, a question whose time is the same or earlier is the same asking (Ultron 12-24)', async t => {
  const m = await make(t);
  m.w.asks = [{ item: ask(A), at: NOON }, { item: ask(B), at: NOON - 3 * DAY_MS }, { item: ask(C), at: NOON - 4 * DAY_MS }];
  const s = await m.start();
  await lookAt(m, s, NOON);
  await lookAt(m, s, at(6, 12));
  assert.deepEqual([m.pushes.length, s.view().asks], [1, [A]]);
  // The log is lost: each question now has its item's own age, or 0 for an item that names none.
  m.w.asks = [{ item: ask(A), at: NOON - 9 * DAY_MS }, { item: ask(B), at: 0 }, { item: ask(C), at: NOON - 4 * DAY_MS }];
  await lookAt(m, s, at(7, 9));
  let f = await m.file();
  assert.deepEqual([m.pushes.length, s.view().asks, f.asks, f.old], [1, [A], { [A]: NOON - 9 * DAY_MS }, { [B]: 0, [C]: NOON - 4 * DAY_MS }], 'none is told again, and each keeps its place under its new time');
  await lookAt(m, s, at(8, 9));
  assert.equal(m.pushes.length, 1);
  // A later time is still another asking, for one that was told and for one from before.
  m.w.asks = [{ item: ask(A), at: NOON - 9 * DAY_MS + 1 }, { item: ask(B), at: 1 }];
  await lookAt(m, s, at(9, 9));
  f = await m.file();
  assert.deepEqual([m.pushes.map(p => p.body)[1], f.asks, f.old], ['2 questions have waited a day for your answer.', { [A]: NOON - 9 * DAY_MS + 1, [B]: 1 }, { [C]: NOON - 4 * DAY_MS }]);
});

test('a question asked anew counts anew; one that went is forgotten', async t => {
  const m = await make(t);
  m.w.asks = [{ item: ask(A), at: NOON - 3 * DAY_MS }];
  const s = await m.start();
  await lookAt(m, s, NOON);
  assert.deepEqual((await m.file()).old, { [A]: NOON - 3 * DAY_MS });
  m.w.asks = [{ item: ask(A), at: at(5, 14) }];
  await lookAt(m, s, at(5, 14));
  assert.deepEqual([(await m.file()).asks, (await m.file()).old, s.view().asks], [{}, {}, []], 'asked anew, it is no longer from before');
  await lookAt(m, s, at(6, 14));
  assert.deepEqual(m.pushes.map(p => p.body), ['A question has waited a day for your answer.']);
  assert.deepEqual((await m.file()).asks, { [A]: at(5, 14) });
  // Told is told of that asking: with another time, though no look saw it young, it is another.
  m.w.asks = [{ item: ask(A), at: at(5, 15) }];
  await lookAt(m, s, at(7, 16));
  assert.equal(m.pushes.length, 2);
  assert.deepEqual((await m.file()).asks, { [A]: at(5, 15) });
});

test('when a draft was first seen is on disk before anything is said of it', async t => {
  const m = await make(t);
  const dir = join(m.path, '..');
  let then = null;
  const s = createWaited({
    store: createReminderFile(m.path), drafts: async () => ({ status: 'ok', drafts: [draft('a1', { created: null }), draft('b2')], more: 0 }), targets: () => [1], now: () => m.clock.t, log: () => {},
    push: async () => { then = JSON.parse(await readFile(m.path, 'utf8')); return { reached: 1 }; }
  });
  await mkdir(dir, { recursive: true });
  await lookAt(m, s, at(6, 12));
  assert.deepEqual(then, { v: 1, based: true, day: null, asks: {}, old: {}, went: {}, drafts: { a1: { at: at(6, 12), told: false }, b2: { at: at(6, 12), told: false } }, lost: false, tries: { day: '2031-03-06', n: 1 } });
  assert.deepEqual((await m.file()).drafts, { a1: { at: at(6, 12), told: false }, b2: { at: at(6, 12), told: true } });
});

test('a thing to do, a question he put off and one he answered on its card do not wait on him', async t => {
  const m = await make(t);
  const s = await m.start();
  await lookAt(m, s, NOON);
  m.w.asks = [{ item: ask(A, 'do'), at: NOON }, { item: ask(B), at: NOON }, { item: ask(C, 'word'), at: NOON }, { item: ask(ID(4)), at: NaN }, { item: ask(ID(5)), at: undefined }];
  m.w.off.add(B);
  m.w.answered = [C];
  await lookAt(m, s, at(6, 12));
  assert.deepEqual([m.pushes, s.view().asks], [[], []]);
  // Back on his list the next morning, and the answer taken back: both wait now, and are told then.
  m.w.off.clear();
  m.w.answered = [];
  await lookAt(m, s, at(7, 8));
  assert.deepEqual([m.pushes.map(p => p.body), s.view().asks], [['2 questions have waited a day for your answer.'], [B, C]]);
});

test('a post and a question in one notification, and no id or title in it or in the log', async t => {
  const m = await make(t);
  const s = await m.start();
  await lookAt(m, s, NOON);
  m.w.asks = [{ item: ask(A), at: NOON }, { item: ask(B), at: NOON }];
  m.w.queue.drafts = [draft('2031-03-05')];
  await lookAt(m, s, at(6, 12));
  assert.deepEqual(m.pushes, [{ tag: 'jos-waited', body: 'A post and 2 questions have waited a day for you.' }]);
  assert.deepEqual(m.logs, ['waited: told of 1 post and 2 questions']);
  const all = JSON.stringify([m.pushes, m.logs, await m.file()]);
  assert.equal(/SHED|Tulips|shed/.test(all), false);
  assert.equal(m.logs.join().includes(A) || m.logs.join().includes('2031-03-05'), false);
});

test('a board that can not be read changes nothing, and is said once', async t => {
  const m = await make(t);
  m.w.asks = [{ item: ask(A), at: NOON - 2 * HOUR }];
  const s = await m.start();
  await lookAt(m, s, NOON);
  await lookAt(m, s, at(6, 10));
  assert.equal(m.pushes.length, 1);
  const before = await m.file();
  for (const asks of [null, 'x', undefined]) {
    m.w.asks = asks;
    await lookAt(m, s, at(6, 11));
    assert.deepEqual([s.view().asks, await m.file()], [[A], before]);
  }
  assert.deepEqual(m.logs.filter(l => /board/.test(l)), ['waited: the board could not be read; its questions wait for it']);
  // Before the first look that reads it, nothing is taken as from before.
  const n = await make(t);
  n.w.asks = null;
  const s2 = await n.start();
  await lookAt(n, s2, NOON);
  n.w.asks = [{ item: ask(A), at: NOON - 3 * DAY_MS }];
  await lookAt(n, s2, NOON + PASS_MS);
  assert.deepEqual([n.pushes, (await n.file()).old, (await n.file()).based], [[], { [A]: NOON - 3 * DAY_MS }, true]);
});

// ---- the switch, the devices, the file ----

test('with its switch off nobody is told, and turning it on again brings nothing old', async t => {
  const m = await make(t);
  m.w.on = false;
  m.w.queue.drafts = [draft('a1')];
  const s = await m.start();
  await lookAt(m, s, at(6, 12));
  assert.deepEqual([m.pushes, s.view()], [[], { on: false, posts: ['a1'], asks: [] }]);
  assert.deepEqual(m.logs, ['waited: 1 post passed a day while its switch is off; nobody is told']);
  m.w.on = true;
  await lookAt(m, s, at(6, 13));
  await lookAt(m, s, at(7, 9));
  assert.deepEqual([m.pushes, m.logs.length, s.view().on], [[], 1, true]);
  // Off said by a throw is on: the safe side of a notification is that it goes.
  const n = await make(t);
  n.w.queue.drafts = [draft('a1')];
  const file = createReminderFile(n.path);
  const s2 = createWaited({ store: file, drafts: async () => n.w.queue, on: () => { throw new Error('x'); }, push: async b => { n.pushes.push(b); return { reached: 1 }; }, targets: () => [1], now: () => at(6, 12), log: () => {} });
  await s2.pass();
  assert.equal(n.pushes.length, 1);
});

test('with no device to tell it waits, says so once a day, and tells when one is there', async t => {
  const m = await make(t);
  m.w.devices = 0;
  m.w.queue.drafts = [draft('a1')];
  const s = await m.start();
  for (const when of [at(6, 12), at(6, 12, 5), at(6, 18), at(7, 9)]) await lookAt(m, s, when);
  assert.deepEqual([m.pushes, m.logs], [[], ['waited: 1 post passed a day, and no device gets notifications now', 'waited: 1 post passed a day, and no device gets notifications now']]);
  m.w.devices = 1;
  await lookAt(m, s, at(7, 9, 5));
  assert.equal(m.pushes.length, 1);
});

test('a notification no device took is tried again, six times a day at most, and it is told only once one did', async t => {
  const m = await make(t);
  m.w.reached = 0;
  m.w.queue.drafts = [draft('a1')];
  const s = await m.start();
  for (let i = 0; i < 9; i++) await lookAt(m, s, at(6, 12) + i * PASS_MS);
  assert.equal(m.pushes.length, TRIES_A_DAY);
  assert.deepEqual(m.logs, ['waited: no device took the notification in 6 tries today; it waits for tomorrow']);
  assert.deepEqual((await m.file()).drafts, { a1: { at: at(6, 12), told: false } });
  assert.equal((await m.file()).day, null);
  await lookAt(m, s, at(7, 8));
  assert.equal(m.pushes.length, TRIES_A_DAY + 1, 'the next day it is tried again');
  m.w.reached = 1;
  await lookAt(m, s, at(7, 8, 5));
  assert.deepEqual([(await m.file()).drafts.a1.told, (await m.file()).day], [true, '2031-03-07']);
  await lookAt(m, s, at(7, 8, 10));
  assert.equal(m.pushes.length, TRIES_A_DAY + 2);
  // A push that throws, or answers nothing, is one that reached nobody.
  for (const push of [async () => { throw new Error('x'); }, async () => null, async () => ({ reached: '2' })]) {
    const n = await make(t);
    const s2 = createWaited({ store: createReminderFile(n.path), drafts: async () => ({ status: 'ok', drafts: [draft('a1')] }), push, targets: () => [1], now: () => at(6, 12), log: () => {} });
    await s2.pass();
    assert.equal((await n.file()).drafts.a1.told, false);
  }
});

test('a restart gives the day no new tries: the count is in the file before each send (Ultron 12-24)', async t => {
  const m = await make(t);
  m.w.reached = 0;
  m.w.queue.drafts = [draft('a1')];
  let s = await m.start();
  for (let i = 0; i < 4; i++) await lookAt(m, s, at(6, 12) + i * PASS_MS);
  assert.deepEqual([m.pushes.length, (await m.file()).tries], [4, { day: '2031-03-06', n: 4 }]);
  s = await m.start();
  for (let i = 4; i < 9; i++) await lookAt(m, s, at(6, 12) + i * PASS_MS);
  assert.deepEqual([m.pushes.length, (await m.file()).tries], [TRIES_A_DAY, { day: '2031-03-06', n: TRIES_A_DAY }]);
  s = await m.start();
  await lookAt(m, s, at(6, 20));
  assert.equal(m.pushes.length, TRIES_A_DAY, 'and none after the sixth, whatever the restarts');
  await lookAt(m, s, at(7, 8));
  assert.deepEqual([m.pushes.length, (await m.file()).tries], [TRIES_A_DAY + 1, { day: '2031-03-07', n: 1 }], 'the next day starts at one');
  // On disk before the send: a send that never comes back has still used its try.
  const n = await make(t);
  const onDisk = [];
  const hung = createWaited({ store: createReminderFile(n.path), drafts: async () => ({ status: 'ok', drafts: [draft('a1')] }), push: async () => { onDisk.push((await n.file()).tries.n); return { reached: 0 }; }, targets: () => [1], now: () => at(6, 12), log: () => {} });
  await hung.pass();
  await hung.pass();
  assert.deepEqual(onDisk, [1, 2]);
});

test('a restart tells nothing again: the file keeps what was told and the day', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('a1')];
  m.w.asks = [{ item: ask(A), at: NOON }];
  let s = await m.start();
  await lookAt(m, s, NOON);
  await lookAt(m, s, at(6, 12));
  assert.equal(m.pushes.length, 1);
  assert.equal((await stat(m.path)).mode & 0o777, 0o600);
  assert.deepEqual(await m.file(), { v: 1, based: true, day: '2031-03-06', asks: { [A]: NOON }, old: {}, went: {}, drafts: { a1: { at: NOON, told: true } }, lost: false, tries: { day: '2031-03-06', n: 1 } });
  assert.deepEqual(await readdir(join(m.path, '..')), ['waited.json']);
  s = await m.start();
  m.w.queue.drafts.push(draft('b2', { created: NOON + HOUR }));
  await lookAt(m, s, at(6, 14));
  assert.equal(m.pushes.length, 1, 'the day is kept, so the second waits for tomorrow');
  s = await m.start();
  await lookAt(m, s, at(7, 8));
  assert.deepEqual(m.pushes.map(p => p.body)[1], 'A post has waited a day for your review.');
});

test('a file that can not be written stops nothing, and is said once', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('a1')];
  m.w.diskFails = true;
  const s = await m.start();
  await lookAt(m, s, at(6, 12));
  await lookAt(m, s, at(6, 13));
  assert.equal(m.pushes.length, 1, 'told, and not again while this process runs');
  assert.deepEqual(m.logs.filter(l => /written/.test(l)), ['waited: the file could not be written (ENOSPC); a restart now could tell one again']);
  assert.equal(/private/.test(m.logs.join()), false);
});

test('a damaged file is set aside, and what has waited by then is from before again', async t => {
  const good = { v: 1, based: true, day: null, asks: {}, old: {}, drafts: {} };
  const files = ['{"v":1,"based":', JSON.stringify({ ...good, v: 2 }), JSON.stringify({ ...good, based: 'yes' }), JSON.stringify({ ...good, day: 'today' }), JSON.stringify({ ...good, asks: [] }),
    JSON.stringify({ ...good, asks: { [A]: 'soon' } }), JSON.stringify({ ...good, old: [] }), JSON.stringify({ ...good, old: { [A]: 'soon' } }), JSON.stringify({ ...good, old: undefined }), JSON.stringify({ ...good, drafts: { a1: { at: 1 } } }), JSON.stringify({ ...good, drafts: { '../x': { at: 1, told: true } } }), JSON.stringify({ ...good, drafts: 5 }),
    JSON.stringify({ ...good, went: [] }), JSON.stringify({ ...good, went: { [A]: 'soon' } }), JSON.stringify({ ...good, lost: 'no' }), JSON.stringify({ ...good, drafts: { a1: { at: 1, told: true, went: 'soon' } } }),
    JSON.stringify({ ...good, tries: 3 }), JSON.stringify({ ...good, tries: { day: 'today', n: 1 } }), JSON.stringify({ ...good, tries: { day: null, n: -1 } }), JSON.stringify({ ...good, tries: { day: null, n: 1.5 } })];
  for (const text of files) {
    const m = await make(t);
    await mkdir(join(m.path, '..'), { recursive: true });
    await writeFile(m.path, text);
    m.w.asks = [{ item: ask(A), at: NOON - 3 * DAY_MS }];
    const s = await m.start();
    assert.equal(await readFile(`${m.path}.damaged`, 'utf8'), text);
    assert.equal(m.logs.filter(l => /could not be read/.test(l)).length, 1, text);
    await lookAt(m, s, NOON);
    assert.deepEqual([m.pushes, (await m.file()).old, s.view().asks], [[], { [A]: NOON - 3 * DAY_MS }, []], text);
  }
  // A whole file is read as it is, with or without the later fields, and no file at all is the
  // first start: neither is said.
  const m = await make(t);
  await mkdir(join(m.path, '..'), { recursive: true });
  await writeFile(m.path, JSON.stringify({ ...good, asks: { [A]: 5 }, drafts: { a1: { at: 7, told: true } } }));
  await m.start();
  await writeFile(m.path, JSON.stringify({ ...good, asks: { [A]: 5 }, went: { [A]: 6 }, drafts: { a1: { at: 7, told: true, went: 8 } }, lost: true, tries: { day: '2031-03-05', n: 2 } }));
  await m.start();
  await (await make(t)).start();
  assert.deepEqual(m.logs, []);
});

test('after a damaged file the day is used and the drafts that wait count as told (Ultron 12-24)', async t => {
  const damaged = async (m, text = '{"v":1,"based":') => { await mkdir(join(m.path, '..'), { recursive: true }); await writeFile(m.path, text); };
  const m = await make(t, { now: at(6, 12) });
  await damaged(m);
  m.w.queue.drafts = [draft('a1'), draft('b2', { created: at(6, 9) })];
  let s = await m.start();
  assert.deepEqual(await m.file(), { v: 1, based: false, day: '2031-03-06', asks: {}, old: {}, went: {}, drafts: {}, lost: true, tries: { day: null, n: 0 } }, 'on disk at once: today is used');
  assert.deepEqual(m.logs, ['waited: the file could not be read; the old one is kept as waited.json.damaged, what has waited by now counts as told or from before, and nothing more is told today']);
  await lookAt(m, s, at(6, 12));
  let f = await m.file();
  assert.deepEqual([m.pushes, f.drafts, f.lost, s.view().posts], [[], { a1: { at: at(6, 12), told: true }, b2: { at: at(6, 12), told: false } }, false, ['a1']], 'the one that waits was, for all this knows, told; the young one was not');
  await lookAt(m, s, at(6, 14));
  await lookAt(m, s, at(7, 8));
  assert.equal(m.pushes.length, 0);
  await lookAt(m, s, at(7, 9));
  assert.deepEqual(m.pushes.map(p => p.body), ['A post has waited a day for your review.'], 'the young one is told at its day');

  // The day alone would not do: a restart, and a folder that can't be read until tomorrow.
  const n = await make(t, { now: at(6, 12) });
  await damaged(n);
  n.w.queue = { status: 'refused', drafts: [] };
  s = await n.start();
  await lookAt(n, s, at(6, 12));
  s = await n.start();
  assert.equal(n.logs.length, 1, 'the second start reads a whole file');
  await lookAt(n, s, at(6, 13));
  assert.equal((await n.file()).lost, true);
  n.w.queue = { status: 'ok', drafts: [draft('a1'), draft('h3', { held: true })], unreadable: 0, more: 0 };
  await lookAt(n, s, at(7, 9));
  f = await n.file();
  assert.deepEqual([n.pushes, f.drafts, f.lost], [[], { a1: { at: at(7, 9), told: true }, h3: { at: at(7, 9), told: false } }, false]);
  // A file that was whole, and a first start, mark nothing told.
  const p = await make(t, { now: at(6, 12) });
  p.w.queue.drafts = [draft('a1')];
  s = await p.start();
  await lookAt(p, s, at(6, 12));
  assert.deepEqual(p.pushes.map(x => x.body), ['A post has waited a day for your review.']);
});

test('two looks at once are one', async t => {
  const m = await make(t);
  m.w.queue.drafts = [draft('a1')];
  const s = await m.start();
  m.clock.t = at(6, 12);
  await Promise.all([s.pass(), s.pass(), s.pass()]);
  assert.equal(m.pushes.length, 1);
});

// ---- the ask log's half ----

test("the ask log's open questions come with when each was first seen, or null for a board that can't be read", async () => {
  let board = JSON.stringify([ask(A), ask(B, 'do'), { id: C, lane: 'idea', text: 'no ask' }]);
  const kept = {};
  const clock = { t: NOON };
  const log = createAskLog({ readBoard: async () => board, store: { read: async () => kept.v ?? {}, write: async v => { kept.v = v; } }, clock: () => clock.t });
  assert.deepEqual((await log.open()).map(o => [o.item.id, o.at]), [[A, 0], [B, 0]]);
  clock.t = NOON + HOUR;
  board = JSON.stringify([ask(A), ask(C, 'word')]);
  assert.deepEqual((await log.open()).map(o => [o.item.id, o.item.ask.kind, o.at]), [[A, 'decide', 0], [C, 'word', NOON + HOUR]]);
  board = '{';
  assert.equal(await log.open(), null);
});

// ---- the route ----

async function env(t, { devices = true, login = null, view = () => ({ on: true, posts: ['a1'], asks: [A] }), log = () => {} } = {}) {
  const e = await makeChatEnv();
  const routes = createWaitedRoutes({ waited: { view }, devices: devices ? e.devices : null, login, log });
  e.extra.push(async (req, res) => (routes.owns(new URL(req.url, 'http://x').pathname) ? (await routes.handler(req, res), true) : false));
  t.after(() => e.close());
  return e;
}
const SERVE = { 'x-forwarded-for': '100.64.0.9', 'x-forwarded-host': 'mini.example-tailnet.ts.net', 'x-forwarded-proto': 'https' };

test('the route: a paired device reads the ids, uncached; nobody else, and GET only', async t => {
  const e = await env(t, { login: 'owner@example.com' });
  const { cookie } = await e.pair('Test phone');
  const owner = { ...SERVE, 'tailscale-user-login': 'owner@example.com' };
  const r = await e.call({ path: WAITED_PATH, headers: { ...owner, cookie } });
  assert.deepEqual([r.status, r.json, r.headers['cache-control']], [200, { on: true, posts: ['a1'], asks: [A] }, 'no-store']);
  for (const [headers, status] of [[owner, 401], [{ ...owner, cookie: 'cr_device=forged' }, 401], [{ ...SERVE, 'tailscale-user-login': 'someone@example.com', cookie }, 403], [{ ...SERVE, cookie }, 403]]) {
    const no = await e.call({ path: WAITED_PATH, headers });
    assert.deepEqual([no.status, no.json.posts, no.headers['cache-control']], [status, undefined, 'no-store']);
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await e.call({ method, path: WAITED_PATH, headers: { ...owner, cookie }, body: {} })).status, 405, method);
  const routes = createWaitedRoutes({ waited: {} });
  assert.deepEqual(['/api/waited', '/api/waitedx', '/api/waited/a1'].map(routes.owns), [true, false, false]);
  const off = await env(t, { devices: false });
  for (const headers of [{}, SERVE]) assert.equal((await off.call({ path: WAITED_PATH, headers })).status, 401);
});

test('the route: a read that throws is a 500 in fixed words', async t => {
  const said = [];
  const e = await env(t, { view: () => { throw new Error('/private/words boom'); }, log: (...a) => said.push(a.join(' ')) });
  const { cookie } = await e.pair('Test phone');
  const r = await e.call({ path: WAITED_PATH, headers: { cookie } });
  assert.deepEqual([r.status, r.json, said.length], [500, { error: 'internal error' }, 1]);
  assert.equal(/private|boom/.test(r.text + said.join()), false);
});

// ---- the wiring ----

test('its row in Switches: on and off, once in the list', () => {
  assert.deepEqual(SWITCH_ROWS.find(r => r.id === 'waited'), { id: 'waited', name: 'Tell me when something has waited a day', values: { on: 'on', off: 'off' } });
  assert.equal(SWITCH_ROWS.filter(r => r.id === 'waited').length, 1);
});

test('server.mjs: made from what the server already reads, on by default, asked at each look, and never in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = src.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.ok(code.includes("const waitedFile = createReminderFile(join(HERE, 'data', 'waited.json'), { maxBytes: WAITED_FILE_MAX_BYTES });"));
  const made = /const waited = createWaited\(\{([^}]*)\}\);/.exec(code)?.[1] ?? '';
  for (const part of ['store: waitedFile', 'asks: () => askLog.open()', 'drafts: () => reviewQueue.read()', 'answered: waitedAnswered', 'holds: t => putOff.holds(t)', "on: () => switches.get('waited') !== 'off'", 'push: body => waitedPush(body)', 'targets: () => remindTargets()']) assert.ok(made.includes(part), part);
  assert.ok(code.includes('const waitedAnswered = async () => (cardAnswers === null ? [] : (await cardAnswers.list()).answers.map(a => a.item));'));
  assert.ok(code.includes('await waited.load();'));
  assert.ok(code.includes('waitedPush = body => push.waited(body);'));
  assert.ok(/const switchDefaults = \{[^}]*\bwaited: 'on'[^}]*\};/.test(code), 'on unless he turns it off');
  assert.ok(code.includes('const waitedRoutes = createWaitedRoutes({ waited, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });'));
  assert.ok(code.includes("if (waitedRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return waitedRoutes.handler(req, res);"));
  assert.ok(/if \(chatSettings\.on\) \{\s*const waitedPass = \(\) => \{ waited\.pass\(\)\.catch\(/.test(code), 'it looks only while the chat is on');
  assert.ok(code.includes('setInterval(waitedPass, WAITED_PASS_MS).unref();'));
  // Nothing of it in what any tailnet browser reads.
  assert.equal(JSON.stringify(pageConfig({ waited: { x: 1 }, reviewQueue: { dir: '/x' } })).includes('waited'), false);
});

test('.gitignore keeps its file out of the repo', async () => {
  const ignore = await readFile(new URL('../../.gitignore', import.meta.url), 'utf8');
  assert.ok(ignore.split('\n').some(l => ['server/data/', 'server/data', '/server/data/', 'data/'].includes(l.trim())));
});

guardLivePort(test, assert);
