import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { localToday } from '../lib/due.js';
import { QUICK_MS } from '../lib/orbit/board-moved.js';
import { createAway } from '../lib/orbit/short-doing.js';
import { alike, arrive, ARRIVE_MS, cameOver, modeOf, readShown, SHORT_ON, shortView, step, writeShown } from '../lib/orbit/short-needs.js';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { keepPlace, tabsEnd } from './idNames.js';
import { useHeld } from './useLeaving.js';

// Which cards Needs you opens on (lib/orbit/short-needs.js has the rules). It is settled as the panel comes
// up, and again when he comes back to a page that was away for ten minutes. In between a card only comes in.
const storage = () => globalThis.localStorage;
const TOUCHES = ['pointerdown', 'wheel', 'keydown'], LIFTS = ['pointerup', 'pointercancel'];

export const onCard = target => target?.closest?.('.o-wait .o-wcards:not(.o-wcards-else) .o-wcard') != null;
// Where a card stands on the page: its number in its list. A card he has open is held wherever it goes.
export function slotAt(mark) {
  const card = mark.closest('.o-wait .o-wcard');
  if (card === null) return null;
  return card.matches('.o-wcard-open') ? 'open' : [...card.parentElement.children].indexOf(card);
}
// The cards that stand over the list: a scroll that holds a card of the list would move their buttons (Allow
// and Deny, a repair's, an update's), so while one of them is in sight it is that one which stays.
const OVER = '.o-wait-ok, .o-refused, .o-release, .o-wcards-else';
const LIST = '.o-wcards:not(.o-wcards-else, .o-wcards-top)', TOP = '.o-wcards-top';
const topOf = el => el.getBoundingClientRect().top;
const inView = el => { const { top, bottom } = el.getBoundingClientRect(); return bottom > Math.max(top, 0) && top < window.innerHeight; };
const isOver = (panel, finger) => finger !== null && Boolean(panel.querySelector(`${TOP}, ${LIST}`)?.compareDocumentPosition(finger) & Node.DOCUMENT_POSITION_PRECEDING);
// The change, and then a scroll by what `by` says, before it is painted.
function settle(change, by) {
  const page = document.scrollingElement ?? document.documentElement;
  page.style.overflowAnchor = 'none'; // a browser that holds the place by itself would do it a second time
  flushSync(change);
  const top = by();
  if (Math.abs(top) >= 1) window.scrollBy({ top, behavior: 'auto' });
  requestAnimationFrame(() => requestAnimationFrame(() => { page.style.overflowAnchor = ''; }));
}
// The change, and what he looks at stays where it is. With all of the panel above the screen that is what comes
// after it. With its top in sight there is nothing to do, but when so many (`came`) came in over the others.
//   finger  what his finger is on, or null: the page never scrolls away what stands over the list from under it
// Returns whether what stands over the list, and is in sight, has moved.
export function hold(panel, change, { came = 0, finger = null } = {}) {
  const at = panel?.getBoundingClientRect();
  if (!at) { change(); return false; }
  if (at.bottom <= 0) { settle(change, () => panel.getBoundingClientRect().bottom - at.bottom); return false; }
  const top = at.top >= 0, over = [...panel.querySelectorAll(OVER)].filter(inView).map(el => ({ el, was: topOf(el) }));
  if (over.length > 0 || (top && came === 0) || isOver(panel, finger)) {
    const by = ({ el, was }) => (el.isConnected ? topOf(el) - was : 0);
    settle(change, () => (top || over.length === 0 ? 0 : by(over[0])));
    return over.some(o => Math.abs(by(o)) >= 1);
  }
  const y = window.scrollY;
  if (came === 0) keepPlace(change, slotAt);
  else {
    const list = panel.querySelector(LIST), was = topOf(list), seen = was < window.innerHeight;
    settle(change, () => {
      const by = topOf(list) - was, tabs = tabsEnd();
      // An approval that came in is seen at once: no scroll that would take one, or a part of it, out of sight.
      const hides = card => { const { top: from, bottom } = card.getBoundingClientRect(); return from - by < tabs && bottom > tabs; };
      return seen && ![...(panel.querySelector(TOP)?.children ?? [])].slice(0, came).some(hides) ? by : 0;
    });
  }
  return window.scrollY !== y;
}

// True for SETTLE_MS from the very draw in which other cards stand under "Urgent elsewhere" than before: one that
// comes or goes there moves the whole list. Not when he picked another place himself, nor as the page comes up.
//   filter  the place that is drawn; `keys` the cards that stand there, in their order, null before there is a list
export const elseMoved = (was, now) => was.filter === now.filter && was.keys !== null && now.keys !== null && was.keys !== now.keys;
export function useElseRest(filter, keys) {
  const [was, setWas] = useState({ filter, keys, n: 0 });
  const n = was.n + (elseMoved(was, { filter, keys }) ? 1 : 0);
  if (was.filter !== filter || was.keys !== keys) setWas({ filter, keys, n });
  return useHeld(n, SETTLE_MS, { first: false });
}

