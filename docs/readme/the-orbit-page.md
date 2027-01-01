## The Orbit page (the page at `/` since Phase 5)

A redesign ("Orbit", round 4) was approved on 2026-10-20, and its phased plan is
`docs/superpowers/plans/2026-10-20-orbit-redesign.md`. Since Phase 5 (the flip,
2026-11-10) it is the page at **`/`** (`web/index.html`), and since 2026-11-18, when
the first dashboard was deleted (the plan's second half of Phase 5), it is the only
page: `web/` builds one entry. `/orbit.html`, its address before the flip, has no file
of its own: the server's single-page fallback answers it with the same page, so saved
links and `#board/<id>` addresses keep working. `/classic.html`, the first dashboard's
address for that last week, is now a missing path like any other: no file, no route, so
the same fallback answers it with the Orbit page and an old bookmark lands there (not a
404: this server answers every unknown path under the web root with the page). A part
that throws falls back by itself ([When a part can't be drawn](when-a-part-cant-be-drawn.md)).
If the page itself does, an error boundary (`web/src/orbit/ErrorBoundary.jsx`) says so
in the page's own style, with the error's message and a Reload button, where
the document would otherwise go blank. Since the home merge (board f74ca819, built
2026-11-14 on `jos/home-merge`) its Overview has five sections where it had eleven
(`web/src/lib/orbit/home.js`, tested by `web/test/orbit-home.test.js`): **Needs you**;
**Agents**, one card with tabs Now (the live agents and their Stop buttons), Today (Today
agent by agent over the agent work map), Recent (Latest runs) and Tokens (usage by agent
from OpenTelemetry, off by default); **Usage**, the limits
up front with Burn and the week's heat map behind a fold, beside **Today's schedule**,
Today's routines over Next 24 hours with the loops' line at its foot; and **Loops**, only
while a loop is open. Nothing folds by width any more (the phone's "More" disclosure is
gone); by use, a panel he has not tapped in two weeks does ([A shorter Overview](a-shorter-overview.md)). Each panel below keeps its own content and rules inside its new place.

**Dark mode** (board e0ad4cfe, 2026-11-24): the whole page follows the device's light or
dark setting through `prefers-color-scheme`, with no toggle. There is one dark palette,
the Chat's `--c-*` tokens, set on `:root` in dark mode. Inside the paper surfaces
(`.o-main`: the Overview, the Board, the error panel; `.o-recover`: Restart Jarvis, on
every tab) the paper tokens (`--card`, `--lane`, `--ink`, `--heading`, `--sub`,
`--rule`, the accents and so on) point at them, so a rule written in those tokens needs
nothing of its own. The navy header, the red alert strip and the navy panels (Usage,
the work map) look the same in both themes. The rules whose light colour is written out
have their own dark rule in orbit.css's "dark mode" section. Navy fills on paper (the
picked tab, a filter that is on, a hot waiting card) take the Chat's blue for "mine",
because navy vanishes on a dark page. White words on the accent become navy words on
the bright accent. The marks the code colours (the heat map's shades, Next 24 hours'
dots, Today's marks) carry both colours as `--o-day` and `--o-night` (`duoStyle` in
`web/src/lib/orbit/page.js`), and `.o-duo` picks one. The heat map runs the other way
in dark (lighter is busier). A Needs you tile or card variant (`.o-wtile-<id>`,
`.o-wcard-<look>`) has the same specificity as its base rule, so it must come after
`.o-wtile` / `.o-wcard` in the file, and its dark rule after their dark rules (the
Alerts tile and alert cards lost their red that way from 11-10 to 11-25, board
86d94e74). `web/test/orbit-dark.test.js` reads orbit.css and checks five things: the
token switch; that every written-out colour on the paper surfaces has a dark rule or a
stated reason; WCAG AA contrast for the words in both themes; that each tile and card
variant wins the cascade over its base rule in both themes; and the shades' direction.

Phases 1 to 4 of the Orbit plan and Phase 1b of the Jarvis OS plan give it:

- **A navy header:** the date, four tabs (Overview, Board, Chat, Feed; Feed since
  2026-11-11, see "The Feed" below) and "Updated N s ago",
  which turns amber past 3 minutes and red when the last poll failed. The tab is kept in
  the address (`#overview`, `#board`, `#board/<id>`, which opens the board on one item,
  `#chat` and `#feed`), so Back works. Beside the tabs is the magnifier (see
  "Find" below). On a phone they get tighter in three steps (600, 430 and 374 px wide and
  under: less padding, then 11 px type with no tracking and a smaller badge, then the dot
  before the board's count goes; board 5c266d65), so all five fit one row from 320 px up, in
  the header and pinned, with a three-digit board count and a "99+" badge, each still 44 px
  each way. The alert bar's lines show in a strip under the header.
  Three ways between the tabs since 2026-11-11 (`web/src/lib/orbit/nav.js`, tested by
  `web/test/orbit-nav.test.js`, and `useSwipeTabs.js`): once the tabs' place in the header
  scrolls away, the same nav is pinned to the top of the screen (fixed, below the status
  bar's safe area; its empty slot keeps its size, so nothing jumps, and the Chat banner and
  scrolled-to items sit below it). A sideways swipe anywhere on the page moves to the next
  or previous tab in that order (left for next), on any width: at least 60 px, twice as
  sideways as up or down, within 0.7 s, by touch only (a mouse drag never does). It leaves
  alone a swipe that starts within 24 px of the screen's edge (iOS's own back and forward),
  one in a field, a dialog or `[data-noswipe]`, and one in anything that scrolls sideways at
  that moment, which keeps its own scroll. Before it there was no swipe of the page's own:
  what moved between tabs on the iPhone was iOS's edge swipe through the hash history.
- **The health strip (Phase 2),** under the title on both tabs: a chip for the scheduled
  jobs, then one for each always-on service in config, each a dot (green, red or grey)
  and a word. A chip opens its details below the strip; a second tap or Escape closes
  them. Jobs reads "all OK", "N failed", "unknown" (job-status didn't answer) or "not
  set up". A job that hasn't had its first run says so and isn't a failure, and the
  details list every job with its schedule and verdict, a failure with job-status's
  reason. The lead reads up or down, from its session. This server can't report itself
  down, so its chip says what the page sees ("up", "not current", "no answer"), and its
  details give its start, its restarts and how the run before it ended. A KeepAlive job
  reads "running" or "not running", which proves the process, not the connection. The
  NAS reads its watch's word ("up", or "down", "degraded", "Kuma down", "no SSH" and
  "backup late", all shown as not OK) while the watch itself is current, and "unknown"
  otherwise. Last comes **Board token** (2026-12-02, board e5e837ed): "off" in grey, "on"
  in green or "broken" in red, the mode of the board's write token ("The board's write
  token"), with one row that says what the mode means.
- **The Now chip (Jarvis OS 1b),** one line under the health chips: the lead's name, the
  model its latest answer came from ("Opus 5.6", from the transcript, so a model switch
  shows without a setting; left out until this session has answered; the family alone from a
  server before 2026-12-22), how long its session has been up, who is
  working now (an agent with a request in the last 5 minutes, with how long ago), and the
  next calendar job. Tapping it opens the working agents' task lines and tokens, the
  lead's last request, and the next job, with **Show what is running** under them: the
  way to the Agents panel, where a run has its Stop. A server from before 1b sends no `model` or
  `leadModel`, and the chip leaves the model out. **Builds and reviews (board 4a8037e0,
  NEXT §129):** when each live run carries the server's `kind` (board 1defcada, NEXT
  §128), the chip says what is running right after the lead ("2 builds, 1 review", "no
  builds"), and under the chip one line says what is live ("What is live", below). Its details open on a Running row naming who is building and who is
  reviewing. A helper or a routine's run (`other`) is left out of the chip. A server
  that sends no `kind`, or a live list cut at 20, leaves the piece out; the page never
  works a kind out itself, since which agents review is in config only.
- **Needs you (Phase 4 as Waiting on you, widened in Jarvis OS 1b),** at the top of the
  Overview: the count, then four tiles, Due soon, Decide or do, To push and Alerts. A
  tile shows only its cards; a second tap shows all of them again. Alerts holds a card
  for every alert raised now (a failed job or a down service gets an **Acknowledge**
  button that opens the same form as the strip; a limit, a projection, credits or the
  board say what to do instead) and one for every session waiting on a person (`needsYou`,
  below), which reads who waits, on what and since when, and where to answer it;
  acknowledged alerts count in the tile's label ("Alerts 4 · 1 acked"), not as cards.
  The chat's open approval card sits between the tiles and the list, with Deny and Allow
  ("The open approval card on the Overview", below). A fifth tile, Posts, shows while a post
  draft waits on the review page ("Post drafts in Needs you", below).
- **Today's schedule (the home merge):** Today's routines, then Next 24 hours, then (while
  no loop is open) one line for the loops, all in one card. Its summary line joins the
  routines' ("2 ran · 2 due") to the timeline's count ("5 in the next 24 h"). The loops'
  line reads the status chip and summary ("Heals on · nothing open · 2 healed this
  week") and opens the Loops panel's whole view in place, so the kill switch, quiet jobs
  and the week's heals are a tap away when the section itself is hidden. That fold, like
  Usage's, remembers its state per viewer (`ccr.orbit.loops-more`, `ccr.orbit.usage-more`
  in the browser's storage, read closed when storage is missing or throws).
- **Today's routines (Jarvis OS 1b),** at the top of Today's schedule: each calendar job due today,
  with its time, its name from config's `jobs` and its verdict from the same data the
  Scheduled lane draws (ran, due, missed when job-status says failed, acked, "no run yet"
  when the time has passed but the job isn't failed, or scheduled when no run time is
  known), then "next" with the first run after today. Interval jobs never appear.
- **The home-screen icon (Jarvis OS 1b):** `web/public/manifest.webmanifest` (name
  "JarvisOS" since 2026-12-06, standalone, navy; "The name on the page" below) and `apple-touch-icon.png`, linked from `index.html`;
  the manifest also lists `icon-192.png` and `icon-512.png`, drawn to the same look by
  `node web/scripts/make-icons.mjs` (no dependencies).
- **The name on the page (board f9b7235a, 2026-12-06):** what Jeff sees is "JarvisOS":
  the tab title and header, the crash page, the manifest's `name` and `short_name`, the
  owner on alert and heal cards, and every title and fixed word the server sends (Web Push
  titles, the Discord `**JarvisOS**` header, ntfy's `Title: JarvisOS` and its "details are
  in JarvisOS." words, the update and heal cards). **Two things never share a name (Jeff,
  2026-12-24; `NEXT.md`, §206):** a new version of JarvisOS going live is an *update*
  everywhere he reads of it (the card **Update JarvisOS**, its button **Update now**, the
  notifications, the Loops panel, Let updates in, the lead's own lines), and **Restart
  Jarvis** is only for Jarvis himself: under it, in the Chat menu and on its sheet, "Stops
  what he's doing and starts him fresh." A restart of the server that is no update says
  "the JarvisOS server" or "a JarvisOS restart", never just "a restart". Two tests hold
  this (`server/test/update-words.test.mjs`, `web/test/orbit-update-words.test.js`). In the
  code, on file and in the log the names stay: the action `restart-control-room`, the class
  `restart-due`, `heal-restart.mjs`. "Control Room" stays where something
  else depends on it: the repo, the launchd label, file paths, API routes, config keys
  (and the health strip's own row, whose name comes from `server/config.json`), log
  prefixes such as `control room on`, the `/control-room` command, the mod's plugin name
  and pane id, and the approval card's cut marker `⋯ N code points cut by the Control Room
  ⋯`, which the page, `lib/approvals.mjs` and the jarvis channel's e2e test match as
  written. Board a2c3dba9 (2026-12-06) carried the name further: the mod's pane title,
  its "JarvisOS unreachable" lines, its `displayName` and descriptions; the words of
  `bin/chat-pair` and `bin/vapid-keygen`; and the two-word "Jarvis OS" became "JarvisOS"
  in the Shortcut answers, the approval-card reasons, the approval reminder's tail (and
  `REMINDER_SHAPE`, which matches it) and the passkey's shown name (`rpName`, which only a
  passkey made after the change shows; the `rpId` that passkeys are bound to is the host
  and did not change). The mod's "work on this to-do" prompt keeps "my Control Room
  board", because Claude reads it and the agent files name the board so.
  `server/test/name-jarvisos.test.mjs` fails on any other "Control Room", or any "Jarvis
  OS", outside a comment in the server, the page, the mod's hooks and `plugin.json`, and
  the two tools. The manifest's `id` is still `/`, so an installed copy stays the same app; its
  home-screen label changes only when the icon is removed and added again. On an iPhone or
  iPad that removal takes the app's own storage, the device cookie included, so the app
  added again is a **new pairing**: a new device row with no approver mark and no Face ID
  passkey, while the old row (with its mark, its passkey and its push subscription) stays
  until it is revoked from another paired page. To give the new one Allow, see "Approvers"
  (board 880d0333).
  In standalone mode Safari shows no Back button; the tabs and "Open on the board" work
  without one, and the hash route survives a relaunch. A board item waits on you when it carries an `ask` (what you do, why it
  matters, and whether it's a decision or a task). It is due soon when its `due` date is
  within 7 days or past: its chip says the weekday (Today, Next Wed a week on, Overdue
  with the date) and the ask's time when it has one, and the card is dark when the item
  is due today or tomorrow, or overdue. Any other item with an ask is Decide or do, by
  priority, those in Doing first. To push has a card for each repo in config whose branch
  has an upstream and either staged changes ("C&P") or commits the upstream doesn't have
  ("Push"); a branch with no upstream never counts, and when that tile is picked a line
  names those repos, and any repo that couldn't be read. All cards: due soon, then to
  push, then decide or do, the first 9, then "Show all" (an iPhone or iPad opens on three: [Needs you opens on three](needs-you-opens-on-three.md)). Before all of them come the sessions
  waiting on an approval and then the P0 asks, so no number of alerts can push one down. A card opens in place, the width
  of the panel: What you do, Why it matters, the owner's avatar and name, the priority
  and area (for a repo, its branch and when it was checked), and "Open on the board",
  which opens the Board tab on that item under "From Waiting on you". Back finds the panel
  as it was left. On a paired device a board item's card also takes the answer ("Answer on
  the card", below). Once some ask says where it is done, a row of places sits under the
  tiles, each with its count ("Needs you by place", below). A P0, and an item due today or
  overdue, always shows: past the first 9 too. So do a post draft dated today or earlier, a heal
  card, every alert and every session that waits.
- **Usage limits:** three rings (the session, the week and the model-scoped week) round
  the countdown to the session reset, each with a faint arc where its last window ended
  (`lastWindowPct`, below). The cloud-credit grants and the plan tier with its days left
  are chips. Under the rings, a fold (closed, it reads "Burn: 48K tokens in the last hour
  · hour by hour") opens Burn and This week, hour by hour inside the same card; the heat
  map sits on a light inset there, so its shades read as they did.
- **The Agents card (the home merge):** four tabs (Tokens since 2026-11-25) in the WAI-ARIA pattern (one tab stop;
  the arrows move and select, wrapping; Home and End), each with a count when the page
  has one ("Now · 3" running, "Today · 6" runs; a count with no source is left off). Only
  the chosen tab's view is drawn, so Today's lanes open scrolled to now and Now asks once
  whether the device may stop, as the panels did. The page keeps the chosen tab across a
  trip to the Board; a new load opens on Now.
- **Agent work map (Phase 3; the Today tab, under the lanes, since the home merge):** the roster's first agent (the lead) at the centre and the
  others evenly round it, clockwise from the top. A node's area follows the agent's tokens
  over 7 days, with a floor so an idle agent still shows; its badge is its runs today,
  and the lead's counts every run today. An agent with a request in the last hour gets a
  pulse, and dots run along its line (none with Reduce Motion on).
- **Today, agent by agent (Phase 3; the Today tab since the home merge):** a lane for the lead's helpers, one for each other
  agent, and one for Scheduled, on today's midnight-to-midnight axis with a line at now.
  Each run is a dot at its start, sized by its tokens against the day's largest run, and
  its tooltip holds its time, task and tokens. An agent with no run today says so, with its
  next scheduled job when it has one. Scheduled marks each calendar job's due times so far
  today: filled once its log has been written since (it ran), hollow until then, and as
  plain marks when job-status hasn't answered. On a phone the lanes
  scroll sideways inside the panel, with the names pinned, and open with now in view.
- **Live agents (war room slice 1, board 83daafe7; the Now tab since the home merge; what
  comes after them is "Up next", below):** the
  agent runs going right now, in the tab the Agents card opens on. Each row: the agent (a
  roster agent's name and picture, or a subagent's type such as general-purpose), a
  "Build" or "Review" mark beside the name when the row's `kind` says so (NEXT §129; the
  tab's line then reads "3 running: 2 builds, 1 review"), the
  brief's one-line description (never the prompt), how long it has run, its model family,
  its new tokens so far, and the session that started it (its `claude -n` name, "unnamed
  session", or "direct run" for `claude -p --agent`). A run silent for 2 minutes or more
  is marked "quiet N min" (a long tool call, a prompt waiting on Jeff, or a run stopped
  from outside), or "waiting on a command N min" ("waiting on 2 commands") when its row's
  `background` says it ended its turn to wait on background commands of its own (board
  0929e4a8); both count from its last line. A run stopped on an approval card reads
  "waiting on your OK N min" instead, counted from the card, from the first pass that
  matched the card to it (board c096fc21, NEXT §70; "Approval cards left waiting", below).
  When no run is live, the tab names the oldest card in place of "No agents running."
  ("Ultron is waiting on your OK (Bash) 2 h 05 min. Answer it in Needs you."); with
  runs live, the cards no row shows (the lead's own, a run that has left the list) are
  named in the same words under the list. The server builds it as `liveAgents` in the sessions panel
  (`server/lib/live-agents.mjs`, each minute, from the transcripts it already reads; no
  `claude` is started): a subagent with a meta file, or a `--agent` run on the roster,
  is live until its latest assistant line ends it (a final answer, or a `SubagentHandback`
  call; `endsRun` in `lib/parse-transcript.mjs`) and while it wrote a line within 15
  minutes. It is also live while it waits on a background child of its own (board
  6282899a): a Bash command it ran in the background, or one Claude Code moved there
  after the 180 s a subagent's call may take, or a Monitor, started (`toolUseResult`'s
  `backgroundTaskId`, or `taskId` with `timeoutMs`) with no `<task-notification>` for it
  yet (in a user line, or an `attachment` line's `prompt` when it came mid-turn) and no
  TaskStop of it. A run that ends its turn to wait (an `end_turn` with a child still going)
  stays listed, with `background` (how many) on its row, however long it is quiet. A run
  still in its turn with a child going is live too, but its row has no `background`: its
  silence may be a call of its own or a prompt, so it stays "quiet". A
  child stops counting at its notice, a stop, the run's handback or interruption mark, a
  monitor's own timeout, 2 hours after it started (`BACKGROUND_MAX_MS`: a session killed
  without its exit line leaves no other trace), or once the run's session has exited
  (`closed`: Claude Code writes a `cost-state` line as an exiting session's last line).
  It sends no path, session id or prompt text; `id` is a hash of the transcript's
  path (`server/lib/path-id.mjs`). The rest of the `sessions` panel sends none either
  since 2026-12-05 (board 5057beb8, Ultron's 11-13 L5): a recent session's `id`, and each
  entry of `unreadablePaths` and `unavailableRoots`, is a hash too, so the page and
  the mod still have a stable key and a count (they read only the lists' lengths), and
  the paths themselves go to the service log, one `sessions: N transcript roots or paths
  could not be read …` line each time the set changes. Beside them, `unreadableRecent`
  is a plain count: how many of those paths could hide a run live now (the idle
  wake-up's rule, "The idle wake-up" below; Ultron's 12-07 L1). Those two lists are hashed with
  16 random bytes this process made at its start and keeps nowhere (board d057ed73,
  2026-12-06): what they hash is a folder under a home, a short list of likely
  spellings, and with the plain hash anyone on the tailnet could check a guess. A row's
  id and a recent session's id are never salted: they hash a path with a random session
  id in it, and the lead recomputes the row's to find a run. Four more of his lows on the
  panel landed with it: a brief's line is cleaned with the one-line set of
  `lib/hidden-chars.mjs` (a line break becomes a space, every other hidden character
  goes); a line dated more than 5 minutes ahead (`FUTURE_MAX_MS`) is no time at all, so
  a forged date can't keep a run "live" (the same rule holds, since board d057ed73,
  2026-12-06, for the three other readers of those times in the pass: a thread's newest
  request, which closes cards and ends permission waits, a subagent's stop, and which of
  a thread's two files wrote last; and since 2026-12-15, Ultron's 12-06 low 5, for the
  usage panels' totals and recent sessions, `lib/aggregate.mjs`, and a transcript's
  `lastTs`, which dates the projects panel's "edited", never past now); past the 20-row cap the lead's session's runs
  and the roster's come before another session's helpers; and the panel lists every
  session's live subagents, wider than Latest runs, on purpose.
  Top-level sessions (the lead's own, `/usage` polls, other terminals) are not
  listed; `unplaced` counts the live subagent runs in no named session, over all live
  runs, plus any live subagent run with no meta file (not listed, in whatever session),
  and Restart Jarvis's run warning reads it. A stopped run may write an interruption mark
  (`[Request interrupted by user`); the panel still keeps it until its 15 minutes lapse
  (whether every mark ends a subagent is unchecked, and the warning's safe side is one run
  too many), and only the waits read it ("A session waiting on
  you"). A run that ends shows for up to about 90 s more (the minute's collector pass
  plus the page's 30 s poll).
  **Stop (slice 2, option B with Face ID; live since 2026-11-14, with channel 0.4.7 or later):** a row the server
  marks `stoppable` (a background subagent of a roster agent, in the session named as
  the lead's) shows **Stop** on an approver device. Stop opens a confirm sheet, then the
  browser's Face ID sheet; the server checks the passkey's answer and puts a typed stop
  line (row id, roster key, start time; no text) on the channel stream, and Jarvis, on
  channel 0.4.7 or later, matches the row against its own session's runs
  (`jarvis-local/plugins/jarvis-channel/stop-match.mjs` in Jarvis's repo), calls
  `TaskStop`, and answers in the chat. One stop per row a minute; a stop is never an OK
  for anything else, and a Shortcut key can't send one. Face ID is set up once per
  device from the same sheet. The first device's is confirmed at the mini with `bin/chat-pair passkey
  <CODE>` (at a terminal only: it shows the device and asks for its name typed back); every later one
  is confirmed with Face ID on a device that already has it ("What the admin socket does alone"); passkeys live in `server/data/chat/passkeys.json` (0600) and go with a
  device's revoke or its approver mark. Routes, checks and what is unverified:
  `docs/design/2026-11-13-war-room-stop.md` ("Built").
- **Latest runs (Phase 3; the Recent tab since the home merge):** the 10 most recent runs, each with its time (and weekday
  when it wasn't today), the agent, its task and its tokens.
- **Tokens (Orbit Phase 6, board 1e46584d; built 2026-11-25, off by default):** each
  agent's tokens from Claude Code's OpenTelemetry metrics over 24 hours and 7 days, checked
  against the transcripts' count; see "Usage by agent from OpenTelemetry".
- **Next 24 hours (under Today's routines since the home merge):** the next run of each calendar job within the next 24 hours, and any
  limit reset, on a timeline. A job that runs every few minutes (launchd's
  `StartInterval`) has no fixed next run, so it never appears. Names come from config's
  `jobs` block. An item that waits on you shows as "You: <title>" (a filled dot, in the
  accent) when its `due` date at its ask's `time` falls within the 24 hours, in the
  viewer's local time. Each label is a time and at most two lines of name. Labels that
  would overlap stack in lanes above and below the line (lane 0 nearest it; sides
  alternate when there is room), checked at the strip's narrowest, 700 px, so none
  overlap at any width; the strip grows taller by a lane for each one past the first.
- **Burn (behind Usage's fold since the home merge):** the tokens of the last 60 minutes, and the last 24 clock hours as bars stacked
  by model family (Opus, Fable, Sonnet, Haiku and Other), with each family's share.
- **This week, hour by hour (behind Usage's fold since the home merge):** today and the six days before it, by local clock hour.
  The shades step at the same fractions of the week's busiest hour that the design's fixed
  steps were of its own (25, 75 and 150 against a peak of 332), and that hour is ringed.
- **The Board tab:** the open count, a priority bar and owner chips (tap one to see only
  that agent's items) in the header; then New item, a priority filter and a Priority or
  Due sort; then Doing (what moved, asks him or has a date near, the rest
  under one line: [a shorter Doing](a-shorter-doing.md)), Ideas (the top 8, then "Show all") and Done (the 8 finished most
  recently, then "N older done items are not shown"). A card shows its owner's avatar,
  its title, its priority and its due chip, which keeps the rules above. Opened, it has
  priority chips (P0 to P3, and None), the due date with Clear, Edit text (Title, Detail
  and Area; it saves only what he changed, [what moved on the Board](what-moved-on-the-board.md)) and the move buttons. There is no delete: a dead item moves to Done.

Every token figure is new tokens, each request counted once, as everywhere else here. A
panel whose source is missing says so. Against a server from before Phase 1, Burn and the
heat map say that it doesn't send hourly figures yet; against one from before Phase 3,
the Agents card's Today and Recent tabs say the same of agent runs; with no roster in config they say
that no run has anyone to belong to; against a server from before Phase 2 there is
no health strip; and against one from before Phase 4, To push reads "—" and, when picked,
says the server doesn't check the repos yet. A count that isn't known is never a zero.

Where the new figures come from:

- `sessions.hourly` (`server/lib/hourly.mjs`) is built each minute from the per-request
  records the sessions collector already parses: `last24h` (24 hours by family),
  `lastHour`, and `week` (`days`, each with 24 hourly totals, and `peak`).
- `usage.limits[].lastWindowPct` (`server/lib/usage-panel.mjs`) is the newest reading of
  an earlier window in the 30-day history. It counts only when that reading was taken
  within 15 minutes of the window's reset (otherwise the window may have grown past it)
  and, for a weekly limit, only when no week went unread in between. It is left out when
  it isn't known.
- A card's owner is the item's `owner`, or else the agent whose area its tag is (config's
  `roster.tagOwners`). With neither, the card shows the tag's initial.
- `sessions.agentWork` (`server/lib/agent-work.mjs`) is built each minute from the same
  parse. It holds `lead` (the roster's first key), `agents` (each roster agent's
  `tokens7d` and `lastActivity`) and `runs` (the last 7 days, newest first: `agent`,
  `helper`, `direct`, `task`, `tokens`, `start` and `last`). Who ran comes only from what
  Claude Code writes:
  - a subagent (`<session>/subagents/agent-*.jsonl`) is the run of the agent its
    `.meta.json` names (`agentType`), when that agent is on the roster, and its task is
    the brief's one-line `description`. The collector reads only those two fields, and
    only when it reads the transcript;
  - any other subagent (general-purpose, Explore, a fork) under the lead's own session is
    one of the lead's helpers. That session is the top-level one whose `agent-name` line
    (it was started as `claude -n <name>`) is the lead's name or key, in any case;
  - a run started as `claude -p --agent <slug>` (its `agent-setting` line) is that
    agent's run. It takes the name of the agent's own job (config's `jobs`, matched by
    `owner`) that fell due within the 15 minutes before it started; with none it is a
    "Direct run";
  - the lead's own session counts towards the lead's tokens but is not a run, and
    anything else (an agent not on the roster, an unnamed session, a subagent with no
    meta file) stays off these panels. The totals elsewhere still count it.

  A run's time is its first request and its tokens the sum of its requests. A task line
  loses any control or text-direction character and is cut to 120 characters. A meta
  file that can't be read is listed with the unreadable paths, and the panels then say
  their figures are low.
- `crons[].dueAt` (`server/lib/parse-launchd.mjs`) lists the times each calendar job was
  due over the last 7 days, from its `StartCalendarInterval`. They are the times launchd
  was due to start it, not proof that it ran: a Mac asleep at that minute starts the job
  when it wakes.
- `health` (`server/collectors/health.mjs`, `server/lib/health.mjs`) is built every
  minute, field by field, so no launchd label, path, command line or process id reaches
  the page. `jobs` holds `status` (ok, unset or error), `error`, and `list`: each job's
  `name`, `schedule`, `state` (ok, new or failed) and `reason`. `services` holds each
  service's `key`, `kind`, `name`, `about`, `state` and `downSince`, and by kind: the
  lead's `startedAt`, `count` and `launcher` (its state and last exit, a detail, not a
  verdict); this server's `startedAt`, `runs` and `lastStop`; a KeepAlive job's
  `launchd` state and `reason`; the NAS's `label`, `line`, `checkedAt` and `why`. The
  sources:
  - Jobs: `<CLT>/python3 -I <health.jobStatus> --json --only jobs` (`<CLT>` is
    `/Library/Developer/CommandLineTools/usr/bin`; see "No xcrun shim"), with the short
    environment described under "The program check", a narrow mode of the lead's own
    job-status check that runs only `launchctl print` per job and reads the plists. Its verdict per job is its `ok`, with log age judged against the schedule; the
    list is every job it reports except the labels a service chip speaks for.
  - The lead: `ps -axww -o pid=,uid=,stat=,etime=,command=`, for a `claude` process started
    with `-n <session>` (or `--name`) that is the service's own user's and is alive: one
    that is stopped (`T`) or a zombie (`Z`) doesn't count. Only the count and the oldest
    one's start are kept.
  - This server: its own start, and `launchctl print gui/<uid>/<label>` once, at the
    first pass that gets an answer, for `runs` and how the run before it ended (a signal
    or an exit code). Neither can change while this run lives. Nothing else in that
    output, which includes the job's environment, is kept.
  - A KeepAlive job: job-status's `state` for its label.
  - The NAS: one token from the watch's state file, opened without following a symlink
    or waiting on a FIFO, at most 64 bytes. It counts only while job-status says the
    watch's own job is OK (its log at most 15 minutes old and its last exit 0) or, when
    job-status doesn't answer, while the watch's log is at most 15 minutes old. The
    file is written only on a change, so its time is when a fault began, and its age means
    nothing else. Beside it `<state file>.faults` (512 bytes at most, written at every run) has the
    faults that word can't say; see "The Pi's fault makes one too" under
    [events](events-a-failed-job-wakes-the-lead.md).
- `toPush` (`server/collectors/to-push.mjs`, `server/lib/to-push.mjs`) is built every 5
  minutes: `configured`, and for each repo in config, in order, its `name` (the folder's
  name), `owner`, `state` (ok or error) and `checkedAt`; when read, `branch` (null when it
  can't be shown), `detached`, `upstream` (whether the branch has one), `staged`, `ahead`,
  `behind` (null with no upstream) and `partial` (git-read cut its output, so the counts
  are a lower bound); when not, `why`, in fixed words. Nothing else of what git prints is
  kept: no path, commit id or file name, and nothing it printed on stderr, which goes to
  the service log once, when a failure starts or changes. The source is
  `<CLT>/python3 -I <toPush.gitRead> <repo> status --porcelain=v2 --branch
  --untracked-files=no`, one repo after another, each run with 10 s for the whole run
  (then SIGKILL to its process group, git included), at most 1 MiB of output, and only
  `HOME`, `PATH`, `TMPDIR`, `USER`, `LOGNAME`, `LANG` and `LC_*` from the service's
  environment, plus `xcrun_nocache=1`. git-read is the lead's
  hardened read-only runner: it reads only repos under its own root, and runs
  `<CLT>/git` (never xcrun's shim) with no hooks, pager, fsmonitor, optional locks, or global or system
  config, and redacts secret-shaped text. A staged change is an entry whose index column
  isn't `.`; a merge conflict and an untracked file aren't.
- `crons[]` takes job-status's verdict for each job it knows (`ok`, `state` and `last`),
  from an answer at most 3 minutes old, plus `lastRunAt`, when the job's log was last
  written, `lastExit`, the last exit code as launchd has it (null after a reload or a signal),
  and the number of its last run that ended, by launchd's count: `failedRun` on a failed job (-1 when
  it isn't loaded), `endedRun` on one that is OK. So the morning brief, this page, the mod and the alerts
  agree on every job. Without an answer, or for a job job-status doesn't cover, the
  verdict is launchd's own, as before.

Saving keeps this page's protections (`web/src/orbit/useBoard.js`): `If-Match` on every
PUT, one save at a time, a 409 or 428 re-reads the board, and the board is re-read when
the tab comes back into view and every minute. After a save the page takes the server's
list, which may carry a new `doneAt`.

**Fonts:** Geist and Geist Mono, the variable `.woff2` files from Vercel's `geist` package
on npm, version 1.7.2 (`dist/fonts/geist-sans/Geist-Variable.woff2` and
`dist/fonts/geist-mono/GeistMono-Variable.woff2`, from a tarball checked against the
registry's sha512), under the SIL Open Font License 1.1, which is in
`web/src/fonts/Geist-OFL.txt`. This server serves them; nothing is fetched from a font
service.

