import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { localToday } from '../lib/due.js';
import { QUICK_MS } from '../lib/orbit/board-moved.js';
import { createAway } from '../lib/orbit/short-doing.js';
import { alike, arrive, ARRIVE_MS, modeOf, readShown, SHORT_ON, shortView, step, writeShown } from '../lib/orbit/short-needs.js';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { keepPlace } from './idNames.js';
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
// The change, and what he looks at stays where it is: nothing to do while the panel's top is in sight, and
// with all of the panel above the screen it is what comes after it that stays.
function hold(panel, change) {
  const at = panel?.getBoundingClientRect();
  if (!at || at.top >= 0) { change(); return; }
  // The approval card stands over the list, so by itself it stays where it is; a scroll that holds a card
  // of the list would move its Allow and Deny.
  const ok = panel.querySelector('.o-wait-ok')?.getBoundingClientRect();
  if (ok && ok.bottom > 0 && ok.top < window.innerHeight) { change(); return; }
  if (at.bottom > 0) { keepPlace(change, slotAt); return; }
  const page = document.scrollingElement ?? document.documentElement;
  page.style.overflowAnchor = 'none'; // a browser that holds the place by itself would do it a second time
  flushSync(change);
  const by = panel.getBoundingClientRect().bottom - at.bottom;
  if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: 'auto' });
  requestAnimationFrame(() => requestAnimationFrame(() => { page.style.overflowAnchor = ''; }));
}

//   state   Needs you's; `panel` its section
//   full    the panel as it was before this (waitingView's); `list` every card of its list, `every` all there are
//   must, answered  short-needs.js, choose
export function useShortNeeds({ loaded, state, full, list, every, must, answered, panel }) {
  const [drawn, setDrawn] = useState(null);
  const [back, setBack] = useState(false);
  const [moves, setMoves] = useState(0);
  const fresh = useRef(true); // he has just come, and has touched nothing yet
  const pressed = useRef(false); // his finger is on a card of the list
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
    const touch = e => { fresh.current = false; if (e.type === 'pointerdown') pressed.current = onCard(e.target); };
    const lift = () => { pressed.current = false; };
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
    const next = back || fresh.current ? arrive(mode, see, shown) : step(drawn, { ...see, pressed: pressed.current });
    const moved = !alike(next, drawn);
    if (!moved && !back) return undefined;
    let live = true;
    queueMicrotask(() => { if (live) hold(panel.current, () => { setBack(false); if (moved) { setDrawn(next); setMoves(n => n + 1); } }); });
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
  // take no tap (short-needs.css, data-list-still). What stands over it has not moved, the approval card with it.
  const shifted = useHeld(moves, SETTLE_MS, { first: false });
  return { view: shortView(drawn, full, list, every), show, shifted };
}
