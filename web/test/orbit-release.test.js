// "Release from the phone" on the page (src/lib/orbit/release.js; NEXT §198): the card, the line
// while one runs, how it ended, and the two taps. Every id and title is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { codeView } from '../src/lib/orbit/copy.js';
import { BUTTONS, CHECKING, CODE_WORDS, FACE_MS, HOLD_WORDS, LOOK, POLL_MS, TAP_WORDS, holdWords, idleTap, paceOf, releaseChecking, releaseLine, releaseView, reviewWords, tapNow } from '../src/lib/orbit/release.js';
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
  for (const v of [null, undefined, 'x', {}, s({ on: false }), s({ card: null })]) {
    assert.equal(releaseView(v), null, words(v));
    assert.equal(releaseLine(v), null);
  }
});

test('while the server looks: one line, only by an answer that is not old, and never beside a card or a run', () => {
  const v = releaseView(s({ card: null, checking: true }));
  assert.deepEqual([v.kind, v.checking, v.card, v.run, v.ended, v.still, v.old], ['card', 'Checking the release', null, null, null, null, null]);
  assert.equal(v.checking, CHECKING);
  assert.equal(releaseView(s({ card: null, checking: true }), { fresh: false }), null, 'an old answer does not say what goes on now');
  assert.equal(releaseView(s({ checking: true })).checking, null, 'a card that is there is not hidden or doubted');
  assert.equal(releaseView(s({ card: null, checking: true, run: run() })).checking, null);
  const both = releaseView(s({ card: null, checking: true, ended: ended() }));
  assert.deepEqual([both.checking, both.ended.title], [CHECKING, 'In place, and its test start passed.'], 'under what the last one left');
  assert.deepEqual([null, s({ on: false, card: null, checking: true }), s({ card: null })].map(x => releaseChecking(x, true)), [false, false, false]);
  assert.equal(releaseView(s({ card: null, checking: true, cut: true })), null, 'nothing is said while only a cut-off release is worked out');
  assert.equal(paceOf(s({ card: null, checking: true, cut: true }), true), POLL_MS.busy);
  assert.equal(paceOf(s({ card: null, checking: true }), true), POLL_MS.busy, 'and the page asks every few seconds until then');
});

test('the switch asks at once, and again after a request that was on its way already', async t => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const waiting = [];
  globalThis.fetch = url => new Promise(ok => { waiting.push(body => ok({ ok: true, json: async () => body })); assert.equal(url, '/api/release'); });
  const { askReleaseAgain, loadRelease } = await import('../src/orbit/useRelease.js');
  const turn = () => new Promise(ok => setTimeout(ok, 0));
  // Idle: asked at once.
  const first = askReleaseAgain();
  await turn();
  assert.equal(waiting.length, 1);
  waiting[0](s({ card: null, checking: true }));
  await first;
  // One from before the change is under way: its answer doesn't count as the new one.
  loadRelease();
  const again = askReleaseAgain();
  await turn();
  assert.equal(waiting.length, 2);
  waiting[1](s({ on: false, card: null }));
  await turn(); await turn();
  assert.equal(waiting.length, 3, 'and another one follows');
  waiting[2](s());
  await again;
  const sw = await src('orbit/Switches.jsx');
  assert.match(sw, /finally \{[^}]*if \(row\.id === 'release'\) askReleaseAgain\(\);\s*\}/);
  assert.match(sw, /row\.id === 'release' && row\.value === 'on' && <ReleaseChecking /);
});

