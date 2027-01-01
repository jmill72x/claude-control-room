import { useCallback, useEffect, useRef, useState } from 'react';
import { attachmentBytes } from './chatApi.js';
import { isStandalone } from './pushApi.js';
import { deviceKind } from '../lib/orbit/device-check.js';
import { canHand, HAND_MS, HAND_SAYS, handOver, wayOut } from '../lib/orbit/sent-file.js';

// How a file of a message leaves this page: 'link', 'share' or 'none' (lib/orbit/sent-file.js).
export const wayFor = a => wayOut({ kind: deviceKind(window.navigator), standalone: isStandalone(), can: canHand(window.navigator, window.File, a) });

// A tap that gives the file to the system's share sheet: `tap`, what it says meanwhile (`said`, or null), and `stop`,
// which ends one still on its way. `bytes` when the page has the file already.
export function useHand(a, bytes = null) {
  const [kept, setKept] = useState(null); // { state, file }: what the last tap came to
  const going = useRef(null);
  const stop = useCallback(() => { going.current?.abort(); going.current = null; setKept(null); }, []);
  useEffect(() => () => going.current?.abort(), []);
  useEffect(() => {
    const ms = HAND_MS[kept?.state];
    if (ms === undefined) return undefined;
    const t = setTimeout(() => setKept(null), ms);
    return () => clearTimeout(t);
  }, [kept]);
  const tap = async () => {
    if (kept?.state === 'getting') return;
    const mine = new AbortController(), held = kept?.file ?? null;
    going.current = mine;
    const say = r => { if (going.current === mine) setKept(r); };
    if (held === null) say({ state: 'getting', file: null });
    say(await handOver({
      nav: window.navigator, File: window.File, a, held, over: mine.signal, onSheet: () => say(null),
      read: async () => bytes ?? attachmentBytes(a.id, { over: mine.signal, ms: 60_000 })
    }));
  };
  return { said: kept === null ? null : HAND_SAYS[kept.state], tap, stop };
}
