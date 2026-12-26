// Two things that never share a name (NEXT §206): a new version of JarvisOS going in is an
// update, and "Restart Jarvis" is only for Jarvis himself. This file holds the server's words
// for the update to that; the page's are in web/test/orbit-update-words.test.js. Every commit
// and time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHY_WORDS, CLASS_WORDS, outcomeWords } from '../lib/heal.mjs';
import {
  RESTART, CLASS, ACTIONS, RESTART_PAGE, NOT_IN_PAGE, NOT_IN, restartPush, notRestartedPush, TIMED_WAITS, timedWaitsWords, heldPush, LEAD_DEAF, deafPush, dayStoppedPush
} from '../lib/heal-restart.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import { END_WHY } from '../lib/updates-yes.mjs';
import { DAY_END_WHY } from '../lib/updates-day.mjs';
import { RESTART_KINDS, HELD_WHYS, restartText } from '../lib/restart-text.mjs';
import { BACK_WORDS, UPDATE_TROUBLE_WORDS } from '../lib/tell-when.mjs';
import { OFF_WHY } from '../lib/drill-text.mjs';
import { DRILL_WORDS } from '../lib/drill.mjs';
import { HOLD_WORDS } from '../lib/release-text.mjs';
import { chatEventLine } from '../lib/chat-events.mjs';

const RESTARTS = /restart/i;
// "Restart Jarvis" as the name of the other button: an update that waits for it may say so.
const update = (words, what) => {
  assert.equal(typeof words, 'string', what);
  assert.doesNotMatch(words.replaceAll('Restart Jarvis ', ''), RESTARTS, `${what}: ${words}`);
};
const REF = 'a1b2c3d4e5f60718', T0 = new Date(2026, 11, 24, 11, 42).getTime(), MIN = 60e3;
const A = 'a'.repeat(40), B = 'b'.repeat(40);
// The reasons in WHY_WORDS that are of something else: a job that missed its run.
const NOT_OF_AN_UPDATE = ['unverified'];

test('what reaches his phone about an update says update, and says what still runs when it did not go in', () => {
  for (const n of [1, 3]) { update(restartPush(n), 'the push'); assert.match(restartPush(n), /^An update is ready for JarvisOS .* Tap Update now in Needs you /); }
  update(RESTART_PAGE, 'the page');
  update(NOT_IN_PAGE, 'the page of one that did not go in');
  assert.match(NOT_IN_PAGE, /did not go in: the version from before is still running/);
  assert.deepEqual([...NOT_IN], ['not-self', 'restart-failed', 'no-restart']);
  for (const why of Object.keys(WHY_WORDS).filter(k => !NOT_OF_AN_UPDATE.includes(k))) {
    update(notRestartedPush(why), why);
    assert.match(notRestartedPush(why), /^The JarvisOS update did not go in after your tap: .* The version from before is still running\. /, why);
  }
  assert.deepEqual([NTFY.restartCard, NTFY.restartPage, NTFY.restartNot], ['JarvisOS update ready', 'JarvisOS update needs a look', 'JarvisOS not updated']);
  for (const words of [BACK_WORDS, UPDATE_TROUBLE_WORDS]) { update(words, 'the bell'); assert.match(words, /update/); }
  // The two pushes of updates by day (12-25): one that has waited an hour, and the day's yes stopped.
  for (const k of HELD_WHYS) {
    assert.notEqual(timedWaitsWords(k), null, `${k}: what the lead is told of has words for the owner too`);
    update(heldPush(T0, timedWaitsWords(k)), k);
    assert.match(heldPush(T0, timedWaitsWords(k)), /^A JarvisOS update has waited since 11:42 AM to go in by itself: /, k);
  }
  assert.deepEqual([...LEAD_DEAF], ['no-channel', 'not-told']);
  for (const k of LEAD_DEAF) { assert.ok(HELD_WHYS.includes(k)); update(deafPush(T0, WHY_WORDS[k]), k); }
  let pushes = 0;
  for (const k of Object.keys(DAY_END_WHY)) { const p = dayStoppedPush(k); if (p === null) continue; pushes++; update(p, k); assert.match(p, /^Updates no longer go in by themselves by day: .* They wait for your tap, as before\. /, k); }
  assert.deepEqual([pushes, dayStoppedPush('owner'), dayStoppedPush('trouble')], [Object.keys(DAY_END_WHY).length - 2, null, null], 'his own tap needs none, and an update\'s trouble has its page');
  assert.deepEqual([NTFY.updateWaits, NTFY.updatesByDayOff], ['JarvisOS update waiting', 'JarvisOS updates by day off']);
});

test('the reasons and the ends the page shows are of an update, all of them', () => {
  for (const [k, words] of Object.entries(WHY_WORDS)) if (!NOT_OF_AN_UPDATE.includes(k)) update(words, k);
  // One that is not of an update still names what restarted.
  for (const k of NOT_OF_AN_UPDATE) assert.match(WHY_WORDS[k], /the JarvisOS server restarted/);
  for (const k of Object.keys(TIMED_WAITS)) update(timedWaitsWords(k), k);
  for (const [k, words] of Object.entries(END_WHY)) update(words, k);
  assert.equal(CLASS_WORDS[CLASS], 'update ready');
  assert.deepEqual(['healed', 'escalated', 'cleared'].map(o => outcomeWords(RESTART, o)), ['updated to the new version', 'the update needs a look', 'not updated']);
  for (const words of [OFF_WHY.restart, OFF_WHY.update, OFF_WHY.unread, DRILL_WORDS.restart, DRILL_WORDS.update, HOLD_WORDS.restart]) { update(words, 'what waits for it'); assert.match(words, /updat/i); }
});

test('what the lead reads of an update starts with "JarvisOS update" and never with his own restart', () => {
  const base = { ref: REF, tappedAt: T0, at: T0 + MIN, from: A, to: B };
  let lines = 0;
  let heldLines = 0;
  // `x`: by the night's yes or a tap, by the day's, and the line said once for a commit and cause.
  for (const kind of RESTART_KINDS) for (const why of [undefined, ...new Set([...Object.keys(WHY_WORDS), ...Object.keys(END_WHY), ...Object.keys(DAY_END_WHY)])]) for (const timed of [false, true]) for (const x of [{}, { day: true }, { once: true }, { day: true, once: true }]) {
    const text = restartText({ ...base, kind, why, timed, by: T0 + 10 * MIN, until: T0 + 600 * MIN, page: { state: 'current' }, ...x }, T0 + 2 * MIN);
    if (text === null) continue;
    lines++;
    if (kind === 'held') heldLines++;
    update(text, `${kind} ${why}`);
    assert.match(text, /^JarvisOS updates?: /);
  }
  assert.ok(lines > 160, String(lines));
  assert.equal(heldLines, HELD_WHYS.length * 4, 'every reason an update can wait for, by either yes; never for a tap');
  const tap = action => chatEventLine({ kind: 'heal-tap', card: CLASS, device: 'A phone', action, name: 'JarvisOS' });
  assert.equal(tap(RESTART), 'an update card was answered from A phone: Update now (JarvisOS)');
  update(tap('not-now'), 'the alert line');
});

test('only the words changed: the action, the class and the ledger\'s keys are the ones on file', () => {
  assert.deepEqual([RESTART, CLASS, [...ACTIONS]], ['restart-control-room', 'restart-due', ['restart-control-room']]);
  for (const k of ['no-restart', 'restart-failed', 'restarted', 'cap-restarts', 'not-self']) assert.ok(Object.hasOwn(WHY_WORDS, k), k);
});
