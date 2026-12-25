// "Used it all?" (lib/filled.mjs, lib/filled-routes.mjs; NEXT §208): how full each session ended and
// the idle minutes by reason. Every percent, time and run is invented. The file is in a temp folder;
// nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFilled, sessionEnds, reasonNow, spread, dayBefore, readFilledConfig, REASONS, BUSY, FILLED_DAYS, SPAN_MAX_MS, FILLED_FILE_MAX_BYTES } from '../lib/filled.mjs';
import { createFilledRoutes, FILLED_PATH } from '../lib/filled-routes.mjs';
import { createProactive, idleCheck, buildsLive } from '../lib/proactive.mjs';
import { IDLE } from '../lib/proactive-text.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { pageConfig } from '../routes.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const S = 'Current session', W = 'Weekly · all models';
// Local times, so the days are this machine's whatever its zone. June: no clock change.
const at = (d, h = 12, m = 0) => new Date(2031, 5, d, h, m).getTime();
const day = d => `2031-06-${String(d).padStart(2, '0')}`;
const iso = t => new Date(t).toISOString();
const read = (t, pct, reset, more = []) => ({ t, limits: [{ label: S, pct, resetsAt: reset === null ? null : iso(reset) }, { label: W, pct: 12, resetsAt: iso(t + 60 * HOUR) }, ...more] });
// Readings every 5 minutes from `from` up to `to`, the percent going evenly from `a` to `b`.
const climb = (from, to, a, b, reset = to) => {
  const out = [], n = Math.round((to - from) / (5 * MIN));
  for (let i = 0; i < n; i++) out.push(read(from + i * 5 * MIN + 20e3, Math.round(a + ((b - a) * i) / Math.max(1, n - 1)), reset));
  return out;
};
const none = (from, to) => { const out = []; for (let t = from + 20e3; t < to; t += 5 * MIN) out.push(read(t, 0, null)); return out; };
const pcts = (records, now) => sessionEnds(records, now).ends.map(e => e.pct);

// ---- the session ends ----

test('a session ends at the last reading before its reset changes, and the one going on has not ended', () => {
  const records = [...climb(at(3, 8), at(3, 13), 0, 52), ...climb(at(3, 13), at(3, 18), 1, 100), ...climb(at(3, 18), at(3, 20), 0, 30, at(3, 23))];
  const got = sessionEnds(records, at(3, 20));
  assert.deepEqual(got, { ends: [{ at: at(3, 13), pct: 52 }, { at: at(3, 18), pct: 100 }], gaps: [] });
  assert.deepEqual(pcts(records.slice(0, 60), at(3, 13) + MIN), [52], 'over by the clock, with no reading since');
  assert.deepEqual(pcts(records.slice(0, 60), at(3, 13) - 1), [], 'and not a moment before');
  assert.deepEqual(sessionEnds([], at(3)), { ends: [], gaps: [] });
  assert.deepEqual(sessionEnds(null, at(3)), { ends: [], gaps: [] });
});

test('a printed reset that flaps by a minute is one session; a dip of a point is no end', () => {
  const records = climb(at(3, 8), at(3, 13), 10, 61);
  records.forEach((r, i) => { if (i % 3 === 0) r.limits[0].resetsAt = iso(at(3, 13) + MIN); });
  records[40].limits[0].pct -= 3;
  assert.deepEqual(pcts(records, at(3, 14)), [61]);
});

test('readings with no session are their own state: they end one, and make none', () => {
  const records = [...none(at(3, 6), at(3, 8)), ...climb(at(3, 8), at(3, 13), 0, 44), ...none(at(3, 13), at(3, 15)), ...climb(at(3, 15), at(3, 20), 3, 71), ...none(at(3, 20), at(3, 21))];
  assert.deepEqual(sessionEnds(records, at(3, 21)), { ends: [{ at: at(3, 13), pct: 44 }, { at: at(3, 20), pct: 71 }], gaps: [] });
  assert.deepEqual(pcts(none(at(3, 6), at(3, 12)), at(3, 12)), []);
  // One such reading in the middle of a window is a misprint: the session goes on.
  const odd = climb(at(3, 8), at(3, 13), 0, 44);
  odd[30] = read(odd[30].t, 0, null);
  assert.deepEqual(pcts(odd, at(3, 14)), [44]);
});

