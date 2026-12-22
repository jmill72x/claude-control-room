// Not now, on a Needs you card (board f4d73848): a board item's question put away until a
// morning. The list only shrank when the owner answered, so one he couldn't get to until
// Saturday stood in the way of the ones he could. Put off, it is out of the list, its counts,
// Listen's words and the proactive check's nagging until 07:00 on that day, on all his
// devices. Nothing is sent to anyone.
//
// What holds:
// - Only a question on the board can be put off. An approval card, a failure and an alert have
//   no route here at all.
// - It is tied to the question he read, by its hash (answers.mjs questionPrint). Reworded, the
//   question is back at once. So is one that gets another due date, or a higher priority than it
//   had when he put it off: the lead's ways to say that it can't wait. A lower one, or other
//   words in the item's own text under a title, brings nothing back.
// - Never a P0, nothing due today or overdue, never past the item's due date, and at most
//   MAX_DAYS. Which morning it may be is judged here, by this machine's clock and time zone,
//   and never by the page's.
// - Judged against the board as it is at each read (holds), so a stale entry hides nothing.
//   One that no longer holds is then dropped from the file: a question that came back stays
//   back, whatever its words turn into later. A board that can't be read drops nothing.
// - The file (server/data/put-off.json, through lib/sent-store.mjs) that is missing, damaged or
//   not a plain file reads as empty, and an entry that isn't whole is skipped: everything shows.
// - Read and written by a paired device only (lib/answers-routes.mjs, lib/put-off-routes.mjs)
//   and never in /api/dashboard.
import { asksOwner, questionPrint, QUESTION_CHANGED } from './answers.mjs';
import { OPAQUE_ID } from './opaque-id.mjs';

export const MAX_DAYS = 30;
export const BACK_HOUR = 7; // the hour, local time, a question put off comes back
const DAY = 24 * 3600e3;
const PRINT = /^[a-f0-9]{64}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad = n => String(n).padStart(2, '0');

// ---- days ----

// A real YYYY-MM-DD as days since 1970, or null. Counted in UTC, so a clock change is never
// in the count.
export function dayNumber(s) {
  const m = typeof s === 'string' ? /^(\d{4})-(\d\d)-(\d\d)$/.exec(s) : null;
  if (!m) return null;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(at).toISOString().slice(0, 10) === s ? at / DAY : null;
}
export const dayOf = n => new Date(n * DAY).toISOString().slice(0, 10);
// The day it is here at `at`.
export const localDay = at => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// When a question put off until `day` is back: BACK_HOUR there and then, on either side of a
// clock change.
export const backAt = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, BACK_HOUR).getTime(); };

// ---- what may be put off ----

// The due date with its time, as one string; '' for an item with no date.
export const dueOf = t => (dayNumber(t?.due) === null ? '' : `${t.due}${HHMM.test(t?.ask?.time ?? '') ? ` ${t.ask.time}` : ''}`);

// The priority as it is kept and sent, '' for none, and how high each stands.
export const priorityOf = t => (['P0', 'P1', 'P2', 'P3'].includes(t?.priority) ? t.priority : '');
const LEVELS = ['P0', 'P1', 'P2', 'P3', ''];
const raised = (from, to) => LEVELS.indexOf(to) < LEVELS.indexOf(from);

export const P0_STAYS = 'A P0 stays on your list.';
export const DUE_STAYS = 'It is due before the next morning it could come back, so it stays on your list.';

// The last day `t` may be put off to, `today` being the day it is here: { last }, or { no }
// with why it can't be put off at all. A due time before BACK_HOUR leaves out the due day.
export function lastDay(t, today) {
  if (t?.priority === 'P0') return { no: P0_STAYS };
  const now = dayNumber(today);
  const due = dayNumber(t?.due);
  const early = due !== null && HHMM.test(t?.ask?.time ?? '') && Number(t.ask.time.slice(0, 2)) < BACK_HOUR;
  const last = due === null ? now + MAX_DAYS : Math.min(now + MAX_DAYS, due - (early ? 1 : 0));
  return last <= now ? { no: DUE_STAYS } : { last: dayOf(last) };
}

// ---- the file ----

// One entry as it is kept: { shown, until, due, priority, at, device }. Null for one that is not whole.
function entryOf(e) {
  if (!isObject(e) || typeof e.shown !== 'string' || !PRINT.test(e.shown) || dayNumber(e.until) === null) return null;
  if (typeof e.due !== 'string' || !LEVELS.includes(e.priority) || !Number.isFinite(e.at)) return null;
  return { shown: e.shown, until: e.until, due: e.due, priority: e.priority, at: e.at, device: typeof e.device === 'string' ? e.device.slice(0, 40) : null };
}

