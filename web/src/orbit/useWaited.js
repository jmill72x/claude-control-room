import { useEffect, useState } from 'react';
import { NO_WAITED, WAITED_TIMEOUT_MS, readWaited } from '../lib/orbit/waited.js';

// What has waited a day (lib/orbit/waited.js): read when Needs you is drawn, and again when the
// page comes back into view. Never on a timer: its line sits in a card's head, and a line that
// appears while he reads would move the buttons under his finger. A read that fails keeps what
// was known; a device that may not read it gets none. The device cookie goes by itself.
export function useWaited() {
  const [waited, setWaited] = useState(NO_WAITED);
  useEffect(() => {
    let over = false;
    const load = async () => {
      try {
        const res = await fetch('/api/waited', { cache: 'no-store', signal: AbortSignal.timeout(WAITED_TIMEOUT_MS) });
        const body = res.ok ? await res.json().catch(() => null) : null;
        if (!over && (res.ok || [401, 403, 404].includes(res.status))) setWaited(readWaited(body));
      } catch { /* kept as it was */ }
    };
    load();
    const look = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', look);
    return () => { over = true; document.removeEventListener('visibilitychange', look); };
  }, []);
  return waited;
}
