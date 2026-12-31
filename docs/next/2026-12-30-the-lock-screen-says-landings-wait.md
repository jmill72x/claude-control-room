# The lock screen says when builds wait to land (single-pane build 114; built 2026-12-30, staged, not committed; needs a restart, and a web build for the tap and the clearing)

What it does, and what must change together with the jarvis repo: `docs/readme/when-landings-wait.md`. The list itself is switched off in the
jarvis repo for now, so nothing shows until the owner turns it on there.

**Choices**

- **The whole text is matched, not its first line.** The last line of the list is worked out again from the rows' numbers and must be the same. So
  a message about a list never passes for one. The price: a change of that text in the other repo turns this off without a sound, so
  both files that hold it name the other side.
- **No new switch and no line in `server.mjs`.** `askLine` answers for a list first, and for choices after that.
- **Anything he writes ends it, not only an answer.** The server doesn't read his words. He has seen the list by then.
- **The page's question for approval cards is used for lists too** (`GET /api/card-notices`, a hash each). An older page or an older server
  in between closes nothing and breaks nothing.

**Found on the way, and fixed: a longer list would have been refused.** The rule of one screen lets 600 characters through when he wrote nothing in the
last ten minutes and nothing is asked. It knew a list only by a line the program no longer writes ("Answer (the whole message):"), so
a list of 601 to 850 characters, sent unasked, would not have arrived. It counts as a question now, with 1,200. The old line still passes.

**Left**

- The table in `docs/readme/the-chat-with-the-lead-agent.md` ("A message from Jarvis fits one phone screen") doesn't name the list yet: another build
  had that page open. Its row "Any other" should say so, and the old sheet's row can go with `SHEET` in `one-screen.mjs`.
- Another message of Jarvis's right after the list, while the push still waits its 10 s, makes it "New message". His rule is to send the list last.
- A list that comes inside the minute after a question's push gets no push of its own, as for a second question.
- Not seen on a real iPhone or iPad: the notification, the tap, and that closing takes it off the lock screen.

**Checked**

- The form against the program's own output: its `message` for 3,120 made-up lists, all of up to 1,200 characters (3,002) known with the right number, and none
  with one character of the last line changed. The lists in the tests are the same to the letter as what it prints.
- Broken versions of the code, one at a time: 47, each caught.
- Both suites on the staged tree beside the commit it stands on, in the sandbox: the same tests fail by name on both (81 of the server's, which want
  sockets and programs that it doesn't allow; one of the page's, which measures time). The page builds.
