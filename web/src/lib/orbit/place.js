// Whether an approval card's buttons have moved on the screen under a finger (NEXT §195, Ultron's
// M1 of 2026-12-23): one tap allows, so for a moment after any move they take none. Whatever moves
// them counts, a line that came above the card in a panel that knows nothing of it included, so the
// place itself is measured. Not his own scrolling: he sees that, and his finger did it.
// No React here; usePlace.js ties it to a card. Checked by web/test/orbit-place.test.js.

// Less than this is no move (a fraction of a pixel, a border).
export const MOVED_PX = 2;
// A scroll is his while a finger, the wheel or a key moved the page this short a time ago, and for
// as long as one scroll follows the other so closely (a flick runs on by itself).
export const HIS_SCROLL_MS = 300;
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab'];

const far = (a, b) => Math.abs(a - b) > MOVED_PX;
// From the place last taken as known to the one now. A place is { x, y, w, s }: where the row
// stands on the screen, its width, and how far everything around it is scrolled. `his`: he is
// scrolling. Under his scroll it has moved only if it did in the page as well (y + s): a line came
// above it on the way. With none, any change on the screen is a move, a page that scrolled by
// itself or grew shorter under him included. Small steps add up: the known place stays as it is.
export function placeStep(known, now, his) {
  if (known === null) return { known: now, moved: false };
  const onScreen = far(known.x, now.x) || far(known.y, now.y) || far(known.w, now.w);
  if (!onScreen) return { known: his || known.s !== now.s ? { ...known, s: now.s } : known, moved: false };
  const inPage = far(known.x, now.x) || far(known.w, now.w) || far(known.y + known.s, now.y + now.s);
  return { known: now, moved: !his || inPage };
}

const placeOf = (el, view) => {
  const r = el.getBoundingClientRect();
  const off = view.visualViewport?.offsetTop ?? 0;
  let s = off;
  for (let e = el.parentElement; e; e = e.parentElement) s += e.scrollTop;
  return { x: r.left, y: r.top - off, w: r.width, s };
};

// Watches `el` (the row of buttons) until stop(). `onHeld(true)` at a move or when the page comes
// back into view, and `onHeld(false)` when `ms` have gone by with no other. free() measures once
// more, at the tap itself, and says whether the buttons take it: it needs no drawing in between.
export function watchPlace(el, { ms, onHeld, view = window }) {
  const doc = view.document;
  const clock = () => view.performance.now();
  let known = null;
  let held = false;
  let timer = null;
  let hisAt = -Infinity;
  const hold = () => {
    view.clearTimeout(timer);
    timer = view.setTimeout(() => { held = false; onHeld(false); }, ms);
    if (!held) { held = true; onHeld(true); }
  };
  const look = () => {
    const step = placeStep(known, placeOf(el, view), clock() - hisAt < HIS_SCROLL_MS);
    known = step.known;
    if (step.moved) hold();
  };
  const his = e => {
    if (e.type === 'keydown' && !SCROLL_KEYS.includes(e.key)) return;
    if (e.type === 'pointermove' && !(e.buttons > 0 && e.pointerType === 'mouse')) return; // (the scroll bar, dragged)
    hisAt = clock();
  };
  const scrolled = () => { if (clock() - hisAt < HIS_SCROLL_MS) hisAt = clock(); look(); };
  const back = () => { if (doc.visibilityState !== 'hidden') { hold(); look(); } };

  // All of it before the next paint: what changed in the page, what changed its size (a picture, a
  // font, a panel folding), and the scrolls.
  const changes = new view.MutationObserver(look);
  changes.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'open', 'hidden'] });
  const sizes = new view.ResizeObserver(look);
  for (let e = el; e; e = e.parentElement) sizes.observe(e);
  const quiet = { passive: true, capture: true };
  const heard = [
    [view, 'touchmove', his], [view, 'wheel', his], [view, 'keydown', his], [view, 'pointermove', his],
    [view, 'scroll', scrolled], [view, 'resize', look], [view, 'pageshow', back], [doc, 'visibilitychange', back],
    ...(view.visualViewport ? [[view.visualViewport, 'resize', look], [view.visualViewport, 'scroll', scrolled]] : [])
  ];
  for (const [on, type, fn] of heard) on.addEventListener(type, fn, quiet);
  look();
  return {
    free() { look(); return !held; },
    stop() {
      view.clearTimeout(timer);
      changes.disconnect();
      sizes.disconnect();
      for (const [on, type, fn] of heard) on.removeEventListener(type, fn, quiet);
    }
  };
}