test('a session last read long before its end has an unknown end, never that reading and never zero', () => {
  const cut = climb(at(3, 8), at(3, 13), 0, 80).slice(0, 48); // to 11:55
  assert.deepEqual(pcts(cut, at(3, 14)), [null]);
  const back = [...cut, ...climb(at(3, 14), at(3, 15), 2, 9, at(3, 19))];
  const got = sessionEnds(back, at(3, 15));
  assert.deepEqual(got.ends, [{ at: at(3, 13), pct: null }]);
  assert.deepEqual(got.gaps, [[at(3, 11, 55) + 20e3, at(3, 14) + 20e3]]);
  // Fifteen minutes is near enough (three readings), sixteen is not.
  assert.deepEqual(pcts([read(at(3, 12, 45), 33, at(3, 13))], at(3, 14)), [33]);
  assert.deepEqual(pcts([read(at(3, 12, 44), 33, at(3, 13))], at(3, 14)), [null]);
});

test('a reset before its time ends the session there: a new reset, or the percent falling on the same one', () => {
  const first = climb(at(3, 8), at(3, 10), 0, 64, at(3, 13));
  const moved = [...first, ...climb(at(3, 10), at(3, 15), 0, 20)];
  assert.deepEqual(sessionEnds(moved, at(3, 15) - MIN).ends, [{ at: at(3, 10) + 20e3, pct: 64 }]);
  const same = [...first, ...climb(at(3, 10), at(3, 13), 0, 20)];
  assert.deepEqual(pcts(same, at(3, 14)), [64, 20]);
  const lapsed = [...first, ...none(at(3, 10), at(3, 11))];
  assert.deepEqual(pcts(lapsed, at(3, 11)), [64], 'or no session at all after it');
  // Not read for an hour before the new one shows: nobody knows what it came to.
  assert.deepEqual(pcts([...first, ...climb(at(3, 11), at(3, 12), 0, 5, at(3, 16))], at(3, 12)), [null]);
});

test('an old answer after the end changes nothing, and a line that makes no sense costs that line', () => {
  const a = climb(at(3, 8), at(3, 13), 0, 57), late = [read(at(3, 13, 2), 57, at(3, 13)), read(at(3, 13, 7), 57, at(3, 13)), read(at(3, 13, 40), 57, at(3, 13))];
  assert.deepEqual(pcts([...a, ...late], at(3, 14)), [57]);
  const b = climb(at(3, 13), at(3, 18), 0, 30);
  b.splice(3, 0, read(b[2].t + MIN, 57, at(3, 13)));
  assert.deepEqual(pcts([...a, ...b], at(3, 19)), [57, 30]);
  // Also when the session going on is fuller than the old answer, or none is open.
  const c = climb(at(3, 13), at(3, 18), 0, 90);
  c.splice(55, 0, read(c[54].t + MIN, 57, at(3, 13)));
  assert.deepEqual(pcts([...a, ...c], at(3, 19)), [57, 90]);
  assert.deepEqual(pcts([...a, ...none(at(3, 13), at(3, 13, 10)), read(at(3, 13, 11), 57, at(3, 13)), ...none(at(3, 13, 15), at(3, 14))], at(3, 14)), [57]);
  assert.deepEqual(pcts([...c, ...climb(at(3, 18), at(3, 20), 0, 9, at(3, 23))], at(3, 15)), [], 'a reading ahead of the clock is not read yet');
  const bad = [{ t: at(3, 9), limits: null }, { t: at(3, 9) }, read(at(3, 9, 1), NaN, at(3, 13)), read(at(3, 9, 2), 3, at(3, 13) + 300 * 24 * HOUR), { t: 'x', limits: [] }, null, read(at(4, 9), 9, at(4, 13))];
  assert.deepEqual(pcts([...a, ...bad].sort((x, y) => (x?.t ?? 0) - (y?.t ?? 0)), at(3, 14)), [57]);
});

// ---- the reason ----

const sessions = (kinds = [], live = {}, more = {}) => ({ status: 'ok', data: { liveAgents: { runs: kinds.map((kind, i) => ({ id: String(i), kind, session: 'Inventlead' })), more: 0, unplaced: 0, ...live }, unavailableRoots: [], unreadableRecent: 0, ...more } });
const usage = (session = 20, week = 30, reset = at(3, 16)) => ({ status: 'ok', data: { limits: [{ label: S, pct: session, resetsAt: iso(reset) }, { label: W, pct: week, resetsAt: iso(at(6)) }] } });
const WORK = [{ id: 'a', lane: 'idea', text: 'Invented' }];
const own = { who: 'Inventlead', run: null, tool: 'Bash', since: at(3, 11), own: true };
const why = (o = {}) => reasonNow({ sessions: sessions(), usage: usage(), todos: WORK, approvals: [], rule: 'waiting', now: at(3), ...o });

