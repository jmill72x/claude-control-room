// Papers, where they're named (docs/next/2026-12-25-paper-names.md): where a message, a board item's
// text or a Feed post names a file that the Feed tab's Files lists, the page shows the file's title
// and folder, and a tap opens it over the page. Here: what in a text is such a name, the words shown
// for it, and what the page knows of the list. Plain functions, no React and no DOM; checked by
// web/test/orbit-paper-names.test.js. Drawn by orbit/PaperName.jsx.
//
// What holds:
// - A name only ever picks a file from the server's own list (GET /api/papers), by its last part, and
//   what a tap asks for is that file's id. Nothing written in a text is sent anywhere, and no path is
//   made of it.
// - Exactly one listed file of that name, in the folder that is written before it if there is one, or the
//   text as it was written. The page knows a folder's name in config and its own, and not where it is (folderOf).
// - In a text he decides from, a file's name stays as it is written (asksIn; an item that asks him).
// - The list is asked for only when a text on the page holds such a name, all of them by one request,
//   and kept a minute. A name that is not on it is looked for once more when the minute is over: a file
//   can be named seconds after it was written.
// - A list that can't be read, or is refused, leaves every name as it was written.
// - A title is outside text (the file's first heading): for the page to draw as text, on one line,
//   without what shows as nothing.
import { applyPapers, applyPapersFailure, NO_PAPERS } from './papers.js';
import { shortTitle, withMarks } from './id-names.js';

// The switch: false, and every name stays as it is written.
export const PAPERS_ON = true;
export const LIST_KEPT_MS = 60_000;
// A longer run of characters is no name (a file's own is 255 at most).
export const PATH_MAX = 400;

// ---- what is a name ----

