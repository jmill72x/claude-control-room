### Jarvis's picks (board a72807fe; built 2026-12-23, on whenever answers on the cards are; page only)

Many decisions mark one of their choices "(my pick)". A line in Needs you, under the tiles, says how
many wait: "21 decisions have a pick from Jarvis". While a card below is open and drawn the line neither comes nor goes, so that card's buttons stay where they are. It opens them as one list over the whole screen:
each with its title, the question's own words (what stands before "(a)"), the pick in full, why it matters and
**Go with it**. A tap on the title unfolds the other choices, with "Open its card" and "Ask Jarvis".

- **One tap answers one question.** It sends the letter of that one choice, the way the button on the card does ("Answer
  on the card", above): the same message, the same refusals, the same line to the lead. There is no button
  for all, nothing is chosen beforehand, and a pick that is left alone stays an open question.
- **What counts as a pick:** a decision that lists its choices and marks exactly one of them "(my pick)".
  None, two, a mark before the choices, one right before the next marker ("(a) oak, (my pick) (b) pine": it may be
  meant for either), or one inside words that hold another "(d)" is no pick, and neither is a
  step to take or an ask that waits for his own words. Left out as well: a question put off, one with
  a reminder still to come, and one that has its answer from any device. Every place counts, whichever is picked.
- **The rows stand still.** They are taken when the list opens, in the panel's order, and keep their place and
  their words until it is closed. One that is answered, cleared or reworded meanwhile says so where it stands; a new
  one goes to the end. Whatever changes the shape of a row turns every button that sends or opens a card off for
  0.7 s (`PICK_HOLD_MS`), in the draw that moves the rows, and so do opening the list and turning the
  phone: the second tap of a double tap answers nothing.
- **The question and the pick are read before he agrees.** Both stand whole above the button, never cut (the card's
  own button cuts a label at 60 characters). A tap while the first or last line of either has not been on
  the screen yet sends nothing: it goes to the top of the row and says "Nothing was sent. Read it from its title down
  to here, then tap again." That line goes with the next tap, which answers, even in a browser whose IntersectionObserver never reports
  or is missing (`wasRead`): the button stands under the words, so from the row's top it is reached only past them.
- **Reworded:** the row keeps the words he saw, says that the question changed, and has "Show the new words" in place of
  the button. The server refuses a tap that was on its way, and the row names what was not sent.
- **Rows with no button** say why: a pick that names a step he is always asked about on its own (delete, restart,
  install, buy, publish and the like, `isStep`); words typed on its card and not sent; an answer from the
  card that did not go; hidden characters in the question. They have "Open its card". `isStep` reads words, so
  it can miss one and it stops some it need not ("erase nothing"). It reads the pick, not the question over it, unless the pick is a bare yes. Nothing rests on it: the lead's line says on every
  answer that it is no OK for such a step.
- **His place is kept** while he is at a row's card, in the chat or on another tab. The card he opened has "Back to
  Jarvis's picks", and the line in Needs you says the same. Close, or Escape, ends it, and the next look is a new list.
  All of it is in the page's memory alone. "Answer again" is on the card, not here.
- **An approval card that waits** is said at the bottom, with "Show it", as in Answer one at a time. Show it and Close take no tap in the first moment, since the second tap of a double tap on the line can land there.

Code: `web/src/lib/orbit/picks.js` (the rules, no React), `web/src/orbit/Picks.jsx` and `picks.css`, over
the answers' desk. Tests: `web/test/orbit-picks.test.js`.

