### Self-healing loops (Jarvis OS 6; loops 1 to 3 live, the last since 2026-11-15, off by default)

A loop is detect, diagnose, act, verify, then close or escalate, for one failure instance
(the alert's key plus its `since`, the pair an ack uses). The design, with the tiers (T0
heal silently, T1 heal then tell, T2 wait for a tap, T3 page and never act) and the
guardrails, is `docs/design/2026-11-12-self-healing-loops.md`. Built so far: **loop 1**,
**loop 2**, **loop 3**, and the shared parts they use. The code is `server/lib/heal.mjs`
(the tiers, verb floors, catalog loader with its program check, config, readings, ledger
lines and the page's view), `server/lib/heal-runner.mjs` (loop 1's runner and the shared
status), `server/lib/heal-missed.mjs` (loop 2), `server/lib/heal-restart.mjs` (loop 3),
`server/lib/heal-routes.mjs` (the taps), `server/lib/heal-programs.mjs` (the programs the
T2 loops run, and loop 3's checkout reader), the first pass in
`server/collectors/registry.mjs`,
`server/lib/heal-ledger.mjs`, the hold in `server/collectors/notifier.mjs`, and
`web/src/orbit/Loops.jsx`, the Heals cards in `web/src/orbit/Waiting.jsx` and
`web/src/lib/orbit/loops.js`; tests in `server/test/heal.test.mjs`,
`server/test/heal-runner.test.mjs`, `server/test/heal-missed.test.mjs`,
`server/test/heal-routes.test.mjs`, `server/test/heal-restart.test.mjs` and
`web/test/orbit-loops.test.js`.

- **Loop 1, a stale log's false "overdue" (T1).** job-status calls a job failed when its
  log is older than its schedule allows, which can't tell a dead job from one that logs
  only on a change (the NAS mount job, 2026-11-11). A crons-panel entry whose only fault is
  that (job-status's reason is the log-age clause and nothing else, launchd's last exit 0,
  the job loaded: `staleLogOnly` in `lib/health.mjs`, flagged `staleLog` on the overlay)
  opens a loop when config lists the job as a heal target. The runner reads
  `launchctl print gui/<uid>/<label>` (read-only; the same call the health strip makes),
  then again one interval later (launchd's own `run interval`, plus a minute), or for a
  calendar job two minutes after its next due time. If the run counter rose and the last
  exit was 0 at both readings, with no last terminating signal on record at either
(Ultron's L6, 11-13), the ledger gets a line and the alert is marked **quiet**:
  the crons entry reads `ok: true`, `state: "quiet"`, `last: "Quiet · ran clean"`, the
  Jobs list's row reads `quiet` in grey, and nothing is pushed or sent as an event. While
  quiet, the same check repeats every interval or due time; a failed one lifts the quiet
  (`relapsed`) and the alert goes red and pushes. A loop whose job is still failing on the
  same run, but no longer for its log's age alone, closes as `escalated` (or `relapsed`,
  if quiet) with the reason `not-stale-log`, never as `cleared` (Ultron's L2).
- **The quiet ceiling (board 08469021, Ultron's M1).** A quiet mark proves only that the job
  exits 0, so it may not last for ever. job-status's `max_age_hours` is how old a job's log
  may be before it is stale, counted from the log's last write (three intervals, 26 h for a
  daily job, 192 h weekly, 768 h monthly, or a calendar's longest gap plus 24 h:
  `expected_max_age_hours` in `jarvis/status.py`); the overlay passes it on a `staleLog`
  entry as `maxAgeHours`. The ceiling is on that same clock: **a quiet mark ends once the
  log is older than min(max(24 hours, 4 times `max_age_hours`), 7 days)** (strictly older,
  as job-status's own `age > allowed`; `quietCeilingMs` and `pastQuietCeiling` in
  `lib/heal.mjs`). So a 3-minute job (0.15 h) stays quiet until its log is a day old, a
  daily job until 104 h, and a weekly or monthly one until 7 days: the cap (Ultron's L3)
  keeps 4 times their allowance (32 and 128 days) from leaving a mark that proves only an
  exit code standing for weeks, and an allowance so large the product overflows gets the
  cap too. An allowance that isn't a number gives 24 h. The loop then closes as `escalated`
  with the reason `log-ceiling` (no launchd read), the alert goes red and pushes ("1 job
  failed", like any job failure) and wakes the lead, and that instance is never quiet
  again: a log already past the ceiling opens no loop, and one ledger line says why (not
  one a day; one per instance only while the ledger keeps it, 30 days and 2,000 lines,
  Ultron's L2). Because the ceiling counts from the log's write and not from the mark, a
  restart (the marks live in memory) can't start it again. A quiet mark the ceiling ends
  counts as a quiet's end for the comeback rule below (another instance within the hour is
  left red; after a restart the ceiling line's time says when it ended: Ultron's L1). It is
  checked before the ack, since an ack holds back a push, never a mark; a loop still
  checking that crosses it closes the same way. The allowance is read again each pass, so
  a plist change applies at once. The
  page's quiet entries carry `endsBy`, when the ceiling ends that mark, and the Loops
  panel's quiet row says it: `quiet, ran clean (checked 11:29 PM): its log is old; the quiet
  ends by Sat 3:00 PM` (board 0b0dcf81; a moment already past reads `the quiet ends at the
  next check`, and a server without `endsBy` leaves the line as it was).
- **"Can't tell" never acts.** No counter, a last terminating signal (reason `signal`), a
  last exit that isn't 0, a
  counter that went back (launchd loaded the job again), no schedule to check against, or a
  ledger line that can't be written each leave the alert red, escalated, with the reason in
  the ledger. A calendar job is judged by the counter across its due time, not by
  `missed-runs`, which judges by the same log time that is stale.
- **The hold.** While a loop is checking, its crons entry carries `holdUntil` (10 minutes
  after it was seen at most), the alert carries it too, and the notifier holds that alert's
  push and event until then. A key that was pushed before, or that the events ledger
  already has (the lead was told; `events.knows`, Ultron's L4), is never held (someone
  already has it, and a hold would make the event ledger forget it and wake the lead
  again). So a heal
  that works costs no push and no wake; one that fails pushes as soon as it fails, or when
  the 10 minutes are up.
- **Limits.** One attempt per instance (an escalated or relapsed one is never healed
  again that day, and since Ultron's L1 that holds across a restart: at start the ledger's
  escalated and relapsed lines of the last 24 hours are read back); at most 3 heals of one target and 20 in all in 24 hours, counted by instance, so a
  restart that re-checks the same instance (the quiet marks live in memory) is no second
  heal; and no heal of another instance of a target within an hour of its last one, or of
  when its quiet ended. When that end isn't known (a restart: the quiet marks live in
  memory), a target whose last line is a heal counts as ended at the start, or when its
  instance passed the longest quiet ceiling (7 days from the log's write) if that came
  first, so a heal line weeks old holds nothing; another instance then waits the hour; the
  same instance is checked again as usual. That end is a guess, so an instance it holds
  off is not closed: it shows as held ("its last quiet may have ended at the restart;
  checked once the hour is up") and gets its check when the hour is up (board e6477a55,
  Ultron's 11-19 L3; before, it closed as `came-back` for good). The trade, kept on
  purpose (Ultron's 12-07 L2): when the guess was right, and the quiet really did end just
  before the restart, that comeback is healed once more after its hour (one extra quiet),
  where without the restart it would have closed as `came-back`. The other way round, a
  new instance whose last quiet ended days ago would be closed for good on a guess. A
  launchctl reading during the held hour can't tell the two apart (a job that ran clean
  says so either way), and one that didn't run clean still pushes red meanwhile (a held
  instance has no loop, so no push hold), so the extra quiet is the cheaper mistake. The
  quiet ceiling and a failed re-check still end that quiet as they end any.
- **The catalog and the floor check.** Each catalog entry declares its verbs; every verb
  has a floor tier (`VERB_FLOORS`: reads T0, `alert:mark-quiet` T1, every `launchctl` write,
  deploy, commit, delete, ack and remote action T2), and the loader refuses the whole
  catalog when an entry's tier is below its verbs' floor, names an unknown verb, or is T3.
  A refused catalog keeps heals off and says so at start. An entry is handed only the tools
  for the verbs it declares (`toolsFor`).
- **The ledger.** `server/data/heals.json` (gitignored with `data/`), 0600, a temp file
  renamed into place, the last 30 days. One line per closed loop: class, action, tier,
  config's target id, the instance, outcome (`healed`, `escalated`, `relapsed`,
  `cleared`), a reason key (`log-ceiling` for the quiet ceiling) and the two counter readings. A ledger that exists but can't be
  read keeps heals off for the run and is never written over.
- **The kill switch.** While `~/.local/state/jarvis-os/heal-off` exists (read with
  `lstat`, so a dangling link counts, and any error but "no such file" counts as there:
  Ultron's L3; since board e6477a55 every other kill file is read the same way,
  `lib/kill-file.mjs`, `killFileThere`: events-off, approvals-off, proactive-off,
  idle-off, routine-chat-off, speech-off, recover-off, shortcuts-off and
  local-alerts-off; since 2026-12-16 the all-stop `autonomy-off` reads as on for heal-off,
  events-off, proactive-off and idle-off, each of which still works alone ("Bundles",
  below); since Ultron's 12-07 L5 the server reads each through `killSwitch`,
  which logs one line when a switch reads as on only because its file can't be read
  (`kill switch <name>: its file could not be read (EACCES), so the switch reads as on
  until it can`, the error's code, never the path) and one when it can be read again;
  for the two alert switches, local-alerts-off and events-off, it also pages when such a
  spell starts, at high priority, through ntfy (title `Alert switch unreadable`) and
  #pepper, at most once in 6 hours a switch (`SWITCH_PAGE_EVERY_MS`, on a monotonic
  clock, in memory: a file that flaps between readable and not starts a spell on every
  good read; a spell inside the window logs `not paged again yet` and pages when the
  window ends if its file still can't be read; Ultron's 12-07 re-read; only a page that
  went, by `sendAlert`'s `sent`, starts the window, and one that failed stays owed and is
  tried again on a read at least 5 minutes on, `SWITCH_PAGE_RETRY_MS`, with one `telling
  the owner failed (…); tried again …` line a spell and a `paged on a later try` line
  when it goes; Ultron's 12-08 L3):
  a switch nobody put there must not silence alerts unsaid), nothing is read or
  marked, every quiet mark is lifted at once (the alert goes red and pushes as it always
  has), the targets show as held, and loop 2's cards stay with their buttons off (a tap
  answers 503). It is checked at each pass and again before each
  reading and before a heal's ledger line; no restart is needed either way. After the file
  goes, each instance is checked again from the start.
- **The page.** `GET /api/loops` (read-only, `no-store`) and `loops` in `/api/dashboard`:
  the status (`on`, `killed`, `off`, `unset`) and why, the loops open now with their step
  and next reading, the quiet jobs, the held ones, the last 7 days' closed loops in words,
  and healed counts per class per week over 4 weeks, and (loop 2) `proposals`: each card's
  one-time id, name, missed time and why, its actions, whether its buttons work now and
  why not. Names come from config's `jobs` (else the label's last part, as the health
  strip does); no label, path or reading is sent. The
  Loops panel on the Overview shows it, with no buttons, as the last section while a loop
  is open; with none open it is one line at the foot of Today's schedule that opens the
  same view in place. The Jobs chip
  counts quiet jobs in grey ("all OK · 1 quiet"), and Today's routines reads a quiet job's
  covered due times as "ran, log old".
- **Loop 2, a run missed during a restart (T2: only a tap acts).** the machine's read-only
  `missed-runs --since boot --json` (config's `heal.missedRuns`, checked at start like
  job-status, run as `<CLT>/python3 -I <path> --since boot --json` in the short
  environment) runs at the first crons pass after a start, then once a day (10 minutes
  after a failed read). A job it flags in `needs_look` whose latest missed fire fell in a
  restart, or in a sleep gap it is sure of, and that has not run since, is one instance
  (config's target plus the fire's time), when config lists it with `rerun-job` or
  `ack-until-next-run`. One `launchctl print` (read-only) keeps its run counter; a job
  launchd can't be read for gets no card until it can. The card sits in Needs you (a
  fifth tile, **Heals**, shows while one waits) and in the Loops panel as waiting on you:
  the job's name from config, when it missed and why ("the mini was off or waiting for
  login"), and its buttons. **Run it now** is offered only when the target lists
  `rerun-job` (its catch-up rule: a late run of yesterday's brief is no use, so a target
  can list only the ack); **Ack until its next run** when it lists
  `ack-until-next-run`; **Not now** always. A card is pushed once, counted and never
  named ("1 scheduled run missed while the Mac mini was off or asleep waits for your tap: …"), except from
  23:00 to 07:00, when it waits for the morning; it closes 2 hours after its push
  (`expired`), or at 09:00 when those 2 hours end between 23:00 and 09:00 (pushed from 21:00 on, so that
  a card of the late evening is still there in the morning; "card open until" on it says which), as soon as the job runs (the counter moved: `cleared`), or on a tap.
- **What a tap does.** `POST /api/loops/<id>/approve` with `{ "action": … }`, or
  `/decline`, served by the chat's router behind its rules: the owner's login header
  first, then same origin and JSON, no `Authorization` header (a Shortcut key never
  acts), a paired device's cookie, the page's own https Origin, an approver device (`bin/chat-pair
  approver`), and at most 6 taps a minute in all, refused ones included. A request with
  an `Authorization` header is refused before the device is looked at, and alerted only
  once the owner's login header has passed, so a caller that isn't the owner can't raise
  pushes with it. The routes refuse to run without that login check. With the chat
  off, the route answers 403. The id is the card's one-time id (32 hex characters, made
  by the server, spent on the tap: a second tap, from any device, finds nothing); the
  body names an action and nothing else. **Run it now** reads launchd again (the counter
  must not have moved and the job must not be running; unreadable means no run and a
  page), writes a `tapped` ledger line, then runs the catalog's fixed program,
  `/bin/launchctl kickstart gui/<uid>/<label>` (no `-k`, no shell, the label from
  config), and checks the run within 10 minutes: the counter rose and the job ended with
  exit 0 is `healed`; an exit that isn't 0, a run still going, no run at all or a counter
  that went back is T3, a high-priority push ("A missed-run heal needs a look…").
  **Ack until its next run** writes its line, then an ack by `heal` on the instance
  (`cron:launchd:<label>` with the crons panel's `lastRunAt`) until the next run plus 2
  hours (lib/acks.mjs's default), logged and noticed like any ack; when the crons panel
  has no `lastRunAt` or `nextRunAt` for the job, the tap is refused (409, "its next run
  isn't known; ack it from the alert") and the card stays. Every accepted tap is logged
  (one line, whatever the device is called) and alerted like an approval's verdict
  (`heal-tap`: the device and the job's name); a tap refused for a Shortcut key or a
  device not marked approver is alerted too (`heal-tap-refused`, at most one push per 10
  minutes, the rest counted). Limits: at most 3 T2 actions per
  target and 20 in all in 24 hours, and for a run, loop 1's heal caps too (a heal of the
  same target within the hour stops it). The instance is marked in flight before the
  program runs (in the runs being checked, and by its `tapped` line), so a pass during
  the run makes no second card. A `tapped` line survives a restart: the new process
  checks the run if its 10 minutes aren't up, else pages (`unverified`), and never offers
  that instance again; a `proposed` line keeps a restart from pushing a card
  twice. While heals are off (the kill switch, or config), nothing is read and no tap
  acts; the cards stay with their buttons off and the reason.
- **The catalog's programs.** An entry that runs a program names it (`program`: the file
  and its arguments, with only `{uid}` and `{label}` to fill in), and the loader checks it
  against its verbs: the file is `/bin/launchctl`, the entry declares exactly one launchctl
  write, and the arguments equal that verb's reviewed list in `PROGRAM_ARGS`
  (`launchctl:kickstart` → `['kickstart', 'gui/{uid}/{label}']`;
  `launchctl:kickstart-kill` → `['kickstart', '-k', 'gui/{uid}/{label}']`), exactly. An
  entry that declares a launchctl write must name its program. So the verb list and the
  act can't disagree, and `-k` exists only as its own verb, never as a flag on
  `launchctl:kickstart`. The uid filled in is the process's own, checked again when the
  program runs (`lib/heal-programs.mjs`), and the label is config's target's.
- **Loop 3, a restart of this server due after a merge (T2: only a tap acts, or the owner's yes to one night, "Let updates in until 7 AM" below).** He reads of it as an update; here it is
  called what it does. At start
  the server reads its checkout's HEAD (the folder above `server/`) through git-read
  (config's `toPush.gitRead`, already vetted at start; `rev-list --max-count=1 HEAD`):
  the commit this process runs. Every minute it reads the checkout again (`status
  --porcelain=v2 --branch --untracked-files=no`: HEAD, the branch, tracked changes, what is
  pushed), and when `diff --name-only <start> <HEAD> -- <the server's files>` lists files, a restart is
  due: one card in Needs you, **Update JarvisOS**, with **Update now** and **Not now** ("The page
  drops for a few seconds, and Jarvis carries on working."); tapped, it reads **Updating
  JarvisOS**. Its "Ready since 11:42 AM" is when this server first saw the newest change to its files (up to a
  minute after it landed), since a commit's own time can be days before. The card quotes the first
  lines of the newest three commits that touch those files (`log --first-parent --format=%s`,
  hidden characters taken out, 140 characters each) and counts the rest: they are shown, and
  nothing acts on them. The server's files (`SERVER_PATHS` in `server/lib/heal-programs.mjs`)
  are `server` and the two page files read aloud runs inside the server,
  `web/src/lib/orbit/speech.js` and `web/src/lib/orbit/markdown.js`; they count whether
  `chat.speech` is on or not, and a test ties the list to the server's real imports. A
  merge that touches only the rest of `web/`, or `docs/`, opens nothing (the page is read
  from disk on every request). **Fit to run:** a restart is offered only when the checkout is on `main`, has
  no changed, staged or unmerged tracked file (untracked files don't count; output
  git-read cut short does), HEAD descends from the running commit (`rev-list --count
  <HEAD>..<start>` is 0), and every commit is pushed: `main` follows `origin/main` and is ahead
  of it by none, by git's own count in that status, which reads what this machine last saw of the
  remote. Otherwise (a feature branch, a rebase, a conflicted merge, a reset, a commit not pushed
  yet) no card opens, and the log says why once; a card already open stays, with Update now off ("Update off: …") and
  the reason. **While an approval card he can allow is open** it is off too, with the reason: a
  command's card comes back from a restart as Deny only ("Approvals"), so its Allow would be
  lost. Not now works all the while. A tappable card is pushed once, counted, never from 23:00 to 07:00, and at most 1 an hour
  and 3 a day across cards (counted by `proposed` marks in the ledger, so a restart
  doesn't reset them); it doesn't expire; it closes when HEAD is back on the start commit
  or the change under `server/` is gone; Not now parks it until HEAD moves. It needs
  config's `self` target (Configuration, "Self-healing loops"), git-read, and this process
  to be that target's launchd job: `XPC_SERVICE_NAME` equal to its label, and launchd
  (pid 1) as the parent; otherwise the start line says why and no card is made. **What a
  tap does:** the same route and gate as loop 2's; **the tap names the commit the page showed** (`to`, its
  7 characters), and one that is not the card's now is refused before anything else happens (409, "another change
  came in since this card was drawn, so nothing was updated"), with the card drawn again: an open card
  keeps its id when a later merge joins it, so an old drawing's tap still finds it. A page from before
  this names none; its tap counts only while the card has never shown another commit, and is told to
  reload otherwise. The card is taken before anything
  waits; the checkout is read again (unfit: 409 with the reason; HEAD moved since the
  server's last look: 409 "it moved", the card brought up to date); `launchctl print
  gui/<uid>/<label>` (read-only) must give this process's pid; a `verifying` ledger line
  is written (the expected commit, the start commit, a one-time `ref`, the device, and
  the collectors failing at that moment); the tap is answered (202); 3 s later (so
  the answer, its log line and its alert go out first) **whatever is still being sent is let
  finish**: `lib/open-writes.mjs` counts the requests on the page's port that write (a message, a
  photo, an answer to a card, a save of the board), from their first byte to their answer and a
  second on, and the loop looks four times a second; after 2 minutes the restart is given up and not
  the send. Then the checkout is read once more
  (moved, unfit or unreadable, an approval card opened, or the send never ended: no restart, the tap closes as `cleared`, the card comes
  back, and one push at default priority, outside the card cap, says so: `The JarvisOS
  update did not go in after your tap: <the reason>. The version from before is still running. Needs
  you shows the card again while an update is ready.`, ntfy's title `JarvisOS not updated`;
  board ee8b767a, since the returning card's own push is most often held by the hour's
  cap; heals off in those 3 s closes it the same way, `cleared`, and pushes too, unless
  the owner's own switch did it, the kill file or heals or the action off in config:
  `heals-off`, no push; anything else, `heals-unready`, Ultron's 12-07 L3; the loop
  reads the kill file itself, since the runner's status names a ledger or catalog
  problem before it, through the switch's `.read`, and only a file that is there is
  the owner's: one that can't be read, EACCES or ENOTDIR, stops heals as the runner
  reads it but pushes `heals-unready`, Ultron's 12-08 L2), then
  the catalog's `/bin/launchctl kickstart -k gui/<uid>/<label>` runs in its own process
  group (launchd ends a dead job's whole group), in the short environment, the label
  checked against `XPC_SERVICE_NAME` again at use. **The check, in the new process:** at
  start it finds the open `verifying` line and closes it as healed ("updated to the new
  version", the old and new short hashes on the Loops panel) when its HEAD is the expected
  commit, the checkout is fit, and the registry's first pass (every collector's first
  run, `whenFirstPass`) brought no failure that wasn't already there at the tap, within 10
  minutes of the tap. When no line can be written (a full disk), each start of a server that keeps
  dying finds the tap open; the page then goes out once all the same, by a file left at the tap and taken
  away by the page (`heals.json.page`, `lib/heal-ledger.mjs`). Another commit, an unfit checkout, a new failure, a first pass that
  isn't a list, no first pass in time, more than 10 minutes, an unreadable HEAD, or heals
  that are unset or refused in the new process is T3: the lines, then one high-priority
  push for all of them ("A JarvisOS update needs a look…"; "A JarvisOS update did not go in: the
  version from before is still running…" when this very process never went down, `NOT_IN`). The failed collectors'
  names are on the Loops panel. The old process pages too if launchctl fails, or if it is
  still running a minute after launchctl said yes or timed out (a timeout leaves the tap
  open; nothing in the server catches SIGTERM, which a test pins). **Limits:** one attempt
  per HEAD, whatever came of it and whichever process asks (the ledger's lines hold it; a tap that
  was called off is no attempt). **After a restart that needs a look no other is offered**, and an
  open card's button is off, until a process that started after that tap has ended its first pass
  and the collectors that failed then work (one that isn't known by name: until such a first pass was clean): a server that can't start, or an old one that can't
  restart itself, never asks again. At most 16 restarts in 24 hours, inside the day's 20 T2 actions
  across the loops (one count, `t2ActsToday` in `lib/heal.mjs`, so a missed run he answers
  takes one of them, and a day of restarts leaves 4 for those; a tap that was called off takes none); no card while a restart is being checked;
  only a tap or the yes to a night ever restarts, so a HEAD that keeps moving costs cards, never restarts. The
  check runs while the kill switch is on (it reports on a restart already made); a tap
  does not, and a kill in the 3 s before the restart cancels it. Restarts are left out of
  the weekly "keeps happening" counts.
- **The lead is told of a restart** (`lib/restart-text.mjs`, `events.restart`), so he can land a
  change, carry on, and know when it is live. *Now:* just before launchd is asked, "JarvisOS update: the JarvisOS
  server goes down now and comes back on commit X (from Y), tapped at HH:MM … A line says when it is
  back and checked, by HH:MM at the latest; with none by then, it did not come back". It is the one line that
  can reach him when no server comes back; it gets a second to reach his channel, and the next server
  never sends it. *Called off:* rarely, a send or an approval card that began in that second stops the
  restart after all. *Back:* on which commit, and whether the page waits for a build (from "What is live", once
  known, 2 minutes at most). *Needs a look:* why, by one of the loop's own keys, and which commit runs.
  Each is told once for a tap, across restarts, and offered again each minute for an hour while the
  events' kill switch or a cap holds it. **It is data:** two or three short hashes, times, a count
  and words fixed in that file. A commit's message, a branch, a file, a collector's name or a
  device's never gets in; a field that is not what it should be drops the line.
- **Let updates in until 7 AM** (`NEXT.md`, §196): the update card's second button, from 17:00 to 07:00. One tap and
  Face ID on an approver device, and until the next 07:00 the server restarts itself onto what lands, with no tap on each.
  - **The yes** is `~/.local/state/jarvis-os/updates-until.json` (mode 600; `server/lib/updates-yes.mjs`): `{ v, id, device, at, until, ended, going }`. It is
    given only by `POST /api/updates/allow` after `/api/updates/challenge` (`server/lib/updates-routes.mjs`: device cookie, login, same origin,
    approver mark, a passkey answer made for this end and used once; a Shortcut key is refused). `until` is worked out from `at` again at every
    look, so a file that names another end is odd. Whatever is missing, a link, too long, writable by others, changed since this process
    read it, or not exactly those fields counts as **off**. Nothing renews it.
  - **It ends for good** at 07:00, at the first restart that needs a look (whoever tapped for that one), when the heals' kill switch or config turns heals off,
    when the device that gave it is revoked or loses its approver mark, when the clock goes back past its start or by more than five minutes, when a restart
    can't be written down, **at a start of the server that no restart of this loop explains** (no open `verifying` line: a crash, a restart of the Mac or by hand,
    a fire drill's return; it ends as trouble, while a tapped restart leaves such a line and keeps it). Such a line explains one start: when the start before this
    one (`server/data/starts.json`) was not on the commit the restart was made from, or can't be told, the server came back and stopped again before its check was over, and that is trouble too, or when the owner turns it off: **Turn off** on the Overview, one tap, no Face ID, on any paired device (`POST /api/updates/stop`).
  - **The witness** (since the review of 2026-12-25; the same as for [the day's yes](updates-go-in-by-themselves-by-day.md)): before the server goes down for an update, the update's
    ref and the time of its ledger line are written into this file (`going`), and a start takes the file only when it names the newest open `verifying` line. The start marks it
    taken, so a second start before the check is over ends the yes, and the check that passes takes it out. A line written into the ledger alone therefore keeps no yes across a
    start, and a file put there during a night is not taken by the process after the next update: both end as "the Mac's note of it was gone or changed". A file from before there
    was a witness (`v` 1) has none, and ends at the first start. A yes given in the seconds between a tap on Update now and the server going down gets that update's witness.
  - **It restarts only when** two looks in a row, a minute apart, found the same commit fit to run (so already pushed: a look at a commit that is not counts for nothing), and: the card's own rules allow a tap (above: fit to
    run, no trouble, the day's limits, one attempt per commit), HEAD is exactly `refs/remotes/origin/main` as this Mac last saw it, no approval
    card or prompt of any kind is open, nothing is being sent, no fire drill is announced, under way or waiting for its answers, no Restart Jarvis is running, no release of the lead's programs runs (see "Release from the phone"),
    **the lead's channel is connected** (what `GET /api/health` says of it), and no pairing, passkey set-up or Face ID check is open (`timedHoldOf` in
    `server/lib/heal-restart.mjs`); and, since the review of 2026-12-25, nothing is attached to a message that is not sent yet and no answer is inside its Undo (`dayHoldOf`, the two the day's yes waits for). It begins none past 12 restarts in 24 hours, tapped ones counted, so 4 of the 16 are left for taps. All of it is asked
    again in the last moment before launchd is asked; what has begun by then calls it off, which is no attempt, and it looks again ten minutes on. The card is there again at once, for a tap.
    **The lead's channel must have taken the line that tells him first**: stored, and acknowledged as a line of its own within 5 s ([Did it come back](did-it-come-back.md)). With his events off or past
    their cap, a failure, or no acknowledgement in time, it is called off the same way: that line is what his own watch over the restart starts from. The card and the line on the Overview say so. A tapped
    restart does not wait for it.
    While something holds it, the card says what, in plain words ("It waits for now: Jarvis is not connected, so he would not hear of the update").
  - **Who hears.** The lead: when the yes is given, when it ends and why, and the same lines as after a tap, which say it was the timed yes and no
    tap; one line when an update has waited 15 minutes to go in, and one, once for a commit and a cause, when a try was called off because the checkout changed under it. The same goes for a tap on Update now that the checkout turns down (changed files, off main, or not after the running commit), at the tap or in the seconds after it: the owner sees why on the page or in a push, and the lead, who can put it right, is told at once, once for a commit and a cause. The owner: no push for a card that goes in by itself, but one when it waits because the lead can't be told, after an hour or in the morning; a restart that needs a look pages as any does. The Overview has one line: on, with
    **Turn off**; "Updated at 11:42 PM" with what went in; in the morning, until noon, "Overnight: updated at 11:42 PM and 1:10 AM".
  - **The way back at the Mac mini:** remove `updates-until.json`; from the next look on it is off. A server that does not come back
    is not started onto older code by anything here: fix or revert on `main`, as after a tapped restart. Nothing here can say that it did not come back:
    the lead checks for himself at the "by" time of each going line of the timed yes, by the line that it is back or by the commit that `GET /api/health` names ([Did it come back](did-it-come-back.md)).
- **A page build is not part of the tap.** A landing that changes only the page has no card: the
  lead builds at once. One that changes both has one card, which says the page has an update too;
  after his tap the *back* line tells the lead that the page waits, and he builds. The server never runs
  `npm run build`: that would run the build tool and all of `web/node_modules`, which no commit
  on `main` holds, on the strength of a tap that is for the server's own code. The lead builds with `bin/build-page.mjs`,
  which takes nothing but the commit ([A page build](a-page-build.md)).
- **Off by default.** Nothing runs unless config's `heal.enabled` is `true` and
  `heal.targets` lists the job (Configuration, "Self-healing loops"); loop 2 also needs
  `heal.missedRuns`, and loop 3 a `self` target and `toPush.gitRead`. The service log says `heal: on|off|killed|unset (…), N targets;
  missed-runs set|not set` at start, and one `heal:` line per card, tap and closed loop.
- **Not built yet:** web builds (above; a design is in `NEXT.md`, §181) and channel releases after a merge (loop 3 restarts the
  server only), the `heal-done` and
  `heal-proposed` events for the lead (an event wakes the lead's session, and the released
  channel names only the event types it knows), and a loop count on the health strip. The
  "3 in 14 days" count is the proactive check's `heals` rule (see "The proactive check"):
  it tells the lead, who opens the board item for the lasting fix. Updates (loop 3) are not in it. The morning brief reads job-status itself, so it still
  calls a quiet job overdue.

