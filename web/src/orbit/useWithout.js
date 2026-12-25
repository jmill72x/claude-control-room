import { useCallback, useEffect, useRef, useState } from 'react';
import { WITHOUT_POLL_MS } from '../lib/orbit/without.js';

// What went without him today (GET /api/without; lib/orbit/without.js), read while the page is in
// view. The device cookie goes by itself. A refusal (not paired, switched off, a server without it)
// takes the line away; a stumble keeps what was read, which stands under its own time. An answer
// that was overtaken by a later one is dropped, so one asked for before a Stop never undoes it.
// load() gives what it read, or null when the page did not take it.
const NONE = { answer: null, receivedAt: 0 };

export function useWithout() {
  const [read, setRead] = useState(NONE);
  const turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const res = await fetch('/api/without', { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
      const answer = res.ok ? await res.json() : null;
      if (mine === turn.current && (res.ok || [401, 403, 404].includes(res.status))) setRead({ answer, receivedAt: Date.now() });
      return mine === turn.current ? answer : null;
    } catch { return null; /* kept as it was */ }
  }, []);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') load(); };
    look();
    const timer = setInterval(look, WITHOUT_POLL_MS);
    document.addEventListener('visibilitychange', look);
    return () => { turn.current++; clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [load]);
  return { ...read, load };
}
