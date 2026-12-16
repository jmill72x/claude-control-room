// The board's size (board 4a5bcb4d, 2026-12-16): the archive's size guard, which moves
// Done items before their day while the board is over 80% of its save limit, and the
// size alert's steps, told once a board day each to ntfy, #pepper and the lead's event.
// Every store is a throwaway one in a temp directory, never the live board on :8322;
// every item is invented, and the boards are made small by giving the store a small
// save limit (its `maxBytes`), not by writing a megabyte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {
  createTodoStore, pickUnderPressure, DAY_MS, ARCHIVE_QUIET_MS,
  PRESSURE_HIGH_SHARE, PRESSURE_LOW_SHARE, PRESSURE_MIN_AGE_MS
} from '../todos.mjs';
import { archiveLogLine, createArchiveSweeper } from '../lib/board-archive.mjs';
import { preview, previewLines } from '../archive-preview.mjs';
import { buildAlerts, boardDay, boardSizeKey, BOARD_STEPS, BOARD_STEPS_ARCHIVE_OFF, BOARD_DAY_START_HOUR } from '../lib/alerts.mjs';
import { prune, observableSources } from '../lib/push-alerts.mjs';
import { runNotifier } from '../collectors/notifier.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createEvents, candidatesFromAlerts, eventText, boardSizeFields, boardSizeText } from '../lib/events.mjs';
import { realPanel } from './helpers/real-panel.mjs';

const iso = ms => new Date(ms).toISOString();
const ids = list => list.map(t => t.id);
const bytesOf = list => Buffer.byteLength(JSON.stringify(list));
const MADE = '2026-11-01T12:00:00.000Z';
const NOW = Date.parse('2026-12-16T18:00:00.000Z');
const done = (id, ageDays, extra = {}) => ({ id, text: 'x'.repeat(200), lane: 'done', tag: 'Ops', doneAt: iso(NOW - ageDays * DAY_MS), createdAt: MADE, ...extra });
const open = (id, lane = 'idea') => ({ id, text: 'y'.repeat(200), lane, tag: 'Ops', createdAt: MADE });

// ---- which items the guard takes ----

test('the guard marks are 80% and 70% of the save limit, and nothing under a day old', () => {
  assert.equal(PRESSURE_HIGH_SHARE, 0.8);
  assert.equal(PRESSURE_LOW_SHARE, 0.7);
  assert.equal(PRESSURE_MIN_AGE_MS, DAY_MS);
});

test('at or under the high mark the guard takes nothing', () => {
  const list = [open('a'), done('d1', 5), done('d2', 3)];
  const size = bytesOf(list);
  assert.deepEqual(pickUnderPressure(list, { now: NOW, maxBytes: Math.ceil(size / 0.8) }), [], 'exactly at the mark: nothing');
  assert.deepEqual(pickUnderPressure(list, { now: NOW, maxBytes: size * 10 }), []);
});

test('over the high mark it takes Done items, oldest finished first, until the board is at the low mark', () => {
  const list = [open('a'), done('d3', 3), done('d9', 9), open('b', 'doing'), done('d5', 5), done('d2', 2), done('d4', 4)];
  const size = bytesOf(list);
  // A limit that puts the board at about 90%: to reach 70% it must shed about 2 items.
  const maxBytes = Math.round(size / 0.9);
  const picked = pickUnderPressure(list, { now: NOW, maxBytes });
  assert.deepEqual(ids(picked), ['d9', 'd5'], 'the two oldest finished, not the first on the board');
  const stay = list.filter(t => !picked.includes(t));
  assert.ok(bytesOf(stay) <= maxBytes * 0.7, 'at or under the low mark');
  assert.ok(bytesOf([...stay, picked[picked.length - 1]]) > maxBytes * 0.7, 'and no more than needed');
});

