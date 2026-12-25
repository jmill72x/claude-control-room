// When this page looks for approval notifications to clear (lib/orbit/card-notices.js has the rules).
// Only a page that runs can: iOS lets no push clear one without showing another.
import { LOOK_MS, SOON_MS, clearOver, oneAtATime } from '../lib/orbit/card-notices.js';

async function list() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.getNotifications() : [];
}
async function ask(cards) {
  const res = await fetch(`/api/card-notices?of=${cards.join(',')}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  return res.ok ? res.json() : null;
}
const look = oneAtATime(() => clearOver({ list, ask }));
const can = () => 'serviceWorker' in navigator && 'ServiceWorkerRegistration' in window && 'getNotifications' in ServiceWorkerRegistration.prototype;

let started = false;
export function watchCardNotices() {
  if (started || !can()) return;
  started = true;
  look();
  // Both ways: as he comes back, and as he leaves, while the page still runs for a moment.
  document.addEventListener('visibilitychange', look);
  setInterval(() => { if (document.visibilityState === 'visible') look(); }, LOOK_MS);
}

// A card ended on this page.
export function cardEnded() {
  if (started) for (const ms of SOON_MS) setTimeout(look, ms);
}
