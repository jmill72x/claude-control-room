// What moved on the Board ("single pane" build 59; docs/next/2026-12-25-what-moved-on-the-board.md):
// one line at its top says what changed there since he last looked, and one tap shows those cards.
// Plain functions, no React and no DOM; checked by web/test/orbit-board-moved.test.js. Drawn by
// orbit/BoardMoved.jsx over orbit/useBoardMoved.js.
//
// What holds:
// - The device remembers, and the server is told nothing. What it keeps of an item are hashes and one
//   length, of its id too: never a word of it.
// - Its mark is two looks: `last`, the Board as he last had it, and `base`, the one the line counts from.
//   A look within QUICK_MS of the one before belongs to it, so `base` stays and the line does as well;
//   after a longer time away the last look becomes the base.
// - Only what can be compared is said. No mark, one that isn't whole, a list older than the mark: no
//   line, and never that nothing moved.
// - What shows as nothing (a hidden character, another kind of space) is no change he could see.
import { HIDDEN_CHAR } from './markdown.js';
import { LANE_NAMES, PRIORITIES, newestDone } from './board.js';
import { askHere, YOUR_WORD, ASKS_YOU } from './ask-here.js';
import { NO_ANSWERS } from './answers.js';
import { waits } from './waiting.js';
import { BACK_MS, sinceWords } from './since.js';
import { dateOf } from './plain-words.js';

// The switch: false, and the Board is as it was; nothing is kept or read.
export const MOVED_ON = true;
export const MOVED_KEY = 'jos.board.moved';
export const QUICK_MS = 10 * 60e3;
// Of the done items this many are compared, the ones finished last; of the older ones only that they
// were there, and done, is known.
export const DONE_KEPT = 100;

// ---- what is kept of an item ----