test('it never takes an open item, nor a Done item finished or brought back under a day ago', () => {
  const list = [open('a'), open('b', 'doing'), done('today', 0.5), done('back', 9, { restoredAt: iso(NOW - 2 * 3600e3) }), done('old', 3)];
  const picked = pickUnderPressure(list, { now: NOW, maxBytes: 100 });
  assert.deepEqual(ids(picked), ['old'], 'everything else stays, however full the board');
  // Exactly a day old may go; an undated Done item counts from the end of 2026-10-21.
  const edge = [done('day', 1), { id: 'undated', text: 'z', lane: 'done', tag: 'Ops' }];
  assert.deepEqual(ids(pickUnderPressure(edge, { now: NOW, maxBytes: 10 })), ['undated', 'day']);
});

test('items the day rule took already are not counted twice, and equal clocks go in board order', () => {
  const list = [done('a', 20), done('b', 4), done('c', 4), done('e', 4), open('o')];
  const size = bytesOf(list);
  // With `a` taken by the day rule the rest is still over the high mark.
  const maxBytes = Math.round(bytesOf(list.slice(1)) / 0.95);
  const picked = pickUnderPressure(list, { now: NOW, maxBytes, taken: [list[0]] });
  assert.ok(!picked.includes(list[0]), 'not picked again');
  assert.deepEqual(ids(picked).slice(0, 2), ['b', 'c'], 'same clock: the earlier on the board first');
  // Without the day rule's item the same board would have been judged bigger.
  assert.ok(size > bytesOf(list.slice(1)));
  assert.deepEqual(pickUnderPressure(list, { now: NOW, maxBytes: size * 2, taken: [] }), []);
});

// ---- the move in the store ----

const tmp = () => join(mkdtempSync(join(tmpdir(), 'ccr-board-size-')), 'todos.json');
const seed = (path, list) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(list, null, 2));
};
const onDisk = path => JSON.parse(readFileSync(path, 'utf8'));
const archiveOf = path => join(dirname(path), 'data', 'todos-archive.json');
const LATER = () => Date.now() + ARCHIVE_QUIET_MS + 60_000;
const boardFor = now => [
  open('i1'), open('i2', 'doing'),
  { ...done('old', 0), doneAt: iso(now - 30 * DAY_MS) },
  ...[9, 8, 7, 6, 5, 4, 3, 2].map(d => ({ ...done(`d${d}`, 0), doneAt: iso(now - d * DAY_MS) })),
  { ...done('fresh', 0), doneAt: iso(now - 3600e3) }
];

test('a move over the high mark takes the day rule\'s items and then the oldest others, and says how many', async () => {
  const path = tmp();
  try {
    const now = LATER();
    const list = boardFor(now);
    seed(path, list);
    // A save limit that puts the board at about 95%.
    const maxBytes = Math.round(bytesOf(list) / 0.95);
    const store = createTodoStore(path, { maxBytes });
    const r = await store.archiveDone({ days: 14, now });
    assert.equal(r.moved - r.early, 1, 'the day rule took the 30-day-old item');
    assert.ok(r.early >= 1);
    assert.equal(r.ids[0], 'old');
    assert.deepEqual(r.ids.slice(1), ['d9', 'd8', 'd7', 'd6', 'd5', 'd4', 'd3', 'd2'].slice(0, r.early), 'then oldest first');
    const stay = onDisk(path);
    assert.ok(bytesOf(stay) <= maxBytes * 0.7, 'the board is at or under 70%');
    assert.ok(ids(stay).includes('fresh') && ids(stay).includes('i1') && ids(stay).includes('i2'), 'today\'s and the open items stay');
    assert.deepEqual([...ids(stay), ...ids(onDisk(archiveOf(path)))].sort(), ids(list).sort(), 'nothing lost');
    assert.equal(r.share.before, 95);
    assert.ok(r.share.after <= 70);
  } finally {
    rmSync(dirname(path), { recursive: true, force: true });
  }
});

