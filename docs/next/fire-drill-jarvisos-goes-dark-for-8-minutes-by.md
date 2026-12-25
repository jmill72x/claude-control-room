## 191. Fire drill: JarvisOS goes dark for 8 minutes by itself, comes back, and asks what reached him ("single pane" build 33; built 2026-12-23 over 47be1e3 with §184 to §190 (the same tree as main 91c8901), not committed; server and page, so a restart and a web build)

How it works, the table of ways it could stay dark, the way back and what differs from a real outage: README, "Fire drill". The plan: `~/.local/state/jarvis/designs/2026-12-23-single-pane-builds-31-35.md`, "Build 33".

**Why.** On 11-30 Jeff said Discord stays until a backup is proven in a real outage. That test was a sitting at the mini with two launchctl lines and never happened. This is 15 minutes on his phone, repeatable.

**Where it stands: built, checked and staged; Ultron's review is next.**

- **The parts:** `server/lib/drill-gate.mjs`, `drill-first.mjs`, `drill.mjs`, `drill-text.mjs`, `drill-routes.mjs`, the `drill` maker in `events.mjs`, the wiring in `server.mjs` and `chat-routes.mjs`; `web/src/lib/orbit/fire-drill.js`, `web/src/orbit/FireDrill.jsx`, `useFireDrill.js`, `fireDrillApi.js`, `fire-drill.css`, the section in `Chat.jsx`, the band in `OrbitApp.jsx`, the kept screen's words (`web/public/offline.*`, new hashes in `sw.js`).

Traps for the next run:

- The start works only for a process launchd started as its own job (`process.ppid === 1` and `XPC_SERVICE_NAME`), so a scratch server always says "fire drills are off here". The tap-to-exit path is covered by unit tests with a stand-in exit and by the rig's `chain`, never by a real tap.
- After changing `offline.html`, `offline.js` or `offline.css`, put the new SHA-256 in `SCREEN_FILES` (`web/public/sw.js`).
- The full real-time path (2 minutes up, 1 minute's notice, 8 dark) does not fit one ten-minute command; the rig's `full` scenario watches the eight minutes alone.

**Choices**

- **The marker is written at the dark moment, not at the tap.** The notice minute lives in memory, with a note in the ledger that makes nothing dark. A restart in that minute cancels the drill, uses nothing up, and the next process tells Jarvis it never went dark.
- **The wait is a synchronous first import** (`Atomics.wait`, a look every second), so no port, socket, timer or store exists while it holds. It fails open: every error in it ends in "not dark", and the marker goes.
- **Two clocks, the shorter wins.** The wall clock ends it at `until`; the forward clock (time since the Mac started) ends it after the marker's own length. No marker is believed for more than 10 minutes.
- **`exit(75)` and launchd's KeepAlive, not a re-exec.** `process.execve` is experimental; launchd starting a job again is its contract. A start is refused unless launchd started this process as its own job.
- **What is not ready does not block the start.** It is listed first, the button says "Start a practice run", Face ID is for exactly that list, and such a drill never says "Passed".
- **A card that opens in the minute calls the drill off** (the day is not used, Jarvis is told why). One that would open while dark waits in the terminal and the Claude app; the channel sends it again after its reconnect.
- **The result closes** two minutes after the last of three answers (held up to ten for an asked test notification), or an hour after the return with what there is. Jarvis's event is tried again at each pass for a day.
- **The kept screen reads one storage key** (`jos-drill`), a deliberate change to its "no storage" test: it never writes, and shows the plain screen for anything that is not a drill under way.
- **No row in Try it once:** both of its lists hold eight rows, the most its tests allow.
- **The lead's `going` line also says** that a server still down two minutes after the end time is a real fault and no longer the drill.
- **A landed change that waits for its restart holds the drill** (Ultron's M1, fixed 2026-12-23 with §196, on top of f410b21): before, only a restart under way did, and the drill's return would have been the first start of code nobody had checked. The restart loop's `lookLanded` compares the checkout's HEAD with the running commit in the server's files, afresh when the page asks, at the challenge, at the start, and twice at the dark moment. Waiting: "An update is waiting. Restart first." When it can't be told, no drill either, and the page says that instead. His lows L1 to L4 wait for another run.
- **It never says on what device the drill was started.** An iPad's browser says it is a Mac, so the line would have been wrong for the iPad. The Feed's line has the paired device's own name. The Switches event (§189) names the kind, and had the same fault until §193.

**The channel after 8 dark minutes** (jarvis's channel 0.4.16, read only): its retry doubles from 1 s to 30 s, plus up to a quarter. Jarvis hears Jeff again at most about 38 s after the sockets return, about 19 s on average. Replies written meanwhile are kept and sent then.

**Left**

- **launchd starting the server again after its own exit has never been seen live:** the service log has no such line in 134,000. It is launchd's KeepAlive, and the plist has it. The first live drill should be run with the two commands of README's "The way back" at hand.
- What still differs from a real outage: README. The first drill's start also shows the usual start lines (#pepper's start notice among them).

**To take it out:** revert the commit, rebuild the page, restart. `server/data/drill.json` stays and is read by nothing. A marker left behind would be read by nothing either.

**Checked (2026-12-23, on the staged tree)**

- **Suites.** Server 3,997 tests, 81 failing in the sandbox in local time and in `TZ=Asia/Tokyo`, the very names of the base; web 1,248 of 1,248. The first whole run found one that was this build's: `switches.test.mjs` pins the line that makes the chat routes, which now has the drill in it.
- **Deliberate breakages.** 36 in the gate and its wiring, 95 in the drill, its words, routes, event and wiring, 50 in the page and the kept screen. Six got through at first: one in the gate (a bare `import '…'`), five in the drill (sends that can't be counted, a drill written down as dark while a send was still open, a notice with no number, a note beside a drill that did go dark, the file's cap of twelve). Each has a test now, and on the final code both server lists are caught whole, 95 and 36, with four more for the device kind and the wiring.
- **The real `server.mjs`** on a scratch home and port, under a stand-in for launchd (a job started again ten seconds after its last start), 52 checks. With a 20-second marker it is dark for all of it: every look at the port refused, no socket file, not one file written, one log line; then it listens 0.2 s after the end. Killed twice while dark, the third process comes up at the same end. With the marker removed it listens 0.7 s later. Nine markers that are no drill each start at once. Clocks that disagree end at the shorter. And the chain: the real `lib/drill.mjs`, its marker and `exit(75)`, the stand-in, the server's questions, "Passed 3 of 3". Then the chain once more for the whole eight minutes, 16 checks: 234 looks at the port, all refused, 480.2 s dark, back by itself 0.2 s after the end.
- **Headless Chrome** with invented data at 390, 820 and 1440 px, light and dark: 319 checks (every state's words, 44 px buttons, nothing cut off, contrast 4.5), and one whole drill on the code's own minute (9 checks: the marker and exit after 60.6 s, the page's turn to dark, the questions on the return). Its Face ID is a stand-in.
- **Board text.** Six-word runs of the diff against the board's and the lead's feed files: only this build's own name and the plan's path.

**Not checked:** a real iPhone or iPad, real Face ID, a real push, Safari's kept screen, the backup alert itself during a drill, launchd starting the server again after its own exit, and a real tap.

