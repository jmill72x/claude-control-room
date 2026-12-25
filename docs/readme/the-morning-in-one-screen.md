### The morning in one screen (built 2026-12-23; page only)

The morning brief and the weekly digest are long. In Chat each is one card: what is stopped or broken, "3 things
for today" with **Answer these 3**, and **Read the whole brief** for the rest. This morning has the same things
and the same button.

- **What stays on the card** (`web/src/lib/orbit/brief-fold.js`). The brief's own lines, unchanged: a card Jarvis
  waits on, how the jobs ran, everything under Needs fixing, and what the routine says it couldn't do. A line is
  left out only when it is one of the harmless kinds (a board item, a date, an update, a count, the
  digest's news), and the routine's own lines are matched whole, never by how they begin, so a line the page doesn't
  know stays in sight. The posting account's sign-in goes only while its last day is more than two days off, and stays
  when anything else is said of it. **The one exception:** under a digest's headings with words from the web, every
  "- " item goes but the known failures, for those words are not the routine's; a line there that is no item stays.
- **A brief the page can't follow shows whole:** no line on how the jobs ran, a heading it doesn't know, a table or a
  block of code. So does one with fewer than four lines to leave out. A message Jarvis writes himself is never folded.
- **The things for today are the board's, now** (`today-three.js`), not the brief's: P0 first, then what waits on
  his own words whatever its priority or date, then overdue or due within 7 days, then P1, three at most (the brief's
  own order). One that has its answer from any device, was put off with Not now, has a
  reminder still to come, or waits for steps he asked for is not among them. Until the board, his answers
  and his reminders are read, none is offered; when the reminders can't be read a line says that one he set aside may
  be here. One that needs his own words is named with no answer button, and opens Chat.
- **The button answers nothing.** It opens Answer one at a time with those alone ("For today · 1 of 3"). Closed, the
  panel's own button has every question again.
- **Only the newest one of today has them.** An older brief is folded too, and says its day and time.
- A card taller than the screen opens at its top. A message a search leads to opens whole.
- **The way back:** `FOLD_ON = false` in `brief-fold.js`, and a web build. Every brief is whole again, with the things
  for today under it.
- Tests: `web/test/orbit-brief-fold.test.js`, `web/test/orbit-today-three.test.js`.

