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
- **The rule of one screen:** a list asks him something, so it may have 1,200 characters although he wrote nothing lately
  (`server/lib/one-screen.mjs`). A program writes up to 850, and Jarvis can't shorten them: without this a longer list was refused.

**When it goes from the lock screen**

The list is over when he has written anything in the Chat after it (a Shortcut's message doesn't count), when a newer list came, after twelve hours, or
when the message was edited into something else (`landingsOver`). JarvisOS, open on that device, then closes the notification, by the
same look as [an approval card's](a-cards-notification-goes-when-it-is-over.md): as it opens, comes into view or leaves, and every 20 seconds
while it is in view. The page asks `GET /api/card-notices` with the hash of the tag.

| Not possible | |
|---|---|
| On a phone where JarvisOS isn't opened | The notification stays, also when he answered on the iPad. iOS lets no push take one away without showing another, and runs none of our code for these pushes |
| A list Jarvis called back in his own program (`cp-sheet --void`), or an answer on it that landed only a part | The server doesn't see that program's files. The notification goes with his next message, the next list, or after twelve hours |
| Letting a newer list take the older one's place there | iOS shows both until JarvisOS is opened |

**What must change together.** The text is written in one repo and read in this one. When `message`, `row_line`, `answer_words`, `spoken`,
`COUNTS`, `MAX_ROWS`, `SCREEN_MAX`, `SHEET_ID` or `LIFETIME` changes in `jarvis/cp_sheet.py`, change `server/lib/landing-push.mjs` and
`server/test/helpers/landing-lists.mjs` in the same round. If that is forgotten, nothing breaks and no test fails: the push says "New message" again, and
a list over 600 characters that comes unasked is refused.

**To turn it off:** `LANDINGS_ON = false` in `server/lib/landing-push.mjs`, and restart the server. Tests: `server/test/landing-push.test.mjs`, and
rows in `one-screen.test.mjs`, `web/test/orbit-push.test.js` and `web/test/orbit-card-notices.test.js`.