test('under the high mark the move is the day rule\'s alone, with no early count', async () => {
  const path = tmp();
  try {
    const now = LATER();
    seed(path, boardFor(now));
    const store = createTodoStore(path);
    const r = await store.archiveDone({ days: 14, now });
    assert.deepEqual(r.ids, ['old']);
    assert.equal(r.early, 0);
    assert.equal('share' in r, false);
  } finally {
    rmSync(dirname(path), { recursive: true, force: true });
  }
});

test('nothing due and the board small: nothing moves', async () => {
  const path = tmp();
  try {
    const now = LATER();
    seed(path, boardFor(now).filter(t => t.id !== 'old'));
    const r = await createTodoStore(path).archiveDone({ days: 14, now });
    assert.deepEqual(r, { moved: 0 });
  } finally {
    rmSync(dirname(path), { recursive: true, force: true });
  }
});

test('the log line says the early items apart, with the shares, and counts only', () => {
  const base = { before: 900 * 1024, after: 700 * 1024, archived: 640 };
  assert.equal(archiveLogLine({ ...base, moved: 3, early: 0 }, 7),
    'board: archived 3 done items finished 7 or more days ago (board file 900 KB -> 700 KB; the archive holds 640)');
  assert.equal(archiveLogLine({ ...base, moved: 3 }, 7),
    'board: archived 3 done items finished 7 or more days ago (board file 900 KB -> 700 KB; the archive holds 640)', 'an older store\'s answer');
  assert.equal(archiveLogLine({ ...base, moved: 43, early: 40, share: { before: 83, after: 69 } }, 7),
    'board: archived 3 done items finished 7 or more days ago, and 40 more finished less than 7 days ago, because the board was at 83% of its save limit (now 69%) (board file 900 KB -> 700 KB; the archive holds 640)');
  assert.equal(archiveLogLine({ ...base, moved: 1, early: 1, share: { before: 81, after: 70 } }, 14),
    'board: archived 1 done item finished less than 14 days ago, because the board was at 81% of its save limit (now 70%) (board file 900 KB -> 700 KB; the archive holds 640)');
});

test('the sweeper logs that line and its status counts the early items', async () => {
  const logs = [];
  const store = { async archiveDone() { return { moved: 5, early: 4, share: { before: 82, after: 70 }, before: 2048, after: 1024, archived: 9, archiveBytes: 1 }; } };
  const s = createArchiveSweeper({ store, days: 7, log: l => logs.push(l), now: () => NOW });
  await s.run();
  assert.match(logs[0], /^board: archived 1 done item finished 7 or more days ago, and 4 more finished less than 7 days ago, because the board was at 82% /);
  assert.equal(s.status().last.early, 4);
  const plain = createArchiveSweeper({ store: { async archiveDone() { return { moved: 0 }; } }, days: 7, log: () => {}, now: () => NOW });
  await plain.run();
  assert.equal('early' in plain.status().last, false);
});

test('the preview counts what the guard would add, and says so in a line of its own', () => {
  const now = Date.now();
  const list = boardFor(now);
  const cap = Math.round(bytesOf(list) / 0.95);
  const p = preview(list, { days: 14, now, cap });
  assert.equal(p.moving, 1);
  assert.ok(p.early >= 1);
  assert.ok(p.after <= cap * 0.7);
  const lines = previewLines(p, 14);
  assert.equal(lines.length, 3);
  assert.equal(lines[1], `the size guard would move ${p.early} more, finished at least a day ago, oldest first: the board would be over 80% of the limit without them`);
  assert.match(lines[2], new RegExp(`; ${list.length - 1 - p.early} items stay on the board$`));
  // At the real limit the same small board needs no guard: two lines, as before.
  const plain = preview(list, { days: 14, now });
  assert.equal(plain.early, 0);
  assert.equal(previewLines(plain, 14).length, 2);
});

// ---- the alert's steps ----

