import { useEffect, useSyncExternalStore } from 'react';
import { useVisible } from './useUnseen.js';
import { run } from './deviceCheck.js';
import { createWeekDesk, WEEK_POLL_MS, WEEK_TIMEOUT_MS } from '../lib/orbit/week.js';

// The week's card (lib/orbit/week.js has the rules), over server/lib/week-routes.mjs. One for the page:
// Week.jsx reads it while the page is on screen, and Outcomes.jsx only looks at what came. Silent while
// "Check this iPhone" runs, as useOwes.js is.
const heard = new Set();
const desk = createWeekDesk({
  read: async () => {
    const res = await fetch('/api/week', { cache: 'no-store', signal: AbortSignal.timeout(WEEK_TIMEOUT_MS) });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json();
  },
  onState: () => { for (const fn of heard) fn(); },
  quiet: () => !['idle', 'done'].includes(run.get().phase)
});
const subscribe = fn => { heard.add(fn); return () => heard.delete(fn); };

export const dropWeek = () => desk.clear();

export function useWeek({ reads = false } = {}) {
  const visible = useVisible();
  const state = useSyncExternalStore(subscribe, desk.get);
  useEffect(() => {
    if (!visible || !reads) return undefined;
    const look = () => { desk.load(); };
    look();
    const timer = setInterval(look, WEEK_POLL_MS);
    return () => clearInterval(timer);
  }, [visible, reads]);
  return state;
}