test('two builds or more is busy; reviews and helpers are no builds; what can\'t be read is nobody\'s', () => {
  assert.equal(IDLE.builds, 2);
  for (const [kinds, want] of [[[], 'room'], [['build'], 'room'], [['build', 'build'], BUSY], [['build', 'review', 'review', 'other', 'other'], 'room'], [['review', 'review'], 'room'], [['build', 'something new'], BUSY]]) assert.equal(why({ sessions: sessions(kinds) }), want, kinds.join());
  assert.equal(why({ sessions: sessions(['review'], { more: 4 }) }), BUSY, 'a list that was cut');
  assert.equal(why({ sessions: sessions(['build'], { unplaced: 1 }) }), BUSY, 'a run with no name yet may be one');
  for (const s of [{ status: 'stale', data: sessions().data }, null, sessions([], { unplaced: undefined }), sessions([], {}, { unavailableRoots: ['/x'] }), sessions([], {}, { unreadableRecent: 1 }), { status: 'ok', data: {} }]) assert.equal(why({ sessions: s }), null, JSON.stringify(s));
});

test('it counts builds exactly as the idle check does', () => {
  for (const kinds of [[], ['build'], ['build', 'review'], ['build', 'build'], ['x', 'build'], ['other', 'other']]) for (const live of [{}, { more: 2 }, { unplaced: 1 }, { unplaced: 2 }, { unplaced: null }]) for (const more of [{}, { unreadableRecent: 1 }]) {
    const s = sessions(kinds, live, more);
    const state = idleCheck({ sessions: s, usage: usage(), todos: WORK, now: at(3) }).state, n = buildsLive(s);
    assert.equal(state, n === null ? 'sessions-partial' : n >= IDLE.builds ? 'running' : 'idle', JSON.stringify([kinds, live, more, n]));
  }
});

test('each reason the check gives has its word', () => {
  assert.equal(why({ approvals: [own] }), 'card');
  assert.equal(why({ approvals: [{ ...own, own: false, run: 'Quill' }] }), 'room', 'a run\'s own card holds nobody else');
  assert.equal(why({ usage: usage(97) }), 'session');
  assert.equal(why({ usage: usage(96) }), 'room', 'by day the session holds nothing under 97');
  assert.equal(why({ usage: usage(80), now: at(3, 23, 30) }), 'night');
  assert.equal(why({ usage: usage(80), now: at(3, 6, 59) }), 'night');
  // At the day's own stop the session is full, by night too.
  for (const [pct, want] of [[96, 'night'], [97, 'session'], [98, 'session'], [100, 'session']]) assert.equal(why({ usage: usage(pct), now: at(3, 23, 30) }), want, `${pct}% at 23:30`);
  assert.equal(why({ usage: usage(80), now: at(3, 7) }), 'room');
  assert.equal(why({ usage: usage(20, 90) }), 'week');
  assert.equal(why({ usage: { status: 'stale', data: null } }), 'unread');
  assert.equal(why({ todos: null }), 'unread');
  assert.equal(why({ todos: [{ ...WORK[0], ask: { kind: 'decide', what: 'x' } }] }), 'nothing');
  assert.equal(why({ rule: 'quiet-hours' }), 'quiet');
  for (const rule of ['killed', 'off']) assert.equal(why({ rule }), 'off');
  for (const rule of ['sent', 'settling', 'not-sent', 'toString', null]) assert.equal(why({ rule }), 'room', String(rule));
  assert.equal(why({ usage: usage(98), rule: 'killed' }), 'session', 'the limit is in the way whatever the wake-up does');
});

test('idle is fewer than two builds, also while the pace asks for more', () => {
  const slow = usage();
  slow.data.limits[0].heading = { endsAt: at(3, 16), pct: 20, low: 30, high: 30 };
  assert.equal(idleCheck({ sessions: sessions(['build', 'build']), usage: slow, todos: WORK, now: at(3) }).state, 'idle', 'the check wants four now');
  assert.equal(why({ sessions: sessions(['build', 'build']), usage: slow }), BUSY);
  assert.equal(why({ sessions: sessions(['build', 'build']), usage: slow, approvals: [own] }), BUSY);
});

