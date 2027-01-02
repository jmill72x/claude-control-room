import { useCallback, useEffect, useRef, useState } from 'react';
import { ARRIVE_MS, HAND_MS, endMove, followsEnd, goesToEnd, watchHand } from '../lib/orbit/chat.js';

// Where Chat's thread stands: at its end, or where he reads (the rules are in lib/orbit/chat.js).
// No JSX here, so that web/test/orbit-chat-newest.test.js can run it.

export const scroller = () => document.scrollingElement ?? document.documentElement;
export const distanceFromBottom = () => { const s = scroller(); return s.scrollHeight - s.scrollTop - window.innerHeight; };

// `caught`: the stream's first page is in (useChat.js). `named`: a link, a search result or a question leads to
// one message now. `newest`: he tapped an alert about a message, and onNewest() says that it is done.
export function useThreadEnd({ messages, caught, named, newest, onNewest, reduced }) {
  const wrap = useRef(null); // all that can grow: the thread, and the message box with its cards
  const first = useRef(true);
  const lastKey = useRef(null);
  // At the end, or on the way there: what grows under the last message (`onGrow`: the words and
  // buttons of one that failed) is then brought over the message box, which would cover it.
  const following = useRef(true);
  const lastTop = useRef(0);
  // Whether he left the end himself. While the thread arrives not every way up is his: a morning brief
  // opens at its top (BriefBubble.jsx), and what comes after it must still take him on.
  const gone = useRef(false);
  const arriving = useRef(goesToEnd({ why: 'open', named }));
  const hand = useRef(null);
  const onScroll = useCallback(() => {
    const top = scroller().scrollTop;
    following.current = followsEnd(following.current, { distance: distanceFromBottom(), up: top < lastTop.current });
    if (top !== lastTop.current && (!arriving.current || hand.current?.busy())) gone.current = !following.current;
    lastTop.current = top;
  }, []);
  useEffect(() => {
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [onScroll]);
  const toEnd = useCallback(behavior => {
    following.current = true;
    gone.current = false;
    window.scrollTo({ top: scroller().scrollHeight, behavior });
  }, []);
  const onGrow = useCallback(() => { if (!first.current && following.current) toEnd(reduced ? 'auto' : 'smooth'); }, [toEnd, reduced]);
  // For what comes in after the messages do and makes them longer: true if he is at the end, and stays there.
  const stayAtEnd = useCallback(() => { if (first.current || !following.current) return false; toEnd('auto'); return true; }, [toEnd]);

  // Arriving: he opened the Chat, came back to it or tapped an alert, and what came meanwhile is still on
  // its way into the page. Until it is in, whatever makes the thread longer takes him to its end again,
  // but never under his finger.
  const [arrival, setArrival] = useState(0);
  const again = useRef(null);
  const owed = useRef(false); // a new message waits for his finger to go
  // `message`: a new one is in, and not only something there that grew. `late`: this waited for his finger,
  // and goes on though the rest has arrived meanwhile.
  const follow = useCallback(({ message = false, first: opens = false, mine = false, late = false }) => {
    clearTimeout(again.current);
    onScroll(); // a scroll of this very moment is told only later
    const move = endMove({
      first: opens, mine, arriving: arriving.current || late, following: message ? !gone.current : following.current,
      distance: distanceFromBottom(), busy: hand.current?.busy() === true
    });
    owed.current = move === 'wait' && message;
    if (move === 'wait') again.current = setTimeout(() => follow({ message, late: true }), HAND_MS);
    else if (move !== null) toEnd(move === 'jump' || reduced ? 'auto' : 'smooth');
  }, [onScroll, toEnd, reduced]);
  useEffect(() => {
    hand.current = watchHand({ target: window });
    return () => { hand.current.stop(); clearTimeout(again.current); };
  }, []);
  const stay = useCallback(() => { arriving.current = false; clearTimeout(again.current); }, []);
  // Chat leads him to one message: he is there now, and nothing that grows or comes takes him to the end.
  const leaveEnd = useCallback(() => { following.current = false; gone.current = true; stay(); }, [stay]);
  const isNamed = useRef(named);
  isNamed.current = named;
  const arrive = useCallback((why, away) => {
    if (!goesToEnd({ why, away, following: !gone.current, named: isNamed.current })) { stay(); return; }
    arriving.current = true;
    setArrival(n => n + 1);
    // (Not from the top of a brief that opened there: only what is newer takes him on.)
    if (!first.current && (why === 'alert' || following.current || gone.current)) toEnd('auto');
  }, [stay, toEnd]);
  useEffect(() => {
    let left = null;
    const look = () => {
      if (document.visibilityState === 'hidden') { left ??= Date.now(); return; }
      if (left === null) return;
      const away = Date.now() - left;
      left = null;
      arrive('back', away);
    };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [arrive]);
  useEffect(() => { if (named) stay(); }, [named, stay]);
  useEffect(() => { if (newest) { arrive('alert'); onNewest?.(); } }, [newest, arrive, onNewest]);
  useEffect(() => {
    if (!caught) return undefined;
    const t = setTimeout(() => { arriving.current = false; }, ARRIVE_MS);
    return () => clearTimeout(t);
  }, [caught, arrival]);
  // Whatever it is that grows: a message, a picture, a video's box, a card over the message box.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(() => { if (arriving.current && !first.current) follow({ message: owed.current }); });
    sizes.observe(wrap.current);
    return () => sizes.disconnect();
  }, [follow]);

  // Follow the thread: on first load jump to the end; afterwards only while he arrives, when the
  // viewer was near the end, or sent the newest message themselves.
  useEffect(() => {
    const last = messages[messages.length - 1] ?? null;
    const key = last ? `${last.seq}:${last.clientId ?? ''}` : null;
    if (key === lastKey.current) return;
    const wasFirst = first.current;
    const mine = last?.from === 'jeff' && !Number.isInteger(last?.seq);
    lastKey.current = key;
    if (!last) return;
    first.current = false;
    follow({ message: true, first: wasFirst, mine });
  }, [messages, follow]);

  return { wrap, leaveEnd, onGrow, stayAtEnd };
}
