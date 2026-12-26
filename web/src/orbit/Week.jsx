import { HEADING, listenView, weekView } from '../lib/orbit/week.js';
import { isWeekId } from '../lib/orbit/speech.js';
import { getSpeaker, useCanSpeak, useMiniVoice, useSpeaking, useSpeechLoading, useStopSpeechWhenAway } from './useSpeaker.js';
import { dropWeek, useWeek } from './useWeek.js';
import { Net } from './Net.jsx';
import './week.css';

// "The week in a minute" (lib/orbit/week.js; docs/readme/the-week-in-a-minute.md): from Sunday at 6 PM
// until Monday is over. It stands under Needs you, so that it can come and go without moving an approval
// card's buttons. The words are the server's, drawn as text; Listen reads the same ones.
function Card({ view, week, speech }) {
  useMiniVoice(speech);
  // As This morning's: the Mac's audio plays on when a phone locks itself.
  useStopSpeechWhenAway({ throughLock: true, mine: isWeekId });
  const listen = listenView({ canSpeak: useCanSpeak(), speaking: useSpeaking(), loading: useSpeechLoading() });
  const tap = () => { const sp = getSpeaker(); if (listen.on) sp.stop(); else sp.toggle(week.id, week.text); };
  return (
    <section className="o-week" aria-labelledby="o-week">
      <div className="o-panel-head">
        <h2 id="o-week" className="o-h2 o-h2-day">{HEADING}</h2>
        <span className="o-sub">{view.sub}</span>
      </div>
      <ul className="o-week-lines">{view.lines.map(l => <li key={l}>{l}</li>)}</ul>
      {listen.shown && (
        <button type="button" className={`o-btn o-btn-solid o-listen${listen.busy ? ' o-listen-busy' : ''}`} aria-label={listen.on ? `Stop reading the week${listen.busy ? ', loading' : ''}` : 'Listen to the week'} aria-busy={listen.busy || undefined} onClick={tap}>
          {listen.on
            ? <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="1.5" /></svg>
            : <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7.5h3l4-3.5v12l-4-3.5H3Z" /><path d="M13 7a4 4 0 0 1 0 6M15.2 5a7 7 0 0 1 0 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>}
          <span>{listen.on ? 'Stop' : 'Listen'}</span>
        </button>
      )}
    </section>
  );
}
function Held({ now }) {
  const { week, speech } = useWeek({ reads: true });
  const view = weekView({ week }, now);
  return view === null ? null : <Card view={view} week={week} speech={speech} />;
}
// One that can't be drawn says no number, so the line under Needs you says its own again (dropWeek).
export const Week = props => <Net kind="strip" fallback={null} onFall={dropWeek}><Held {...props} /></Net>;
