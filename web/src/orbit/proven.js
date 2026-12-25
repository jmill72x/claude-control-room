// Used on this device (lib/orbit/proven.js has the rules): this page's word to POST /api/proven
// (server/lib/proven-routes.mjs), and the cookie that says which kind of device it is on, which goes with
// every request, so the server can tell an iPad from a Mac.
import { createTeller, kindCookie } from '../lib/orbit/proven.js';
import { dayOf } from '../lib/orbit/new-here.js';
import { tryDevice } from '../lib/orbit/try-once.js';
import { run } from './deviceCheck.js';

const TIMEOUT_MS = 10_000;
async function send(things) {
  // `keepalive`: the tap that ends a thing may open another page.
  const res = await fetch('/api/proven', { method: 'POST', cache: 'no-store', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ things }), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
}
const on = tryDevice(window.navigator);
const teller = createTeller({ send, on, day: () => dayOf(Date.now()), quiet: () => !['idle', 'done'].includes(run.get().phase) });
export const proven = teller.say;
export const saidHere = teller.today;

let started = false;
export function watchProven() {
  if (started || on === null) return;
  started = true;
  try { document.cookie = kindCookie(on); } catch { /* then nothing is noted of this device */ }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') teller.flush(); });
}