// ---- the minutes ----

test('minutes over midnight go to both days', () => {
  assert.deepEqual(spread(at(3, 12), 5), [[day(3), 5]]);
  assert.deepEqual(spread(at(3, 23, 57), 5), [[day(3), 3], [day(4), 2]]);
  assert.deepEqual(spread(at(3, 23, 59) + 50e3, 5), [[day(4), 5]]);
  assert.deepEqual(spread(at(3, 23, 55), 5), [[day(3), 5]]);
  assert.deepEqual(spread(at(4, 0), 5), [[day(4), 5]]);
  assert.deepEqual([dayBefore(day(1)), dayBefore('2031-03-01', 2), dayBefore('2031-01-01')], ['2031-05-31', '2031-02-27', '2030-12-31']);
});

async function make(t, { now = at(3), records = [], ok = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'filled-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  await mkdir(join(dir, 'data'));
  const path = join(dir, 'data', 'filled.json');
  const e = { path, dir, t: now, lines: [], fails: false, records, ok };
  const file = createReminderFile(path, { maxBytes: FILLED_FILE_MAX_BYTES });
  e.store = { ...file, write: async v => { if (e.fails) throw Object.assign(new Error('full'), { code: 'ENOSPC' }); return file.write(v); } };
  e.start = async (store = e.store) => { e.f = createFilled({ store, history: from => ({ ok: e.ok, readings: e.records.filter(r => r.t >= from) }), now: () => e.t, log: l => e.lines.push(l) }); await e.f.load(); };
  e.pass = (o = {}) => e.f.pass({ sessions: sessions(), usage: usage(20, 30, e.t + HOUR), todos: WORK, approvals: [], rule: 'waiting', now: e.t, ...o });
  // Passes every 5 minutes for `minutes`, all alike.
  e.run = async (minutes, o = {}) => { for (let i = 0; i < minutes / 5; i++) { e.t += 5 * MIN; await e.pass(o); } };
  e.day = d => e.f.view().days.find(x => x.day === day(d));
  e.file = async () => JSON.parse(await readFile(path, 'utf8'));
  await e.start();
  return e;
}
const sum = idle => Object.values(idle.reasons).reduce((a, b) => a + b, 0) + idle.busy + idle.missing;

test('each pass adds the minutes since the one before under one reason, and the day adds up', async t => {
  const e = await make(t, { now: at(3, 0) });
  await e.pass();
  await e.run(60, { approvals: [own] });
  await e.run(30, { sessions: sessions(['build', 'build']) });
  await e.run(45, { usage: usage(20, 95) });
  const { idle } = e.day(3);
  assert.deepEqual(idle, { reasons: { card: 60, week: 45 }, busy: 30, missing: 0 });
  assert.equal(sum(idle), 135);
  assert.deepEqual(await e.file(), { v: 1, at: at(3, 2, 15), days: { [day(3)]: { card: 60, busy: 30, week: 45 } } }, 'words, minutes and one time: nothing else');
});

test('passes that come unevenly lose no seconds and count none twice', async t => {
  const e = await make(t, { now: at(3, 0) });
  await e.pass();
  for (let i = 0; i < 40; i++) { e.t += i % 4 === 0 ? 20e3 : 5 * MIN + 17e3; await e.pass(); }
  const minutes = Math.floor((e.t - at(3, 0)) / MIN);
  assert.equal(e.day(3).idle.reasons.room, minutes);
  assert.ok(e.day(3).idle.missing <= 1);
});

test('a pass that can\'t tell, and a stretch with no pass, are missing: not idle, not busy, not zero', async t => {
  const e = await make(t, { now: at(3, 0) });
  await e.pass();
  await e.run(30);
  await e.run(25, { sessions: { status: 'stale', data: null } });
  assert.deepEqual(e.day(3).idle, { reasons: { room: 30 }, busy: 0, missing: 25 });
  e.t += SPAN_MAX_MS; // one pass missed: bridged
  await e.pass();
  assert.deepEqual(e.day(3).idle, { reasons: { room: 42 }, busy: 0, missing: 25 });
  e.t += SPAN_MAX_MS + 1000;
  await e.pass();
  assert.deepEqual(e.day(3).idle, { reasons: { room: 42 }, busy: 0, missing: 37 });
  // The passes stop: what goes by from then on is missing too.
  e.t += 3 * HOUR;
  assert.equal(e.day(3).idle.missing, 37 + 180);
});

test('a restart in the day goes on from the file; the time it was down is missing', async t => {
  const e = await make(t, { now: at(3, 0) });
  await e.pass();
  await e.run(60);
  e.t += 4 * MIN;
  await e.start();
  await e.pass({ approvals: [own] });
  assert.deepEqual(e.day(3).idle, { reasons: { card: 4, room: 60 }, busy: 0, missing: 0 }, 'a quick one loses nothing');
  e.t += 50 * MIN;
  await e.start();
  assert.equal(e.day(3).idle.missing, 50, 'said before the first pass too');
  await e.pass();
  await e.run(10);
  assert.deepEqual(e.day(3).idle, { reasons: { card: 4, room: 70 }, busy: 0, missing: 50 });
});

test('the day it begins says what was before it as missing, the day before says nothing, a lost day is all missing', async t => {
  const e = await make(t, { now: at(3, 14), records: none(at(1), at(3, 14)) });
  await e.pass();
  assert.deepEqual(e.day(3).idle, { reasons: {}, busy: 0, missing: 14 * 60 }, 'from its first pass');
  await e.run(40);
  await e.run(20, { sessions: sessions(['build', 'build']) });
  assert.deepEqual(e.day(3).idle, { reasons: { room: 40 }, busy: 20, missing: 14 * 60 });
  assert.equal(e.day(2).idle, null);
  e.t = at(5, 1);
  await e.pass();
  assert.deepEqual(e.day(4).idle, { reasons: {}, busy: 0, missing: 24 * 60 });
  assert.deepEqual(e.day(3).idle, { reasons: { room: 40 }, busy: 20, missing: 23 * 60 });
});

test('eight days are kept and shown, today first; the clock set back makes no minute twice or negative', async t => {
  const e = await make(t, { now: at(2, 23, 55) });
  await e.pass();
  for (let d = 3; d <= 14; d++) { e.t = at(d, 9); await e.pass(); await e.run(10); }
  const { days } = await e.file();
  assert.deepEqual(Object.keys(days), [7, 8, 9, 10, 11, 12, 13, 14].map(day));
  const v = e.f.view();
  assert.equal(FILLED_DAYS, 8);
  assert.deepEqual(v.days.map(x => x.day), [14, 13, 12, 11, 10, 9, 8, 7].map(day));
  for (const x of v.days.slice(1)) assert.equal(sum(x.idle), 24 * 60, x.day);
  e.t -= 5 * HOUR;
  await e.pass();
  assert.equal((await e.file()).at, e.t);
  await e.run(5);
  assert.deepEqual(e.day(14).idle.reasons, { room: 15 });
  assert.equal(e.day(14).idle.missing, 4 * 60 + 15 - 15);
});

test('a damaged file is set aside and the count starts again; a full disk keeps it in memory, said once', async t => {
  const good = { v: 1, at: at(3, 9), days: { [day(3)]: { room: 5 } } };
  const bad = ['{ not json', '[]', '{"v":2}', { ...good, at: 'x' }, { ...good, days: [] }, { ...good, days: { yesterday: {} } }, { ...good, days: { '2031-06-45': {} } }, { ...good, days: { [day(3)]: { room: -1 } } },
    { ...good, days: { [day(3)]: { room: 1501 } } }, { ...good, days: { [day(3)]: { room: 1.5 } } }, { ...good, days: { [day(3)]: { 'a run named Quill': 5 } } }, ' '.repeat(FILLED_FILE_MAX_BYTES) + JSON.stringify(good)];
  for (const raw of bad) {
    const e = await make(t, { now: at(3, 9), records: climb(at(3, 0), at(3, 5), 0, 40) });
    await writeFile(e.path, typeof raw === 'string' ? raw : JSON.stringify(raw));
    await e.start();
    assert.deepEqual(e.day(3).sessions, [40], 'the session ends stand alone');
    assert.equal(e.day(3).idle, null);
    assert.match(e.lines.join(), /set aside/);
    assert.ok((await readdir(join(e.dir, 'data'))).includes('filled.json.damaged'));
    await e.pass(); await e.run(5);
    assert.deepEqual(e.day(3).idle.reasons, { room: 5 });
  }
  const e = await make(t, { now: at(3, 9) });
  await writeFile(e.path, JSON.stringify(good));
  await e.start();
  assert.deepEqual([e.day(3).idle.reasons, e.lines], [{ room: 5 }, []]);
  e.fails = true;
  await e.run(20);
  assert.deepEqual([e.day(3).idle.reasons, e.lines.length], [{ room: 25 }, 1]);
  e.fails = false;
  await e.run(5);
  assert.deepEqual((await e.file()).days, { [day(3)]: { room: 30 } });
});

test('a write that never answers holds up no pass and no second write; its end takes along what came since', async () => {
  let t = at(3, 9), running = 0, most = 0;
  const wrote = [], ends = [], lines = [];
  const store = { read: async () => ({}), there: async () => false, write: v => { running += 1; most = Math.max(most, running); wrote.push(structuredClone(v)); return new Promise((ok, no) => ends.push([ok, no])).finally(() => { running -= 1; }); } };
  const f = createFilled({ store, history: () => ({ ok: true, readings: [] }), now: () => t, log: l => lines.push(l) });
  const pass = () => f.pass({ sessions: sessions(), usage: usage(), todos: WORK, approvals: [], rule: 'waiting', now: t });
  const rest = () => new Promise(ok => setImmediate(ok));
  void pass();
  for (let i = 0; i < 4; i++) { t += 5 * MIN; await pass(); }
  assert.deepEqual([wrote.length, f.view().days[0].idle.reasons, lines.length], [1, { room: 20 }, 1]);
  assert.match(lines[0], /still being written/);
  ends[0][0](); await rest();
  assert.deepEqual([wrote.length, wrote[1].days, wrote[1].at], [2, { [day(3)]: { room: 20 } }, t]);
  // One that then fails is behind until the next pass, which writes it all.
  t += 5 * MIN; await pass();
  ends[1][1](new Error('/private/words')); await rest();
  assert.equal(wrote.length, 2);
  t += 5 * MIN; void pass(); await rest();
  assert.deepEqual(wrote[2].days, { [day(3)]: { room: 30 } });
  ends[2][0](); await rest();
  assert.deepEqual([wrote.length, most, lines.length], [3, 1, 2]);
  assert.doesNotMatch(lines.join(), /private/);
});

test('the largest file there can be is under the cap', () => {
  const full = Object.fromEntries([BUSY, ...REASONS].map(k => [k, 1500]));
  const text = JSON.stringify({ v: 1, at: at(3), days: Object.fromEntries(Array.from({ length: FILLED_DAYS }, (_, i) => [day(i + 1), full])) }, null, 2);
  assert.ok(Buffer.byteLength(text) < FILLED_FILE_MAX_BYTES);
});

test('with the count off there is no file and no idle part; the session ends stand alone', async t => {
  const e = await make(t, { now: at(3, 14), records: climb(at(3, 8), at(3, 13), 0, 48) });
  await e.start(null);
  await e.pass(); await e.run(10);
  assert.deepEqual(await readdir(join(e.dir, 'data')), []);
  assert.deepEqual(e.day(3), { day: day(3), sessions: [48], unread: 8 * 60 + 60 + 10 + 5, idle: null });
  assert.deepEqual(readFilledConfig({}), { ledger: true, problems: [] });
  assert.deepEqual([readFilledConfig({ filled: { ledger: false } }).ledger, readFilledConfig({ filled: {} }).ledger, readFilledConfig(null).ledger], [false, true, true]);
  for (const filled of ['off', [], { ledger: 'no' }]) { const r = readFilledConfig({ filled }); assert.deepEqual([r.ledger, r.problems.length], [true, 1]); }
});

// ---- the days ----

test('a day\'s sessions are the ones that ended on it; one over midnight belongs to the day it ends', async t => {
  const records = [...none(at(2, 0), at(2, 17)), ...climb(at(2, 17), at(2, 22), 0, 35), ...climb(at(2, 22), at(3, 3), 1, 66), ...none(at(3, 3), at(3, 9)), ...climb(at(3, 9), at(3, 14), 0, 91), ...none(at(3, 14), at(3, 19)), ...climb(at(3, 19), at(4, 0), 0, 28), ...none(at(4, 0), at(4, 2))];
  const e = await make(t, { now: at(4, 2), records });
  assert.deepEqual(e.f.view(), { builds: 2, history: true, days: [
    { day: day(4), sessions: [], unread: 0, idle: null },
    { day: day(3), sessions: [66, 91, 28], unread: 0, idle: null },
    { day: day(2), sessions: [35], unread: 0, idle: null }
  ] });
});

test('a day with no reading is all unread, never a day with no session; a history that failed is said', async t => {
  const records = [...climb(at(2, 8), at(2, 13), 0, 35), ...climb(at(4, 8), at(4, 13), 0, 40)];
  const e = await make(t, { now: at(4, 13), records, ok: false });
  const v = e.f.view();
  assert.equal(v.history, false);
  assert.deepEqual(v.days.map(d => [d.day, d.sessions, d.unread]), [[day(4), [40], 480], [day(3), [], 1440], [day(2), [35], 480 + 11 * 60 + 5]]);
  e.records = climb(at(4, 6), at(4, 11), 0, 40).slice(0, 20);
  assert.deepEqual(e.day(4).sessions, [null], 'an end nobody read goes to the page as unknown, not as 0');
  e.records = [];
  assert.deepEqual(e.f.view().days, []);
});

// The two days the clocks change, in a zone that changes them, whatever zone this run is in.
test('the days the clocks change are 23 and 25 hours long, and add up', () => {
  const src = `
    import { createFilled, spread } from ${JSON.stringify(new URL('../lib/filled.mjs', import.meta.url).href)};
    const MIN = 60e3, out = [];
    for (const [m, d] of [[2, 9], [10, 2]]) {
      let t = new Date(2031, m, d - 1, 23, 50).getTime(), kept = {};
      const end = new Date(2031, m, d + 1, 0, 10).getTime();
      const f = createFilled({ store: { write: async v => { kept = v; }, read: async () => ({}), there: async () => false }, history: () => ({ ok: true, readings: [] }), now: () => t, log: () => {} });
      const sessions = { status: 'ok', data: { liveAgents: { runs: [], more: 0, unplaced: 0 }, unavailableRoots: [], unreadableRecent: 0 } };
      for (; t <= end; t += 5 * MIN) await f.pass({ sessions, usage: null, todos: [], now: t });
      const day = f.view().days[1];
      out.push([day.day, day.idle.reasons.unread, day.idle.missing]);
    }
    console.log(JSON.stringify(out));`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', src], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out), [['2031-03-09', 23 * 60, 0], ['2031-11-02', 25 * 60, 0]]);
});

// ---- the proactive check's one call ----

test('the check hands on each pass\'s readings and takes nothing back: a count that fails costs it nothing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'filled-pass-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const got = [], lines = [];
  let fail = false, killed = false;
  const make2 = onPass => createProactive({ settings: { on: true, state: 'on', idle: { on: false, quietHours: true } }, readBoard: async () => JSON.stringify(WORK), snapshot: () => ({ sessions: sessions(['build']), usage: usage() }),
    store: createReminderFile(join(dir, 'proactive.json')), killed: () => killed, approvalWaits: () => { if (fail) throw new Error('x'); return [own]; }, onPass, clock: () => at(3), log: l => lines.push(l) });
  const p = make2(async r => { got.push(r); if (fail) throw new Error('/private/words'); return { state: 'sent' }; });
  const plain = await make2(null).pass();
  assert.deepEqual(await p.pass(), plain);
  assert.deepEqual(got, [{ sessions: sessions(['build']), usage: usage(), todos: WORK, approvals: [own], rule: 'off', now: at(3) }]);
  fail = true;
  await p.pass(); await p.pass();
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(got[2].approvals, []);
  assert.deepEqual(lines, ['proactive: the idle minutes were not counted (Error); the check goes on']);
  killed = true;
  await p.pass();
  assert.equal(got.length, 3, 'a stopped check counts nothing');
  assert.equal('filled' in p.view(), false);
});