// 53 bits of a text (cyrb53, public domain), in base 36.
export function print(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// A text as he sees it. (A line break is a control character too, and is a space here.)
const HIDDEN = new RegExp(`(?![\\t-\\r\\u2028\\u2029])${HIDDEN_CHAR.source}`, 'gu');
const seen = v => (typeof v === 'string' ? v : '').replace(HIDDEN, '').replace(/\s+/g, ' ').trim();

const NONE = print('');
const DONE = print('done');
const laneOf = t => print(String(t.lane));
const askOf = t => (waits(t) ? print(JSON.stringify([t.ask.kind, seen(t.ask.what), seen(t.ask.why)])) : NONE);
const keyOf = t => print(`${typeof t.id}:${t.id}`);
const priorityOf = t => (PRIORITIES.includes(t.priority) ? t.priority : null);

// The board's items are new objects only when the board is read anew, so each is hashed once.
const known = new WeakMap();
const TITLE = 0, LANE = 1, PRIORITY = 2, ASK = 3, LENGTH = 4, TEXT = 5;
function rowOf(t) {
  let row = known.get(t);
  if (row === undefined) {
    const text = seen(t.text);
    row = [print(seen(t.title)), laneOf(t), print(priorityOf(t) ?? ''), askOf(t), text.length, print(text)];
    known.set(t, row);
  }
  return row;
}
const isItem = t => t !== null && typeof t === 'object';

// The board as he has it at `at`, from a list that was read at `read`.
export function lookOf(todos, at, read) {
  const near = new Set(newestDone(todos, DONE_KEPT));
  return { at, read, rows: new Map(todos.filter(isItem).map(t => [keyOf(t), t.lane !== 'done' || near.has(t) ? rowOf(t) : []])) };
}

// ---- the mark ----

const HASH = /^[0-9a-z]{1,11}$/;
const isRow = row => row.length === 0 || (row.length === 6 && row.every((v, i) => (i === LENGTH ? Number.isSafeInteger(v) && v >= 0 : typeof v === 'string' && HASH.test(v))));
// A time a look can have had: from this page's own years, and no further ahead than a clock that is put right.
const FROM = Date.UTC(2025, 0, 1), AHEAD_MS = 7 * 86400e3;
const isTime = (v, now) => Number.isFinite(v) && v >= FROM && v <= now + AHEAD_MS;
function parseLook(v, now) {
  if (!isTime(v?.at, now) || !isTime(v.read, now) || !Array.isArray(v.rows)) return null;
  const rows = new Map();
  for (const r of v.rows) {
    if (!Array.isArray(r) || typeof r[0] !== 'string' || !HASH.test(r[0]) || !isRow(r.slice(1))) return null;
    rows.set(r[0], r.slice(1));
  }
  return { at: v.at, read: v.read, rows };
}
// All of it or nothing: half a mark would call the other half new.
export function parseMark(text, now) {
  let v;
  try { v = JSON.parse(text); } catch { return null; }
  if (v?.v !== 1 || !(v.hand === undefined || isTime(v.hand, now))) return null;
  const base = parseLook(v.base, now), last = parseLook(v.last, now);
  return base === null || last === null ? null : { base, last, ...(v.hand === undefined ? {} : { hand: v.hand }) };
}
const plainLook = look => ({ ...look, rows: [...look.rows].map(([key, row]) => [key, ...row]) });
export const markText = mark => JSON.stringify({ v: 1, base: plainLook(mark.base), last: plainLook(mark.last), hand: mark.hand });

// A device's first look, and Seen.
export const markNow = look => ({ base: look, last: look });
// He comes to the Board at `now`: the mark he has from here on. (A time ahead of the clock is one that
// was set back: a look of its own.)
const same = ({ base, last }) => base.at === last.at && base.read === last.read;
export function comeTo(mark, now) {
  if (mark === null || same(mark) || Math.abs(now - handOf(mark)) < QUICK_MS) return mark;
  return { base: mark.last, last: mark.last };
}
// `hand`: when his hand was last on the Board. That is later than the last look when news came that he
// has not had on his screen (useBoardMoved.js): his look is then the Board from before that news.
const handOf = mark => mark.hand ?? mark.last.at;
export function handAt(mark, hand, now) {
  const was = handOf(mark);
  return was <= now && was >= hand ? mark : { ...mark, hand };
}
// He leaves it, having last touched it at `look.at`. Another tab may have had a newer look, or a newer
// board, meanwhile: then the mark stays as it is.
export function leaveWith(mark, look, now) {
  const { last } = mark;
  const newer = last.at <= now && (last.at > look.at || (last.read > look.read && last.read <= now));
  return newer ? mark : { ...mark, last: look };
}
// Whether a list read at `read` is as new as the look it is held against.
export const comparable = (mark, read, now) => mark !== null && read !== null && (read >= mark.base.read || mark.base.read > now);

// What he changes himself, on this page, is no news to him. The base with those of the item's parts as
// he made them; what others changed of it stays news.
export function withOwn(base, before, after) {
  const key = keyOf(after);
  const now = rowOf(after);
  const was = base.rows.get(key);
  let row = now;
  if (before !== null && was === undefined) {
    // One that is new to him: with his hand on it he has met it, but its question is still to be said.
    row = now.map((v, i) => (i === ASK ? NONE : v));
  } else if (before !== null && was.length > 0) {
    const from = rowOf(before);
    row = was.map((v, i) => (from[i] === now[i] ? v : now[i]));
    // (The text is its length and its hash, the two together.)
    if (from[TEXT] !== now[TEXT]) [row[LENGTH], row[TEXT]] = hadOf(was, seen(before.text), seen(after.text));
  }
  return { ...base, rows: new Map(base.rows).set(key, row) };
}
// How much of a text he changed he has had: all of it, but for notes that others had put behind it,
// still news to him, and that stand behind it now as they did (a new title is a new text too).
function hadOf(was, before, after) {
  const notes = grewFrom(was, before) ? before.slice(was[LENGTH]) : '';
  const had = notes !== '' && after.endsWith(notes) ? after.slice(0, -notes.length) : after;
  return [had.length, print(had)];
}
const grewFrom = (row, text) => text.length > row[LENGTH] && print(text.slice(0, row[LENGTH])) === row[TEXT];

// His changes to one item whose saves have not ended, so that one that fails takes back itself and no
// more: `row`, the item's in the base before the first of them, and the changes, in their order.
export const ownStart = (base, item) => ({ at: base.at, read: base.read, row: base.rows.get(keyOf(item)), changes: [] });
// Whether that is still about this base. (Seen, here or in another tab, sets a new one.)
export const ownOf = (own, base) => own.at === base.at && own.read === base.read;
// The base with the item's row as it was before them, and those that still stand made on it again.
export function withoutOwn(base, own, item) {
  const rows = new Map(base.rows);
  if (own.row === undefined) rows.delete(keyOf(item)); else rows.set(keyOf(item), own.row);
  return own.changes.reduce((b, { before, after }) => withOwn(b, before, after), { ...base, rows });
}
// One of them was saved: it is as it was before the others now.
export const ownSaved = (own, base, { before, after }) => {
  const rows = new Map(own.row === undefined ? [] : [[keyOf(after), own.row]]);
  return { ...own, row: withOwn({ ...base, rows }, before, after).rows.get(keyOf(after)) };
};
export const has = (base, item) => base.rows.has(keyOf(item));

// ---- what moved ----

const laneName = t => LANE_NAMES[t.lane] ?? 'another lane';
export const CLEARED = 'question cleared';
export const NEW_QUESTION = 'new question';
export const WAITS_WORD = 'waits on your word';
export const BACK_IN_DONE = 'back in Done';

// What a question that was not there before is to him, in build 56's own words (ask-here.js): that it
// asks him now, or null when he has put it off or answered it. On a device that may not answer, or
// before the answers are read, it is a new question and no more is said.
function askWord(t, { can, answers, prints, away }, now) {
  if (can !== true) return NEW_QUESTION;
  if (t.ask.kind === 'word') return YOUR_WORD;
  const { mode } = askHere({ ...NO_ANSWERS, can, answers, prints, away }, t.id, t, now);
  return mode === 'ask' ? ASKS_YOU : mode === null ? NEW_QUESTION : null;
}

// One item against its row in the base. `kind`: new, done, notes or other, or null when all that
// changed is that it waits on him; `waits`: "asks you" or "your word"; `tags`, what its card says;
// `from`, how much of its text he had, when it only grew. Null for one that did not move.
function movedItem(t, row, desk, now) {
  const done = t.lane === 'done';
  if (done && row?.length === 0) return null; // an older done one: no more was kept of it
  const mine = rowOf(t);
  const tags = [];
  let kind = null, from = null, onHim = null;
  if (row === undefined) {
    // (One from the archive was finished long ago. It keeps that time, so one finished anew since is told apart.)
    const back = done && Date.parse(t.restoredAt) > (Date.parse(t.doneAt) || 0);
    kind = back ? 'other' : done ? 'done' : 'new';
    tags.push(back ? BACK_IN_DONE : done ? 'new, and done' : 'new');
  } else if (row.length === 0) {
    kind = 'other';
    tags.push('opened again');
  } else {
    const other = tag => { kind ??= 'other'; tags.push(tag); };
    if (row[LANE] !== mine[LANE]) {
      if (done) { kind = 'done'; tags.push('moved to Done'); } else other(row[LANE] === DONE ? 'opened again' : `moved to ${laneName(t)}`);
    }
    if (!done && row[PRIORITY] !== mine[PRIORITY]) other(priorityOf(t) ? `now ${priorityOf(t)}` : 'no priority now');
    if (row[TEXT] !== mine[TEXT] && grewFrom(row, seen(t.text))) {
      from = row[LENGTH];
      if (kind !== 'done') kind = 'notes';
      tags.push('new notes');
    } else if (kind !== 'done' && row[TEXT] !== mine[TEXT]) other('reworded');
    // (A new title most often comes with new words, and is said once.)
    if (kind !== 'done' && row[TITLE] !== mine[TITLE] && !tags.includes('reworded')) other('reworded');
  }
  const asked = row === undefined || row.length === 0 ? NONE : row[ASK];
  if (mine[ASK] !== NONE && mine[ASK] !== asked) {
    const word = askWord(t, desk, now);
    if (word === NEW_QUESTION) { kind ??= 'other'; tags.push(NEW_QUESTION); } else if (word !== null) {
      onHim = word;
      tags.push(word === ASKS_YOU ? `${ASKS_YOU} now` : WAITS_WORD);
    }
  } else if (mine[ASK] === NONE && asked !== NONE && !done) {
    kind ??= 'other';
    tags.push(CLEARED);
  }
  return tags.length === 0 ? null : { kind, waits: onHim, tags, from };
}

// "Since 2:10 PM", with its day when the time alone could be today's and its date when the day could be
// this week's. A look that lies ahead of the clock (it was set back) has no time to say.
export function sinceLook(at, now) {
  if (at - now > BACK_MS) return 'Since your last look';
  return now - at < 6 * 86400e3 ? sinceWords(at, now) : `Since ${dateOf(at, now)}`;
}

// What moved between the base and the board as the page has it, or null for nothing to say.
//   line   "Since 2:10 PM: 3 new, 4 finished, 6 with new notes, 2 changed, 1 asks you now."
//   items  id (as text) -> what its card says. Each is counted once, and the ones that wait on him
//          beside that: a new one that asks is in both numbers
//   shape  changes when any of it does
// `desk` is the answer desk's state. `mine`: ids he brought here himself.
export function movedView(base, todos, desk, now, mine = new Set()) {
  const items = new Map();
  const n = { new: 0, done: 0, notes: 0, other: 0, [ASKS_YOU]: 0, [YOUR_WORD]: 0 };
  const left = new Set(base.rows.keys());
  for (const t of todos) {
    if (!isItem(t)) continue;
    const key = keyOf(t);
    left.delete(key);
    const row = base.rows.get(key);
    if (row === undefined && mine.has(String(t.id))) continue;
    const m = movedItem(t, row, desk, now);
    if (m === null) continue;
    items.set(String(t.id), m);
    if (m.kind !== null) n[m.kind] += 1;
    if (m.waits !== null) n[m.waits] += 1;
  }
  // One that was open and is not here: finished and archived since, or taken off. A done one goes to the
  // archive by itself in time, and he had seen that it was done.
  let gone = 0;
  for (const key of left) { const row = base.rows.get(key); if (row.length > 0 && row[LANE] !== DONE) gone += 1; }
  const parts = [
    n.new && `${n.new} new`, n.done && `${n.done} finished`, n.notes && `${n.notes} with new notes`, n.other && `${n.other} changed`,
    n[ASKS_YOU] && `${n[ASKS_YOU]} ${n[ASKS_YOU] === 1 ? 'asks' : 'ask'} you now`, n[YOUR_WORD] && `${n[YOUR_WORD]} ${n[YOUR_WORD] === 1 ? 'waits' : 'wait'} on your word`,
    gone && `${gone} gone from the board`
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const line = `${sinceLook(base.at, now)}: ${parts.join(', ')}.`;
  return { line, items, shape: JSON.stringify([line, ...[...items].map(([id, m]) => [id, m.tags, m.from])]) };
}
// The ids of what moved, for the Doing lane (short-doing.js).
export const movedIds = view => new Set(view?.items.keys() ?? []);
// What stands there when the cards he is looking at have nothing new left on them.
export const STILL_SHOWN = 'These are the cards that had moved.';

// ---- what was added to a text ----

// Where in `text` the part begins that comes after the first `length` characters as he sees them: at
// the start of a word, so "$5" that is "$500" now is new as a whole.
function addedAt(text, length) {
  let n = 0, space = false, i = 0, word = 0;
  for (const c of text) {
    if (/\s/.test(c) && c !== '\ufeff') { space = n > 0; word = i + c.length; } else if (!HIDDEN_CHAR.test(c)) {
      if (space) { n += 1; space = false; }
      if (n >= length) return word;
      n += c.length;
    }
    i += c.length;
  }
  return i;
}
// The words from there on, for a place that shows them alone: something stands before them.
export const CUT = '\u2026 ';
// The same place in what the card shows of the text (board.js, cardDetail: its end, and all but a title
// it opens with), or null when none of it is new.
export function addedIn(item, detail, from) {
  if (from === null) return null;
  const text = String(item.text ?? '').trimEnd();
  const left = text.length - addedAt(text, from);
  return left <= 0 ? null : Math.max(0, detail.length - left);
}
// And in the two parts the open card has of that (plain-words.js, foldText): `first` in sight, `notes`
// folded. A place in each, or null.
export function addedParts(at, detail, { first, notes }) {
  if (at === null) return { first: null, notes: null };
  return { first: at < first.length ? at : null, notes: notes === null ? null : Math.max(0, at - (detail.length - notes.length)) };
}
