// "Release from the phone" on the page (src/lib/orbit/release.js; NEXT §198): the card, the line
// while one runs, how it ended, and the two taps. Every id and title is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BUTTONS, CODE_WORDS, FACE_MS, HOLD_WORDS, POLL_MS, TAP_WORDS, holdWords, idleTap, paceOf, releaseLine, releaseView, reviewWords, tapNow } from '../src/lib/orbit/release.js';
import { CODES, HOLD_WORDS as SERVER_HOLDS, OUTCOMES } from '../../server/lib/release-text.mjs';
import { STEPS } from '../../server/lib/release-card.mjs';

const BOUND = 'a'.repeat(64);
const card = (over = {}) => ({ bound: BOUND, commit: 'aaaaaaa', changes: 2, titles: ['Second invented change', 'First invented change'], counts: '0C/0H/1M/2L', finishing: false, chatChanges: false, instructionsChange: false, restartNeeded: false, testsSeconds: 1800, lastPinHours: 9, at: 1, button: 'start', ...over });
const s = (over = {}) => ({ on: true, run: null, ended: null, card: card(), holds: [], checking: false, approver: true, passkey: true, ...over });
const run = (over = {}) => ({ commit: 'aaaaaaa', step: 'tests', minutes: 12, of: 30, by: 'Kitchen iPhone', finishing: false, early: false, stuck: false, ...over });
const ended = (over = {}) => ({ commit: 'aaaaaaa', outcome: 'ready', cut: false, code: '', step: 'end', at: 5, restartNeeded: true, ...over });
const words = v => JSON.stringify(v);
const src = p => readFile(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('off, not read yet, or nothing to say: nothing is drawn, on any tab', () => {
  for (const v of [null, undefined, 'x', {}, s({ on: false }), s({ card: null }), s({ card: null, checking: true })]) {
    assert.equal(releaseView(v), null, words(v));
    assert.equal(releaseLine(v), null);
  }
});

test('the card says what is in the release, the review, how long, and what it takes away', () => {
  const v = releaseView(s());
  assert.deepEqual([v.kind, v.card.title, v.card.titles, v.card.more], ['card', 'Release ready: 2 changes.', ['Second invented change', 'First invented change'], null]);
  assert.equal(v.card.line, 'Review: GO, 0 critical, 0 high, 1 medium, 2 low. About 30 minutes. Nothing restarts.');
  assert.deepEqual(v.card.notes, ['The last release went in 9 hours ago. This one ends the way back to the one before it.']);
  assert.deepEqual([v.card.button.label, v.card.can, v.card.holds], ['Start it', true, []]);
  const all = releaseView(s({ card: card({ changes: 15, chatChanges: true, instructionsChange: true, testsSeconds: null, lastPinHours: null }) })).card;
  assert.deepEqual([all.title, all.more, all.notes], ['Release ready: 15 changes.', 'and 13 more', ["Also updates the chat's code.", "Also updates the agents' instructions.", 'This one ends the way back to the one before it.']]);
  assert.match(all.line, /not known yet/);
  assert.equal(releaseView(s({ card: card({ changes: 1, titles: ['x'], lastPinHours: 72 }) })).card.title, 'Release ready: 1 change.');
  assert.match(releaseView(s({ card: card({ lastPinHours: 72 }) })).card.notes[0], /3 days ago/);
  assert.equal(reviewWords('nonsense'), 'Review: GO.');
  // Finishing one: no tests again, and nothing is said of a way back that is gone already.
  const f = releaseView(s({ card: card({ button: 'finish', finishing: true }) })).card;
  assert.deepEqual([f.title, f.button.label, f.notes], ['The release: 2 changes.', 'Finish it', []]);
  assert.match(f.line, /passed already/);
  const more = { chatChanges: true, instructionsChange: true, finishing: true };
  assert.equal(releaseView(s({ card: card({ button: 'finish', ...more }) })).card.notes.length, 2);
  assert.deepEqual(releaseView(s({ card: card({ button: 'retest', ...more }) })).card.notes, [], 'a test start updates nothing');
});

test('what it waits for is said in words, and nothing can be tapped then', () => {
  assert.deepEqual(HOLD_WORDS, SERVER_HOLDS);
  assert.deepEqual([holdWords({ key: 'runs', n: 1 }), holdWords({ key: 'runs', n: 2 }), holdWords({ key: 'runs' })], ['1 agent run is going. It can start when it ends.', '2 agent runs are going. It can start when they end.', HOLD_WORDS.runs]);
  for (const h of [{ key: 'something-new' }, { key: 'toString' }, null]) assert.equal(holdWords(h), HOLD_WORDS.other);
  const v = releaseView(s({ holds: [{ key: 'runs', n: 2 }, { key: 'load' }] })).card;
  assert.deepEqual([v.can, v.holds.length], [false, 2]);
  assert.deepEqual([releaseView(s({ approver: false })).card.can, releaseView(s({ passkey: false })).card.can, releaseView(s({ approver: undefined })).card.can], [false, false, false]);
  assert.match(releaseView(s({ approver: false })).card.cannot, /may approve/);
  assert.match(releaseView(s({ passkey: false })).card.cannot, /Face ID/);
  assert.deepEqual(Object.keys(BUTTONS), ['start', 'again', 'finish', 'retest']);
  const odd = releaseView(s({ card: card({ button: 'toString' }) })).card;
  assert.deepEqual([odd.button, odd.can], [null, false]);
});

test('an old answer is said to be one, and has no button', () => {
  const v = releaseView(s(), { fresh: false, readAt: 7, clock: t => `t${t}` });
  assert.deepEqual([v.card.can, v.old], [false, "JarvisOS can't be reached. This is from t7."]);
  assert.equal(releaseView(s({ run: run(), card: null }), { fresh: false, readAt: null }).old, "JarvisOS can't be reached. This is from before.");
  assert.equal(releaseLine(s({ run: run() }), { fresh: false }).old, true);
});

test('while it runs: the step in words with its minutes, what waits, and no card', () => {
  const v = releaseView(s({ run: run(), card: card(), ended: ended() }));
  assert.deepEqual([v.kind, v.card, v.ended, v.run.step], ['run', null, null, 'running its tests, 12 of about 30 min']);
  assert.deepEqual(releaseLine(s({ run: run() })), { text: 'running its tests, 12 of about 30 min', warn: false, old: false });
  for (const step of STEPS) assert.doesNotMatch(releaseLine(s({ run: run({ step }) })).text, /does not know/, step);
  assert.match(releaseLine(s({ run: run({ step: 'constructor' }) })).text, /does not know/);
  assert.equal(releaseLine(s({ run: run({ step: 'chat', minutes: 0 }) })).text, "updating the chat's code");
  assert.equal(releaseLine(s({ run: run({ of: null }) })).text, 'running its tests, 12 min');
  // Switched off in the middle, it is still shown.
  assert.equal(releaseView(s({ on: false, run: run() })).kind, 'run');
  assert.deepEqual([releaseLine(s({ run: run({ stuck: true }) })).warn, releaseLine(s({ run: run({ early: true }) })).warn], [true, true]);
  assert.match(releaseView(s({ run: run({ early: true }) })).run.notes[0], /may still be at work/);
  assert.match(releaseView(s({ run: run({ stuck: true }) })).run.notes[0], /not stopped/);
});

test('each ending in its own words: "in place" only for the three that are, "nothing moved" only for the two where it did not', () => {
  const of = over => releaseView(s({ card: null, ended: ended(over) })).ended;
  for (const outcome of OUTCOMES) {
    for (const cut of [false, true]) {
      const e = of({ outcome, cut });
      assert.ok(e.title.length > 10 && !/undefined|null/.test(`${e.title} ${e.line ?? ''} ${e.why ?? ''} ${e.restartNote ?? ''}`), outcome);
      if (/^In place/.test(e.title)) assert.ok(!cut && ['ready', 'untested', 'failed'].includes(outcome), `${outcome} ${cut}`);
      if (/Nothing (moved|was changed)/.test(e.title)) assert.ok(outcome === 'before' || (!cut && outcome === 'unstarted'), `${outcome} ${cut}`);
      assert.equal(/Don't restart/.test(e.title), ['failed', 'after', 'mini', 'unsure'].includes(outcome) || (cut && !['before'].includes(outcome)), `${outcome} ${cut}`);
      assert.equal(e.restart, outcome === 'ready' && !cut, 'Restart Jarvis is offered after the one ending that says it comes up');
    }
  }
  for (const outcome of ['fine', 'toString', undefined]) assert.match(of({ outcome }).title, /can't tell/);
  assert.deepEqual([of({ restartNeeded: true }).restart, of({ restartNeeded: false }).restart, of({ restartNeeded: null }).restart], [true, false, true]);
  assert.equal(of({ restartNeeded: false }).restartNote, 'No restart needed.');
  assert.match(of({ restartNeeded: null }).restartNote, /can't tell/);
  assert.equal(of({ outcome: 'before', step: 'tests', code: 'tests' }).title, 'Stopped at the tests. Nothing moved.');
  assert.equal(of({ outcome: 'before', step: 'checks', code: 'not-quiet' }).title, 'Stopped at the checks. Nothing moved.');
  // A code has its own words, or none: never the script's own.
  assert.deepEqual(Object.keys(CODE_WORDS).sort(), [...CODES].sort());
  assert.equal(of({ outcome: 'before', code: 'left-running' }).why, CODE_WORDS['left-running']);
  for (const code of ['brand-new', 'constructor', '']) assert.equal(of({ outcome: 'before', code }).why, null);
  // A release from before that still holds Restart Jarvis is said beside it, by itself too, and alone keeps the card there.
  for (const outcome of ['failed', 'after', 'mini', 'brand-new', 'constructor']) {
    const both = releaseView(s({ card: null, ended: ended({ outcome: 'before', step: 'tests', code: 'tests' }), still: { commit: 'bbbbbbb', outcome } }));
    assert.equal(both.ended.title, 'Stopped at the tests. Nothing moved.');
    assert.match(both.still, /^Release bbbbbbb .*\. Don't restart Jarvis\.$/);
    assert.equal(/still not right/.test(both.still), !['failed', 'after', 'mini'].includes(outcome), outcome);
  }
  const alone = s({ card: null, ended: null, still: { commit: 'bbbbbbb', outcome: 'failed' } });
  assert.equal(releaseView(alone).still, "Release bbbbbbb is still in place, and its test start failed. Don't restart Jarvis.");
  assert.equal(paceOf(alone, false), POLL_MS.open);
  for (const still of [null, undefined, 'x']) assert.equal(releaseView(s({ still })).still, null);
  assert.equal(of({ outcome: 'mini', code: 'verdict' }).why, 'The review does not allow this release.');
  // The card that goes on from there stands under it.
  const v = releaseView(s({ ended: ended({ outcome: 'failed', code: 'dry-failed' }), card: card({ button: 'retest', finishing: true }) }));
  assert.deepEqual([v.ended.tone, v.card.button.label], ['bad', 'Try the test start again']);
});

test('the prepared tap is for one card and a short time, and asks nothing once either is over', () => {
  const face = { step: 'face', bound: BOUND, key: {}, at: 1000, error: null };
  assert.equal(tapNow(face, BOUND, 1000 + FACE_MS - 1), face);
  assert.deepEqual(tapNow(face, BOUND, 1000 + FACE_MS), { ...idleTap, error: TAP_WORDS.late });
  for (const other of ['b'.repeat(64), null]) assert.deepEqual(tapNow(face, other, 1001), { ...idleTap, error: TAP_WORDS.gone });
  for (const step of ['idle', 'asking', 'starting']) { const t = { ...face, step }; assert.equal(tapNow(t, null, 9e9), t, step); }
  assert.ok(FACE_MS < 2 * 60e3, 'before the server\'s two minutes');
});

test('the page asks often only while there is something to follow', () => {
  assert.equal(paceOf(null, false), POLL_MS.off);
  assert.equal(paceOf(s({ on: false, card: null }), false), POLL_MS.off);
  assert.equal(paceOf(s({ card: null }), false), POLL_MS.off);
  assert.equal(paceOf(s(), false), POLL_MS.open);
  assert.deepEqual([paceOf(s(), true), paceOf(s({ run: run() }), false)], [POLL_MS.busy, POLL_MS.busy]);
});

test('Face ID opens at the second tap with nothing waited for before it, and a start names the card on the screen', async () => {
  const use = await src('orbit/useRelease.js');
  const start = use.slice(use.indexOf('export async function startNow'), use.indexOf('export const leaveTap'));
  assert.ok(start.indexOf('await') === start.indexOf('await faceFor(tap.key)'), 'the first thing waited for is Face ID itself');
  assert.match(start, /tap\.step !== 'face' \|\| tap\.bound !== bound/);
  assert.match(start, /startRelease\(bound, cred\)/);
  const jsx = await src('orbit/Release.jsx');
  assert.equal(jsx.match(/place\.free\(\)/g).length, 2, 'both taps ask whether the button moved');
  assert.match(jsx, /<Buttons key=\{card\.bound\}/, 'another card is another button');
  const waiting = await src('orbit/Waiting.jsx');
  assert.match(waiting, /\{!covered && \(whole \|\| desk\.rest\) && <ReleaseCard \/>\}/, 'in Needs you, and with the desks where the refused cards are');
  assert.match(waiting, /&& !releaseShown && \(/, 'never "nothing needs you" beside a release');
  const app = await src('orbit/OrbitApp.jsx');
  assert.equal(app.match(/useReleaseWatch\(\)/g).length, 1);
  assert.match(app, /<ReleaseLine \/>/);
});
