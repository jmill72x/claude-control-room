import { Named, Question } from './IdName.jsx';
import { useToday } from './useToday.js';
import './today.css';

// "3 things for today" with one button (lib/orbit/today-three.js has the rules; NEXT §182): under
// the brief in Chat, and on This morning. The button only opens "Answer one at a time" with these:
// nothing here answers, and the line under the heading says that the list is the board's, not the
// brief's. While it is being read the rows' room is kept, so the thread does not move.
export function TodayThree({ chat = false }) {
  const today = useToday();
  const view = today?.view ?? null;
  if (view === null) return null;
  const rows = view.busy ? [null, null, null] : view.rows;
  return (
    <section className={`o-three${chat ? ' o-three-chat' : ''}`} aria-label={view.head} aria-busy={view.busy || undefined}>
      <h3 className="o-three-h">{view.head}</h3>
      <p className="o-three-sub">From the board now, not from the brief.</p>
      {view.note && <p className="o-three-note">{view.note}</p>}
      {rows.length > 0 && (
        <Question texts={rows.map(r => r?.title)}><ol className="o-three-rows">
          {rows.map((r, i) => (
            <li key={r?.id ?? i} className="o-three-row">
              {r === null ? <span className="o-three-title">{i === 0 ? 'Checking the board…' : ''}</span> : (
                <>
                  <span className="o-three-title"><Named text={r.title} flat files={false} /></span>
                  <span className={`o-three-when${r.hot ? ' o-three-hot' : ''}`}>{r.sub}</span>
                  {r.how === 'word' && !chat && <a className="o-btn o-three-word" href="#chat">Open Chat</a>}
                </>
              )}
            </li>
          ))}
        </ol></Question>
      )}
      {(view.go !== null || view.busy) && (
        <button type="button" className={chat ? 'o-cbtn o-cbtn-primary o-three-go' : 'o-btn o-btn-solid o-three-go'} disabled={view.busy} onClick={() => today.onAnswer(view)}>{view.go ?? 'Answer these'}</button>
      )}
    </section>
  );
}
