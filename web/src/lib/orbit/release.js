// "Release from the phone" (build 34; NEXT §198): the card in Needs you, the line in the band
// while a release runs, and how one ended, in plain words. The server decides everything
// (server/lib/release-run.mjs): what is shown is its `view`, and nothing here works out whether
// something moved, is in place, or may start. An outcome, a step or a hold this page does not
// know is said to be not known, never guessed. Checked by web/test/orbit-release.test.js.

export const POLL_MS = Object.freeze({ busy: 5000, open: 20 * 1000, off: 5 * 60 * 1000 });
// A Face ID challenge lives two minutes on the server; the button it is for goes before that.
export const FACE_MS = 100 * 1000;
// The Face ID button takes no tap for a moment after it appears where the first one was.
export const FACE_ARM_MS = 1000;

// What stands in the way of a start: the server's own words, held equal by a test.
export const HOLD_WORDS = Object.freeze({
  running: 'A release is running.',
  state: "The Mac can't tell whether a release is running.",
  runs: 'Agent runs are going. It can start when they end.',
  unseen: "JarvisOS can't see whether agent runs are going. It can start once it can.",
  card: 'An approval card or a prompt is waiting. Answer it first.',
  drill: 'A fire drill is on. It can start once that is over.',
  restart: 'JarvisOS is updating. It can start once that is done.',
  recover: 'Jarvis is being restarted. It can start once he is back.',
  watch: "JarvisOS can't look at everything that must be quiet first.",
  'release-pin': 'The release tool is busy on the Mac mini.',
  'jarvis-start': 'Jarvis is starting. It can start once he is up.',
  landing: 'A change is just landing. It can start in a moment.',
  load: 'The Mac mini is busy. It can start when it is calmer.',
  clock: 'Not between 1:30 and 7:45 in the morning: the backup and the night jobs run then.',
  other: 'Something on the Mac mini has to finish first.',
  tries: 'This release was started twice already. Ask Jarvis to look at it.',
  day: 'Three releases were started in the last day. The next can start tomorrow.'
});
// While the server asks the script what there is to release, and has no card to show yet.
export const CHECKING = 'Checking the release';
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
export function holdWords(h) {
  if (h?.key === 'runs' && Number.isInteger(h.n) && h.n > 0) return h.n === 1 ? '1 agent run is going. It can start when it ends.' : `${h.n} agent runs are going. It can start when they end.`;
  return has(HOLD_WORDS, h?.key) ? HOLD_WORDS[h.key] : HOLD_WORDS.other;
}

const STEPS = Object.freeze({ lock: 'checking', checks: 'checking', tests: 'running its tests', chat: "updating the chat's code", instructions: "updating the agents' instructions", 'test-start': 'trying a start', final: 'finishing', end: 'finishing' });
const STOPPED_AT = Object.freeze({ lock: 'at the checks', checks: 'at the checks', tests: 'at the tests' });

// Why, for each code the script has; an unknown one is left to Jarvis.
export const CODE_WORDS = Object.freeze({
  usage: 'The start did not name the release as it must.',
  busy: 'Another release was running.',
  'left-running': 'It is waiting for a program from the last try. Try again once that has ended.',
  repo: "Jarvis's repo is not as a release needs it.",
  origin: 'It is not the newest version on GitHub any more, or GitHub could not be asked.',
  'not-ahead': 'It is not a step ahead of the release in place.',
  'old-pin': 'The Mac could not tell which release was in place before.',
  'pin-state': 'The release folder is not as the last release left it.',
  objects: 'Its files could not be checked.',
  ids: 'It is not the release that was shown.',
  verdict: 'The review does not allow this release.',
  'rolled-back': 'It was taken back once. It needs a new review first.',
  'chat-version': "The chat's code changed under the same version number.",
  'chat-shape': "The chat's code is not laid out as expected.",
  'instructions-edited': "The agents' instructions on this Mac were edited by hand.",
  'not-quiet': 'Something else was running on the Mac mini.',
  // One code for four ends (jarvis/release.py, pin), and in the last the tests may have passed: only
  // release-pin's own log tells them apart.
  tests: "It stopped at its tests: one failed, they ran past their 60 minutes, they could not be run, or something changed while they ran. This page can't tell which; Jarvis can look it up.",
  // From a newer script: the clock alone ended them.
  'tests-slow': 'Its tests were not done after 60 minutes, so it stopped by itself.',
  'pin-refused': 'The release tool refused it.',
  move: 'The move itself did not end clean.',
  chat: "The chat's code could not be updated.",
  'chat-slow': "Updating the chat's code took too long, and that may still be running.",
  instructions: "The agents' instructions could not be updated.",
  final: 'The last look at it found something wrong.',
  state: 'The Mac could not write down where it stands.',
  error: 'Something in the script went wrong.',
  'dry-failed': 'Jarvis did not come up in the test start.',
  'dry-untested': 'The test start gave no clear answer.',
  'dry-slow': 'The test start took too long and is still running. Try again once it has ended.'
});