// Whether `e` still hides `t`, an open ask as the board has it now. One dated further off than
// the rule allows (a hand-made file, or a clock set far back) hides nothing.
function hides(e, t, now) {
  if (!e || !asksOwner(t) || now >= backAt(e.until) || t.priority === 'P0') return false;
  if (dayNumber(e.until) - dayNumber(localDay(now)) > MAX_DAYS + 1) return false;
  const due = dueOf(t);
  if (due !== '' && due !== e.due) return false;
  if (raised(e.priority, priorityOf(t))) return false;
  return questionPrint(t) === e.shown;
}

// `store` is a sent-store on the file; `board` reads the board ({ todos }) and throws when it
// can't; `now` is this machine's clock.
export function createPutOff({ store, board, now = Date.now, log = console.error }) {
  let kept = new Map(); // item id -> its entry
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };
  async function keep(next) {
    await store.write(Object.fromEntries(next));
    kept = next;
  }

  // Read once, before the server listens. Until then nothing is hidden.
  const load = () => serial(async () => {
    const raw = await store.read();
    const all = Object.entries(raw);
    kept = new Map(all.map(([item, e]) => [item, OPAQUE_ID.test(item) ? entryOf(e) : null]).filter(([, e]) => e !== null));
    if (kept.size < all.length) log(`put off: ${all.length - kept.size} of ${all.length} entries in the file could not be read, so those questions show`);
  });

  // Whether the owner has put this board item off, now. For anything that would list or count it.
  const holds = (t, at = now()) => typeof t?.id === 'string' && hides(kept.get(t.id), t, at);

  async function asks() {
    const { todos } = await board();
    if (!Array.isArray(todos)) throw new Error('the board could not be read');
    return new Map(todos.filter(asksOwner).map(t => [t.id, t]));
  }
  // The entries that hold on the board as it is (`open`), and the file without the others. A
  // write that fails is said and changes nothing here: the next read tries it again.
  async function tidy(open) {
    const at = now();
    const next = new Map([...kept].filter(([item, e]) => hides(e, open.get(item), at)));
    if (next.size !== kept.size) {
      try { await keep(next); } catch (err) { log(`put off: the file could not be written (${err?.code ?? err?.name ?? 'error'})`); }
    }
    return next;
  }
  const publicList = entries => ({
    today: localDay(now()), hour: BACK_HOUR, days: MAX_DAYS,
    items: [...entries].map(([item, e]) => ({ item, shown: e.shown, until: e.until, back: backAt(e.until), due: e.due, priority: e.priority }))
  });

  // What a paired device's page gets: this machine's day, and each question put off now.
  const list = () => serial(async () => publicList(await tidy(await asks())));

  // A tap on Not now or Bring back, checked against the board as it is: { ok, status, body },
  // `body.putOff` the list as it is then. Bringing back one that is back already is done.
  const set = (body, device = null) => serial(async () => {
    const bad = (status, error, more = {}) => ({ ok: false, status, body: { error, ...more } });
    if (!isObject(body) || Object.keys(body).some(k => !['item', 'shown', 'until'].includes(k))) return bad(400, 'the body must be { item, shown, until }');
    const { item, shown, until } = body;
    if (typeof item !== 'string' || !OPAQUE_ID.test(item)) return bad(400, 'item must be a board item id');
    if (until !== null && dayNumber(until) === null) return bad(400, 'until must be a day as YYYY-MM-DD, or null to bring it back');
    const open = await asks();
    if (until === null) {
      const next = new Map(kept);
      if (next.delete(item)) await keep(next);
      return { ok: true, status: 200, body: { ok: true, putOff: publicList(await tidy(open)) } };
    }
    if (typeof shown !== 'string' || !PRINT.test(shown)) return bad(400, 'shown must be the hash of the question the card showed');
    const t = open.get(item);
    if (!t || questionPrint(t) !== shown) return bad(409, QUESTION_CHANGED, { changed: true });
    const at = now();
    const today = localDay(at);
    const { no, last } = lastDay(t, today);
    const putOff = async () => ({ putOff: publicList(await tidy(open)) });
    if (no) return bad(409, no, await putOff());
    if (until <= today) return bad(409, 'That day has begun. Pick a later one.', await putOff());
    if (until > last) return bad(409, dayNumber(last) - dayNumber(today) === MAX_DAYS ? `A question can be put off for ${MAX_DAYS} days at most.` : `It is due ${t.due}, so it can't be put off past that.`, await putOff());
    await keep(new Map([...kept, [item, { shown, until, due: dueOf(t), priority: priorityOf(t), at, device: typeof device === 'string' ? device.slice(0, 40) : null }]]));
    return { ok: true, status: 200, body: { ok: true, ...(await putOff()) } };
  });

  return { load, holds, list, set };
}