test('the check\'s own passes go on while the count\'s write hangs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'filled-hang-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  let now = at(3, 9), writes = 0;
  const f = createFilled({ store: { read: async () => ({}), there: async () => false, write: () => { writes += 1; return new Promise(() => {}); } }, history: () => ({ ok: true, readings: [] }), now: () => now, log: () => {} });
  const p = createProactive({ settings: { on: true, state: 'on', idle: { on: false, quietHours: true } }, readBoard: async () => JSON.stringify(WORK), snapshot: () => ({ sessions: sessions(), usage: usage() }),
    store: createReminderFile(join(dir, 'proactive.json')), onPass: r => f.pass(r), clock: () => now, log: () => {} });
  const inTime = q => { let timer; return Promise.race([q, new Promise((_, no) => { timer = setTimeout(() => no(new Error('the pass hangs')), 5000); })]).finally(() => clearTimeout(timer)); };
  for (let i = 0; i < 3; i++) { assert.equal((await inTime(p.pass())).status, 'on'); now += 5 * MIN; }
  assert.deepEqual([writes, f.view().days[0].idle.reasons], [1, { off: 10 }]);
});

// ---- the route and the wiring ----

const SERVE = { 'x-forwarded-for': '100.64.0.9', 'x-forwarded-host': 'mini.example-tailnet.ts.net', 'x-forwarded-proto': 'https' };
const OWNER = { ...SERVE, 'tailscale-user-login': 'owner@example.com', 'sec-fetch-site': 'same-origin' };
test('the route: a paired device of the owner\'s reads it, nobody else, and nothing is written', async t => {
  const e = await makeChatEnv();
  t.after(() => e.close());
  let boom = false; const said = [];
  const answer = { builds: 2, history: true, days: [] };
  const routes = createFilledRoutes({ filled: { view: () => { if (boom) throw new Error('/private/words'); return answer; } }, devices: e.devices, login: 'owner@example.com', log: (...a) => said.push(a.join(' ')) });
  e.extra.push(async (req, res) => (routes.owns(new URL(req.url, 'http://x').pathname) ? (await routes.handler(req, res), true) : false));
  const { cookie } = await e.pair('Test phone');
  const call = async (headers, method = 'GET') => { const r = await e.call({ method, path: FILLED_PATH, headers }); return [r.status, r.json, r.headers['cache-control']]; };
  assert.deepEqual(await call({ ...OWNER, cookie }), [200, answer, 'no-store']);
  for (const [headers, status] of [[OWNER, 401], [{ ...OWNER, cookie: 'cr_device=forged' }, 401], [{ ...OWNER, 'tailscale-user-login': 'x@example.com', cookie }, 403], [{ ...SERVE, cookie }, 403]]) {
    const [got, body, cache] = await call(headers);
    assert.deepEqual([got, body.days, cache], [status, undefined, 'no-store'], JSON.stringify(headers));
  }
  for (const m of ['POST', 'PUT', 'DELETE']) assert.equal((await call({ ...OWNER, cookie }, m))[0], 405);
  boom = true;
  assert.deepEqual(await call({ ...OWNER, cookie }), [500, { error: 'internal error' }, 'no-store']);
  assert.deepEqual(said, ['filled: a read failed Error']);
  assert.deepEqual(['/api/filled', '/api/filledx', '/api/filled/x'].map(routes.owns), [true, false, false]);
});

