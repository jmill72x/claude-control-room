import { useEffect, useSyncExternalStore } from 'react';
import { useVisible } from './useUnseen.js';
import { createReadyDesk, READY_POLL_MS, READY_TIMEOUT_MS } from '../lib/orbit/ready.js';

// The builds that are ready to start (lib/orbit/ready.js has the rules), over
// server/lib/ready-routes.mjs. One for the page. Read while it is on screen: at once and once a
// minute, and just after a tap's wait is over. The device cookie goes by itself (same origin).
const ask = async init => {
  const res = await fetch('/api/ready', { cache: 'no-store', signal: AbortSignal.timeout(READY_TIMEOUT_MS), ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, body });
  return body;
};
const heard = new Set();
// Right after its row in Switches changed: the list comes or goes now, not at the next look.
export const askReadyAgain = () => desk.again();
const desk = createReadyDesk({
  api: { read: () => ask(), send: body => ask({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) },
  onState: () => { for (const fn of heard) fn(); }
});
const subscribe = fn => { heard.add(fn); return () => heard.delete(fn); };

export function useReady() {
  const visible = useVisible();
  const state = useSyncExternalStore(subscribe, desk.get);
  useEffect(() => {
    if (!visible) return undefined;
    const look = () => { desk.load(); };
    look();
    const timer = setInterval(look, READY_POLL_MS);
    return () => clearInterval(timer);
  }, [visible]);
  return { state, yes: desk.yes, no: desk.no, undo: desk.undo, plan: desk.plan, undoPlan: desk.undoPlan };
}
