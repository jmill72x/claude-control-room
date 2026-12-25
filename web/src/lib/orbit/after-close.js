// The second tap of a double tap on Close (docs/readme/paper-names.md): the sheet over the page is gone
// by then, and what lay under it would take it. For a moment after a sheet closes no tap does anything
// on the page, nor does one that began in that moment and lifts after it. A scroll and the keys go on as
// they are. Checked by web/test/orbit-paper-names.test.js.
export const AFTER_CLOSE_MS = 600;
// (The first three put the caret in a box, or open a list, before there is a click.)
const TAPS = ['pointerdown', 'mousedown', 'touchend', 'click'];
let stop = null;
let down = false; // a press that began in such a moment has had no click yet; the next moment, if one follows, knows it too

export function holdTaps(view = window, ms = AFTER_CLOSE_MS) {
  stop?.();
  const still = { capture: true, passive: false };
  const none = e => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  const seen = e => { down = e.type === 'pointerdown' && e.button === 0; };
  // A mouse's press has its click at once as it lifts, or none at all (dragged off its button).
  const lifted = then => e => { if (e.pointerType === 'mouse') view.setTimeout(then, 0); };
  // (A finger's press is over with its touchend: stopped there, it has no click.)
  const heard = [...TAPS.map(t => [t, none]), ...['pointerdown', 'pointercancel', 'touchend', 'click'].map(t => [t, seen]), ['pointerup', lifted(() => { down = false; })]];
  // The end of such a press alone. Anything else that begins, or a scroll it turned into, ends the wait for it.
  const done = () => { down = false; if (stop === quiet) stop(); };
  const late = [['touchend', none], ['click', none], ...['touchend', 'click', 'pointerdown', 'pointercancel', 'keydown'].map(t => [t, done]), ['pointerup', lifted(done)]];
  const all = (list, how) => { for (const [t, fn] of list) view[how](t, fn, still); };
  const quiet = () => { stop = null; all(late, 'removeEventListener'); };
  all(heard, 'addEventListener');
  const id = view.setTimeout(() => {
    stop();
    if (!down) return;
    all(late, 'addEventListener');
    stop = quiet;
  }, ms);
  stop = () => { stop = null; view.clearTimeout(id); all(heard, 'removeEventListener'); };
}
