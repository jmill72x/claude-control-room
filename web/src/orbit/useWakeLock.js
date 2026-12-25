import { useCallback, useEffect, useRef, useState } from 'react';
import { createWakeLock } from '../lib/orbit/wake-lock.js';

// Keeps the screen awake while the part that uses it is on the page (lib/orbit/wake-lock.js has the
// rules). `state` is 'on', 'none' or 'asking'; `can` is whether this browser has such a lock at all;
// `ask()` asks for one inside the tap that calls it, and resolves to whether it is on. Nothing is
// asked for anywhere else.
const has = () => typeof navigator.wakeLock?.request === 'function';
export function useWakeLock() {
  const [state, setState] = useState('asking');
  const ctlRef = useRef(null);
  useEffect(() => {
    const ctl = createWakeLock({ request: has() ? () => navigator.wakeLock.request('screen') : null, shown: () => document.visibilityState === 'visible', onState: setState });
    ctlRef.current = ctl;
    const seen = () => { if (document.visibilityState === 'visible') ctl.seen(); };
    ctl.start();
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('pageshow', seen);
    return () => {
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('pageshow', seen);
      ctl.stop();
    };
  }, []);
  const ask = useCallback(() => ctlRef.current?.tapped() ?? Promise.resolve(false), []);
  return { state, can: has(), ask };
}
