// "Answer here" (single-pane build 52): the choices of Jarvis's newest message as buttons under it,
// and for ten seconds after a tap "Sending (b)… Undo" where they stood. The rules and the words are
// lib/orbit/chat-choices.js's; the choice's own words are drawn as text and never sent.
import { useEffect, useRef } from 'react';
import { choiceDesk, useScrolled } from './chatChoices.js';
import { useHeld } from './useLeaving.js';
import { usePlace } from './usePlace.js';
import { HOLD_MS, PICKS, sendingWords, UNDO_BUTTON } from '../lib/orbit/chat-choices.js';
import './choices.css';

// `view` is choicesUnder's. `onGrow` hears that the message got longer, so the thread keeps its end
// in sight when he is there, and stays where it is when he is not.
export function Choices({ view, onGrow }) {
  // All of the view, the message's text too: another question over the same choices is another thing to tap.
  const shape = JSON.stringify(view);
  // No button takes a tap for a moment after it came or changed, after it moved on the screen, after
  // what lay over it went, and after any scroll: a finger on its way to something else presses nothing.
  const fresh = useHeld(shape, HOLD_MS);
  const place = usePlace(HOLD_MS);
  const scroll = useScrolled(HOLD_MS);
  const off = fresh || place.held || scroll.on;
  const box = useRef(null);
  const tapped = useRef(false);
  useEffect(() => { onGrow(); }, [shape, onGrow]);
  // The button he tapped is gone from the page: the focus stays here, for a screen reader.
  useEffect(() => {
    if (tapped.current && document.activeElement === document.body) box.current?.focus({ preventScroll: true });
    tapped.current = false;
  }, [shape]);
  const tap = act => () => { if (off || scroll.now() || !place.free()) return; tapped.current = true; act(); };
  return (
    <div ref={box} className="o-choices" role="group" aria-label="Answer Jarvis" aria-describedby={view.step ? 'o-choices-step' : undefined} tabIndex={-1}>
      {view.mode === 'ask'
        ? (
          <div key="ask" ref={place.row} className="o-choices-list">
            {view.choices.map(c => (
              <button key={c.letter} type="button" className="o-cbtn o-choice" aria-disabled={off || undefined} onClick={tap(() => choiceDesk.tap({ message: view.message, letter: c.letter, text: view.text }))}>
                <span className="o-choice-letter">({c.letter})</span> <bdi className="o-choice-words">{c.label}</bdi>
              </button>
            ))}
            {view.step && <p id="o-choices-step" className="o-choices-step">{PICKS}</p>}
          </div>
        )
        : (
          <div key="wait" ref={place.row} className="o-choices-wait">
            <span className="o-choices-going" role="status">{sendingWords(view.letter)}</span>
            {view.undo && <button type="button" className="o-cbtn o-choice-undo" aria-disabled={off || undefined} onClick={tap(() => choiceDesk.undo({ message: view.message, letter: view.letter }))}>{UNDO_BUTTON}</button>}
          </div>
        )}
    </div>
  );
}
