// The fixed words of "Release from the phone" (build 34; NEXT §198): what stands in the way of
// a start, how one ended, the one push at its end, and the lead's two lines. A line of the
// script's own never leaves the machine: only its code does, and only a code on this list.
import { clockTime } from './chat-socket.mjs';

// What stands in the way of a start, in the order it is said. The first nine are this
// server's own; the next six are the script's `quiet` list (lib/release-card.mjs); the last two
// are the limits.
// The page's copy is web/src/lib/orbit/release.js; a test holds the two equal.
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
export const HOLD_KEYS = Object.freeze(Object.keys(HOLD_WORDS));

export const RELEASE_WORDS = Object.freeze({
  off: 'Releases from the phone are switched off.',
  changed: 'The release changed. Look again.',
  slow: 'The Mac mini is still checking this release, so nothing was started. Try again in a minute.',
  none: 'There is no release to start now.',
  approver: 'Only an approver device can start a release.',
  body: 'That is not a request this server knows. The page may be newer than the server.',
  unsaved: 'The Mac could not save that, so nothing was started. Try again.',
  spawn: 'The release script could not be started. Nothing was changed.'
});

// Why Restart Jarvis waits (lib/release-run.mjs, restartHold).
export const RESTART_WORDS = Object.freeze({
  running: 'A release is running. Restart Jarvis can go once it has ended.',
  failed: 'The release in place failed its test start, so a restart would not come up. Try the test start again first, in Needs you.',
  after: 'The last release stopped after the move, so a restart would come up half changed. Finish it first, in Needs you.',
  mini: 'A release stopped where it needs you at the mini. Look there before Jarvis is restarted. This ends by itself, some minutes after the mini is right again.',
  // The same two with no card in Needs you: releases switched off, or that one not offered now.
  'failed-ask': 'The release in place failed its test start, so a restart would not come up. Needs you has no card for it now: ask Jarvis to offer it again.',
  'after-ask': 'The last release stopped after the move, so a restart would come up half changed. Needs you has no card to finish it now: ask Jarvis to offer it again.'
});

// How a run ended, by the script's own fields (lib/release-run.mjs, outcomeOf):
//   ready      in place, and its test start passed
//   untested   in place, and its test start could not tell
//   failed     in place, and its test start failed
//   before     stopped, and the script says nothing moved
//   after      stopped, and the script says it had moved: only the rest is left
//   unsure     its state can't be read, or says "in place" while the exit code or the release
//              folder says something else
//   mini       stopped where only someone at the machine can go on, or where the script itself
//              could not tell whether anything moved
//   unstarted  the script never wrote that it began
export const OUTCOMES = Object.freeze(['ready', 'untested', 'failed', 'before', 'after', 'unsure', 'mini', 'unstarted']);
const ENDED = Object.freeze({
  ready: 'The release is in place, and its test start passed. Nothing has restarted yet.',
  untested: 'The release is in place, but its test start could not tell whether it works. Nothing has restarted yet.',
  failed: "The release is in place, but its test start failed. Don't restart Jarvis.",
  before: 'The release stopped. Nothing moved.',
  after: "The release stopped after the move. Don't restart Jarvis. It can be finished in JarvisOS.",
  unsure: "The release stopped, and the Mac can't tell whether anything moved. Don't restart Jarvis.",
  mini: "The release stopped. Don't restart Jarvis. This one needs you at the mini.",
  unstarted: "The release didn't start. Nothing was changed."
});
// A run that was cut off has no ending of its own: only what the script says of it afterwards.
const CUT = Object.freeze({
  before: 'The release was cut off before its end. Nothing moved.',
  after: "The release was cut off after the move. Don't restart Jarvis. It can be finished in JarvisOS.",
  unsure: "The release was cut off, and the Mac can't tell whether anything moved. Don't restart Jarvis.",
  mini: "The release was cut off. Don't restart Jarvis. This one needs you at the mini."
});
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
// The one push (and the Feed's line) at a run's end.
export function endedPush({ outcome, cut = false }) {
  if (cut) return own(CUT, outcome) ? CUT[outcome] : null;
  return own(ENDED, outcome) ? ENDED[outcome] : null;
}
export const STUCK_PUSH = 'The release is stuck: it has been at the same step for a long time. It was not stopped. Ask Jarvis to look at it.';

