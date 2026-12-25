// Whether an approval card's buttons have moved on the screen under a finger (NEXT §195, Ultron's
// M1 of 2026-12-23): one tap allows, so for a moment after any move they take none. Whatever moves
// them counts, a line that came above the card in a panel that knows nothing of it included, so the
// place itself is measured. Not his own scrolling: he sees that, and his finger did it. What lies
// over them counts too (an open photo, Settings, Find; NEXT §197): the tap that closes it may be the
// first of two, and the buttons it leaves bare have not moved at all.
// No React here; usePlace.js ties it to a card. Checked by web/test/orbit-place.test.js.

// Less than this is no move (a fraction of a pixel, a border).
export const MOVED_PX = 2;
// A scroll is his while a finger, the wheel or a key moved the page this short a time ago, and for
// as long as one scroll follows the other so closely (a flick runs on by itself).
export const HIS_SCROLL_MS = 300;
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab'];
// (Typed in one of these, they write or move the caret, and scroll nothing.)
const TYPED_IN = 'input, textarea, select, [contenteditable]';

const far = (a, b) => Math.abs(a - b) > MOVED_PX;
// From the place last taken as known to the one now. A place is { x, y, w, s }: where the row
// stands on the screen, its width, and how far everything around it is scrolled. `his`: he is
// scrolling. Under his scroll it has moved only if it did in the page as well (y + s): a line came
// above it on the way. With none, any change on the screen is a move, a page that scrolled by
// itself or grew shorter under him included. Small steps add up: the known place stays as it is,
// and under his scroll it goes along with the scroll alone.
export function placeStep(known, now, his) {
  if (known === null) return { known: now, moved: false };
  const onScreen = far(known.x, now.x) || far(known.y, now.y) || far(known.w, now.w);
  if (!onScreen) return { known: his || known.s !== now.s ? { ...known, s: now.s } : known, moved: false };
  const inPage = far(known.x, now.x) || far(known.w, now.w) || far(known.y + known.s, now.y + now.s);
  const moved = !his || inPage;
  return { known: moved ? now : { ...known, y: known.y + known.s - now.s, s: now.s }, moved };
}

// What lies over the row's middle and over each of its buttons' (null for one that is bare or off
// the screen), as the browser would give a tap there. `parts(el)`: its buttons, when they are not
// its own children.
const coverOf = (el, doc, parts) => [el, ...parts(el)].map(e => {
  const r = e.getBoundingClientRect();
  const hit = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return el.contains(hit) ? null : hit;
});
// Whether something that lay over one of them has gone. `scrolled`: his own scroll has just moved the
// row (any other move holds them as it is). Then it only came out from under what is still there (the edge of its list, a bar), and he
// saw it come; one that is closed or taken away counts under his scroll as well.
const drawn = e => e.isConnected && e.getClientRects().length > 0;
export const laidBare = (was, now, scrolled) => was.some((by, i) => by !== null && (now[i] ?? null) === null && !(scrolled && drawn(by)));

const placeOf = (el, view) => {
  const r = el.getBoundingClientRect();
  const off = view.visualViewport?.offsetTop ?? 0;
  let s = off;
  for (let e = el.parentElement; e; e = e.parentElement) s += e.scrollTop;
  return { x: r.left, y: r.top - off, w: r.width, s };
};

// Watches `el` (the row of buttons) until stop(). `onHeld(true)` at a move, when what lay over the
// buttons goes, or when the page comes back into view, and `onHeld(false)` when `ms` have gone by
// with no other. free() measures once more, at the tap itself, and says whether the buttons take it:
// it needs no drawing in between.
export function watchPlace(el, { ms, onHeld, view = window, parts = e => e.children }) {
  const doc = view.document;
  const clock = () => view.performance.now();
  let known = null;
  let cover = [];
  let held = false;
  let timer = null;
  let hisAt = -Infinity;
  const hold = () => {
    view.clearTimeout(timer);
    timer = view.setTimeout(() => { held = false; onHeld(false); }, ms);
    if (!held) { held = true; onHeld(true); }
  };
  const look = () => {
    const his = clock() - hisAt < HIS_SCROLL_MS;
    const now = placeOf(el, view);
    const step = placeStep(known, now, his);
    const over = coverOf(el, doc, parts);
    const bare = laidBare(cover, over, known !== null && far(known.y, now.y));
    known = step.known;
    cover = over;
    if (step.moved || bare) hold();
  };
  const his = e => {
    if (e.type === 'keydown' && (!SCROLL_KEYS.includes(e.key) || e.target?.closest?.(TYPED_IN))) return;
    if (e.type === 'pointermove' && !(e.buttons > 0 && e.pointerType === 'mouse')) return; // (the scroll bar, dragged)
    hisAt = clock();
  };
  // (Of what the row is in: the thread that runs on as an answer comes in is no scroll of his.)
  const scrolled = e => { if (clock() - hisAt < HIS_SCROLL_MS && (!e.target?.contains || e.target.contains(el))) hisAt = clock(); look(); };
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
    // Before a tap or a key does its work: what it closes is seen while it is still there.
    [view, 'pointerdown', look], [view, 'keydown', look],
    // (Where a sheet that slid in has come to: known then, and not only at the first tap.)
    [view, 'animationend', look],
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
