// The day's approval cards by kind (NEXT §205): how many cards ended on each local day, and
// what each was by its own line (lib/card-line.mjs, countKey): a landing, a start of an agent,
// one that changes something, one that only reads, one that can't be told. Before bed says
// the day's numbers, and one log line says them once the day is over. Checked by
// test/card-count.test.mjs.
//
// Beside it, who asked and for what (README "The day's cards, by who and what"): for each asker
// and each family of step (lib/card-family.mjs), how many cards ended in each way and for how
// many minutes they stood. The asker is the lead, an agent by its roster name, a subagent that
// is not on the roster, or not known; never worked out from what the card asks.
//
// What is kept, and nothing else: for each local day, fixed keys (COUNT_KEYS, ASKERS,
// FAMILIES), a roster name, and numbers. No card's id, no time of day, no word of a command or
// of what a card was for: a key that is not on the list counts as "unknown", a family that is
// not as "other", and a name the roster doesn't have as "a subagent". It counts and decides
// nothing: no card is asked, answered, held or shown differently because of it, and a kind of
// card that is always allowed is something to tell the owner, never a rule made here.
//
// - A card is counted once, as it ends (allowed, denied, answered elsewhere, refused or run
//   out), under the day it ends on. A card still open is in no count.
// - COUNT_DAYS days are kept; an older day leaves with the next write.
// - One line is logged for a day that is over, at the first count of a later day: keys and
//   numbers ("card-count: 2026-05-19: 17 cards: land 9, agent 5, unknown 3").
// - The file is server/data/card-count.json (gitignored), written whole and atomically
//   (lib/reminders.mjs). One that can't be read as written, or that names a day still to
//   come, is set aside as card-count.json.damaged and the count starts again; one that
//   can't be written keeps counting in memory and says so once. It keeps one more day: the Sunday
//   the lead last got the week's top rows (`told`; lib/card-week.mjs).
import { localDay } from './put-off.mjs';
import { FAMILIES } from './card-family.mjs';

// `false` ends the figures by who and what; the count by kind goes on, and the page words that.
export const ASKS_ON = true;
// The page's list (web/src/lib/orbit/before-bed.js) must be this one, in this order;
// web/test/orbit-card-names.test.js holds them together.
export const COUNT_KEYS = Object.freeze(['land', 'agent', 'changes', 'reads', 'unknown']);
export const COUNT_DAYS = 60;
export const VIEW_DAYS = 7;         // the days a page gets: Before bed reads the night's own
export const DAY_MAX = 9_999;       // the most one key counts in a day
// Room for COUNT_DAYS days of ROWS_MAX rows.
export const CARD_COUNT_FILE_MAX_BYTES = 512 * 1024;
// Who asked, as a row's first half: the lead, a subagent without a roster name, not known, or
// `run:<roster name>`.
export const ASKERS = Object.freeze(['lead', 'run', 'unknown']);
// How a card ended, in the order a row keeps them: allowed or denied by a tap here; nobody
// answered in its time; answered somewhere else; and closed, since its channel went away or
// too many were open. After them the row's minutes.
export const ENDS = Object.freeze(['allowed', 'denied', 'ranOut', 'elsewhere', 'closed']);
export const ROWS_MAX = 60;          // pairs of who and what in a day; past it they are counted as not known, other
export const STOOD_MAX = 12 * 60;    // the most minutes one card adds
const MINUTES_MAX = DAY_MAX * STOOD_MAX;
const NAME = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
// (The new rows stand beside the old counts under the same version: a server from before them
// reads the file and leaves them out of its next write.)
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

// A card that ended ({ who, run, family, end, minutes }) as its row's key: "lead|git-read". `names`
// are the roster's.
function rowKey(card, names) {
  const who = card.who === 'run' && NAME.test(card.run ?? '') && names.includes(card.run) ? `run:${card.run}` : ASKERS.includes(card.who) ? card.who : 'unknown';
  return `${who}|${FAMILIES.includes(card.family) ? card.family : 'other'}`;
}
// Is it such a key? As the file has it: an agent may have left the roster since.
function isRowKey(key) {
  const [who, family, ...more] = key.split('|');
  return more.length === 0 && FAMILIES.includes(family) && (ASKERS.includes(who) || (who.startsWith('run:') && NAME.test(who.slice(4))));
}
const isRow = r => Array.isArray(r) && r.length === ENDS.length + 1 && r.every(n => Number.isInteger(n) && n >= 0)
  && r.slice(0, -1).every(n => n <= DAY_MAX) && r.at(-1) <= MINUTES_MAX && r.slice(0, -1).some(n => n > 0);

