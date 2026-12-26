// This morning, under Needs you on the Overview (lib/orbit/morning.js): did everything run, a few
// lines, how many more, and the way to the whole brief. Every word of it is drawn as text.
// Opening the brief, or "Mark read", folds it to one line until the next one, on this device.
// (Opening only notes it: the link must still be on the page as the tap follows it, and coming
// back finds the card folded.) Listen reads the short version aloud, folded or not, and is
// Stop while it does; on a day with no brief the card is that button and a line.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readMark, writeMark, openWords, listenView, wordsToday, takesThree } from '../lib/orbit/morning.js';
import { isMorningId } from '../lib/orbit/speech.js';
import { yesterdayOf } from '../lib/orbit/filled.js';
import { TodayThree } from './TodayThree.jsx';
import { FilledLine } from './Filled.jsx';
import { OwesMorning } from './Owes.jsx';
import { getSpeaker, useCanSpeak, useMiniVoice, useSpeaking, useSpeechEnded, useSpeechLoading, useStopSpeechWhenAway } from './useSpeaker.js';
import { proven } from './proven.js';

const storage = () => { try { return globalThis.localStorage; } catch { return null; } };

// One speaker for the whole page (useSpeaker.js): starting here stops a chat message, and the
// other way round. The tap itself starts the audio, as in Chat. The words leave this page
// only as the id the server gave them.
function Listen({ view, words }) {
  const ended = useSpeechEnded();
  const id = words?.id ?? null;
  useEffect(() => { if (id !== null && ended === id) proven('listen'); }, [ended, id]);
  if (!view.shown) return null;
  // Stopped by him while it read counts as heard: Stop is half of what there is to try.
  const tap = () => { const sp = getSpeaker(); if (!view.on) sp.toggle(words.id, words.text); else { if (!view.busy) proven('listen'); sp.stop(); } };
  return (
    <button type="button" className={`o-btn o-btn-solid o-listen${view.busy ? ' o-listen-busy' : ''}`} aria-label={view.on ? `Stop reading this morning${view.busy ? ', loading' : ''}` : 'Listen to this morning'} aria-busy={view.busy || undefined} onClick={tap}>
      {view.on
        ? <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="1.5" /></svg>
        : <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7.5h3l4-3.5v12l-4-3.5H3Z" /><path d="M13 7a4 4 0 0 1 0 6M15.2 5a7 7 0 0 1 0 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>}
      <span>{view.on ? 'Stop' : 'Listen'}</span>
    </button>
  );
}

export function Morning({ view, href, words: answer = null, now, cardCount = null }) {
  const [read, setRead] = useState(() => readMark(storage()));
  const mark = id => { setRead(id); writeMark(storage(), id); };
  // The button just pressed is gone from the page, so the focus goes to what took its place.
  const fold = useRef(null), body = useRef(null), pressed = useRef(false);
  const folded = view !== null && view.id !== null && read === view.id;
  useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    (folded ? fold : body).current?.focus({ preventScroll: true });
  }, [folded]);
  useMiniVoice(answer?.speech ?? null);
  useStopSpeechWhenAway({ throughLock: true, mine: isMorningId });
  const words = wordsToday(answer, now);
  const listen = listenView({ words, canSpeak: useCanSpeak(), speaking: useSpeaking(), loading: useSpeechLoading() });
  // With no brief the card is only there for its button.
  if (!view || (view.id === null && !listen.shown)) return null;
  if (folded) {
    return (
      <section aria-label="This morning" className="o-morning-read">
        <button type="button" ref={fold} className="o-fold-toggle" aria-expanded={false} onClick={() => { pressed.current = true; mark(null); }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          <span>This morning · read</span>
        </button>
        <Listen view={listen} words={words} />
      </section>
    );
  }
  return (
    <section aria-labelledby="o-morning" className="o-panel o-morning">
      <div className="o-panel-head">
        <h2 id="o-morning" className="o-h2 o-h2-day" tabIndex={-1} ref={body}>This morning</h2>
        <span className="o-sub">{view.sub}</span>
      </div>
      {view.lead && <p className={`o-morning-lead${view.allRan ? '' : ' o-morning-lead-look'}`}>{view.lead}</p>}
      {view.rows.length > 0 && (
        <ul className="o-morning-rows">
          {view.rows.map(r => (
            <li key={r.key} className={`o-morning-row o-morning-${r.kind}`}>
              <span className="o-morning-kind">{r.label}</span>
              <span className="o-morning-text">{r.text}</span>
            </li>
          ))}
        </ul>
      )}
      {view.foot && <p className="o-note">{view.foot}</p>}
      {takesThree(view) && <OwesMorning now={now} />}
      {takesThree(view) && <FilledLine day={yesterdayOf(now)} now={now} cardCount={cardCount} />}
      {takesThree(view) && <TodayThree />}
      <div className="o-morning-acts">
        <Listen view={listen} words={words} />
        {view.id !== null && <a className="o-btn o-morning-open" href={href} onClick={() => writeMark(storage(), view.id)}>{openWords(view, href)}</a>}
        {view.id !== null && <button type="button" className="o-btn o-btn-quiet" onClick={() => { pressed.current = true; mark(view.id); }}>Mark read</button>}
      </div>
    </section>
  );
}
