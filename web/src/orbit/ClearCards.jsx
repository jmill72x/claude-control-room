// Over the cards in Chat, while several that refused themselves still stand there: one tap takes them all
// away, as each one's own Dismiss would (docs/readme/ask-me-again-in-chat.md). It answers no card, and
// the line about them stays till it is answered.
import { Net } from './Net.jsx';
import { usePlace } from './usePlace.js';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { CLEAR_FROM, clearWords } from '../lib/orbit/refused.js';

// `cards`: the ones that may go (canClear), as they are drawn; `hold`: a card came, ended or went just now.
export const ClearCards = props => (props.cards.length < CLEAR_FROM ? null : <Net kind="words" reset={props.cards.length} fallback={null}><Row {...props} /></Net>);
function Row({ cards, hold, onClear, rest }) {
  const place = usePlace(SETTLE_MS);
  const words = clearWords(cards.length);
  const off = hold || place.held;
  const clear = () => {
    if (off || !place.free()) return;
    for (const p of cards) onClear(p.requestId);
    rest()?.focus({ preventScroll: true });
  };
  return (
    <div className="o-clearcards" ref={place.row}>
      <span>{words.say}</span>
      <button type="button" className="o-cbtn o-cbtn-small" aria-disabled={off || undefined} onClick={clear}>{words.button}</button>
    </div>
  );
}
