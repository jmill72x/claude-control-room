import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { holdTaps } from '../lib/orbit/after-close.js';
import { throughLabel, throughList } from '../lib/orbit/go-through.js';
import { lastSeq } from '../lib/orbit/chat.js';
import { needsOf } from '../lib/orbit/needs.js';
import { placeFilter } from '../lib/orbit/places.js';
import { RUN_MIN, closeRun, startRun } from '../lib/orbit/question-run.js';
import { tried } from './faults.js';

// "Go through them" (lib/orbit/go-through.js): the run over the Chat, made once in OrbitApp. The button in
// a message (GoThere.jsx) finds it by its context, so Chat hands nothing down. The Chat stays drawn
// under it, with its draft, and he comes back to the message he left from.
const ThroughContext = createContext(null);
export const ThroughProvider = ThroughContext.Provider;
export const useThrough = () => useContext(ThroughContext);

const MINUTE = 60 * 1000;

// `on` while the Chat is the tab. `onNeeds` opens Needs you, at the place when its one question waits there
// and as it is otherwise (null). The cards are Needs you's own
// (needs.js), worked out for a new board, a new answer and each minute, not each second.
// `messages` is the thread's, for the line that a new one is there.
export function useGoThrough({ on, messages, board, answers, reminders, roster, since, now, onNeeds }) {
  const [at, setAt] = useState(null); // { place, run, since } while it is on the screen
  const from = useRef(null);          // the button he tapped, and where it stood
  const last = useRef(null);          // the run before: what he skipped in it comes last in the next
  const minute = Math.floor(now / MINUTE) * MINUTE;
  const { todos, loaded, error, readAt } = board;
  const needs = useMemo(
    () => (on && loaded ? tried('sheet', () => needsOf({ board: { todos, loaded, error, readAt }, answers: { state: answers }, reminders: { state: reminders }, roster, since, now: minute }), null) : null),
    [on, todos, loaded, error, readAt, answers, reminders, roster, since, minute]
  );
  const listOf = place => (needs === null || answers.can !== true ? null : throughList(needs.cards, place, { answers, now: minute }));

  const close = () => { if (at === null) return; holdTaps(); last.current = closeRun(at.run); setAt(null); };
  const open = (place, button) => {
    const list = listOf(place);
    if (list === null || list.open.length < RUN_MIN) { onNeeds(list?.open.length > 0 ? placeFilter(place) : null); return; }
    from.current = { button, top: button.getBoundingClientRect().top };
    setAt({ place, run: startRun(last.current, list.open), since: lastSeq(messages) });
  };
  // His answers are chat messages too, and the thread went on to them under the run: back to where
  // the button stood on the screen.
  const up = at !== null;
  useLayoutEffect(() => {
    const was = from.current;
    if (up || was === null) return;
    from.current = null;
    if (!was.button.isConnected) return;
    window.scrollBy({ top: was.button.getBoundingClientRect().top - was.top, behavior: 'instant' });
    was.button.focus({ preventScroll: true });
  }, [up]);
  // Another tab, a tapped notification, or the needs that can't be worked out: it is over.
  const shut = useRef(close);
  shut.current = close;
  const gone = up && (!on || needs === null);
  useEffect(() => { if (gone) shut.current(); }, [gone]);
  useEffect(() => {
    if (!up) return undefined;
    const end = () => shut.current();
    const onMessage = e => { if (/^open-/.test(String(e.data?.type))) end(); };
    const worker = navigator.serviceWorker;
    window.addEventListener('hashchange', end);
    worker?.addEventListener('message', onMessage);
    return () => { window.removeEventListener('hashchange', end); worker?.removeEventListener('message', onMessage); };
  }, [up]);

  // `listNow` is worked out as the run is drawn (GoThrough.jsx), within the sheets' net.
  return { at: gone ? null : at, needs, messages, listNow: () => throughList(needs.cards, at.place, { answers, now: minute }), setAt, open, close, label: place => throughLabel(place, listOf(place)?.open.length ?? null) };
}
