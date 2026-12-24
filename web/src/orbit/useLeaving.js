import { useCallback, useEffect, useRef, useState } from 'react';

// Two small things an approval card needs to go by itself (NEXT §195): Chat.jsx, HomeCard.jsx
// and Waiting.jsx use them.

// True from the draw in which `shape` is another one until `ms` after it, and for as long after
// the first draw (but with `first: false`): a tap on its way as the cards moved, or as the words
// changed, lands on nothing.
export function useHeld(shape, ms, { first = true } = {}) {
  const [was, setWas] = useState({ shape, on: first });
  if (was.shape !== shape) setWas({ shape, on: true });
  useEffect(() => {
    if (!was.on) return undefined;
    const t = setTimeout(() => setWas(w => ({ ...w, on: false })), ms);
    return () => clearTimeout(t);
  }, [was, ms]);
  return was.on || was.shape !== shape;
}

// A card that is over leaves `ms` after it was first drawn so (null: it stays), by `leave()`.
// And the focus: one that was on the card (a button just tapped is gone from the page by then,
// which leaves the focus nowhere) goes to the card's own line when `line` changes to one, and
// when the card leaves to the next card beside it, or to what `rest()` gives. Never away from
// where he has gone himself: the message box, say.
//
//   card    goes on the card's element (`ref`), and `mark` on it too (its focus events)
//   said    goes on the line's element, which has a tabIndex of -1
//   tapped  is called when he taps one of its buttons (iOS gives a tapped button no focus)
export function useLeaving({ ms, leave, line, rest }) {
  const card = useRef(null);
  const said = useRef(null);
  const here = useRef(false);
  const now = useRef(null);
  now.current = { leave, rest };
  const mine = () => document.activeElement === document.body ? here.current : card.current?.contains(document.activeElement) === true;
  useEffect(() => {
    if (line && mine()) said.current?.focus({ preventScroll: true });
  }, [line]);
  useEffect(() => {
    if (ms === null) return undefined;
    const t = setTimeout(() => {
      if (mine()) {
        const next = [...(card.current?.parentElement?.querySelectorAll('.o-chat-card') ?? [])].find(el => !card.current.contains(el));
        (next ?? now.current.rest?.())?.focus({ preventScroll: true });
      }
      now.current.leave();
    }, ms);
    return () => clearTimeout(t);
  }, [ms]);
  const mark = {
    onFocus: () => { here.current = true; },
    onBlur: e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) here.current = false; }
  };
  return { card, said, mark, tapped: useCallback(() => { here.current = true; }, []) };
}
