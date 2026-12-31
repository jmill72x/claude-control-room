### When builds wait to land, the lock screen says so (single-pane build 114; built 2026-12-30)

Jarvis can send one numbered list of builds that are ready to land, and one answer lands them (`cp-sheet --issue` in the jarvis repo
prints it, and he posts it word for word). Its notification reads "3 builds are ready to land" and, under it, "One answer lands them",
in place of "Jarvis" and "New message". A tap opens the Chat at that message.

- **Only the number is taken from the list:** no build's name, no repo, no word of it (`landingTitle` and `landingWords` in
  `server/lib/landing-push.mjs`; `payloadFor` in `server/lib/chat-push.mjs` lets nothing else through). The address a tap opens and the
  notification's tag name the message by its place, its id and a hash. None of them is shown.
- **Which message is a list:** one in the exact form the program writes, first letter to last: the head with the list's id, the numbered rows, and the
  last line, which the server works out again from the rows' numbers and compares. A list quoted, in a block of code, or with one more word
  is an ordinary message. The number counts every row, also one he held before.
- **To whom and when it goes** is as for any chat message ([when a message asks him something](when-a-message-asks.md)): not to a device that is
  looking or was in the last 10 s, and once inside a minute that a "New message" began. Chat notifications have no quiet hours of their own, so this has
  none. "Answer buttons in Chat" in Switches doesn't matter to it, since a list has no buttons.
- **The words are chosen as the push goes.** If he has answered by then, or Jarvis has written something else after the list, it says "New message".
- **While the phone can't be reached,** a later "New message" doesn't take its place at the push service: it has a Topic of its own,
  `jos-landings` ([Push Topics](push-topics-and-why-a-refused-push-now-says.md)). A newer list does. The service keeps it for an hour.
- **The rule of one screen:** a list asks him something, so it may have 1,200 characters although he wrote nothing lately
  (`server/lib/one-screen.mjs`). A program writes up to 850, and Jarvis can't shorten them: without this a longer list was refused.

**When it goes from the lock screen**

The list is over when he has written anything in the Chat after it (a Shortcut's message doesn't count), when a newer list came, after twelve hours, or
when the message was edited, whatever it says now (`landingsOver`): `jarvis/cp_answer.py` takes no answer to an edited list. JarvisOS, open on that device, then closes the notification, by the
same look as [an approval card's](a-cards-notification-goes-when-it-is-over.md): as it opens, comes into view or leaves, and every 20 seconds
while it is in view. The page asks `GET /api/card-notices` with the hash of the tag.

**The rows have the numbers they were written with.** A list may hold rows 2 and 5, and he answers by those numbers. Until 2026-12-30 the Chat counted on from
the first and drew them as 2 and 3 (`numbers` in `web/src/lib/orbit/markdown.js`). Read aloud says the same numbers ("2: ..."), in either voice.

**The list itself says so in the Chat**

An iPhone can still show an old list's notification, and a tap on it opens the Chat at that list. So a list has one line under it, on every device,
exactly when its notification may go (`web/src/lib/orbit/landing-over.js`, drawn by `Chat.jsx`; the page works it out from the messages it holds):

| What happened after the list | The line |
|---|---|
| He answered it (below) | You answered this list. |
| He answered it, and a newer list came | You answered this list. A newer one is below. |
| He only held something back: "hold 5" | So far you only held something back here. |
| A newer list came | This list is over. A newer one is below. |
| Twelve hours passed, or it was edited and its first line still stands | This list is over. Ask Jarvis for a new one. |
| He wrote anything else | You wrote after this list, so it may be over. |

**"You answered" is said only of a message that surely was an answer to that list,** since he would leave a list that says so. It is a C&P and nothing else, with
numbers that are all on the list, or with "all" or "both" where its last line offers "C&P all". A C&P alone counts only for a list that offers it (one row),
and only if Jarvis had said nothing in between or it is a reply to that list. It is not an answer when it was a reply to another message, was sent from a
Needs you card, a failure's card, Ask Jarvis, a story question or any other button, came late or with a file (a voice note too), was sent before the list or within
20 seconds of it, or never reached Jarvis. Nor while it is still on its way to him, or when he wrote something before he had it: it may have come late, or in
the middle of a step. "C+P" is none either, since that program doesn't read it. `cp_answer.py` refuses most of these too, or asks. Then the line is the last one, and it says "may be" because the
program still takes an answer to the newest list. A list too long for the screen opens at its end after a tap, where the line is.

| Not possible | |
|---|---|
| "You answered this list." is a little too sure in three cases. In each Jarvis asks again and nothing lands | He answered a list of one row with "C&P" alone while an older question of Jarvis's was still open. He wrote against a row between the list and the C&P. Or his answer reached Jarvis more than five minutes after the tap, and Jarvis had written nothing in between |
| On a phone where JarvisOS isn't opened | The notification stays, also when he answered on the iPad. iOS lets no push take one away without showing another, and runs none of our code for these pushes |
| A list Jarvis called back in his own program (`cp-sheet --void`), or an answer on it that landed only a part | The server doesn't see that program's files. The notification goes, and the line comes, with his next message, the next list, or after twelve hours |
| A list from before a restart of Jarvis that began a new session | The program looks for the list in its own session, so it takes no answer to an older one. The server can't tell that such a restart happened, and the list has no line until his next message, the next list or twelve hours. So Jarvis calls every open list back after one, tells him, and sends a new one |
| Letting a newer list take the older one's place there | iOS shows both until JarvisOS is opened |

**What must change together.** The text is written in one repo and read in this one. When `message`, `row_line`, `answer_words`, `spoken`,
`COUNTS`, `MAX_ROWS`, `SCREEN_MAX`, `SHEET_ID` or `LIFETIME` changes in `jarvis/cp_sheet.py`, change `server/lib/landing-list.mjs`,
its copy for the page (`web/src/lib/orbit/landing-list.js`, held equal by a test) and `server/test/helpers/landing-lists.mjs` in the same round. If that is
forgotten, nothing breaks and no test fails: the push says "New message" again, no list has a line under it, and a list over 600 characters that comes
unasked is refused. When what `cp_answer.py` takes as an answer changes (`READ_AFTER`, `refused_kind`, `open_ask`, `delivery`), look at `kindOf` in
`web/src/lib/orbit/landing-over.js` as well.

**To turn it off:** `LANDINGS_ON = false` in `server/lib/landing-push.mjs`, and restart the server. The line under a list stays: for that one, take `listOver`
out of `Chat.jsx` and build the page. Tests: `server/test/landing-push.test.mjs`, `web/test/orbit-landing-over.test.js`, and
rows in `one-screen.test.mjs`, `web/test/orbit-push.test.js` and `web/test/orbit-card-notices.test.js`.
