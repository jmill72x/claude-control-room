### The question of the day, in Chat (board 3be4a84e; built 2026-12-25)

The [question of the day](question-of-the-day.md) is one row at the end of the Chat thread: "Today's question, for your posts", the question, and **Answer**, **Another**, **Not today**. It is there on weekdays from 7 AM to 9 PM, from the first
time Chat is opened. There is no card in Needs you, no time to pick and no notification.

- **Answer** sends nothing. It puts the question over the message box, with the cursor in it. What is written there from then on, typed, dictated or as a voice note, is the answer, kept on the device with its question from the first letter. The Chat's
  own Send sends it, exactly as the card did: the same line of the server's before the words, the same parts for a long one, the same record, and an OK for nothing. Then the row says "Told 11:05 AM".
- **The answer is never the message, nor the message the answer.** Answer is offered only over an empty box, and the two texts are kept apart: the answer in the question's own storage, the message in the Chat's. The cross puts the question back; its words stay
  with it, and the row says "Your answer so far, 12 words" with **Go on** and **Discard…** (which asks again). So after a reload, and on a later day, for the older question, before the new one.
- **An answer not begun does not stay.** With no word, no sent part and no voice note under it, the question goes back to its row when Chat is opened again or the page comes back into view, so that what is typed then for the lead is a message. Never during a visit.
- **An OK is asked about.** When the whole answer is a go-ahead and nothing else ("C&P", "Yes", "Go"; `isGoAhead` in `choice-rule.js`), Send asks first: **Send to Jarvis instead**, an ordinary message, or **It is my answer**. The message carries the time the words were written: more than five minutes ago, the question says when, and the lead gets it marked late (`chat-late.mjs`), so an old OK is never a new one. With no time, or one that can't be right (before 2020, or more than a minute ahead: a clock that was wrong), only **It is my answer** is offered. A spoken one stays a voice note; one the Mac could not write out goes with its recording alone. Coming back to the page takes the question away until the next Send.
- **Words alone.** The server takes no file, recording or reply with an answer. A voice note's words go; the recording does not, and the strip says so. A recording is on the Mac from Stop on, and is deleted there after about an hour.
- **A voice note belongs to what it was begun for.** Its words go there, whatever stands over the box by then ("Ask Jarvis" on an item can replace the question while a note runs), and the page says so. Its recording goes with nothing else; one that could not be written out stays by the box, to be played or removed. While a note is recorded or written out the cross waits.
- **Another** is the card's Swap, **Not today** as it was, with Bring it back. Five of those in a row pause it. Turn it on stands in the row then, and with Turn it off always in Chat's settings, under "Question of the day". Paused in Switches, the server takes no answer and no Another from that moment, also from a page that was open (`whileOn`).
- **What became of it** ("Told", "Not today", another one on its way) is said on the visit in which the row asked, until the next ordinary message. Only an answer the lead has still to save is said on every visit, since it holds the next question back.

**Whose turn it is** in the thread is said in one place, `whoseTurn` in `web/src/lib/orbit/chat-turn.js`: an approval card, then the answer buttons, then a question of the lead's (his newest message has a sentence that ends in a question mark, and nothing was written since),
then the [line about cards that refused themselves](ask-me-again-in-chat.md), then the [line that goes to an earlier question](still-open.md) of the lead's (for its first two hours; then it stands over the message box while this row is there), then this row, and only then the [line about a new thing](new-where-you-are.md). So those two are never there together: on a weekday the new thing waits until the question is answered or put away. The row goes in the same draw as a card comes, and the card's buttons don't move for it.

**It keeps away** also with anything in the message box, while a voice note runs, for ten minutes after a message the lead has not answered, and until the question has been read from the server on this visit. It comes after all that has stood still for 600 ms; its buttons take
no tap for 700 ms after it came, changed or moved, or after a scroll. Further up in the thread nothing moves when it comes or goes.

**The question is another program's text** and is drawn as text alone, in the row and over the box.

**To put the card back:** `STORY_IN_CHAT` in `web/src/lib/orbit/story-place.js` false and `STORY_TIMED` in `server/lib/story-question.mjs` true (a test holds the two opposite), a restart and a page build. A time once picked is still in the server's file.

Code: `web/src/lib/orbit/story-row.js` (what it shows, when it keeps away), `chat-turn.js`, `web/src/orbit/StoryRow.jsx`, `storyBox.js` (the message box while answering), `story-row.css`. Tests: `web/test/orbit-story-row.test.js`, `server/test/story-question.test.mjs`.
