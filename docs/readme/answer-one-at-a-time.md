### Answer one at a time (built 2026-12-22, on whenever answers on the cards are; page only)

A way through the open questions in Needs you without scrolling or opening card after card. A button
under the tiles, "Answer one at a time · 41", shows them one by one over the whole screen: title,
question, why it matters, the card's own answer box, and **Enough for now** and Skip at the bottom. A decision
with a pick of Jarvis's shows that first, with **Go with it**. A button in one of Jarvis's messages opens the same
screen over the Chat ([Go through them](go-through-them.md), which has the rules for both).

- **Which questions.** The asks on the list the panel shows (a picked tile or place counts, so
  with "Answer here" picked it is that place's only), in the panel's order, past its first nine too, that
  have no answer yet: decisions and steps to take. With fewer than two there is no button. Approval cards,
  failures, heal cards and post drafts are never in it.
- **One place, one step at a time.** With a place picked (Needs you by place, above) the button says so, "At the
  mini, one at a time · 10", and the line at the top names the place and where in it: "At the mini · 3 of 10". The
  order is that place's own: what is due within 7 days first, the soonest before the rest, then by priority, and
  what was skipped last. At the end "Next place: At the Pi · 4" goes on to the next place in the row, and round again, that
  has an open question; nothing goes there without that tap. "Place not set" is never offered.
- **It is the card's answer, sent the card's way.** The box is `AnswerBox.jsx` over the same desk
  ("Answer on the card", above), with its holds, its refusals, Try again and Answer again. The run
  hears that an answer went through and shows the next question; it makes no request of its own.
  Nothing answers by a key of its own, a swipe or a default.
- **After an answer** the next one comes by itself, and a line at the top says what was sent, with "See
  it" back to that card. A send that fails, that another device's answer beat, or whose question
  changed stays where it is.
- **A slip answers nothing.** Each question that comes up holds its buttons, Skip included, for a second
  (`QUESTION_HOLD_MS`), and the focus goes to its title: the second tap of a double tap, or Enter held
  down, meets nothing. The line about an approval card grows upward from the bottom, over the
  scrolling part, and moves no button; when that card is gone its room stays until the next
  question, so nothing slides either.
- **The board can change meanwhile.** Only the question on the screen is held, by its id; the next is
  picked from the board as it is then. Reworded under him: it goes back to the top, where the new words
  are said to be new, with the focus on the title and a second's hold; words he typed stay in the box.
  Cleared or answered elsewhere: said, with Next. One he has passed comes up again if its words
  change. "3 of 41" counts what he has passed, this one, and what is left now; beside it, "38 more after this".
- **Closed while an answer is on its way,** and it fails: the card in the panel says "Not sent".
- **With an iPhone's keyboard up** the screen shrinks to the part still in sight
  (`window.visualViewport`), so the bottom line and Skip stay above it.
- **Send me the steps** stays on the question, since nothing is answered yet, and the card says where they come. Skip
  reads Next then: moving on is no skip, and that question comes last on the next round. **Not now** goes on
  to the next and is no skip either. (Done, Send me the steps, and Not now, above.) A question he drops stays with its Undo until Next, and the
  end counts it ([Drop it](drop-it.md)).
- **The end** counts each apart, "You marked 4 done, answered 1, asked for the steps on 2, skipped 1 and put off 1.", and
  says what still waits: "3 are still open at the mini.", with those this page can't answer (an odd id)
  named as such. Its buttons are held for the same second, so a double tap on the last question starts nothing.
- **Skip** sends nothing and puts the question at the back, for as long as the page is loaded: closing and
  starting again begins with what is still open, the skipped ones last. The place in it and the skips
  are in the page's memory alone.
- **An approval card that waits** is said at the bottom, with "Show it", which closes the run and goes to
  it. The card is drawn anew then, so it takes no tap for its first second. A new build's reload waits
  until the run is closed.

Code: `web/src/lib/orbit/question-run.js` (the rules, no React), `web/src/orbit/QuestionRun.jsx` and
`question-run.css`; in `answers.js`, `hold` and what `send` resolves to. Tests:
`web/test/orbit-question-run.test.js`.

