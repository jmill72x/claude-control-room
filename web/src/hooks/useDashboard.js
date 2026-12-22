import { useCallback, useEffect, useRef, useState } from 'react';
import { RETRY_MS } from '../lib/orbit/awake.js';

// The dashboard payload, polled; `refresh` asks for it now (after a write such
// as an acknowledgement, so the page shows the result without waiting a poll).
// `readAt` is when the read that brought this payload began.
export function useDashboard(intervalMs = 30000) {
  const [state, setState] = useState({ payload: null, error: null, receivedAt: null, readAt: null });
  const loadRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let retry = null;
    const load = async () => {
      const readAt = Date.now();
      clearTimeout(retry);
      try {
        const res = await fetch('/api/dashboard');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        // One that began before the read on screen, and came after it, is older news.
        if (!cancelled) setState(prev => (prev.readAt !== null && readAt < prev.readAt && prev.readAt <= Date.now() ? prev : { payload: data, error: null, receivedAt: Date.now(), readAt }));
      } catch (err) {
        // Keep the last payload: a failed poll makes panels stale, never blank.
        // But the error must reach the UI — a page still showing the last good
        // numbers while the server is gone is the exact lie this project exists
        // to prevent, so `error` is part of the returned state and App renders a
        // banner off it.
        if (cancelled) return;
        setState(prev => ({ ...prev, error: String(err.message) }));
        clearTimeout(retry);
        retry = setTimeout(() => { if (document.visibilityState === 'visible') load(); }, RETRY_MS);
      }
    };
    loadRef.current = load;
    load();
    const id = setInterval(load, intervalMs);
    return () => { cancelled = true; clearInterval(id); clearTimeout(retry); loadRef.current = null; };
  }, [intervalMs]);

  const refresh = useCallback(() => loadRef.current?.(), []);
  return { ...state, refresh };
}
