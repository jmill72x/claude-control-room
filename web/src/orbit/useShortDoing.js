import { useEffect, useLayoutEffect, useState } from 'react';
import { localToday } from '../lib/due.js';
import { QUICK_MS } from '../lib/orbit/board-moved.js';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { arrive, createAway, readShown, step, toggled, writeShown } from '../lib/orbit/short-doing.js';
import { keepPlace } from './idNames.js';
import { useHeld } from './useLeaving.js';

// Which cards of Doing stand in sight and which are folded (lib/orbit/short-doing.js has the rules). It is
// settled as the Board comes up, and again when he comes back to a page that was away for ten minutes, or
// for which a new look began (useBoardMoved.js). In between a card only comes out, and the cards he sees
// keep their place on the screen as it does (keepPlace), but for one that goes to another group.
const storage = () => globalThis.localStorage;

// The group a card stands in on the page: the heading above it. null for one that is in no group: under the
// line, in a lane that is drawn whole, or in another lane.
export function groupAt(card) {
  const lane = card.closest('.o-doing');
  if (lane === null) return null;
  const above = [...lane.querySelectorAll('.o-doing-h, .o-doing-more')].filter(h => (h.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).at(-1);
  return above?.matches('.o-doing-h') ? above : null;
}

//   loaded  the board is there; `doing` every card in the lane; `whole` a filter is on, so nothing is folded
//   moved   the ids of what moved; `base` when the look they are counted from was
//   kept    the ids of the cards he has something open in
export function useShortDoing({ loaded, doing, whole, moved, base, kept }) {
  const [drawn, setDrawn] = useState(null);
  const [back, setBack] = useState(null); // he came back: { away }, until that is dealt with
  const today = localToday();
  const see = { moved, kept, today }, shown = () => readShown(storage, today);
  // Before the lane is first drawn, so that nothing is seen to go.
  if (loaded && drawn === null) setDrawn(arrive(doing, see, { base, shown }));

  useEffect(() => {
    const away = createAway(QUICK_MS);
    const seen = () => { if (document.visibilityState === 'visible') setBack(away.gone()); else away.hide(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);

  const next = drawn === null ? null : step(drawn, { doing, see, whole, base, back, shown });
  useLayoutEffect(() => {
    if (drawn === null || (back === null && next === drawn)) return undefined;
    let live = true;
    queueMicrotask(() => { if (live) keepPlace(() => { setBack(null); setDrawn(next); }, groupAt); });
    return () => { live = false; };
  });

  const plan = whole ? null : drawn?.plan ?? null;
  const open = drawn?.open === true;
  const toggle = () => { writeShown(storage, today, !open); setDrawn(toggled(drawn, { doing, see })); };
  // Cards came, went or changed places a moment ago: nothing on the Board takes a tap (board-moved.css).
  const shifted = useHeld(JSON.stringify([plan === null ? null : [...plan], open]), SETTLE_MS, { first: false });
  return { plan, open, toggle, shifted };
}
