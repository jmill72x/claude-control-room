// The times Remind me and Stepping out both offer (src/lib/orbit/day-times.js): one copy of them. What
// each makes of them is in orbit-reminders.test.js and orbit-stepping-out.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as day from '../src/lib/orbit/day-times.js';
import * as remind from '../src/lib/orbit/reminders.js';
import * as leave from '../src/lib/orbit/stepping-out.js';

const src = f => readFileSync(new URL(`../src/lib/orbit/${f}`, import.meta.url), 'utf8');
const MIN = 60e3;
const at = (h, m = 0, d = 14) => new Date(2026, 9, d, h, m).getTime(); // Wed, Oct 14

test('both offer the same evening and morning, by the same words, at every quarter of an hour', () => {
  for (let m = 0; m < 2 * 24 * 60; m += 15) {
    const now = at(0) + m * MIN;
    const a = remind.quickTimes(now).filter(t => t.label !== 'In 1 hour').map(t => [t.label, t.at]);
    const b = leave.outTimes(now).filter(t => t.key !== 'hour').map(t => [leave.timeLabel(t, now), t.at]);
    assert.deepEqual(a, b, day.dayTime(now));
  }
  for (const name of ['dayTime', 'boxValue', 'pickedAt']) assert.ok(remind[name] === day[name] && leave[name] === day[name], name);
});

test('there is one copy', () => {
  for (const f of ['reminders.js', 'stepping-out.js']) assert.doesNotMatch(src(f), /'(?:This|Tomorrow)(?: \w+)?'|MORNING|EVENING|passed'/, f);
});

test('the word of a day is the day\'s: this one, the next one, and none for any other', () => {
  const evening = { key: 'evening', at: at(19) };
  assert.deepEqual([at(0, 1), at(23, 59), at(23, 59, 13), at(0, 1, 15), at(12, 0, 12)].map(now => day.dayLabel(evening, now)), ['This evening', 'This evening', 'Tomorrow evening', 'Evening', 'Evening']);
  assert.equal(day.dayLabel({ key: 'morning', at: at(8, 0, 1) }, new Date(2026, 8, 30, 12).getTime()), 'Tomorrow morning', 'over the end of a month');
});

test('why a time can\'t be taken: a period where it stands as a line, none on a button', () => {
  const now = at(12);
  for (const t of [null, now, now + 40 * 86400e3]) assert.equal(remind.pickProblem(t, now), `${leave.pickProblem(t, now)}.`);
  assert.deepEqual([remind.pickProblem(now + MIN, now), leave.pickProblem(now + MIN, now)], [null, null]);
});
