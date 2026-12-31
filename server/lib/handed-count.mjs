// How the owner's messages reached the lead, a day at a time (lib/busy-hold.mjs): as a turn of their
// own, which counts as his word, or in the middle of a step, inside the note that says "not from your
// user", which doesn't. It is what says whether holding them until the turn ends works.
//
//   node server/handed-over.mjs      the last two weeks, a line a day
//
// Read from the lead's own session file, by the message's id and the kind of row that names it
// (lib/busy-hold.mjs, handedRow). What is kept, and nothing else: for each local day, numbers under
// fixed names. No id, no time of day, no word of a message. It counts and decides nothing.
//
//   own, midStep   how it arrived
//   notSeen        no row named it within LOOK_FOR_MS (a session the file is not known of, a restart)
//   waited         how many of the day's were held at all
//   waitedNoOk     of waited, the ones that were no plain OK: a "no" among them is what must not wait. Not
//                  there on a day from before it was counted
//   okOwn, okMid   of own and midStep, the ones that were plainly an OK, or since 2026-12-31 asked for one step
//                  (lib/ok-words.mjs): the ones that counted the first time, and the ones he had to send again
//   why            for the ones that arrived mid-step, why they had gone when they did (WHYS)
//
// The file is server/data/handed-over.json (0600, gitignored), DAYS_KEPT days. One that can't be read as
// written is set aside and the count starts again; one that can't be written keeps counting in memory.
import { localDay } from './put-off.mjs';

export const DAYS_KEPT = 60;
export const HANDED_FILE_MAX_BYTES = 64 * 1024;
export const LOOK_FOR_MS = 10 * 60e3;
export const COUNT_LOOK_MS = 1e3;
export const LOOKED_FOR_MAX = 50;
// This many in a row that no row names, and the log says so, once until one is found: the same kinds of row
// say what began a turn (lib/busy-hold.mjs, beganByOther), so a Claude Code that writes them otherwise shows here.
export const MISSED_SAY = 5;
export const WHYS = Object.freeze(['atOnce', 'hisTurn', 'lately', 'turnEnd', 'together', 'limit', 'passed', 'unread', 'catchUp']);
const NUMBERS = Object.freeze(['own', 'midStep', 'notSeen', 'waited', 'okOwn', 'okMid']);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = n => Number.isSafeInteger(n) && n >= 0;
const newDay = () => ({ ...Object.fromEntries(NUMBERS.map(k => [k, 0])), waitedNoOk: 0, why: {} });
const isDay = d => isObject(d) && NUMBERS.every(k => isCount(d[k])) && (d.waitedNoOk === undefined || isCount(d.waitedNoOk)) && isObject(d.why) && Object.entries(d.why).every(([k, n]) => WHYS.includes(k) && isCount(n));
export const validDays = raw => isObject(raw) && raw.v === 1 && isObject(raw.days) && Object.entries(raw.days).every(([k, d]) => DAY.test(k) && isDay(d));

// `store` is createReminderFile's (lib/reminders.mjs). `look()` reads the session file on
// (createBusyHold's `read`): asked for once a second while a message is still looked for.
export function createHandedCount({ store, look = () => null, now = () => Date.now(), log = console.log, setTick = fn => { const t = setInterval(fn, COUNT_LOOK_MS); t.unref?.(); return t; }, clearTick = t => clearInterval(t) }) {
  let days = {};
  let saving = Promise.resolve(), said = false;
  const open = new Map();   // id -> { at, why, ok }: in memory only
  let tick = null, missed = 0;

  const save = () => {
    saving = saving.then(() => store.write({ v: 1, days })).then(() => { said = false; }, err => {
      if (!said) log(`handed-over: the count could not be written (${err?.code ?? err?.name ?? 'error'}); it is kept in memory until it can be`);
      said = true;
    });
  };
  const add = (at, put) => {
    const day = localDay(at);
    days[day] ??= newDay();
    put(days[day]);
    days = Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-DAYS_KEPT));
    save();
  };
  const close = (id, how) => {
    const m = open.get(id);
    if (!m) return;
    open.delete(id);
    missed = how === 'notSeen' ? missed + 1 : 0;
    if (missed === MISSED_SAY) log(`handed-over: the last ${MISSED_SAY} of his messages were not found in the lead's session file; what began a turn, which the busy hold goes by, may not be readable there any more either`);
    add(m.at, d => {
      d[how] += 1;
      if (m.ok && how === 'own') d.okOwn += 1;
      if (m.ok && how === 'midStep') d.okMid += 1;
      if (how === 'midStep') d.why[m.why] = (d.why[m.why] ?? 0) + 1;
    });
    if (open.size === 0 && tick !== null) { clearTick(tick); tick = null; }
  };
  const step = () => {
    for (const [id, m] of open) if (now() - m.at >= LOOK_FOR_MS) close(id, 'notSeen');
    if (open.size > 0) try { look(); } catch { /* the next one */ }
  };

  return {
    async load() {
      await store.sweep();
      const raw = await store.read();
      if (validDays(raw)) { days = raw.days; return; }
      if (raw.v === undefined && !await store.there()) return;
      log('handed-over: the count\'s file could not be read as written; it is set aside and the count starts again');
      try { await store.setAside(); } catch { /* the next write replaces it */ }
    },
    // One of his messages has gone to the lead's channel (createBusyHold's `sent`).
    sent(m, { why, waited = false, ok = false } = {}) {
      const at = now();
      if (waited) add(at, d => { d.waited += 1; if (!ok) d.waitedNoOk = (d.waitedNoOk ?? 0) + 1; });
      open.delete(m.id);
      open.set(m.id, { at, why: WHYS.includes(why) ? why : 'atOnce', ok });
      if (open.size > LOOKED_FOR_MAX) close(open.keys().next().value, 'notSeen');
      tick ??= setTick(step);
    },
    // For the reader of the session file (createTurnReader's `watch`).
    ids: () => [...open.keys()],
    saw: (id, how) => close(id, how),
    view: () => structuredClone(days),
    settled: () => saving
  };
}

// The table `node server/handed-over.mjs` prints, newest day last.
const WHY_WORDS = { atOnce: 'sent at once', hisTurn: 'during a turn of his own', lately: 'soon after something else of his', turnEnd: 'the next turn had begun', together: 'right behind another', limit: 'had waited its longest', passed: 'let go for a stop, a card or an event', unread: 'the reading was lost', catchUp: 'after a restart' };
export function handedTable(days, last = 14) {
  const rows = Object.entries(days).slice(-last);
  if (rows.length === 0) return 'No message of his has been counted yet.';
  const cell = (v, n) => String(v).padStart(n);
  return [
    `${'day'.padEnd(10)}  own turn  mid-step  not seen  held first  of these no OK  OKs: own/mid`,
    ...rows.map(([day, d]) => {
      const why = WHYS.filter(k => d.why[k] > 0).map(k => `${d.why[k]} ${WHY_WORDS[k]}`).join(', ');
      return `${day}  ${cell(d.own, 8)}  ${cell(d.midStep, 8)}  ${cell(d.notSeen, 8)}  ${cell(d.waited, 10)}  ${cell(d.waitedNoOk ?? '-', 14)}  ${cell(`${d.okOwn}/${d.okMid}`, 12)}${why ? `   mid-step: ${why}` : ''}`;
    })
  ].join('\n');
}
