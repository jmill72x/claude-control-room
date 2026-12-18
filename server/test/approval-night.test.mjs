// An approval card left all night (board e7427be1, the 2026-12-18 night): the reminder's
// words from an hour on (hours, and the time the card opened), and what quiet hours do to
// a reminder, by config's `approvalReminders.night` ('hold', the default; 'awake';
// 'always'). The night is replayed minute by minute with invented devices. Every name,
// id and time is invented; times are local, so the suite reads the same in any zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reminderBody, isReminderPush, waitedWords, clockOf, REMINDER_TAIL, REMINDER_TAIL_NO_CARD,
  createApprovalReminders, readReminderConfig, ownerSeen, nightThrough,
  NIGHT_POLICIES, NIGHT_WORDS, AWAKE_MS, REMIND_MAX
} from '../lib/approval-wait.mjs';
import { isQuiet } from '../lib/events.mjs';

const MIN = 60e3;
const at = (d, h, min = 0, s = 0) => new Date(2026, 11, d, h, min, s).getTime(); // December 2026, local
const OPEN = at(17, 23, 4, 56);   // the card opened
const ANSWER = at(18, 8, 6, 19);  // the owner's Allow
const LEAD = 'Inventlead';
const card = (extra = {}) => ({ key: 'needs-you:aaaa', who: LEAD, run: null, tool: 'Bash', since: OPEN, own: true, ...extra });

test('the numbers and the words for each setting', () => {
  assert.deepEqual(NIGHT_POLICIES, ['hold', 'awake', 'always']);
  assert.equal(AWAKE_MS, 30 * MIN);
  assert.deepEqual(Object.keys(NIGHT_WORDS), NIGHT_POLICIES);
  assert.equal(NIGHT_WORDS.hold, 'held to 07:00');
});

test('how long, in words: minutes under an hour, then hours and minutes', () => {
  const cases = [[0, '0 min'], [59, '59 min'], [60, '1 h'], [61, '1 h 1 min'], [120, '2 h'], [475, '7 h 55 min'], [9999, '166 h 39 min']];
  for (const [mins, words] of cases) assert.equal(waitedWords(mins), words, String(mins));
});

test('a time of day in local time, am and pm', () => {
  assert.equal(clockOf(at(17, 23, 4, 56)), '11:04 pm');
  assert.equal(clockOf(at(18, 0, 0)), '12:00 am');
  assert.equal(clockOf(at(18, 12, 30)), '12:30 pm');
  assert.equal(clockOf(at(18, 7, 5)), '7:05 am');
});

test('the push from an hour on: hours, and when the card opened; under an hour as before', () => {
  const w = card();
  assert.equal(reminderBody([w], OPEN + 59 * MIN + 59e3, { card: true }), `${LEAD} has waited 59 min on an approval card. ${REMINDER_TAIL}`);
  assert.equal(reminderBody([w], OPEN + 60 * MIN, { card: true }), `${LEAD} has waited 1 h on an approval card. Stopped since 11:04 pm. ${REMINDER_TAIL}`);
  assert.equal(reminderBody([w], at(18, 7, 0, 42)), `${LEAD} has waited 7 h 55 min on an approval card. Stopped since 11:04 pm. ${REMINDER_TAIL_NO_CARD}`);
  assert.equal(reminderBody([{ ...w, run: 'Inventrun' }, w, w], OPEN + 125 * MIN, { card: true }),
    `Inventrun has waited 2 h 5 min on an approval card. Stopped since 11:04 pm. 2 more cards are waiting too. ${REMINDER_TAIL}`);
  // The service worker tags an approval reminder by these words (web/public/sw.js).
  assert.ok(reminderBody([w], OPEN + 300 * MIN).includes(' on an approval card.'));
  assert.ok(!reminderBody([w], OPEN + 300 * MIN).includes('Bash'), 'still no tool');
  // At the cap of 9999 minutes the words still pass the shape.
  assert.match(reminderBody([w], OPEN + 20000 * MIN), /^Inventlead has waited 166 h 39 min on an approval card\. Stopped since 11:04 pm\. /);
});

test('the shape takes only the new forms; anything else is refused', () => {
  for (const good of [
    `${LEAD} has waited 10 min on an approval card. ${REMINDER_TAIL}`,
    `${LEAD} has waited 1 h on an approval card. Stopped since 11:04 pm. ${REMINDER_TAIL}`,
    `${LEAD} has waited 12 h 3 min on an approval card. Stopped since 9:05 am. 1 more card is waiting too. ${REMINDER_TAIL_NO_CARD}`
  ]) assert.equal(isReminderPush(good), true, good);
  for (const bad of [
    `${LEAD} has waited 475 min on an approval card. ${REMINDER_TAIL}`,
    `${LEAD} has waited 7 h 55 min on an approval card. Stopped since 13:04 pm. ${REMINDER_TAIL}`,
    `${LEAD} has waited 7 h 55 min on an approval card. Stopped since 11:04 PM. ${REMINDER_TAIL}`,
    `${LEAD} has waited 7 h 55 min on an approval card. Stopped since 11:60 pm. ${REMINDER_TAIL}`,
    `${LEAD} has waited 7 h 155 min on an approval card. ${REMINDER_TAIL}`,
    `${LEAD} has waited 7 h 55 min on an approval card. Stopped since 11:04 pm. Run this. ${REMINDER_TAIL}`,
    `${LEAD} has waited 10 min on an approval card. Stopped since 11:04 pm${REMINDER_TAIL}`
  ]) assert.equal(isReminderPush(bad), false, bad);
});

