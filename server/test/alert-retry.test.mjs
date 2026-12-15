// When a day-limited alert may be tried again (lib/alert-retry.mjs; Ultron's 12-15 low 3
// on §105). The three alerts that use it have their own tests of the cap
// (tunnel-alert, ingest-refusal-alert, card-watch); these pin the schedule itself.
// Fails on 5c7ab1b (no such module).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const MIN = 60e3, DAY = 24 * 60 * MIN;
const load = () => import('../lib/alert-retry.mjs');

test('a key never tried may be tried; a claimed one waits the day; one that went waits the day', async () => {
  const { createAlertSchedule, ALERT_RETRIES_PER_DAY } = await load();
  assert.equal(ALERT_RETRIES_PER_DAY, 4);
  const s = createAlertSchedule({ everyMs: DAY, retryMs: 15 * MIN });
  assert.equal(s.wait('a', 0), null);
  s.claim('a', 0);
  assert.equal(s.wait('a', 1), 'held', 'in flight, and once it went: as if it had gone');
  assert.equal(s.wait('a', DAY - 1), 'held');
  assert.equal(s.wait('a', DAY), null);
  assert.equal(s.wait('b', 1), null, 'keys are apart');
});

test('a failed send waits retryMs and answers retry; after the first try and four retries, a day; a send that works starts over', async () => {
  const { createAlertSchedule } = await load();
  const s = createAlertSchedule({ everyMs: DAY, retryMs: 15 * MIN });
  const fail = t => { assert.equal(s.wait('k', t), null, String(t)); s.claim('k', t); s.failed('k', t); };
  for (let i = 0; i < 5; i++) {
    fail(i * 15 * MIN);
    assert.equal(s.wait('k', i * 15 * MIN + 15 * MIN - 1), 'retry');
  }
  // The fifth failure (at 60 min) puts the next try a day after it.
  assert.equal(s.wait('k', 75 * MIN), 'retry');
  assert.equal(s.wait('k', 60 * MIN + DAY - 1), 'retry');
  assert.equal(s.wait('k', 60 * MIN + DAY), null);
  // A day since the series began: a new series, with its four retries.
  fail(60 * MIN + DAY);
  assert.equal(s.wait('k', 75 * MIN + DAY), null, 'a retry again, 15 minutes on');
  // A send that works holds the day, so the next failure is a day on and starts a new series.
  s.claim('k', 75 * MIN + DAY);
  const t1 = 75 * MIN + 2 * DAY;
  for (let i = 0; i < 5; i++) fail(t1 + i * 15 * MIN);
  assert.equal(s.wait('k', t1 + 75 * MIN), 'retry', 'four retries after the new first failure, then the day');
  assert.equal(s.wait('k', t1 + 60 * MIN + DAY), null);
});

test('a series ends a day after it began, to the millisecond: a try then starts a new one with its four retries', async () => {
  const { createAlertSchedule } = await load();
  const s = createAlertSchedule({ everyMs: DAY, retryMs: 15 * MIN });
  for (let i = 0; i < 4; i++) { s.claim('k', i * 15 * MIN); s.failed('k', i * 15 * MIN); }
  // Nothing asks again until exactly a day after the first failure: a new series.
  s.claim('k', DAY); s.failed('k', DAY);
  assert.equal(s.wait('k', DAY + 15 * MIN), null, 'a retry 15 minutes on, not a day');
  // One millisecond short of the day, it is the same series: its fifth failure, then the day.
  const u = createAlertSchedule({ everyMs: DAY, retryMs: 15 * MIN });
  for (let i = 0; i < 4; i++) { u.claim('k', i * 15 * MIN); u.failed('k', i * 15 * MIN); }
  u.claim('k', DAY - 1); u.failed('k', DAY - 1);
  assert.equal(u.wait('k', DAY - 1 + 15 * MIN), 'retry');
  assert.equal(u.wait('k', 2 * DAY - 1), null);
});

test('a claim after a failure answers held while in flight, so a second caller waits as if it had gone', async () => {
  const { createAlertSchedule } = await load();
  const s = createAlertSchedule({ everyMs: DAY, retryMs: 15 * MIN, retries: 1 });
  s.claim('k', 0); s.failed('k', 0);
  s.claim('k', 15 * MIN);
  assert.equal(s.wait('k', 15 * MIN + 1), 'held');
  s.failed('k', 15 * MIN);
  assert.equal(s.wait('k', 30 * MIN), 'retry', 'retries: 1 used up: a day on');
  assert.equal(s.wait('k', 15 * MIN + DAY), null);
});

// Ultron's 12-15 low 5 on §108 (board 96a87bdb): the tunnel alert's wake-up needs a key's
// own next time, or it polls every 15 minutes while the key waits a day. Fails on 19f20ce.
test('96a87bdb low 5: nextAt is when a key may be tried next, or null for one never held', async () => {
  const { createAlertSchedule } = await load();
  const s = createAlertSchedule({ everyMs: DAY, retryMs: 15 * MIN });
  assert.equal(s.nextAt('k', 0), null);
  s.claim('k', 10);
  assert.equal(s.nextAt('k', 11), 10 + DAY);
  s.failed('k', 20);
  assert.equal(s.nextAt('k', 21), 20 + 15 * MIN);
  for (const t of [30, 40, 50, 60]) s.failed('k', t);
  assert.equal(s.nextAt('k', 61), 60 + DAY, 'retries used up: the day');
  assert.equal(s.nextAt('k', 60 + 2 * DAY), 60 + DAY, 'a time gone by is answered as it is');
  assert.equal(s.nextAt('other', 61), null);
});

// Ultron's 12-15 low 4 on §108: after the clock steps back, a key kept a wait that now
// ends further ahead than it was ever set for (a day held for three after a two-day step).
// A wait is cut to what it was set for, from when the step is seen, and a series that
// "began" in the future starts again. Fails on 19f20ce.
test('96a87bdb low 4: a clock stepped back cuts a key\'s wait to what it was set for, and starts its series again', async () => {
  const { createAlertSchedule } = await load();
  const s = createAlertSchedule({ everyMs: DAY, retryMs: 15 * MIN });
  s.claim('day', 0);
  assert.equal(s.wait('day', -2 * DAY), 'held');
  assert.equal(s.nextAt('day', -2 * DAY), -DAY, 'a day from when the step was seen');
  assert.equal(s.wait('day', -DAY - 1), 'held');
  assert.equal(s.wait('day', -DAY), null);
  s.claim('r', 0); s.failed('r', 0);
  assert.equal(s.wait('r', -2 * DAY), 'retry');
  assert.equal(s.nextAt('r', -2 * DAY), -2 * DAY + 15 * MIN, 'a retry on, not two days and a retry');
  assert.equal(s.wait('r', -2 * DAY + 15 * MIN), null);
  // A wait that ends no further ahead than it was set for is left alone.
  s.claim('ok', 0);
  assert.equal(s.nextAt('ok', 5), DAY);
  assert.equal(s.nextAt('ok', 0), DAY);
  assert.equal(s.nextAt('ok', -1), DAY - 1, 'a step of a millisecond is cut by a millisecond');
  // Retries used up at 0-60 min; then the clock steps back a day: a failure then is a new series.
  const u = createAlertSchedule({ everyMs: DAY, retryMs: 15 * MIN });
  for (let i = 0; i < 5; i++) { u.claim('k', i * 15 * MIN); u.failed('k', i * 15 * MIN); }
  u.claim('k', -DAY); u.failed('k', -DAY);
  assert.equal(u.wait('k', -DAY + 15 * MIN), null, 'four retries again, not the day');
});