// `store` is lib/reminders.mjs's createReminderFile over data/card-count.json.
export function createCardCount({ store, now = Date.now, log = line => console.log(line) }) {
  let days = new Map();    // day -> Map(key -> count), the oldest first
  let asks = new Map();    // day -> Map(row's key -> [the ENDS' counts, minutes]); no day that isn't in `days`
  let logged = null;       // the newest day whose line was logged
  let told = null;         // the Sunday whose week the lead was last told of (lib/card-week.mjs)
  let fileSaid = false;
  let queue = Promise.resolve();

  const flat = of => Object.fromEntries([...of].map(([d, m]) => [d, Object.fromEntries(m)]));
  const plain = () => ({ v: VERSION, logged, days: flat(days), ...(asks.size > 0 ? { asks: flat(asks) } : {}), ...(told === null ? {} : { told }) });
  // A day after today is none this server wrote: as `logged` it would hold every day's line
  // back until then, and enough of them would push today's count out.
  const past = (d, today) => DAY.test(d) && d <= today;
  const valid = (raw, today) => raw.v === VERSION && (raw.logged === null || past(raw.logged, today)) && (raw.told === undefined || past(raw.told, today)) && isObject(raw.days)
    && Object.entries(raw.days).every(([d, m]) => past(d, today) && isObject(m) && Object.entries(m).every(([key, n]) => COUNT_KEYS.includes(key) && isCount(n)))
    && (raw.asks === undefined || (isObject(raw.asks) && Object.entries(raw.asks).every(([d, m]) => Object.hasOwn(raw.days, d) && isObject(m)
      && Object.keys(m).length <= ROWS_MAX + 1 && Object.entries(m).every(([key, row]) => isRowKey(key) && isRow(row)))));

  async function load() {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    if (!valid(raw, localDay(now()))) {
      log('card-count: the count\'s file could not be read as written; it is set aside and the count starts again');
      try { await store.setAside(); } catch { /* the next write replaces it */ }
      return;
    }
    days = new Map(Object.keys(raw.days).sort().map(d => [d, new Map(Object.entries(raw.days[d]))]));
    asks = new Map(Object.entries(raw.asks ?? {}).map(([d, m]) => [d, new Map(Object.entries(m))]));
    logged = raw.logged;
    told = raw.told ?? null;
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
    asks = new Map([...asks].filter(([day]) => days.has(day)));
  }

  function ask(today, card, names) {
    const rows = asks.get(today) ?? new Map();
    let key = rowKey(card, names);
    if (!rows.has(key) && rows.size >= ROWS_MAX) key = 'unknown|other';
    const row = [...(rows.get(key) ?? Array(ENDS.length + 1).fill(0))];
    const end = ENDS.includes(card.end) ? ENDS.indexOf(card.end) : ENDS.indexOf('closed');
    // (The minutes of a card count only with the card.)
    if (row[end] < DAY_MAX) {
      row[end]++;
      row[ENDS.length] = Math.min(MINUTES_MAX, row[ENDS.length] + (Number.isInteger(card.minutes) && card.minutes > 0 ? Math.min(STOOD_MAX, card.minutes) : 0));
    }
    rows.set(key, row);
    asks.set(today, rows);
  }

  // One card that ended, by its key, and by who asked for what (`card`: lib/card-line.mjs, ended;
  // `names`: the roster's). Counted in memory at once; the file follows.
  function note(key, card = null, names = []) {
    const k = COUNT_KEYS.includes(key) ? key : 'unknown';
    const today = localDay(now());
    const day = days.get(today) ?? new Map();
    day.set(k, Math.min(DAY_MAX, (day.get(k) ?? 0) + 1));
    days.set(today, day);
    if (ASKS_ON && isObject(card)) ask(today, card, Array.isArray(names) ? names : []);
    days = new Map([...days].sort(([a], [b]) => a.localeCompare(b)));
    turn(today);
    queue = queue.then(save);
    return queue;
  }

  // What a page gets: the last VIEW_DAYS days that have a count, the oldest first: its numbers by
  // kind, and its rows by who and what, [{ who, name?, family, allowed, … , minutes }].
  const rowsOf = day => [...asks.get(day)].map(([key, row]) => {
    const [who, family] = key.split('|');
    return { ...(who.startsWith('run:') ? { who: 'run', name: who.slice(4) } : { who }), family, ...Object.fromEntries(ENDS.map((end, i) => [end, row[i]])), minutes: row.at(-1) };
  });
  const view = () => ({ days: [...days].slice(-VIEW_DAYS).map(([day, m]) => ({ day, counts: Object.fromEntries(m), ...(ASKS_ON && asks.has(day) ? { asks: rowsOf(day) } : {}) })) });

  // The rows of the days from `first` up to and without `end`, one for each pair of who and what: a page's
  // row with `cards`, all of them however they ended.
  function rows(first, end) {
    const all = new Map();
    for (const day of asks.keys()) {
      if (day < first || day >= end) continue;
      for (const r of rowsOf(day)) {
        const key = `${r.who}|${r.name ?? ''}|${r.family}`, was = all.get(key);
        const cards = ENDS.reduce((n, e) => n + r[e], 0);
        all.set(key, was ? { ...was, ...Object.fromEntries([...ENDS, 'minutes'].map(k => [k, was[k] + r[k]])), cards: was.cards + cards } : { ...r, cards });
      }
    }
    return [...all.values()];
  }
  // The first day that has rows, or null. They began during it, so it may lack some of its own cards.
  const rowsSince = () => [...asks.keys()].sort()[0] ?? null;
  // That the lead was told of the week up to `sunday`.
  function tell(sunday) {
    told = sunday;
    queue = queue.then(save);
    return queue;
  }

  return { load, note, view, rows, rowsSince, tell, told: () => told };
}
