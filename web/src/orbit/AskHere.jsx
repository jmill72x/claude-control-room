import { useLayoutEffect, useRef, useState } from 'react';
import { askHere, askShape } from '../lib/orbit/ask-here.js';
import { QUESTION_HOLD_MS } from '../lib/orbit/answers.js';
import { askTexts } from '../lib/orbit/id-names.js';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { shortDay } from '../lib/orbit/put-off.js';
import { AnswerBox } from './AnswerBox.jsx';
import { Linked } from './Linked.jsx';
import { Question, useNear } from './IdName.jsx';
import { useNamesSaid } from './idNames.js';
import { useHeld } from './useLeaving.js';
import { usePlace } from './usePlace.js';
import { proven } from './proven.js';
import './ask-here.css';

// The question of a board item where he meets the item: on the Board's open card and in the sheet
// of its name (IdName.jsx). lib/orbit/ask-here.js says what shows. The box and every button in it are
// the Needs you card's own (AnswerBox.jsx) over the page's one desk (`answers`, useAnswers.js), so
// this file sends nothing.
//
// It comes up under a finger, so three things hold it:
// - Its buttons are held for a moment whenever they come up (the desk's own hold): the tap that opened
//   the card or the sheet, or one meant for what stood there before, answers nothing. A question
//   reworded since he last had it keeps them off until he taps Show the new words. Only his own tap
//   that opens the card or the sheet settles that too (Board.jsx, IdName.jsx: hold()), not a card that
//   is merely drawn anew, in another lane, say.
// - They are held for a moment after anything moved them on the screen or uncovered them (usePlace.js, as
//   for an approval card): the sheet over a card closed, a line came into the item's text, the keyboard
//   came or went, a name came in where a number stood. The place is measured once more at the tap itself,
//   before a send, Not now and Drop it.
// - As it comes up, when what is drawn here changes its height, and while the place is held, nothing in
//   the card or the sheet takes a tap (ask-here.css, .o-here-moved): the second tap of a double tap opens
//   no link and no keyboard, and the second on a Yes lands on nothing that moved there.
const BUTTONS = el => el.querySelectorAll('button, textarea');
// `flat`: a name in its words has nothing to tap (in the sheet, which another name would take away).
export function AskHere({ id, item, answers, now, flat = false }) {
  const here = askHere(answers.state, id, item, now);
  const place = usePlace(QUESTION_HOLD_MS, BUTTONS);
  const texts = here.card ? askTexts(null, here.card) : [];
  const near = useNear();
  const named = useNamesSaid([...texts, ...near].join('\n'));
  const fresh = useHeld(`${askShape(here)} ${named}`, SETTLE_MS, { first: here.mode !== null });
  const moved = fresh || place.held;
  const question = useRef(null);
  const [tapped, setTapped] = useState(false); // Bring back, here
  const { hold } = answers;
  const asking = here.mode === 'ask';
  const reworded = asking && here.view.reworded !== null;
  const was = useRef(false); // whether its buttons stood here at the last draw
  useLayoutEffect(() => {
    if (asking && !was.current && !reworded) hold(id);
    was.current = asking;
  }, [asking, reworded, hold, id]);
  // The desk as the box has it: off while the place is held, and nothing goes from under a finger.
  const box = {
    ...answers,
    state: place.held ? { ...answers.state, held: { ...answers.state.held, [id]: true } } : answers.state,
    send: async (card, how) => {
      if (!place.free()) return undefined;
      const went = await answers.send(card, how); // an answer the server took; undefined for any other end
      if (went) proven('there');
      return went;
    },
    notNow: async (card, until) => (place.free() ? answers.notNow(card, until) : false),
    drop: card => place.free() && answers.drop(card)
  };

  const settle = moved && <span className="o-here-moved" hidden />;
  if (here.mode === null) return settle || null;
  if (here.mode === 'gone') {
    return (
      <div className="o-here" role="alert">
        {settle}
        <p className="o-answer-note o-answer-note-bad">{here.note}</p>
        <div className="o-answer-words" dir="auto">{here.text}</div>
        <div className="o-answer-buttons"><button type="button" className="o-btn o-answer-plain" onClick={() => answers.discard(id)}>Discard</button></div>
      </div>
    );
  }
  const { card } = here;
  const showWords = () => {
    question.current.scrollIntoView({ block: 'start' });
    question.current.focus({ preventScroll: true });
  };
  return (
    <section className="o-here" aria-label="It asks you"><Question texts={texts}>
      {settle}
      <div className="o-here-q" ref={question} tabIndex={-1}>
        <h4 className="o-mono o-wcard-h">{card.answer.task ? 'What you do' : 'The question'}</h4>
        <p><Linked text={card.what} links={card.links} flat={flat} /></p>
        {card.why && <><h4 className="o-mono o-wcard-h">Why it matters</h4><p><Linked text={card.why} links={card.links} flat={flat} /></p></>}
        {card.placeLine && card.place !== 'here' && <p className="o-answer-note">{card.placeLine}</p>}
      </div>
      {here.mode === 'away' && here.kept && (
        <div className="o-answer-kept" role="alert">
          <span className="o-answer-note o-answer-note-bad">{here.kept.note}</span>
          <div className="o-answer-words" dir="auto">{here.kept.text}</div>
          <button type="button" className="o-btn o-answer-plain" onClick={() => answers.discard(id)}>Discard</button>
        </div>
      )}
      {here.mode === 'away' ? (
        <div className="o-answer-kept">
          <span className="o-answer-note o-answer-note-bad" role="status">You put this off. It is back {shortDay(here.until)}.</span>
          <button type="button" className="o-btn o-answer-plain" disabled={here.busy} onClick={() => { setTapped(true); answers.bringBack(id); }}>Bring back</button>
          {tapped && here.note && <span className="o-answer-note o-answer-note-bad" role="alert">{here.note}</span>}
        </div>
      ) : <div ref={place.row} className="o-here-box"><AnswerBox card={card} answers={box} now={now} onShowWords={showWords} /></div>}
    </Question></section>
  );
}
