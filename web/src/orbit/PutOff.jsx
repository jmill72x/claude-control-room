import { useState } from 'react';
import { dayChoices, inRange, shortDay, awayLine, BACK_WORDS, NO_NOT_NOW } from '../lib/orbit/put-off.js';
import { Named, Question } from './IdName.jsx';
import './put-off.css';

// Not now on a Needs you card, and the folded line of what is put off (src/lib/orbit/put-off.js;
// board f4d73848). Only a board item's card draws it (AnswerBox.jsx): an approval, a failure or
// an alert has none. The first tap only opens the days; each day's button says its date, which
// is what is sent. `view` is the card's own (answerView): with words in the box, or a send that
// did not go, nothing is put off, since both would be hidden with the card.
export function NotNow({ card, view, answers }) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState('');
  const { away } = answers.state;
  if (away === null) return <p className="o-answer-note">{card.answer.task ? 'Done, Send me the steps and Not now come' : 'Not now comes'} {NO_NOT_NOW}</p>;
  const choices = dayChoices(card.later, away);
  if (!choices) return null;
  const put = until => answers.notNow(card.answer, until);
  if (!open) {
    return (
      <div className="o-later">
        <button type="button" className="o-btn o-answer-plain" disabled={!view.later} onClick={() => setOpen(true)}>Not now…</button>
        {view.typed && !view.busy && <span className="o-answer-note">Send or clear your answer first to put this off.</span>}
      </div>
    );
  }
  return (
    <div className="o-later o-later-open" role="group" aria-label="Put this off">
      <p className="o-answer-note">Put it off until {BACK_WORDS} on:</p>
      <div className="o-later-days">
        {choices.quick.map(c => (
          <button key={c.until} type="button" className="o-btn o-answer-plain o-later-day" disabled={!view.later} onClick={() => put(c.until)}><b>{c.label}</b> <span>{c.day}</span></button>
        ))}
      </div>
      <div className="o-later-days">
        <input type="date" className="o-later-date" aria-label="Another day" min={choices.min} max={choices.max} value={day} disabled={!view.later} onChange={e => setDay(e.target.value)} />
        <button type="button" className="o-btn o-answer-plain" disabled={!view.later || !inRange(day, choices)} onClick={() => put(day)}>{inRange(day, choices) ? `Until ${shortDay(day)}` : 'Until that day'}</button>
        <button type="button" className="o-btn o-answer-plain" onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <p className="o-answer-note">{day !== '' && !inRange(day, choices) ? `Pick a day from ${shortDay(choices.min)} to ${shortDay(choices.max)}. ` : ''}It leaves this list on all your devices, and nothing is sent to Jarvis. It comes back sooner if its words change, or it gets a higher priority or a new due date.</p>
    </div>
  );
}

// "Put off · 4" under the list, and in it each question with the day it is back.
export function PutOffList({ away, answers, line }) {
  const [open, setOpen] = useState(false);
  const { awayNote, busy } = answers.state;
  if (away.length === 0) return null;
  return (
    <div className="o-away">
      <button type="button" ref={line} className="o-btn o-btn-quiet o-away-line" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {awayLine(away.length)}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {awayNote && <p className="o-note" role="alert">{awayNote}</p>}
      {open && (
        <Question texts={away.map(a => a.title)}><ul className="o-away-list">
          {away.map(a => (
            <li key={a.item}>
              <span className="o-away-what"><b dir="auto"><Named text={a.title} flat files={false} /></b><span>Back {shortDay(a.until)}</span></span>
              <button type="button" className="o-btn" disabled={busy[a.item] === true} aria-label={`Bring back: ${a.title}`} onClick={() => answers.bringBack(a.item)}>{busy[a.item] === true ? 'Bringing back…' : 'Bring back'}</button>
            </li>
          ))}
        </ul></Question>
      )}
    </div>
  );
}