test('the setting: hold unless config says awake or always; anything else is said and holds', () => {
  assert.deepEqual(readReminderConfig({}), { night: 'hold', problems: [] });
  assert.deepEqual(readReminderConfig(null), { night: 'hold', problems: [] });
  assert.deepEqual(readReminderConfig({ approvalReminders: null }), { night: 'hold', problems: [] });
  assert.deepEqual(readReminderConfig({ approvalReminders: {} }), { night: 'hold', problems: [] });
  for (const n of NIGHT_POLICIES) assert.deepEqual(readReminderConfig({ approvalReminders: { night: n } }), { night: n, problems: [] });
  for (const bad of ['loud', 'ALWAYS', true, 1, null]) {
    const r = readReminderConfig({ approvalReminders: { night: bad } });
    assert.equal(r.night, 'hold', String(bad));
    assert.deepEqual(r.problems, ['approvalReminders.night must be hold, awake, always; reminders keep to quiet hours']);
  }
  for (const bad of ['awake', [], 3]) {
    const r = readReminderConfig({ approvalReminders: bad });
    assert.equal(r.night, 'hold');
    assert.deepEqual(r.problems, ['approvalReminders is not an object; reminders keep to quiet hours']);
  }
  const extra = readReminderConfig({ approvalReminders: { night: 'awake', after: 60 } });
  assert.equal(extra.night, 'awake', 'a stray key does not undo the setting');
  assert.deepEqual(extra.problems, ['approvalReminders.after is not a setting (only "night"); it is ignored']);
});

// The devices of the night: the phone's page was last used at 23:04, the tablet's at 21:00;
// the desktop's Chat tab stays open all night but takes no pushes; a revoked phone was
// seen at 03:00.
const DEVICES = [
  { id: 'phone', push: true, revokedAt: null, lastSeenAt: at(17, 23, 4, 13) },
  { id: 'tablet', push: true, revokedAt: null, lastSeenAt: at(17, 21, 0) },
  { id: 'desk', push: false, revokedAt: null, lastSeenAt: at(18, 3, 0) },
  { id: 'old', push: true, revokedAt: at(1, 9, 0), lastSeenAt: at(18, 3, 0) }
];
const STREAMS = { phone: at(17, 23, 4, 30), desk: 'open', old: 'open' };

test('when the owner was last seen: only devices that take pushes and are not revoked; an open Chat tab is now', () => {
  const seen = ownerSeen({ devices: () => DEVICES, lastStream: id => STREAMS[id] ?? null });
  assert.equal(seen(at(18, 1, 0)), at(17, 23, 4, 30), 'the phone\'s stream closed after its last request; the desk and the revoked phone do not count');
  assert.equal(ownerSeen({ devices: () => [DEVICES[2]], lastStream: () => 'open' })(at(18, 1, 0)), null, 'a page that takes no pushes says nothing');
  assert.equal(ownerSeen({ devices: () => [DEVICES[0]], lastStream: () => 'open' })(at(18, 1, 0)), at(18, 1, 0), 'an open Chat tab on a push device: seen now');
  assert.equal(ownerSeen({ devices: () => [{ ...DEVICES[0], lastSeenAt: at(18, 5, 0) }], lastStream: () => null })(at(18, 1, 0)), at(18, 1, 0), 'a time ahead of the clock reads as now');
  assert.equal(ownerSeen({ devices: () => { throw new Error('boom'); } })(at(18, 1, 0)), null);
  assert.equal(ownerSeen({ devices: () => [DEVICES[0]], lastStream: () => { throw new Error('boom'); } })(at(18, 1, 0)), DEVICES[0].lastSeenAt, 'a stream that throws: the request time still counts');
  assert.equal(ownerSeen({ devices: () => 'x' })(at(18, 1, 0)), null);
  assert.equal(ownerSeen()(at(18, 1, 0)), null);
});

test('why a reminder goes in quiet hours: always; awake while seen under 30 min ago; else it waits', () => {
  const now = at(18, 1, 0);
  assert.equal(nightThrough('hold', () => now, now), null);
  assert.equal(nightThrough('always', () => null, now), 'night: always');
  assert.equal(nightThrough('awake', () => now - 29 * MIN, now), 'night: awake, JarvisOS seen 29 min ago');
  assert.equal(nightThrough('awake', () => now - AWAKE_MS, now), null, '30 min is too long');
  assert.equal(nightThrough('awake', () => null, now), null);
  assert.equal(nightThrough('awake', () => { throw new Error('boom'); }, now), null);
  assert.equal(nightThrough('loud', () => now, now), null, 'an unknown setting holds');
});

