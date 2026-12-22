// Find (board 565d5fb5): one search over the board, the agents' files and the chat, for the
// magnifier beside the page's tabs. Read-only, and it keeps nothing: every search reads the
// board, its archive and the files again, and the chat from the store's memory.
//
// What is searched:
//   board  an item's title, text, area and ask, the archive's items too; and its id, for a
//          single word of ID_MIN characters or more that the id starts with;
//   files  the title and text of the papers the Feed tab's Files would open, handed over by
//          lib/papers.mjs one at a time (`texts`). One it withholds is never handed over, so
//          nothing here can name it, quote it or count it;
//   chat   what the chat's own search reads (lib/chat-search.mjs): chat and event lines.
//
// Every word must appear, in any order, ignoring case and accents. A word matches inside a
// longer one too ("room" finds "ControlRoom"), but what holds every word at the start of a
// word goes first: "ups" is in "groups" and "backups", and he means the UPS. Then a match in
// the title, then the board's open items before the finished ones, then the newest.
//
// Limits: 2 to 100 characters and 8 words, as in the chat's search; FIND_SHOWN results for
// each source, with the count of all of them; the files' bytes (FIND_BYTES); and FIND_MS for
// a source, after which it answers with what it has (`partial`), or as failed if it has
// nothing to give. The work stops to let other requests in every SLICE_MS, and that is where
// a search that was dropped ends. The words are never logged, and no answer holds a path.
import { setImmediate as breathe } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { SEARCH_Q_MIN, SEARCH_Q_MAX, SEARCH_TERMS_MAX, SEARCH_SCAN_MAX, snippetFor } from './chat-search.mjs';
import { idText } from '../todos.mjs';

export const FIND_SHOWN = 30;
export const FIND_MS = 2500;
export const FIND_BYTES = 32 * 1024 * 1024;
export const SLICE_MS = 12;
export const ID_MIN = 6;
export const PIECE_CHARS = 160;
const PIECE_BEFORE = 40;
const OPENING = 200;
const NEAR = 120;       // folded characters that show together in a piece
const HITS_MAX = 200;   // places looked at for each word when the best piece is picked
const FOLD_STEP = 2000; // characters outside ASCII folded between two stops
const STARTS_MAX = 5000; // places looked at for each word to find one at the start of a word
const TITLE_CHARS = 300; // of a title: one is a line, but a board item's may be any length

// ---- folding: case, accents, curly quotes and characters that draw as nothing ----

// Accents fall off with their marks (NFKD), and so do the hidden characters
// (lib/hidden-chars.mjs has the why of that set), or a soft hyphen would hide a word.
const DROPPED = /[\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const QUOTES = new Map([[0x2018, "'"], [0x2019, "'"], [0x201b, "'"], [0x201c, '"'], [0x201d, '"'], [0x201e, '"']]);
const foldChar = ch => QUOTES.get(ch.codePointAt(0))
  // The final sigma is one letter with the other two; a whole text's lower case would tell
  // them apart by place.
  ?? ch.normalize('NFKD').replace(DROPPED, '').toLowerCase().replace(/\u03c2/g, '\u03c3');
const NOT_ASCII = /[^\x00-\x7f]/gu; // eslint-disable-line no-control-regex

// A text folded, with `at(j)`, the original index where folded index j starts, and `end(j)`,
// where a match that ends before j ends. Most text is plain ASCII, so it goes run by run: a
// run keeps its length, and a character outside ASCII is a piece of its own.
export function foldFind(text) {
  const work = folding(text);
  for (;;) { const { done, value } = work.next(); if (done) return value; }
}

// The same, stopping every FOLD_STEP characters outside ASCII: a long text in another script
// is the one thing here that could hold the server up by itself. Null when `rest` said to stop.
async function foldInTurns(text, rest) {
  const work = folding(text);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
    if (await rest()) return null;
  }
}

