// A job read in the middle of its run (lib/health.mjs, createRunWatch): launchd still gives the
// exit code of the run before, while the log is already this run's. The whole way is tested, from
// what job-status prints to the alerts, the acknowledgement, the event and the Jobs list. Every
// label and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHealth } from '../collectors/health.mjs';
import * as healthLib from '../lib/health.mjs';
import { readHealthConfig } from '../lib/health.mjs';
import { buildAlerts } from '../lib/alerts.mjs';
import { applyAcks, makeAck } from '../lib/acks.mjs';
import { candidatesFromAlerts, eventText } from '../lib/events.mjs';
import { jobHits } from '../lib/proactive.mjs';
import { subjectReads } from '../lib/findings.mjs';
import { keyHash } from '../lib/events.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LABEL = 'com.example.weekly', KEY = `cron:launchd:${LABEL}`;
const LAST = Date.parse('2026-06-07T15:45:20Z'); // the run that failed, a week before
const START = LAST + 7 * DAY;

// One job on a clock of its own. `see(entry, at)` is one pass of the collector and what every
// reader makes of it; `log` is when its log was last written.
function world() {
  const w = { t: START, acks: [], jobs: new Map() };
  const health = createHealth({
    settings: readHealthConfig({ health: { jobStatus: '/x/job-status', services: [] } }),
    jobStatus: async () => w.said, ps: async () => '', log: () => {}, now: () => w.t, uid: 501
  });
  w.see = async ({ state = 'not running', exit = 1, runs = 4, log, late = null }, at) => {
    w.t = at;
    const why = [exit === null || exit === 0 ? null : `last exit code ${exit}`, late].filter(Boolean).join('; ') || null;
    w.said = JSON.stringify({ generated_at: new Date(at).toISOString(), jobs: [{ label: LABEL, state, last_exit: exit, runs, log_age_hours: log === null ? null : (at - log) / HOUR, max_age_hours: 200, ok: why === null, reason: why }] });
    const panel = await health.collect();
    const crons = health.overlay([{ label: LABEL, name: 'weekly', ok: exit === 0, state: 'ok', last: 'OK', nextRunAt: at + 7 * DAY }], at);
    const snapshot = { crons: { status: 'ok', data: crons } };
    const { alerts, acked } = applyAcks(buildAlerts(snapshot, {}, at).filter(a => a.kind === 'cron'), w.acks, at);
    const hits = jobHits({ crons, jobs: w.jobs, now: at });
    w.jobs = hits.jobs;
    return { row: crons[0], job: panel.jobs.list[0], alerts, acked, events: candidatesFromAlerts(alerts, {}), snapshot, failedRuns: [...w.jobs.values()][0]?.runs.length ?? 0 };
  };
  w.ack = (alert, at, until) => { const a = makeAck(alert, { by: 'jeff', ...(until ? { until } : {}) }, at); assert.equal(a.ok, true, a.error); w.acks = [a.value]; };
  return w;
}
const failedOnce = async w => w.see({ log: LAST }, LAST + MIN);

test('an acknowledged failure stays acknowledged while the next run goes, and a clean end ends it', async () => {
  const w = world();
  const first = await failedOnce(w);
  assert.equal(first.alerts.length, 1);
  w.ack(first.alerts[0], LAST + 2 * MIN);
  const during = await w.see({ state: 'running', runs: 5, log: START }, START + 26e3);
  assert.deepEqual([during.alerts, during.events], [[], []], 'nothing new is reported in the middle of the run');
  assert.deepEqual([during.acked.length, during.acked[0].since, during.acked[0].failedRun], [1, first.alerts[0].since, 4]);
  assert.equal(during.job.state, 'failed', 'the old failure still stands, as it did before the run');
  assert.equal(during.failedRuns, 1, 'and is counted once');
  const after = await w.see({ exit: 0, runs: 5, log: START + 50e3 }, START + 86e3);
  assert.deepEqual([after.alerts, after.acked, after.job.state, after.row.ok], [[], [], 'ok', true]);
});

test('without an acknowledgement the failure keeps its own time while the next run goes', async () => {
  const w = world();
  const since = (await failedOnce(w)).alerts[0].since;
  const during = await w.see({ state: 'running', runs: 5, log: START }, START + 26e3);
  assert.deepEqual([during.alerts.length, during.alerts[0].since, during.alerts[0].exit], [1, since, 1]);
  assert.equal(during.row.lastRunAt, START, 'when it last wrote its log is said as it is');
});

test('a run that fails is told at the first look after its end, whatever was acknowledged', async () => {
  const w = world();
  w.ack((await failedOnce(w)).alerts[0], LAST + 2 * MIN);
  await w.see({ state: 'running', runs: 5, log: START }, START + 26e3);
  const after = await w.see({ runs: 5, log: START + 50e3 }, START + 86e3);
  assert.deepEqual([after.alerts.length, after.events.length, after.failedRuns], [1, 1, 2]);
  assert.deepEqual([after.alerts[0].since, after.alerts[0].failedRun], [START + 50e3, 5]);
});

