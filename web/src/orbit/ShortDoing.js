import { createElement as el } from 'react';
import { headOf, lineWords, shortView } from '../lib/orbit/short-doing.js';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { usePlace } from './usePlace.js';

// The cards of the Doing lane (lib/orbit/short-doing.js; docs/readme/a-shorter-doing.md): in groups with the
// rest under one line, or all of them when nothing is folded. No JSX and no stylesheet in here (Board.jsx
// brings that), so web/test/orbit-short-doing.test.js draws it with React alone.
//   short  useShortDoing's; `card` draws one; `news` whether anything is still new to him
// One flat list, whatever is folded: a card that changes its place in it is moved and not drawn anew, so the
// focus, the notes he unfolded and a time he is picking stay, and keepPlace can follow it (idNames.js).
export function ShortDoing({ short, doing, card, news }) {
  const { plan, open } = short;
  if (plan === null) return doing.map(card);
  const { groups, rest } = shortView(plan, doing);
  return [
    ...groups.flatMap(g => [el('h4', { key: `head-${g.key}`, className: 'o-doing-h' }, headOf(g.key, news)), ...g.items.map(card)]),
    rest.length > 0 && el(Line, { key: 'line', short, words: lineWords({ rest: rest.length, out: doing.length - rest.length }, open) }),
    ...(open ? rest.map(card) : [])
  ];
}

const CHEVRON = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' };
// A card that comes out above the line moves it, so it takes no tap for a moment in a new place; nor does it
// just after a tap, so the second of a double tap does not fold again what the first has shown.
function Line({ short, words }) {
  const place = usePlace(SETTLE_MS);
  const { open, toggle, shifted } = short;
  return el('button', {
    type: 'button', ref: place.row, className: 'o-fold-toggle o-doing-more', 'aria-expanded': open, 'aria-disabled': shifted || place.held || undefined,
    onClick: () => { if (!shifted && place.free()) toggle(); }
  }, el('svg', { ...CHEVRON, className: open ? 'o-turned' : undefined }, el('path', { d: 'm6 9 6 6 6-6' })), el('span', null, words));
}
