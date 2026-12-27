import { useId } from 'react';
import { answerView, hiddenWords, STILL_ASKS } from '../lib/orbit/answers.js';
import { REF_TEXT_MAX } from '../lib/orbit/ask-about.js';
import { DROPPED_IS } from '../lib/orbit/drop-it.js';
import { DropIt } from './DropIt.jsx';
import { Named } from './IdName.jsx';
import { NotNow } from './PutOff.jsx';
import { JarvisReply } from './Outcomes.jsx';

// The answer on a Needs you card (src/lib/orbit/answers.js; board 06cc2ce3): a box to type
// or dictate in (the keyboard's own mic), Send, and on a decision a button for each choice
// its ask lists, or Yes and No when it lists none; on a step to take, Done and Send me the
// steps (which leaves the box as it is). A button sends at once, with anything typed. Not now
// (PutOff.jsx) puts the card away until a morning and sends nothing. Drop it (DropIt.jsx) tells
// Jarvis to stop asking, after ten seconds of Undo. Once answered the card
// says so, with what was sent, until the lead clears the ask; Answer again brings the box
// back, and the next send says which answer it replaces.
// Everything here is drawn as text: the choices' labels are the board's words, shown and
// never sent. When Answer again brings the buttons back they are off for a moment (view.hold:
// a double tap on it replaces nothing). When the question changes while the card is open they
// are off until he taps "Show the new words" (view.reworded), which stands right above them:
// the question may be out of sight above, and the page never scrolls by itself under a finger.
// `onShowWords` puts the question before him. The card says how many of the question's
// characters show as nothing (view.hidden, the server's count).
// What Jarvis replied (view.reply) comes last, under every button of this box: it lands while
// the card is open, and nothing that sends may move under a finger.
const Check = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
);

