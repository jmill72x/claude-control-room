// Nothing waits a day unseen (single-pane build 42; NEXT §201): one notification when a post
// draft or a question has waited on the owner for a full day. The page already shows both in
// Needs you; until this, nothing told a device that one was still there. It is the net under
// whatever the project's own job says: it tells nobody but the owner's devices, says nothing to
// the lead, writes no board and starts nothing.
//
// What holds:
// - A post draft (lib/review-queue.mjs) counts from when it was filed, or from the start of its
//   own day when its id is a date and that is later: a draft filed early for next week has not
//   waited until its day has come and gone. One the review page holds, and a dry run, never count.
// - A question is an open board item that asks him to decide, or waits on his word. Its clock is
//   the one "Since you were last here" keeps (lib/ask-log.mjs): when this server first saw the item
//   ask. The questions that had already waited their day at this module's first look are from
//   before: they are never told and their cards carry no mark, so the first day brings no pile
//   and the mark stays on what a notification spoke of. One he put off, or answered on its card,
//   does not wait on him and is not counted while that holds.
// - One notification a day at most, in fixed words with a count and nothing else (waitedWords):
//   no title, no id, on the lock screen or in the log. Each thing is told once. What passes its
//   day after the day's notification joins the next day's. Sent from 8 AM to 9 PM; outside that
//   it waits for 8.
// - Its row in Switches (`waited`) turns it off. What passes its day while it is off is marked
//   told, so turning it on again brings nothing old.
// - The file (server/data/waited.json, 0600, through lib/sent-store.mjs) holds, by id, which
//   were told and which are from before (a question with the time it was first seen, so one asked
//   anew counts anew), when each draft was first seen, the day of the last notification and the
//   day's tries. One that can't be read is set aside, and then the safe side is silence: every
//   question that has waited by then is from before again, the drafts that have waited by then
//   count as told, and the day counts as used.
// - Nothing is forgotten at one look (Ultron's 12-24 lows). A question or a draft that is not
//   there keeps its entry for a day, as the ask log keeps its time: a board written without its
//   questions and put back, or a folder empty for a minute, makes none of them new. A question
//   keeps its entry while the item asks anything at all, so one changed to a thing to do and
//   back is told once. A question whose first-seen time comes back the same or earlier (the ask
//   log started over, and took the item's own age) is the same asking. A draft filed again after
//   it went is a new draft.
import { asksOwner, needsWord } from './answers.mjs';
import { DRAFT_ID } from './review-queue.mjs';
import { localDay } from './put-off.mjs';

const HOUR = 3600e3;
export const DAY_MS = 24 * HOUR;
export const PASS_MS = 5 * 60e3;       // how often it looks
export const FROM_HOUR = 8;            // local hours a notification may go: from 8:00 ...
export const TO_HOUR = 21;             // ... to 20:59
export const TRIES_A_DAY = 6;          // sends tried a day while no device takes one
export const COUNT_MAX = 99;
export const WAITED_FILE_MAX_BYTES = 256 * 1024;
export const WAITED_TAG = 'jos-waited'; // read again in web/public/sw.js: one tag, so a later one takes its place
export const WAITED_FALLBACK = 'Something has waited a day for you.';
const VERSION = 1;

// ---- the words ----

const some = (n, one, many) => (n === 1 ? one : `${Math.min(n, COUNT_MAX)} ${many}`);
export function waitedWords({ posts = 0, asks = 0 } = {}) {
  if (posts > 0 && asks > 0) return `${some(posts, 'A post', 'posts')} and ${some(asks, 'a question', 'questions')} have waited a day for you.`;
  if (posts > 0) return `${some(posts, 'A post has', 'posts have')} waited a day for your review.`;
  if (asks > 0) return `${some(asks, 'A question has', 'questions have')} waited a day for your answer.`;
  return WAITED_FALLBACK;
}
const N = '(?:[2-9]|[1-9]\\d)';
const WORDS = new RegExp(`^(?:(?:A post has|${N} posts have) waited a day for your review|(?:A question has|${N} questions have) waited a day for your answer|(?:A post|${N} posts) and (?:a question|${N} questions) have waited a day for you)\\.$`);
// The whole of what this notification may say; any other body goes as WAITED_FALLBACK.
export const isWaitedPush = body => typeof body === 'string' && (body === WAITED_FALLBACK || WORDS.test(body));

