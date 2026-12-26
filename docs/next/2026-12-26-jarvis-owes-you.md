# Jarvis owes you (build 45, built 2026-12-26; needs a restart and a web build, and the lead's own program)

What the lead said he would tell the owner stands on the Overview until he has. How it works, and the exact call for the program that writes the promises down, are in [the README's section](../readme/jarvis-owes-you.md).

**What was chosen, and why**

- **The lead's saved follow-ups do not feed the list; one command of his writes both, under one id.** That file was weighed first, since a promise with a time already is a follow-up. Against it: a follow-up's words are a note to himself, not what the owner will hear; many were never promised to him; each needs a time, so one that waits on a run or an update has no place there; and any program may write the file unchecked. So the server never reads it, and the caller gives the id: the follow-up's own. The promise is still written once.
- **A time or a tie is required.** The owner's rule is that "I'll tell you when" is only said when something will wake the lead then. The server can't see that something is set, but it can refuse a promise that nothing would ever call in.
- **A run that went quiet keeps its line, as late.** The plan lets a line go when its run ends. Quiet is no end the lead hears of, so closing it there would hide the very promise nobody kept. The same for a run that can't be found, a board item that is gone and, since [the small points of its review](2026-12-26-small-points-of-two-reviews.md), a run that ended with trouble.
- **Late from a quarter of an hour past the time,** so the follow-up that fires then can deliver before the page calls it late. Due at most 13 days ahead, so that the last one can still be late, and be seen late, before the 14 days are over.
- **The late event goes at night too.** It wakes the lead, not a device; what he may send at night is his own rule, and the event's words say it.
- **No row in "Try it once" and none in Switches.** There is nothing to tap. It turns off by the program not calling.

**Next**

- **The lead's program** (his repo): one command that saves the follow-up and makes the call with the same id, a done that closes both, and a look at the list after his restart and on the late event. Until it is there the list stays empty, and nothing shows.

**Checked**

- Server: 5,071 tests, 38 more than on the tree below this one, with the 81 known sandbox failures and no other, compared by name. Web: 1,874 of 1,874. The touched server files and the page's own test also in `TZ=Asia/Tokyo` and `America/Los_Angeles`.
- Deliberate breakages on a scratch copy: 52 on the server and 13 on the page. Four on the server got through at first and have a test now; all are caught.
- The page in headless Chrome, over the real rules and route with invented promises, at 390, 320, 820 and 1440 pixels, light and dark: no list when empty, four rows and Show all, markup as words, contrast, nothing wider than the page, under Needs you, and This morning's line.
- The real `server.mjs` on a scratch home and port, with a transcript of an invented run: written over the socket, read by a paired page, refused on the port, kept over restarts, closed by the item and by the run's end, late, and told to a connected channel once.

**Not checked:** the lead's real program (there is none yet), a real run of his, a real update that closes one, a night, and a real iPhone or iPad.

**To take out:** revert the commit, build the page and restart. `server/data/owes.json` can stay; an older server doesn't read it.
