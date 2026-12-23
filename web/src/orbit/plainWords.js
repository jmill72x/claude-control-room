import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AnswersError, sendAnswer } from './answersApi.js';
import { useVisible } from './useUnseen.js';
import { itemText } from '../lib/orbit/ask-about.js';
import { sha256Hex } from '../lib/orbit/chat.js';
import { createPlainDesk, plainKey, PLAIN_POLL_MS, PLAIN_TIMEOUT_MS, PLAIN_WAIT_POLL_MS } from '../lib/orbit/plain-words.js';

// In plain words (lib/orbit/plain-words.js has the rules), over server/lib/refs-routes.mjs and the
// chat's own send. What was read of an item stays in the page's memory, so a card opened again has
// its explanation at once.
const get = async (id, shown) => {
  const res = await fetch(`/api/refs/item/${id}/plain?shown=${shown}`, { cache: 'no-store', signal: AbortSignal.timeout(PLAIN_TIMEOUT_MS) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new AnswersError(res.status, body?.error ?? `HTTP ${res.status}`, body);
  return body;
};
export const desk = createPlainDesk({ api: { get, send: sendAnswer }, hash: s => sha256Hex(s), online: () => navigator.onLine !== false });

// An open card's item: read when it opens, when its words or its lane change, when the page or the
// network comes back, and every 30 s, or 10 while an answer is awaited.
export function usePlain(item) {
  const key = plainKey(item);
  const entry = useSyncExternalStore(desk.subscribe, () => desk.get(key), () => null);
  const visible = useVisible();
  const itemRef = useRef(item);
  itemRef.current = item;
  const reads = `${itemText(item)}${item.lane}`;
  const waits = entry?.said.asked?.again === false;
  useEffect(() => {
    if (key === null || !visible) return undefined;
    const look = () => { desk.load(itemRef.current); };
    look();
    const timer = setInterval(look, waits ? PLAIN_WAIT_POLL_MS : PLAIN_POLL_MS);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    return () => { clearInterval(timer); window.removeEventListener('focus', look); window.removeEventListener('online', look); };
  }, [key, reads, visible, waits]);
  return entry;
}
