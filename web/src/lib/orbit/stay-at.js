// Brings something to the top of the page, under the pinned tabs (orbit.css, scroll-padding-top), and back
// there as what is above it still loads and grows: a cold start draws the strip, the chips and the banner
// after the Feed. Until he touches the page or it scrolls with nothing above having changed (a tap on the
// iPhone's status bar, VoiceOver: neither is a touch here), or STAY_MS after the first frame that is drawn: a page that
// opens from a notification can be drawn a good while after it started.
export const STAY_MS = 4000;
const TOUCHES = ['pointerdown', 'touchstart', 'touchmove', 'wheel', 'keydown'];

// Returns what ends it early.
export function stayAt(el, { page = window } = {}) {
  let frame = null, first = null, top = null, place = null, over = false;
  const end = () => { over = true; page.cancelAnimationFrame(frame); for (const t of TOUCHES) page.removeEventListener(t, end, true); };
  const look = at => {
    if (over) return;
    first ??= at;
    if (at - first > STAY_MS || !el.isConnected) { end(); return; }
    // `top` is where it came to rest: one near the page's end can't get all the way up. `place` is where it is on
    // the page, whatever the scroll.
    const now = el.getBoundingClientRect().top, grew = Math.abs(now + page.scrollY - place) > 1;
    if (Math.abs(now - top) > 1) {
      if (!grew) { end(); return; }
      land();
    } else if (grew) place = now + page.scrollY;
    frame = page.requestAnimationFrame(look);
  };
  const land = () => { el.scrollIntoView({ block: 'start' }); top = el.getBoundingClientRect().top; place = top + page.scrollY; };
  for (const t of TOUCHES) page.addEventListener(t, end, { capture: true, passive: true });
  land();
  frame = page.requestAnimationFrame(look);
  return end;
}
