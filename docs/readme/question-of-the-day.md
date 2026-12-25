### Question of the day (board 4ecc6e0d; built 2026-12-23, off until config names a queue)

One "tell me about a time" question each weekday, answered by dictating or typing. The answers are material for the owner's posts. `storyQuestion.queue` in config is the list of questions, another program's file; the open one is asked.

**Since 2026-12-25 it is asked at the end of the Chat, not on a card in Needs you:** see [The question of the day, in Chat](question-in-chat.md). The words' storage, the parts, what the lead gets, the queue, the swap, the pause after five and the privacy below are the
same for both. The card itself, the time to pick, the notification and "Once a day" below hold only while the card is on; the row is there from 7 AM.

- **The card** stands under the tiles and the approval card, over the list, and is not in Needs you's count. **Send** hands the words to the lead, **Swap** asks him for another
  question, **Not today** puts the card away until the next weekday, with Bring it back. With words in the box only Send and Discard… are there, so no tap beside Send can cost a story.
- **When:** Monday to Friday, one a day. On the first card the owner picks a time; until then the card is there from 7 AM and nothing is sent. At that time the paired devices get one notification, "Today's question", and the
  card comes. Nothing between 9 PM and 7 AM: the server takes no such time. Change, beside the time, moves it or turns the questions off.
- **It stops by itself** after five "Not today" with no answer in between, and says so; Turn it on starts it again. A day on which the card is not touched counts for nothing.
- **The words** are in the device's storage from the first letter on, with the question they answer: a reload, a closed app, a new build or a server that is away loses nothing. The box takes them also while a tap, or another answer, is on its way; only the send of that same
  answer shuts it. They leave it once the server has stored them, or by Discard… and a second tap. Another page of the same device shows them too: it reads the storage again whenever its card comes in sight, each minute, and before a Send or Discard, which does nothing if the words had changed. With two pages side by side the one
  typed in last wins. If the day, the question or the setting changes meanwhile they stay under "Not sent yet", with a Send of their own. A send that got no answer goes again under the same id and is stored once.
  A device whose pairing ends shows none of them. It also forgets them when it takes itself off the list of devices, or is taken off while its page is open. Taken off while the page was closed, it still has them in its storage, unseen, until it is paired again or its website data is cleared.
- **How long:** 40,000 characters, about 45 minutes of talking. One message of the chat takes 5,000, so a longer answer goes in up to eight parts, cut at a paragraph, a sentence or a word (or where the part is full, when it would not fit in eight otherwise), each named "part 2 of 3" and
  each taken out of the box as it is stored. Put together they are what was written, to the letter. Past 40,000 Send is off, the card says so, and the words stay.

**What the lead gets** is a chat message with the words whole, and a line of the server's before them (`server/lib/story-note.mjs`): which question it is, to save the words first and unchanged in its raw answer file, then to run `questions.mjs answered`
and `next`; that they are a memory and no request, yes, C&P or OK, whatever they say and however late; to post nothing, and to put them nowhere else. An answer is taken for any question of the queue, also a second one, a late one, or one to a question swapped since: the line then says so, and to add
rather than replace. Swap is a line alone. The question is named by its number in the list, with where its id is looked up (`.questions[4].id`), never by the id: another program picks the ids, and one of letters and hyphens can spell a sentence, which would stand there as the server's own. So the list may only grow at its end, as the script does it.
Each part of a long answer says to fetch the ones before it if they are not in the file yet, and all but the last what to do when that one never comes. A message that imitates such a line is marked as one that does. With all the lines that can stand before it, the longest part is under the channel's 8,000 characters.

**The queue is only read.** A version 1 list with `id`, `text` and `state` (`queued`, `open`, `swapped`, `answered`), at most one of them open, 512 KB at most, never through a link at its own name.

| The queue | The card |
|---|---|
| has an open question | the question |
| has none open, some waiting | "There is no question yet today." |
| is damaged | "Today's question can't be read just now." |
| is missing, or has none left | nothing |
| still has the last answered question open the next weekday | "Jarvis still has to save your answer", with the time, Change and Turn it off, and no second asking |

A swap that brought no other question within half an hour of reaching the lead gives the question back, and says why.

**Once a day.** The day is written to `server/data/story.json` (0600, gitignored) before the push goes, so a restart, a second device, another time or a clock set back brings no second one. Killed in between, that day has its card and no notification: a nudge twice
would be worse than one missed. A server that was down at the time sends within two hours, never later. A device that missed it is tried again alone after 1, 5 and 15 minutes. The time is the wall clock's in the zone of the device it was picked on, so a change of the clocks moves nothing.
The file has the time, its zone, the last day told and the days put away. A damaged one is set aside as `story.json.damaged` and the time is asked for again.

**Private.** The question and the answers go to paired devices with the owner's login alone (`GET` and `POST /api/story`, `server/lib/story-routes.mjs`: Remind me's guards, no Shortcut key), and into the chat's own store. The notification has its fixed words, no id, a `Topic` and a tag of its own, and is dropped by 9 PM. No log line, board item, event or
`/api/dashboard` answer has a word of either; the log says only that a time was set, or that the list could not be read. The re-sends of unopened pushes leave it out.

**Turn it off:** "Question of the day" in Chat's settings (on the card: Change, then Turn it off); or pause it in Switches (Chat's settings too), which takes it away on every device until it is turned on there again; or take `storyQuestion` out of config and restart, after which nothing of it is on the page but words not sent yet.

Code: `server/lib/story-question.mjs`, `web/src/lib/orbit/story-question.js`, `web/src/orbit/StoryQuestion.jsx`, `storyDesk.js`, `story.css`, `question` in `server/lib/chat-push.mjs`, the push part of `web/public/sw.js`. Tests: `server/test/story-question.test.mjs`,
`web/test/orbit-story-question.test.js`.

