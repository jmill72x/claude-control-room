# An old list of builds says that it is over (built 2026-12-30, staged, not committed; needs a web build for the line, and a restart)

What it does: `docs/readme/when-landings-wait.md`, "The list itself says so in the Chat". It comes on top of build 114 and has to be there before the
list is switched on in the jarvis repo.

**One build with two others of the same day,** so that one answer lands them: [the lines Jarvis reads have a file of their own](2026-12-30-the-lead-text-in-its-own-file.md)
and [at night an alert that can wait makes no sound](2026-12-30-a-quiet-night.md). And one line more: `GET /v1/status` on the channel's socket gives
`lastAnswerAt`, for the false "Jarvis isn't answering" alert. The jarvis repo's watch is built against that name.

**Found on the way, and fixed: the Chat drew a list's rows under wrong numbers.** Rows 2 and 5 stood there as 2 and 3, and row 6 as 3, since a numbered list
was drawn from its first number on. The line under it still said "C&P all but 5", so an answer by the numbers he saw named no build, or another one. Numbers are
now drawn as they were written, in any order and in every message. "1." on every line still counts on. **A list may not go out before the page
with this is built.**

**Choices**

- **When: the server's own rule** (`landingsOver`), worked out by the page from the messages it holds, with no question to the server. A test runs both over
  500 made-up threads and wants the same answer. The one difference: a list edited so that nothing of it is left has no line, since there is nothing to answer.
- **An edited list is over on both sides,** also when it still reads as a list: the program refuses an answer to it. Its notification goes too.
- **What makes a message a list is one file, there twice** (`landing-list`), as with `choice-rule`: the page needs it, and the server's file uses `node:crypto`.
- **"You answered" only when it surely was an answer to that list,** and otherwise "you wrote after it". A wrong "you answered" makes him leave a list that still
  waits; a wrong "may be over" costs him one more look. So any mark on a message that isn't known counts against it, and a C&P by voice note too, though the program may take that one.
- **"C&P 2" of two rows says "You answered this list."** although the other row still waits. He knows what he left out.
- **"A newer one is below", not "Answer the newest one":** the newest one may be answered or over as well, and says so itself.
- **A Topic for lists, `jos-landings`,** 12 characters. The price: a phone that was away gets both the list and a "New message".
- **The old sign-off sheet has no exemption any more.** Nothing in the jarvis repo's current commit writes "Answer (the whole message):". The release that
  runs there still has the old program in its own folder, but the lead's notes run the one in the main checkout.

**Left**

- **A list that Jarvis voided, or one from before a restart that began a new session, is not known here.** The server would have to read another program's
  private files, and the page to ask it. Left out: a newer list follows as a rule, and then the line is there.
- An open list that is longer than the screen still opens at its middle after a tap, as before. Only one with a line opens at its end.
- A quoted message (the one line over a reply) still leaves the numbers out.
- Not seen on a real iPhone or iPad: the push under the new Topic, and the tap. Not heard: the numbers in the Mac's own voice.
