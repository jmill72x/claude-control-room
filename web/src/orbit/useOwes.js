import { useEffect, useSyncExternalStore } from 'react';
import { useVisible } from './useUnseen.js';
import { run } from './deviceCheck.js';
import { createOwesDesk, OWES_POLL_MS, OWES_TIMEOUT_MS } from '../lib/orbit/owes.js';

// What Jarvis owes the owner (lib/orbit/owes.js has the rules), over server/lib/owes-routes.mjs. One for
// the page, drawn in two places. Read at once and every minute while one of them is on screen, and silent
// while "Check this iPhone" runs, as useComing.js is.
const heard = new Set();
const desk = createOwesDesk({
  read: async () => {
    const res = await fetch('/api/owes', { cache: 'no-store', signal: AbortSignal.timeout(OWES_TIMEOUT_MS) });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json();
  },
  onState: () => { for (const fn of heard) fn(); },
  quiet: () => !['idle', 'done'].includes(run.get().phase)
});
const subscribe = fn => { heard.add(fn); return () => heard.delete(fn); };

// `reads`: this place asks for it; the other one only draws what came.
export function useOwes({ reads = false } = {}) {
  const visible = useVisible();
  const state = useSyncExternalStore(subscribe, desk.get);
  useEffect(() => {
    if (!visible || !reads) return undefined;
    const look = () => { desk.load(); };
    look();
    const timer = setInterval(look, OWES_POLL_MS);
    return () => clearInterval(timer);
  }, [visible, reads]);
  return state;
}
