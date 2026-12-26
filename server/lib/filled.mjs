// "Used it all?" (NEXT §208): how full each session was as it ended, and for how long the agents
// stood idle, and why. It reads and counts. It starts nothing, holds nothing and tells nobody.
//
// How full: from the usage history the server keeps anyway (history.mjs), so nothing new is
// stored for it. A session's end is the last reading of its window, and it counts only when it was
// taken near that end; one that wasn't is unknown (null), never a guess and never 0.
//
// Idle: at each pass of the proactive check (lib/proactive.mjs, every 5 minutes) the minutes since
// the pass before go under one fixed word. `busy` is IDLE.builds builds or more, counted as the
// idle check counts them (reviews and helpers are no builds); every other word is the reason that
// check gives for the moment (REASON_OF). Fewer than that many builds is what "idle" means here,
// whatever higher count the session's pace asks for (paceFloor).
// - A pass that can't tell how many builds run adds nothing, and so does a stretch of more than
//   SPAN_MAX_MS with no pass (the server was down, a kill file stopped the check). What a day has
//   too few minutes for is said as `missing`, never counted as busy or idle.
// - Kept in server/data/filled.json (gitignored): the time of the last pass, and for each of the
//   last FILLED_DAYS days whole minutes under those words. Nothing else: no run, no agent, no
//   item. Written whole and atomically (lib/reminders.mjs); one that can't be read as written is
//   set aside as filled.json.damaged and the count starts again.
// - config's `filled: { "ledger": false }` turns the count off; the session ends stay.
import { localDay } from './put-off.mjs';
import { limitsOf, MAX_ROLLOVER_LATENESS_MS, MIN_PLAUSIBLE_WINDOW_MS, RESET_DROP_PCT } from './pace.mjs';
import { ruleFor } from './limit-warnings.mjs';
import { idleCheck, buildsLive } from './proactive.mjs';
import { IDLE } from './proactive-text.mjs';

const MIN = 60e3, DAY_MS = 24 * 60 * MIN;
export const FILLED_DAYS = 8;           // today and the seven before it
export const SPAN_MAX_MS = 12 * MIN;    // one missed pass is bridged, two are not
export const FILLED_FILE_MAX_BYTES = 16 * 1024;
const VERSION = 1;
const DAY_MINUTES_MAX = 25 * 60;        // the day the clocks go back
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = v => typeof v === 'number' && Number.isFinite(v);

// The words the minutes go under. The page's words for them are web/src/lib/orbit/filled.js's, and
// web/test/orbit-filled.test.js holds the two together. A new reason: add it here and there, and
// its state to REASON_OF; a state with no word yet counts under `other`, so the sum holds.
// `night` is no reason any more: the session had a lower stop at night until 2026-12-26. The word
// stays while the file may hold a day counted under it (FILLED_DAYS) and can go after that, here,
// in the page's words and in the README's table.
export const REASONS = Object.freeze(['card', 'session', 'night', 'week', 'nothing', 'room', 'quiet', 'off', 'unread', 'other']);
export const BUSY = 'busy';
const KEYS = Object.freeze([BUSY, ...REASONS]);

// idleCheck's states. `idle` is a room with work and usage to spare, and then the idle rule's own
// state says whether the wake-up was free to ask.
const REASON_OF = Object.freeze({
  'approval-wait': 'card',        // the lead's own approval card
  'week-high': 'week',
  'usage-not-current': 'unread',  // the limits, or the board
  'board-unreadable': 'unread',
  'no-work': 'nothing'            // no open item without a question for the owner
});
const RULE_OF = Object.freeze({ 'quiet-hours': 'quiet', killed: 'off', off: 'off' });

// What the minutes up to `now` go under: BUSY, one of REASONS, or null when nobody can tell how
// many builds run. The readings are the pass's own (idleCheck); `rule` is the idle rule's state.
export function reasonNow({ sessions, usage, todos, approvals = [], rule = null, now }) {
  const builds = buildsLive(sessions);
  if (builds === null) return null;
  if (builds >= IDLE.builds) return BUSY;
  const found = idleCheck({ sessions, usage, todos, approvals, now });
  if (found.state === 'session-high') return 'session';
  if (found.state === 'idle') return Object.hasOwn(RULE_OF, rule ?? '') ? RULE_OF[rule] : 'room';
  return Object.hasOwn(REASON_OF, found.state) ? REASON_OF[found.state] : 'other';
}

// ---- days, by this machine's calendar ----

const dayStart = (day, plus = 0) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d + plus).getTime(); };
export const dayBefore = (day, n = 1) => localDay(dayStart(day, -n) + 12 * 60 * MIN);

