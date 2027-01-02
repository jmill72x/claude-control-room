import { createDown } from '../lib/orbit/down.js';
import { somethingUnsent } from './buildWatch.js';
import { screenKept } from './checkPage.js';
import { isDownHash } from '../lib/orbit/page.js';

// The browser's side of lib/orbit/down.js, which has the why. The tab that is open stays open under such an
// address (OrbitApp.jsx), with what is being written on it, and then has its own address again.
let before = '#overview';
const clear = () => window.history.replaceState(null, '', before);
const down = createDown({
  hash: () => window.location.hash,
  clear,
  // An answer of the server's own carries the page's policy; the proxy's bare 502 doesn't (public/sw.js).
  answers: ms => window.fetch('/build.json', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(ms) })
    .then(res => res.headers.has('Content-Security-Policy')),
  // Only a worker that is this page's answers its next load.
  kept: async () => Boolean(window.navigator.serviceWorker?.controller) && await screenKept(),
  unsent: () => somethingUnsent(),
  reload: () => window.location.reload()
});

let started = false;
export function watchDown() {
  if (started) return;
  started = true;
  window.addEventListener('hashchange', e => {
    const was = new URL(e.oldURL).hash;
    if (!isDownHash(was)) before = was || '#overview';
    down.look();
  });
  // A page that starts at such an address has just come from the server, so there is nothing to ask: one small
  // file without an answer would load the page again, for the same to happen there.
  if (isDownHash(window.location.hash)) clear();
}
