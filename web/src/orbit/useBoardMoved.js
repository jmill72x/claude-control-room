import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { run } from './deviceCheck.js';
import { keepPlace } from './idNames.js';
import { HERE_EVENTS } from './useSince.js';
import { MOVED_KEY, MOVED_ON, QUICK_MS, comeTo, comparable, has, handAt, leaveWith, lookOf, markNow, markText, movedIds, movedView, ownOf, ownSaved, ownStart, parseMark, withOwn, withoutOwn } from '../lib/orbit/board-moved.js';

// What moved on the Board since he last looked (lib/orbit/board-moved.js has the rules): this device's
// mark, when a look begins and ends, and the view the line and the cards are drawn from.
//
// - A look counts by his hand on the page: a finger, the wheel or a key while the Board is up. A page
//   left open, or one that loaded itself anew at night, has not been looked at.
// - News counts as seen only once the line that says it was on his screen. The line stands at the top, and
//   he may be far down as it comes: until then his look is the Board from before that news.
// - The mark is written as he leaves (another tab, the page put away), and read each time, since another
//   tab may have moved it. Where storage takes nothing, it lasts as long as the page.
// - What is drawn follows what is so by a step: keepPlace holds the cards where they stand while the line
//   comes, goes or grows (idNames.js), as for a name.

const LOOK_MS = 30e3; // how often a Board nobody touches is looked at for the end of that look
const TOUCH_MS = 1000; // a finger that moves is one touch a second

let unsaved = null; // the mark storage would not take
function readMark() {
  if (unsaved !== null) return unsaved;
  try { return parseMark(window.localStorage.getItem(MOVED_KEY), Date.now()); } catch { return null; }
}
function writeMark(mark) {
  try { window.localStorage.setItem(MOVED_KEY, markText(mark)); unsaved = null; } catch { unsaved = mark; }
  return mark;
}
const isUp = () => document.visibilityState === 'visible';
// Whether all of the line is on the screen, with nothing over it (the pinned tabs, a sheet, Settings).
function inSight(el) {
  if (el === null || !isUp()) return false;
  const { left, top, bottom } = el.getBoundingClientRect();
  return [top + 3, bottom - 3].every(y => el.contains(document.elementFromPoint(left + 3, y)));
}
// "Check this iPhone" goes through the screens by itself: that is no look.
const checking = () => !['idle', 'done'].includes(run.get().phase);

