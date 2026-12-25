// Keeping a screen awake (NEXT §200), over the browser's Wake Lock. The browser lets a lock go
// whenever the page is hidden, and may refuse one or take it back (a low battery): so it is asked
// for again as the page comes back, and each AGAIN_MS while the page is in view without one. What
// it says is only ever what is so: 'on', 'none' (no lock now, or a browser without them), or
// 'asking' before the first answer. Plain, checked by web/test/orbit-stand.test.js; useWakeLock.js
// ties it to the page.
export const AGAIN_MS = 60e3;

// `request` resolves to a lock (`release()`, and a 'release' event), or is null where the browser has
// none. `shown()` is whether the page is on screen.
export function createWakeLock({ request, shown, onState = () => {}, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id) }) {
  let state = 'asking';
  let lock = null;
  let running = false;
  let turn = 0; // only the newest ask counts
  let asking = false;
  let timer = null;
  const put = next => { if (next !== state) { state = next; onState(next); } };
  const letGo = l => { Promise.resolve().then(() => l.release()).catch(() => {}); };
  const later = () => { clearTimer(timer); timer = setTimer(ask, AGAIN_MS); };

  function lost() {
    lock = null;
    if (!running) return;
    // Hidden, the lock goes with the page and is asked for as it comes back.
    if (shown()) { put('none'); later(); } else put('asking');
  }
  async function ask() {
    clearTimer(timer);
    if (!running || lock !== null || asking || !shown()) return;
    if (request === null) { put('none'); return; }
    const mine = ++turn;
    asking = true;
    try {
      const got = await request();
      if (mine !== turn || !running) { letGo(got); return; }
      asking = false;
      lock = got;
      got.addEventListener('release', () => { if (lock === got) lost(); });
      if (got.released === true) lost(); else put('on');
    } catch {
      if (mine !== turn || !running) return;
      asking = false;
      // Refused only because the page was going: asked for again as it comes back.
      if (shown()) { put('none'); later(); }
    }
  }
  return {
    start() { running = true; ask(); },
    // The page came back into view.
    seen() { ask(); },
    // His own tap (Safari refuses a request that no tap asked for, after a reload): asked for before
    // this returns, over one still on its way, whose late answer is let go. Resolves to whether the
    // screen is kept on.
    async tapped() { asking = false; await ask(); return lock !== null; },
    stop() {
      running = false;
      asking = false;
      turn += 1;
      clearTimer(timer);
      const had = lock;
      lock = null;
      if (had !== null) letGo(had);
      put('asking');
    },
    get: () => state
  };
}
