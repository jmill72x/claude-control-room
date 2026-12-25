# The question of the day comes to Chat ("single pane" build 60, board 3be4a84e; built 2026-12-25 on top of "New, where you are", staged, not committed; needs a restart and then a web build)

The question leaves Needs you and is one row at the end of the Chat thread, with Answer, Another and Not today. How it works is in [the README's section](../readme/question-in-chat.md).

**Order:** restart first, then the page. The other way round, a time once picked still holds the question back until that time and still sends the notification, whose tap opens Chat. Nothing is lost in between.

**Choices**

- **One place says whose turn it is** (`lib/orbit/chat-turn.js`): a card, the answer buttons, a question of Jarvis's, this row, the line about a new thing. `NewHere.jsx` is as it was: it is told of anything before it as of a card. Without that build, only its line in `Chat.jsx` and the test that holds the two apart go.
- **Neither waits behind the other for ever by accident:** on a weekday the new thing comes once the question is answered or put away, or at a weekend. With the question left standing all day, there is no new thing that day.
- **A question of Jarvis's** is a rule on his newest message: a sentence ending in a question mark, not in code, a quote or a link. A question put without one is missed, and the row may then stand under it; it covers nothing there.
- **The answer's words never enter the Chat's draft.** They stay in the storage the card used, so words begun on the card are there too, and a tap on Send can't send the one as the other. All writes to the box go through `writeBox`, and Send asks the same thing first.
- **Answer needs an empty box.** The row is not there with words in it, and the tap itself looks once more.
- **A server word was needed after all:** the time he once picked held the question back, and the notification would have gone on. `STORY_TIMED` turns both off and keeps the time in the file.
- **A sent answer counts at once on the page,** before the next read of the server: else the question would be asked again for a moment after Send.
- **StoryQuestion.jsx stays whole,** drawn nowhere, so that the switch back is two constants and not a rebuild.
- **Turn it off** had its home behind the time picker, so it has one in Chat's settings now. Switches has "Question of the day: paused" as well: that one needs Face ID and hides this one.
- **No row in Try it once** for it: the question comes to him by itself.

**Second round, after the review** (two mediums, five lows)

- **A voice note keeps the question it was begun under** (`noteFor` in `Chat.jsx`, `keepNote` in `storyBox.js`). Before, "Ask Jarvis" on an item while a note ran put its words in the message box and its recording with that message.
- **A question nothing was written under goes back to its row** when Chat or the page is come back to, and not on a focus or during a visit, which would put words being said into the message box.
- **The words that count as an OK** are the list `choice-rule.js` had for the answer buttons, in both copies of that file, with C&P's spellings. "Approve" is new in it, which draws no button that was drawn before: a choice with that word had none already.
- A card stands still when the answer above it goes; a paste whose clipboard answers late does not land in an answer; the pause in Switches stops the send route at once; the strip says where a recording is; and the lead's lines say "question", not "card".

**Third round** (three lows): an OK sent to Jarvis instead carries the time it was written (`written` in `useChat.js`), so an old one is marked late for him and says its age to the owner first; a spoken one keeps its voice-note mark, and its recording goes along.

**Left**

- An ordinary message's voice note goes with that message also when "Ask Jarvis" puts an item over it meanwhile, as typed words do.
- Leaving the Chat tab before a voice note's words are written out still loses it without a word, as before this build: during the recording, the upload or the writing out. A later build holds the note at page level, as the draft is.
- An OK in other words than the list's ("Fine by me") goes as the answer. It approves nothing there: the server's line in front of it says so.
- With the row kept, `StoryQuestion.jsx`, `story.css`, `storyView` and the time and push part of the server can go, about a month after it is live.
- The recording of a voice note is not kept with an answer, as on the card, which had no recording.

**Checked:** the web suite in New York and Tokyo time; the server suite against the base by the names that fail in the sandbox; 108 deliberate breakages in the suites, all caught, and seven more of the second round in a drawn page; the page build; and a headless Chrome over the real service, chat, cards and choices at 390, 820 and 1440 px in light and dark: a card arriving while the row is up and
while an answer is being written (also on a screen 560 px high), the answer buttons, a question of Jarvis's, the thread read further up without the browser's own anchoring, words in the box, a voice note, a long answer with a failed part, an answer from the other device, Another, five times Not today, a reload. At 390 px, for the second round: "Ask Jarvis" on an item over a note that runs, and over one that failed; an answer not begun, coming back to Chat and to the page; an OK as the whole answer, both ways, also with a card up; the pause while an answer is written.

**A last small round** (staged 2026-12-25 on main 1955a3c; needs a web build, no restart): the time that can't be right and the recording that was not written out ([README](../readme/question-in-chat.md)); file names as written in a brief that asks, in the quote above a reply, and in event lines and notices ([papers](2026-12-25-paper-names.md)); Try it once's buttons also pause when a line of a row comes or changes. 14 more breakages, all caught.

**Not checked:** a real iPhone or iPad (the keyboard over a long question, dictation into the box, VoiceOver), a real recording, and the real `server.mjs` on scratch.
