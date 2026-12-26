// This page's count of what gets opened (lib/orbit/used.js has the rules; NEXT §201): the
// address as it changes, what a tap was in, and /api/used (server/lib/used-routes.mjs). A count
// is a fixed name and a number: not what was tapped, nor a word on the page.
import { createTally, panelOf, partOf, tapsOf, SEND_EVERY_MS } from '../lib/orbit/used.js';
import { run } from './deviceCheck.js';

const TIMEOUT_MS = 10_000;
async function send(body, { last }) {
  // The last one has to outlive the page; the others need not wait for ever.
  const res = await fetch('/api/used', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...(last ? { keepalive: true } : { signal: AbortSignal.timeout(TIMEOUT_MS) }) });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
}
// The names this server takes, without the days (an older server sends those too).
async function takes() {
  const res = await fetch('/api/used?names', { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).names;
}
const shown = () => document.visibilityState === 'visible';
export const tally = createTally({ send, takes, quiet: () => !['idle', 'done'].includes(run.get().phase) });

let started = false;
export function watchUsed() {
  if (started) return;
  started = true;
  const here = again => { if (shown()) tally.open(window.location.hash, { again }); };
  here(true);
  window.addEventListener('hashchange', () => here(false));
  // `isTrusted`: his own tap, never a script's.
  document.addEventListener('click', e => { if (e.isTrusted) for (const name of [panelOf(e.target), partOf(e.target), ...tapsOf(e.target)]) tally.tapped(name); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (shown()) here(true); else tally.flush({ last: true }); });
  window.addEventListener('pagehide', () => { tally.flush({ last: true }); });
  setInterval(() => { if (shown()) tally.flush(); }, SEND_EVERY_MS);
}
