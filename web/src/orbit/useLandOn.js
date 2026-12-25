import { useEffect } from 'react';

// Chat's settings opened at one of their parts (`id`, its heading's): that heading comes to the top,
// and comes back there as the parts above it load, until he touches the sheet or LAND_MS pass. With
// no id, or one that is not on the sheet, it opens at its top as ever.
export const LAND_MS = 4000;
export function useLandOn(id) {
  useEffect(() => {
    const part = typeof id === 'string' ? document.getElementById(id) : null;
    const sheet = part?.closest('.o-chat-sheet') ?? null;
    if (sheet === null) return undefined;
    const land = () => part.scrollIntoView({ block: 'start' });
    const grown = new MutationObserver(land);
    const touches = ['pointerdown', 'wheel', 'keydown'];
    const end = () => { grown.disconnect(); clearTimeout(timer); for (const t of touches) sheet.removeEventListener(t, end); };
    const timer = setTimeout(end, LAND_MS);
    for (const t of touches) sheet.addEventListener(t, end, { passive: true });
    grown.observe(sheet, { childList: true, subtree: true });
    land();
    return end;
  }, [id]);
}
