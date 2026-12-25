import { useCallback, useEffect, useRef, useState } from 'react';
import { getSince } from './sinceApi.js';
import { useVisible } from './useUnseen.js';
import { HERE_KEY, AGAIN_MS, parseHere, hereAt, closed, serverNow } from '../lib/orbit/since.js';

// When he was last here, on this device, and the counts since then (lib/orbit/since.js; board
// f2de89a1). The mark is in this browser's storage alone; where storage fails, in memory for
// the visit. The counts are read once for a stretch away, and again each minute only while
// some of them could not be checked: a strip that said nothing doesn't come up later.
let memory = null;
function readMark() {
  try { return parseHere(window.localStorage.getItem(HERE_KEY)); } catch { return memory; }
}
function writeMark(mark) {
  memory = mark;
  try { window.localStorage.setItem(HERE_KEY, JSON.stringify(mark)); } catch { /* memory only */ }
}
export const HERE_EVENTS =['pointerdown', 'pointermove', 'touchstart', 'wheel', 'keydown'];
const NOTHING = { from: null, answer: null, failed: false };

export function useSince({ serverTime, receivedAt }) {
  const visible = useVisible();
  const [from, setFrom] = useState(null);
  const [read, setRead] = useState(NOTHING);
  const time = useRef(null);
  time.current = { serverTime, receivedAt };

  // He is here now. The mark is read each time, not kept: another tab may have moved it. A
  // look a second is enough for a finger that moves (`e`, an event of his).
  const looked = useRef(0);
  const here = useCallback(e => {
    if (e && Math.abs(Date.now() - looked.current) < 1000) return;
    looked.current = Date.now();
    const now = serverNow({ ...time.current, now: Date.now() });
    if (now === null || document.visibilityState !== 'visible') return;
    const mark = readMark();
    const next = hereAt(mark, now);
    if (next !== mark) writeMark(next);
    setFrom(next.from);
  }, []);
  const ready = serverTime !== null && receivedAt !== null;
  useEffect(() => { if (ready && visible) here(); }, [ready, visible, here]);
  useEffect(() => {
    if (!ready) return undefined;
    for (const e of HERE_EVENTS) window.addEventListener(e, here, { passive: true, capture: true });
    // Another tab closed the strip, or came to a new stretch.
    const onStorage = e => { if (e.key === HERE_KEY || e.key === null) setFrom(readMark()?.from ?? null); };
    window.addEventListener('storage', onStorage);
    return () => {
      for (const e of HERE_EVENTS) window.removeEventListener(e, here, { capture: true });
      window.removeEventListener('storage', onStorage);
    };
  }, [ready, here]);

  const [turn, setTurn] = useState(0); // Try again
  useEffect(() => {
    if (from === null || !visible) return undefined;
    let alive = true;
    let timer = null;
    const load = async () => {
      let again = true;
      try {
        const answer = await getSince(from);
        if (!alive) return;
        setRead({ from, answer, failed: false });
        again = Object.values(answer).some(p => p?.state === 'unread');
      } catch (err) {
        if (!alive) return;
        // Not a paired device, not him, or a server from before this: nothing to show here.
        again = ![401, 403, 404].includes(err?.status);
        setRead(was => ({ from, answer: again && was.from === from ? was.answer : null, failed: again }));
      }
      if (again) timer = setTimeout(load, AGAIN_MS);
    };
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [from, visible, turn]);

  const close = useCallback(() => {
    const mark = readMark();
    if (mark !== null) writeMark(closed(mark));
    setFrom(null);
  }, []);
  const again = useCallback(() => setTurn(n => n + 1), []);
  return { ...(read.from === from ? read : NOTHING), from, close, again };
}