// A run of plain characters that begins where a word may begin and ends where one may end: what may
// stand on either side is what may stand beside an item's number (id-names.js).
const RUN = /(?<![^([{<>"'`“‘«*,;|–—…→])[A-Za-z0-9._~/-]+(?=$|[)\]}<>"'`’”»*,;|–—…→!?]|:+(?:$|[^\p{L}\p{N}_/.:]))/gu;
const ADDRESS = /:\/\/|^\P{L}*www\./iu;
const FILE = /^[A-Za-z0-9_][A-Za-z0-9._-]*\.md$/;
// One folder's name: no dot, so no web address without its scheme either.
const FOLDER = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

// The name in a run, without the full stops that end a sentence, or null. Alone, or with one folder
// before it: where a longer path leads is more than this page can check, so it is never one.
function nameIn(run) {
  let end = run.length;
  while (end > 0 && run[end - 1] === '.') end--;
  const s = run.slice(0, end);
  if (!s.endsWith('.md') || s.length > PATH_MAX) return null;
  const parts = s.split('/');
  return parts.length <= 2 && FILE.test(parts.at(-1)) && (parts.length === 1 || FOLDER.test(parts[0])) ? s : null;
}

// Where they stand in a text: [{ at, text }], in order, each as it was written.
export function papersIn(text) {
  const out = [];
  if (!PAPERS_ON || !text.includes('.md')) return out;
  for (const word of text.matchAll(/\S+/gu)) {
    if (!word[0].includes('.md') || ADDRESS.test(word[0])) continue;
    for (const m of word[0].matchAll(RUN)) {
      const name = nameIn(m[0]);
      if (name !== null) out.push({ at: word.index + m.index, text: name });
    }
  }
  return out;
}
export const lastPart = path => path.slice(path.lastIndexOf('/') + 1);

// Whether a message of the lead's asks him something, or lists choices: he decides from its words, so
// the files in it stay as they are written. In doubt, it does.
const ASKING = /\?["'”’)\]*_`]*(?:\s|$)|^ {0,3}(?:[-*+] {1,4})?(?:\*\*|__)?\([a-f]\)/imu;
export const asksIn = text => ASKING.test(text);

// The Markdown tree with { type: 'paper', text } where a name stands, by the rule of an item's number
// (id-names.js): inline code is one when the name is all of it, a link and a code block hold none.
export const withPapers = tree => (PAPERS_ON ? withMarks(tree, papersIn, 'paper') : tree);
// A plain text's pieces (id-names.js, numberPieces) with { paper } where a name stands.
export const paperPieces = pieces => pieces.flatMap(p => {
  const found = p.text === undefined ? [] : papersIn(p.text);
  if (found.length === 0) return [p];
  const out = [];
  let from = 0;
  for (const { at, text } of found) {
    if (at > from) out.push({ text: p.text.slice(from, at) });
    out.push({ paper: text });
    from = at + text.length;
  }
  if (from < p.text.length) out.push({ text: p.text.slice(from) });
  return out;
});

// ---- the words ----

// What a screen reader says of one.
export const spokenPaper = v => `${v.title}, ${v.folder}`;

// The list as the names need it: a file's name -> { id, title, folder, name }, or null for a name that
// two of them have. (One whose own name looks like a key comes without it, and so has none here.)
// Where two of a folder would read the same, each has its whole file name for a title; one whose title
// is another's file name does too.
export function byName(papers) {
  const out = new Map();
  const reads = new Map(); // a folder and what a chip would say -> how many files of it that is
  const named = papers.filter(p => p.name !== null).map(p => ({ id: p.id, title: shortTitle(p.title) || p.name, folder: shortTitle(p.folder), name: p.name }));
  const key = (v, words) => `${v.folder}\n${words}`;
  for (const v of named) for (const words of [v.title, v.name]) reads.set(key(v, words), (reads.get(key(v, words)) ?? 0) + 1);
  for (const v of named) out.set(v.name, out.has(v.name) ? null : reads.get(key(v, v.title)) > 1 ? { ...v, title: v.name } : v);
  return out;
}

// The one folder of Files' that a word before a file's name means: by its own name on the machine
// (`last`, which a server from before it does not say), letter for letter, or by its name in config.
// Null for none, and for a word that could mean two, one that can't be read included.
export function folderOf(word, folders) {
  const same = v => v !== null && v.toLowerCase() === word.toLowerCase();
  const meant = folders.filter(f => same(f.name) || same(f.last));
  return meant.length === 1 && (meant[0].last === word || same(meant[0].name)) ? shortTitle(meant[0].name) : null;
}

// ---- what the page knows ----

// `ask()` fetches the server's list; it throws { status } for a refusal. `around(change)` draws a
// change (idNames.js keeps his place meanwhile), `soon` puts a job after the draw that is under way,
// and `later(job, ms)` returns the way to call it off.
export function createPaperNames({ ask, now = Date.now, around = change => change(), soon = queueMicrotask, later = (job, ms) => { const id = setTimeout(job, ms); return () => clearTimeout(id); } }) {
  let state = NO_PAPERS;
  let files = new Map();
  const watched = new Map();   // a name on the page -> { uses, turn }: the turn it came up in
  const shown = new Map();     // what each of them said at the last draw
  const listeners = new Set();
  let turn = 0;                // one more at each request
  let settledAt = -1;          // the names of a turn up to this one had an answer made after they came up
  let askedAt = -Infinity;
  let round = 0;               // a clear makes an answer on its way too old
  let busy = false, waiting = false;
  let callOff = null;

  // A folder that is written has to be the listed file's.
  const get = path => {
    const view = files.get(lastPart(path)) ?? null;
    const at = path.indexOf('/');
    return view === null || at === -1 || folderOf(path.slice(0, at), state.folders) === view.folder ? view : null;
  };
  const tell = () => {
    let changed = false;
    for (const path of watched.keys()) {
      const view = get(path);
      if (shown.get(path) !== view) { shown.set(path, view); changed = true; }
    }
    if (changed) around(() => { for (const fn of [...listeners]) fn(); });
  };
  // The same words are the same object, or every read would draw every name again.
  const take = next => {
    state = next;
    const was = files;
    files = byName(state.papers);
    for (const [name, view] of files) if (JSON.stringify(was.get(name)) === JSON.stringify(view)) files.set(name, was.get(name));
    tell();
  };

  async function load() {
    waiting = false;
    if (busy || watched.size === 0) return;
    if (callOff !== null) { callOff(); callOff = null; }
    const mine = turn;
    const at = round;
    turn += 1;
    busy = true;
    askedAt = now();
    let next;
    try { next = applyPapers(state, await ask()); } catch (err) { next = applyPapersFailure(state, err); }
    busy = false;
    if (at === round) {
      // A refusal is an answer (papers.js has a phase for each); one that failed on the way is asked
      // again in a minute.
      if (next.phase !== 'error') settledAt = mine;
      take(next);
    }
    look(false);
  }
  // Asks when there is a reason to, now or once the minute is over. `fresh`: a name has just come up.
  function look(fresh) {
    if (busy || waiting || watched.size === 0) return;
    const left = askedAt + LIST_KEPT_MS - now();
    if (fresh && left <= 0) { waiting = true; soon(load); return; }
    if (callOff !== null || ![...watched].some(([path, w]) => w.turn > settledAt && get(path) === null)) return;
    callOff = later(() => { callOff = null; if (!busy && !waiting) load(); }, Math.max(0, left));
  }

  return {
    get,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    // One on the page. Returns the way to stop.
    watch(path) {
      const entry = watched.get(path) ?? { uses: 0, turn };
      entry.uses += 1;
      entry.turn = turn; // (named again: the file may be there by now)
      watched.set(path, entry);
      if (!shown.has(path)) shown.set(path, get(path));
      look(true);
      return () => { entry.uses -= 1; if (entry.uses === 0 && watched.get(path) === entry) { watched.delete(path); shown.delete(path); } };
    },
    // The device is no longer paired: nothing of the list is kept.
    clear() {
      round += 1;
      askedAt = -Infinity;
      if (callOff !== null) { callOff(); callOff = null; }
      take(NO_PAPERS);
    }
  };
}
