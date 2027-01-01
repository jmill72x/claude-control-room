import { useCallback, useEffect, useRef, useState } from 'react';
import { attachmentBytes } from './chatApi.js';
import { isStandalone } from './pushApi.js';
import { deviceKind } from '../lib/orbit/device-check.js';
import { beginHand, canHand, HAND_MS, HAND_SAYS, handOver, ownLink, wayOut } from '../lib/orbit/sent-file.js';

const device = () => ({ kind: deviceKind(window.navigator), standalone: isStandalone() });
// How a file of a message leaves this page: 'link', 'share' or 'none' (lib/orbit/sent-file.js).
export const wayFor = a => wayOut({ ...device(), can: canHand(window.navigator, window.File, a) });
// Whether a link goes to this page's own address in the app that has no way back from it: then it is only text (Markdown.jsx).
export const strands = href => ownLink(href, { ...device(), host: window.location.host });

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
  const tap = async e => {
    if (kept?.state === 'getting') return;
    const mine = new AbortController(), held = kept?.file ?? null;
    const hand = beginHand({ view: window, own: e.currentTarget, stop, over: mine.signal });
    going.current = mine;
    const say = r => { if (going.current === mine) setKept(r); };
    if (held === null) say({ state: 'getting', file: null });
    say(await handOver({
      nav: window.navigator, File: window.File, a, held, over: mine.signal, late: hand.late, onSheet: () => { hand.end(); say(null); },
      read: async () => bytes ?? attachmentBytes(a.id, { over: mine.signal, ms: 60_000 })
    }));
    hand.end();
  };
  return { said: kept === null ? null : HAND_SAYS[kept.state], tap, stop };
}