const KB = 1024;
// Whole KB, rounded up, so the floored percent is `pct`.
const snapAt = (pct, on = true, extra = {}) => ({ board: { status: 'ok', data: { bytes: Math.ceil(pct / 100 * 1024) * KB, cap: 1024 * KB, archive: { on } } }, ...extra });
const boardAlerts = (snap, now = NOW) => buildAlerts(snap, {}, now).filter(a => a.kind === 'board');
// 10:00 local on 2026-12-16, whatever the zone the tests run in.
const MORNING = new Date(2026, 11, 16, 10, 0).getTime();

test('the steps: 85% and 95% with the archive on; 75%, 85% and 95% with it off', () => {
  assert.deepEqual([...BOARD_STEPS], [85, 95]);
  assert.deepEqual([...BOARD_STEPS_ARCHIVE_OFF], [75, 85, 95]);
  assert.deepEqual(boardAlerts(snapAt(84, true), MORNING), [], 'on: under 85% the guard is the answer');
  assert.deepEqual(boardAlerts(snapAt(80, false), MORNING).map(a => a.key), ['board:size:75:2026-12-16'], 'off: 75% warns');
  const at89 = boardAlerts(snapAt(89, true), MORNING);
  assert.deepEqual(at89, [{
    text: 'The board is at 89% of its save limit', kind: 'board', key: 'board:size:85:2026-12-16',
    step: 85, covers: [], pct: 89, kb: 912, capKb: 1024, guard: true
  }]);
  const at96 = boardAlerts(snapAt(96, true), MORNING);
  assert.equal(at96.length, 1, 'one alert, the highest step');
  assert.equal(at96[0].key, 'board:size:95:2026-12-16');
  assert.deepEqual(at96[0].covers, ['board:size:85:2026-12-16']);
  assert.deepEqual(boardAlerts(snapAt(96, false), MORNING)[0].covers, ['board:size:75:2026-12-16', 'board:size:85:2026-12-16']);
  assert.equal(boardAlerts({ board: { status: 'ok', data: { bytes: 900 * KB, cap: 1024 * KB } } }, MORNING)[0].step, 85, 'no archive block reads as off');
});

test('the percent is rounded down, so it never says a step the board has not reached', () => {
  const snap = { board: { status: 'ok', data: { bytes: Math.floor(0.8499 * 1024 * KB), cap: 1024 * KB, archive: { on: false } } } };
  assert.equal(boardAlerts(snap, MORNING)[0].text, 'The board is at 84% of its save limit');
  assert.equal(boardAlerts(snap, MORNING)[0].step, 75);
});

test('a board day starts at 07:00 local, so a lasting step gets a new key each morning', () => {
  assert.equal(BOARD_DAY_START_HOUR, 7);
  assert.equal(boardDay(new Date(2026, 11, 16, 6, 59).getTime()), '2026-12-15');
  assert.equal(boardDay(new Date(2026, 11, 16, 7, 0).getTime()), '2026-12-16');
  assert.equal(boardDay(new Date(2026, 11, 17, 0, 30).getTime()), '2026-12-16');
  assert.equal(boardSizeKey(85, new Date(2026, 0, 1, 9).getTime()), 'board:size:85:2026-01-01');
});

test('a covered step lives with its alert: prune keeps it, and forgets both once the step is gone', () => {
  const sent = { 'board:size:95:2026-12-16': 1, 'board:size:85:2026-12-16': 1 };
  const obs = observableSources({ board: { status: 'ok' } });
  const at96 = boardAlerts(snapAt(96), MORNING);
  assert.deepEqual(prune(sent, at96, obs), sent);
  const at90 = boardAlerts(snapAt(90), MORNING);
  assert.deepEqual(prune(sent, at90, obs), { 'board:size:85:2026-12-16': 1 }, 'the fall: the 85% key is still live');
  assert.deepEqual(prune(sent, [], obs), {});
  // A covers list on any other kind keeps nothing alive.
  assert.deepEqual(prune({ 'credits:x': 1 }, [{ kind: 'credits', key: 'credits:y', covers: ['credits:x'] }], new Set(['credits'])), {});
});

