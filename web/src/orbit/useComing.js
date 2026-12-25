import { useEffect, useSyncExternalStore } from 'react';
import { useVisible } from './useUnseen.js';
import { run } from './deviceCheck.js';
import { createComingDesk, COMING_POLL_MS, COMING_TIMEOUT_MS } from '../lib/orbit/coming.js';

// The line that a tap is coming (lib/orbit/coming.js has the rules), over
// server/lib/coming-routes.mjs. One for the page, drawn in two places. Read while one of them is on
// screen: at once, every 20 s, and as soon as the open cards change, since a card that opens ends it.
// Silent while "Check this iPhone" runs, as inHand.js is.
const ask = async init => {
  const res = await fetch('/api/coming', { cache: 'no-store', signal: AbortSignal.timeout(COMING_TIMEOUT_MS), ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, body });
  return body;
};
const heard = new Set();
const desk = createComingDesk({
  api: { read: () => ask(), hour: body => ask({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) },
  onState: () => { for (const fn of heard) fn(); },
  quiet: () => !['idle', 'done'].includes(run.get().phase)
});
const subscribe = fn => { heard.add(fn); return () => heard.delete(fn); };

// `cards` is the open cards' keys, as one string.
export function useComing(cards) {
  const visible = useVisible();
  const state = useSyncExternalStore(subscribe, desk.get);
  useEffect(() => {
    if (!visible) return undefined;
    const look = () => { desk.load(); };
    look();
    const timer = setInterval(look, COMING_POLL_MS);
    return () => clearInterval(timer);
  }, [visible, cards]);
  return { state, hour: desk.hour, undo: desk.undo };
}
