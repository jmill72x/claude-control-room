import { readFile, writeFile, mkdir, rename, unlink, readdir, realpath, stat, link } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { dirname, join, basename, resolve } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { AGENT_KEY } from './lib/roster.mjs';
import { UNSAFE_CHARS, UNSAFE_SAYS } from './lib/text.mjs';
import { hasHiddenChars } from './lib/hidden-chars.mjs';

const LANES = new Set(['idea', 'doing', 'done']);
// Priority is optional: absent or null means "not set", and the UI renders
// that as a dashed placeholder rather than inventing a rank. Anything else
// must be one of these four, so a typo can never sort as if it were P0.
const PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);
// A due date is optional too: absent, null or '' means none. Anything else
// must be a real calendar date written YYYY-MM-DD, a plain local date on the
// mini's clock with no time of day. It is stored exactly as sent, never
// normalised, so what Jarvis wrote is what Jarvis reads back.
const DUE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const isDueDate = v => {
  const m = typeof v === 'string' && DUE.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
};

// Raised when a write carries an item the board cannot hold (an unknown
// lane, a priority outside P0-P3, a malformed due date). Nothing is written,
// and the route answers 400 with the message rather than a 500.
export class InvalidBoardError extends Error {
  constructor(message) {
    super(message);
    this.code = 'INVALID_BOARD';
  }
}

