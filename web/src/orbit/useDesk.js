import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cardDomId } from '../lib/orbit/page.js';
import { chipId, leftDesk } from '../lib/orbit/desks.js';

// What is open and picked on a desk. Kept for each while the page is, so Back from the board finds
// the card he left; once he is back on the Overview, nothing of it is open (leftDesk).
const FRESH = Object.freeze({ filter: null, open: null, all: false });
// Marks an entry of the browser's history the Overview was drawn at: coming to one from a desk is a
// way back, by the browser's own Back, and a new one is not (a tapped notification, a tab).
const SEEN = 'desks';

// The desk the address names (`at`, null for none), and the moves in and out of it: opening one puts
// its name at the top of the screen with the focus on it, or the card he opened the board from. The
// way back to the Overview, by the link or the browser's Back, finds the chip he tapped, and Show it
// the approval card; anything else that leads there starts at its top, and goes where it wants to.
// `clear` takes the Overview's own tile and lists away, so none of them hides that card.
export function useDesk({ at, home, go, showPlace, clear }) {
  const [states, setStates] = useState({});
  const was = useRef(null); // the desk before this one, or null
  const to = useRef(null); // where a tap on the desk leads: 'approval', 'chip' or null
  const state = states[at] ?? FRESH;
  const open = useRef(null);
  open.current = state.open;
  // Before the effects of what is drawn there: the question of the day may have a place of its own to go to.
  useLayoutEffect(() => { if (at === null && home && was.current !== null) window.scrollTo(0, 0); }, [at, home]);
  useEffect(() => {
    const from = was.current;
    was.current = at;
    if (at !== null) {
      to.current = null;
      const card = open.current === null ? null : document.getElementById(`${cardDomId(open.current)}-head`);
      if (card) showPlace(card, 'center');
      else { window.scrollTo(0, 0); showPlace(document.getElementById('o-desk'), 'nearest'); }
      return;
    }
    // Gone to another tab, the board say: he may come back to it as it is.
    if (from === null || !home) return;
    setStates(all => ({ ...all, [from]: leftDesk(all[from] ?? FRESH) }));
    const wanted = to.current ?? (window.history.state?.[SEEN] === true ? 'chip' : null);
    to.current = null;
    if (wanted === 'approval') showPlace(document.querySelector('.o-wait-ok') ?? document.getElementById('o-wait'), 'center');
    if (wanted === 'chip') showPlace(document.getElementById(chipId(from)), 'center');
  }, [at, home, showPlace]);
  // After the look at it above. On every draw, since a link's own address is replaced once it is read.
  useEffect(() => {
    if (home && at === null && window.history.state?.[SEEN] !== true) window.history.replaceState({ ...window.history.state, [SEEN]: true }, '');
  });
  return {
    at, state,
    setState: next => setStates(all => ({ ...all, [at]: next(all[at] ?? FRESH) })),
    onBack: () => { to.current = 'chip'; },
    toApprovals: () => { to.current = 'approval'; clear(); go({ tab: 'overview' }); }
  };
}
