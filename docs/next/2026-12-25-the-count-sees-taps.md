# The count sees taps (built 2026-12-25, staged, not committed; needs a web build and a server restart, in either order)

The count of what gets opened has fourteen more names, for what was built since 2026-12-20 and left no trace of its own, so that taking out what nobody uses can rest on a count. The names and how a page and a server of different age get on are in [the README's section](../readme/what-gets-opened.md).

**Choices**

- **The page asks the server which names it takes**, at the first tap that has a new one, and not as the page is put away: that is when most counts are sent, and no answer would come in time. The server needed no new route, since reading the count has always listed its names.
- **A name an older server does not list is let go.** Kept, it would arrive days later under the wrong day.
- **Marks, not calls.** Thirteen of the fourteen are found by a class, an id or a label that was there. Ask Jarvis had none, so its button got the class `o-askjarvis`, which styles nothing.
- **Not now and Drop it count in what they open.** The first tap changes nothing yet.
- **Answer one at a time has two names from now on:** `onebyone` when it was opened from Needs you, `chatrun` when from Chat, so that the button in Needs you can be judged alone. The old name kept the old place. Between the page build and the server's restart a run from Chat is counted by neither.
- **Stepping out is known by its button's id.** Another test keeps its classes out of every other file.

**What the numbers can't say**

- A look at a line that needs no tap (Before bed, What went without you, a project's own words) is no tap, so zero there means "never tapped", not "never read".
- `onebyone` from before that page build mixes both ways in, and an older page left open goes on mixing them until it is loaded again.
- `onebyone` and `chatrun` count a tap in the screen: one that was opened and left with a key alone is not counted.
- `chatanswer` and `askagain` count a tap, also one the page did not take because it came too soon.

**From the review of the landing** (staged after it; a web build and a restart, in either order)

- **The file may be 128 KB.** Its test measured the text without the indentation it is written with, so the old limit was nearer than it said. The test now measures the file.
- **The page's question gets the names alone** (`?names`). An older server does not look at that word and answers with everything, which the page reads as before; an older page asks without it and is answered as before.
- With it, one sentence for [Drop it](../readme/drop-it.md): when he only says to leave a dropped question, nothing changes.

  Checked as below, the new page with the server of the first landing and that page with the new server included. Not checked: a real phone.

**If this has to come out:** take the fourteen out of both lists, and `:not(.o-through *)` out of the mark of `onebyone`. The server skips a name it does not know in its file.

**Checked.** Web suite: all 1,851 pass, in New York and in Tokyo time, but for one time limit of another feature's test, which is missed in full runs on a busy machine and holds alone. Server suite, before the last two names came: the known sandbox failures of the base, by name, and no other; the count's own server tests again after. Deliberate breakages: 59 of 59 caught. A headless Chrome over the real count route, with everything invented: a new page with a new server, with one from before this change, and with one that gives no answer about its names; and an older page with a new server. One run opened from Chat and one from Needs you, each under its own name. Each of the fourteen was counted there by a tap on its real part of the page, and names and numbers were all that left it.
**Not checked:** a real iPhone or iPad; that nothing counts during Check this iPhone in a real page (the tests check it, by the guard that was there).
