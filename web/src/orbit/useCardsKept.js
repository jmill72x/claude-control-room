import { useCallback, useLayoutEffect, useRef } from 'react';
import { keptScroll } from '../lib/orbit/cards-kept.js';

// The list of cards over Chat's message box scrolls by itself, and closed cards stand above the ones that
// wait (refused.css). As the others come, close and go, the first waiting card he sees stays where it is on
// the screen; when he sees none, the first one comes into view (lib/orbit/cards-kept.js). Safari keeps no
// place in a list by itself, so the CSS turns that off elsewhere too, and one way holds on every device.
// `key`: another one, and the cards have changed. The ref goes on the list.
const waiting = list => [...list.querySelectorAll('.o-chat-card[data-waits]')].map(el => {
  const r = el.getBoundingClientRect(), l = list.getBoundingClientRect();
  return { id: el.dataset.waits, top: r.top - l.bottom, bottom: r.bottom - l.bottom, height: l.height };
});
export function useCardsKept(key) {
  const list = useRef(null);
  const was = useRef([]);
  const drawn = useRef(null);
  const ref = useCallback(el => {
    list.current = el;
    if (el === null) return undefined;
    const note = () => { was.current = waiting(el); };
    el.addEventListener('scroll', note, { passive: true });
    return () => { el.removeEventListener('scroll', note); list.current = null; was.current = []; drawn.current = null; };
  }, []);
  useLayoutEffect(() => {
    const el = list.current;
    if (el === null) return;
    if (drawn.current !== key) {
      drawn.current = key;
      const by = keptScroll(was.current, waiting(el));
      if (by !== 0) el.scrollTop += by;
    }
    was.current = waiting(el);
  });
  return ref;
}
