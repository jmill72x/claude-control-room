import { useEffect, useLayoutEffect, useRef } from 'react';
import { AnswerBox } from './AnswerBox.jsx';
import { holdReload } from './buildWatch.js';
import { Linked } from './Linked.jsx';
import { END, moveOn, sentFrom, putAway, lookBack, lineRoom, inSightBox } from '../lib/orbit/question-run.js';
import './question-run.css';

// Answer one at a time (src/lib/orbit/question-run.js has the rules; NEXT §155): the open
// questions of Needs you, one filling the screen. The box and its buttons are the card's own
// (AnswerBox.jsx) over the same desk (useAnswers.js); this file sends nothing itself, it only
// hears that an answer went through and shows the next question.
//
// A native dialog shown as a modal, so the page behind it takes no tap, key or screen
// reader, and Escape closes it. Each question that comes up has the focus on its title, never
// on a button, and its buttons are held for a moment (answers.hold), as are Skip and Next: the
// second tap of a double tap, or a key held down, answers nothing and skips nothing. A question
// reworded while it is up comes up again the same way: to the top, where its new words and the
// line that says so are, however far down he was. The line about an approval card sits at the
// bottom, over the scrolling part, so that it moves no answer button when it comes, and its
// room stays when it goes (lineRoom). The end's buttons are held the same moment, so no double tap
// starts another round or goes on to another place (`onPlace`).
export function QuestionRun({ view, open, setRun, answers, now, approvals, onClose, onApprovals, onPlace }) {
  const dialog = useRef(null);
  const title = useRef(null);
  const body = useRef(null);
  // The questions as they are when an answer has gone through, not as they were at the tap.
  const openRef = useRef(open);
  openRef.current = open;

  useLayoutEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  useEffect(() => { holdReload('question-run', true); return () => holdReload('question-run', false); }, []);
  // An iPhone's keyboard lies over the page: fit into what is left, so Skip and the approval
  // line stay in sight, and bring the box he types in back into the part that scrolls.
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return undefined;
    const fit = () => {
      const at = inSightBox(seen, document.documentElement.clientHeight);
      const was = dialog.current.style.height;
      dialog.current.style.top = at ? `${at.top}px` : '';
      dialog.current.style.height = at ? `${at.height}px` : '';
      if (at && was !== dialog.current.style.height && body.current.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' });
    };
    fit();
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    return () => { seen.removeEventListener('resize', fit); seen.removeEventListener('scroll', fit); };
  }, []);
  const { phase, id, back } = view;
  const { hold } = answers;
  // The desk says so when the words change (a retyped title too); hold() settles it.
  const reworded = answers.state.reworded[id] === true;
  useLayoutEffect(() => {
    hold(id ?? END);
    if (body.current) body.current.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [phase, id, back, reworded, hold]);
  const room = useRef(null);
  room.current = lineRoom(room.current, `${phase} ${id} ${back}`, approvals);

  const box = {
    ...answers,
    send: async (card, how) => {
      const went = await answers.send(card, how);
      if (went) setRun(run => sentFrom(run, openRef.current, card.item, card.question, went.choice));
    },
    notNow: async (card, until) => {
      const went = await answers.notNow(card, until);
      if (went) setRun(run => putAway(run, openRef.current, card.item, card.question));
      return went;
    }
  };
  const { card } = view;
  return (
    <dialog ref={dialog} className="o-run" aria-modal="true" aria-label={view.name} onCancel={e => { e.preventDefault(); onClose(); }} onClose={onClose}>
      <div className="o-run-top">
        <p className="o-mono o-run-at" id="o-run-at">{view.where}</p>
        <div className="o-run-last">
          <p role="status">{view.sent && <><b>{view.sent.line}</b>: {view.sent.title}</>}</p>
          {view.sent && <button type="button" className="o-btn" disabled={view.wait === true} onClick={() => setRun(lookBack)}>See it</button>}
        </div>
      </div>
      <div className="o-run-body" ref={body}>
        <div className="o-wcard o-wcard-decide o-run-card" key={id ?? 'end'}>
          {card && <p className="o-run-meta"><span className="o-mono o-wchip">{card.chip}</span> {card.meta}{card.placeLine && card.place !== view.place?.id ? ` · ${card.placeLine}` : ''}</p>}
          <h2 className="o-run-title" ref={title} tabIndex={-1} aria-describedby="o-run-at">{view.title}</h2>
          {view.changed && <p className="o-answer-note o-answer-note-bad" role="status">The words of this question have changed. Read it again.</p>}
          {card && (
            <div className="o-wcard-cols">
              <div className="o-wcard-col">
                <h3 className="o-mono o-wcard-h">{card.answer.task ? 'What you do' : 'The question'}</h3>
                <p><Linked text={card.what} links={card.links} /></p>
              </div>
              {card.why && (
                <div className="o-wcard-col">
                  <h3 className="o-mono o-wcard-h">Why it matters</h3>
                  <p><Linked text={card.why} links={card.links} /></p>
                </div>
              )}
            </div>
          )}
          {card && <AnswerBox card={card} answers={box} now={now} />}
          {phase === 'off' && <p className="o-answer-note o-answer-note-bad" role="alert">This device can&apos;t send answers right now.</p>}
          {phase === 'gone' && <p className="o-run-words" role="alert">{view.gone}</p>}
          {phase === 'end' && (
            <>
              {view.did && <p className="o-run-words">{view.did}</p>}
              <p className="o-run-words">{view.still}</p>
              {view.left > 0 && <button type="button" className="o-btn o-btn-solid o-run-again" disabled={view.wait} onClick={() => setRun('again')}>{view.left === 1 ? 'Go to it' : `Go through the ${view.left}`}</button>}
              {view.next && <button type="button" className="o-btn o-run-again" disabled={view.wait} onClick={() => onPlace(view.next)}>Next place: {view.next.label} · {view.next.open.length}</button>}
            </>
          )}
        </div>
      </div>
      <div className="o-run-foot">
        {room.current && (
          <div key={room.current.gone ? 'gone' : 'line'} className={`o-run-ok${room.current.gone ? ' o-run-ok-gone' : ''}`} role={room.current.gone ? undefined : 'alert'}>
            <span>{room.current.text}</span>
            <button type="button" className="o-btn o-btn-accent" onClick={onApprovals}>Show it</button>
          </div>
        )}
        <div className="o-run-go">
          <button type="button" className="o-btn" onClick={onClose}>Close</button>
          {view.go && <button type="button" className="o-btn o-btn-solid" disabled={view.wait} onClick={() => setRun(run => moveOn(run, openRef.current, view.question, view.asked))}>{view.go}</button>}
        </div>
      </div>
    </dialog>
  );
}
