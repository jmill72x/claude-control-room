// Watches for a new build and reloads the page once it's safe (lib/orbit/build.js
// has the why and the rules). It looks when the page starts, whenever it comes
// back into view (the home-screen app resuming), and every minute while it's
// shown; while a reload is waiting on something unsent, every 5 s.
import { parseBuild, reloadDecision, isTyping } from '../lib/orbit/build.js';

/* global __BUILD_ID__ */
const MINE = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : null;
const KEY = 'jos-reloaded-for';
const EVERY_MS = 60_000;
const WAIT_MS = 5_000;

const holds = new Map(); // key -> whether what holds is something unsent
let timer = null;
let started = false;

// Parts of the page with something unsent say so here (the composer, the chat's
// sending messages); a reload waits until every hold is let go. `unsent: false` is for one that only
// tells him something.
export function holdReload(key, on, { unsent = true } = {}) {
  if (on) holds.set(key, unsent);
  else holds.delete(key);
}

// Whether anything unsent but `own` holds a reload back, or a field is being typed in (the device
// check starts only when nothing is, orbit/deviceCheck.js).
export const somethingUnsent = own => [...holds].some(([k, unsent]) => unsent && k !== own) || isTyping(document.activeElement);
// This page's own build, or null in the dev server.
export const pageBuild = MINE;

function remembered() {
  try { return window.sessionStorage.getItem(KEY); } catch { return null; }
}
function remember(id) {
  try { window.sessionStorage.setItem(KEY, id); return window.sessionStorage.getItem(KEY) === id; } catch { return false; }
}

async function served() {
  try {
    const r = await fetch('/build.json', { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) return null;
    return parseBuild(r.headers.get('Content-Type'), await r.text());
  } catch {
    return null;
  }
}

function later(ms) {
  clearTimeout(timer);
  timer = document.visibilityState === 'hidden' ? null : setTimeout(check, ms);
}

// Said just before a page loads again while the server is known to answer: the worker then gives that load
// its time, where it would else show its kept screen after eight seconds (public/sw.js, PATIENT).
// It answers with a receipt, since the word and the load come to it by different ways.
const TOLD_MS = 1_000;
const serverAnswered = () => new Promise(ok => {
  const worker = window.navigator.serviceWorker?.controller;
  if (!worker) { ok(); return; }
  setTimeout(ok, TOLD_MS);
  try {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => ok();
    worker.postMessage({ type: 'server-answered' }, [port2]);
  } catch { ok(); } // the word is a help, and never stands in a new build's way
});
const isBusy = () => holds.size > 0 || isTyping(document.activeElement);

async function check() {
  const id = await served();
  const what = reloadDecision({ mine: MINE, served: id, reloadedFor: remembered(), busy: isBusy() });
  if (what === 'reload') {
    await serverAnswered();
    if (isBusy()) { later(WAIT_MS); return; } // he began to write in that moment
    if (remember(id)) { window.location.reload(); return; }
  }
  later(what === 'wait' ? WAIT_MS : EVERY_MS);
}

export function watchBuild() {
  if (started || !MINE) return;
  started = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
    else { clearTimeout(timer); timer = null; }
  });
  window.addEventListener('pageshow', e => { if (e.persisted) check(); });
  check();
}
