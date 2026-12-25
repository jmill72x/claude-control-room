import { STILL_SHOWN } from '../lib/orbit/board-moved.js';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { useHeld } from './useLeaving.js';
import { usePlace } from './usePlace.js';
import { tally } from './used.js';
import { proven } from './proven.js';
import './board-moved.css';

// What moved on the Board since he last looked, as one line above it (useBoardMoved.js): Show them, for
// those cards alone, and Seen. Checked in a real page (docs/next/2026-12-25-what-moved-on-the-board.md).
//
// The line comes and goes above cards he may be about to tap. They keep their place on the screen while
// it does (keepPlace); where the page can't scroll that far they do move, so for a moment after any change
// of the line nothing on the Board takes a tap (board-moved.css). An open card's question has a guard of
// its own beside that (AskHere.jsx), and the line's own two buttons have the same one.
//
// `line`: a ref for the line itself, which counts as seen once it was on the screen.
export function BoardMoved({ view, showing, line, onShow, onAll, onSeen }) {
  const shape = `${view?.shape ?? ''} ${showing}`;
  const shifted = useHeld(shape, SETTLE_MS, { first: false });
  const place = usePlace(SETTLE_MS);
  const off = useHeld(shape, SETTLE_MS) || place.held;
  // A press during the wait does nothing, also one that began before it.
  const tap = act => e => { if (!off && place.free()) act(e); };
  const some = view !== null && view.items.size > 0;
  return (
    <>
      {shifted && <span className="o-moved-fresh" hidden />}
      {(view !== null || showing) && (
        <section className="o-moved" aria-label="What moved on the Board">
          <p className="o-moved-line" role="status" ref={line}>{view?.line ?? STILL_SHOWN}</p>
          <div className="o-moved-btns" ref={place.row}>
            {showing
              ? <button type="button" className="o-btn o-btn-solid" onClick={tap(onAll)}>Show every card</button>
              : some && <button type="button" className="o-btn o-btn-solid" onClick={tap(e => { if (e.nativeEvent.isTrusted) tally.tapped('moved'); proven('moved'); onShow(); })}>Show them</button>}
            <button type="button" className="o-btn o-btn-quiet" onClick={tap(onSeen)}>Seen</button>
          </div>
        </section>
      )}
    </>
  );
}

// What changed, on a card he is shown for it.
export const MovedTags = ({ moved }) => moved.tags.map(tag => <span key={tag} className="o-mono o-moved-tag">{tag}</span>);
