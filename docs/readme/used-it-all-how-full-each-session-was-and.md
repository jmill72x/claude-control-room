### Used it all? How full each session was, and why the agents stood idle (built 2026-12-24, on from the start)

Three places, one question: did the work use the session up, and if not, what was in the way? It reads and counts. It starts nothing, holds nothing and sends no notification.

- **The ring.** On the Now tab, beside the sentence on where the session is heading, and in large type on On the desk with "Ends 4:50 PM, heading for 80%" beside it. The arc is what is used, the
  figure stands in it, and a dashed arc runs on to where the last hour's pace takes it at the least (its rules are those of "Where the session is heading", above). All of it is one ink: the figure, the dashes and the words tell it, never a colour.
  With no build running On the desk says "heading for 80% or lower": the pace was of builds that are over. A figure that is not above what is used, to the nearest 5, reads "staying at about 61%", here and in the sentence. With no current reading the ring is empty and says so.
- **The line.** "Today's sessions ended at 12%, 34% and 56%. Fewer than two builds ran for 1 h 10 min: 40 min on a card and 30 min with room, and no build started." In the evening it is a folded card under Before bed (same hours); in the
  morning it speaks of yesterday, inside This morning. A tap shows the last seven days. It names three reasons, a fourth when that is the last, and puts the rest together; the days name them all, and say how long runs stood on approval cards ("The day's cards, by who and what"). It says what was counted and not "idle", since one build may have been running, and "At least two builds ran the whole time" only for a day that was counted whole.
- **A session** belongs to the day it ended, by the Mac mini's calendar; one that ends at midnight is the evening's. Its figure is the last reading before its reset, from the usage history. One taken too far from the end does not stand for it:
  the line says "one not read at its end". A session ended early by a reset before its time counts at that reset. Time with no reading is said ("The session wasn't read for 2 h."), never counted as zero.
- **Idle** is fewer than two builds running (`IDLE.builds`), counted as the idle wake-up counts them: reviews and helpers are not builds. A higher count the session's pace asks for doesn't make two builds idle.
- **The minutes** come from the proactive check: each pass puts the minutes since the pass before under one word, the reason the idle check gives at that moment. Over 12 minutes with no pass, or a pass that can't tell how many builds run,
  adds nothing, and the day says how much of it wasn't counted. The reasons add up to the idle total, and idle, busy and not counted to the day, on the two clock-change days too. Only a day in which the Mac mini's
  own clock was set back can come to more: the time it lived through twice is counted twice. A pass never waits for the file, and one write goes at a time.

| Kept as | On the page | When |
|---|---|---|
| `card` | on a card | the lead waits on an approval |
| `session` | on a full session | the session is at its stop (97%), by day or night |
| `night` | on the session's lower stop at night | nothing new: until 2026-12-26 the session had a lower stop from 23:00 to 07:00. The word is for the days counted then, and can go once they have left the file |
| `week` | on the weekly stop | a weekly limit is at its stop |
| `nothing` | with nothing ready | no open item without a question for the owner |
| `room` | with room, and no build started | nothing was in the way. A lead that is offline counts here: the idle check has no word for that |
| `quiet`, `off` | in quiet hours; with the wake-up off | the wake-up was not free to ask |
| `unread` | with the limits or the board not read | either could not be read at that pass |
| `other` | for other reasons | a state of the idle check with no word here yet |

- **A new reason** needs its word in `REASONS` and its state in `REASON_OF` (`server/lib/filled.mjs`), and its words in `REASON_WORDS` (`web/src/lib/orbit/filled.js`). A test holds the two lists together.
- **The file** is `server/data/filled.json` (0600, gitignored, 16 KB at most): the time of the last pass, and for the last eight days whole minutes under those words. No agent, run, item or percent. It is written whole; one that can't be read as written is set aside
  as `filled.json.damaged`, said once in the log, and the count starts again.
- **Off:** config's `"filled": { "ledger": false }`, read at start, ends the count; the ring and the sessions stay. With the proactive check off nothing is counted either.
- **Reading it:** `GET /api/filled`, for a paired device with the owner's login; not in `/api/dashboard`. The page asks only while a line is on screen.
- Code: `server/lib/filled.mjs`, `server/lib/filled-routes.mjs`, `buildsLive` and `onPass` in `server/lib/proactive.mjs`, `web/src/lib/orbit/filled.js`, `web/src/orbit/Filled.jsx`, `filled.css`. Tests: `server/test/filled.test.mjs`, `web/test/orbit-filled.test.js`.

