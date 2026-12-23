// Not now on a Needs you card (board f4d73848): a question of the board's put away until a
// morning, 07:00 on the Mac that serves this page. The server keeps it, judges every tap and
// has all the rules (server/lib/put-off.mjs); this file says which days to offer, takes what is
// put off out of the list, and words it. Plain functions, checked by
// web/test/orbit-put-off.test.js; lastDay is held to the server's by server/test/put-off.test.mjs.
import { dayNumber } from '../due.js';
import { cardTitle, PRIORITIES, rank } from './board.js';

const DAY = 86400000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const PRINT = /^[a-f0-9]{64}$/;
export const BACK_HOUR = 7;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const dayOf = n => new Date(n * DAY).toISOString().slice(0, 10);
// A real calendar day as its number, or null ("2026-02-30" is none).
const realDay = s => { const n = dayNumber(s); return n !== null && dayOf(n) === s ? n : null; };
const weekday = n => (((n % 7) + 7) + 4) % 7; // 1970-01-01 was a Thursday

// ---- what the server says ----

// GET /api/answers's `putOff`, checked field by field: { today, days, items } with the items by
// id, or null for a server from before Not now. One entry that is not whole hides nothing.
export function cleanAway(raw) {
  if (!isObject(raw) || realDay(raw.today) === null || !Number.isInteger(raw.days) || !Array.isArray(raw.items)) return null;
  const items = {};
  for (const e of raw.items) {
    if (!isObject(e) || typeof e.item !== 'string' || typeof e.shown !== 'string' || !PRINT.test(e.shown) || realDay(e.until) === null || !Number.isFinite(e.back) || typeof e.due !== 'string' || !(e.priority === '' || PRIORITIES.includes(e.priority))) continue;
    items[e.item] = { shown: e.shown, until: e.until, back: e.back, due: e.due, priority: e.priority };
  }
  return { today: raw.today, days: raw.days, items };
}

// The due date with its time, as the server words it.
export const dueOf = t => (realDay(t?.due) === null ? '' : `${t.due}${HHMM.test(t?.ask?.time ?? '') ? ` ${t.ask.time}` : ''}`);

// Whether an item is put off now, by the server's last word and the board as this page has it,
// whichever is newer: a higher priority, a new due date or its morning brings it back here at
// once, and so does another wording. `print` is its question's hash, undefined for the moment it takes to
// make one: the server matched it, so its word stands then.
export function isAway(away, t, print, now) {
  const e = isObject(away?.items) && Object.hasOwn(away.items, t?.id) ? away.items[t.id] : null;
  if (e === null || now >= e.back || t.priority === 'P0' || rank(t.priority) < rank(e.priority)) return false;
  const due = dueOf(t);
  return (due === '' || due === e.due) && (print === undefined || print === null || print === e.shown);
}

// The board's items without the ones put off, and those, the soonest back first, for the
// folded line. `state` is the answer desk's, `ask(t)` an item's question as it hashes it. One
// that waits on his own words can't be put off, also when it was a question he had put off. One in
// `keep` (its reminder is due; reminders.js) stays in the list until he is done with that.
export function splitAway(items, state, ask, now, keep = null) {
  const all = Array.isArray(items) ? items : [];
  if (state?.can !== true || !state.away) return { here: all, away: [] };
  const out = all.filter(t => t && t.lane !== 'done' && isObject(t.ask) && t.ask.kind !== 'word' && !keep?.has(t.id) && isAway(state.away, t, state.prints[ask(t)], now));
  if (out.length === 0) return { here: all, away: [] };
  return {
    here: all.filter(t => !out.includes(t)),
    away: out.map(t => ({ item: t.id, title: cardTitle(t).text || '(no text)', until: state.away.items[t.id].until, back: state.away.items[t.id].back })).sort((a, b) => a.back - b.back)
  };
}

// ---- the days to offer ----

// The last day an item may be put off to, or null when it can't be: a P0, one due today or
// overdue, or due before the hour of the next morning it could come back.
export function lastDay(t, today, days) {
  const now = realDay(today), due = realDay(t?.due);
  if (t?.priority === 'P0' || now === null) return null;
  const early = due !== null && HHMM.test(t?.ask?.time ?? '') && Number(t.ask.time.slice(0, 2)) < BACK_HOUR;
  const last = due === null ? now + days : Math.min(now + days, due - (early ? 1 : 0));
  return last <= now ? null : dayOf(last);
}

// "Thu, Dec 24": the day beside every word like Tomorrow, since that is what is sent.
export function shortDay(day) {
  const n = realDay(day);
  return n === null ? '' : `${WEEKDAYS[weekday(n)].slice(0, 3)}, ${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8))}`;
}

// What Not now offers for a card's `later` (waiting.js: its due, time and P0): the days with a
// button, and the first and last the date box takes. Null when it can't be put off. `away` is
// cleanAway's: the days count from the Mac's own, not this device's.
export function dayChoices(t, away) {
  const last = away ? lastDay(t, away.today, away.days) : null;
  if (last === null) return null;
  const now = realDay(away.today), end = realDay(last);
  const next = day => now + (((day - weekday(now)) + 7) % 7 || 7);
  const quick = [{ label: 'Tomorrow', n: now + 1 }, { label: 'Saturday', n: next(6) }, { label: 'Monday', n: next(1) }]
    .filter((c, i) => c.n <= end && (i === 0 || c.n !== now + 1)).sort((a, b) => a.n - b.n)
    .map(c => ({ label: c.label, until: dayOf(c.n), day: shortDay(dayOf(c.n)) }));
  return { quick, min: dayOf(now + 1), max: last };
}
export const inRange = (day, choices) => realDay(day) !== null && day >= choices.min && day <= choices.max;

// ---- the words ----

export const BACK_WORDS = '7 in the morning';
export const NO_NOT_NOW = 'with the JarvisOS server\'s next restart.';
export const awayLine = n => `Put off · ${n}`;