test('the card says what is in the release, the review, how long, and what it takes away', () => {
  const v = releaseView(s());
  assert.deepEqual([v.kind, v.card.title, v.card.titles, v.card.more], ['card', 'Release ready: 2 changes.', ['Second invented change', 'First invented change'], null]);
  assert.equal(v.card.line, "Review: GO, 0 critical, 0 high, 1 medium, 2 low. The last release's tests took 30 minutes; these may take longer. If they are not done after 60 minutes, it stops by itself and nothing moves. Nothing restarts.");
  assert.deepEqual(v.card.notes, ['The last release went in 9 hours ago. This one ends the way back to the one before it.']);
  assert.deepEqual([v.card.button.label, v.card.can, v.card.holds], ['Start it', true, []]);
  const all = releaseView(s({ card: card({ changes: 15, chatChanges: true, instructionsChange: true, testsSeconds: null, lastPinHours: null }) })).card;
  assert.deepEqual([all.title, all.more, all.notes], ['Release ready: 15 changes.', 'and 13 more', ["Also updates the chat's code.", "Also updates the agents' instructions.", 'This one ends the way back to the one before it.']]);
  assert.match(all.line, /not known yet.*after 60 minutes, it stops by itself/);
  // Never a time it promises for this one: the last one's is said to be the last one's.
  for (const testsSeconds of [null, 0, 40, 2280, 9000]) assert.doesNotMatch(releaseView(s({ card: card({ testsSeconds }) })).card.line, /About \d|takes \d|take \d/, String(testsSeconds));
  assert.match(releaseView(s({ card: card({ testsSeconds: 40 }) })).card.line, /took 1 minute;/);
  assert.equal(releaseView(s({ card: card({ changes: 1, titles: ['x'], lastPinHours: 72 }) })).card.title, 'Release ready: 1 change.');
  assert.match(releaseView(s({ card: card({ lastPinHours: 72 }) })).card.notes[0], /3 days ago/);
  assert.equal(reviewWords('nonsense'), 'Review: GO.');
  // Finishing one: no tests again, and nothing is said of a way back that is gone already.
  const f = releaseView(s({ card: card({ button: 'finish', finishing: true }) })).card;
  assert.deepEqual([f.title, f.button.label, f.notes], ['The release: 2 changes.', 'Finish it', []]);
  assert.match(f.line, /passed already/);
  assert.doesNotMatch(f.line, /minute|60/, 'a test start may take half an hour');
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
  assert.deepEqual([v.kind, v.card, v.ended, v.run.step], ['run', null, null, 'running its tests, 12 min (the last one took 30)']);
  assert.deepEqual(releaseLine(s({ run: run() })), { text: 'running its tests, 12 min (the last one took 30)', warn: false, old: false });
  // The end it comes to by itself, during the tests alone.
  for (const step of STEPS) assert.equal(releaseView(s({ run: run({ step }) })).run.notes.includes('If its tests are not done after 60 minutes, it stops by itself and nothing moves.'), step === 'tests', step);
  for (const step of STEPS) assert.doesNotMatch(releaseLine(s({ run: run({ step }) })).text, /does not know/, step);
  assert.match(releaseLine(s({ run: run({ step: 'constructor' }) })).text, /does not know/);
  assert.equal(releaseLine(s({ run: run({ step: 'chat', minutes: 0 }) })).text, "updating the chat's code");
  assert.equal(releaseLine(s({ run: run({ of: null }) })).text, 'running its tests, 12 min');
  // Switched off in the middle, it is still shown.
  assert.equal(releaseView(s({ on: false, run: run() })).kind, 'run');
  assert.deepEqual([releaseLine(s({ run: run({ stuck: true }) })).warn, releaseLine(s({ run: run({ early: true }) })).warn], [true, true]);
  assert.match(releaseView(s({ run: run({ early: true }) })).run.notes[0], /may still be at work/);
  const stuck = releaseView(s({ run: run({ stuck: true, minutes: 80 }) })).run.notes;
  assert.match(stuck[0], /not stopped/);
  assert.ok(!stuck.some(n => n.includes('stops by itself')), 'past the 60 minutes it did not');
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

test('a stop at the tests is not called a failed test: the script has one code for that, the 60 minutes, tests that could not run, and a change meanwhile', () => {
  const why = releaseView(s({ card: null, ended: ended({ outcome: 'before', step: 'tests', code: 'tests' }) })).ended.why;
  assert.equal(why, CODE_WORDS.tests);
  // Something changed around them, and they may have passed: so not "did not pass" either.
  assert.equal(why, "It stopped at its tests: one failed, they ran past their 60 minutes, they could not be run, or something changed while they ran. This page can't tell which; Jarvis can look it up.");
  for (const w of Object.values(CODE_WORDS)) assert.doesNotMatch(w, /^Its tests failed/);
});

test('a stop by the clock alone is said to be just that; the old code keeps its words, and one nobody knows has none', () => {
  const of = code => releaseView(s({ card: null, ended: ended({ outcome: 'before', step: 'tests', code }) })).ended;
  assert.deepEqual([of('tests-slow').title, of('tests-slow').why], ['Stopped at the tests. Nothing moved.', 'Its tests were not done after 60 minutes, so it stopped by itself.']);
  assert.equal(of('tests-slow').line, null);
  assert.match(of('tests').why, /^It stopped at its tests: one failed, they ran past/);
  for (const code of ['tests-odd', 'tests-slow ', 'TESTS-SLOW', 'toString']) assert.deepEqual([of(code).title, of(code).why], ['Stopped at the tests. Nothing moved.', null], code);
});

test('before the restart, what is new already is said beside what is not', () => {
  const note = releaseView(s({ card: null, ended: ended() })).ended.restartNote;
  assert.match(note, /^Restart Jarvis when it suits you\. Until then/);
  for (const part of [/Jarvis himself is still on the last release/, /checks/, /timed jobs/, /agents' instructions/, /new already/]) assert.match(note, part);
});

test('"needs you at the mini" and a failed test start have the one command beside them, which only looks', async () => {
  assert.equal(LOOK.command, 'cd ~/Projects && ~/Projects/.worktrees/jarvis-release/bin/release-pin --status');
  assert.match(LOOK.line, /Terminal on the Mac mini\. It changes nothing/);
  const of = over => releaseView(s({ card: null, ended: ended(over) }));
  for (const outcome of OUTCOMES) for (const cut of [false, true]) {
    const e = of({ outcome, cut }).ended, wants = outcome === 'mini' || (outcome === 'failed' && !cut);
    assert.equal(e.look, wants, `${outcome} ${cut}`);
    assert.equal(/needs you at the mini|its test start failed/.test(e.title), wants, `${outcome} ${cut}: never those words with no command`);
  }
  // One from before says it by itself, and the command stands once.
  for (const outcome of ['failed', 'mini', 'after', 'brand-new', 'toString']) {
    const v = releaseView(s({ card: null, ended: ended({ outcome: 'mini' }), still: { commit: 'bbbbbbb', outcome } }));
    const first = outcome === 'failed' || outcome === 'mini';
    assert.deepEqual([v.stillLook, v.ended.look], [first, !first], outcome);
  }
  assert.equal(releaseView(s()).stillLook, false);
  // No other command is on the card, and it is drawn by the chat's own Copy.
  const words = await src('lib/orbit/release.js'), jsx = await src('orbit/Release.jsx');
  assert.equal(words.match(/release-pin --/g).length, 1);
  assert.doesNotMatch(words + jsx, /--(?:rollback|repair)/);
  assert.match(jsx, /<CodeBlock block=\{\{ text: LOOK\.command \}\} tools=\{\{\}\} \/>/);
  const drawn = codeView({ text: LOOK.command });
  assert.deepEqual([drawn.can, drawn.text, drawn.hint], [true, LOOK.command, null], 'one line, and Copy is there');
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