// The one command this card has, beside "needs you at the mini" and a failed test start. It only
// looks, and prints the repair line itself when one applies. Any way back is the lead's to send.
export const LOOK = Object.freeze({
  command: 'cd ~/Projects && ~/Projects/.worktrees/jarvis-release/bin/release-pin --status',
  line: 'To look, paste this into Terminal on the Mac mini. It changes nothing. If the release folder needs a repair, it prints the line for that. Show Jarvis what it says.'
});
const LOOK_FOR = Object.freeze(['failed', 'mini']);
// The script's own end for its tests (jarvis/release_pin.py, TEST_TIMEOUT).
const STOPS = 'after 60 minutes';

const DONT = "Don't restart Jarvis.";
const ENDED = Object.freeze({
  ready: { tone: 'ok', title: 'In place, and its test start passed.', line: 'Nothing has restarted yet.' },
  untested: { tone: 'warn', title: 'In place, but its test start could not tell whether it works.', line: 'Nothing has restarted yet.' },
  failed: { tone: 'bad', title: `In place, but its test start failed. ${DONT}`, line: null },
  after: { tone: 'bad', title: `Stopped after the move. ${DONT}`, line: 'It has to be finished first.' },
  mini: { tone: 'bad', title: `Stopped. This one needs you at the mini. ${DONT}`, line: null },
  unsure: { tone: 'bad', title: `It ended, and JarvisOS can't tell whether it is in place. ${DONT}`, line: 'Ask Jarvis to look at it.' },
  unstarted: { tone: 'warn', title: "It didn't start. Nothing was changed.", line: null }
});
const CUT = Object.freeze({
  before: 'Cut off before its end. Nothing moved.',
  after: `Cut off after the move. ${DONT}`,
  mini: `Cut off. This one needs you at the mini. ${DONT}`,
  unsure: `Cut off, and JarvisOS can't tell whether anything moved. ${DONT}`
});
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// A release from before the newest that is still not right, whatever came of the newest: it is what
// holds Restart Jarvis (server/lib/release-run.mjs, standing).
const STILL = Object.freeze({
  failed: 'is still in place, and its test start failed',
  after: 'is still half in place: it stopped after the move',
  mini: 'still needs you at the mini'
});
const stillPart = v => (isObject(v) ? `Release ${v.commit} ${has(STILL, v.outcome) ? STILL[v.outcome] : 'is still not right'}. ${DONT}` : null);

// The hooks, the timed jobs and the agents' files come from the release folder, or were installed
// from it, so they are new at once; only he himself is as he was started.
const UNTIL_THEN = "Restart Jarvis when it suits you. Until then Jarvis himself is still on the last release, while the checks on what he does, his timed jobs and the agents' instructions are new already.";