function* folding(text) {
  let folded = '';
  const pieces = []; // [folded start, original start, original length, is it a run]
  const add = (s, from, length, run) => { pieces.push([folded.length, from, length, run]); folded += s; };
  let last = 0, step = 0;
  for (const m of text.matchAll(NOT_ASCII)) {
    if (m.index > last) add(text.slice(last, m.index).toLowerCase(), last, m.index - last, true);
    add(foldChar(m[0]), m.index, m[0].length, false);
    last = m.index + m[0].length;
    if (++step % FOLD_STEP === 0) yield;
  }
  if (last < text.length) add(text.slice(last).toLowerCase(), last, text.length - last, true);
  // The last piece that starts at or before j.
  const pieceAt = j => {
    let lo = 0, hi = pieces.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pieces[mid][0] <= j) lo = mid; else hi = mid - 1; }
    return pieces[lo];
  };
  const at = j => {
    if (pieces.length === 0) return 0;
    const [start, from, length, run] = pieceAt(j);
    return run ? Math.min(from + j - start, from + length) : from;
  };
  const end = j => {
    if (pieces.length === 0) return 0;
    const [start, from, length, run] = pieceAt(j);
    // A character that folds to nothing (a mark on the letter before it) goes with the match.
    if (run) return Math.min(from + j - start, from + length);
    return j > start || start === folded.length ? from + length : from;
  };
  return { folded, at, end };
}

// The words of a query, folded, or why it is refused (never quoting it).
export function parseFind(raw) {
  if (typeof raw !== 'string') return { ok: false, error: 'the words are missing' };
  const chars = [...raw.trim()].length;
  if (chars > SEARCH_Q_MAX) return { ok: false, error: `the words must be at most ${SEARCH_Q_MAX} characters` };
  const terms = [...new Set(foldFind(raw).folded.split(/\s+/).filter(Boolean))];
  if (chars < SEARCH_Q_MIN || terms.length === 0) return { ok: false, error: `the words must be at least ${SEARCH_Q_MIN} characters` };
  if (terms.length > SEARCH_TERMS_MAX) return { ok: false, error: `at most ${SEARCH_TERMS_MAX} words` };
  return { ok: true, terms };
}

// ---- matching ----

const LETTER = /[\p{L}\p{N}]/u;
const startsWord = (folded, j) => j === 0 || !LETTER.test(folded[j - 1]);
const hasAtStart = (folded, term) => {
  let seen = 0;
  for (let j = folded.indexOf(term); j !== -1 && seen < STARTS_MAX; j = folded.indexOf(term, j + 1), seen++) if (startsWord(folded, j)) return true;
  return false;
};

// How well a title and a body (both folded texts) hold every word: null when one is missing,
// else { start, title }: whether each stands at the start of a word somewhere, and whether
// the title alone holds them all.
export function match(title, body, terms) {
  if (!terms.every(t => title.includes(t) || body.includes(t))) return null;
  const inTitle = terms.every(t => title.includes(t));
  const starts = s => terms.every(t => hasAtStart(s, t));
  // A title that holds them only inside other words does not beat a body that has them whole.
  const titleStarts = inTitle && starts(title);
  return { start: titleStarts || terms.every(t => hasAtStart(title, t) || hasAtStart(body, t)), title: inTitle && (titleStarts || !starts(body)) };
}

// Where in a folded text the most of the words stand together, the first such place; -1 when
// none is there. A word at the start of a word counts for more than one inside another.
function bestPlace(folded, terms) {
  const hits = [];
  terms.forEach((term, k) => {
    let seen = 0;
    for (let j = folded.indexOf(term); j !== -1 && seen < HITS_MAX; j = folded.indexOf(term, j + term.length)) { hits.push([j, k, startsWord(folded, j) ? 3 : 2]); seen++; }
  });
  hits.sort((a, b) => a[0] - b[0]);
  let best = -1, most = 0;
  for (let i = 0; i < hits.length; i++) {
    const worth = new Map();
    for (let n = i; n < hits.length && hits[n][0] < hits[i][0] + NEAR; n++) worth.set(hits[n][1], Math.max(worth.get(hits[n][1]) ?? 0, hits[n][2]));
    const sum = [...worth.values()].reduce((a, b) => a + b, 0);
    if (sum > most) { most = sum; best = hits[i][0]; }
  }
  return best;
}

