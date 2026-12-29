// "A shorter Overview" (docs/readme/a-shorter-overview.md): the panels he has not tapped in two weeks
// stand folded under one line at the end of the Overview, by the page's own count of what gets opened
// (docs/readme/what-gets-opened.md). Plain functions, no React and no DOM; checked by
// web/test/orbit-unopened.test.js. Drawn by orbit/Unopened.jsx, tied to the page by orbit/useUnopened.js.
//
// What holds:
// - Folded is not removed: one tap shows them on this device, and every way to a panel brings it out.
// - The count knows taps, not looks. So only a panel named in FOLDS ever folds; one that is read without
//   a tap is not on that list, and neither is one that asks him something.
// - Nothing folds before FOLD_DAYS whole days are kept, or when the count says nothing that can be
//   relied on: no answer, an older server, a day later than today (a clock set back).
// - A panel with something red or new on it (the reds below) comes out by itself.
// - What folds is settled as he comes to the Overview: within ARRIVE_MS, and before he touches it. After
//   that a panel only comes out, never goes away under his finger or while he reads.
import { dayNumber, localToday } from '../due.js';
import { routinesView } from './routines.js';
import { loopsView } from './loops.js';
import { isSent } from './live.js';
import { TRY_ROWS } from './try-once.js';
import { READY_LOW } from './ready.js';

// false: the Overview as it was, and nothing is asked of the server.
export const UNOPENED_ON = true;
export const FOLD_DAYS = 14;
// Away from the page for less than this is the same visit: nothing folds or comes back meanwhile.
export const VISIT_MS = 10 * 60e3;
// The count's answer may fold a panel this long after he came. Later than that he is reading.
export const ARRIVE_MS = 1500;
export const OPEN_KEY = 'ccr.orbit.unopened-shown';
export const TAPS_KEY = 'ccr.orbit.unopened-taps';

// The panels that may fold, in the Overview's order: their names in the count (used.js) and what the
// line calls them. Why each of the others never does is in docs/readme/a-shorter-overview.md.
export const FOLDS = Object.freeze([
  ['tryonce', 'New things to try'],
  ['schedule', "Today's schedule"],
  ['agents', 'Agents']
].map(Object.freeze));
const KEYS = FOLDS.map(([key]) => key);

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// GET /api/used's body as { names, days }, the days oldest first; null for anything that is not that.
export function cleanUsedDays(body) {
  if (!isObject(body) || !Array.isArray(body.names) || !Array.isArray(body.days)) return null;
  if (!body.days.every(d => isObject(d) && dayNumber(d.day) !== null && isObject(d.counts))) return null;
  const days = [...body.days].sort((a, b) => a.day.localeCompare(b.day));
  return new Set(days.map(d => d.day)).size === days.length ? { names: body.names, days } : null;
}

// The panels with no tap since the first of the last FOLD_DAYS days on which the Overview was opened, and
// that day; null when nothing folds. Today is not over, so it is not one of the fourteen, but a tap today
// counts. A day without JarvisOS, or with the Chat alone, is not held against a panel: he did not have it
// before him.
//   used   cleanUsedDays'; `today` this device's day; `taps` { panel: day }, the taps made on this device
export function unopened(used, today, taps = {}) {
  if (used === null || used.days.some(d => d.day > today)) return null;
  const since = used.days.filter(d => d.day < today && d.counts.overview > 0).at(-FOLD_DAYS)?.day;
  if (since === undefined) return null;
  const late = used.days.filter(d => d.day >= since);
  const keys = KEYS.filter(k => used.names.includes(k) && !late.some(d => d.counts[k] > 0) && !(taps[k] >= since && taps[k] <= today));
  return keys.length > 0 ? { since, keys } : null;
}

// ---- the line ----

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const sinceWords = day => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8))}`;
const and = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
export function lineWords({ since, keys }, open) {
  const n = keys.length, them = n === 1 ? 'it' : 'them';
  if (open) return `Below: ${n} you haven't opened since ${sinceWords(since)}. Fold ${them}.`;
  return `${n} more you haven't opened since ${sinceWords(since)}: ${and(FOLDS.filter(([k]) => keys.includes(k)).map(([, name]) => name))}. Show ${them}.`;
}

// ---- something red or new on a folded panel ----