// `minutes` from `from` on, as [[day, minutes]]: a span over midnight belongs to both days.
export function spread(from, minutes) {
  const out = [];
  let t = from, left = minutes;
  while (left > 0) {
    const day = localDay(t), next = dayStart(day, 1);
    const n = Math.min(left, Math.round((next - t) / MIN));
    if (n > 0) { out.push([day, n]); left -= n; t += n * MIN; }
    // Within half a minute of midnight: the rest is the next day's.
    if (left > 0 && t < next) t = next;
  }
  return out;
}

// ---- how full each session was ----

// A session window is hours long. A reading that prints a reset further off than this was misread.
const RESET_FAR_MS = DAY_MS;

// Every session that has ended in `records` (ascending `t`, as the store keeps them), oldest first:
// { ends: [{ at, pct }], gaps: [[from, to]] }. `pct` is null when the last reading was too far from
// the end to stand for it; `gaps` are the stretches of more than MAX_ROLLOVER_LATENESS_MS with no
// reading of the session, the last one up to `now`.
// - One window's readings print one reset, give or take a minute (pace.mjs). A later reset, or no
//   reset at all, is the next reading after its end. An earlier one is an old answer, passed over.
// - A reset before its printed time (a new window early, or the percent falling on the same reset)
//   ends the window at the reading that shows it.
export function sessionEnds(records, now) {
  const seen = [];
  for (const r of Array.isArray(records) ? records : []) {
    if (!finite(r?.t) || r.t > now) continue;
    const l = limitsOf(r).find(x => ruleFor(x?.label)?.name === 'session');
    if (!l || !finite(l.pct)) continue;
    const reset = Date.parse(l.resetsAt ?? '');
    if (finite(reset) && reset - r.t > RESET_FAR_MS) continue;
    seen.push({ t: r.t, pct: l.pct, reset: finite(reset) ? reset : null });
  }
  const near = ms => Math.abs(ms) <= MAX_ROLLOVER_LATENESS_MS;
  const same = (a, b) => Math.abs(a.reset - b.reset) <= MIN_PLAUSIBLE_WINDOW_MS && a.pct - b.pct <= RESET_DROP_PCT;
  const ends = [], gaps = [];
  let cur = null, last = null; // the open window's newest reading; the one closed last, with its `end`
  const close = next => {
    const early = next !== null && next.t < cur.reset;
    ends.push({ at: early ? next.t : cur.reset, pct: near(cur.reset - cur.t) || (early && near(next.t - cur.t)) ? cur.pct : null });
    last = cur;
    cur = null;
  };
  for (const [i, s] of seen.entries()) {
    if (i > 0 && !near(s.t - seen[i - 1].t)) gaps.push([seen[i - 1].t, s.t]);
    if (cur && s.reset !== null) {
      if (same(cur, s)) { if (s.t <= cur.reset) cur = { ...s, reset: Math.max(s.reset, cur.reset) }; continue; }
      if (s.reset < cur.reset - MIN_PLAUSIBLE_WINDOW_MS) continue;
    }
    if (cur) close(s);
    if (s.reset === null) continue;
    if (last && s.t < last.reset && same(last, s)) ends.pop(); // one reading printed no reset: it goes on
    else if (last && s.reset <= last.reset + MIN_PLAUSIBLE_WINDOW_MS && !(s.pct < last.pct)) continue; // the one that is over
    cur = s;
  }
  if (cur && cur.reset <= now) close(null);
  if (seen.length > 0 && !near(now - seen.at(-1).t)) gaps.push([seen.at(-1).t, now]);
  return { ends, gaps };
}

// config.filled = { "ledger": false } turns the idle count off. Anything else leaves it on.
export function readFilledConfig(config) {
  const raw = config?.filled;
  if (raw === undefined || raw === null) return { ledger: true, problems: [] };
  if (!isObject(raw) || (raw.ledger !== undefined && typeof raw.ledger !== 'boolean')) return { ledger: true, problems: ['filled must be { "ledger": true or false }; the idle count stays on'] };
  return { ledger: raw.ledger !== false, problems: [] };
}

