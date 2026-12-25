import { useEffect, useSyncExternalStore } from 'react';
import { getOutside } from './outsideApi.js';
import { NO_OUTSIDE, applyOutside, applyOutsideFailure, OUTSIDE_POLL_MS } from '../lib/orbit/outside.js';

// What the projects say of themselves (lib/orbit/outside.js), read by whatever draws it: the row of
// desks on the Overview, or a desk. Kept for the page, not the component, so that a desk opened from
// the row has its lines at once and nothing on it moves. Read when one shows, once a minute while the
// page is in view, and when he comes back to it.
let state = NO_OUTSIDE;
let busy = false;
const listeners = new Set();
const set = next => { state = next; for (const fn of [...listeners]) fn(); };
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };

async function load() {
  if (busy) return;
  busy = true;
  try { set(applyOutside(state, await getOutside())); } catch (err) { set(applyOutsideFailure(state, err)); } finally { busy = false; }
}

export function useOutside() {
  useEffect(() => {
    load();
    const look = () => { if (document.visibilityState === 'visible') load(); };
    const timer = setInterval(look, OUTSIDE_POLL_MS);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); window.removeEventListener('focus', look); };
  }, []);
  return useSyncExternalStore(subscribe, () => state, () => state);
}
