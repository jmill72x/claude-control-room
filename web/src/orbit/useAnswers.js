import { useEffect, useMemo, useRef, useState } from 'react';
import { getAnswers, sendAnswer, sendPutOff } from './answersApi.js';
import { useVisible } from './useUnseen.js';
import { holdReload } from './buildWatch.js';
import { cardWords } from '../lib/orbit/build.js';
import { createAnswerDesk,questionsOf, NO_ANSWERS, ANSWERS_POLL_MS } from '../lib/orbit/answers.js';

// Answers on the Needs you cards (src/lib/orbit/answers.js has the rules). Made in OrbitApp,
// so words typed on a card stay while another tab is open. It reads which asks are answered
// when the Overview or Chat shows, every 30 s while it stays in view, and when the page, its window
// or the network comes back: that is how a second device's card turns to "Answered". It
// sends through the chat's own route and never opens the chat's stream, which would tell
// the server this device is looking at the chat and stop its pushes. `items` is the board's
// list; `onChanged` reads the board again when the server says a question changed.
// `at` is the tab he is on: a change of it reads at once.
export function useAnswers({ active, at, items, onChanged }) {
  const visible = useVisible();
  const [state, setState] = useState(NO_ANSWERS);
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;
  const deskRef = useRef(null);
  deskRef.current ??= createAnswerDesk({ api: { list: getAnswers, send: sendAnswer, putOff: sendPutOff }, onState: setState, onChanged: () => changedRef.current?.() });
  const desk = deskRef.current;
  // Words typed on a card are in this page alone: a new build waits for them, and so does the device check.
  const words = cardWords(state);
  useEffect(() => { holdReload('answers', words); return () => holdReload('answers', false); }, [words]);

  // What is held for Undo goes before the page is out of sight, where its timer may never run: straight
  // from the event, since a phone may stop the page before React draws again.
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === 'hidden') desk.flushDrops(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', desk.flushDrops);
    return () => { document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', desk.flushDrops); };
  }, [desk]);

  const questions = useMemo(() => questionsOf(items), [items]);
  useEffect(() => { desk.setQuestions(questions); }, [desk, questions]);
  useEffect(() => {
    if (!active || !visible) return undefined;
    desk.load();
    const look = () => desk.load();
    const timer = setInterval(look, ANSWERS_POLL_MS);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    return () => { clearInterval(timer); window.removeEventListener('focus', look); window.removeEventListener('online', look); };
  }, [desk, active, visible, at]);

  return useMemo(() => ({ state, setDraft: desk.setDraft, send: desk.send, discard: desk.discard, hold: desk.hold, again: desk.again, keepAnswer: desk.keepAnswer, notNow: desk.notNow, bringBack: desk.bringBack, drop: desk.drop, undoDrop: desk.undoDrop }), [desk, state]);
}
