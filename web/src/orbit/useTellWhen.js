import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AnswersError } from './answersApi.js';
import { useVisible } from './useUnseen.js';
import { createBellDesk, NO_BELLS, BELLS_POLL_MS, BELLS_TIMEOUT_MS } from '../lib/orbit/tell-when.js';

// The bells (src/lib/orbit/tell-when.js has the rules), over server/lib/tell-when-routes.mjs. Made
// once in OrbitApp and drawn in three places by Bell.jsx, so a context: no tab hands it down. Read
// when a tab that has bells shows, every 30 s while it stays in view, and when the window or the
// network comes back, which is how one set or undone on another device shows here.
const ask = async init => {
  const res = await fetch('/api/tell-when', { cache: 'no-store', signal: AbortSignal.timeout(BELLS_TIMEOUT_MS), ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AnswersError(res.status, body?.error ?? `HTTP ${res.status}`, body);
  return body;
};
const api = { list: () => ask(), send: body => ask({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) };

const BellContext = createContext(null);
export const BellProvider = BellContext.Provider;
export const useBells = () => useContext(BellContext);

// `at` is the tab he is on: a change of it reads at once.
export function useTellWhen({ active, at }) {
  const visible = useVisible();
  const [state, setState] = useState(NO_BELLS);
  const deskRef = useRef(null);
  deskRef.current ??= createBellDesk({ api, onState: setState });
  const desk = deskRef.current;
  useEffect(() => {
    if (!active || !visible) return undefined;
    const look = () => { desk.load(); };
    look();
    const timer = setInterval(look, BELLS_POLL_MS);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    return () => { clearInterval(timer); window.removeEventListener('focus', look); window.removeEventListener('online', look); };
  }, [desk, active, visible, at]);
  return useMemo(() => ({ state, tap: desk.tap }), [desk, state]);
}