// ---- the lead's lines ----

// The script's own codes, and nothing else, may be named to him.
export const CODES = Object.freeze(['usage', 'busy', 'left-running', 'repo', 'origin', 'not-ahead', 'old-pin', 'pin-state', 'objects', 'ids', 'verdict', 'rolled-back', 'chat-version', 'chat-shape', 'instructions-edited', 'not-quiet', 'tests', 'tests-slow', 'pin-refused', 'move', 'chat', 'chat-slow', 'instructions', 'final', 'state', 'error', 'dry-failed', 'dry-untested', 'dry-slow']);
export const TELL_KINDS = Object.freeze(['started', 'done', 'stuck']);
const ID = /^[0-9a-f]{16}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const STEP = /^(?:lock|checks|tests|chat|instructions|test-start|final|end)$/;

// The fields of one line, each checked, or null for anything that is not one. `id` is this
// server's id of the start, `commit` the release's, `finishing` whether it only finishes one.
export function checkRelease(f, now) {
  if (f === null || typeof f !== 'object' || !TELL_KINDS.includes(f.kind) || typeof f.id !== 'string' || !ID.test(f.id)) return null;
  if (typeof f.commit !== 'string' || !COMMIT.test(f.commit) || !Number.isFinite(f.at) || f.at > now) return null;
  const base = { kind: f.kind, id: f.id, commit: f.commit, at: f.at };
  const step = typeof f.step === 'string' && STEP.test(f.step) ? f.step : null;
  if (f.kind === 'started') return { ...base, finishing: f.finishing === true };
  if (f.kind === 'stuck') return step === null ? null : { ...base, step };
  if (!OUTCOMES.includes(f.outcome)) return null;
  return { ...base, outcome: f.outcome, cut: f.cut === true, step, code: CODES.includes(f.code) ? f.code : null };
}

const NO_REQUEST = 'This line is a fact about the server: it asks for nothing and approves nothing.';
const TOLD = Object.freeze({
  ready: 'ready: it is in place and its test start passed. You have not been restarted.',
  untested: 'in place, and its test start could not tell. You have not been restarted.',
  failed: "in place, and its test start FAILED: a restart would not come up. Restart Jarvis is held on the page.",
  before: 'stopped, and the script says nothing moved.',
  after: 'stopped after the move: the release is pinned and the rest is not done. No restart until it is finished.',
  unsure: 'stopped, and the script could not tell whether anything moved. No restart until someone has looked.',
  mini: 'stopped in the move, or where the pin is not as it must be: it needs the owner at the machine. No restart.',
  unstarted: 'the script never wrote that it began. Nothing was changed.'
});
// The script has one code for four ends of its tests, and the page says the same four. A newer script names one
// of them by itself: the 60 minutes.
const CODE_NOTE = Object.freeze({
  tests: " (one failed, they ran past their 60 minutes, they could not be run, or something changed while they ran: release-pin's log says which)",
  'tests-slow': ' (its tests were not done after 60 minutes, so it stopped by itself)'
});
export function releaseText(c) {
  const what = `commit ${c.commit}, run ${c.id}`;
  if (c.kind === 'started') return `release-started: at ${clockTime(c.at)} the owner started a release of jarvis with Face ID in JarvisOS (${what})${c.finishing ? ', to finish one that had moved already' : ''}. Until release-done: start no agent, land nothing, unload no job. ${NO_REQUEST}`;
  if (c.kind === 'stuck') return `release-stuck: the release (${what}) has been at step ${c.step} for a long time, seen at ${clockTime(c.at)}. Nothing stopped it. ${NO_REQUEST}`;
  return `release-done: at ${clockTime(c.at)} the release (${what}) ended${c.cut ? ', cut off' : ''}: ${TOLD[c.outcome]}${c.step === null ? '' : ` Step: ${c.step}.`}${c.code === null ? '' : ` Code: ${c.code}${CODE_NOTE[c.code] ?? ''}.`} ${NO_REQUEST}`;
}
