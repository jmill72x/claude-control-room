// What went without him today: the words of the one folded line on the Overview and of what stands
// under it. The counts and the standing words are the server's (server/lib/without.mjs); a word's
// Stop is the route that word already has (orbit/Without.jsx). Plain functions, checked by
// web/test/orbit-without.test.js. Nothing here gives a word.
//
// What could not be read is left out and never drawn as a zero, and nothing found is not said
// either: with nothing to tell there is no line. What landed stands in a sentence of its own,
// because the server sees that it landed, and not on whose word.
import { clock } from './page.js';
import { dayTime } from './day-times.js';
import { DAY_STOPPED, STOPPED } from './let-in.js';
import { ENDED } from './keep-building.js';

// How often the page asks while it is in view.
export const WITHOUT_POLL_MS = 2 * 60e3;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = Number.isFinite;
const whole = n => Number.isInteger(n) && n >= 0;
const ID = /^[0-9a-f]{16}$/;
const joined = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const n = (part, one, many) => `${part.part === true ? 'at least ' : ''}${plural(part.n, one, many)}`;
const found = part => isObject(part) && part.state === 'ok' && whole(part.n) && part.n > 0;
const upper = s => `${s[0].toUpperCase()}${s.slice(1)}`;
const hour = h => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;

export const LANDED_SAYS = 'JarvisOS sees that they landed, not on whose word.';
export const AT_THE_MAC = 'This one is set at the Mac mini: Jarvis can change it, on your word.';
// What the page says once a word is stopped, by its key: that one alone, since another that lets
// updates in may still stand.
export const STOPPED_SAYS = Object.freeze({
  day: 'Stopped: this no longer lets updates in by day.',
  night: 'Stopped: this no longer lets updates in for the night.',
  keep: 'Stopped: Keep building is off.'
});
// Why a yes ended by itself, by the server's keys: the day's has some of its own, first as on its line
// (let-in.js, dayLine).
const REASONS = { day: { ...STOPPED, ...DAY_STOPPED }, night: { ...STOPPED, time: 'its night is over' }, keep: ENDED };
// It stands within a sentence, so its first letter is small, but for the one name one starts with.
const reason = (reasons, why) => {
  const r = typeof why === 'string' && Object.hasOwn(reasons ?? {}, why) ? reasons[why] : 'the Mac gave no reason';
  return r.startsWith('JarvisOS') ? r : `${r[0].toLowerCase()}${r.slice(1)}`;
};
// After a Stop that went through. `r` is the route's answer: `was: 'stopped'` when the word had ended
// by itself before the tap, with why, as this page had not read yet.
export function stoppedWords(key, r) {
  if (r?.was !== 'stopped') return r?.note ?? STOPPED_SAYS[key];
  return `It had already ended by itself: ${reason(REASONS[key], r.why)}. To turn it on again, use Switches.`;
}
// After one that did not. `now`: the id that word's Stop takes after a new look, null for none.
export function notStoppedWords({ err, id, now }) {
  if (now !== null && now !== id) return 'Not stopped: it was turned on again since. Stop is now for the new one.';
  if (err?.status === 409) return 'It was already over.';
  if (!err?.status && now === null) return 'No answer came, but it is off now.';
  return `Not stopped: ${err?.status ? err.message : 'JarvisOS did not answer.'}`;
}
// The id a word's Stop takes now, and whether what was said of one ({ key, id, text }; `id`: that same,
// when it was said) still stands: not once the word was given anew.
export const stopOf = (words, key) => words.find(w => w.key === key)?.stop ?? null;
export const saidStands = (said, words) => { const now = stopOf(words, said.key); return now === null || now === said.id; };

// How often a word was used today, or null when that could not be read.
const used = (w, one, many) => (!whole(w.today) ? null : w.today === 0 ? (w.part ? null : 'None today.') : `${upper(n({ n: w.today, part: w.part }, one, many))} today.`);
const minutes = ms => { const m = Math.round(ms / 60e3); return m >= 60 && m % 60 === 0 ? plural(m / 60, 'hour', 'hours') : plural(m, 'minute', 'minutes'); };
const over = (w, reasons) => `Over${finite(w.ended.at) ? ` since ${clock(w.ended.at)}` : ''}: ${reason(reasons, w.ended.why)}.`;
const started = w => (whole(w.started) ? `${w.started === 0 ? 'No agent has' : w.started === 1 ? '1 agent has' : `${w.started} agents have`} started under it.` : null);