// The night, minute by minute from the card's opening to the owner's Allow, with real
// quiet hours and the devices above. Answers the pushes and the log.
async function night(setting) {
  const pushes = [];
  const logs = [];
  const rem = createApprovalReminders({
    push: async body => { pushes.push(body); return { tried: 2, reached: 2 }; },
    log: l => logs.push(l), quiet: t => isQuiet(t), hasCard: () => true,
    ...(setting === undefined ? {} : { night: setting }),
    seenAt: ownerSeen({ devices: () => DEVICES, lastStream: id => STREAMS[id] ?? null })
  });
  for (let t = OPEN; t <= ANSWER; t += MIN) await rem.step([card()], t);
  return { pushes, logs, sent: logs.filter(l => l.includes('a reminder went')) };
}

test('the 12-18 night as built (hold, the default): nothing from 23:04 to 07:00, then three, the first saying since when', async () => {
  for (const setting of [undefined, 'hold']) {
    const n = await night(setting);
    assert.equal(n.pushes.length, 3, String(setting));
    assert.equal(n.pushes[0], `${LEAD} has waited 7 h 56 min on an approval card. Stopped since 11:04 pm. ${REMINDER_TAIL}`);
    assert.match(n.pushes[2], /^Inventlead has waited 8 h 56 min /);
    assert.deepEqual(n.logs.filter(l => l.includes('quiet hours')), [`approval-wait: a reminder for ${LEAD}'s approval card (Bash), open 10 min waits for the end of quiet hours`]);
  }
});

test('the night with awake: the 23:14 reminder goes (the phone was used 10 min before), the 23:44 one waits for 07:00', async () => {
  const n = await night('awake');
  assert.equal(n.pushes.length, 4);
  assert.equal(n.pushes[0], `${LEAD} has waited 10 min on an approval card. ${REMINDER_TAIL}`);
  assert.equal(n.sent[0], `approval-wait: a reminder went to 2 of 2 devices for ${LEAD}'s approval card (Bash), open 10 min (reminder 1 of 6), in quiet hours (night: awake, JarvisOS seen 10 min ago)`);
  assert.match(n.pushes[1], /^Inventlead has waited 7 h 56 min on an approval card\. Stopped since 11:04 pm\. /);
  assert.ok(!n.sent[1].includes('quiet hours'), 'the morning one is an ordinary reminder');
  assert.deepEqual(n.logs.filter(l => l.includes('waits for the end of quiet hours')), [`approval-wait: a reminder for ${LEAD}'s approval card (Bash), open 40 min waits for the end of quiet hours`]);
});

test('the night with always: five through the night, and the sixth kept for 07:00 with since when', async () => {
  const n = await night('always');
  assert.equal(n.pushes.length, REMIND_MAX);
  assert.deepEqual(n.pushes.slice(0, 5).map(b => /waited (.+?) on/.exec(b)[1]), ['10 min', '40 min', '1 h 10 min', '1 h 40 min', '2 h 10 min']);
  assert.ok(n.sent.slice(0, 5).every(l => l.endsWith(', in quiet hours (night: always)')));
  assert.equal(n.pushes[5], `${LEAD} has waited 7 h 56 min on an approval card. Stopped since 11:04 pm. ${REMINDER_TAIL}`);
  assert.match(n.sent[5], /\(reminder 6 of 6, the last\)$/);
  assert.deepEqual(n.logs.filter(l => l.includes('waits for the end of quiet hours')), [`approval-wait: a reminder for ${LEAD}'s approval card (Bash), open 160 min waits for the end of quiet hours`]);
});

test('awake or always changes nothing by day, and a card answered at night gets nothing more', async () => {
  for (const setting of NIGHT_POLICIES) {
    const pushes = [];
    const rem = createApprovalReminders({ push: async b => { pushes.push(b); return { tried: 1, reached: 1 }; }, log: () => {}, quiet: t => isQuiet(t), hasCard: () => true, night: setting, seenAt: () => null });
    const start = at(18, 13, 0);
    for (let t = start; t <= start + 45 * MIN; t += MIN) await rem.step([card({ since: start })], t);
    assert.deepEqual(pushes.map(b => /waited (.+?) on/.exec(b)[1]), ['10 min', '40 min'], setting);
  }
  const pushes = [];
  const rem = createApprovalReminders({ push: async b => { pushes.push(b); return { tried: 1, reached: 1 }; }, log: () => {}, quiet: t => isQuiet(t), night: 'always' });
  for (let t = OPEN; t <= ANSWER; t += MIN) await rem.step(t < at(18, 0, 0) ? [card()] : [], t);
  assert.equal(pushes.length, 2, 'two before midnight, none after the answer');
});
