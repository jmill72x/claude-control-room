// One night for everything here (lib/night.mjs): the events' quiet hours, the heal cards' and the
// approval card's begin and end together. The page's half is in web/test/orbit-reminders.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNight, NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR } from '../lib/night.mjs';
import { isQuiet, QUIET_START_HOUR, QUIET_END_HOUR } from '../lib/events.mjs';
import { inQuietHours } from '../lib/heal-missed.mjs';
import { isCardNight } from '../lib/night-card.mjs';
import { goesQuiet } from '../lib/quiet-night.mjs';

test('11 PM to 7 AM, the same minute for every rule that asks', () => {
  assert.deepEqual([NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR, QUIET_START_HOUR, QUIET_END_HOUR], [23, 7, 23, 7]);
  for (let m = 0; m < 24 * 60; m++) {
    const at = new Date(2031, 5, 11, 0, m).getTime();
    const night = m >= 23 * 60 || m < 7 * 60;
    const all = [isNight(at), isQuiet(at), inQuietHours(at), isCardNight(at), goesQuiet('alert', { severity: 'info' }, at)];
    assert.deepEqual(all, all.map(() => night), new Date(at).toString());
  }
});

test('a time that can\'t be read is no night', () => {
  for (const at of [NaN, undefined, 'soon']) assert.deepEqual([isNight(at), isQuiet(at), inQuietHours(at), isCardNight(at)], [false, false, false, false]);
});