function endedPart(e) {
  if (!isObject(e)) return null;
  const known = e.outcome === 'before' ? { tone: 'warn', title: `Stopped ${has(STOPPED_AT, e.step) ? STOPPED_AT[e.step] : 'before the move'}. Nothing moved.`, line: null }
    : has(ENDED, e.outcome) ? ENDED[e.outcome] : ENDED.unsure;
  const title = e.cut === true ? (has(CUT, e.outcome) ? CUT[e.outcome] : CUT.unsure) : known.title;
  return {
    tone: known.tone, commit: e.commit, title, line: known.line,
    look: e.outcome === 'mini' || (e.outcome === 'failed' && e.cut !== true),
    why: has(CODE_WORDS, e.code) ? CODE_WORDS[e.code] : null,
    restart: e.outcome === 'ready' && e.cut !== true && e.restartNeeded !== false,
    restartNote: e.outcome !== 'ready' || e.cut === true ? null : e.restartNeeded === false ? 'No restart needed.' : e.restartNeeded === true ? UNTIL_THEN : "JarvisOS can't tell whether a restart is needed.",
    at: e.at
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const COUNTS = /^(\d+)C\/(\d+)H\/(\d+)M\/(\d+)L$/;
export function reviewWords(counts) {
  const m = COUNTS.exec(String(counts));
  return m ? `Review: GO, ${m[1]} critical, ${m[2]} high, ${m[3]} medium, ${m[4]} low.` : 'Review: GO.';
}
const minutes = s => (Number.isFinite(s) && s > 0 ? Math.max(1, Math.round(s / 60)) : null);
export const BUTTONS = Object.freeze({ start: 'Start it', again: 'Try again', finish: 'Finish it', retest: 'Try the test start again' });

function cardPart(c, holds, { approver, passkey }) {
  const only = c.button === 'finish' || c.button === 'retest';
  const m = minutes(c.testsSeconds);
  // The time is the last release's own, and said to be: this one may run more tests.
  const time = only ? 'Its tests passed already and are not run again.'
    : `${m === null ? 'How long its tests take is not known yet.' : `The last release's tests took ${plural(m, 'minute', 'minutes')}; these may take longer.`} If they are not done ${STOPS}, it stops by itself and nothing moves.`;
  const titles = Array.isArray(c.titles) ? c.titles : [];
  return {
    bound: c.bound, commit: c.commit,
    title: `${c.button === 'start' ? 'Release ready' : 'The release'}: ${plural(c.changes, 'change', 'changes')}.`,
    line: `${reviewWords(c.counts)} ${time} Nothing restarts.`,
    titles, more: c.changes > titles.length ? `and ${c.changes - titles.length} more` : null,
    notes: [
      // A test start by itself updates nothing: both went in before it.
      ...(c.chatChanges && c.button !== 'retest' ? ["Also updates the chat's code."] : []),
      ...(c.instructionsChange && c.button !== 'retest' ? ["Also updates the agents' instructions."] : []),
      ...(only ? [] : [`${c.lastPinHours === null || c.lastPinHours === undefined ? '' : `The last release went in ${c.lastPinHours < 1 ? 'less than an hour' : c.lastPinHours < 48 ? plural(c.lastPinHours, 'hour', 'hours') : plural(Math.round(c.lastPinHours / 24), 'day', 'days')} ago. `}This one ends the way back to the one before it.`])
    ],
    holds: holds.map(holdWords),
    button: has(BUTTONS, c.button) ? { id: c.button, label: BUTTONS[c.button] } : null,
    can: holds.length === 0 && approver && passkey && has(BUTTONS, c.button),
    cannot: !approver ? 'Start it on a device that may approve.' : !passkey ? 'Starting it needs Face ID set up on this device: Chat, ⋯, Restart Jarvis has the set-up.' : null
  };
}

function runPart(r) {
  const step = has(STEPS, r.step) ? STEPS[r.step] : 'at a step this page does not know';
  const time = r.step === 'tests' && Number.isInteger(r.of) ? `${r.minutes} min (the last one took ${r.of})` : r.minutes > 0 ? `${r.minutes} min` : null;
  return {
    step: `${step}${time === null ? '' : `, ${time}`}`,
    by: r.by ?? null,
    notes: [
      ...(r.early ? ['Its script is gone, but the release tool may still be at work. Everything waits for that.'] : []),
      ...(r.stuck ? ['It has been at this step for a long time. It was not stopped; Jarvis was told.'] : []),
      ...(r.step === 'tests' && !r.stuck ? [`If its tests are not done ${STOPS}, it stops by itself and nothing moves.`] : []),
      'Restart Jarvis, fire drills and updates wait until it has ended. It goes on if you close JarvisOS.'
    ]
  };
}

// Whether that look is under way, by an answer that is not old: an old one can't say "now". Not while
// the server only works out how a cut-off release ended (`cut`): that is no look at this one.
export const releaseChecking = (s, fresh) => fresh === true && isObject(s) && s.on === true && !isObject(s.run) && !isObject(s.card) && s.checking === true && s.cut !== true;

// Everything the card draws, or null for nothing. `s` is the server's last answer and `fresh`
// whether the last request was answered: an old answer is said to be one, and has no button.
export function releaseView(s, { fresh = true, readAt = null, clock = () => '' } = {}) {
  if (!isObject(s)) return null;
  const old = fresh ? null : `JarvisOS can't be reached. This is from ${readAt === null ? 'before' : clock(readAt)}.`;
  if (isObject(s.run)) return { kind: 'run', run: runPart(s.run), ended: null, still: null, stillLook: false, card: null, checking: null, old };
  if (s.on !== true) return null;
  const still = stillPart(s.still), stillLook = still !== null && LOOK_FOR.includes(s.still.outcome);
  // The command stands once, beside the first of the two that asks for it.
  const part = endedPart(s.ended), ended = part !== null && stillLook ? { ...part, look: false } : part;
  const holds = Array.isArray(s.holds) ? s.holds : [];
  const card = isObject(s.card) ? cardPart(s.card, holds, { approver: s.approver === true, passkey: s.passkey === true }) : null;
  const checking = releaseChecking(s, fresh) ? CHECKING : null;
  if (card === null && ended === null && still === null && checking === null) return null;
  // One that stopped with nothing moved and has no card: only the ending is left to say.
  return { kind: 'card', run: null, ended, still, stillLook, card: card === null ? null : { ...card, can: card.can && fresh }, checking, old };
}

// The line in the band on every tab while one runs; nothing otherwise.
export function releaseLine(s, { fresh = true } = {}) {
  if (!isObject(s) || !isObject(s.run)) return null;
  return { text: runPart(s.run).step, warn: s.run.stuck === true || s.run.early === true, old: !fresh };
}

export const paceOf = (s, busy) => (busy || isObject(s?.run) ? POLL_MS.busy : s?.on === true && (s.card || s.ended || s.still || s.checking) ? POLL_MS.open : POLL_MS.off);

// ---- the two taps ----
// The first asks the Mac to look at the release once more (seconds: it asks GitHub) and gets
// the Face ID challenge. The second is Face ID itself: Safari opens its sheet only right after
// a tap, so it can't follow that wait by itself. `step`: idle, asking, face, starting.
export const TAP_WORDS = Object.freeze({
  asking: 'Checking it once more…',
  face: 'Start with Face ID',
  faceNote: 'Checked: it is still the release shown here.',
  starting: 'Starting…',
  back: 'Not now',
  late: 'That took too long, so nothing was started. Tap again.',
  gone: 'The release changed. Look again.',
  lost: "JarvisOS didn't answer, so nobody knows whether it started. Look again in a moment."
});
export const idleTap = Object.freeze({ step: 'idle', bound: null, key: null, at: null, error: null });
// A prepared tap is for one card and for FACE_MS: with another card on the page, or later, it
// is over before Face ID opens.
export function tapNow(tap, bound, now) {
  if (tap.step !== 'face') return tap;
  if (tap.bound !== bound) return { ...idleTap, error: TAP_WORDS.gone };
  return now - tap.at >= FACE_MS ? { ...idleTap, error: TAP_WORDS.late } : tap;
}