test('server.mjs: one call per pass, a file of its own, behind the paired-device rule, never in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = src.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  for (const line of [
    "const filledCounts = filledSettings.ledger && proactiveSettings.on;",
    "const filledFile = createReminderFile(join(HERE, 'data', 'filled.json'), { maxBytes: FILLED_FILE_MAX_BYTES });",
    "const filled = createFilled({ store: filledCounts ? filledFile : null, history: from => ({ ok: history.status().ok, readings: history.recent(from) }) });",
    'await filled.load();',
    'onPass: readings => filled.pass(readings)',
    'const filledRoutes = createFilledRoutes({ filled, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });',
    "if (filledRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return filledRoutes.handler(req, res);"
  ]) assert.ok(code.includes(line), line);
  assert.deepEqual(code.match(/(?<![\w/'])filled\.\w+/g), ['filled.load', 'filled.pass'], 'nothing in the server reads the count');
  assert.equal(JSON.stringify(pageConfig({ filled: { ledger: false } })).includes('filled'), false);
  // It can tell nobody and start nothing.
  const lib = (await readFile(new URL('../lib/filled.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(lib, /\bpush\b(?!\()|webpush|notify|events|fetch\(|child_process|ntfy|sendFeed/i);
  const ignore = await readFile(new URL('../../.gitignore', import.meta.url), 'utf8');
  assert.ok(ignore.split('\n').some(l => ['server/data/', 'server/data', '/server/data/', 'data/'].includes(l.trim())));
});

guardLivePort(test, assert);
