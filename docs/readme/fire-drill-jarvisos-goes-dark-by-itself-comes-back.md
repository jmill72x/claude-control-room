### Fire drill: JarvisOS goes dark by itself, comes back, and asks what reached the owner (built 2026-12-23, on whenever the chat is)

**Fire drill** in Chat's settings, under "Check this iPhone", answers one question: while this server is down, does the
owner still hear of trouble, and can he still reach the lead and allow a prompt? A tap and Face ID starts one. A minute
later the server is gone for 8 minutes: no port, no socket, no notification, nothing written. Then it is back by itself, and
the page asks what reached him.

**What the owner sees.** Before the start the section lists first what is not ready (backup alerts not tested, no iPhone
counted, the feeds still on Discord as well), since a drill with one of those open proves less: it is then a "practice
run" and its button says so. Then the three things to do while it is dark: wait for the backup alert on the phone (about
five minutes), write to the lead in the Claude app, and allow one prompt there. After the tap a band on every tab counts
down the minute, with **Call it off**. While it is dark the band, on a page that was open, keeps the end time and the three
steps; a page opened meanwhile gets the kept "can't be reached" screen with the same words. Afterwards the band asks three
questions, each **Yes** or **No**. The result is one sentence, and it counts only what he answered:

| His answers | The sentence |
|---|---|
| three Yes, and everything was ready | "Passed 3 of 3 on 12-27." |
| three Yes, something was not ready | "Practice run on 12-27: 3 of 3 worked. It does not count as passed: …" |
| a No | "Not passed on 12-27: 2 of 3 worked. Did not work: …" |
| no No, and one left out | "Not finished on 12-27: 2 of 3 answered, and both worked. Not answered: … It does not count as passed." |
| any, but the server was gone for less than 7 minutes | "Cut short on 12-27: JarvisOS was dark for only 2 minutes, and a drill takes 7 to count. It is neither passed nor failed." |
| nothing | "No result for 12-27: the drill ran, and none of the 3 questions was answered." |

How long it was gone is measured by the clock that only runs forward, from the marker on (`darkFor`; `COUNTS_MS` in
`drill-text.mjs`). The marker removed by hand, a clock set ahead or a restart of the Mac cut a drill short. A time that is not
known counts as short. The day's one drill is used up all the same.

Only a device with Face ID set up here may answer, like the one that started the drill; on any other the band says so
(`mayAnswer`), and the server refuses it.

An answer can be changed until the result closes: two minutes after the last of the three, or an hour after the return
with what there is. A closed result stays in the section, goes to the Feed as one line, and to the lead as one event that
is data: his answers are what he saw, not something the server measured. An optional fourth, once the three are in: a test
notification sent 30 seconds after a tap, so that he can turn Tailscale off first and see whether a push still arrives.

**How it goes dark.**

1. `POST /api/drill/start` after Face ID (`server/lib/drill-routes.mjs`). The server keeps a note of the plan in its ledger
   (`server/data/drill.json`), tells the lead (an event: when it goes dark, until when, how many agent runs are live, and
   that a prompt of theirs waits in the terminal and the Claude app), and puts one line in the Feed.
2. One minute later, the dark moment (`go` in `server/lib/drill.mjs`): the checks again, the drill written to the ledger,
   a last look with nothing awaited after it, the **marker** written, and `process.exit(75)`.