// The optional fields from the Orbit plan. Each is checked on every write, a bad
// one is refused with the item and the field named, and a good one is stored as
// sent. Lengths count characters, not UTF-16 units, so an emoji counts once.
const chars = s => [...s].length;
// A tag is a short name shown as a chip on the page and in the mod: at most TAG_MAX
// characters once trimmed (the page trims, and unifyTags below), with none of the
// shared hidden characters (lib/hidden-chars.mjs's line set: board e6178bb9, Ultron
// 11-18; the title's UNSAFE_CHARS let a soft hyphen or a tag character make a
// look-alike area). The page's New item form (board 14a66582) checks it by this same
// set before it is sent (web/src/lib/orbit/board.js). Titles keep UNSAFE_CHARS, which
// allows the emoji joiner.
export const TAG_MAX = 40;
const none = v => v === undefined || v === null || v === '';
// An ask's kind: `decide` and `do` take their answer on the card (lib/answers.mjs); `word`
// (board c7492856) waits for the owner's own words in the chat (a C&P, a release, a restart),
// which no tap gives. The lead's writer has the same checks (its repo's jarvis/board.py).
const ASK_KINDS = new Set(['decide', 'do', 'word']);
const ASK_FIELDS = new Set(['what', 'why', 'kind', 'time', 'where', 'asked']);
// `ask.asked`, on a `word` ask alone: when he was asked, an instant with its offset, at most
// this far ahead of the server's clock (checkClock, below).
export const ASKED_AHEAD_MS = 60 * 1000;
// `next`: an item's place among the next builds, each number on one item, never on a done one
// (tidyNext, below). The page lists them under "Up next" (web/src/lib/orbit/up-next.js).
const NEXT = new Set([1, 2, 3]);
// Where the owner has to be to do what an ask asks (board 44267fad): `here`, answered on
// its card or in the chat; `mini`, at the Mac; `pi`, at the Pi; `web`, on a site or an
// account he signs in to. Optional: absent, null or '' means nobody has said, and nothing
// guesses it from the words. A label on a task only, never where he is. The page's list,
// with the words it shows, is web/src/lib/orbit/places.js (a test holds the two together).
export const ASK_PLACES = ['here', 'mini', 'pi', 'web'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
// A date and a time with its offset, as toISOString() writes it or with an
// offset such as -04:00. A bare date is refused: Done is ordered by this.
const ISO_INSTANT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
export const isInstant = v => {
  const m = typeof v === 'string' && ISO_INSTANT.exec(v);
  return Boolean(m) && isDueDate(m[1]) && Number.isFinite(Date.parse(v));
};


function checkFields(t) {
  const bad = message => new InvalidBoardError(`item ${JSON.stringify(t.id)}: ${message}`);
  if (!none(t.title) && (typeof t.title !== 'string' || chars(t.title) > 120)) {
    throw bad('title must be text of at most 120 characters, or empty for none');
  }
  if (typeof t.title === 'string' && UNSAFE_CHARS.test(t.title)) throw bad(`title ${UNSAFE_SAYS}`);
  if (!none(t.owner) && (typeof t.owner !== 'string' || !AGENT_KEY.test(t.owner))) {
    throw bad('owner must be an agent key (lowercase letters, digits and hyphens), or empty for none');
  }
  // The bundle marker (Run B, board 2f194102; Ultron's 12-16 ruling 4): literal true, or
  // left out. Anything else is refused (false, null, "true", 1), so "is it marked" has one
  // answer everywhere. Who may set it: markerRefusal, below.
  if (t.bundle !== undefined && t.bundle !== true) throw bad('bundle must be true, or left out');
  if (!none(t.doneAt) && !isInstant(t.doneAt)) {
    throw bad(`doneAt must be an ISO 8601 date and time, such as 2026-10-21T13:05:00.000Z (got ${JSON.stringify(t.doneAt)})`);
  }
  // createdAt (board 17924110): null is "unknown", the mark every item made before the
  // server stamped it carries. Left out, the server fills it in (stampCreated).
  if (t.createdAt !== undefined && t.createdAt !== null && !isInstant(t.createdAt)) {
    throw bad(`createdAt must be an ISO 8601 date and time, or null for unknown (got ${JSON.stringify(t.createdAt)})`);
  }
  if (t.restoredAt !== undefined && !isInstant(t.restoredAt)) {
    throw bad(`restoredAt must be an ISO 8601 date and time, or left out (got ${JSON.stringify(t.restoredAt)})`);
  }
  // archivedAt lives only in the archive file: an item that carries one on the live
  // board was copied from the archive by hand, and bringing one back is the archive's
  // own route (POST /api/todos/archive/restore), which takes it off.
  if (t.archivedAt !== undefined) throw bad('archivedAt is kept only in the archive; bring an item back with POST /api/todos/archive/restore');
  if (t.next !== undefined && t.next !== null && !NEXT.has(t.next)) throw bad('next must be 1, 2 or 3, or null for none');
  if (t.ask === undefined || t.ask === null) return;
  const ask = t.ask;
  if (typeof ask !== 'object' || Array.isArray(ask)) throw bad('ask must be an object with what, kind and optionally why, time, where and asked, or null for none');
  for (const key of Object.keys(ask)) if (!ASK_FIELDS.has(key)) throw bad(`ask.${key} is not a field ask takes (what, why, kind, time, where, asked)`);
  if (typeof ask.what !== 'string' || ask.what.trim() === '' || chars(ask.what) > 500) throw bad('ask.what must be text of 1 to 500 characters');
  if (UNSAFE_CHARS.test(ask.what)) throw bad(`ask.what ${UNSAFE_SAYS}`);
  if (!none(ask.why) && (typeof ask.why !== 'string' || chars(ask.why) > 300)) throw bad('ask.why must be text of at most 300 characters');
  if (typeof ask.why === 'string' && UNSAFE_CHARS.test(ask.why)) throw bad(`ask.why ${UNSAFE_SAYS}`);
  if (!ASK_KINDS.has(ask.kind)) throw bad('ask.kind must be "decide", "do" or "word"');
  if (!none(ask.time) && !(typeof ask.time === 'string' && HHMM.test(ask.time))) throw bad('ask.time must be a 24-hour HH:MM time, or empty for none');
  if (!none(ask.where) && !ASK_PLACES.includes(ask.where)) throw bad('ask.where must be "here", "mini", "pi" or "web", or empty for none');
  if (!none(ask.asked)) {
    if (ask.kind !== 'word') throw bad('ask.asked goes only with kind "word"');
    if (!isInstant(ask.asked)) throw bad('ask.asked must be an ISO 8601 date and time with its offset, such as 2026-12-22T10:28:00-05:00');
  }
}

// `next` as a write is kept: gone from a done item, whoever finished it and however (a Done
// tap on the page sends the item as it was, and must never fail for it), and gone, not null,
// where it was cleared. Then one number on two items is refused. Taken off a done item, never
// refused there: the page's second save in a row can go out before it has read the first one's
// answer, with the item done by then and its number still on it. (The lead's own writer
// refuses a number he puts on a done item.)
function tidyNext(todos) {
  const held = new Map();
  return todos.map(t => {
    if (!Object.hasOwn(t, 'next')) return t;
    if (t.lane === 'done' || t.next === null || t.next === undefined) {
      const { next: _gone, ...rest } = t;
      return rest;
    }
    if (held.has(t.next)) throw new InvalidBoardError(`next ${t.next} is on items ${JSON.stringify(held.get(t.next))} and ${JSON.stringify(t.id)}: each number goes on one item`);
    held.set(t.next, t.id);
    return t;
  });
}

// Who may mark a bundle, and who may change a marked item (Run B, board 2f194102;
// Ultron's 12-16 M5, and his code read's M2 in the shape Jeff picked on 12-16, board
// 1601ddcd). A marked item with an owner and a due date is what the bundle check offers to
// the lead, and a run for it is briefed from the item's own words, so a marked item is
// changed only by a write that carried the board's write token (`by: 'token'`,
// lib/board-token.mjs). Any other write (a paired device's, one while no token is set:
// `device`, `open`, or no word at all) may, on an item that stays marked, only
//   - move it to Done,
//   - set an ask (put one on, or change the one it has; never clear it),
//   - give it a `next`, change it or clear it (an order of builds, no word of the item's), or
//   - leave it as it was.
// Taking the marker off is always allowed, with any other change in the same write: the
// item is no longer marked after it (so is removing the item). The marker going on (a new
// marked item included) needs the token. Anything else on a marked item refuses the whole
// write. Order in the list is not an item's change. createdAt and restoredAt are the
// server's own (the stamps below put the old ones back), and so is the doneAt that moving
// to Done stamps; a different doneAt sent for an item already in Done is a change.
// `previous` is the board the write replaces. The words for the refusal, or null: the page
// shows them after "Not saved:", so they start with what Jeff does about it.
export const MARKER_WRITER = 'token';
export const MARKED_SAYS = 'This item is marked for agents: unmark it first to edit it';
export const MARKED_BACK_SAYS = "This item is marked for agents, so only a write with the board's write token can bring it back";
const MARKED_OWN = new Set(['id', 'bundle', 'lane', 'ask', 'next', 'doneAt', 'createdAt', 'restoredAt']);
// A key's value only when the object holds the key itself (Ultron's L3 on M2, board
// 767cc0b3): `was.__proto__` would read Object.prototype, which compares equal to a sent
// `"__proto__": {}`, so a key added under that name passed as unchanged.
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
// Two values the board reads as the same: both none (left out, null or ''), or equal all
// the way down (an ask is an object; its keys' order is not a change). A key whose value
// is none reads the same as no key at all.
function sameValue(a, b) {
  if (none(a) && none(b)) return true;
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (!sameValue(own(a, k), own(b, k))) return false;
  return true;
}
// What a write without the token did to an item that is marked before and after it, as
// null (allowed) or true (a change only the token may make).
function markedChange(t, was) {
  if (t.lane !== was.lane && t.lane !== 'done') return true;
  if (!sameValue(t.ask, was.ask) && none(t.ask)) return true;
  if (was.lane === 'done' && t.lane === 'done' && !none(t.doneAt) && t.doneAt !== was.doneAt) return true;
  const keys = new Set([...Object.keys(t), ...Object.keys(was)]);
  for (const k of keys) if (!MARKED_OWN.has(k) && !sameValue(own(t, k), own(was, k))) return true;
  return null;
}
// An id as the board matches it: as text, so 7 and "7" are one id everywhere, as in
// validate() below (Ultron's L-c on M-A, board 8c1485b0: a match by raw value let the
// archive bring back 7 beside a board's "7"). Anything that is not an id (an archived
// item with none, say) is null, and the maps below leave it out.
export const idText = id => (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)) ? String(id) : null);
// The items of a list by id as text, the last copy of an id winning; and a list's ids.
function byIdText(list) {
  const out = new Map();
  for (const t of Array.isArray(list) ? list : []) {
    if (!t || typeof t !== 'object' || Array.isArray(t)) continue;
    const k = idText(t.id);
    if (k !== null) out.set(k, t);
  }
  return out;
}
const idSet = list => new Set(byIdText(list).keys());
// The archived copies an item coming back with this id replaces: those holding the id
// written the same way, or, when there is none, those holding it written the other way
// (asking for "7" brings back an archived 7). A second copy written the other way is
// not one of them and stays in the archive for a hand fix (Ultron's 12-16 read of
// L-a..L-f, board 3f219dfa: matching by text alone dropped it).
function archivedCopies(list, id) {
  const items = (Array.isArray(list) ? list : []).filter(t => t && typeof t === 'object' && !Array.isArray(t));
  const same = items.filter(t => t.id === id);
  if (same.length > 0) return same;
  const k = idText(id);
  return k === null ? [] : items.filter(t => idText(t.id) === k);
}
// The board a write replaces, by id as text, and the ids it held more than once (none
// since the write that refuses them, validate() below; a board edited by hand could still
// have one).
function boardById(previous) {
  const before = new Map();
  const twice = new Set();
  for (const t of Array.isArray(previous) ? previous : []) {
    if (!t || typeof t !== 'object' || Array.isArray(t)) continue;
    const k = idText(t.id);
    if (k === null) continue;
    if (before.has(k)) twice.add(k);
    before.set(k, t);
  }
  return { before, twice };
}
// The check itself, with the item and the kind of refusal for the log (markerNote):
// { id, kind: 'set' | 'twice' | 'changed', words } or null.
function markerCheck(todos, previous, by) {
  if (by === MARKER_WRITER) return null;
  const { before, twice } = boardById(previous);
  for (const t of Array.isArray(todos) ? todos : []) {
    if (!t || typeof t !== 'object' || t.bundle !== true) continue;
    const was = before.get(idText(t.id));
    const id = JSON.stringify(t.id);
    // Which of the two it was can't be told, so it may only be unmarked or removed (M-A).
    if (twice.has(idText(t.id))) return { id: t.id, kind: 'twice', words: `${MARKED_SAYS} (item ${id}, which the board held more than once)` };
    if (was?.bundle !== true) return { id: t.id, kind: 'set', words: `item ${id}: bundle can be set only by a write that carries the board's write token` };
    if (markedChange(t, was)) return { id: t.id, kind: 'changed', words: `${MARKED_SAYS} (item ${id})` };
  }
  return null;
}
export function markerRefusal(todos, previous, by) {
  return markerCheck(todos, previous, by)?.words ?? null;
}
// What a write without the token did that the rule allows but the log keeps (Ultron's L4
// on M2): the marked items it unmarked and the ones it removed, by id.
export function markerLeaves(todos, previous, by) {
  if (by === MARKER_WRITER) return { unmarked: [], removed: [] };
  const now = byIdText(todos);
  const unmarked = [];
  const removed = [];
  const seen = new Set();
  // Each marked item of the board it replaces, an id once; a hand-edited one with no id
  // can only have been removed (every item a write keeps has one), and its line says so.
  for (const was of Array.isArray(previous) ? previous : []) {
    if (!was || typeof was !== 'object' || was.bundle !== true) continue;
    const k = idText(was.id);
    if (k !== null && seen.has(k)) continue;
    seen.add(k);
    if (k === null || !now.has(k)) removed.push(was.id);
    else if (now.get(k).bundle !== true) unmarked.push(was.id);
  }
  return { unmarked, removed };
}
// A marked item a write without the token moves into Done gets the server's doneAt, never
// the one sent (Ultron's L1 on M2): a doneAt from long ago would send it to the archive on
// the next move, out of the board's sight. One already in Done keeps its own (stampDone).
export function markedIntoDone(todos, previous, by) {
  if (by === MARKER_WRITER) return todos;
  const { before } = boardById(previous);
  return todos.map(t => {
    const was = before.get(idText(t.id));
    if (t.bundle !== true || was?.bundle !== true || was.lane === 'done' || t.lane !== 'done' || !Object.hasOwn(t, 'doneAt')) return t;
    const { doneAt: _sent, ...rest } = t;
    return rest;
  });
}
// The word for who a write was by, for a log line: the board token's own words, or `none`
// when the caller had no check. Never anything a writer sent.
const byWord = by => (typeof by === 'string' && /^[a-z]{1,16}$/.test(by) ? by : by === null || by === undefined ? 'none' : 'unknown');
// An id as the log shows it: quoted, cut to 64 characters, and anything outside printable
// ASCII written as \uXXXX, so a writer's id can't break or disguise the line. An item with
// no id (a hand-edited board) is `undefined`, never a throw (Ultron's L-d on M-A): this
// runs after the board is written, where a throw would answer 500 for a write that landed.
const logId = id => {
  const s = String(JSON.stringify(id));
  const cut = s.length > 66 ? `${s.slice(0, 65)}..."` : s;
  return cut.replace(/[^\x20-\x7e]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
};
const logIds = ids => ids.map(logId).join(', ');
// The one log line a write without the token on a marked item makes (Ultron's L4 on M2):
// ids, the `by` word and what happened, never an item's words. null when there is none.
export function markerNote({ by, refused = null, unmarked = [], removed = [], back = null }) {
  const who = `by ${byWord(by)}`;
  if (back !== null) return `board: refused bringing back marked item ${logId(back)} from the archive without the token (${who})`;
  if (refused) {
    const why = { set: 'it put the marker on', twice: 'the board held its id more than once', changed: 'it changed the item' }[refused.kind];
    return `board: refused a write without the token (${who}) on marked item ${logId(refused.id)}: ${why}`;
  }
  const parts = [];
  if (unmarked.length > 0) parts.push(`unmarked ${logIds(unmarked)}`);
  if (removed.length > 0) parts.push(`removed ${logIds(removed)}`);
  return parts.length > 0 ? `board: a write without the token (${who}) on marked items: ${parts.join('; ')}` : null;
}
// The archive's way back (unarchive, below): an item that carries the marker comes back
// only by a write with the token, like the marker going on. The words, or null.
function markedBack(items, by) {
  if (by === MARKER_WRITER) return null;
  return (Array.isArray(items) ? items : []).find(i => i && typeof i === 'object' && i.bundle === true) ?? null;
}
export function markedBackRefusal(items, by) {
  const t = markedBack(items, by);
  return t ? `${MARKED_BACK_SAYS} (item ${JSON.stringify(t.id)})` : null;
}

// When each item was finished, kept by the server: the writers never have to.
// It is worked out against the board this write replaces:
//   - an item that enters Done without a doneAt gets this write's time;
//   - an item still in Done that arrives without one gets its old value back,
//     so a writer that rebuilds its items from text, lane and tag can't wipe it;
//   - an item outside Done carries none, so one that leaves Done loses it.
// A doneAt a writer sends with a Done item is kept as sent. Items finished
// before this existed have none, and keep having none while they stay in Done.
export function stampDone(todos, previous, now = Date.now()) {
  const before = byIdText(previous);
  const at = new Date(now).toISOString();
  return todos.map(t => {
    if (t.lane === 'done' && typeof t.doneAt === 'string' && t.doneAt !== '') return t;
    const { doneAt: _dropped, ...rest } = t;
    if (t.lane !== 'done') return 'doneAt' in t ? rest : t;
    const old = before.get(idText(t.id));
    if (old?.lane !== 'done') return { ...rest, doneAt: at };
    return isInstant(old.doneAt) ? { ...rest, doneAt: old.doneAt } : rest;
  });
}

// When each item was made (board 17924110), kept by the server like doneAt, so the
// morning brief can tell an old P1 from a new one. Worked out against the board this
// write replaces:
//   - an item already on it keeps the createdAt it had there, whatever the writer
//     sends, so an edit (or a writer that rebuilds its items) can't change or wipe it;
//   - an item that was on it with no createdAt at all was made before this existed:
//     it gets null, "unknown", and keeps it. Its date is never guessed;
//   - an item new to the board gets this write's time, unless it brings a createdAt
//     of its own (an instant, or null): a restore from todos-history/ or an item
//     back from the archive keeps the date it was made, or its "unknown".
// `unknownWhenNew` (restore-todos.mjs) marks a new item that brings none as unknown
// rather than as made now: an old copy's items were not made at the restore.
export function stampCreated(todos, previous, now = Date.now(), { unknownWhenNew = false } = {}) {
  const before = byIdText(previous);
  const at = new Date(now).toISOString();
  const known = v => v === null || isInstant(v);
  return todos.map(t => {
    const old = before.get(idText(t.id));
    if (old) {
      const kept = known(old.createdAt) ? old.createdAt : null;
      return t.createdAt === kept ? t : { ...t, createdAt: kept };
    }
    if (known(t.createdAt)) return t;
    return { ...t, createdAt: unknownWhenNew ? null : at };
  });
}

// restoredAt: when an item last came back from the archive. Carried like createdAt
// (an item on the board keeps the one it had; a new one keeps what it brings), so the
// next archive move counts its days from its return, not from its old doneAt.
function carryRestored(todos, previous) {
  const before = byIdText(previous);
  return todos.map(t => {
    const old = before.get(idText(t.id));
    if (!old) return t;
    const { restoredAt: _sent, ...rest } = t;
    if (isInstant(old.restoredAt)) return t.restoredAt === old.restoredAt ? t : { ...rest, restoredAt: old.restoredAt };
    return 'restoredAt' in t ? rest : t;
  });
}

// ---- the done-lane archive (board 17924110) ----
//
// Every PUT carries every item, so the Done lane, which only grows, is most of every
// save (64% of the 632 KB board on 2026-11-25). With `board.archiveDays` set in
// config, the server moves Done items finished more than that many days ago into an
// archive file beside the other runtime data, under the same lock as every PUT, and
// nothing is ever deleted: each item lives in exactly one of the two files, an archived
// one is read at GET /api/todos/archive, and POST /api/todos/archive/restore brings it
// back.

export const DAY_MS = 24 * 60 * 60 * 1000;
// A Done item with no doneAt has been in Done since before the server began stamping
// doneAt (Orbit Phase 1, live 2026-10-21: stampDone stamps every item that enters
// Done). Its real date is unknown, so the archive counts its days from the end of that
// day, the latest it can have been finished: it is never archived sooner than a dated
// item of 2026-10-21 would be, and its doneAt stays absent in the archive (never made up).
export const UNDATED_DONE = Date.parse('2026-10-22T00:00:00.000Z');
// The move waits for the board to have been quiet this long, so it never lands between
// a writer's PUT and the GET that checks it (Jarvis's board-write reads back every
// write; a move in between would show it items missing).
export const ARCHIVE_QUIET_MS = 2 * 60 * 1000;

const instantMs = v => (isInstant(v) ? Date.parse(v) : null);
// The moment a Done item's days in Done are counted from: its doneAt (or UNDATED_DONE),
// or its return from the archive if that is later.
export function archiveClock(t) {
  const done = instantMs(t?.doneAt) ?? UNDATED_DONE;
  const back = instantMs(t?.restoredAt);
  return back !== null && back > done ? back : done;
}

// The items a move would take: Done ones whose clock is at least `days` whole days old.
export function pickArchivable(list, { days, now = Date.now() }) {
  if (!Number.isInteger(days) || days < 1) return [];
  const cutoff = now - days * DAY_MS;
  return (Array.isArray(list) ? list : []).filter(t => t && t.lane === 'done' && archiveClock(t) <= cutoff);
}

// The size guard on the move (board 4a5bcb4d, 2026-12-16). On 12-03 the board was 588
// bytes under its save limit when the first move ran, and on 12-16 a busy week of Done
// items (outcome text appended as each closes) had it at 89% with the 14-day move taking
// 4 items. So the move also watches the board's size: when what would stay is over
// PRESSURE_HIGH_SHARE of the save limit, it takes more Done items, oldest finished first,
// until the board is at PRESSURE_LOW_SHARE or under, but never one whose clock (the later
// of doneAt and restoredAt) is under PRESSURE_MIN_AGE_MS old: what was finished today
// stays in Done, and so does what was brought back today. It works only while the
// archive is on (off is off), and it can't shrink the open lanes: past it, the size alert
// (lib/alerts.mjs) tells the lead.
export const PRESSURE_HIGH_SHARE = 0.8;
export const PRESSURE_LOW_SHARE = 0.7;
export const PRESSURE_MIN_AGE_MS = DAY_MS;

// The Done items the size guard takes on top of `taken` (the items the day rule picked),
// oldest clock first; on equal clocks the one earlier on the board first. Empty while
// what stays is at or under `highShare` of `maxBytes`.
export function pickUnderPressure(list, { now = Date.now(), maxBytes = BOARD_MAX_BODY, taken = [], highShare = PRESSURE_HIGH_SHARE, lowShare = PRESSURE_LOW_SHARE, minAgeMs = PRESSURE_MIN_AGE_MS } = {}) {
  const board = Array.isArray(list) ? list : [];
  const out = new Set(taken);
  const stay = board.filter(t => !out.has(t));
  let bytes = bodyBytes(stay);
  if (bytes <= maxBytes * highShare) return [];
  const cutoff = now - minAgeMs;
  const candidates = stay
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t && t.lane === 'done' && archiveClock(t) <= cutoff)
    .sort((a, b) => archiveClock(a.t) - archiveClock(b.t) || a.i - b.i);
  const picked = [];
  for (const { t } of candidates) {
    if (bytes <= maxBytes * lowShare) break;
    picked.push(t);
    // The item and the comma that joined it to the list.
    bytes -= bodyBytes(t) + 1;
  }
  return picked;
}