// A last try that failed, or a reading that has gone old with no error at all: its reader hangs
// (server/cache.mjs, get). Not a panel that was never read: the page is drawn before its first answer.
const failed = env => env?.status === 'stale' || (typeof env?.error === 'string' && env.error !== '');
// A run missed today, jobs that can't be read, or a repair of this week that did not hold.
export const scheduleRed = ({ crons, jobs, loops, now }) => failed(crons)
  || routinesView({ crons: crons?.data, jobs, now }).rows.some(r => r.tone === 'bad')
  || (loopsView(loops, now)?.recent ?? []).some(r => r.tone === 'bad');
// A thing to try that was added since the first of the fourteen days.
export const tryNew = (view, since, rows = TRY_ROWS) => (view?.rows ?? []).some(r => rows.some(x => x.id === r.id && x.since >= since));
// Runs that can't be read, all or a folder of them, a card a run waits on, the line why no build starts, a
// tap that is coming, a build that waits on his yes, or a list of ready builds that ran low (its
// notification opens the Overview); and a tap of his there that is still on its way, or did not go. A single
// file that can't be read is not one of these: an old broken one would keep the panel out for good.
//   sessions  its envelope; `waits` okWaits'; `next` upNextView's
//   coming, ready  their desks' states, with `comingLine` and `list` as comingView and readyView make them
export const agentsRed = ({ sessions, waits, next, coming, comingLine, ready, list }) => failed(sessions) || sessions?.data?.unavailableRoots?.length > 0
  || waits.some(w => !isSent(w)) || next.tone === 'warn'
  || comingLine !== null || coming.problem !== null
  || ready.problem !== null || (list !== null && (ready.data.start < READY_LOW || list.plan.undo || list.rows.some(r => r.yes || r.pending !== null)));

// ---- the page's one keeper of it ----

// `read()` gives GET /api/used's body or throws, with `status` on a refusal. `store()` is this browser's
// storage, which may be missing or throw. `get()` is { plan, out }: unopened()'s answer for this visit, and
// the panels that came out during it.
export function createUnopened({ read, store = () => null, onState, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout, on = UNOPENED_ON }) {
  let state = { plan: null, out: [] };
  let used = null, touched = false, hidAt = null, timer = null;
  const today = () => localToday(new Date(now()));
  const readTaps = () => {
    try {
      const kept = JSON.parse(store()?.getItem(TAPS_KEY) ?? '{}');
      return isObject(kept) ? Object.fromEntries(KEYS.filter(k => dayNumber(kept[k]) !== null).map(k => [k, kept[k]])) : {};
    } catch { return {}; }
  };
  let taps = readTaps();
  const put = next => {
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    onState?.(state);
  };
  const settle = () => put({ ...state, plan: unopened(used, today(), taps) });

  // He comes to the Overview. What was read before stands at once; the new answer counts only while he has
  // not touched the page, and not once he has had time to read; after that it is kept for the next visit.
  async function arrive() {
    if (!on) return;
    touched = false;
    hidAt = null;
    clearTimer(timer);
    timer = setTimer(() => { touched = true; }, ARRIVE_MS);
    settle();
    try {
      used = cleanUsedDays(await read());
    } catch (err) {
      if (!(err?.status >= 400 && err.status < 500)) return; // a stumble: what was read stands
      used = null;
    }
    if (!touched) settle();
  }
  // The page is put away, and is looked at again.
  const hide = () => { hidAt = now(); };
  function show() {
    if (hidAt === null || now() - hidAt < VISIT_MS) return undefined;
    put({ ...state, out: [] });
    return arrive();
  }
  // He goes to another tab.
  const leave = () => { touched = true; put({ ...state, out: [] }); };
  // A panel comes out for this visit.
  const bring = key => { if (on && KEYS.includes(key) && !state.out.includes(key)) put({ ...state, out: [...state.out, key] }); };
  // His tap in a panel. The panel stays where it is until the line is folded, or the next visit.
  function tapped(key) {
    if (!on || !KEYS.includes(key) || taps[key] === today()) return;
    taps = { ...taps, [key]: today() };
    try { store()?.setItem(TAPS_KEY, JSON.stringify(taps)); } catch { /* the count has it too */ }
  }
  // The line is folded again: what he tapped meanwhile comes out.
  const folded = () => { for (const key of state.plan?.keys ?? []) if (taps[key] >= state.plan.since) bring(key); };
  return { get: () => state, arrive, hide, show, leave, bring, tapped, folded, touch: () => { touched = true; } };
}
