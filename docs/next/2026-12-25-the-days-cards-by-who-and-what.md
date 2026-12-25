# The day's cards, by who and what ("single pane" build 63; built 2026-12-25, staged, not committed; needs a restart and a web build)

Before bed's line on the day's approval cards now says who asked and for what, how they ended and how long runs stood. How it works is in [the README's section](../readme/the-days-cards-by-who-and-what.md). It allows nothing.

**Why the count by kind said "couldn't be told" so often.** Not a fault, and nothing was lost on the way: that key comes from the card's Kind row, which has to be able to prove that a whole line only reads, and says "can't tell" at any variable, here-document or program it does not know. Real lines nearly all hold one. So the count has a reader of its own, by first words, which is never shown on a card. Run over the lines that raised the cards of five days, it left a handful as "other". The figures are in the build's report, not here.

**Who asked is a second gap, and a real one.** The channel relays a card without saying which thread asked. The sessions pass works it out from the transcripts, once a minute, while the call is open; a card tapped within that minute has no asker. The line says so.

**Where it differs from the plan**

- **Ten kinds of step, not nine:** `script` was added, since a program run by its path or through an interpreter was the largest part of "other".
- **The time comes from the same figures in the browser,** not through `filled.mjs`: it needed no second wire in `server.mjs`.
- **The time leaves out cards answered elsewhere,** because the server hears of those only once their call has run.
- **For the day it starts, the count by kind still stands,** so that half a day never passes for a whole one.

**Open**

- **The asker, from a card's first second.** The `PermissionRequest` hook is handed `agent_id` for a subagent. Neither the exact-command hook nor any other live entry passes it on; `deploy/add-needs-you-matching.py` (never applied) would. With it the "isn't known" part goes, and so does the same gap in the For row and the first notification.
- **The weekly event** (the three pairs of who and what that asked most) waits for the build that is in `events.mjs` first. The rows for it are in `card-count.json`.
- **A quiet evening shows no line,** since Before bed only comes up when something could stop the night. The time is still in Used it all?'s days.

**Checked.** The server suite: 14 new tests, the same 81 failures as the commit it was built on (this sandbox refuses what they need) and no other. The page's suite passes whole; 5 new tests. The new tests also in Tokyo's time zone. Deliberate breakages: 56 on the server and 31 on the page, all caught, two of them only after a check was added. Headless, invented figures, at 390, 820 and 1440 px, light and dark, 49 checks: the words, contrast 4.5, nothing over the side, no button in the line, the same time in both places, the day the figures begin, an older server, a night with nothing found.

**Not checked:** a real card, the real `server.mjs` running, This morning's days in a browser (the same component), Safari, a real iPhone or iPad.

**To take out:** the README's section says how.
