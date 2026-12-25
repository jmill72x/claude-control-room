// The day's approval cards by kind (NEXT §205): how many cards ended on each local day, and
// what each was by its own line (lib/card-line.mjs, countKey): a landing, a start of an agent,
// one that changes something, one that only reads, one that can't be told. Before bed says
// the day's numbers, and one log line says them once the day is over. Checked by
// test/card-count.test.mjs.
//
// What is kept, and nothing else: a fixed key from COUNT_KEYS and a number, for each local
// day. No card's id, no time of day, no name, no word of a command or of what a card was for:
// a key that is not on the list counts as "unknown". It counts and decides nothing: no card
// is asked, answered, held or shown differently because of it.
//
// - A card is counted once, as it ends (allowed, denied, answered elsewhere, refused or run
//   out), under the day it ends on. A card still open is in no count.
// - COUNT_DAYS days are kept; an older day leaves with the next write.
// - One line is logged for a day that is over, at the first count of a later day: keys and
//   numbers ("card-count: 2026-05-19: 17 cards: land 9, agent 5, unknown 3").
// - The file is server/data/card-count.json (gitignored), written whole and atomically
//   (lib/reminders.mjs). One that can't be read as written, or that names a day still to
//   come, is set aside as card-count.json.damaged and the count starts again; one that
//   can't be written keeps counting in memory and says so once.
import { localDay } from './put-off.mjs';

// The page's list (web/src/lib/orbit/before-bed.js) must be this one, in this order;
// web/test/orbit-card-names.test.js holds them together.
export const COUNT_KEYS = Object.freeze(['land', 'agent', 'changes', 'reads', 'unknown']);
export const COUNT_DAYS = 60;
export const VIEW_DAYS = 7;         // the days a page gets: Before bed reads the night's own
export const DAY_MAX = 9_999;       // the most one key counts in a day
export const CARD_COUNT_FILE_MAX_BYTES = 32 * 1024;
const VERSION = 1;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = n => Number.isInteger(n) && n >= 1 && n <= DAY_MAX;

// A day's line for the log: its total, then its keys in the list's order.
export function dayLine(day, counts) {
  const parts = COUNT_KEYS.filter(k => counts[k] > 0).map(k => [k, counts[k]]);
  const total = parts.reduce((sum, [, n]) => sum + n, 0);
  return `card-count: ${day}: ${total} card${total === 1 ? '' : 's'}: ${parts.map(([k, n]) => `${k} ${n}`).join(', ')}`;
}

// `store` is lib/reminders.mjs's createReminderFile over data/card-count.json.
export function createCardCount({ store, now = Date.now, log = line => console.log(line) }) {
  let days = new Map();    // day -> Map(key -> count), the oldest first
  let logged = null;       // the newest day whose line was logged
  let fileSaid = false;
  let queue = Promise.resolve();

  const plain = () => ({ v: VERSION, logged, days: Object.fromEntries([...days].map(([d, m]) => [d, Object.fromEntries(m)])) });
  // A day after today is none this server wrote: as `logged` it would hold every day's line
  // back until then, and enough of them would push today's count out.
  const past = (d, today) => DAY.test(d) && d <= today;
  const valid = (raw, today) => raw.v === VERSION && (raw.logged === null || past(raw.logged, today)) && isObject(raw.days)
    && Object.entries(raw.days).every(([d, m]) => past(d, today) && isObject(m) && Object.entries(m).every(([key, n]) => COUNT_KEYS.includes(key) && isCount(n)));

  async function load() {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    if (!valid(raw, localDay(now()))) {
      log('card-count: the count\'s file could not be read as written; it is set aside and the count starts again');
      try { await store.setAside(); } catch { /* the next write replaces it */ }
      return;
    }
    days = new Map(Object.keys(raw.days).sort().map(d => [d, new Map(Object.entries(raw.days[d]))]));
    logged = raw.logged;
  }

  async function save() {
    try {
      await store.write(plain());
      fileSaid = false;
    } catch (err) {
      if (!fileSaid) log(`card-count: the count's file could not be written (${err?.code ?? err?.name ?? 'error'}); it is kept in memory until it can be`);
      fileSaid = true;
    }
  }

  // The days that are over and have no line yet, each logged once; then the days too old to keep.
  function turn(today) {
    for (const [day, counts] of days) {
      if (day >= today || (logged !== null && day <= logged)) continue;
      log(dayLine(day, Object.fromEntries(counts)));
      logged = day;
    }
    days = new Map([...days].slice(-COUNT_DAYS));
  }

  // One card that ended, by its key. Counted in memory at once; the file follows.
  function note(key) {
    const k = COUNT_KEYS.includes(key) ? key : 'unknown';
    const today = localDay(now());
    const day = days.get(today) ?? new Map();
    day.set(k, Math.min(DAY_MAX, (day.get(k) ?? 0) + 1));
    days.set(today, day);
    days = new Map([...days].sort(([a], [b]) => a.localeCompare(b)));
    turn(today);
    queue = queue.then(save);
    return queue;
  }

  // What a page gets: the last VIEW_DAYS days that have a count, the oldest first, numbers only.
  const view = () => ({ days: [...days].slice(-VIEW_DAYS).map(([day, m]) => ({ day, counts: Object.fromEntries(m) })) });

  return { load, note, view };
}
