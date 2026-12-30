import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createNames, numbersIn, spoken } from '../lib/orbit/id-names.js';
import { askMarks } from '../lib/orbit/ask-here.js';
import { tried } from './faults.js';

// The page's one list of what item numbers stand for (lib/orbit/id-names.js), the sheet a tap on
// one opens (IdName.jsx), and his place on the page while a name comes in: a title is longer than
// eight letters, so what is above him grows a line now and then.

// The chat's own word on it (Chat.jsx): at the end of the thread he stays at the end. It moves
// there and answers true, or false when he reads further up.
let atEnd = () => false;
export const keepEnd = fn => { atEnd = fn; return () => { atEnd = () => false; }; };

// What stays where it is, the first of these that is there and in sight: the answer's buttons on an open
// card of Needs you; the line he reads in Chat and the Feed; on the Board what stands under an open card's
// words, which is the answer's buttons under its question (AskHere.jsx), the question, or the card's own
// buttons; the first card in sight; and the line he reads in a file.
const MARKS = ['.o-wcard-open .o-answer', '.o-chat-list > li, .o-chat-list .o-md > *, .o-feed-card, .o-feed-card .o-md > *', '.o-card-body > .o-here > .o-here-q ~ *', '.o-card-body > .o-here, .o-card-body > .o-here *', '.o-card-owner, .o-card-owner ~ *', '.o-card', '.o-wcard:not(dialog *)',
  '.o-feed .o-paper-h, .o-feed .o-paper-md > *, .o-feed .o-tblbox tr, .o-paper-row'];
// What lies over the page and scrolls by itself, with its own: the run through the questions, the picks, a file's sheet, and the
// sheet of a name (the answer's buttons under its question, the question, its own two buttons, its words).
const BOXES = [
  ['dialog .o-run-body', ['.o-answer, .o-first .o-btn, .o-pick-go', '.o-pick']],
  ['.o-papersheet-text', ['.o-paper-h, .o-paper-md > *, .o-tblbox tr']],
  ['.o-idsheet-in', ['.o-here > .o-here-q ~ *', '.o-here, .o-here *', '.o-idsheet-foot', '.o-idsheet-words']]
];
// All of that kind that are in sight, the first one first: a card may go with the change (useShortDoing.js),
// and then the next one keeps its place. `under`: one that ends above it is hidden (tabsEnd).
function marksIn(root, lists, from, to, under = from) {
  const inSight = el => { const { top, height } = el.getBoundingClientRect(); return height > 0 && top >= from && top < to && top + height > under; };
  for (const list of lists) {
    const all = [...root.querySelectorAll(list)].filter(inSight);
    if (all.length > 0) return all;
  }
  return [];
}
// A page scrolls by whole pixels or halves, so each name leaves a rest, and twenty of them moved the line by
// several. So a line that is where the last change left it is brought back to where it was meant to be.
const places = new WeakMap(); // what scrolls -> { mark, meant, left }
function placeOf({ el, mark }) {
  const { top } = mark.getBoundingClientRect(), was = places.get(el);
  return was?.mark === mark && Math.abs(was.left - top) < 0.05 ? was.meant : top;
}
// How far down the pinned tabs reach: they cover what is behind them.
export const tabsEnd = () => document.querySelector('.o-tabs-stuck')?.getBoundingClientRect().bottom ?? 0;
// The cards he has open of which any part is in sight below `from`, the one that fills the most of the screen first.
function openInSight(from) {
  const part = mark => { const { top, height } = mark.getBoundingClientRect(); return Math.min(top + height, window.innerHeight) - Math.max(top, from); };
  return [...document.querySelectorAll('.o-card-open')].map(mark => ({ mark, part: part(mark) })).filter(c => c.part > 0).sort((a, b) => b.part - a.part).map(c => c.mark);
}
// `groupOf`: for a change that sorts cards anew (useShortDoing.js), the group a mark stands in. Then a card he has open
// is held wherever it goes, and any other only while it stays in its group: else the page would run after it. What
// the pinned tabs hide is not held, be it an open card or its buttons.
export function keepPlace(change, groupOf = null) { // (a file's name comes in the same way: paperNames.js)
  const page = document.scrollingElement ?? document.documentElement;
  const under = groupOf === null ? 0 : tabsEnd();
  const held = [{ el: page, all: [...(groupOf === null ? [] : openInSight(under)), ...marksIn(document, MARKS, 0, window.innerHeight, under)] }];
  for (const [box, lists] of BOXES) {
    const el = document.querySelector(box);
    if (el === null) continue;
    const { top, bottom } = el.getBoundingClientRect();
    held.push({ el, all: marksIn(el, lists, top, bottom) });
  }
  const marks = held.filter(h => h.all.length > 0).map(({ el, all }) => ({ el, all: all.map(mark => ({ mark, top: placeOf({ el, mark }), group: groupOf?.(mark) })) }));
  // A browser that holds the place by itself would do it a second time.
  for (const { el } of marks) el.style.overflowAnchor = 'none';
  flushSync(change);
  for (const { el, all } of marks) {
    if (el === page && atEnd()) continue;
    const stays = all.find(({ mark, group }) => mark.isConnected && (groupOf === null || group === groupOf(mark) || mark.closest('.o-card-open') !== null));
    if (stays === undefined) continue;
    const { mark, top } = stays;
    const by = mark.getBoundingClientRect().top - top;
    if (Math.abs(by) >= 1) (el === page ? window : el).scrollBy({ top: by, behavior: 'auto' });
    places.set(el, { mark, meant: top, left: mark.getBoundingClientRect().top });
  }
  if (marks.length > 0) requestAnimationFrame(() => requestAnimationFrame(() => { for (const { el } of marks) el.style.overflowAnchor = ''; }));
}