// ---- the clocks ----

// The start, local time, of the day a draft's id names ("2031-03-05"), or null for an id that is no date.
const DATE_ID = /^(\d{4})-(\d{2})-(\d{2})$/;
export function dayStart(id) {
  const m = DATE_ID.exec(String(id));
  if (!m) return null;
  const y = Number(m[1]), month = Number(m[2]) - 1;
  const at = new Date(y, month, Number(m[3]));
  return at.getFullYear() === y && at.getMonth() === month ? at.getTime() : null;
}
// Since when a draft waits: `seen` is when this server first saw it, for one whose file says no time
// or one ahead of the clock.
export function draftSince(draft, seen, now) {
  const filed = Number.isFinite(draft?.created) && draft.created <= now ? draft.created : seen;
  return Math.max(filed, dayStart(draft?.id) ?? -Infinity);
}
// The questions this counts: one to decide, or one that waits on his word. A thing for him to do is
// none: it waits for a sitting, and its card says where.
export const asksHim = t => (asksOwner(t) && t.ask.kind === 'decide') || needsWord(t);
export const inHours = at => { const h = new Date(at).getHours(); return h >= FROM_HOUR && h < TO_HOUR; };

// ---- the file ----

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const draftEntry = e => (isObject(e) && Number.isFinite(e.at) && typeof e.told === 'boolean' && (e.went === undefined || Number.isFinite(e.went))
  ? { at: e.at, told: e.told, ...(e.went === undefined ? {} : { went: e.went }) } : null);
const triesOf = v => (v === undefined ? { day: null, n: 0 } : (v?.day === null || DAY.test(v?.day)) && Number.isInteger(v.n) && v.n >= 0 ? { day: v.day, n: v.n } : null);
// An entry is of this asking when the question's first-seen time is the kept one, or earlier: the
// ask log, started over, takes an old item's own age, and a question asked anew is always later.
const sameAsking = (kept, seen) => kept !== undefined && seen <= kept;
const errorOf = err => err?.code ?? err?.name ?? 'error';
const things = (posts, asks) => [posts > 0 ? `${posts} post${posts === 1 ? '' : 's'}` : null, asks > 0 ? `${asks} question${asks === 1 ? '' : 's'}` : null].filter(Boolean).join(' and ');

