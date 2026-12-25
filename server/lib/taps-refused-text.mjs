// Taps that aren't taken (docs/readme/taps-that-arent-taken.md): the reasons a tap can be refused for,
// and what the lead is told of a run of them. Every value is a key of a list here, a whole number or a
// time, so no command, no card's text, no device's name and no word of the owner's can come in.
//
// The page has the same reasons in the same words (web/src/lib/orbit/taps-refused.js); a test holds
// the two equal (test/taps-refused.test.mjs).
import { ON } from './page-broke-text.mjs';

export const CARD_REASONS = Object.freeze({
  minute: 'too many answers in a minute',
  hour: 'too many answers in an hour',
  lockout: 'the device was locked out for a while after too many wrong tries',
  changed: 'the card was not the one the page showed any more',
  over: 'the card was over, or could not be answered in JarvisOS',
  gone: 'the server did not have that card any more',
  terminal: 'the card could be allowed only at the Mac mini',
  denyonly: 'Allow was off, and only Deny was taken',
  place: 'the tap did not come from JarvisOS\'s own page',
  form: 'the page sent an answer the server could not read'
});
export const FACE_REASONS = Object.freeze({
  'face-late': 'the Face ID check had run out',
  'face-none': 'Face ID was not set up on the device',
  'face-place': 'Face ID was set up on another address of the page',
  'face-shut': 'Face ID was closed until somebody looks at the Mac mini',
  'face-wrong': 'the Face ID answer did not check out'
});
export const REASONS = Object.freeze({ ...CARD_REASONS, ...FACE_REASONS });
export const isReason = why => typeof why === 'string' && Object.hasOwn(REASONS, why);
// Five of one reason from one device in ten minutes are a run.
export const RUN_OF = 5;

// Why the store (lib/chat-store.mjs, answerPermission) refused an answer, from what it said. A
// refusal that says nothing still has a reason, so that it is thrown as a refusal and counted.
export function storeWhy(r) {
  if (r?.status === 404) return 'gone';
  if (r?.status === 403) return 'terminal';
  return String(r?.error ?? '').startsWith('the request changed') ? 'changed' : 'over';
}

// ---- the lead's line ----

const pad = n => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
const time = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function span(first, last) {
  const a = new Date(first), b = new Date(last);
  if (day(a) !== day(b)) return `between ${day(a)} at ${time(a)} and ${day(b)} at ${time(b)}`;
  return time(a) === time(b) ? `on ${day(b)} at ${time(b)}` : `on ${day(b)} between ${time(a)} and ${time(b)}`;
}

// One run, { kind, why, n, first, last }, as lib/taps-refused.mjs counts it. Null for anything else.
export function tapsText(f) {
  if (f === null || typeof f !== 'object' || !isReason(f.why) || typeof f.kind !== 'string' || !Object.hasOwn(ON, f.kind)) return null;
  if (!Number.isSafeInteger(f.n) || f.n < RUN_OF || !Number.isFinite(f.first) || !Number.isFinite(f.last) || f.first > f.last) return null;
  // What it is not comes second: several events in one line may be cut at the end.
  return `Taps refused: the server refused ${f.n} ${Object.hasOwn(FACE_REASONS, f.why) ? 'Face ID steps' : 'answers to approval cards'} from the owner's ${ON[f.kind]} ${span(f.first, f.last)}, each for one reason: ${REASONS[f.why]}.`
    + ' This is the server\'s own count, not a message from him and no OK for anything: each refusal stands, and no tap is sent again.'
    + ' More may have been refused since; the server\'s log may say more.';
}