export function useBoardMoved({ board, desk }) {
  const { todos, loaded, readAt } = board;
  const [on] = useState(() => MOVED_ON && !checking());
  const [mark, setMark] = useState(() => (on ? comeTo(readMark(), Date.now()) : null));
  const hand = useRef(null); // { at, todos, readAt, shape }: the Board as he last had his hand on it, and what the line had to say then
  const touched = useRef(null); // the last of those whose news he has had on his screen
  const met = useRef(null); // the shape of the line that was there last
  const since = useRef([]); // { before, after, under }: what he changed here after that; `under`: the hand it came with
  const line = useRef(null);
  const list = useRef(null);

  // The Board under his hand is one he has seen when it had no news, or its line was on the screen.
  const look = useCallback(() => {
    if (list.current.shape !== null && list.current.shape === list.current.drawn && inSight(line.current)) met.current = list.current.shape;
    const h = hand.current;
    if (h === null || h === touched.current || (h.shape !== null && h.shape !== met.current)) return;
    touched.current = h;
    since.current = since.current.filter(c => c.under === h); // the others are in that list
  }, []);

  // He came: what was the last look is what the line counts from now, unless it was only just.
  const come = useCallback(() => {
    const was = readMark();
    const next = comeTo(was, Date.now());
    if (next !== null && next !== was) writeMark(next);
    if (next !== null) setMark(next);
  }, []);
  // He goes, or has not touched it for a while: the Board as he had it is his last look.
  const leave = useCallback(() => {
    look();
    const was = readMark(), had = touched.current, now = Date.now();
    if (was === null || hand.current === null) return;
    // (With none that he has seen, his last look is the one from before, and what he changed since is his in that too.)
    const mine = l => since.current.reduce((b, { before, after }) => withOwn(b, before, after), l);
    const next = had !== null ? leaveWith(was, mine(lookOf(had.todos, had.at, had.readAt)), now) : since.current.length > 0 ? { ...was, last: mine(was.last) } : was;
    const last = handAt(next, hand.current.at, now);
    if (last !== was) writeMark(last);
  }, [look]);

  // A device's first look sets a mark, and says nothing.
  const first = on && mark === null && loaded && readAt !== null;
  useEffect(() => { if (first) setMark(writeMark(markNow(lookOf(list.current.todos, Date.now(), list.current.readAt)))); }, [first]);

  useEffect(() => {
    if (!on) return undefined;
    if (isUp()) come();
    const touch = () => {
      const { todos: now, readAt: read, loaded: here, shape: says } = list.current;
      const h = hand.current;
      if (!here || read === null || !isUp() || (h !== null && h.todos === now && h.shape === says && Math.abs(Date.now() - h.at) < TOUCH_MS)) return;
      hand.current = { at: Date.now(), todos: now, readAt: read, shape: says };
      look();
    };
    const onShow = () => { if (isUp()) come(); else leave(); };
    const onStorage = e => { if (e.key === MOVED_KEY || e.key === null) { const next = readMark(); if (next !== null) setMark(next); } };
    const idle = setInterval(() => { if (isUp() && hand.current !== null && Math.abs(Date.now() - hand.current.at) >= QUICK_MS) { leave(); hand.current = null; touched.current = null; come(); } }, LOOK_MS);
    for (const e of HERE_EVENTS) window.addEventListener(e, touch, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('pagehide', leave);
    window.addEventListener('storage', onStorage);
    return () => {
      leave();
      clearInterval(idle);
      for (const e of HERE_EVENTS) window.removeEventListener(e, touch, { capture: true });
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('storage', onStorage);
    };
  }, [on, come, leave, look]);

  // ---- his own changes ----

  const brought = useRef(new Set()); // ids he brought back from the archive here, until the base has them
  const rebase = useCallback(change => {
    const was = readMark();
    if (was === null) return;
    setMark(writeMark({ ...was, base: change(was.base) }));
  }, []);
  const saving = useRef(new Map()); // id -> his changes to it whose saves have not ended (board-moved.js, ownStart)
  // An item as he changes it here (`before` null: he adds it). Gives what is to be called with whether
  // it was saved: one that was not is taken back.
  const own = useCallback((before, after) => {
    const was = on ? readMark() : null;
    if (was === null) return () => {};
    const id = String(after.id), change = { before, after, under: hand.current };
    const others = saving.current.get(id);
    const mine = others !== undefined && ownOf(others, was.base) ? others : ownStart(was.base, after);
    saving.current.set(id, { ...mine, changes: [...mine.changes, change] });
    rebase(base => withOwn(base, before, after));
    since.current.push(change);
    return saved => {
      if (!saved) since.current = since.current.filter(c => c !== change);
      const now = saving.current.get(id);
      if (now === undefined || !now.changes.includes(change)) return;
      const rest = { ...(saved ? ownSaved(now, was.base, change) : now), changes: now.changes.filter(c => c !== change) };
      if (rest.changes.length === 0) saving.current.delete(id); else saving.current.set(id, rest);
      if (!saved) rebase(base => (ownOf(rest, base) ? withoutOwn(base, rest, after) : base));
    };
  }, [on, rebase]);
  // One he brings back from the archive: the page has it only once the server has answered. The way
  // back is for one that did not come.
  const bring = useCallback(id => {
    brought.current.add(String(id));
    return () => { brought.current.delete(String(id)); };
  }, []);
  useEffect(() => {
    if (mark === null || brought.current.size === 0) return;
    const mine = todos.filter(t => brought.current.has(String(t.id)));
    if (mine.length === 0) return;
    brought.current.clear();
    for (const t of mine) since.current.push({ before: null, after: t, under: hand.current });
    if (mine.some(t => !has(mark.base, t))) rebase(base => mine.reduce((b, t) => withOwn(b, null, t), base));
  }, [todos, mark, rebase]);

  const seen = useCallback(() => {
    const { todos: now, readAt: read } = list.current;
    hand.current = null;
    touched.current = null;
    since.current = [];
    // (A change that is not saved yet may still fail: then what he had is the item without it.)
    const at = Date.now(), without = lookOf(now.map(t => saving.current.get(String(t.id))?.changes[0].before ?? t), at, read);
    for (const [id, o] of saving.current) saving.current.set(id, { ...ownStart(without, o.changes[0].after), changes: o.changes });
    setMark(writeMark(markNow(lookOf(now, at, read))));
  }, []);

  // ---- what is drawn ----

  const { can, answers, prints, away } = desk;
  const next = useMemo(() => {
    const now = Date.now();
    return loaded && comparable(mark, readAt, now) ? movedView(mark.base, todos, { can, answers, prints, away }, now, brought.current) : null;
  }, [loaded, readAt, mark, todos, can, answers, prints, away]);
  const [drawn, setDrawn] = useState({ loaded, view: next });
  // With the lanes, the line is there from the start: nothing stands yet that it could move.
  if (!drawn.loaded && loaded) setDrawn({ loaded, view: next });
  const shape = next?.shape ?? null;
  useLayoutEffect(() => {
    if (!drawn.loaded || (drawn.view?.shape ?? null) === shape) return undefined;
    let live = true;
    queueMicrotask(() => { if (live) keepPlace(() => setDrawn({ loaded: true, view: next })); });
    return () => { live = false; };
  });
  list.current = { todos, readAt, loaded, shape, drawn: drawn.view?.shape ?? null };
  // A flick runs on without his hand: the line that comes into sight with it is seen as well.
  const there = drawn.view !== null;
  useEffect(() => {
    if (!on || !there || line.current === null) return undefined;
    // The screen begins below the pinned tabs: their height as drawn, which changes as they are pinned or the phone is turned.
    const tabs = document.querySelector('.o-tabs');
    let watch = null;
    const start = () => {
      watch?.disconnect();
      const bar = tabs.classList.contains('o-tabs-stuck') ? Math.ceil(tabs.offsetHeight) : 0;
      watch = new IntersectionObserver(look, { threshold: [0.5, 0.75, 0.9, 1], rootMargin: `${-bar}px 0px 0px 0px` });
      watch.observe(line.current);
    };
    const size = new ResizeObserver(start); // (it calls once at the start, too)
    size.observe(tabs, { box: 'border-box' });
    return () => { size.disconnect(); watch?.disconnect(); };
  }, [on, there, look]);

  // The cards shown alone: the ones that moved, and any that did while he looks at them. One he has dealt
  // with keeps its place there until he is done with the list.
  const [only, setOnly] = useState(null);
  const ids = drawn.view === null ? [] : [...drawn.view.items.keys()];
  if (only !== null && ids.some(id => !only.has(id))) setOnly(new Set([...only, ...ids]));

  // `more`: cards he has something open in, which stay in sight.
  // `ids`: what moved, as it is now, and `base`, when the look that counts from was: for the Doing lane (useShortDoing.js).
  const news = useMemo(() => movedIds(next), [next]);
  return { view: drawn.view, ids: news, base: mark?.base.at ?? null, line, seen, own, bring, only, show: (more = []) => setOnly(new Set([...ids, ...more])), showAll: () => setOnly(null) };
}
