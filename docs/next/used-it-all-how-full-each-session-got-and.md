## 208. Used it all? How full each session got, and why the agents stood idle ("single pane" build 47; built 2026-12-24, stacked on main `6f56f0f`, staged, not committed; server and page, so a restart and a web build)

The owner wants a session used up when there is work, and nothing on the page said whether it was, or what stood in the way. README "Used it all?" has the rules.

**What changed**

- **A ring** for the session on the Now tab and On the desk: what is used, when it ends, where it is heading.
- **One line** under Before bed (today) and in This morning (yesterday): how full each session ended, how long fewer than two builds ran, and why. A tap shows seven days.
- **A count of idle minutes** (`server/data/filled.json`), fed by each pass of the proactive check, under the idle check's own reasons. The session ends come from the usage history, so those are there from the first day; the idle minutes start with the restart.

**Choices**

- **Idle is fewer than two builds,** whatever higher count the pace asks for (§204). Otherwise two builds running would read as idle on a slow session.
- **"With room, and no build started" also holds the time the lead was offline.** The idle check gives no reason for that, and this build adds none of its own.
- **The line is its own card under Before bed, not a row in it.** Before bed shows only when something could stop the night, and §205 changes its rows. It has no Close: it goes with the evening, and the morning's with "Mark read".
- **On a phone on its side** On the desk has no height to spare: the ring is small there, with its figure beside it. At full size three agents and a next job made the screen scroll.
- **No row in "Try it once":** that list is at its cap of eight.
- **Nothing in Switches:** it changes nothing, so config's `filled.ledger` is enough.

**Open**

- **"Always something ready" (build 46, not on main yet; its section will be 207) may bring the idle check a new state.** Until it has a word (README says where) its minutes read "for other reasons"; none are lost.
- **The `night` reason no longer occurs** since 2026-12-26 (`2026-12-26-the-nights-stop.md`). The word stays for the days already counted and can go from 2027-01-04 on.
- **Look at after a week:** whether the largest reason is one of the other builds' to fix.

**After Ultron's read (12-24, a GO with these to fix), a second round:**

- **A session at 97% or more at night was counted under the night's lower stop.** It is a full session, and is now counted as one.
- **"Agents never stood idle" was said of a day with hours not counted.** It now takes a day that was counted whole.
- **A write that hung could have held up the proactive check's own queue.** The check no longer waits for the count, and the count writes one at a time: what comes meanwhile goes with the next write.
- **The line doesn't say idle any more,** since one build may have been running: "Fewer than two builds ran for 3 h: ...".
- **On the desk says "or lower" again when no build runs,** as its sentence did before the ring ("it may end lower").
- README's example has plainly invented figures, and its table the page's own words.

**Checked.** After the second round: server, in two time zones, 4,430 tests, the 81 known sandbox failures and no other; web 1,441 of 1,441. Deliberate breakages of what changed, 22 of 22 caught, one of them after a check was added; those of the first round that still apply, as before. The real `server.mjs` on scratch again, all of it; a write that hangs is in the tests only. Headless at 320 to 1440 px, light and dark, evening and morning, 662 checks.

The first round, before the stacking: server, in two time zones: 4,391 tests, the 81 known sandbox failures and no other. (`heal-timed.test.mjs` fails now and then in the second zone, on main as well: one run in eight.) Web 1,431 of 1,431. Deliberate breakages of the counting, the words and the wiring: 91 of 92 caught, six of them after checks were added; the last changes nothing (a pass with the clock set back adds nothing either way). The cases asked for are in `filled.test.mjs`: a stubbed clock, a reset inside a pass, a restart in mid-day, a day with no reading, both clock-change days, two time zones. The real `server.mjs` on scratch: the file after the first pass, the count going on after a restart, a damaged file, the count off, and the route refusing an unpaired device, another login and a POST. A headless look at 320 to 1440 px, light and dark, evening and morning, 534 checks: words, contrast, 44 px, nothing over the side, the ring full, wide, unread and between sessions, an older server. The rule for a session's end was held against several days of the real history by hand and agreed.

**Not checked:** a real iPhone or iPad, Safari, and the count over a live day. After the first full day, compare one line with the usage history by hand.

**To take out:** revert the commit, build the page, restart; `server/data/filled.json` can then go. An older build never reads it.

