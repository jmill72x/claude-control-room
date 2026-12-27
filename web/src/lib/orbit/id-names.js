// Names, not numbers (docs/next/2026-12-25-names-not-numbers.md): where a message, a board item's
// text or a Feed post names a board item by the first eight characters of its id, the page shows
// the item's title and lane, and a tap opens it. Here: which eight characters are such a number,
// the words shown for it, and what the page knows of each. Plain functions, no React and no DOM;
// checked by web/test/orbit-id-names.test.js. Drawn by orbit/IdName.jsx.
//
// What holds:
// - Exactly one item, or the text as it was written. A commit or a tree starts no item's id, and
//   a number that starts two of the ids known here says nothing. Nor does the start of an id of the
//   old shape, which is a time: ids made hours apart share it, and the archive may hold the other.
// - The items on the board come from the list the page has. For the archived ones the server is
//   asked (GET /api/refs/short/<number>, a paired device only): one at a time, kept a minute, and
//   at most LOOKS_MAX for one message.
// - Whatever can't be read, or is refused, leaves the number as it was written.
// - Two different items never read the same where he answers or picks (a question with its title, a list of them),
//   or in one title: a tap could not tell which is which, so both keep their numbers (`among`, of get). Nothing
//   compares the names in a message or a file. Letters of another alphabet that only look alike pass as different.
// - A title is outside text (agents write it): for the page to draw as text, on one line, without
//   what shows as nothing. It goes nowhere from here.
import { HIDDEN_CHAR } from './markdown.js';
import { cardTitle } from './board.js';
import { createLooks, LOOK_KEPT_MS } from './ref-looks.js';

// The switch: false, and every number stays as it is written.
export const NAMES_ON = true;
export const LOOKS_MAX = 20;
export const NAME_MAX = 48;

// ---- which eight characters ----

