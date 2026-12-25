import { useEffect, useMemo, useSyncExternalStore } from 'react';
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

// What stays where it is: the line he reads in Chat and the Feed; on the Board what stands under an
// open card's words, its question with the answer's buttons (AskHere.jsx) or its own buttons, else the first card in sight. The first of a list that is there.
const MARKS = ['.o-chat-list > li, .o-chat-list .o-md > *, .o-feed-card, .o-feed-card .o-md > *', '.o-card-body > .o-here, .o-card-body > .o-here *', '.o-card-owner, .o-card-owner ~ *', '.o-card'];
const inSight = el => { const { top, height } = el.getBoundingClientRect(); return height > 0 && top >= 0 && top < window.innerHeight; };
export function keepPlace(change) { // (a file's name comes in the same way: paperNames.js)
  const page = document.scrollingElement ?? document.documentElement;
  let mark;
  for (const list of MARKS) mark ??= [...document.querySelectorAll(list)].find(inSight);
  if (mark === undefined) { flushSync(change); return; }
  const top = mark.getBoundingClientRect().top;
  // A browser that holds the place by itself would do it a second time.
  page.style.overflowAnchor = 'none';
  flushSync(change);
  if (!atEnd()) {
    const by = mark.getBoundingClientRect().top - top;
    if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: 'auto' });
  }
  requestAnimationFrame(() => requestAnimationFrame(() => { page.style.overflowAnchor = ''; }));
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

// What one number stands for, or null. `all`: every number of its message.
export function useName(short, all) {
  const view = useSyncExternalStore(names.subscribe, () => names.get(short), () => null);
  useEffect(() => names.watch(short, all), [short, all]);
  return view;
}

// What the names in a text say now, as one string: a card's buttons wait a moment when it changes
// (PlainWords.jsx).
export function useNamesSaid(text) {
  const found = useMemo(() => numbersIn(text), [text]);
  const read = () => found.map(({ short }) => { const view = names.get(short); return view === null ? short : spoken(view); }).join('\n');
  return useSyncExternalStore(names.subscribe, read, () => '');
}

// ---- the sheet ----

let open = null; // the view that was tapped
const watchers = new Set();
const put = next => { open = next; for (const fn of [...watchers]) fn(); };
export const openName = view => put(view);
export const closeName = () => put(null);
export const useOpenName = () => useSyncExternalStore(fn => { watchers.add(fn); return () => watchers.delete(fn); }, () => open, () => null);
