// Taps that aren't taken (docs/readme/taps-that-arent-taken.md), the page's half: the line under Heads up
// for a run of refused taps. The answer carries a reason's key, never a card, a command or a device's
// name. Checked by web/test/orbit-taps-refused.test.js.
import { clock } from './page.js';

// The server's reasons in the server's words (server/lib/taps-refused-text.mjs): a test holds them equal.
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
const REASONS = { ...CARD_REASONS, ...FACE_REASONS };
const ON = { iphone: 'the iPhone', ipad: 'the iPad', mac: 'the Mac', other: 'a device' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const whole = r => isObject(r) && typeof r.why === 'string' && Object.hasOwn(REASONS, r.why) && typeof r.kind === 'string' && Object.hasOwn(ON, r.kind)
  && Number.isInteger(r.n) && r.n > 1 && Number.isFinite(r.first) && Number.isFinite(r.last) && r.first <= r.last;
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
// "7:10 AM" today, else "Dec 21, 7:10 AM".
const when = (t, now) => { const d = new Date(t); return sameDay(t, now) ? clock(t) : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${clock(t)}`; };
// "between 9:04 and 9:10 PM", or "at 9:04 PM" inside one minute.
function span(first, last, now) {
  const a = when(first, now), b = clock(last);
  if (!sameDay(first, last)) return `between ${a} and ${when(last, now)}`;
  if (clock(first) === b) return `at ${a}`;
  return `between ${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} and ${b}`;
}

// `runs` is `taps` in the answer to GET /api/proactive, the newest first: one row, for the first of
// them and how many others there are, or null with nothing to say.
export function tapsRow(runs, now) {
  const fine = Array.isArray(runs) ? runs.filter(whole) : [];
  if (fine.length === 0) return null;
  const [r, ...others] = fine;
  return {
    key: 'taps', rule: 'taps', itemId: null, stale: false, mark: '!', tone: 'bad',
    name: `${r.n} ${Object.hasOwn(FACE_REASONS, r.why) ? 'Face ID steps' : 'taps'} from ${ON[r.kind]}`,
    line: `were refused ${span(r.first, r.last, now)}: ${REASONS[r.why]}${others.length === 0 ? '' : ` · and ${others.length} other run${others.length === 1 ? '' : 's'}`}`,
    state: Number.isFinite(r.told) ? `Jarvis was told at ${when(r.told, now)}` : Number.isFinite(r.heard) ? `Jarvis was told of this reason at ${when(r.heard, now)}` : 'Jarvis is not told'
  };
}
