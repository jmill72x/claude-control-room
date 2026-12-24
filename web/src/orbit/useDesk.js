import { useEffect, useRef, useState } from 'react';
import { cardDomId } from '../lib/orbit/page.js';
import { chipId } from '../lib/orbit/desks.js';

// What is open and picked on a desk. Kept for each while the page is, so Back from the board finds
// the card he left; once he is back on the Overview, no card of it is open.
const FRESH = Object.freeze({ filter: null, open: null, all: false });

// The desk the address names (`at`, null for none), and the moves in and out of it: opening one puts
// its name at the top of the screen with the focus on it, or the card he opened the board from, and
// the way back to the Overview finds the chip he tapped, or the approval card he asked for.
export function useDesk({ at, home, go, showPlace }) {
  const [states, setStates] = useState({});
  const was = useRef(null); // the desk before this one, or null
  const approval = useRef(false);
  const state = states[at] ?? FRESH;
  const open = useRef(null);
  open.current = state.open;
  useEffect(() => {
    const from = was.current;
    was.current = at;
    if (at !== null) {
      const card = open.current === null ? null : document.getElementById(`${cardDomId(open.current)}-head`);
      if (card) showPlace(card, 'center');
      else { window.scrollTo(0, 0); showPlace(document.getElementById('o-desk'), 'nearest'); }
      return;
    }
    // Gone to another tab, the board say: he may come back to it as it is.
    if (from === null || !home) return;
    setStates(all => ({ ...all, [from]: { ...(all[from] ?? FRESH), open: null, all: false } }));
    const wanted = approval.current;
    approval.current = false;
    showPlace(wanted ? document.querySelector('.o-wait-ok') ?? document.getElementById('o-wait') : document.getElementById(chipId(from)), 'center');
  }, [at, home, showPlace]);
  return {
    at, state,
    setState: next => setStates(all => ({ ...all, [at]: next(all[at] ?? FRESH) })),
    toApprovals: () => { approval.current = true; go({ tab: 'overview' }); }
  };
}
