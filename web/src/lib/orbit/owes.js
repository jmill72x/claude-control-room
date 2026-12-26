// "Jarvis owes you" (single-pane build 45; server/lib/owes.mjs has the rules): what he said he would tell
// the owner, as a short list on the Overview, and the one line of This morning about the late ones. Plain
// functions, checked by web/test/orbit-owes.test.js; Owes.jsx draws them and useOwes.js reads them.
// Nothing here writes or closes one. A list that is empty or can't be read shows nothing, and it is never
// said that nothing is owed: it holds only what was written down.
import { clockWords, dayTime, MIN } from './day-times.js';
import { localToday } from '../due.js';

export const OWES_POLL_MS = 60e3;
export const OWES_TIMEOUT_MS = 10e3;
export const REST_MS = 10 * MIN;      // after a refusal: not paired, or a server from before this
export const OLD_MS = 10 * MIN;       // what was read longer ago than this is not said
export const SHOWN = 4;               // more than this stand behind "Show all"
export const HEADING = 'Jarvis owes you';
const MORNING_HOUR = 7;               // late by then, and This morning says so
const LABEL_MAX = 80;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => Number.isSafeInteger(v) && v > 0 && !Number.isNaN(new Date(v).getTime());
const ID = /^[0-9a-f]{8}$/;
const label = v => typeof v === 'string' && v !== '' && v.length <= LABEL_MAX;
const WHEN = Object.freeze({ run: 'when an agent’s run ends', item: 'when an item on the board is done', update: 'when JarvisOS is updated' });
const LATE = Object.freeze({ quiet: 'the run it waits on went quiet', trouble: 'the run it waits on ended with trouble', long: 'it has waited 13 days, and goes from here after 14', 'gone run': 'the run it waits on can’t be found', 'gone item': 'the board item it waits on is gone' });

const openOf = e => (isObject(e) && ID.test(e.id) && label(e.label) && time(e.saidAt) && (e.at === null || time(e.at)) && (e.on === null || Object.hasOwn(WHEN, e.on)) && (e.late === null || (isObject(e.late) && time(e.late.at)))
  ? { id: e.id, label: e.label, saidAt: e.saidAt, at: e.at, on: e.on, late: e.late === null ? null : { at: e.late.at, why: String(e.late.why) } } : null);
const droppedOf = d => (isObject(d) && ID.test(d.id) && label(d.label) && time(d.at) ? { id: d.id, label: d.label, at: d.at } : null);
// The server's answer, or null; an entry that isn't whole is not shown.
export function readOwes(body) {
  const o = body?.owes;
  if (!isObject(o) || !Array.isArray(o.open) || !Array.isArray(o.dropped)) return null;
  return { open: o.open.map(openOf).filter(Boolean), dropped: o.dropped.map(droppedOf).filter(Boolean) };
}

// "3:00 PM" today, "tomorrow, 9:00 AM", else "Tue, Dec 29, 9:00 AM".
function atWords(at, now) {
  const day = localToday(new Date(at)), n = new Date(now);
  if (day === localToday(n)) return clockWords(at);
  const next = localToday(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 12)), last = localToday(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1, 12));
  return day === next ? `tomorrow, ${clockWords(at)}` : day === last ? `yesterday, ${clockWords(at)}` : dayTime(at);
}
function whenWords(e, now) {
  if (e.late !== null) {
    const key = e.late.why === 'gone' ? `gone ${e.on}` : e.late.why, why = Object.hasOwn(LATE, key) ? LATE[key] : null;
    return why !== null ? `Late: ${why}.` : e.at === null ? 'Late.' : `Late: it was due ${atWords(e.at, now)}.`;
  }
  const tie = e.on === null ? null : WHEN[e.on];
  if (e.at === null) return `${tie[0].toUpperCase()}${tie.slice(1)}.`;
  if (e.at <= now) return `Due ${atWords(e.at, now)}.`;
  return tie === null ? `By ${atWords(e.at, now)}.` : `${tie[0].toUpperCase()}${tie.slice(1)}, by ${atWords(e.at, now)} at the latest.`;
}

const fresh = (kept, now) => Number.isFinite(kept.readAt) && now - kept.readAt < OLD_MS;
// The late ones first, the longest late on top; then by when each is due; then those with a tie alone, the
// oldest first.
const order = (a, b) => (a.late !== null && b.late !== null ? a.late.at - b.late.at : a.late !== null ? -1 : b.late !== null ? 1 : (a.at ?? Infinity) === (b.at ?? Infinity) ? a.saidAt - b.saidAt : (a.at ?? Infinity) - (b.at ?? Infinity));
// What to draw, or null: { rows: [{ id, label, late, sub }], dropped: [{ id, label }] }. `kept` is the
// desk's state, `now` this device's clock.
export function owesView(kept, now) {
  if (!fresh(kept, now) || kept.open.length + kept.dropped.length === 0) return null;
  const rows = [...kept.open].sort(order).map(e => ({ id: e.id, label: e.label, late: e.late !== null, sub: `${whenWords(e, now)} Said ${atWords(e.saidAt, now)}.` }));
  return { rows, dropped: kept.dropped.map(d => ({ id: d.id, label: d.label })) };
}
export const DROPPED_SAYS = 'Dropped after 14 days, and never delivered:';
export const allWords = n => `Show all ${n}`;

// This morning's line, or null: what was late before 7 AM today and still is. Before 7 it is every late one.
export function owesMorning(kept, now) {
  if (!fresh(kept, now)) return null;
  const n = kept.open.filter(e => e.late !== null && e.late.at < new Date(now).setHours(MORNING_HOUR, 0, 0, 0)).length;
  return n === 0 ? null : `${n} ${n === 1 ? 'thing' : 'things'} Jarvis owes you ${n === 1 ? 'is' : 'are'} late.`;
}

// What this page keeps of it, one for the two places that draw it. `read()` resolves to the server's body
// or throws with `status`.
export function createOwesDesk({ read, onState, now = () => Date.now(), quiet = () => false }) {
  let state = { open: [], dropped: [], readAt: null };
  let restUntil = -Infinity, turn = 0;
  const put = next => { state = next; onState(state); };
  async function load() {
    const t = now();
    if (quiet() || (t < restUntil && restUntil - t <= REST_MS)) return;
    const mine = ++turn;
    try {
      const got = readOwes(await read());
      if (mine === turn && got !== null) put({ ...got, readAt: now() });
    } catch (err) {
      if (mine !== turn) return;
      // Refused: asking again soon changes nothing, and nothing of it is known.
      if (err?.status >= 400 && err.status < 500) { restUntil = now() + REST_MS; put({ open: [], dropped: [], readAt: null }); }
    }
  }
  return { load, get: () => state };
}
