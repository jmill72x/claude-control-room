import { useEffect, useState } from 'react';
import { createWakeLock } from '../lib/orbit/wake-lock.js';

// Keeps the screen awake while the part that uses it is on the page (lib/orbit/wake-lock.js has the
// rules). 'on', 'none' or 'asking'. Nothing is asked for anywhere else.
export function useWakeLock() {
  const [state, setState] = useState('asking');
  useEffect(() => {
    const api = navigator.wakeLock;
    const ctl = createWakeLock({ request: typeof api?.request === 'function' ? () => api.request('screen') : null, shown: () => document.visibilityState === 'visible', onState: setState });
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
  return state;
}
