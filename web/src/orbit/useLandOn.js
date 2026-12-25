import { useEffect } from 'react';
import { holdTaps } from '../lib/orbit/after-close.js';

// Chat's settings opened at one of their parts: its heading comes to the top, and comes back there as the
// parts above it load, until he touches the sheet or LAND_MS pass. `place` is the heading's id, or a place
// of "Take me there" (lib/orbit/go-there.js): { part, near }, whose element is ringed for LIT_MS as well.
// One that is not drawn yet is waited for, WAIT_MS at the most, with the settings at `near` meanwhile; as it
// comes the sheet moves under his finger, so no tap does anything for a moment (after-close.js). With
// no place, or one that is not on the sheet, they open at their top as ever.
export const LAND_MS = 4000;
export const LIT_MS = 4000;
export const WAIT_MS = 10_000;
export function useLandOn(place) {
  useEffect(() => {
    const go = place !== null && typeof place === 'object' ? place : null;
    const id = go !== null ? go.part : typeof place === 'string' ? place : null;
    const find = () => (id === null ? null : document.getElementById(id));
    const near = go === null || go.near === null ? null : document.getElementById(go.near);
    const sheet = (find() ?? near)?.closest('.o-chat-sheet') ?? null;
    if (sheet === null) return undefined;
    let lit = null, off = null, timer = null, late = false;
    const dark = () => { clearTimeout(off); lit?.classList.remove('o-lit'); };
    const land = () => {
      const part = find();
      if (part !== null && lit === null) {
        lit = part;
        if (late) holdTaps();
        clearTimeout(timer);
        timer = setTimeout(end, LAND_MS);
        if (go !== null) { part.classList.add('o-lit'); off = setTimeout(dark, LIT_MS); }
      }
      (part ?? near)?.scrollIntoView({ block: 'start' });
    };
    const grown = new MutationObserver(land);
    // (A swipe too: while the taps are held, no press is heard here.)
    const touches = ['pointerdown', 'touchmove', 'wheel', 'keydown'];
    const end = () => { grown.disconnect(); clearTimeout(timer); for (const t of touches) sheet.removeEventListener(t, end); };
    timer = setTimeout(end, WAIT_MS);
    for (const t of touches) sheet.addEventListener(t, end, { passive: true });
    grown.observe(sheet, { childList: true, subtree: true });
    land();
    late = true;
    return () => { end(); dark(); };
  }, [place]);
}
