import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { createUnopened, OPEN_KEY, UNOPENED_ON } from '../lib/orbit/unopened.js';
import { panelOf } from '../lib/orbit/used.js';
import { useFold } from './useFold.js';

// The panels that stand folded on the Overview (lib/orbit/unopened.js has the rules), over the count's own
// route (server/lib/used-routes.mjs). One for the page.
const heard = new Set();
const desk = createUnopened({
  read: async () => {
    const res = await fetch('/api/used', { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json();
  },
  store: () => globalThis.localStorage,
  onState: () => { for (const fn of heard) fn(); }
});
const subscribe = fn => { heard.add(fn); return () => heard.delete(fn); };
// A way to a panel ("Show what is running", a line of Since you were last here): it comes out first.
export const bringOut = desk.bring;

const TOUCHES = ['pointerdown', 'wheel', 'keydown'];

// `here`: the panels drawn at present. It gives back those that go under the line, their first day, and
// whether this device has the line open.
export function useUnopened(here) {
  const { plan, out } = useSyncExternalStore(subscribe, desk.get);
  const [open, setOpen] = useFold(OPEN_KEY);
  // Before the first paint, so that what is known already folds without a jump.
  useLayoutEffect(() => { desk.arrive(); return desk.leave; }, []);
  useEffect(() => {
    if (!UNOPENED_ON) return undefined;
    const seen = () => { if (document.visibilityState === 'visible') desk.show(); else desk.hide(); };
    const tap = e => { if (e.isTrusted) desk.tapped(panelOf(e.target)); };
    document.addEventListener('visibilitychange', seen);
    document.addEventListener('click', tap, { capture: true, passive: true });
    for (const t of TOUCHES) window.addEventListener(t, desk.touch, { capture: true, passive: true });
    return () => {
      document.removeEventListener('visibilitychange', seen);
      document.removeEventListener('click', tap, { capture: true });
      for (const t of TOUCHES) window.removeEventListener(t, desk.touch, { capture: true });
    };
  }, []);
  const keys = (plan?.keys ?? []).filter(k => here.includes(k) && !out.includes(k));
  return { keys, since: plan?.since ?? null, open, toggle: () => { if (open) desk.folded(); setOpen(!open); } };
}
