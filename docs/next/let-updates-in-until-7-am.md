## 196. Let updates in until 7 AM: restarts without a tap, for one night ("single pane" build 27, the timed half; board e8679ef0; built 2026-12-23, on main as 0592cb8 and live since 2026-12-24 09:46; Ultron's last two findings built 2026-12-24 on that, not committed: server and page, so a restart and a web build)

**Where it stands (2026-12-24):** the first read gave 3 mediums and 7 lows; his M1, M2 and the lows L2 to L5 and L7 were fixed in a second round. He read that round on 12-24 (tree 1792eab1): GO, all of them closed, one medium and two lows. **The medium, A-M1, comes before the first night:** a restart by the yes went ahead when its going line was not stored. That and A-L1 (a second start before the first check is over) are fixed on top of main 0592cb8 and wait for his read. L6 stays accepted. How it works: README, "Let updates in until 7 AM" (under loop 3).

**For Jarvis, on a night when it is on**

- **Land nothing in this repo between a "going" line and its "back" line** (Ultron's L1). A commit whose files are written in that second can be loaded by the new process while it still reads the commit before: unpushed code would run and be checked as the older one.
- **On each going line that says "timed yes", start a wait of your own until its "by" time,** then look for the back line or at the health page (his M3). Nothing else tells you: see "Left".
- fsck before each landing, and land only server code whose start was rehearsed.

**Why.** Every landed server change waited for a tap, also at night while Jeff sleeps and Jarvis lands one after another. Jeff said yes on 2026-12-23: only on evenings when he taps it, and it stops at the first trouble.

**Choices**

- **Offered from 17:00 to 07:00 only.** By day a yes "until 7 AM" would run most of a day, which is not what he agreed to.
- **Two looks, a minute apart, on the same commit.** So two landings close together make one restart, onto the second. A landing takes one to two minutes to go in.
- **A restart called off in the last seconds is no attempt** (as for a tap) and is looked at again ten minutes on. The rule "each commit is tried once" counts restarts that were made.
- **Exactly origin/main, not only an ancestor of it.** A checkout that is behind waits.
- **A tap's own trouble ends the yes too**, and so does the kill switch: it does not come back when heals do.
- **Any paired device can turn it off.** Turning it off only takes away.
- **A fire drill's open questions hold it**, up to an hour after the drill.
- **It waits while Jarvis can't hear** (M1): while his channel is not connected, by the same answer `GET /api/health` gives (the stream open and a heartbeat in the last 45 s), and while a Restart Jarvis runs. Asked at each look and twice in the last seconds, the second time after the going line. A tap is not held by it: Jeff is there then.
- **A start that no restart explains ends the yes, as trouble** (M2). What explains one is an open `verifying` line in `heals.json`, so the yes survives its own restarts and **a tapped "Restart it"**, which leaves the same line. A crash, a restart of the Mac, one by hand and **a fire drill's return** end it; he can allow it again on the next card.
- **A clock set back by more than five minutes ends it** (L2), counted from the latest time seen, so small steps add up; also when it was set back while the server restarted.
- **A pairing, a passkey's set-up or a Face ID check that is open holds it** (L4): ten minutes at most for the first two, two for a check, five for a card that asks an approver.
- **No restart by the yes before the lead has taken its going line** (A-M1; [the notes](2026-12-26-did-it-come-back.md)): his channel must acknowledge that very line. Anything else calls it off, no attempt, again ten minutes on: `off`, `held`, `failed`, a throw, a line that is only stored, or no answer in 8 s. Until 2026-12-26 stored was enough: `made` or `known` let it go on, and no answer in 2 s called it off. The card and the Overview's line say why. Where the line may still reach him (stored, a throw, no answer), he is told that it was called off. A tap is unchanged.
- **The open `verifying` line explains one start only** (A-L1): the start before this one, in `starts.json`, must be on the commit the restart was made from. Else, or when that can't be told, the yes is over as trouble; the restart itself is still checked. By commits and not by times, so a clock set back can't hide it.
- **None by the yes past 12 restarts in 24 hours, taps counted** (L5), so 4 are always left for taps. Counting the yes's own alone would leave fewer after a day of taps.
- **Accepted (L6): a file planted before the server starts counts as a yes given with Face ID.** It takes a program that runs as Jeff outside the sandbox and knows a paired approver's id, and such a program can restart the server itself. Since M2 it would also need an open restart in the ledger.
- **No push for a card that goes in by itself.** One that is still open when the yes ends pushes as always.
- **What went in by a tap that night is not in the morning's line:** it says what went in without one.
- **The page's own clock ends the line's "on" too**, so a page that lost the server never says at 08:00 that updates still go in.
- **The line sits above Since you were last here**, with Turn off on it: the card is gone most of the night, so the way off can't be on the card alone.
- **No row in Try it once:** both of its lists hold eight rows, the most its tests allow.

**Left**

- **A change that keeps the server from starting stays down until somebody lands a fix.** It is the same after a tap; at night nobody may be looking, and **no alert wakes anybody who can fix it** (Ultron's M3): the watch on Jarvis's side sees it after about four minutes, but with Discord on it posts to #jarvis, which never wakes him, and with Discord off it sends Jeff's phone an ntfy note. The going line names a time and nothing wakes Jarvis at that time. So he runs a check of his own from each going line until its "by" time (above). His `open` line asks him to land only server code whose start was rehearsed. launchd keeps trying, so a fix or a revert on `main` comes up without a command.
- **A crash so early that the start was not noted is not seen as a second start:** the server notes a start once it has read its commit, in its first second. One that dies before that, again and again, is not back within the ten minutes, and that is trouble.
- **Taken is not read.** Since 2026-12-26 his channel has acknowledged the going line before the restart ([the notes](2026-12-26-did-it-come-back.md)); whether he acts on it is his own (M3).
- A landing in the few seconds between the last look and the new process's own read comes up on another commit: that counts as trouble, pages and ends the yes. Rare, and it fails to the safe side.
- The words of what went in come up to a minute after the time does.

**To take it out:** revert the commit, build the page, restart. `updates-until.json` stays and is read by nothing.

**Checked (2026-12-23, on the staged tree)**

- **Suites.** Server 4,049 tests, 81 failing in the sandbox, the same names as the base's; web 1,255 of 1,255. The new files also in `TZ=Asia/Tokyo`.
- **Deliberate breakages.** 61 in the yes, its routes, the loop, the drill's new hold and the wiring; 15 in the page. Seven got through at first. Four have a test now: the card gone while the answer is checked, a restart begun by a yes that was turned off and given again, something that begins while git is asked, a tapped restart counted as one that went in by itself. The three still uncaught change nothing seen from outside, since a second check says the same (the route's write guard beside the origin check, the end checked again when the file's text is made, trouble that already leaves no card).
- **Headless Chrome** with invented data at 390, 820 and 1440 px, light and dark: the button, Face ID (a stand-in) given and cancelled, the line on, turned off, in the morning, after trouble, with one word of 140 letters. 44 px, contrast 4.5, nothing cut off.
- **The real `server.mjs`** on scratch homes and ports, under a stand-in for launchd: the night 25 checks of 25, the end of it 13 of 13 (the server in a zone where 07:00 was 38 minutes away). Allowed with a software passkey, a commit went in by itself 67 s later and the yes was still on after it; one not on origin/main did nothing for 200 s; pushed with a message on its way in it waited, the message was answered and then it went in; two landings close together made one restart, onto the second; an open approval card held it for 200 s; a server that won't start was started again and again, the fix that landed came up, the yes was over by "trouble", the lead was told, and the next change waited for a tap. At 07:00 it was over, and what had landed 50 s before waited for a tap.

**Checked again after Ultron's review (2026-12-23, late evening)**

- **Suites.** Server 4,070 tests, 81 failing in the sandbox, the same names as before this round; web 1,286 of 1,286. The changed server test files also in `TZ=Asia/Tokyo`.
- **Deliberate breakages.** 36 in what this round added, all caught (one only after a test was added: a yes that had ended already, said again in the log at the next start).
- **Headless Chrome,** the same sizes: also the card waiting for Jarvis, past the 12, and with its button off, where it no longer says "Restart it does it now".
- **The real `server.mjs`,** as above on a scratch home and port, 21 checks of 21: with the lead's channel away it waited and the card said so; with the channel gone in the last second it was called off, and he heard so when he was back; a tapped "Restart it" kept the yes; an open pairing held it; after a crash the yes was over as trouble, on disk too, the lead was told, and the next change waited for a tap; allowed again, it waited while Restart Jarvis ran, then went in. The whole night of the first round again: 25 of 25 (the end at 07:00 was not run again).

**Not checked:** a real iPhone or iPad, real Face ID, launchd's own restart by the timed yes (a stand-in ended and started the server), a real night, a real push, a real Restart Jarvis (a stand-in process with its line in `recover.json`).