// One standing word: { key, name, sub, stop }, or null for one this page does not know. `stop` is
// the id its Stop takes, while it stands and has one.
function wordOf(w) {
  if (!isObject(w)) return null;
  const ended = isObject(w.ended);
  const since = !ended && finite(w.at) ? `Since ${dayTime(w.at)}.` : null;
  const row = (name, ...sub) => ({ key: w.key, name, sub: sub.filter(Boolean).join(' '), stop: !ended && typeof w.stop === 'string' && ID.test(w.stop) ? w.stop : null });
  if (w.key === 'day') return row('Updates go in by themselves, 7 AM to 11 PM', since, used(w, 'update', 'updates'), ended && over(w, REASONS.day));
  if (w.key === 'night') return row(finite(w.until) ? `Updates let in until ${clock(w.until, { short: true })}` : 'Updates let in for the night', since, used(w, 'update', 'updates'), ended && over(w, REASONS.night));
  if (w.key === 'keep') return row('Keep building until the reset', since, !ended && finite(w.until) ? `Until ${dayTime(w.until)}.` : null, started(w), ended && over(w, REASONS.keep));
  if (w.key === 'cards' && finite(w.limitMs)) return row(`A card nobody answers refuses itself after ${minutes(w.limitMs)}`, used(w, 'card', 'cards'), AT_THE_MAC);
  if (w.key === 'nightcards' && finite(w.limitMs)) {
    const hours = Array.isArray(w.hours) && w.hours.length === 2 && w.hours.every(whole) ? `From ${hour(w.hours[0])} to ${hour(w.hours[1])}` : 'At night';
    return row(`${hours}, with nobody at JarvisOS, it does after ${minutes(w.limitMs)}`, used(w, 'card', 'cards'), AT_THE_MAC);
  }
  return null;
}

// The line, or null: { line, words, landed, at }. `answer` is the server's; `now` the server's time
// now, as the page works it out: once its day is over the answer is yesterday's, and is not shown.
export function withoutView(answer, now) {
  if (!isObject(answer) || !finite(answer.to) || !finite(answer.until) || !(now < answer.until)) return null;
  const { updates, refused, landed, back } = answer;
  const went = [];
  if (found(updates)) went.push(`${n(updates, 'update', 'updates')} went in by ${updates.n === 1 ? 'itself' : 'themselves'}`);
  if (isObject(updates) && updates.state === 'ok' && whole(updates.trouble) && updates.trouble > 0) went.push(`${plural(updates.trouble, 'update', 'updates')} needed a look`);
  if (found(refused)) went.push(`${n(refused, 'card', 'cards')} refused ${refused.n === 1 ? 'itself' : 'themselves'}`);
  const said = [];
  if (went.length > 0) said.push(`Without you today: ${joined(went)}.`);
  const land = found(landed) ? `${n(landed, 'change', 'changes')} landed in JarvisOS` : null;
  if (land) said.push(went.length > 0 ? `${upper(land)}.` : `Today: ${land}.`);
  if (found(back)) said.push(`JarvisOS went back to an earlier version${back.n === 1 && back.part !== true ? '' : ` ${n(back, 'time', 'times')}`}.`);
  if (said.length === 0) return null;
  const words = (Array.isArray(answer.words) ? answer.words : []).map(wordOf).filter(w => w !== null);
  return { line: said.join(' '), words, landed: land ? `${upper(land)} today. ${LANDED_SAYS}` : null, at: `Counted at ${clock(answer.to)}.` };
}

// The server's time now: its own at the answer, and how long this page has had it.
export const timeNow = ({ answer, receivedAt, now }) => (isObject(answer) && finite(answer.to) ? answer.to + Math.max(0, now - receivedAt) : null);
