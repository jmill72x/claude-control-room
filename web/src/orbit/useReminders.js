import { useEffect, useMemo, useRef, useState } from 'react';
import { AnswersError } from './answersApi.js';
import { useVisible } from './useUnseen.js';
import { createReminderDesk, NO_REMINDERS, REMINDERS_POLL_MS, REMINDERS_TIMEOUT_MS } from '../lib/orbit/reminders.js';

// The reminders (src/lib/orbit/reminders.js has the rules), over server/lib/reminders-routes.mjs.
// Made in OrbitApp for the Overview, the Board and Chat: read when one of them shows, every 30 s while it
// stays in view, and when the page, its window or the network comes back, which is how one set, moved
// or cleared on another device shows here.
const ask = async init => {
  const res = await fetch('/api/reminders', { cache: 'no-store', signal: AbortSignal.timeout(REMINDERS_TIMEOUT_MS), ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AnswersError(res.status, body?.error ?? `HTTP ${res.status}`, body);
  return body;
};
const api = { list: () => ask(), send: body => ask({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) };

// `at` is the tab he is on: a change of it reads at once.
export function useReminders({ active, at }) {
  const visible = useVisible();
  const [state, setState] = useState(NO_REMINDERS);
  const deskRef = useRef(null);
  deskRef.current ??= createReminderDesk({ api, onState: setState });
  const desk = deskRef.current;
  useEffect(() => {
    if (!active || !visible) return undefined;
    desk.load();
    const look = () => { desk.load(); };
    const timer = setInterval(look, REMINDERS_POLL_MS);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    return () => { clearInterval(timer); window.removeEventListener('focus', look); window.removeEventListener('online', look); };
  }, [desk, active, visible, at]);
  return useMemo(() => ({ state, load: desk.load, look: desk.look, save: desk.save, end: desk.end, readLost: desk.readLost }), [desk, state]);
}
