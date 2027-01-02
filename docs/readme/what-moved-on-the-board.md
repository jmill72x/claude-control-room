### What moved on the Board (single-pane build 59, board e0f36756; built 2026-12-25)

Many hands write the board between two looks at it. The first thing on the Board now says what is different since the owner last looked, on this device:

> Since 2:10 PM: 3 new, 4 finished, 6 with new notes, 1 asks you now.  **Show them**  **Seen**

- **The line** stands above the controls and the lanes. No news, no line: it never says that nothing moved. Each item is counted once, as new, finished, with new notes or changed. The ones that
  now wait on the owner are counted beside that ("asks you now", "waits on your word"), so a new one that asks is in two numbers. Open items that left the board are "gone from the board".
- **Show them** shows those cards alone, all of them, in their lanes, and takes the owner and priority filters off. Each card says what changed: new, moved to Done, opened again, back in Done (from the archive), now P1, new notes,
  reworded, asks you now, new question, question cleared. A closed card with new notes shows what was added, from the start of a word, and with "…" before it when something stands before it. A card he
  has open, or an Edit text form of his, stays in the list. An open card marks what was added, also when it stands in the folded working notes. **Show every
  card** ends it, and so does leaving the Board. A card he deals with in that list stays in it.
- **Seen** ends the line at once, in every tab of this device.
- **When a look is over.** A look counts by the owner's hand on the Board: a finger, the wheel, a key. A page left open, or one that loads itself, has not been looked at. Looks less than ten minutes apart
  are one, so a hop to Chat and back does not lose the line. At the first look after that, the line counts from the end of the look before.
- **News counts as seen only once its line was on the screen,** whole and with nothing over it. The line stands at the top and does not follow him: what comes while he is further down
  is said until he has had the line before him, and at the next look too.
- **"Asks you now"** goes by the same rule as the answer box ([answer where the question is](answer-there.md)): not one that was put off or answered, on any device. A device that may not
  answer says "new question" and counts it as changed.
- **What the owner changes himself** on this device's page is no news to him; what others changed of the same item is, and so is the question of an item that was new to him. A change that could not be saved is taken back here too.
- **What the device keeps.** One entry in the browser's storage, `jos.board.moved`: hashes of each item's id, title, lane, priority, question and text, and the text's length. No word of an item. For done
  items the newest hundred are kept so; of the older ones only that they were there. Nothing goes to the server or into a log, but for one count a look of taps on Show them
  (`moved`, see [what gets opened](what-gets-opened.md)).
- **What that entry gives away.** The hashes are short and have no secret in them. Who can read this browser's storage can find each item's lane and priority by trying the few there are, tell
  how long its text is, and check a title or a text he already guesses. He can't read one he does not guess.
- **What it can't tell, it leaves out.** A device's first look, a mark that is damaged or has times no look can have had, a board that could not be read, or a list older than the mark: no line. Where storage takes nothing it works
  until the page is closed. After the clock was set back it says "Since your last look".
- **What it does not follow:** the due date, the area, the owner and the marker for agents; and who made a change. Hidden characters and other spaces are no change.
- **Three things it stays quiet about:** a question put off that comes back on its day, one cleared and then asked again in the same words, and a hidden character that turns the direction of a
  text. (`asked`, the time of a question, is no help: only the kind `word` may have one, and one filled in later would be told as a new question.)
- **Nothing moves under a finger.** The cards keep their place on the screen while the line comes, grows or goes. For 0.7 s after that nothing on the Board takes a tap (in the [Doing lane](a-shorter-doing.md) the buttons are dim meanwhile), and
  an open card's answer box has its own hold besides (`usePlace.js`).
- **The switch:** `MOVED_ON` in `web/src/lib/orbit/board-moved.js`. False, and the Board is as it was.

**A save that is never answered ends after 90 seconds** (`SAVE_MS` in `useBoard.js`; on a weak line it may take that long, as the whole board goes out and comes back), and a read whose answer has not begun after 30 (`ANSWER_MS`). Saves go one at a time, so before this one that hung held every later one back,
and Save stayed grey until the page was loaded again. The Mac may have taken it all the same: the page says that it isn't known, and reads the board again to show what is there. An open Edit text form says the same under Save. Tapped again, nothing is written twice, and words of his that are on the board already are not offered to him as added.

**Edit text never writes over what others put on the item** while the form was open. Save writes only the fields the owner changed, over the item as it is by then. When both changed the same one, nothing is
saved: the form stays with his words, and under Save stands what was added (or what the field says now) with **Put it after mine**, **Use only mine** and **Drop mine, use this**. What comes after that choice
asks again, and "Not saved yet: tap Save" stands there until it is. What he types while a save is on its way stays in the form; only the fields that save wrote count as his known words from then on, so notes he has
not seen are never taken for his change. Two cards of one item share the form and its save. The form goes along when the card changes its lane or is filtered away. Words of his for an item that has left the board stand above the lanes until he taps **Discard**. Leaving the Board, Cancel
and Escape drop the form. (`mergeEdit` and `savedDraft` in `board.js`, `web/src/orbit/EditText.jsx`, `useDrafts.js`; `web/test/orbit-board.test.js`. `MOVED_ON` does not turn this off.)

Code: `web/src/lib/orbit/board-moved.js` (the rules; no React), `web/src/orbit/useBoardMoved.js` (when a look begins and ends, the storage), `web/src/orbit/BoardMoved.jsx`, `board-moved.css`;
`only` in `boardView` (`web/src/lib/orbit/board.js`). Tests: `web/test/orbit-board-moved.test.js`.
