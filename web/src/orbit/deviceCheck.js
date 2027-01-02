// "Check this iPhone" on this page: the one run (lib/orbit/check-run.js) tied to what measures
// (checkPage.js), to the check's two requests, to this device's storage and to what happens to
// the page. Drawn by DeviceCheck.jsx.
import { useSyncExternalStore } from 'react';
import { createCheckRun } from '../lib/orbit/check-run.js';
import { createClaim } from '../lib/orbit/check-claim.js';
import { LAST_KEY, RUN_KEY, deviceKind, isRef, parseLast, report } from '../lib/orbit/device-check.js';
import { checkRef } from '../lib/orbit/page.js';
import { ChatError } from './chatApi.js';
import { holdReload, somethingUnsent } from './buildWatch.js';
import { isStandalone } from './pushApi.js';
import * as page from './checkPage.js';

const HOLD = 'device-check';
export const kind = deviceKind({ userAgent: window.navigator.userAgent, maxTouchPoints: window.navigator.maxTouchPoints });

// This device's storage. Where there is none, a run and its result last as long as the page.
const memory = new Map();
const read = key => { try { return window.localStorage.getItem(key) ?? memory.get(key) ?? null; } catch { return memory.get(key) ?? null; } };
const write = (key, value) => {
  memory.set(key, value);
  try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch { /* the page's memory only */ }
};
const keep = {
  get: () => read(RUN_KEY),
  set: run => write(RUN_KEY, JSON.stringify(run)),
  drop: () => write(RUN_KEY, null),
  last: result => write(LAST_KEY, JSON.stringify(result))
};
export const lastCheck = () => parseLast(read(LAST_KEY));

const post = async (what, body) => {
  const res = await fetch(`/api/device-check/${what}`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  const said = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, said?.error ?? `HTTP ${res.status}`);
  return said;
};
const api = {
  push: () => post('push', {}),
  report: async ({ run, results }) => (await post('report', report({ run, kind, app: isStandalone(), width: window.innerWidth, height: window.innerHeight, results }))).told === true
};

export const BLOCKED = Object.freeze({
  offline: 'This device is offline, so there is nothing to check against. Try again when it is back.',
  unsent: 'Something you wrote is not sent yet. Send it or clear it first: the check goes through every screen.',
  elsewhere: 'A check is going on in another window or tab. Finish or stop it there first.',
  broken: 'The check could not be drawn on this page, so it did not start. Close JarvisOS, open it again, and try once more.'
});
// The cover broke for good on this page (DeviceCheck.jsx): a check would go on with nothing to see or stop it by,
// and with the page unable to send.
let broken = false;
export const coverBroke = () => { broken = true; };
const blocked = () => (broken ? BLOCKED.broken : window.navigator.onLine === false ? BLOCKED.offline : somethingUnsent(HOLD) ? BLOCKED.unsent : null);

export const run = createCheckRun({
  page: {
    ...page, blocked,
    // On a phone or a tablet, notifications that are off are a finding.
    alone: over => page.alone(kind === 'iphone' || kind === 'ipad', over),
    // On an iPhone a keyboard the page couldn't see is one it didn't measure.
    typed: (over, ms) => page.typed(over, ms, kind === 'iphone')
  },
  api, keep,
  newId: () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')
});
// A new build waits until he has read the result, and until Jarvis has it.
run.subscribe(() => holdReload(HOLD, run.get().phase !== 'idle' || run.get().reporting));

// One run at a time in this browser, and only the page that has it may go on with it or end it.
const claim = createClaim(window.navigator.locks);
const letGo = () => { if (['idle', 'done'].includes(run.get().phase)) claim.drop(); };
run.subscribe(letGo);
export async function startCheck() {
  if (!await claim.take()) { run.refuse(BLOCKED.elsewhere); return; }
  run.start();
  letGo();
}
// A page that loads again has to wait a moment for the one it was to be gone.
const GONE_MS = 3000;
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('jos-device-check') : null;
channel?.addEventListener('message', e => { if (isRef(e.data)) run.arrived(e.data); });
async function goOn(ref) {
  if (keep.get() === null) return;
  // Another tab waits for that notification: it is told that it was tapped.
  if (!await claim.take(GONE_MS)) { if (ref !== null) channel?.postMessage(ref); return; }
  run.resume(ref);
  letGo();
}

export const useCheck = () => useSyncExternalStore(run.subscribe, run.get);
// The message box is the check's own while he types into it (Chat.jsx, Composer): his draft is
// out of reach, and there is nothing Send could send.
export const useCheckBox = () => useSyncExternalStore(run.subscribe, () => ['type', 'typing'].includes(run.get().phase));

// The address of a test notification: it ends the wait, and never stays in the address bar. Any
// other address is left as it is.
function atAddress(loaded) {
  const ref = checkRef(window.location.hash);
  if (loaded) goOn(ref);
  // Not this page's run: it may be another tab's, which waits for it.
  else if (ref !== null && !run.arrived(ref)) channel?.postMessage(ref);
  if (ref !== null && checkRef(window.location.hash) === ref) window.location.replace('#chat');
}
let started = false;
export function watchCheck() {
  if (started) return;
  started = true;
  window.addEventListener('hashchange', () => atAddress(false));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') run.hidden(); });
  atAddress(true);
}