test('a run that failed between two looks is told though the next one is going already, once', async () => {
  const w = world();
  w.ack((await failedOnce(w)).alerts[0], LAST + 2 * MIN);
  const now = await w.see({ state: 'running', runs: 6, log: START }, START + 26e3);
  assert.deepEqual([now.alerts.length, now.alerts[0].failedRun, now.alerts[0].since], [1, 5, START]);
  // It keeps that time while the run goes on writing, so an acknowledgement of it holds.
  w.ack(now.alerts[0], START + 30e3);
  const later = await w.see({ state: 'running', runs: 6, log: START + 20 * MIN }, START + 20 * MIN);
  assert.deepEqual([later.alerts, later.acked.length], [[], 1]);
});

test('a server started in the middle of a run says no failure until the run has ended', async () => {
  const w = world();
  const during = await w.see({ state: 'running', runs: 5, log: START }, START + 26e3);
  assert.deepEqual([during.alerts, during.events, during.failedRuns], [[], [], 0]);
  assert.deepEqual([during.row.ok, during.row.state, during.row.last, during.job.state], [true, 'quiet', 'Running', 'quiet']);
  assert.match(during.job.reason, /running now; the run before it failed/);
  assert.equal(subjectReads(during.snapshot, 'launchd', keyHash(KEY), 3), 'bad', 'and nothing says that the failure is over');
  const after = await w.see({ runs: 5, log: START + 50e3 }, START + 86e3);
  assert.equal(after.alerts.length, 1);
  // The next run already going at the next look: one ended with a failure in between.
  const v = world();
  await v.see({ state: 'running', runs: 5, log: START }, START + 26e3);
  assert.equal((await v.see({ state: 'running', runs: 6, log: START + 60e3 }, START + 86e3)).alerts.length, 1);
});

test('a job that hangs hides a failure for two hours at most, acknowledged for longer or not known', async () => {
  const BOUND = 2 * HOUR;
  assert.equal(healthLib.STILL_RUNNING_MS, BOUND);
  const from = START + 26e3;
  for (const known of [true, false]) for (const runs of [5, null]) {
    const w = world(), entry = { state: 'running', runs, log: START };
    if (known) w.ack((await w.see({ log: LAST, runs: runs === null ? null : 4 }, LAST + MIN)).alerts[0], LAST + 2 * MIN, LAST + 13 * DAY);
    await w.see(entry, from);
    assert.deepEqual((await w.see(entry, from + BOUND - 1)).alerts, [], `quiet until then (${known}, ${runs})`);
    const long = await w.see(entry, from + BOUND);
    assert.deepEqual([long.alerts.length, long.alerts[0].since, long.job.state, long.acked], [1, from + BOUND, 'failed', []]);
    assert.match(long.alerts[0].text, /Still running after 2 h · the run before failed \(1\)/);
    assert.match(long.job.reason, /last exit code 1; still running after 2 h/);
    // Acknowledged as such, it stays so however often the job writes to its log.
    w.ack(long.alerts[0], from + BOUND);
    assert.deepEqual((await w.see({ ...entry, log: from + 5 * HOUR }, from + 5 * HOUR)).alerts, []);
  }
});

test('a job that runs every two minutes and hangs: two hours later it is told, over an acknowledgement for days', async () => {
  const w = world();
  w.ack((await failedOnce(w)).alerts[0], LAST + 90e3, LAST + 13 * DAY);
  const going = { state: 'running', runs: 5, log: LAST + 2 * MIN }, from = LAST + 2 * MIN + 10e3;
  assert.deepEqual((await w.see(going, from)).alerts, []);
  assert.deepEqual((await w.see(going, from + 2 * HOUR - MIN)).alerts, []);
  for (const h of [2, 3, 24, 200]) {
    const now = await w.see(going, from + h * HOUR);
    assert.deepEqual([now.alerts.length, now.acked.length, now.alerts[0]?.since], [1, 0, from + 2 * HOUR], `${h} h`);
  }
});

test('the event for a job that hangs says that it is still running, and not that it failed', async () => {
  const w = world();
  await failedOnce(w);
  const going = { state: 'running', runs: 5, log: START };
  const before = await w.see(going, START);
  assert.match(eventText('launchd', before.events), /^Job .* failed \(exit 1\) at /);
  const long = await w.see(going, START + 2 * HOUR);
  assert.equal(long.events.length, 1);
  assert.match(eventText('launchd', long.events), /^Job a launchd job is still running after 2 h, at \d\d:\d\d$/);
  const other = { subject: 'b', exit: 3, since: START };
  assert.match(eventText('launchd', [...long.events, other]), /^2 jobs failed or are still running: a launchd job \(still running after 2 h\) at \d\d:\d\d; b \(exit 3\) at \d\d:\d\d$/);
});

