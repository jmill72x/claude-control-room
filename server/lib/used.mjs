// What gets opened ("single pane" build 42's rider for build 40; NEXT §201): a count, for each
// day, of how often each screen and each panel of the page was opened. Until this there was no
// record of what on the page is used, so each plan guessed. Build 40 (the Overview folds what
// was not opened in two weeks) reads it, and so does whoever plans the next builds.
//
// What is kept, and nothing else: a fixed name from USED_NAMES and a number, for each local day.
// No device, no time of day, no title, no id, no word of the owner's: a page can only say "this
// name, this many times", and a name that is not on the list is refused whole.
//
// - The page counts (web/src/lib/orbit/used.js) and sends its counts now and then
//   (POST /api/used, lib/used-routes.mjs). `add` puts them under the day they arrive on.
// - USED_DAYS days are kept; an older day leaves with the next write.
// - One line is logged for a day that is over, at the first count of a later day: names and
//   numbers ("used: 2026-05-19: overview 12, chat 9"). A day with no count logs nothing.
// - The file is server/data/used.json (gitignored), written whole and atomically
//   (lib/reminders.mjs). One that can't be read as written is set aside as used.json.damaged and
//   the count starts again; one that can't be written keeps counting in memory and says so once.
import { localDay } from './put-off.mjs';

// The screens (by the page's address) and the panels (by a tap inside one). The page's list
// (web/src/lib/orbit/used.js) must be this one; web/test/orbit-used.test.js holds them together.
export const USED_NAMES = Object.freeze([
  'overview', 'chat', 'feed', 'files', 'board', 'desk',
  'needs', 'desks', 'morning', 'agents', 'usage', 'schedule', 'loops', 'headsup', 'tryonce', 'switches',
  // Parts of a screen or a panel (2026-12-25).
  'boardanswer', 'sheetanswer', 'story', 'find', 'picks', 'onebyone', 'listen', 'bell', 'paper', 'moved',
  // What was built since 2026-12-20 and leaves no trace of its own. A page sends one of these only
  // after this list, read from `view`, has said that it is taken.
  'beforebed', 'steppingout', 'since', 'without', 'outside', 'onthedesk', 'takemethere', 'chatanswer', 'askjarvis', 'askagain', 'notnow', 'dropit',
  'stillopen', 'chatrun', 'calendar', 'week', 'needsmore'
]);
export const USED_DAYS = 60;
export const SEND_MAX = 500;        // the most one name may add in one send
export const DAY_MAX = 99_999;      // the most one name counts in a day
export const USED_FILE_MAX_BYTES = 128 * 1024; // about twice the fullest file as it is written, indented
const VERSION = 1;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;

// A send as the page may make it: `{ name: count }`, every name on the list, every count a whole
// number from 1 to SEND_MAX, and at least one. Anything else is no send at all (null).
export function cleanCounts(counts) {
  if (!isObject(counts)) return null;
  const all = Object.entries(counts);
  if (all.length === 0 || all.length > USED_NAMES.length) return null;
  return all.every(([name, n]) => USED_NAMES.includes(name) && isCount(n, SEND_MAX)) ? Object.fromEntries(all) : null;
}

// A day's line for the log: its names in the list's order.
export const dayLine = (day, counts) => `used: ${day}: ${USED_NAMES.filter(n => counts[n] > 0).map(n => `${n} ${counts[n]}`).join(', ')}`;

// `store` is lib/reminders.mjs's createReminderFile over data/used.json.
export function createUsed({ store, now = Date.now, log = line => console.log(line) }) {
  let days = new Map();    // day -> Map(name -> count), the oldest first
  let logged = null;       // the newest day whose line was logged
  let fileSaid = false;
  let queue = Promise.resolve();

  const plain = () => ({ v: VERSION, logged, days: Object.fromEntries([...days].map(([d, m]) => [d, Object.fromEntries(m)])) });
  const valid = raw => raw.v === VERSION && (raw.logged === null || DAY.test(raw.logged)) && isObject(raw.days)
    && Object.entries(raw.days).every(([d, m]) => DAY.test(d) && isObject(m) && Object.values(m).every(n => isCount(n, DAY_MAX)));
  // A name that is not on this server's list is skipped, not a fault: a newer one may have written it
  // before a way back to this one, and the rest of the count is as good as ever.
  const known = m => new Map(Object.entries(m).filter(([name]) => USED_NAMES.includes(name)));

  async function load() {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    if (!valid(raw)) {
      log('used: the count\'s file could not be read as written; it is set aside and the count starts again');
      try { await store.setAside(); } catch { /* the next write replaces it */ }
      return;
    }
    days = new Map(Object.keys(raw.days).sort().map(d => [d, known(raw.days[d])]).filter(([, m]) => m.size > 0));
    logged = raw.logged;
  }

  async function save() {
    try {
      await store.write(plain());
      fileSaid = false;
    } catch (err) {
      if (!fileSaid) log(`used: the count's file could not be written (${err?.code ?? err?.name ?? 'error'}); it is kept in memory until it can be`);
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
    days = new Map([...days].slice(-USED_DAYS));
  }

  // One send of a page's. False for a send that is not one (nothing is counted of it).
  function add(counts) {
    const clean = cleanCounts(counts);
    if (clean === null) return Promise.resolve(false);
    queue = queue.then(async () => {
      const today = localDay(now());
      const day = days.get(today) ?? new Map();
      for (const [name, n] of Object.entries(clean)) day.set(name, Math.min(DAY_MAX, (day.get(name) ?? 0) + n));
      days.set(today, day);
      days = new Map([...days].sort(([a], [b]) => a.localeCompare(b)));
      turn(today);
      await save();
    });
    return queue.then(() => true);
  }

  // Every day kept, the oldest first: `{ days: [{ day, counts: { name: n } }], names }`.
  const view = () => ({ names: [...USED_NAMES], days: [...days].map(([day, m]) => ({ day, counts: Object.fromEntries(m) })) });

  return { load, add, view };
}
