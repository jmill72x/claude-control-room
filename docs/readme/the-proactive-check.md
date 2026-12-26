### The proactive check: wake the lead only on a hit (board a77b4757; live since 2026-11-19, off by default)

A pass every 5 minutes inside this server, with no model and no network, over what it
already has. It finds **hits**, tells each one once in a single event for the lead, and
shows the current ones under **Heads up** on the Overview. It never writes the board,
never pushes to a phone and never starts anything. Design:
`docs/design/2026-11-18-proactive-check.md`; code `server/lib/proactive.mjs` (detectors,
bookkeeping, state), `server/lib/proactive-text.mjs` (the rules' numbers and the words),
`server/lib/proactive-routes.mjs` (the GET), `proactive()` in `server/lib/events.mjs`, and
on the page `web/src/lib/orbit/headsup.js` and `web/src/orbit/HeadsUp.jsx`. Tests:
`server/test/proactive*.test.mjs`, `web/test/orbit-headsup.test.js`.

- **The rules** (constants, `RULES` in proactive-text.mjs): an open item past its `due`
  date; an open item's `ask` unchanged for 3 days; an open P0 item unchanged for 2 days, a
  P1 for 7; one launchd job failing on 3 distinct runs in 14 days; one heal target healed
  3 times in 14 days (the heal ledger's distinct heals, without the updates of this server that
  went in by a tap or a yes: those answer no fault); a weekly limit projected over 100%
  by its reset (from its last day's rate, and the words say so), once a quarter of the week
  has passed; the session limit at 75% or more; a
  working Shortcut key 7 days or fewer from its idle expiry. The Claude login's expiry is
  not visible to this server (the date is in the Keychain credential); a board item for the
  renewal with a `due` date is caught by the first rule.
- **Its own clocks.** The board keeps no "changed at" or "asked at", so the check keeps a
  fingerprint of each open P0/P1 item and each open ask with the time it first saw it:
  "unchanged for 7 days" means seen unchanged by the check, from the day it was turned on.
  A question the owner put off (Not now) starts its clocks anew until it is back.
  Failed runs are counted the same way from the crons panel (one per `lastRunAt`, two
  within 2 minutes being one; a job a heal loop holds is not counted until the hold ends).
- **Read-only board.** The board is read from `server/todos.json` with `readFile`, never
  through the board store, whose read can write (it seeds a missing board and sets a
  damaged one aside). server.mjs names the file once (`TODOS_PATH`) for both. A source test
  in `test/proactive-routes.test.mjs` holds that. A board unreadable on 4 passes in a row is
  logged once by its error's code, and once more when it can be read again.
- **Opaque ids only.** The board takes any non-empty id, so a board id is kept (for the
  page's link) only when it is a UUID or the mod's 13-digit time and short random part
  (`OPAQUE_ID` in `lib/opaque-id.mjs`, which proactive-text.mjs exports too), and the lead's event says a UUID whole and the
  mod's shape by its 13-digit time only ("the item whose id starts 1763452800000"), since
  its random part has room for a word (`saidId`; Ultron's N1). Any other id, the empty
  board's seed numbers included, is "an item (…; see Heads up)"; it is still tracked by
  its key.
- **Once per hit.** A hit's key names its subject (`due:<id>`, `stale:<id>`, `ask:<id>`,
  `fails:<hash>`, `heals:<target>`, `week:<limit>:<window>`, `session:<window>`,
  `key-expiry:<id>`). It is told once, until it clears (forgotten) or changes materially
  (a new due date, a reworded ask, a new priority, the next band of 3, 6, 12, 24 failures or
  heals, a moved expiry day). A usage key is kept until its window ends, so a dip and a
  return tell nothing twice. A source that can't be read this pass (a Shortcut keys list
  that throws included) keeps its keys and its last hits. Keys leave the process only as
  16-hex hashes. A job whose `cron:launchd:<label>` key is in `events.excludeKeys` is not
  counted, as the events module skips it.
- **No second push.** A usage hit only feeds the event and the page. A session hit first
  seen at 80% or more is marked told without an event: the limit warning at that step
  already tells the lead and the phone.
- **Delivery.** One event a pass at most (`events.proactive`), words from typed fields only
  (an opaque board id, a priority, a lane, whole numbers, a date, a name from config, a
  limit's fixed name), at most 5 named per rule and 1,200 characters in all; the lead reads
  titles from the board. Caps: 6 an hour, and 8 heads-up events a day of their own, outside
  the others' 30; `events-off` and the 2-hour life apply, but not the 60 s coalescing
  (Ultron's N2: a batch waiting out a window was marked told before its event existed),
  so the event is made at once or not at all. The items carry no alert key, so the events
  ledger never holds one of the check's keys. A hit is marked sent only when the events
  module answers `made`; `held` (a cap),
  `off` (the kill switch) and a refused store write take nothing and count nothing, so the
  next pass offers the hits again. "Sent" means handed to the events path, not read.
- **Quiet hours, 22:00 to 07:00 local.** A hit found then is held; at 07:00 (a timer for the
  moment, as well as the pass) every held hit still current goes in one event with anything
  new. One that cleared overnight is dropped.
- **Heads up and its GET.** `GET /api/proactive` (read-only) answers the view: status, when
  it last checked, the sources' states, the rules' numbers, the last delivery and each hit's
  typed fields, its hashed key and when it was found, told or held. It has exactly the
  Feed's read rule (a paired device's cookie, and the owner's login when `chat.login` is
  set; with the chat off, nobody), and it is not in `/api/dashboard`, because an expiry hit
  names a Shortcut key. The page reads it once a minute while the Overview shows and draws
  Heads up right after Needs you only while there is a hit; a board row names the item from
  the page's own board and opens it. Each row says "sent", "waits for 07:00" or "not sent
  yet"; a row from a source the last pass could not read (`current: false`) is marked "as
  of <when it was read>, not read since", and a usage hit leaves once its window ends.
  The same answer carries `broke` while [a part of the page can't be
  drawn](the-page-says-when-it-broke.md): one more row, shown with the check off too. So does `taps`, while [several taps
  were refused](taps-that-arent-taken.md).
- **State.** `server/data/proactive.json` (gitignored), written whole through
  `lib/sent-store.mjs` (0600, a temp file and a rename, interrupted temp files swept at
  start), only when it changed. A file that can't be read is an empty state (every clock
  starts again).
- **Switches.** Config's `"proactive": { "enabled": true }` (read at start); absent is
  `unset`, off. The file `~/.local/state/jarvis-os/proactive-off` stops every pass with no
  restart, as does the all-stop `autonomy-off` ("Bundles", below). With the chat off no pass runs (there is no events path and no paired device).
  The start line reads `proactive: on, every 5 min, quiet 22:00-07:00 held to 07:00; events
  on`, `proactive: on in config, but no passes run: the chat is off, …` or `proactive:
  unset|off`. A sent batch logs `proactive: N heads-ups to the lead's event (made)`; an
  unsent one `proactive: N heads-ups not sent (held|off|…); offered again each pass`, and
  an event the store refused `proactive: the event was not made (<code>); tried again each
  pass`, each once a spell (Ultron's N3); never a key or an item.
- **The channel** names only the event types it knows, so until it learns `heads-up` and
  `idle` the lead's tag reads `event="unknown"`; the words still arrive
  (`source="proactive"`).

#### The idle wake-up (board 5ffd0041; live since 2026-11-19, off by default; weekly gate flat at 90% since 2026-11-21, all models only since 2026-12-03; counts builds since board 1defcada, 2026-12-17)

The lead wakes only on events, so when a build ends nothing starts the next one, though
the board holds work and the limits have room. The check's pass makes **one event for the
lead** (`source: proactive`, `type: idle`) when all of this holds, each read in that pass:

1. **Fewer than 2 builds are running** (`IDLE.builds`; board 1defcada, Jeff 12-17: two
   builds at all times while the gates pass), or fewer than 3 or 4 while the session is
   heading for well under full ("The session is there to be used up", below). Each row of the live agents list
   (`lib/live-agents.mjs`; a run waiting on its own background command counts as live,
   board 6282899a) has a `kind`: `build`, a subagent run of a roster agent that is neither
   the lead nor one of `roster.reviewers`; `review`, a run of a reviewer; `other`, a helper
   not on the roster (Explore, Plan, general-purpose, web-fetch: read-only research), a
   run of the lead's own type, or a routine's `--agent` run. Builds in any session count.
   Reviews and helpers never hold the wake-up: before 12-17 any live run did, so hours
   went by with one review running, no build, and no wake-up. A row of no known kind, and
   a live subagent with no meta file (`unplaced` past the listed rows in no named session),
   may be a build and counts as one; a list cut at 20 (`more`) holds. Fewer than 2
   counts only when the sessions read missed nothing that
   could hide a live run (board ee36c2b0; Ultron's 12-07 L1, `sessionsMayHideRun`): a
   root it could not list, a folder, a transcript it could not stat, or a transcript or
   .meta.json it could not read (or read only in part) whose transcript was written in
   the last 2 h 5 min (`MISSED_RECENT_MS`: the 2-hour background ceiling plus the 5
   minutes a line may stand ahead), or a panel without the roots list, the
   `unreadableRecent` count of 0 or the `unplaced` count, holds the wake-up
   (`sessions-partial`); an older file that can never be read, or a malformed Cowork
   session file, no longer holds it for days. A `sessions-partial` spell that lasts 2
   hours (`PARTIAL_TELL_MS`) with no run live gets the lead one event, on a pass that
   finds it again (a run between doesn't end the held spell, but the 2 hours count from
   the first partial pass after the last pass that found a run live, and that run opens
   a new count's one event; Ultron's 12-08 L1): source `proactive`, type `heads-up`, fixed
   words with the time it began (`Idle wake-up held since 14:05 EST: the sessions read
   keeps missing a transcript folder or a recently written transcript, ...`; the server's
   `sessions:` log line names what), no path or code; at most one in 2 hours whoever asks
   (`PARTIAL_GAP_MS`), counted under `proactive-idle-partial` toward no other cap, quiet
   hours as for the wake-up, and the log says `the idle wake-up has been held
   (sessions-partial) 2 h; a heads-up to the lead's event (made)` (Ultron's 12-07 re-read
   of L1). A live subagent the list can't show (no
   .meta.json) is running. The restart warning keeps the wider rule
   (`sessionsMissedSome`, any path not read), where "not known" costs one more confirm. The lead's own session is not read (board 638d21d2,
   2026-11-20): a lead talking with the owner still gets the cue, since the runs it
   starts are what burn the board down. But an approval card on his own thread holds the
   wake-up (`approval-wait`; board e7427be1, "Approval cards left waiting"), and a card of
   one of his subagents is said in it.
2. **There is room**: the usage panel is current, the session limit is under 97%
   (`IDLE.sessionPct`; 75% from 23:00 to 07:00, below), and
   the weekly limit that covers every model (`Weekly · all models`) has a percent that
   is under 90% **now** (`IDLE.weekPct`, the limit warnings' weekly step). Nothing
   else: no projection, no reserve for the days left, no pace. **A model's own weekly
   limit holds nothing** (Jeff, 2026-12-03: runs on one model should not stop because
   another model's weekly limit is high; that day the panel read all models 76% and one
   model 95%, and the wake-up was held as `week-high`). One at 90% or over, at 100% too,
   is only said in the wake-up, so the lead starts runs on another model. With no
   all-models limit read, usage can't tell (`usage-not-current`), whatever the models'
   own limits say. Since nothing reads a projection, a week's first hours (its first
   10%, about 17 h, when the usage panel has no rate to project from) change nothing
   here (board dcd0df7a). A panel read this pass that the gate can't use raises one alert
   (boards 6deb4fa8 and 01c73164), so the hold is not only a log line: key
   `usage:no-all-models-week` when it has a session limit but no `Weekly · all models`
   (a model's own, or no weekly line at all: most likely /usage renamed it), key
   `usage:no-session` when it has no session limit. The gate and the alert read the panel
   through one function (`lib/usage-gate.mjs`, `readGate`), so the alert is raised
   exactly when the gate holds on it. Kind `usage-gate`, fixed words; told once while it
   lasts (the page, #pepper, ntfy as "Needs attention"), forgotten when a current reading
   has the limit again. A panel not read at all, twice in a row, has a third key of that
   kind (`usage:not-read`; "The usage readings have stopped" under "Push notifications").
3. **There is work**: the board file holds an open item (`idea` or `doing`) with no `ask`.
4. **It has lasted 5 minutes** from the first pass that found it, so the moment between
   one run's end and the lead starting the next is not idle.

Why the percent now and nothing else (Jeff, 2026-11-21: "Yes just freaking do it but can
the weekly at 90"): the earlier gates all read a pace. The projection to the reset (to
11-20) held every wake-up after a busy day; the day-ahead figure with a reserve of 5
points a day left (11-20) and then the lower of the day's and the last six hours' pace
(11-21 morning) still held it, at 72% weekly on 11-21, and Jeff saw runs not going three
days running. The limit warnings still say a fast pace at their steps; this gate only
stops the burn-down near the top. NEXT.md §29 has the history.

**The session is there to be used up** (Jeff, 2026-12-24: with builds going, a session
should end as near full as it can; NEXT.md §204). Three things follow, all in
`lib/proactive-text.mjs`:

- **The session's stop is 97%** (`IDLE.sessionPct`), no longer 75. Past it, one more
  reading can fill the session, and a new run has nothing left to work with. The
  proactive check's own "session" heads-up keeps its 75 (`RULES.sessionPct`): the two
  numbers are no longer one.
- **From 23:00 to 07:00 the stop stays 75%** (`NIGHT_SESSION`, by this machine's clock,
  whatever `quietHours` says), for as long as the lead's own usage gate asks the owner
  before each agent start from 75% of the session: a card at night may wait unanswered,
  and the run with it. **When that gate is gone, delete the
  constant**; `sessionBarAt(now)` then gives 97 at every hour. The page and the log say
  the stop of the moment (`sessionBar`, `its bar 75%`).
- **The build count follows the pace** (`IDLE.paceFloors`, `paceFloor`; `paceNow` in
  `lib/proactive.mjs`). The usage panel's `heading` says where the session ends at its
  last hour's pace ("Room in this session"); the wake-up takes its top figure, so a range
  counts by its fast end. Heading for under 85% by the reset, it goes below **3** builds;
  under 60%, below **4**; never more (`IDLE.buildsMax`). The steps come from a replay of
  past sessions; from 85% up a session often fills by itself, so there the count stays 2.
  With no heading (the window's
  first hour, an uneven hour, thin readings) it is 2, and so it is whenever a limit would
  hold the wake-up anyway, so two builds at a held limit still read as enough. The
  heading only ever raises the count: nothing is held, warned or pushed by it.

A source that can't be read this pass means no wake-up. It **starts nothing**: the lead
decides what to run.

- **The words** are fixed and built from whole numbers only (`checkIdle`, `idleText` in
  `lib/proactive-text.mjs`, checked again in `events.idle`): `Builds below 2: 0 build runs
  live (1 review). 14 open board items have no ask (1 P0, 5 P1; 3 in doing). One that says
  its question was dropped is not workable while it says so. Session at 12%; weekly (all models) at 61%. 2 idle events since the last run.` With a heading,
  one sentence follows the limits: `At the last hour's pace the session is heading for
  58% by its reset, so the build count is 4, not 2.` (the count only when the pace raised
  it, and then the first words are `Builds below 4`). The heading is one whole percent;
  the count is never a field of its own, so no caller can claim one. The parenthesis
  names the reviews and the other runs live, when there are any (`(3 reviews, 2 other
  runs)`); a row of unknown kind or a run with no meta file is an other run there.
  No id and no title of the items it counts. With a ready list ("Always something ready"),
  the builds that could start are named last, three at most, each by an id, a repo, a
  worktree and a design file's name in one fixed shape, and never a title. When a model's own weekly limit is at 90% or over, one sentence
  follows the percents: `Fable weekly at 95%: runs on other models only.` (the fields'
  `models`: up to three, the highest first, each a name in the limit warnings' fixed
  shape and a whole percent; a name the panel gave that is not plain reads `One model`).
  It is information for the lead's choice of model, never a hold.
- **The spacing**, kept in the check's state (`proactive.json`'s `idle`, so a restart
  repeats nothing): after a wake-up a run followed, the next may go 15 minutes after it
  (once idle 5 minutes); after one no run followed, an hour, then 2, then 4 (the cap). A
  run seen live sets the count back to none only when it is the lead's answer: a build
  (or a row that may be one) in his own session (one named as his on the live list, not a
  routine's `--agent` run) that started at or after the last wake-up (`answersWakeUp`;
  board 6221fa3c, Ultron's 11-20 L1: when any live run counted, a lead blocked on every
  repo was woken again at the quarter hour whenever a terminal ran something). It
  answers on any pass, with 2 builds live or not (board 1defcada): one build started on a
  wake-up brings the next 15 minutes after it, saying 1 build is live, and a review he
  starts answers nothing. Two builds live, whoever's, hold the wake-up; a run that answers
  nothing leaves the count. Either reset below also sets it to none. So does one more
  thing (NEXT.md §204): a wake-up that went with 2 or more builds live asked for builds
  beyond those, and its back-off is that ask's. It is marked (`busy`, in the same state),
  and when the live builds next fall under 2 the count goes back to none, once, with the
  settle from that pass, so an empty room never waits out hours meant for a full one. The
  wake-up that follows says nothing of a message or a merge. The events
  ledger is the floor whoever asks: at most one in 15 minutes and 48 in any 24 hours
  (`held`).
- **The back-off starts again** (board e10a01ed, 2026-11-24) on what frees work, since a
  wake-up that found every repo blocked behind a staged branch is unanswered for a good
  reason. Two signals, read on every pass:
  - **A chat message from the owner** (`from: jeff`, `kind: chat`, from the page or a
    Shortcut) newer than the last wake-up and the last one the check saw
    (`chat-store.mjs`'s `ownerChatAfter`, `isOwnerChat`). Events, the routines' posts,
    the lead's own messages, verdicts and stops never count.
  - **A repo's branch moving**: the To push collector already runs `git status
    --porcelain=v2 --branch` through git-read on each repo in `toPush.repos` every 5
    minutes; it now also keeps each answer's branch and commit (`headOf` in
    `lib/to-push.mjs`) in memory, never on the page, and the check compares them with
    its marks (`proactive.json`'s `wake.heads`, the branch and commit as 16-hex hashes).
    The same branch on another commit is a move (a merge or a commit landing); a repo
    first seen, or on another branch, is a new mark, not a move. No new process, route
    or socket.
  Either sets the count to none and starts a reset: the next wake-up waits 5 minutes from
  the first signal (later ones never push it out, so a long chat can't hold it off) and
  still no sooner than 15 minutes after the last one, and its words end
  `Since the last wake-up: the owner wrote in the chat (last at 21:04 EST); 3 repos moved
  on their branch (a merge or a commit).` The wake-up ends the reset; so does a run seen
  live (unsaid: the lead is working), and one unused for 12 hours loses its words. The log
  says it once: `proactive: the idle wake-up's back-off starts again (the owner wrote in
  the chat; 2 repos moved on their branch (repo-a, repo-b); 2 unanswered before); the next
  once idle 5 min from it`. So the wake-up comes at the end of the settle, not up to 5
  minutes later, an owner's message and a pass that ends in a reset's wait each ask for
  one extra pass at that time (`createSoonPass`, unref'd, the earliest only). Quiet hours
  are unchanged. Not seen: a C&P given in Discord until its merge lands (the branch move
  covers it), and repos not in `toPush.repos`.
- **Not from 22:00 to 07:00**, and none held for the morning: the 07:00 pass decides
  afresh. `"quietHours": false` lets it go at night too. `events.idle` checks the hours
  again itself (`quiet`), unless its caller passes `nights: true`, which the check does
  only with that switch.
- **A life of 15 minutes** at delivery, not the 2 hours of other events: an idle board
  told an hour late may be busy by then, and a later pass sends another while it holds.
- **Not made means not sent**: `held`, `off` (the `events-off` file), `quiet` or a store that
  refused it changes nothing, and a later pass asks again; the log says each spell once.
- **Switches.** `"proactive": { "enabled": true, "idle": { "enabled": true, "quietHours":
  true } }`, read at start. Without `idle.enabled` none goes. The file
  `~/.local/state/jarvis-os/idle-off` stops the wake-ups at the next pass with no restart
  (the rest of the check runs on); `proactive-off` stops everything, and so does the
  all-stop `autonomy-off` ("Bundles", below), which reads as both. The start line ends
  `; idle wake-up on (not 22:00-07:00; below 2 builds, up to 4 by the session's pace, reviews by <keys> are no builds)`,
  `on (nights too; ...)` or `off`; with no `roster.reviewers` it says so in place of the
  keys (`no roster.reviewers in config: every roster agent's run but the lead's is a
  build`), since a review then counts as a build.
- **The log** (board 5c27ade0, 2026-11-21) says why a wake-up is not going, once a spell,
  not once a pass. A wake-up logs `proactive: an idle wake-up to the lead's event (made): 0
  build runs live (1 review, 0 other); N open items with no ask; the next no sooner than 15 min on if a run follows, else 1 h`
  (the back-off it starts; with a model's own limit high, `; week (Fable) at 95% said, not
  a hold` follows the count). When something else holds it, one line names the reason and
  this pass's numbers: `proactive: the idle wake-up is held (week-high): week (all models)
  at 91%, its bar 90%`. The reasons are `killed`, `sessions-not-current`,
  `sessions-partial`, `approval-wait`, `usage-not-current`, `session-high`, `week-high` (the all-models weekly limit, never a model's own), `board-unreadable`, `no-work`,
  `quiet-hours`, `waiting` and `no-events` (`HELD_STATES` and `heldWords` in
  `lib/proactive.mjs`). A new reason is a new line once it holds two passes in a row
  (Ultron's 11-21 low): a reason that flips pass to pass, such as `usage-not-current` and
  `week-high` while the usage poll fails every other time, or lasts one pass, is never
  said as a spell; after six such flips one more line names both (`... is held
  (week-high), flipping pass to pass with usage-not-current`, once a spell; Ultron's L1).
  The same one on later passes is not said again, and a live run or the 5-minute
  settle in between neither ends the spell nor confirms or forgets a new reason (a run is the
  burn-down working; the settle is one pass after every run). When a wake-up is next
  offered, `proactive: the idle wake-up is no longer held (week-high, first seen 2 h 50 min
  ago)` comes before its line. The wait right after a wake-up is not said (the wake-up's
  own line gave it); a wait met any other way is, as after a restart: the spell lives in
  memory, so the second pass after a start says what holds it.
- **The page** says it under the live runs on the Now tab ("Up next", below), from `builds`
  in the same answer. `GET /api/proactive` also carries `idle`: the switch, the
  last pass's state (`settling`, `quiet-hours`, `waiting`, `sent`, `running`,
  `sessions-partial`, `session-high`, `week-high`, `no-work`, …), its counts, when one
  last went, and `leadLast`, the lead's last request as that pass's sessions panel had it
  (board b85ff845; for a check, it holds nothing). The lead's last request is never a time
  to come: one dated up to 5 minutes ahead of the server's clock reads as now, and one
  further ahead is not read (`lib/agent-work.mjs`, the live list's `FUTURE_MAX_MS`), so
  the Now tab never says a request is still to come either.
- **The lead's side** is not in this repo: its channel's standing words say an event
  alone never justifies a write, so its own instructions need a line that an `idle` event
  is the cue to pick the next item under the owner's standing ask.

#### What is live, one line under the Now chip (board c151649b; built 2026-12-22)

"Jarvis: Opus 5.6, Claude Code 2.1.354, up 1 h. Server: up to date. Page: up to date. As of 4:12 PM." Quiet
when all is well; a part that waits is amber. It is words only: nothing there restarts or builds.

- **The lead:** the model's id and Claude Code's version from the newest answer in the lead's own transcript
  (`agentWork.leadOn`: `message.model`, `version`, the time; never a line Claude Code wrote itself, nor a subagent's).
  An id in a shape the page doesn't know is shown as it is, cleaned and cut at 40 characters. An answer from before
  this session started says nothing about it: "model not known before the first answer". One over an hour old says when it was,
  since a model can be switched with no answer yet to show it.
- **Server:** the commit this process started from (read at start for the update card, "Self-healing loops") against the
  branch `main` in the checkout, by the files an update is due for. "2 changes behind, update due", and that its card
  is in Needs you when there is one. For a day after a tapped update: "up to date (updated at 11:42 AM)", the time it was checked.
- **Page:** the commit the served build was made from against `main`, by what the build reads (`PAGE_PATHS` in
  `server/lib/heal-programs.mjs`, the same list as `BUILD_PATHS` in `web/scripts/build-source.mjs`; the page's tests are not in it).
  `vite build` writes that commit, and whether those files were unchanged from it, into `web/dist/build.json`. It is a
  commit and not a time because a commit can be older than a build that lacks it. A build from before this names none, so
  the page part reads "not known" until the next build. An open page older than the served build says to reload.

`server/lib/whats-live.mjs` looks once a minute, first 3 s after a start, through `toPush.gitRead` with its time limit (one
read when nothing moved). `/api/dashboard` sends the last look from memory as `whatsLive`: states and counts, no commit. So the answer waits on no git.

**When it says "not known":** a read failed, no `toPush.gitRead` is set up, the look is over 5 minutes old by the server's
clock, or the page has lost touch with the server. "Up to date" is said only by a look that read both sides. "Not on main" (amber) is a
process or a build from a commit `main` doesn't have, or a build from changed files. The same files as main's are up to date, whatever commit they came by.

**What it can't see:** a server file edited by hand without a commit, and a merge that is on the remote but not yet in the
checkout's `main`. `/build.json` is served to the tailnet with the commit in it, which is a public repo's.

#### Up next: the builds running, and what comes after them (board 93133dbf; built 2026-12-22)

Under the live runs on the Now tab: "1 build running. Below 2, JarvisOS asks Jarvis to start another.", the
two usage percents with their stops, and "Next" with up to three titles. A tap on a title opens its board item. Nothing
there starts a build or changes the order.

- **The order is the board's.** The lead marks items `next`: 1, 2 or 3. The page (`web/src/lib/orbit/up-next.js`)
  leaves out a done item, a value that is none of the three, and both items of a number used twice (it can't know which
  comes first), and says how many it left out. An item with an ask of kind `word`, `decide` or `do` reads "waits on you".
  With none marked: "Jarvis hasn't picked the next builds."
- **The reason is the server's** (`server/lib/build-room.mjs`, `builds` in `GET /api/proactive`), from the idle
  wake-up's own `idleCheck`, which it asks twice: as it stands, and as if no run were live, since that check stops at
  "enough builds are live" before it looks at the limits. In order: the lead offline (from the health panel), his own
  approval card, limits not read, the session or the all-models week at its stop, with the reset. Those are said however many builds run.
  The wake-up off, stopped by a kill file, in quiet hours (only when config keeps nights quiet), a run list not read in full,
  and no open item without an ask are said only below the count it keeps going (`floor`: 2, or 3 or 4 by the session's pace), since only then would it have asked.
  The session's stop it says is the one of the moment (`sessionBar`: 97%, and 75% from 23:00 to 07:00), and a time the session would reach its
  stop is left out when the stop is another by then (`stopOfNow`), so Before bed never gives a time beside the wrong percent.
- **No reason is guessed.** A device that isn't paired, a server from before this, or an answer older than 5 minutes gives the count
  and the titles alone. A run with no known kind, or a list cut short, gives no count.
- **Where the session is heading** stands above the two percents: "Where the session is heading, from its last hour", above.
- **"This order last changed Sun at 11:21 AM."** once it is 12 hours old. `server/lib/next-order.mjs` looks at the
  board's file every 5 minutes and keeps one hash and one time in `server/data/next-order.json`. The first look ever has no time.
- **Nothing of it is in `/api/dashboard`,** which needs no paired device, but the session's heading, with the usage percents it is made from.

Tests: `server/test/build-room.test.mjs`, `web/test/orbit-up-next.test.js`.

Tests: `server/test/proactive-idle.test.mjs`, `server/test/proactive-idle-events.test.mjs`,
`server/test/proactive-idle-reset.test.mjs` (the resets, through the real chat store,
events module and To push collector).

