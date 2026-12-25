import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { sendChoice } from './chatApi.js';
import { sha256Hex } from '../lib/orbit/chat.js';
import { createChoiceDesk } from '../lib/orbit/chat-choices.js';

// "Answer here" (lib/orbit/chat-choices.js has the rules), over server/lib/chat-choices.mjs. One desk
// for the page: useChat.js hands it each status and clears it with the pairing.
export const choiceDesk = createChoiceDesk({ api: { tap: sendChoice, undo: sendChoice }, hash: s => sha256Hex(s), online: () => navigator.onLine !== false });
export const useChoiceDesk = () => useSyncExternalStore(choiceDesk.subscribe, choiceDesk.get, choiceDesk.get);

// Whether anything on the page has scrolled in the last `ms`, by his finger or by itself: a tap that
// stops the thread, or lands as it settles, presses nothing. `now()` asks at the tap itself.
export function useScrolled(ms) {
  const [on, setOn] = useState(false);
  const at = useRef(-Infinity);
  useEffect(() => {
    let timer = null;
    const onScroll = () => {
      at.current = performance.now();
      setOn(true);
      clearTimeout(timer);
      timer = setTimeout(() => setOn(false), ms);
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => { clearTimeout(timer); window.removeEventListener('scroll', onScroll, { capture: true }); };
  }, [ms]);
  return { on, now: () => performance.now() - at.current < ms };
}
