// Ask me again and Leave it, at the end of the Chat (docs/readme/ask-me-again-in-chat.md):
// the line of Needs you (RefusedCards.jsx), with the same words, the same two buttons and the same request.
// It stands in the thread, before the block with the open cards and the message box, which stays where it
// is: no button of a card moves when the line comes or goes.
import { useRef, useState } from 'react';
import { RefusedCards } from './RefusedCards.jsx';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { NO_LINE, refusedInChat, refusedKey } from '../lib/orbit/refused.js';
import { useScrolled } from './chatChoices.js';
import { usePlace } from './usePlace.js';
import { tried } from './faults.js';
import { Net } from './Net.jsx';

// `up`: it is there, or what it says after a tap is. Then nothing else asks for his eye (chat-turn.js).
export function useRefusedHere(status) {
  const [said, setSaid] = useState(false);
  const { list, older } = tried('words', () => refusedInChat(status), NO_LINE);
  return { list, older, up: list.length > 0 || said, onSaid: setSaid };
}

// `onGrow` and `rest` as StoryRow's. Always there, so that a tap's answer is said also when the status
// without the line came first. One that can't be drawn is not there; the one in Needs you is.
export const RefusedHere = props => <Net kind="words" reset={`${props.line.list.map(refusedKey).join(' ')} ${props.line.older?.key}`} fallback={null}><Here {...props} /></Net>;
function Here({ line, now, onGrow, rest }) {
  const root = useRef(null);
  const tapped = useRef(false);
  const place = usePlace(SETTLE_MS);
  const scroll = useScrolled(SETTLE_MS);
  const free = () => {
    if (scroll.now() || !place.free()) return false;
    tapped.current = true;
    return true;
  };
  const onShape = said => {
    line.onSaid(said);
    const there = root.current?.firstElementChild ?? null;
    if (there !== null) onGrow();
    // The button he tapped is gone or off: the focus is not lost.
    if (tapped.current && document.activeElement === document.body) (there !== null ? root.current : rest())?.focus({ preventScroll: true });
    tapped.current = false;
  };
  return (
    <div ref={root} className="o-refused-here" tabIndex={-1}>
      <RefusedCards list={line.list} older={line.older} now={now} here={{ row: place.row, hold: place.held || scroll.on, free, onShape }} />
    </div>
  );
}
