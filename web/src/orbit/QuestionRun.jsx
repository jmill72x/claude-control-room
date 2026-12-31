import { useEffect, useLayoutEffect, useRef } from 'react';
import { AnswerBox } from './AnswerBox.jsx';
import { holdReload } from './buildWatch.js';
import { Linked } from './Linked.jsx';
import { Named, Question } from './IdName.jsx';
import { askTexts } from '../lib/orbit/id-names.js';
import { useNamesHold } from './idNames.js';
import { ShowIt } from './ShowIt.js';
import { useSettled } from './useSettled.js';
import { pickFirst, pickLast } from '../lib/orbit/go-through.js';
import { END, moveOn, sentFrom, putAway, dropIn, lookBack, lineRoom, inSightBox } from '../lib/orbit/question-run.js';
import './question-run.css';
import './go-through.css';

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
//
// A decision with a pick of Jarvis's that can be agreed with here (go-through.js) shows that first, under
// the question's own words, with Go with it, and the other choices under it. Its button waits its own
// moment too, from the draw in which the question or its words are new (useSettled). `leave` is
// what the way out is called at the end, and `fresh` the line that a message came in behind it.
// `named`: what the names in the question say now, so that its button waits when one comes in.
function First({ pick, links, named, onGo }) {
  const { row, held, free } = useSettled(`${pick.letter} ${pick.lead} ${pick.text} ${named}`);
  return (
    <div className="o-first" ref={row}>
      <h3 className="o-mono o-wcard-h">Jarvis&apos;s pick, of {pick.of} choices</h3>
      <p className="o-first-text" dir="auto"><b>({pick.letter})</b> <Linked text={pick.text} links={links} flat /></p>
      <button type="button" className="o-btn o-btn-solid" disabled={held || pick.off} onClick={() => { if (free() && pick.tap) onGo(pick.tap); }}>{pick.label}</button>
      <p className="o-first-line" role="status">{pick.line}</p>
    </div>
  );
}

export function QuestionRun({ view, open, setRun, answers, reminders = null, now, approvals, fresh = null, leave = 'Close', onClose, onApprovals, onPlace }) {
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
    },
    drop: card => {
      const went = answers.drop(card);
      if (went) setRun(run => dropIn(run, card.item));
      return went;
    }
  };
  const { card } = view;
  const pick = phase === 'ask' ? pickFirst(card, { answers: answers.state, reminders, now }) : null;
  // All that is on this screen, the title of the one he answered last among it.
  const shownTexts = askTexts(view.title, card, [view.sent?.title, ...(pick ? [pick.lead, pick.text, ...pick.rest.map(c => c.text)] : [])]);
  const named = useNamesHold(shownTexts.join('\n'), () => hold(id), id !== null);
  // The pick's letter comes back among the buttons, or leaves them: they wait their moment then. After a
  // send that did not go, the second tap would otherwise land on whatever stands there now.
  const alone = pick === null ? null : pick.alone;
  useLayoutEffect(() => { if (id !== null) hold(id); }, [alone, id, hold]);
  // Why it matters is read before Go with it, not after.
  const why = card?.why && (
    <div className="o-wcard-col">
      <h3 className="o-mono o-wcard-h">Why it matters</h3>
      <p><Linked text={card.why} links={card.links} flat /></p>
    </div>
  );
  return (
    <dialog ref={dialog} className="o-run" aria-modal="true" aria-label={view.name} onCancel={e => { e.preventDefault(); onClose(); }} onClose={onClose}><Question texts={shownTexts}>
      <div className="o-run-top">
        <div className="o-run-line">
          <p className="o-mono o-run-at" id="o-run-at">{view.where}</p>
          {view.after && <p className="o-run-left">{view.after}</p>}
        </div>
        <div className="o-run-last">
          <p role="status">{view.sent && <><b>{view.sent.line}</b>: <Named text={view.sent.title} flat files={false} /></>}</p>
          {view.sent && <button type="button" className="o-btn" disabled={view.wait === true} onClick={() => setRun(lookBack)}>See it</button>}
        </div>
      </div>
      <div className="o-run-body" ref={body}>
        <div className="o-wcard o-wcard-decide o-run-card" key={id ?? 'end'}>
          {card && <p className="o-run-meta"><span className="o-mono o-wchip">{card.chip}</span> {card.meta}{card.placeLine && card.place !== view.place?.id ? ` · ${card.placeLine}` : ''}</p>}
          <h2 className="o-run-title" ref={title} tabIndex={-1} aria-describedby="o-run-at"><Named text={view.title} flat files={false} /></h2>
          {view.changed && <p className="o-answer-note o-answer-note-bad" role="status">The words of this question have changed. Read it again.</p>}
          {card && (
            <div className={`o-wcard-cols${pick ? ' o-first-cols' : ''}`}>
              <div className="o-wcard-col">
                <h3 className="o-mono o-wcard-h">{card.answer.task ? 'What you do' : 'The question'}</h3>
                <p><Linked text={pick ? pick.lead : card.what} links={card.links} flat /></p>
              </div>
              {pick && why}
              {pick && <First key={card.answer.question} pick={pick} links={card.links} named={named} onGo={tap => box.send(tap.card, tap.how)} />}
              {pick && (
                <div className="o-wcard-col">
                  <h3 className="o-mono o-wcard-h">{pick.rest.length === 1 ? 'The other choice' : 'The other choices'}</h3>
                  <ul className="o-first-rest">{pick.rest.map(c => <li key={c.letter} dir="auto"><b>({c.letter})</b> <Linked text={c.text} links={card.links} flat /></li>)}</ul>
                </div>
              )}
              {!pick && why}
            </div>
          )}
          {card && <AnswerBox card={pick ? pickLast(card, pick) : card} answers={box} now={now} />}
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
        {/* Over the approval line, never under it: the foot grows upwards, so Show it stays where it is when this comes. */}
        {fresh && <p className="o-run-fresh" role="status">{fresh}</p>}
        {room.current && (
          <div key={room.current.gone ? 'gone' : 'line'} className={`o-run-ok${room.current.gone ? ' o-run-ok-gone' : ''}`} role={room.current.gone ? undefined : 'alert'}>
            <span>{room.current.text}</span>
            <ShowIt onShow={onApprovals} />
          </div>
        )}
        <div className="o-run-go">
          <button type="button" className="o-btn" onClick={onClose}>{phase === 'end' ? leave : 'Enough for now'}</button>
          {view.go && <button type="button" className="o-btn o-btn-solid" disabled={view.wait} onClick={() => setRun(run => moveOn(run, openRef.current, view.question, view.asked))}>{view.go}</button>}
        </div>
      </div>
    </Question></dialog>
  );
}
