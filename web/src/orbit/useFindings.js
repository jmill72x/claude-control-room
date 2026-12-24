import { useEffect, useMemo, useRef, useState } from 'react';
import { getFindings, sendFinding } from './findingsApi.js';
import { useVisible } from './useUnseen.js';
import { holdReload } from './buildWatch.js';
import { cardWords } from '../lib/orbit/build.js';
import { createFindingsDesk,NO_FINDINGS, FINDINGS_POLL_MS } from '../lib/orbit/findings.js';

// What Jarvis found, on the failure cards (src/lib/orbit/findings.js has the rules). Made in
// OrbitApp, so words typed on a card stay while another tab is open. Read when the Overview
// shows, every 30 s while it stays in view, and when the window or the network comes back.
// Like useAnswers, it never opens the chat's stream, which would stop this device's pushes.
export function useFindings({ active, onChanged }) {
  const visible = useVisible();
  const [state, setState] = useState(NO_FINDINGS);
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;
  const deskRef = useRef(null);
  deskRef.current ??= createFindingsDesk({ api: { list: getFindings, send: sendFinding }, onState: setState, onChanged: () => changedRef.current?.() });
  const desk = deskRef.current;
  // As in useAnswers: words typed on a card hold a new build back.
  const words = cardWords(state);
  useEffect(() => { holdReload('findings', words); return () => holdReload('findings', false); }, [words]);

  useEffect(() => {
    if (!active || !visible) return undefined;
    desk.load();
    const look = () => desk.load();
    const timer = setInterval(look, FINDINGS_POLL_MS);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    return () => { clearInterval(timer); window.removeEventListener('focus', look); window.removeEventListener('online', look); };
  }, [desk, active, visible]);

  return useMemo(() => ({ state, setDraft: desk.setDraft, send: desk.send, discard: desk.discard, hold: desk.hold }), [desk, state]);
}