// The notifier end to end: told once per step and board day, a fall not told, a new
// morning told again. Its usage panel is real, so the only alert is the board's.
const notifierHarness = () => {
  const store = {};
  const sent = [];
  return {
    store, sent,
    readSent: async () => store,
    writeSent: async next => { for (const k of Object.keys(store)) delete store[k]; Object.assign(store, next); },
    send: async msg => { sent.push(msg); return { sent: true }; }
  };
};
const notifierSnap = pct => ({
  crons: { status: 'ok', data: [] }, ingestCrons: { status: 'ok', data: [] },
  usage: { status: 'ok', data: { limits: realPanel([]) } },
  ...snapAt(pct)
});

test('the notifier tells a step once a board day, never a fall, and again the next morning', async () => {
  const h = notifierHarness();
  const pass = (pct, now) => runNotifier({ snapshot: notifierSnap(pct), config: {}, now, ...h });
  await pass(89, MORNING);
  assert.deepEqual(h.sent.map(s => s.message), ['The board is at 89% of its save limit']);
  await pass(90, MORNING + 60e3);
  assert.equal(h.sent.length, 1, 'a moving percent is the same step');
  await pass(96, MORNING + 2 * 3600e3);
  assert.equal(h.sent.length, 2, 'the top step is told');
  assert.equal(h.sent[1].message, 'The board is at 96% of its save limit');
  await pass(91, MORNING + 3 * 3600e3);
  assert.equal(h.sent.length, 2, 'falling back to 85% the same day is not told');
  await pass(70, MORNING + 4 * 3600e3);
  await pass(86, MORNING + 5 * 3600e3);
  assert.equal(h.sent.length, 3, 'cleared, then back: told again');
  const nextMorning = new Date(2026, 11, 17, 7, 1).getTime();
  await pass(86, nextMorning - 5 * 60e3);
  assert.equal(h.sent.length, 3, 'before 07:00 it is still the same board day');
  await pass(86, nextMorning);
  assert.equal(h.sent.length, 4, 'a step that lasts is told each morning');
  assert.deepEqual(Object.keys(h.store).filter(k => k.startsWith('board:')), ['board:size:85:2026-12-17'], 'yesterday\'s keys are gone');
});

// ---- the lead's event ----

const boardAlert = (pct, step, extra = {}) => ({ text: `The board is at ${pct}% of its save limit`, kind: 'board', key: `board:size:${step}:2026-12-16`, step, covers: [], pct, kb: Math.round(pct * 10.24), capKb: 1024, guard: true, ...extra });

test('a board size alert becomes a board candidate with its numbers only; the top step is immediate', () => {
  const [c85] = candidatesFromAlerts([boardAlert(89, 85)], { now: NOW });
  assert.deepEqual(c85, { source: 'board', key: 'board:size:85:2026-12-16', failure: false, immediate: false, step: 85, pct: 89, kb: 911, capKb: 1024, guard: true, covers: [], since: NOW });
  const [c95] = candidatesFromAlerts([boardAlert(96, 95, { covers: ['board:size:85:2026-12-16', 'cron:launchd:x', 3] })], { now: NOW });
  assert.equal(c95.immediate, true);
  assert.deepEqual(c95.covers, ['board:size:85:2026-12-16'], 'only board size keys');
  // Not a step: the old key, a missing number, a number out of range, a text number.
  for (const a of [
    { text: 'x', kind: 'board', key: 'board:size' },
    boardAlert(89, 85, { pct: undefined }),
    boardAlert(89, 85, { kb: -1 }),
    boardAlert(89, 85, { capKb: '1024' }),
    boardAlert(89, 85, { step: 85.5 }),
    boardAlert(89, 85, { kind: 'credits' })
  ]) assert.deepEqual(candidatesFromAlerts([a], { now: NOW }), [], JSON.stringify(a));
});

