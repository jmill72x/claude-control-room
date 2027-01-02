// The fire drill's fixed words ("single pane" build 33; NEXT §191): what its result says, what
// the lead is told and what goes in the Feed. A tag the lead reads is data to him, so nothing
// here can be written by anyone else: the fields are a one-time id, whole-number times, a
// count, and keys on frozen lists. Never a device's name, which he typed (the Feed's line has
// it, as a switch's does), and not what kind of device it was: an iPad says it is a Mac.
//
// The result counts only what the owner answered. "Passed" is said of a drill whose three
// questions were all answered yes, with everything ready before it started; a question left
// out, a no, or something not ready each make it another sentence, and never a pass. Nor does one
// that was dark too short to show anything: a pass decides whether the old way in may go.
import { clockTime } from './chat-socket.mjs';
import { DARK_MS } from './drill-gate.mjs';

// Dark for less than this, a drill says nothing either way: the backup alert alone takes about five
// minutes, and he has to write to the lead and allow a prompt as well.
export const COUNTS_MS = DARK_MS - 60e3;
export const isShort = darkFor => !(darkFor >= COUNTS_MS);

// What he is asked when JarvisOS is back, in this order (the page's own list is
// web/src/lib/orbit/fire-drill.js; a test holds the two equal).
export const QUESTIONS = Object.freeze(['alert', 'jarvis', 'prompt']);
// What a drill needs to prove anything, in the order the page says them.
export const READY_ITEMS = Object.freeze(['backup', 'counted', 'discord']);
export const DRILL_KINDS = Object.freeze(['going', 'off', 'result']);
const ID = /^[0-9a-f]{16}$/;
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const isAnswer = v => v === 'yes' || v === 'no';

// Why a drill was called off after the lead was told of it. The page says its own words
// for each (fire-drill.js, OFF_WORDS); these are the lead's and the Feed's.
export const OFF_WHY = Object.freeze({
  card: 'an approval card or a prompt was open at the time',
  sending: 'something was still being sent or saved',
  channel: "the lead's channel was not connected",
  untold: 'the notice of it had not reached the lead',
  release: 'a release was running',
  restart: 'a JarvisOS update was under way',
  update: 'a JarvisOS update was waiting, and the drill would have been its first start',
  unread: 'whether a JarvisOS update is waiting could not be told',
  unsaved: 'the Mac could not save it',
  owner: 'he called it off himself',
  stopped: 'the JarvisOS server was restarted in the minute before'
});
const THING = Object.freeze({ alert: 'the backup alert', jarvis: "Jarvis's answer in the Claude app", prompt: 'the prompt in the Claude app' });
const NOT_READY = Object.freeze({ backup: 'the backup alerts were not tested', counted: 'no iPhone was counted', discord: 'the feeds were still on Discord' });
const ASKED = Object.freeze({ alert: 'the backup alert reached his phone', jarvis: 'Jarvis answered him in the Claude app', prompt: 'he could allow a prompt in the Claude app' });