3. launchd starts the server again, as it does after any exit (`KeepAlive`). The first import of `server.mjs` is
   `lib/drill-first.mjs`: it reads the marker and, while it holds, waits right there, before any other module of the
   server has run (`holdDark` in `lib/drill-gate.mjs`; a source test keeps it the first import, and keeps that file to
   Node's own modules). It looks at the marker and both clocks once a second.
4. When the time is up it removes the marker and the server starts as on any day. The ledger's drill turns to "back", and
   the page asks its questions.

The marker is `~/.local/state/jarvis-os/fire-drill.json`, mode 600: `{ v, id, from, until, mono }`, where `mono` is the
Mac's clock that only runs forward (time since it started).

**It always comes back.** Every way the server could stay dark, and what stops it:

| What happens | What stops it staying dark |
|---|---|
| The marker asks for more than 10 minutes, or is broken, a link, a folder, a FIFO, another user's, writable by others, over 512 bytes, or of another version | It is no drill: the server starts at once, removes it when it can, and says so in the log. One that can't be removed is judged the same way at every start |
| The marker is old, or starts in the future | No drill: started at once |
| The clock is set back while it is dark | The forward clock ends the wait after the marker's own length, whatever the wall clock says |
| The clock is set ahead | The wall clock ends it early |
| The Mac restarts | The forward clock starts again below the marker's `mono`: no drill |
| The server is killed, or crashes over and over, while dark | Each new process finds the same marker and the same end. After the end none waits |
| A restart from the page, or a new build landing, while dark | No card can be tapped then; a start is refused while a restart is under way. A new build's process reads the same marker; a marker of a version it does not know is no drill |
| The disk is full | The note, the ledger and the marker are each written before the exit: one that fails means nothing goes dark ("the Mac mini could not save the drill") |
| A server change had landed and waited for its restart, so the return would be its first start, with none of the update card's checks (Ultron's review, 2026-12-23) | No start while one waits, by a fresh look at the checkout against the commit this process runs, and the drill is called off if one lands in the minute before. "An update is waiting. Put it in first." When it can't be told (git-read fails, a checkout with changes or off main), no start either. One that lands while it is dark can't be stopped: the server comes back on the files it read when it went dark, yet names the new commit as the one it runs. So the lead's line tells him that before it begins |
| launchd does not start it again | A start is refused unless launchd started this process as its own job (its parent is launchd and `XPC_SERVICE_NAME` is the label of config's heal `self` target). A server run by hand says "fire drills are off here" at its start |
| Anything in the look itself fails | `holdDark` catches it, removes the marker and starts |

**The way back, at the Mac mini.** Removing the marker ends the dark time within a second:
`rm ~/.local/state/jarvis-os/fire-drill.json`. If the server is not running at all, start it as after any stop:
`launchctl kickstart -k gui/$(id -u)/<the server's label>`.

**Only the owner.** The start takes the device cookie of a paired approver, the owner's login, the same-origin write guard
and Face ID for exactly this start (the purpose names what the page showed as not ready, so an answer for one list starts
nothing under another). A Shortcut key is refused, and so is a request with no browser origin. No event, socket or agent
route can start one: `drill.start` is called from that one route, and a source test holds that. One drill a day went dark
at most; three starts an hour.

**It loses nothing.** A start is refused while an approval card or a prompt waits, while a restart is under way or a landed change waits for one, while the
lead's channel is not connected, and in the server's first two minutes. At the dark moment the same is asked again, and
also whether his channel took the notice and whether the page still has a write open or a notification is on its way out (both waited for, two seconds at most: a write that is still open then calls the drill off, a notification does not). A
card that opens in the minute calls the drill off: nothing stops, the lead is told why, and the day's drill is not used.
A server that stops in that minute for another reason leaves the note, and the next process tells the lead it never went
dark.

While it is dark:

- **An agent run that needs a prompt** waits: the prompt stays open in the terminal and the Claude app, and its card
  appears in JarvisOS after the return, once the channel is connected again (1 to about 38 seconds).
- **A reminder due then** is sent at the first pass after the return.
- **The usage readings** miss one or two of their five-minute polls; the first one after the return is taken at once.
- **A notification** due then is not sent, which is the point: the backup alert comes from the lead's watch.

**What still differs from a real outage.** The process is alive and waiting (the watch's line says "though its server
runs"), the Mac, Tailscale Serve, the network and the lead are all up, the lead was told a minute ahead, the end is known,
and nothing was cut off mid-write. A drill shows that the alerts and the Claude app work without this server. It does not
show what happens when the Mac mini itself is off.

**The kept screen.** `web/public/offline.js` reads one key of the browser's storage, `jos-drill` (the drill's id and two
times, written by the page when the server answers with a plan), and shows the three steps and the end time from a
`<template>` in `offline.html`. It writes nothing, believes no time for more than ten minutes, shows the plain screen
for anything that is not a drill under way, and takes the words away a minute after the drill's end.

`GET /api/drill`, `POST /api/drill/challenge`, `/start`, `/cancel`, `/answer` and `/tail`, never in `/api/dashboard`. Code:
`server/lib/drill-gate.mjs` (the marker and the wait), `drill-first.mjs`, `drill.mjs`, `drill-text.mjs`, `drill-routes.mjs`,
the `drill` maker in `events.mjs`; `web/src/lib/orbit/fire-drill.js`, `web/src/orbit/FireDrill.jsx`, `useFireDrill.js`.

