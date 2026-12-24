import { useCallback, useRef, useState } from 'react';
import { watchPlace } from '../lib/orbit/place.js';

// A card's buttons take no tap for `ms` after they moved on the screen by anything but his own
// scroll, after what lay over them went, or after the page came back into view (lib/orbit/place.js). `row` goes on the element
// around the buttons as its ref, `held` draws them off, and free() is asked at the tap itself: a
// move is known there even if `held` has not been drawn yet.
export function usePlace(ms) {
  const [held, setHeld] = useState(false);
  const watch = useRef(null);
  const row = useCallback(el => {
    if (el === null) return undefined;
    const w = watchPlace(el, { ms, onHeld: setHeld });
    watch.current = w;
    return () => { w.stop(); watch.current = null; setHeld(false); };
  }, [ms]);
  const free = useCallback(() => watch.current?.free() === true, []);
  return { row, held, free };
}