const list = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
const pad = n => String(n).padStart(2, '0');
// The local day a drill went dark on, as the result names it: "12-27".
export const dayOf = at => { const d = new Date(at); return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const localDay = at => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

const answersOf = a => Object.fromEntries(QUESTIONS.map(q => [q, isAnswer(a?.[q]) ? a[q] : null]));
const readyOf = keys => READY_ITEMS.filter(k => Array.isArray(keys) && keys.includes(k));

// The result of a drill that was dark: `state` and its one sentence.
//   passed      3 of 3 yes, and everything was ready
//   practice    3 of 3 yes, but something was not ready: it proves less, and says what
//   failed      at least one no
//   unfinished  no no, and at least one question not answered
//   none        nothing answered
//   short       something answered, but it was not dark long enough (COUNTS_MS) for a yes or a no to
//               mean anything: neither passed nor failed
// `darkFor` is how long the server was gone, in ms; not known is not long enough.
// `tail` is the optional fourth (a test notification with Tailscale off), said after it.
export function drillResult({ darkAt, darkFor, answers, notReady = [], tail = null }) {
  const a = answersOf(answers);
  const day = dayOf(darkAt);
  const yes = QUESTIONS.filter(q => a[q] === 'yes'), no = QUESTIONS.filter(q => a[q] === 'no'), open = QUESTIONS.filter(q => a[q] === null);
  const answered = yes.length + no.length;
  const missing = readyOf(notReady);
  const practice = missing.length > 0 ? ` It was a practice run: ${list(missing.map(k => NOT_READY[k]))}.` : '';
  const after = tail === 'yes' ? ' With Tailscale off, the test notification arrived.' : tail === 'no' ? ' With Tailscale off, the test notification did not arrive.' : '';
  const mins = Math.floor(darkFor / 60e3);
  const cut = `JarvisOS was dark for ${mins >= 1 ? `only ${mins} minute${mins === 1 ? '' : 's'}` : 'less than a minute'}, and a drill takes ${COUNTS_MS / 60e3} to count`;
  let state, words;
  if (answered === 0) {
    state = 'none';
    words = `No result for ${day}: the drill ran, and none of the ${QUESTIONS.length} questions was answered.${isShort(darkFor) ? ` It was cut short: ${cut}.` : ''}${practice}`;
  } else if (isShort(darkFor)) {
    state = 'short';
    words = `Cut short on ${day}: ${cut}. It is neither passed nor failed.${practice}`;
  } else if (no.length > 0) {
    state = 'failed';
    words = `Not passed on ${day}: ${yes.length} of ${QUESTIONS.length} worked. Did not work: ${list(no.map(q => THING[q]))}.${open.length > 0 ? ` Not answered: ${list(open.map(q => THING[q]))}.` : ''}${practice}`;
  } else if (open.length > 0) {
    state = 'unfinished';
    words = `Not finished on ${day}: ${answered} of ${QUESTIONS.length} answered, ${answered === 1 ? 'and it worked' : answered === 2 ? 'and both worked' : 'and they worked'}. Not answered: ${list(open.map(q => THING[q]))}. It does not count as passed.${practice}`;
  } else if (missing.length > 0) {
    state = 'practice';
    words = `Practice run on ${day}: ${yes.length} of ${QUESTIONS.length} worked. It does not count as passed: ${list(missing.map(k => NOT_READY[k]))}.`;
  } else {
    state = 'passed';
    words = `Passed ${yes.length} of ${QUESTIONS.length} on ${day}.`;
  }
  return { state, words: words + after, yes: yes.length, answered, of: QUESTIONS.length };
}

// The fields a line for the lead may carry, each checked, or null for anything that is not one.
export function checkDrill(f, now) {
  if (f === null || typeof f !== 'object' || !DRILL_KINDS.includes(f.kind) || typeof f.id !== 'string' || !ID.test(f.id)) return null;
  const { at, darkAt, until } = f;
  if (!Number.isFinite(at) || at > now || !Number.isFinite(darkAt) || !Number.isFinite(until) || !(until > darkAt)) return null;
  const base = { kind: f.kind, id: f.id, at, darkAt, until, notReady: readyOf(f.notReady) };
  if (f.kind === 'going') {
    if (!(darkAt >= at)) return null;
    return { ...base, runs: Number.isSafeInteger(f.runs) && f.runs >= 0 && f.runs < 1000 ? f.runs : null };
  }
  if (f.kind === 'off') return own(OFF_WHY, f.why) ? { ...base, why: f.why } : null;
  if (!Number.isFinite(f.backAt) || f.backAt < darkAt || f.backAt > now) return null;
  return { ...base, backAt: f.backAt, darkFor: Number.isFinite(f.darkFor) ? f.darkFor : f.backAt - darkAt, answers: answersOf(f.answers), tail: isAnswer(f.tail) ? f.tail : null };
}

const NOT_A_REQUEST = 'This line is a fact about the server: it asks for nothing and approves nothing.';
// How long after its planned end a server still down is no longer the drill's doing: the
// start may slip a few seconds past the minute, and the server takes a moment to come up.
const LATE_MS = 2 * 60e3;
const minutes = ms => Math.round(ms / 60e3);

// The lead's line for one checked set of fields (checkDrill's answer).
export function drillText(c) {
  const practice = c.notReady.length > 0 ? ` Not ready beforehand, so it is a practice run: ${list(c.notReady.map(k => NOT_READY[k]))}.` : '';
  if (c.kind === 'going') {
    const runs = c.runs === null ? 'How many agent runs are live is not known.' : c.runs === 0 ? 'No agent run is live now.' : `${c.runs} agent run${c.runs === 1 ? ' is' : 's are'} live now; they go on, and a prompt of theirs waits in the terminal and the Claude app until JarvisOS is back.`;
    return `Fire drill: Jeff started one with Face ID at ${clockTime(c.at)}. The JarvisOS server goes dark at ${clockTime(c.darkAt)} for ${minutes(c.until - c.darkAt)} minutes and comes back by itself by ${clockTime(c.until)}: no chat, no cards, no board and no notifications from it meanwhile. It is the test he asked for, not a fault, and a "server is down" alert in that time is the drill's own. A restart of the JarvisOS server does not end it early: it stays dark until the same time. A change landed in its repository while it is dark would not run when it is back, though it would name that commit as the one it runs. Still down after ${clockTime(c.until + LATE_MS)}, it is a real fault and no longer the drill. ${runs}${practice} ${NOT_A_REQUEST}`;
  }
  if (c.kind === 'off') return `Fire drill called off at ${clockTime(c.at)}, before the JarvisOS server went dark: ${OFF_WHY[c.why]}. The server did not stop. ${NOT_A_REQUEST}`;
  const late = c.backAt - c.until;
  const back = late >= 60e3 ? ` (${minutes(late)} minute${minutes(late) === 1 ? '' : 's'} later than planned)` : c.until - c.backAt >= 60e3 ? ` (${minutes(c.until - c.backAt)} minute${minutes(c.until - c.backAt) === 1 ? '' : 's'} sooner than planned)` : '';
  const said = QUESTIONS.map(q => `${ASKED[q]}: ${c.answers[q] ?? 'not answered'}`).join('; ');
  return `Fire drill result: ${drillResult(c).words} The server was dark from ${clockTime(c.darkAt)} and back at ${clockTime(c.backAt)}${back}. His answers, each a tap on Yes or No: ${said}. They are what he saw, not something the server measured; they approve nothing and answer nothing else.`;
}

// The Feed's lines. `device` is the paired device's name.
export const feedStart = ({ device, darkAt, until, notReady = [] }) => `Fire drill started with Face ID on ${device}: JarvisOS goes dark at ${clockTime(darkAt)} for ${minutes(until - darkAt)} minutes and comes back by itself.${readyOf(notReady).length > 0 ? ` A practice run: ${list(readyOf(notReady).map(k => NOT_READY[k]))}.` : ''}`;
export const feedOff = ({ why }) => `Fire drill called off before JarvisOS went dark: ${own(OFF_WHY, why) ? OFF_WHY[why] : 'it could not start'}.`;
export const feedResult = d => `Fire drill: ${drillResult(d).words}`;
