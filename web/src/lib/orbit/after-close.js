// The second tap of a double tap on Close (docs/readme/paper-names.md): the sheet over the page is gone
// by then, and what lay under it would take it. For a moment after a sheet closes no tap does anything
// on the page. A scroll and the keys go on as they are. Checked by web/test/orbit-paper-names.test.js.
export const AFTER_CLOSE_MS = 600;
// (The first three put the caret in a box, or open a list, before there is a click.)
const TAPS = ['pointerdown', 'mousedown', 'touchend', 'click'];
let stop = null;

export function holdTaps(view = window, ms = AFTER_CLOSE_MS) {
  stop?.();
  const still = { capture: true, passive: false };
  const none = e => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  for (const t of TAPS) view.addEventListener(t, none, still);
  const id = view.setTimeout(() => stop?.(), ms);
  stop = () => { stop = null; view.clearTimeout(id); for (const t of TAPS) view.removeEventListener(t, none, still); };
}
