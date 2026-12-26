### Drop it: a question you won't answer (built 2026-12-25; page and server)

An open question can be answered, or put off with Not now. **Drop it**, beside Not now, is the third way: it tells Jarvis that no answer is coming and that he should stop asking.

1. **Drop it** asks "Tell Jarvis you won't answer this, and to stop asking?" with a second **Drop it** and **Keep it**. The second one takes no tap for its first 0.7 s, so a double tap drops nothing.
2. For ten seconds, or until he leaves the page, the card reads "Dropped" with **Undo**, and nothing has been sent. Undo, and the question is as it was.
3. Then it goes to Jarvis, and the card reads "Dropped 3:10 PM, waiting for Jarvis" until he has taken the question off. **Answer it after all** stands there meanwhile.
4. After that, **Your answers** keeps the row for a week, and says how to get the question back: tell Jarvis in the Chat tab to ask it again.

- **It changes nothing by itself.** It is a chat message with a fixed token, `drop`, the question's print and no words. Jarvis reads the server's line (`dropIs` in `server/lib/answers.mjs`): it is no answer, not a yes, not a no, not a choice and not a report
  that anything is done; do nothing the question asks about; clear the ask, keep the item, take it off the ready list if it is on it, and write one given line on it: "Jeff dropped this question on 2026-12-25: no go-ahead, and don't ask again unless he brings it up." Don't ask it again in other words; when he brings it up without answering it, the question goes back as the item's ask and the line comes off in the same save, so a mention alone never makes the item workable. When he only says to leave it, nothing changes. It goes back in slightly different words: in the same ones it is still the question he dropped, and the card says so; if a date passes, say so once. The line that it is an OK for none of the safety steps stands under it as under every answer.
- **Where:** on a decision and on a thing to do, wherever their answer box is: Needs you, a card open on the Board, the sheet behind a name, and Answer one at a time. Not on a question that waits on his own words, and never on an approval card.
- **When it takes a tap:** as Not now does. With words in the box, or an answer that did not go, there is something to send or clear first.
- **Counts.** From the tap on, a dropped question is in no count: the number of Needs you, its tiles and places, a desk's chip, the run, and the button of [Go through them](go-through-them.md). "Your answers" and the picks list count it as dropped, not as answered. Its card stays in the list, and the line there says so. In the run it stays on
  the screen with its Undo until Next, and the end reads "You answered 2 and dropped 1."
- **One line more, always, on a P0 and on an item due today or overdue:** "It is urgent: a P0, or due by today. Dropping it takes care of nothing, and nobody asks you again." On another one where the question names a sign-in, a password, a date or something that runs out, or the item has a due date:
  "It may name a date, a sign-in or a security matter. Dropping it takes care of none of them: what runs out still runs out." That goes by a short list of words (`dropWarning`): days and months, short ones too, "the 14th" and "12/30", but no fraction such as "1/2 inch". Both are only something to read.
- **Its words elsewhere:** the row in "Your answers" and the Chat bubble read "Question dropped, no answer". "Drop it" under a title could read as a yes to it.
- **The idle wake-up** counts every open item with no question as workable, a dropped one too, so its text says: "One that says its question was dropped is not workable while it says so." It goes by that line, so both use the word "dropped".
- **The page put away or closed** within the ten seconds sends it at once: a phone may never run the timer then. A new build of the page waits for it.
- **It may not go:** "Not dropped: …" stands on the card, the question is open and counts again, with Try again where that can help. A question reworded meanwhile is not dropped, and says so; reworded after it, it is a new question and asks again.
- **Two devices:** dropped on both, it is dropped once. If the other one answered first, that answer stands and "Your Drop it was not sent" is said.
- **An older page or server.** A page draws the button only for a server that says it knows it (`drop` in `GET /api/answers`); a server from before it refuses the token. An older page shows a dropped question as still open, and its answer is refused because there is one.
- **The switch:** `DROP_ON` in `web/src/lib/orbit/drop-it.js` takes the button from the page. Its twin in `server/lib/answers.mjs` makes the server refuse it, and then no page draws it either.

Code: `web/src/lib/orbit/drop-it.js` (words, the warning), `answers.js` (`drop`, `undoDrop`, `flushDrops`), `web/src/orbit/DropIt.jsx`; `server/lib/answers.mjs`. Tests: `web/test/orbit-drop-it.test.js`, `server/test/answers.test.mjs`.