// Markdown's marks, taken out of a piece so that it reads as words, and runs of spaces: what
// goes is never inside a match, and the matches move with the text.
const NOISE = /\*{2,}|`+|(?<![^ ])#{1,6}(?= )|(?<![^ |])[-:]{3,}(?![^ |])| ?\| ?| (?= )/g;
function tidy({ snippet, marks, cutStart, cutEnd }) {
  const kept = [];
  let last = 0;
  const cut = [];
  for (const m of snippet.matchAll(NOISE)) {
    const a = m.index, b = a + m[0].length;
    if (marks.some(([s, e]) => a < e && b > s)) continue;
    // A table's bar becomes the space between its cells.
    const instead = m[0].includes('|') ? ' ' : '';
    kept.push(snippet.slice(last, a), instead);
    cut.push([a, b - a - instead.length]);
    last = b;
  }
  kept.push(snippet.slice(last));
  const moved = i => i - cut.reduce((n, [a, gone]) => (a < i ? n + gone : n), 0);
  const text = kept.join('');
  return { snippet: text, marks: marks.map(([s, e]) => [moved(s), moved(e)]), cutStart, cutEnd };
}

// A piece of a text around the best place for the words, or its opening when none is in it.
// Cut from the text first, so a long file is not folded a second time.
export function pieceOf(text, folded, terms) {
  const place = bestPlace(folded.folded, terms);
  const at = place === -1 ? 0 : folded.at(place);
  let from = Math.max(0, at - PIECE_BEFORE);
  if (from > 0 && text.codePointAt(from - 1) > 0xffff) from--; // never half a character
  // Nor half a word, when there is a space to start after.
  if (from > 0 && !SPACE.test(text[from - 1])) { const gap = text.slice(from, at).search(SPACE); if (gap !== -1) from += gap + 1; }
  const slice = text.slice(from, from + 4 * PIECE_CHARS).toWellFormed();
  const f = foldFind(slice);
  const first = place === -1 ? 0 : Math.min(...terms.map(t => f.folded.indexOf(t)).filter(j => j !== -1));
  const got = snippetFor(slice, f, place === -1 ? [] : terms, Number.isFinite(first) ? first : 0, { chars: PIECE_CHARS, before: PIECE_BEFORE });
  return tidy(wholeEnd({ ...got, cutStart: got.cutStart || from > 0, cutEnd: got.cutEnd || from + slice.length < text.length }));
}
const SPACE = /\s/;
// A piece cut short ends at its last space, unless a match, or most of it, would go too.
function wholeEnd(piece) {
  if (!piece.cutEnd) return piece;
  const last = piece.snippet.search(/\s\S*$/);
  return last < PIECE_CHARS / 2 || piece.marks.some(([, e]) => e > last) ? piece : { ...piece, snippet: piece.snippet.slice(0, last) };
}
const marksIn = (title, terms) => snippetFor(title, foldFind(title), terms, 0, { chars: title.length, before: 0 }).marks;

// ---- one source's results: every match is counted, the best FIND_SHOWN are drawn ----

const byDate = (a, b) => (b.at ?? 0) - (a.at ?? 0) || a.order - b.order;
const byUse = (a, b) => b.start - a.start || b.title - a.title || a.closed - b.closed || a.rank - b.rank || byDate(a, b);
async function best(found, rest) {
  const order = found.map((x, i) => ({ ...x, order: i })).sort(byUse).slice(0, FIND_SHOWN);
  const results = [];
  for (const x of order) { if (await rest()) break; results.push(x.draw()); }
  return { total: found.length, results };
}
const lineOf = v => { const s = str(v).trim(); return s.length > TITLE_CHARS ? `${s.slice(0, TITLE_CHARS).toWellFormed()}\u2026` : s; };

// The text after a title it opens with, so a piece never repeats the line above it.
const afterTitle = (text, title) => (title !== '' && text.startsWith(title) ? text.slice(title.length).replace(/^[\s.!?:;,\u2013\u2014-]{1,8}/, '') : text);
const str = v => (typeof v === 'string' ? v.toWellFormed() : '');
const instant = v => { const ms = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(ms) ? ms : null; };
const PRIORITY = { P0: 0, P1: 1, P2: 2, P3: 3 };

// The id as the page may put it in its own address, or null for an item the page cannot open
// (a hand-edited archive can hold one with no id, or an id with half a character in it).
const openable = id => { const s = idText(id); return s === null || s === '' || !s.isWellFormed() ? null : s; };

async function searchBoard({ board, archive, terms, turn, rest, log }) {
  const found = [];
  const look = async (t, archived) => {
    if (t === null || typeof t !== 'object' || Array.isArray(t)) return;
    // All of a long title is searched, and its first line's worth shown.
    const whole = str(t.title).trim(), title = lineOf(whole);
    const words = afterTitle(str(t.text).trim(), whole);
    const body = [words, str(t.ask?.what), str(t.ask?.why)].filter(Boolean).join(' \u00b7 ');
    const area = lineOf(t.tag);
    const fTitle = await foldInTurns(whole, rest), fBody = await foldInTurns(body, rest);
    if (fTitle === null || fBody === null) return;
    const id = openable(t.id);
    const byId = terms.length === 1 && terms[0].length >= ID_MIN && id !== null && id.toLowerCase().startsWith(terms[0]);
    const hit = byId ? { start: true, title: true } : match(fTitle.folded, `${fBody.folded}\n${foldFind(area).folded}`, terms);
    if (hit === null) return;
    const done = archived || t.lane === 'done';
    const at = done ? instant(t.doneAt) ?? instant(t.archivedAt) : instant(t.createdAt);
    found.push({
      ...hit, at, closed: done, rank: done ? 0 : PRIORITY[t.priority] ?? 4,
      draw: () => ({
        id, archived, done, doing: !done && t.lane === 'doing', at, area,
        priority: !done && Object.hasOwn(PRIORITY, t.priority) ? t.priority : null,
        title, titleMarks: marksIn(title, terms), ...pieceOf(body, fBody, terms),
        // An item with no title of its own is called by its first words, as on the Board.
        ...(title === '' ? { opening: words.slice(0, OPENING).toWellFormed() } : {})
      })
    });
  };
  const here = await board();
  for (const t of here) { if (await turn()) break; await look(t, false); }
  // An archive that can't be read costs its own items, never the board's.
  let kept = null;
  try { kept = await archive(); } catch (err) { log(`find: the board's archive could not be read (${err?.code ?? 'error'})`); }
  // An item that moved there between the two reads is shown once. By its id as written: 7 and
  // "7" are two items, one in each place.
  const seen = new Set(here.map(t => t?.id));
  for (const t of kept ?? []) { if (await turn()) break; if (!seen.has(t?.id)) await look(t, true); }
  return { ...await best(found, rest), ...(kept === null ? { noArchive: true } : {}) };
}

