# Updates by day, after the review (built 2026-12-25; needed a restart and a web build; the row stays off)

The review of "Updates go in by themselves, by day" found two mediums and nine lows. This closes what belongs to this repo, before the owner turns the row on. How it works now is in [the README's section](../readme/updates-go-in-by-themselves-by-day.md); the build itself is in [its own notes](2026-12-25-updates-go-in-by-themselves-by-day.md).

**Where it stands:** on main since 2026-12-25; what a second review found after it is in [the last lows](2026-12-25-updates-by-day-last-lows.md). The row is off and nothing here turns it on. With no yes given, by day or by night, the card, the ledger, the lines to the lead, the pushes, the log and the page are what they were on main: the same story told on both trees leaves the same output, byte for byte.

**What changed, by finding**

- **A restart by a yes that the checkout calls off is said to the lead, once (medium 1, this repo's half).** Uncommitted changes, not on main, not following from the running commit, or main moved, found a moment after the look that found the checkout fit: one line that says which, and that something changed it in between. Once for a yes, a commit and a cause: the line's ref is a hash of the three, his events keep it for two days, and a line they did not take is offered again at the next try. When he had already been told that the server goes down, the usual "called off" line says it, as before. The other half, a sandbox that can't write the live checkout's server files, is not this repo's.
- **The witness stands beside the yes (medium 2).** Both yes files have one more field, `going`: null, or `{ ref, at, taken }` for the update under way. It is written before the server goes down, for every update, tapped or not. A start takes a yes only when its file names the newest open line of the ledger (and, for the day's, that line names the yes); it marks the witness taken; the check that passes takes it out. So a line written into `server/data/heals.json` keeps no yes across a crash, a reboot or a start by hand, and a second start before the check is over is known from the yes's own file, not only from `server/data/starts.json`. A witness that can't be written ends the yes before the server goes down.
- **The night's yes has the same witness.** That closes what this build's notes had left: a file put there during a night was taken by the process after the next update. It changes nothing else about the night, but for the one update that brings this code in (under Left). A night's yes given in the seconds between his tap on Update now and the server going down gets that update's witness too, so it is on afterwards, as it was before this round.
- **A wait is said (low 2).** The day's line says since when an update has waited and for what, also when there is no card because the checkout is not fit. The lead gets one line after 15 minutes (either yes, any hour). The owner gets one push after an hour (the day's yes only, never from 10 PM to 7 AM). Each once for one wait. The two times are `HELD_LEAD_MS` and `HELD_OWNER_MS` in `server/lib/heal-restart.mjs`.
- **A look counts only once the commit is on origin/main (low 1).** A look that finds the checkout unfit, so also a commit that is made and not pushed, sets the count of quiet looks back to none, for both yeses.
- **Turning it on while a tap is taking the card is refused (low 3),** from the moment the card is taken and until the server that came back is checked. A yes given in that moment would not have been in the update's line.
- **The row can be turned off while an update is checked (low 4).** It read "not set up" then. Now a row that is on can always be changed, and one that is off says in words why it can't be turned on yet.
- **A stop with no update behind it says what it was, and he gets one push (low 5).** The day's yes ends as `drill` (a planned fire drill's return, known by the drill's own marker beside the sockets), `reboot` (the Mac started after the yes was given) or `start` (neither: a crash, a start by hand). The first two read calmly and are not drawn as trouble. `trouble` now means only an update that needed a look, which includes one that came back and stopped again before its check was over. The push also goes for the other ends that are not his own tap. The night's yes keeps its one word for all of these.
- **The yes ends when its device has no passkey on file any more (low 6),** not only when it is unpaired or no approver.
- **Words (low 7).** The README says `origin/main` as this Mac last fetched it, not GitHub. "An hour at most" is 70 minutes. "Until then an update waits for your tap" now adds "unless you let updates in for the night". "Went in today" counts what went in by itself today, under this yes or one before it. Three log lines name the day's yes where they said "timed yes".
- **The night's yes waits for the same two things as the day's:** a file attached to a message that is not sent, and an answer inside its Undo. It was one line.

**Found on the way, and fixed**

- **A look could take the yes's own file for a spoilt one while the witness was being written.** The write replaces the file by a rename, which runs beside the looks. A look that had opened the file a moment before saw a file with no name left, read that as "has a second name", and ended the yes. Before this round the file was written only when a yes was given or ended, so it could hardly happen; with a witness at every update it failed a test now and then. A file found with no name left is now read again, four times at most. With that second read taken out, the test fails 8 runs of 20; with it, none of 15.

**What a file and a field mean now, for whoever reads them**

- `updates-by-day.json` and `updates-until.json`: `v` is 2, and `going` is new. A file with `v` 1 and no `going` is read as a yes with no witness, so the first start ends it.
- The day's `ended.why` has three new values, `start`, `drill` and `reboot`. A start that no update explains is no longer `trouble` for the day's yes.
- The ledger's lines are unchanged (`carries` stays).
- The lead's lines: a new kind `held`, and `off` may carry `once`.
- `loops.day` has `held` (`{ since, why, off }` or null), and `went` counts every update that went in by the day's yes today.

**Left**

- **The update that brings this code in ends a night's yes that is on.** The server before it wrote no witness, so the new one finds a yes with none and ends it ("the Mac's note of it was gone or changed"). Once, and only if this lands while "Let updates in until 7 AM" is on; he gives it again.
- A program that can write the protected folder can still write a whole yes file with its witness. That is outside what a witness in that folder can close, and the agents' sandbox can't write there.
- The push that the day's yes stopped is sent by the process that ended it. If that process ends in the quiet hours and the server starts again before morning, the push is not sent; the line on the Overview and the lead's line still say it.
- The calm word for a drill rests on the drill's marker, and for a reboot on the Mac's boot time against the time of the yes (since the last lows also on this being launchd's first run of the job). A drill that leaves no marker reads as "stopped and started again".
- The lead takes 20 update lines an hour (`RESTART_HOURLY`, as before). The lines new here (a wait, a call-off said once) count toward it. Past it a line waits its turn, and an update by a yes is called off because the lead could not be told first. (When this was written the trouble line waited too; since [the last lows](2026-12-25-updates-by-day-last-lows.md) it has a cap of its own.) It takes about ten updates in one hour to get there; the rehearsal did, on one server, and was split in two for that.
- A line written into the ledger is still checked and closed like an update's own, and the lead hears "the update is in" from that commit onto itself, as on main. Only the yes no longer rides on it.
- Whether Jarvis may undo a bad update by day: still asked, not built.

**Checked**

- The server's tests: 4,770, of which 81 fail, each by a name that fails on main too (83 there, all from the sandbox the tests ran in). The page's: 1,686 of 1,686. The page builds; the lint has nothing new.
- The changed test files in two other time zones (Tokyo, Los Angeles): 166 of 166 for the server, 21 of 21 for the page. Five more runs of the three files that changed most: 95 of 95 each time.
- With no yes given: one story (taps, a refusal on an unfit checkout, a tap with a card open, a call-off at the last moment, Not now, a come-back on another commit, a clean start, the next day, one more landing) told on main and on this tree, with the day's yes wired in and without. What it leaves (ledger, lines to the lead, pushes, log, the page's views, files written) is the same, byte for byte, four ways. The three-way test of the first round is kept.
- Broken on purpose, one line at a time: 101 changes to the server's code and 13 to the page's. Every one fails a test. 15 of the server's did not at first, and each got a test.
- The row and the Overview's line in headless Chrome over the real stores and routes, at three widths, light and dark: 216 checks, with the wait, the trouble and the fire drill's calm words among them.
- The real `server.mjs` on scratch homes and its own ports, with a stand-in for launchd: figures under "The rehearsal" below.

**The rehearsal**

The real `server.mjs` of the staged tree, four runs on four scratch homes and ports, each with a stand-in for launchd, an invented channel for the lead and a software passkey. 91 checks, none failed.

- **The day, first half (52 checks, 7 starts).** Row off: the card as before. Nothing but Face ID on the row turns it on, files made by hand included. On: a change goes in by itself, and the witness in the yes's own file reads none, then the update's ref before the server goes down, then taken, then none once checked. A photo attached and not sent holds an update; the line says since when and for what; the lead is told after 15 minutes, once. An answer inside its Undo holds one. Turn off from another device. A crash with no update under way ends the yes as `start`, in the lead's words too; Leave off; Back on.
- **The day, second half (19 checks, 8 starts).** An open line that names the yes is written into the ledger and the server is killed: the yes is over all the same. A change that won't start: the lead's last word is that it is going; the fix lands; the yes ended as trouble, the lead is told which commit runs and that updates by day are stopped; the next change waits for a tap; Back on, and updates go in again.
- **11 PM and 7 AM (11 and 9 checks),** each in a time zone where that hour was minutes away: at 11 PM it rests and says when it begins again, and what landed late waits for a tap; before 7 AM a change waits, and from 7 AM it goes in within two minutes.

The two halves ran as one at first, on the tree before the last changes. Three checks failed there, each for the hourly limit named under Left: the trouble line waited, and so did the update after it.

**Not checked**

- A real iPhone or iPad, Safari, a real Face ID, a real push, launchd's own restart, a real day of landings.
- The owner's push after an hour of waiting and the lead's call-off line on a real server (tests only). A real fire drill's marker and a real start of the Mac (tests only, with the marker and the boot time given).

**To take it out:** revert the commit, build the page, restart. A yes file written meanwhile (`v` 2) is then read as odd by the older code, which is off.
