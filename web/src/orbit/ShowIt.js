import { createElement as el } from 'react';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { useHeld } from './useLeaving.js';

// "Show it", in the line about an approval card at the bottom of Answer one at a time and Jarvis's picks
// (QuestionRun.jsx, Picks.jsx). The line comes in over the end of what he reads, so a tap meant for an answer
// there would close the dialog: the button takes none for a second from its very first draw. The line is drawn
// under another key when its card has gone, so one that comes again waits again; while it stands there, more
// cards or another question change nothing. It counts from the line, not from the card on the page, which may
// come later or, when it can be answered only at the mini, not at all.
// No JSX in here, so web/test/orbit-short-needs.test.js draws it with React alone.
export function ShowIt({ onShow }) {
  const held = useHeld('line', SETTLE_MS);
  return el('button', { type: 'button', className: 'o-btn o-btn-accent', disabled: held, onClick: onShow }, 'Show it');
}
