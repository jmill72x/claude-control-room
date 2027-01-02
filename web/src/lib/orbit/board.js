// The Orbit page's board logic: plain functions over the board's items, with no
// React and no DOM, so `node --test` checks them (web/test/orbit-board.test.js).
import { dueChip } from '../due.js';
import { HIDDEN_CHAR } from './markdown.js';

export const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
export const rank = p => (PRIORITIES.includes(p) ? PRIORITIES.indexOf(p) : PRIORITIES.length);
export const LANE_NAMES = { idea: 'Ideas', doing: 'Doing', done: 'Done' };
export const IDEAS_SHOWN = 8;
export const DONE_SHOWN = 8;
export const TITLE_MAX = 120;
const FALLBACK_MAX = 72;

const chars = s => Array.from(String(s ?? ''));
const tagKey = t => (typeof t === 'string' ? t.trim().toLowerCase() : '');

// ---- titles ----

// A card's title when the item has none of its own: the first sentence of its
// text, cut at a word boundary to 72 characters, with an ellipsis. A sentence
// ends at . ! or ? followed by a capital, a digit or the end, so "e.g. the" and
// "v1.2" don't end one. A title has no closing full stop.
export function firstSentence(text, max = FALLBACK_MAX) {
  const line = String(text ?? '').trim().split('\n')[0].trim();
  const m = /^(.+?[.!?])(?=\s+["'“([]?[A-Z0-9]|\s*$)/.exec(line);
  const sentence = (m ? m[1] : line).replace(/\.$/, '');
  const all = chars(sentence);
  if (all.length <= max) return sentence;
  const cut = all.slice(0, max - 1).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.—–-]+$/, '')}…`;
}

export function cardTitle(item) {
  const own = typeof item?.title === 'string' ? item.title.trim() : '';
  return own ? { text: own, fallback: false } : { text: firstSentence(item?.text), fallback: true };
}

// True when `text` opens with `title` as a sentence or a line of its own, so the
// detail can leave the repeat off. "Renew the domain before it lapses" doesn't
// repeat the title "Renew the domain": the sentence runs on.
function repeats(text, title) {
  const t = String(text ?? '').trim();
  if (!title || title.endsWith('…') || !t.startsWith(title)) return false;
  return /^([.!?:;—–]|\s*\n|\s*$)/.test(t.slice(title.length));
}

// The opened card's detail: the item's text, less a leading repeat of its title.
// Only the screen leaves it off; the text on disk keeps it.
export function cardDetail(item) {
  const text = String(item?.text ?? '').trim();
  const { text: title } = cardTitle(item);
  return repeats(text, title) ? text.slice(title.length).replace(/^[\s.!?:;,—–-]+/, '').trim() : text;
}

// ---- editing ----

// Text from a title and a detail: "Title. Detail", or the title alone.
export function joinTitleDetail(title, detail) {
  const t = String(title ?? '').trim();
  const d = String(detail ?? '').trim();
  if (!t) return d;
  if (!d) return t;
  return `${t}${/[.!?:]$/.test(t) ? '' : '.'} ${d}`;
}

// What Edit text starts with. Title edits `title`, Detail edits `text` and Area
// edits `tag`. When the text opens with the item's own title, Detail holds the
// rest, and a changed title or detail is put back together as "Title. Detail".
// An item with no title of its own starts with an empty Title (the fallback is
// only a placeholder), so saving an untouched form writes no title.
export function editFields(item) {
  const title = typeof item?.title === 'string' ? item.title.trim() : '';
  const repeat = repeats(item?.text, title);
  return { title, detail: repeat ? cardDetail(item) : String(item?.text ?? '').trim(), tag: item?.tag ?? '', repeat };
}

// The item after an edit, or null when nothing changed or nothing would be left
// of it: blanking every field never erases an item. Only what changed is
// touched, so a new area leaves the text exactly as it was on disk.
export function applyEdit(item, draft) {
  const start = editFields(item);
  const title = chars(String(draft?.title ?? '').trim()).slice(0, TITLE_MAX).join('');
  const detail = String(draft?.detail ?? '').trim();
  const tag = String(draft?.tag ?? '').trim();
  const wordsChanged = title !== start.title || detail !== start.detail;
  if (!wordsChanged && tag === String(start.tag).trim()) return null;
  let text = item.text;
  if (wordsChanged) text = (start.repeat ? joinTitleDetail(title, detail) : detail) || title;
  if (!String(text ?? '').trim()) return null;
  const { title: _old, ...rest } = item;
  return { ...rest, text, tag, ...(title ? { title } : {}) };
}

// Edit text while others write the same item: the board is read again every minute, and the form keeps
// the words it opened with (`start`) beside his own. Save writes only the fields he changed, over the
// item as it is by then. One that both changed is not written: he is shown what it says now, and says
// what becomes of it (settleClash).
const EDITED = ['title', 'detail', 'tag'];
const sameWords = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
const isHis = (draft, f) => !sameWords(draft[f], draft.start[f]);
// `repeat`: whether its Detail leaves the title off; `saving`: the save on its way, or null; `unsaved`: a Save
// left words of his unsaved. All of it is the draft's and not a form's: two cards can show one item.
export function editDraft(item) {
  const { title, detail, tag, repeat } = editFields(item);
  return { start: { title, detail, tag }, title, detail, tag, repeat, clash: [], saving: null, unsaved: false, unsure: false };
}
export const toSave = draft => EDITED.some(f => isHis(draft, f));
// The item's words as the form has them. A text that opens with its title only since the form was opened
// (someone gave it one) still has it in his Detail.
function wordsNow(item, draft) {
  const now = editFields(item);
  return now.repeat && !draft.repeat ? { ...now, detail: String(item.text).trim() } : now;
}
// The form after a good save of `sent`, which made the item `item`: closed (null), or open with what he
// typed meanwhile. Only the fields that were his in `sent` start from what was saved. Any other may have
// others' words by now that he has not seen, and starts where it did.
export function savedDraft(draft, sent, item) {
  if (EDITED.every(f => draft[f] === sent[f])) return null;
  const now = wordsNow(item, sent);
  const start = Object.fromEntries(EDITED.map(f => [f, isHis(sent, f) ? now[f] : draft.start[f]]));
  return { ...draft, start, saving: null, unsaved: true, unsure: false, clash: [] };
}
// A save of `sent` that failed, while another form is open on that item: he tapped Cancel and Edit text
// meanwhile, and it opened with the words of that save. They are not on the board, so they are his still.
// `unsure`: no answer came, so they may be on it (useBoard.js).
export function afterFailed(draft, sent, unsure = false) {
  if (draft === null) return null;
  const lost = EDITED.filter(f => isHis(sent, f) && sameWords(draft.start[f], sent[f]));
  if (lost.length === 0) return draft;
  return { ...draft, start: { ...draft.start, ...Object.fromEntries(lost.map(f => [f, sent.start[f]])) }, unsaved: true, unsure: draft.unsure || unsure };
}
// The line under Save, or null. Nothing is written twice: where his words are on the board by then, Save finds
// nothing to do and closes the form.
export function editLine(draft) {
  if (draft.clash.length > 0) return `${draft.unsure ? 'It isn\'t known whether your words were saved, and this' : 'Not saved yet: this'} changed on the board while you were editing. Your words are still above.`;
  if (!draft.unsaved || draft.saving !== null || !toSave(draft)) return null;
  return draft.unsure ? 'It isn\'t known whether this was saved. Tap Save: it is not written twice.' : 'Not saved yet: tap Save.';
}
// The forms (a Map by id) with words of his whose item has left the board: they have no card to stand in.
export function leftOver(drafts, items) {
  const here = new Set(items.map(t => String(t.id)));
  return [...drafts].filter(([id, d]) => !here.has(id) && toSave(d));
}
// What was put behind the words he had, with the space before it, or null when it is no such addition.
const addedTo = (had, now) => (now.startsWith(had) && (had === '' || /^\s/.test(now.slice(had.length))) ? now.slice(had.length) : null);
// His own words may stand there already, from a save whose answer never came: then only what follows them was
// added. Where both his words and the ones he began with open the text, the longer have the shorter rest.
function addedMeanwhile(draft, now) {
  const his = draft.detail.trim();
  const rest = [addedTo(draft.start.detail, now), his === '' ? null : addedTo(his, now)].filter(r => r !== null);
  return rest.length === 0 ? null : rest.reduce((a, b) => (b.length < a.length ? b : a));
}
// `item`: the item to save, or null for nothing to save; `clash`: the fields both changed, each with what it says `now`
// and, for a detail that only grew, the part that was `added`.
export function mergeEdit(item, draft) {
  const own = editFields(item), now = wordsNow(item, draft);
  const clash = EDITED.filter(f => isHis(draft, f) && !sameWords(now[f], draft.start[f]) && !sameWords(now[f], draft[f]))
    .map(field => ({ field, now: now[field], added: field === 'detail' ? addedMeanwhile(draft, now.detail) : null }));
  if (clash.length > 0) return { item: null, clash };
  const fields = Object.fromEntries(EDITED.map(f => [f, isHis(draft, f) ? draft[f] : own[f]]));
  // Someone gave it a title that its text opens with: his form still has those words in the detail, and the
  // title goes back in front of it. So they come off only where that title stays, and are no sentence lost
  // when he has a title of his own.
  if (own.repeat && !draft.repeat) {
    fields.detail = isHis(draft, 'detail') ? draft.detail : now.detail;
    if (sameWords(fields.title, own.title)) fields.detail = cardDetail({ title: own.title, text: fields.detail });
  }
  return { item: applyEdit(item, fields), clash };
}
// His say on one of them: 'both' puts what was added behind his words, 'mine' keeps his alone, 'theirs'
// takes what it says now. Either way he has seen that, so only what comes later clashes again.
export function settleClash(draft, field, how) {
  const c = draft.clash.find(x => x.field === field);
  if (c === undefined) return draft;
  let words = draft[field];
  if (how === 'theirs') words = c.now;
  else if (how === 'both') words = `${words.trimEnd()}${/^\s/.test(c.added) ? '' : ' '}${c.added}`;
  return { ...draft, start: { ...draft.start, [field]: c.now }, [field]: words, clash: draft.clash.filter(x => x !== c) };
}

// A new item from the form: `title` from Title, and `text` from the title
// followed by the detail. No priority or date key unless one was picked.
export function newItem(form, id) {
  const title = chars(String(form?.title ?? '').trim()).slice(0, TITLE_MAX).join('');
  if (!title) return null;
  const item = { id, text: joinTitleDetail(title, form.detail), title, lane: form.lane === 'doing' ? 'doing' : 'idea', tag: String(form.tag ?? '').trim() };
  if (PRIORITIES.includes(form.priority)) item.priority = form.priority;
  if (form.due) item.due = form.due;
  return item;
}

// The board's priority, set from a chip; 'none' drops the key, the shape an item
// that was never ranked has.
export function withPriority(item, p) {
  const { priority: _old, ...rest } = item;
  return PRIORITIES.includes(p) ? { ...rest, priority: p } : rest;
}

// A due date is written only when one is picked; clearing drops the key.
export function withDue(item, due) {
  const { due: _old, ...rest } = item;
  return due ? { ...rest, due } : rest;
}

// The bundle marker (Run B, board 2f194102): an item marked `bundle: true` is one the
// lead may be offered for a run, briefed from its words. Only the board's write token
// marks one or changes it; a page write may only unmark it, move it to Done or leave it
// (server/todos.mjs, markerRefusal; board 1601ddcd, Jeff's pick of 12-16), and the
// server's refusal says "unmark it first". The page never marks an item.
export const isMarked = item => item?.bundle === true;
export const MARKED_NOTE = 'Marked for agents: unmark it to edit it or reopen it.';
// Unmarking drops the key, the shape of an item that was never marked.
export function withoutMarker(item) {
  const { bundle: _old, ...rest } = item;
  return rest;
}

// ---- a new tag (the New item form's "Other…" choice, board 14a66582) ----
//
// The server's rule for a tag (server/todos.mjs): at most TAG_MAX characters once
// trimmed, and none of the shared hidden characters (server/lib/hidden-chars.mjs's
// line set; board e6178bb9, Ultron 11-18: the title's narrower rule let a soft hyphen,
// tag characters, separators, variation selectors and Hangul fillers through, so
// "Vision" and a soft hyphen made a look-alike area). The page's copy of the set is
// markdown.js's HIDDEN_CHAR; server/test/board-new-tag.test.mjs checks it against the
// server's, code point by code point.
export const TAG_MAX = 40;
export const TAG_UNSAFE = HIDDEN_CHAR;
// Why a typed tag can't be used, in words for the form, or null when it can. Empty is
// a problem here: "Other…" with nothing typed would make an item with no area, which
// the list's own "No area" says more plainly.
// The characters are checked before trimming, as the server checks them.
export function tagProblem(tag) {
  const raw = String(tag ?? '');
  const t = raw.trim();
  if (!t) return 'Type a name for the new area.';
  if (chars(t).length > TAG_MAX) return `At most ${TAG_MAX} characters.`;
  if (TAG_UNSAFE.test(raw)) return 'No control, invisible or direction characters.';
  return null;
}
// The tag in use that a typed one would join (the server folds case into the casing
// already on the board), or null for a tag that is new. Asked only for a tag that
// tagProblem passed, so never an empty one.
export function existingTag(items, tag) {
  const k = tagKey(tag);
  for (const t of items ?? []) if (typeof t?.tag === 'string' && tagKey(t.tag) === k) return t.tag.trim();
  return null;
}

// The Area choices: the tags in use, most used first, so an item tagged with a
// rare tag keeps it when edited. The item's own tag is always offered.
export function areaOptions(items, current = '') {
  const counts = new Map();
  for (const t of items ?? []) {
    const tag = typeof t.tag === 'string' ? t.tag.trim() : '';
    if (!tag) continue;
    const k = tagKey(tag);
    const seen = counts.get(k);
    counts.set(k, { tag: seen?.tag ?? tag, n: (seen?.n ?? 0) + 1 });
  }
  const own = String(current ?? '').trim();
  if (own && !counts.has(tagKey(own))) counts.set(tagKey(own), { tag: own, n: 0 });
  return [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)).map(x => x.tag);
}

// ---- owners ----

// An item's owner: the agent it names, or else the agent whose area its tag is.
// null when neither says, and the card then shows a neutral initial.
export function ownerOf(item, roster) {
  if (typeof item?.owner === 'string' && item.owner) return item.owner;
  const owners = roster?.tagOwners ?? {};
  const k = tagKey(item?.tag);
  if (!k) return null;
  for (const [tag, key] of Object.entries(owners)) if (tagKey(tag) === k) return key;
  return null;
}

// The roster entry for a key, with its place in the roster (which picks its
// colour); a key the roster doesn't know gets index -1 and its key as a name.
export function agentOf(key, roster) {
  if (!key) return null;
  const agents = roster?.agents ?? [];
  const index = agents.findIndex(a => a.key === key);
  return index >= 0 ? { ...agents[index], index } : { key, name: key, index: -1 };
}

// ---- the summary band ----

export function boardTotals(items) {
  const list = items ?? [];
  const open = list.filter(t => t.lane !== 'done');
  const byPriority = { P0: 0, P1: 0, P2: 0, P3: 0, none: 0 };
  for (const t of open) byPriority[PRIORITIES.includes(t.priority) ? t.priority : 'none'] += 1;
  return {
    open: open.length,
    doing: list.filter(t => t.lane === 'doing').length,
    done: list.filter(t => t.lane === 'done').length,
    byPriority
  };
}

// One chip per agent that owns an open item, the most open items first.
export function ownerChips(items, roster) {
  const counts = new Map();
  for (const t of items ?? []) {
    if (t.lane === 'done') continue;
    const key = ownerOf(t, roster);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return (roster?.agents ?? [])
    .map((a, index) => ({ ...a, index, open: counts.get(a.key) ?? 0 }))
    .filter(a => a.open > 0)
    .sort((a, b) => b.open - a.open || a.index - b.index);
}

// ---- the lanes ----

const dueKey = t => (/^\d{4}-\d{2}-\d{2}$/.test(t.due ?? '') ? t.due : '9999-99-99');
const byPriority = (a, b) => rank(a.priority) - rank(b.priority) || dueKey(a).localeCompare(dueKey(b)) || a.order - b.order;
const byDueDate = (a, b) => dueKey(a).localeCompare(dueKey(b)) || rank(a.priority) - rank(b.priority) || a.order - b.order;
const doneTime = t => {
  const ms = Date.parse(t.doneAt ?? '');
  return Number.isFinite(ms) ? ms : null;
};

// Done items with a doneAt come first, newest first; those finished before it
// existed follow, the newest added first.
function byDone(a, b) {
  const ta = doneTime(a), tb = doneTime(b);
  if (ta !== null && tb !== null) return tb - ta || b.order - a.order;
  if (ta !== null) return -1;
  if (tb !== null) return 1;
  return b.order - a.order;
}
// The `n` items at the top of Done, unfiltered (board-moved.js).
export const newestDone = (items, n) => items.map((t, order) => ({ t, order, doneAt: t?.doneAt })).filter(x => x.t?.lane === 'done').sort(byDone).slice(0, n).map(x => x.t);

// What each lane shows under the owner and priority filters: Doing in full
// (short-doing.js says what of it stands folded), Ideas' top 8 unless all are asked for, and Done's 8 finished most recently.
// `only`, the ids of the cards that moved (board-moved.js): those alone, and all of them.
export function boardView(items, { owner = null, priority = null, sort = 'priority', ideasAll = false, roster = null, only = null } = {}) {
  const list = (items ?? []).map((t, order) => ({ ...t, order }));
  const passes = t => (!only || only.has(String(t.id))) && (!owner || ownerOf(t, roster) === owner)
    && (!priority || (priority === 'none' ? !PRIORITIES.includes(t.priority) : t.priority === priority));
  const strip = ({ order: _o, ...t }) => t;
  const sorter = sort === 'due' ? byDueDate : byPriority;
  const doing = list.filter(t => t.lane === 'doing' && passes(t)).sort(sorter);
  const ideas = list.filter(t => t.lane === 'idea' && passes(t)).sort(sorter);
  const done = list.filter(t => t.lane === 'done' && passes(t)).sort(byDone);
  const shownIdeas = ideasAll || only ? ideas : ideas.slice(0, IDEAS_SHOWN);
  const shownDone = only ? done : done.slice(0, DONE_SHOWN);
  const open = list.filter(t => t.lane !== 'done');
  return {
    doing: doing.map(strip),
    ideas: { shown: shownIdeas.map(strip), total: ideas.length, more: !only && ideas.length > IDEAS_SHOWN },
    done: { shown: shownDone.map(strip), total: done.length, older: done.length - shownDone.length },
    showing: { open: open.filter(passes).length, total: open.length, filtered: Boolean(owner || priority || only) }
  };
}

// The priority filter: All, P1 to P3, and P0 or None only when an open item has one.
export function priorityFilters(items) {
  const { byPriority } = boardTotals(items);
  return [
    { key: null, label: 'All' },
    ...(byPriority.P0 > 0 ? [{ key: 'P0', label: 'P0' }] : []),
    { key: 'P1', label: 'P1' }, { key: 'P2', label: 'P2' }, { key: 'P3', label: 'P3' },
    ...(byPriority.none > 0 ? [{ key: 'none', label: 'None' }] : [])
  ];
}

// The move buttons on an opened card, the main one first.
export function moves(lane) {
  if (lane === 'idea') return [{ label: 'Start it', to: 'doing', main: true }, { label: 'Mark done', to: 'done', main: false }];
  if (lane === 'doing') return [{ label: 'Mark done', to: 'done', main: true }, { label: 'Back to ideas', to: 'idea', main: false }];
  return [{ label: 'Reopen', to: 'idea', main: false }];
}

// The card's due chip: today's rules (lib/due.js), as a tone the page colours.
export function dueLook(item, today) {
  const chip = dueChip(item?.due, item?.lane, today);
  return chip ? { label: chip.label, tone: chip.state, title: chip.title } : null;
}

// "Showing 12 of 86 open items, plus the done ones that match." / "All 86 open items."
export function showingLine({ open, total, filtered }) {
  return filtered
    ? `Showing ${open} of ${total} open item${total === 1 ? '' : 's'}, plus the done ones that match.`
    : `All ${total} open item${total === 1 ? '' : 's'}.`;
}

// ---- the archive (board 17924110) ----
//
// Done items finished at least `days` days ago live in the server's archive file, off
// the board, read a page at a time at GET /api/todos/archive ({ days, total, items },
// newest finished first). The Done lane's "Show archived" opens them here, ARCHIVE_SHOWN
// at a time, each with Bring back.

export const ARCHIVE_SHOWN = 20;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// "Wed 11-05" on the viewer's clock (the year added when it is not this year), or null.
export function shortDate(instant, now = new Date()) {
  const ms = Date.parse(instant ?? '');
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${WEEKDAYS[d.getDay()]} ${d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}-${md}`}`;
}

// The items loaded so far, in the server's order (newest finished first; sorted again
// here so pages joined together stay in it), and whether the archive holds more.
export function archiveView(items, { total = null } = {}) {
  const list = (Array.isArray(items) ? items : []).map((t, order) => ({ t, order, at: doneTime(t) }));
  list.sort((a, b) => {
    if (a.at !== null && b.at !== null) return b.at - a.at || b.order - a.order;
    if (a.at !== null) return -1;
    if (b.at !== null) return 1;
    return b.order - a.order;
  });
  const shown = list.map(x => x.t);
  const all = Number.isInteger(total) && total > shown.length ? total : shown.length;
  return { shown, total: all, more: shown.length < all };
}

// A further page of the archive joined to what is loaded (Ultron's re-read L-C). When
// the archive's total changed since what is loaded was read (a move or a Bring back in
// between), offsets no longer line up, so the answer is to reload from the start
// ({ reload: true }); otherwise the page is added, less any id already loaded, so an
// item never shows twice. An id is matched by its type and text, as archiveKeys keys it
// (board 0e290542): 7 and "7" are two copies the archive can hold (a pair §116 keeps for
// a hand fix), so a "7" on a later page is added beside a loaded 7, never hidden by it.
// A second copy written the same way on a later page is still left out: it can't be told
// from the same copy on a page that shifted.
export function joinArchivePage(loaded, page, loadedTotal) {
  if (!Number.isInteger(page?.total) || page.total !== loadedTotal) return { reload: true };
  const have = new Set((loaded ?? []).map(t => typedId(t?.id)));
  return { reload: false, items: [...(loaded ?? []), ...(page.items ?? []).filter(t => !have.has(typedId(t?.id)))] };
}

// An id with its type, "number:7" or "string:7": what joinArchivePage matches on and what
// archiveKeys counts copies of. The type holds no colon, so no two ids share one. The
// board takes only text and number ids, but the archive file is read as it is, so a hand
// edit can leave any JSON value there; an object or a list is written out as JSON
// ("object:[1,2]", "object:[\"1\",\"2\"]"), since its text alone ("1,2", "[object
// Object]") would give different ids one key (Ultron's 12-16 L1 on §119). null is
// "object:null" either way.
function typedId(id) {
  return `${typeof id}:${typeof id === 'object' ? JSON.stringify(id) : String(id)}`;
}

// One key per archived copy, unique in the list, for the card's React key and its open
// state (board 2362078d). The archive can hold 7 and "7" (a pair kept for a hand fix,
// §116) or, after a hand edit, one id twice, so the id alone would give two cards one
// key and one open state. The key is the copy's count among copies of the same id
// written the same way, the id's type, then the id: "1:number:7", "1:string:7",
// "2:string:7". The count and the type hold no colon, so no two copies share a key, and
// a key does not move when other items come or go (a list index would).
export function archiveKeys(items) {
  const seen = new Map();
  return (Array.isArray(items) ? items : []).map(t => {
    const same = typedId(t?.id);
    const n = (seen.get(same) ?? 0) + 1;
    seen.set(same, n);
    return `${n}:${same}`;
  });
}

// The line under an archived item's title: when it was finished (or that the date is
// unknown, for items finished before the board kept one) and when it was archived.
export function archivedLine(item, now = new Date()) {
  const done = shortDate(item?.doneAt, now);
  const moved = shortDate(item?.archivedAt, now);
  return [done ? `Done ${done}` : 'Done before dates were kept', moved ? `archived ${moved}` : null].filter(Boolean).join(' · ');
}

// What the archive view says about the setting.
export function archiveNote(days, total) {
  const when = Number.isInteger(days) && days > 0
    ? `Done items move here ${days} day${days === 1 ? '' : 's'} after they are finished, to keep the board small enough to save.`
    : 'Archiving is off, so nothing new moves here.';
  return total === 0 ? `Nothing is archived. ${when}` : `${total} archived item${total === 1 ? '' : 's'}. ${when}`;
}

// The archive's copies of the one item asked for. A server from before Find knows no `id` and
// answers with its newest archived items: none of those may stand in for the one he opened.
export function archivedCopies(items, id) {
  const copies = items.filter(t => String(t?.id) === id);
  if (copies.length === 0 && items.length > 0) throw new Error('this server can\'t look up a single item yet, and will after the next JarvisOS update');
  return copies;
}

// What an address whose item is not in the archive's answer says, or null when there is nothing
// to add: `error` is why the archive could not be read, `onBoard` whether the board has an item
// with that id, which is then shown in its place and may not be the one that was asked for.
export function notInArchive({ error = null, onBoard = false }) {
  if (error) return onBoard
    ? 'The archive couldn\'t be read, so this is the item on the board with the same id. The archived one may differ.'
    : `That item is not on the board, and the archive could not be read: ${error}`;
  return onBoard ? null : 'That item is not on the board any more, nor in its archive.';
}

// When an item was added, for the opened card: "Added Wed 11-05", "Added before dates
// were kept" for createdAt null, nothing when the field is absent (not yet stamped).
export function addedLine(item, now = new Date()) {
  if (!item || !('createdAt' in item)) return null;
  const d = shortDate(item.createdAt, now);
  return d ? `Added ${d}` : 'Added before dates were kept';
}