export const names = createNames({
  around: keepPlace,
  ask: async short => {
    const res = await fetch(`/api/refs/short/${short}`, { cache: 'no-store' });
    if (!res.ok) throw Object.assign(new Error('refused'), { status: res.status });
    return res.json();
  }
});

// The board as the page has it, given to the names once this draw is done.
export function useNamesOf(board) {
  const { todos, loaded } = board;
  useEffect(() => {
    let on = true;
    queueMicrotask(() => { if (on) names.setBoard(loaded ? todos : null); });
    return () => { on = false; };
  }, [todos, loaded]);
}

// And which of its items ask him, by the answer desk (useAnswers.js): the names say so.
export function useMarksOf(board, desk) {
  const { todos } = board;
  const { can, answers, prints, away } = desk.state;
  const marks = useMemo(() => tried('name', () => askMarks(todos, { can, answers, prints, away }, Date.now()), new Map()), [todos, can, answers, prints, away]);
  useEffect(() => {
    let on = true;
    queueMicrotask(() => { if (on) names.setMarks(marks); });
    return () => { on = false; };
  }, [marks]);
}

// What one number stands for, or null. `all`: every number of its message. `among`: those it must not read the
// same as (id-names.js); one of them may stand on no page yet, so its words are watched, and it is not asked about.
export function useName(short, all, among = null) {
  const view = useSyncExternalStore(names.subscribe, () => names.get(short, among), () => null);
  useEffect(() => names.watch(short, all), [short, all]);
  useEffect(() => {
    const stops = (among ?? []).filter(other => other !== short).map(other => names.watch(other));
    return () => { for (const stop of stops) stop(); };
  }, [short, among]);
  return view;
}

// What the names in a text say now, as one string: a card's buttons wait a moment when it changes
// (PlainWords.jsx). Each name by itself, so it changes too when one makes another go back to its number.
export function useNamesSaid(text) {
  const found = useMemo(() => numbersIn(text), [text]);
  const read = () => found.map(({ short }) => { const view = names.get(short); return view === null ? short : spoken(view); }).join('\n');
  return useSyncExternalStore(names.subscribe, read, () => '');
}

// Where the buttons of an answer stand under a text (Waiting.jsx, QuestionRun.jsx): `hold()` is called when
// a name in it changed, before that is painted, so a tap on its way to one of them answers nothing. Not
// while `on` is false: a question whose words changed has its buttons off until he has read them again, and
// hold() would end that.
export function useNamesHold(text, hold, on) {
  const said = useNamesSaid(text);
  const was = useRef(said);
  useLayoutEffect(() => {
    if (was.current === said) return;
    was.current = said;
    if (on) hold();
  });
  return said;
}

// ---- the sheet ----

let open = null; // the view that was tapped
const watchers = new Set();
const put = next => { open = next; for (const fn of [...watchers]) fn(); };
export const openName = view => put(view);
export const closeName = () => put(null);
export const useOpenName = () => useSyncExternalStore(fn => { watchers.add(fn); return () => watchers.delete(fn); }, () => open, () => null);
