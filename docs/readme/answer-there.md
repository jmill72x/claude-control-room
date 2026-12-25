### Answer where the question is: on the Board's open card and in a name's sheet (board 4214c695; built 2026-12-25)

A board item that asks the owner something could be answered on its Needs you card only. The same question, with the same answer box, now
also stands in the item's **open card on the Board** and in the **sheet its name opens** in Chat and the Feed.

- **What stands there.** The question's own words (what, why it matters, and the place if it is not "here"), then the box of
  [the Needs you card](answer-on-the-card.md): the lettered buttons, Yes and No, or Done and Send me the steps, the box to type or dictate in, and Not
  now. On the Board it stands under the item's words; in the sheet, above **Open on the board**.
- **One answer desk for the page.** The same component (`AnswerBox.jsx`) over the same state (`useAnswers.js`) with the same holds, refusals and
  route. Words typed in one place stand in the others, and an answer given in one shows in all. An answer from here is worth what one from Needs you is:
  never the OK for a commit, a landing, a restart, a release, a deletion, spending, a post, an email or a change of access.
- **Which items.** One on the board now, not done, whose `ask` takes an answer. Not an archived one, not one that waits on the owner's own words in the
  chat (kind `word`), and nothing on a device that may not answer or before the answers were read.
- **The name says it too.** In Chat, on a board card and in the Feed a name's tag reads **asks you** in the place of the lane, **answered** once it is, and **Jarvis replied** when a
  reply to that came. **your word** is an item that waits on the owner's own words in the chat. One that was put off has its lane again.
- **It comes up under a finger.** Every button in the box is held for a second whenever the box comes up (the desk's own hold), and after anything moved it on the screen or uncovered
  it: a sheet over the card closed, a line came into the item's text, the keyboard came or went. That is the guard of an approval card (`usePlace.js`), and it measures once more at
  the tap itself, before a send and before Not now. While it is held, and for 0.7 s after the box comes up or changes its height, nothing in the card or the sheet takes a tap but
  Close, nor does a tap beside the sheet close it. So the second tap of a double tap does nothing.
- **While it is open.** Answered on another device: the page's next read shows it, and a tap before that is refused by the server and says so. Reworded: his typed words stay, and
  the buttons are off until he taps **Show the new words**, or closes the card or the sheet and opens it again. Cleared, done or archived: the box goes, and words he had typed stay
  with **Discard**. Put off: until when, and **Bring back**, with any words he had typed here.
- **An approval card that waits behind the sheet** has a line at its bottom, above the keyboard too, with **Show it**: the sheet closes, and Chat shows the card (Needs you, for one
  that Chat can't take). In Chat the line comes with the card; elsewhere with the page's next read, 30 s at most. A tapped notification closes the sheet, also when its place is
  the tab that is open already.
- **The keyboard on an iPhone** covers the page without making it smaller, so the sheet stands on top of it, as high as the space that is left. Close stays in sight.
- **The answers are read** (`GET`, every 30 s and on coming back) on every screen now, not on the Overview alone.
- **The switches:** `BOARD_ASKS` and `SHEET_ASKS` in `web/src/lib/orbit/ask-here.js`. False, and the Board's card, or the sheet and the names, are as they were.

Code: `web/src/lib/orbit/ask-here.js` (which items, what shows; no React), `web/src/orbit/AskHere.jsx`, `ask-here.css`; `setMarks` in `id-names.js` for the tag. Tests:
`web/test/orbit-ask-here.test.js`.
