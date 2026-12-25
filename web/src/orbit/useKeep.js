import { useEffect, useSyncExternalStore } from 'react';
import { keepStatus } from './keepApi.js';
import { paceOf } from '../lib/orbit/keep-building.js';

// "Keep building until the reset" as this page knows it (src/lib/orbit/keep-building.js has the
// words): one store for the offer in the Usage panel and the line above the sections. `view` is
// the server's last answer; one that could not be had leaves the last one, which the words
// check against this page's own clock.
let state = { view: null };
const subs = new Set();
const subscribe = fn => { subs.add(fn); return () => subs.delete(fn); };
const set = view => { state = { view }; for (const fn of subs) fn(); };

let loading = null;
export function loadKeep() {
  loading ??= keepStatus().then(set, () => {}).finally(() => { loading = null; });
  return loading;
}

const snap = () => state;
export const useKeep = () => useSyncExternalStore(subscribe, snap, snap).view;

// Once, where the line is drawn: at the start, whenever the page comes back into view, at each
// new usage reading (`readingAt`), and at a pace of its own.
export function useKeepWatch(readingAt) {
  const view = useKeep();
  useEffect(() => {
    const onSee = () => { if (document.visibilityState === 'visible') loadKeep(); };
    document.addEventListener('visibilitychange', onSee);
    return () => document.removeEventListener('visibilitychange', onSee);
  }, []);
  useEffect(() => { loadKeep(); }, [readingAt]);
  const pace = paceOf(view);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') loadKeep(); }, pace);
    return () => clearInterval(id);
  }, [pace]);
}