// Raised for a request the archive can't carry out. `status` is the HTTP answer.
//   ARCHIVED     a write brings back an id that is in the archive (409);
//   NOT_ARCHIVED a restore names an id the archive doesn't hold (404);
//   ON_BOARD     a restore names an id that is on the board already (409);
//   ARCHIVED_TWICE a restore names an id the archive holds more than once, as 7 and "7"
//                say (409): which copy comes back is not guessed (board 3f219dfa);
//   UNREADABLE   the archive file can't be read or parsed (500): nothing is moved.
export class ArchiveError extends Error {
  constructor(code, message, ids = []) {
    super(message);
    this.code = code;
    this.ids = ids;
    this.status = { ARCHIVED: 409, NOT_ARCHIVED: 404, ON_BOARD: 409, ARCHIVED_TWICE: 409, TOO_BIG: 409, NEEDS_FORCE: 409, UNREADABLE: 500, BOARD_UNREADABLE: 500 }[code] ?? 500;
  }
}
//   TOO_BIG          bringing items back would leave a board too big to save (Ultron L4);
//   NEEDS_FORCE      a restore of the pre-archive copy, asked without --force (Ultron M1);
//   BOARD_UNREADABLE the board can't be read or parsed, so nothing is brought back (L2).
const idList = ids => ids.map(id => JSON.stringify(id)).join(', ');

// The board's PUT cap (routes.mjs answers 413 past it; defined here so the store can
// check against it without importing the routes). Every PUT carries every item.
export const BOARD_MAX_BODY = 1024 * 1024;
// Bringing items back from the archive (a restore, Bring back, --unarchive-all) is
// refused when the board would be within this much of the cap: past it, every save
// from every writer fails, so a bring-back must leave room for the next edits.
export const RESTORE_HEADROOM = 128 * 1024;
const bodyBytes = list => Buffer.byteLength(JSON.stringify(list));
// A createdAt, restoredAt or doneAt more than this far ahead of the server's clock is
// refused (Ultron L3): a far-future doneAt would keep an item out of the archive for
// ever, and a future createdAt would read as new to the morning brief.
export const FUTURE_SLACK_MS = 5 * 60 * 1000;
// Past this, the archive file is said in the log on each move: it is read whole on
// every move and bring-back.
export const ARCHIVE_WARN_BYTES = 10 * 1024 * 1024;