// `store` is createReminderFile's (lib/reminders.mjs). `asks()` is the ask log's `open`: the open
// questions as [{ item, at }], or null when the board can't be read. `drafts()` is the review
// queue's read. `answered()` gives the ids of the items whose question he answered on its card,
// as it reads now; `holds(t)` says whether he put item `t` off. `on()` is the Switches row.
// `push(body)` is the push service's ({ reached }) and `targets()` the devices it would go to now.
export function createWaited({ store, asks = async () => [], drafts = async () => ({ status: 'off', drafts: [] }), answered = async () => [], holds = () => false, on = () => true, push = async () => ({ tried: 0, reached: 0 }), targets = () => [], now = Date.now, log = console.log }) {
  // `based`: the questions of before the first look have been set aside, into `old`. `asks` and
  // `old`: item id -> the first-seen time it was told with, or was from before with. `went`:
  // item id -> when a look first missed an item that `asks` or `old` still holds. `drafts`:
  // draft id -> { at: first seen, told, went: when a look first missed it }. `lost`: the file was
  // damaged, so the drafts that have waited by the next look that reads them count as told.
  // `tries`: the sends tried on `day` that no device took.
  const fresh = () => ({ based: false, day: null, asks: new Map(), old: new Map(), went: new Map(), drafts: new Map(), lost: false, tries: { day: null, n: 0 } });
  let state = fresh();
  let shown = { posts: [], asks: [] }; // what has waited a day, as of the last look
  let passing = false;
  let boardSaid = false, fileSaid = false, noneSaid = null;
  const fileOf = s => ({ v: VERSION, based: s.based, day: s.day, asks: Object.fromEntries(s.asks), old: Object.fromEntries(s.old), went: Object.fromEntries(s.went), drafts: Object.fromEntries(s.drafts), lost: s.lost, tries: { ...s.tries } });

  // Once, before the first look.
  async function load() {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    const whole = raw.v === VERSION && typeof raw.based === 'boolean' && (raw.day === null || DAY.test(raw.day)) && isObject(raw.asks) && isObject(raw.old) && isObject(raw.drafts)
      && isObject(raw.went ?? {}) && typeof (raw.lost ?? false) === 'boolean' && triesOf(raw.tries) !== null;
    const told = whole ? Object.entries(raw.asks) : [], old = whole ? Object.entries(raw.old) : [], went = whole ? Object.entries(raw.went ?? {}) : [];
    const posts = whole ? Object.entries(raw.drafts).map(([id, e]) => [id, DRAFT_ID.test(id) ? draftEntry(e) : null]) : [];
    if (whole && [...told, ...old, ...went].every(([, at]) => Number.isFinite(at)) && posts.every(([, e]) => e !== null)) {
      state = { based: raw.based, day: raw.day, asks: new Map(told), old: new Map(old), went: new Map(went), drafts: new Map(posts), lost: raw.lost ?? false, tries: triesOf(raw.tries) };
      return;
    }
    log('waited: the file could not be read; the old one is kept as waited.json.damaged, what has waited by now counts as told or from before, and nothing more is told today');
    try { await store.setAside(); } catch (err) { log(`waited: the damaged file could not be set aside (${errorOf(err)})`); }
    // The safe side is silence: the day is used, and the drafts that wait at the next look that
    // reads them were, for all this knows, told already. On disk at once, so that a restart
    // before that look is no first start.
    await save({ ...fresh(), day: localDay(now()), lost: true });
  }

  async function save(next) {
    state = next;
    try {
      await store.write(fileOf(next));
      fileSaid = false;
    } catch (err) {
      if (!fileSaid) log(`waited: the file could not be written (${errorOf(err)}); a restart now could tell one again`);
      fileSaid = true;
    }
  }

  // The questions as the board reads now. Returns the ones that have waited a day and are not
  // from before, as [id, first seen], or null when the board can't be read (then nothing changes).
  async function lookAtAsks(next, at) {
    let open = null;
    try { open = await asks(); } catch { /* as one that can't be read */ }
    if (!Array.isArray(open)) {
      if (!boardSaid) log('waited: the board could not be read; its questions wait for it');
      boardSaid = true;
      return null;
    }
    boardSaid = false;
    let done = new Set();
    try { done = new Set(await answered()); } catch { /* then none counts as answered */ }
    const waited = [], told = new Map(), old = new Map(), went = new Map(), here = new Set();
    for (const { item: t, at: seen } of open) {
      if (!Number.isFinite(seen)) continue;
      here.add(t.id);
      // An asking this knows keeps its entry whatever the item asks now: one changed to a thing
      // to do and back is no new question.
      const before = sameAsking(next.old.get(t.id), seen);
      if (before) old.set(t.id, seen);
      else if (sameAsking(next.asks.get(t.id), seen)) told.set(t.id, seen);
      if (before || !asksHim(t) || at - seen < DAY_MS) continue;
      // From before this module's first look: never told, and its card carries no mark.
      if (!next.based) { old.set(t.id, seen); continue; }
      let off = false;
      try { off = holds(t) === true; } catch { /* then it is not put off */ }
      if (!off && !done.has(t.id)) waited.push([t.id, seen]);
    }
    // One that is not on the board at this look keeps its entry for a day from the first look
    // that missed it.
    for (const [was, into] of [[next.old, old], [next.asks, told]]) {
      for (const [id, seen] of was) {
        const since = next.went.get(id) ?? at;
        if (here.has(id) || at - since >= DAY_MS) continue;
        into.set(id, seen);
        went.set(id, since);
      }
    }
    next.asks = told;
    next.old = old;
    next.went = went;
    next.based = true;
    return waited;
  }

  // The same for the drafts, as ids; null when the folder can't be read now.
  async function lookAtDrafts(next, at) {
    let queue;
    try { queue = await drafts(); } catch { return null; }
    if (queue?.status !== 'ok' || !Array.isArray(queue.drafts)) return queue?.status === 'off' ? [] : null;
    const waited = [], seen = new Map();
    for (const d of queue.drafts) {
      if (!isObject(d) || !DRAFT_ID.test(d.id) || seen.has(d.id)) continue;
      // One filed again after a look missed it is a new draft; one that is only back is the same.
      const was = next.drafts.get(d.id);
      const kept = was !== undefined && !(was.went !== undefined && d.created > was.went);
      const e = kept ? { at: was.at, told: was.told } : { at, told: false };
      seen.set(d.id, e);
      if (d.held === true || d.dryRun === true || at - draftSince(d, e.at, at) < DAY_MS) continue;
      if (next.lost) e.told = true;
      waited.push(d.id);
    }
    // With more files than are read, or one that can't be read, a draft not seen may still be
    // there: every entry is kept as it is. Otherwise one not seen keeps its entry for a day from
    // the first look that missed it.
    const maybe = queue.more > 0 || queue.unreadable > 0;
    for (const [id, e] of next.drafts) {
      const went = e.went ?? at;
      if (!seen.has(id) && (maybe || at - went < DAY_MS)) seen.set(id, maybe ? e : { ...e, went });
    }
    next.drafts = seen;
    next.lost = false;
    return waited;
  }

  const isOn = () => { try { return on() !== false; } catch { return true; } };
  const same = (a, b) => JSON.stringify(fileOf(a)) === JSON.stringify(fileOf(b));
  const copy = s => ({ ...s, asks: new Map(s.asks), old: new Map(s.old), went: new Map(s.went), drafts: new Map(s.drafts), tries: { ...s.tries } });

  // One look, every PASS_MS and once at the start.
  async function pass() {
    if (passing) return;
    passing = true;
    try {
      const at = now(), today = localDay(at);
      const next = copy(state);
      const asked = await lookAtAsks(next, at);
      const posts = await lookAtDrafts(next, at);
      shown = { posts: posts ?? shown.posts, asks: asked === null ? shown.asks : asked.map(([id]) => id) };
      const due = { posts: (posts ?? []).filter(id => !next.drafts.get(id).told), asks: (asked ?? []).filter(([id, seen]) => !sameAsking(next.asks.get(id), seen)) };
      const what = things(due.posts.length, due.asks.length);
      const tell = () => {
        for (const id of due.posts) next.drafts.set(id, { ...next.drafts.get(id), told: true });
        for (const [id, seen] of due.asks) next.asks.set(id, seen);
      };
      if (what !== '' && !isOn()) {
        tell();
        log(`waited: ${what} passed a day while its switch is off; nobody is told`);
      } else if (what !== '' && inHours(at) && next.day !== today) {
        if (next.tries.day !== today) next.tries = { day: today, n: 0 };
        let devices = 0;
        try { devices = targets().length; } catch { /* then none */ }
        if (devices === 0) {
          if (noneSaid !== today) log(`waited: ${what} passed a day, and no device gets notifications now`);
          noneSaid = today;
        } else if (next.tries.n < TRIES_A_DAY) {
          next.tries.n += 1;
          // The clocks and the try first: a draft's first-seen time must be on disk before anything
          // is said of it, and a restart must give the day no new tries.
          if (!same(next, state)) await save(copy(next));
          let r;
          try { r = await push({ tag: WAITED_TAG, body: waitedWords({ posts: due.posts.length, asks: due.asks.length }) }); } catch { r = null; }
          if (Number.isInteger(r?.reached) && r.reached > 0) {
            tell();
            next.day = today;
            log(`waited: told of ${what}`);
          } else if (next.tries.n === TRIES_A_DAY) log(`waited: no device took the notification in ${TRIES_A_DAY} tries today; it waits for tomorrow`);
        }
      }
      if (!same(next, state)) await save(next);
    } finally { passing = false; }
  }

  // For the page: what has waited a day, by id, to a paired device only (lib/waited-routes.mjs).
  const view = () => ({ on: isOn(), posts: [...shown.posts], asks: [...shown.asks] });

  return { load, pass, view };
}
