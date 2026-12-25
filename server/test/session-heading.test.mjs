// Where the session is heading at its last hour's pace (lib/pace.mjs, sessionHeading), from the
// history to the Now tab's answer. Every reading is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sessionHeading, HEADING_GAP_MS } from '../lib/pace.mjs';
import { buildUsagePanel } from '../lib/usage-panel.mjs';
import { buildRoom } from '../lib/build-room.mjs';
import { IDLE, NIGHT_SESSION, sessionBarAt } from '../lib/proactive-text.mjs';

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

test('the stop: when it gets to that percent before the reset, by the same rules as full; both null when it is there already, or never gets there', () => {
  const step = (at, ...pts) => m => pts.reduce((p, x, i) => p + x * Math.min(1, Math.max(0, m - at - i * 20) / 20), 0);
  const stop = (records, stopPct) => { const l = records.at(-1).limits[1]; const h = sessionHeading(records, l, { now: records.at(-1).t, windowMs: W, stopPct }); return [h.stopFrom, h.stopBy].map(t => t && Math.round((t - START) / MIN)); };
  // 60% at 2.5 hours, 24 points an hour: 75 is 37.5 minutes on.
  const even = run(150, m => m / 2.5);
  assert.deepEqual(stop(even, 75), [188, 188]);
  assert.deepEqual([stop(even, 60), stop(even, 59)], [[null, null], [null, null]], 'reached');
  const { stopFrom, stopBy, ...rest } = sessionHeading(even, even.at(-1).limits[1], { now: START + 150 * MIN, windowMs: W, stopPct: 75 });
  assert.deepEqual(rest, heading(even), 'the rest is as it is without one');
  assert.ok(stopFrom === stopBy && !('stopFrom' in heading(even)));
  // Thirds of 10, 10 and 20 points: 85 is 25 off, so 25 to 50 minutes on.
  const uneven = run(150, m => (m < 90 ? 20 : m <= 130 ? 20 + (m - 90) / 2 : 40 + (m - 130)));
  assert.deepEqual(stop(uneven, 85), [175, 200]);
  assert.deepEqual(stop(uneven, 75), [173, 173], '15 minutes apart is one time, by the whole hour');
  // Only the fastest third gets there: the earliest time alone.
  const some = run(210, m => 40 + Math.max(0, m - 150) / 4 + Math.max(0, m - 190) / 2);
  assert.deepEqual(stop(some, 95), [250, null]);
  assert.deepEqual(stop(some, 80), [230, 270], '65 and 15 more, at .75 a minute and at .25 (270)');
  // One figure that falls short of the stop says nothing of it, though its fastest third would not.
  const short = run(240, m => 70 + step(180, 1, 1, 3)(m));
  assert.deepEqual([stop(short, 84), stop(short, 79)], [[null, null], [288, 288]]);
  assert.deepEqual(stop(run(150, () => 22), 75), [null, null], 'flat');
  assert.deepEqual(stop(run(210, m => 20 + Math.max(0, m - 150) / 8 + Math.max(0, m - 190) / 4), 75), [null, null], 'a range that ends under it');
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
  // The stop is the wake-up's own at that hour (sessionBarAt: the night's 75 or the day's 97, by
  // the time zone the suite runs in), not reached here.
  const bar = sessionBarAt(past.at(-1).t);
  assert.ok([IDLE.sessionPct, NIGHT_SESSION.pct].includes(bar) && session.pct < bar && session.heading.stopFrom === null && session.heading.stopBy === null);
  const steep = run(150, m => m / 2.5);
  const [, up] = buildUsagePanel({ parsed: { limits: steep.at(-1).limits }, records: [rec(START - 5 * MIN, 50, START), ...steep], now: steep.at(-1).t }).limits;
  assert.ok(Math.abs((up.heading.stopFrom - START) / MIN - bar * 2.5) < 0.01, '24 points an hour: the stop is its percent times 2.5 minutes in');
  // The same window by this machine's clock: read at 12:30 the stop is the day's 97, read at
  // 00:30 the night's 75 (NEXT §204).
  for (const [hour, stop] of [[10, 97], [22, 75]]) {
    const from = new Date(2026, 9, 21, hour, 0).getTime();
    const recs = Array.from({ length: 31 }, (_, i) => rec(from + i * 5 * MIN, i * 2, from + W));
    const [, read] = buildUsagePanel({ parsed: { limits: recs.at(-1).limits }, records: [rec(from - 5 * MIN, 50, from), ...recs], now: recs.at(-1).t }).limits;
    assert.equal(read.pct, 60);
    assert.ok(Math.abs((read.heading.stopFrom - from) / MIN - stop * 2.5) < 0.01, `${hour}:00, the stop ${stop}`);
  }
  assert.equal(room('stale', [week, session]), null);
  assert.equal(room('ok', [week, { ...session, heading: undefined }]), null);
});

test('no alert or push reads the heading; the wake-up reads it in one place, for its build count alone', async () => {
  for (const f of ['alerts', 'events', 'limit-warnings', 'push-alerts', 'usage-gate']) assert.doesNotMatch(await readFile(new URL(`../lib/${f}.mjs`, import.meta.url), 'utf8'), /\.heading\b|sessionHeading/, f);
  // NEXT §204: an hour is too jumpy to warn anyone from, or to hold anything by. The wake-up
  // takes one number from it (paceNow), which can only raise the count of builds it keeps going.
  const src = await readFile(new URL('../lib/proactive.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /sessionHeading\(/);
  assert.equal(src.match(/session\.heading\b/g).length, 1);
  assert.match(src, /export function paceNow\(usage, now\) \{[^}]*gate\.session\.heading : null;/);
});
