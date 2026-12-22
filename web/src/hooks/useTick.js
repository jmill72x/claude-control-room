import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { tick } from '../lib/orbit/awake.js';

export function useTick(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

// The same clock with `since`: when this page last came back, into view or from a sleep. Both
// change in one step, so nothing is drawn with the new time and the old `since`; and at once as the
// page comes into view, before it is painted with what was true when it went.
export function useClock(ms = 1000) {
  const [clock, setClock] = useState(() => { const now = Date.now(); return { now, since: now }; });
  useEffect(() => {
    const step = shown => setClock(was => tick(was, Date.now(), shown));
    // Drawn in the event itself: left to React's own time, a frame of the old words could show.
    const onShow = () => { if (document.visibilityState === 'visible') flushSync(() => step(true)); };
    const id = setInterval(() => step(false), ms);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('pageshow', onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('pageshow', onShow);
    };
  }, [ms]);
  return clock;
}
