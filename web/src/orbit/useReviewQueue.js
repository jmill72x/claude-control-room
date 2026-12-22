import { useCallback, useEffect, useRef, useState } from 'react';
import { getReviewQueue } from './reviewApi.js';
import { NO_POSTS, applyPosts, applyPostsFailure, POSTS_POLL_MS } from '../lib/orbit/review-queue.js';

// The waiting drafts (lib/orbit/review-queue.js): read when the Overview shows, then once a
// minute while it stays in view, and again when the page or its window comes back, so a
// draft answered on the review page is gone by the time you are back here.
export function useReviewQueue({ active }) {
  const [state, setState] = useState(NO_POSTS);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const body = await getReviewQueue();
      setState(s => applyPosts(s, body));
    } catch (err) {
      setState(s => applyPostsFailure(s, err));
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    load();
    const look = () => { if (document.visibilityState === 'visible') load(); };
    const timer = setInterval(look, POSTS_POLL_MS);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); window.removeEventListener('focus', look); };
  }, [active, load]);

  return state;
}
