import { createElement as el } from 'react';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { usePlace } from './usePlace.js';

// The line under the three cards that Needs you opens on (lib/orbit/short-needs.js; its look is in
// short-needs.css, which Waiting.jsx brings). No JSX in here, so web/test/orbit-short-needs.test.js draws it with
// React alone. What comes in above the line moves it, so it takes no tap for a moment in a new place.
//   words  places.js, restLine; `short` useShortNeeds's
const CHEVRON = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' };
export function RestLine({ words, short }) {
  const place = usePlace(SETTLE_MS);
  const { show, shifted } = short;
  return el('button', {
    type: 'button', ref: place.row, className: 'o-fold-toggle o-needs-more', 'aria-expanded': false, 'aria-disabled': shifted || place.held || undefined,
    onClick: () => { if (!shifted && place.free()) show(); }
  }, el('svg', CHEVRON, el('path', { d: 'm6 9 6 6 6-6' })), el('span', null, words));
}
