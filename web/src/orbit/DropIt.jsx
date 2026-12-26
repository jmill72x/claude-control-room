import { useState } from 'react';
import { DROP_ASKS, DROP_DOES, dropWarning } from '../lib/orbit/drop-it.js';
import { SETTLE_MS } from '../lib/orbit/plain-words.js';
import { dayChoices } from '../lib/orbit/put-off.js';
import { useHeld } from './useLeaving.js';
import './drop-it.css';

// Drop it, beside Not now on a question's card (lib/orbit/drop-it.js). The first tap only asks; the
// second one drops it, and waits a moment first, for the second tap of a double tap. The desk then
// holds it ten seconds for Undo (AnswerBox.jsx). `view` is the card's own (answerView): with words in the
// box, or a send that did not go, nothing is dropped, as for Not now.
export function DropIt({ card, view, answers, now }) {
  const [open, setOpen] = useState(false);
  const fresh = useHeld(open, SETTLE_MS, { first: false });
  if (!view.drop) return null;
  if (!open) {
    // Not now says the same of the box where it is drawn.
    const alone = answers.state.away === null || !dayChoices(card.later, answers.state.away);
    return (
      <div className="o-later">
        <button type="button" className="o-btn o-answer-plain" disabled={!view.later} onClick={() => setOpen(true)}>Drop it</button>
        {alone && view.typed && !view.busy && <span className="o-answer-note">Send or clear your answer first to drop this.</span>}
      </div>
    );
  }
  const warning = dropWarning(card, now);
  return (
    <div className="o-later o-later-open" role="group" aria-label="Drop this question">
      <p className="o-answer-note o-answer-note-bad">{DROP_ASKS}</p>
      {warning && <p className="o-answer-note o-answer-note-bad">{warning}</p>}
      <div className="o-answer-buttons">
        <button type="button" className="o-btn o-answer-plain" disabled={fresh || !view.later} onClick={() => answers.drop(card.answer)}>Drop it</button>
        <button type="button" className="o-btn o-answer-plain" onClick={() => setOpen(false)}>Keep it</button>
      </div>
      <p className="o-answer-note">{DROP_DOES}</p>
    </div>
  );
}