// The order the archive is read in (GET /api/todos/archive, the page): newest finished
// first; undated items after the dated ones, the last archived first.
export function archiveOrder(list) {
  const done = t => instantMs(t?.doneAt);
  return (Array.isArray(list) ? list : []).map((t, i) => ({ t, i })).sort((a, b) => {
    const da = done(a.t), db = done(b.t);
    if (da !== null && db !== null) return db - da || b.i - a.i;
    if (da !== null) return -1;
    if (db !== null) return 1;
    return b.i - a.i;
  }).map(x => x.t);
}

// Refuses a createdAt, restoredAt or doneAt more than FUTURE_SLACK_MS ahead of `now`
// that this write brings (one already on the board as it is passes, so a board saved
// before this check can still be saved).
function checkClock(todos, previous, now) {
  const before = byIdText(previous);
  const limit = now + FUTURE_SLACK_MS;
  for (const t of todos) {
    for (const field of ['createdAt', 'restoredAt', 'doneAt']) {
      const v = t[field];
      if (!isInstant(v) || Date.parse(v) <= limit || before.get(idText(t.id))?.[field] === v) continue;
      throw new InvalidBoardError(`item ${JSON.stringify(t.id)}: ${field} is more than 5 minutes ahead of the server's clock (got ${v})`);
    }
    // When he was asked, to the second it names, as the lead's writer reads it.
    const asked = t.ask?.asked;
    if (isInstant(asked) && Math.floor(Date.parse(asked) / 1000) * 1000 - now > ASKED_AHEAD_MS && before.get(idText(t.id))?.ask?.asked !== asked) {
      throw new InvalidBoardError(`item ${JSON.stringify(t.id)}: ask.asked is in the future: it is when he was asked (got ${asked})`);
    }
  }
}

