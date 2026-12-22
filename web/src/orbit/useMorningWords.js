import { useEffect, useState } from 'react';
import { getMorningWords } from './feedApi.js';
import { WORDS_POLL_MS } from '../lib/orbit/morning.js';

// The words This morning's Listen button reads, fetched ahead of the tap: mobile Safari
// starts audio only inside it, so nothing may be asked for first. Read when the Overview
// opens, every minute while it is in view, and at once on coming back. A failed read keeps
// the last answer (its day is checked before it is used); a refusal drops it.
export function useMorningWords({ active }) {
  const [words, setWords] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const answer = await getMorningWords();
        if (alive) setWords(answer);
      } catch (err) { if (alive && (err?.status === 401 || err?.status === 403)) setWords(null); }
    };
    look();
    const timer = setInterval(look, WORDS_POLL_MS);
    document.addEventListener('visibilitychange', look);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [active]);
  return words;
}
