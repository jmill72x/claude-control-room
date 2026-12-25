// The page says when it broke (docs/readme/the-page-says-when-it-broke.md): the counts of what the
// owner's pages could not draw, by part and page build, and the lead's one event an hour for each.
//
// What is kept, and nothing else, in data/page-broke.json: the part's name, the build's id, the
// first and the last time, and how often; by kind of device, by how it failed and by the error's
// class; the last few messages' numbers; and when the lead was told, and of which numbers. No device's id or name, and
// nothing of any text (lib/page-broke-text.mjs says what a report can hold).
//
// - An event that could not be made (the caps, the kill switch, no chat) is owed: tried again with
//   the next report and at each minute's `pass`, until the fault is OWED_MS old.
// - A message whose number the hour's event did not name is owed too: one more event names it when
//   the hour is up.
// - A page is answered "told" only while the lead has an event of the last hour for that part and
//   build, and of a message only if that event named its number.
// - The file is written whole and atomically (lib/reminders.mjs). One that can't be read is set
//   aside as page-broke.json.damaged and the count starts again; one that can't be written is kept
//   in memory, and said once.
import { builtAt, checkBroke, CLASSES, HOWS, isTally, NUMBER_MAX, NUMS_MAX, ON, PARTS } from './page-broke-text.mjs';

// THE ONE SWITCH: false and a restart, and nothing is taken, told or shown anywhere.
export const PAGE_BROKE_ON = true;

const HOUR = 3600e3, DAY = 24 * HOUR;
export const TELL_EVERY_MS = HOUR;
export const KEEP_MS = 14 * DAY;
export const SHOW_MS = DAY;           // how long after the last one Heads up says it
export const OWED_MS = 2 * HOUR;
export const ENTRIES_MAX = 200;
export const PAGE_BROKE_PASS_MS = 60e3;
export const PAGE_BROKE_FILE_MAX_BYTES = 256 * 1024;
const VERSION = 1;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const keyOf = e => `${e.part} ${e.build}`;
const FIELDS = ['part', 'build', 'first', 'last', 'n', 'on', 'how', 'as', 'nums', 'told', 'said', 'owed'].sort().join();

const areNums = v => Array.isArray(v) && v.length <= NUMS_MAX && v.every(n => Number.isInteger(n) && n >= 1 && n <= NUMBER_MAX);
const whole = e => isObject(e) && Object.keys(e).sort().join() === FIELDS
  && typeof e.part === 'string' && Object.hasOwn(PARTS, e.part) && builtAt(e.build, Infinity) !== null
  && Number.isFinite(e.first) && Number.isFinite(e.last) && Number.isSafeInteger(e.n) && e.n > 0
  && isTally(e.on, Object.keys(ON)) && isTally(e.how, HOWS) && isTally(e.as, CLASSES)
  && areNums(e.nums) && areNums(e.said)
  && (e.told === null || Number.isFinite(e.told)) && typeof e.owed === 'boolean';

// Whether the lead has an event of the last hour. The clock may have been put back since: an hour either way.
const fresh = (e, at) => e.told !== null && Math.abs(at - e.told) < TELL_EVERY_MS;

// `store` is lib/reminders.mjs's createReminderFile over data/page-broke.json. `tell(entry)` hands one
// to the events (lib/events.mjs, pageBroke) and answers { status }.
export function createPageBroke({ store, tell = async () => ({ status: 'off' }), now = Date.now, log = line => console.log(line), enabled = PAGE_BROKE_ON }) {
  let kept = new Map();       // key -> entry, the one that broke last at the end
  let failSaid = false;
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };

  async function save() {
    try {
      await store.write({ v: VERSION, parts: [...kept.values()] });
      failSaid = false;
    } catch (err) {
      if (!failSaid) log(`page broke: the file could not be written (${err?.code ?? err?.name ?? 'error'}); it is kept in memory until it can be`);
      failSaid = true;
    }
  }

  // Once, before the server listens.
  async function load() {
    if (!enabled) return;
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    // The first files had no `said`: then no number is known to have been named.
    const parts = Array.isArray(raw.parts) ? raw.parts.map(e => (isObject(e) ? { said: [], ...e } : e)) : null;
    if (raw.v !== VERSION || parts === null || !parts.every(whole)) {
      log('page broke: the file could not be read as written; it is set aside as page-broke.json.damaged and starts again');
      try { await store.setAside(); } catch { /* the next write replaces it */ }
      return;
    }
    kept = new Map(parts.slice(-ENTRIES_MAX).map(e => [keyOf(e), e]));
  }

  async function offer(e) {
    let status = 'failed';
    try { ({ status } = await tell(e)); } catch { /* owed, as for any other that was not made */ }
    if (status !== 'made') return;
    e.told = now();
    e.said = [...e.nums];
    e.owed = false;
  }

  // One report from a page on a kind of device: { told }, or null for one that is not a report.
  function report(body, on) {
    const r = enabled ? checkBroke(body, now()) : null;
    if (r === null) return Promise.resolve(null);
    return serial(async () => {
      const at = now();
      const kind = Object.hasOwn(ON, on ?? '') ? on : 'other';
      const add = (tally, name) => ({ ...tally, [name]: (tally[name] ?? 0) + 1 });
      const was = kept.get(keyOf(r)) ?? { part: r.part, build: r.build, first: at, last: at, n: 0, on: {}, how: {}, as: {}, nums: [], told: null, said: [], owed: false };
      const e = { ...was, last: at, n: was.n + 1, on: add(was.on, kind), how: add(was.how, r.how), as: add(was.as, r.error), nums: r.n === null ? was.nums : [...was.nums.filter(n => n !== r.n), r.n].slice(-NUMS_MAX) };
      const named = () => r.n === null || e.said.includes(r.n);
      if (!fresh(e, at) || !named()) e.owed = true;
      kept.delete(keyOf(e));
      kept.set(keyOf(e), e);
      kept = new Map([...kept].filter(([, x]) => at - x.last < KEEP_MS).slice(-ENTRIES_MAX));
      if (e.owed && !fresh(e, at)) await offer(e);
      await save();
      return { told: fresh(e, at) && named() };
    });
  }

  // Each minute: what the lead has not been told yet.
  const pass = () => serial(async () => {
    if (!enabled) return;
    let changed = false;
    for (const e of kept.values()) {
      if (!e.owed) continue;
      if (now() - e.last >= OWED_MS) e.owed = false;
      else if (!fresh(e, now())) await offer(e);
      changed ||= !e.owed;
    }
    if (changed) await save();
  });

  // For Heads up, the last to break first; null while there is nothing to say.
  function view() {
    const at = now();
    const parts = enabled ? [...kept.values()].filter(e => at - e.last < SHOW_MS).reverse() : [];
    return parts.length === 0 ? null : parts.map(e => ({ part: e.part, built: builtAt(e.build, Infinity), n: e.n, first: e.first, last: e.last, on: Object.keys(ON).filter(k => Object.hasOwn(e.on, k)), told: e.told, owed: e.owed }));
  }

  return { on: enabled, load, report, pass, view };
}