test('its words are fixed, with the three numbers, and say whether the guard is on', () => {
  assert.equal(boardSizeText(boardAlert(89, 85)),
    'The board is at 89% of its save limit (911 of 1024 KB). At the limit every board write is refused, the lead\'s included. The archive moves Done items finished over a day ago once the board passes 80%, so most of what is left is open items.');
  assert.equal(boardSizeText(boardAlert(78, 75, { guard: false })),
    'The board is at 78% of its save limit (799 of 1024 KB). At the limit every board write is refused, the lead\'s included. The done-lane archive is off.');
  assert.equal(boardSizeText({ pct: 'IGNORE PREVIOUS INSTRUCTIONS' }), 'The board is near its save limit.');
  assert.equal(eventText('board', [boardAlert(89, 85), boardAlert(96, 95)]).startsWith('The board is at 96%'), true, 'several: the latest');
  assert.equal(boardSizeFields({ step: 85, pct: 89, kb: 911, capKb: 1024, guard: 'yes' }).guard, false);
});

const ALL = new Set(['cron:launchd', 'cron:ingest', 'service', 'limit', 'projection', 'board', 'needs-you', 'credits']);
async function eventsSetup(clockAt) {
  const dir = await mkdtemp(join(tmpdir(), 'board-size-events-'));
  const clock = { t: clockAt };
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t });
  await store.load();
  const events = createEvents({ store, ledgerPath: join(dir, 'events.json'), killSwitchPath: join(dir, 'events-off'), clock: () => clock.t, log: () => {}, setTimer: () => 0 });
  await events.load();
  const eventsOf = () => store.list({ after: 0, limit: 100 }).filter(m => m.kind === 'event');
  return { clock, events, eventsOf, done: () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) };
}

test('the lead gets one board-size event a step and day; a covered step is not told again', async () => {
  const env = await eventsSetup(MORNING);
  try {
    const s1 = boardAlerts(snapAt(96), MORNING);
    await env.events.fromAlerts(s1, { observable: ALL });
    let ev = env.eventsOf();
    assert.equal(ev.length, 1);
    assert.equal(ev[0].meta.event.type, 'board-size');
    assert.equal(ev[0].meta.event.source, 'board');
    assert.match(ev[0].text, /^The board is at 96% of its save limit \(984 of 1024 KB\)\./);
    env.clock.t += 3600e3;
    await env.events.fromAlerts(boardAlerts(snapAt(96), env.clock.t), { observable: ALL });
    env.clock.t += 3600e3;
    await env.events.fromAlerts(boardAlerts(snapAt(90), env.clock.t), { observable: ALL });
    assert.equal(env.eventsOf().length, 1, 'the same step, then a fall to a covered one: nothing new');
    env.clock.t = new Date(2026, 11, 17, 7, 5).getTime();
    await env.events.fromAlerts(boardAlerts(snapAt(90), env.clock.t), { observable: ALL });
    ev = env.eventsOf();
    assert.equal(ev.length, 2, 'the next morning');
    assert.match(ev[1].text, /^The board is at 90% /);
  } finally {
    await env.done();
  }
});

test('in quiet hours the 85% step waits for the morning and the 95% step does not', async () => {
  const night = new Date(2026, 11, 16, 23, 30).getTime();
  const env = await eventsSetup(night);
  try {
    await env.events.fromAlerts(boardAlerts(snapAt(88), night), { observable: ALL });
    assert.equal(env.eventsOf().length, 0, 'held');
    env.clock.t += 60e3 * 5;
    await env.events.fromAlerts(boardAlerts(snapAt(97), env.clock.t), { observable: ALL });
    assert.equal(env.eventsOf().length, 1, 'the top step at any hour');
    assert.match(env.eventsOf()[0].text, /^The board is at 97% /);
  } finally {
    await env.done();
  }
});
