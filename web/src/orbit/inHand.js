// This page's word that it is in use (lib/orbit/front.js has the rules; NEXT §193): his touches,
// the page going away and coming back, and POST /api/front (server/lib/front-routes.mjs). A mark
// is two times and nothing else: not what was touched, nor where on the page.
import { useSyncExternalStore } from 'react';
import { createHand } from '../lib/orbit/front.js';
import { DEVICE_WORDS } from '../lib/orbit/device-check.js';
import { kind, run } from './deviceCheck.js';

const TIMEOUT_MS = 10_000;
async function send(body, { last }) {
  // The last one has to outlive the page; the others need not wait for ever.
  const res = await fetch('/api/front', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...(last ? { keepalive: true } : { signal: AbortSignal.timeout(TIMEOUT_MS) }) });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}
const shown = () => document.visibilityState === 'visible';
export const hand = createHand({ send, shown, quiet: () => !['idle', 'done'].includes(run.get().phase) });
export const deviceWord = DEVICE_WORDS[kind];
export const useHand = () => useSyncExternalStore(hand.subscribe, hand.get);

let started = false;
export function watchHand() {
  if (started) return;
  started = true;
  // `isTrusted`: a finger, a mouse, a key or a word dictated, never a script's own event.
  const touch = e => { if (e.isTrusted) hand.touched(); };
  for (const type of ['pointerdown', 'keydown', 'input']) window.addEventListener(type, touch, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (shown()) hand.seen(); else hand.away(); });
  window.addEventListener('pagehide', () => hand.away());
}
