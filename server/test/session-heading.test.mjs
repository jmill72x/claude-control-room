// Where the session is heading at its last hour's pace (lib/pace.mjs, sessionHeading), from the
// history to the Now tab's answer. Every reading is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sessionHeading, HEADING_GAP_MS } from '../lib/pace.mjs';
import { buildUsagePanel } from '../lib/usage-panel.mjs';
import { buildRoom } from '../lib/build-room.mjs';

const MIN = 60e3, HOUR = 60 * MIN, W = 5 * HOUR;
const START = Date.UTC(2026, 9, 21, 9, 0), END = START + W;
const L = 'Current session';
const rec = (t, pct, resetsAt = END) => ({ t, limits: [{ label: 'Weekly · all models', pct: 9, resetsAt: new Date(END + 90 * HOUR).toISOString() }, { label: L, pct, resetsAt: resetsAt === null ? null : new Date(resetsAt).toISOString() }] });
// A reading each five minutes of the window, `at(minute)` its percent, up to `until` minutes in.
const run = (until, at, drop = () => false) => Array.from({ length: until / 5 + 1 }, (_, i) => i * 5).filter(m => !drop(m)).map(m => rec(START + m * MIN, at(m)));
const heading = (records, { now = records.at(-1).t, windowMs = W } = {}) => sessionHeading(records, records.at(-1).limits[1], { now, windowMs });
const round = h => h && { ...h, low: Math.round(h.low), high: Math.round(h.high), fullFrom: h.fullFrom && Math.round((h.fullFrom - START) / MIN), fullBy: h.fullBy && Math.round((h.fullBy - START) / MIN) };

test('an even hour gives one figure: what is used, plus the last hour\'s rate up to the reset, whatever came before', () => {
  // Fast at first, then 6 points an hour: 30 + 6 * 2.5 at the end, where the whole window's line says 60.
  const h = round(heading(run(150, m => Math.min(24, m) + Math.max(0, m - 90) / 10)));
  assert.deepEqual(h, { endsAt: END, pct: 30, low: 45, high: 45, fullFrom: null, fullBy: null });
  // The server makes it a moment after the reading went into the history.
  const recs = run(150, m => Math.min(24, m) + Math.max(0, m - 90) / 10);
  assert.deepEqual(round(heading(recs, { now: recs.at(-1).t + 40 })), h);
});

test('an uneven hour gives a range, from its slowest third to its fastest; a wilder one gives nothing', () => {
  const burst = pts => round(heading(run(210, m => 20 + Math.max(0, m - 190) / 20 * pts)));
  assert.deepEqual([burst(8).low, burst(8).high], [28, 64]);
  assert.equal(burst(10), null);
  assert.deepEqual([burst(2).low, burst(2).high], [25, 25], 'a point or two is no unevenness');
  // The same eight points in the hour's first third, which starts an hour back.
  const early = round(heading(run(210, m => 20 + Math.min(8, Math.max(0, m - 150) / 2.5))));
  assert.deepEqual([early.low, early.high], [28, 64]);
});

test('nothing until a whole hour of this window has gone, or a tenth of it, and nothing once it ended', () => {
  const recs = run(60, m => m / 10);
  assert.equal(heading(recs.slice(0, -1)), null);
  assert.equal(round(heading(recs)).low, 30);
  assert.equal(heading(recs, { windowMs: 5.1 * HOUR }) !== null, true);
  const long = m => heading(run(m, x => x / 30).map(r => rec(r.t, r.limits[1].pct, START + 26 * HOUR)), { windowMs: 26 * HOUR });
  assert.deepEqual([long(155), long(160) !== null], [null, true], 'a tenth of a longer one');
  assert.equal(heading(run(300, m => m / 10)), null);
});

test('no known window, no reset, no percent, or full already: nothing', () => {
  const recs = run(150, m => m / 5);
  assert.notEqual(heading(recs), null);
  assert.equal(heading(recs, { windowMs: null }), null);
  for (const l of [{ label: L, pct: 30, resetsAt: null }, { label: L, resetsAt: new Date(END).toISOString() }, { label: L, pct: 100, resetsAt: new Date(END).toISOString() }, undefined]) {
    assert.equal(sessionHeading(recs, l, { now: recs.at(-1).t, windowMs: W }), null);
  }
});

test('thin readings give nothing: more than one missed in the hour, none before it, or none at all', () => {
  const at = m => m / 5;
  assert.notEqual(heading(run(150, at, m => m === 120)), null, 'one missed');
  assert.equal(heading(run(150, at, m => m === 120 || m === 125)), null);
  assert.equal(heading(run(150, at, m => m === 140 || m === 145)), null, 'the newest ones');
  assert.notEqual(heading(run(150, at, m => m === 60 || m === 65)), null, 'before the hour');
  assert.equal(heading(run(150, at, m => m < 95)), null, 'the hour is not covered');
  assert.equal(heading(run(150, at).slice(-1)), null);
  assert.ok(HEADING_GAP_MS > 10 * MIN && HEADING_GAP_MS < 15 * MIN);
  const broken = run(150, at);
  broken.splice(-3, 0, { t: broken.at(-3).t + 1 }, { t: broken.at(-3).t + 2, limits: 'x' }, { t: broken.at(-3).t + 3, limits: [null] }, { t: END + HOUR, limits: broken[0].limits });
  assert.deepEqual(sessionHeading(broken, run(150, at).at(-1).limits[1], { now: START + 150 * MIN, windowMs: W }), heading(run(150, at)), 'a damaged line costs that line');
});