// ---- the lock shared by every process that writes the board (Ultron L1) ----
//
// The server and restore-todos.mjs are two processes writing the same two files (the
// board and its archive), and the store's queue orders only one process's writes. So
// every write, in either process, first takes `<board>.lock`: its pid, time and token
// are written to a temp file of its own, which is then link()ed to the lock's name, so
// the lock appears whole or not at all and is never seen empty (Ultron's re-read L-A:
// a created-but-unwritten lock read as stale). A second writer waits for it (polling,
// up to LOCK_WAIT_MS) and then gives up with an error that names the holder, writing
// nothing. Only the holder (its token) removes it. A lock whose pid is not running (a
// crash) is broken at once; one older than LOCK_STALE_MS is broken whatever its pid (a
// write takes milliseconds, and a pid can be reused after a crash). Every lock broken or
// put back is logged (L-B).
export const LOCK_WAIT_MS = 10 * 1000;
export const LOCK_STALE_MS = 60 * 1000;
const LOCK_POLL_MS = 20;
const pause = ms => new Promise(r => setTimeout(r, ms));
const running = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // alive, someone else's
  }
};
// A lock that can't be read as pid, time and token is never one this code wrote (it
// links whole files), so it is a hand-made or damaged file, or one an older version was
// still writing. It is broken only once its file is LOCK_PARTIAL_GRACE_MS old, so even
// a writer that creates first and writes after is never broken mid-write (L-A).
export const LOCK_PARTIAL_GRACE_MS = 5 * 1000;
const readLock = async lockPath => {
  try {
    const [raw, info] = await Promise.all([readFile(lockPath, 'utf8'), stat(lockPath)]);
    const m = /^(\d+) (\d+) (\S+)\n?$/.exec(raw);
    return m
      ? { raw, pid: Number(m[1]), at: Number(m[2]), token: m[3], whole: true, mtimeMs: info.mtimeMs }
      : { raw, pid: null, at: null, token: null, whole: false, mtimeMs: info.mtimeMs };
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
};
const isStale = (held, now) => (held.whole
  ? held.pid <= 0 || !running(held.pid) || now - held.at > LOCK_STALE_MS
  : now - held.mtimeMs > LOCK_PARTIAL_GRACE_MS);

const lockWords = held => `pid ${Number.isInteger(held?.pid) ? held.pid : 'unknown'}, taken ${Number.isFinite(held?.at) ? new Date(held.at).toISOString() : 'at an unknown time'}`;

export async function acquireBoardLock(lockPath, { waitMs = LOCK_WAIT_MS, log = line => console.error(line) } = {}) {
  const token = randomBytes(8).toString('hex');
  const until = performance.now() + waitMs;
  const name = basename(lockPath);
  let madeFolder = false;
  for (;;) {
    // Whole in a temp file first, then linked: link() fails with EEXIST while another
    // lock is there, and never replaces it.
    const fresh = `${lockPath}.new-${process.pid}-${token}`;
    try {
      await writeFile(fresh, `${process.pid} ${Date.now()} ${token}\n`, { flag: 'wx', mode: 0o600 });
      try {
        await link(fresh, lockPath);
        return token;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      } finally {
        await unlink(fresh).catch(() => {});
      }
    } catch (err) {
      // The board's folder isn't there yet (its first write): made, then tried again.
      if (err.code === 'ENOENT' && !madeFolder) {
        await mkdir(dirname(lockPath), { recursive: true, mode: 0o700 });
        madeFolder = true;
        continue;
      }
      throw new Error(`could not take the board's lock (${err.code ?? err.message}), so nothing was written`);
    }
    const held = await readLock(lockPath);
    if (held && isStale(held, Date.now())) {
      // Moved aside first (a rename is atomic), then checked: if what moved is not the
      // lock judged stale (another writer broke it and took a new one in between), it
      // is put back with link(), which never replaces a lock taken since.
      const aside = `${lockPath}.stale-${process.pid}-${token}`;
      try {
        await rename(lockPath, aside);
        const moved = await readFile(aside, 'utf8').catch(() => null);
        if (moved !== held.raw) {
          const back = await link(aside, lockPath).then(() => true, () => false);
          log(`board: ${back ? 'put back' : 'could not put back'} a lock ${name} taken since the stale one was judged (${lockWords(await readLock(back ? lockPath : aside).catch(() => null))})`);
        } else {
          log(`board: broke a stale lock ${name} (${held.whole ? `${lockWords(held)}; ${running(held.pid) ? `held over ${LOCK_STALE_MS / 1000} s` : 'that process is gone'}` : `not a whole lock, unchanged for over ${LOCK_PARTIAL_GRACE_MS / 1000} s`})`);
        }
        await unlink(aside).catch(() => {});
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      continue;
    }
    if (performance.now() >= until) {
      const err = new Error(`the board is being written by another process (pid ${held?.pid ?? 'unknown'}, lock ${basename(lockPath)}); nothing was written, try again`);
      err.code = 'BOARD_LOCKED';
      throw err;
    }
    await pause(LOCK_POLL_MS);
  }
}

export async function releaseBoardLock(lockPath, token) {
  const held = await readLock(lockPath).catch(() => null);
  if (held?.token === token) await unlink(lockPath).catch(() => {});
}

const asidePrefix = path => `${basename(path)}.corrupt-`;
// A history copy is named for the UTC millisecond it was made: ISO 8601 with
// the separators dropped, todos-yyyymmddThhmmssSSSZ.json. Every name is the
// same width, so sorting the names sorts the copies by time and pruning needs
// nothing but the names.
const stamp = ms => new Date(ms).toISOString().replace(/[-:.]/g, '');
const COPY = /^todos-\d{8}T\d{9}Z\.json$/;
// The copy kept before the first archive move: a name of its own, so prune() never
// counts it and it outlives the rolling 20. Listed and restored like the others.
const PINNED = /^todos-pre-archive-\d{8}T\d{9}Z\.json$/;
const copyStamp = name => name.slice(name.lastIndexOf('-') + 1);
// Numbers every temp file this process writes (see write()). Module-wide, not
// per store, because two stores in one process can share a path.
let tmpSeq = 0;
// A board's revision is a hash of the bytes on disk, so it needs no state of
// its own: it survives a restart, a restore-todos.mjs run changes it like any
// other write, and two servers reading one file agree on it. A board that does
// not exist yet has the revision null.
export const revisionOf = raw => createHash('sha256').update(raw).digest('hex').slice(0, 16);

// Raised by save() when the caller's revision is not the board's. It carries
// the board's current revision so the route can hand it back.
export class StaleRevisionError extends Error {
  constructor(expected, current) {
    super(`the board changed since revision ${expected} was read (it is now ${current ?? 'empty'}); re-read it and apply the change again`);
    this.code = 'STALE_REVISION';
    this.expected = expected;
    this.current = current;
  }
}

const SEED = [
  { id: 1, text: 'Route bulk transcript cleanup to Haiku — Sonnet is overkill', lane: 'idea', tag: 'Usage' },
  { id: 2, text: 'Cron: weekly digest of all Cowork project status', lane: 'idea', tag: 'Crons' },
  { id: 3, text: 'Rewrite the nightly-sync cron so it retries on 429', lane: 'doing', tag: 'Crons' }
];

// The page prints every tag in uppercase, so `Pi` and `pi` look identical on
// screen while being two different strings on disk — and the grouping that
// case-folds them only hides the fork, it does not close it. Unify on write:
// within one list, tags that differ only by case take the casing already in
// the majority (ties to the first seen), so a new item typed in lowercase
// joins the group it visibly belongs to. Distinct tags are never touched, and
// an item with no tag stays without one.
// A group that holds an item marked for agents (`bundle: true`) takes the marked items'
// casing instead (the majority among them, ties to the first seen), whatever the others
// say (Ultron's L-e on M-A, board 8c1485b0): a marked item may not be changed without the
// board's write token, so the other items join its casing rather than recase it, and a
// write that adds "INFRA" items beside a marked "Infra" one is saved, not refused.
export function unifyTags(todos) {
  const tally = new Map(); // folded -> Map(casing -> count), insertion-ordered
  const markedTally = new Map(); // the same, for the marked items alone
  const count = (map, folded, tag) => {
    if (!map.has(folded)) map.set(folded, new Map());
    const casings = map.get(folded);
    casings.set(tag, (casings.get(tag) ?? 0) + 1);
  };
  for (const t of todos) {
    if (typeof t.tag !== 'string') continue;
    const tag = t.tag.trim();
    if (!tag) continue;
    const folded = tag.toLowerCase();
    count(tally, folded, tag);
    if (t.bundle === true) count(markedTally, folded, tag);
  }
  const canonical = new Map();
  for (const [folded, all] of tally) {
    let best = null, bestCount = 0;
    for (const [casing, n] of markedTally.get(folded) ?? all) {
      if (n > bestCount) { best = casing; bestCount = n; }
    }
    canonical.set(folded, best);
  }
  return todos.map(t => {
    if (typeof t.tag !== 'string') return t;
    const tag = t.tag.trim();
    return { ...t, tag: tag ? canonical.get(tag.toLowerCase()) : tag };
  });
}

// Every PUT replaces the whole board, and nothing used to keep the one it
// replaced: a single bad write was enough to lose the board outright, as it
// did on 2026-10-07. Each write now copies the board it is about to replace
// into `historyDir` first and keeps the newest `keep` copies, so a bad write
// is one command to undo (restore-todos.mjs).
//
// The archive (board 17924110) is a second file, `archivePath`, written only from
// inside the same queue as the board, so a move, a restore and a PUT never interleave.
// It defaults to data/todos-archive.json beside the board, where the other runtime
// data lives (gitignored), and is written 0600.
export function createTodoStore(path, {
  historyDir = join(dirname(path), 'todos-history'),
  keep = 20,
  archivePath = join(dirname(path), 'data', 'todos-archive.json'),
  lockPath = `${path}.lock`,
  lockWaitMs = LOCK_WAIT_MS,
  maxBytes = BOARD_MAX_BODY,
  // Told of the list each save() put on disk, after it (lib/tell-when.mjs): an item finished and
  // opened again between two looks at the board was still finished. It never fails a save.
  onSaved = () => {},
  log = line => console.error(line)
} = {}) {
  const keepCopy = async (prefix = 'todos-') => {
    let raw;
    try {
      raw = await readFile(path);
    } catch (err) {
      if (err.code === 'ENOENT') return; // the first write: there is no board to keep yet
      throw err;
    }
    // 0700 and 0600 (Ultron L8): the copies are the board. A mode applies only to what
    // this creates; a folder or file made before keeps its mode until changed by hand.
    await mkdir(historyDir, { recursive: true, mode: 0o700 });
    // Exclusive create (`wx`), so one copy can never replace another. Two
    // writes in the same millisecond want the same name; the later one moves
    // to the next free millisecond rather than taking a suffix, which keeps
    // one name format and keeps a later copy sorting later. A `-1` would not:
    // `-` sorts before the `.` of `.json`, so it would list as the older one.
    // Each EEXIST is a name already taken, so the walk passes at most as many
    // names as the directory holds. Date.now() rather than new Date(), so a
    // test can pin the clock.
    for (let t = Date.now(); ; t++) {
      try {
        await writeFile(join(historyDir, `${prefix}${stamp(t)}.json`), raw, { flag: 'wx', mode: 0o600 });
        return;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      }
    }
  };

  // Best-effort, and only once the board is written: a copy that cannot be
  // deleted now is retried by the next write's prune, and must not fail a
  // write that already landed. Only names this store makes are counted, so
  // nothing else in the directory is ever deleted.
  const prune = async () => {
    const names = (await readdir(historyDir).catch(() => [])).filter(f => COPY.test(f)).sort();
    const surplus = names.slice(0, Math.max(0, names.length - keep));
    await Promise.all(surplus.map(f => unlink(join(historyDir, f)).catch(() => {})));
  };

  // Every write in this process goes through one queue, so the revision check
  // in save() and the rename that follows it cannot interleave with another
  // write: a check that passed is still true when the board is replaced. A
  // failed write does not jam the queue.
  // Each write also holds the board's lock file for its length (acquireBoardLock,
  // above), so the server and restore-todos.mjs never write the board or the archive
  // at the same time.
  let queue = Promise.resolve();
  const locked = async fn => {
    const token = await acquireBoardLock(lockPath, { waitMs: lockWaitMs, log });
    try {
      return await fn();
    } finally {
      await releaseBoardLock(lockPath, token);
    }
  };
  const serial = fn => {
    const task = () => locked(fn);
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  };
  // The board a write is about to replace, for stampDone(). A board that isn't
  // there yet, or can't be parsed, has no items to carry a doneAt over from; a
  // board that can't be read at all is refused by keepCopy() before the rename.
  const readPrevious = async () => {
    try {
      const list = JSON.parse(await readFile(path, 'utf8'));
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  // The board for a bring-back, read strictly (Ultron L2): readPrevious() answers [] for
  // a board it can't parse, and adding the archive's items to [] would write a board of
  // only those items over the real one. Missing or unreadable, nothing is brought back.
  const readBoardStrict = async () => {
    try {
      const list = JSON.parse(await readFile(path, 'utf8'));
      if (!Array.isArray(list)) throw new Error('the file does not contain a list');
      return list;
    } catch (err) {
      throw new ArchiveError('BOARD_UNREADABLE', `the board could not be read (${err.code ?? err.message}), so nothing was brought back from the archive`);
    }
  };
  const currentRevision = async () => {
    try {
      return revisionOf(await readFile(path));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  };

  // The archive as a list. No file yet is an empty archive; a file that can't be read
  // or parsed is an error, so a move or a restore never writes over it.
  const readArchive = async () => {
    let raw;
    try {
      raw = await readFile(archivePath, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return { list: [], exists: false };
      throw new ArchiveError('UNREADABLE', `could not read the board's archive: ${err.message}`);
    }
    try {
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) throw new Error('the file does not contain a list');
      return { list, exists: true, bytes: Buffer.byteLength(raw) };
    } catch (err) {
      throw new ArchiveError('UNREADABLE', `the board's archive could not be parsed (${err.message}); nothing was moved`);
    }
  };
  // Write-then-rename, as for the board, and 0600: the archive holds board content.
  // Answers the bytes written.
  const writeArchive = async list => {
    await mkdir(dirname(archivePath), { recursive: true, mode: 0o700 });
    const tmp = `${archivePath}.tmp-${process.pid}-${Date.now()}-${++tmpSeq}`;
    const text = JSON.stringify(list, null, 2);
    try {
      await writeFile(tmp, text, { mode: 0o600 });
      await rename(tmp, archivePath);
    } catch (err) {
      await unlink(tmp).catch(() => {});
      throw err;
    }
    return Buffer.byteLength(text);
  };
  // What the panel and the PUT's archived-id check need, kept in memory (Ultron L5) and
  // read again only when the file's time or length changed: a write here, or one by
  // restore-todos.mjs in its own process. { items, bytes, ids } or, unreadable, a throw.
  let summary = null;
  const archiveSummary = async () => {
    let info;
    try {
      info = await stat(archivePath);
    } catch (err) {
      if (err.code === 'ENOENT') return { items: 0, bytes: 0, ids: new Set() };
      throw new ArchiveError('UNREADABLE', `could not read the board's archive: ${err.message}`);
    }
    // Whole milliseconds (a file time set back by hand keeps no finer part); every
    // write of the archive is a rename, so a new inode tells two writes in one ms apart.
    const key = `${Math.floor(info.mtimeMs)}:${info.size}:${info.ino}`;
    if (summary?.key === key) return summary;
    const { list } = await readArchive();
    summary = { key, items: list.length, bytes: info.size, ids: idSet(list) };
    return summary;
  };

  const validate = todos => {
    if (!Array.isArray(todos)) throw new InvalidBoardError('todos must be an array');
    const places = new Map();
    for (const [i, t] of todos.entries()) {
      if (t === null || typeof t !== 'object' || Array.isArray(t)) throw new InvalidBoardError('every item must be an object');
      // The fields every reader takes for granted (the page, the mod, the morning
      // brief): an id to find the item by, its text, and a tag that is text when
      // there is one. A bad id names the item by its place in the list.
      if (!((typeof t.id === 'string' && t.id !== '') || (typeof t.id === 'number' && Number.isFinite(t.id)))) {
        throw new InvalidBoardError(`item ${i + 1}: id must be non-empty text or a number`);
      }
      // One id, one item, from every writer, the token's included (Ultron's M-A on the
      // marker rule, board b6bf25ff): with two, the bundle check offers the marked one
      // and the lead's lookup (board.py find) takes the first, so a run could be briefed
      // from the other's words. 7 and "7" count as one id: board.py's prefix match reads
      // ids as text.
      const key = String(t.id);
      if (places.has(key)) {
        throw new InvalidBoardError(`item ${JSON.stringify(t.id)}: this id is on more than one item (places ${places.get(key)} and ${i + 1} in the list); every item needs an id of its own`);
      }
      places.set(key, i + 1);
      if (typeof t.text !== 'string') throw new InvalidBoardError(`item ${JSON.stringify(t.id)}: text must be text`);
      if (t.tag !== undefined && typeof t.tag !== 'string') throw new InvalidBoardError(`item ${JSON.stringify(t.id)}: tag must be text, or left out`);
      if (typeof t.tag === 'string' && chars(t.tag.trim()) > TAG_MAX) throw new InvalidBoardError(`item ${JSON.stringify(t.id)}: tag must be at most ${TAG_MAX} characters`);
      if (typeof t.tag === 'string' && hasHiddenChars(t.tag)) throw new InvalidBoardError(`item ${JSON.stringify(t.id)}: tag ${UNSAFE_SAYS}`);
      if (!LANES.has(t.lane)) throw new InvalidBoardError(`unknown lane: ${t.lane}`);
      if (t.priority != null && !PRIORITIES.has(t.priority)) throw new InvalidBoardError(`unknown priority: ${t.priority}`);
      if (t.due != null && t.due !== '' && !isDueDate(t.due)) {
        throw new InvalidBoardError(`item ${JSON.stringify(t.id)}: due must be a date written YYYY-MM-DD, or empty for none (got ${JSON.stringify(t.due)})`);
      }
      checkFields(t);
    }
  };

  // The write itself. Only ever called from inside serial().
  //   reclaim    an item that is in the archive may come back with this write (a
  //              restore from todos-history/, the archive's own restore route): it is
  //              stamped restoredAt and taken out of the archive once the board is
  //              written. Without it, such a write is refused (ArchiveError ARCHIVED):
  //              it can only come from a copy of the board read before the move.
  //   restoring  an item new to the board with no createdAt gets null, not now.
  //   markerBy   set by save() only: who the write is by (lib/board-token.mjs's `by`),
  //              for markerRefusal. The other writers (restore-todos.mjs, the archive)
  //              pass none and are not checked: they put back what a checked write made.
  const writeUnlocked = async (todos, { reclaim = false, restoring = false, markerBy } = {}) => {
    validate(todos);
    const previous = await readPrevious();
    // The marker's rule reads the list as it will be written, tags unified (Ultron's L2 on
    // M2). The other items never recase a marked item's tag (unifyTags gives its group the
    // marked casing, his L-e on M-A); a marked item's own tag sent in another casing is
    // still a change to it.
    let input = tidyNext(unifyTags(todos));
    let leaves = null;
    if (markerBy !== undefined) {
      const refused = markerCheck(input, previous, markerBy.by);
      if (refused) {
        log(markerNote({ by: markerBy.by, refused }));
        throw new InvalidBoardError(refused.words);
      }
      input = markedIntoDone(input, previous, markerBy.by);
      leaves = markerLeaves(input, previous, markerBy.by);
    }
    const now = Date.now();
    // Only ids the board doesn't hold can be coming back from the archive, so the
    // archive is read only for a write that adds something. One that can't be read
    // doesn't block the write: a stale copy is caught by its revision first, and a
    // broken archive must never stop the board from saving.
    checkClock(todos, previous, now);
    // Ids are matched as text (idText), so an archived 7 is the board's "7".
    const onBoard = idSet(previous);
    const fresh = todos.filter(t => !onBoard.has(idText(t.id))).map(t => t.id);
    let back = [];
    let archived = [];
    if (fresh.length > 0) {
      const ids = await archiveSummary().then(a => a.ids, () => new Set());
      back = fresh.filter(id => ids.has(idText(id)));
      if (back.length > 0) archived = await readArchive().then(a => a.list, () => []);
      if (back.length > 0 && !reclaim) {
        throw new ArchiveError('ARCHIVED',
          `${back.length === 1 ? 'item' : 'items'} ${idList(back)} ${back.length === 1 ? 'is' : 'are'} in the archive, so this copy of the board was read before the archive move: re-read the board, or bring ${back.length === 1 ? 'it' : 'them'} back with POST /api/todos/archive/restore`,
          back);
      }
    }
    const returning = new Set(back.map(idText));
    const at = new Date(now).toISOString();
    // For an item coming back, the archive's copy is the one it replaces: it keeps the
    // createdAt the archive kept (a copy made before createdAt existed brings none), and
    // an undated Done item stays undated rather than being stamped as finished now. The
    // copy is the one archivedCopies names, so a second archived copy written the other
    // way never lends this item its dates.
    const prior = returning.size === 0 ? previous : [...previous, ...back.map(id => archivedCopies(archived, id).at(-1))];
    const stamped = stampCreated(carryRestored(stampDone(input, prior, now), prior), prior, now, { unknownWhenNew: restoring });
    const unified = returning.size === 0 ? stamped : stamped.map(t => (returning.has(idText(t.id)) ? { ...t, restoredAt: at } : t));
    // A write that brings items back must leave the board savable (Ultron L4).
    if (returning.size > 0 && bodyBytes(unified) > maxBytes - RESTORE_HEADROOM) {
      throw new ArchiveError('TOO_BIG',
        `bringing ${returning.size} item${returning.size === 1 ? '' : 's'} back would make the board ${Math.round(bodyBytes(unified) / 1024)} KB, within ${RESTORE_HEADROOM / 1024} KB of its ${Math.round(maxBytes / 1024)} KB save limit, so nothing was written: bring fewer back, or raise the limit first`,
        back);
    }
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    // Write-then-rename: a crash or a full disk part-way through a direct
    // writeFile leaves exactly the truncated JSON that used to trigger the
    // seed-over-the-top path above. A rename within one directory is atomic,
    // so what is on disk is always a complete list — the old one or the new.
    // Each write needs a temp file of its own for that to hold. pid + time
    // alone was shared by two writes in the same millisecond: both wrote
    // into the one file, the first rename could put a torn list in place,
    // and the second found its temp file gone. The counter tells apart the
    // writes of one process, the pid tells apart processes (the server and
    // restore-todos.mjs), so no two live writers can share a name.
    const tmp = `${path}.tmp-${process.pid}-${Date.now()}-${++tmpSeq}`;
    const text = JSON.stringify(unified, null, 2);
    try {
      await writeFile(tmp, text, { mode: 0o600 }); // the board, 0600 from its next write (L8)
      // The copy is the last step before the rename, so it holds the board
      // this rename replaces. Only a second write renaming in between can
      // make them differ: both then keep the same board, and the one renamed
      // first is replaced an instant later without a copy. Within this
      // process serial() rules that out; a second process (restore-todos.mjs)
      // writing at the same instant still could. If no copy can be made, the
      // board is left alone: replacing it with nothing kept is the
      // unrecoverable write this exists to prevent, and a refused write says
      // so out loud where a skipped copy would say nothing until the copy was
      // needed.
      await keepCopy().catch(err => {
        throw new Error(`could not keep a copy of the board before replacing it, so it was not replaced: ${err.message}`);
      });
      await rename(tmp, path);
    } catch (err) {
      await unlink(tmp).catch(() => {});
      throw err;
    }
    await prune();
    // The board is written: nothing about its log line may fail the write now (Ultron's
    // L-d on M-A), or the writer is told 500 for a save that landed and sends it again.
    try {
      const note = leaves && markerNote({ by: markerBy.by, ...leaves });
      if (note) log(note);
    } catch { /* the line is lost, the write stands */ }
    // The board is written first: a crash here leaves the item in both files, never in
    // neither. The next move or restore tolerates that (it is on the board, so a PUT
    // keeps it, and the archive's copy is replaced when it is moved again).
    // Only the copies that came back leave the archive (archivedCopies): with 7 and "7"
    // both archived and "7" brought back by a kept copy of the board, 7 stays there.
    if (returning.size > 0) {
      const { list } = await readArchive();
      const gone = new Set(back.flatMap(id => archivedCopies(list, id)));
      await writeArchive(list.filter(t => !gone.has(t)));
    }
    return { todos: unified, revision: revisionOf(text), returned: back };
  };

  // The archive move. In the queue, so it sees the board as the last write left it and
  // the next PUT sees the board it wrote: a writer holding the old revision gets a 409.
  const archiveUnlocked = async ({ days, now }) => {
    let info;
    try {
      info = await stat(path);
    } catch (err) {
      if (err.code === 'ENOENT') return { moved: 0, held: 'no board yet' };
      throw err;
    }
    if (now - info.mtimeMs < ARCHIVE_QUIET_MS) return { moved: 0, held: 'the board was written in the last two minutes' };
    let raw;
    let board;
    try {
      raw = await readFile(path, 'utf8');
      board = JSON.parse(raw);
      if (!Array.isArray(board)) throw new Error('the file does not contain a list');
    } catch (err) {
      throw new Error(`the board could not be read, so nothing was archived: ${err.message}`);
    }
    // The whole board is checked before anything is picked, and before either file is
    // touched, so a board the PUT rules refuse (a hand edit, say) leaves both files
    // exactly as they were and the move fails out loud. Checking only what stays was not
    // enough (Ultron's L-a on M-A, board 8c1485b0): with an id held twice, one copy due
    // and one not, the move's by-id filter dropped the copy that wasn't due from the
    // board while archiving the other, and what stayed passed.
    validate(board);
    const due = pickArchivable(board, { days, now });
    // The size guard (pickUnderPressure, above): more Done items, oldest first, only
    // while what stays would be over the high mark.
    const early = pickUnderPressure(board, { now, maxBytes, taken: due });
    const going = [...due, ...early];
    if (going.length === 0) return { moved: 0 };
    const archive = await readArchive();
    const ids = idSet(going);
    const stay = board.filter(t => !ids.has(idText(t.id)));
    // Before the first move, a copy of the whole board under a name prune() never
    // removes (todos-pre-archive-*.json), so the board as it was before any archive can
    // always be put back with restore-todos.mjs, however many saves come after.
    if (!archive.exists) await keepCopy('todos-pre-archive-');
    const at = new Date(now).toISOString();
    const moved = going.map(t => ({ ...t, ...('createdAt' in t ? {} : { createdAt: null }), archivedAt: at }));
    // Archive first, then the board: a crash between leaves an item in both, never
    // lost. One already in the archive (that crash's leftover) is replaced by the copy
    // on the board, which is the newer: the same id written the same way. An archived
    // copy whose id the moving item holds written the other way (an archived 7 while the
    // board's "7" moves; only a hand edit, or a board from before ids were matched as
    // text, makes one) is a different item and is kept beside it, counted as `clashing`
    // and logged, never dropped (Ultron's 12-16 read of L-a..L-f, board 3f219dfa). The
    // archive then holds the id twice: a restore of it by id answers 409 (ARCHIVED_TWICE)
    // and --unarchive-all refuses, until one id is changed by hand.
    const goingRaw = new Set(going.map(t => t.id));
    const kept = archive.list.filter(t => !goingRaw.has(t?.id));
    const clashing = kept.filter(t => ids.has(idText(t?.id))).length;
    const archiveBytes = await writeArchive([...kept, ...moved]);
    const written = await writeUnlocked(stay);
    return {
      moved: moved.length,
      // Of `moved`, how many the size guard took before their day (0 when it took none),
      // and the save body before and after as a share of the limit (whole percent).
      early: early.length,
      ...(early.length > 0 ? { share: { before: Math.round(bodyBytes(board) / maxBytes * 100), after: Math.round(bodyBytes(written.todos) / maxBytes * 100) } } : {}),
      ids: moved.map(t => t.id),
      first: !archive.exists,
      before: Buffer.byteLength(raw),
      after: Buffer.byteLength(JSON.stringify(written.todos, null, 2)),
      archived: kept.length + moved.length,
      // Archived copies kept beside a moved item whose id they hold written the other way.
      ...(clashing > 0 ? { clashing } : {}),
      archiveBytes,
      revision: written.revision
    };
  };

  // Reads the board and its revision from one read of the file.
  const load = async () => {
    let raw;
    try {
      raw = await readFile(path, 'utf8');
    } catch (err) {
      // Only a file that genuinely is not there gets seeded. The old blanket
      // catch also swallowed EACCES and every parse failure, and answered by
      // WRITING the seed over the user's backlog — destroying real work and
      // replacing it with three invented items that look exactly like real
      // ones.
      if (err.code === 'ENOENT') {
        // A corrupt file that was just renamed aside also leaves nothing at
        // `path` — indistinguishable from a genuine first run by ENOENT
        // alone. Seeding here would bury the backlog we just went out of
        // our way to preserve under three invented items, with nothing on
        // screen ever saying so. Only seed when no aside is on record.
        const siblings = await readdir(dirname(path)).catch(() => []);
        const asides = siblings.filter(f => f.startsWith(asidePrefix(path))).sort();
        if (asides.length > 0) {
          const latest = asides[asides.length - 1];
          throw new Error(
            `the to-do list is missing, but a previously corrupted version was set aside as ${latest} — ` +
            `nothing has replaced it, so the list is not being reseeded over it`
          );
        }
        // An archive means there was a board: seeding would put three invented items
        // in its place. restore-todos.mjs puts a copy back.
        const archived = await stat(archivePath).then(() => true, () => false);
        if (archived) {
          throw new Error('the to-do list is missing, but its archive is still there, so the list is not being reseeded: put a copy back with restore-todos.mjs');
        }
        return serial(() => writeUnlocked(SEED));
      }
      throw new Error(`could not read the to-do list: ${err.message}`);
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('the file does not contain a list');
    } catch (err) {
      // Preserve the damaged file — it is the only copy of the backlog — and
      // report the problem rather than papering over it. Date.now() alone is
      // not collision-proof: two corruptions landing in the same millisecond
      // produce the same aside name, and plain rename() silently replaces
      // whatever already sits there — the second "preserve" destroying the
      // first. A random suffix, written with an exclusive create (refuses to
      // overwrite an existing file), makes the name unique and makes
      // clobbering an already-preserved aside impossible rather than just
      // unlikely.
      let aside = null;
      for (let attempt = 0; attempt < 5 && !aside; attempt++) {
        const candidate = join(dirname(path), `${asidePrefix(path)}${Date.now()}-${randomBytes(4).toString('hex')}`);
        try {
          await writeFile(candidate, raw, { flag: 'wx', mode: 0o600 });
          aside = candidate;
        } catch (writeErr) {
          if (writeErr.code !== 'EEXIST') break; // nothing more we can do
        }
      }
      if (aside) await unlink(path).catch(() => {});
      throw new Error(
        aside
          ? `the to-do list could not be parsed (${err.message}); the file has been kept as ${basename(aside)}`
          : `the to-do list could not be parsed (${err.message}); it could not be preserved either`
      );
    }
    return { todos: parsed, revision: revisionOf(raw) };
  };

  // The last bodySize answer: { key (the file's time, length and inode), bytes }.
  let bodySeen = null;
  const store = {
    // The board and its revision, both from one read of the file, so a write
    // landing in between can never pair an old list with a new revision.
    async readState() {
      return load();
    },

    // A write that says which revision it was made from. With `ifMatch` set
    // (a revision, or a list of them), the board is replaced only if it is
    // still at that revision; otherwise StaleRevisionError, and nothing is
    // written. Without it, this is a plain write: that is how curl, Jarvis's
    // GET-modify-PUT and the Claude Code mod write, and they keep working.
    // `by` is who the write is by, as the board token's check said (`token`, `device`,
    // `open`; null when the caller has no check): the bundle marker's rule reads it
    // (markerRefusal).
    async save(todos, { ifMatch = null, by = null } = {}) {
      return serial(async () => {
        if (ifMatch !== null) {
          const wanted = Array.isArray(ifMatch) ? ifMatch : [ifMatch];
          const current = await currentRevision();
          if (!wanted.includes(current)) throw new StaleRevisionError(wanted[0], current);
        }
        const saved = await writeUnlocked(todos, { markerBy: { by } });
        try { onSaved(saved.todos); } catch { /* the hook's own trouble */ }
        return saved;
      });
    },

    async read() {
      return (await load()).todos;
    },

    // The board file's length in bytes, for the `board` panel that warns before
    // it reaches the PUT cap; 0 before the first write.
    async size() {
      try {
        return (await stat(path)).size;
      } catch (err) {
        if (err.code === 'ENOENT') return 0;
        throw err;
      }
    },

    // The board as a writer sends it, in bytes: the compact JSON of the list, which is what
    // the page and the lead's write tool PUT and what the save cap measures (board
    // d057ed73). The file is the same list written out with indents, some 6% longer, so an
    // alert on the file's length said 102% of a cap the board still fitted under (2026-12-05:
    // file 1,073,372, body 1,010,607 of 1,048,576). Read from the file, never through the
    // board's own read, which can seed a missing board; kept until the file's time, length
    // or inode changes, so a quiet board costs one stat a call. No file is 0. A file that
    // can't be read or parsed, or holds no list, answers its own length: the longer of the
    // two, so the alert errs toward warning.
    async bodySize() {
      let info;
      try {
        info = await stat(path);
      } catch (err) {
        if (err.code === 'ENOENT') return 0;
        throw err;
      }
      const key = `${info.mtimeMs}:${info.size}:${info.ino}`;
      if (bodySeen?.key === key) return bodySeen.bytes;
      let bytes = info.size;
      try {
        const list = JSON.parse(await readFile(path, 'utf8'));
        if (Array.isArray(list)) bytes = bodyBytes(list);
      } catch {
        bytes = info.size;
      }
      bodySeen = { key, bytes };
      return bytes;
    },

    async write(todos) {
      return (await serial(() => writeUnlocked(todos))).todos;
    },

    // Move Done items finished at least `days` days ago into the archive (above). A
    // board written in the last ARCHIVE_QUIET_MS is left for the next run ({ held }).
    async archiveDone({ days, now = Date.now() }) {
      if (!Number.isInteger(days) || days < 1) throw new Error('archiveDone needs a whole number of days, 1 or more');
      return serial(() => archiveUnlocked({ days, now }));
    },

    // A page of the archived items, newest finished first (archiveOrder), each with
    // its archivedAt: { total, offset, items }. Without a limit, all of them. With `id`, only
    // the copies with that id as text (7 and "7" are two copies the archive can hold).
    async archived({ offset = 0, limit = Infinity, id = null } = {}) {
      const all = archiveOrder((await readArchive()).list).filter(t => id === null || idText(t?.id) === id);
      return { total: all.length, offset, items: all.slice(offset, offset + limit) };
    },

    // The archive file's length in bytes and its item count, for the board panel,
    // from memory while the file is unchanged.
    async archiveSize() {
      const { items, bytes } = await archiveSummary();
      return { items, bytes };
    },

    // Bring archived items back to the board, as they were (a Done item comes back to
    // Done), stamped restoredAt so the next move counts their days from now. In the
    // queue like a PUT. Every id must be in the archive and none on the board, or
    // nothing is written. `by` is who the write is by, as for save(): an item that
    // carries the bundle marker comes back only with `token` (markedBackRefusal), and
    // with no word on who it is by, that is refused too.
    async unarchive(ids, { by = null } = {}) {
      if (!Array.isArray(ids) || ids.length === 0) throw new InvalidBoardError('ids must be a list of one or more item ids');
      return serial(async () => {
        const { list } = await readArchive();
        // Ids as text (idText): asking for "7" finds an archived 7, and an archived 7
        // can't come back beside the board's "7".
        const byId = byIdText(list);
        const missing = ids.filter(id => !byId.has(idText(id)));
        if (missing.length > 0) throw new ArchiveError('NOT_ARCHIVED', `the archive holds no item ${idList(missing)}`, missing);
        const board = await readBoardStrict();
        const onBoard = idSet(board);
        const already = ids.filter(id => onBoard.has(idText(id)));
        if (already.length > 0) throw new ArchiveError('ON_BOARD', `item ${idList(already)} is on the board already`, already);
        // One id asked for, two archived copies (7 and "7", or the same id twice by a
        // hand edit): bringing back the last one and then clearing the id from the archive
        // dropped the other (Ultron's 12-16 read of L-a..L-f, board 3f219dfa). Nothing
        // comes back until one id is changed by hand.
        const copiesOf = id => list.filter(t => t && typeof t === 'object' && idText(t.id) === idText(id));
        // Each such id named once, as first asked for.
        const twice = ids.filter((id, i) => copiesOf(id).length > 1 && ids.findIndex(o => idText(o) === idText(id)) === i);
        if (twice.length > 0) {
          const held = twice.map(id => copiesOf(id).map(t => JSON.stringify(t.id)).join(' and ')).join('; ');
          throw new ArchiveError('ARCHIVED_TWICE',
            `${twice.length === 1 ? 'item' : 'items'} ${idList(twice)} ${twice.length === 1 ? 'is' : 'are each'} in the archive more than once (${held}), so nothing was brought back: change one id in the archive by hand, then ask again`,
            twice);
        }
        const back = [...new Set(ids.map(idText))].map(k => {
          const { archivedAt: _a, ...item } = byId.get(k);
          return item;
        });
        const refused = markedBackRefusal(back, by);
        if (refused) {
          log(markerNote({ by, back: markedBack(back, by).id }));
          throw new InvalidBoardError(refused);
        }
        return writeUnlocked([...board, ...back], { reclaim: true });
      });
    },

    // Every archived item back on the board, merged into the board as it is now (Ultron
    // M1: the way back that loses nothing; restoring the pre-archive copy would drop
    // every change since). Each comes back as it was, stamped restoredAt, at the end of
    // the board; an item on the board already (a crash's leftover in both files) keeps
    // the board's copy, the newer, and leaves the archive. Refused, writing nothing,
    // when the board can't be read or would be too big to save.
    // An archived item whose id the board holds written the other way (7 and "7", one id
    // as the board reads it; Ultron's L-c on M-A) is neither brought back nor dropped: it
    // stays in the archive, counted as `clashing`, for a hand fix. Two archive copies
    // are told apart by their raw ids, so 7 and "7" both in the archive refuse the whole
    // write (one id, one item) rather than one of them being dropped.
    async unarchiveAll() {
      return serial(async () => {
        const { list } = await readArchive();
        const board = await readBoardStrict();
        const onBoard = byIdText(board);
        // The board's own copy of an archived item: the same id, written the same way.
        const leftover = t => onBoard.has(idText(t?.id)) && onBoard.get(idText(t?.id)).id === t.id;
        const seen = new Set();
        const back = [];
        let already = 0;
        let clashing = 0;
        for (const t of list) {
          if (onBoard.has(idText(t?.id))) {
            if (leftover(t)) already += 1;
            else clashing += 1;
            continue;
          }
          if (seen.has(t?.id)) continue;
          seen.add(t?.id);
          const { archivedAt: _a, ...item } = t;
          back.push(item);
        }
        if (back.length === 0 && already === 0) return { returned: [], alreadyOnBoard: 0, clashing, todos: board, revision: null };
        const written = back.length > 0 ? await writeUnlocked([...board, ...back], { reclaim: true }) : null;
        if (already > 0) {
          const { list: left } = await readArchive();
          await writeArchive(left.filter(t => !leftover(t)));
        }
        return { returned: written?.returned ?? [], alreadyOnBoard: already, clashing, todos: written?.todos ?? board, revision: written?.revision ?? null };
      });
    },

    // The copies on record, newest first, each with its item count — or, for
    // a copy that does not parse as a list, the reason, so a damaged copy is
    // listed rather than hidden behind the good ones.
    async copies() {
      let names;
      try {
        names = await readdir(historyDir);
      } catch (err) {
        if (err.code === 'ENOENT') return []; // no write has replaced a board yet
        throw new Error(`could not read the board's history: ${err.message}`);
      }
      // Newest first by the time in the name, so the pre-archive copy sits among the
      // rolling ones at the moment it was made, marked `pinned` (never pruned).
      const listed = names.filter(f => COPY.test(f) || PINNED.test(f))
        .sort((a, b) => copyStamp(b).localeCompare(copyStamp(a)) || b.localeCompare(a));
      return Promise.all(listed.map(async file => {
        const pinned = PINNED.test(file) ? { pinned: true } : {};
        try {
          const list = JSON.parse(await readFile(join(historyDir, file), 'utf8'));
          if (!Array.isArray(list)) throw new Error('the file does not contain a list');
          return { file, items: list.length, ...pinned };
        } catch (err) {
          return { file, items: null, error: err.message, ...pinned };
        }
      }));
    },

    // Put a copy back. It goes through the same write as a PUT, so it is checked like
    // any other write, and the board it replaces is kept first: a restore can be undone
    // the same way. An item the copy holds that has since been archived comes back
    // to the board and leaves the archive (stamped restoredAt), so each item stays in
    // one file; an item the copy holds with no createdAt is marked unknown, not new.
    // The copy taken before the first archive move (todos-pre-archive-*) is restored only
    // with `force` (Ultron M1): it is the board as it was then, so every item added
    // since leaves the board. Asked without it, nothing is written and the error says
    // how many current items the copy lacks; --unarchive-all is the way back that keeps
    // them. With it, the answer carries that count as `lacking`.
    async restore(file, { force = false } = {}) {
      // A relative name resolves against historyDir, so a name from copies()
      // works as it is. Both sides are compared as real paths: macOS paths
      // are case-insensitive and /var is a symlink to /private/var, so two
      // spellings of one file must not read as two places, and a symlink that
      // leads out of historyDir must read as outside it.
      const asked = resolve(historyDir, file);
      let target;
      try {
        target = await realpath(asked);
      } catch (err) {
        if (err.code === 'ENOENT') throw new Error(`no such copy: ${asked}`);
        throw err;
      }
      const home = await realpath(historyDir).catch(() => null);
      if (dirname(target) !== home) throw new Error(`refusing ${file}: only a copy in ${historyDir} can be restored`);
      const pinned = PINNED.test(basename(target));
      try {
        const list = JSON.parse(await readFile(target, 'utf8'));
        return await serial(async () => {
          let lacking = null;
          if (pinned) {
            const inCopy = idSet(list);
            const current = await readPrevious();
            lacking = current.filter(t => !inCopy.has(idText(t?.id))).length;
            if (!force) {
              throw new ArchiveError('NEEDS_FORCE',
                `it is the board from before the first archive move, and the board now has ${lacking} item${lacking === 1 ? '' : 's'} it lacks, which would leave the board (kept in todos-history first). To bring archived items back without losing anything, use --unarchive-all; to restore this copy anyway, add --force`);
            }
          }
          const written = await writeUnlocked(list, { reclaim: true, restoring: true });
          const back = written.returned.length;
          return { file: basename(target), items: written.todos.length, ...(back > 0 ? { unarchived: back } : {}), ...(pinned ? { lacking } : {}) };
        });
      } catch (err) {
        const wrapped = new Error(`${basename(target)} was not restored: ${err.message}`);
        wrapped.code = err.code;
        throw wrapped;
      }
    }
  };
  return store;
}
