import { useSyncExternalStore } from 'react';

// The number at the top of Needs you, as Waiting.jsx draws it, for Stepping out's sheet
// (SteppingOut.jsx): one count, worked out in one place. Null while it is a dash.
let count = null;
const listeners = new Set();
export const tellNeeds = n => { if (n !== count) { count = n; for (const fn of [...listeners]) fn(); } };
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const get = () => count;
export const useNeeds = () => useSyncExternalStore(subscribe, get, get);