async function searchFiles({ papers, terms, turn, rest, bytes: room }) {
  const { status, folders } = await papers.list();
  if (status === 'off') return { status: 'off', total: 0, results: [] };
  const found = [];
  let bytes = 0, partial = false;
  for await (const p of papers.texts()) {
    if (await turn()) break;
    bytes += p.size;
    if (bytes > room) { partial = true; break; }
    const heading = afterTitle(p.text.replace(/^\s*#{1,6}[ \t]+/, ''), p.title);
    const text = str(heading);
    const fTitle = foldFind(p.title), fText = await foldInTurns(text, rest);
    if (fText === null) break;
    const hit = match(fTitle.folded, fText.folded, terms);
    if (hit === null) continue;
    found.push({ ...hit, at: p.at, closed: false, rank: 0, draw: () => ({ id: p.id, folder: p.folder, at: p.at, title: p.title, titleMarks: marksIn(p.title, terms), ...pieceOf(text, fText, terms) }) });
  }
  // What Files says of itself too: a folder's papers past its newest are not read.
  return { ...await best(found, rest), older: folders.some(f => f.more > 0), ...(partial ? { partial } : {}) };
}

const CHAT_KINDS = new Set(['chat', 'event']);
async function searchChat({ chat, terms, turn, rest }) {
  const store = chat();
  if (!store) return { status: 'off', total: 0, results: [] };
  const list = store.newest(SEARCH_SCAN_MAX);
  const found = [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (await turn()) break;
    const m = list[i];
    if (!CHAT_KINDS.has(m?.kind) || typeof m.text !== 'string') continue;
    const f = await foldInTurns(m.text, rest);
    if (f === null) break;
    const hit = match('', f.folded, terms);
    if (hit === null) continue;
    found.push({ ...hit, at: m.at, closed: false, rank: 0, draw: () => ({ id: m.id, seq: m.seq, from: m.from, kind: m.kind, at: m.at, ...pieceOf(m.text, f, terms) }) });
  }
  return { ...await best(found, rest), ...(store.size > list.length ? { older: true } : {}) };
}

// ---- the search ----

// `board` and `archive` answer the items on the board and in its archive, `papers` is
// lib/papers.mjs's and `chat` answers the chat's store, or null while the chat is off.
export function createFind({ board, archive, papers, chat, ms = FIND_MS, bytes = FIND_BYTES, now = () => performance.now(), log = console.error }) {
  const sources = {
    board: o => searchBoard({ board, archive, log, ...o }),
    files: o => searchFiles({ papers, bytes, ...o }),
    chat: o => searchChat({ chat, ...o })
  };

  // One stop for all: every source of every search works from the same SLICE_MS and waits for
  // the same breath. With one each, three sources held the server up for three.
  let slice = 0, breath = null;
  const pause = async () => {
    if (now() - slice < SLICE_MS) return;
    breath ??= breathe().then(() => { breath = null; slice = now(); });
    await breath;
  };

  // One source, on its own: whatever becomes of it, the others still answer. `turn` is asked
  // before each piece of work and answers true when it must stop, for time or because the
  // search was dropped. `rest` is asked inside a piece, and stops only for a dropped search:
  // what was begun, and what was found in time, is still finished.
  async function run(name, terms, signal) {
    const began = now();
    let out = false;
    const rest = async () => { await pause(); return signal.aborted; };
    const turn = async () => {
      if (out) return true;
      out = await rest() || now() - began >= ms;
      return out;
    };
    let timer;
    // A disk that never answers would hold the whole answer: past twice the time it is failed.
    const stuck = new Promise((_, no) => { timer = setTimeout(() => { out = true; no(Object.assign(new Error('slow'), { code: 'SLOW' })); }, 2 * ms); });
    try {
      const got = await Promise.race([sources[name]({ terms, turn, rest }), stuck]);
      return { status: 'ok', ...got, ...(out ? { partial: true } : {}) };
    } catch (err) {
      if (!signal.aborted) log(`find: the ${name} source failed (${err?.code ?? err?.name ?? 'error'})`);
      return { status: 'failed', total: 0, results: [] };
    } finally {
      clearTimeout(timer);
    }
  }

  // `{ board, files, chat }`, each { status, total, results } with status 'ok', 'off' or
  // 'failed', and what its count leaves out: `partial` (time or bytes ran out), `older`
  // (files or messages past the newest) and `noArchive`. Null when the search was dropped.
  async function search(terms, { signal }) {
    const names = Object.keys(sources);
    const got = await Promise.all(names.map(name => run(name, terms, signal)));
    return signal.aborted ? null : Object.fromEntries(names.map((name, i) => [name, got[i]]));
  }

  return { search };
}
