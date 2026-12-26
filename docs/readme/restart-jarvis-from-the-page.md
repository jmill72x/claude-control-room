### Restart Jarvis from the page (board 98a30b15; live since 2026-11-20, off by default)

When the lead is down, the page offers **Restart Jarvis**: one tap, Face ID, and this
server runs the run sheet's one line, the lead's recovery script, and shows how it ended
(`server/lib/jarvis-recover.mjs`, `web/src/orbit/Recover.jsx`,
`web/src/lib/orbit/recover.js`; tested by `server/test/jarvis-recover.test.mjs` and
`web/test/orbit-recover.test.js`). Off unless config has `"recover": { "enabled": true }`
(see Configuration); the file `~/.local/state/jarvis-os/recover-off` turns it off with no
restart. Only with the chat on (its routes, devices and passkeys).

```
cd ~/Projects && ~/Projects/.worktrees/jarvis-release/bin/jarvis-recover
```

- **What runs, exactly.** `/bin/bash ~/Projects/.worktrees/jarvis-release/bin/jarvis-recover`,
  from `~/Projects` (`recoverProgram`). Nothing in a request names what runs, where or with
  what: the body of the restart is only the Face ID answer, and a test sends extra fields
  to show they are ignored. The script fixes what has stopped the lead before (the stop
  flag, folder trust, the channel plugin, the Discord plugin), restarts him with its
  `jarvis-start --restart`, and ends with one line: `OK: ...`, `OK, degraded: ...` or
  `NOT OK: ...`. That last line is the result.
- **No terminal.** Its stdin is `/dev/null`, so the script's Keychain step (`[ -t 0 ]`)
  never asks for a password: when the login Keychain can't be reached it ends at once with
  `NOT OK: this shell can't reach the login Keychain. Run: security unlock-keychain ...`.
  The server is a LaunchAgent in the owner's login session, where the Keychain is
  reachable, as it is for the lead's own watch job's starts.
