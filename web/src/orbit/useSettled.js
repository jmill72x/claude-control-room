import { useCallback } from 'react';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { useHeld } from './useLeaving.js';
import { usePlace } from './usePlace.js';

// Buttons that take no tap for a moment, as an approval card's: from the first draw, from each change
// of `shape`, and after they moved on the screen (usePlace.js). `row` goes on the element around them
// as its ref, `held` draws them off, and free() is asked at the tap itself.
export function useSettled(shape) {
  const fresh = useHeld(shape, SETTLE_MS);
  const { row, held, free } = usePlace(SETTLE_MS);
  return { row, held: fresh || held, free: useCallback(() => !fresh && free(), [fresh, free]) };
}
