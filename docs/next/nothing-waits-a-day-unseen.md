## 201. Nothing waits a day unseen: one notification for a post or a question left a day, and a job's silence said on its desk ("single pane" build 42; built 2026-12-24, staged over main `5791f45`, not committed; server and page, so a restart and a web build)

A post draft sat in Needs you for a day: the page showed it and nothing told Jeff. Now one notification a day, at most, says that a post or a question has waited a day, its card says "Waited a day", and a desk's job that ran and posted nothing says so. README "Nothing waits a day unseen" and "Desks" have the rules.

**What Jeff sees**

- A notification, 8 AM to 9 PM: "A post has waited a day for your review." or "A post and 2 questions have waited a day for you." A tap opens the Overview; the cards it spoke of say "Waited a day".
- In Switches, "Tell me when something has waited a day": on, with a Turn it off button.
- On a desk, under Its jobs: "ran OK 9:00 AM, posted nothing", and "no run yet today, due 9:00 AM; last ran OK Tue 9:00 AM".

**Where it differs from the plan, and why**

- **A draft's day counts from its own date** when that is later than its filing (Jarvis, 12-24): drafts filed early for later weeks would have fired on day one.
- **Questions use the ask log's clock,** not a second one, and the ones that had already waited a day at the first look are "from before": never told, never marked. The plan said "first seen after this goes live"; this is the same rule read from the clock that was already there, so the open questions of that day bring nothing.
- **Things to do are not counted,** only what asks him to decide or waits on his word. A thing to do waits for a sitting, and its card says where.
- **The mark is read when the page opens and when he comes back,** not on a timer, so a line never appears in a card he is reading.
- **The tap opens the Overview,** by the bell's own message to an open page, not "Needs you at it": two or three things can be in one notification, and OrbitApp.jsx was build 38's to change.
- **The job line says "no run yet today", not "Didn't run today":** the last run is when the job's log was last written, which is the Scheduled lane's own reading. And "posted nothing" is of the desk's agent, since the Feed keeps posts by agent, not by job. It is said only of a calendar job due at most twice a day, and only when the Feed read is whole and reaches back past the run.
- **No row in Try it once:** the list is still at its eight (§199).

**Choices**

- One notification a day, to every device, normal urgency, no badge, kept 6 hours. "The device in your hand first" is for approval cards.
- With its switch off, what passes its day is marked told: turning it on brings nothing old.
- A question put off counts again on the morning it comes back, since its first-seen time is the old one.
- A draft with no time in its file counts from when this server first saw it; that time is on disk before anything is said of it.
- A new Switches row breaks the pinned lists in `server/test/switches.test.mjs` and `web/test/orbit-switches.test.js`; both are updated. `web/test/orbit-desks.test.js` gained four tests and two allowed words in its "names no desk" pin, and build 38 changes that file too.

**Checked.** Server 4,260 tests in the Mac mini's zone and in Tokyo's, 81 failing in the sandbox each time, the known names and no other; web 1,375 of 1,375 (the count below was in the tree for both runs: 14 of the server's tests and 11 of the page's are its own). Deliberate breakages: 87 of 87 on the server side, 18 of 18 on the page's, 44 of 44 on the job line. Headless at 390, 820 and 1440 px, light and dark, 100 checks: the mark on the post and the two questions and on no other card, contrast 4.5, nothing sideways, the two job lines, the line gone once the desk has posted, the Switches row at 44 px. The real `server.mjs` of this tree on a scratch port, home and sockets: it starts, `/api/waited` answers a paired device and refuses an unpaired one, and the page loads with no error.
**Not checked:** a real push, the tap on a real notification, Safari, a real iPhone or iPad, the live review queue and the live board (nothing here read them), a real job's line against the live Feed.

**Review round (Ultron, 12-24: GO with five lows, all fixed the same day, each with a test that fails without it).**

- **Nothing is forgotten at one look.** A question or a draft that is not there keeps its entry (told, or from before) for 24 hours from the first look that missed it, as the ask log keeps its time. A question keeps it for as long as its item asks anything, so one changed to a thing to do and back is told once. A folder with a file that can't be read keeps every draft's entry. A draft filed again after it went is still a new draft. Before, a board written once without its questions made every old one new, and they went out as a pile.
- **After a lost ask log** (`asks-seen.json`), a question this already knows whose first-seen time comes back the same or earlier is the same asking. Still open: a question younger than a day at that moment takes its item's age, so it can be told early, once.
- **A damaged `waited.json`** now uses up the day, and the drafts that wait at the next look that reads the folder count as told (in the file as `lost`, so a restart in between changes nothing). The day's tries are in the file before each send, so a restart gives no new ones.
- **"Posted nothing"** is not said when the Feed skipped a line (it does not say whose), and a run's posts count from the time it was due when that is more than an hour before its log last moved. If the live Feed always skips some old line, the words never show: a count of skips for each agent would be the fix.
- **This section named the dates of his drafts;** it no longer does.
- Checked after the round: server 4,266 tests in the Mac mini's zone and in Tokyo's, the 81 known sandbox failures and no other; web 1,393 of 1,393; deliberate breakages of the new lines 54 of 54 and 10 of 10. The headless checks and the real-server start were not run again.

**Next:** after a week, read the log for `waited: told of` lines and ask Jeff whether one a day is right. The jobs that say "posted nothing" every day are the ones to ask their owners for a "nothing to do" line.

**To take out:** turn its row off in Switches (no restart), or revert the commit, build the page and restart. `server/data/waited.json` can then go.

### The count of what gets opened (the rider for build 40)

Build 37 landed without the count build 40 needs (§194), so build 40's two weeks had not started. The page now counts which screens and panels Jeff opens, and the server keeps a fixed name and a number for each day, nothing else. README "What gets opened" has the rules. **Build 40's two weeks start the day this is live.**

- Sixteen names: six screens by the address's tab, ten panels by a tap inside their section. Which desk, item or file is never kept, and no device.
- A screen counts once a look (going to it, or coming back to the page), a panel once a look however often it is tapped.
- Sent once an hour and as the page is put away. 60 days kept in `server/data/used.json`; one log line for each day that is over.
- **Where it differs from the plan:** no device in the count (Jarvis, 12-24: names and numbers per day, nothing else), so "two devices that differ" in build 40's check has nothing to read; sent on the way out as well as hourly, since an iPhone page rarely lives an hour; a panel is "opened" by a tap inside it, since the Overview's panels are always open.
- **It stays out of OrbitApp.jsx:** it listens to the address and to taps from `main.jsx`, beside the in-hand mark. A new tab (build 38's stand, say) counts nothing until its name is added to both lists.
- **To take it out** alone: remove `server/lib/used.mjs`, `used-routes.mjs`, `server/test/used.test.mjs`, `web/src/lib/orbit/used.js`, `web/src/orbit/used.js`, `web/test/orbit-used.test.js`, the three `used` spots in `server/server.mjs`, the two lines in `web/src/orbit/main.jsx`, the README section and this part; then a web build and a restart.
- Checked: its 14 server tests and 11 page tests; deliberate breakages 52 of 52 and 32 of 32; headless, a real page's taps and screens arrive as one send when it is put away, and the file holds names and numbers only; on the real `server.mjs` on scratch, a paired page's send is taken, an unpaired one and an unknown name are refused.
- Not checked: Safari's `pagehide` and keepalive on a real iPhone (if the last send is lost there, the hourly one still goes), a day's log line on the live server.

