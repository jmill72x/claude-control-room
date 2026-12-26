### Still open (built 2026-12-25)

When Jarvis asked something in Chat and then went on writing, the question goes out of sight. A row above the composer then leads back to it: "Jarvis asked something at 3:04 PM." with **Show** and a cross.
Under it, when the board holds asks that only the owner's own words can settle: "2 asks on the board wait on your word, since 05-10." (when the first of them was asked) with a **Show** of its own.

- **It only goes there.** Show brings the message into view and marks it for a moment; of a long one the end, where the lead puts his question. The second Show opens Needs you, where "Waiting on your word" stands. Nothing here
  answers or sends, and an older message gets no answer buttons back.
- **It never shows words of the message.** What the owner types in Chat counts as an answer, and a short row can leave out who said it, or what else was asked. He reads the question where it stands.
- **What counts as a question:** a message of Jarvis's, not a routine's, with a sentence that ends in a question mark, wherever it stands, but not in code, in a quoted line or in an address. It is the rule that also says whether the last message asks (`asks` in `web/src/lib/orbit/chat-turn.js`), so the row and the
  [turn](question-in-chat.md) can't disagree. A status with a question mark in it counts too, and one between quotation marks; the cross is for that. For the row alone, choices (a), (b) that get [answer buttons](answer-here.md) ask without a question mark too.
- **Which one:** the newest message that asks, at most 12 hours old. While that is the last thing said there is no row, since it is read anyway.
- **It goes** when the owner writes anything in Chat. An answer on a card, an answer to the question of the day, Ask me again, In plain words on a board item, a message or a photo sent with a Shortcut, and a message whose Send was tapped before the question came are not that: they answer something else.
- **The cross** puts it away on this device alone, and a new question brings the line again. This browser keeps the one message's id (`jos-still-open`).
- **One thing at a time over the message box.** An approval card first, then the answer buttons, then a question that is the last message, then the [line about cards that refused themselves](ask-me-again-in-chat.md), then this line. For its first two hours the
  [question of the day](question-in-chat.md) and the [line about a new thing](new-where-you-are.md) wait behind it (`whoseTurn`). It goes in the same draw as a card comes, and the block it is in grows upwards, so no button of a card moves.
- **After two hours it holds neither back** (`HOLDS_MS`). The owner then sees both: this line stays over the message box, and the question of the day comes to the end of the thread, over it; on a day without one, the new thing comes at the top of the thread. An answer to the question of the day leaves this line, and its cross leaves
  the other. For a card, the answer buttons, a question that is the last message and the refused cards it makes way as before.
- **Not while he answers the question of the day.** As long as the message box holds that answer the row is gone, so he can't take that box for the one that answers the lead; sent or put away, the row is back.
- **The second line never stands alone,** since it would then stand for days. It is left out while the board can't be read, or was not read in the last 3 minutes.
- **No button takes a tap** in its first second, nor for a second after it moved or the page scrolled.
- **The switch:** `STILL_OPEN_ON` in `web/src/lib/orbit/still-open.js`, and a page build.

Code: `web/src/lib/orbit/still-open.js` (rules and words), `web/src/orbit/StillOpen.jsx`, `still-open.css`. Tests: `web/test/orbit-still-open.test.js`, `web/test/orbit-story-row.test.js`.