test('a job that hangs is no failed run until it ends as one', async () => {
  const w = world();
  assert.equal((await failedOnce(w)).failedRuns, 1);
  const going = { state: 'running', runs: 5, log: START };
  await w.see(going, START);
  assert.equal((await w.see(going, START + 2 * HOUR)).failedRuns, 1);
  assert.equal((await w.see(going, START + 5 * HOUR)).failedRuns, 1);
  assert.equal((await w.see({ runs: 5, log: START + 6 * HOUR }, START + 6 * HOUR)).failedRuns, 2);
});

test('read just as launchd starts the next run, or with no run number for a look: no new failure', async () => {
  const acked = async () => { const w = world(); w.ack((await failedOnce(w)).alerts[0], LAST + 2 * MIN, LAST + 13 * DAY); return w; };
  const quiet = (x, why) => assert.deepEqual([x.alerts, x.events, x.acked.length, x.failedRuns], [[], [], 1, 1], why);
  // launchd has counted run 5 and does not call it running yet.
  const w = await acked();
  const starting = await w.see({ state: 'xpcproxy', runs: 5, log: START }, START);
  quiet(starting, 'starting');
  assert.equal(starting.acked[0].failedRun, 4, 'and it is still that run');
  quiet(await w.see({ state: 'running', runs: 5, log: START + MIN }, START + MIN), 'then going');
  assert.equal((await w.see({ runs: 5, log: START + 2 * MIN }, START + 3 * MIN)).alerts.length, 1, 'its own failure is told');
  // The number is missing for a look, before the run or in it.
  for (const gap of [{ log: LAST }, { state: 'running', log: START }]) {
    const v = await acked();
    quiet(await v.see({ ...gap, runs: null }, START), 'no number');
    quiet(await v.see({ state: 'running', runs: 5, log: START + MIN }, START + MIN), 'then one');
    assert.equal((await v.see({ state: 'running', runs: 6, log: START + 9 * MIN }, START + 9 * MIN)).alerts.length, 1, 'another number is proof again');
  }
});

test('another state hides nothing for more than one look, and nothing at all when a run more has ended', async () => {
  const acked = async () => { const w = world(); w.ack((await failedOnce(w)).alerts[0], LAST + 2 * MIN, LAST + 13 * DAY); return w; };
  const w = await acked();
  assert.deepEqual((await w.see({ state: 'spawn scheduled', runs: 5, log: START }, START)).alerts, []);
  assert.equal((await w.see({ state: 'spawn scheduled', runs: 5, log: START }, START + MIN)).alerts.length, 1);
  const v = await acked();
  assert.equal((await v.see({ state: 'spawn scheduled', runs: 6, log: START }, START)).alerts.length, 1);
});

test('one unread look in the middle changes nothing; a failure for more than its exit code is never held', async () => {
  const w = world();
  w.ack((await failedOnce(w)).alerts[0], LAST + 2 * MIN);
  // launchctl failed: no state, no exit code, and job-status says why.
  await w.see({ state: null, exit: null, runs: null, log: START, late: 'launchctl print exited 3' }, START + 10e3);
  const during = await w.see({ state: 'running', runs: 5, log: START }, START + 26e3);
  assert.deepEqual([during.alerts, during.acked.length], [[], 1]);
  const v = world();
  assert.equal((await v.see({ state: 'running', runs: 5, log: LAST, late: 'log last written 300.0 h ago, more than the 200 h expected' }, START)).alerts.length, 1);
});

test('a job last seen clean: a failed run that ended between two looks is told though the next is going, with a count or without', async () => {
  for (const runs of [[4, 5, 7], [null, null, null]]) {
    const w = world();
    w.ack((await w.see({ log: LAST, runs: runs[0] }, LAST + MIN)).alerts[0], LAST + 2 * MIN, LAST + 13 * DAY);
    await w.see({ exit: 0, runs: runs[1], log: START }, START + MIN);
    const now = await w.see({ state: 'running', runs: runs[2], log: START + HOUR }, START + HOUR + 10e3);
    assert.deepEqual([now.alerts.length, now.alerts[0]?.since, now.acked], [1, START + HOUR, []]);
  }
});

test('a clean run in between forgets the failure: the next one is new', async () => {
  const w = world();
  w.ack((await failedOnce(w)).alerts[0], LAST + 2 * MIN, LAST + 13 * DAY);
  await w.see({ exit: 0, runs: 5, log: START }, START + MIN);
  await w.see({ state: 'running', exit: 0, runs: 6, log: START + HOUR }, START + HOUR);
  assert.equal((await w.see({ runs: 6, log: START + HOUR + MIN }, START + HOUR + 2 * MIN)).alerts.length, 1);
});
