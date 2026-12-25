import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVisible } from './useUnseen.js';
import { isStandalone } from './pushApi.js';
import { cleanTried, tryDevice, triedWords } from '../lib/orbit/try-once.js';
import { cleanUsed, withSaid } from '../lib/orbit/proven.js';
import { saidHere } from './proven.js';

// What he said of the new things to try (lib/orbit/try-once.js has the rules), over
// server/lib/tried-routes.mjs. Made in OrbitApp, so the fold and the rows are as he left them when
// Show me took him to another tab. Read once each time the Overview or Chat comes into view (`at`:
// also on the way from one to the other) and never on a timer: nothing here can come up while he is
// reading. `read` is true once this visit's own read has answered.
const TIMEOUT_MS = 15_000;
const ask = async init => {
  const res = await fetch('/api/tried', { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(body?.error ?? `HTTP ${res.status}`), { status: res.status, body });
  return body;
};

export function useTried({ active, at = null }) {
  const visible = useVisible();
  const shown = active && visible;
  const [tried, setTried] = useState(null);
  // Where he has used the things (lib/orbit/proven.js): taken with a read alone, so no row grows by a
  // line under his finger when he taps another.
  const [used, setUsed] = useState(null);
  const [read, setRead] = useState(false);
  const [held, setHeld] = useState([]);   // the rows answered on this visit
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null); // the row whose tap is on its way
  const [note, setNote] = useState(null); // { id, words }: a tap that did not go
  const [on] = useState(() => tryDevice(window.navigator));
  const [app] = useState(() => isStandalone());
  // Of a read and a tap that cross, the later one asked counts.
  const turn = useRef(0);
  const flying = useRef(false);

  useEffect(() => {
    if (!shown || on === null) return undefined;
    turn.current += 1;
    const mine = turn.current;
    ask().then(body => { if (mine === turn.current) { setTried(cleanTried(body)); setUsed(withSaid(cleanUsed(body), on, saidHere())); setRead(true); } }, err => {
      // Not paired, not him, or a server from before this: nothing to show. Else as it was.
      if (mine === turn.current && [401, 403, 404].includes(err?.status)) setTried(null);
    });
    // The next visit starts without what he answered on this one.
    return () => { setHeld([]); setNote(null); setRead(false); };
  }, [shown, on, at]);

  // Whether it was saved.
  const tap = useCallback(async (id, did) => {
    if (flying.current) return false;
    flying.current = true;
    turn.current += 1;
    setBusy(id);
    setNote(null);
    try {
      const rows = cleanTried(await ask({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ row: id, on, did }) }));
      if (rows !== null) setTried(rows);
      setHeld(ids => (did === 'undo' ? ids.filter(x => x !== id) : [...ids.filter(x => x !== id), id]));
      return true;
    } catch (err) {
      if (err?.status === 401) setTried(null);
      const rows = cleanTried(err?.body);
      if (rows !== null) setTried(rows);
      setNote({ id, words: triedWords(err, navigator.onLine) });
      return false;
    } finally {
      flying.current = false;
      setBusy(null);
    }
  }, [on]);

  return useMemo(() => ({ tried, used, read, held, open, setOpen, busy, note, on, app, tap }), [tried, used, read, held, open, busy, note, on, app, tap]);
}