// What may stand right before and right after one. Anything else (a letter, a slash, a dot before
// a word, a hyphen) makes it a part of something longer: a whole id, a path, an address.
const NUMBER = /(?<![^([{<>"'`“‘«*,;|–—…→])[0-9a-f]{8}(?=$|[)\]}<>"'`’”»*,;|–—…→!?]|[.:]+(?:$|[^\p{L}\p{N}_/.:]))/gu;
const ADDRESS = /:\/\/|^\P{L}*www\./iu;

// Where they stand in a text: [{ at, short }], in order.
export function numbersIn(text) {
  const out = [];
  if (!NAMES_ON || !/[0-9a-f]{8}/.test(text)) return out;
  for (const run of text.matchAll(/\S+/gu)) {
    if (run[0].length < 8 || ADDRESS.test(run[0])) continue;
    for (const m of run[0].matchAll(NUMBER)) out.push({ at: run.index + m.index, short: m[0] });
  }
  return out;
}
// A text with nothing in it to read but its own characters (an item's), in pieces: { text } and { short }.
export function numberPieces(text) {
  const s = typeof text === 'string' ? text : '';
  const out = [];
  let from = 0;
  for (const { at, short } of numbersIn(s)) {
    if (at > from) out.push({ text: s.slice(from, at) });
    out.push({ short });
    from = at + short.length;
  }
  if (from < s.length || out.length === 0) out.push({ text: s.slice(from) });
  return out;
}

// The chat's Markdown tree (markdown.js) with one more inline kind, { type: 'id', text }, where a
// number stands. What it stands beside is read across bold and italic. Inline code is one when the
// number is all of it; a link and a code block hold none. A file's name goes by the same rule
// (paper-names.js): `find` gives where a text has them, [{ at, text }] in order, and `type` is their kind.
// `ofCode` makes the one that stands for a piece of inline code.
function markInline(nodes, find, type, ofCode) {
  const leaves = [];
  let whole = '';
  const read = (list, linked) => {
    for (const n of list) {
      if (n.type === 'text') { leaves.push({ n, at: whole.length, linked }); whole += n.text; }
      else if (n.type === 'codespan') whole += ' ` ';
      else if (n.children === undefined) whole += n.text; // marked already, as the other kind
      else read(n.children, linked || n.type === 'link');
    }
  };
  read(nodes, false);
  const found = find(whole);
  let k = 0;
  const cuts = new Map(); // a text leaf -> what it has, by where it starts in the leaf
  for (const { n, at, linked } of leaves) {
    while (k < found.length && found[k].at < at) k++;
    const mine = [];
    for (; k < found.length && found[k].at + found[k].text.length <= at + n.text.length; k++) mine.push({ at: found[k].at - at, text: found[k].text });
    if (mine.length > 0 && !linked) cuts.set(n, mine);
  }
  const draw = list => list.flatMap(n => {
    if (n.type === 'link') return [n]; // nothing to tap in it, code neither
    if (n.type === 'codespan') return find(n.text)[0]?.text === n.text ? [ofCode(n)] : [n];
    if (n.children !== undefined) return [{ ...n, children: draw(n.children) }];
    if (!cuts.has(n)) return [n];
    const out = [];
    let from = 0;
    for (const { at, text } of cuts.get(n)) {
      if (at > from) out.push({ type: 'text', text: n.text.slice(from, at) });
      out.push({ type, text });
      from = at + text.length;
    }
    if (from < n.text.length) out.push({ type: 'text', text: n.text.slice(from) });
    return out;
  });
  return draw(nodes);
}
export function withMarks(tree, find, type, ofCode = n => ({ type, text: n.text })) {
  const block = b => (b.type === 'code' ? b : b.items ? { ...b, items: b.items.map(item => item.map(block)) } : { ...b, children: markInline(b.children, find, type, ofCode) });
  return { ...tree, children: tree.children.map(block) };
}
const numbersAt = text => numbersIn(text).map(({ at, short }) => ({ at, text: short }));
export const withNumbers = tree => (NAMES_ON ? withMarks(tree, numbersAt, 'id') : tree);
// Each number of a tree or of a text's pieces once, in the order they come.
export function numbersOf(marked) {
  const out = new Set();
  const read = n => {
    if (n.type === 'id') out.add(n.text);
    for (const c of n.children ?? []) read(c);
    for (const item of n.items ?? []) item.forEach(read);
  };
  if (Array.isArray(marked)) for (const p of marked) { if (p.short) out.add(p.short); } else read(marked);
  return [...out];
}

// Every text one question puts before him, a decision's buttons and what else a list draws of it (`more`: its
// parts, cut out of its words, where a number may stand alone that did not before).
export const questionTexts = (card, more = []) => [card.what, card.why, ...(card.answer?.choices ?? []).map(c => c.label), ...more].filter(Boolean);
// The same with the title over it, which may name one that a choice names too.
export const askTexts = (title, card, more = []) => [title, ...questionTexts(card ?? {}, more)].filter(Boolean);
export const questionNumbers = texts => [...new Set(texts.flatMap(text => numbersIn(text).map(n => n.short)))];

// ---- the words ----

// An id whose first eight characters are a number of its own: eight, then a hyphen.
const NAMED = /^[0-9a-f]{8}-/;
const LANES = { doing: 'Doing', idea: 'Idea', done: 'Done' };
export const ARCHIVED = 'Done, archived';
export const laneWord = (lane, archived = false) => (archived ? ARCHIVED : LANES[lane] ?? 'On the board');

const LETTERS = new Intl.Segmenter('en', { granularity: 'grapheme' });
// One line without what shows as nothing or turns the text around, cut at a whole letter as a
// reader sees one. (A letter under a pile of accents counts for as many as it is long.)
export function shortTitle(title, max = NAME_MAX) {
  const s = Array.from(String(title ?? '').slice(0, 2000).replace(/\s+/g, ' ')).filter(ch => !HIDDEN_CHAR.test(ch)).join('').trim();
  if (s.length <= max) return s;
  let end = 0;
  for (const { index, segment } of LETTERS.segment(s)) {
    if (index + segment.length > max - 1) break;
    end = index + segment.length;
  }
  return `${s.slice(0, end).trimEnd()}…`;
}
const cutName = t => shortTitle(cardTitle(t).text) || '(no text)';
// Worked out once for each copy of an item: where many are compared, each is asked for many times.
const cut = new WeakMap();
function nameOf(t, of = t) {
  if (!cut.has(t)) cut.set(t, cutName(of));
  return cut.get(t);
}
// What stands beside the title: that the item asks him, or that he answered (ask-here.js), else its lane.
export const tagOf = v => v.mark ?? v.lane;
// What a screen reader says of one: the title and that, never eight letters.
export const spoken = v => `${v.title}, ${tagOf(v)}`;

// Two names as a reader sees them, cut as they are: capitals, and letters written another way, are no difference.
const seenAs = view => view.title.normalize('NFKC').toLowerCase();

// ---- what the page knows ----

// `ask(short)` fetches the server's answer; it throws { status } for a refusal. `around(change)`
// draws a change (idNames.js keeps his place in the thread meanwhile).
export function createNames({ ask, now = Date.now, around = change => change() }) {
  let marks = new Map();       // the item's id -> "asks you" or "answered" (setMarks)
  let starts = null;           // eight characters -> the board's items that start so; null before the board is read
  const views = new Map();     // short -> the last view given out, so that the same words are the same object
  const left = new Map();      // short -> what was shown of an item that has gone from the board, until it is asked about
  const watched = new Map();   // short -> how many of it are on the page
  const failed = new Set();
  const listeners = new Set();
  let shutAt = -Infinity;      // the server's last "not you" or "no such thing": no more asking for a minute

  // Drawn only when one that is on the page says something else than it did (`shown`).
  const shown = new Map();
  const tell = () => {
    let changed = false;
    for (const short of watched.keys()) {
      const view = get(short);
      if (shown.get(short) !== view) { shown.set(short, view); changed = true; }
    }
    if (changed) around(() => { for (const fn of [...listeners]) fn(); });
  };
  const looks = createLooks(async short => {
    try {
      if (now() - shutAt < LOOK_KEPT_MS) return null;
      const body = await ask(short);
      if (body?.short !== short || !['ok', 'none', 'many', 'unread'].includes(body.state)) throw new Error('not an answer');
      if (body.state === 'unread') throw new Error('unread');
      left.delete(short);
      failed.delete(short);
      return body;
    } catch (err) {
      if ([401, 403, 404].includes(err?.status)) shutAt = now();
      failed.add(short);
      if (left.delete(short)) tell();
      return null;
    }
  }, now);
  looks.subscribe(tell);

  const same = (short, next) => {
    const was = views.get(short);
    if (was && JSON.stringify(was) === JSON.stringify(next)) return was;
    views.set(short, next);
    return next;
  };
  // The item a number stands for: { id, title, lane, archived }, with `mark` when it asks him or he has
  // answered, or null for the number as written.
  function itemOf(short) {
    if (starts === null) return null;
    const here = starts.get(short);
    if (here) return here.length === 1 && NAMED.test(here[0].id) ? same(short, { id: here[0].id, title: nameOf(here[0]), lane: laneWord(here[0].lane), archived: false, ...(marks.has(here[0].id) ? { mark: marks.get(here[0].id) } : {}) }) : null;
    const said = looks.get(short);
    if (said === null) return left.get(short) ?? null;
    // (One the server has on the board and this page's list has not yet: the list's next read has it.)
    if (said.state !== 'ok' || said.archived !== true || typeof said.id !== 'string' || !said.id.startsWith(`${short}-`)) return null;
    return same(short, { id: said.id, title: nameOf(said, { title: said.title, text: said.opening }), lane: laneWord('done', true), archived: true });
  }
  // `among`: the numbers it stands with where no tap can tell two apart. Null as well when another of them
  // shows the same words.
  function get(short, among = null) {
    const view = itemOf(short);
    if (view === null || among === null) return view;
    const twin = among.some(other => { const its = other === short ? null : itemOf(other); return its !== null && seenAs(its) === seenAs(view); });
    return twin ? null : view;
  }
  // (One that is not among the numbers it was drawn with is never asked about.)
  const mayAsk = (short, all) => {
    if (starts === null || starts.has(short)) return false;
    const at = all.filter(s => !starts.has(s)).indexOf(short);
    return at >= 0 && at < LOOKS_MAX;
  };

  return {
    get,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    // The board as the page has it now, or null while it has none.
    setBoard(todos) {
      const was = new Map([...watched.keys()].map(short => [short, get(short)]));
      const gone = starts;
      starts = null;
      if (todos !== null) {
        starts = new Map();
        for (const t of todos) {
          const id = String(t?.id ?? '');
          const key = id.slice(0, 8);
          if (key.length === 8) starts.set(key, [...(starts.get(key) ?? []), { id, title: t.title, text: t.text, lane: t.lane }]);
        }
      }
      for (const [short, view] of was) if (view !== null && gone?.has(short) && starts !== null && !starts.has(short)) left.set(short, view.mark === undefined ? view : { ...view, mark: undefined });
      tell();
      for (const [short, uses] of watched) if (looks.get(short) === null && !failed.has(short) && [...uses].some(all => mayAsk(short, all))) looks.ask(short);
    },
    // Which items ask him, and which he answered (ask-here.js, askMarks): of the ones on the board alone.
    setMarks(next) { marks = next; tell(); },
    // One on the page; `all` are the numbers of its message, or nothing where nobody gave them.
    // Returns the way to stop.
    watch(short, all) {
      const uses = watched.get(short) ?? new Set();
      const mine = Array.isArray(all) ? [...all] : [];
      uses.add(mine);
      watched.set(short, uses);
      if (!shown.has(short)) shown.set(short, get(short));
      if (mayAsk(short, mine)) looks.ask(short);
      return () => { uses.delete(mine); if (uses.size === 0 && watched.get(short) === uses) { watched.delete(short); shown.delete(short); } };
    },
    // The device is no longer paired: nothing the server said of the archive is kept.
    clear() { left.clear(); failed.clear(); shutAt = -Infinity; looks.clear(); }
  };
}
