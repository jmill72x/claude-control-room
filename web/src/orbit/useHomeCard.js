import { useEffect, useMemo, useRef, useState } from 'react';
import { pairStatus, chatStatus, answerPermission } from './chatApi.js';
import { useVisible } from './useUnseen.js';
import { createHomeCard, NO_CARD } from '../lib/orbit/home-card.js';

// The open approval card on the Overview (src/lib/orbit/home-card.js has the rules and
// the timing). It asks only while the Overview is in view (`active`, the page visible),
// at once on coming back and when the network returns, and never opens the chat's stream:
// that would tell the server this device is looking at the chat, and stop its pushes.
// `waits` is the dashboard's approvalWaits; `onAnswered` reloads the dashboard. What it
// returns is what PermissionCard needs of a chat (`verdict`, `dismissPermission`,
// `device`) and the `state` the card is drawn from.
export function useHomeCard({ active, waits, onAnswered }) {
  const visible = useVisible();
  const [state, setState] = useState(NO_CARD);
  const answeredRef = useRef(onAnswered);
  answeredRef.current = onAnswered;
  const ctlRef = useRef(null);
  ctlRef.current ??= createHomeCard({ api: { pairStatus, chatStatus, answerPermission }, onState: setState, onAnswered: () => answeredRef.current?.() });
  const ctl = ctlRef.current;

  useEffect(() => { ctl.setWaits(waits); }, [ctl, waits]);
  useEffect(() => { if (!active) ctl.reset(); }, [ctl, active]);
  useEffect(() => {
    if (!active || !visible) return undefined;
    ctl.start();
    const again = () => ctl.start();
    window.addEventListener('online', again);
    return () => { window.removeEventListener('online', again); ctl.stop(); };
  }, [ctl, active, visible]);

  return useMemo(() => ({ state, device: state.device, verdict: ctl.verdict, dismissPermission: ctl.dismiss, readAgain: ctl.again }), [ctl, state]);
}