export function AnswerBox({ card, answers, now, onShowWords = null }) {
  const boxId = useId();
  const view = answerView(answers?.state, card.answer, now);
  if (!view) return null;
  const item = card.answer.item;
  const hidden = hiddenWords(view.hidden);

  if (view.mode === 'answered') {
    return (
      <div className="o-answer o-answer-done">
        <p className="o-answer-line" role="status"><Check />{view.line}</p>
        {view.undo && <div className="o-answer-buttons"><button type="button" className="o-btn o-answer-plain" onClick={() => answers.undoDrop(item)}>Undo</button></div>}
        {view.dropped && !view.reply && <p className="o-answer-note">{DROPPED_IS}</p>}
        {!view.dropped && (view.tap || view.words) && (
          <div className="o-answer-said">
            {view.tap && <span className="o-mono o-answer-tap">You tapped {view.tap}</span>}
            {view.words && <div className="o-answer-words" dir="auto">{view.words}</div>}
          </div>
        )}
        {view.lost && <p className="o-answer-note o-answer-note-bad" role="alert">{view.lost}</p>}
        {view.kept && (
          <div className="o-answer-kept" role="alert">
            <span className="o-answer-note o-answer-note-bad">{view.kept.note}</span>
            <div className="o-answer-words" dir="auto">{view.kept.text}</div>
            <button type="button" className="o-btn o-answer-plain" onClick={() => answers.discard(item)}>Discard</button>
          </div>
        )}
        {hidden && <p className="o-answer-note o-answer-note-bad">{hidden}</p>}
        {view.canAgain && (
          <div className="o-answer-buttons">
            <button type="button" className="o-btn o-answer-plain" onClick={() => answers.again(item)}>{view.dropped ? 'Answer it after all' : 'Answer again'}</button>
          </div>
        )}
        <JarvisReply reply={view.reply} />
      </div>
    );
  }

  const off = view.busy || view.hold;
  const note = view.note?.text === view.reworded ? null : view.note;
  return (
    <div className="o-answer">
      <label className="o-mono o-wcard-h" htmlFor={boxId}>Your answer</label>
      {view.replacing && (
        <div className="o-answer-kept">
          <span className="o-answer-note o-answer-note-bad">{view.replacing.line}</span>
          <button type="button" className="o-btn o-answer-plain" disabled={view.busy} onClick={() => answers.keepAnswer(item)}>Keep that answer</button>
        </div>
      )}
      {hidden && <p className="o-answer-note o-answer-note-bad">{hidden}</p>}
      <textarea id={boxId} className="o-answer-text" rows={2} maxLength={REF_TEXT_MAX} dir="auto" autoCapitalize="sentences"
        placeholder="Type, or dictate with the keyboard's mic" value={view.draft} disabled={view.busy}
        onChange={e => answers.setDraft(item, e.target.value, card.title)} />
      {view.reworded && (
        <div className="o-answer-kept o-answer-new" role="alert">
          <span className="o-answer-note o-answer-note-bad">{view.reworded}</span>
          <button type="button" className="o-btn o-answer-plain" onClick={() => { answers.hold(item); onShowWords?.(); }}>Show the new words</button>
        </div>
      )}
      {view.choices.length > 0 && (
        <div className="o-answer-choices" role="group" aria-label="Pick a choice">
          {view.choices.map(c => (
            <button key={c.letter} type="button" className="o-btn o-answer-plain o-answer-choice" disabled={off}
              onClick={() => answers.send(card.answer, { choice: c.letter })}>
              <b>({c.letter})</b>{c.label && <span dir="auto"><Named text={c.label} flat files={false} /></span>}
            </button>
          ))}
        </div>
      )}
      <div className="o-answer-buttons" role="group" aria-label="Answer this card">
        {view.done && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => answers.send(card.answer, { choice: 'done' })}>Done</button>}
        {view.steps && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => answers.send(card.answer, { choice: 'steps' })}>Send me the steps</button>}
        {view.yesNo && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => answers.send(card.answer, { choice: 'yes' })}>Yes</button>}
        {view.yesNo && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => answers.send(card.answer, { choice: 'no' })}>No</button>}
        <button type="button" className="o-btn o-btn-accent" disabled={!view.canSend} onClick={() => answers.send(card.answer)}>{view.busy ? 'Sending…' : 'Send'}</button>
      </div>
      {view.asked && <p className="o-answer-note o-answer-note-bad" role="status">{view.asked}</p>}
      {note && (
        <div className="o-answer-kept" role="alert">
          <span className="o-answer-note o-answer-note-bad">{note.text}</span>
          {note.action && <button type="button" className="o-btn o-answer-plain" disabled={off} onClick={() => answers.send(card.answer, { confirmed: true })}>{note.action}</button>}
          {view.unsent && <button type="button" className="o-btn o-answer-plain" disabled={view.busy} onClick={() => answers.discard(item)}>Discard</button>}
        </div>
      )}
      {!note && (view.yesNo || view.choices.length > 0) && <p className="o-answer-note">A button sends at once, with anything you typed. Jarvis gets it as a chat message. {STILL_ASKS}</p>}
      {!note && view.done && <p className="o-answer-note">Done tells Jarvis you did this, with anything you typed. He checks before he closes it. {view.steps && 'Send me the steps answers nothing, so Done stays here. '}{STILL_ASKS}</p>}
      {!note && !view.done && !view.yesNo && view.choices.length === 0 && <p className="o-answer-note">Jarvis gets it as a chat message. {STILL_ASKS}</p>}
      {!view.replacing && (
        <div className="o-later-two">
          <NotNow card={card} view={view} answers={answers} />
          <DropIt key={card.answer.question} card={card} view={view} answers={answers} now={now} />
        </div>
      )}
      <JarvisReply reply={view.reply} />
    </div>
  );
}

// Words typed for a card that has left the list: kept in sight until discarded.
export function KeptAnswers({ kept, onDiscard }) {
  if (!kept.length) return null;
  return (
    <div className="o-answer-gone" role="alert">
      {kept.map(k => (
        <div key={k.item} className="o-answer-kept">
          <span className="o-answer-note o-answer-note-bad">{k.title ? <><b>{k.title}</b>: </> : null}{k.note}</span>
          <div className="o-answer-words" dir="auto">{k.text}</div>
          <span className="o-answer-gone-actions">
            <a className="o-btn o-answer-plain" href="#chat">Open the Chat tab</a>
            <button type="button" className="o-btn o-answer-plain" onClick={() => onDiscard(k.item)}>Discard</button>
          </span>
        </div>
      ))}
    </div>
  );
}