// True for as long from the draw in which the page itself changed the start's place to the whole list, as the last
// card of that place went (settleStart, places.js): the cards of the list are others then, and stand elsewhere.
//   turns  how often it has; Waiting.jsx counts them, since only it knows that the change was not his own pick
export const toWhole = (was, next) => was.filter !== null && next.filter === null;
export const useTurnRest = turns => useHeld(turns, SETTLE_MS, { first: false });

//   state   Needs you's; `panel` its section
//   full    the panel as it was before this (waitingView's); `list` every card of its list, `every` all there are
//   must, answered  short-needs.js, choose
export function useShortNeeds({ loaded, state, full, list, every, must, answered, panel }) {
  const [drawn, setDrawn] = useState(null);
  const [back, setBack] = useState(false);
  // How often the list has moved, and what stands over it. Counted apart, so that each rests its whole time after its
  // own last move: a second change that moves only the list ends nothing over it.
  const [moves, setMoves] = useState(0), [overs, setOvers] = useState(0);
  const fresh = useRef(true); // he has just come, and has touched nothing yet
  const finger = useRef(null); // what his finger is on
  const came = useRef(null);
  const today = localToday();
  const mode = SHORT_ON && loaded ? modeOf(state) : null;
  const see = { list, above: full.elsewhere.length, must, answered, full }, shown = () => readShown(storage, today);
  // Before it is first drawn, so that no card is seen to go.
  if (mode !== (drawn?.mode ?? null)) setDrawn(mode === null ? null : arrive(mode, see, shown));

  useEffect(() => {
    const away = createAway(QUICK_MS);
    const begin = () => { clearTimeout(came.current); fresh.current = true; came.current = setTimeout(() => { fresh.current = false; }, ARRIVE_MS); };
    const seen = () => { if (document.visibilityState !== 'visible') away.hide(); else if (away.gone()?.away) { begin(); setBack(true); } };
    const touch = e => { fresh.current = false; if (e.type === 'pointerdown') finger.current = e.target; };
    const lift = () => { finger.current = null; };
    begin();
    document.addEventListener('visibilitychange', seen);
    for (const t of TOUCHES) window.addEventListener(t, touch, { capture: true, passive: true });
    for (const t of LIFTS) window.addEventListener(t, lift, { capture: true, passive: true });
    return () => {
      clearTimeout(came.current);
      document.removeEventListener('visibilitychange', seen);
      for (const t of TOUCHES) window.removeEventListener(t, touch, { capture: true });
      for (const t of LIFTS) window.removeEventListener(t, lift, { capture: true });
    };
  }, []);

  useLayoutEffect(() => {
    if (drawn === null || drawn.mode !== mode) return undefined;
    const anew = back || fresh.current;
    const next = anew ? arrive(mode, see, shown) : step(drawn, { ...see, pressed: onCard(finger.current) });
    const moved = !alike(next, drawn);
    if (!moved && !back) return undefined;
    let live = true;
    const change = () => { setBack(false); if (moved) { setDrawn(next); setMoves(n => n + 1); } };
    queueMicrotask(() => { if (live && hold(panel.current, change, { came: anew ? 0 : cameOver(drawn, next), finger: finger.current })) flushSync(() => setOvers(n => n + 1)); });
    return () => { live = false; };
  });

  // Show more: the focus goes to the first card that it brings, where the line was.
  const had = useRef(null);
  const show = () => {
    fresh.current = false;
    had.current = [...panel.current.querySelectorAll('.o-wcard-head')].map(e => e.id);
    writeShown(storage, today);
    setDrawn({ ...drawn, open: true });
    setMoves(n => n + 1);
  };
  useEffect(() => {
    if (had.current === null) return;
    const first = [...panel.current.querySelectorAll('.o-wcard-head')].find(e => !had.current.includes(e.id));
    had.current = null;
    first?.focus({ preventScroll: true });
  });
  // Cards came in or changed places a moment ago: the list and what is under it
  // take no tap (short-needs.css, data-list-still). What stands over it has not moved, the approval card with it;
  // when it has (hold), that takes none either, nor what stands over the panel; the approval card is left out
  // (data-over-still).
  const shifted = useHeld(moves, SETTLE_MS, { first: false }), over = useHeld(overs, SETTLE_MS, { first: false });
  return { view: shortView(drawn, full, list, every), show, shifted, over };
}