test('a reset inside the hour gives nothing: another window\'s readings, or a fall on the same printed reset', () => {
  const recs = run(150, m => m / 5);
  assert.equal(heading(recs.map((r, i) => (i < 24 ? rec(r.t, 80, START) : r))), null);
  assert.equal(heading(recs.map((r, i) => (i < 24 ? rec(r.t, 80) : r))), null, 'reset before its time');
  assert.equal(heading(recs.map((r, i) => (i < 24 ? rec(r.t, 0, null) : r))), null, 'no window open then');
  assert.equal(heading(recs.map((r, i) => (i < 24 ? rec(r.t, r.limits[1].pct, START) : r))), null, 'the window before, on a percent that would fit');
  assert.notEqual(heading(recs.map((r, i) => (i < 24 ? rec(r.t, r.limits[1].pct, END - MIN) : r))), null, 'the printed minute wobbles');
});

test('flat or falling is no rise, and never a fall', () => {
  assert.deepEqual(round(heading(run(150, () => 22))), { endsAt: END, pct: 22, low: 22, high: 22, fullFrom: null, fullBy: null });
  const dip = round(heading(run(150, m => (m > 120 ? 21 : 22))));
  assert.deepEqual([dip.pct, dip.low, dip.high], [21, 21, 21]);
});

test('100% or more: when it would fill, as one time while the hour ran evenly, else from when to when', () => {
  const even = round(heading(run(150, m => m / 2.5)));
  assert.deepEqual(even, { endsAt: END, pct: 60, low: 100, high: 100, fullFrom: 250, fullBy: 250 });
  // Thirds of 10, 10 and 20 points: 100 is 40 off, so 40 to 80 minutes on.
  const uneven = round(heading(run(150, m => (m < 90 ? 20 : m <= 130 ? 20 + (m - 90) / 2 : 40 + (m - 130)))));
  assert.deepEqual(uneven, { endsAt: END, pct: 60, low: 100, high: 100, fullFrom: 190, fullBy: 230 });
  const step = (at, ...pts) => m => pts.reduce((p, x, i) => p + x * Math.min(1, Math.max(0, m - at - i * 20) / 20), 0);
  const close = round(heading(run(150, m => 28 + step(90, 10, 10, 12)(m))));
  assert.deepEqual([close.fullFrom, close.fullBy], [225, 225], 'times under 20 minutes apart are one');
  // One figure of 100% that the slowest third alone would miss.
  const just = round(heading(run(240, m => 76 + step(180, 3, 4, 5)(m))));
  assert.deepEqual([just.low, just.high, just.fullFrom, just.fullBy], [100, 100, 300, 300]);
  // Only its fastest third gets there: a range up to full, and the earliest time.
  const some = round(heading(run(210, m => 40 + Math.max(0, m - 150) / 4 + Math.max(0, m - 190) / 2)));
  assert.deepEqual(some, { endsAt: END, pct: 65, low: 88, high: 100, fullFrom: 257, fullBy: null });
  // Close to it either way: one figure, or the time.
  const near = pct => round(heading(run(240, m => pct + Math.max(0, m - 180) / 5)));
  assert.deepEqual([near(75).low, near(75).fullBy], [99, null]);
  assert.deepEqual([near(77).low, near(77).fullBy], [100, 295]);
});

test('the usage panel gives it for the session alone and leaves the session\'s pace as it was; the Now tab\'s answer hands it on, from a current reading only', () => {
  const past = [rec(START - 5 * MIN, 50, START), ...run(150, m => m / 5)];
  const parsed = { limits: past.at(-1).limits };
  const [week, session] = buildUsagePanel({ parsed, records: past, now: past.at(-1).t }).limits;
  assert.equal(Object.hasOwn(week, 'heading'), false);
  assert.equal(session.heading.low, 60);
  assert.deepEqual([session.pace.basis, session.pace.projectedPct], ['window', 60], 'the alerts read this one, never the heading');
  assert.equal(Object.hasOwn(buildUsagePanel({ parsed, records: past.slice(-3), now: past.at(-1).t }).limits[1], 'heading'), false);
  const room = (status, limits) => buildRoom({ sessions: null, usage: { status, data: { limits } }, now: past.at(-1).t }).heading;
  assert.deepEqual(room('ok', [week, session]), session.heading);
  assert.equal(room('stale', [week, session]), null);
  assert.equal(room('ok', [week, { ...session, heading: undefined }]), null);
});

test('no alert, wake-up or push reads the heading', async () => {
  for (const f of ['alerts', 'proactive', 'events', 'limit-warnings', 'push-alerts', 'usage-gate']) assert.doesNotMatch(await readFile(new URL(`../lib/${f}.mjs`, import.meta.url), 'utf8'), /\.heading\b|sessionHeading/, f);
});
