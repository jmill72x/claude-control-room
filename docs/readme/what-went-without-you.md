### What went without you (built 2026-12-25)

One folded line on the Overview, right under Needs you and the desks: "Without you today: 2 updates went in by themselves and 3 cards refused themselves. 4 changes landed in JarvisOS." A tap unfolds it: every standing word this server holds, since when it stands, how often it was used today, and **Stop**. **It only reads. Nothing on it gives a word or starts anything, and Stop only takes one away.** With nothing to tell there is no line, however many words stand.

**What it counts,** for today by the Mac's own clock, from midnight (`server/lib/without.mjs`):

| On the line | Counted from | Left out when |
|---|---|---|
| Updates that went in by themselves, and those that needed a look | the heal ledger: a restart begun by the day's or the night's yes, on the day it was closed. One he tapped, or one called off, is not in it | the ledger's file could not be read |
| Cards that refused themselves | the chat's record of them, whether or not he has seen to their line; not one whose call turned out open | the record could not be read, today or since; "at least" when some of it can't be vouched for |
| Changes that landed | the times of the commits on origin/main, as this Mac last fetched it (git-read, at most once a minute; "at least" past 300) | `toPush.gitRead` is not set, or git's answer is not a list of times |
| JarvisOS went back to an earlier version | this server's own starts: one on an older commit than the start before it | no earlier start is known, or a start's commit is not |

- **A figure that can't be read is left out, and never shown as 0.** So the line never says that nothing happened, or that nothing was undone: a change that was reverted by a new commit on main counts as one more that landed.
- **A landing is only a landing.** The server sees that it landed, not on whose word, so it stands in a sentence of its own, under no word, and the unfolded part says so.
- **The words:** updates by day ([their section](updates-go-in-by-themselves-by-day.md)), "Let updates in until 7 AM", and "Keep building until the reset", each stopped by the route it already had (`POST /api/updates/stop`, `POST /api/keep-building/stop`): one tap, no Face ID, any paired device. One that ended today for a reason other than his own tap says since when and why. The two limits after which a card refuses itself are shown too, without a Stop: they are set at the Mac mini. What Jarvis himself holds as a standing word is not here, because this server doesn't know it.
- **It never moves an approval card's buttons:** it stands below them, so it can come, grow and go. Stopping a word also takes away that word's own line above Needs you, as its own Turn off does, and the card below moves up then; its buttons take no tap for a moment after any move. The Stop buttons hold their taps in the same way (`usePlace`).
- **It is read** at `GET /api/without`, by a paired device's cookie and the owner's login, as the Feed is, and never in `/api/dashboard`. The answer holds counts, times, limits and the ids the Stops take: no commit, title, card, device or path. The page asks every two minutes while it is in view, and after a Stop. After the Mac's midnight yesterday's line goes.

**To switch it off:** `WITHOUT_ON = false` in `server/lib/without.mjs`, and a restart: the route then answers 404 and no page shows the line. **To take it out:** revert the commit, build the page, restart. It writes no file of its own; `refused-cards.json` may hold one more field, `lost`, which an older server ignores. The choices and what was checked are in [the build's notes](../next/2026-12-25-what-went-without-you.md). Tests: `server/test/without.test.mjs`, `web/test/orbit-without.test.js`.