// `store` is lib/reminders.mjs's createReminderFile over data/filled.json, or null with the count
// off. `history(from)` gives the usage readings since a time: { ok, readings }.
export function createFilled({ store = null, history, now = Date.now, log = line => console.log(line) }) {
  let at = null;           // up to when the minutes are counted
  let days = new Map();    // day -> Map(word -> minutes), the oldest first
  let fileSaid = false;
  let writing = false;     // one write at a time; what is counted meanwhile goes with the next
  let behind = false;      // the file is behind the counts
  let slowSaid = false;

  const plain = () => ({ v: VERSION, at, days: Object.fromEntries([...days].map(([d, m]) => [d, Object.fromEntries(m)])) });
  const valid = raw => raw.v === VERSION && (raw.at === null || finite(raw.at)) && isObject(raw.days)
    && Object.entries(raw.days).every(([d, m]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && localDay(dayStart(d)) === d && isObject(m)
      && Object.entries(m).every(([k, n]) => KEYS.includes(k) && Number.isInteger(n) && n >= 1 && n <= DAY_MINUTES_MAX));

  async function load() {
    if (!store) return;
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    if (!valid(raw)) {
      log('filled: the idle count\'s file could not be read as written; it is set aside and the count starts again');
      try { await store.setAside(); } catch { /* the next write replaces it */ }
      return;
    }
    at = raw.at;
    days = new Map(Object.keys(raw.days).sort().map(d => [d, new Map(Object.entries(raw.days[d]))]));
  }

  // One pass of the proactive check: its readings, as reasonNow takes them.
  async function pass(readings) {
    if (!store) return;
    const t = readings.now, today = localDay(t);
    const minutes = at === null ? 0 : Math.floor((t - at) / MIN);
    const counts = at !== null && t >= at && t - at <= SPAN_MAX_MS;
    if (counts && minutes === 0) return;
    const why = counts ? reasonNow(readings) : null;
    if (why !== null) for (const [day, n] of spread(at, minutes)) {
      const m = days.get(day) ?? new Map();
      m.set(why, Math.min(DAY_MINUTES_MAX, (m.get(why) ?? 0) + n));
      days.set(day, m);
    }
    // The seconds over a whole minute stay for the next pass, so none are lost.
    at = counts ? at + minutes * MIN : t;
    if (!days.has(today)) days.set(today, new Map());
    const oldest = dayBefore(today, FILLED_DAYS - 1);
    days = new Map([...days].filter(([d]) => d >= oldest && d <= today).sort(([a], [b]) => a.localeCompare(b)));
    behind = true;
    await save();
  }

  // The counts on disk. Never two writes at once: a pass that comes while one is still under way
  // (a disk that doesn't answer) leaves its minutes in memory, and that write's end takes them along.
  async function save() {
    if (writing) {
      if (!slowSaid) log('filled: the idle count\'s file is still being written since the pass before; it is kept in memory until that ends');
      slowSaid = true;
      return;
    }
    writing = true;
    try {
      while (behind) {
        behind = false;
        await store.write(plain());
      }
      fileSaid = false;
      slowSaid = false;
    } catch (err) {
      behind = true;
      if (!fileSaid) log(`filled: the idle count's file could not be written (${err?.code ?? err?.name ?? 'error'}); it is kept in memory until it can be`);
      fileSaid = true;
    } finally {
      writing = false;
    }
  }

  // A day's idle count, null for a day from before it began: { reasons: { word: minutes }, busy,
  // missing }. The three add up to the day so far, but for a day the machine's clock was set back
  // in: the time it lived through twice is counted twice.
  function idleOf(day, today, t) {
    const first = days.keys().next().value;
    if (first === undefined || day < first) return null;
    const m = new Map(days.get(day) ?? []);
    const busy = m.get(BUSY) ?? 0;
    m.delete(BUSY);
    // Today is judged up to the last pass, unless the passes have stopped.
    const until = day !== today ? dayStart(day, 1) : at !== null && at <= t && t - at <= SPAN_MAX_MS ? Math.max(at, dayStart(day)) : t;
    const all = Math.round((until - dayStart(day)) / MIN);
    return { reasons: Object.fromEntries(REASONS.filter(k => m.has(k)).map(k => [k, m.get(k)])), busy, missing: Math.max(0, all - busy - [...m.values()].reduce((a, b) => a + b, 0)) };
  }

  // For the page: { builds, history, days: [{ day, sessions: [percent or null], unread, idle }] },
  // today first. `builds` is the count under which the agents are idle; `history` false when the
  // usage history could not be read or written whole; `unread` a day's minutes without a reading.
  function view() {
    const t = now(), today = localDay(t);
    const { ok, readings } = history(dayStart(dayBefore(today, FILLED_DAYS)));
    const { ends, gaps } = sessionEnds(readings, t);
    const firstAt = readings.length > 0 ? readings[0].t : Infinity;
    const out = [];
    for (let n = 0; n < FILLED_DAYS; n++) {
      const day = dayBefore(today, n), from = dayStart(day), to = Math.min(t, dayStart(day, 1));
      const idle = idleOf(day, today, t);
      if (to <= firstAt && idle === null) break; // from before anything was kept
      const unread = [[-Infinity, firstAt], ...gaps].reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);
      // One that ends at midnight is the evening's.
      out.push({ day, sessions: ends.filter(e => e.at > from && e.at <= to).map(e => (e.pct === null ? null : Math.floor(e.pct))), unread: Math.round(unread / MIN), idle });
    }
    return { builds: IDLE.builds, history: ok === true, days: out };
  }

  return { load, pass, view };
}
