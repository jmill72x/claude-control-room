## 144. This morning on the Overview (board 5afa1e99, "single pane" 3; built 2026-12-21, now on `pepper/papers-1221b` on top of §143; page only, a web build takes it live)

How it works: README, "This morning". The plan was "Build 3" of the 12-21 single-pane design.

**Where it departs from the plan, and why.**
- **New means first listed in this brief, not "within a day".** An item listed yesterday was in
  yesterday's brief, so he has read it. (Since §146 the routine keeps one record for briefs and
  digests, so a digest's new items are new since Friday's brief too.)
- **The updates share one line.** They stay for weeks, and as three lines they would take three of
  the five every day.
- **A digest's first line must sit under "Week ahead".** The leftover progress text above it never
  stands in for it.

**Known, and left.** It reads the routine's wording. All 28 briefs and digests in the feed log
(11-12 to 12-21) parse. In the reader a brief is titled "Morning brief, Mon Dec 21" (§143's
names, for any file whose name ends in a day). Read is kept per device, so the iPad shows a brief that was read on the phone. A device
many time zones away can have another date than the mini, and then shows no new items.

**Checked, with §143's fixes.** Server 3143 tests, 81 failing, the same 81 by name as main
7c22d6f (3125 tests; the sandbox-only failures); with a temp folder that passes the folder rule,
the Files', the Feed's and the review queue's 75 all pass. Web 579/579 in local time and in
`TZ=Asia/Tokyo` (7c22d6f: 548). Mutants: 63 of 63 caught. Headless Chrome at 320, 390 and 820 px,
light and dark: 102 checks for the card and the big table, and §143's 137 again. **Not checked:** a
real iPhone or iPad, and the wider secret check on the real folders.

**Checked again on main f2b5be4,** with §142's M1, L1 and L3 and the reader's L2 and titles. Server
3173 tests, 81 failing, the same 81 by name as f2b5be4 (3152 tests); the Files', the Feed's and the
review queue's 77 all pass with a temp folder that passes the folder rule. Web 582/582 in local
time and in `TZ=Asia/Tokyo` (f2b5be4: 550). Mutants: 17 of 17 new ones caught. Headless: 109 checks
and 137. One old test (`discord-switch-watch`, "a change while its alert is still going") failed once
in a full run: it waited 100 turns for a write to disk. It waits by the clock now.

**Go-live:** with §143: C&P, the `papers` block, one web build, one restart (§143 needs it, this
doesn't).

