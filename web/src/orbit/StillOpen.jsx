// "Still open" (lib/orbit/still-open.js): Jarvis's question that went out of sight, as a row above the
// composer. Show goes to it, the cross puts it away on this device. It answers nothing. It stands in the block
// with the message box, which grows upwards, and never with an approval card there (chat-turn.js).
import { useLayoutEffect, useMemo, useState } from 'react';
import { SETTLE_MS } from '../lib/orbit/home-card.js';
import { CLOSE, SHOW, STILL_OPEN_KEY, askLine, drawnOn, openAsk, parseClosed, standing, wordsLine } from '../lib/orbit/still-open.js';
import { isAnswer } from '../lib/orbit/story-row.js';
import { useScrolled } from './chatChoices.js';
import { useDraft } from './chatDraft.js';
import { tried } from './faults.js';
import { Net } from './Net.jsx';
import { useHeld } from './useLeaving.js';
import { usePlace } from './usePlace.js';
import './still-open.css';

// (A browser that keeps nothing has it closed until the page is loaded again.)
let last = null;
const read = () => { try { return parseClosed(window.localStorage.getItem(STILL_OPEN_KEY)) ?? last; } catch { return last; } };
function keep(id) {
  last = id;
  try { window.localStorage.setItem(STILL_OPEN_KEY, id); } catch { /* memory only */ }
}

// `up`: how it stands (standing), false for not, also while the message box holds his answer to the
// question of the day; `on(turn)`: whether it is drawn on that turn of chat-turn.js.
export function useStillOpen({ messages, now }) {
  const [closed, setClosed] = useState(read);
  const [fell, setFell] = useState(null);
  const ask = useMemo(() => tried('words', () => openAsk(messages), null), [messages]);
  const answering = isAnswer(useDraft().ref);
  const up = !answering && fell !== (ask?.id ?? '') && standing(ask, { now, closed });
  return { ask, up, on: turn => drawnOn(turn, up), close: () => { keep(ask.id); setClosed(ask.id); }, onFall: () => setFell(ask?.id ?? null) };
}

// `words`: wordsWaiting's; `onShow(id)` brings the message into view, `onWords` opens Needs you. `onGrow` and `rest` as StoryRow's.
export const StillOpen = props => <Net kind="words" reset={props.line.ask.id} onFall={props.line.onFall} fallback={null}><Line {...props} /></Net>;
function Line({ line, words, now, onShow, onWords, onGrow, rest }) {
  const { ask } = line;
  const place = usePlace(SETTLE_MS);
  const under = usePlace(SETTLE_MS);
  const scroll = useScrolled(SETTLE_MS);
  const fresh = useHeld(`${ask.id} ${words !== null}`, SETTLE_MS);
  useLayoutEffect(() => { onGrow(); }, [ask.id, words !== null]); // not on onGrow: only as it gets taller
  const button = (at, label, say, act) => {
    const off = fresh || at.held || scroll.on;
    return <button type="button" className={say === null ? 'o-chat-iconbtn' : 'o-cbtn o-cbtn-small'} aria-label={label} aria-disabled={off || undefined} onClick={() => { if (!off && !scroll.now() && at.free()) act(); }}>{say ?? '×'}</button>;
  };
  const close = () => { line.close(); rest()?.focus({ preventScroll: true }); };
  return (
    <section className="o-stillopen" aria-label="A question that is still open">
      <div className="o-stillopen-row" ref={place.row}>
        <p>{askLine(ask, now)}</p>
        {button(place, 'Show the question', SHOW, () => onShow(ask.id))}
        {button(place, CLOSE, null, close)}
      </div>
      {words !== null && (
        <div className="o-stillopen-row" ref={under.row}>
          <p>{wordsLine(words, now)}</p>
          {button(under, 'Show what waits on your word', SHOW, onWords)}
        </div>
      )}
    </section>
  );
}