- **Its own process group, output to a file.** It is spawned detached and writes to
  `server/data/chat/recover/run-<start>-<id>.out` (0600, the newest 5 kept), never to a
  pipe: a restart of this server (launchd ends the job's process group) does not end a
  recovery half way, and a pipe whose reader went away would end the script on its next
  line. After a restart the server finds a run still going in its ledger and watches its
  pid to the end (every 5 s), then reads its last line.
- **A built environment, not the server's.** `HOME`, the restart job's `PATH`
  (`~/.local/bin:~/.bun/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`), `LANG`,
  `xcrun_nocache=1` (the watch job's), and `USER`, `LOGNAME`, `SHELL`, `TMPDIR` from the
  server's own. Nothing else: no `XPC_SERVICE_NAME` or `TMUX`, so a tmux server the script
  starts doesn't hand the Control Room's environment to the lead's session.
- **The routes** (served by the chat's router):
  - `GET /api/recover/status`: `{ on, passkey, pending, pendingUntil, running, last,
    blocked, nextAt, command, jarvis, agents }`. `running` and `last` are runs as the page sees them
    (`id`, `by`, `startedAt`, `finishedAt`, `verdict` `starting`/`running`/`ok`/`degraded`/
    `not-ok`/`unknown`, `line`, `exit`), never the pid or the file. `jarvis` is `{ health,
    stopped }`: what the health strip says of the lead's session now (`up`, `down` or
    `unknown`; `leadHealth`, the roster's lead as on the page, and `unknown` when the panel
    isn't current) and whether the stop flag `~/.local/state/jarvis/jarvis-stopped` is there.
    `agents` is `{ known, runs: [{ id, name, last }] }`: the agent runs a restart would stop
    (see "Agent runs" below).
  - `POST /api/recover/challenge`: a Face ID challenge for the purpose `recover:jarvis`.
    Body `{ stopRuns }`.
  - `POST /api/recover`: the Face ID answer, plus `stopRuns`; 202 `{ ok, run, note }`, and
    the script starts. Either POST answers 409 `{ error, agents }` while a live run isn't
    named in `stopRuns`.
  Every route: the owner's login header first (before any other refusal, so anyone else
  gets the login's 403 and its log line), no `Authorization` header (a Shortcut key never
  restarts anything), a paired device by its cookie, an approver device; the two
  POSTs also the write guard (same origin, JSON) and the page's own https `Origin` (the
  approvals rule). The passkey is the Stop's (`lib/stepup.mjs`): set up once per device,
  the first one confirmed at the machine with `bin/chat-pair passkey <CODE>`, which shows the device's
  name and the first 6 characters of its id, every later one with Face ID on a device that
  already has it (the status's `pendingHow` says which: `code` or `ask`). One set-up at a time: an ask for options
  from another device replaces one that has made no passkey yet; a made passkey waiting
  for its code holds the slot for its 10 minutes (board b8853fae). A challenge is for one
  device and one purpose, so a Stop's Face ID answer never starts a restart.
- **Whether or not he looks down** (Ultron's Q1, 2026-11-20). A restart runs whatever the
  health strip says: a wrong "up" must not block the one way back, and Face ID plus the caps
  make each run deliberate. The sheet says so before Face ID: "Jarvis looks up; this ends
  his current turn" when health says up, and "Jarvis was stopped on purpose; this restart
  clears that" when the stop flag is there (jarvis-recover's step 4 removes it). The ask's
  event and log line record both, and the ledger keeps them with the run.
- **Agent runs** (board d8f27c49, 2026-11-20: a tap at 16:14 ET ended two runs mid-work). A
  restart ends the lead's session, and every subagent run inside it. The status's `agents`
  lists those runs (`runsAtRisk`): the live agents panel's rows (`lib/live-agents.mjs`, the
  sessions collector's minute pass, the same source as the Overview's pane, the Stop
  buttons and the idle wake-up) that are subagents in the session named as the roster's
  first agent. A `claude -p --agent` run, or a subagent of another session, is left out: a
  restart of the lead stops neither. `known` is false when the panel isn't current, its list
  is cut (`more`), or there is no roster; its last rows are still listed. It is false too
  when that pass missed something (board 54b191ec): a file it could not read
  (`unreadablePaths`, a transcript or a `.meta.json`) or a root it could not list
  (`unavailableRoots`), either of which can leave a run out or put it in no session, and
  when any live subagent run is in no named session or has no `.meta.json` (the panel's
  `unplaced`): the lead's current session before its first name line is read puts his runs
  there, so they would drop out of his list, and the server can't tell them from another
  terminal's; a run with no meta file can't be listed at all. And it is false when an
  approval wait in the lead's session names a run and has no row (board d057ed73,
  2026-12-06): a card that may be either of two runs, or a subagent whose row could not
  be found, is a run the restart would end that the list can't show, and one stuck on
  such a card past the live window was neither listed nor confirmed. The lead's own
  prompt names no run and changes nothing. With any run
  listed, or `known` false, the sheet says so first ("2 agent runs are going (Vision,
  Ultron). Restarting stops them.", a quiet run or one waiting on a command marked as on
  the pane: the status's runs carry the panel's `background`), Cancel becomes the
  filled, focused button, and the restart is an outline "Restart anyway". **A run stuck
  on an approval card is listed too** (board 2b012916): it writes nothing while it waits,
  so after 15 minutes it leaves the live list, and the sheet used to say nothing of a run
  a restart would end. The page's approval waits (`pageWaits`) name the one run a card
  holds by its row id; each such wait is a run here, added by its roster name when it is
  no longer on the live list (`{ id, name, last, waiting }`, `waiting` its card's time)
  and marked `waiting` on its live row when it still is, and the sheet says "Ultron
  (waiting on your OK 9 h 00 min)". Its id must be in `stopRuns` like any run's. A wait
  with no row (the lead's own prompt, a card two runs may be) names no run and adds
  none; a read of the waits that fails makes `known` false. Opening the sheet
  reads the status afresh, and its restart waits for that read. The server holds the line
  too: both POSTs need `stopRuns` naming each listed run's id, plus `unseen` when `known` is
  false, else 409 with the runs, checked before Face ID is asked and again after it, just
  before the run starts (a run that started while Face ID was up is refused). A page with
  an old status gets the 409, shows the list, and says the runs changed. The ask's log line
  and its `recover-asked` event name the runs it stopped, for the lead once he is back. A
  run started in about the last 2 minutes may not be listed yet, plus however long the
  restart itself takes to end the session: the panel is read once a minute, and the
  after-Face-ID check reads that same panel, not a fresh sessions pass (board 0bf28bcd,
  Ultron's 11-20 L1).
- **Limits,** checked before Face ID is asked and again after it: one run at a time (409);
  at most **3** started in any hour and **8** in any day (429, with `nextAt`), counted from
  the ledger, so a restart of the server keeps them; off (403) or the kill file (503). A run
  with no end after **45 minutes** is shown as "No answer" and a new one may start; the
  script is never killed (jarvis-start's own lock keeps two restarts from overlapping), and
  a late end still replaces the line. The script not there is a 503 and a `NOT OK` run. A
  run the ledger still has as `starting` when the server starts (it stopped between writing
  the run down and recording the pid, so the script may have run, unwatched) is closed the
  same way, as no answer: "The Control Room restarted while starting jarvis-recover; it may
  have run; see ~/Library/Logs/jarvis-recover.log" (Ultron's L2).
- **Logged and alerted.** The ledger `server/data/chat/recover.json` (0600, the last 20
  runs: who, when, pid, exit, verdict, line) gets each run **before** the script starts.
  The service log says `recover: iPhone asked for a Jarvis restart (Face ID passed; health
  said down); run <id> started jarvis-recover (pid N)` and `recover: run <id> ended (exit
  0): OK: ...`; the chat's events `recover-asked` and `recover-done` go to `#pepper` like a
  Stop (ntfy gets only its fixed title, "Push notifications" below). A refusal that is more than a slip, `recover-refused`
  (a Shortcut key from the owner's login, a paired device that is not an approver, or a
  Face ID answer that fails on a POST), is alerted the same way, at most once per 10 minutes
  with the rest counted (`lib/chat-alert-limit.mjs`, like `heal-tap-refused`; Ultron's
  L4): a burst of them is how a stolen device cookie would show. The status read is never
  alerted, since every page reads it. The line shown, logged and alerted is one line (hidden characters
  marked), at most 300 characters, and withheld by the pattern's name if it looks like a
  credential (`lib/secret-shape.mjs`).
- **On the page.** A card under the alert strip, on every tab, in three states: **Jarvis is
  down** (from the strip's own alert: the lead's session five minutes down, or a local
  `jarvis-down` alert; `leadDownAlert`), with Restart Jarvis, Bring Jarvis Back, and the
  line to paste with a Copy button; **Restarting Jarvis…** (who asked, when; read every 3 s);
  and **Jarvis restart: OK / NOT OK** (for `OK, degraded` "OK, but not in full", or "OK, but only in the Claude
  app" on Remote Control only, neither in green; the sheet says the same) with the script's last line, for 30 minutes or until
  Done. After a NOT OK, or down again 5 minutes after an OK, the button is back (right after
  an OK the alert can outlive him being back by a health poll or two). The Chat banner's
  offline and stuck states get a Restart Jarvis button beside Bring Jarvis Back, and the
  Chat ⋮ menu a "Restart Jarvis…" item with one line under it (`RESTART_JARVIS_SAYS`; the
  sheet has it too, after the runs warning), always, for a Jarvis stuck in a way nothing on the
  page has noticed. All three open one sheet, held by the app so it outlives the alert:
  the confirm ("A turn he is in ends"), Face ID, then the run and its end. A device that
  isn't an approver sees the card and the line, with no button.
- **The line in every Jarvis-down alert** (`server/lib/recover-command.mjs`, one place on
  the server; `RECOVER_COMMAND` in `web/src/lib/orbit/recover.js` on the page, and a test
  keeps the two equal): the chat's "Jarvis is offline" push, a local `jarvis-down` alert's
  push (after its body, never cut: `alertPayload`'s `tail`), the notifier's alert for the
  lead's session five minutes down (its own message, "Jarvis is not running (down for 5
  minutes).", to `#pepper`, no longer one of the counted services), and the Needs you cards
  for both. Each says: "To bring him back: Restart Jarvis in the Control Room (Face ID), or
  paste in a terminal on the mini, outside the jarvis tmux session: cd ~/Projects &&
  ~/Projects/.worktrees/jarvis-release/bin/jarvis-recover". The command is always the
  last thing in what is sent, with nothing after it, so a paste of the line's end runs
  exactly it (Ultron's M1 on `jos/card-lows`: a note after the command broke the paste in
  zsh; `test/card-lows.test.mjs` checks each line). The lead-down alert's `--if-down` line
  (board 63ff44b0) waits for the jarvis release with 10981bf, with the run sheet's item
  (board a79cfab5).
- **Never a command in ntfy** (Ultron's L1, 2026-11-20; board 704e981b, 2026-11-21). Anyone
  who knows the ntfy topic can publish to it, so a forged "Jarvis is down, paste this" would
  look exactly like the real one. The lead-down alert's ntfy push is only `Jarvis down:
  details are in JarvisOS.`, with no command and no way back to follow, like every
  ntfy push ("Push notifications" below). Web Push (signed with this server's own key),
  `#pepper` and the page carry the command.

