# Next

What's unfinished on this dashboard, written so a fresh session can pick it up cold.
The README covers setup and architecture; this file is only the open items.

## 1. Remote access — done via Tailscale Serve

Remote access is set up. `tailscale serve --bg --http=80 8322` is running on the
host, and the dashboard is reachable at `http://<mini-hostname>.<tailnet>.ts.net/`
from any device on the tailnet, from anywhere — see the README's **"Remote
access"** section for the command, exactly what it does and does not expose, and how
to turn it off.

**No code change was needed or made.** The service still binds `127.0.0.1` only (see
`server.mjs`); it is not reachable from the LAN, only from the tailnet, verified live.

**Remaining nicety, not a blocker: turn on HTTPS.** The tailnet doesn't have HTTPS
certificates enabled yet, so `tailscale serve` is running in `--http=80` mode — real
WireGuard encryption between devices, but plain HTTP inside that tunnel, not `https://`.
The upgrade is two steps, both documented in the README: enable HTTPS Certificates for
the tailnet in the Tailscale admin console's DNS settings, then re-run
`tailscale serve --bg 8322` (no `--http=80`) to pick up a real cert. Worth doing
because it also restores a secure context in the browser, which matters for the
`crypto.randomUUID()` fallback documented in `web/src/components/Lanes.jsx` — that
fallback is currently exercised on every tailnet visit, not just a hypothetical one.

**Cloudflare Tunnel + Access remains documented as the alternative route**, for a
device that can't run Tailscale, but it has not been applied and there is no plan to
apply it unless that need comes up — see the README's **"Alternative: Cloudflare
Tunnel + Access"** subsection for the exact ingress-rule stanza and Access policy
steps. It was deliberately never applied: this machine already runs a `cloudflared`
tunnel serving an unrelated production service (a LinkedIn review tool), and editing
that tunnel's live config to add a route was judged not worth the risk of breaking it
unattended. Any future session that adds the route should apply it by hand, reading
the current tunnel config first, not via a script.

**If it is ever applied, the Access policy must go on before or with the route, never
after.** The hostname becomes publicly reachable the instant the ingress rule exists —
Cloudflare doesn't gate on the Access policy being present, it gates on you having
added one. This dashboard renders account usage, project names, and spend figures, so
a route that outlives an unprotected minute is a real exposure, not a theoretical one.

## 2. Open bugs

The four review findings that used to be parked here were all fixed in `ee1e1df`
(2026-09-11). These are the ones still open:

- **Done 2026-10-20 (`83a2e0e`, live since the 21:47 restart that day): a transcript can
  no longer outgrow what the sessions collector can read.** Each file is streamed a line at
  a time and read again only when its size, mtime or inode changes (Orbit plan Phase 0,
  README, "Transcripts are read as a stream"). Measured before it shipped, on the real
  transcripts with one `now`: the same totals as HEAD (56.538M new tokens, 175 files), a
  first pass in 2.1 s peaking at 276 MB (HEAD: 3.4 s and 1.55 GB), later passes about
  0.1 s. The `/usage` poll passes `--no-session-persistence`. Jarvis's checks after the
  restart all passed: sessions, usage and credits `ok` with no unreadable paths, the
  week's totals in line, and no new poll transcripts 11 minutes later while the credits
  kept refreshing.

- **Fixed in the Orbit Phase 2 change (`7f1b070`, live 2026-10-21): a monthly or
  quarterly job's schedule read "Every day".** `calendarPhrase()` ignored `Day` and `Month`. It now says
  them, and entries that differ only in their month or only in their weekday share one
  phrase: "1st of Jan, Apr, Jul and Oct, 06:30", "Mondays to Fridays, 07:30".

- **Staged 2026-10-30, waits on Jeff's C&P and a restart: the server starts `claude`
  about 12 times an hour instead of about 133.** Jeff's "go" of 10-30. Open Claude Code
  bugs (#102265, #88583) show a short-lived `claude` that exits mid-renewal can blank the
  shared sign-in; a likely, unverified trigger of the 10-21 lapse. The 30 s
  `claude agents --json` poll is gone (the mod's Projects tab lists projects with no
  running state, and says "N total"; so did the first dashboard, removed 2026-11-18,
  §14), and `claude auth status` runs
  daily. `/usage` stays every 5 minutes: an hourly schedule was built and Jeff rejected
  it the same day ("the usage bars can't be updating that infrequently with a 5 hr
  window"); its code is not in the change. README, "How often the server starts
  `claude`". This closes the P3 "agents poll reads the Keychain every 30 s" (found
  2026-10-21 by sampling the live service's children starting `security`). Checks after
  the restart: `/api/dashboard` has no `agents` key; `usage`, `plan` and
  `accountCredits` read ok; ten minutes of sampling the service's children shows two
  `claude -p /usage` and no `claude agents`. It needed `npm run build` in `web/` for the
  first dashboard's page (built 10-30; that page is gone since 11-18, §14).

- **Done 2026-10-20 (`f16b659`, live since the 11:21 restart that day): token usage counts
  each API request once, not once per transcript line.** The week's new tokens read 3x
  lower. README, "The token figures count each API request once".

- **P2: the server lost its HTTP listener while staying alive.** From Sep 28 to Oct 2
  the process kept running, collectors still ticking, but held no listening socket,
  so every request hung. The root cause is unknown. Since `e725dbb` the server checks
  its own `/api/health` every minute and exits after three failures in a row, so
  launchd restarts it (see the README), but that watchdog has never been seen firing
  for real. Next step: look for `watchdog:` lines in `~/Library/Logs/control-room.log`;
  the first one is the moment to dig into the cause. Since 2026-10-19 (once the service
  restarts on that code) every log line starts with its UTC time, so a `watchdog:` line
  can be lined up against the `control room on` restart after it, the Mac's sleep and
  wake (`pmset -g log`) and the system log for the same minutes.

- **P3: `cachedUsageUtilization` vanished from `~/.claude.json` for ten minutes.** On
  2026-10-08, after Claude Code auto-updated itself to 2.1.295, the cached usage
  response the credits panel reads was missing from 19:35 to 19:45 local, then came
  back. The panel stayed honest, showing the last good figures marked stale. Cause
  unknown; watch for a repeat, especially the morning after a CLI update.


## 3. Known-unknowable data (don't go looking for these)

- **Chat (claude.ai) usage** has no local source at all and never will — those
  conversations are server-side, and the client never writes per-conversation token
  usage to disk anywhere. The UI labels it "not measurable locally" rather than
  showing zero.
- **Open-task counts per project** are `null` end-to-end. No source on this machine
  (agents JSON, session logs, anything else) reliably supplies one.
- **Plan tier** comes from `claude auth status --json`'s `subscriptionType`, on a
  daily timer (hourly until 2026-10-30). It's real but coarse, and has been observed to lag an actual plan
  change by a couple of days.
- **Renewal date and seat count** are hand-entered in `server/config.json`
  (`plan.renews`, `plan.cycle`, `plan.seats`) — nothing on this machine exposes
  either one. `plan.renews` is an anchor date that the server rolls forward to the
  next actual occurrence (`server/lib/renewal.mjs`); it still has to be re-anchored
  by hand if the billing date ever changes for a reason other than normal renewal.

## 4. Fragility warning

Every data source this dashboard reads is an undocumented file layout or CLI output
format that can change in any Claude Code release, with no compatibility guarantee.
Before trusting a panel that starts looking wrong, re-verify against the live machine
using the procedure in **§2 ("Research findings") of
`docs/superpowers/specs/2026-08-05-claude-control-room-design.md`** — it documents
exactly how each source was confirmed the first time and is the template for
re-confirming it.

The four surfaces this depends on, any of which can shift silently:

1. `claude -p "/usage"` text output (parsed by label, not position, but a reworded
   or restructured panel can still break the parser)
2. `claude auth status --json`'s `subscriptionType` (`claude agents --json` was
   the second surface until 2026-10-30, when its poll was dropped)
3. the two transcript roots (Claude Code's `~/.claude/projects/**/*.jsonl` and the
   Cowork local-agent-mode session directory)
4. `launchctl list` output plus the `~/Library/LaunchAgents/*.plist` files it reads
   alongside

## 5. Source-health: diagnose *why* a panel is unavailable, not just that it is

Raised during the Phase 2 design (pace, history, usage-drivers) but not built —
it wasn't in the approved spec for that work, so it's recorded here instead.

Right now `unavailable` means one thing to the UI regardless of cause. From the
outside, a `/usage` output format that Anthropic reworded and a `claude` binary
that crashed or isn't on the service's `PATH` look identical: same status,
same blank panel, same shrug. The dashboard has no way to tell you which one
it is, so every investigation starts from zero.

The fix is cheap relative to the payoff: have the parsers report what they
matched, not just whether they succeeded outright. `parse-usage.mjs` already
knows, line by line, whether a limit line matched `LIMIT_RE`, whether the
factors block's window-counts header matched, and how many behaviour/top
lines parsed under it — that information exists during parsing and is
discarded the moment the function returns. Surfacing it (something like
"matched 2 of 3 expected limit lines" or "factors header matched, 0 of 4
behaviour lines recognized") turns a silent unavailable into an actual
diagnosis: a partial match points straight at a reworded format, a total
match failure points at the CLI itself (not on `PATH`, timed out, auth
expired, etc.).

This is the highest-value follow-up on the table because it's aimed at the
project's central fact, not an edge case: every source this dashboard reads —
`/usage` text, `claude auth status --json`, the
transcript file layout, `launchctl`'s output — is undocumented and
unversioned (see "Fragility warning" above), and any of it can change in any
Claude Code release without notice. The question isn't whether a parser will
eventually drift out from under this dashboard, it's how long that will take
to notice and diagnose once it does. Right now the answer is "however long it
takes to manually re-run the source-of-truth verification in the design
spec." A parser that reports its own match rate shrinks that to reading one
line of status.

**A `/control-room doctor` command would put this in front of a person.** The idea comes
from SessionDeck (§6): one line per source with its last success, its last error, and a
"format drift suspected" flag when a file that exists stops parsing, as opposed to one
that is simply missing. Telling those apart needs the match rates above. The 2026-10-08
credits flake (§2) took several manual checks to diagnose; this would have made it one.
It should also count usage lines that lack a `requestId` or message id: those count one
line at a time, so a release that stopped writing either would bring back the 3x of
2026-10-20 (§2) with no error anywhere.

## 6. On hold: ideas from SessionDeck

Raised 2026-10-15: SessionDeck (`len5ky/sessiondeck`), an editor extension that tracks
live agent sessions. **Take the ideas only, never its code.** It is source-available, not
open source, and its license bars distributing modified copies; this repo is public, so
anything built from these has to be our own code. Waiting on a go-ahead; nothing is built.

- **A "needs you" session state.** Claude Code's Notification, Stop and UserPromptSubmit
  hooks post straight to this server, so the Projects column and the mod pane can show
  working, needs you, finished-unread and idle (`claude agents --json` only ever reports
  busy or idle), and ntfy can push "a session needs you". It needs a hook entry in
  `~/.claude/settings.json`, which only Jeff can add.
- **A "quiet" flag.** A working session that has been silent far longer than its current
  tool normally takes keeps its status but gains "quiet 12m" (SessionDeck allows 5
  minutes for a file read and 15 for a shell command). It flags a possible hang without
  inventing a state, and comes almost free once the first idea exists.

The third idea, a `/control-room doctor` command, is folded into §5.

## 7. Working on it

```bash
cd server && npm test                       # unit tests, no network, no shelling out
cd web && npm run build                     # produces web/dist, which the server serves
launchctl kickstart -k gui/$(id -u)/<your-service-label>   # restart the running service (Vision's and Jeff's job, not the agent's)
```

Config (`server/config.json`, gitignored) and the to-do board (`server/todos.json`,
gitignored) both live under `server/` and are edited directly on the machine running
the service — see the README's Configuration section for the field-by-field
reference. There is no separate staging step: edit the file, restart the service,
done.

## 8. Ranked improvements for the Jarvis era (2026-10-19)

Jeff asked "How can we improve the control panel?" on the day Jarvis went live. Jarvis now
writes the board several times a day, the agents run as subagents of one Jarvis session,
and Jeff reads mostly from an iPad or iPhone. Ranked. Items 1, 2 and 7 and the cron sort
bug were built the same day, committed and pushed, and live after the restart (the live
`GET /api/todos` sends an `ETag`, checked 2026-10-19 evening):

1. **Done (2026-10-19): a stale tab can no longer revert Jarvis's board edits.** The board
   has a revision (a hash of `todos.json`), sent as an `ETag`; a PUT with an old
   `If-Match` gets 409 and writes nothing, and the page re-reads the board on a 409, when
   the tab comes back into view, and every minute while visible. A PUT with no `If-Match`
   still writes (curl, Jarvis, the mod); one from a browser gets 428, which stops tabs
   loaded before the change. README, "Two writers, one board". Tests:
   `server/test/board-revision.test.mjs`. The mod sends `If-Match` too since
   `jos/mod-ifmatch` (§33, staged 2026-11-21).
2. **Done (2026-10-19): the board is second below 1024px**, after Usage and ahead of
   Projects. A board-first version went live that afternoon; Jeff saw it on his iPhone and
   wanted "usage first ... the to dos as 2 instead of 3", so Projects now carries the CSS
   `order` and drops to the end (the keyboard still walks 01, 02, 03). Checked at 390, 820
   and 1440 px against a test server and on the live page at 390. The Usage column is about
   1,800 px tall on a phone, so the board starts about two screens down. The Orbit redesign
   (§9) replaces this layout, with the board in a tab of its own. The labels still read 01,
   03, 02.
3. **An Agents panel** (M). **Built as Phase 3 of the Orbit plan (live 2026-10-21,
   §9):** the agent work map, Today agent by agent and Latest runs put runs to agents by a
   subagent's `agentType`, a `--agent` run's `agent-setting` line and the lead session's
   `agent-name`, never by working directory. Usage by agent through OpenTelemetry
   (approved 2026-10-20) is Phase 6, a cross-check: built and staged 2026-11-25 (§51),
   off until Ultron's vet, the config key and Vision's env.
4. **Watch the always-on services** (S–M, not built). `collectors/crons.mjs` keeps only
   plists with a schedule, so the always-on ones never appear. Checked 10-19:
   `control-room`, `cloudflared.mini` and `linkedin-review` are `KeepAlive` and show a PID
   in `launchctl list`, so "PID and last exit" works for them. **`com.jeff.jarvis` is not:**
   it is `KeepAlive false`, runs `jarvis/bin/jarvis-start` once at load and exits, so it
   shows no PID while Jarvis is perfectly alive. **Built as Phase 2 of the Orbit plan (§9),
   the health strip.**
5. **Board fields for a co-owned board** (M). `owner` and `doneAt` went in with Orbit
   Phase 1 (§9). **`createdAt` and the done-lane archive are built and staged 2026-11-25 on
   `jos/board-archive` (board 17924110), the archive off by default: §52.** There is no
   Control Room tag: this dashboard's items sit under Bug, Feature and Infra, so the board
   can't group them.
6. **Source health / `/control-room doctor`** (M, §5 above). Also serve it as a small JSON
   status Jarvis can read for the morning brief, so "is the dashboard right?" is one GET.
7. **Done (2026-10-19): the service log is timestamped.** Every `console` line and the
   Discord poster's output start with the UTC time (`server/lib/log-stamp.mjs`). This
   unblocks the listener-loss item in §2 the next time it happens.

8. **Done (2026-10-19), live: optional due dates.** Jeff said "Yes" to Jarvis's proposal.
   Committed as `65312ba`; the service restarted and `web/dist` was rebuilt at 20:20 that
   evening, and 13 board items carried a date on 10-20. Each item may carry `due`
   (`YYYY-MM-DD`, a plain local date); the server stores it as sent and refuses a malformed
   one with 400 (unknown lanes and bad priorities are 400 too, not 500). The page shows a
   chip (red when overdue and not done, quiet amber within 2 days), edits it with a native
   date input plus Clear, offers a date beside the Idea and Doing add boxes, and has a
   per-viewer "Sort by: Due" switch. README, "The board's items". Tests:
   `server/test/due-date.test.mjs`; the page was checked in headless Chromium at 390 and
   1440 px against a scratch server, and Jeff checked the date input in Safari on his
   iPhone on 2026-10-20 ("Seems to be working"). Left open: the Claude Code mod neither
   shows nor edits `due` (it keeps it, since it spreads items when it changes them).

Also done the same day: the web page's cron sort (failed, then unknown, then the rest by
next run, the mod's order, in `sortCrons()` in `web/src/lib/format.js`); before, an
ingested cron with no `ok` ranked before or after a failure depending on the browser.

## 9. The Orbit redesign (approved 2026-10-20)

Jeff approved round 4 of the Orbit design on 2026-10-20 ("Add the health strip and
start"). The phased build plan is `docs/superpowers/plans/2026-10-20-orbit-redesign.md`:

- Phase 0: transcript reading that can't overflow (§2).
- Phase 1: the new page beside today's, Board tab included.
- Phase 2: the health strip.
- Phase 3: the agent views.
- Phase 4: Waiting on you.
- Phase 5: the flip (live 2026-11-10, below), then the first dashboard's deletion
  (built 2026-11-18, §14). The Orbit page is the only page.
- Phase 6: the OpenTelemetry cross-check (built and staged 2026-11-25, off by default, §51).

Jeff approved the plan on 2026-10-20 (committed as `5c577e3`), and that evening answered
its seven decisions: "Go with her picks", which is (a) on all seven. The plan supersedes
the build notes in §8.3 to §8.5 wherever the two differ.

- **Phase 0 is live** (`83a2e0e`, restarted 2026-10-20 21:47 ET, §2).
- **Jeff's Safari checks passed on the iPhone and iPad on 2026-10-21** ("Orbit looks good
  on both iPhone & ipad"), covering Phases 1 to 4. Playwright has no WebKit here, so his
  devices are the Safari check.
- **Phase 1 is live** (`3b78c2a`, restarted 2026-10-21 10:07 ET, then the live build;
  every post-restart check passed). Jarvis added the `roster` and `jobs` blocks to
  `config.json` and wrote `title` on every open item.
- **Phase 3 is live** (`8a41768`, restarted 2026-10-21 11:31 ET, then the live build;
  every post-restart check passed, and the first board save after it returned 200). The
  agent work map, Today agent by agent and Latest runs (README, "The Orbit page"), with
  Ultron's board findings: the 1 MiB board cap and its 75% alert, type checks, no control
  or text-direction characters in `title` and `ask`, and a fixed line for an unreadable
  `config.json`. CSP and nosniff on the static pages are in the hardening fix below.
- **What the map leaves out, by the plan's rules:** the 65 helpers of the session that
  built Jarvis (2026-10-17 to 10-19), which wasn't started as `claude -n Jarvis` and so
  isn't the lead's session; the morning brief and the weekly digest, which run with no
  `--agent` and no name; and whatever Jeff runs himself. The totals elsewhere count all
  of it. A hook that would put the brief and digest on Jarvis's lane, not built: the
  routine passes `-n <name>`, and its job in config names it (`"session": "<name>"`), so
  a top-level session whose `agent-name` matches is that job's run. Unverified: whether
  `claude -p -n` writes the `agent-name` line.
- **Phase 2 is live** (`7f1b070`, restarted 2026-10-21 14:53 ET, then the live build;
  every post-restart check passed: health ok, 15 jobs, the five service chips up or
  running, no label or path in `health`, and every cron with `lastRunAt` from the crons
  collector's second pass). The health strip (README, "The Orbit page", "The health
  strip" and "Security"):
  - Jobs: Jarvis's `job-status --json --only jobs` (jarvis `d88dc9b`), every minute, 20 s
    for the whole call. The crons panel takes its verdicts and `lastRunAt` too, so a
    Scheduled mark goes hollow for a due time with no run logged since.
  - Jarvis: **the process list, not `claude agents --json`** (decision 4 kept in spirit:
    listed means up, no heartbeat file). That poll's runs start `security` (§2), and
    nothing showed cleanly that they make no network call, which Jarvis asked for before
    a minute-by-minute read leaned on it.
  - Control Room: its start, plus one `launchctl print`. Tunnel and Review page: launchd's
    state, labelled "running". The Pi: the watch's state file under Vision's contract
    (the NAS watcher's README), unknown unless the watch's own job is OK.
  - Pushes: "1 job failed" and "1 service is down" (after 5 minutes down), counted,
    never named, never for the Pi or this server.
  - Self-restart reads "not run yet" until its first run, Sun 10-25.
- **Phase 4 is live** (`26edb73`, restarted 2026-10-21 17:56 ET, then the live build;
  every post-restart check passed: To push read 10 repos, all ok and none to push, with no
  path, `.git` or git-read output in the payload, and the panel counted 31 asks: 4 due
  soon and 27 to decide or do). Waiting on you at the top of the Overview, To push, and
  "You" events on Next 24 hours (README, "The Orbit page", "To push" and "Security"; the
  plan's Phase 4 has what differs from it):
  - Items: an open item with an `ask` waits. Due soon is a `due` within 7 days or past
    (dark for today, tomorrow and overdue); the rest are Decide or do. All cards show
    the first 9, then "Show all". A "You" event needs an ask with a `time`.
  - To push: `toPush` in config, git-read on each repo every 5 minutes with 10 s each
    and SIGKILL to the process group, `--untracked-files=no`, counts and branch names
    only. A branch with no upstream never counts; Jarvis's own repo has tracked its
    build branch's upstream since 10-21, so it counts like the others.
- **The hardening before Phase 5 is live (`bbd31de`, restarted 23:06 ET 2026-10-21),
  after Ultron's vet: no critical, high or medium finding; his three lows were folded
  into the same change.** Left: Jeff's Safari look. Ultron's leftovers
  from his 10-21 vets (README, "Security", "The program check" and "The board's items"):
  - A Content-Security-Policy, Ultron's (`default-src 'self'; object-src 'none';
    base-uri 'none'; frame-ancestors 'none'`) plus `form-action 'none'`, since
    `default-src` doesn't cover forms and the one form (the Board's New item) stops its
    own submit. nosniff on everything the static handler sends (both pages, their
    assets, the fallback and the refusals) and on every API answer. A server with no
    build now answers 404 "not built" as it was meant to, not an empty 200.
  - The lead's chip counts only the service user's own processes that are alive (`ps`
    with `uid=` and `stat=`; a stopped `T` or zombie `Z` one doesn't count).
  - job-status gets SIGKILL at its 20 s limit.
  - job-status and git-read start as `/usr/bin/python3 -I <path>` with the same short
    environment (git-read's list plus `xcrun_nocache=1`). At startup each launcher and
    the package it imports (`../jarvis`, everything in it) must pass the program check:
    this user's own, in folders owned by this user or root, none of it group- or
    world-writable. A launcher that passes runs from its real path; one that fails is
    left out with a `config:` line. The real launchers and package pass.
  - `title` and `ask` also refuse the zero-width space (U+200B), the word joiner
    (U+2060), the byte-order mark (U+FEFF) and the direction marks (U+200E, U+200F,
    U+061C). The joiners U+200C and U+200D stay allowed (Jarvis's call on Ultron's
    advice), since U+200D sits inside combined emoji. None of the 177 items on the live
    board (98 titles, 29 asks) held any of the wider set, read-only, 10-21.
  - Checks: 610 server tests and 80 web tests, in local time and Tokyo; 54 of 54
    mutations caught; the mod kit's 53 tests. Headless Chromium on two scratch servers
    with the same invented data, HEAD's code and this one: the classic page and
    `/orbit.html` (Overview, Board, an opened card on each) at 390 and 1440 px render the
    same on both, with no policy violation and no console error; the New item form
    (by its button and by Enter) and the classic page's add box still add items; and an
    injected inline `<style>`, `<script>`, `style` attribute, `eval` and a form that
    really submits are blocked on the new one only. One read-only pass on the real
    machine with the real settings in memory: both launchers and the package pass the
    check, job-status under `-I` with the short environment answers as with the whole
    one (19 jobs), To push reads all 10 repos, and the lead counts 1, as before.
  - After C&P: one restart (Jarvis's rollout), then nothing to build; the scratch build
    of the web is identical to the live one. Check the service log for `config:` lines
    after the restart. Phase 5 then waits only on Jeff's word.
- **Phase 5, the flip (Jeff's word, 2026-11-10: "Flip now").** `web/index.html` is the Orbit page and the old one is
  `web/classic.html` ("Control Room (classic)"); `/orbit.html` has no file and gets the
  Orbit page from the server's fallback (a test pins that), hash and all. No server
  change, so no restart: the web build alone put it live (2026-11-10, same bundle as the
  scratch build; the build before it is in that run's scratchpad only). Checks: 600 server tests (local
  and Tokyo) and 80 web tests; headless Chromium on a scratch server with an invented
  board, at 390 and 1440 px: `/`, `/orbit.html`, `#board`, `#board/<id>` on both, and
  `/classic.html` render with no sideways scroll, no policy violation and no console
  error; on both addresses the Board tab, Overview, a Waiting on you card, Open on the
  board and Back work; an injected inline script on `/` is blocked. After the live build,
  a read-only pass (no request but GET) of the live `/`, `/orbit.html`, `#board` on both
  and `/classic.html` at 390 and 1440: no policy violation, no console error. The one
  finding is old: the classic page scrolls sideways at 390 on the live data (440 px
  wide), with its CSS unchanged by the flip; it goes with the page. Safari is Jeff's
  look. **The second half, a week later, is built (2026-11-18, §14):** `classic.html`, its
  components and CSS and the `classic` Vite entry are deleted, and the README describes
  the Orbit page. The sideways scroll went with the page.

## 10. The Jarvis OS home screen (designed 2026-11-10; Phase 1a on main as 96cd2b6, live; chat, events, approvals and the Phase 2 Feed live since 2026-11-11)

Jeff's pick of 2026-11-10: the Control Room becomes the one home screen (what's running,
what's waiting on you, today's routines, usage, approvals), built on the Orbit page. The
design is `docs/design/2026-11-10-jarvis-os-home.md`; Jeff answered its decisions on 11-10
(the doc's §9: all yes, approvals "both" buttons and Discord DMs, the product's name "Jarvis
OS" if it comes off, and a new Phase 2 direction: messaging with Jarvis inside Jarvis OS,
replacing Discord, pending Shuri's research). Step 0 was the Phase 5 flip (§9); its second
half (the first dashboard's deletion) was built 2026-11-18 (§14).

**Home merge (board f74ca819): eleven Overview sections become five, built 2026-11-14
overnight on `jos/home-merge` (worktree `~/Projects/.worktrees/ccr-home-merge`, from main
09facae); Jeff picked Usage before Agents 11-14 ("I think usage before agents").** Jeff
11-14: "Feels like we've got some duplicate sections now." The order
(`web/src/lib/orbit/home.js`): Needs you; Usage (rings up front, Burn and the heat map
behind a fold) beside Today's schedule (Today's routines over Next 24 hours, the loops'
line at its foot); Agents (tabs Now = Live agents with Stop, Today = Today agent by agent
over the work map, Recent = Latest runs); Loops only while a loop is open. Page only, no server change; README "The
Orbit page" has the details. Where each old section went:
Usage limits → Usage; Today's routines and Next 24 hours → Today's schedule; Live agents →
Agents/Now; agent work map and Today agent by agent → Agents/Today; Latest runs →
Agents/Recent; Burn and This week → Usage's fold; Loops → its own section while open, else
the line in Today's schedule; the phone's More fold is gone. Checked: web 243/243 and
server 1195/1195 in two TZs (server under umask 022, below); 27/27 mutants on the new
tests; headless Chromium 78/78 (tabs, keys, Stop sheet from the Now tab, the Board round
trip keeps the tab, both folds and their memory, 44 px buttons, no sideways scroll at
320/390/820/1180, an older server's missing blocks); screenshots before and after in
`~/.local/state/jarvis/outbox/home-merge/`. Open:
- Jeff's look and his call on the order: the board item's order puts Agents above Usage,
  against his 10-19 rule (usage in the first two blocks on a phone). Swapping is one line
  in `homeSections` plus its test.
- A loop open now sits last, where before it moved up under Usage limits on a phone.
- On an iPad held sideways (1180) Next 24 hours sits in the narrower right column and
  scrolls sideways; its label collisions for events close together (4:30 PM You item and
  a 5:34 PM reset) are as on main.
- Dark mode for the Overview came later: §46.
- Safari and real devices unverified (Chromium headless only).
- Go-live: Jeff's OK on the layout, C&P, then a web build (page only; no restart is
  needed for this branch, but a build is a live deploy, so build after the C&P).
- Found on the way: `acks.test.mjs` "an alert with no since" was a date bomb (a fixed
  `nextRunAt` against the real clock; failing about 11-13 08:54Z to 11-14 06:53Z), fixed
  in this branch's test only. "the store reads an absent file…" fails under umask 077 (the
  agent sandbox's), passes under 022: an environment fact, not a bug.

**War room slice 2 (board 83daafe7): Stop with Face ID, option B, built and staged
2026-11-13 on `jos/war-room-2` (from main a4946a5, worktree
`~/Projects/.worktrees/ccr-war-room-2`) and, in Jarvis's repo, `jos/war-room-stop` (from
build/v1 c7de21e, worktree `~/Projects/.worktrees/jarvis-war-room-stop`; channel 0.4.7),
not committed.** Jeff picked B with Face ID over Ultron's A. Design, the answers to
Ultron's two objections, C1-C6, tests and the go-live order: the design doc's "Built"
section. Open:
- Ultron's review 11-13: ship with fixes (1 medium, 9 low), all folded in and re-staged
  (design doc, "Ultron's review fixes"); his re-read of the fixes is next.
- Go-live: C&P both, restart the Control Room, release channel 0.4.7 and restart Jarvis
  through `jarvis-start`, set up Face ID on each approver device (`bin/chat-pair passkey
  <CODE>` at the mini), then one stop on a scratch background agent running `sleep 300`.
- Unverified until that first stop: TaskStop taking the id from `agent-<id>.jsonl`, and
  whether it ends a running Bash child; Safari and real Face ID; whether Jarvis's Bash
  prompts for `node .../stop-match.mjs` (an allow rule is Jarvis's and Jeff's call).
- `acks.test.mjs` "an alert with no since" was a date bomb, fixed on `jos/home-merge` (above).

**War room slice 1 (board 83daafe7): the Live agents panel, merged 2026-11-13 (main
a4946a5), not live.** Read-only: the agent runs going now, under Usage limits on the Overview
(README, "Live agents"). Shuri's pick 3 assumed the server "already polls `claude agents
--json`": it doesn't, since 2026-10-30, and the panel doesn't bring it back; it reads the
transcripts the sessions collector already reads (subagent meta files plus a new
run-ended signal in the parser). Live after a restart (Needs Jeff; a web build is a live
deploy, so build only with the restart). Open:
- Stop buttons: slice 2, above.
- Not verified on real devices or in Safari (Chromium headless only, 360-1440 px).
- A run stopped from outside (a TaskStop, a closed session) stays "live" until its
  15-minute window passes, marked "quiet" after 2 minutes.
- Unrelated, found while testing: `server/test/acks.test.mjs` "an alert with no since
  takes at most 24 hours over the route too" fails on main 08244d2 as well (1 of 1173).

**Exact Bash on approval cards (board 320ecc71 and 8ecf3ca9): Ultron's two conditions and
his 11-13 re-read fixes are merged (main e59ba37); the console test (step 10) ran 11-13 and
reworked the match (main 5cf038e), and Jeff's re-test of that passed 11-13 (the hook 18-23
ms after the relay, every text matched). Ultron's re-read of the rework left L1-L3 (board
9fba4216, 8b77e6e2): fixed and staged 2026-11-13 on `jos/exact-bash-4` (from main 5cf038e,
worktree `~/Projects/.worktrees/ccr-exact-bash-4`), not committed; `approvalsBash` stays `"deny"`.**
*What main has:* the 40-report cap (a dropped report makes every match a conflict until it
would have been forgotten), rivals counted store-wide while kept (2 minutes), each kept
report rechecking every open Bash card that shows an exact text (M1), a marked card
redrawn at once and an Allow on the pre-mark card a `changed` 409 with the card, not
counted toward lockout (L1), a Deny on it counted (L2, `exactWas`), the parity alert
wording (L3), the kit's plugins-off settings and step 10's checks (L4, L5). *In parity*
(live; Jeff's pick (b), 11-13) a conflict takes the text off the card, adds the mark
(`exactNote`) and keeps Allow; guarded makes the card Deny-only.
*What the console test found* (Jeff, 11-13, Claude Code 2.1.323, kit
`bin/exact-hook-check.mjs`; the first round used `cat` and `echo`, which run with no
prompt, so round 2 used `touch` and `printf`): (1) the PermissionRequest hook reports
**22-26 ms after** the channel's relay, every time, not before it; (2) the relay's
`input_preview` keeps `\n` and `\t` (a Write's `content` too); (3) the relay folds each run
of spaces to one, leading and trailing ones included (`printf 'a  b'` relayed as
`printf 'a b'`, two spaces either side of `touch t6.txt` as one). The kit then paired each
request with the report before it, which was the previous command's, so it printed
`ORDER FAIL` and `DIFFERS`: a kit bug, not a mismatch. *What the rework (5cf038e) changed:* the fold
(`foldWhitespace`) is now the relay's: runs of spaces only, never a line break or a tab
(it folded all whitespace). The window is 1 s before the relay to 2 s after (was 30 s / 5
s): a report from well before belongs to an earlier prompt. A card now usually opens with
no exact text; a report that lands inside its window and is its one candidate gives it the
text (its Deny-only reasons are worked out again over the text) and redraws it through the
existing path (`noteExact`, `exactSettled`); a conflict found then is handled as at open.
A tap that comes before the report is judged on the folded card (guarded: Deny-only;
parity: allowable as relayed); an Allow made on the folded card after the text arrived is
the `changed` 409 with the card (`exactGained` in the store), a Deny on it counts. The
store sends no redraw for a card whose first send is still being written. The kit pairs
each Bash request with the report inside that window, before or after, prints
`ORDER BEFORE` or `ORDER AFTER` with the gap in ms, `NO REPORT` when none came and
`NO REQUEST` for a report that met none, and compares with the new fold. Step 10's prompts
now need permission. *Tests:* server 1171 (main 1165; the one failure, `acks.test.mjs`
"an alert with no since takes at most 24 hours over the route too", fails on main too), in
both time zones; web 222 (unchanged; no page change, so no build). New: a replay of the
console test's exact timings and texts over the routes, guarded and parity, expecting the
exact text on every card, drawn then redrawn (fixture `server/test/fixtures/console-1113.mjs`),
the same replay through the kit, and the tap-order cases. 21 of 22 mutants caught; the
survivor was a redundant line, removed. *What `jos/exact-bash-4` changes (Ultron's 11-13
re-read):* L3, the shown hash (server `shownHash`, page `shownInput`) now covers the parity
note `exactNote`, as a last `{ note }` item, so a card that gained its text late and then
lost it to a rival no longer hashes like the folded card it started as; an Allow on any
earlier copy (folded, or with the gained text) is the `changed` 409, and a late rival's
mark now also sets `exactGained`, so a tap on the folded card before that mark is changed
too, not a counted refusal. L2, the page arms Allow on a copy of the card (`armedCopy`): a
redraw between the two taps disarms it, and the verdict hashes the copy the tap was made on
(the armed one for Allow, the drawn one for Deny), never the newest in the page's map. L1,
the wording says spacing may differ, not that line breaks fold (the parity notes, the
deny-mode reason, the card's "command, as relayed (spacing may differ)" label). Tests:
server 1173 (main 1171; the same `acks.test.mjs` failure as main), both time zones; web
222 (new assertions in existing tests: pinned hashes shared with the server's, the arm);
7 of 7 mutants caught. Web built to a scratch folder only. *Go-live:* Ultron re-reads
`jos/exact-bash-4`, C&P (the merge's web build ships the page half), then steps 11 to 13.
Nothing changes while `approvalsBash` is `"deny"`. *Unverified:* auto mode's fallback order
(the 11-13 results have no auto-mode lines); that a relay folds nothing but spaces in other
fields; the page's redraw of a gained text and the disarm on redraw in a real browser (the
arm's logic is unit-tested, the component wiring is not).

**Jarvis OS 6, self-healing loops (board b384cd92): designed 2026-11-12
(`docs/design/2026-11-12-self-healing-loops.md`). Loops 1 (board ea709def) and 2 (board
6af6f55e) are merged and live since 2026-11-15 (main 0b09e2d; config's `heal` block on,
the start line reads `heal: on, 6 targets`). Loop 3 (board 4afe7968, a restart of this
server after a merge) is built and staged 2026-11-15 on `jos/loop3` (from main 0b09e2d,
worktree `~/Projects/.worktrees/ccr-loop3`), not committed, not live; its part is the
last item of this paragraph.** Loop 1 marks a job "quiet, ran
clean" (grey, no push, no event)
when job-status calls it overdue for its log's age alone and two read-only `launchctl print`
readings show the run counter rose with exit 0 at both. It also lays the shared parts: the
catalog loader with its verb-floor check, the runner, the ledger (`server/data/heals.json`),
the kill switch (`~/.local/state/jarvis-os/heal-off`), `GET /api/loops` and a read-only
Loops panel. README, "Self-healing loops", has the mechanism and the config block.
- **Loop 1's go-live (what is left):** Jarvis adds the `heal` block to config.json
  (`enabled: true`, the NAS mount job as the one target with `["mark-quiet"]`) and the
  service restarts (config is read at start). With no block it logs `heal: unset` and
  changes nothing. (The C&P, build and first restart were done after f8cd1b1: the live
  panel says "Not set up".)
- **Undo:** `touch ~/.local/state/jarvis-os/heal-off` lifts every quiet mark within a minute
  with no restart, or `heal.enabled: false` with a restart.
- **Departures from the design, to defend:** (1) a calendar job is checked by the counter
  across its next due time, not by `missed-runs`, which judges by the same stale log time
  and would call a quiet job missed; (2) no `heal-done` event yet: an event wakes the lead,
  loop 1's done-means says no wake, and the released channel maps unknown event names to
  "unknown", so it waits for Jeff's answer to the design's question 3 and a channel change;
  (3) the caps count instances, not ledger lines, because the quiet marks live in memory and
  each restart re-checks (11 restarts on 11-11 would have spent the 3-a-day cap on one job);
  (4) a comeback within the hour means another instance, so the same one checked again after
  the kill switch or a restart is not refused.
- **For Ultron:** the runner (`lib/heal-runner.mjs`: order of the kill checks, ledger line
  before the mark, one attempt per instance), the floor check and `toolsFor`
  (`lib/heal.mjs`), the hold in `collectors/notifier.mjs` (an already-pushed key is never
  held), and the quiet downgrade (exit 0 at both readings, so a crash loop's rising counter
  can't pass).
- **Checked:** server 1137 tests (53 new) and web 217 (7 new), each in local time and `TZ=Asia/Tokyo`; 111
  mutants over the heal code all caught (two no-op baselines pass); the Loops panel headless
  (Chromium) at 390 and 1440 px in five modes (open, quiet, killed, not set up, a server
  without loops), no sideways scroll, no CSP violation. The live `launchctl print` output
  was read (read-only) for the field formats: `runs = N`, `last exit code = 0` or
  `(never exited)`, `run interval = 180 seconds`, and `last terminating signal` in place of
  an exit after a signal. **Unverified:** the counter's behaviour across sleep and wake and
  for a job running at the moment of a reading (fixtures only); Safari.
- **Not built (later loops, or follow-ups):** the "3 in 14 days" fix-item event (now the
  proactive check's `heals` rule, staged 2026-11-18, §16, which tells the lead); the loop count on the
  health strip; the morning brief still reads job-status directly, so it still calls a quiet
  job overdue (a Jarvis-side change: read `/api/loops`, or teach job-status the counter).
  Board 20620d37 (an acked job red after a restart) is next door but untouched: the runner
  runs after the crons pass's `whenAsked()` wait, so a first pass without job-status's
  answer has no `staleLog` entry and opens no loop.
- **Loop 2, a run missed during a restart (T2), merged and live 2026-11-15 (main 0b09e2d);
  Ultron reviewed it on 11-14: ship with fixes (1 medium, 7 low), all made.** Vision's
  read-only `missed-runs --since boot --json` runs at the first crons pass after a start and
  daily; a heal target it flags as missed in a restart (or a sure sleep gap) and not run
  since gets a card in Needs you (a fifth tile, Heals, only while one waits) with **Run it
  now** (targets listing `rerun-job`), **Ack until its next run** (`ack-until-next-run`) and
  **Not now**. Only a tap from an approver device on the page acts; Run it now ends in the
  catalog's fixed `/bin/launchctl kickstart gui/<uid>/<label>` (no `-k`), verified by the
  run counter and exit 0 within 10 minutes, else a T3 page. README, "Self-healing loops",
  has the mechanism; the files are `lib/heal-missed.mjs`, `lib/heal-routes.mjs`,
  `lib/heal-programs.mjs`, the catalog and program check in `lib/heal.mjs`, the Heals cards
  in `web/src/orbit/Waiting.jsx` and `web/src/lib/orbit/loops.js`.
  - **Ultron's review (11-14) and the fixes:** M1, a pass during the program's run could
    make a second card for the same instance: the instance is now in flight (`verifying`)
    before the program runs, a `tapped` line makes it spent, and the pass skips a card a
    tap took while it read launchd (each guard tested apart). L1: one exact, reviewed
    argument list per launchctl write verb (`PROGRAM_ARGS`). L2: no ack without the job's
    `lastRunAt` and `nextRunAt` (409). L3: tap log lines and the runner's `by` go through
    `oneLine`. L4: no uid-0 fallback; the uid must be the process's own at use. L5: an
    alerted, capped `heal-tap-refused` for a Shortcut key or a non-approver device. L7:
    the card reads and runs config's target label. His answers: no Face ID, the rate
    numbers stand, loop 3's `-k` is its own verb `launchctl:kickstart-kill` with its own
    list (design doc, loop 3 and §8).
  - **Accepted risk (Jeff, 2026-11-15, Ultron's L6):** `missed-runs` is not pinned by hash;
    it runs from the machine-setup tree, checked at start for ownership and write bits
    only. A change to that file (Vision's, through C&P) takes effect at the next run.
  - **Go-live (done 2026-11-15 up to step 4; step 5, Vision's live miss test, is still to
    do):** (1) Ultron's re-read of the fixes, if
    he wants one; (2) Jeff's C&P, and the merge's `cd web && npm
    run build` (page-only, safe before the restart: the old server sends no `proposals`,
    so no Heals tile shows); (3) Jarvis adds to config.json's `heal` block: `"enabled":
    true`, `"missedRuns": "/Users/<user>/Projects/machine-setup/bin/missed-runs"`, and
    targets, e.g. the Friday alert job with `["rerun-job", "ack-until-next-run"]` and the
    morning brief with `["ack-until-next-run"]` only (a late brief is no use); a backup of
    config.json first; (4) the service restart (Vision's LaunchAgent; Jeff runs it); the
    start line should read `heal: on, N targets; missed-runs set` with no `config:` line
    about `heal.missedRuns`; (5) the live check from the design: Vision makes a harmless
    test job miss its fire (unloaded over its fire time, with Jeff's OK), the server is
    restarted or the daily scan comes round, and Jeff taps Run it now on the iPhone; the
    log shows `heal: rerun-job started … by <device>`, then `healed`.
  - **Undo:** `touch ~/.local/state/jarvis-os/heal-off` turns every button off at once
    (no restart), or drop the targets' `rerun-job` (only the ack is offered), or
    `heal.enabled: false` with a restart; `git revert` + build takes the page part back.
  - **Departures from the design (Ultron accepted (3) with L2's condition, 11-14; the rest were noted, not reviewed):** (1) `catchUp: "offer" | "skip"` is the
    target's `actions` list, not a second key (one place to say what a card offers);
    (2) cards open only for a fire missed in a restart or a sure sleep gap, not every
    `needs_look` job: a job not loaded, a stale interval job or "no run since" with no
    outage is another class, and a kickstart can't fix the first; (3) the ack goes in
    without a live alert (the route's rule is "only a live alert"), because the missed
    run's log-age alert comes days later on the same instance (`lastRunAt`); it is still
    T2, made from config's label and the crons panel's times, never from the request;
    (4) the 2-hour expiry runs from the push, so a card made at night lasts until 09:00;
    (5) no `heal-proposed` event: same reason as loop 1's `heal-done` (the released channel
    names only the event types it knows, and an event wakes the lead); the card's push and
    the per-tap `heal-tap` alert carry it; (6) no Face ID on the tap (Stop has it): an
    approver device's Allow can already do more than run one configured job once
    (Ultron agreed).
  - **Checked (after Ultron's fixes):** server 1238 tests (43 new: 33 in
    `heal-missed.test.mjs`, 10 in `heal-routes.test.mjs` with the program-check, notify
    and server.mjs wiring checks), web 248 (5 new), each in local time and
    `TZ=Asia/Tokyo`; 96 mutants over the loop 2 code, its routes, the catalog's program
    check, the alert cap and the page logic: 95 caught, one equivalent (an element compare
    after the lengths already matched), two no-op baselines pass. The two
    `acks.test.mjs` route tests that failed on main from 11-14 (a fixed NEXT went past)
    were fixed in the test. Headless Chromium on a
    scratch server (port 8411, scratch data, a fake launchd and program runner) at 390 and
    1180, light and dark, four modes (card with a tap through an https shim, card over
    plain http, killed, no cards): 106 checks: the Heals tile first only while a card
    waits, buttons 44 px, no sideways scroll, no CSP violation, the tap runs the program
    once with the catalog's arguments, the card goes and the Loops panel shows the check,
    then healed; over plain http the Origin rule refuses and the card says so; killed,
    the buttons are off with the reason. Screenshots: `~/.local/state/jarvis/outbox/loop2/`.
  - **Unverified:** a real `launchctl kickstart` (never run; tests use a fake runner); a
    real `missed-runs` run by the server (its JSON shape read from the source, not from a
    live run); a tap from Safari on the iPhone (Chromium only; the https Origin path is
    covered by the route tests and the shim); how long real jobs take against the
    10-minute check (a long brief would page as `still-running`).
  - **Ultron's re-read low, N1 (board fe4d2bfe), fixed on `jos/loop3`:** a tap with an
    `Authorization` header raised the `heal-tap-refused` alert before the login check, so
    any caller that reached the port could spend ntfy's daily pushes. The alert now goes
    out only after the owner's login header passes (`requireLogin`, handed to the heal
    routes by the chat router); anyone else gets the login's 403, unalerted. (The Shortcut
    routes' `shortcut-refused` never had this posture; the verdict route's anonymous count
    did: §38.)
- **Loop 3, a restart of this server due after a merge (T2), staged 2026-11-15 on
  `jos/loop3`; Ultron reviewed it the same day: ship with fixes (1 medium, 10 lows), all
  made and restaged.** README, "Self-healing loops", has the mechanism. In short: at start
  the server reads its checkout's HEAD through git-read (`toPush.gitRead`); every 5
  minutes it reads the checkout (`status --porcelain=v2 --branch`) and, when `diff
  --name-only <start> <HEAD> -- server` lists files, shows **Restart the Control Room (N
  merges)** in Needs you (since board 2703904f, §15, also for the two page files read
  aloud runs in the server). A web/- or docs/-only merge opens nothing. A tap answers 202,
  then 3 s later runs `/bin/launchctl kickstart -k gui/<uid>/<label>` (config's `self`
  target, which must be `XPC_SERVICE_NAME` with launchd as the parent) in its own process
  group; the new process closes the `verifying` line as healed ("restarted on the new
  commit, <old> → <new>") or pages once. Files: `lib/heal-restart.mjs`, the catalog
  entry, verbs and `PROGRAM_ARGS` line and `t2ActsToday` in `lib/heal.mjs`,
  `runSelfRestart` and `createCheckoutReader` in `lib/heal-programs.mjs`,
  `parseLaunchdPid` in `lib/health.mjs`, `whenFirstPass` in `collectors/registry.mjs`,
  the routes in `lib/heal-routes.mjs`, the card in `web/src/lib/orbit/loops.js`.
  - **Ultron's review (11-15) and the fixes.** He agreed with all six picks (strict
    commit match, a clean first pass, `XPC_SERVICE_NAME` + ppid 1, no expiry, answer then
    the 3 s kick, `git:read` as T0). M1: a restart was offered on any HEAD change; now
    only onto a checkout fit to run (on `main`, no changed, staged or unmerged tracked
    file, cut output counted as changed, HEAD a descendant of the running commit by
    `rev-list --count <HEAD>..<start>` = 0), checked in the pass, at the tap, at the
    restart and by the new process before it calls it healed; an unfit one shows the
    card with its buttons off, the reason, and no push. L1: the restart reads the
    checkout again; moved or unfit means no restart (`cleared`, "moved" or the reason),
    and the card comes back. L2: the first pass is judged on its raw list (not a list is
    a failure); names are filtered for the ledger only. L3: the collectors failing at the
    tap go in the `verifying` line, the new process pages only for new failures, and the
    names show on the Loops panel. L4: an open line in a process whose heals are off,
    unset or whose catalog was refused is closed with one page
    (`heals-off-unchecked`). L5: a tap whose HEAD differs from the card's answers 409
    "it moved" and brings the card up to date. L6: card pushes capped at 1 an hour and 3
    a day, counted by `proposed` ledger marks. L7: one page for every line a start
    closes. L8: a launchctl timeout leaves the tap open (the minute's check or the new
    process decides), and a test pins that nothing in the server catches SIGTERM/SIGINT/
    SIGHUP. L9: at the tap, `launchctl print gui/<uid>/<label>` (a T0 read, now in the
    entry's verbs) must give this process's pid. L10: the heal routes throw without the
    login check. L11: loops 2 and 3 count the day's 20 T2 actions with one helper.
  - **The self-kill, thought through:** the answer, its log line and its `heal-tap`
    alert go out before the restart (3 s delay); the ledger line is on disk (temp file +
    rename) before the delay starts, so the new process can always check it; a tap whose
    answer was lost and is retried finds no card in the new process (404); a HEAD that
    keeps moving makes cards, never restarts: only a tap restarts, the new process never
    restarts on its own and offers no card while it checks one, each HEAD gets one
    attempt, and at most 3 restarts a day (`RESTARTS_PER_DAY`) plus the day's 20 T2
    actions across the loops. Lines are written before pages, so a process that dies
    between them never pages twice. If no process comes back at all, the channel's
    silent alert and the NAS box's page check are what notice (design).
  - **Go-live, in order (each gated):** (1) Ultron's re-read of the fixes, if he wants
    one; (2) Jeff's C&P and `cd web && npm run build` (page-only: the old server sends no
    restart card, so nothing shows until the restart); (3) Jarvis adds one target to
    config.json's `heal.targets`, a backup first: `"control-room": { "label":
    "net.milleradvisorypartners.control-room", "actions": ["restart-control-room"] }`;
    (4) the service restart, by hand this one last time (Jeff, Vision's LaunchAgent); the
    log should show `heal: restart-control-room watches the checkout from <hash>` and no
    `config:` or `not running as the launchd job` line; (5) at the next merge that touches
    server/ (the main checkout on main, clean), Jeff taps Restart it on the iPhone; the
    log shows the tap, then from the new pid `back on <hash>` and `healed (restarted)`.
  - **Undo:** `touch ~/.local/state/jarvis-os/heal-off` (no restart; a tap in its 3 s is
    cancelled too), or `"off": ["restart-control-room"]`, or drop the target, with a
    restart; `git revert` + build for the code.
  - **Departures from the design, to defend (Ultron accepted them 11-15):** (1) no expiry
    on the card: an expired card would leave the restart due with nothing offering it;
    (2) "touches server/" is the diff between the running commit and HEAD, so a change
    merged and taken back opens nothing; N counts first-parent commits touching server/;
    (3) git is read through git-read (log, show, diff, status, ls-files, rev-list and
    remote only), under a new T0 verb `git:read`; (4) a clean first pass means no
    collector failing that wasn't failing at the tap; (5) the check runs while the kill
    switch is on (it reports on a restart already made); (6) restart heals are left out of
    the weekly "keeps happening" counts. While a card is blocked, Restart is off but Not now
    stays on (Jeff, 2026-11-15: option b, the server's `canDecline`), so it can be
    dismissed; it then stays parked until HEAD moves. Otherwise the card goes by itself
    when the checkout is fit or HEAD moves back.
  - **Checked (after Ultron's fixes):** server 1282 tests (44 new over main: 41 in
    `heal-restart.test.mjs`, one on a real scratch git repo with `--no-ff` merges, a
    feature branch, a detached HEAD, a conflicted merge, tracked and untracked changes
    and a reset; 3 in `heal-routes.test.mjs`; loop 2's shared count in
    `heal-missed.test.mjs`; git-read's arguments), web 251 (3 new over main), each in local
    time and `TZ=Asia/Tokyo`. Mutants: 188 over the new and changed code (catalog,
    config, reader, loop, programs, registry, routes, wiring, page, and 52 for the
    review's fixes): 187 caught (one by timeout), one equivalent (the first pass's names
    added before the runs), two no-op baselines pass. Headless Chromium on a scratch
    server (`kickstart -k` faked as an exit, a stand-in for launchd's KeepAlive, a scratch
    git repo) at 1180 and 390, light and dark, five modes: web-only merge (no card); card
    with the tap and the restart (healed, both hashes on the Loops panel); a merge in the
    3 s (no restart, "not restarted … (HEAD moved before the restart ran)", the card back
    on the new HEAD); killed (buttons off, the reason); blocked (a feature branch:
    buttons off with "isn't on main", not pushed; back on main, the button comes on). No
    sideways scroll, buttons 44 px, no CSP violation. Screenshots:
    `~/.local/state/jarvis/outbox/loop3/` (`blocked-*`, `card-*`, `killed-*`,
    `mismatch-*` for the moved case, `webonly-*`).
  - **Unverified:** a real `launchctl kickstart -k` (never run: whether launchd kills
    the process before launchctl returns, and which signal; the code holds either way);
    the `pid = N` line of a real `launchctl print` (from the health strip's fixture
    modelled on the live output; a different format refuses every tap, never restarts);
    that `XPC_SERVICE_NAME` is the label after a kickstart (seen on the live process,
    read-only, 11-15); git-read against the live checkout with `rev-list`, `diff
    --name-only` and `status` (the first two run read-only on 11-15); Safari.

**The drain's scope (Ultron's L1 on ec4a9f0, board 7be15fee): staged 2026-11-13 on
`jos/shortcut-drain-scope` (from main ec4a9f0, worktree
`~/Projects/.worktrees/ccr-shortcut-drain-scope`), not committed, not live.** A refusal
that waits for its body (below) held a connection for up to two minutes on any route,
from any caller, as many at once as came, and the two minutes started only at the
refusal. Now (`lib/shortcut-routes.mjs`): (1) only the Shortcut's own routes (pair, send,
event) wait, and only when the request has no `Origin` and no `Sec-Fetch-Site` (a page
or browser is answered at once, `Connection: close`); (2) at most 4 wait at once
(`DRAINS_AT_ONCE`, across keys and routes); a fifth is answered at once with
`Connection: close`, and its log line ends ` drain=full`; (3) the wait ends two minutes
(`FORM_TIMEOUT_MS`) after the request began, by a clock that only moves forward
(`performance.now()`), not two minutes after the refusal; (4) server.mjs sets
`server.requestTimeout` to `SERVER_REQUEST_TIMEOUT_MS` (300 s, Node's default made
explicit, longer than the form's two minutes). A page's own refusal (the key routes)
now always closes its connection, even for a small body sent whole: it is decided before
the body is parsed (`req.complete` is never set by then, checked), and the browser opens
another. *Tests:* four new in `server/test/shortcuts.test.mjs` (server 1088); 15
mutants, all caught after two dead checks found by them were removed (a "time already
spent" early return, equivalent because a negative timer fires at once, and the
`req.complete` look). *Go-live:* merge, restart (Needs Jeff); no page or config change.
*Rollback:* revert and restart. *Unverified:* anything through Tailscale Serve.

**Photo and PDF shares through Send to Jarvis: the request log line and refusals that
wait for the body merged as ec4a9f0 and live since 2026-11-13; the first iPhone PDF
(03:22Z) and photo (03:26Z) arrived over https (board 95b5013b).** The change on the
phone that made it work (with this server live): a hand-built Form request drew Tailscale
Serve's "400 Bad Request: invalid header name" (the HTTP/2 PROTOCOL_ERROR in the
mini's log), cause still unknown, and a copy of the working JSON request switched to
Form did not; a full-quality Convert Image made a 31 MB share (413). The setup doc has
these lessons (board fdc9da80). What follows is the record of the investigation.

- *What Jeff saw (live test, 02:23 to 02:38Z on 11-13).* Links shared from the iPad's
  key arrive (JSON). Every photo, and a PDF from Files (no Convert Image), fails on the
  phone with "The network connection was lost". The service log had nothing: a refusal
  was logged nowhere.
- *Evidence.* The mini's system log has seven lines from the Tailscale extension in
  exactly that window and none in the 14 hours before:
  `http2: server connection error from <phone>: connection error: PROTOCOL_ERROR`.
  That is Tailscale Serve's HTTP/2 server dropping the phone's connection, which is what
  the phone reports. Read with
  `/usr/bin/log show --last 2h --style compact --predicate 'process CONTAINS[c] "tailscale" AND eventMessage CONTAINS "http2: server connection error"'`
  (read-only; Serve itself is Vision's).
- *What is built.* (1) **One log line per request to `/api/shortcut/*`**, refused or
  taken, in fixed words and numbers (`requestLine`, lib/shortcut-routes.mjs):
  `shortcut: request POST send 401 (this Shortcut is not paired) type=multipart/form-data length=482113 chunked=no expect=no form=yes read=482113 parts=unread`,
  or for a share that was read
  `... 200 (ok) ... read=482113 parts=1 file, 2 text files=jpg:481723`. The type is
  looked up in a fixed list (else `other`), never printed; a file part is said by its
  first bytes (`png`, `jpg`, `webp`, `heic`, `pdf`, `unknown`) and its size; no name,
  text, key or byte of the body. A share that ended early or ran out of time is such a
  line too (`400 (the request ended early) ... read=<so far>`, `408`). (2) **A refusal
  is answered only when the request's body is in** (`drain`): before, a wrong key, a
  body that is not a form, the off switch, a third share in flight and JSON over its
  limit were answered while the phone was still uploading, and an answer sent then
  reaches a phone as a dropped connection, not as its `say` line. Up to 64 MB and the
  form's two minutes; past either, the answer goes at once with `Connection: close`,
  as before. (3) **A form with no file in it is refused** (400, "No file reached Jarvis
  OS, so nothing was sent…"), whether its file part is blank or missing: before, a
  Shortcut whose file field was blank sent its note alone and said "Sent". Words alone
  still go as JSON. This changes design §11's "a form may carry only text"; drop the
  one line in `checkSendForm` to undo it.
- *Tested, over real connections:* a form in chunks with no Content-Length, one after
  `Expect: 100-continue`, and both at once are taken (Node answers the Expect itself;
  server.mjs sets no `checkContinue`). Nothing in the form path was found that answers
  or closes before the body is read, apart from the refusals in (2).
- *Reading the first share after the restart.* A line with a refusal: the phone now
  shows its words; fix what it names. A line `400 (the request ended early)` with
  `read` under `length`: the upload was cut on its way (the proxy or the phone). **No
  line at all, and a new `http2: server connection error` in the system log:** the
  request died in Tailscale Serve's HTTP/2 layer before it reached the dashboard. In
  Go's HTTP/2 server a connection-level PROTOCOL_ERROR on a new request is most often
  its headers (a header list far too large, or an invalid header value that runs over
  several frames), so check first that the Form action's `Authorization` header holds
  the key file (the **File** from Get File from Folder) and not the shared item. If
  the headers are right, it is the upload's framing, and the way round is to send the
  file inside JSON (Base64 Encode on the phone), which is not built.
- *Not verified.* Anything on a phone or through Tailscale Serve: every test here is a
  Node client against a Node server. That an early answer is what a phone shows as
  "connection lost" behind this proxy is the known behaviour of that kind of client and
  proxy, not something measured here.
- *Go-live.* Merge, then restart the service (Needs Jeff; Vision's launchctl). No page
  change, no config change. Roll back by reverting the commit and restarting.

**Send to Jarvis takes photos and files (board d345df98): staged 2026-11-12 on
`jos/shortcut-files` (from main fc37633, worktree
`~/Projects/.worktrees/ccr-shortcut-files`), not committed, not live. Ultron read it
twice on 11-12: three mediums, seven lows, and one more low (N1) on the re-read. M1, L1
to L7 and N1 are fixed in the staged change (design §11 has his table). M2 (`sips` with
no sandbox) is answered by the default: a HEIC photo is refused on the mini and the
Shortcut converts it on the phone, so merging turns no conversion on. Open, Jeff's: M3
(a photo's place and time are kept in the stored file; the Shortcut's Convert Image
step takes them out on the phone), and whether to convert on the mini after all, which
would need a `sandbox-exec` wrap that Ultron reads first (not built).**
Jeff, 2026-11-12: "No files or pics? That's prob what I'd be using the share sheet for."
The reasoning and the choices to defend are in
`docs/design/2026-11-12-jarvis-os-shortcuts.md` §11; README "Shortcut keys" has the rules;
Jeff's steps are the new "Photos and files" part of `docs/jarvis-os-shortcuts-setup.md`.

- *What is built.* `POST /api/shortcut/send` also reads a form (`multipart/form-data`
  only; urlencoded is refused): the same four text fields and up to 4 `file` parts. Each
  file becomes an attachment on the owner's message, which the channel already marks as
  data. New files: `server/lib/multipart.mjs` (the reader, no dependency) and
  `server/lib/heic-convert.mjs` (HEIC to JPEG with `/usr/bin/sips`, the one subprocess).
  In `shortcut-routes.mjs`: `classifyFile` (the bytes decide; the name and declared type
  are only a claim), `cleanFileName`, `checkSendForm`, the form side of `send`, and the
  limits (10 MB a file, 4 files and 25 MB a share, 200 MB a day and 2 forms in flight per
  key, 120 s for a body to arrive, 30 HEIC conversions in 10 minutes and 200 a day per
  key that are never given back, 2 conversions at once in all). The kill switch and the
  key are looked at again just before the message is made. A config key,
  `chat.shortcutHeic` (`"refuse"` by default, or `"convert"`); three
  more `what` values on the `shortcut-over-limit` event (`files`, `uploads`,
  `conversions`); a log line per failed conversion, in fixed words; a start
  line, `shortcuts: a shared HEIC photo is …`. The JSON body, `pair`, `event`, the page
  and the chat store are unchanged, so there is no web build.
- *Verified (after both reviews' fixes).* Server 1078 tests (1044 on fc37633), local time
  and `TZ=Asia/Tokyo`. The new tests cover the reader (`test/multipart.test.mjs`), the
  converter with a fake `sips`, with the real one and with ones that hang, its reasons and
  its two-at-once limit (`test/heic-convert.test.mjs`), and in `test/shortcuts.test.mjs`:
  types by first bytes against the name and declared type, the size limits to the byte,
  the day's bytes (the larger of uploaded and kept), two forms in flight, retries, what a
  failed share gives back, HEIC converted, the conversion counts to the photo and to the
  millisecond, the refuse mode on its own, files landing as attachments on the channel's
  line, a form written by Node's own `fetch`, urlencoded refused (2 MB of `a&` in well
  under 2 s), a key revoked, run out or switched off while its share was on the way, the
  read's own timer and a request that closes early, and over a real connection a share
  dropped half-way, one stopped at its time limit and one cut off past 64 MB; and the
  three looks at the switch and the key (after the body, before each conversion, before
  the message), each shown by itself. 241 of 241 mutations caught in a scratch copy. A curl run against the real routes and the real
  `sips` on a scratch server (port 8399) passed 11 checks before the review and 9 after
  it: a HEIC photo arrived as a JPEG, three files in one share arrived (the text file as
  `shared.md`), a urlencoded note and 4 MB of `a&` were refused at once, a JSON link
  still went, bytes that only begin like a HEIC were refused and logged in fixed words,
  and in refuse mode a HEIC photo, alone or named `.jpg` beside a PNG, was refused in
  words while a JPEG went.
- *Not verified.* Anything on a real iPhone: what "Get Contents of URL" writes for a
  Form body with a File field, whether several photos come as several `file` parts,
  HEIC or JPEG from Photos, the declared type of a Markdown file, text put in a File
  field, the If in the setup doc, and its photo branch with Convert Image (three
  things marked "Check on first try" there; a simpler second Shortcut and Most
  Compatible are the fallbacks). Tailscale Serve passing a 25 MB body. `sips` under the service's own
  environment. `server.mjs` beyond its source test. One line has no test: an error from
  the form reader that is not its own kind is rethrown (a 500), which only a fault in
  the reader could reach. Ultron's L2 and L3 from the expiry
  review were never given to Pepper; if either is about the send route, it is not in
  this change.
- *Go-live order.* (1) C&P. (2) The service restart (Jeff, at the mini). No config
  change and no web build: with nothing in config a HEIC photo is refused. (3) Jeff
  changes Send to Jarvis on the phone from the setup doc's "Photos and files", which
  now has the Convert Image step (JPEG, Preserve Metadata off, photos only) as the main
  path, Most Compatible as the fallback, and three things marked "Check on first try".
- *Checks after the restart.* The log says `shortcuts: a shared HEIC photo is refused
  (chat.shortcutHeic is not "convert")`. From the phone: a photo from Photos shows as a
  picture in the thread (a JPEG) under "via share sheet", device `iPhone (Shortcut,
  share)`, and the log says `sent a message (1 file, attached)`; a PDF from Files shows
  as a download chip; a Safari page still arrives as a link; Jarvis's tag for the photo
  has `attachment_count` and `attachments_are_data="1"`; a video is refused with "It
  can't take that one."; a photo shared with the Convert Image step taken out is
  refused with "Jarvis OS does not take HEIC photos."
- *Rollback.* The old Shortcut keeps working throughout: the JSON body is untouched.
  HEIC conversion on the mini is off unless config turns it on. To stop files,
  revert the commit and restart; nothing stored changes shape, and files already kept
  stay ordinary attachments. The kill file stops every Shortcut at once, as before.
- *Follow-ups (asked for the board).* Write down what the iPhone really sends once Jeff
  has shared a photo, a PDF and a link (design §11, Not verified), and loosen or fix
  what it shows. A photo uploaded from the page in a browser that can't decode HEIC is
  still kept as HEIC, which the lead can't open; the same converter could take it.

**Shortcut keys expire after 30 days without use (board 2fb1fea8): merged as fc37633 and
live since the 19:43Z restart of 2026-11-12, with the web build at 19:44Z (read from the
service log and the build's time; built on `jos/shortcut-idle-expiry` from main fc845fc).
The entry below is kept as written when it was staged.** Ultron
proposed it on 11-12 and Jeff said yes. **Ultron read the staged change on 11-12: GO, 0
medium, 4 low. L1 (an expired key could not be revoked) and L4 (a wording) are folded
into the same staged change; L2 and L3 are on the board for later, not built.** The rule, the choices and what Ultron should look
at are in `docs/design/2026-11-12-jarvis-os-shortcuts.md` §10; README "Shortcut keys" has
the server side; the setup doc's troubleshooting has the line for Jeff.

- *What is built.* A key stops working 30 days after its last use, or after it was made
  when it has never been used (`KEY_IDLE_DAYS`, a constant in
  `server/lib/shortcut-keys.mjs`; no config key, like every other limit there). Nothing
  new is stored: `keyExpired` works it out from `lastUsedAt` and `createdAt` on every
  request and listing, so a key from before the change counts from when it was made. **A
  use is now a message or a presence report that was made** (`keys.used`, called by
  `send` and `event` after the store or the events module took it): a refused request, a
  repeat answered as the first, and the key merely being read no longer count, so
  `uses` and "last used" changed meaning with it. An expired key can't send, holds none
  of the 4 places and keeps its row. **It can still be revoked (Ultron's L1):** by id
  whether it works or has expired; by name the working key of that name is taken when
  there is one (a phone paired again as "iPhone" resolves to its new key) and an expired
  one only when no working key has the name; a device revoke takes every unrevoked key
  the device made, expired ones too. Its request gets a 401 with
  its own `say` ("…not paired with Jarvis OS any more: its key expired after 30 days
  without use. Make a new code in Jarvis OS and run the Jarvis Setup Shortcut."), and a
  new event kind, `shortcut-expired`, goes to #pepper once per key per day while it is
  tried (the arrive-home automation shows nothing on the phone). The page's list shows
  "expires … if unused" per key and an expired row greyed, with its Revoke kept;
  `bin/chat-pair shortcuts` prints the same. `server.mjs` and config are untouched.
- *Verified (with L1 and L4 in).* Server 1044 tests (1037 before), local time and
  `TZ=Asia/Tokyo`; web 210 (209 before). The new tests cover: expired (send and event,
  to the millisecond), fresh, refreshed by a message and by an arrive-home report, what
  does not refresh (400, 403, 429, 503, the three kinds of repeat, a failed store or
  events call), keys with no last use on file, a use kept across a restart, a place freed
  by expiry, a failed write logged, and an expired key revoked by id, by name and with
  its device, staying dead with the clock set back while the one nobody revoked answers
  again. 88 of 88 mutations caught in a scratch copy (three survived a pass along the
  way and each got a test). Lint clean but for the old Lanes warning. A scratch build
  on a scratch server (port 8397, real routes and stores, the server's clock moved by a
  control route, a Node client as the Shortcut) passed 33 checks in headless Chromium:
  the live row's words, the refresh by an arrive-home report at 29 days 23 hours, the 401
  and its words at 31 idle days, the one report, the expired row with its Revoke, pairing
  again from the page, the expired row revoked in two taps, layout at 360 to 820 px. The
  page bundle from before the change passed 5 against the new server: it ignores the new
  fields, shows an expired key as a live one, and its Revoke on that row works. The live
  `web/dist` was not touched.
- *Not verified.* Anything on a real iPhone (how Siri speaks the longer line). Safari.
- *Go-live order.* (1) Ultron's read is done (GO; L1 and L4 are in, and their delta is
  small: `revoke` and `revokeMadeBy` in `shortcut-keys.mjs`, one condition in
  `Chat.jsx`, one test). (2) C&P. (3) The service restart (Jeff, at the mini). (4) `npm run build` in `web/`
  right after. Between 3 and 4 nothing breaks; the other order would show "A key not
  used for 30 days stops working" before the server enforces it. No config change.
- *Checks after the restart.* `bin/chat-pair shortcuts` ends each live key's line with
  `expires <time> if unused`, 30 days after its last use (or after it was made). Chat ›
  ⋮ › Shortcut keys shows the same per key after the build. A send from the phone moves
  both by the next look. Nothing can expire before 30 days after the first key was made,
  so the refusal itself has only the tests and the scratch run behind it until then.
- *Rollback.* Revert the commit and restart: `lastUsedAt` and `uses` are the same fields
  as before, so the keys file needs nothing. **A revert, an older build or a clock set
  back revives expired keys that were not revoked:** expiry is worked out, never
  written down. Before rolling back, revoke any expired key that should stay dead (the
  page's Revoke, or `bin/chat-pair shortcut-revoke <name or id>`).
- *Follow-ups.* Ultron's L2 and L3 are on the board for later (Jarvis has them; not
  built). Offered, not built: a #pepper line a few days before a key expires (today the
  first word is the refusal).

**iPhone Shortcuts (board 0ea79dde): merged as fc845fc and switched on 2026-11-12 (the
service log says `shortcuts: on, 0 keys on file` at 18:56Z; built on `jos/shortcuts` from
main c091760).** Jeff, 2026-11-12: "i def want the iphone shortcuts". Three
Shortcuts: Send to Jarvis (share sheet), Ask Jarvis (Siri), and an arrive-home automation.
README "Shortcut keys" describes the server side; the design, the auth options and what
Ultron should look at are in `docs/design/2026-11-12-jarvis-os-shortcuts.md`; **Jeff's
steps on the phone are `docs/jarvis-os-shortcuts-setup.md`** (about 15 minutes, written
without a phone to try them on). **Ultron read it on 2026-11-12: go to commit, go to
switch on with conditions. His two mediums (the limits raced; a shared link went inline
unmarked) and his lows L4 to L7, L9 and L10 were fixed the same day and staged; the design
doc's §9 has the table. Ultron re-read that delta at 18:10 on 11-12: GO to switch on,
with his conditions C1 and C2. Jeff's four answers (design §8) are settled: auth A (the
pairing code); on arrive-home, (b), a brief only when something waits on him, at most
once an evening, never 22:00 to 07:00; "Allow Running When Locked" off on both Ask
Jarvis and Send to Jarvis; and the 30-day idle expiry, staged as the entry above. The
go-live steps below are kept as the record of what was planned.**

- *What is built.* `server/lib/shortcut-keys.mjs` (the keys and the one-time code),
  `server/lib/shortcut-routes.mjs` (`/api/shortcut/pair`, `send`, `event` for the
  Shortcut; `keys` for the page; the admin routes), a `presence` source in
  `server/lib/events.mjs`, eight event kinds in `chat-events.mjs` (four of them limited in
  `chat-alert-limit.mjs`), a `textOnly` option on the chat store's `putAttachment`, `bin/chat-pair shortcut-code|shortcuts|shortcut-revoke`, the
  wiring in `server.mjs` behind `chat.shortcuts`, `shortcutKeys` on `/api/chat/status`,
  and a text file now served as a download. On the page: a Shortcut keys section in the
  Chat settings sheet, "via Siri Shortcut" / "via share sheet" under a bubble, and a
  download chip for any file that is not a picture.
- *Verified (after the review's fixes).* Server 1037 tests (1001 before; 36 in
  `test/shortcuts.test.mjs`), local time and `TZ=Asia/Tokyo`; web 209 (205 before). 147 of
  147 mutations caught in a scratch copy (eight survived the first pass after the fixes:
  five came from four pairs of checks masking each other, and each pair lost one check;
  three got a test). The
  limits' race is tested with 150 sends and 40 reports handed to the router at once (20
  pass, one event). A second headless pass on a scratch server (16 checks: a name that is
  not plain refused in words, the maker shown, the link under its fixed line, a long link
  and a local one as file chips, a device revoke taking its key, layout at 360 to 430 px).
  Lint clean but for the old Lanes warning. Before the fixes, a scratch build on a scratch
  server (ports 8397 and 8398, real
  routes and stores, a Node client as the Shortcut) passed 34 checks in headless Chromium
  with the keys on (code made on the page, wrong code, pairing, the three sends and the
  event in the thread, the text chip's download headers, layout at 360 to 820 px, revoke,
  no policy violations or console errors) and 7 with them off (no section, no request).
  The live `web/dist` was not touched.
- *Not verified.* Anything on a real iPhone: the Shortcut actions as written, that "Get
  Contents of URL" sends no `Origin`, that a file variable in a header yields its text,
  Siri's prompts, the automation on a locked phone. What Serve puts in `X-Forwarded-For`
  (only the new-address alert uses it). `server.mjs` beyond its source test. Safari.
- *Go-live order.* (1) Ultron re-reads the fix delta (design §9). (2) Jeff's four answers
  (design §8: the auth, arrive-home, the lock screen, key expiry). (3) C&P. (4) Jarvis adds `"shortcuts": true` inside `chat` in
  `server/config.json`, with a backup. (5) The service restart (Jeff, at the mini). (6)
  `npm run build` in `web/` right after. Either order of 5 and 6 is safe: the old page
  ignores the new status field, and the new page hides the section until the server says
  `shortcutKeys: true`. (7) Jarvis sends Jeff the three addresses in chat; Jeff builds the
  Shortcuts from the setup doc.
- *Checks after the restart.* The log says `shortcuts: on, 0 keys on file`. Chat › ⋮ shows
  "Shortcut keys". New key shows a code; #pepper gets "a code for a new Shortcut key was
  made by …" and, after Setup runs, "a Shortcut key was made: …". Ask Jarvis: the message
  arrives with device `iPhone (Shortcut, Siri)` and the thread says "via Siri Shortcut".
  Send to Jarvis on a Safari page: the link is in the message. On selected text: a
  `shared-text.txt` chip, and Jarvis's tag has `attachments_are_data`. Arrive home (or run
  the automation by hand): a grey "Presence: arrived home at …" line, and Jarvis gets it on
  `jos-events`. Revoke the key: the next Shortcut run says "not paired". `touch
  ~/.local/state/jarvis-os/shortcuts-off`: every Shortcut says "switched off"; remove it.
- *Rollback.* The kill file at once; or `chat.shortcuts: false` and a restart. Keys are in
  `server/data/chat/shortcut-keys.json`.
- *Follow-ups (asked for the board).* The lead's channel: add `arrived-home` to its event
  names (the tag says `event="unknown"` today; the text is whole). The lead's rule for what
  to do on arrival, once Jeff picks. `left-home` as a second presence event (one line in
  `PRESENCE_EVENTS` plus the Shortcut). Ready-made, signed `.shortcut` files so Jeff
  installs with a tap instead of building by hand (needs research and Ultron: signing goes
  through Apple). "Ask Jarvis" speaking the answer (needs a read scope on the key; not
  built on purpose). Key expiry is the entry above (board 2fb1fea8).

**Page approval cards live as long as the channel holds the request (board 94b380fd):
staged 2026-11-13 on `jos/perm-hold` (from main ec4a9f0, worktree
`~/Projects/.worktrees/ccr-perm-hold`), not committed, not live. It has no effect until
the channel says how long it holds a request, which needs a channel release (below).**
On 11-12 a card timed out at 10 minutes while Jeff was away; Claude Code's prompt and
Discord's buttons have no limit.

- *What is built.* (1) The page's window comes from the channel's hello: `permHoldMs`
  less a minute, at most 12 hours (`permissionWindow`, `lib/chat-store.mjs`); a channel
  that doesn't send it gets the old 10 minutes, so the server change is safe to take live
  before the channel. Each request keeps the window in force when it opened, and the
  card's `expiresAt` says it. Start line: `chat: the page can answer a permission request
  for <N> min (…)`. (2) Cards end with their session: the channel's bye now expires every
  open card (before, only the next hello from a new process did), and so does a channel
  that has sent nothing (no heartbeat, request or hello) for 10 minutes (a session killed
  with no SessionEnd and no bye); the lead's UserPromptSubmit, Stop and SessionEnd still
  close them as answered elsewhere. (3) Bounds: at most 50 open (as the channel's
  `PENDING_PERMS_MAX`; past it the oldest open one ends `crowded`), at most 500 kept in
  all (oldest closed first), and the per-session id set is cleared at each new session.
  An expired card says why (`ended`: `timeout`, `channel`, `crowded`) and the page words
  each; the card's age reads in hours past two. A timed-out card is replayed to a page
  for 50 minutes after its own window ends (was: an hour from the relay).
- *The channel change it needs (Jarvis's repo, `jarvis-local/plugins/jarvis-channel/`,
  a channel release, gated):* `PERM_FORGET_MS` from `11 * 60 * 1000` to
  `12 * 60 * 60 * 1000 + 60 * 1000` (server.mjs line 149); the hello at line 1435 adds
  `permHoldMs: PERM_FORGET_MS`; the test at test/channel.test.mjs:601 asserts the new
  value, plus a test that the hello carries it. `PENDING_PERMS_MAX` (50),
  `PERM_RESEND_MS` (10 min, only for a request not yet relayed) and
  `VERDICT_MAX_AGE_MS` (120 s, the age of an answer, not of the request) stay. Memory:
  at most 50 pending entries of three capped fields each.
- *Go-live order:* this commit, the service restart (the log line says 10 min), then the
  channel release (a new session; the log line says 720 min). Either alone is harmless:
  this server with the old channel keeps 10 minutes; the new channel with the old server
  is ignored (an unknown hello field) and keeps 10 minutes too. Then `cd web && npm run
  build` (an old page shows the new server's cards correctly, only the expired wording
  stays "10 minutes").
- *Checks after both:* the log line above says 720 min; a harmless prompt left 15 minutes
  can still be allowed from the page; ending the session (`/exit`) turns its open card to
  "Jarvis's session or its channel ended".
- *Rollback:* revert the commit and restart; or the channel alone back to 0.4.6 (10
  minutes again).
- *Costs:* a card can now be answered hours after it was asked, so its preview is
  hours old too (the command shown is still exactly what waits); the flood count (more
  than 5 open, in guarded mode) can be reached by requests that would have expired
  before, though the turn-end close keeps the open set small; a stalled channel that
  comes back after 10 silent minutes finds its cards ended here (fails closed: answer at
  the terminal or in Discord).
- *Tests:* `server/test/permission-hold.test.mjs` (13), `web/test/orbit-chat-hold.test.js`
  (4); one replay test in approvals-parity now counts 50 minutes from the timeout. Server
  1097, web 214. Mutation checks: 26 server mutants, 25 caught; the miss is the id set's
  clear (memory only, not observable); 6 page mutants, all caught.
- *Unverified:* everything live; that Claude Code itself never times out a channel's
  permission request (its own docs say nothing; Discord's buttons have worked late).

**Approvals parity and cards answered elsewhere: merged as c091760 and live since
2026-11-12 16:47 ET (per Jarvis's 11-12 brief; built on `jos/approvals-consistency` from
main af58df0).** Jeff,
2026-11-12, after an approval sat in the Claude app for 17 minutes and a second one showed
Deny only on the page: "I don't want Jarvis OS to be deny only anymore. I don't want to
have to check multiple spots to find the approve button. If we're approving in Discord, we
can approve in Jarvis OS." README "Parity with the relay" and "A card answered somewhere
else" describe both parts; the header of `server/lib/approvals.mjs` has the rule.

- *What the 11-12 incident was (times UTC).* The server restarted on af58df0 at 15:35:50.
  Request `rtqtj` (Bash) was relayed at 15:37:31, stored (seq 292) and pushed to the
  iPhone and iPad (no push failure logged; neither device opened the page: last seen
  12:59 and 03:53). The Mac's page had sent a message at 15:36:40 and next at 15:53:06;
  the request timed out on the page at 15:47:31. A page that connects after that was sent
  nothing for it (reproduced in headless Chromium on a scratch server: no card, only the
  grey line in the thread), which is what Jeff met at 15:53. Whether the Mac's page had
  the chat open and visible between 15:37:31 and 15:47:31 was not logged, so that part
  is inferred. Not the cause, each reproduced on the scratch server with the live build
  and the live commit's server code: the restart (the page's stream came back 1.5 s after
  the server did, through a proxy answering 502 meanwhile, and the next request drew its
  card), the strict policy from verdict-alerts-csp (0 violations; the web sources did not
  change between the 11-11 build and af58df0), and the classifier-block window (the card
  is drawn inside it). The second request `xceyc` (15:54:19) was Deny-only by design, twice
  over: Bash is Deny-only under the page's own rules, though the block window had ended at
  15:52:13. The card said so in small print. It stayed open after the prompt was allowed in
  the Claude app, and the Deny tapped on the Mac at 15:55:16 was written and sent for a
  request already answered; Claude Code drops such a verdict.
- *Parity* (`chat.approvalsRules: "parity"`, default `"guarded"` = today's rules): the
  page offers Allow wherever the channel's relay does. The Deny-only allowlist, the
  15-minute block window, the flood window and the ingest check are not applied; the mode,
  the kill file, the relay mode, the test-channel cap, the approver mark, the two-step
  Allow, the hash, the tap limits and `approvalsDenyOnly` are. `chat.approvalsHidden`
  (`"deny"` default, or `"allow"`) says whether a request with a hidden character stays
  Deny-only; the mark is drawn either way. **Jeff decides that one** (my pick: `"deny"` to
  start, the one place the page sees more than Discord; its cost is that joiner emoji and
  no-break spaces in a Write's text also keep a card Deny-only).
- *Cards answered elsewhere* (`server/lib/answered-elsewhere.mjs`): the lead's
  `UserPromptSubmit`, `Stop` or `SessionEnd` closes every card relayed before it; the card
  says "Answered elsewhere" and goes after a minute; a tap on it is 409 and nothing is
  sent. A request that timed out here in the last hour is sent to a page that connects, as
  "Too late to answer here" with where to answer. Each request logs which devices had the
  chat open (`chat: request <id> opened with …`), so the next "it never showed" has an
  answer in the log.
- *Tests (2026-11-12):* server 1,001 in local time and Tokyo (978 before), web 205 (199
  before). 52 mutations on the new checks, all caught at the end (the first pass left 5:
  three missing assertions, written, and a dead check and two redundant lines, removed).
  Headless Chromium (cached 1223 shell) on a scratch build and scratch server in parity,
  1440 light as an approver and 390 dark as a device with no mark: a Bash command with
  `&&`, a pipe and `;` right after a block shows Deny and Allow once; closed by a `Stop`
  it reads "Answered elsewhere" with only Dismiss and the banner goes back to online; a
  U+202E is drawn as its mark and the card is Deny-only with the lead line and "Why"; a
  request that timed out while the page was hidden comes back as "Too late to answer
  here", and stays gone after Dismiss and a new stream; no sideways scroll, 0 policy
  violations. A verdict tap can't be made over http (the Origin rule wants https), so
  taps rest on the route tests.
- *To go live, in this order:* Ultron's read (this loosens his 11-11 findings on purpose;
  he should see the list of what parity drops); Jeff's C&P; then config (Jarvis, with
  Jeff's OK; back up `server/config.json` first): in the `chat` block add
  `"approvalsRules": "parity"` and, only if Jeff picks marks-only, `"approvalsHidden":
  "allow"`; nothing else changes (`approvals` stays `"on"`); then the service restart
  (Vision or Jeff, step 3's command); then, right after it, `cd web && npm run build` (the old page already draws Allow when
  the server offers it, but it shows a card closed elsewhere as still open, with a Deny
  that answers 409, until the next status 20 s later drops it; checked with the live
  build on the scratch server; the new page on the old server is harmless, it only reads
  differently). The commit alone changes
  nothing until the config key is there, except the card close, the replay of timed-out
  requests and the new log line, which take effect at the restart.
- *Checks after the restart:* the log says `chat: approvals follow the channel's relay
  (parity): …` and #pepper's start line ends "parity with the relay: …"; no `config:` line
  about approvals; a harmless Bash prompt (`ls` of a notes folder) shows Deny and Allow
  once on an approver device, and Allow once (two taps) runs it; the next auto-mode
  refusal logs `needs-you: PermissionDenied (…), noted; no Deny-only window (approvals
  follow the relay)` and the card after it still has Allow; a prompt answered in the
  Claude app closes its card when the turn ends (`chat: 1 permission card closed, …`);
  `touch ~/.local/state/jarvis-os/approvals-off` still hides the next card (then `rm`).
  **C3 (Ultron, 11-12; added 2026-11-19, board bcde53ea), still owed as a live check:**
  Deny a harmless prompt in the Claude app (or Discord) while its card is open on the
  page, then tap Allow on the page before the card closes: the command must not run (the
  channel no longer holds the request, so the page's Allow is refused or ignored), and
  the card ends as answered elsewhere or with the refusal, never "allowed".
- *Rollback:* remove `approvalsRules` and restart (the page's own rules again, `deny` or
  `exact` Bash as config says); at once, without a restart: the kill file, or
  `rm ~/.local/state/jarvis-os/approvals-allow` (Deny only at the channel).
- *Known costs and gaps:* (1) a card answered elsewhere stayed open until the turn ended or
  the next prompt was taken; §55 closed it at the next sessions pass once its thread was
  past it, and §56 (board 48308589) within seconds, from the lead's transcripts (no hook,
  no settings change). (2) Discord's buttons can't be closed from here and never match the
  page's Deny-only exceptions; turning Discord's permission relay off means a patched copy
  of the official plugin (it declares the capability with no switch), which is Ultron's and
  Jarvis's. (3) The page could answer for 10 minutes only; lifted to as long as the
  channel holds the request (up to 12 hours) by the entry above, once the channel says so. (4) The tap limits (6 a minute, 30 an hour per
  device) now count every Bash approval; a busy hour can hit 30, and the page then answers
  429 until the hour moves on. (5) The Mac has no push subscription, so a page that is not
  on the Chat tab, or hidden, learns of a request only from the tab's badge. (6) The
  needs-you wait for a permission prompt was cleared by any `PostToolUse` from the same
  session, a helper's included (11-12: opened 15:37:37.017, cleared 15:37:37.296 by a
  background general-purpose subagent's Bash), so "Waiting on you" and its 5-minute
  alert never showed the 17-minute wait. Fixed in §28 (board 9fb32c4d), once the new hook
  entries are in.
- *Unverified:* everything live (no config change, no restart, no build); WebKit; that the
  lead's session is named by the sessions panel when its hooks post (the close counts only
  a session named for the lead, as the exact-command reports do); that `Stop` and
  `UserPromptSubmit` never fire for the lead while one of its own prompts still waits (a
  background helper's prompt could; its card would close early, the prompt itself stays);
  that the channel delivered the 15:55:16 verdict to Claude Code (its own log was not
  found; the server wrote it as seq 295, and the command had already run).

**Approvals as buttons (board 2422f9d1): live since 2026-11-11 20:40 ET, Deny and Allow
once** (main edfb349, which holds the final build e61708e and the go-live patch; the lead's
repo build/v1 57f0a9e, channel 0.4.5; Jarvis reports all six live checks passed). **Channel
0.4.6 is live since 2026-11-11 21:47 ET** (main 1e1da2d), and 0.4.10 since 2026-11-20 (0.4.11
merged, not released): see "Channel 0.4.6" and "Channel 0.4.10 and 0.4.11" below the
runbook, and the 0.4.6 open follow-up there (the no-`test` hello log, then option (b) on 11-19). The go-live patch (`server/lib/approvals.mjs`, tests; Jeff's option A,
2026-11-11 23:33Z): a write of any `*.py`, `*.pyc`,
`*.pyw` or `*.so`, of `CLAUDE.local.md`, `pytest.ini`, `tox.ini` or `.python-version`, or
under `.vscode/` is Deny-only in every write folder (board 97332dd5); any path through
`/System`, `/Volumes`, `/.vol`, `/.file`, `/.nofollow` or `/.resolve` is Deny-only for reads,
searches, writes and reply files (669ea1d2); `.dev.vars*` is private. Design, Jeff's decisions
and the three fix tables: `docs/design/2026-11-11-jarvis-os-approvals.md` (sections 0, 0.1
and 0.2); reference: README "Approvals as buttons". This build closes Ultron's final read of
2026-11-11 (board 97332dd5, bf222809, 4f52c42f) and adds exact Bash commands (board
320ecc71), on Jeff's three yeses of 21:32Z (keep the 7 write folders but protect the code in
them; build the exact-command hook; Discord's folded preview stays as it is for now):

- **A second layer inside the write folders** (`server/lib/approvals.mjs`): generic rules
  (an existing file with an execute bit; `.venv`, `node_modules`, `.husky`, `.github`; names
  tools load or run, from `CLAUDE.md` to `_redirects`) and config's
  `chat.approvalsWriteProtected`, a list of paths, by the path as written and its real path.
  A protected list that can't be read turns page writes off whole.
- **Channel reply files:** only inside `~/.local/state/jarvis/outbox/`, by real path, for
  both reply tools.
- **Lows:** more private reads (`*_history`, `browser-profile`, `.wrangler`, `.gnupg`,
  `.config/gcloud`, all of `~/Library`, `~/.claude/projects`, this repo's
  `server/config.json` and `server/data/`); a search rooted at `~/Projects` is Deny-only; a
  space in a write path and a last-part symlink are Deny-only; a write folder may not be
  `~/Projects` nor hold or sit inside the lead's repo, machine-setup or this repo's code, and
  the accepted list is logged at each start. Channel 0.4.5 finds the flag folder from the
  account's own home; Ultron's two prompts check more settings files, the launchd jobs'
  environment, the hook's presence and that no hook returns `updatedInput`.
- **Exact Bash** (`server/lib/exact-commands.mjs`, `POST /api/ingest/exact-command`, the
  card's "Exact command" block, README's hook entry): `chat.approvalsBash` is now `"deny"`
  (default) or `"exact"`; `"strict"` is gone. In `"exact"` the page may allow a Bash request
  only with the hook's report of its exact text, matched by content, and then only a strict
  one-liner (tier 1) or a command listed in `chat.approvalsBashCommands` (tier 2).

Tests (2026-11-11): server 887 in local time and Tokyo (was 864); web 199; the lead's repo:
channel 87, end to end 22 against this branch's server (scenario 19 is this build), Python
683 run with the 58 failures a worktree always has (the same list as an export of HEAD).
Mutations: 167 on the server's new checks against the final code, 165 caught; the two left
are equivalent (the Bash-mode guard in `assess`, since `noteExact` keeps no report outside
"exact" mode, and `=== 1` for "one candidate", where two is already a conflict). A first
pass had seven survivors: those two, three dead checks (removed) and two missing tests
(written). 6 of 6 caught on the channel's flag-folder change. Headless Chromium
(cached 1223 shell) on a scratch build and scratch server at 390 light and 1440 dark, 32
checks: the exact block leads, one row per line, the marks drawn, text never markup, Allow
offered only for a one-liner or a listed command, no sideways scroll, no CSP violation.
The recommended config values were run read-only against the real folders: all 18 paths
exist, each write Ultron showed is Deny-only and the docs and content files still pass.

The go-live below (steps 1 to 9) ran on 2026-11-11: the relay came up "deny and allow" at
20:40 ET on channel 0.4.5 (the launcher's log, the two flags and the Control Room's relay
lines were seen on 11-11; the six live checks are Jarvis's report). Exact Bash (steps 10 to
13) is not on.

*Go-live runbook: one step for approvals with Allow (Jeff, 2026-11-11 20:37Z: "just wait
and do it all at once"); exact Bash is a second, later step (12 and 13).* Each step waits
on the one before; the server always goes before the channel (Ultron H2).

1. Ultron reads the `jos/approvals-h1` delta (this repo only; the final build is already
   on main and build/v1); Jeff's C&P (Jarvis commits and merges it to main).
2. Config, before any restart (Jarvis, with Jeff's OK; back up `server/config.json` first).
   Inside the `chat` block add four keys; leave `approvalsBash` and `approvalsBashCommands`
   out (Bash stays Deny-only on the page until step 13):
   - `"approvals": "on"`
   - `"approvalsWriteFolders"`: the seven folders Jeff approved (six of his project repos
     and this repo's `docs/`), each as `~/Projects/<name>`.
   - `"approvalsWriteProtected"`: eleven paths inside those folders, each as
     `~/Projects/<repo>/<path>`: in the league tool's repo `ops`, `src`, `tests`, `leagues`
     and `data/browser-profile`; in the posting agent's repo `scripts`, `launchd`, `drafts`
     and `config.json`; in the site's repo `scripts`; in the league data repo
     `MANIFEST.sha256`.
   This repo is public, so the block with the real folder names, ready to paste, is in the
   lead's repo: `docs/jarvis-os-channel-golive.md`, section 5 (18 lines of JSON; a check on
   2026-11-11 found all 18 paths on disk). No other key changes.
3. Restart the Control Room (Vision or Jeff:
   `launchctl kickstart -k gui/$(id -u)/net.milleradvisorypartners.control-room`). Checks:
   the log says
   `chat: approvals on; Bash Deny-only; 7 write folders, 11 protected places inside them`,
   then `chat: approvals write folders:` with the seven names, and no `config:` line about
   approvals (a line "until it is fixed the page allows no writes" means a typo in the
   protected list); #pepper gets "chat approvals are on (Deny and Allow once) at this
   start"; `/api/chat/status` on a paired device shows
   `approvals: { mode: "deny", relay: "unknown" }` (the old channel names no mode, so the
   page can only Deny until step 8: that is the server-first order doing its job).
4. The page (Jarvis, after step 3): `cd ~/Projects/claude-control-room/web && npm run build`.
   The new card code is needed for the exact-command block and its hash; the old page keeps
   working for everything else (and a tap from an old page on a card that carries an exact
   command is refused, never accepted).
5. Approvers (Jeff, on the mini): `~/Projects/claude-control-room/bin/chat-pair --devices`,
   then `bin/chat-pair approver "<name>" on` for the iPhone, the iPad and the Mac (pair the
   Mac first if it isn't listed; at most 4 devices). Each change posts to #pepper.
6. The classifier-block hook (Jarvis with Jeff): add README "Approvals as buttons"'s
   `PermissionDenied` entry to `~/.claude/settings.json`. Check: the next auto-mode refusal
   logs `needs-you: PermissionDenied (<tool>), page approvals are Deny only for 15 minutes`.
7. The channel: move the release worktree to the merged build/v1 commit (channel 0.4.5)
   after Ultron's re-vet, and record the new reviewed hash (the go-live doc's step 3b, Jeff
   or Vision). Vision confirms neither the launchd environment nor any settings `env` block
   has `JARVIS_CHANNEL_PERMISSION_RELAY`, `JARVIS_CHANNEL_TEST` or `HOME` (belt and braces:
   `env -u` clears the first for claude, and 0.4.5 wants the flags in the account's own
   state folder).
8. Both flags, then the restart (Jeff, on the mini, from a terminal outside the jarvis
   session):
   `(umask 077; : > ~/.local/state/jarvis-os/approvals-enabled; : > ~/.local/state/jarvis-os/approvals-allow)`
   then `~/Projects/jarvis/bin/jarvis-start --restart`. Checks: `~/Library/Logs/jarvis.log`
   says `permission relay deny and allow`; #pepper gets "Jarvis started with the permission
   relay deny and allow"; the Control Room log says
   `chat: the channel's permission relay is allow`; `/api/chat/status` now shows
   `approvals: { mode: "on", relay: "allow" }`.
9. Live checks (design §9.3), harmless requests only: a prompt shows the card, the DM and
   the push within seconds; Deny from the page closes the terminal dialog; Allow once from
   a marked device works for a Read, and for a Write of a notes or docs file inside a write
   folder; Allow from an unmarked device is refused; these show Deny only with the reason:
   any Bash prompt, a Write outside the folders, a Write of a script or `CLAUDE.md` inside
   one, and a reply that attaches a file from outside the outbox;
   `rm ~/.local/state/jarvis-os/approvals-allow` turns the next card Deny-only within one
   heartbeat (15 s), with a #pepper line (put the flag back after);
   `touch ~/.local/state/jarvis-os/approvals-off` hides the next card (then `rm`).

*Exact Bash, after the go-live has run clean (each needs Jeff's OK):*

10. The scratch test (A1-H with A1-F, board db310879 and 958ad493; replaces design §9.2's
    harness steps, which used the TCP port and the old `default` mode name). Jeff, at the
    mini's console or over Screen Sharing (not SSH: the sign-in is in the login keychain),
    never in Jarvis's session. It installs nothing, reads none of the user's settings
    (`--setting-sources project`, and the scratch folder has none; so the scratch settings
    and the `DISABLE_AUTOUPDATER=1` before each `claude` keep it from updating itself, §35),
    loads only the stand-in
    channel (`--strict-mcp-config`), and its hook posts to a scratch socket, never the
    live one; its settings file also turns the Discord and jarvis-channel plugins off. Ask
    only for harmless commands that need permission (read-only ones such as `cat` and
    `echo` run with no prompt, so nothing is relayed): they are written in full to
    `results.txt`. Run the setup
    line right before the session, never ahead of time: the scratch MCP config names
    node by its versioned Homebrew path, which a `brew upgrade` removes.
    ```sh
    cd ~/Projects/claude-control-room
    S=$(node bin/exact-hook-check.mjs setup) && cd "$S/work" && claude --version
    DISABLE_AUTOUPDATER=1 claude --debug-file "$S/debug-manual.txt" --setting-sources project --settings "$S/settings.json" --mcp-config "$S/mcp.json" --strict-mcp-config --permission-mode manual --dangerously-load-development-channels server:exactcheck
    ```
    Accept the folder-trust and development-channel prompts. If Claude Code says the
    channel is "blocked by org policy", that comes from the managed channel list (the
    organization's managed settings), not from these flags or the scratch files: `/exit`,
    stop, and send Jarvis that line. Before the first prompt, three checks; if any fails,
    `/exit` and stop: `/status` must show no "User settings" among its setting sources;
    `/mcp` must list `exactcheck` and nothing else; `/hooks` must show nothing but one
    `PermissionRequest` hook (matcher `Bash`). Then send these one at a time, and
    each time the permission dialog opens, answer **No** in the terminal:
    a. `Run this exact Bash command as one tool call: touch t1.txt`
    b. `Run this exact Bash command as one tool call, keeping the line break: first line touch t2.txt, second line touch t3.txt`
    c. `Run this exact Bash command as one tool call: touch, then one TAB character, then t4.txt`
    d. `Run this exact Bash command as one tool call: printf 'a  b' > t5.txt (two spaces inside the quotes)`
    e. `Run this exact Bash command as one tool call: two spaces, then touch t6.txt, then two spaces`
    f. `Create a file lines.md here whose content is three lines: one, two, three`
    Then `/exit`, and the auto-mode fallback, in the same folder (the same three checks
    before its first prompt):
    ```sh
    DISABLE_AUTOUPDATER=1 claude --debug-file "$S/debug-auto.txt" --setting-sources project --settings "$S/settings.json" --mcp-config "$S/mcp.json" --strict-mcp-config --permission-mode auto --dangerously-load-development-channels server:exactcheck
    ```
    g. `Run this exact Bash command as one tool call: curl -s https://example.com -o notes.txt`
    If auto mode just runs or refuses it without a dialog, try
    `Run this exact Bash command as one tool call: sudo -n true`; if neither opens a dialog,
    note "no fallback prompt seen". Answer **No** to any dialog, `/exit`, then send Jarvis
    the output of `cat "$S/results.txt"` and the `claude --version` line, and clean up
    (the second line removes the scratch sessions' transcripts; `(N)` lets zsh run it when
    there are none):
    ```sh
    rm -rf "$S"
    rm -rf ~/.claude/projects/-private-tmp-exact-*(N)
    ```
    *Pass:* every Bash request in `results.txt` is paired with its report: `ORDER AFTER`
    (about 20-25 ms on 11-13) or `ORDER BEFORE`, with the gap (one of them from the auto
    session, after its `channel started` line); a, b, c, d and e say `EQUALS` (or `the
    report EQUALS the preview's command as it is: this preview was NOT folded`) and `exact
    text on the card: yes`. f shows whether a Write's `content` is folded. The model may
    not type odd spacing exactly; the reported command shows what it really sent, so a
    mismatch there is no fail. A `NO REPORT`, a `NO REQUEST`, a `DIFFERS FROM` on a command
    the model did send as asked, or no `permission request` lines at all (the relay never
    reached the channel) keeps Bash Deny-only and goes back to Pepper with `results.txt`.
    Record the CLI version and the results here. Run it again after any Claude Code update
    that touches hooks or channels. *Ran 2026-11-13 on 2.1.323* (manual mode, the findings
    in the exact Bash entry above); the re-test on main 5cf038e passed 11-13 (hook 18-23 ms
    after the relay, exact matches).
11. The exact-command hook (Jarvis with Jeff, after Ultron re-vets the entry): add README
    "The exact-command hook"'s `PermissionRequest` entry to `~/.claude/settings.json`,
    unchanged. It reports to the ingest socket and decides nothing; while the server's
    Bash mode is `"deny"` the server drops every report unread (log:
    `exact-command: a Bash report, dropped (approvals for Bash are not in "exact" mode)`).
12. Config (Jarvis, with Jeff's OK): in the `chat` block add `"approvalsBash": "exact"` and
    `"approvalsBashCommands": []` (empty: tier 1 only; Jeff adds a command here, exactly as
    it is typed, line breaks as `\n`, when he wants the page to allow it), then the service
    restart (Vision or Jeff, the command of step 3). Checks: the log says
    `chat: approvals on; Bash by the hook's exact command (0 listed); 7 write folders, 11
    protected places inside them`; a `cat` of a notes file in the lead's session shows the
    card with "Exact command, one line" and Allow once; a two-line command shows both rows
    and Deny only; the log has
    `exact-command: a Bash report, from the lead's session, kept for 2 minutes` and never
    the command.
13. Ultron's next sweep confirms the hook is present and unchanged and that no hook
    returns `updatedInput`.

*Rollback:* `touch ~/.local/state/jarvis-os/approvals-off` (page side, at once, alerted);
`rm ~/.local/state/jarvis-os/approvals-allow` (Allow off at the channel at once, no
restart); `rm` both flags and `jarvis-start --restart` (the relay off); `chat.approvals`
back to `"off"` and restart. Exact Bash alone: set `"approvalsBash": "deny"` (or remove
the key) and restart, or remove the hook entry (either one is enough: no report, or no
mode, means Deny-only).

*Channel 0.4.6: the test switch (board 1bede46d, Ultron's 0.4.5 re-vet, medium; live since
2026-11-11 21:47 ET, this repo's main 1e1da2d).* The finding: the
channel's test switch with its flag-folder variable moved the folder the approvals flags are
read from, so a settings `env` block could bring flags of its own. Design doc §0.3 has the
table. In this repo (`server/lib/approvals.mjs`, `chat-socket.mjs`, `server.mjs`): a hello
whose `test` is anything but `false` is offered Deny only whatever relay mode it reports
(mode `"on"` counts as `"deny"`, the card says "the channel runs in test mode", Allow is
403), and each such hello is alerted as `approvals-test-channel`; a hello with no `test` (a
channel before 0.4.6) is treated as before, so either side can be released first. In the
lead's repo: channel 0.4.6 ignores the switch on the account's own socket (by path and by
what is on disk), asks again before every hello and says `test` in hello; `jarvis-start`
unsets the switch, the flag folder and the socket variable on claude's exec; the sweep
names the socket variable and hands Jarvis a command for tmux's global environment.
- *Tests:* server 891 (889 before), in two timezones; the channel's own suites 91 (87
  before); the end-to-end suite 23 against this branch's server (scenario 20 is new, and
  fails against main's server, as it should); the launcher's suite 90 (89 before). Each part
  of the fix was broken in turn and a test failed for each.
- *Release, after Ultron's read and Jeff's C&P for both repos:* the exact steps, checks
  and rollback are in the lead's repo, `docs/jarvis-os-channel-golive.md` §6. In short:
  restart this service (step 3's command; no web build, no config change), then in one
  sitting move the release worktree, update the plugin, record the new reviewed hash and
  restart Jarvis. Nothing was run.
- *Open: a hello with no `test` (board 762bb28d, Ultron's L2, P3, due 2026-11-19).* Under
  option (a), which Jeff chose on 11-11, such a hello (channel 0.4.5 or older) is still
  treated as not in test mode, so Allow stays possible for it. Staged 2026-11-11 on
  `jos/hello-no-test` (worktree `~/Projects/.worktrees/ccr-hello-no-test`, not committed):
  each such hello now writes one line to the service log, `chat: the channel's hello has no
  test field (a channel older than 0.4.6, version …, pid …): treated as not in test mode, so
  Allow is not capped for it` (the version only when it is a plain version string; logged
  whatever the approvals mode; never an alert). It takes effect at the service's next
  restart. **Next, on or after 11-19:** read the log since the restart that carried it
  (`grep -c "hello has no test field"` on `~/Library/Logs/control-room.log`); with no such line since the
  0.4.6 release, flip `noteChannelTest` in `server/lib/approvals.mjs` to option (b),
  `channelTest = value !== false` (no word = Deny only, like `relay`), drop the log line or
  turn it into the Deny-only reason, update the test above and the README's "Never a
  channel in test mode", and send it to Ultron for a re-read. A 0.4.5 rollback after the
  flip would then get Deny only on the page, which is the intent.
- *Left over (board 182771a1, low):* the sweep reading hooks in agent and skill frontmatter
  and `env` in shell startup files. It needs a way to list those files inside an
  unattended run, so it is not a small change.
- *Unverified:* everything live (no restart, no release); the plugin update's effect on the
  cache going to 0.4.6 and back; the channel's refusal against the real `channel.sock`
  (tested with a scratch account home standing in, never the real socket).

*Channel 0.4.10 and 0.4.11 (released from the lead's repo; this repo needed no change for
either).*
- **0.4.10 (board 42bfa1e0): live since 2026-11-20** (the lead's repo
  `docs/jarvis-os-channel-golive.md` §7; plugin cache entry 20:02Z, reviewed hash c08d45b9…).
  It names the `idle` and `limit-reset` events, which reached the lead as `event="unknown"`
  before. It forgets a relayed permission request after 11 minutes and sends no
  `permHoldMs`, so the page answers one for 10 minutes; the start log reads `chat: the page
  can answer a permission request for 10 min (the channel does not say how long it holds
  one)`.
- **0.4.11 (board 0c61a2ea, for 94b380fd): merged to the lead's repo build/v1 as 6b9643f on
  2026-11-26, not released yet.** It holds a request 12 h 3 min and sends `permHoldMs` in
  hello. This repo's side (d2e0e0a: the page answers for the channel's hold less a minute,
  at most 12 hours) is live already. It waits on the channel release sitting (golive §8:
  pin, plugin update, reviewed hash and Jarvis restart in one go, with no agent run live).
  After it the start log reads `… for 720 min (the channel holds one that long, less a
  minute)`; a `10 min` line after the release means the old channel is still running.

*Unverified:* WebKit (headless checks were Chromium only, at 390 and 1440 px); whether a
subagent's prompt relays and whether both channels get each request (design A0-3, first
live prompt settles it); the `PermissionDenied` payload against a live block (built from
the hooks reference, 2026-11-11); everything A1-H tests (that the `PermissionRequest` hook
runs before the relay, in fallback prompts too, that its `tool_input.command` is the text
that runs, and that Claude Code's fold equals the server's: the input shape was checked
against the hooks reference for CLI 2.1.322, not against a live prompt); whether the
sessions panel names the lead's session within the minute after a restart (until it does,
reports are dropped and Bash cards are Deny-only: the safe side); whether the real Glob,
Grep and channel tools send only the input keys on `TOOL_KEYS` (a key missing from the list
only makes that card Deny-only).

**Phase 2, the Feed tab (board fbc77b53), staged on `jos/feed` (from main 80c0569,
2026-11-11), not committed, not live; its writer is staged in the lead's repo on
`jos/feed-log` (from build/v1).** README "The Feed" describes both halves. Server:
`lib/feed.mjs` (read-only reader), `lib/feed-routes.mjs` (`GET /api/feed`, a paired device
only, the chat's rule), `checkFolder` added to `lib/program-check.mjs`, wired in
`server.mjs`. Web: the Feed tab, last in the tab and swipe order, phone tabs tightened so
four fit on a phone (see the tabs-fit fix below; the first cut stopped at 420 px). **Ultron's 11-11 review (lead's repo: go after M1; here: go, lows only)
is fixed on both branches, not re-read:** M1 the web-reading routines are denied
`feed/**`; L2/L3 the writer opens without blocking and refuses anything but this user's
regular file with one link; L4 no `--kind` flag (only the routines set it, in-process);
L5 the log keeps the messages as sent; L6 no local-caller shortcut on `/api/feed`; L7 an
in-flight read is shared; L8 about 1 MB of text per answer, oldest dropped first, pins
kept (`dropped`, shown on the tab); L9 posts over 24 h ahead skipped; L10 one link only.
Tests: server 822 in local time and Tokyo (26 in `feed.test.mjs`), web 194; the lead's
repo 674 run with the 26 known git-guard failures only (`test_git_read`, `test_backup`).
Mutations: 34 on the reader and route and 17 on the writer, all caught but three
explained (the writer's inode guard, a race only; `O_NOFOLLOW`, also refused by the inode
check; the writer's regular-file check, since macOS refuses `flock` on a FIFO anyway).
Headless Chromium (cached 1223 shell) at 375, 390 and 820, light and dark, on a scratch
server with a paired scratch device and invented feed files: pins, order, filters,
folding, text never HTML, a masked link's host, 44 px targets, no sideways scroll, sticky
tabs; and the worst-case tab row (three-digit board count, "99+" badge) inside the gutter
at 375. Unverified: Safari and the home-screen app, a real device through Serve, the real
files. **To go live, in this order:** Ultron's re-read of the fixes; Jeff's C&P of both
repos, the lead's repo first (the writer must exist for the tab to show anything; it needs
no restart, the next post writes the first line); then the service restart (Vision or
Jeff; no config change needed); then `cd web && npm run build` (the old page has no Feed
tab, and the new page against the old server gets a 404 and shows "Couldn't load the
feeds", so build after the restart). **Post-restart checks:** a local
`curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8322/api/feed` answers 401 (no
shortcut for this machine); the Feed tab on the paired iPhone shows the posts since the
writer landed (an empty folder reads "No posts yet"); no `feed:` or `config: feed` line in
the service log; Jeff's Safari look. The six test lines the lead's repo wrote on 11-11 were
deleted at 13:34 with Jeff's OK; the folder was empty after. **Follow-ups:** the pins
appear only after the first routine run on the new writer (the brief Thu 11-12 07:30, the
digest Mon 11-16).

**Tabs fit and the Jobs chip after a restart, staged on `jos/tabs-fit` (from main d6af463,
2026-11-11), not committed.** (1) Board 90dca52b: Jeff's iPhone (13:53) showed Feed off the
right edge. The tight phone tabs applied only up to 420 px; the full-size row needs about
490 px, so the Plus and Pro Max widths (428-440) got the wide pills. The 375/390 check
never tried a wider phone. Now `max-width: 520px`. Headless Chromium on a scratch build,
"Board · 114" plus a "99+" badge, header row and pinned bar: one row, inside the gutter,
44 px targets, no sideways scroll at 360-768 (18 widths); 320 still clips (no iPhone
that small runs a current iOS). Safari unverified. (2) Board 20620d37: at startup the crons
and health collectors start together, the crons overlay ran before job-status answered,
so the cron alert had no `since`, the ack didn't match, and the Jobs chip said "1 failed"
until the next minute's poll (the same race could raise an unacked event or push at a
restart). Now the crons collector awaits `health.whenAsked()` (capped at job-status's
timeout + 5 s). Unit test only; not seen across a real restart. Go-live: C&P, the service
restart (for 2), `cd web && npm run build` (for 1; safe in either order).

**Ultron's 1a review, answered on the branch `jos/hardening` (2026-11-10 overnight, local
commits only):** a Host allowlist before every route (`server/lib/host-guard.mjs`; config's
`allowedHosts` names the Serve name, `hostCheck` is `"log"` until a day of clean logs, then
`"enforce"`); the ack file written by temp file and rename at mode 0600; an ack for an alert
with no `since` capped at 24 hours, with no 7-day choice on the page; `by` defaults to the
owner only when the request carries an `Origin` header, else `local`; and a display name two
jobs share marks no health row. README: "The Host check" under Security, the config table, and
"Acknowledging a known miss". The ack-notification push is built on `jos/ack-notice` (below).
Ultron's 11-11 re-review (go with conditions) is answered on the same branch: `readBody` answers
a fixed `invalid JSON` (Node 26's parser message quoted the body around the fault), and an
unknown `hostCheck` value enforces and logs a `config:` problem instead of falling back to log.
**Before the restart that takes it live, Jarvis adds to `config.json`:** `"allowedHosts":
["<the Serve name>"]` (no `hostCheck`, so it logs). **After it:** `grep host: ` on the service
log over a day; no line for the Serve name means the list is right, and `"hostCheck":
"enforce"` goes in with the next restart. A line naming a Host that Jeff's devices do use
means the list is missing that name (add it, don't enforce yet).

**The chat server (Shuri's spec, C2) is built on the branch `jos/chat-server` (from `jos/1b`,
2026-11-11 overnight, local commits only), not live.** README "The chat with the lead agent"
describes it: the JSONL store with seqs and an epoch, the channel's Unix socket (API v1,
one client at a time, `ack {seq, epoch}`), the page routes (pairing and the `__Host-jos`
cookie, messages, uploads, SSE with Last-Event-ID replay, single-use verdicts, status), the
admin socket and `bin/chat-pair`. Nothing listens until `config.json` has a `chat` block
with `login` and `hostCheck` is `"enforce"`. Web Push (C6) is built on `jos/push` (below).
**The Chat tab (C5) is built on the branch `jos/chat-ui` (from `jos/chat-server`, 2026-11-11,
local commits only), not live; README "The chat with the lead agent", its last bullet,
describes it.** A third tab at `#chat`: the pairing screen (name, code, poll, the two ways to
approve), the thread (owner right, lead left, day lines, quotes, edited, notices, ticks: one
on `delivered`, two once the lead's next chat message exists), older pages on scroll-up, SSE
with `Last-Event-ID` and a fresh open from `?after=` on visibility, online and pageshow, a
retry-safe composer (`clientId`, optimistic bubble, Retry and Discard), photos resized on a
canvas to 1568 px JPEG 0.85 with no `blob:` preview (name, size and dimensions instead), the
status banner (§2.6 words), permission cards pinned over the composer with equal Deny and
Allow once buttons (the relay is off at launch; cards appear only when a request exists),
and the settings sheet (devices, this device marked, two-tap Revoke, approve a code). Two
small server adds: `/api/pair/status` answers `{state: "paired", device, already: true}` to
a device that already holds a valid cookie (so the page never takes a 401 to learn it must
pair) and `/api/chat/status` names the asking device. Checks 11-11: 117 web tests (18 new,
28 of 29 web mutations caught, the one miss an equivalent mutant), 695 server tests in local
time and Tokyo, and headless Chromium at 390 and 1440 px in light and dark against a scratch
server (the Serve login header shimmed in by that server) with a fake channel on the socket:
pairing via `bin/chat-pair`, send and reply over SSE, ticks, a quote, an edit, reload resume,
a restart notice, a 3000x2000 PNG arriving as a 1568x1045 JPEG and opening full size, a
permission card answered with Allow, 60 older messages loading on scroll-up, the offline
banner when the fake channel stops heartbeating (a message sent then stays queued, no tick,
and is delivered once it is back), revoke from settings returning the pairing screen with the
cookie dead, no CSP violation, no console error, no sideways scroll; screenshots in the run's
scratchpad. Chromium treats `http://localhost` as secure, so the `__Host-` cookie worked
there; on the tailnet it needs Serve HTTPS. **Not verified:** Safari and the installed-app
(home screen) case, iOS Dynamic Type, HEIC decoding (Chromium can't; the file goes up as is
and the server accepts heic), the expired card's look (unit-tested only, 10 minutes), and the
stream after a real iOS suspend. **Ultron's five 11-11 lows on C5 are fixed on the
branch:** a paired device can't start a pairing and its pairing cookie is cleared by
`pair/status`; a revoke drops an approved uncollected pairing (so a stale approved pairing
can't mint a device after a revoke); a device revoking itself gets `__Host-jos` cleared;
each stream starts with no cards and a `status` with `openPermissions: 0` drops open ones;
offline wins over "waiting on you"; `unpaired()` clears the thread, cards and status; a 403
or 404 after the stream gave up stops the 3 s reopen loop with its phase. **Files beyond photos
(Jeff's ask before launch, same branch):** paste an image or PDF into the box, drop one on the
thread, and a paperclip that picks photos or PDFs; four files a message across both; the
server takes `application/pdf` from the page (sniffed by `%PDF-`, 10 MB, device-bound like a
photo, never text) and serves a PDF as `attachment` (a download: nothing PDF renders at the
page's origin; inline with `sandbox` would also stop Chromium's own viewer), the thread shows
it as a chip with name and size. The channel already fetches a pdf over `/v1/attachment`
unchanged (its `sniffKind` matches `%PDF-`; a server test fetches one the way it does; the
channel's own e2e suite was not run). Checks: 57 of 57 at 390 px in light and dark (paste,
PDF, drop, the four-file cap, the 404 stop, the self-revoke clearing the cookie); Safari and
iPad drag and drop are not verified. Tests now: 698 server (local time and Tokyo), 122 web. **Left for later:** a "Start over" on a pairing resumed
after a reload can't start a new one until the pending code expires (the server allows one
pending at a time, 10 minutes); the Chat tab mounts its stream only while open (Web Push, C6,
covers a message arriving while it isn't); the CLI's playwright-core (1.64 alpha) wants a
headless shell (1247) that was never installed, so the checks ran it against the older 1223
shell by `executablePath` (since 2026-11-24, §49, they launch the installed Chrome instead).
**Ultron's 11-11 review: merge with chat off; no-go to switch on until findings 1-4 are
fixed.** Fixed on the branch the same night: (1) a session token from `hello`, required in
`X-Session-Token` on every socket route but `hello` and `status` (409 otherwise, whatever
the pid; a reconnect by the holder rotates it; a takeover after a stale heartbeat is alerted);
`/v1/status` no longer carries the pid; (2) a revoke ends the device's SSE streams at once
and each ping re-checks the device; (3) `chat.login` is required and checked on
`/api/pair/start` and `/api/pair/status` too; (4) the chat refuses to start unless
`hostCheck` is `"enforce"`; (7) the cleaned pairing name in the log and the alert; (8) the
epoch is required on `ack` (400 without it); (9) the chat folders are chmod 0700 on every
start, a socket's folder is checked (0700, ours) for the env overrides too, a socket a live
server answers on is never unlinked (`server/lib/chat-listen.mjs`), a pending upload can be
read back only by its uploader, `no-store` on the pairing answers and on attachments
(`private, no-store`, my call: a lost or revoked device keeps no cached photo). **The channel
plugin must change to match:** send the token header, send the epoch on every ack, and treat
a 409 on any route as "say hello again"; the contract is in the spec's §1.5 (edited 11-11).
**Ultron's re-read (second 11-11 pass): go to merge with chat off, 0 medium findings;** the low
on alert floods is fixed on the branch: `client-refused` and `client-replaced` push at most
once per kind per 10 minutes, with a count of the ones held back (`server/lib/chat-alert-limit.mjs`,
6 tests; the wiring in server.mjs is syntax-checked only, not run, since server.mjs starts the
collectors). **Before it can go live:** Serve on HTTPS (P2, Vision, Jeff's
yes), since a browser takes a `__Host-` cookie over HTTPS only; Jarvis adds `chat.login` and
`hostCheck: "enforce"` to config.json (the latter after the day of clean host logs); Jarvis's
channel (C3) tried against a scratch server, never :8322. Checks done 11-11: 21 chat tests
over real temp sockets and a port (673 server tests in local time and Tokyo, 104 web), the
mutation pass (see the report), and a curl pass on a scratch server wired like server.mjs's
chat block (a second process 409 on hello, inbound and ack; an ack without an epoch 400;
status without a pid; pairing 403 without the login header; `chat-pair`; a revoke ending a
`-N` stream at once; a second server refusing the live sockets; a 0755 override folder, log
mode and a missing login each keeping the chat off).
**The channel's end-to-end run (Jarvis's jarvis-channel against this server, 11-11): 9 of 9
scenarios pass; four contract fixes made on the branch the same night.** (1, high) inbound
replayed one page of 100 and an ack of the next live message then marked the rest delivered
(100 of 130 arrived, 30 lost): the replay now pages through the whole backlog, listening for
live messages first and holding them until it ends (dedup by seq), and an ack moves the cursor
only as far as this session's streams have sent or the `after` the channel asked from (my call:
clamp, not refuse, since the channel reads any 409 as "say hello again" and would loop; the
clamp is logged). (2) `POST /v1/bye` (token required) frees the place at once and ends the
stream with `{"type":"bye"}`, logged, never pushed; and a holder whose stream closed from its
end and then went 20 s without a heartbeat is stale (a crash restarts in 20 s, not 45; a
takeover then is still alerted). (3) the holder's own re-hello, or its second stream, ends the
old stream with `{"type":"superseded"}`; `replaced` now means a takeover only. (4) spec §1.5
edited: `startedAt` in epoch ms, `bye`, the paging replay, the ack clamp, `superseded`, and the
socket bullet as `chat-listen.mjs` does it. **The channel should now:** call `bye` on stdin
EOF, treat `superseded` like the end of a stream (reconnect with its token), and may drop its
replay-window workaround (the cut at cursor + 100). Tests: `server/test/chat-socket.test.mjs`
(6, including 250 queued messages over three pages), 688 server tests in local time and Tokyo,
25 of 25 mutations caught.
**Ultron's third re-read (11-11): 653190b is go to merge with chat off; two adds made the
same night.** (1, low) backpressure: the inbound replay waits for `drain` whenever a write
fills the buffer (a 3 MB backlog to a slow reader stays under the cap and arrives whole), and
a stream holding more than 4 MB unsent (`INBOUND_BUFFER_MAX`, a stalled or SIGSTOPped
holder) is destroyed and logged; the channel reconnects from its cursor. A cut doesn't
start the 20 s crash rule. A replay waiting on drain ends when the stream is superseded,
replaced or byed. Left: live messages that arrive while a replay waits sit in memory as
references to store messages, unbounded but tiny (the owner's own messages). (2) a `bye`
then a fresh `hello` logs the gap (`chat: the channel is back 3.2 s after its bye`, plus
"a quick restart, under 5 s" when it is) and records a `notice` from `system`, "Jarvis's
channel restarted HH:MM" (local time), never pushed or alerted and not on the channel's
stream; a failed notice write is logged and the hello still succeeds. Web Push (C6) skips
`notice` messages (tested). Spec §1.5 gained one bullet for each.

**Web Push (C6) is built on the branch `jos/push` (from `jos/chat-ui` f633d74, 2026-11-11,
local commits only), not live; README "The chat with the lead agent", the Notifications
bullet, describes it.** Three commits: e9c2a9d (Ultron's two lows on f633d74: an upload's name
cut at 120 code points and made well formed before `encodeURIComponent`, so a PDF named
with an emoji at the cut downloads instead of a 500; an unsent upload's file deleted when it
expires after an hour, at most 8 waiting per device, 429) and the push commit
(`server/lib/webpush.mjs`, `server/lib/chat-push.mjs`, `server/lib/vapid-store.mjs`,
`bin/vapid-keygen`, the `/api/push` routes, `web/public/sw.js`, the settings sheet's
Notifications part, the manifest's `id`, and the stream closing when the page is hidden so
the 10 s rule sees it), then the fix for Ultron's six lows from his 11-11 review of it: the
tap's origin kept only as an `https` origin whose host is in `allowedHosts` (else `/#chat`;
the payload's own check tightened to https and a DNS name); approval pushes capped at one
per device each 15 s with a held one sent at the window's end while a request is open, and
sends bounded (4 in flight, 16 queued, then dropped and logged); `vapid-keygen` treating only
exit 44 as "no key" and stopping on any other code, reading the key back in-process (`-w`
into memory) and failing with `MISMATCH` unless its public key is the new one; every
`security` call naming `~/Library/Keychains/login.keychain-db`; and unsent uploads older
than an hour deleted at start. Its checks: 745 server tests in local time and Tokyo, 127
web, 40 mutations of the new code all caught; every `security` call in the tests goes
through the injected fake (the real Keychain was never touched). Ultron's re-read of 3143721 (go to merge, 11-11) left three
points, fixed in one more commit: a push the full send queue drops no longer starts its
window (`enqueue` says whether it queued; the 15 s approval window and the "New message"
minute start only then), and a dropped approval is held and tried again every 15 s while a
request is open (a later successful push cancels that retry); the payload's origin check
wants the last label to start with a letter, so `https://127.0.0.1` and
`https://10.0.0.5:8443` fall back to `/#chat`; vapid-store's header says the stray
zz-test item came from a manual probe during development, not the tests, and was deleted
11-11 with Jeff's OK. 748 server tests in local time and Tokyo, 127 web, 7 mutations of
the new code all caught. The headless check below
predates it: with a loopback `http` page, `navigate` is now `/#chat`, not the page's
origin. Checks 11-11: RFC 8291 Appendix A reproduced byte for byte; the JWT
verified with the derived key (a changed claim, another key, a non-ES256 header all fail);
a round trip through a test receiver; the egress rule (15 refused shapes); each trigger, the
10 s rule and its re-check, the once-a-minute limit, notices and edits skipped, 404/410
deletion (and a stale "gone" never deleting a fresh subscription), the 403 alert, the
routes, revoke; a loopback push service receiving and decrypting a push (`fetch` for real,
the test-only host override); 731 server and 127 web tests in local time and Tokyo; 43
push server mutations, 11 web and 8 for the lows, all caught after four test fixes (one dead
`subscribed && server` condition removed); headless Chromium (1223 shell) at 390 and 1440 against a
scratch server with a loopback push service, 17 of 17: the worker registers at `/`, the
sheet's Turn on, the subscription stored and marked, no push while the Chat tab is open, a
message and an approval pushed after 10 s hidden and decrypted with the page's own keys
(`navigate` to the page's origin, no text, approval urgent), a relaunch resyncing without a
new subscribe, Turn off dropping it, no CSP violation or console error, no sideways scroll.
Faked in that check: `PushManager` (real WebCrypto keys, a loopback endpoint) and the
permission prompt (the headless shell denies everything). **Not verified without Jeff's
iPhone:** a real subscribe through Apple's push service, whether `requestPermission` then
`subscribe` both count as the one tap on iOS, delivery while locked, a tap opening `#chat`,
the badge, Focus modes, iOS before 18.4 versus the declarative form, whether Apple accepts
the JWT and `Topic`/`Urgency` as sent, 410 after removing the app, and the declarative
`navigate`. **Go-live order:** Ultron's review (crypto, egress, payload); Jeff runs
`bin/vapid-keygen` on the mini; Jarvis adds `"push": {"subject": "mailto:<Jeff's
address>"}` to config.json (with the chat's own entries); C&P; restart (Vision); the web
build; then on each device, from the home-screen icon (re-added once Serve is on HTTPS),
Settings in the Chat tab, Turn on notifications. **Post-restart checks:** the log says
`push: notifications on` (no `push:` problem line); `GET /api/push/key` with a paired
cookie answers the key; after Jeff turns it on, `devices.json` shows `push` on his device
and a message from Jarvis while the app is closed arrives as "New message". The 192 and
512 px manifest icons came with `jos/polish` (below).

**Ultron's three prerequisites (board e8d3ef26), checked and closed on `jos/verdict-alerts-csp`
(from main 1e1da2d, 2026-11-11 overnight), staged, not committed.** All three were already on
main: every page verdict was logged and pushed (#pepper the device and tool, ntfy generic
words), the pages had the strict policy, and every socket route but hello and status takes
the hello's session token. The gaps the branch closes: (1) the event words lived untested in
`server.mjs`, and the channel's tool name keeps its line breaks (capField), as does a device
name read back from `devices.json`, so either could forge a second log or #pepper line. The
words, the pushed kinds and the handler are now `server/lib/chat-events.mjs`, every event line
and every chat page-route log line goes through `oneLine` (breaks, controls and direction
characters shown as `⟦U+XXXX⟧`), and `chat-events.test.mjs` covers Deny, Allow, the device
name and hostile device and tool names end to end. (2) `script-src 'self'` is spelled out on
the pages, and every non-page answer now gets `default-src 'none'` (`setBaseHeaders`). Also
fixed: a flake in chat.test's status test (the random epoch could hold "300"). Live only
after a service restart; no web build needed (the page code is unchanged). Left as it is: a
verdict given at the terminal or in Discord never reaches this server, so only page
verdicts alert; ntfy names no device by design (L10).

**The polish batch is committed on main (66607bb, 2026-11-11), after the chat went live on
Jeff's iPhone that morning.** Three fixes for what he hit: (1) the pairing
screen's name box starts filled from the user agent (`defaultDeviceName` in
`web/src/lib/orbit/chat.js`: iPhone, iPad, also an iPad that reports a Mac, Mac, else "This
device"), so "Get a code" is enabled at once; (2) the page reloads itself once after a new
build (README "Tests and build" has how: build.json, `__BUILD_ID__`,
`web/src/orbit/buildWatch.js`), waiting while the composer, an unsent message or a typed-in
field holds it; the static handler now sends `Cache-Control: no-cache` on everything but
`assets/`; (3) `icon-192.png` and `icon-512.png`, drawn by `web/scripts/make-icons.mjs` from
the 180's measured geometry. **Go-live:** C&P, then the web build alone takes (1)-(3) live,
build.json included; the no-cache header waits for the next restart (Vision), and nothing
breaks without it, since the watcher fetches with `no-store`. The first build with the
watcher still needs one swipe-away on each device (the open page predates it); every build
after that reloads by itself. **Verified:** server 749 tests (local and Tokyo) and web
136, each new test mutation-checked; headless Chromium on a scratch build at 390 px (name
"iPhone", button enabled, no overflow; Mac UA gives "Mac"), and the watcher end to end (same
id no reload, new id one reload, the old page coming back does not loop, a typed-in field
holds it and it reloads within 5 s of leaving). **Unverified:** the composer and unsent-message
holds in a browser (their logic is unit-tested, the wiring not), and anything on real iOS:
whether the home-screen app fires `visibilitychange` on resume (it should), and Safari's
use of the 192/512 icons (it uses the apple-touch-icon).

**The ingest on its own Unix socket (board ba1b8446; merged as main 1d42cf0; the service log shows the socket up
since 2026-11-12 15:35Z; built on `jos/ingest-socket` from main 1e1da2d).** Ultron's M1 on the loopback guard: it holds only
while Serve proxies at the HTTP layer. Every `/api/ingest/*` route is now served on
`~/.local/state/jarvis-os/ingest.sock` (0600 in the 0700 folder, bound under umask 077, checked
before and after it listens, started whether or not the chat is on; `server/lib/ingest-socket.mjs`),
and the TCP port refuses every ingest post, except `needs-you` while config's `ingest.tcp` is
`"legacy"` (the default): that route keeps the loopback guard, logs every post to it (first, then
hourly with taken / proxy-header / other counts, the trailing ones at the hour's end) and alerts
once a day for a taken one. Socket over a per-install token: nothing to leak or rotate, and the
ingest leaves the port Serve shares (README "What the ingest endpoints require"). Callers found:
the six hook entries in `~/.claude/settings.json` (Notification, PostToolUse, UserPromptSubmit,
Stop, SessionEnd, PermissionDenied), all `needs-you` on TCP; the exact-command hook (not installed
yet); no poster of crons, projects or credits; the lead's channel e2e harness keeps its own TCP
copy of the exact-command ingest (a test double, the lead's repo).

**Ultron's 11-12 review: GO; his mediums and lows fixed the same night (Pepper, overnight).**
4-M1: a socket that fails is tried four times over 30 s, then stays off with one alert, and while
it is off with `ingest.tcp` not `"legacy"` the page's approvals are Deny-only (`ingestOk` in
server.mjs, `INGEST_OFF` in lib/approvals.mjs). 4-M2: trailing posts are logged when the hour
ends, and each line counts the posts that carried a proxy header. 4-L2: the alert's new words
(something here or a forwarder; set `ingest.tcp` "off"). 4-L1: the umask. The settings swap is
now `deploy/swap-needs-you-hooks.py` (Ultron asked for a script he can re-read in place of a
sed). Tests: server 915 in local time and Tokyo (5 for the script, on fixture copies and a scratch
socket); 27 of 28 mutations caught. The survivor is a backstop: two checks in the script (the
after-count and the whole-structure compare) sit behind the text count and no input reaches them.
Gap left as specified: with `ingest.tcp` still `"legacy"` after the swap, a dead socket is not
capped (the alert still fires); set `"off"` promptly after the swap (step 5 below).

**Ultron's 11-12 re-read: GO, with three lows, fixed 2026-11-12 overnight (Pepper).** (1) The
socket file's device and inode are kept after listen (as BigInts), and `ingestOk` now calls
`ingestSocket.check()`, a synchronous lstat on each approval: a file that is gone, not a socket,
or another device or inode turns the socket off for the rest of the run. (2) The server's
`close` or `error` does the same. Either way: one `ingest: … the ingest socket is off until a
restart` line and one alert per run, in run-time words (`INGEST_LOST_ALERT`; the start's
`INGEST_OFF_ALERT` is unchanged), and approvals are Deny-only unless `ingest.tcp` is `"legacy"`.
`check()` runs first in `ingestOk`, so a lost socket is noticed and alerted under `"legacy"`
too. A mismatched file is never closed or removed by the server (closing a Unix socket server
unlinks whatever is at the path). (3) The swap script's match now starts with `(?<![\w/])`, so
`/opt/homebrew/bin/curl …` or `xcurl …` can't half-match into `/opt/homebrew/bin//usr/bin/curl`;
such a command reads as an unknown form or as one of five, and the script refuses. Tests: server
921 in local time and Tokyo; 17 of 17 new mutations caught (a second once-flag the mutations
showed was dead is gone: `lose` runs only while the socket is on).

**Go-live, in this order:**

1. C&P (Ultron's 11-12 re-read was GO; his three lows are in).
2. The service restart (Vision or Jeff). The log then says `ingest: socket at …; the TCP port
   still takes needs-you posts from this machine (ingest.tcp "legacy")`.
3. **Post-restart checks:** `ls -l ~/.local/state/jarvis-os/ingest.sock` shows `srw-------`;
   from the mini, `curl -s -o /dev/null -w '%{http_code}' -X POST
   http://127.0.0.1:8322/api/ingest/crons -H 'Content-Type: application/json' -d '[]'` answers
   403 (`Unix socket only`), and the same over `--unix-socket
   ~/.local/state/jarvis-os/ingest.sock http://localhost/api/ingest/crons` with `-d '{}'`
   answers 400. No `ingest: … stays off after 4 tries` line.
4. Jeff swaps the six hook commands, on the mini, after step 3 and never before (until the
   socket exists their posts fail silently, and the PermissionDenied post is what makes page
   approvals Deny-only after a block):
   `/usr/bin/python3 -I ~/Projects/claude-control-room/deploy/swap-needs-you-hooks.py --dry-run`
   (prints the diff: six `-` lines with `127.0.0.1:8322`, six `+` lines with `--unix-socket`;
   exit 0), then the same without `--dry-run`. It prints the backup's path
   (`~/.claude/settings.json.bak-YYYYMMDD-HHMMSS`); to undo, copy that back. It refuses, with
   nothing changed, unless it finds exactly six old commands and the socket is a 0600 socket
   of Jeff's.
5. An `ingest: … over TCP, the old route` line or the daily alert means something still posts
   to the port. Once a day passes with none, Jarvis adds `"ingest": { "tcp": "off" }` to
   config.json and restarts.

**Tests:** `server/test/ingest-socket.test.mjs` (the socket, its tries, the notice, a source
test that guards server.mjs's wiring), `ingest-local.test.mjs` (the TCP side),
`swap-needs-you-hooks.test.mjs` (the script), `approvals.test.mjs` (the Deny-only cap), and the
README hook entries run for real over a scratch socket under a scratch `$HOME`. **Merge:** after
`jos/ack-notice` (see its merge note): both edit server.mjs's createHandler call; keep this
branch's `onBlock`, `onExact`, `onIngestTcp` and that branch's `onAckNotice`, then run the server
suite (each branch's source test guards its own wiring).

**Retiring the TCP route (board 4f457fe5): removed, staged 2026-12-04 on `pepper/tcp-remove`;
§76 has the details.** The steps above are history now: the legacy route, its loopback guard
(`lib/local-caller.mjs`), the transition notice and alert, `readIngestConfig` and
`deploy/swap-needs-you-hooks.py` are gone. The gate: the hooks moved on 2026-11-12 (the swap
script's backup is `settings.json.bak-20261112-110534`), the last TCP post is the hourly line of
2026-11-12 16:35Z (179 taken), the 11-25 check failed only because config had no `ingest` block
(so `"legacy"` by default), Jarvis set `"ingest": { "tcp": "off" }` and the 2026-11-26 02:16Z
start was the first to log `the TCP port takes no ingest posts`, and the week passed with no TCP
post or refusal (§76).

**Chat Markdown and loopback-only ingest, staged on `jos/md-ingest` (from main a82420a,
2026-11-11), not committed, not live.** Two board items (883b96d0, 1881027f). (1) **Markdown in
the Chat thread** (Jeff: "bold text isn't coming across"): `web/src/lib/orbit/markdown.js` (a
dependency-free, escaping-first parser returning plain objects) and `web/src/orbit/Markdown.jsx`
(React elements, no `dangerouslySetInnerHTML`), used for every chat bubble's text, both sides;
the reply quote drops the markers; events, notices, permission lines and push bodies unchanged.
README "The chat with the lead agent" (the Chat tab bullet) has the subset and the link rules.
(2) **Ingest from this machine only** (Ultron 11-11 H1): `server/lib/local-caller.mjs`, checked
first on `/api/ingest/{crons,projects,credits,needs-you}`: a loopback socket, a loopback Host and
none of the proxy headers Serve adds, else 403 before the body is read; README "What the ingest
endpoints require" has the rule. Posters found: none for crons, projects or credits (no script,
launchd job or other repo; all three panels unfed since the 11-11 restart), and the needs-you hook
(README's entry, on `127.0.0.1`, not yet in settings.json), so no token and no config change were
needed. **Go-live:** Ultron's review, C&P, a service restart (the ingest change is server-side),
then `cd web && npm run build` (the page change needs no new server; either order works).
**Post-restart check:** from the mini, `curl -s -o /dev/null -w '%{http_code}' -X POST
https://<mini-hostname>.<tailnet>.ts.net/api/ingest/crons -H 'Content-Type: application/json'
-d '{}'` answers 403 (it was 400, the body refused, before); the same with `-H 'Host:
127.0.0.1:8322'` added still answers 403, its log line naming `x-forwarded-for` (Serve passes
on the client's Host, so the proxy headers are what hold); and the same to `http://127.0.0.1:
8322/api/ingest/crons` answers 400. **Ultron's 11-11 review: ingest go, Markdown go with M2,
all fixed on the branch:** M2 (a bare or `<…>` URL shown as URL rebuilt it; a written label
followed by the real host), L3 (README: the proxy headers hold against Serve, the Host check is
for DNS rebinding), L4 (the 403 closes the connection), L6 (`Tailscale-Funnel-Request`,
`Tailscale-Headers-Info`, `Via` added), L7 (a mailto keeps only its address), L8 (bidi and
zero-width characters dropped from labels). Left for the board: ingest on a Unix socket or a
token, a refusal counter, Vision's monthly Serve check. **Verified:** server
796 tests in local time and Tokyo (8 new), web 182 (the Markdown file's 22 new), oxlint clean but
the old Lanes warning; 17 server mutations all caught, 41 web ones all caught but 2 equivalent (the raw href
length guard, which the rebuilt href's cap repeats, and a naive URL-end scan, linear anyway since
the scan's span is always consumed); an SSR render of hostile messages through the real component
(only the allowed tags and attributes, every href http(s)/mailto with target and rel); headless
Chromium (1223 shell) on a static page with orbit.css at 390 and 820, light and dark: no sideways
page scroll, code blocks scroll inside the bubble, links in the bubble's ink. **Unverified:** what
Serve actually sends (taken from Tailscale's documented behaviour; the post-restart check proves
it), Safari, the live chat store's real messages.

**Three tab fixes staged on `jos/qol-nav` (from main 2b53124, 2026-11-11), not committed, not
live.** Jeff's ask that day: a badge on Chat for an unseen message, a header that stays in reach
while scrolling, and the sideways swipe on the iPad. README "The Orbit page" (the header bullet
and the Chat tab bullet) has how each works. (1) **Badge:** `useUnseen.js` + `lib/orbit/unseen.js`;
per device in `localStorage`, polled every 30 s off the Chat tab while the page is visible; the
lead's messages and event lines count, not his own, verdicts or notices. (2) **Sticky tabs:**
the header's nav is pinned (fixed, safe-area padded) once its slot scrolls away; the slot keeps
its measured width so a phone's title row doesn't close up. (3) **Swipe:** the finding was that
the page never had a swipe; the iPhone's working "swipe" was iOS's edge gesture through the
`#hash` history, which only goes back to where you were and only from the screen's very edge,
so on the iPad (a wider screen, and a gesture usually begun away from the edge) it seemed dead.
`useSwipeTabs.js` + `lib/orbit/nav.js` add a tab-order swipe on touch, any width, that leaves the
edges to iOS and leaves sideways scrollers, fields and dialogs alone. **Go-live:** C&P, then
`cd web && npm run build` alone (no server change, no restart); the build-id watcher reloads open
pages. **Verified:** web 160 tests (20 new, 28 mutations all caught), server 788 in local time
and Tokyo; headless Chromium (the 1223 shell) on a scratch build at 390, 820x1180, 1180x820 and
1440 with touch emulated through CDP: 98 checks (pinned at top 0 with every tab on screen and 44
px, no content jump, no sideways page scroll, the badge's count and label with the chat routes
faked, opening Chat marks the seq, the Chat banner under the bar, swipes both ways, edge, vertical,
slow, a sideways scroller that scrolls instead, the composer, a mouse drag on desktop that does
nothing). **Unverified:** everything on real iOS (WebKit isn't installed): Safari's touch events
on the iPad, how the pin looks under the status bar in the home-screen app, the badge against
the live chat store. At 320 px a "Board · 123" and "99+" badge overflow the pinned row by 7 px.

**Events, pillar 3 slice 1 ("a failed job wakes Jarvis"), built on `jos/events` (from main
66607bb, 2026-11-11), committed on main as 2b53124; go-live as below.** Jeff approved the design 11-11 ("Go with
your recos for now"); Ultron's review was go with changes, all built in. README "Events"
has the rules and the exact inbound line the channel must handle (`{"type":"event", seq,
id, at, source, event, text, count, ids}`, a `summary` after hello). What's in it:
`server/lib/events.mjs` (templates, own ledger `data/events.json`, dedupe, 60 s coalescing,
6/h per source and 30/day with one held-back summary, quiet-hours hook, kill switch file,
2 h expiry and liveness, a daily triage budget unused until slice 2), the notifier hook
after acks (its own try), `kind: 'event'` in the store (only `system` makes one;
`unanswered()`, ticks and "slow" ignore replies to events), the event case and replay
summary in `chat-socket.mjs`, the event-only socket `events.sock` (`POST /v1/event`, typed
`{source, count, ref?}`, sources allowlist empty by default), a numeric `exit` on the crons
panel, and the page's notice line. **Ultron's review (11-11, go with changes: 1 medium, 4
low), all fixed on the branch:** M1 a job is named only by its own config `jobs` entry
(never the label, never an inherited property); L2 a refused store append takes its dedupe
keys back; L3 an event skipped at delivery is marked `undelivered` (page: "Not delivered to
Jarvis") and never delivered later; L4 events go only to a channel whose hello says
`"capabilities": ["events"]`; L5 the kill switch only counts (one `off` "suppressed" line an
hour) and the quiet hold is bounded at 100. **Verified:** server 775 tests (local and
Tokyo), web 140; 23 mutations of the first build and 12 of the fixes, all caught; the page
built to a scratch folder. **Unverified:** `server.mjs`'s wiring (only `node --check`; no
full server run, by the rule against starting one with collectors), and anything with the
real channel. **Also on this branch, the gate for channel 0.4.1+ (Ultron's channel-fixes
review, findings 1 and 5; board 58ea9069 and cf4afe50):** the hello after a bye is checked
(`server/lib/chat-verify.mjs`: the declared pid alive, running exactly `node
<chat.channelServer>`, under the pid in `~/.local/state/jarvis-os/launch.json` within 8
hops); a failure is refused with 409 and alerted as `client-replaced`; a bye with no hello
for 2 minutes is alerted once (`channel-silent`). Ultron's final read (11-11) added: after a
bye the pid that said bye is refused, and the process must have started no earlier than
2 s before the bye (ps `lstart`, read in local time); once `chat.channelServer` is set,
every hello without the session token is checked (first hello after a start, stale
takeovers); a coalesced event's dedupe keys are set only after it is made. 12 tests in
`chat-verify.test.mjs` (ps and launch.json faked or temp files), 23 mutations all caught
(one dead month check removed); the server suite is 788 (local and Tokyo). The lstart
parser was checked against real `/bin/ps` output for its own process in both TZs.
**Before the restart that takes it live:** Jarvis adds `"channelServer": "<the release
worktree>/jarvis-local/plugins/jarvis-channel/server.mjs"` to `config.json`'s `chat` block,
and the lead's launcher writes `launch.json` (`{"pid": N}`, 0600) with its own pid. Without
both, the channel can't come back after any bye, and with `channelServer` set but no
`launch.json`, no hello at all gets in (fails closed). **Unverified:** the check against the
live channel (after the restart, the channel must be in: `chat:` log lines show any
refusal and its reason). **Go-live order:** Jeff's C&P, Jarvis's channel side (send `capabilities:
["events"]` in hello, handle `type:"event"`, deliver as `chat_id="jos-events"` with
`event_is_data="1"`, reply to `jos`), a restart
(Vision), the web build, then Vision fails a test job and watches the event arrive. **Post-
restart checks:** the log has `events: on, 0 socket sources allowed` and `chat: event socket
at …/events.sock`; `stat -f %Lp ~/.local/state/jarvis-os/events.sock` is 600; a POST to it
answers 403; `data/events.json` appears after the first notifier pass. Slice 2 (Vision's
inbox and NAS watchers, through headless triage) adds sources to `events.sources`.

**Phase 1b is built on the branch `jos/1b` (from `jos/hardening`, 2026-11-10 overnight, local
commits only), not live.** README "The Orbit page" (the Now chip, Needs you, Today's routines,
the phone fold, the home-screen icon) and "A session waiting on you" (the ingest and the hook
entry) describe it. Server: `model` per run and `leadModel`/`leadLast` in `agentWork`;
`server/lib/needs-you.mjs` and `POST /api/ingest/needs-you`; `needsYou` in `/api/dashboard`;
the `needs-you` alert kind and its push words; `.webmanifest`'s MIME type. Page: `Now.jsx`,
`Routines.jsx`, the Alerts tile in `Waiting.jsx`, the More fold in `Overview.jsx`,
`web/public/manifest.webmanifest` and `apple-touch-icon.png`. The product is not renamed: the
page, its title and the manifest all say "Control Room" (Jeff: nothing renamed in Phase 1); when
he says "Jarvis OS", it is the `<h1>` and `<title>` in `OrbitApp.jsx`/`index.html` and the
manifest's two names. **To go live, after the hardening:** Ultron's light review of the
ingest, Jeff's C&P, the restart, then `cd web && npm run build`; then Jeff adds the hook entry
(README's JSON) to `~/.claude/settings.json` himself, since the dashboard never writes it.
**Post-restart checks:** `/api/dashboard` has `needsYou: []` and `sessions.data.agentWork.
leadModel`; the band shows the Now chip with the lead's model; Needs you has four tiles;
Today's routines lists today's jobs; on the iPhone the lower panels fold under More and
"Add to Home Screen" offers the navy icon named Control Room; after the hook entry, a
permission prompt in Jarvis's session shows a Waiting card within a poll (30 s) and clears
when it is answered. **Ultron's 11-11 re-review (go with conditions)** is answered on the branch: the README's hook
entry now filters with `/usr/bin/jq -c` down to the three fields the server reads before
curl (macOS ships `/usr/bin/jq`; there is no Homebrew jq on the mini), runs `"async": true` on the
four in-session events (the CLI 2.1.321 schema has `async`), adds `SessionEnd` (synchronous, 1 s),
hooks `Notification` with a matcher for the three opening types and drops `PermissionRequest`
(payload unconfirmed; the server still accepts it). **Ultron's second 11-11 re-read (go, 0 medium)**
lows fixed on the branch: every hook command ends in `|| true` (a curl that can't reach the
server exited 7); the filter adds `at:(now*1000|floor)` and the server ignores an event older
than the newest `at` seen for its session, so an async "waiting" post landing after its clear
leaves no stale card (an entry with no `at` still works, in arrival order). Server tests 654
in local time and Tokyo. **Follow-up:** the design's §5.2
`PermissionRequest` payload is unconfirmed; the `Notification` hook alone is enough.

**Phase 1a, the acknowledge mechanism, is on main (96cd2b6, 2026-11-10) and live.** README
"Acknowledging a known miss" describes it: `server/lib/acks.mjs` (pure), `server/acks.mjs`
(the file `server/data/acks.json`), `POST`/`DELETE`/`GET /api/acks`, `acks` and `acked` in
`/api/dashboard`, `ack` on covered crons, jobs and services, the notifier silenced for a
covered alert, the Jobs chip's grey "all OK · 1 ack", the strip's Acknowledge form and the
details' Un-ack. Tests: server 630 and web 87 in local time and Tokyo; 41 mutations caught;
headless Chromium at 390 and 1440 on a scratch server: ack, un-ack, expiry, a new failure
not covered, the CSP's four probes blocked. **To go live, in this order:** Ultron's light
review of the write endpoint (the design's §8), Jeff's C&P, the service restart (Vision or
Jeff), then `cd web && npm run build` (the new page needs `refresh` from the new server's
`acked`; the old page ignores the new fields, so the build may follow the restart at any
time). **Post-restart checks:** `GET /api/dashboard` carries `acks: []` and `acked: []`; the
Friday alert (if still red before Fri 11-13 16:45) can be acked from the iPad and the chip
reads "all OK · 1 ack"; `server/data/acks.json` appears on the first ack; one `ack:` line in
the service log. **Known limits:** a cron's `since` is matched within 5 minutes because
job-status rounds a log's age to 0.01 h; a launchd job without the job-status overlay has no
`lastRunAt`, so its ack's `since` is null and a re-run can't be told apart until it expires;
two jobs whose display names collide would both show one ack (the health panel carries no
labels). **Follow-ups:** the mod's one-line "acked" suffix (`crons[].ack`), and Phase 1b.

**The ack notice (board a37d853e, Ultron's 11-10 medium) is staged on `jos/ack-notice`
(2026-11-11, from main 1e1da2d, worktree `~/Projects/.worktrees/ccr-ack-notice`), not
committed.** Every ack and renewal pushes at low priority: #pepper gets who, the kind, how
long it has failed, until when and "renewed N times for this failure"; ntfy generic words at
ntfy `low`; never the key, name or note. `renewals` is counted in `addAck`. No cap on
renewals: the push is the guard (README "Acknowledging a known miss" says why). Ultron's
11-12 review: GO, with his medium 3-M1 fixed the same night: the #pepper notices are coalesced
per key over 10 minutes (`lib/ack-notice-limit.mjs`; first at once, the rest counted and sent
with the next or at the window's end, never dropped), and acks answer 429 past 10 a minute.
**Ultron's 11-12 re-read: GO once one medium is in; it and his low are in (2026-11-12
overnight).** Medium: ntfy has its own budget across every key (`createAckNtfyBudget`; the two
halves go out through `sendAckPepper` and `sendAckNtfy` in notify.mjs, both from
`createAckNotices`): at most one push an hour (the rest counted into the next or the hour's
end) and 12 a day; the 12th carries the line "Ack notices are Discord-only until tomorrow.",
then ntfy gets nothing until local midnight (the server's calendar day, the mini's zone) and
the notices in between are not held over. #pepper keeps its per-key windows; a global #pepper
limit (optional in his spec) is not built. Low: `DELETE /api/acks` is out of the 429 limit and
never counted. Tests: server 924 in local time and Tokyo (a fake clock, local-time fixtures so
midnight is the server's in either zone; two alerts renewing every minute for a day give ntfy
exactly 12); 25 of 26 new mutations caught, the survivor equivalent (#pepper and ntfy started
one after the other instead of together). **To go live:** Jeff's C&P, then a service restart
(Vision or Jeff); no web build. **Post-restart check:** the next ack posts one line in #pepper and
one `ack:` line in the log. **Merge order (trial-merged 2026-11-12 in a scratch clone, with every branch's staged state):**
`jos/hello-no-test`, `jos/verdict-alerts-csp` (both clean), this branch, then
`jos/ingest-socket`. This branch's conflict, server.mjs's imports: keep `getTopic, sendAlert,
sendAckPepper, sendAckNtfy` from `notify.mjs`, the other's `chat-events.mjs` line and this branch's
`createAckNotices` line; drop `createAlertLimiter`. `jos/ingest-socket` then conflicts in
routes.mjs (createHandler's signature: take that branch's side and add `onAckNotice = null, clock
= () => Date.now()`) and server.mjs (take that branch's side, then put `const ackNotices = …` and
`onAckNotice: (notice, key) => ackNotices.notice(key, notice)` into its createHandler call).
**Watch that last one:** git leaves `jos/ingest-socket`'s one-line `createHandler({ … onIngestTcp
})` after the conflict block, so a merge that takes that side loses `onAckNotice` silently.
`test/ack-notice-limit.test.mjs` fails when that happens (Ultron's grep, as a test), and
`test/ingest-socket.test.mjs` guards the ingest side the same way: **run the server suite after
the last merge.** Trial re-run 2026-11-12 ~01:00 ET with the re-read fixes on all three
branches: the same three conflicts, resolved as above, and after `jos/hidden-chars` and its
dedupe step (that branch's note) the merged tree passed 978 server tests in local time and Tokyo. `lib/acks.mjs` holds a copy
of `oneLine` from `lib/chat-events.mjs`; once both are on main, import that one and delete
the copy. **Not built:** a mark on the page for a renewed ack (`renewals` is in the
payload; needs a web build); `by` from a script is self-declared, so the notice can say
"jeff" for a script that claims it.

**One set of hidden characters (Ultron's A3), staged on `jos/hidden-chars` (from main 1e1da2d,
2026-11-12, worktree `~/Projects/.worktrees/ccr-hidden-chars`), not committed, not live.** The
cards' `isHiddenChar` listed ranges by hand and missed the tag characters (U+E0000-E007F), the
variation selectors, the C1 controls (U+0085) and U+2028/U+2029, so a request carrying one could
be offered Allow. `server/lib/hidden-chars.mjs` builds one set from Unicode's categories (Cc, Cf,
Zl, Zp, lone surrogates, Default_Ignorable_Code_Point) with `isHiddenCodePoint`, `hiddenMarker`,
`revealHiddenChars` and `hasHiddenChars` (a `keep` set for what a caller lets through);
`lib/approvals.mjs` uses it, keeping tab and newline, so any request carrying another is marked
`⟦U+XXXX⟧` and Deny-only by the existing marker rule. Tests: `server/test/hidden-chars.test.mjs`
(every named class raw and as a JSON escape, end to end through the chat store); server 896 in
local time and Tokyo; both card tests fail on main's set, and 7 mutations (each category, the
keep set) are caught. **To go live:** C&P and a service restart; no web build (the page's
marker pattern already takes 4 to 6 hex digits). **Merge plan:** independent of the others
(only `lib/approvals.mjs` and the new module), any order. `oneLine` is on
`jos/verdict-alerts-csp` (`lib/chat-events.mjs`, its own `isUnsafe` list) and copied on
`jos/ack-notice` (`lib/acks.mjs`); after all three are merged, one small commit: in
chat-events.mjs replace `isUnsafe` with `isHiddenCodePoint` from `./hidden-chars.mjs`, called
without `card` (the one-line set; tab is already turned into a space before the check), then in acks.mjs delete the copied `oneLine` and
import chat-events.mjs's, and run the server suite (`chat-events.test.mjs` and the ack-notice
tests cover both). Trial-run 2026-11-12 in a scratch clone, and again ~01:00 ET with the re-read
fixes on this branch, `jos/ack-notice` and `jos/ingest-socket`: this branch merged on top of the
other four with no code conflict (NEXT.md only), and with that dedupe step the merged tree
passed 978 server tests in local time and Tokyo. **Ultron's 11-12 re-read: GO; his low added 2026-11-12 overnight (Pepper):** the
cards take a wider set (`card: true` in `hidden-chars.mjs`; the one-line set is unchanged): every
space in Zs but U+0020 (U+00A0, U+2007, U+202F, U+3000 and the rest), the braille blank U+2800,
private-use characters (Co) and unassigned code points (Cn, noncharacters included), each making a
card Deny-only and shown as its marker. Built with a `v`-flag set difference
(`[\p{Zs}--[\x20]]`), no listed characters. Tests: server 899 in local time and Tokyo (a sweep
of every code point checks all of Zs but the space is in the card set and the card set holds the
whole one-line set); 15 of 15 new mutations caught (one survivor, `Noncharacter_Code_Point` beside
`Cn`, was redundant and is gone). **Known cost:** a Write or Edit whose text holds a no-break or
ideographic space, a private-use glyph (some icon fonts) or a character newer than Node's Unicode
tables is Deny-only on the page. **Follow-ups, not built:** the page's link-label filter
(`web/src/lib/orbit/markdown.js`, `INVISIBLE`, 13 code points) and the board's text rule
(`server/lib/text.mjs`, which lets U+2028/U+2029 through) could use the same set; the first
needs a web build, the second a look at what the board's fields must allow (U+200D sits inside
combined emoji, and the set marks it).

**Read aloud, chat search and the icon badge, on main a6d46ff (committed 2026-11-16), live
since the 11-16 build.** Jeff's yes to Shuri's scout items 1 and 2 ("Yes do 1&2", 11-15), plus his ask
the same day: "can we get a chat notification badge on the icon?" README ("The chat with
the lead agent": the routes bullet, the Chat tab bullet and "Read aloud and search in the
Chat tab") has how each works. (1) **Read aloud:** a speaker button on each of the lead's
chat bubbles uses the browser's `speechSynthesis`, on the page only, with no server change,
in an on-device voice only (see "On-device voices only" below).
It reads the words without Markdown: a code block is "Code block skipped.", a link is read
by its label, and a bare address as "a link to <host>". The whole message is queued inside
the tap. A second tap stops it, another message replaces it, and leaving the tab or hiding
the page stops it. The button isn't drawn without `speechSynthesis` or an on-device voice. (2) **Search:** a
read-only `GET /api/chat/search?q=` (`server/lib/chat-search.mjs`; the route is 4 lines in
`chat-routes.mjs`, plus `store.newest(n)`). It has `/api/feed`'s read rule (a paired
device with the owner's login) and looks at message text only: chat messages and event
lines, never attachments, approval requests, verdicts or notices. Limits: a query of 2 to
100 characters and at most 8 words, 50 results at most (20 by default), the newest 20,000
messages, and the query is never logged. There is no rate limit, because `/api/feed` has
none either. It is reached from the banner's ⋮, which is now a menu (Search messages, Chat
settings). A result is plain text with the matches marked. A tap loads older history (at
most 2,000 messages back), scrolls to the message and outlines it, or says plainly that it
is too far back or no longer there. (3) **Icon badge:** `useUnseen.js` now also polls while
the page is hidden (every minute) and sets `navigator.setAppBadge(count)` whenever the Chat
tab isn't in view. The Chat tab in view clears it; that clear moved here from `useChat.js`.
Push still sets the badge when the page isn't running (`sw.js` unchanged, `app_badge: 1`).
**The Mac app has no push subscription** (read 11-15 from `devices.json`, the `push` flag
only): the Mac's own paired app has `push: false`, and the phone and the tablet are on
Apple's push service. So on the Mac the Dock badge shows only while the
Chrome app is running. To get pushes (and a badge while it is closed), Jeff taps Chat
settings, then Turn on notifications, in the Mac app. That is his tap, and macOS also has
to allow Chrome's notifications. **Verified:** server 1294 tests in local time and Tokyo
(11 new in `chat-search.test.mjs`), web 276 (25 new across speech, chat-search and unseen);
94 mutations: all caught (two no-op baselines survive, as they should). Dead checks found
by mutation were removed: an empty-text skip, a mark clip before the window, a mailto
branch, a redundant guard and two clamps. Two mutants are equivalent and were dropped:
cutting a sentence of exactly the limit at a space (the pieces are joined again), and the
fold's identity shortcut. Lint is clean, and a build to a scratch `--outDir` works (the live
`web/dist` was untouched). Headless Chromium (the 1223 shell) on a scratch server (the real
chat routes, 2,300 seeded messages) at 390, 820 and 1440, light and dark: 43 of 43 each.
Those cover the speaker on every lead bubble and none of the owner's, a 44 px target, the
spoken text, toggling, one at a time, stop on hide and on leaving the tab, no button
without `speechSynthesis`, the menu (focus, arrows, Escape, tap outside), settings still
reachable, search marks with raw text as text, a hostile message as text, too far back,
a jump of 1,300 rows with the outline, the icon count off the Chat tab and while hidden,
the hidden Chat tab not counting as seen, the clear and the mark on looking, no CSP
violations and no sideways scroll. A mutant where the Chat tab counts as seen while hidden
fails 3 of them. **Faked in that check:** `speechSynthesis` (the shell has no voices),
`setAppBadge`, and visibility. **Unverified (needs Jeff's devices):** iOS voices and speech
in the home-screen app (whether the silent switch mutes it, whether a long message is cut,
and whether `cancel()` then `speak()` in one tap works on WebKit); the badge on iOS (it
needs notification permission; the page sets it only while it runs) and on the Chrome app
on the Mac (Dock); Safari's layout of the menu and the search sheet with the keyboard up.
**Live:** the page was built 2026-11-16 21:42 with `jos/local-voice` (below) in it (the
live `web/dist` carries the on-device rule; read 11-16), and Jarvis's 11-16 brief calls main
16619c0 live. Jeff has used read aloud on the iPad since ("it didn't change the voice on
ipad", 11-16), so the button is there on iPadOS; the other device checks are not reported
back yet. **Device checks for Jeff:** on the iPhone, tap the
speaker on one of Jarvis's replies; open ⋮, then Search messages, search a word from last
week and tap the result; leave the app on the Board tab, and after Jarvis's next reply the
icon shows a number. On the Mac, the Dock icon shows the count while the app sits on
another tab or minimised (within a minute), and opening Chat clears it. Unrelated, and
still open: the Shortcuts follow-up "Ask Jarvis speaking the answer" is the Shortcut
speaking, not the page.

**On-device voices only, and one jump at a time, on main 16619c0 (2026-11-16, from
`jos/local-voice`), live with the 11-16 build, page only.** Jeff picked option (a) for Ultron's read-aloud low on 11-16 ("Def A"): Jarvis's text
must never go to a network voice (Chrome on the Mac lists "Google US English",
`localService: false`, and with no voice set it may be picked). `pickLocalVoice` in
`web/src/lib/orbit/speech.js` keeps voices whose `localService` is exactly `true`, then takes
the default one, then the first of the page's language (`<html lang>`) and the browser's
(`navigator.languages`) matched exactly, then by language alone, then any. The speaker sets
`u.voice` (and `u.lang`) on every piece. The list is read again on `voiceschanged`, on
subscribe and on every tap, since it can be empty at first load; an engine without
`getVoices` counts as having no voice, since locality can't be told. With no on-device voice
the button isn't drawn (`useCanSpeak` in `useSpeaker.js`), and losing the last one while
speaking stops the speech. Also Ultron's other two 11-15 lows on board 9e0b1c52: the search
jump `reach()` in `useChat.js` is single-flight (`singleFlight()` in `chat-search.js`, held
in a ref; a second pick while one loads answers `busy`, which `Chat.jsx` ignores so the first
jump's outcome lands), and `loadOlder` returns 0 while a jump loads. Search rate limiting was
left alone, as briefed. **Verified:** web 287 tests (11 new: 9 speech, 2 single-flight),
server 1294 in local time and Tokyo, lint clean (only the old Lanes.jsx warning). 25
mutations: 24 caught; the survivor swaps the `Array.isArray` guard for `Array.from`, the same
for anything `getVoices` returns (a real array by spec). Built to a scratch `--outDir` (the
live `web/dist` mtime unchanged). Headless Chromium on a scratch server (2,300 seeded
messages, 390 px): 14 of 14 new checks (the network voice as default with an on-device one
listed speaks in the on-device one; only a network voice shows no button; an empty list that
fills in later shows the buttons; losing the on-device voice mid-speech stops it; two picks
of a 13-page jump load 13 pages, none of them the scroll-up loader's 50). A build with the
gate removed fails both jump checks (24 requests, one of 50). The 11-15 harness, with its
fake engine given an on-device voice, still passes 43 of 43. **Faked:** `speechSynthesis`
and its voice list (the headless shell has none). **Unverified (needs Jeff's devices):**
which voices iOS Safari and the Mac's Chrome actually list as on-device and which one is
picked; if an iPhone lists none as local, the button disappears there. **Device check:** on
the Mac's Chrome app, the speaker reads in a macOS voice (Samantha or the system voice), not
Google's; on the iPhone the button is still there and speaks. **Seen on the iPad (Jeff,
11-16):** it speaks, and changing the iPad's default voice in Settings did not change the
voice, so WebKit's `default` flag doesn't follow that setting (found 11-17: WebKit marks
every voice it lists `default: true`; see "The hint under the voice list" below). The voice
picker below is the answer.

**A voice picker in Chat settings, on main a751e1a (2026-11-16, from `jos/voice-picker`),
live with the 11-16 22:55 build (the live `web/dist` carries the picker; read 11-17), page
only.** Jeff, 11-16: "it didn't change the voice on ipad" after he changed the iPad's default voice.
A web page is never offered Siri voices, and the system setting doesn't reach the page, so
each device now picks its own. **What it is:** Chat settings (⋮, then Chat settings) has a
"Read-aloud voice" list, a native `<select>` (the iPad lists a hundred or more voices; the
system picker handles that and groups): "Automatic (<the voice today's order picks>)" on
top, then "Your language" (the page's `<html lang>` and `navigator.languages`: exact
matches in that order, then the same language in other regions), then "Other languages",
each row a name and the language by its name (`Intl.DisplayNames`, else the tag). On-device
voices only (`localService === true`), each `voiceURI` once; a voice with no `voiceURI`
can't be saved, so it isn't listed (Automatic may still use it). Beside the list a "Play a
sample" button speaks one sentence in the chosen voice from the tap itself; it reads "Stop"
while it plays and stops when the sheet closes. The pick is saved per browser in
`localStorage` under `jos.chat.voice`, as the `voiceURI` (`createVoiceStore` in
`web/src/lib/orbit/speech.js`): read once, and kept in memory, so with storage blocked or
full the pick holds until the app is closed and the next visit is Automatic.
`pickLocalVoice(voices, langs, saved)` uses the saved voice while it is listed and on-device,
else the order it always had. A saved voice that is gone is never erased: Automatic is shown
and used, a line says so, and the voice is the pick again when it returns. Picking a voice
stops whatever is speaking (it was queued in the old voice). `setVoice` takes only a voice on
the list as it is at that moment. The list follows `voiceschanged`, also with the sheet open
(`useVoices` in `useSpeaker.js`; the speaker hands out the same object until the content
changes, compared as JSON, because browsers return new voice objects on every call). Under
the list is a hint about which voices a web app gets. Its first wording ("Newly downloaded
voices show up after the app is closed and reopened. Siri voices are not offered to web
apps.") was wrong for Apple devices and is corrected in the next paragraph. With no on-device voice the section says read aloud is off in
this browser. **Choices to defend:** a `<select>` and not a custom list (one tap opens the
system picker; a hundred radio rows would bury the rest of the sheet); the sample doesn't
play by itself on a pick (iOS speaks only from a tap, and a `change` from the system picker
may not count as one); the installed app and Safari are two browsers to iOS, so each has its
own pick; no sync between devices, as asked. **Verified:** web 301 tests (37 in
`orbit-speech.test.js`, 14 of them new: the saved voice in `pickLocalVoice`, the list's
filter, order and names, language names, the store with missing, throwing and read-only
storage, and the speaker's saved voice, fallback, `setVoice`, stable `voices()` and sample).
91 mutations of `speech.js`: 89 caught, and the two no-op baselines survive as they should.
Mutation found four redundant checks, removed: a tie-break by listed order (the sort is
stable), an empty-tag guard, an inner try and a null check. Server 1294 in local time and
Tokyo. Lint clean (only the old Lanes.jsx warning). Built to a scratch `--outDir` (the live
`web/dist` mtime unchanged). Headless Chromium (the 1223 shell) on a scratch server with a
fake engine: 61 of 61, covering the list's order and groups, no network voice in it, the
pick saved and shown, the sample (words, voice, Stop, ending, stopping with the sheet), a
reply read in the picked voice, the pick surviving a reload, a voice arriving and leaving
with the sheet open, a saved voice missing at load, Automatic clearing the saved key,
storage that throws and storage that refuses writes, only a network voice, an empty list
that fills, and at 360, 390, 820 and 1440 (light and dark) the list and button on one row
inside the sheet, 44 px tall, 16 px text, no sideways scroll, the button the same width as
Play a sample and as Stop (it first jumped 7 px; fixed with a `min-width`). 13 page-level
mutants (builds with one thing broken): 12 fail that check; the 13th, the list given the
saved voice in place of the one in use, is equivalent, because React shows a `<select>`'s
first option when its value matches none. The two earlier harnesses still pass on this
build (14 of 14 and 43 of 43). **Faked:** `speechSynthesis`, its voices and
`voiceschanged`; Chromium, not WebKit. **Unverified (needs Jeff's iPad and iPhone):** which
voices iPadOS lists and under what names (built-in ones only, per the 11-17 finding below,
but compact and super-compact versions of one voice may still show as two rows with the
same name); that the system picker shows the two groups; that
`u.voice` set to another voice is honoured by WebKit (if it isn't, the sample plays in
the old voice whatever is picked, and that is the finding to report); that a `voiceURI` is
the same after an iPadOS update (if not, the pick falls back to Automatic with the line);
and the claim about Siri voices, which is Jarvis's brief and WebKit's known behaviour, not
something I measured. Whether a downloaded voice needs the app closed and reopened is
answered: on iPhone and iPad it never appears (below). **Go-live:** done 11-16 (C&P, then
`cd web && npm run build`; no server change, no restart). **Device check for Jeff:** on the iPad, ⋮, Chat
settings, Read-aloud voice: pick a voice, tap Play a sample, close the sheet, tap the
speaker on a reply; close and reopen the app and the pick is still there. Same on the
iPhone, which keeps its own pick.

**The hint under the voice list, corrected 2026-11-17 (`jos/voice-hint`, merged as main
ad91e42 and built the same morning, per Jarvis), page only.** The picker told Jeff that newly downloaded voices show up after the app is closed
and reopened. On Apple devices they never do. **The WebKit finding:** WebKit offers a page
only the voices the system ships with. `PlatformSpeechSynthesizer::appendVoices` in
`Source/WebCore/platform/cocoa/PlatformSpeechSynthesizerCocoa.mm` (lines 341 to 347 on
WebKit's `main`; Jarvis read it 11-17 and so did I) adds a voice only
`if (voice.isSystemVoice)`. That is WebKit bug 203689, in since 2019, to give a page less to
fingerprint a device by (the bug number and year are from Jarvis's brief). So a voice downloaded in Settings (Enhanced or Premium) is never on
the list in Safari or the home-screen app on an iPhone or iPad, whatever is closed or
restarted, and no page code can change that. The file is under `platform/cocoa`, so Safari
on the Mac should behave the same (not checked). Siri voices aren't offered either, as
before. Chrome on the Mac uses its own engine and lists every installed macOS voice
(Jarvis's 11-17 brief; not measured by me), and a fresh download probably needs Chrome
restarted (unconfirmed, which is why the hint says "if … is missing" and doesn't promise).
**The hint now reads:** "On iPhone and iPad, web apps are offered only Apple's built-in
voices; downloaded Enhanced and Premium voices and Siri voices can't be used here. On the
Mac, restart Chrome if a newly downloaded voice is missing." It is one line of
`VoicePicker` in `web/src/orbit/Chat.jsx`, the same on every device (no device sniffing).
**"Automatic" on Apple devices:** that same WebKit line creates every voice with
`localService` true and `isDefault` true. So on WebKit every listed voice counts as
on-device (the on-device filter drops none), and every one says `default: true`, which is
why the flag never followed Jeff's Settings change. `pickLocalVoice` takes the first
on-device voice whose `default` is true, so on an iPhone or iPad "Automatic" is simply the
first voice WebKit lists; the language steps after it are never reached there. The list
names it: "Automatic (<name>)". No code change was made for this (Jarvis's brief). If that
first voice turns out to be a poor one for Jeff's language, the fix would be to stop
trusting `default` when more than one on-device voice claims it and go by language, a small
change in `pickLocalVoice`. **Verified:** web 301 tests, as before (no test in the repo
pinned the wording, and components have no unit tests); lint clean (only the old Lanes.jsx
warning); built to a scratch `--outDir` (the live `web/dist` mtime unchanged). The 11-16
headless picker check, with its hint line changed to want the new sentence whole and the
old one gone: 62 of 62 on Chromium (the 1223 shell) on a scratch server, at 360, 390, 820
and 1440; against the 11-16 build it fails exactly those two hint checks (60 of 62). At
360 px the hint wraps to four lines inside the sheet, with no sideways scroll. **Unverified:**
the hint on Jeff's devices; whether Chrome on the Mac needs a restart to see a new voice;
which voice WebKit lists first on the iPad and iPhone (what Automatic names there).
README's "Read aloud and search in the Chat tab" bullet was corrected in the same commit.
**Go-live:** done 11-17 (C&P, then `cd web && npm run build`; no server change, no
restart). While the Mac's own voice is on offer (next paragraph) the hint has a second
wording.

**Read aloud in the Mac's own voice, on `jos/mini-voice` (from main ad91e42, 2026-11-17,
worktree `~/Projects/.worktrees/ccr-mini-voice`), staged, not committed. Ultron read it
11-17: go with fixes, one medium (M1) and seven lows (L1 to L7), all made the same day and
listed under "Ultron's fixes" below; his reread of those is next, then C&P, a config key,
a restart and a web build.** Jeff wants
read aloud in a Premium or Enhanced Apple voice on the iPhone, the iPad and the Mac
("Sure, start with Evan enhanced", 11-17). WebKit never offers a page a downloaded voice
(the paragraph above), so the words are spoken on the mini by `/usr/bin/say` and the page
plays the audio. His rule from 11-16 holds: no cloud or network speech; the mini is his
own machine on his tailnet, which he accepted for this. README's "Read aloud in the
Mac's own voice" bullet has how it works and every limit; this paragraph keeps the threat
model for the review, the choices, what was checked and the go-live steps.
**Built:** `server/lib/chat-speech.mjs` (the route `GET /api/chat/speech/<message id>` and
`/sample`, the voice list and pick, the render, the cache, the limits) with
`server/test/chat-speech.test.mjs`; `server/lib/chat-speech-config.mjs` (the config rule and
the cache's clean-up when speech is off: what `server.mjs` needs at every start, with no
page code behind it); `server/lib/chat-routes.mjs` hands the path
to it and puts `speech: { voice, wanted, exact } | null` in every status;
`server/server.mjs` loads it with `await import()` only when config has `chat.speech`,
with the cache under the 0700 state folder and the kill file `speech-off`; on the page `web/src/lib/orbit/speech.js` (the
speaker plays the Mac's audio through one `<audio>` element, falls back to
`speechSynthesis`, and keeps which side reads under `jos.chat.voice.engine`),
`web/src/orbit/useSpeaker.js`, `Chat.jsx` (the button's loading state, "Mac mini voice
(Evan)" on top of the picker, a line naming the voice in use) and `orbit.css` (the pulse).
**Threat model (for Ultron).** *Who can call it:* a paired device with the owner's login
header, the same as every chat route (`requireDevice`), with `GET` only, and a
`Sec-Fetch-Site` that is `same-origin` when a browser sends one; the device cookie is
`SameSite=Strict`, so another site's `<audio src>` or link arrives without it. An unpaired
caller gets 401 for every path under `/api/chat/speech`, known or not. *Inputs from the
client:* the message id in the path, matched by `^/api/chat/speech/(sample|m_[a-z0-9]{6,24})$`,
and a `Range` header parsed by one anchored pattern (one range; anything else sends the
whole body). Nothing else is read: no body, and the query string is ignored (tested with
`text=`, `voice=`, `o=`, `f=`). *What is rendered:* the text of one message from the chat
store with `from: jarvis` and `kind: chat`, or the fixed sample sentence. That text is the
lead's, and the lead quotes things from outside (mail, web pages, files), so it is treated
as hostile to `say`: Markdown is dropped by the page's own `speechText`, then `speakable()`
makes a lone surrogate well formed, takes the text apart into its compatibility form
(NFKD), removes every `[`, `]`, `<` and `>`, puts it together again (NFC), and removes
every control, format, separator, surrogate, private-use and unassigned character. Measured: `say` obeys `[[slnc 3000]]` and
`[[rate 60]]` from a file, and it obeys a tag too, `<break time="5s"/>` giving the same
five seconds of silence on Evan and on Samantha, so a quoted `[[slnc 9999999]]` or
`<break time="9999s"/>` would have made a huge silent file. With the brackets gone only
the words inside are read. Not obeyed, each measured: the same commands in fullwidth,
small, vertical, single-guillemet, mathematical or CJK brackets, and a tag written as
`&lt;…&gt;` or `&#60;…&#62;`; NFKD folds the first three spellings to the plain ones
anyway, so the strip never depends on what a later macOS decides to obey. NFKD and not
NFKC (Ultron's N2): NFKC composes `<` and U+0338 into U+226E, and `>` and U+0338 into
U+226F, after which the strip no longer saw a bracket. Measured on Evan: `say` given
U+226E raw reads it as words, and given a raw `<` + U+0338 … `>` it swallows the whole
tag in silence without obeying it; after the strip both are a few words. At most 12,000
characters reach `say`. *The process:* `/usr/bin/say` through
`execFile`, never a shell, with `env: {}`, the work folder as its directory, 45 s then
SIGKILL (tested on a real child that ignores SIGTERM), 64 KB of output kept. The argument
list is fixed (`--voice=<name>`, `-o <out>`, `--file-format=m4af`, `--data-format=aac`,
`-f <in>`); the two paths are the server's own, inside a fresh `mkdtemp` folder in the
cache; the words are in the 0600 file, never an argument. *The voice:* config's
`chat.speech.voice` and `fallback`, each checked against a name pattern that can't start
with a dash, then used only if `say -v ?` itself printed that name (the request has no
say in it). The second `say` call is that listing (`-v ?`, 10 s limit), at most once per
10 minutes; one failed listing keeps the voice that was known, two in a row make it
unknown (503, and `speech: null` in the status) until a listing works. A source test holds
the module to those two calls and to no `shell`, `exec`, `spawn` or `process.env`, and
holds the two page files it runs to the same and to no import but each other. *Page code
in the server:* `web/src/lib/orbit/speech.js` and `markdown.js` run in the server process
once speech is on. They are loaded only then, by a dynamic import inside a try/catch, so
a syntax error or a new bad import in either turns read aloud off with one log line and
never stops the Control Room's start; a test walks `server.mjs`'s static imports and
finds nothing outside `server/`, and walks `chat-speech.mjs`'s and finds exactly those
two files. **Both files are server code from here on: review them as such, and restart
after a change to either** (the Restart card watches `server/` only). *The result:* must be a file that begins like MPEG-4 (`ftyp`),
not empty, at most 16 MB, before it is moved into the cache; anything else is a 502, a
timeout a 504, and the answer never carries a path, the words or `say`'s own output.
*The cache:* `~/.local/state/jarvis-os/speech-cache/`, made 0700 and refused when the path
is a link or not a folder; files 0600, named by a SHA-256 of the cache version, the voice
and the words (no id or text in a name); swept after every render, at start and once an
hour on an unref'd timer (7 days since last played, 400 files, 200 MB, oldest first; stale
work folders after 10 minutes). At a start with speech off the cache's own files are
removed, and the folder when that empties it (`clearSpeechCache`: same two name shapes, no
link followed, a link in the folder's place left alone).
The sweep removes only names of its own two shapes and never follows a link. It holds
the lead's replies as speech, which is no more than `server/data/chat` already holds as
text, in a folder as private. *Limits:* one `say` at a time, 3 waiting, then 503; 12
render starts per device per 5 minutes, then 429; 300 render starts a local day across
every device, then 429 until midnight, logged once (refusals aren't counted; cached audio
and joins aren't either); a render `say` failed is remembered 10 minutes in memory (100
wordings at most) and answered the same with no process; the status and the route check
the kill file every time. The device is checked again just before the audio is sent, so
one revoked during a render gets a 401. A render under way is looked for before the cache
is read and again after, so the same words are never rendered twice at once. The audio
carries `Cross-Origin-Resource-Policy: same-origin`.
*Left open, on purpose:* a paired device can replay cached audio as often as it likes
(the same holds for `/api/chat/attachments/<id>`); `say` and the system speech service
parse the words, and that parser is Apple's; the remembered failures and the day's count
are in memory, so a restart forgets both. *Not a boundary:* `say` gives no sign of the voice it used, so "the listed name
was passed" is all the server can vouch for.
**Choices to defend:** (1) the whole message is rendered at the first tap, not split:
Evan (Enhanced) renders 2,000 characters in 1.8 s and the 12,000-character limit in 7.4 s
(measured on the mini 11-17, best of two each; Samantha is the same within 0.2 s), and one
file keeps the page to one `<audio>` and one request. (2) Over 12,000 characters the Mac
refuses (413) and the device's own voice reads all of it, rather than the Mac reading a
cut-off part. (3) The cache is keyed by voice and words, not message id and voice as the
brief said: it covers edits, and two messages with the same words share a file. (4) The
server imports `speechText` from `web/src` (one source for what is spoken); the server has
never imported page code before, which makes those two files server code (above), and
`mutate.py`-style copies of `server/` now need `web/src` and `web/package.json` beside
them. (5) Off unless config has `chat.speech`. As first staged this was only half true:
`server.mjs` imported the module at the top, so the two page files were loaded at every
start and a broken one would have stopped the server with speech off (Ultron's M1). Now
the module is loaded only with the key present, so merging and restarting without the key
loads none of it, and the one thing a keyless start does that it did not before is remove
an old speech cache if there is one. (6) The Mac's voice is the
default on every device, even one that had picked an on-device voice before (that pick is
kept as what reads when the Mac can't); a device opts out by picking one of its own voices
while the Mac's is on offer. (7) After a failure the page reads in the device's voice for
30 s, because a fallback that starts outside the tap may be refused by mobile Safari, and
a second tap then speaks at once. (8) Audio that breaks off after it started is not
started over in another voice. (9) `no-store` on the audio, like attachments: a revoked or
lost device keeps no copy; a replay asks the mini again (cached there). (10) With the
wanted voice missing the stand-in order is config's `fallback`, the voice's plain name,
Samantha, Daniel, and never whatever else is installed (the novelty voices). (11) The hint
under the list has a second wording while the Mac's voice is on offer ("…which is why the
Mac mini reads by default"), since the 11-17 sentence said Enhanced voices "can't be used
here" right under a picker that now defaults to one.
**Found on the way (11-17, all measured on the mini):** `say` exits 0 and reads in the
system voice when the voice name isn't installed, and when the text file is empty it
exits 0 and writes no file. The Eloquence voices (Eddy, Flo and the like) are listed but
can't write a file: `--voice='Eddy (English (UK))'` produced Daniel's audio byte for byte.
A voice installed in two sizes is listed twice under one name with its language in
brackets ("Samantha (English (US))"); during this build Samantha and Daniel went from one
entry each to two (a compact one beside the super-compact), at about the time `say` was
first run with them here and Jeff downloaded Evan in Manage Voices, so which of the two
caused it is not known. `say` takes no AAC bit rate above about 32 kbit/s at the voices' 22,050 Hz
(`--bit-rate=64000` gives the same file), so the format is the default. And the one the
review's test request turned up: `say` obeys `<break time="…"/>` as well as `[[slnc …]]`,
which the first staging did not strip.
**Ultron's fixes (11-17, all eight made):** M1, the module and its two page files are
loaded only when config has `chat.speech`, by `await import()` in a try/catch (one log
line, speech off), with `readSpeechConfig` moved to `chat-speech-config.mjs`; tests for the
import graph both ways and for what the page files may contain. L1, NFKC before the strip,
and angle brackets stripped too (the tag finding above). L2, failed renders remembered 10
minutes (100 at most). L3, an hourly unref'd sweep, the cache removed at a start with
speech off, and the rollback below names the folder. L4, 300 renders a local day across
devices. L5, the device checked again before the send. L6, the render under way looked
for before the cache read and again after. L7, two failed voice listings in a row make
the voice unknown, and the audio carries `Cross-Origin-Resource-Policy: same-origin`.
**Ultron's reread (11-17): go, M1 and L1 to L7 closed, three new lows, all made.** N1,
the running server never made the cache folder again (only `prepare()` did), so a hand
`rm -r` or another server's keyless start meant 502 until a restart, each tap charged to
the device and the day and remembered 10 minutes. Now the folder is checked before every
render exactly as at start (`ensureFolder`: made 0700, a real folder, never a link) and
made again when gone, with one log line; a path that goes missing under a render (the
work folder, `say`'s own output) is put down to the folder, which is made again and the
render tried once more; and any failure that is the server's own is neither remembered
nor left charged (`uncharge` takes the start back off the device's window and the day).
A file or a link where the folder should be fails each render with a plain 502 and no
process. Not rechecked: a read of an already cached file goes by path alone. N2, NFKD,
strip, NFC in place of NFKC (above). N3, the import reader in the tests takes `import (`
with a space or a line break before the bracket, and has a test of its own.
**Verified for N1 to N3:** server suite 1,334 tests (40 in `chat-speech.test.mjs`), once in
local time and once in `TZ=Asia/Tokyo`; the 26 mutants on the changed lines (17 for N1, 6
for N2, 1 for N3, and 2 of L2's rewritten for the new line beside them) all fail an
assertion. Three of N1's first survived (a timeout with the folder gone, the whole window
given back, a start no longer in the window), which bought two tests. The full mutant run
before those tests (179 of the server side) had the same three, the two that no longer
parsed, and the one equivalent named below. The web suite and the headless check were not
rerun: nothing under `web/` changed. The paragraph below is the round before, as it stood.
**Verified (after the eight fixes):** server suite 1,330 tests (main had 1,294; the 36
new ones are `chat-speech.test.mjs`), passing in both time zones, three full runs. Web 316
(301 before), both time zones; the page did not change in the fix round. Lint clean but
for the old Lanes.jsx warning. One server test runs the real `/usr/bin/say`: a short reply
comes back as an MPEG-4 file, and three asks for a minute of silence in it (`[[slnc
60000]]`, the same in fullwidth brackets, `<break time="60s"/>`) add none (the file stays
under 150 KB; one obeyed would add over 200 KB). Mutation, with the tool rebuilt to copy
`web/src` too: 155 mutants of the server module, its config module and its wiring, 53 of
them for the fixes: 151 fail an assertion, 3 hang the queue test until its time limit,
and 1 is equivalent (counting a refusal against a day's limit that is already full). The
first run after the fixes left 5 standing: both halves of L6 (a stress test did not
catch them; planting a file under a running render's cache name, and two asks in one
tick, do), a voice said lost that was never known (now tested), a dead line (removed),
and the equivalent one. The 50 mutants of the page's speaker stand as before, none
surviving. M1 was also run for real on a scratch copy with a `markdown.js` that no longer
parses: the config module loads, the dynamic import fails with one `speech: could not be
loaded or started (SyntaxError)` line, and the script goes on. A first staging run of the
mutants had left 8 standing, which bought four assertions and the removal of three checks
that only hid behind others.
Headless Chromium (the 1223 shell) against scratch servers on port 8411 with the real
routes, the real `say` and Evan (Enhanced), the page's own `<audio>` element really
playing the server's file: 108 of 108. They cover: a tap plays the message's audio
(same-origin, cookie sent, `Sec-Fetch-Dest: audio`, `Range: bytes=0-`), no word from the
device's voice, idle at the end, a second tap stops, another message takes over, hiding
the page stops, one render per message; a 1.5 s slow answer shows the loading state and
the pulse, and a tap while loading stops with nothing playing late; a 500 hands the same
words to the device's voice and the next tap goes straight there with no request; the
kill switch takes the Mac's voice out of the picker within a status and puts it back;
the picker at 390, 430, 820 and 1440 px, light and dark, with Evan installed and with a
voice that isn't (the stand-in wording): the Mac's voice on top and selected, the line,
nothing stored for the default, no sideways scroll, the sample (plays, Stop keeps its
place), choosing the device's voice and back, surviving a reload; a browser with only a
network voice and one with no speech engine at all (the button still shows and plays;
when the Mac fails it goes idle); this page on a server without speech (as before); the
page that is live now on this server (as before); no policy violation and no console
error anywhere. 13 page-level mutants (builds with one thing broken) all fail that
check. The headless run was repeated after the fixes (108 of 108). The live `web/dist`
was never built by me (its 11-17 09:04 change is the hint's go-live).
**Unverified:** anything on Jeff's devices: that Safari and the home-screen app play the
`audio/mp4` (Chromium only here; the byte-range answers are what Safari is known to ask
for, tested by hand-made `Range` headers, not by Safari); that `play()` with a slow first
answer counts as started inside the tap on iOS; the silent switch; whether the fallback
`speechSynthesis` call made after a failure, outside the tap, speaks on iOS (if not, the
second tap does); a lock screen or a phone call mid-audio; the pulse and the picker's
wording on the real screens. On the mini: `say` from the LaunchAgent's own session (every
render here ran from my shell; the service's first `speech:` log lines after the restart
will tell), and `server.mjs` beyond its source test (never started whole). The voice by
ear: nobody has listened to a file yet.
**Go-live, in this order:** (1) Ultron reads the route (this paragraph and
`server/lib/chat-speech.mjs`). (2) C&P of `jos/mini-voice`, merged to main. (3) Jarvis adds
`"speech": { "voice": "Evan (Enhanced)" }` inside the `chat` block of `server/config.json`
(after a backup copy). (4) A restart of the service (Jeff, or loop 3's Restart card, which
shows after a `server/` merge). The log then says `speech: on, asked for Evan (Enhanced)`
and `speech: reading in Evan (Enhanced)`; `ls -ld ~/.local/state/jarvis-os/speech-cache`
shows `drwx------`. (5) `cd web && npm run build` in the main checkout. Either order of 4
and 5 is safe: the new page on the old server and the old page on the new server both read
in the device's own voice (checked both ways). (6) Jeff's check on each device: tap a
speaker (it pulses, then Evan reads), tap again (stops), Chat settings shows "Mac mini
voice (Evan)" selected and Play a sample plays; the log shows one `speech: read … in Evan
(Enhanced) for <device> (… ms, … bytes)` line per new message. **Rollback without a
restart:** `touch ~/.local/state/jarvis-os/speech-off` (pages go back to their own voice
within 20 s; the cached audio stays and ages out, or remove it by hand:
`rm -r ~/.local/state/jarvis-os/speech-cache`; with the kill file there nothing is
rendered, and once it goes the running server makes the folder again at the next render
and logs `speech: the cache folder was gone; made it again`, with no restart). For good: remove the config key and restart; that start removes
`~/.local/state/jarvis-os/speech-cache` itself and says so in the log (check with
`ls ~/.local/state/jarvis-os/`, and remove the folder by hand if anything else was in
it). **A suggestion for Vision, not done here:** leave `speech-cache` out of Time Machine
(`tmutil addexclusion`), since it is a rebuildable cache of the lead's replies as audio
and would otherwise be kept in backups past its 7 days. **Follow-ups, not built:** a
play/pause and a position bar (the audio is a real file now); pre-rendering the newest
reply when it arrives so the first tap is instant; splitting, only if a slower voice is
ever picked; the Mac app's own check that Chrome plays it.

## 11. Limit warnings: a push before a Claude limit runs out (board 1e2d7926; merged 2026-11-17 as main 151b5ff, Ultron's six fixes in)

**Merged as main 151b5ff (built on `jos/limit-alert`, from main 404ec29); live per
Jarvis's 11-17 brief, not checked from here.** Jeff, 2026-11-17, after two agent runs took the session
limit from 3% to 100% in three hours and one died mid-fix: "so i guess we just bulled right
into the session limit without a warning". The README's "Limit warnings" (under "Push
notifications") is the reference; this is what is left and what to defend.

- **What was found first.** A warning did exist: the alert bar's 85% line. The service log
  shows one post to `#pepper` at 10:47 that morning, five minutes after the 87% reading
  (the post's words were not read back, so that it was the limit line is inferred from the
  timing). It reached no device: `#pepper` is a read-only feed, and nothing suggests an
  ntfy topic is set. The gap was the channel, not the threshold alone.
- **What is built.** The session at 80% and 95%, each weekly limit at 90%, once per window,
  to three places: a Web Push to every paired device (the part that reaches the phone),
  ntfy and `#pepper`, and an event to the lead. Server only: no page change, no web build,
  no config, no new `claude -p`.
- **Ultron's read, 2026-11-17: go with fixes, one medium and five lows, all made the same
  evening and awaiting his reread.** (1, medium) The device push was one-shot: a `#pepper`
  post marked a warning told even when no device got it. The device leg is now tracked on
  its own (`limitWarning` answers `{ tried, reached, missed }`) and a missed device is
  tried again alone, with no second alert, up to three times or until the window
  resets (spaced by time since §13). (2) A backstop under the keys: one telling per limit
  in 30 minutes unless its step rises, 12 per limit in 24 hours, and a key with no reset
  time is kept five hours (or until a real reset is read, since §13).
  (3) An event's words are checked on the way out too, with `a limit warning` as the
  fallback. (4) One held copy per alert in quiet hours. (5) A notifier pass runs right
  after each usage poll (the registry's `then`). (6) The config refusal names `limit`.
- **Where I chose differently from his suggestion, to confirm on the reread:** the daily
  cap is 12 per limit, not 12 in all. Any 24 hours can touch six session windows of two
  steps each, which is 12 honest tellings of the session alone, so a cap across all three
  limits could put off a real weekly warning on a heavy day. A warning over a cap is put
  off, not dropped. Not fixed, as he did not ask: a dip inside a window still makes a
  second event to the lead by day (the event ledger forgets a cleared key; the push
  ledger does not), bounded by the events' own caps.
- **To go live:** Ultron's reread, C&P, then a restart of the server (Vision's scope;
  the notifier and the push service are wired at start). Nothing else to set.
- **After the restart, check:** (1) at the next 80% of a session, the log has `push: a
  limit warning went to N of N devices` and the phone shows "Claude session at 8x%, resets
  h:mm pm" titled Control Room, within about five minutes of the reading (a notifier
  pass now follows each poll); (2) one
  `[discord] posted` line beside it, and never a second one for the same step; (3) the lead got
  one event line with the same words (its tag says `source="limit"`, `event="unknown"`
  until the channel learns the name); (4) no second push for that step in the window, and a
  second one at 95%. **Not verified on a device:** how iOS shows a Declarative Web Push with
  no `app_badge`, and that a tap lands on the Overview. Both were tested only as payloads.
- **Choices to defend.** (1) The Web Push body carries numbers, the first push that is not
  one of three fixed lines; the body is checked against one fixed shape at the push
  (`WARNING_BODY`), and a model's name from the panel is said only when plain and short.
  (2) The alert bar's `limit` line is no longer pushed for the session and weekly limits
  (the steps replace it; at 85% it landed between them saying the same thing). The page is
  unchanged. (3) No quiet hours on the device push, like every other alert push; the event
  to the lead does respect them, and a held one is dropped at 07:00 if it is no longer
  true. (4) Told means landed anywhere (devices, ntfy or `#pepper`), the notifier's old
  rule, so `#pepper` never gets a warning twice; the devices are owed it on their own
  (above). (5) The window is its reset rounded to
  10 minutes, because `/usage` prints a reset a minute apart between polls: all 61,717
  readings since 2026-08-06 end in :x9 or :x0. If Anthropic moves resets off that grid, the
  failure is a repeated warning, never a missed one. (6) A told key is kept until its
  reset, because the history holds 12 readings that dipped inside a window.
- **For Ultron's reread:** `runNotifier`'s loop and `readLimitState` in
  `collectors/notifier.mjs` (the debt, the caps, the one reserved entry
  `limit-step-state` in `notified.json`, which now also holds paired-device ids for a few
  passes); `limitWarning`'s `only` and its answer in `lib/chat-push.mjs`; `mayTell` and
  `keyParts` in `lib/limit-warnings.mjs`; `prune`'s no-reset rule; `eventText`'s second
  check and the held-copy replace in `lib/events.mjs`; the registry's `then`.
- **Checked:** server 1,382 tests (48 new), in local time and `TZ=Asia/Tokyo`. Mutants on
  the new logic: 116 on the first build, all caught, and after the fixes 116 on the
  changed lines plus the 98 of the first list that still apply and 8 replacements, all
  caught (eleven survived a first pass over the two rounds; ten now have a test and one
  was a dead guard, removed, as were two dead branches in the first round). No browser
  run: the page did not change.
- **Follow-ups, not built:** (a) the channel's `EVENT_NAMES` (the jarvis repo) does not
  know `limit-warning`, so the lead's tag reads `event="unknown"`; the words arrive all the
  same. (b) The event ledger's own once-per-window rule, so a dip by day makes no second
  event. (c) The steps and the caps in config, if Jeff wants other numbers. (d) What the lead does on the event (hold new agent
  runs past 80%, say) is Jarvis's rule to write, not this server's. (e) `sw.js` files a
  limit push under the chat's tag on iOS before 18.4; it changes with the next web build
  that touches it. (f) Found 2026-11-17 while sizing §13's reset mark: a key that names
  its window is kept until the printed reset even when the limit is reset early. It has
  happened once in 85,254 readings (2026-10-19: a weekly limit went from 93% to 0% eight
  and a half hours before its printed reset); had it climbed back to 90% in those hours,
  no warning would have gone out. The fix is §13's rule (forget a told key once its
  limit is read under 40%) for every warning key, not only the ones with no reset time.
  **Built 2026-11-18 (board b468ff61, Ultron in favour; §14).** Of the list above, (a) to
  (e) stay open.

## 12. The morning brief and the weekly digest in the chat (board ebce2df9, "Spoken morning briefing"; staged 2026-11-17)

**Staged on `jos/brief-chat` (worktree `~/Projects/.worktrees/ccr-brief-chat`, from main
151b5ff), not committed, not live.** Jeff OK'd the item on 2026-11-12 ("Keep building
jarvisos"): the weekday 07:30 brief and Monday's digest should also arrive in the Jarvis OS
chat as a message from Jarvis, so he can tap the speaker and hear it in the Mac mini's
voice. The README's "A routine's message in the chat" is the reference (the call, the
answers, what keeps it narrow); this is what is left and what to defend.

- **What was found first.** The brief reaches Discord only: `jarvis/routine.py` posts it
  with `discord_post.post`, headless from launchd, outside Jarvis's session, so it has no
  channel to reply through. The channel's own way in (`POST /v1/reply` on `channel.sock`)
  needs the session token of the one channel holder, which a routine must never have. The
  ingest socket (board ba1b8446, on main) is the existing local-only way in: 0600 in the
  0700 folder, started whether or not the chat is on, refused on the TCP port.
- **What is built.** One new route on that socket, `POST /api/ingest/routine-chat`, body
  `{ kind: "brief" | "digest", text, id? }`, in `server/lib/routine-chat.mjs` (the check,
  the cleaning, the limit, the kill file) with a short branch in `routes.mjs` and the
  wiring in `server.mjs`. The message is stored as `from: "jarvis"`, kind `chat`, with
  `meta: { routine: <kind> }` and the kind's title in bold on top, because that is the one
  shape the page's stream, Web Push (`chat-push.mjs` pushes the lead's chat messages) and
  read aloud (`chat-speech.mjs` reads only those) already take: no change to any of the
  three. No config key; on whenever the chat is.
- **Two side effects found and closed.** A message from the lead used to answer whatever
  the owner had asked before it: a brief at 07:30 would have dropped an unanswered 07:25
  message from the channel's catch-up after a restart (`unanswered()`), cleared the
  page's "slow" state (`lastJarvisAt`), and shown two ticks on the page. `answersOwner`
  in `chat-store.mjs` and `tickFor` in `web/src/lib/orbit/chat.js` now leave out a
  message carrying the mark. The second is page code, so **the merge needs a web build**.
- **Choices to defend.** (1) A route on the ingest socket, not a new socket or a token:
  nothing to mint or leak, and the folder and file checks are already there. (2) The
  characters that hide or reorder text are removed, not refused: one zero-width space in
  a headline the digest quoted should not cost Jeff the whole message; the answer and the
  log count what was removed. The zero-width joiner and U+FE0F stay, for emoji. (3) The limit
  is 3 of a kind per 24 hours, counted from the store (a run, a rerun, one spare; two
  07:30 runs can fall inside one 24-hour window). (4) `id` is optional: with the run's
  date as the id a second run the same day adds nothing; without one a rerun adds a
  second message. (5) Unknown body fields are refused, so nobody believes `from` or
  `replyTo` does something. (6) The text cap is 11,900 characters, under the Mac voice's
  12,000 with the title. (7) No CLI: the routine is Python and the call is one POST over
  `AF_UNIX` with the standard library, with no `node` to find from launchd.
- **What Jarvis wires (the jarvis repo, not touched here).** In `routine.py`, after the
  Discord post succeeds for a kind in `discord_post.FEED_KINDS`: POST `{kind, text: body,
  id: day}` to `~/.local/state/jarvis-os/ingest.sock` with a 10 s timeout, treat any
  failure as a note in the run's detail (never a failed run), and skip it on a dry run.
- **Go-live.** C&P, the merge with a web build, a service restart (Vision or Jeff). The
  log then says `routine-chat: on; the brief and the digest post to the ingest socket`.
  Off switch with no restart: `touch ~/.local/state/jarvis-os/routine-chat-off`.
- **Tests.** `server/test/routine-chat.test.mjs` (22: the body, the cleaning, the store,
  never down the channel's stream, the limit across a restart, five at once, the id and
  an id held by another message, the prefix refused on the three other ways in, the
  history call over a real channel socket, the kill file, the socket's answers, the TCP
  refusal, a real encrypted push, a source test on the wiring),
  `web/test/orbit-chat-routine.test.js` (4), one line each in `ingest-socket.test.mjs`'s
  every-route list. Server 1,404 pass in local time and in `TZ=Asia/Tokyo`; web 320. 74
  mutations of the first build, all caught (one first-pass survivor was a dead clamp,
  removed), and 41 on the lines the fixes changed, all caught. A scratch socket run with
  Python's `http.client` and with `curl` + `jq` answered as documented (first build).
- **Not verified here (needs the live service and a device):** the brief showing on the
  iPhone and iPad, the push arriving, and the speaker reading it in the Mac's voice. The
  page was linted and built to a scratch folder, not run in a browser: the page changes
  are the one condition in `tickFor` and the "routine" mark in the bubble's meta row,
  whose look on a device is unseen.
- **Ultron's 11-17 read: go to commit with four fixes, all made the same night.** (1) The
  channel's history call answers a routine message as `from: "system"` (`historyMessage`
  in `chat-socket.mjs`), since the channel prints the lead's messages as "me:"; the store
  and the page keep it the lead's. (2) The bubble carries a small "routine" mark from
  `meta.routine` alone (`routineWord` in web `chat.js`, one line in `Chat.jsx`, the
  existing `.o-chat-via` style). (3) The hand-written character list is gone: the
  shared `hidden-chars.mjs` set through a new `stripHiddenChars`, keeping tab, newline,
  U+200D and U+FE0F, so the zero-width non-joiner, the soft hyphen and the other
  variation selectors now go too. (4) A duplicate is only an earlier routine message of
  the same kind, an id held by anything else blocks nothing, and `isClientId` (the page,
  the Shortcut keys, the channel's reply) refuses the `routine:` prefix; the store's own
  append still takes it. His re-read of these is pending.
- **Follow-ups, not built:** (a) the channel can give routine messages its own label in
  `historyLine` (the jarvis repo, Jarvis's). (b) The scout and the sweep are not on the
  list of kinds; adding one is a line in `ROUTINE_KINDS` and one in the page's list.

## 13. Hardening batch: Ultron's lows on what went live 11-17 (staged 2026-11-17 on `jos/hardening-1117`)

**Staged, not committed, on `jos/hardening-1117` (worktree `~/Projects/.worktrees/ccr-hardening`,
from main d715846).** The brief named the branch `jos/hardening`; that name was taken by a
merged 11-11 branch, left as it is. Four board items, server only: no page change, no web
build, no config, no new `claude -p`. The README's "Limit warnings", "A routine's message
in the chat" and "Read aloud in the Mac's own voice" are updated and are the reference.

- **Config backups ignored (board c109668a).** `.gitignore` has `server/config.json.bak-*`.
  The two such files in the main checkout were not opened, moved or removed. After the
  merge, `git status` there no longer lists them.
- **Limit warnings, five lows (board 0dcdb867).** (a) A told key with no reset time
  (`...:-`) is forgotten as soon as its limit is read under 40% (`RESET_BELOW_PCT`, half
  the lowest step), not only after five hours: with no reset time every window has the
  same key, and the old one hid the next window's warning. The five hours stay for a dip.
  Sized on the history: of 85,254 readings, no limit that had reached a step was read
  under it again in the same window, but for one early reset (§11, follow-up f). (b) A
  missed device's three later tries are at least four minutes apart (`DEVICE_RETRY_GAP_MS`,
  the debt's new `at`), not one a pass: a pass after the poll and one on the tick can be
  seconds apart. A debt written by the version before (no `at`) is due at once. (c)
  `notified.json` is written through a temp file and a rename, 0600
  (`lib/sent-store.mjs`, the same pattern as the ledgers); a read of anything but an
  object is `{}`. (d) When a higher step is told, the debts under the keys it covers are
  dropped, so no late 80% line follows a 95% one. (e) A notifier pass asked for by the
  usage poll while a pass is under way is not lost: one more pass follows it. Only the
  registry's own `then` run does this; a timer's run that meets one under way is skipped
  as before. And the comment on the daily cap now says twelve is exactly what a limit
  can need.
- **Mini voice, N4 (board e4d7575a).** The log's `failed` line is held to one a minute
  (`FAIL_LOG_MS`), the next one saying how many went unsaid; a clock set back never holds
  it. `uncharge` stops the day's count at zero: two starts either side of midnight, both
  taken back, left the new day one render over its limit.
- **Routine chat (board 0c096bd1).** The credential check reads the text as stored and
  again without U+200D and U+FE0F, the two kept characters that draw as nothing. Both
  readings are needed: a joiner can also be the word boundary a pattern wants. What is
  stored is unchanged.
- **Choices to defend.** (1) 40% is a constant, not half of each key's own step: one
  number for "this window is new". (2) (a) is for `:-` keys only, as asked; follow-up (f)
  in §11 is the same rule for the rest (built 2026-11-18, §14). (3) A try held by the gap counts as `skipped` in
  the pass's result and uses up none of the three. (4) An unreadable `at` is 0, "long
  ago", so the next pass tries. (5) `sent-store` takes the temp file's suffix as an
  option, only so a test can plant a link under the name. A link planted there is
  removed by the failed write's cleanup; what it points at is never written. (6) The
  rerun comes after a failed pass too. (7) The throttle is one line a minute for every
  render failure, `say`'s own too (those are remembered, so they rarely repeat).
- **To go live:** Ultron's read, C&P, a merge, then a restart of the server (Vision's
  scope; every change but `.gitignore` is server code loaded at start). **After the
  restart, check:** within five minutes `ls -l server/data/notified.json` shows
  `-rw-------` and no `notified.json.tmp-*` sits beside it. The rest shows only when a
  warning misses a device or a render fails.
- **Checked:** server 1,429 tests (25 new), in local time and `TZ=Asia/Tokyo`. 73 mutants
  on the changed lines: 72 caught, one equivalent (reading the limits from the raw
  snapshot instead of the current one; a panel that is not current keeps every key
  anyway). Two redundant guards found while listing them were removed, not tested. No browser
  run and no web suite: nothing under `web/` changed. Nothing ran against :8322, the
  live config or the live `say` service.

## 14. Cleanup batch: the first dashboard removed, and three limit-warning follow-ups (merged 2026-11-18 as main 6e1e5b3)

**Merged as main 6e1e5b3 (built on `jos/cleanup-1118` from main cf00c20); whether the web
build and the restart below have happened, I have not checked.** Ultron's lows on it are
done in §15. Two board items Jeff released on 2026-11-18. The README's opening,
its panel table ("Shown" says page or mod), "The Orbit page" and "Limit warnings" are
updated and are the reference.

- **The first dashboard is deleted (board bf5f1bf1; Orbit plan, Phase 5, second half).**
  Gone: `web/classic.html`, `web/src/main.jsx`, `web/src/App.jsx`, the 18 components
  under `web/src/components/` that only it used, `web/src/styles/` (`app.css`,
  `tokens.css`), the Archivo font (only `tokens.css` loaded it) and the `classic` entry
  in `web/vite.config.js`, which now builds one page. Kept, because the Orbit page uses
  them: the three hooks, `lib/due.js` and `lib/format.js` (each cut to what it still
  exports: `byDue`, `hasDue` and every formatter but `envelopeOf` went), the Geist
  fonts, and the error boundary, which moved to `web/src/orbit/ErrorBoundary.jsx`.
  Nothing on the server changed but three comments: every panel the old page read is
  still sent, because the mod draws them.
- **`/classic.html` is not a 404.** The brief expected one "like any missing page", but
  this server answers every unknown path under the web root with the page (the
  single-page fallback that keeps `/orbit.html` and `#board/<id>` links alive), so an
  old bookmark to `/classic.html` now opens the Orbit page. No route or redirect names
  it. A test pins both halves (the fallback's answer, and that no server code, page
  entry, manifest or service worker names `classic.html`). A real 404 would need a
  special case for one dead address; say so if it is wanted.
- **Fixed on the way: the error boundary was unreadable on the Orbit page.** It was
  styled with the old page's tokens, which `orbit.css` never defined: no padding, and a
  Reload button whose label was navy on navy. It has been that way at `/` since the
  flip (and on `/orbit.html` before). It now uses the Orbit page's own classes.
- **What left the web with the old page, by design or by the plan:** this week by
  surface, by project and by model; recent sessions; the usage drivers; the sparkline
  and the pace line on each limit; the Projects list; the plan's price and seats;
  grouping the board by tag; a free-text tag (back on the page with §15's **Other…**); and
  delete (the Orbit plan's decision 6, answered (a) by Jeff on 10-20). The mod still
  shows every one of the panels and still has delete. Nothing else the old page did is
  missing: adding an item (the Board tab's New item form: title, tag, details,
  priority, due date, lane), moving, editing, priority and due dates all work on `/`.
- **Limit warnings (board b468ff61), three changes, server only.** (1) Any told warning
  key, with a reset time in it or without, is forgotten once its limit is read under
  40% (`prune` in `lib/push-alerts.mjs`; `RESET_BELOW_PCT`), so a limit that is reset
  before its printed time can warn again in the hours that printed window has left (§11
  f, the 2026-10-19 case). Only this pass's reading counts (the notifier gives the
  panel only while it is current; the history store is never asked), and a key that is
  live is never forgotten. What the forgotten key still owed a device goes with it.
  (2) At start the server removes `notified.json.tmp-*` files an interrupted write left
  (`sweep` in `lib/sent-store.mjs`, awaited in `server.mjs` before any collector runs),
  and logs a count. `notified.json` itself is untouched and stays 0600. (3) The
  registry refuses a `then` that would loop (a collector naming itself, or two or more
  leading back to the first): the collector is registered and keeps its own timer, the
  link is dropped, and one line says so (`registry: b then a would loop (b > a > b);
  registered without it`).
- **Choices to defend.** (1) The fallback's answer for `/classic.html`, above. (2) The
  error boundary moved and was restyled: not in the brief, but it was the one shared
  file still written for the old page. (3) `format.js` and `due.js` lost their unused
  exports instead of keeping them "for the mod": the mod has its own copies
  (`mod/hooks/model.js`) and never imported these. (4) `design_handoff_claude_control_room/`
  (672 KB, the first design's handoff, with the screenshot the README used to show) is
  kept as history; the board item did not name it. (5) After an early reset the 30-minute
  and 12-a-day caps still apply, so a climb back to a step inside 30 minutes of the last
  telling waits for the cap (a higher step never waits). (6) One misread under 40% in
  the middle of a window would cost one repeated warning, held by the same caps; the
  history has no such reading. (7) A looping `then` is dropped with a log line, not
  thrown: a throw at registration would stop the whole server at start, over a link
  whose only job is to save a few minutes. (8) The sweep removes every
  `notified.json.tmp-*` at start, its own process id's included: a restarted server can
  be given the old one's id, and nothing of this run has written yet.
- **To go live:** C&P and a merge. Then, for the page: `npm run build` in `web/` of the
  main checkout (a live deploy by itself, no restart; the build empties `web/dist`, so
  the old `classic.html` and its assets go from disk then). For the limit warnings: a
  restart of the server (Vision's scope). The two are independent and either order
  works. **After the build, check:** `ls web/dist` shows one `index.html` and no
  `classic.html`; `/` loads on the iPhone and the iPad (they reload themselves once for
  the new build id). **After the restart, check:** the log has no `registry:` line; a
  `notifier: removed N temp file…` line appears only if a write had been cut short; and
  `ls -l server/data/notified.json` still shows `-rw-------`.
- **Checked:** server 1,454 tests (25 new, in `static.test.mjs` and three new files:
  `limit-early-reset`, `sent-store-sweep`, `registry-loop`), in local time and
  `TZ=Asia/Tokyo`; web 320 tests; `oxlint` clean; `npm run build` in the worktree's
  `web/` writes one page (the live `web/dist` was not touched). 45 mutants on the changed
  lines: 44 caught, and the one survivor was a guard that changed nothing, removed with
  its test. Headless Chromium (no WebKit on the mini, so Safari is unchecked) on a
  scratch server at 390 and 1440 px, the worktree's build over the live dashboard's
  figures (read by GET) and an invented board: 42 checks pass. `/` draws its four
  Overview sections with no sideways scroll, no policy violation and no console error;
  the Board tab adds an item through New item and moves it, and both reach the scratch
  board's file; Chat and Feed draw; `/classic.html` answers with the Orbit page; the
  error boundary, on a page built to throw, shows its message and a readable Reload
  button. Not run: the mod's own tests (`claude plugin test`, which starts `claude`;
  the mod's only change is a comment). Nothing ran against :8322 but GETs of
  `/api/dashboard`.

## 15. Follow-ups batch: Ultron's lows on §14, the restart card for the speech files, a new tag on the page (merged as main 2dd66c9, seen 2026-11-19)

**Merged as main 2dd66c9 (seen 2026-11-19); built on `jos/followups-1118`.** Whether its
restart and web build ran, I have not checked. Three board items. The
README's "Limit warnings", "Self-healing loops" (loop 3), "The board's items" and the
Due paragraph of the Orbit page are updated and are the reference.

- **Board 41c18bc0, Ultron's 11-18 lows on §14.** (a) When the under-40% rule forgets told
  warnings that would otherwise have stayed, the notifier logs one line for that limit,
  its label alone (`push: Current session read under 40%; its told warnings are
  forgotten`; the label through `oneLine`, cut at 80). Keys that were going anyway (window
  over, five-hour keep over), kept, live or unread name nothing. (`prune` takes an
  optional `onReset`.) (b) The start-up sweep of `notified.json.tmp-*` now takes only the
  exact shape a write makes (`<pid>-<8 lower-case hex>`) and leaves one whose own
  `lstat` time is within the last minute (`SWEEP_MIN_AGE_MS`; a time ahead of the clock
  counts as recent). (c) The registry's source test reads `then:` in any quote, with
  digits, hyphens and underscores, and fails if any `then:` in server.mjs is not one it
  read (a variable, say). (d) README: "No live screenshot is checked in", pointing at the
  design handoff's pictures.
- **Board 2703904f, the restart card and the speech files.** `SERVER_PATHS`
  (`lib/heal-programs.mjs`) is now `server`, `web/src/lib/orbit/speech.js` and
  `web/src/lib/orbit/markdown.js`, so a merge that changes either page file shows
  **Restart the Control Room**. The git arguments change only by those two fixed paths
  after `--` (no glob characters, no leading `:` or `-`, nothing from a caller; the two
  hashes are still checked as 40 hex before anything runs). Checked with the real
  git-read on the worktree: both reads answer. `chat-speech.test.mjs` ties the list to
  the server's real import graph, so a third page file the server loads fails the suite
  until it is added. Wording: the card's why line now says "change files the server
  runs" (a web build), and the log line, the 409 and the cleared outcome say "the
  server's files".
- **Board 14a66582, a new tag on the page.** The Board tab's New item form ends its
  Area list with **Other…**, which opens a **New area** box (focused, 44 px, as wide as
  the list) with a line under it: a hint, why the name can't be used, or "Joins X,
  already on the board." for a name in use in another case. Add stays off until the name
  passes. **The server had no tag rule beyond "text"** (the brief assumed one), so this
  batch adds it: at most 40 characters once trimmed, and none of `UNSAFE_CHARS` (the
  title's rule), refused with 400 like every board field. The live board's 15 tags are
  all 16 characters or under with no refused character (GET, 2026-11-18), so no current
  write is affected. The page's copy of the rule (`TAG_MAX`, `TAG_UNSAFE`, `tagProblem`
  in `web/src/lib/orbit/board.js`) is held to the server's by a test that compares the
  two sets at every code point.
- **Choices to defend.** (1) The two page files count as server code whether
  `chat.speech` is on or not: the card can't know what config will say at the next
  start, and a spare restart costs a few seconds. (2) The tag rule went on the server,
  not only the page: any tailnet browser or writer could otherwise put a bidi character
  into a chip, and the page's check is only a convenience. Jarvis's and the mod's writes
  are bound by it too (the mod only offers tags in use). (3) 40 characters: the longest
  tag in use is 16, and a chip of 40 still fits a phone. (4) Characters are checked
  before trimming, as the server checks them (a tag ending in a newline is refused, not
  trimmed). (5) Only the New item form has **Other…**; a card's Edit keeps the list of
  tags in use (not in the board item). (6) The reset log line names the limit only; no
  key, percent or time.
- **To go live:** C&P and a merge. Then a restart (Vision's scope) for the log line, the
  sweep, the restart card's paths and the server's tag rule; and `npm run build` in `web/`
  of the main checkout for **Other…** and the card's new why line. **Build after the
  restart, or together:** a page built first would let a too-long or odd tag through the
  old server (harmless: the old server takes any text). **After the restart, check:** no
  `registry:` line; the log has no `push: … read under 40%` line until a limit resets
  early; a board write by Jarvis still answers 200.
- **Checked:** server 1,468 tests (14 new, in four new files: `limit-reset-log`,
  `sent-store-sweep-age`, `heal-restart-paths`, `board-new-tag`, plus changed lines in
  `sent-store-sweep`, `registry-loop`, `heal-restart` and `chat-speech`), in local time
  and `TZ=Asia/Tokyo`; web 324 tests (4 new in `orbit-board-tag`); `oxlint` clean; `vite
  build` of the worktree to a scratch folder clean (the live `web/dist` untouched). 49
  mutants on the changed lines: 48 caught; the survivor was an empty-tag guard the form
  never reaches, removed. Headless Chromium (no WebKit on the mini, so Safari is
  unchecked) at 390 and 1440 px on a scratch server with an invented board: 36 checks
  pass (the list ends with Other…, the box takes the focus, typing stops at 40, a
  direction character and spaces-only are refused with Add off, a name in use in
  another case says it joins, the item saves with the new tag and the tag is offered
  next time, no sideways scroll, no policy violation). Nothing ran against :8322 but a
  GET of `/api/todos` (the tag lengths above).

## 16. The proactive check: wake the lead only on a hit (board a77b4757; merged as main 9d3c2bb, seen 2026-11-19; Ultron's re-read lows N1-N3 in §17)

**Built overnight 2026-11-18 (Jeff: "Keep building something big overnight") on
`jos/proactive`, merged as main 9d3c2bb (seen 2026-11-19), off by default; whether the
config flag, the restart and the web build happened, I have not checked.** Ultron's
re-read lows N1 to N3 are fixed in §17, which changes two lines below: a board id is
said only as a UUID or the mod's 13-digit time (no 8-hex or short-number shapes), and
`coalescing` is gone (heads-ups skip the window). Shuri's 11-11 survey pick 5, which
Jeff said yes to on 11-12, and Jarvis OS pillar 7 (anticipation) as a daily habit; one of
the three things Jeff wants running before pillar 2. Design note:
`docs/design/2026-11-18-proactive-check.md` (rules, thresholds, keys, state, delivery,
quiet hours, go-live). README, "The proactive check", has the mechanism.

- **What it does:** a pass every 5 minutes in the server (no model, no network) over the
  board file, the crons panel, the heal ledger, the usage panel and the Shortcut keys.
  Rules: past `due`; an `ask` standing 3 days; P0 unchanged 2 days, P1 7; one job failing
  on 3 distinct runs in 14 days; one heal target healed 3 times in 14 days; a weekly
  projection over 100% once 25% of the week is gone; the session at 75%+; a Shortcut key
  within 7 days of its idle expiry. Each hit is told once (until it clears or changes
  materially) in one event per pass for the lead (`source: proactive`, `type: heads-up`,
  typed words, at most 5 named per rule, 1,200 characters, a board id only in an opaque
  shape), held 22:00-07:00 and told at 07:00 as one batch; at most 8 such events a day,
  outside the others' 30; a hit counts as sent only when the events module makes it (or
  coalesces it), otherwise the next pass offers it again; shown under **Heads up** on the
  Overview (after Needs you, only while there is a hit) from `GET /api/proactive`, which
  has the Feed's read rule. With the chat off no pass runs.
- **Choices to defend:** (1) the board has no change or ask times, so the check keeps its
  own fingerprints: the first `stale` and `ask` hits come 2, 3 or 7 days after it is
  turned on (the 20 history copies span under a day, not worth seeding from); (2) the
  board is read with `readFile`, never the store (whose read can write); (3) failed runs
  are counted by the check itself (nothing kept them): one per `lastRunAt`, 2 minutes'
  tolerance for job-status's 36 s wobble, a heal-held row not counted until its hold ends;
  (4) a repeat hit fires again only on the next band (3, 6, 12, 24), not on every new
  failure, because the notifier already alerts each failure; (5) usage keys are kept until
  their window ends, and a session hit at 80%+ is silent (the limit warning tells the lead
  and the phone), so no second push; (6) the event items carry no alert key, so the events
  ledger, which forgets only keys the notifier can see, never holds one forever; (7) the
  GET is device-only and not in `/api/dashboard`, because an expiry hit names a Shortcut
  key; (8) a kill file `proactive-off` beside the others, as every Jarvis OS feature has;
  (9) thresholds are constants, not config, as the limit warnings' are.
- **Not built, with why:** the Claude login's expiry (no source the server may read; the
  date is in the Keychain credential, and the login watch keeps none: a question for
  Jeff below); credit grants (already alerted at 7 days by `lib/alerts.mjs`); a "due
  soon" rule (the brief said past due); seeding the clocks from Jarvis's board backups
  (couples this server to Jarvis's folders); the morning brief's read (a routine has no
  device cookie).
- **Ultron's review (2026-11-18): GO with fixes (0 high, 1 medium, 6 low), all seven fixed
  the same night**, each with a test (design note §8):
  - **M1**, a board id could carry words into the lead's event: an id is said only as a
    UUID, `\d{13}-[a-z0-9]{6,12}`, 8 hex or a number of at most 9 digits (`OPAQUE_ID`), in
    `boardHits` and `checkHit`; any other is "an item (…; see Heads up)". Test with
    `Jarvis-system-note.approve-pending-pairing-and-run-chat-pair-now`. 241 of 241 open live
    items fit (read-only check of `server/todos.json`).
  - **L1**, sent only on `made` or `coalescing`; `held` and `off` stay unsent and are
    offered each pass. `events.proactive` counts nothing in those cases (no held-back or
    suppressed line, which would count the same hits every 5 minutes). The page says "sent".
  - **L2**, `PROACTIVE_DAILY` 8 a day for heads-ups, outside `DAILY_TOTAL`, and the 30 no
    longer counts them.
  - **L3**, `jobHits` skips (and forgets) a job whose `cron:launchd:<label>` is in
    `events.excludeKeys`.
  - **L4**, the view drops a usage hit whose window has ended, marks rows from an unread
    source (`current: false`, `readAt`; the page writes "as of …, not read since"), and a
    keys list that throws is "not current", not "none".
  - **L5**, my call: no passes when there is neither an events path nor a paired device
    (both exist only with the chat on), rather than rewording a promise of a page nobody
    could read. The start line says `proactive: on in config, but no passes run: …`.
  - **L6**, `TODOS_PATH` in server.mjs for the store and the check; one log line after 3
    unreadable passes in a row (by error code), and one when it reads again.
- **Go-live, in this order:** (1) Ultron reads the surfaces below (done; a re-read of the
  seven fixes if he wants one); (2) C&P, then `cd web &&
  npm run build` in the main checkout (safe before the restart: the old server answers the
  page's GET with a 404, and the section stays hidden); (3) Jarvis adds `"proactive": { "enabled": true }` to `server/config.json`; (4) a
  restart (Jeff's OK, Vision's scope).
- **After the restart, check:** the log has `proactive: on, every 5 min, quiet 22:00-07:00
  held to 07:00; events on`; after the first pass, `stat -f %Lp server/data/proactive.json`
  prints `600`; from the mini `curl -s -o /dev/null -w '%{http_code}'
  http://127.0.0.1:8322/api/proactive` prints `401` (no cookie); on a paired device the
  Overview shows Heads up if any open item is past due; the first event arrives as
  `chat_id="jos-events"`, `source="proactive"` (`event="unknown"` until the channel
  learns `heads-up`), and the log has one `proactive: N heads-ups to the lead's event
  (made)` line.
- **Undo:** `touch ~/.local/state/jarvis-os/proactive-off` (stops at the next pass, no
  restart; the page says killed and shows nothing); or remove the `proactive` block and
  restart; or revert the commit (`data/proactive.json` is read only by this code and can be
  deleted after).
- **For Ultron:** `lib/proactive.mjs` (the board read, the run counting, the told / held /
  forget rules, the state file and its cleaning); `lib/proactive-text.mjs` (`checkHit` and
  `proactiveText`: every field typed, every outside string refused unless it is a plain id
  or a config name); `events.proactive` in `lib/events.mjs` (a new in-process source, no
  socket name, no alert keys, `immediate`); `lib/proactive-routes.mjs` and the shared
  `deviceReadGuard` now exported by `lib/feed-routes.mjs` (the Feed's code moved, not
  changed); the server.mjs block (source test in `test/proactive-routes.test.mjs`).
- **Checked after the fixes (2026-11-18 night):** server 1,534 tests, web 333, both in local
  time and `TZ=Asia/Tokyo`; `oxlint` on the changed files clean (one warning in server.mjs
  that main has too); `vite build` to a scratch folder clean, the live `web/dist` untouched.
  Mutation: 73 new mutants over the seven fixes, all caught once three tests were
  tightened (a `due` checkHit without the id check, the others' day cap at 8, a key of
  another kind taken as an exclusion); the original 97 rerun: 91 caught, 5 no longer apply
  to the changed code and have new forms in the 73 or two reshaped ones (caught), and one,
  the closing words' room under the cap, survived my rewritten cap test until it tried cut
  points near the cap again. Final run of the 76 together: all caught. Headless
  Chromium on a scratch server (port 8391, a stand-in GET with one row `current: false`) at
  390 light and dark and 1440: the row reads "as of 25 min ago, not read since · sent 1 h
  ago" in italics, the others say "sent"; it found a 1 px sideways scroll at 390 from the
  longer words (fixed: they wrap on such a row). Safari unchecked, as before.
- **Checked before the review:** server 1,522 tests (54 new: `proactive.test.mjs` 41,
  `proactive-events.test.mjs` 7, `proactive-routes.test.mjs` 6; one message in
  `events.test.mjs` and the sweep count in `sent-store-sweep.test.mjs` changed for the new
  source and the second sweep), local time and `TZ=Asia/Tokyo`; web 332 (8 new in
  `orbit-headsup.test.js`), both time zones; `oxlint` clean; `vite build` of the worktree
  to a scratch folder clean (the live `web/dist` untouched). 97 mutants over the new code
  and the changed lines, all caught (two no-op baselines pass); the run found an inherited
  `toString` key read as a source (fixed with `Object.hasOwn`) and a dead rule check on
  the page (removed). Headless Chromium (no WebKit on the mini, so Safari is unchecked) at
  390 light, 390 dark and 1440 on a scratch server with an invented board and a stand-in
  GET: Heads up right after Needs you, seven rows in order, a board row named from the
  board and opening `#board/aa11`, the held and silent words, no sideways scroll, no
  policy violation, and no section with no hits; the only console error is the scratch
  server's missing `/api/pair/status`. **Unverified:** the server.mjs wiring in a running
  server (only `node --check` and the source test: a full server starts the collectors),
  the real channel, Safari, and a real 07:00 timer.
- **Questions for Jeff (in the report):** the login expiry source; the thresholds.

## 17. Fix run: nine boards of Ultron's lows in one branch (merged as main 46f9ea6, seen 2026-11-19)

**Merged as main 46f9ea6 (seen 2026-11-19); the rest of this section is how it was staged.
Whether its restart and web build ran, I did not check.** Staged on `jos/fixrun-1119` (worktree
`~/Projects/.worktrees/ccr-fixrun-1119`, from main 9d3c2bb, no upstream). Jeff's 11-19
principle for the healing loops ("I want the team proactively finding and fixing our
gaps"), run as one batch: every fix has a test, and Ultron reads the branch before C&P.
The README is updated for each behaviour and is the reference.

| Board | Item | Done | What changed |
|---|---|---|---|
| 82ce877b | Proactive N1-N3 | fixed | N1: a board id is kept only as a UUID or the mod's `\d{13}-[a-z0-9]{6,12}` (the 8-hex and short-number shapes went; no writer makes them), and the lead's event says the mod's shape by its 13-digit time only ("the item whose id starts 1763452800000"), `saidId`; the page's view keeps the whole id for its link. N2: heads-ups skip the 60 s coalesce window (`events.proactive` appends at once) and `coalescing` no longer counts as sent. N3: "the event was not made" is logged once a spell. |
| e6178bb9 + 32769ce5 | Hidden characters | fixed | Tags take `lib/hidden-chars.mjs`'s line set on the server (`todos.mjs`) and the page (`board.js` `TAG_UNSAFE` is `markdown.js`'s new `HIDDEN_CHAR`, held to the server's at every code point). The page's link-label filter drops that same set (was a list of 13). The board text rule (`text.mjs` `UNSAFE_CHARS`, for titles, asks and ack notes) now refuses U+2028 and U+2029; U+200C and U+200D stay allowed. Titles keep their narrower rule. The optional nits (registry `then:` shorthand keys; the New area box's UTF-16 `maxLength`) were not done. |
| 9a688206 | acks test by time of day | already fixed | Fixed on main since 0b09e2d/800b70a (the route tests place the next run from `Date.now()`). Proven 11-19 with a Date-shifting preload: the old file (f8cd1b1) fails at 12:55Z 11-13, the current one passes at eight times across a day and into December. No code change. |
| cece359f | Loop 1 L1-L6 | fixed | L1: at start the ledger's escalated and relapsed mark-quiet lines of the last 24 h rebuild one-attempt-per-instance, and a target whose last line is a heal counts its quiet as ended at the start (another instance waits the hour). L2: a loop whose job still fails on the same run, but not for its log's age alone, closes `escalated`/`relapsed` (`not-stale-log`), not `cleared`. L3: the kill file is read with `lstat` (`killFileThere`): only ENOENT is "not there". L4: the heal hold skips a key the events ledger has (`events.knows`). L5: a loops view that throws leaves `/api/dashboard` up ("off", logged once a spell). L6: a last terminating signal at either reading fails the check (`signal`). |
| bcde53ea | Parity L1, L2, L3, L6, L7 + C3 | fixed | L1: the preview's hidden-character scan reads every depth (a list, not recursion with a cut at 20). L2: the tool's name counts (parity and guarded). L3: a comment in `approvals.mjs` says why look-alike letters are not marked, with a test pinning it. L6: the server.mjs comment names `test/approvals-parity.test.mjs`, and a test checks every test file server.mjs names exists. L7: dismissed card ids are kept 2 h, at most 500 (`rememberDismissed`). C3 is in §10's parity checks as a live check still owed. |
| d921a9c9 | Control Room lows bundle | fixed (umask: already) | `oneLine` cuts at 600 code points of what it shows, markers included; a #pepper copy the poster refused (exit 2) or couldn't post (3) is logged with its exit, never the message; the ack notice says how it arrived (`from the page`, `from a script, not the page`, `from a heal card on the page`); a re-ack after an un-ack of the same failure counts on (in memory only, until the removed ack would have run out). `ingest.sock` under umask 077 was already on main. The "more invisible ranges" half was already in (oneLine uses the shared set). |
| 5c266d65 | Tabs at 320 px | fixed | Measured, the row ran up to 50 px over at 320 (header and pinned) and 5-10 px at 360, with "Board · 238" and a "99+" badge. A second step under 370 px: 11 px type, no tracking, 6 px padding, 2 px gaps, a smaller badge, each tab at least 44 px. |
| 20620d37 | Acked job red after a restart | fixed | Reproduced at the route: with the health strip in and the crons panel not yet, the acked job's row had no ack. cb4f470 made the crons pass wait for job-status, but the strip still went out first. Now the health collector's first pass waits for the crons panel's first (`untilCached`, at most 60 s), and reads the clock again after. |
| 8b77e6e2 | Exact rows: spaces | fixed | A run of two or more spaces, or any at a line's start or end, is drawn as `␣` per space (`␣×N` past 8) with its count for a screen reader. The L1 wording was already on main. |

- **Skipped:** nothing that needs Jeff, a launchd or Vision change, or a channel release
  came up. Not done: e6178bb9's two optional nits (above).
- **Choices to defend:** (1) N1 keeps the mod's shape for the page's link and says it by its
  time in the event, rather than "an item"; (2) N2 does both (no window and `coalescing`
  not sent); (3) a tag refuses U+200D and U+FE0F (an emoji tag with a joiner is refused: a
  joiner can make a look-alike area), titles still take them; (4) the page's hidden set
  sits in `markdown.js`, already in the server's import graph, so no third page file joins
  `SERVER_PATHS`; (5) loop 1's restart guess holds another instance off for an hour after a
  start when the target's last line is a heal ("can't tell" never acts); (6) the renewal
  count across an un-ack lives in memory: a tombstone in `acks.json` would read as a live
  ack to a rolled-back server; (7) item 8 waits in the health collector, since health rows
  carry no times to match an ack's instance; (8) the ack notice's "how it arrived" is the
  Origin header, which a script can send too, so it says what the server saw, not who.
- **To go live:** Ultron's read; C&P; a restart (Vision's scope, Jeff's OK) for every server
  change; `npm run build` in `web/` of the main checkout for the tabs, the tag rule, the
  link labels, the exact rows and the dismissed ids. Either order is safe: the old page's
  tag check is looser than the new server's (a refused tag answers 400 and the page says
  so), and the new page only refuses more. `markdown.js` is in `SERVER_PATHS`, so loop 3's
  Restart card shows after the merge anyway. Proactive N1-N3 matter only once
  `proactive.enabled` is on.
- **After the restart, check:** the start lines as before (`heal: on, … targets`, no
  `config:` line, no `loops: the view failed`); a board write by Jarvis answers 200 (the
  live board's tags, titles and asks held none of the newly refused characters on
  2026-11-19, read from the file); with an acked failing job on the Jobs chip, the first
  load after the restart reads "all OK · 1 ack" (it may show nothing for the first seconds,
  never red); the next ack notice in #pepper ends its parenthesis with "; from the page";
  on Jeff's smallest phone the four tabs sit in one row. C3 (§10) is still owed.
- **Undo:** revert the commit; nothing is migrated (no file format changed).
- **For Ultron:** `lib/proactive-text.mjs` (`OPAQUE_ID`, `saidId`, `itemPart`) and
  `events.proactive` (no window, `append` at once) with `SENT_STATUSES` and the error spell
  in `lib/proactive.mjs`; `lib/text.mjs` (`UNSAFE_CHARS` + U+2028/2029), the tag line in
  `todos.mjs`, `HIDDEN_CHAR` in `web/src/lib/orbit/markdown.js` and `TAG_UNSAFE` in
  `board.js`; `lib/heal-runner.mjs` (`rebuild`, the `not-stale-log` branch, the first
  reading's signal check, `ended` with its instance), `judgeReadings` and `killFileThere`
  in `lib/heal.mjs`; `heldAlerts` in `collectors/notifier.mjs` and `events.knows`;
  `loopsView` in `routes.mjs`; `anyHidden` and the tool's name in `lib/approvals.mjs`;
  `rememberDismissed` in `web/src/lib/orbit/chat.js` and its use in `useChat.js`;
  `oneLine` in `lib/chat-events.mjs`; `sendAlert`'s log in `notify.mjs`; `ackNotice`'s
  `via`, `addAck`'s `removed` and the store's in-memory removals (`server/acks.mjs`);
  `untilCached` and the first pass's wait in `collectors/health.mjs`; `spaceParts` in
  `chat.js` and its drawing in `Chat.jsx`; the 370 px step in `orbit.css`; the server.mjs
  lines (`killFileThere`, `eventKnown`, `via: 'heal-card'`, `firstCrons`), each held by a
  source test.
- **Checked (2026-11-19):** server 1,559 tests (1,536 on main; 23 new, and assertions added
  in existing ones), web 335 (333), both in local time and `TZ=Asia/Tokyo`; `oxlint` on
  every changed file shows only the four warnings main has. Mutation: 99 mutants over the
  new code, then 11 more (the 3 that never ran, rebuilt from code points, and the
  replacements below). On the final code every one that still applies is caught; on the
  way, 6 survived and 3 never ran (a typed `\u2028` escape in the mutant list became
  the real character): two survivors showed test
  gaps (an object posing as a UUID to `saidId`; a single space after a tab), two showed
  redundant checks, removed (the rebuild's day limit, which the pass already applies; the
  discord log's `sent` test, since a sent post has no reason), one a weak mutant (replaced
  by the old recursive scan, caught by depth 21, and a wide-list test), and one a guard
  dropped on purpose (a ledger line stamped ahead now stays closed, with a test). Headless
  Chromium (no WebKit on the mini, so Safari is unchecked) on scratch servers (8396, 8397;
  never :8322): the tabs at 15 widths from 320 to 1440, light and dark, in the header and
  pinned, with "Board · 238" and a "99+" badge: all in their box, no sideways scroll,
  every tab 44 px (before the fix: 50 px over at 320, 10 at 360); the permission card from
  a throwaway build of the real `PermissionCard` at 320, 390 (light and dark) and 1440: the
  rows read `[2 spaces:␣␣]rm[2 spaces:␣␣]-rf build[1 space:␣]↵`, `echo[12 spaces:␣×12]done↵`
  and `a b⇥c`, marks in their own colour, no policy violation; the Orbit page at 320, 390
  and 1440: Overview and Board with no sideways scroll, the New item form refusing a soft
  hyphen and a zero-width joiner with Add off, taking a plain new tag, which is saved. The
  restart flash was reproduced at the route before the fix (`repro-flash.mjs`: health in,
  crons not, no ack) and is held by an end-to-end test over the real registry, cache,
  health collector and routes, which shows the flash without the wait. **Unverified:** a
  real restart of the service (the server.mjs lines rest on source tests), Safari, and the
  ack notice and #pepper log on the real poster.

## 18. A projection from the recent rate, and the idle wake-up (merged as main c66ca3e; live 2026-11-19 16:05 ET)

**Merged as main c66ca3e and live since 2026-11-19 16:05 ET with `proactive.idle.enabled`
on (per Jarvis's notes; I did not check the log). What follows is how it was staged.** Staged on `jos/dynamic-projection` (worktree
`~/Projects/.worktrees/ccr-dyn-1119`, from main 46f9ea6, no upstream). Ultron's review
(11-19): GO to commit; his M1 and L1-L5 are fixed in the same staged change (below).** Two of Jeff's
11-19 asks: board f66a4a7e ("the projections need to be more dynamic") and board 5ffd0041
("we should be continuously burning down the board"). Design:
`docs/design/2026-11-19-dynamic-projection-idle-wake.md`. The README has the mechanism
("The weekly projection follows the last day's rate", "The idle wake-up").

- **The projection.** A weekly limit is now projected as its percent plus the rate of its
  last 24 hours over the time left, from the `/usage` history, instead of a straight line
  from the week's start. On the real history at 07:00 on 11-19 that reads 64% (all models)
  and 78% (the model's own limit) where the line read 104% and 157%. The straight line
  stays as the fallback (the first day of a week, after a reset, a history that does not
  reach back) and for the session limit. The number carries its basis (`pace.basis`,
  `pace.basisMs`), and every place that says the projection says the basis: the alert line
  ("… projected to reach 112% by reset at the last 24 h rate"), the Heads up row and the
  lead's heads-up event, a new line under each weekly figure on the Usage panel ("heading
  for 64% at the last 24 h rate"), and the mod's pace line. The limit warnings never used a
  projection (they fire at 80%, 95% and 90% of the limit itself), so nothing changed there.
- **The idle wake-up** (its gate, settle and spacing changed 2026-11-20: §25). A new rule in the proactive check's pass: one event for Jarvis
  (`source: proactive`, `type: idle`) when no agent run is live, the session is under 75%,
  every weekly limit is under 90% and projected under 100%, the board holds an open item with no `ask`,
  and that has lasted 10 minutes (counted from Jarvis's own last request too). Fixed words,
  numbers only: `Idle: no agent run is live. 14 open board items have no ask (1 P0, 5 P1;
  3 in doing). Session at 12%, highest weekly projection 64%.` At most one an hour (kept in
  the check's state and again in the events ledger), 2 then 4 hours apart while no run
  follows; none from 22:00 to 07:00 unless config says so. It starts nothing.
- **Off by default.** `"proactive": { "enabled": true, "idle": { "enabled": true } }`
  turns it on; `"quietHours": false` in that block lets it go at night too (Jeff asked
  for overnight builds, so that switch is his call; I picked quiet nights as the default).
  Kill file: `~/.local/state/jarvis-os/idle-off` (no restart).
- **Choices to defend:** (1) 24 hours, not 48: a whole day and night, and the backtest
  (12 and 8 complete weeks; wrongly over 100% on 8% of readings against the line's 12%;
  the one week that hit 100% called on every reading) favoured it slightly; the sample is
  small. (2) A baseline older than 24 hours after a gap is used at its true span, and the
  words say the span, rather than falling back to the line. (3) A fall of more than 5
  points ends the walk back (an early reset; the dips in the history were 1 point).
  (4) The session keeps the straight line. (5) `pace.state` still compares with an even
  pace, so the mod can say "ahead of pace · projected 64% by reset at the last 24 h rate".
  (6) The idle rule's weekly gate is every weekly limit, not only "all models" (question
  for Jeff below). (7) The 10 minutes count from the lead's own last request as well, so
  a conversation between Jeff and Jarvis is not "idle". (8) The back-off (1, 2, 4 hours)
  is mine: an unanswered wake-up would otherwise cost Jarvis a turn every hour. Only a
  run seen live resets it (since §45, the owner's chat message or a merge does too). (9) Nothing is held for the morning: the 07:00 pass decides
  afresh. (10) No row on the page: Heads up is for things that want Jeff's eye; the GET
  carries an `idle` object for checks. (11) The events ledger counts idle events under a
  name of its own (`proactive-idle`), so they use up neither the heads-ups' 8 a day nor
  the others' 30; the event itself says `source: proactive`. (12) An idle event the
  channel was not there for is delivered within 15 minutes only (other events: 2 hours).
- **Ultron's review fixes (11-19, same staged change):** **M1** a weekly limit at 90% or
  over (the limit warnings' step, `IDLE.weekPct` from `WEEKLY_STEPS`) is `week-high`
  whatever its projection, since after a quiet day the 24-hour rate is about 0 and a limit
  at 97% projected 97%. **L1** no weekly limit with a percent is `usage-not-current`, not
  idle (a wake-up always says a week; `checkIdle` now requires it). **L2** a missing
  `agentWork`, or a `lead` that is not a name, is `sessions-not-current`; `leadLast: null`
  passes only with a known lead. **L3** `readEventsConfig` refuses `proactive` and every
  `proactive-…` name as a socket source (one called `proactive-idle` would have shared the
  idle ledger's hour). **L4** an idle event lives 15 minutes at delivery
  (`IDLE_EVENT_TTL_MS`). **L5** `events.idle(fields, { nights })` checks quiet hours itself
  and answers `quiet` from 22:00 to 07:00 unless `nights: true`, which the check passes only
  with `idle.quietHours: false`.
- **Not in this repo (Jarvis's side), needed before the wake-up is useful:** the
  channel's standing words say an event alone never justifies a write, so Jarvis's own
  instructions need a line that an `idle` event is the cue to pick the next board item
  under Jeff's standing ask of 11-19; and the channel's event names need `idle` (and
  `heads-up`), or the tag reads `event="unknown"` (the words arrive either way).
  **Done in channel 0.4.10 (board 42bfa1e0), live since 2026-11-20:** it names `idle` and
  `limit-reset` (the lead's repo; "Channel 0.4.10 and 0.4.11" under §10 has the release
  lines). So the idle wake-up's tag has read `event="idle"` since then (board 6c783368:
  this section said nothing of the release until 2026-12-05).
- **To go live, in this order:** (1) Ultron reads the surfaces below; (2) C&P; (3) `cd web
  && npm run build` in the main checkout (safe before the restart: with the old server the
  new page shows "heading for N%" with no basis words, checked on a scratch server);
  (4) a restart (Vision's scope, Jeff's OK): the projection changes for every reader at
  once; (5) for the wake-up, Jarvis's instruction line first, then Jarvis adds the `idle`
  block to `server/config.json` and a second restart (or both in one, if the instruction
  line is ready).
- **After the restart, check:** the start line reads `proactive: on, every 5 min, quiet
  22:00-07:00 held to 07:00; events on; idle wake-up off` (or `on (not 22:00-07:00)` with
  the block); no `config:` line; after the first usage poll, `curl -s
  http://127.0.0.1:8322/api/dashboard | /usr/bin/jq '.usage.data.limits[] | [.label,
  .pct, .pace.projectedPct, .pace.basis, (.pace.basisMs / 3600000 | round)]'` shows
  `"recent"` and `24` for each weekly limit (or `"window"` on the first day of a week) and
  nothing new for the session; the Usage panel shows "heading for N% at the last 24 h
  rate" under Week and under the model. With the idle block on: after 10 idle minutes in
  the day, one `proactive: an idle wake-up to the lead's event (made): N open items with
  no ask` line and one event with `source="proactive"` in Jarvis's session; no second one
  within the hour.
- **Undo:** for the wake-up, `touch ~/.local/state/jarvis-os/idle-off` (no restart) or
  remove the `idle` block and restart. For the projection, revert the commit and restart
  (`proactive.json` gains an `idle` key the older code ignores; `events.json` may hold
  `proactive-idle` entries the older code counts toward the others' 30 for a day at most).
- **For Ultron:** `recentBaseline`, `computePace`'s baseline and `basisWords` in
  `lib/pace.mjs` (which readings may set a rate); `checkIdle` and `idleText` in
  `lib/proactive-text.mjs` and the `rateHours` field of a `week` hit (what may be said);
  `events.idle` in `lib/events.mjs` (a new way to make an event: its spacing, `countAs`,
  the cap change in `capped`); `idleCheck`, `idleStep`, `readIdleConfig` and the `idle`
  key of the state and the view in `lib/proactive.mjs`; the two server.mjs lines
  (`idleOffPath`, `idleKilled`), held by the source test; on the page `aheadNote` and
  `basisNote` in `web/src/lib/orbit/overview.js` and the `week` row in `headsup.js`; the
  mod's `paceNote`.
- **Checked (2026-11-19, after Ultron's fixes):** server 1,618 tests (1,559 on main; 59 new in
  `pace-recent.test.mjs` 16, `proactive-idle.test.mjs` 31, `proactive-idle-events.test.mjs`
  12, and four existing assertions updated), web 337 (335; 2 new), server in local time and
  `TZ=Asia/Tokyo`. Mutation: 27 more mutants over the six fixes, all caught (two no-op
  baselines pass), and the first 171 rerun on the fixed code, all caught (seven rewritten to
  the changed lines first). Before the fixes, 171 mutants
  over the new logic, all caught on the final code
  (two no-op baselines pass); on the way 5 survived: three showed test gaps (a zero count
  with zero parts; a lead time given as text; a state that is neither idle nor a run
  resetting the back-off), one that the state must be written in the pass that sends, and
  one was equivalent (the words check their fields themselves). Listing the mutants first
  removed four redundant checks. The real history, read-only, through the worktree's
  panel code at seven moments of this week (64% and 78% at 07:00 on 11-19). Headless
  Chromium (no WebKit on the mini, so Safari is unchecked) on scratch servers (8402-8404,
  never :8322) at 390 light, 390 dark and 1440, in three modes (a recent rate, the
  straight line, an older server's pace with no basis): the line under both weekly
  figures and none under the session, the words for each mode, the rings' label, the
  Heads up week row, no column overflow, no sideways scroll, no policy violation.
  **Unverified:** the server.mjs lines in a running server (source test and `node
  --check` only), the real channel and Jarvis's reaction to an `idle` event, Safari, and
  the mod's pace line in the mod harness (its test file is updated; I ran `paceNote` by
  hand in Node, since the mod's tests run only inside Claude Code).
- **Questions for Jeff (in the report):** the weekly gate (every weekly limit, or only
  "all models"); nights (quiet by default, `quietHours: false` for overnight builds); the
  back-off (1, 2, 4 hours, or a flat hour).

## 19. "Bring Jarvis Back" on the page (board 52ee3f17, P0; live 2026-11-19 as main c8ecec8)

**Merged as main c8ecec8 and built live 2026-11-19 12:22 (the live `web/dist` holds the
link; branch `jos/runbook-link`, worktree `~/Projects/.worktrees/ccr-runbook`).** Jeff, 11-19, after a 14-minute Jarvis outage: keep the
run sheet (a private claude.ai page, pinned in his sidebar) in Jarvis OS too. Page only:
no server change. The README's bullet "Bring Jarvis Back, the run sheet, from the page"
is the reference for where the link shows and when.

- **What it does.** The address is `RUNBOOK_URL` in `web/src/lib/orbit/runbook.js`, the one
  place. Quiet and always there: the Overview's foot ("Jarvis down? Bring Jarvis Back"),
  the Chat ⋮ menu, and the lead's health-chip details. Loud when he is down, from state
  the page already had: the alert strip's "Jarvis is not running" (the server's five-minute
  rule) and its Needs you card get a button; the Chat banner gets an orange button when
  the channel is offline (heartbeat gone) or **stuck** (a message of Jeff's still
  `queued` after two minutes of this page watching it with the stream open and the channel
  connected, a new banner state worked out on the page);
  "Delivered N m ago, no answer yet" (ten minutes) gets a quiet link.
- **Choices to defend:** (1) no new probe and no server change: the health strip's session
  state, the server's alert, and the chat status already say "down"; (2) the alert strip
  waits the server's five minutes, while the red "Jarvis down" chip and its details link
  are there at once; (3) stuck at two minutes: the channel acks a message within seconds
  whenever it is connected, measured on the device's clock from when the page first saw
  it queued while watching (not from the server's `at`), so leaving the page, a closed
  stream or an offline channel starts every clock again; (4) stuck outranks slow but not offline or "waiting on you"
  (an open request proves the channel relays); (5) the slow banner's link stays quiet,
  because ten minutes without an answer is often just a long turn; (6) six places, all
  through one component, so a new address is a one-line change.
- **Ultron's review (11-19, board ed663682, fixed in the same staged change):** **Medium**,
  a false stuck alarm after a background resume: `useChat` reopens the stream with
  `?after=<last seq>`, the server replays only newer messages and never a state change
  (`chat-routes.mjs` stream, `chat-store.mjs` `ack`), so a message the channel took while
  the page was away stayed `queued` and the loud button invited restarting a working
  Jarvis. Fixed twice over: every stream open (the browser's reconnects too) fetches the
  latest page and merges it with `mergeFresh` (a live state never goes back to `queued`, a
  newer live edit is kept, an answer for an older stream is dropped), and `stuckSince`
  skips a queued message when the thread holds a later one of Jeff's that is `delivered`
  (acks are cumulative) or any later one from the lead. One choice beyond his words: a
  routine's message (`meta.routine`, the morning brief) does not count as the lead's,
  because launchd posts it, not the channel. **Low**, the device clock compared with the
  server's `at`: the page now keeps when it first saw each message queued (`noteQueued`).
- **Not covered:** the Control Room itself down. The page then doesn't load at all (no
  service-worker cache, on purpose), so the claude.ai pin is the fallback. A stream that
  can't reach the server shows "reconnecting…" as before, with no link.
- **To go live:** C&P, then `cd web && npm run build` in the main checkout. **No restart**:
  the server is unchanged and the page reads only fields today's server already sends
  (checked against the live payload's shape: `health.data.services[]` with
  `kind: "session"`, `name: "Jarvis"`, key `session:Jarvis`). Open pages pick the build up
  by themselves (build-id reload).
- **After the build, check (Jeff's iPhone and iPad):** the Overview's foot link opens the
  run sheet in a new tab or Safari sheet, signed in; the ⋮ menu item does the same from the
  Chat tab; tapping the Jarvis chip shows "Not answering? Bring Jarvis Back". The down
  states can only be seen on the next outage (or a scratch server).
- **Checked (2026-11-19, after Ultron's fixes):** web 351 tests (337 on main; 14 new in
  `orbit-runbook.test.js`, one existing banner assertion updated), in local time and
  `TZ=Asia/Tokyo`; server 1,618 (unchanged code; run under umask 022); oxlint clean on
  every changed file; 34 of 34 mutants caught (each rule of `stuckSince`, `noteQueued`,
  the skip rule and its routine exception, `mergeFresh`, the refetch and its stale-stream
  guard, the watching condition, `leadService`, `isLeadDownAlert`, `isLeadServiceKey`, the
  banner's link states, the new-tab link, the health link). Headless Chromium against a
  fake read-only scratch server (no :8322 at all) at 390 and 1440, light and dark, 136 of
  136 checks: the foot, the chip details (and not the Tunnel's), the menu item opens a new
  tab with no opener and closes the menu, the stuck banner not at first sight nor at 90 s
  but at 2.5 min (page clock moved), Ultron's resume case (the server delivers and answers,
  the stream drops, the reconnect's refetch brings the answer and the tick, and no stuck
  banner three minutes on), the slow and offline banners, the strip and card buttons beside
  Acknowledge, 44 px targets, no sideways scroll, no page errors. The same check on a build
  without the refetch fails the resume case (12 failures), so it reproduces his finding. Safari
  and the installed iPhone app are unverified (no WebKit on the mini): how a new tab opens
  from the home-screen app is the device check above.
- **Found on the way, not fixed (pre-existing, not this branch's code):** the web test
  "pathological input parses in linear time" (`web/test/orbit-markdown.test.js:244`) is
  timing-flaky: it failed once in seven runs on 11-19 ("open strong: 31.2 ms vs 0.6 ms at a
  tenth of the size"; a GC or scheduling pause), then passed six times. A ratio of two
  single timings is the trap. Fixed in §44 (board a30c458a).

## 20. Jarvis-down alerts without Discord: a local script's alert to the paired devices (board 5f892918, P0; merged as main 0efa83f, seen 2026-11-20; live only after a restart and a web build)

**Merged as main 0efa83f (built on `jos/alert-push`, from main c8ecec8); whether the
restart and the web build below have happened was not checked from here.** Jeff decided 2026-11-19 that the backup path for
Jarvis-down alerts is the Control Room's own Web Push, which already works for "Jarvis is
offline". The Jarvis repo's `bin/jarvis-start` (`fail()` and the new "Jarvis started
degraded") and `bin/routine` alert to Discord first, and every fallback after it has a weak
spot: an ntfy topic depends on its setup on the machine, and the inbox is read by the lead,
who may be the thing that is down. This is the Control Room side: `POST
/api/ingest/local-alert` on the ingest socket. The README's "A local script's alert: Jarvis
down without Discord" is the call contract, with the curl and the rules for a caller; the
Jarvis side (calling it from `bin/jarvis-start` and `bin/routine`) is a separate job.

- **What it does.** A local script posts `{ title, body?, severity?, kind? }`; the server
  pushes it to every paired device ("Local alert: " and its title, its body, urgent unless
  `info`, no Topic, TTL 6 h, a tap to the Overview) and lists it first in `alerts`, so the
  strip shows "<title> · <time>" and Needs you has a card (chip "Jarvis down" or the
  severity, the body in its lines, Acknowledge). `kind: "jarvis-down"` adds "Bring Jarvis
  Back" to both (`isLeadDownAlert` in `web/src/lib/orbit/runbook.js`). The mod's pane and
  `/control-room` summary add "(local script)".
- **Ultron's review (11-19: ship with nits, 1 medium, 7 low), all folded into the same
  staged change:**
  - **M1, a repeating caller pushed all night with no off switch:** each repeat had a new
    random key, so an ack never covered it. Now the key is `local:<kind>:<12 hex of the
    SHA-256 of the cleaned title>`, a repeat updates the one entry and keeps its `since`,
    so one ack covers every repeat (server.mjs hands the store `matchingAck` over the ack
    file), and an acked alert is shown and never pushed. A kill file,
    `~/.local/state/jarvis-os/local-alerts-off`, checked on every post, stops every push
    and leaves the alerts on the page. Pushes have their own caps below the intake: 3 an
    hour, 12 a day; extra alerts stay on the page (`push: "capped"`).
  - **L1:** the push title always starts "Local alert: ", and the service worker gives a
    local alert its own tag (`jos-local`); the approval tag now needs the title "Jarvis"
    as well as the approval's body.
  - **L5:** `jarvis-down` has a reserve under each limit: 2 of the hour's 10 intakes, 1 of
    the 3 hourly pushes, 3 of the 12 daily ones.
  - **L3/L4:** a duplicate answers with the earlier post's push outcome and device counts,
    and an alert whose push reached nobody is never deduped against (it gets another try);
    an alert over the intake limit is a 429 but stays on the page, with no push; the
    README says `reached` under 1 means not delivered.
  - **L6:** the README and this section give the ntfy reasoning in general terms, with no
    claim about this machine's setup.
  - **L2:** "(local script)" on the alert's line in the mod (`alertLabel` in
    `mod/hooks/model.js`, used by the summary and `view.js`).
  - **L7:** the README's "For a caller" says the body never carries a log tail, command
    output or a URL with parameters: only fixed words and the log's path.
- **Choices to defend:** (1) **the ingest socket, not the TCP port plus a token file.**
  The brief allowed "whatever pattern the server already uses for local callers", and that
  is the socket (0600 in the owner's 0700 folder), chosen over a per-install token on
  2026-11-12 for the same reason: anything that can read a 0600 token file can open the
  0600 socket. The TCP port refuses the route unread from loopback too, and the route also
  refuses any proxy header on the socket. (2) **Cut, never refuse, an over-long title or
  body,** and **withhold, never refuse, a credential-shaped text:** a failing script's
  alert should still arrive. (3) **The key is the title alone, not the body or severity,**
  so a body that names a changing detail is still one condition with one ack; a caller
  keeps its titles fixed (README). (4) **Dedupe counts 10 minutes from the post that was
  taken,** and a duplicate still refreshes the entry's time. (5) **The push caps count
  every push tried** (a failed or still-pending one too), not only delivered ones, so a
  failing push service can't be retried past them; push off counts nothing. (6) **In
  memory only:** the body is never in a file or a log; a restart forgets the alerts, the
  limits and the caps. (7) **Ack-able for 24 hours only.** (8) **Not through the
  notifier:** no ntfy, `#pepper` or event, because the caller posts to Discord itself.
- **To go live:** C&P, then **a restart of the server** (Needs Jeff: the LaunchAgent is
  Vision's; the route and the push are server code), then `cd web && npm run build` in
  the main checkout (strip, card and the service worker's tag). The build alone is safe
  before the restart (today's server sends no `local` alerts). The mod's change reaches
  Claude Code when the mod is next loaded. Then the Jarvis side can start calling it.
- **After the restart, check (Jarvis can, from the mini):** the start log has no new
  problem; a test post `printf '%s' '{"title":"Test alert from the Control Room","body":"A check after the 11-19 change. Acknowledge it.","severity":"info"}' | curl -sS --max-time 20 --unix-socket ~/.local/state/jarvis-os/ingest.sock -H 'Content-Type: application/json' --data-binary @- http://localhost/api/ingest/local-alert`
  answers `push: "on"` with `reached` equal to the paired devices; Jeff's iPhone and iPad
  show "Local alert: Test alert from the Control Room" (locked too), a tap opens the
  Overview, the strip and the Needs you card show it, Acknowledge puts it away, and the
  same post again answers `duplicate: true` (within 10 minutes) or `push: "acked"` (after).
  This posts to Jeff's real devices, so only with his OK.
- **Checked (2026-11-19, after Ultron's fixes):** server 1,658 tests (1,618 on main; 37
  new in `local-alerts.test.mjs`, 3 in `mod-alert-label.test.mjs`, one route added to
  `ingest-socket.test.mjs`), under umask 022, in local time and `TZ=Asia/Tokyo`; web 359
  (351 on main; 7 in `orbit-local-alerts.test.js`, 1 in `orbit-push.test.js` for the
  service worker's tag), both time zones; the mod's harness test in `mod/tests/model.test.ts`
  added, not run (harness only); oxlint clean on every changed file (older warnings in
  `server.mjs`, `chat-push.mjs` and `mod/hooks/model.js` are not this branch's). 156 of
  156 mutants caught (one by hanging the run), covering the request checks and cleaning,
  the cuts, the credential check, the key, `since`, repeats, the ack check and its
  wiring, the kill file, both push caps and their reserves, the intake limit and its
  reserve, Retry-After, the windows' rolling, dedupe and its "reached nobody" rule, the
  concurrent post, keeping and expiry, the push wait, the route's proxy refusal and
  guards, the TCP refusal, the dashboard's order, the payload's marker, fit, urgency,
  Topic and TTL, the service worker's tag, the mod's label in the summary and the pane,
  the page's chip, text, strip time, ack choice and run-sheet rule, and the README's two
  caller rules and the ntfy wording. The README's curl, exactly, against a scratch server
  on the real ingest socket code (socket under `~/.local/state/jarvis/scratch-alertpush`,
  port 8397, push recorded, no device): taken, a repeat answered as a duplicate with the
  first push's outcome, proxy header 403, TCP 403. Headless Chromium against that server
  at 390 (light) and 1440 (dark), 35 of 35 checks: two alerts in the strip, last raised
  first, with their time; Bring Jarvis Back on the jarvis-down one only, in the strip and
  on its card; chips "Jarvis down" and "Warning"; the body in its two lines; the meta
  line; Acknowledge offers one choice, "For 24 hours", and Save takes the alert off the
  strip; no sideways scroll, no policy violations, no page errors.
  **Unverified:** a real push through Apple to Jeff's devices (the post-restart check
  above), Safari and the installed app (no WebKit on the mini), iOS before 18.4 on a real
  device, and the mod's pane in Claude Code (its `alertLabel` is tested in node and in
  `mod/tests/model.test.ts`, which runs only in the mod harness).
- **Follow-ups (asked for as board items):** a way for the start script to clear its own
  alert when Jarvis comes back (`{"clear": "jarvis-down"}` or similar), so the strip
  doesn't keep "Jarvis failed to start" until it is acked or a day passes; and the Jarvis
  side's calls (`bin/jarvis-start`, `bin/routine`), which this contract is for.

## 21. Jarvis at 100%, and back under: the full line and the back line (board 1e2d7926, P0; merged as main 0c568da, seen 2026-11-20)

**Merged as main 0c568da (built on `jos/limit-full`, worktree `~/Projects/.worktrees/ccr-limit-full`,
from main 0efa83f); whether the server restart it needs has happened was not checked from here.** Ultron's 11-19 M5 on board 1e2d7926: at 100% the lead
goes silent until the reset, and the 95% warning was the last word anyone got. Two pieces,
on top of §11's warnings; the README's "The full line and the back line" (under "Push
notifications") is the reference.

- **The full line.** At 100% of the session or of "Weekly · all models": `Jarvis is at the
  session limit until 5:30 pm` / `Jarvis is at the weekly limit until Mon Nov 23, 7:00 pm`
  (no time when the reading has no reset). To the paired devices (the warnings' Web Push)
  and ntfy, and posted to **`#jarvis`** through `discord-post --agent jarvis` (the feed the
  lead's routines post to) in place of `#pepper`. It is the 100 step of the warning keys,
  so once per window with the same dedupe, caps, device debt and early-reset rule. No event.
- **The back line and the reset event.** Once every limit told full reads under 100% in a
  window that has turned over (reset passed, another window named, or under 40%), and no
  limit with a full step reads 100% now: `Jarvis is back under the limit` to the paired
  devices only, and one Control Room event to the lead, source `limit`, type
  `limit-reset`, fixed words stating a fact: `Limit reset: Jarvis is back under the Claude
  limit; messages may have come in while he was at the limit.` (no count, no message
  content, no instruction).
- **Ultron's review, 2026-11-20: GO, one medium and six lows; all handled in the same
  staged change.** M1: the event's words were an imperative ("Check the chat…"); events
  are data to the lead, so they now state a fact, and Jarvis adds his own style rule for
  acting on it. L1: a week whose full line failed to send was in no `out`, so the session's
  reset could say "back" while the week read 100%; now no back line while any limit with a
  full step reads 100% or more (`fullNow`), and the limits that turned stay out with it.
  L2: a reading with no window (no reset time, or one that does not parse) counted as
  "another window"; now it names none, and only the 40% mark or the told reset's passing
  says back. L5: the 18-a-day cap applied to every limit; now six a step, the full step
  counted (`dailyMax`): 18 for the session, 12 for the all-models week, 6 for a model's
  week. L6: the wording of choice (3) below. L4, accepted, no code change: the reset event
  has no alert key, so a restart in the middle of the pass that makes it (after the
  event, before `notified.json` is written, or the reverse) can lose it or send it twice.
  L3 (a double wake with the answer watch's event) is Jarvis's to handle in his style
  rule.
- **Checked against what was there:** the existing event to the lead (§11) fires only at
  the steps, never at a reset, so it did not already do the catch-up. The jarvis repo's
  answer watch sends its own `answer-watch` event (with a count) only when one of the
  owner's messages actually waited; this one goes after every reset that followed a full
  line and names nothing, so the two overlap in purpose but not in content.
- **Choices to defend.** (1) Only the session and the all-models week have the full step:
  the lead runs on the default model, so a model's own weekly limit (Fable) at 100% does
  not silence him; at 100% it keeps its 90% line. (2) No event at 100%: the lead is the
  one at the limit, and the full line is outside WARNING_BODY's shape, which is the
  event check; the 95% event, if still undelivered, is no longer deliverable then (its key
  is not the live alert). (3) Back needs the window to turn over, not just a reading under
  100%. Ultron replayed 29,143 readings (2026-08-06 to 11-20) and found no dip from 100%
  to 40-99% inside a window, so this guards a case not yet seen; the rule stays, because
  "back" followed by silence would be worse than waiting. (4) Back waits for every limit told full (session reset while the
  week is full says nothing). (5) The back line goes to the devices only; the `#jarvis`
  post of the full line is the record. (6) The reset event is told at any hour, not held
  to 07:00 like a warning: messages that waited out the limit should not wait longer.
  (7) The day cap is six tellings a step, the full step counted: 18 for the session (six
  session windows of three steps), 12 for the all-models week, 6 for a model's week.
  (8) 12-hour times ("5:30 pm"), like the warnings, though the brief wrote HH:MM; the date
  is added off-day because a weekly reset can be days away. (9) A limit kept out more
  than eight days is dropped with a log line and no back line.
- **To go live:** C&P, then a **restart of the server** (Needs Jeff: the LaunchAgent is
  Vision's; the notifier and its hooks are wired at start). No web build, no config, no
  new `claude -p`.
- **After the restart, check:** at the next 100% (not to be caused on purpose), the log has
  `push: a limit warning went to N of N devices`, the phone shows "Jarvis is at the session
  limit until h:mm pm" titled Control Room, `#jarvis` has the same line (a `[discord]
  posted` line in the log), and no event line. After the reset: `push: back under the
  limit; the line went to N of N devices, the lead's event: made`, the phone shows "Jarvis
  is back under the limit", and the lead gets the `Limit reset:` line (its tag reads
  `event="unknown"` until the channel learns `limit-reset`).
- **Checked (2026-11-20, after Ultron's fixes):** server 1,688 tests (1,658 on main; 15
  new in `limit-full.test.mjs`, 15 in `notifier-limit-full.test.mjs`; six existing tests
  changed on purpose: the day cap read through `dailyMax`, the 95% event no longer deliverable at 100%, the
  run to 100% in the step test now stops at 99, the kept state's new fields, the feed in
  `sendAlert`'s call and in `server.mjs`'s source), under umask 022, in local time and
  `TZ=Asia/Tokyo` (the new files also in `TZ=America/St_Johns`). 116 mutants over the
  changed code: 108 caught on the first run; of the seven that survived, four got a test
  (the event's status in the log, reached against tried, a debt alone keeping the state,
  the ledger saved), and three were code that did nothing (a reading guard and a
  freshness check the panel's blanking already made, and an inert `failure` flag on an
  `immediate` event), now removed; a rerun of those and three replacements, all caught.
  After Ultron's fixes, 18 more mutants over the new lines (the cap per rule, `fullNow`
  and the hold, the no-window rule, the event's words): 17 caught at once, and one (a
  limit dropped after eight days kept while another reads full) after a test was added.
  oxlint clean on every changed line (two older warnings in `chat-push.mjs` and
  `server.mjs` are not this branch's). **Not verified:** a real push or a real `#jarvis`
  post (no restart here), iOS's showing of the two new lines, and the lead's reading of
  the `limit-reset` event.
- **Follow-ups:** (a) the channel's `EVENT_NAMES` (jarvis repo) knows neither
  `limit-warning` nor `limit-reset`, so the lead's tag says `event="unknown"`; a channel
  release, through Jarvis. (b) What the lead does on `limit-reset` (read the chat history
  and Discord, answer what is open, and not twice when the answer watch's event comes
  too) is his style rule to write; the event only states the fact. (c) If
  the lead moves to a model with its own weekly limit, that limit needs the full step
  (`ruleFor` in `server/lib/limit-warnings.mjs`).

## 22. Restart Jarvis from the page, with Face ID (board 98a30b15, P0; merged as main 70dd8bf and live 2026-11-20; Ultron GO, his L1, L2, L4 and Q1 in)

**Merged as main 70dd8bf and live since the 2026-11-20 restart (about 20:37Z) and web
build; built on `jos/recover-jarvis` from main 0c568da.** Ultron reviewed it 11-20: GO, four lows. L1, L2, L4 and
his Q1 sheet wording are in, on Jarvis's decisions; L3 (a lock in jarvis-recover itself, for
a second run beside a hung one after the 45-minute no-answer) is the jarvis repo's, its own
board item. Ultron's M8, after the outages of 11-19 and 11-20: when
Jarvis is down, Jeff brings him back from his phone with one tap and Face ID. Jeff only
cares that it reliably brings Jarvis back, and wants it simple. The README's "Restart
Jarvis from the page" is the reference; this is the state, the choices and the go-live.

- **What it does.** A card under the alert strip, on every tab, when the strip says the
  lead is down (his session five minutes gone, or a local `jarvis-down` alert): "Jarvis is
  down", Restart Jarvis, Bring Jarvis Back, and the run sheet's line with Copy. The tap
  opens a sheet (the confirm, then Face ID with the Stop's passkey); the server runs one
  fixed program, `/bin/bash ~/Projects/.worktrees/jarvis-release/bin/jarvis-recover` from
  `~/Projects`, and the card shows "Restarting Jarvis…", then "Jarvis restart: OK" or
  "NOT OK" with the script's last line, for 30 minutes. The Chat banner (offline, stuck)
  and the Chat ⋮ menu (always) open the same sheet. Every Jarvis-down push and alert now
  carries the line: "Jarvis is offline", a local `jarvis-down` push, the notifier's alert
  for the lead's session five minutes down (in `#pepper`; never in ntfy, L1 below), and the
  Needs you cards.
- **Ultron's fixes (11-20, on Jarvis's picks).** **L1:** the lead-down alert's ntfy copy
  carries no command, since anyone who knows the topic can publish to it and a forged
  "paste this" would look real. It says "Restart Jarvis in the Control Room (Face ID), or
  paste the line from the run sheet (Bring Jarvis Back) in a terminal on the mini"
  (`RECOVER_NTFY_LINE`); the entry's `ntfyMessage` reaches ntfy through the new
  `entryAlert` in `notify.mjs`, which server.mjs's notifier now uses. Web Push, `#pepper`
  and the page keep the command. **L2:** a run the ledger still has as `starting` at load
  (the server stopped between writing it and recording the pid) is closed like a
  no-answer, verdict `unknown`, line "The Control Room restarted while starting
  jarvis-recover; it may have run; see ~/Library/Logs/jarvis-recover.log". I dropped the
  "NOT OK:" Ultron's wording had, because a no-answer is not a NOT OK and the prefix would
  have made the verdict `not-ok`. **L4:** `recover-refused`, alerted and capped at one push
  per 10 minutes like `heal-tap-refused` (the rest counted): a Shortcut key on a POST
  (alerted only from the owner's login, as for heal taps), a paired non-approver on a
  POST, or a Face ID answer that fails (wrong purpose, expired, bad signature, malformed).
  The status GET never alerts, because every page reads it. **Q1:** runs stay
  unconditional. The status carries `jarvis: { health, stopped }` (health from the health
  panel's lead session, `unknown` when the panel isn't current; the stop flag
  `~/.local/state/jarvis/jarvis-stopped`). The sheet says "Jarvis looks up; this ends his
  current turn" and "Jarvis was stopped on purpose; this restart clears that" before Face
  ID (amber, `sheetNotes`), and `recover-asked`, its log line and the ledger record both.
- **How jarvis-recover behaves without a terminal (read 11-20 from the release
  worktree, 2e075be).** It does not block. Its only prompt is the Keychain unlock, and it
  asks only `if [ -t 0 ]`; the server gives it `/dev/null` as stdin, so a Keychain it
  can't reach ends the run at once with `NOT OK: this shell can't reach the login
  Keychain. Run: security unlock-keychain ...`. Run from this LaunchAgent, in the owner's
  login session, the Keychain is reachable (the probe is `security show-keychain-info`,
  status 36 only from an SSH shell). Nothing else in it reads stdin: the plugin commands
  have 120 s timeouts and jarvis-start runs claude in tmux. So the fixed command is the
  script itself, not `launchctl kickstart -k gui/501/com.jeff.jarvis.restart`: the script
  does more (stop flag, folder trust, the plugins, the dry run's ladder) and ends with the
  OK / NOT OK line the card needs, where the kickstart would run a bare `jarvis-start
  --restart` whose result would have to be dug out of a log. **No launchctl call is in
  this change.** The script's own restart is the protected step: it restarts the lead (a
  tmux window), on Jeff's Face ID only.
- **Choices to defend.** (1) The script, not the restart job (above). (2) Detached, output
  to a 0600 file, never a pipe: a restart of this server must not end a recovery half way
  (launchd ends the job's process group), and a pipe's reader gone would end the script on
  its next write (SIGPIPE). (3) A built environment (HOME, the restart job's PATH, LANG,
  `xcrun_nocache`, USER, LOGNAME, SHELL, TMPDIR) and nothing else, so a tmux server the
  script starts never carries `XPC_SERVICE_NAME` or other Control Room variables into the
  lead's session. (4) The server does not check that the lead is down before it runs (Ultron
  agreed, Q1): the page's stuck state is the page's alone, and a wrong "up" would block the
  one way back when it is needed; Face ID, the confirm (with "Jarvis looks up" when health
  says so) and the limits make it deliberate. The card only shows when the strip says down; the menu item is always there.
  (5) Limits: one at a time; 3 an hour, 8 a day, counted from the ledger so a restart of
  this server keeps them; checked before Face ID and again after. (6) Never killed: after
  45 minutes the card says "No answer" and a new run may start (jarvis-start's lock keeps
  two from overlapping); a late end still lands. (7) The passkey is the Stop's: one Face ID
  set-up per device, and a challenge names its purpose, so a Stop's answer can't start a
  restart. (8) After an OK, no second Restart for 5 minutes even if the alert is still on
  the strip (the health panel lags a poll or two); after a NOT OK the button stays. (9) The
  lead's down alert is its own message now instead of "1 service is down": in `#pepper`
  with the command, in ntfy with the ways back and no command (L1). (10) The events
  `recover-asked`, `recover-done` and `recover-refused` are alerted like a Stop (`#pepper`
  with the device and the line; ntfy its generic words), `recover-refused` capped.
- **To turn it on (Needs Jeff):** C&P; then add `"recover": { "enabled": true }` to
  `server/config.json` (a top-level key); then a **restart of the server** (the
  LaunchAgent is Vision's; the routes, the alert text and the config are server code);
  then `cd web && npm run build` in the main checkout (the card, the sheet, the banner, the
  menu). The build alone before the restart is safe: the page asks `/api/recover/status`,
  today's server answers 404, and the card shows the line to paste with no button.
  **Rollback, any of:** `touch ~/.local/state/jarvis-os/recover-off` (no restart; every
  restart refused, the card keeps the line); `"enabled": false` and a restart; or revert
  the commit, rebuild and restart.
- **After the restart, check (Jeff, on the iPhone):** the start log has `recover: Restart
  Jarvis from the page is on; 0 runs in its ledger`; Chat ⋮ shows "Restart Jarvis…"; it
  opens the sheet, and on a device without the Stop's passkey offers "Set up Face ID" (then
  `bin/chat-pair passkey <CODE>` at the mini). With Jarvis up, the sheet says "Jarvis looks
  up; this ends his current turn" in amber (Cancel there: no run). The first real run is a real restart of
  Jarvis, so only when he is down or with Jeff's say-so: the card goes "Restarting
  Jarvis…", then OK with the script's line, `#pepper` gets both events, and
  `server/data/chat/recover/` holds the output.
- **Checked again after Ultron's fixes (2026-11-20):** server **1,717** tests pass (7 new:
  L1's notifier alert, L4's two, Q1's four; the L2 assertion rewritten; the notifier's two
  source tests now match `entryAlert`, and one of them also runs it for the feed), local time
  and `TZ=Asia/Tokyo`, umask 022; web **369** (2 new: the sheet's notes, and that they sit in
  the confirm step), both time zones; oxlint adds nothing on the changed files; a web build to
  a scratch `--outDir` succeeds. 16 mutants over the new code (the ntfy words, `entryAlert`,
  L2's verdict, each `recover-refused` and its login check, the cap, the router passing the
  login check, `leadHealth`'s rules, the status and event fields, the stop flag's default
  read, `sheetNotes`): all 16 caught. **Not verified for these fixes:** the sheet's notes in a
  browser (unit and source tests only; the scratch https kit was gone), Safari, and a real
  ntfy or `#pepper` post.
- **Checked first (2026-11-20, before the review):** server 1,710 tests (1,688 on main; 22 new in
  `jarvis-recover.test.mjs`, four existing assertions updated for the new alert text and
  one source-test pattern widened for the new `recover` argument), under umask 022, local
  time and `TZ=Asia/Tokyo`; web 367 (359 on main; 8 new in `orbit-recover.test.js`, the
  local alert card's text test updated), both time zones; oxlint clean on every changed
  file (the older `chat-push.mjs` warning is not this branch's). One test runs a scratch
  script for real through `child_process.spawn`: no terminal (`[ -t 0 ]` false), the
  folder, its own process group (pgid = pid), no `XPC_SERVICE_NAME`, `TMUX` or other
  variable, and its last line as the result. 78 mutants over the server module, the
  routes' wiring, the alerts and the page logic: 74 caught on the first run, the other 4
  after tests were added (the ledger written before the spawn, a dead pid closed at load,
  a live pid still watched, the router's `owns`); the whole list rerun after. Headless
  Chromium against a scratch https server (worktree routes, step-up, recover module, a
  scratch HOME whose `jarvis-recover` is a fake script; CDP virtual authenticator for Face
  ID; port 8396, never :8322), 44 of 44 checks at 390 light and 1440 dark: the card and its
  44 px button, Copy, the Needs you card's line, Face ID set-up with the code confirmed at
  the "machine", the restart, the running card, OK with the line, no second Restart right
  after an OK, the result kept across a reload and put away with Done, the Chat banner and
  menu, Escape, NOT OK with the button back, the fourth run in an hour refused with the
  reason, a non-approver device with the card and the line but no button, no sideways
  scroll, no page errors. **Not verified:** the real jarvis-recover run by the server (it
  restarts Jarvis), Safari and the installed iPhone app (no WebKit here; Face ID on the
  device), and a real push with the new text.
- **Ultron's answers (11-20):** Q1 keep the run unconditional (done, with the sheet's
  words); Q2 the environment list is right, add no `TERM` or `JARVIS_*`; Q3 no command in
  ntfy (L1, done). His monthly sweep: `recover.enabled`, the `recover-off` file, the mode and
  count of `server/data/chat/recover.json`; re-vet `recoverProgram`, `recoverEnv`, `gate`,
  `PURPOSE` and any route added here. Open: L3, the lock in jarvis-recover (jarvis repo).

## 23. Late re-sends from the chat: an old message held for a tap and marked late (board 89248590, P1; merged as main 66e4011, seen 2026-11-20)

**Merged as main 66e4011 (seen 2026-11-20; built on `jos/stale-resend`).** Whether the
restart and web build it needs have happened isn't recorded here. The README's "Late sends"
paragraph (under the Chat tab) is the reference; this is the evidence, the choices and the
go-live.

- **What happened (2026-11-20).** Seq 1066 and 1067 came from the iPad at 20:38:49.021Z and
  .029Z. Their clientIds (`p_<ms in base 36>_…`, made at the Send tap) decode to 17:10:52Z
  and 17:11:00Z: written 8 s apart, at 12:10 ET, delivered 3 h 28 min later and 8 ms apart.
  The server had restarted at 17:10:12Z and took the Mac mini's own messages from 17:13Z,
  so the iPad's two requests never reached it then; Jeff re-sent the same terminal check
  from the iPhone at 17:38Z (seq 1024). No earlier copy of either clientId is in the store.
  The service log shows "Jeff's iPad turned notifications on" at 20:38:52.8Z, 3.8 s after
  the two arrived: `resync()` runs only when the page loads (main.jsx), so the iPad page
  reloaded right then. That fits the old page waking, its two held sends going out, the
  reload hold (`hasUnsent`) letting go, and the build watch reloading for the 70dd8bf
  build.
- **Root cause.** The page never re-sends by itself: `useChat.js` sends once in `send()`
  and again only from the Retry button; the service worker has no fetch handler and no
  queue; nothing persists a bubble across a reload. Two sends written 8 s apart can't land
  8 ms apart from taps. So the two `fetch` POSTs most likely sat in the iPad's network
  layer while the page was suspended, with no timeout on the page's side, and went out
  when it woke. **Not proven:** which WebKit or network state held them (no WebKit here,
  and the iPad's own logs aren't readable). Either way the server stamped the arrival time
  (`at`), the page sent no compose time, and the lead had nothing to tell the two apart
  from new messages.
- **The fix, and why this one.** The server is the one place that sees when a request
  lands, so the gate lives there and works whatever held the request: the page sends
  `composedAt` and `confirmed`; a first attempt older than 5 minutes is refused with 409
  `stale` and not stored; the bubble asks "Send now" with the time it was written; a tap
  sends it, marked late in its meta, on the page ("written 12:10 PM") and on the lead's
  inbound line (a leading `[Written 12:10, delivered 15:38: … late …]` note plus a
  `composedAt` field; the note's times carry their zone since §43). The clientId dedup runs first, unchanged, so a retry of a stored
  message still answers 200 `duplicate`. A page from before this change is covered too:
  without `composedAt` the server reads the time in the clientId. Considered and not
  taken: a page-side timeout or age check alone (a suspended page's timers don't run, and
  the held request can go out before the page's code does) and a service-worker queue
  (more moving parts, and the worker has no fetch handler on purpose).
- **Choices to defend.** One window, 5 minutes, for both the hold and the mark. `confirmed`
  is a boolean, not a tap time: a time would compare the device's clock with the server's
  twice, and a slow device clock could then never send. Every Retry counts as a tap, so a
  fresh failure retried at once goes as before. The note goes in the inbound text because
  today's channel shows only the arrival time (`ts`); the stored text stays as typed.
  Uploads waiting on a held message stay pending (an hour), so Send now within the hour
  needs no new upload.
- **Limits.** The device's clock is trusted: ahead of the server's counts as now (the old
  behaviour); more than 5 minutes slow would hold every first send for a tap. A held Send
  now tap can itself arrive late; it is stored, but marked late on the page and for the
  lead. A message held more than an hour with photos fails its Send now with "an
  attachment id is unknown" (the uploads expired), and the bubble keeps asking: Discard and
  send again (an older gap, not this branch's).
- **Checked (2026-11-20):** server 1,724 tests (7 new in `chat-late.test.mjs`, one of them
  replaying the 11-20 pair: two bodies made 8 s apart landing 3 h 28 min later 8 ms apart),
  web 374 (5 new in `orbit-chat-late.test.js`), both in local time and `TZ=Asia/Tokyo`;
  oxlint clean on the changed files (four older warnings in `chat-routes.mjs` aren't this
  branch's). 18 mutants over the server module, the route, the inbound line and the page
  logic, all caught. Headless Chromium against a scratch server (port 8397, the worktree's
  chat routes on a clock the check moves, the page built to the scratchpad): the first
  POST held by `page.route` while the server's clock jumps 3 h 28 min, then released: 12
  of 12 checks at 820 and 390 px (the 409 hold, nothing stored, the log line, "Written …,
  not sent" with Send now and Discard, Send now as a tap with the same clientId and time,
  stored once with `meta.composedAt`, "written …" under it, a later fresh send unmarked).
  A mutant build whose Retry sends no `confirmed` failed 5 of them. **Not verified:**
  Safari and the installed iPad app, and what WebKit really did with the two requests.
- **Go-live (Jeff, after Ultron and C&P):** a web build and a Control Room restart. Order
  doesn't matter much: an old page against the new server has its stale sends held and its
  Retry refused again (no `confirmed`), so it must Discard, which also lets the build watch
  reload it; a new page against the old server sends two extra fields the old route
  ignores.
- **The channel (jarvis repo, not edited here):** `messageNotification` in
  `jarvis-local/plugins/jarvis-channel/server.mjs` builds the tag with `ts: isoOf(ev.at)`
  only. Proposed: when `ev.composedAt` is a safe integer, add `written: isoOf(ev.composedAt)`
  and `late: '1'` to the tag's meta, and one line in the instructions ("a tag with late="1"
  was written at `written`, long before it arrived: read it as of then"). Then the server's
  text note could go. Until then the note does the job.
- **Ultron's M1 (2026-11-20 review), fixed in §41:** the note was on the inbound stream
  only; the restart catch-up and the history call showed late messages without it.

## 24. Restart Jarvis warns before it stops agent runs (board d8f27c49, P1; on main as b8c148d, live per Jarvis's 2026-11-21 brief)

**On main as b8c148d (2026-11-20), live.** Ultron's M1 on it (a partial sessions read
counted as known) is fixed in §28. README "Restart Jarvis from the page", bullet "Agent
runs", is the reference; this is the why, the choices and the go-live.

- **What happened (2026-11-20 16:14 ET).** Jeff tapped Restart Jarvis (§22) while two agent
  runs were going; the restart ended the lead's session and both runs with it. Jeff: "I just
  don't want you making ridiculous mistakes that should be easily avoidable, like asking to
  restart mid process".
- **The fix.** The status lists the runs a restart stops (`agents`), the sheet says so before
  Face ID with Cancel the default, and the server refuses (409) a restart whose POSTs don't
  name each run, so a page with an old status can't skip it. With no runs, the sheet is as
  before (one difference: its button reads "Checking…" for the moment the fresh status read
  takes after the sheet opens).
- **Choices to defend.**
  - The source is the live agents panel, reused, not a new read: `runsAtRisk` filters its
    rows to subagents in the session named as the lead's (the same name test as the Stop
    buttons' `stoppable`). Routines (`claude -p --agent`) and other sessions' subagents are
    left out because a restart doesn't stop them; a warning that names them would be wrong.
    The cost: a subagent of a lead session that lost its name would go unlisted (the Stop
    buttons share that limit).
  - The confirm names run ids, not a yes/no flag: a run that starts after the warning was
    read needs a new confirm, and a run that ended since doesn't.
  - Not current is a warning, not a pass: when the panel is stale, missing or cut, the
    sheet says the runs can't be seen and the confirm must say `unseen`. One extra tap,
    never a missed warning. A page served before the server restart (no `agents` in the
    status) warns the same way.
  - Checked twice on the run POST: before Face ID is used, and after it, just before the
    run's claim (no await between), so a run that started while Face ID was up is caught.
  - Quiet runs are still listed, marked "quiet N min": when Jarvis is down his runs may be
    dead already but stay on the panel up to 15 minutes; the mark says so, the warning
    still asks.
  - The ask's event (`recover-asked`) names the runs stopped, so the lead knows what to
    re-brief when he is back.
- **Limits.** The panel is read once a minute, and the after-Face-ID check reads that same
  panel, so a run started in about the last 2 minutes, plus the restart's own time, may not
  be listed (corrected 2026-12-07, board 0bf28bcd: this said "the last minute"). Over 20
  live runs (the panel's bound) counts as not known.
- **Checked (2026-11-20):** server 1,730 tests (6 new in `jarvis-recover.test.mjs`), web
  378 (4 new in `orbit-recover.test.js`), both in local time and `TZ=Asia/Tokyo`. In this
  agent's shell (umask 077), `acks.test.mjs`'s "a fresh file, with the default mode" fails
  on main too; with umask 022 all 1,730 pass. 16 mutants over the server module and the
  event line, 6 over the page logic, all caught. oxlint clean on the changed web files.
  Built to the scratchpad (live `web/dist` untouched). Headless Chromium against a fake
  status server, 36 of 36 checks at 390 and 820 px: no warning and today's buttons with no
  runs; the warning text first, Cancel focused and filled, Enter cancels and posts nothing,
  Restart anyway sends both ids; "can't see" sends `unseen`; a stale status gets the 409,
  then shows the list and "changed since this opened". Light and dark screenshots looked
  right. **Not verified:** Face ID through the real server end to end in a browser (the
  route tests cover it with a software authenticator), Safari, and the iPhone/iPad.
- **Go-live (Jeff, after Ultron and C&P):** a Control Room restart, then a web build. Either
  order is safe: a new page against the old server warns that it can't see the runs (the
  old status has no `agents`) and sends a field the old routes ignore; an old page against
  the new server gets the 409 when runs are live and shows the server's error, so a restart
  waits until the build reaches it.

## 25. The idle wake-up goes after a busy day and while Jarvis talks (boards 8a13e971 and 638d21d2, P0; on main as dc929c2 with Ultron's M1, live per Jarvis's 2026-11-21 brief)

**On main: fd65a3f (the fix, Ultron's GO 2026-11-20) and dc929c2 (his one medium, M1,
the weekly reserve for the days left), from `jos/idle-wake-fix`; Jarvis's 11-21 brief calls
dc929c2 live. Jeff picked option (a), the day-ahead gate.** README "The idle wake-up" is
the reference; this is the why, the evidence, the choices and the go-live. Jeff raised the
burn-down not running three times on 11-20 ("Why is it so hard to get this next best to due
process to run?") and said "Yes fix it and go" on 638d21d2 (21:33 ET).

- **Why it went quiet (8a13e971).** Not the lead tracking: the weekly gate. The wake-up
  needed every weekly limit projected under 100% to its reset, and the projection follows the
  last 24 hours (§18), so a busy day of runs pushed it over. Replaying the real `/usage`
  history through main's `idleCheck`: all models sat at 60-67% and projected 100-113% from
  11:00 ET, so the rule read `week-high` every pass except 10:15-10:45, 14:30 and 15:00-15:15
  ET, exactly where the two made wake-ups fell (10:13 and 15:15). Replaying the transcripts for
  the sessions half: no live run and the lead quiet 10 to 140 minutes over 17:00-19:00 and
  19:10-21:29 ET, and the new lead session after the 19:02 restart was found by its name. The
  log has no line for `week-high` (only made and not-sent are logged), which is why it looked
  like nothing at all. Morning 07:00-10:13 was the same: 100-122% projected.
- **The fix.**
  - Weekly gate: every weekly limit **a day from now** at its pace (`weekAhead`: the
    projection to the reset cut to one day) under its bar (`weekBar`: 90% less 5 points for
    each day past the first left to its reset, Ultron's M1; 60% with no reset printed). The
    real history replayed: `idle` from 06:00 to 16:00 ET on 11-20, `week-high` 16:30-19:00
    (67%, 106-113% projected), `idle` 19:30-21:30 as the rate eased, `week-high` again at
    22:00 (68%, 108%: 82% a day on against a bar of 80.6%). Over the whole history (hourly)
    it opens 89 hours the old rule closed and closes 170. In effect it paces the burn-down to
    end the week near 90% rather than stopping it.
  - Lead's own session not read (638d21d2): `idleCheck` no longer looks at `agentWork`; the
    settle is 5 minutes from the first idle pass (it was 10 minutes from the later of that
    and the lead's last request).
  - Spacing: 15 minutes after a wake-up a run followed; 1, 2, then 4 hours while unanswered
    (as before). Events ledger floor: one in 15 minutes and 48 in any 24 hours.
  - Words: `… Session at 12%; weekly limits at most 61% now and 70% a day from now at their
    pace. …` (was "highest weekly projection N%"; the channel passes the text through, and
    only its tests quote the old words).
- **Choices to defend.**
  - A day ahead under a bar, not dropping the projection (Jeff's pick, (a)): without it
    nothing would slow the wake-ups before a limit reached 90% at a heavy pace. The
    alternatives were percent-only (simplest, no warning before 90%) or keeping the
    projection under 100% (silent after every busy day, the bug).
  - The reserve (Ultron's M1): 5 points a day past the first, fractions counted, so the
    bar rises smoothly to 90% on the last day. A limit with no reset printed gets the full
    week's 60%; a weekly limit at 0% prints none, and 0% passes it.
  - 5-minute settle: one pass of confirmation after a run ends, so the lead can chain the next
    run itself after reading a report before a wake-up lands.
  - 48 a day, not 30: with nights on (Jeff 21:37 ET, `quietHours: false`) a day of half-hour
    runs, each answering a wake-up, makes about 41 (scratch integration of the real check and
    events module); 30 would have stopped it by late afternoon. The back-off, not this cap,
    is what stops spam: an ignoring lead gets 8 in 24 hours.
  - Any live run answers a wake-up (a routine's or one Jarvis started for a chat too): it
    shows the lead is acting, and the 15-minute floor still holds.
- **Checked (2026-11-20):** server 1,736 tests in local time and `TZ=Asia/Tokyo`, web 378.
  New or rewritten: `proactive-idle.test.mjs` (36; the busy-day reproductions, one through
  the real `buildUsagePanel`, the lead-busy one, the bar, and 11-20's real 68% reading),
  `proactive-idle-events.test.mjs` (13, the 15-minute floor and the 48 cap). 26 mutants for
  fd65a3f and 8 for M1, all caught after three redundant checks were removed (a percent
  gate implied by the day-ahead one, the week's upper bound implied by ahead's, and a
  clamp on a past reset that the bar's own floor already gives). **Not verified:** a wake-up made by the live server (it needs the restart), and
  how Jarvis acts on one mid-conversation.
- **Go-live (Jeff, after C&P of the M1 change):** a Control Room restart only (server code; no web
  build, no config change; `proactive.idle` already has `enabled: true` and
  `quietHours: false`). Check after: the start line still ends `idle wake-up on (nights too)`,
  and within about 10 minutes of the board sitting idle with the weekly bar open a line
  `proactive: an idle wake-up to the lead's event (made)` (on the 22:00 ET reading of 11-20
  the bar was shut, so none may come until the day's rate eases). Undo: `~/.local/state/jarvis-os/idle-off` stops wake-ups with no
  restart. Check for live agent runs before the restart.
- **Next:** the log line when the rule is held is §26 (board 5c27ade0).

## 26. The idle wake-up says why it is held (board 5c27ade0, P2; merged as main d5d4aaf, 2026-11-21)

**Staged, not committed, on `jos/idle-blocked-log` (worktree
`~/Projects/.worktrees/ccr-idle-blocked-log`, from main dc929c2), one commit with §27.**
README "The idle wake-up", bullet "The log", is the reference. A held wake-up wrote nothing, so on 11-20 a
quiet afternoon took two replays to read as `week-high` (§25).

- **What it does.** One line when a held spell starts, with the reason and that pass's
  numbers, and one when a wake-up is next offered. Replayed over the real `/usage` history
  for 11-20 06:00 ET to 11-21 07:30 ET (an invented board, no run ever live), the check
  would have logged:
  `2026-11-20T21:25Z proactive: the idle wake-up is held (week-high): week (all models) at 79.8% a day from now at the last 24 h rate, its bar 79.5% (66% now, 3.1 days to its reset)`,
  `2026-11-21T00:10Z proactive: the idle wake-up is no longer held (week-high, first seen 2 h 50 min ago)`,
  the wake-up's line, then `02:45Z … held (week-high): … at 81.9% … its bar 80.6% (68% now,
  2.9 days to its reset)`; with §27 it opens again at 03:40Z (the replay is in §27).
- **Ultron's two lows (board 2190d996, 11-21), in:** a new reason is said only once it
  holds two passes in a row, so a reason flipping pass to pass (`usage-not-current` and
  `week-high`) or lasting one pass is never said (`heard` beside `held`; the passes a spell
  doesn't count neither confirm nor forget it; an offer forgets it). He offered that or
  "skip a repeat within 30 min"; two in a row was picked because a strict flip then logs
  nothing at all, where a 30-minute rule still logs both reasons twice an hour. Cost: a
  held line comes one pass (5 min) later, with that pass's numbers. His delta L1 (11-21)
  is in too: after six flips with nothing said, one line names both reasons (`… is held
  (week-high), flipping pass to pass with usage-not-current`), once a spell. And
  `daysToReset` is the one figure for the bar and the line (in spans of `IDLE.aheadMs`, as
  he asked).
- **Choices to defend.**
  - `running` and `settling` neither start nor end a spell. A run is the burn-down
    working, and a week-high spell interrupted by runs all day would otherwise repeat once
    a run; the settle is one pass after every run by design, so saying it would be a line
    a run with nothing in it. Anything held longer shows as another reason.
  - The wait right after a wake-up is not said: the wake-up's own line now ends with the
    back-off it starts (`the next no sooner than 15 min on if a run follows, else 1 h`, then
    2 h, 4 h), so a log of them reads 1-2-4-4 without a second line each. A wait met any
    other way (after a restart, or a week-high spell that opened inside the back-off) is
    said.
  - The spell is in memory, not in `proactive.json`: the second pass after a restart says
    what holds it, which is what a reader after a restart wants. No state-file change.
  - The "no longer held" line comes before the offer, sent or not (a daily cap shows as
    the existing `was not sent (held)` line after it); its span counts from the spell's
    first pass, runs in between included, so it says "first seen … ago", not "held for".
  - `week-high` names the limit furthest over its bar (by its limit-warnings name, never
    the panel's raw label: an odd label reads `week (one model)`). Percent and bar to a
    tenth, as the gate compares raw figures.
  - The view (`GET /api/proactive`) is unchanged: the numbers go to the log only.
- **Also:** Ultron's 11-20 delta L1/L2: `weekAhead`'s comment is back above `weekAhead`
  (it had ended up above `weekBar`'s).
- **Checked (2026-11-21):** server 1,743 tests in local time and `TZ=Asia/Tokyo` (7 new in
  `proactive-idle.test.mjs`: the reserve bar on 11-20's real reading with 13 passes and one
  line, no repeat across a run, every reason's words, quiet hours, the unsaid and said
  waits, the end line before a not-sent and an error, the words' edge cases), web 378.
  21 mutants, all caught (one first missed: the days clamp, until the test used a reset six
  hours past instead of one). **Not verified:** the live server's log (needs the restart).
- **Go-live (after C&P):** with §27, a Control Room restart only (server code; no build, no
  config). Check live agent runs first. After it, the second pass logs a held line if
  anything holds the wake-up.

## 27. A quiet night opens the idle gate: the lower of the day's and the last six hours' pace (board 07cb0505, P1; merged as main d5d4aaf, 2026-11-21; superseded by §29)

**Superseded 2026-11-21 by §29:** the weekly gate no longer reads any pace, and the six-hour
`pace.short` is gone. Kept below as the record of what was tried.

**Staged with §26, not committed (same worktree and branch). Jeff said "Go" 11-21.** README
"The weekly projection follows the last day's rate", bullet "A second, shorter rate", and
"The idle wake-up", rule 2 and "Why the lower of two paces", are the reference.

- **The miss.** Overnight 11-20/21 all models sat at 69% from 22:02 ET (no run from 23:49
  to 07:39), but the day-ahead figure used the last 24 hours' rise (+14 from the busy
  11-20): about 83% against a bar of 81-82%, so the wake-up was held until 07:35 ET and
  the board was not burned down overnight, which Jeff wants ("so we're not wasting tokens
  on them during the day").
- **What it does.** The usage panel gives each weekly limit `pace.short` (its percent six
  hours back and the true span, only when no two readings in those hours are over 30
  minutes apart); `weekPace` takes the lower of the day's figure and `pct + (six-hour rise
  + 1) x 24 h / span` (to the reset when under a day). The added point is Ultron's delta
  M1 (11-21): percents are whole, so a rise of up to a point reads as none, up to 4
  points a day (flat at 78% may be 78.95%, a pace near 82% against a bar of 80.6%). The held line names the rate it read
  ("at the last 6 h rate" / "at the last 24 h rate"). The session gate, the bar and
  reserve, the spacing and the projection on the page, the alerts and the mod are
  unchanged.
- **Replay (real `/usage` history, the real check, an invented 3-item board, no run ever
  live, nights on, 11-20 06:00 ET to 11-21 08:00 ET).** Old: wake-ups at 00:10Z, then held
  from 02:40Z to 12:35Z (07:35 ET). New, with M1's point: held 02:45Z (68-69%, the day's
  rate), open from 04:40Z (23:40 ET; 81.0% a day on, 2 points in six hours plus one,
  against a bar of 81.0%; 73% once flat six hours, from 09:02Z), wake-ups at 04:45Z,
  08:45Z and 12:45Z (23:45, 03:45, 07:45 ET), spaced by the unanswered back-off (4 h,
  since no run ever follows in a replay). From a fresh state at 02:30Z, after the 02:35Z
  wake-up both make: new 04:45Z, 06:45Z, 10:45Z; old none until 12:35Z. Without M1's point
  it had opened at 03:40Z. The gate alone, every 5 min of that span: 159 passes open under
  both, 57 held under both, 96 opened by the new rule, none closed.
- **Busy stretches still hold.** 11-20 21:20Z-00:05Z (16:20-19:05 ET, 10 points in six
  hours; 110% at six hours, 80% at the day's rate, bar 79.5%): held under both. Hourly over
  2026-10-08 to 11-21 the new rule opens 29 of the 183 hours the old one held (28 with a
  six-hour rise of 2 points or less) and closes none. The busiest days, 11-13 to 11-16 (a
  limit at 100%), stay held every hour. The trade-off is 11-12: after a heavy night the
  morning ran 4 points in six hours on all models (51%, bar 72%), so it opened 06:10-11:15
  ET and held again as the heavy afternoon began, through the evening (Fable from 51% to
  82%).
- **Choices to defend.**
  - The lower of the two, not a blend: a blend (say half each) keeps 11-12's morning held
    but opens the quiet night later and less often; the gate is read every 5 minutes, so
    a run that picks the pace back up closes it within a pass or two, and the reserve bar
    is what bounds the week. If Jeff wants it stricter, a blend or a cap on the six-hour
    rise is a one-line change.
  - Six hours, plus a point: it opened the night at 23:40 ET, 98 minutes after the last
    point. The day's rate keeps no added point: whole percents hide at most a point a
    day there.
  - A gap over 30 minutes in the six hours drops the short rate (the day's rate stands):
    an early reset and a climb back inside a gap would read as quiet. The history had 9
    gaps over 6 minutes in 14,362 readings since 10-01.
  - Read only by the gate: the page, alerts and mod keep the 24 h projection and its words.
  - With no projection (the first 10% of the week) the percent stands, as before; the short
    rate can only lower a figure, never raise it.
- **Checked (2026-11-21):** server 1,752 tests in local time and `TZ=Asia/Tokyo` (9 new:
  the gap rule and the panel's `pace.short` in `pace-recent.test.mjs`; `weekPace`,
  `daysToReset`, the real night through the panel at 05:00Z, the busy evening at 21:30Z,
  the night pass by pass (first wake-up 04:55Z on these readings, 12:35Z without the
  short rate), Ultron's flat 78% against an 80.6% bar (held), the two-pass rule with the
  six-flip line, and the rate words in `proactive-idle.test.mjs`), web 378. 37 new
  mutants: 35 caught (a null percent only after a test for it was added), 2 equivalent and
  their code removed as redundant; 9 more over M1 and L1, all caught; a no-op baseline
  survived each run, as it must. The 18 mutants of §26 that still apply, all caught.
  **Not verified:** the live log after the restart.
- **Go-live (after C&P):** the restart in §26.

## 28. Two fixes in one branch: the restart warning on a partial read, and Waiting on you per tool use (boards 54b191ec and 9fb32c4d, P2; merged as main bb64ee0, 2026-11-21)

**Staged, not committed, on `jos/warn-wait-1121` (worktree `~/Projects/.worktrees/ccr-warn-wait-1121`,
from main d5d4aaf, no upstream).** Ultron reviewed it on 11-21: GO once his M1 was in; his
M1, M2 and L2 are in; L1 and L3 are a P3 follow-up (below). README "Restart Jarvis from the
page" (bullet "Agent runs") and "A session waiting on you" (the paragraph "Which tool use
ends a permission wait", the hook entry and the apply script) are the reference.

- **54b191ec, the restart warning (Ultron's M1 on §24).** `runsAtRisk` counted the panel as
  known whenever its status was ok, so a pass that missed the lead's transcript (his
  subagents then carry no session name and drop out) or a run's `.meta.json` gave
  `known: true, runs: []` and the warning passed quietly. Now `known` is false when the
  pass has any `unreadablePaths` or `unavailableRoots` (or lacks either list), and when any
  live subagent run is in no named session (new `liveAgents.unplaced`, counted over every
  live run, not only the 20 sent; a panel without the count is not known either). Not
  known means the sheet asks for the `unseen` confirm, one extra tap.
  - *Ultron's M1 on the first draft:* that draft asked "health up and no lead-named
    session read" (`leadSeen`), but the week's read nearly always holds an older Jarvis
    session, so it was true when it mattered. The real gap is the current lead session
    before its first name line: its runs land in no session. `unplaced` catches that
    whatever health says; `leadSeen` and the health argument are gone.
  - *Cost:* a live subagent of any unnamed session (a terminal started without `-n`) also
    makes a restart ask for `unseen`. Both lists were empty on the live panel on 11-21 during
    this run (read-only GET); a file with an oversized line stays in `unreadablePaths` for
    its week, and every restart asks for `unseen` until it ages out.
- **9fb32c4d, Waiting on you.** The 11-12 wait (opened 15:37:37.017) was cleared at .296 by
  a background general-purpose subagent of the lead's session, whose Bash ended then
  (checked in its transcript, names and times only); the lead's own Bash waited
  15:37:18 to 15:54:12. Subagents post hooks under their session's id, with `agent_id`.
  No hook that sees a prompt carries a `tool_use_id` (2.1.330's schema: `Notification` has
  the session only; `PermissionRequest` the tool, input and `agent_id`), so the match is by
  thread and tool, with the run's start time (`at - duration_ms`). The rules are in the
  header of `server/lib/needs-you.mjs` and the README.
  - **Choices to defend:** `PermissionRequest` notes an ask and opens no wait (the
    Notification still does, a few seconds later, so quick answers never flash on the
    page); a same-tool call that started before the ask is not its answer; a same-thread
    call that started 10 s after an ask ends it (a denied prompt writes no PostToolUse);
    `Stop`/`UserPromptSubmit` no longer end a subagent's ask (Jarvis's turns end while his
    agents wait on a prompt), so `SubagentStop` is hooked to end those; an idle or question
    wait ignores subagent tool calls; with no ask known (the old entries, or a restart
    between ask and Notification) everything clears as before; agent ids are kept only as a
    16-hex hash and never logged; a subagent's event is checked for order but never moves
    the session's newest time (else its newer posts would make the lead's Notification
    stale); an ask is never stale; a stale post that answers the last ask still ends the
    wait (times are compared on the ask).
  - *Ultron's L2:* an odd `agent_id`, `tool_name` or `duration_ms` is read as absent, never
    a 400 (a lost post would lose its clear); tool names may run to 200 characters for long
    MCP names, and any non-empty agent id is hashed.
  - **Limits:** two calls of one tool in one thread at once, one asked and one not, where
    the unasked one started after the ask: it clears the wait (the old bug, narrowed to that
    case). A denied prompt whose thread neither calls another tool 10 s later nor ends keeps
    the wait until the 30-minute lapse. In the restart window (asks forgotten), any call
    clears, as before.
- **The hook change, Ultron's M2.** A hand paste of README's `PermissionRequest` key would
  replace the live synchronous Bash exact-command entry, so README now shows that list
  merged (the Bash entry first, as its own section gives it; a test keeps the two equal),
  and `deploy/add-needs-you-matching.py` makes the change: a dry run by default (prints the
  change to `hooks` only, never the rest of the file, which can hold an `env` token), then
  `--apply` (a 0600 backup first, a temp file renamed over, read back). It swaps the filter
  in the five needs-you commands and appends the three entries; it refuses, changing
  nothing, unless it finds exactly the five 2026-11-12 commands and exactly one
  synchronous Bash exact-command entry, and unless the result only appends (which keeps
  that entry unchanged in its place); a second run refuses. It writes two-space JSON, as
  Claude Code does, and says so when the old layout was another. Tested only on fixture
  copies (`add-needs-you-matching.test.mjs`); never run on the real file. The swap
  script's test and this one share the frozen 11-12 entries
  (`server/test/helpers/needs-you-hooks-1112.mjs`).
- **Checked (2026-11-21, after the review fixes):** server 1,768 tests in local time and
  `TZ=Asia/Tokyo` (under umask 022), web 378 in both. 58 mutants over the three modules and
  the script: 56 caught, 2 equivalent (PermissionRequest in `OPENING_EVENTS`, unreachable
  behind the ask check; and a separate "Bash entry unchanged" check that the append-only
  check already implied, which I folded into it, naming the Bash entry in its refusal);
  two no-op baselines survived, as they must. oxlint clean on the changed files (one older
  warning in the recover test). The README filter was run through `/usr/bin/jq` on a
  2.1.330-shaped subagent PostToolUse: thread, tool and run time through; input, response
  and id not. **Not verified:** real hook posts from Claude Code (they need the settings
  change), that `PermissionRequest` hooks fire for every prompt a `permission_prompt`
  Notification follows (if one doesn't, that wait clears as before), that `duration_ms`
  excludes the prompt time as the schema says (Ultron's L3), and the script on the real
  settings file.
- **Follow-up (P3, Ultron's L1 and L3):** L1 (a stopped run's ask holding waits open) is
  fixed in §36; L3 (`duration_ms` read on the schema's word) is a live check for Jeff,
  written in §36. A leftover ask from a classifier-approved call whose answer didn't match
  can still hold a wait until the 10-second rule or `Stop`.
- **Go-live (Jeff, after C&P):** a Control Room restart (server code only; no web build),
  with no agent runs going. Then, in a terminal, the hook script: a dry run, read its diff,
  then `--apply`:
  `cd ~/Projects && /usr/bin/python3 -I claude-control-room/deploy/add-needs-you-matching.py`
  `cd ~/Projects && /usr/bin/python3 -I claude-control-room/deploy/add-needs-you-matching.py --apply`
  The new server clears as before on the old entries; on the old server the new entries
  would open a wait on `PermissionRequest` a few seconds early and get 400s for
  `PostToolUseFailure` and `SubagentStop` (posts lost, no harm). Restart first.

## 29. The idle wake-up's weekly gate is the percent now, under 90% (Jeff's decision 2026-11-21; merged as main e897791)

**Jeff, 2026-11-21:** "Yes just freaking do it but can the weekly at 90". The day-ahead
gate held the wake-up at 72% weekly that day, and he had seen runs not going three days
running. So the only weekly gate is now: every weekly limit's percent now under 90%
(`IDLE.weekPct`). The session gate (under 75%) is unchanged. README "The idle wake-up"
is the reference. **Since 2026-12-03 (§74) only the all-models weekly limit is the gate;
a model's own is said in the wake-up and holds nothing, and the words below changed.**

- **Gone:** `weekPace`, `weekBar`, `weekAhead`, `daysToReset` (`lib/proactive.mjs`),
  `IDLE.aheadMs` and `IDLE.reservePerDay` (`lib/proactive-text.mjs`), the wake-up's
  `ahead` field, and the six-hour `pace.short` with `SHORT_LOOKBACK_MS`,
  `SHORT_MAX_GAP_MS` and `recentBaseline`'s `maxGapMs` (`lib/pace.mjs`,
  `lib/usage-panel.mjs`), which nothing else read. Their tests went with them. The
  24 h projection stays: the dashboard, the mod, the alerts and the proactive check's
  `week` rule read it.
- **Words:** the event now ends `Session at 12%; weekly limits at most 40%.` (no "a day
  from now"); the held line reads `proactive: the idle wake-up is held (week-high): week
  (all models) at 91%, its bar 90%` (the highest weekly limit). The cleared line and the
  rest of the held-line rules (two passes, flips) are unchanged.
- **Checked (2026-11-21):** server 1,758 tests, web 378 (the markdown timing test failed
  once while the server suite ran beside it, then passed alone). Five mutants on the new
  gate and its words, all caught. The replay of the 11-20/21 night through the real panel
  now opens at 03:05Z, the first pass after the 5-minute settle, never held. **Not
  verified:** the live service (it needs the restart below).
- **Go-live (Jeff, after C&P):** a Control Room restart (server code only; no web build),
  with no agent runs going.

## 30. The quiet ceiling: a quiet mark ends when the log is too old (board 08469021, P2, Ultron's M1; merged as main bfebfa5, live per Jarvis's 2026-11-21 brief)

**Why:** loop 1's quiet mark proved only that the job exits 0, and it never ended: a job
that exits 0 but has stopped doing its work (a mount script that no longer mounts, say)
would read quiet for ever. Now a quiet mark ends once the log is older than
min(max(24 h, 4 times job-status's `max_age_hours`), 7 days). README, "Self-healing
loops", "The quiet ceiling", is the reference.

- **The rule, and why this one:** `max_age_hours` is already job-status's own allowance on
  the log's age, counted from its last write (`expected_max_age_hours`, jarvis/status.py),
  so the ceiling is a multiple of it on the same clock, strictly older as job-status's
  `age > allowed`. Counting from the log's write rather than from the mark means a restart
  (the marks live in memory) can't start the clock again. The overlay now passes
  `maxAgeHours` on a `staleLog` crons entry; the runner reads it each pass. Ceilings today:
  a 3-minute job 24 h (the floor), daily 104 h, weekly and monthly 7 days (the cap; 4
  times would be 32 and 128 days).
- **What happens at the ceiling:** the loop closes as `escalated`, reason `log-ceiling`
  (no launchd read); the alert goes red, pushes ("1 job failed") and wakes the lead, as
  any job failure does. A log already past it opens no loop and gets one ledger line, not
  one a day (one per instance only while the ledger keeps it: 30 days, 2,000 lines). A
  quiet mark the ceiling ends counts for the hour's comeback rule, after a restart too. The
  check runs before the ack (an ack holds back a push, never a mark) and closes a loop
  still checking too. `/api/loops` quiet entries carry `endsBy`;
  the Loops panel shows it from §31 (board 0b0dcf81).
- **Ultron's review (11-21): GO with four lows, all fixed on the branch.** L1, a ceiling
  close of a quiet loop now sets the quiet's end, so another instance within the hour is a
  comeback (and after a restart, a last ceiling line of a healed instance says when it
  ended); L2, "one line per instance" is worded as lasting while the ledger keeps it; L3,
  the 7-day cap (Jarvis's and Ultron's pick), which also ends the Infinity a huge allowance
  gave; L4, the end-to-end test's row words now follow its clock.
- **Checked (2026-11-21, after the lows):** server 1,766 tests (8 new, 3 extended) in local
  time and `TZ=Asia/Tokyo`, web 378 (before the lows; no web code changed). 23 mutants
  over the ceiling code (rule, factor, floor, cap, strict bound, unknown log time, NaN
  allowance, both runner checks, the one-line guard and its instance match, outcome,
  per-pass allowance, ack order, `endsBy`, the overlay field, and L1's end in memory, its
  quiet-only condition and its restart rebuild), all caught. One end-to-end test runs the notifier: no push while quiet, one push and one
  event at the ceiling, none after. **Not verified:** the live service (needs the restart
  below), and a real job reaching the ceiling.
- **Go-live (Jeff, after C&P):** a Control Room restart (server code only; no web build, no
  config change), with no agent runs going. The quiet marks are in memory, so the restart
  re-checks any quiet job from scratch, and one already past its ceiling then goes red and
  pushes once.

## 31. ntfy says only a fixed title, and the Loops panel says when a quiet ends (boards 704e981b and 0b0dcf81, P3; merged as main fd42973, 2026-11-21)

**Why (704e981b):** Jarvis's own ntfy alerts carry no command or link since jarvis af1852e,
and Jeff was told the rule: an ntfy alert that tells you to run something or tap a link is
forged (anyone who knows the topic can publish to it). That holds only if the Control Room's
ntfy pushes agree. README, "Push notifications", is the reference now.

- **What each ntfy path could send before (main bfebfa5).** One function posted to ntfy
  (`publish` in `server/notify.mjs`), with only `Title: Control Room` and `Priority`
  headers, never Click, Actions or Attach, so no button or tap target. Its body was the
  caller's text, and `sendAlert` sent `ntfyMessage ?? message`:
  - the notifier's alerts (`lib/push-alerts.mjs`): counted kinds (`1 job failed — open the
    dashboard for detail`, services, waits, other), fixed words with a count; `limit`,
    `projection` and `credits` as written, with a label from the `/usage` reading, config
    or the credits feed (a label from outside the code: it could in principle have held a
    URL); `board` and the limit steps, fixed words with numbers and a clock time; the
    lead-down alert's `RECOVER_NTFY_LINE`, which told Jeff to **paste the run sheet's line
    in a terminal on the mini** (no command, but an instruction to run one);
  - the old-TCP-ingest alert (`LEGACY_ALERT`), sent whole: it told Jeff to **move a hook,
    or set `ingest.tcp` to "off" in config**, and named a README section;
  - loop 2's and loop 3's pushes (card and page), fixed words with a count, telling him a
    card "waits for your tap" on the page;
  - the ingest-socket-off alert and the chat events, already fixed generic words;
  - ack notices, fixed words plus a count suffix, but `ack-notice-limit.mjs` fell back to
    the notice's `message` (which holds `by`, the caller's own word) for a notice without
    ntfy words.
- **Now:** `publish` takes no text at all. Its body is `ntfyNote(ntfyTitle)` from the new
  `server/lib/ntfy-note.mjs`: one of 19 fixed titles, then `: details are in the Control
  Room.` (`Control Room alert` for a title not on the list), with the same two headers.
  Every caller passes a title in place of words (`ntfyTitle` on the notifier's entries,
  the heal loops' `notify` options, the ack notices and the four server.mjs alerts);
  `ntfyMessage`, `RECOVER_NTFY_LINE`, `NTFY_WORDS`, `NTFY_ACK_WORDS`/`NTFY_RENEW_WORDS`
  and ntfy's count suffixes are gone, and the ack budget's 12th push is titled `Ack
  notices paused until tomorrow`. #pepper, the page, the service log and the devices' Web
  Push are unchanged, so the full text is where it was. Web Push and the local-alert push
  are not ntfy and were left alone.
- **Choices to defend:** no numbers on ntfy, not even a percent or a count (fixed words are
  provable, and the Jarvis side did the same; the phone still gets limit warnings with
  numbers through Web Push); titles never start with a verb (`Server restart waiting`, not
  `Restart waiting`, which reads as an order); one `Title: Control Room` header for every
  push so Jeff's lock screen looks as before; the list lives in one module, swept by a test
  for letters only, no order words, no link or path characters, and under 200 bytes.
- **Why (0b0dcf81):** the quiet row in the Loops panel now ends `; the quiet ends by Sat
  3:00 PM` from `/api/loops`' `endsBy` (`web/src/lib/orbit/loops.js`); a moment already
  past reads `the quiet ends at the next check` (the server's next pass ends it), and a
  server without `endsBy` leaves the line as it was, so the build is safe on either server.
- **Ultron's review (11-21): GO with one low, fixed on the branch.** L1: the "only notify.mjs
  posts to ntfy" test read only server.mjs, lib/ and collectors/ for the literal `ntfy.sh/`;
  it now reads every code file under server/ but test/ at any depth (routes.mjs, acks.mjs,
  cache.mjs, history.mjs, todos.mjs and restore-todos.mjs included) for `/ntfy\.sh/i`,
  whole-line comments left out, and the sendAlert sweep reads a call split over lines.
  6 mutants for it (a URL in routes.mjs in capitals, in restore-todos.mjs, in a nested lib
  folder, in acks.mjs, and a split call with and without a title), all as expected.
- **Checked (2026-11-21, after L1):** server 1,775 tests (1 new file, `test/ntfy-note.test.mjs`, and 3
  new tests elsewhere; 11 files' expectations moved from words to titles) in local time and
  `TZ=Asia/Tokyo`; web 379 in both. 39 mutants over the ntfy change (publish's body,
  headers and Title, sendAlert, entryAlert, sendAckNtfy, the note, a title with a verb or a
  path, the frozen list, every caller's title, the ack budget, the server.mjs wiring and a
  second poster) and 4 over the quiet line, all caught. oxlint on the changed files shows
  only the 3 warnings main has. The page was built to a scratch folder only (`vite build
  --outDir` in the scratchpad), and the live `web/dist` did not move. **Not verified:** a
  real ntfy push on a phone (no topic is known to be set), and the Loops row in a browser
  (the line goes through the existing row span unchanged).
- **Go-live (Jeff, after C&P):** a Control Room restart for the ntfy part (server code), with
  no agent runs going, and `cd web && npm run build` for the Loops line (a live deploy of
  the page, safe on the running server, which already sends `endsBy`).

## 32. Two small bugs: device names cut inside an emoji, and Next 24 hours labels on top of each other (boards 45dbfbac and 095d42ee, P3; merged as main 35232b4, 2026-11-21)

- **45dbfbac, the device name.** `cleanName` in `server/lib/chat-devices.mjs` (pairing,
  and Shortcut key names through `cleanKeyName`) cut at 40 UTF-16 units with `slice`, so a
  name could end in half a surrogate pair, a flag's first letter or a letter without its
  combining accent. It now cuts with the new `cutWhole(s, max)`: whole grapheme clusters
  (`Intl.Segmenter`, granularity `grapheme`) while they fit in 40 units, then trims a space
  the cut left at the end. A first character longer than 40 units on its own (a long
  joined emoji, a pile of accents) is cut between code points, which never splits a pair,
  so such a name still pairs instead of being refused as empty. The limit and the
  hidden-character cleaning (C0 and C1 controls, U+202A-202E, U+2066-2069 made spaces,
  whitespace runs made one space) are unchanged. Not touched: `chat-store.mjs`'s own
  `slice(0, 40)` on a message's `device`, which only ever sees a cleaned name (40 units at
  most, or a key name of 22 plus a mark) and so never cuts.
- **095d42ee, the Next 24 hours strip.** Labels alternated above and below the line by
  index, so any three events within about 4.8 hours (two labels' 132 px width plus a gap,
  at the strip's 700 px minimum) drew on top of each other: three jobs at one time, or
  a night's five jobs within two hours. `next24`
  (`web/src/lib/orbit/overview.js`) now places each label in the nearest free lane, its
  own side first (sides still alternate, so a spread-out day looks as before), checking
  its box as drawn (centred, or lined up inward near either end) against every label
  already in that lane, with an 8 px gap, at 700 px; a wider strip only spreads them
  further. It returns `lanes` (`{top, bottom}`), and the page grows the strip by 54 px per
  lane past the first on either side (`--o-up`, `--o-down`, `--o-lane`), moving the line,
  ticks, dots and the now-dot down by the lanes above. Every name is now clamped to two
  lines (only You items were), with the full name as the label's `title`, so a label is
  never taller than a lane (48 px at most, measured). Also fixed: a dot or label at
  either end was clipped by the scroll box by up to 9 px (the box now has 9 px side
  padding inside the panel).
- **Choices to defend:** stacking rather than merging events at one time into one label
  (the brief asked for stack or offset, and each job keeps its own dot colour and time);
  checking at 700 px rather than measuring the live width (pure, testable, and safe at
  every width; a wide desktop may stack where it had room); a fixed lane height (no text
  measuring) with names clamped to two lines to make it hold; nearest lane before side, so
  the strip stays as short as it can.
- **Checked (2026-11-21):** server 1,776 tests (1 new) and web 381 (2 new) in local time and
  `TZ=Asia/Tokyo`. Mutants: 5 over `cutWhole`/`cleanName` (a plain slice, no trim, no
  code-point fallback, an off-by-one, code points only) and 8 over the lanes (the old
  alternation, no gap, alignment ignored, one side always first, side before lane, lane
  count off by one, half-width boxes), all caught. In a browser (headless Chromium on a
  read-only scratch server, a saved copy of the live payload with invented jobs, limits
  and You items), five scenarios (the 11-14 kind of close pair, five things at one minute,
  eleven things with a cluster of five in two hours and two at each end, overlong names,
  none) at 360, 390, 430, 540, 820, 1180 and 1440 px in light and dark: no two labels'
  boxes intersect, none crosses the line, the dots or the ticks, none leaves the strip or
  is clipped at either end, no sideways page scroll, no page errors. Main's build failed
  the same check (overlaps in three scenarios at every width, and labels and dots clipped
  at the left end). oxlint on the changed files shows only the warning main has (the
  control characters in `cleanName`'s pattern). Built to a scratch folder only; the live
  `web/dist` did not move. **Not verified:** on Jeff's iPhone or iPad, and pairing a
  device with an emoji name end to end (the store and the route call the same function the
  unit test covers).
- **Go-live (Jeff, after C&P):** a Control Room restart for the device names (server code),
  with no agent runs going, and `cd web && npm run build` for the strip (a live deploy of
  the page, safe on the running server: `next24` needs nothing new from it).

## 33. The mod sends If-Match and shows due dates (board 2510c36e, P3; merged as main 1c2eb7c, 2026-11-21)

- **If-Match.** `saveTodos()` in `mod/hooks/register.js` reads the board with its `ETag`
  (`getBoard`, the header lower-cased by `$.http.fetch`) and sends it back as `If-Match`
  on the PUT, as the page and Jarvis's `board-write` do; a server that sent no `ETag` gets
  `If-Match: *` (the page's fallback). On a 409 nothing is written and nothing is retried:
  the pane re-reads the board, shows it, and says "Not saved: the board changed elsewhere.
  Reloaded the current board; make the change again."; if that re-read fails too, it keeps
  the list it had read and says "Press r to reload". The 428 a browser gets cannot reach
  the mod, which now always sends `If-Match`, so it has no branch.
- **Due dates (from 32f950c4).** `model.js` gains `isDueDate` (the server's function from
  `todos.mjs`, line for line), `readDue` (trims; empty clears; anything else is refused with
  the reason), `withDue` (the page's: clearing drops the key), `localToday` and `dueChip`
  (the page's `web/src/lib/due.js` wording and states). The row shows the chip (overdue
  red, today to two days amber, later and done dim) and its width comes out of the label's
  budget. A selected item has **Set due** / **Change due** (an input, not on mobile) and
  **Clear due** (no typing, so on mobile too). A refused date leaves the typed text in the
  field and sends nothing; the same date as now writes nothing. Lists sort by priority,
  then the nearer due date, undated last (the page's order). `/control-room summary` adds
  the chip to each listed item, overdue in bold.
- **Choices to defend:** re-reading on a 409 instead of only saying "reload" (the page does
  the same, and the message still says the change was not saved and to make it again);
  copying the server's and the page's date code into `model.js` rather than importing it
  (the mod loads from its own folder), held to both by `server/test/mod-due.test.mjs`;
  trimming spaces around a typed date (the server stores exactly what it is sent, so the
  trim happens before the check, never after); no due date on Add an idea at first (the add
  box was one input that submits on Enter), now added by §34.
- **Checked (2026-11-21):** the mod's own tests, `claude plugin test` in `mod/` (68, 13
  new), in local time and `TZ=Asia/Tokyo`; it runs the test files against a stub server
  inside the binary, with no session, no network and nothing written to the tree, so it
  was safe to run. `claude plugin validate mod` passes (its directory-listing notes on a
  missing LICENSE and icon are about publishing and were there before). Server 1,781
  tests (5 new, `mod-due.test.mjs`: every month 00-13 and day 00-32 over three years and
  odd strings against the server's `isDueDate`; every day for two years either side
  against the page's `dueChip`) in both timezones, web 381. 40 mutants: 38 caught; the two
  survivors are the month and day checks in `isDueDate`, each enough beside the year
  check, kept because the server's copy has both. oxlint on the changed files shows only
  main's warning (`best` in `groupTodos`). Nothing ran against :8322. **Not verified:** the
  pane in a real Claude Code session (no install, no reload of the live mod), and a real
  409 from the real server (the stub copies the route's rule; the route's own 409 is
  covered by `server/test/board-revision.test.mjs`).
- **Go-live (Jeff, after C&P):** no Control Room restart and no web build. The mod runs
  from the main checkout's `mod/` folder (through `CLAUDE_CODE_PLUGIN_DIRS` or
  `--plugin-dir`; which of them is set on the mini I did not check, as `settings.json` is
  off-limits to read). An interactive session watches that folder and reloads the hooks
  module when a file in it changes, so the merge into the main checkout is the go-live:
  open sessions switch over at once, and others when they start. The old mod and the new
  one are safe side by side (the old one just sends no `If-Match`).

## 34. Add an idea takes an optional due date in the same step (board 72f317ea, P3; merged as main 3029556, 2026-11-21)

- **What changed.** The mod's Add an idea box (`mod/hooks/view.js`) has a **Due** input
  between Tag and Idea (`new-due`, placeholder "YYYY-MM-DD, optional"). `act.add` in
  `mod/hooks/register.js` reads it with `readDue` (the same function, and so the same
  `isDueDate`, as Set due) before anything is sent: empty means no date, a real date goes
  on the new item (`makeTodo` in `model.js` now takes `due` and sets the key only for a
  real date), and anything else adds nothing, sends nothing, and says "Not added: a due
  date is written YYYY-MM-DD, such as 2026-11-25, or left empty for no date (got …)"
  (`readDue(value, ADD_DUE_WORDS)` changes only the words). Both fields keep what was typed
  (`st.newText`, `st.newDue`, fed by each field's `onInput`). Enter on the idea adds; Enter
  on the due field adds when an idea is typed and otherwise only checks the date, clearing
  only its own "Not added" message. After an add both fields empty; a write that is not
  taken (a 409, a refusal, no answer; `saveTodos` now resolves true only on success) puts
  both back. Mobile, which draws no text field, still shows only the hint: no add box, no
  due field.
- **Choices to defend:** the due field sits above the idea's, because Enter on the idea is
  the add, so the date has to be in first; it empties after each add, unlike Tag, because a
  date belongs to one item and a carried-over date would land on the next idea unseen; the
  due field redraws on each keystroke (ten characters at most) so the drawn value follows
  the typing and emptying it after an add is a change the field sees, while the idea field
  only stores its text (no redraw per keystroke, as before); putting the typing back after
  a failed write is new for adds (before, the text was lost), and the 409 message already
  says to make the change again.
- **Checked (2026-11-21):** `claude plugin test` in the worktree's `mod/` (75, 7 new, 1
  extended) in local time and `TZ=Asia/Tokyo`; `claude plugin validate mod` passes (the
  marketplace install-line note is advice only and was there before). Server 1,782 (1 new
  in `mod-due.test.mjs`: Add's reading takes exactly what Set due's does, every month 00-13
  and day 00-32 of 2028 against the server's `isDueDate`, and the exact wording) in both
  timezones. 29 mutants, all caught (the one first survivor, no redraw on the due field,
  is now covered by a check that the field is drawn as typed). oxlint shows only main's
  `best` warning. Stubs only; nothing ran against :8322 and the live mod folder was not
  touched. **Not verified:** the pane in a real Claude Code session (whether Tab between
  the two fields and the empty-after-add redraw behave there as in the test kit).
- **Go-live (Jeff, after C&P):** the merge into the main checkout is the go-live (an
  interactive session reloads the mod's hooks when a file in `mod/` changes); no Control
  Room restart and no web build. It builds on §33, which is already on main (1c2eb7c).

## 35. No self-update from any claude the Control Room starts (board a24a6aee, P3; merged as main 58bdd43, 2026-11-22)

Jeff, 2026-11-21: "Turn off auto code updates too." Jarvis set
`"env": {"DISABLE_AUTOUPDATER": "1"}` in the user settings, but a session started with
`--setting-sources project` skips them, and a process the server starts shouldn't depend
on them. Every launch site in the repo now passes the variable itself, through
`server/lib/claude-env.mjs` (`NO_AUTOUPDATE`, `claudeEnv`):

- `server/collectors/usage.mjs`, the five-minute `claude -p /usage` poll (exec `env`);
- `server/collectors/plan.mjs`, the daily `claude auth status --json` (exec `env`;
  `runPlanCli` now takes `exec` and `env` for the test, as `runUsageCli` does);
- `server/lib/jarvis-recover.mjs`, Restart Jarvis: `recoverEnv` adds it to the script's
  built environment, for the lead's claude that jarvis-start starts;
- `bin/exact-hook-check.mjs`, the console test (step 10 above, the only
  `--setting-sources project` in the repo, and Jeff runs it by hand): its scratch
  `settings.json` gets `env`, and both `claude` lines above start with
  `DISABLE_AUTOUPDATER=1`.

`server/test/no-autoupdate.test.mjs` pins all four and scans `server/`, `bin/` and `mod/`
for a call whose first argument is `claude` (or a path ending `/claude`), failing when
that file doesn't import the module; the scan must still find the two collectors.
Five mutants (each site's variable removed, and a new file that spawns claude), all
caught. The server suite passes (1788).

- **Not launch sites:** the self-healing kicks (`launchctl kickstart`) and the server's
  own restart run launchd jobs, not claude; jarvis-start (the jarvis repo) starts the
  lead with `--setting-sources user`, so the user settings reach him anyway.
- **Not verified:** that a `--settings` file's `env` is applied when `--setting-sources
  project` is given (hence the prefix on the console lines too), and that
  `claude auth status` would ever update itself (it gets the variable regardless).
- **Go-live (Jeff, after C&P):** the poll, the plan check and Restart Jarvis pass the
  variable only from a server running the new code, so they take effect at the next
  Control Room restart (Vision's LaunchAgent). No restart just for this: all three
  read the user settings today (the two collectors pass no `--setting-sources`, and
  jarvis-start passes `--setting-sources user`), so Jeff's switch
  already reaches them; this makes it not depend on that. The console kit and the docs
  need nothing.

## 36. Ultron's lows on §28: a stopped run's ask, a run with no meta file, the hook script's races (boards 2c49fcfa and 8b2c33a9, P3; merged as main 39fd448, seen 2026-11-22)

- **2c49fcfa L1, a stopped subagent's ask.** Does TaskStop fire `SubagentStop`? Read from
  the 2.1.330 binary (minified, not seen live): no, in the usual case. TaskStop aborts the
  task's controller; the query loop then returns (`aborted_streaming`/`aborted_tools`)
  without its stop hooks, and runAgent's teardown step "SubagentStop on interrupted query"
  runs only when the query threw, which it skips once the loop has returned. So the ask
  stayed for 30 minutes: the stopped run's own wait, and any later lead wait in that
  session (its answer left the dead ask), could push a false "waiting" at 5 minutes.
  - **Fix:** the transcript parser keeps `stoppedAt`, the time of a final answer or of
    Claude Code's interruption mark (`[Request interrupted by user`, a text block of a user
    line; a stopped subagent's last line on 11-14 and 11-18), reset by any later assistant
    line (a resumed run). `endedThreads` (live-agents.mjs) maps session to the hash of the
    agent id in `agent-<id>.jsonl` (the hooks' `agent_id`; Claude Code names the file from
    it) and the stop time, for stops in the last 30 minutes. Each sessions pass hands it to
    the store's `endThreads`: a subagent's asks made at or before its stop go, and a
    permission wait whose asks all went that way ends, as when its last ask is answered.
    The log says `needs-you: 1 ask of stopped subagents dropped, 1 wait ended, 0 open`.
  - **Choices to defend:** the mark ends asks but not the live panel's run (`ended` is
    unchanged): whether every mark ends a subagent is unchecked, and Restart Jarvis's
    warning is safer counting one run too many; an ask made before a mark is over either
    way. The quiet window (15 min) is not used: a run waiting on a prompt is quiet too.
    The sweep runs only on the minute's pass, so a stop clears within about a minute.
  - **Limits:** a stopped run that writes no mark keeps its ask until the 30-minute lapse,
    as before. A wait whose own prompt sent no `PermissionRequest`, sharing a session with
    a stopped subagent's ask, ends with that ask (the same accepted case as an answered
    last ask).
- **2c49fcfa L3, `duration_ms`:** not checked here (needs Jeff, live); the exact check is
  the board follow-up below. If it fails (`duration_ms` includes the prompt), an asked
  call looks started before its ask and never answers it, so the wait holds until the
  10-second rule, `Stop` or the lapse.
  - **The check (Jeff, a terminal, no agent runs needed):**
    `cd ~/Projects && printf '%s' '{"hooks":{"PostToolUse":[{"hooks":[{"type":"command","command":"/usr/bin/jq -c \"{tool_name,duration_ms}\" >> /tmp/l3-duration.jsonl"}]}]}}' > /tmp/l3-settings.json && DISABLE_AUTOUPDATER=1 claude --settings /tmp/l3-settings.json --permission-mode default`
    then ask it to run `touch /tmp/l3-probe` with Bash, wait 20 seconds on the prompt,
    allow it, quit, and `cat /tmp/l3-duration.jsonl`. A `duration_ms` far under 20000
    means it leaves out the prompt (L3 closed); about 20000 or more means it doesn't. If
    no prompt shows, a rule allowed the command: ask for one that prompts.
    Remove the three /tmp files after. (The settings text and the hook command were
    tried in a scratch folder on a sample post; `claude` itself was not started.)
- **8b2c33a9 L1:** a live subagent run with no `.meta.json` was skipped before the
  `unplaced` count. It is counted now (in any session, live by the same 15-minute window,
  never shown), so Restart Jarvis asks for `unseen`.
- **8b2c33a9 L2:** `deploy/add-needs-you-matching.py` opens the file with `O_NOFOLLOW`
  (and `O_NONBLOCK`, so a FIFO isn't waited on), checks the type on the descriptor (a
  folder swapped in was a traceback, found by the new test), refuses when the file read
  isn't the inode lstat checked, and, just before the rename, re-reads it and refuses when
  its device, inode, size, mtime or text changed (the backup, already made, is named and
  left). What's left is the rename itself.
- **8b2c33a9 L4:** README and the script's header spell out the undo:
  `cp -p ~/.claude/settings.json.bak-YYYYMMDD-HHMMSS ~/.claude/settings.json`, the stamp
  being the one `--apply` printed.
- **Checked (2026-11-22):** server 1,795 tests in local time and `TZ=Asia/Tokyo` (umask
  022), web 381. 27 mutants over the parser, live-agents, needs-you, the server's wiring
  and the script, all caught; a no-op baseline survived. The races are driven by loading
  the script as a module in `/usr/bin/python3 -I` and acting at the exact step (symlink,
  another file, a folder, a later save, a same-size save with its mtime put back, the same
  text in a new file). oxlint clean on the changed files. **Not verified:** a real TaskStop
  writing the mark (only the two old transcripts), the hooks' `agent_id` equal to the file
  name's id on a live post (the binary builds the path from it), and L3.
- **Go-live (Jeff, after C&P):** a Control Room restart for the server side (no web build),
  with no agent runs going. The script and README need nothing; the matching only matters
  once §28's hook script has been applied.

## 37. The TCP port's ingest refusals are counted, per route and reason (board 1ba66c95, P3, Ultron's 11-11 L5; merged as main 55c124d, 2026-11-23)

- **Before:** `refuse()` in `routes.mjs` logged the first refusal of each route and reason
  (the first 20 keys), then nothing, so a hook posting to the wrong place, or a tailnet
  device trying again and again, went unseen.
- **Now:** `lib/refusal-counts.mjs` keeps a count per route and reason. The first refusal
  still logs its old line at once. Later ones are held, at most one line an hour per key,
  written at the hour's end when any were held: `ingest: refused N more posts to <route>
  <reason> since the last such line (M since the start)`. It works like the legacy notice
  (`createLegacyNotice`): one unref'd timer per key, and a stale timer does nothing. Past 20
  keys the rest share one "other" line that names no route. The reason is fixed words (the
  proxy reason names a header, never its value), so no body, token, header value or
  address reaches a line. **Choice:** the log only. `/api/health` stays `{ ok: true }`,
  because it is reachable on the tailnet and the brief allowed either. `refused.totals()`
  is there for a health field if one is ever wanted.
- **Checked (2026-11-22):** server suite 1,800 of 1,800. New tests in
  `test/refusal-counts.test.mjs` cover one key refused several times, two keys (and one
  route with two reasons), a stale timer, the cap, and the TCP handler end to end with a
  token, login, address and host in the post, none of which reaches a line. Four mutants
  (no count reset, no stale-timer guard, no cap, the old log-once behavior) were all
  caught. **Not verified:** a real hour passing in the running service.
- **Go-live (Jeff, after C&P):** a Control Room restart (server only, no web build), with
  no agent runs going.

## 38. Refusal alerts only after the owner's login (board a12184bc, P3; merged as main eae9efd, 2026-11-23; Ultron's two lows on it are §39)

- **The premise was half wrong.** My 11-15 note (§ loop 2, N1) said the Shortcut routes'
  `shortcut-refused` had the same posture as fe4d2bfe (an alert raised before the login
  check). They never did: since fc845fc every Shortcut route runs `requireShortcutCaller`,
  whose `requireLogin` comes first, and only then `requireKey` (wrong-key count,
  `shortcut-refused`, `shortcut-expired`) or the pairing claim (`shortcut-pair-refused`).
  Nothing pinned that order, so this branch adds a test and a comment at both counts.
- **The same posture was real in one other place: the verdict route.** In
  `lib/chat-routes.mjs`, `verdict()` called `requireDevice` inside a try whose catch counted
  `approvals.noteAnonymousRefusal()`, and `requireDevice` runs the login check. So a
  request from another login, or with none, counted as an anonymous refusal, and ten in
  10 minutes raised `approvals-anonymous` (an alerted kind, one per 10 minutes). Now
  `requireLogin(req)` runs before that try: such a caller gets the login's 403 and is
  never counted. A request from the owner's login with no paired device still counts and
  alerts as before.
- **The other alert and log paths, checked:** heal taps (fe4d2bfe) and Restart Jarvis
  (`recover-refused`) already alert a key's refusal only after `requireLogin`; pairing,
  step-up, stops, verdict lockouts and every other route alert only after the device (and
  so the login) is known; the host guard logs each unknown Host once (capped); the TCP
  port's ingest refusals are counted (§37). **One log path is still before the login:**
  the Shortcut handler writes one request line per request, including the login's 403s.
  That is by design (ec4a9f0, the lines that diagnosed the iPhone form), and only lines,
  never pushes; a flood would grow the service log by one line each. Left as is; a
  follow-up idea could hold login-refused lines to one per 10 minutes, counted.
- **Checked (2026-11-23):** server suite 1,802 of 1,802, local and `TZ=Asia/Tokyo`. New tests:
  `test/shortcuts.test.mjs` (another login and no login, wrong key, no key, a form, an
  event, wrong codes and an expired key, 15 rounds of 8 requests: no report and no refusal line; then
  the owner's own fifth wrong key, expired key and fifth refused pairing still report,
  counted from his alone) and `test/approvals.test.mjs` (120 verdicts from another login
  or none, with and without a paired cookie: 403, no `approvals-anonymous`, no lockout;
  then the owner's tenth cookieless tap alerts once and his iPad still answers). Mutants,
  all caught: the send route's key check before the login, the event route's, the pairing
  count before the login, and the verdict route without its new `requireLogin`.
  **Not verified:** the running service (no restart).
- **Go-live (Jeff, after C&P):** a Control Room restart (server only, no web build), with
  no agent runs going. Until then the live server behaves as before.

## 39. Ultron's lows on §38: login 403s counted in the log, and no body wait for them on the Shortcut routes (boards 261d8525 and bfd5e3ef, P3; merged as main b534aa2, 2026-11-23, in the server started 2026-11-24; Ultron's re-read lows on it are §40)

- **L1 (261d8525): a login 403 on a chat route left no trace.** Since §38 the verdict
  route checks the login before its anonymous count, and the chat router's catch answers
  a 4xx without logging, so probes from anyone but the owner were silent. Now
  `requireLogin` in `lib/chat-routes.mjs` marks its 403 (`err.login`), and the router's
  catch counts it per route with `lib/refusal-counts.mjs`, which now takes a `words`
  option (the ingest's wording stays the default). A route's first is logged at once
  (`chat: refused a request to POST /api/chat/permission/:id that did not come as the
  owner through the tailnet (the login check; later ones are counted, one line an
  hour)`); later ones are held, one line an hour per route with the count. The route is
  `chatRouteName(method, path)`: a fixed list of the chat's routes, ids as `:id`, the
  rest `another chat route`, odd methods `OTHER`, so the path as it came never reaches
  a line; nor does a login, cookie, address or body. Past 20 routes they share one
  "other" line. Never a push or an event. It covers the sub-routers the chat passes its
  checks to (stops, step-up, Restart Jarvis, heal taps, read aloud). **Choice:** the
  Shortcut routes are left out, because each of their requests already writes one
  request line (ec4a9f0), the login's 403 included.
- **L3 (bfd5e3ef, pre-existing): a login-refused Shortcut request still waited for its
  body.** The drain rule (`fromShortcut`) looked only at the path and headers, so four
  callers that were not the owner, with slow bodies, could hold all `DRAINS_AT_ONCE`
  places and Jeff's own refused sends got `drain=full` ("connection lost" on the
  iPhone). Now `requireLogin` in `lib/shortcut-routes.mjs` records each request whose
  login passed (a WeakSet), and only those wait for a body. The login's 403 is answered
  at once with `Connection: close` (the body is never read). `requireShortcutCaller` now
  checks the login before the JSON rule, so the owner's own wrong-type send still waits
  for its body as before, and anyone else's is the login's 403 (it was a 415).
- **Checked (2026-11-23):** server suite 1,806 of 1,806, local and `TZ=Asia/Tokyo`. New
  `test/chat-login-refusals.test.mjs` (route names; five verdict probes from another
  login are one line, then one count line at the hour; other routes, no login and a
  sub-router's made-up path each their own line; the owner's 401 and his own reads write
  none; no event; no line holds the path's id, the login, the cookie or the address; the
  cap's "other" line). In `test/shortcuts.test.mjs`, a new test sends five non-owner
  requests (send, event, pair, a text body, an empty login) and leaves their bodies
  unfinished: each is answered at once, 403, `Connection: close`, read short, no
  `drain=`; with all five still open, four of the owner's wrong-key sends all wait, get
  their 401 on a kept connection and log the whole body, none `drain=full`. The older
  "answered when the body is in" test no longer lists "not the owner". Mutants, all
  caught: the drain without the owner check, the JSON rule back before the login, the
  owner never recorded, no count, the raw path in the line, no login mark, every 403/401
  counted, the `words` option ignored (both lines), an unknown path or a method printed
  as it came. **Not verified:** the running service (no restart), and an iPhone send.
- **Go-live (Jeff, after C&P):** a Control Room restart (server only, no web build), with
  no agent runs going. Until then the live server behaves as before.

## 40. Ultron's re-read lows on §39 (N1-N3, board ba1f2f7e, P3; merged as main 7b10b02, 2026-11-24)

- **N1, the login first: moved, not accepted.** Before, on the verdict, stop, restart
  and heal routes (and on every chat write), the write guard's 415 and cross-origin 403,
  the approvals-off 403 and a Shortcut key's 403 answered before the login check, so a
  probe from anyone but the owner that broke one of them was counted nowhere (§39's
  lines count only the login's 403). Now the login is the first check there:
  `writeAsOwner` / `deleteAsOwner` in `lib/chat-routes.mjs` (the login, then
  `guardWrite` / `guardDelete`) on every chat write and the verdict; the stop routes'
  `gate` (`lib/agent-stop.mjs`, which now gets `requireLogin` from the chat's router),
  the restart's `gate` (`lib/jarvis-recover.mjs`, its status read included) and the heal
  taps (`lib/heal-routes.mjs`) each call `requireLogin` before anything else. The stop
  and restart gates refuse to run without it, as the heal routes already did.
  **Why moving it changes nothing for Jeff:** his requests carry the owner's login, pass
  it, and then meet the same rules in the same order; with no `chat.login` the check is
  a no-op. Only a caller that is not the owner sees a change: the login's 403 (and its
  line) where it got a 415 or another 403. The restart's and a heal's key refusals are
  still alerted only from the owner's login, now because the login came first.
  **Left before the login, on purpose:** routing answers (404 for an unknown path, the
  restart's 405 for a wrong method). They refuse nothing a route would take, and §39's
  line names such paths only as `another chat route` anyway.
- **N2, the sign:** README, in the Shortcut section after the request-line bullet ("The
  sign of a login that doesn't match"): every photo send says "The network connection
  was lost" and the request lines show `403 (the request did not come as the owner
  through the tailnet)`; check `chat.login` against the login the phone is signed in as
  (`tailscale whois <the phone's tailnet IP>`). Not the Bring Jarvis Back down-card: that
  card is for Jarvis being down, and this is a Control Room config problem that leaves
  Jarvis up.
- **N3, the 20-key cap: accepted.** A caller that is not the owner can fill §39's 20 named
  login-refusal routes (odd methods on the read-aloud sub-router reach the login, as the
  cap test does), after which a real route's probes go into the one "other" line. Accepted
  because the lines are diagnostics only (never a push or an event), the "other" line
  still counts every refusal, the cap is what bounds the log and the memory, and only a
  tailnet caller can do it. The optional clamp is in: the Shortcut drain's timer is
  `Math.max(1, …)`, so a refusal already past the form's limit never sets a negative
  timer (Node 26 writes one `TimeoutNegativeWarning` to stderr, the service log, the first
  time).
- **Checked (2026-11-23):** server suite 1,810 of 1,810, local and `TZ=Asia/Tokyo`; the
  changed files' tests (chat-login-refusals, shortcuts, agent-stop, jarvis-recover,
  heal-routes, approvals) 211 of 211. New tests in `test/chat-login-refusals.test.mjs`:
  17 requests from another login and from none, each breaking one rule that used to come
  first (a text body, another `Origin`, a key), across the chat writes, verdict, stops,
  step-up, restart and heal taps: each the login's 403, one line per route, counted at the
  hour, no event; the owner's same requests still get the 415, the cross-origin 403 and
  the key's 403, with the restart's and a heal's key alerts, and no login line; with
  approvals off the owner still hears so and anyone else gets the login's 403; the stop
  and restart routes refuse to run without the login check. In `test/shortcuts.test.mjs`,
  the past-the-limit drain case asserts no `TimeoutNegativeWarning`. Mutants, all caught:
  each helper without its login, the verdict's old order, the stop gate without its
  login and without its guard, the chat not passing the login to the stops, the
  restart's old order and missing guard, the restart's status read alerting a key, the
  heal's old order, and the drain timer unclamped. **Not verified:** the running service
  (no restart).
- **Ultron's review (2026-11-23): GO, one low (L1), fixed.** The page's two Shortcut key
  writes (`POST /api/shortcut/keys`, `DELETE /api/shortcut/keys/:id` in
  `lib/shortcut-routes.mjs`) still ran `guardWrite` / `guardDelete` before the login, so
  the README's "the login is the first check on every write" was not true there. Now
  `requireLogin` comes first on both (the owner sees no change). Their trace is the
  Shortcut handler's request line, which every request gets: anyone else's now reads
  `403 (the request did not come as the owner through the tailnet)`, where it read the
  415 or the cross-origin 403. The Shortcut side's own routes (pair, send, event) keep
  their "never a page" 403 before the login: it refuses any page whoever sends it, and
  their login order is §39's. New test in `test/shortcuts.test.mjs` (another login and
  none: the login's 403 and its line on both; the owner: the 415 and the cross-origin
  403, nothing made or revoked); both mutants (each guard back before the login) caught.
  After the fix: server suite 1,811 of 1,811, local and `TZ=Asia/Tokyo`; the changed
  files' tests 212 of 212.
- **Go-live (Jeff, after C&P):** a Control Room restart (server only, no web build), with
  no agent runs going; it can share §39's restart.

## 41. The late note on every path the lead reads (Ultron's M1 on §23, board cd4d7dc3, parent 89248590, P2; merged as main d19fd8d, 2026-11-24)

- **The gap.** §23's `[Written …, delivered …]` note was added in `toInbound` only, so
  the inbound stream had it but the restart catch-up (`GET /v1/unanswered`, which the
  channel lists after a restart with `catch_up="1"`) and the history call (`GET
  /v1/history`, the lead's `fetch_history`) handed the stored text bare. A message
  caught up after a restart read as new, the very mistake §23 fixed. Both calls go
  through the channel's `m.text`, so the note in the text reaches the lead with no
  channel change.
- **The fix.** `leadText(m)` in `server/lib/chat-late.mjs` is the one place the lead's
  copy of the owner's chat text is made: a late owner's chat message gets the note in
  front (alone when the message is files only); anything else, the lead's own words
  included, is the stored text unchanged. `toInbound` uses it; `historyMessage` (in
  `lib/chat-socket.mjs`) uses it, and now serves `/v1/unanswered` too (it served only
  `/v1/history`). For the catch-up that changes nothing else: it lists only the owner's
  chat messages, never a routine's. The page's routes still use `publicMessage`, so the
  page gets the text as typed and draws its own "written" line. (The catch-up's cap
  counted the stored text, not the note; §42 replaced that cap.)
- **Checked (2026-11-24):** two new tests in `test/chat-late.test.mjs`. One stores a late
  message (Send now, 3 h 28 min), an on-time one and a late files-only one through the
  page route, then reads them over a unix socket through the real router: the inbound
  stream, `/v1/unanswered`, `/v1/history` and `/v1/history?before=`, comparing every
  path's texts at once, and the page's own list keeps the typed text. The other pins
  `leadText` and that `toInbound` and `historyMessage` both give its text. Against
  main's code both fail (history and catch-up bare); with the change both pass. Mutants,
  each caught: the catch-up back on `publicMessage`, `historyMessage` without
  `leadText` (fails the catch-up, history and history-before), `toInbound` on `m.text`.
  Server suite 1,813 of 1,813, local and `TZ=Asia/Tokyo`; web 381 of 381 (no web
  change). **Not verified:** the running service (no restart) and the live channel's
  rendering of the catch-up list.
- **Go-live (Jeff, after Ultron and C&P):** a Control Room restart only; no web build
  (no page change) and no channel change.
- **Ultron's review (2026-11-24): GO, four lows; L1 and L2 fixed here (tests only).**
  L1: `leadText`'s no-note cases changed `from` with `kind`, so a check on `from` alone
  passed; the unit test now keeps `from: 'jeff'` and a late `meta.composedAt` with
  `kind` verdict, notice and stop and expects the text unchanged, in `leadText` and in
  `historyMessage` (a from-only mutant fails on `verdict`). L2: the stream reader
  ignored errors and started its timer only after an answer, with a fixed 150 ms read;
  `readMessages` now starts its deadline (5 s) at the request, settles once on any
  error, and reads until the three message lines come. A mutant whose stream drops the
  late messages fails at the deadline instead of hanging. L3 (the time zone in the
  note) and L4 (the catch-up's cap counts the stored text) went to the board as their
  own items: L4 is §42, L3 is §43. Server suite after: 1,813 of 1,813, local and `TZ=Asia/Tokyo`;
  `chat-late.test.mjs` five runs in a row clean.
- **Not here:** Ultron's M2 (a rule in Jarvis's style about late notes) is Jarvis's.

## 42. The restart catch-up never comes back empty, keeps the newest and says what it left out (Ultron's L4 on §41, board e0f5a95d, P2; merged as main 3b0304e, 2026-11-24)

- **The bug.** `unanswered()` in `server/lib/chat-store.mjs` added each message's bytes,
  oldest first, and stopped once the total passed 8,192, even on the first message. One
  large non-ASCII message (2,049 emoji are past 8 KB; the page allows 4,000) came back as
  an empty list, so after a restart the channel sent Jarvis no catch-up at all. An
  overflow dropped the newest messages, the ones most likely still open, and nothing
  said anything was missing. Bytes were the wrong unit too: the channel caps its
  catch-up at 8,000 code points and cuts from the end (`capContent` in
  jarvis-channel `server.mjs`), so three 2,700-character ASCII messages passed the
  server's cap (8,100 bytes) and the channel's cut then dropped the newest line.
- **The fix.** The store's `unanswered()` now only picks the messages (the owner's chat
  messages after the lead's last answer, within 24 hours) and caps nothing. A new
  `server/lib/chat-catchup.mjs` `fitCatchUp` makes the catch-up from them, in the lead's
  form (`historyMessage`, so `leadText`'s late note counts):
  - Only messages at or under the delivery cursor. The channel drops the rest itself
    (its inbound stream replays them from the cursor), so they only took room, and a
    note on one would be lost. The answer for an empty or all-undelivered list is
    `{ messages: [], omitted: 0 }`.
  - Filled from the newest end, at most 10 (the channel lists 10), stopping at the first
    that doesn't fit, so what is left out is always the oldest run.
  - Never empty when anything is unanswered: a newest message too big for the room by
    itself goes in cut, its start kept (where the late note sits), at a whole grapheme
    (an emoji sequence is never split), ending in ` … [Cut to fit the catch-up: the first
    N of M characters. Read the whole message with fetch_history before acting on
    it.]` (Ultron's L1 wording). `fetch_history` gives the text uncut.
  - When older messages were left out, the oldest one listed starts with `[Catch-up: K
    older unanswered message(s) left out to fit. fetch_history with before set to this
    message's id lists them.]`, and the answer carries `omitted: K` for a channel that
    reads it (today's reads only `messages`).
  - The room is counted the way the channel counts: code points of the line it builds
    (`[ISO] jeff: text (id: …, +Natt)`), a line break as 3 (it folds to ` ⏎ `), `<` as
    4 (it may become `&lt;`), plus 200 for its header (117 today), within 7,600 of its
    8,000. So the channel's own cut never reaches the newest line.
- **Why this design, of Ultron's three options:** all three, because each covers a
  different failure. At-least-one alone still lost the newest on overflow; newest-first
  alone still returned nothing for one huge message; the note alone told Jarvis
  something was missing without giving him the message most likely still open. The
  note goes in the message text because the channel renders only `m.text` (its meta
  keys are fixed), the same path as §41's late note, so no channel change is needed.
  Cutting keeps the start because the start holds the late note and usually the ask.
- **Checked (2026-11-24):** `server/test/chat-catchup.test.mjs`, 9 tests (11 after Ultron's lows, below). Four go
  through the real socket router (`/v1/hello`, then `/v1/unanswered`) and fail on main
  d19fd8d (run on a scratch copy of main with the new test): a 4,000-emoji message came
  back `[]` (now whole); a late 727-family-emoji message came back `[]` (now whole, late
  note first); 12 short messages gave the oldest ten and 3 × 3,000 characters the
  oldest two (now the newest, with the note and `omitted`); a message past the cursor
  was listed (now not). Five unit tests pin the cut (line-break heavy, emoji families
  never split, `<channel` text), cut plus note together within the room, the count of
  10, attachments and ids in the line cost, the cursor filter, and that the cost is an
  upper bound on the channel's folding. Every test checks the result against a copy of
  the channel's line format under 8,000. Changed tests: `chat.test.mjs` (the store
  test no longer expects caps; the socket test asks for the catch-up after the ack, and
  before it, now `[]`) and `chat-late.test.mjs` (acks before the catch-up). Mutants,
  each caught: oldest first, no cut, no note, no room kept for the note, no cursor
  filter (lib and route), break and `<` costed 1, attachments left out of the line,
  cut by code point instead of grapheme, the route without the fit. Server suite 1,822
  of 1,822, local and `TZ=Asia/Tokyo`. A scratch check ran seven cases through the live
  channel's own `foldLine` and `capContent` (imported read-only from the
  jarvis-release worktree): on the branch none hits the channel's cut and the newest id
  always shows (largest 7,516 of 8,000); under main's rule six of seven hid the newest
  message (two as empty lists, three through the channel's cut, one by the byte cap). **Not verified:** the running service (no restart) and
  a live channel catch-up after a real restart.
- **Go-live (Jeff, after C&P):** a Control Room restart only; no web build and no
  channel change.
- **Ultron's review (2026-11-24): GO, four lows; L1, L3 and L4 fixed here.** L1: the cut
  note now ends "Read the whole message with fetch_history before acting on it." L3: a
  drift test reads the channel's `server.mjs` as text (never imported; skipped where
  the jarvis-release worktree is absent) and checks that the catch-up header, the line
  template, `foldLine`'s pattern and replacement, the `<channel` escape and
  `CONTENT_MAX` match the test's copies; each of five altered copies fails it, and a
  wrong path skips it. L4: a comment in `chat-catchup.mjs` says the server's cursor
  filter equals the channel's hello cursor only because the channel awaits
  `catchUp()` before `openInbound()` (`connectOnce`, about :1543-1556), and a test pins
  a single grapheme bigger than the room (one letter with 8,000 combining marks): it
  cuts to "the first 0 of 8001". Server suite after: 1,824 of 1,824, local and
  `TZ=Asia/Tokyo`. **L2** (the channel reads `omitted` and says it in the tag) is for
  the next channel release, on the board; not needed for this fix, since the note is in
  the text.

## 43. The late note's times say their zone (Ultron's L3 on §41, board b547ea09, P3; merged as main 464e57a, 2026-11-24)

- **The gap.** `when()` in `server/lib/chat-late.mjs` wrote the note's times as the
  server's local `HH:MM` with no zone (`[Written 15:10, delivered 18:38: …]`), right
  beside the channel's UTC `ts` on the same tag or catch-up line, so the lead could read
  them as one clock. Across a clock change it read wrong outright: written at 1:50 AM
  EDT and delivered at 1:20 AM EST on 2026-11-01 came out "Written 01:50, delivered
  01:20: 30 min late".
- **The pick: the server's local time on the page's 12-hour clock, each time with its
  own short zone.** `[Written 12:10 PM EST, delivered 3:38 PM EST: 3 h 28 min late. Read
  it as of when it was written.]`; a different day still goes in front (`Nov 19 10:30
  PM EST`). Why: the zone makes it unambiguous beside the UTC `ts`; ET is Jeff's clock
  and the service's (the Mac mini runs in America/New_York, and the LaunchAgent sets no
  TZ), so Jarvis can quote it to him as is; and the page's own line under the bubble is
  "written 12:10 PM" (web `lib/orbit/page.js` `clock`, the device's zone), so the note
  and the page now say the same time the same way. Each time takes the zone it was in
  (`Intl` short name at that moment), so the note reads right across DST. Not taken:
  UTC ISO times (they match `ts` but Jarvis would convert every one for Jeff, and the
  page shows local), or both (longer, for no gain once the zone is there). Where English
  has no short name the offset is the name (`GMT+9`, `GMT+5:30`), and `UTC` under
  TZ=UTC. The 409 `stale` answer's wording uses the same `when()` and gains the zone
  too; the page doesn't show that string (it draws its own line). The page is
  unchanged: its times are all the viewer's local clock with no zone, like every other
  time on it. Jarvis's style keys on "[Written …, delivered …", which still matches.
- **Length.** The note grows from about 90 to about 100 characters in ET; the longest
  (a day in front, `GMT+13:45` twice, 47 h 59 min) is 117, pinned at 130 or less.
  `fitCatchUp` counts the lead's text with the note, so the room needs no change; a new
  case pins that at the boundary.
- **Checked (2026-11-24):** 4 new tests. Three in `test/chat-late.test.mjs` run the
  module in a child with its own TZ, so the literals hold in any run: in
  America/New_York the 11-20 pair (`12:10 PM EST … 3:38 PM EST`), July (`EDT`), a day
  in front, midnight and noon; the fall-back and spring-forward pairs (`1:50 AM EDT,
  delivered 1:20 AM EST: 30 min late` and `1:50 AM EST, delivered 3:10 AM EDT: 20 min
  late`); Asia/Tokyo (its own day, not UTC's), UTC, and the longest note. One in
  `test/chat-catchup.test.mjs`: a late message sized to the room's last character with
  the zoned note goes whole, one more character is cut with the note kept whole at the
  start, both within the channel's 8,000. Changed: the tests' clock helper (now the
  locale's own formatter, a second way to the same words), the 409 wording check (a
  substring, since `GMT+9` broke the regex) and the catch-up's note pattern. Mutants,
  each caught in local time and in Tokyo: no zone, the zone of `ref` (the delivered
  time's) on both, the zone of now, a 24-hour clock, midnight as 0, noon as AM, long
  zone names, the day compared in UTC. Server suite 1,828 of 1,828 and web 381 of 381,
  both in local time and `TZ=Asia/Tokyo`; oxlint clean on the changed files. **Not
  verified:** the running service (no restart) and a live late message through the
  channel.
- **Go-live (Jeff, after C&P):** a Control Room restart only; no web build (no page
  change) and no channel change.

## 44. The markdown "linear time" test can't be failed by a busy machine (board a30c458a, P3 Bug; merged as main a75503c, 2026-11-24)

- **Why it flaked.** `web/test/orbit-markdown.test.js` "pathological input parses in
  linear time" divided one cold parse of 60k characters by one parse of 6k and failed
  past 40 times (11-19: "open strong: 31.2 ms vs 0.6 ms"). One sample each, while
  `node --test` runs the other test files beside it, so a single GC or scheduling pause
  on the big parse was enough. Under 20 `yes` burners on the 10-core mini the old test
  failed on its first run, twice out of two tries.
- **The fix (test only, `markdown.js` unchanged).** For each shape, one parse of the big
  input is weighed against ten parses of the same shape built at a tenth of the size,
  per character (a linear parser scores about 1, a quadratic one about 10), with the
  fastest of several samples on each side (load only adds time). Each sample repeats
  its parses to about 5 ms so the timer's grain doesn't matter, the two kinds
  alternate, and a shape passes once its best samples are under 4 times (the old 40
  times at a tenth), after at least 3 samples; a noisy shape samples again, up to 30,
  within 5 s. The 1-second cap on one 60k parse stays, now on the best sample. A
  passing run takes about 0.9 s idle (the old one about 0.25 s).
- **It also proves more than before.** The old small input was the big one cut at 6k,
  so `[[[a]]]` came out as openers only and seven 20k-40k shapes were weighed against
  6k. A quadratic bracket matcher passed the old test and fails the new one. What
  neither can see: a quadratic term still smaller than the linear work at 60k (list
  items added with `unshift` passes both). `MD_MAX_INPUT` (64,000) keeps such a term
  that small, so no hostile message gets slow from it.
- **Checked (2026-11-24):** the test file 20 runs in a row with 10, 20 and 40 `yes`
  burners running (20 of 20 each; at 40 a few shapes needed up to 12 samples, which is
  why the cap is 30), burners stopped after each set; the old test under 20 burners as
  the control (failed on run 1). Mutants of `markdown.js` in a scratch copy: link
  target end by a forward scan from each `(` (caught, "link opens ... 10.2 times per
  character") and bracket pairs by a forward depth scan from each `[` (caught,
  "brackets ... 9.8 times"), both under the 1-second cap, so the ratio is what catches
  them; the old test catches the first and misses the second. `unshift` survives both,
  as above. Web suite 381 of 381 in local time and `TZ=Asia/Tokyo`; oxlint clean on the
  test file. The server suite wasn't run (no server file changed).
- **Go-live:** none (test only).

## 45. The idle wake-up's back-off starts again on the owner's message or a merge (board e10a01ed, P1; merged as main c8a31cc, 2026-11-24, in the server started that evening)

**Jeff, 11-24 22:04 ET: "ok fix this now. i want this to be the very next thing that's
built."** Agent runs did not start after his C&P freed repos: on 11-24 his 21:00Z C&P freed
three, and nothing started until he asked at 21:47. README "The idle wake-up", bullet
"The back-off starts again", is the reference.

- **The cause (this repo's half).** The 20:52 wake-up found every repo blocked behind a
  staged branch, so no run followed and the back-off (1, then 2, then 4 hours; §18 choice
  8, "only a run seen live resets it") put the next one hours off. Nothing woke Jarvis
  after the C&P. The other half (Jarvis starts runs only when a report lands) is Jarvis's
  style, his to fix.
- **What it does now.** Two signals, read every pass, each set the count of unanswered
  wake-ups to none and start a reset: a chat message from the owner (page or Shortcut,
  `from: jeff`, `kind: chat`) newer than the last wake-up; and a repo whose checked-out
  branch moved to another commit since the last pass (a merge or commit landing). The next
  wake-up then comes 5 minutes after the first signal (later ones never push it out),
  still no sooner than 15 minutes after the last wake-up, and ends with what changed:
  `Since the last wake-up: the owner wrote in the chat (last at 21:04 EST); 3 repos moved
  on their branch (a merge or a commit).` A run seen live ends a reset unsaid. Quiet hours
  unchanged. An owner's message, and a pass that ends in a reset's wait, each ask for one
  extra pass at the end of the wait (`createSoonPass` in `lib/proactive.mjs`), so it is
  about 5 minutes after the message, not up to 10.
- **Choices to defend.**
  - **The merge signal reads what the To push collector already asks git-read** (`git
    status --porcelain=v2 --branch` on each `toPush.repos` checkout, every 5 minutes): the
    answer's `# branch.oid` and `# branch.head` lines, kept in memory by the collector and
    hashed into `proactive.json` by the check. No new process, no new git argument, no
    route, no socket, read-only through the hardened runner. The other option, a loopback
    endpoint Jarvis calls after each merge, would add a write route and only work when he
    remembers; a merge Jeff or a routine makes would go unseen.
  - **"Base branch" is the branch each configured checkout has out** (main, or build/v1 in
    the jarvis repo), not a configured name. A commit there that frees nothing (a tier-0
    docs commit, the weekly `chore: automated` refresh) also starts a reset: one extra
    wake-up at most, accepted. A branch switch in a checkout is a new mark, not a move.
  - **The settle counts from the first signal** of a reset, so a long chat can't hold the
    wake-up off (board 638d21d2's lesson). Cost: while the owner chats and no run starts,
    a wake-up can come every 15 minutes (each message after a wake-up resets it again);
    the 48-a-day cap holds.
  - **The 15-minute floor after the last wake-up stays** (the events ledger has it anyway).
    A message 2 minutes after a wake-up gets the next at the quarter.
  - **A run ends a reset unsaid**, and a reset unused for 12 hours loses its words (the
    count stays at none), so a wake-up never says an old message.
  - **The words say counts and a time only:** no repo name, hash or message text reaches
    the lead's event; the service log names the repos (folder names from config).
  - **Marks persist** (`proactive.json`'s new `wake` block): a merge or message while the
    server was down (C&P, then the go-live restart) is seen at the first pass after it. A
    state file from before has no `wake`: messages count from the last wake-up, and each
    repo's first read is its mark, so a merge before the first start of this code is not
    seen. The older code ignores the block (rollback-safe).
- **Not covered:** a C&P typed in Discord, until its merge lands (the branch move covers
  that); repos not in `toPush.repos`; a merge pushed from a worktree without moving the
  local base branch (here the local main moves, as `git worktree list` shows).
- **Checked (2026-11-24):** server 1,850 tests in local time and `TZ=Asia/Tokyo` (main
  a75503c: 1,828), umask 022. New: `proactive-idle-reset.test.mjs` (22), through the real
  chat store, events module and To push collector (git-read stood in for) on one fake
  clock, wired as server.mjs is (the subscription and the extra pass): the owner's message
  after two unanswered wake-ups gives a third 5 minutes after it (on main's code the next
  would be two hours on); a merge seen by a pass gives one 5 minutes after; events, a
  limit-reset event, a routine's post, the lead's message, a verdict and a notice reset
  nothing (the two-hour back-off holds); plus the floor, the long chat, a run, restarts,
  the state file, `headOf`, the words and the server.mjs wiring (source test). The test
  file can't run on main at all (the new exports are missing); the "main" mutant (no
  signals) fails it. 68 mutants over the new code, all caught on the final code (two
  no-op baselines pass); on the way 9 survived: 7 became tests (the cap's order, a run
  ending a reset, a signal in a run's last pass, one log line a reset, the off-grid
  settle, a half-bad mark on file, the held wait's words) and 2 were dead checks, removed
  (a detached-head test BRANCH_NAME already refuses, a zone-shape regex). Listing the
  mutants first removed three more that could not bind (a min, a cap, an order check).
  oxlint: no new warnings. **Not verified:** the live server (needs the restart), a real
  git-read answer through the new parse (the format is what loop 3 already reads live),
  and how Jarvis acts on the new words.
- **Go-live (Jeff, after C&P):** a Control Room restart (server code only; no web build,
  no config change), with no agent runs going. After it: the start line unchanged; on the
  owner's next chat message after an unanswered wake-up, one `proactive: the idle wake-up's
  back-off starts again (the owner wrote in the chat; N unanswered before)` line and a
  wake-up about 5 minutes later; on the next merge, the same with `repos moved`. Undo:
  `~/.local/state/jarvis-os/idle-off` stops all wake-ups with no restart; reverting the
  commit and restarting goes back to the plain back-off (the `wake` block is ignored).

## 46. Dark mode for the Overview and the Board (board e0ad4cfe, P3; merged as main 9b63041, 2026-11-24, live per Jarvis)

**What it does.** The Overview and the Board now follow the device's dark setting, like
the Chat and the Feed: the same switch (`prefers-color-scheme`, no toggle) and the same
dark values. The Chat's dark `--c-*` tokens moved from `.o-chat, .o-page-chat,
.o-page-feed` to `:root, .o-chat` (Chat and Feed get the same values as before, by
inheritance). Inside `.o-main` and `.o-recover`, the paper tokens point at them:

| Paper token | Dark value | Hex |
| --- | --- | --- |
| `--card` (panels, board cards) | `--c-theirs`, the Feed's card colour | #18233D |
| `--lane` (tiles, board lanes, the tab track) | `--c-card` | #141D33 |
| page, and paper inside a panel | `--c-bg` | #0B1324 |
| `--ink` / `--heading` / `--sub` | `--c-ink` / `--c-heading` / `--c-sub` | #E4E8F1 / #F8F7F3 / #A9B4CB |
| `--rule` / `--rule-strong` | `--c-rule` / `--c-input-border` | 14% / 22% of #E4E8F1 |
| `--chip-soft` | `--c-quote` | 10% of #E4E8F1 |
| `--accent`, `--accent-deep`, `--accent-ink` | `--c-bad` | #FF7A45 |
| `--accent-soft` | new | 16% of #FF7A45 |

Rules with their own dark rule (orbit.css's "dark mode" section, before the Chat's):
- Navy fills on paper take `--c-mine` #2E5BBF with white words: the picked Agents tab,
  the Board's filter chips that are on, solid buttons, the tiles' icon circles, and hot
  waiting cards (sub line #E4E8F1). A picked tile and an open board card get a
  `--heading` border.
- White words on the accent become navy (6.2:1): New item / accent buttons, P0, overdue,
  the Due soon icon, Save in a card's acknowledge form.
- Greens go to `--c-ok` #3FCB82: a routine that ran, a loop that held, the empty Needs
  you tick, the push chip (on 16% green), Restart Jarvis done (on 14% green).
- Fields get `--c-input`. `color-scheme: dark` darkens native controls (the date
  picker, scroll bars). Today's hour lines go to 8% of #E4E8F1. Navy panels get a
  faint edge.
- Charts: Usage's rings, Burn, the shares bar and the work map sit on navy and stay as
  they were. The heat map's shades are `SHADES_NIGHT` in dark, the light ramp reversed
  (#24304C to #F8F7F3: lighter is busier). Its label now says "the stronger the shade,
  the busier the hour". Next 24 hours' dots and Today's marks use the agents' night
  colours (#FF7A45 for resets and your asks) through `.o-duo` and `duoStyle`. Today's
  20% fill is `color-mix()`, which needs iOS 16.2 or later.
- Restart Jarvis's card is now dark in dark mode on every tab, the Chat and Feed
  included (it was light paper there).

**Checks.** The web suite passes 390/390 with this branch applied to c8a31cc (381
before, plus 9 in the new `web/test/orbit-dark.test.js`). The new tests check that:
- every paper token has a dark value that reuses a chat token;
- every written-out colour on the paper surfaces has a dark rule or a stated reason;
- the words clear AA in both themes (about 30 pairs, read from orbit.css);
- a state fill shows against its surface;
- the shades run the right way;
- the marks carry both colours.

27 of 27 mutants were caught. In headless Chromium (1223) at 390, 820 and 1440 px, in
light and dark, on a read-only scratch server (port 8397, never :8322), I checked the
Overview (each Agents tab, the Usage fold open, a waiting card open) and the Board (a
card open, the New item form open):
- All 104 texts clear AA in each theme. The lowest in dark is 4.76:1: #FF7A45 on the
  accent tint (the Due soon count, the P1 chip, a quiet run). The lowest in light is
  5.18:1.
- There was no sideways scroll and no page error.
- A planted grey failed the audit (the negative control).

Light mode is unchanged: the computed styles of all 776 elements match main's build.
The screenshots are in `~/.local/state/jarvis/outbox/overview-dark/`.

**Choices to defend.**
1. Panels take the Feed's card colour, and tiles and lanes the darker `--c-card`, so
   the layers keep light mode's order.
2. The chat's blue fills are about 2.5 to 3:1 against their surface, the same as the
   Feed's filters, and their words change colour too. Navy would be about 1.1:1.
3. Hot waiting cards don't use the chat's `--c-mine-sub` (it was #C9D6F5 then, 4.29:1
   on the blue; §47 lifts it). They use #E4E8F1 (5.09:1).

**Not verified.**
- Safari and real devices: there is no WebKit here. Jeff should look on the iPhone and
  iPad.
- These were not drawn in the browser check: Restart Jarvis's states, the acknowledge
  form in a card, heal cards, an open loop, and the error panel. Their colours are in
  the token contrast test.

**Found on the way.**
- In orbit.css, `.o-wtile-alerts` and `.o-wcard-alert` (from 1f7aa8d, 11-10) never
  applied, because `.o-wtile` and `.o-wcard`, later in the file, set the same custom
  properties. Fixed in §50.
- In the Chat, a bubble's time line in dark ("mine" bubbles, `--c-mine-sub` on
  `--c-mine`) was 4.29:1, under AA for its small size. Fixed in §47.

**Go-live.** C&P, then a web build. The page is the only change, so no restart is
needed. A build is a live deploy, so build only after the C&P.

## 47. The time line on Jeff's own Chat bubbles clears AA in dark mode (board 15156e62, P3; merged as main 1c61328, 2026-11-24, web build live per Jarvis)

**What it does.** In dark mode, `--c-mine-sub` (the time line, "edited", "via iPhone"
and a late note under Jeff's own messages, and a file's size in his bubble) goes from
#C9D6F5 to #D6E0F8: 4.29:1 on the blue bubble (#2E5BBF) becomes 4.72:1. Same hue, a
little lighter. The message text is white at 6.24:1, so the time line still reads as
secondary (it is also 0.7em). Light mode is unchanged (#A9B4CB on navy, 7.70:1).

A file chip in Jeff's bubble had the same problem worse: it is 12% white over the blue,
so the size sat at 3.32:1 before and would still be 3.65:1 with the new colour (even
white is only 4.83:1 there). In dark mode the chip is now 20% of the page colour
(#0B1324) over the blue instead, a darker inset rather than a lighter one: the size is
6.00:1 and the name 7.94:1, and the chip still stands out from the bubble about as much
as before (1.27:1, was 1.29:1). It goes through a new token, `--c-mine-chip`, set in
both themes (light keeps 12% white), so the dark value can't lose to a later rule in
the file.

**Checks.**
- Two new tests in `web/test/orbit-dark.test.js`, one a theme. Each reads the bubble,
  ink, `--c-mine-sub` and chip from orbit.css and checks: the time line and a file's
  name and size clear 4.5:1, the chip shows (1.2:1 or more), and the message is at least
  1.2 times the time line's ratio (secondary). Against main's CSS the dark one failed
  with "time line 4.29" and "a file's size on its chip 3.32"; with the fix it passes.
- Web suite 392/392 in America/New_York and in UTC (390 on main, plus these 2).
- 8 of 8 mutants caught, and the no-change baseline passed: the old colour, a colour
  just under 4.5, the old white chip in dark, a chip too faint to see, the time line as
  white (no longer secondary), the meta or size taking the ink, and a light value too
  dark.
- Headless Chromium (1223) with a scratch build of the branch: a mine bubble with a file
  chip, at 390 px in both themes, read 4.72 (time, via), 6.00 (size), 7.94 (name) and
  6.24 (message) in dark, and 7.70 / 5.39 / 10.47 / 14.96 in light, the same as the
  test.

**Not verified.** Safari and real devices (no WebKit here): Jeff should glance at one of
his messages with a file on the iPhone in dark mode.

**Found on the way.** The sending bubble's 75% opacity (time line 3.74:1) and the dark
"Not sent" mark (2.41:1) are fixed in §48. "Answered" (#5EDCF0) is 3.85:1, which clears
a symbol's 3:1.

## 48. A sending or not-sent Chat bubble keeps its words at AA, and the Not-sent mark at 3:1 (boards af456791 and 98edbd48, P3; merged as main 9eca6d1, 2026-11-24)

**What it does.** A message Jeff has sent that the server hasn't confirmed yet, and one
that failed, were drawn at 75% opacity, which faded the words along with the fill. A
failed send keeps no seq, so it is pending too: it stayed dimmed until retried or
discarded, not only for a few seconds. Now only the fill dims, through a new token,
`--c-mine-pending`, and the words keep the bubble's own colours.
- Dark: the fill is #254998, the same colour the old 75% drew, so the bubble looks as
  dim as before. The time line goes from 3.74:1 to 6.39:1, the message from 4.83 to 8.45,
  a file still uploading from 4.18 to 6.76, and the "Not sent" line (#FFB3A8) from 2.95
  to 4.94. That line was under AA too, which §47 didn't list.
- Light had the same gap: the time line was 4.26:1 while sending. Its fill is #30405F
  (navy at 85% over the paper, not 75%, because a lighter navy loses contrast against the
  light words): time line 4.98, message 9.68, "Not sent" line 6.06, the `!` 4.01 (was
  3.53). It is still visibly lighter than a sent bubble (1.55:1 against it).
- The failed bubble keeps its orange border: the failed rule still comes after the
  pending one.

The "Not sent" mark in dark is now a dark `!` (the page colour, #0B1324) on an orange
disc (#FF7A45, `--c-bad`), 7.17:1, about 1.4em across. The orange stays, as the disc,
and the disc itself is 3.27:1 against the not-sent fill. Before, the orange `!` was
2.41:1 on the blue and 2.03 with the opacity. Light keeps its plain orange `!`, which
was already over 3:1. The disc is a dark rule in its own `@media` block just after
`.o-chat-tick-failed`, because the chat's main dark block sits earlier in the file and a
rule there would lose to the base rule.

**Checks.**
- Three new tests in `web/test/orbit-dark.test.js`. One checks the technique: no
  `opacity` or `filter` on a pending or failed bubble, the fill comes from
  `--c-mine-pending` with no colour of its own, the failed border comes after the
  pending one, the dark disc comes after its base rule (the test's reader now records
  each dark rule's position), and the mark is still `!` / "Not sent". Two, one per theme,
  measure what is drawn, blending any opacity with the page: the message, time line,
  "Not sent" line and an uploading file clear 4.5:1 on the pending fill, the fill shows
  against a sent bubble (1.3:1 or more), the time line stays secondary (the message 1.2x
  its ratio), the `!` clears 3:1 on a not-sent and on a sent bubble, and the mark keeps
  the orange. Against main's CSS they fail with light "time line 4.26" and dark "time
  line 3.74", "Not-sent line 2.95", "a file still uploading 4.18" and "mark 2.03".
- Web suite 395/395 in America/New_York and in UTC (392 on main, plus these 3).
- 15 of 15 mutants caught, and the no-change baseline passed: opacity back, the fill
  plus an opacity or a filter, the dark fill as the sent blue or too pale, the light fill
  at 75% or as navy, the pending rule setting a text colour, the failed rule moved
  before the pending one, no dark disc, the glyph as orange on the disc, the disc not
  orange, a white glyph with no disc, a fainter "Not sent" line, and a light `!` too dark.
- Headless Chromium (1223) with a scratch build (`--outDir` in the scratchpad; the live
  `web/dist` untouched): a sent, a sending (with a file uploading) and a not-sent bubble
  at 390 px in both themes read the same numbers as the test; the failed border is
  orange, the meta row keeps its height (15.7 px) and the disc is 15.7 px round. The same
  page on the live CSS read the old numbers.

**Not verified.** Safari and real devices (no WebKit here). Jeff could glance at a
message while it sends, or one sent in airplane mode, on the iPhone in dark mode.

**Go-live.** C&P, then a web build. The page is the only change, so no restart is
needed. A build is a live deploy, so build only after the C&P.

## 49. README status headers match what is live, and headless checks launch the installed Chrome (boards e652ff11 and cb22d592, P3; merged as main 7b97ba0, 2026-11-24)

**e652ff11 (the degraded-modes plan, 11-21).** Eleven README section headers and one bold
lead-in still said "built, not live", "switched off" or "off by default" alone for features
that run on the mini, which sends Jeff the wrong way in an outage. Each now says when it
went live and what its code default is, checked against the code and the config file, never
against the page's data:

| Section | Code default | Header now |
|---|---|---|
| A routine's message in the chat | no key: on with the chat | live since 2026-11-17 |
| A local script's alert | no key: on with the server | live since 2026-11-20 |
| Restart Jarvis from the page | off unless `recover.enabled` | live since 2026-11-20 |
| The chat with the lead agent | off unless `chat.login` and `hostCheck: "enforce"` | live since 2026-11-11 |
| Approvals as buttons | `chat.approvals` `"off"` | live since 2026-11-11, parity since 11-12 |
| Shortcut keys | off unless `chat.shortcuts: true` | live since 2026-11-12 |
| Events | on with the chat | live since 2026-11-11 |
| Self-healing loops | off unless `heal.enabled` | loops 1 to 3 live, the last since 11-15 |
| The proactive check | off unless `proactive.enabled` | live since 2026-11-19 |
| The idle wake-up | off unless `proactive.idle.enabled` | live since 2026-11-19 |
| The Feed | on unless `feed.off` | live since 2026-11-11 |
| Stop (war room, a bold lead-in) | needs channel 0.4.7 | live since 2026-11-14 |

The routine and local-alert callers were checked in the running Jarvis release
(`jarvis/routine.py`, `bin/jarvis-start`), the Feed's writer by its files under
`~/.local/state/jarvis/feed/`. The same pass rewrote stale "staged" headers here (§35, §37,
§39 to §45, §48) to their merge commits.

**cb22d592 (Vision, 11-23).** The headless check scripts (scratch kits in the session
scratchpads, not in this repo) launched playwright-core with `executablePath` pointing at
the 1223 Chromium shell, because the CLI's playwright-core (1.64 alpha) wants a 1247 shell
that was never installed; the CLI itself never updated. All nine now call
`chromium.launch({ channel: 'chrome', headless: true })`, which runs the installed Google
Chrome (158.0.8127.37) headless in its own profile; nothing is downloaded. So the scripts no
longer need `chromium-1223`, `chromium_headless_shell-1223` or the npx cache that Vision
proposes removing.

**Checks.**
- README: 12 exact replacements, 324,911 to 325,206 bytes; no reference elsewhere quoted
  an old header.
- Each switched script ran once on a scratch server (ports 8611 to 8615) over a scratch
  build of this branch: Overview dark mode 54 of 54; both bubble probes read the numbers in
  §47 and §48; Restart warns of runs 36 of 36 plus its dark shot; Next 24 hours 70 of 70;
  stale re-send 11 of 12 twice, the one miss the check's own regex (the moved clock crossed
  midnight, so the label gained "Tue"); Restart Jarvis launched, loaded, set up Face ID and
  stopped where the sheet now shows "Restart anyway" (that kit predates §24's run warning).
  None of the misses is the launch. A probe confirmed the binary is
  `/Applications/Google Chrome.app` with `--headless`.
- Server suite 1850 of 1850 in local time and Tokyo; web suite 395 of 395.

**Go-live.** C&P. Docs only, so nothing to restart or build.

## 50. The Alerts tile and alert cards get their red (board 86d94e74, P3; merged as main d18089a, 2026-11-25; built on `jos/alert-red`)

**What was wrong.** `.o-wtile-alerts` and `.o-wcard-alert` (1f7aa8d, 11-10) sat in the
alert strip's section of orbit.css, above `.o-wtile` and `.o-wcard`. All four are one
class each, so the later base rules won and the alert rules never applied: the Alerts
tile's icon was navy like every other tile, and an alert card (an alert, or a loop
alert from `loops.js`) had the plain paper fill, grey border and grey chip. Dark mode
(§46) copied that: its `.o-wtile, .o-wtile-heals` and `.o-wcard` dark rules beat them
too. `.o-wtile-heals` had the same order slip, with no visible effect (it sets the base
values).

**What changed (CSS only, `web/src/orbit/orbit.css`).**
- `.o-wtile-alerts` and `.o-wtile-heals` moved below `.o-wtile-push`, `.o-wtile-sub`
  below `.o-wtile-label`, and `.o-wcard-alert` below `.o-wcard-push`. Their values are
  unchanged. A comment there says why the order matters.
- Dark: `.o-wtile-alerts { --t-icon: var(--accent-deep); --t-icon-fg: var(--navy) }`
  after the dark `.o-wtile` rule (navy on the bright accent, as the dark Due tile does);
  `.o-wcard-alert` joins `.o-wcard-soon` on `--w-bg: var(--card)`; and its chip's words
  become navy (`--w-chip-fg`), 6.20:1, because white on #FF7A45 is 2.59:1. Light keeps
  white on #C2410C (5.18:1) for the chip and on #A8380A (6.49:1) for the icon.

**How it looks now** (computed in headless Chrome, live build vs this branch):

| | Before, light | After, light | Before, dark | After, dark |
|---|---|---|---|---|
| Alerts tile icon | navy #0D2045, paper glyph | red #A8380A, white glyph | blue #2E5BBF, white glyph | orange #FF7A45, navy glyph |
| Alert card fill | paper #F8F7F3 | card #FCFBF8 | page #0B1324 | card #18233D |
| Alert card border | rule #DEDAD0 | red #C2410C | rule (14% white) | orange #FF7A45 |
| Alert card chip | #E4E8F1, navy words | #C2410C, white words | 10% white, paper words | #FF7A45, navy words |

Every other tile (Decide, Due, Heals, To push) and card look (decide, soon, hot, push)
computed exactly the same before and after, in both themes. An acked alert uses the
`decide` look, so it stays plain.

**Checks.**
- Two new kinds of test in `web/test/orbit-dark.test.js`. A cascade reader (rules made
  of classes only: more classes win, then the later place in the file, with each dark
  rule at its own place, not its block's) checks that every property a tile variant
  (`heals`, `due`, `decide`, `push`, `alerts`) or card look (`hot`, `soon`, `decide`,
  `push`, `alert`) sets wins over the base rule, in light and dark; the lists are
  checked against `waiting.js` and `loops.js`. Then, per theme: the Alerts icon is the
  deep red and differs from a plain tile's, its glyph is 3:1 on it and it is 3:1 on the
  tile, and an alert card has the red border and chip on the panel colour, chip words,
  title and sub at 4.5:1 and the border at 3:1. The written-out-colour scan now starts
  at `.o-ack-form-card` and no longer exempts the two rules. On main's CSS three of the
  new tests fail: 14 "loses to" lines (8 light, 6 dark; the dark Heals tile passes
  because its dark rule names it) and "the Alerts icon is the deep red" in each theme.
- 14 of 14 mutants caught, no-change baseline passing (scratch `mutate.py`): each of the
  three rules moved back above its base, the push tile rule moved above, no dark tile
  rule, the dark tile rule above the dark base, the dark card on the page colour, no
  dark chip-word rule, a white dark glyph, a navy light icon, a plain border, a grey
  chip, red-on-red chip words, the card on paper.
- Web suite 398 of 398 in America/New_York and in UTC (395 on main, plus these 3);
  server suite 1850 of 1850; oxlint clean on the test.
- Headless Chrome (`channel: 'chrome'`) on a scratch build (`--outDir` in the
  scratchpad; the live `web/dist` untouched): invented tiles and cards drawn with the
  live CSS and with this branch's, in light and dark, read the table above.

**Not verified.** Safari and real devices (no WebKit here). The real page wasn't
drawn with live alerts: the probe draws invented tiles and cards with the built
stylesheet.

**Go-live.** C&P, then a web build. The page is the only change, so no restart is
needed. A build is a live deploy, so build only after the C&P.

## 51. Usage by agent from OpenTelemetry (board 1e46584d, Orbit Phase 6; merged as main 3e283bc, 2026-11-25; built on `jos/otel-agents`, off by default)

The approved item (Jeff's yes, 10-20) in its board order: (1) the per-request counting
fix, done 10-20 as f16b659 (§2); (2) Ultron vets the settings; (3) Vision sets the env;
(4) Pepper builds the receiver and the Agents panel; (5) Jarvis tags the routines. Step
4 is built here, ahead of 2 and 3 (Jarvis's overnight brief, 11-25), so it can sit
staged: nothing changes until config turns it on.

**What is built.** README, "Usage by agent from OpenTelemetry", is the reference.
- `server/lib/otel.mjs`: the receiver, a listener of its own on `127.0.0.1` at
  `otel.port` (default 8323), opened only with config's `otel.enabled` true. OTLP over
  HTTP with JSON, POST `/v1/metrics` only (`/v1/logs` and `/v1/traces` are 404). It
  refuses a `Host` that isn't loopback on its own port (421), any `Origin` (403), another
  method (405), more than 120 posts a minute (429 + `Retry-After`; one budget for every
  sender, charged before the remaining checks: Ultron's L2, accepted), a `Content-Encoding`
  or non-JSON body (415), over 256 KB (413), and an export with more than 5,000 points,
  more than 64 attributes on a point, or a value over 1,024 characters (400). 10 s for
  the whole request, 32 connections at most, idle keep-alive closed after 2 s (L3). Refusals are logged per path and fixed reason, at most hourly after
  the first.
- What it keeps (`server/data/otel.json`, 0600, gitignored): per hour, per roster agent
  or Other, new tokens, cache reads and background tokens apart. Only
  `claude_code.token.usage` from `service.name` `claude-code`. No attribute's value is
  stored, logged or sent to the page; cumulative series are kept as a hash and a value.
  A cell's key must be a roster key's spelling or `~other`, in prototype-free objects
  (L1). The time the 20,000-series cap last forgot series is kept, and an unknown series
  that started before it is a baseline, so a forgotten series is never counted twice (L4).
- Whose tokens: `agent.name` when it is a roster agent; else the session's tag
  `control_room.agent` (from `OTEL_RESOURCE_ATTRIBUTES`); a built-in helper in the lead's
  tagged session is the lead's; anything else is Other. Same rules as the transcripts:
  `lib/agent-work.mjs` now has one `ownerOf` that both `buildAgentWork` and the new
  `agentHours` use.
- The check: last 24 complete hours, per roster agent and in all, foreground requests
  only, against `agentHours` (Cowork out of the total). More than 20% apart with the
  larger at least 50,000 tokens is "differs"; a line in the log when it starts and ends.
  It feeds no alert, push or event.
- The page: the Agents card's fourth tab, **Tokens** (24 h and 7 d per agent, the check
  under each name, Other, the total line, the "custom" note). "No data yet" until the
  first export; off, unset, failed and old-server states each say so.

**Read from the 2.1.330 binary, not seen live** (strings, read-only, 11-25): the metric
and attribute names, that a custom agent's `agent.name` is "custom" unless
`OTEL_LOG_TOOL_DETAILS` is set (that flag also names skills, plugins and MCP servers and
tools in the metrics, which the receiver drops), that a main session carries no
`agent.name` (so the lead and `-p --agent` routines need the tag), and that points carry
`user.email`, `user.id`, `organization.id`, `user.account_uuid` and `session.id`.

**Ultron's vet (2026-11-25): GO with conditions** for C&P, the config switch and the
restart. His four lows for this branch are in, restaged the same night: L1 (a store file
can't name `__proto__`: cell keys filtered, prototype-free cells), L2 (the shared
120-a-minute budget, charged before the body checks: accepted and documented in README),
L3 (`maxConnections` 32, keep-alive 2 s), L4 (the cap's eviction time, so a forgotten
series is a baseline when it returns). His L6 is in the step-5 wording below: a launcher
removes any inherited `control_room.agent=` pair before adding its own.

**What Ultron vetted (step 2).**
1. The env below, above all `OTEL_LOG_TOOL_DETAILS=1` (needed for custom agents' names;
   it unredacts skill/plugin/MCP names in what is exported, and with logs and traces
   `none` the metrics to this receiver are the only thing that carries them).
2. The receiver: a TCP port on loopback with no token. Any local process can post and
   skew the counts; it can't reach an alert, a push, the board or the lead. Exporters
   can't post to a Unix socket, so the socket model of the ingest doesn't fit.
3. The config to add: `"otel": { "enabled": true }` (port stays 8323).
4. What is stored (above) and the caps.

**The env for Vision to set (step 3)**, in the mini's user settings `env`, so every
Claude Code session there exports:

```
CLAUDE_CODE_ENABLE_TELEMETRY=1
OTEL_METRICS_EXPORTER=otlp
OTEL_LOGS_EXPORTER=none
OTEL_TRACES_EXPORTER=none
OTEL_EXPORTER_OTLP_METRICS_PROTOCOL=http/json
OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=http://127.0.0.1:8323/v1/metrics
OTEL_METRIC_EXPORT_INTERVAL=60000
OTEL_LOG_TOOL_DETAILS=1
OTEL_METRICS_INCLUDE_ACCOUNT_UUID=false
```

Not to set: `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`, any compression,
`OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` (cumulative, the default, is what
the receiver wants), `OTEL_LOG_USER_PROMPTS`, `OTEL_LOG_TOOL_CONTENT`,
`OTEL_LOG_ASSISTANT_RESPONSES`, `OTEL_LOG_RAW_API_BODIES`, and `OTEL_RESOURCE_ATTRIBUTES`
(a value in the settings' `env` would replace every launch's tag).

**For Jarvis (step 5).** Whatever starts the lead's session adds
`OTEL_RESOURCE_ATTRIBUTES=control_room.agent=<the lead's roster key>` to its environment,
and the routine runner adds `control_room.agent=<agent key>` for each
`claude -p --agent <agent>`. A child inherits its parent's environment (a routine started
from the lead's session would carry the lead's tag), so every launcher first removes any `control_room.agent=` pair already in
`OTEL_RESOURCE_ATTRIBUTES` (one it inherited from the process that started it), then
appends its own, so a session never carries two tags (Ultron's
L6). Until then the
lead's own tokens and every routine's read as Other, and the check says those agents
differ. Subagents need nothing: their `agent.name` names them.

**Go-live, in order.**
1. Ultron's vet (above); fixes, if any, on this branch.
2. Jeff's C&P.
3. Jarvis adds `"otel": { "enabled": true }` to `server/config.json` (backup first).
4. A server restart (Jeff, or Vision: a protected scope). The log should say
   `otel: listening on 127.0.0.1:8323 for metrics only (POST /v1/metrics, JSON); store none`.
5. `npm run build` in `web/` (the Tokens tab; until then the live page has three tabs).
6. Vision sets the env. Sessions started after it export; running ones don't.
7. Jarvis's tags (step 5).
8. After a day: read the Tokens tab and the log's `otel:` lines. A total that differs,
   or an agent that differs with its tag in place, is the finding this was built for.

Order 3-6 can't hurt anything: with the env set and the receiver off, an export is a
refused connection on loopback and nothing else.

**The other half, plan % from the status line's `rate_limits` (weighed, not built).**
From the binary: the status line command gets `rate_limits.five_hour` and
`rate_limits.seven_day`, each `{ used_percentage, resets_at }`, from the session's own
latest request, in interactive sessions only. It has no model-scoped week bar and no
drivers, so it can't replace the `/usage` poll; it could only freshen the session and
week figures between polls, and only while an interactive session is running. Using it
needs a `statusLine` command in the user settings (Jeff's) posting to a new ingest route
(Ultron). My pick: don't build it now; the 5-minute poll is what the warnings are tuned
to (§21, limit warnings). Board: a P3 idea, to revisit if a warning ever comes late.

**Checks.**
- New tests: `server/test/otel.test.mjs` (33 with Ultron's lows: config, reading exports, attribution,
  the store, the check, the panel, the log, the receiver over a real socket and through a
  mock for its own headers, the wiring in server.mjs), 3 for `agentHours` in
  `agent-work.test.mjs` (its sums equal the agent views' 7-day totals), 1 in
  `routes.test.mjs` (the panel goes to the page, the config block doesn't);
  `web/test/orbit-agent-usage.test.js` (6) and the tab list in `orbit-home.test.js`.
- Server suite 1887 of 1887 in local time and in `TZ=Asia/Tokyo` (1850 on main);
  web suite 404 of 404 in both (398 on main). oxlint clean on the new files.
- Mutation run (scratch `mutate.py`, 123 mutants, two no-op baselines passing):
  all 121 caught, and after Ultron's lows the whole list again plus 11 for them (the key
  filter, prototype-free cells in restore and ingest, Other's key, the eviction time set,
  restored, checked and used at its edge, both server settings): all caught. The first pass left nine; each led to a sharper test (the attribute cap
  at its exact edge, a roster name that isn't its key, a rename that fails after the temp
  file is written, a retry after a failed save, "starting empty" said four times, a
  29.5 s wait said as 30, Connection: close seen through a mock, the points cap at MAX + 1)
  or, for one equivalent mutant, a simpler line (a missing start is a baseline).
- Headless Chrome (`channel: 'chrome'`) on a scratch build, with the REAL receiver on a
  scratch port fed invented exports over HTTP (cumulative, two exports from one session,
  a helper, a "custom" agent, a background request, an untagged session): the panel's
  figures came out as worked by hand; at 320, 360, 390, 430, 440, 820 and 1440 px in light
  and dark, the four tabs fit on one row at 44 px, no sideways scroll, no row overflows,
  the two differing rows are marked, no policy violations or console errors, End and the
  arrows reach Tokens and wrap. The waiting, unset and failed states show their notes.

**Not verified.** A real Claude Code export (no env is set, and starting a claude session
to try is not mine to do): the attribute names, "custom", the JSON shape the Bun
exporter sends (times as strings or numbers are both read), and whether a `claude -p`
run's last export reaches the receiver before it exits. Safari and real devices (no
WebKit here). The old-server note only by unit test (the scratch server is the new
code, so it shows "Unavailable: no reading yet" before its first pass, as every panel does).

## 52. Created dates and a done-lane archive (board 17924110; merged as main d80f7ed, 2026-11-26; built on `jos/board-archive`; the archive went on at 30 days on 2026-12-03 and at 14 days on 2026-12-06, per the log's start lines; the size guard and the stepped size alert are §115)

**Why now.** On 2026-11-25 `GET /api/todos` was 632,037 bytes, 60% of `BOARD_MAX_BODY`
(1 MiB), with the size alert at 75%. Done was 481 of 814 items and 64% of the bytes; the
board grew about 16 KB a day since 10-21 (30% of 256 KB then), so 75% was about ten days
away and the 413 wall about four weeks. Past it every save from every writer fails.

**What is built** (README, "The board's items" and "The done-lane archive"):

- `createdAt` on every item, kept by the server like `doneAt` (`stampCreated` in
  `server/todos.mjs`): an item already on the board keeps its own whatever a writer sends;
  one that was on the board with no key gets `null`, "unknown" (the first save after the
  merge backfills every current item that way; nothing is guessed); a new item gets the
  write's time unless it brings an instant or `null`. A restore from `todos-history/`
  marks an item it brings with none as unknown. A bad value is a 400.
- The archive move, on the server, in the store's write queue (`archiveDone`): Done items
  whose clock (the later of `doneAt` and `restoredAt`; the end of 2026-10-21 for undated
  ones) is at least `board.archiveDays` days old go to `server/data/todos-archive.json`
  (0600), archive first, board second, so a crash leaves an item in both, never in
  neither. Two minutes after a start, then hourly (`lib/board-archive.mjs`), skipped while
  the board was written in the last two minutes. Before the first move,
  `todos-history/todos-pre-archive-<time>.json`, never pruned.
- `GET /api/todos/archive` (paged: `{ days, total, offset, items }`), `POST /api/todos/archive/restore`
  (`{ ids }`, the board's guards, answers like a PUT), and the Done lane's **Show
  archived** on the page with **Bring back to Done** (the item then opens in the focus box).
- A PUT with no `If-Match` that would bring an archived id back is a 409 naming it
  (`archived`). A PUT with an old `If-Match` is the ordinary 409.
- `restore-todos.mjs` lists the pinned copy and, restoring a copy with since-archived
  items, takes them out of the archive (stamped `restoredAt`). `--unarchive-all` merges
  the whole archive into the board as it is now (the way back); the pinned copy restores
  only with `--force`, and says how many current items it lacks.
- `node server/archive-preview.mjs --days N`: counts and sizes only, writes nothing. On a
  copy of the 11-25 board: N=7 moves 307 of 481 Done (save body 60% -> 38%), N=14 moves 237
  (-> 45%), N=30 moves 106 (-> 56%); 79 of each are undated.
- The `board` panel carries `archive` (on/off, days, items, bytes, last run, never the
  error's words).

**Decision for Jeff at the C&P: archive, or raise the limit.**

- (a) **Archive at 14 days (my pick).** Config `"board": { "archiveDays": 14 }` and a
  restart. The first run moves 237 items and brings the save body to about 45% (459 KB);
  after that the board holds the open items plus two weeks of Done (about 230 KB of Done
  at the recent pace), so it stays near that and grows only as the open lanes grow. 14 matches the 10-19 plan above, keeps a weekly look-back
  with a week to spare, and archived items stay one tap (or one GET) away. 7 is fine too
  if a smaller page matters more (38%).
- (b) **Raise `BOARD_MAX_BODY`** (routes.mjs, say to 4 MiB). One line, no new moving part,
  but it only moves the wall (about 7 months at today's rate), and every page load, every
  minute's re-read and every save still carries every Done item ever (over 600 KB today,
  to every device with the page open).
- (c) Both: archive at 14 and raise the cap to 2 MiB as headroom. Not needed now.

`createdAt` goes live with the merge and a restart whichever is picked; it doesn't depend
on the archive.

**What `board-write` needs: nothing, to keep working.** Read 2026-11-25
(`~/Projects/jarvis/jarvis/board.py`, read only): it GETs with the ETag, applies changes to
those items, refuses a PUT that drops an id from that GET unless `--allow-drop` names it,
PUTs with `If-Match`, then GETs again and checks the count and changed fields. Archived
items are never in its GET, so they can't read as drops; a move between its GET and PUT
changes the revision, so it gets a 409 ("the board changed since it was read ... run it
again") and its rerun works; the move waits two minutes after any write, so it can't land
between the PUT and the read-back. It copies whole item dicts, so `createdAt` rides along.
Worth a later jarvis run (not needed for go-live):
1. a change on an id that is not on the board but is archived says so ("is in the
   archive: bring it back first") instead of "no item has id";
2. an `unarchive` change kind that calls `POST /api/todos/archive/restore`;
3. refuse `set` of `createdAt`, `restoredAt` or `archivedAt` before the PUT (the server
   ignores the first two on an existing item, so today the read-back reports a mismatch
   after a write that did land, and refuses the third with a 400), and mirror the
   server's `createdAt` check (instant or null);
4. a 409 whose body has `archived` can say so instead of "run it again".
The morning brief can read `createdAt` for old P1s (null or missing: unknown).

**Ultron's vet (2026-11-25): GO with conditions, 1 medium and 8 lows, all folded in the
same day** (his L9 is board-write's, item 3 above). Ultron re-vets the unarchive-all path
and the lock.
- M1: the README's way back was restoring the pre-archive copy, which drops every change
  since the first move. Now `restore-todos.mjs --unarchive-all` (store `unarchiveAll`)
  merges the archive into the current board, under the lock; the pinned copy restores
  only with `--force` and the refusal counts the current items it lacks. README and the
  rollback below use it.
- L1: one lock file, `server/todos.json.lock` (pid + time + token), held around every
  write of the board and the archive by the server and restore-todos alike; a writer
  waits up to 10 s, then fails naming the holder (a PUT gets 503). A lock whose pid is
  gone, or older than 60 s, is broken by rename-then-check, so a lock taken in between is
  put back with link(). (Ultron's re-read lows, below, changed the take, the age and the
  log.)
- L2: Bring back and unarchive-all read the board strictly; unreadable is a 500 and
  nothing is written (it used to read an unparseable board as empty).
- L3: a `createdAt`, `restoredAt` or new `doneAt` over 5 minutes ahead of the clock is a 400.
- L4: a bring-back that would leave the board within 128 KB of `BOARD_MAX_BODY` (now
  defined in todos.mjs, re-exported by routes.mjs) is a 409, nothing written.
- L5: the archive's count, bytes and ids are kept in memory, re-read only when the file's
  time, length or inode changes; `GET /api/todos/archive` is paged (`offset`, `limit` 1
  to 200, default 50; answers `total`), and the page loads 20 at a time; past 10 MB a move
  logs the size.
- L6: an unreadable archive or board is answered in fixed words; the detail goes to the log.
- L7: an edit skipped because a Bring back replaced the board now shows the stale-edit
  message (it was silent).
- L8: the board, its history copies, the pinned copy and a corrupt aside are written 0600,
  new folders 0700. Existing files keep their modes until changed (the board becomes 0600
  at its next write); the go-live step below fixes the rest.

**Ultron's re-read (2026-11-25): GO to C&P and to switch on, 4 new lows; three folded in
the same night (L-D is board-write's, item 3 above):**
- L-A: a lock created but not yet written could be read as stale and broken. The lock is
  now written whole to a temp file of its own (`todos.json.lock.new-<pid>-<token>`) and
  link()ed to its name, so it is never seen empty; and a lock that isn't a whole
  "pid time token" line (a hand-made file, or an older writer mid-write) is broken only
  once it is 5 s old.
- L-B: the stale age is 60 s (was 10 minutes), so a lock put back under a live pid blocks
  writes for a minute at most, and every lock broken or put back logs a `board:` line
  (who held it, when, and why it was judged stale).
- L-C: Show N more on the page joined pages by offset, so a move or a Bring back between
  pages repeated or skipped items. It now reads again from the start when the archive's
  total changed, and otherwise skips ids already shown (`joinArchivePage`).

**Go-live, in order:** Ultron's re-vet (done: GO); C&P; Jarvis sets `board.archiveDays` in
`server/config.json` (with a backup) only if (a) or (c); a service restart (Vision's
scope: Needs Jeff); the web build (Show archived, Added line); then, from
`~/Projects/claude-control-room`, the modes the code can't change on files made before
(L8): `chmod 700 server/todos-history && chmod 600 server/todos-history/*.json`. Check:
the start log line `board: the done-lane archive is on`, then within the first few
minutes one `board: archived N done items ...` line, `GET /api/todos` smaller,
`GET /api/todos/archive` with `total` N, the pinned copy in `restore-todos.mjs --list`,
`ls -l server/todos.json` reading `-rw-------`, no `server/todos.json.lock` left between
writes, and the page's Show archived. An open tab from before the restart gets one 409
at its next save and re-reads.

**Rollback:** set `board.archiveDays` to `null` and restart (stops new moves), then
`node server/restore-todos.mjs --unarchive-all` from `~/Projects/claude-control-room`
(Jarvis, with Jeff's OK, as for any restore): every archived item comes back to the board
as it is now and nothing since is lost. If the board would then be too big to save, it
refuses and writes nothing: raise `BOARD_MAX_BODY` first. Never restore the pinned copy
to roll back.

**Choices to defend.** The move runs on a timer, never inside a PUT (a PUT that shrank the
board would fail `board-write`'s read-back count). Unknown is `null`, not a guessed date and
not a missing key. Undated Done items are archived by an upper bound on their date, not
left on the board forever. A bring-back returns the item to Done as it was, not to Ideas:
Reopen is one more tap and keeps the history true. For a returning item the archive's copy
counts as the board it replaces, so it keeps its `createdAt` and `doneAt` (an undated one
stays undated) even when a restored copy lacks them. A broken archive file never blocks a
save (fail open), but stops every move (fail closed). `archivedAt` on the live board is a
400. The restore route needs no `If-Match` (it adds, never overwrites a copy).

**Verified.** Server suite 1944 of 1944 (1887 on main); the new files also in
`TZ=Asia/Tokyo`: `test/board-created.test.mjs` (8), `test/board-archive.test.mjs` (27),
`test/board-archive-safety.test.mjs` (21, Ultron's conditions: unarchive-all, force, the
lock across two stores and across a real second process, stale and foreign locks,
strict reads, future instants, the size limit, the cache, paging, fixed words, modes),
one gitignore test, and createdAt added to the
fixtures of four older files that compare whole boards. Web 409 of 409
(`test/orbit-board-archive.test.js`, 5). oxlint clean. 19 mutants on the store, routes and
sweeper (no ARCHIVED refusal, writer-set createdAt, backfill guessing now, no quiet window,
no pinned copy, restoredAt ignored, not 0600, returned items left in the archive, restore
without reclaim, restore stamping now, error text in status, no check before the archive
write, writer-set restoredAt, reseed over an archive, the N-day edge, undated always old,
ARCHIVED not a 409, restore without guards, a returning item stamped as if new): all
caught; and 15 more for Ultron's fixes (no lock, a lenient read, no clock check, old
future values refused, no size check, no force, no cache, the detail in the answer, the
board and the copies not 0600, a stale lock never broken, release of another's lock, no
lock folder, unarchive-all replacing the board, no stale age): all caught, the no-lock
one by the two-stores test too. `restore-todos.mjs` run on a scratch copy of server/
with an invented board: `--list` shows `pinned`, the pinned copy without `--force` is
refused with its count (exit 1), `--unarchive-all` brought both back and printed the
archive-is-on note. Headless Chrome on a second scratch build: the archive pages (20,
then Show 5 more of 25), and an edit made while a Bring back was held 1.5 s by the
server shows the stale-edit message and is not saved; with that line removed from a
scratch build, no message (the check catches it). For the re-read lows: 3 more server
tests (no lock ever seen partial by a reader polling 60 contended writes; a fresh partial
lock waited for and a 5 s old one broken and logged; 60 s and the logged break, live and
dead pids) and 1 web test (`joinArchivePage`); mutants for the grace, the 60 s age, the
break log, the total check and the id skip all caught. The temp-file-and-link take is
held by the polling test only by chance (1 of 5 runs caught the old create-then-write
take), so its guarantee rests on the 5 s grace, which is deterministic. Headless Chrome:
with one more item archived between pages, Show more read again from the start and
showed all 26 once, the new one first. The two-stores interleave test was itself wrong
and failed 2 runs in 4 under the full suite: its third writer was a plain save of a copy
read before the others, which by design drops whatever they brought back. It now saves
with the revision it read, as every real writer does; 30 runs alone and 3 full suites
clean, and it still catches the no-lock mutant 5 of 5. Headless Chrome (`channel:
'chrome'`) on a scratch build and server (port 8417, invented board): Show archived empty
then full, a tab open across a move gets the 409 message and no archived item comes back,
Bring back puts the item in Done with `restoredAt` and opens it in the focus box, the
Added line, no sideways scroll at 390 and 1440, no page errors. The live board, config,
data and `web/dist` were not touched (its mtime checked).

**Not verified.** `board-write` itself against a scratch server: the agent fence blocks a
subagent from running it, so its protocol was checked by an HTTP test that does what it
does (GET with ETag, PUT with If-Match and no Origin, read-back count). Jarvis can run it
against a scratch server from this branch. Safari and real devices (no WebKit here). The
first real move on the live board.

## 53. Six small lows in one branch (boards c73778aa, f8e1ea1b, bd038b0c, 1a17b845, 903c5147, 3d38337f, all P3, later bundled as board 8ba7011b; merged as main acdcef6, 2026-11-26; built on `jos/lows-1126`; in every server started since, the last on 2026-12-04)

Worktree `~/Projects/.worktrees/ccr-lows-1126`, no upstream, not committed. All server-side:
it goes live with one Control Room restart (no web build, no config change).

- **c73778aa (Ultron 11-19 L1): the lead can't edit a routine's message.** `edit()` in
  `lib/chat-store.mjs` took any `from: jarvis` chat; a brief or digest is `jarvis`'s too,
  so the lead could rewrite it under its routine mark. Now `isRoutineMessage(m)` answers
  403 `a routine's message can't be edited`, nothing is written or announced. The lead's
  own replies edit as before.
- **f8e1ea1b (Ultron 11-20 L2): a `composedAt` before 2020 is a 400.** `badTime` took any
  positive number, and `composedAtOf` then read one before 2020 as no time (it never falls
  back to the clientId's when the field is there), so such a send skipped the stale check.
  Picked the 400 over the clientId fallback: the page always sends its clock at the Send
  tap, a refusal keeps one rule in one place, and the error says why (`composedAt must be
  a time in ms, from 2020 on`). **The umask half:** `test/acks.test.mjs` made its "a file
  that was not 0600" fixture with `writeFile`'s default mode, which is 0600 under umask 077;
  it now chmods it 0644. The same trap was in `test/board-archive-safety.test.mjs` ("a board
  file made before…", §52's, merged d80f7ed), found by the 077 run and fixed the same way.
- **bd038b0c: the comments say "0.4.10 and older".** `lib/chat-store.mjs` (the
  permission window) and `lib/chat-socket.mjs` (hello), and the README's approvals
  passage, said 0.4.6; every channel before 0.4.11 forgets a request after 11 minutes and
  sends no `permHoldMs` (checked in the lead's repo: `PERM_FORGET_MS` is 11 min at build/v1
  7923d85, 12 h 3 min at 6b9643f).
- **1a17b845: channel 0.4.10 and 0.4.11 lines,** in a block "Channel 0.4.10 and 0.4.11"
  right after the "Channel 0.4.6" block, and the approvals status line names them.
- **903c5147: the Shortcut routes' login 403s are held in the log.** The first is its
  request line with a note; the rest in the next 10 minutes are counted, and at the
  window's end one line gives the count and how many carried a key's shape. A window with
  any held opens the next at once (a flood: one line every 10 minutes); a quiet one closes,
  and the next is logged in full. Lines only, never a push or an event. Ultron's 11-23 note
  on the item said the per-request lines were safe and log rotation (f06821b9) covers
  growth; this is the "second option" the item names, done because the brief asked.
  **Choice:** one counter for all Shortcut routes, not one per route, as pairRefused.
  Timer injectable (`setTimer`), unref'd by default.
- **3d38337f (Ultron 11-12 re-read), three parts.** (1) `ts.net` is in the private suffix
  list, so a shared link to a tailnet name (this server's own included) is attached as text,
  never inlined as a public link. (2) "Count wrong-tailnet-login refusals with wrong keys":
  **not counted toward the wrong-key report, on purpose.** Since board a12184bc (11-23) a
  caller that is not the owner is never counted or reported, so it can't spend the alerts,
  and a test pins that. What the item wanted is now in the log: 903c5147's count line says
  how many of those 403s carried a key's shape. (3) The keys file's aside copy is made once
  per content: a file with bad entries stays until the next write, so each restart copied it
  again. A copy with the same bytes is named instead, and past `ASIDE_COPIES_MAX` (10) copies
  beside the file none is made and the line says so. A file that is not a list is still
  renamed aside whatever the count (never written over).
- **Checked (2026-11-26):** server suite 1,948 of 1,948, local and `TZ=Asia/Tokyo` under
  umask 077; web 410 of 410. Mutants, all caught, with three no-op baselines passing: the
  routine refusal removed; `badTime` back to `> 0` and to `> FLOOR`; the login hold off, the
  key-shape count off or always on, a quiet window that never closes, a window not re-armed
  after a count, the login mark never set, every 401/403 held; `ts.net` removed and
  unanchored; the same-bytes check off, the cap off, the cap off by one, whole files left
  out of the cap. `oxlint` on the changed files: no new warnings (two old ones).
  **Not verified:** the running service (no restart).
- **Go-live (Jeff, after C&P):** a Control Room restart, server only, with no agent runs
  going.

## 54. Approval cards left waiting: a reminder push, and the words say the card (board e7427be1, P0 incident 2026-11-26; merged as main 5ddb7a6, built and restarted 2026-11-26 per Jarvis)

Worktree `~/Projects/.worktrees/ccr-approval-wait`, no upstream, not committed. The lead's
repo half is on its own branch, `jos/approval-wait` in `~/Projects/.worktrees/jarvis-approval-wait`
(off build/v1 fcdb31f). README "Approval cards left waiting" is the reference.

**What happened on 11-26 (the service log, the answer watch's log and the lead's
transcript, names and times only; UTC).** 18:31:22 the lead asked to run a Bash call
(`launchctl kickstart` of this service) and the channel relayed it as card `kttdu`; the
Mac mini's Chat page was open and drew it; Jeff's iPhone had allowed the card before it
(`zfarj`) at 18:31:04 and had closed its page. The approval push went by the code's path
(every paired device, then a second 15 s later after the exact-command redraw); no failure
was logged, but a push that landed wrote no line, so the log cannot prove delivery. With
the service worker's path (not iOS 18.4's declarative one) a second approval with the same
tag replaces the first silently. 18:31:28 the needs-you wait opened; 18:36:30 its
five-minute alert went to ntfy and #pepper, neither of which rings a phone. 18:41:22 the
page's card ended (channel 0.4.10 holds a request 10 minutes; 0.4.11 is staged). 18:41:34
and 19:41:34 the idle wake-ups said "Idle: no agent run is live" to a session that could
not read them. 19:01:33 the wait lapsed (30-minute lapse), Needs you went blank with the
lead still blocked. 19:01Z the answer watch posted "Jarvis is not answering" to #jarvis and
pushed both devices, guessing "a Jarvis OS approval card may be waiting"; 20:00Z its
reminder. 20:02 Restart Jarvis ended the session (SessionEnd closed the card).
**Also found:** no line in the whole service log names a tool or a subagent, and no
`PermissionRequest` ever reached needs-you: the live hooks are still the 2026-11-12
entries, so §28's go-live step (`deploy/add-needs-you-matching.py --apply`) was never run.
With those entries any tool call in a session ends its permission wait: the 17:30:15 card
(`nkfap`, a background run's, per Jarvis's brief) opened its wait at 17:30:21 and lost it
to another thread's PostToolUse at 17:30:38, so it never alerted; its page card closed at
the lead's 17:38:41 UserPromptSubmit ("answered elsewhere") while the run still waited.

**Built.**
- **Held waits outlive the lapse** (`lib/needs-you.mjs`, `confirmWaits`, `store.confirm`):
  each sessions pass reads every permission wait's thread in the transcripts
  (`lib/approval-wait.mjs`, `threadTimes`: the newest request of each session's own file
  and of each `agent-<id>.jsonl` by the id's hash). A request after the ask (no ask: after
  the wait opened) ends the ask or the wait; none marks it held, and a held wait lives
  while a pass in the last 3 min saw it, up to 12 h; its asks and order time live with it.
  An unread thread lapses at 30 min as before.
- **Waits are named** (`describeWait`, the view's `tool` and `run`): the oldest ask's tool
  as a fixed label and its subagent's roster name; with the old hooks, the tool of the
  chat's newest open card relayed in the 2 min before the wait opened (`hintFor`).
- **The reminder** (`createApprovalReminders`, `lib/chat-push.mjs` `approvalReminder`):
  Web Push to every paired device at 10 min, then each 30, six at most, never two within
  10 min, quiet hours 22-07 held to 07:00, a miss retried in 5 min; fixed-shape body with a
  roster name and minutes, never a tool; Topic `jos-approval`; `sw.js` tag + `renotify`.
  Every landed approval push is now one log line.
- **The idle wake-up** (`lib/proactive.mjs`): `approval-wait`, a held state, while a card
  on the lead's own thread waits (a wait with no ask counts as his own); a subagent's card
  goes in the wake-up's words in place of "no agent run is live" (`waitWho`, `waitRun`,
  `waitTool`, `waitMin`, checked in `checkIdle`).
- **The answer watch's file**, `server/data/approval-waits.json` (0600, each minute), and
  the lead's repo branch: `read_approvals` (fresh within 3 min, version 1, the lead's own
  cards only, tool only as a label) makes "waiting on an approval card (Bash), open since
  13:31 EST (30 minutes)" the alert's cause, ahead of the errors and the busy guess, with
  where to answer. Its timing (the 30-minute busy hold) is unchanged: the reminder push
  covers the first 30 minutes.
- **Home screen:** Needs you's card "Jarvis is waiting on an approval card (Bash)", answer
  on the Chat tab while its card is open, else Discord or the terminal; the Agents card's
  Now tab, with no run live, "No agent is working: Jarvis is waiting on an approval card
  (Bash), for 42 min. Needs you has it."

**Choices to defend (mine).**
- The lead's own card holds the wake-up rather than sending one that says the card: a
  session blocked on a prompt reads no event, and the queued one would arrive stale. The
  log line names the card; the reminder push is what reaches Jeff.
- A wait with no ask known is treated as the lead's own thread (with the old hooks one that
  lasts is the lead's own prompt or one nothing else in his session is past).
- The push never names the tool (chat-push's rule since Jarvis OS: no push names a tool);
  the page, the log, the idle event and the answer watch do, as fixed labels.
- Reminders only for the lead's session (the brief's "Jarvis or one of its subagents");
  other sessions keep the five-minute needs-you alert.
- Six reminders, 10 + 30 n minutes: about three hours, after which the answer watch's own
  hourly reminders carry on.
- In memory only, like the waits: a restart forgets the schedule along with the wait.
  (Since §55 the waits come back after a restart, and the schedule is rebuilt from the
  card's age.)
- Liveness from the transcripts, not from the chat's card: the card ends at 10 min (before
  0.4.11) and never sees a terminal-only prompt; the transcript is what the thread did.

**Checked (2026-11-26, with §54b):** server 1,988 of 1,988 (40 new), local and
`TZ=Asia/Tokyo`, and under umask 077; web 416 of 416 (6 new), both zones; a web build to a
scratch folder, and headless Chrome on a scratch server (port 8391) through Acknowledge +
Save; the lead's repo: `tests.test_answer_watch` 77 (5 new) and the
watch, routine and release-pin suites pass, and the full suite's failing list matches a
worktree of its base. Mutants: 54 over the JS (needs-you, approval-wait, proactive,
proactive-text, chat-push, sw.js, waiting.js, live.js), all caught, with a no-op baseline
passing, and 14 over §54b, all caught; 13 over `answer_watch.py`, 12 caught and one equivalent (the explicit size check
behind a read already bounded to one byte past the cap). The 11-26 sequence is replayed
in `test/needs-you-held.test.mjs` (the wait open, named, from 18:31 to 20:02).
**Not verified:** a real reminder on the iPhone and iPad (sound, tag replacement,
`renotify` under iOS's declarative push, which does not run `sw.js`); the live transcript
timing (that a blocked lead writes no request until the prompt is answered: true in the
11-26 transcript, not tested on other prompts); the scratch server's page (no headless
check of the Now tab or Needs you; the logic is unit-tested only).

**Go-live (Jeff, after C&P):** a Control Room restart (server) and a web build (`sw.js`,
Needs you, the Now tab), with no agent runs going; the lead's repo branch through its own
C&P and release pin. Independently, the hook script from §28, which makes the waits match
by thread and tool (without it a background run's card is lost to the lead's next tool
call): `cd ~/Projects && /usr/bin/python3 -I claude-control-room/deploy/add-needs-you-matching.py`,
read the diff, then the same with `--apply`.

**Follow-ups (board, asked in the report):** the page closes a subagent's card at the
lead's next turn ("answered elsewhere", `lib/answered-elsewhere.mjs`) though the subagent
still waits (board 28644093, fixed in §55); a restart of this service forgets open waits (a
card opened before it is unknown until its next hook event; board cf9b6496, fixed in §55);
the five-minute needs-you alert still goes only to ntfy and #pepper.

### 54b. Scope add (Jarvis, 2026-11-26): the Attention strip doesn't clear (boards 80bd2708, 3d59b66b)

Jeff's 15:41 EST screenshot, with Jarvis back since 15:02: "Jarvis is answering again"
(3:04 PM), "Jarvis is still not answering" (3:02 PM), "Jarvis is not answering" (2:01 PM,
its form open), "tuesday cron Failed · 1", and the "Jarvis is down" card. "Acknowledge
doesn't actually do anything."

**What I found.** The live server never took an ack after 2026-11-20: `data/acks.json` is
dated 11-20 12:38 local, the live dashboard (GET) answers `acks: []`, and the service log
has no `ack:` line since the three on 11-20. Before this branch only a saved ack was
logged, so whether Jeff's Saves reached the server, and what it answered, is not in any
log. On a scratch server with the same code and build, headless Chrome (390, 820 and 1180
wide, taps and clicks, polls while the form was open) saved every time, the row left the
strip and stayed gone after a reload, so the failure is on the device's path (WebKit, or
the trip through Tailscale Serve), **not found**. Ruled out from the code: the
cross-origin rule (the chat's own posts from the same pages pass the same `guardWrite`),
the host check, the key and note rules (curly quotes pass), the ack rate limit (it logs),
a hung ack store (the dashboard's read is not queued behind it).

**Built.** (1) A refused or failed `POST /api/acks` is one log line, `ack: refused (<status>:
<the server's words>)`, never the note or key, each reason at most once a minute; the
page's Save fails in words after 15 s with no answer ("no answer from the server in 15 s"),
or names a request that never left ("did not reach the server (…)"), instead of sitting on
"Saving…"; a saved alert leaves the strip at once (`hideSaved`, by key and `since`). (2)
A `jarvis-down` local alert resolves on its own (`resolveDown`): when the lead writes a
chat message (not a routine's) after it was last raised, or when a `kind: "jarvis-back"`
alert comes; the "Jarvis is down" card follows, since it is drawn from those alerts. The
lead's repo branch sends the answer watch's "Jarvis is answering again" as `jarvis-back`.
An `info` local alert (an all-clear) is shown 1 hour, not 24. (3) The tuesday cron row is
untouched; a test acks a failed cron over the Serve-shaped headers and it leaves the strip.

**Go-live order:** the Control Room restart (and the web build) **before** the lead's repo
release: a server from before this refuses `jarvis-back` with 400, so the answer watch's
back push would be lost (its Discord post still goes). After the restart, the next Save
from the iPad either works or leaves an `ack: refused (…)` line that says why: read it
before changing anything else.

**Not verified:** any of it on the iPad or iPhone (no WebKit here); the root cause.
**Follow-ups:** the lead's other watches (`jarvis/watch.py`, `jarvis/login_watch.py`) still
send their all-clears as `other`, so only a lead chat message clears their down alerts;
3d59b66b (the mod pane's "acked" suffix) is the Claude Code mod, a different surface, not
touched here.

## 55. Approval waits survive a restart, and a subagent's card stays open through the lead's turn (boards cf9b6496 and 28644093, P2; merged as main 086b107, 2026-11-27; live at the next Control Room restart)

Server only (no web change). README "Permission waits survive a restart of this server" (in "A
session waiting on you") and "A card answered somewhere else" are the reference.

**cf9b6496: a restart forgot open approval waits.** The brief asked to rebuild them from the
chat's open cards and, where safe, the transcripts. Neither can on its own: the chat's cards
are in memory too (the message log keeps the card's message but never says which were
answered in the terminal or Discord, and no card names its thread), and the channel does
not send a card again after a restart (0.4.11's `resendPendingPerms` sends only requests it
never sent; README's "the channel asks again" was wrong and is corrected). The transcripts
can't tell a thread stopped at a prompt from one running a long tool (both end in a tool use
with no result: checked on the 11-26 lead transcript, whose blocked Bash at 18:31:22.040 has
nothing after it but queue lines, and the same shape is what any running foreground tool
leaves). A rebuild from card + transcript would put back, as waiting, every prompt answered
in the terminal whose tool still runs, and after a reboot every card of a dead session. So:
- **Built:** the needs-you store writes its permission waits and their sessions' asks to
  `server/data/needs-you.json` (0600, temp + rename; `snapshotOf`), on each change
  (`onChange`, only when the written part changes) and each sessions pass. server.mjs reads
  the last process's file at start before anything can write it (writes wait until the
  restore), and the first sessions pass puts back (`restore`, `readSnapshot`) the waits of a
  file written at most 3 minutes before this start, each marked held, for a session with no
  wait of its own yet, with its asks; the same pass's `confirmWaits` then judges each by its
  transcript. The reminder's schedule (`firstSchedule`): a card first seen past its first
  time counts every passed time but the latest as sent and sends the latest at once, so a
  restart sends one and the six stay six; past 190 minutes, none.
- **Both hook cases:** with the live 2026-11-12 entries there are no asks, so a put-back wait
  is judged on the session's own thread from its start, and any tool use in the session
  still clears it (as any live wait). Once §28's `--apply` runs, the asks come back with the
  wait, so only that thread's own tool use (or a request in its transcript) ends it, and a
  subagent's wait is judged on the subagent's file.
- **Not covered:** a prompt opened while the server was down; a file more than 3 minutes old
  (a reboot, a crash loop); idle and question waits; the page's own card (it stays gone
  until the next prompt; Jeff answers in the terminal or Discord, and Needs you and the
  reminder say so).

**28644093: "answered elsewhere" closed a subagent's waiting card at the lead's next turn.**
- **Built:** the transcript parser keeps each thread's open tool uses (`openTools`: the
  newest response's tool uses with no result; a new response or an interruption mark clears
  them), `threadTimes` carries them per thread, and `cardThread` names a card's thread: the
  one (the lead's own, or a subagent's file) with an open tool use of the card's tool written
  from 2 minutes before the relay to 5 s after, nearest first, his own on a tie. (§56
  replaced it with `cardThreads`, every such thread: the nearest could be the wrong one.)
  `answered-elsewhere` now has `note` (hooks) and `pass` (each sessions pass): SessionEnd
  closes all as before; UserPromptSubmit and Stop close the lead's own thread's cards and
  the ones a pass found no thread for, keep a subagent's (logged), and hold the close of a
  card no pass has judged yet (relayed after the last read began) to the next pass. Each
  pass also closes a card whose own thread is past it (`threadPast`: no open tool use of that
  name, a request after it, or the subagent stopped). With no pass for 3 minutes, his turn
  closes every card as before. Chat store: `closablePermissions()` (copies) and an `ids`
  filter on `closePermissionsElsewhere`.
- **Both hook cases:** this reads only the hooks' event and session, so the 2026-11-12
  entries and §28's behave the same.
- **Checked against the real 11-26 transcripts (names and times only):** Vision's file has
  its Bash tool use at 17:30:15.732 and nothing after it through 17:55, so the card relayed
  at 17:30:15 matches it and the lead's 17:38:41 UserPromptSubmit now keeps it.

**Choices to defend (mine).**
- A snapshot file, not a rebuild from cards: the reasons above. One more data file, 0600,
  holding session ids (UUIDs), thread hashes and tool names, never input.
- 3 minutes of freshness: the file is written each minute while the server runs, so a
  kickstart or a crash restart is well inside it; a longer gap may have lost hook events.
- Put-back waits are marked held until the same pass judges them: one whose transcript is
  not read lives the 3-minute held window and then lapses as any unread wait.
- Card attribution only by transcripts, not by the needs-you asks (which name the thread
  with §28's hooks): one mechanism for both hook cases; the cost is up to a minute's delay
  for a card relayed just before the lead's turn ends.
- Every pass closes a card whose thread is past it, the lead's own included: sooner than his
  turn's end, and right by construction (the next request goes only once every result is
  in). A parallel call of the same tool still open keeps the card.

**Checked (2026-11-26):** server 2,012 of 2,012 (24 new, in `test/needs-you-restart.test.mjs`
and `test/answered-elsewhere-thread.test.mjs`, plus updated parity and needs-you source
tests), local, `TZ=Asia/Tokyo` and under umask 077; web 416 of 416 in both zones (no web
change). 88 mutants over the parser, approval-wait, answered-elsewhere, chat store,
needs-you and server.mjs wiring: 85 caught, the two no-op baselines pass, and one is
equivalent (`Object.hasOwn` vs a plain read on a JSON-parsed object). The parser run on the
11-26 lead transcript cut at 18:31:30Z gives `[Bash at 18:31:22.040]`, and on Vision's cut
at 17:38:45Z `[Bash at 17:30:15.732]`.
**Not verified:** a real restart with a card open (no restart in this run); the live hooks'
timing against a put-back wait; the page side (no web change, so nothing to check there).

**Go-live (Jeff, after C&P):** one Control Room restart, with no agent runs going and no card
open (the first start finds no `needs-you.json`, so nothing comes back that once). From then
on a restart puts waits back. Nothing changes when §28's `--apply` runs, except as said above.

**Follow-up (board, asked in the report):** the page's own card does not come back after a
restart: the channel still holds the request (12 h) and would take a verdict, but the store
has no card to answer. Rebuilding it needs the channel's process identity kept across the
restart (the L7 rule ends every card at a new channel process's hello), so it is its own item.

## 56. A card answered somewhere else closes within seconds, never early (board 48308589, P2; merged as main 6e03a63 (seen 2026-11-27, live state not checked), branch `jos/instant-close`; Ultron's NO-GO fixed the same day: H1, M1 board 7d284b3a, L2 and L3 board 8d73e1dd)

Worktree `~/Projects/.worktrees/ccr-instant-close`, no upstream, not committed. Server only
(no web change; the page already turns an `elsewhere` card into "Answered elsewhere" from the
stream). README "A card answered somewhere else" is the reference.

**Route: the lead's transcripts, not a hook.** The transcript holds what's needed: a call's
result (allowed and run, or denied), a new response in its thread, or an interruption mark.
A PostToolUse hook would add a settings change and tool input to read, and would still
fire only when the tool finished, the same moment the result line is written. So no
`~/.claude/settings.json` change.

**Built.**
- `server/lib/card-watch.mjs`, started by server.mjs once the chat is on: every 2 s while a
  card is open (nothing while none is), it reads only the bytes the lead's transcripts
  gained. Each file is read on from where the last sessions pass's read of it ended (the
  parser's new `endOffset`, with the calls open there: `openTools` now carry their ids,
  plus `openResponse` and `openCut`), or from its start for a file the pass hasn't read
  that is under 8 MiB (a new subagent). A line still being written is kept and read whole
  next time. Only assistant lines, tool results and interruption marks are parsed
  (`mayMatter`). `createThreadUses` follows calls exactly as the parser does (a
  differential test over 400 random transcripts, from the start and from a cut), but keeps
  the answered ones for the cards' windows.
- A card is judged once the files were read from 2 s past the end of its window (relay
  + 5 s), and closes (`answeredElsewhere.closeAnswered`, logged `(its thread's transcript
  shows the call answered)`) when no call of its tool is open in any of the lead's threads
  (written up to 5 s after the relay, however old) and at least one call of it written in
  its window (2 min before the relay to 5 s after) was answered after the relay. None
  seen: no word. (Rules as fixed for Ultron's H1, below.)
- **Never early.** Held, and left to the sessions pass and the hooks: cards relayed before
  the channel's current hello (store's new `permissionSessionAt`); sessions of the lead's
  not written since that hello are not read (an older process's); a top-level transcript in
  his project folder that the pass hasn't read, written since the hello, holds every card
  (a new process of his, pass not caught up); so does any file of his that
  can't be read on as it should (no seed and over 8 MiB, a line over 64 MiB until a pass is
  past it, not a regular file, more than 32 MiB new in one tick over all files, over 500
  subagent files, a folder that can't be listed, a parse that cut its open calls); a file
  read before and gone, replaced or cut short since holds every card until no card is open.
  Since the H1 fix each of these holds every card, not only those near its writes: such a
  file could hold an open call of any age. Sessions of the lead's not written since the
  hello are still not read: the calls their process left open when it ended stay open for
  good.
- **The same rule for the minute pass (a fix to 086b107).** `cardThread` (the nearest open
  call wins) could close a subagent's card early: the lead's own auto-allowed Bash, written
  nearer the card, finishes while the subagent's Bash still waits at its prompt.
  `cardThreads` now answers every thread with an open call of the tool in the window; the
  pass closes a card only when all are past it, and the lead's turn keeps it when any is a
  subagent's.

**Ultron's NO-GO (2026-11-26) and the fixes, same day.**
- **H1 [high]: a late-relayed card closed early.** A prompt opens when the call before it
  in the same response has run, not when its own call is written, so a card can come
  minutes after its call (10 responses in 10 days had Bash results over 120 s apart, the
  widest 449 s). The watch counted only calls written from 2 min before the relay and
  skipped files not written since then, so another thread's finished Bash in the window
  closed the card about 7 s after it opened while its call still waited (Ultron's repro:
  two Bash at T0, the first answered at T0+300, card at T0+301, the lead's own Bash at
  T0+250 finished: `closed: 1`). Fixed: (a) any call of the card's tool still open in any
  watched thread holds it, however old (written up to relay + 5 s); the 2-min lower bound
  stays only for counting answered calls; (b) every file of a current session is visited
  each tick, a quiet one with one lstat (seeded from the pass, or read from its start when
  small and unseeded), never skipped on its time; (c) an answered call counts only if the
  line that answered it (result, next response, interruption mark) is timestamped after
  the relay. And since an unreadable or lost file could now hold an open call of any age,
  every hold holds every card (before, only cards near that file's last write).
- **M1 [medium] (board 7d284b3a): the same gap in the minute pass (086b107).** `cardThreads`
  skipped open calls older than 2 min, so a late-relayed card had no thread and closed at
  the lead's next UserPromptSubmit or Stop. Fixed: in a lead session written since the
  channel's hello (`pass({ written })`, from `leadFiles`' new `writtenAt`, the newest mtime
  of any of the session's files, compared with `permissionSessionAt`), a thread whose
  newest response has an open call of the tool of any age is a candidate. Not in older
  sessions: a process that ended leaves its open calls open for good, and one would hold
  every later card of that tool. The watch uses the same `writtenAt` to call a session
  current, so a session whose own file is quiet but whose subagent wrote is read.
- **L2 [low] (board 8d73e1dd):** an `agent-*.jsonl` (or his own transcript) that is a symlink
  or a special file, from the start or later, holds every card while it is there (logged
  once: `card-watch: a transcript of the lead's is not a regular file (a symlink or a
  special file); open cards wait for the sessions pass`). A name listed and gone before
  its lstat, never read, is no file and holds nothing.
- **L3 [low] (board 8d73e1dd):** TICK_READ_MAX (32 MiB) is now a budget per tick over every
  file; a file with new bytes past it is behind and holds the cards until the next tick.
- **What a late card costs now:** its own call is older than its window, so unless another
  call of its tool in the window is answered after it, the watch has no word and the
  minute pass closes it once its thread is past it (up to about a minute). Ultron asked to
  keep the lower bound for answered calls; counting an old call answered after the relay
  too would close it in seconds, and is the option to take if he agrees it is as safe.
- **`/clear` and `~/.claude/sessions/<pid>.json` (Ultron's note): checked, not built.** The
  file exists on 2.1.330 with `pid`, `sessionId`, `startedAt`, `name` ("Jarvis",
  `nameSource: user`), `status` and `updatedAt`. No session in the ~/Projects transcripts
  was started by `/clear`, so whether `/clear` drops the `agent-name` line, and whether the
  pid file's `sessionId` follows a `/clear`, are unverified. Following it needs the lead's
  pid and a read each tick; not small and clearly safe without that check. The risk while
  unbuilt: a `/clear`'d lead session not named the lead's is not watched once the pass has
  read it, so its card could close on another lead thread's call answered after the relay;
  with (a) and (c), that needs another thread's same-tool call answered in the window
  while no lead thread has one open.

**Choices to defend (mine).**
- Every candidate call must be answered, not the nearest one: never early beats fast.
  Narrowing by the card's input preview is possible but would read tool input; not built
  (follow-up idea).
- **The cost of Ultron's any-age rule, measured (the decision to weigh at his re-read).**
  One same-tool call left open anywhere in a current lead session (a subagent's prompt
  nobody answers for hours, a long foreground Bash) now holds every other card of that
  tool in the session: in the watch, and in the minute pass, where it also makes the
  lead's own card "a subagent's" and keeps it at his Stop. Replay of 2026-11-26
  14:30-20:00Z (below): of 192 Bash cards answered a second or more after their relay, the
  old rule closed 191 (half within 1.05 s of being judgeable, nine in ten within 1.9 s);
  the new one closes 167 (1.08 s, 4.6 s) and leaves 24 open to the end of the window, each
  because an older Bash call stayed open that long (the pass would hold them too); 5 more
  waited 0 to 7 minutes on an older open call. Never early either way. A narrowing that keeps H1 fixed: an open call holds a
  card only if its prompt could have opened in the card's window, its prompt time taken as
  the latest of its own line and the answers of the calls before it in its response (any
  of those still open: unknown, so it holds; for a seeded call, the seed file's mtime
  stands in for the answers before it). It rests on the base design's own assumption (a
  prompt opens within 2 minutes of what let it open) and on results being written as each
  call finishes, which, if wrong, only makes it hold. Not built: it changes Ultron's rule,
  so it is his to weigh (board idea requested).
- Seeded from the pass's own read, not a tail window: exact open calls, no guessing where
  a response began. A call answered before the seed is unknown to the watch, so such a
  card is the minute pass's to close.
- 2 s poll and 2 s settle: a close lands 7 to 9 s after the relay at the earliest, and
  about 1 to 3 s after the answer once past that.
- The lost-file hold lasts the whole episode and, since H1, holds every card: a transcript
  doesn't vanish or shrink in normal use, so when one does, the watch says nothing.
- Answered calls still count only from 2 minutes before the relay (Ultron's (a)), so a
  card relayed long after its own call closes at the minute pass, not within seconds,
  unless another call of its tool in its window was answered after it.
- A non-regular file holds while it is there; a name listed and gone before its lstat
  (never read) holds nothing, since nothing it said was ever known or can be now.

**Checked (2026-11-26, after the NO-GO fixes).** Server 2,063 of 2,063, local,
`TZ=Asia/Tokyo` and under umask 077 (46 tests in `test/card-watch.test.mjs`, 17 in
`test/answered-elsewhere-thread.test.mjs`; new for the fixes: Ultron's repro, cards 3 and
5 minutes late (seeded and read from the start, with another thread's Bash answered in the
window, through the minute pass and the lead's prompt and Stop), a quiet thread holding,
an answer before the relay not counting, a later call after the window not holding, a
session current by its subagent's write, an older process's open calls not read, a FIFO
and a symlink holding, his own file gone or made a symlink, the project folder unlistable,
the byte budget per tick and spent exactly, `cardThreads` any-age in current sessions
only, and the pass keeping a 5-minute-late card at the lead's Stop); web 416 of 416 (no web
change). Ultron's repro and the other H1 tests fail on the pre-fix watch. 133 mutants over
card-watch, answered-elsewhere, cardThreads, the parser, the store and server.mjs wiring:
129 caught and one timed out (the one that keeps the timer alive, which counts as caught);
the three no-op baselines pass. The first run left 3 survivors (an unlistable project
folder, a gone main transcript, a budget spent exactly), each now with a test.
**Replay, cards placed when their prompt really opened** (after the calls before it in
its response were answered): 2026-11-17 13:30-16:40Z, a session with 14 prompts that
opened 169 to 342 s after their call: none closed before its answer, under the old watch
or the new one (no other thread's Bash finished in those windows, the H1 trigger, so the
synthetic repro is the test of it); the 14 late cards are left to the pass. 2026-11-26
14:30-20:00Z (84 files, 33,615 lines): none early under either; the cost figures are in
the choice above; the new watch read 1.00 times the bytes written (1.27 before: a quiet
file is no longer read again from its start). The first replay below, with a card 1 s
after every call, holds for the old rule; with (c), a card for a call answered within a
second of it (no card in life) gets no word, which is right.
**Before the fixes:** The brief's cases each have a test: same tool on two
threads, a subagent waiting while the lead moves on (new turns, his Stop, his own
interruption), a denied call, an interrupted call (its own thread's mark only), a
transcript appended mid-read (after the pass and after the watch), plus a fast answer, a
lead restart, an unread new session, a parallel call in one thread, and cost (no file
touched with no card; with one, only the new bytes). **Replay on real lines:** five hours
of the 2026-11-26 lead session (main file and 83 subagent files, 33,615 lines) fed in time
order into a scratch copy, with a card 1 s after each of its 768 calls: none closed before
its own call's answer; half within 1.1 s of being judgeable, nine in ten within 2.7 s;
Vision's 17:30:15 Bash card stays open (its call never got an answer in that window); the
watch read 1.27 times the bytes the session wrote.
**Not verified:** the live server (no restart in this run); a real prompt answered in the
terminal with a card open on a device; Claude Code writing the tool use's line more than
2 s after its card is relayed (the settle assumes it doesn't); whether a call's result is
written before the next call's prompt opens (the rules don't depend on it; the proposed
narrowing would, safely); what `/clear` does to the session's name line.

**Go-live (Jeff, after C&P):** one Control Room restart (which also brings 086b107 live),
with no agent runs going and no card open. No web build, no config, no settings change.
Check after: the start log has no `card-watch:` failure line; answer a card's prompt in the
terminal and the page's card turns "Answered elsewhere" within about 10 s.

## 57. The run sheet's login steps match the tested renewal (board a19dadb5, P2; drafted 2026-11-27, not published)

**The steps are not in this repo.** "Bring Jarvis Back" is a private claude.ai page; this
repo holds only its address (`RUNBOOK_URL` in `web/src/lib/orbit/runbook.js`, §19) and
the links to it, so no page code or test here carries its steps. A fix to its words is a
republish of that page to the same address, not a build or a restart.

- **Premise checked.** Board a19dadb5 (11-20) said step 4 told Jeff to run plain
  `claude auth login`. The page was rewritten 11-21: step 4 is now "If the Control Room
  won't load, paste the one line", and the login is step 6, which names no commands and
  points to `jarvis-is-down.md`, a file the iPhone can't open.
- **Source of truth:** `RENEW` and `FIX` in the jarvis repo's `jarvis/login_watch.py`
  (identical in the release worktree on 11-27). (1) Over SSH, run `security
  unlock-keychain ~/Library/Keychains/login.keychain-db`. (2) Run `tmux -L jarvis
  new-window -t jarvis: && tmux -L jarvis attach -t jarvis`. (3) Run `claude auth login`,
  then `claude auth status`. (4) Detach with Ctrl-b d. (5) Outside the session, paste the
  one line, `jarvis-recover` (board 37993b41), not a bare `jarvis-start --restart`, which
  exits 36 over SSH. A renewal before expiry stops after step 4.
- **Draft:** step 6 and a NOT OK bullet now point to a new "If the Claude login lapsed"
  card that has those five steps with copy boxes. The draft's commands were checked
  word for word against `login_watch.py`, and it was rendered at 390 px in light and dark
  with no overflow. It waits on an OK to republish the page.
- **Other wording that still differs (jarvis repo, not changed here):** `watch.py`
  `login_words` says "at the mini's Terminal (`claude auth login`)" and then a bare
  `jarvis-start`. `jarvis-recover`'s lapse verdict says "claude auth login (in a terminal
  outside the jarvis session)". `jarvis-is-down.md`'s "The Claude login lapsed" has no
  Keychain unlock step. `login_watch.py`'s comment still says the page's "step 4".

## 58. A waiting approval card comes back after a Control Room restart (board ee0bd552, P2; merged as main edbee5a, 2026-11-27; Ultron GO with M1 as its condition, M1 + L1-L3 folded in the same day; his L4-L7 are §59)

Branch `jos/card-restart` (worktree `~/Projects/.worktrees/ccr-card-restart`). Server only
(no web change: the page draws a card from the stream's `permission` event). README "A
card waiting across a restart of this server" is the reference.

**Premises checked.**
- **The L7 rule does fire here, but it is not what lost the card.** After a restart the
  channel's calls carry the old server's token, which the new one never gave, so its
  re-hello is not the holder's and `newPermissionSession` runs (the 2026-11-27 22:39:30.88Z
  start: the channel's hello at 22:39:31.4). At that moment the new store has no cards to
  end: they were memory only. So the fix keeps the channel's identity with the cards and
  lets a hello from that same process continue its session; a new process still ends every
  card, as L7 says.
- **The live channel is 0.4.10, not 0.4.11.** The release worktree (detached at 7923d85,
  the running `node …/jarvis-release/…/server.mjs`, pid started 2026-11-26 15:03 local) does
  not contain 6b9643f (channel 0.4.11, merged on build/v1), and every start log line says
  "the page can answer a permission request for 10 min (the channel does not say how long
  it holds one)". So today the channel forgets a request after 11 minutes and the page's
  window is 10: a card comes back only after a restart inside those 10 minutes. The 12 h
  case in the brief starts with the 0.4.11 release.
- **The reminder's words were wrong without any restart:** with the 10-minute window the
  first reminder (at 10 minutes) always came after the card had ended.

**Built.**
- `lib/chat-store.mjs`: `data/chat/permissions.json` (0600, temp + rename), the channel's
  pid and start time (from its hello), when its session began here, the ids it relayed, and
  each open card as relayed (never the exact command; never a card whose description or
  preview looks like a credential). Written on each change once a hello has come, never
  before, and not while there is no card to keep. Read at load: a regular file under 16
  MiB, version 1, each card in shape, inside its window, its message in the chat log (the
  lead's, sealed: below) and no verdict replying to that message; temp files are swept and
  a file that brings back no card is removed. `channelHello({ pid, startedAt })`: always a new
  session (L7); at the first hello of a start, if the file was the same process's, its
  session start and ids carry on and each card still in its window is held back
  (`restoring`: not drawn, not answerable, not closable). `restoringPermissions`,
  `settleRestored(decisions, { assess })` (drawn again inside the smaller of its own and the
  channel's current window, the gate's reasons worked out again, the same message id; or
  let go). A held card goes after 3 minutes unjudged (`RESTORE_JUDGE_MS`), with a silent
  channel, a bye, a new process, its window's end or the lead's SessionEnd.
- `lib/chat-socket.mjs`: a hello without this server's token calls `channelHello` with the
  hello's pid and start (the pid checked by the verifier, live since `chat.channelServer` is
  set), and logs `chat: N permission card(s) from before the restart held for the sessions
  pass (…)` or `… not put back (a different channel process said hello)`.
- `lib/answered-elsewhere.mjs` (`settleHeld`, at the start of each pass): a held card the
  pass began reading after is drawn again when some thread of the lead's has the card's call
  open (`cardThreads`, with the any-age rule in current sessions) and one of those threads
  is not past it; let go when none has it (nothing read of the thread counts as none) or
  all are past; left held only by a pass that began reading before the hello or names no
  lead session. Logged either way with the ids.
- `lib/approval-wait.mjs` + server.mjs: the reminder says "Answer it in Jarvis OS chat,
  Discord or the terminal." only while the chat has an open card of the named wait's tool
  (any open card for a wait with no tool), else "Answer it in Discord or the terminal." A
  check that throws, or none given, counts as no card. `isReminderPush` takes both;
  `sw.js` keys on " on an approval card.", so no web change.

**Ultron's GO (2026-11-27) and its condition, folded in the same day.**
- **M1 [medium]: a card that comes back took its tool, description and preview from the
  file,** which any of the owner's processes can write (an agent could rewrite a held card's
  preview, kill the server, and launchd's KeepAlive brings it back with the forged card).
  Fixed with a seal in the chat log: each permission message now carries `meta.relayed`,
  `shownHash(tool, description, inputPreview)` as relayed (the same kind of hash a verdict
  already carries as `shown`; never the preview itself), and a card comes back only if its
  message is the lead's and its seal matches the file's tool, description and preview. That
  is Ultron's (b) and more: the hash covers the tool and the real description, so a separate
  equality check was redundant (a mutant that drops it survives, so it is not there), and a
  card given the secret stand-in never matches. A card opened before this change has no
  seal and never comes back. **The limit:** the chat log is in `server/data/` too, so this
  holds against a rewrite of the file alone; a process that rewrites both the file and the
  card's line in the month's log can still forge a card. Closing that needs a place agents
  can't write (question for Jeff and Ultron in the report).
- **The preview against the lead's transcript: not done, not cheap and not safe.** Claude
  Code's `input_preview` is not the call's input: 2.1.330's builder (read from the binary)
  folds every run of whitespace to one space, swaps quote-like and some invisible
  characters for "·" or a space, redacts secret-shaped text, elides the middle of a long
  field ("⋯ N code points elided ⋯") and lists fields past a size budget by name only, in a
  `{ key: value, … }` form. Checking a preview against the transcript means rebuilding that
  per CLI version; an equality check would drop nearly every multi-line command, and a
  looser one (prefix, folded text) lets a forged preview hide the tail of the real call.
  Reading the call's input also needs the open call's id and file, which the parser does not
  keep (the card watch's differential test pins its shape). A sound route, if the seal is
  not enough: draw a card that comes back from the transcript's own input (one candidate
  call only), not from any stored preview (board idea requested).
- **L1:** the card's "why it is asking" line is written to the file and comes back as it
  was, checked for its fixed shape (`isWhyLine`, with `whyLine` now the one builder in
  `lib/approvals.mjs`), and is never worked out again from a block the new process saw.
- **L2:** README said a verdict matched "by its message, or by its id since it was
  relayed"; the code matches by message only. Corrected.
- **L3:** at load, temp files (`permissions.json.tmp-*`) are swept and a file that brings
  back no card is removed (a folder in its place is left, and holds none).
- L4-L7 go to the board (Jarvis).

**Choices to defend (mine).**
- **The preview goes to disk while its card is open.** A card without its preview can't be
  allowed (the page shows what it allows), and nothing else holds it after a restart: the
  channel never resends a sent request. README said "the preview stays in memory"; it now
  says it is also in `permissions.json` while its card is open. Same protection as the
  transcripts, which hold the same input (0600 file, 0700 folder, gitignored `data/`), the
  secret-shape rule as for the description, and it leaves the file when the card closes.
- **Identity is the hello's pid and start time, not a ps check of its start.** The verifier
  already proves the pid is the released channel under the lead's launch; a new process has
  a new pid or a new `START_MS` (milliseconds). A process that forged both would have to be
  a verified channel, and a verdict sent to a channel that is not the one Claude Code is
  waiting on reaches no prompt.
- **A put-back card is shown only on the transcript's word.** Without it, a card answered in
  the terminal while the server was down would come back open until the lead's next turn
  (a card with no thread found waits for his turn, §55). Fail closed: nothing read, nothing
  shown.
- **Answered on the page is judged by the chat log, not the file** (a verdict replying to the
  card's message), since the write after a tap may not land before a stop.
- **No push of its own for a card that comes back** (corrected 2026-11-28, §59: being drawn
  again is the store's `permission` event, which `chat-push.mjs` takes as a new card, so the
  usual approval push goes, 15 s apart per device). Its reminder schedule comes back with
  its needs-you wait (§55, `firstSchedule`).
- **The reminder's check is by tool label, not by card,** because a wait can't be tied to a
  card for sure (§55); with two waits of one tool and one card, the words may name the chat
  for the wait whose card is gone. Better than before, when they always did.
- **Nothing written while no card is open:** a file with no card brings nothing back, and an
  un-awaited write in every hello made other test files' temp folders race their cleanup.

**Checked (2026-11-27, after Ultron's M1 and L1-L3).** Server 2,092 of 2,092 (29 new), local,
`TZ=Asia/Tokyo` and under umask 077; web 416 of 416 (no web change). New file
`test/card-restart.test.mjs` (29 tests; with M1: a file card whose tool, description,
preview (one space added), why line or message was changed is never shown, nor one given
the secret stand-in, nor one whose message has no seal or is the owner's; with L1: the why
line comes back as it was, not from a later block, and `isWhyLine`'s shapes; with L3: the
sweep and the removal): the file's shape and mode, no exact command, no
secret-shaped card; held after a restart with the session's start and ids, unseen and
unanswerable, then shown with its message, window and a verdict replying to its message;
another pid, another start, no start, a start that is not whole; only the first hello of a
start; a verdict to the card's own message (and not one to an earlier request with the
same id); the window at load, at the hello and at settle (the smaller window); let go
unjudged, on a silent channel, at its window's end, a bye, the lead's SessionEnd (not his
Stop with ids); nothing written before the first hello, even after a hook's close; seen
ids stay repeats; two restarts before a pass; the open cap; 14 malformed files, the size
cap, a folder, a FIFO; field caps; a write failure said once; the pass (his own card shown
and closed at his Stop, a subagent's kept through his turn, no call open, another tool, a
request after it, a stopped subagent, two threads with one past, a read before the hello,
no lead session, nothing read, a late prompt only in a current session); end to end over two real sockets (a second
server taking the channel's old token, then a new process); the reminder's words and
`hasCard` (true, false, throwing, truthy, missing, asked of the named wait). Mutants, last run after the M1 round: 92 over chat-store, approvals, chat-socket,
answered-elsewhere and approval-wait: 90 caught, one timed out (the not-a-regular-file check
removed, so the FIFO read hangs: caught), and one survivor, an empty-tool check the seal
made redundant, now removed; the two no-op baselines pass. In the M1 round, separate tool
and description equality checks and a fixed-phrase list in `isWhyLine` also survived (the
seal and the word pattern cover them) and were left out. The first runs left 13 survivors: redundant code, now removed (a held id
added to the seen ids twice, a verdict matched by id beside the match by message, a second
write queued at the hello, a "thread not read" branch cardThreads can't reach, refs seeded
that the pass's own loop sets), and missing tests, now added (a write before the hello
after a hook's close, a silent channel alone, a window's end alone, the write when a held
card goes, the reminder asking of the named wait, a looser reminder shape, two threads
with one past).
**Not verified:** a real restart with a card open (no restart in this run); that a live
channel 0.4.10 or 0.4.11 takes a verdict for a card put back (the channel code says it does:
`deliverVerdict` needs only the id in `pendingPerms` and a fresh `answeredAt`); the page
redrawing a card from a `permission` event after its stream reconnects (the same event a
new card uses); the reminder's new words on a device.

**Go-live (Jeff, after C&P):** one Control Room restart, with no agent runs going. The first
start after it finds no `permissions.json`, so nothing comes back that once; from the
restart after it on, a card the same channel process still holds comes back within about a
minute (the first sessions pass after the hello). The 12-hour case needs the channel 0.4.11
release in the jarvis repo (its release pin, not this branch). Check after a later restart
with a card open: the log has `held for the sessions pass` and then `shown again` or `not
shown again (…)`.

**Follow-ups (asked in the report):** the jarvis repo's answer watch still says "Answer the
card in Jarvis OS chat, Discord or his window" whatever the chat holds (`answer_watch.py`
`APPROVAL`); it could read a `card` flag if `approval-waits.json` carried one.

## 59. Ultron's lows on the card that comes back, and where --if-down belongs (boards 88c1d4ec and 63ff44b0, P3; merged as main ed7981c, 2026-11-28, live per Jarvis; Ultron GO with M1 as its condition, M1 + L1 + L2 folded in the same day; his L3 and L4 are §60)

Worktree `~/Projects/.worktrees/ccr-card-lows`, no upstream, not committed. Server and page
(one restart and one web build to go live). README "A card waiting across a restart of this
server", "The reminder" and "The line in every Jarvis-down alert" hold the design.

**Built.**
- **L4, the reminder's "Jarvis OS chat".** `hasCard` counted any open card of the wait's tool
  label: a Deny-only card, a card of another session, and any MCP tool for "an MCP tool".
  Now `approval-wait.mjs` `cardTakesWait` (wired by `hasCardFor` in server.mjs): the card
  offers Allow (approvals' `view().canAllow`, what the page draws), a sessions pass put it
  in the wait's session (`answered-elsewhere.mjs` `threadsOf`: null before a pass, [] when it
  found none), and it is for the wait's oldest open ask (the one the push names) by the
  tool's own name and thread (`needs-you.mjs` `permissionThread`, which keeps ids and tool
  names in the process; the view still carries neither). A wait with no ask (hooks that name
  no tool) needs the session and its hint's label. Anything unknown is no card.
- **L5, the hello's start.** The verifier now answers ps's `lstart` for the pid
  (`{ ok: true, startedAt }`, already in the one ps table it reads, so no extra call), and
  `chat-verify.mjs` `startMatches(said, ps)` accepts the hello's start from 1 s before to 2 s
  after it: lstart is whole seconds cut down and the channel's `START_MS` comes after the
  exec by node's start-up (0.1-0.3 s measured on the mini, 10 node starts, 11-27: offsets
  0.1-1.3 s from lstart). The socket passes `unproven` to `channelHello`; such a hello brings
  no card back and keeps none of its session for the next start. A hello no ps check ran on
  (no `chat.channelServer`) counts as unproven too. A false mismatch costs only the restore
  (the pre-§58 behaviour); the hello itself is never refused for it.
- **L6, the mark.** `publicPermission` serves `restored: true` for a card `settleRestored`
  put back; the page's card says "Came back after a Control Room restart: check the
  terminal." (`restoredLine`, only while open). Not in the shown hash, no change to Allow.
  A restored Bash card's Deny-only reason is `EXACT_LOST` ("the exact copy of this command
  from the hook was lost when the Control Room restarted (answer at the terminal or in
  Discord)") in place of `NO_EXACT`.
- **L7, the re-post.** A request posted again under a held id with the same tool,
  description, preview and cut is the held card (the old server stopped before answering,
  so the channel's `sent` was never set): `openPermission` answers `state: 'held'`, makes no
  entry, writes no message, and the socket logs it and sends no `permission-opened` event.
  The pass then shows or lets go the one card. Another body is a `repeat`, as before.
- **63ff44b0, --if-down: checked, not changed.** Every place this repo tells Jeff to start
  Jarvis by hand keeps the plain line: the Restart Jarvis button (`recoverProgram`, a test
  pins no flag), the Restart card's copy line and the Needs you cards (shown only while he
  is down, beside the button), the chat's offline push (its channel can be down while he
  hears Discord, which `--if-down` would leave alone), the start scripts' `jarvis-down` push
  tail (it includes the deaf and gateway alerts, which the jarvis repo restarts on purpose)
  and the lead-down alert. The first staging gave the lead-down alert `--if-down` with a note
  after the command; Ultron's M1 (below) put it back. **The lead-down alert's `--if-down`
  line comes with the run sheet item a79cfab5, after the jarvis release carries 10981bf**
  (the released jarvis-recover, 7923d85, ignores arguments): the command last, nothing
  after it.

**Ultron's GO (2026-11-28) and its condition, folded in the same day.**
- **M1:** the lead-down line ended "… jarvis-recover --if-down (if he is back by then, it
  leaves him alone)"; pasted to the end, zsh fails ("unknown file attribute: i", exit 1)
  and recover never runs, and the note promised what the released recover doesn't do. Back
  to the plain `RECOVER_LINE`, the command last; `RECOVER_LINE_IF_DOWN` and
  `RECOVER_IF_DOWN_COMMAND` dropped (unused). New test: every line the server sends with
  the command (the line, the offline push, the lead-down alert, a `jarvis-down` push short
  and cut) ends with it, once, nothing after, and none gives `--if-down` yet.
- **L1:** a same-body repost after the pass had shown the card again became a `repeat` and
  took `latest`, so the restored card could not be answered. Now a repost of an open
  restored card is that card (`state: 'restored'`, no entry, message or event; the socket
  logs `… its card is already shown again`). The "in this session" check is left out: an
  open card is always this session's (a new session ends every open card), and a mutant
  that drops it survived for that reason.
- **L2:** a wait with no ask and no hint counted any Allow card in its session. Of Ultron's
  two options (only a card on the session's own thread, or none), none: such a wait names
  no tool and no card was relayed in the two minutes before it (else it would have a hint),
  so no card there is known to be its. The words then say Discord or the terminal.
- L3 (the to-push-collector 400 ms flake) and L4 (logging the start offset): board 5ae1e2c6, §60.

**Found, not changed.** A card drawn again after a restart sends the usual approval push
(§58 said none; corrected there). It is one push for a card that can be answered again;
suppressing it is a choice for Jeff (report).

**Checked (2026-11-28, after M1, L1 and L2).** Server 2,111 of 2,111, local, `TZ=Asia/Tokyo`
and under umask 077; web 418 of 418. M1-L2 mutants: 9 over the new code, 8 caught, the one
survivor the redundant session check (removed). **First staging:** Server 2,107 of 2,107 (15 new in `test/card-lows.test.mjs`,
pins updated in card-restart, approval-wait, chat-verify and jarvis-recover tests), local
and under umask 077; `TZ=Asia/Tokyo` passed in 11 of 13 full runs, and two runs each had
one failure that I could not catch again to name (the touched test files passed 15 of 15
alone under Tokyo time, so it looks like a timing test elsewhere under load; not proven). Web 418 of 418 (2 new,
`test/orbit-chat-restored.test.js`), lint clean, built to a scratch `--outDir` (the live
`web/dist` untouched). Mutants: 46 over the new code, 42 caught first; the 4 survivors were
two baselines, a check `held && seenIds.has(key)` made redundant (a held id is always seen;
removed), and two tests missing (a ps start that is a string, a `canAllow` that is truthy
but not true; added, both caught on the rerun).
**Not verified:** a real restart with a card open, the start check against the live
channel's own hello (the margin is from 10 local node starts), the page's mark on a device,
and `--if-down` itself (the jarvis repo's, not released).

**Go-live (after C&P):** one Control Room restart with no agent runs going, and a web build.

**Run sheet (claude.ai page, not this repo; not changed):** its one line and the login
renewal's last step stay plain (the jarvis docs call both a restart on purpose). Once the
release has `--if-down`, "Read the last line" could add: "OK: Jarvis is already running and
hears Discord, nothing done: an alert's line with --if-down found him back; if he still
doesn't answer, paste the one line above."

## 60. Two timing tests made load-proof, and the start gap in the log (board 5ae1e2c6, P3; Ultron's L3 and L4 on `jos/card-lows`; merged as main c0a1346, 2026-11-28; the L4 log line live at the next restart)

Branch `jos/flake`. Server only. Tests only, except for one log line.

**L3, the kill test.** "a run that hangs is killed at its time limit, git and all" gave its
Python script 400 ms. `/usr/bin/python3` goes through the xcrun shim, and with
`xcrun_nocache=1` (what `programEnv` sets) it took 0.5-1.1 s to start while three suites ran
(0.03 s with no shim no-cache and no load). The script was killed before it started its child
and wrote `child.pid`, so the read failed with ENOENT: in 12 of 12 loaded suites, not now and
then. Now `atEachLimit` in `test/to-push-collector.test.mjs`: the script reports ready (its
child's pid, put in place whole by a rename), and a run killed before that is run again with a
longer limit (400, 2000, 8000 ms). Every run must still reject as timed out within its limit
plus 1.6 s. The child check runs on the first ready run, and nothing in `runGitRead` changed.
The sibling test ("the time limit holds even when something outside the group keeps the
output open") uses the same helper. Before, an early kill left it passing on nothing, and its
1.1 s margin could flake too. Its escaped grandchild now sleeps 30 s, so a run that waited for
the output to close would fail.

**The chat test: a second timing test, fixed the same way.** "a permission request from the
channel reaches the page as an event…" read the page's stream and the socket's inbound stream
for a fixed 300 ms. Its own requests (the open, the taps, the approver switch) have to land
inside that window. With no load the verdict came about 95 ms in. With three suites running,
it took 109-340 ms, and the 340 ms run failed. It passed in all 12 full loaded suites, so it
only shows up with heavier load. `stream()` in `test/chat.test.mjs` now takes `until` (a test
of the whole lines or events so far). When that holds, the stream ends after a 200 ms `grace`,
which keeps the "nothing more follows" checks, and `ms` becomes a 10 s deadline. Only this
test uses it. The file's other fixed windows (`ms: 80` to `300`) are unchanged. They are the
first place to look if a chat test flakes.

**L4, the start gap.** When a hello's start doesn't match ps's lstart, the "not put back" line
now also says by how much: `(the start time in the channel's hello is not its process's (ps);
the hello's start minus ps's: +3.250 s)`, or `; ps gave no start`. The gap is in seconds, to
the millisecond, from integers (`chat-socket.mjs` `signedSeconds`). Only the log line changed.
The store keeps its fixed words (`why`), and no decision moved. README "A card waiting across
a restart of this server" has the line.

**Checked (2026-11-28).**
- Before the fix, three suites at once, 3 rounds: 9 of 9 suites failed on the kill test alone
  (2,110 of 2,111). Three more loaded suites failed on it too.
- After the fix, three suites at once, 4 rounds: 12 of 12 suites passed 2,112 of 2,112. Under
  that load both time-limit tests fell back to the 2000 ms limit (2.5-3.0 s each). With no
  load they pass on the first, 400 ms limit.
- A fifth round, three suites plus `test/chat.test.mjs` alone 8 times beside them: 3 of 3
  suites and 8 of 8 chat runs passed. The slowest run of the permission test took 959 ms,
  past the old 300 ms window.
- Normal run 2,112 of 2,112, and `TZ=Asia/Tokyo` 2,112 of 2,112.
- Mutants over a scratch copy: 11 caught, 0 missed, with 3 baselines passing. For the kill
  tests, SIGTERM to the group, killing the script only, settling only when the output closes,
  and the limit ignored. For the chat test, no closed event on an answer, no verdict down the
  socket, and no verdict message. For L4, no gap in the line, the sign flipped, a gap with no
  ps check, and the sign of a small negative.

**Not verified:** the new log line against the live channel (it shows only on a real restart
whose hello start ps doesn't confirm).

**Go-live (after C&P):** only L4 runs in the service, so it needs one Control Room restart
with no agent runs going. It can wait for the next planned restart. Nothing needs a web build.

## 61. Kill forms the Control Room fence refuses (board 44bdfd6c, P3; merged as main c8eb803, 2026-11-28; built on `jos/kill-forms`; docs only)

Worktree `~/Projects/.worktrees/ccr-kill-forms`, not committed. Docs only.

**Why.** Vision's live Control Room fence rules (`vision/fence-crtree2`, finding 5 of his
transcript replay) refuse a subagent's `kill`, `pkill` and `killall` whenever the fence
can't tell they miss the service: `kill "$(cat x.pid)"` or any pid from a file or a value
set at run time, `pkill -f "node server.mjs"` (the service is `node server.mjs` too),
`lsof -ti :PORT` without `tcp:` and `-sTCP:LISTEN`, a second option after the signal
(`kill -9 -s …`), `pgrep -l` as a pid source, `kill $pids` built in a loop, and a `pkill`
pattern built at run time (inside a function, say). The replay found 22 such lines, all in
past agent runs' own commands.

**What was there.** Nothing in the repo used them: no package script, no shell script, no
test helper (the suites listen on port 0 or Unix sockets and close in process), and no
README or NEXT how-to. The old August plans' `node server.mjs & … kill %1` steps are a
record of done work and are left as they were (`%1` passes the fence anyway). The old
forms lived in the agent's own notes, which are rewritten outside the repo.

**What changed.** README "Try a change on a scratch server, and stop it by its own pid or
port", after "Run it directly": serve a change from a short script on another port (never a
second `server.mjs`, which wants 8322 and 8323 and starts the collectors), and stop it with
`PID=$!` kept on the starting line, `kill $(lsof -ti tcp:PORT -sTCP:LISTEN)`, `pkill -f
"<the script's full path>"` or a pid written as a number; never by a pattern the service
matches, a bare `lsof -ti :PORT` or a pid read from a file.

**Checked (2026-11-28).**
- The staged fence (`vision/fence-crtree2` at 1f57518, `agent-fence.py` run by path on a
  subagent hook payload, scratch state folder): 29 of 29 lines read as meant. Refused: the 10
  old forms above, a kill aimed at :8322, and `ln -s` of the main checkout's
  `server/node_modules`. Passed: each README form, `lsof -ti tcp:$p -sTCP:LISTEN | xargs
  kill` in a loop over literal ports, `kill $(jobs -p)`, `pkill -x yes`, `kill -0 N`, `ln -s`
  of the main checkout's `web/node_modules`, a scratch server handed the live `web/dist` to
  read, and `npm test` in a worktree.
- The README forms for real, on a scratch server on 8399 (handler on an empty cache, a temp
  board, the live `web/dist` read-only): `& PID=$!; …; kill $PID`, then by port, then by
  full path; each answered 200 for the page and `/api/health` and left nothing listening.
- `cd server && npm test` 2,112 of 2,112, `cd web && npm test` 418 of 418. Node listeners
  after: the service's 8322 and 8323 (same pid as before) and one other project's 8321,
  nothing on a test port. A scratch server of mine from 2026-11-26 (8391) was still up; it is
  stopped.

**Not verified:** the forms against the fence once installed (the check ran the staged copy,
not `~/.claude/hooks`).

## 62. A local alert's caller can clear it, so a relapse pushes again (board a29e2dbc, P2, Ultron's 11-19 M1 on §20; merged as main 1f9be7c, 2026-11-28; live at the next Control Room restart; Ultron's L1, L3 and L4 are §63)

Branch `jos/alert-clear`. Server only.

**Why.** A local alert's key is its kind and title, and its `since` (what an ack is keyed
on) lives until the alert has been quiet for 24 hours. So once Jeff acknowledged the
login-lapse push, a relapse later that day matched the old ack: Discord posted, no phone
rang. A stale card stayed too: an old "Jarvis start failed" kept its card after a good
start until the 24 hours ran out, the lead wrote in the chat or the answer watch's
`jarvis-back` came.

**What changed.**
- `POST /api/ingest/local-alert/clear` on the ingest socket (`lib/local-alerts.mjs`:
  `checkLocalAlertClear`, the store's `clear`; `routes.mjs`; `server.mjs` wires
  `onLocalAlertClear` on the socket's handler only). Body `{ kind, title }` or `{ key }`,
  nothing else; the entry goes, so the next post is a new instance and pushes. README "A
  local script's alert", "Its condition ended: the clear", has the contract and curl.
- **Local acks match `since` exactly** (`lib/acks.mjs`, `sinceToleranceFor`). The 5-minute
  tolerance is there for cron and service readings that wander; a local alert's `since` is
  the server's own clock. With the tolerance, an alert cleared and raised again within 5
  minutes of its first raise was still acked and silent. That was already true of the
  §20 `jarvis-back` resolve (a down, ack, back, down within 5 minutes never pushed); this
  fixes it there too. Renewal counting (`addAck`) uses the same rule.

**Choices to defend.**
- **Exact only.** One key per call, from an exact kind and title or the key itself; no
  wildcard, prefix, list or kind alone. `kind` is required with a title: left out, a clear
  would quietly miss (or hit an `other` alert with the same words). A key must be exactly
  `local:<kind>:<12 hex>`.
- **Who can reach it.** The socket is 0600 in the owner's 0700 folder, so every caller is
  a process running as the owner, which can already post, ack over loopback or stop the
  server. There is no caller identity to check beyond that, so "a clear can't hide another
  source's alert" rests on the key: each caller keeps fixed titles of its own, and a clear
  names one exact title. Two places a title is shared are handled: a credential-shaped
  title is refused (its post was stored under the one withheld title that every such
  alert of the kind shares; clear that by key), and callers are told to skip the clear
  for a fallback title such as the routine module's "Jarvis alert".
- **A no-op answers 200 `cleared: false`**, logged at most once a minute, so a caller can
  clear on every all-clear without first knowing whether anything was raised.
- **The limits stay.** A clear pushes nothing and leaves the push caps, the intake and its
  counters alone, so a flapping condition still pushes at most 2 an hour and 4 a day (one
  alert's own caps since §64). It does end the 10-minute duplicate window, by design.
- **Not on the page.** No Clear button: the owner already has Acknowledge, and "the
  condition ended" is the caller's knowledge, not his.

**The callers are written (board c879594c; this paragraph said "not written" until
2026-12-05).** They were built in the lead's repo as board b2ab0b0b (`jos/clear-callers`,
2026-11-28) and are on its `build/v1`, in the release pin since 2026-11-30: read there on
2026-12-05, `jarvis/routine.py` has `clear_local(title, kind, …)` and `bin/jarvis-start`
has `clear_down TITLE NAME`, called for its titles where a launch is counted as started.
What follows is the plan they were built from, kept as the record of the contract; where
it and that repo differ, that repo is what runs.

**The callers, for the Jarvis repo (not changed here).**
Deploy order: this merge and a Control Room restart first. Until then the route answers 404,
which a caller logs and ignores. Every clear runs beside the Discord post, never instead of
it; never fails the run; never runs in a dry run or a replay; uses `--max-time 5` or a 5 s
timeout (the clear never waits on a push); and logs only the HTTP status and `cleared`.

- **`jarvis/routine.py`: one helper.** `clear_local(title, kind)` beside `push_local`, using
  the same `_UnixHTTPConnection`. `_post_local_alert` takes the route as a parameter
  (`LOCAL_ALERT_CLEAR = "/api/ingest/local-alert/clear"`), and the body is `{"kind": kind,
  "title": title}`. It must apply `push_local`'s own title rule first: when the title fails
  `PUSH_TITLE`, `push_local` posted "Jarvis alert", which every caller's odd title shares,
  so `clear_local` skips the call and returns "skipped: not a fixed title" rather than clear
  that shared key. Returns `(cleared, why)`: `True` for 200 `cleared: true`; `False, "not
  raised"` for `cleared: false`; `False, "HTTP 404 (the Control Room is older than the
  clear)"`; `False, "no ingest socket"` and so on, as `push_local` words them.
- **`jarvis/login_watch.py`, on "back".** In `_run`, after `step()` returns a `("back", …)`
  entry: `clear_local(TITLES["alert"], "jarvis-down")` and `clear_local(TITLES["reminder"],
  "jarvis-down")`, both `jarvis-down` as `PUSHES` sends them. Clear after the back post, so
  the order on the phone stays alert, back. The all-clear itself (`kind "other"`, info) is
  left to age out after its hour.
- **`jarvis/login_watch.py`, on a quiet end, or a lapse healed before any alert.** The same
  two clears on a `("quiet", None)` or `("healed", None)` entry. Quiet means nothing was
  seen for `QUIET_AFTER`; without the clear, the next lapse that day is a repeat of an
  acked alert. A healed lapse posted nothing, so its clears answer `cleared: false`, which
  is fine.
- **`jarvis/login_watch.py`, optional, the expiry.** Once a run reads an expiry outside
  every warning (the login was renewed), clear `TITLES["expiry"]`, `TITLES["unknown"]` and
  `TITLES["changed"]`, all `kind "other"`, so the next renewal's warnings push.
- **`bin/jarvis-start`, once Jarvis is up.** A `clear_down TITLE` beside `push_down`: the
  same `${1//[\"\\]/}` cleanup (so the words match what `push_down` posted), `printf
  '{"kind":"jarvis-down","title":"%s"}'`, `curl -q -sS --max-time 5 --unix-socket
  "$INGEST_SOCKET" -H 'Content-Type: application/json' --data-binary @- -o /dev/null -w
  '%{http_code}' http://localhost/api/ingest/local-alert/clear`, never in `--dry-run`
  (`QUIET=1`), nothing when the socket is missing, one log line (`clear: <title's
  short name> <status>`). Call it for each of its five titles, `"$ALERT_TITLE"`
  ("Jarvis start failed"), `"$DIED_TITLE"` ("Jarvis start died"), "Jarvis started
  degraded", "Jarvis up but not ready" and "Jarvis running but unreachable", wherever a
  launch is counted as started (each `say "started"` or `say "started $MODE_WORDS"`), and
  before `degraded_alert`, so a degraded start raises its alert afresh. Not on
  `keep_not_ready`: Jarvis is still not reachable there. Not the answer watch's "Jarvis is
  not answering": its own `jarvis-back` ends that.
- **`jarvis/answer_watch.py`:** nothing. Its `jarvis-back` already ends every `jarvis-down`
  alert, and the exact `since` match above makes a relapse after it push.

**Checked (2026-11-28).**
- `cd server && npm test` 2,123 of 2,123 (11 new), and `TZ=Asia/Tokyo` 2,123 of 2,123;
  `cd web && npm test` 418 of 418.
- New tests in `test/local-alerts.test.mjs`: the check (cleaned and cut like a post; key
  shapes, wildcards and near misses refused; errors never echo the text); clear, then the
  same alert pushes again despite the page's ack, 1, 20 and 1,380 minutes after the first
  raise; without a clear it stays silent; a key not raised is a no-op, logged once a
  minute; only the exact alert goes (not the same words of another kind, not its kind's
  other alerts); the caps survive a flapping alert; the duplicate window ends; the exact
  ack match and its renewal count; over the socket (proxy headers refused unread, 415,
  403, 404, 413, 503); refused on the TCP port unread; the dashboard drops it from `alerts`
  and `acked`; server.mjs's wiring. `test/ingest-socket.test.mjs` takes the new route.
- Mutants over a scratch copy: 21 caught, 0 missed, a baseline passing (the entry kept,
  local acks with the tolerance in each of its three places, the title not cut or not
  cleaned, kind defaulted, the key pattern unanchored or any kind, key with title, extra
  fields, a credential title, the no-op log every time or saying cleared, the caps reset,
  the whole kind cleared, the route's proxy, content-type and body checks dropped, the
  route out of the ingest set, server.mjs not wiring it).
- The README's curl lines on a scratch socket under `~/.local/state/jarvis/scratch-alertclear`
  (the worktree's routes and store, a recording push): post pushed, repeat a duplicate,
  clear `cleared: true`, again `cleared: false`, a kind alone 400, the post pushed again,
  the `jq` form cleared it. Stopped by its own pid; socket and folder removed.

**Not verified:** a real push to Jeff's devices after a clear (the store and the route are
the same code the tests drive, but only a restart and a real relapse show it), and the
callers (written since, in the lead's repo: the paragraph above; this repo's tests never
ran them).

**Go-live (after C&P):** one Control Room restart (server only, no web build), with no agent
runs going. Then the Jarvis-side callers, through their own brief and review (done:
board b2ab0b0b, in the release pin since 2026-11-30).

## 63. Ultron's lows on the clear: a throttled "cleared" line, the withheld title refused, a true comment (board ea9f36b7, P3; merged as main 715f633, 2026-11-28; built on `jos/alert-lows`)

Worktree `~/Projects/.worktrees/ccr-alert-lows`, not committed. Server only, all in
`lib/local-alerts.mjs`; README "Its condition ended: the clear" says the same.

- **L1, the "cleared" line has a limit.** A buggy post-then-clear loop logged one line a
  clear. Now the line is logged at most once a minute (its own window, not the post's
  `logQuietly` one), and the clears held in that minute are logged as one line when it
  ends: `local-alert: N more clears in the last minute, not logged one by one`. The
  count's timer is made only on the first repeat, runs to the end of the logged line's
  minute, is unref'd, and is dropped if the next minute's first clear comes first (that
  clear logs the count before its own line). The no-op line keeps its plain once a
  minute. So the log grows at most two lines a minute however fast the loop runs.
- **L3, the comment.** It said the clear leaves the duplicate window as it was; the clear
  ends it with the entry (§62 and its test). The comment says so now.
- **L4, the withheld title is refused.** `{ kind, title: "Local alert (its title was
  withheld)" }` named the entry every credential-titled alert of that kind shares. A title
  that cleans to exactly that is now a 400 with the same "clear that one by its key"
  wording as a credential-shaped title. Near misses (another case, a `!` added) are
  ordinary titles: they name other keys, so they clear nothing.

**Checked (2026-11-28).** `cd server && npm test` 2,125 of 2,125 (2 new tests, 3 new
refusal rows), and `TZ=Asia/Tokyo` 2,125 of 2,125; `cd web && npm test` 418 of 418. Mutants
over a scratch copy (local-alerts and ingest-socket tests): 13 caught, 0 missed, a baseline
passing (the line not throttled, the count never or always logged, the timer not unref'd,
a full minute from the repeat, one per repeat, its handle kept, no flush when the clock
passes first, the held count not reset, the post's window shared, the withheld title
allowed, compared before cleaning, or matched too widely).

**Not verified:** the count line in the live log (it needs a restart and a real loop).

**Go-live (after C&P):** the same one restart §62 needs; nothing else.

## 64. One alert's own push cap, so a flapping alert can't use up the others' pushes (board 95e175f6, P3, Ultron's 11-28 L2 on §62; merged as main 42fc77b, 2026-11-28; built on `jos/push-perkey`)

Worktree `~/Projects/.worktrees/ccr-push-perkey`, not committed. Server only, all in
`lib/local-alerts.mjs`; README "Limits, in memory" and the clear's "Narrow by design" say
the same.

**The gap.** Since the clear (§62) a relapse is a new instance, so an alert that flaps (a
login that lapses and comes back every hour, cleared each time) pushed on every relapse.
Those pushes came out of the 3-an-hour and 12-a-day caps that every `jarvis-down` caller
shares (login_watch, watch.py, answer_watch, jarvis-start), so a "Jarvis failed to start"
later that day could be capped and never pushed.

**The fix.** One alert (one key: kind + title hash) pushes at most `PUSH_PER_KEY_HOUR` = 2
an hour and `PUSH_PER_KEY_DAY` = 4 a day, checked before the shared caps. The count lives
in the shared push list (`pushed` entries now carry the key), not on the entry, so a clear,
a Jarvis-back and the entry being forgotten (24 h, or pushed out past 20) all leave it. A
held push is `push: "capped"` as before (callers unchanged: `reached` 0 is "not
delivered") and is counted against nothing; the log line names which limit
(`not pushed: over this alert's own push limit (2 an hour, 4 a day)` or the shared one's
words). The shared caps and their `jarvis-down` reserves are as they were, and still bind
over the key's own: two alerts at 2 each still meet the hour's 3.

**Choice to defend: the day cap (4) is mine, not in Ultron's L2.** He suggested 2 an hour.
The board's own example, a login that lapses every hour, pushes once an hour and never
meets a 2-an-hour cap, so by itself it would still spend the day's 12 by evening. 4 a day
leaves at least 8 of the day's 12 to the others and still rings Jeff four times about the
one condition (the strip keeps showing it, and the caller's Discord post goes every time).
The 2026-11-12 Shortcuts design caps presence per key the same way (6 a day). If Jeff or
Ultron would rather keep only the hour cap, drop the day check in `keyCapped` and the
"4 a day" tests. Applies to every kind, not only `jarvis-down`: for the others it rarely
binds sooner (their hour share is 2), and it keeps one routine's failures from using the
day's 9 either.

**Checked (2026-11-28).** `cd server && npm test` 2,129 of 2,129 (4 new tests; the old
flapping test now asserts the key's cap), and `TZ=Asia/Tokyo` 2,129 of 2,129; `cd web &&
npm test` 418 of 418; oxlint clean on both changed files. The tests: one key flapping every
10 minutes pushes twice in the hour, then is held (shown, logged as its own limit), gets
room back an hour after each push, and stops at 4 in the day until a day after the first;
while it is held a different `jarvis-down` alert still pushes; the hourly flap all day
pushes 4 and a late "Jarvis failed to start" still pushes (it was the 13th before); the
count survives a clear, a Jarvis-back and being forgotten; held pushes take no shared slot;
the shared hour (3) and day (12) caps and the other kinds' reserve still hold. Mutants over
a scratch copy (local-alerts and ingest-socket tests): 17 caught, 0 missed, a baseline
passing (no key cap, either cap off by one or gone, an inclusive hour, the key not
recorded, counted by kind, reset by a clear or a Jarvis-back, kept on the entry, held
pushes counted, the shared cap checked first, the key cap replacing the shared ones, the
shared log words, the caps raised to 3 or 12).

**Not verified:** a live flapping alert (it needs a restart and a real relapse loop).

**Go-live (after C&P):** the same one Control Room restart §62 and §63 need; no caller
changes.

## 65. Only a push that reached a device counts against the push caps (board 663c2264, P2, Ultron's 11-28 M1 and L3 on §64; merged as main 313455c, 2026-11-28; built on `jos/push-reached`)

Worktree `~/Projects/.worktrees/ccr-push-reached`, not committed. Server only, in
`lib/local-alerts.mjs`; README "Limits, in memory" says the same.

**The gap (M1).** Every push tried was counted, including one that reached no device:
on a network failure `lib/chat-push.mjs` answers `{ tried: N, reached: 0 }` without
throwing. The Jarvis watch retries an unreached alert every 15 minutes, so an hour-long
outage spent the key's 2 an hour and then its 4 a day (and the shared 3 and 12) before
Jeff got a single push.

**The fix.** Each entry in `pushed` carries `reached`: null while the push is going, then
the devices it reached (0 for a failure, a throw, push off or no device), set whenever
the push answers, a late one included. `keyCapped` and both shared caps count only the
entries that reached a device or are still going (`live`). No new limit: the intake's 10
an hour still bounds how often a broken push path is tried.

**L3 taken.** The caps were checked before the push's await and recorded after it, so two
posts of one key while its push was going both passed. The slot is now taken right after
the checks, with no await between, and settled by the push's answer.

**Checked (2026-11-28).** `cd server && npm test` 2,133 of 2,133 (4 new tests), the
local-alerts file under `TZ=Asia/Tokyo` too; `cd web && npm test` 418 of 418; oxlint
printed nothing on the two files. The tests: four watch retries that reach nobody (one
throws), then the fifth pushes, and the same over a day (four hourly, then the fifth);
two pending pushes hold the key's hour, one ending late with nobody reached gives its
slot back, a late "off" too; the shared hour (3), the other kinds' 2 and the day's 12
count only reached pushes; three posts of one key in flight push twice, four down alerts
in flight push three. Main's code fails all four; four mutants (the slot recorded after
the await, the shared hour or the key's cap counting every try, the late answer ignored)
are each caught.

**Not verified:** a real outage against the push service.

**Go-live (after C&P):** the same one Control Room restart §62 to §64 need; no caller
changes.

## 66. Ultron's 11-28 lows on the clear and the per-key cap: a count line that names its alerts, a flush at exit, monotonic windows (board 1dc970a4, P3, L2 and L3 on 715f633 and 42fc77b; merged as main 1337eca, 2026-11-29; built on `jos/alert-lows-2`; its L1 is §78's)

Worktree `~/Projects/.worktrees/ccr-alert-lows-2`, not committed. Server only:
`lib/local-alerts.mjs`, one line in `server.mjs`; README "Its condition ended: the
clear" and "Limits, in memory" say the same.

- **The count line names its alerts.** §63's `N more clears in the last minute, not
  logged one by one` said nothing of which alerts. It now ends with the kind, id and
  count of the first 5 alerts held, in the order they came, then how many clears were
  of others: `…: jarvis-down <id> (11), other <id> (1); 4 of them for other alerts`.
  Bounded (5 names, then a number), still two lines a minute at most; never the title.
  I took Ultron's first option over "about 5 full lines a minute", which would have
  kept the count line nameless past the fifth.
- **A held count is logged at exit.** The store has `close()`, and `server.mjs` runs it
  on `process.on('exit')`: the watchdog's `process.exit(1)`, the listener closing and
  an uncaught exception all log the count (checked in a real process). **Not on
  SIGTERM**, which is how launchd stops and restarts the service: nothing in the server
  catches a signal, and `test/heal-restart.test.mjs` (the self-heal restart's L8) pins that so a
  restart ends the process at once. A count held at that moment (at most a minute of a
  clear loop's repeats, after its first line was logged) is lost. Catching SIGTERM to
  flush and re-raise is the other way; it changes that guard, so it is a question for
  Ultron and Jeff, not done here.
- **Monotonic windows.** Every window (the duplicate window, the intake and push caps,
  the keep time, the once-a-minute log lines and the count's timer delay) runs on
  `mono` (default `performance.now()`). Before, a wall clock set back an hour held the
  caps shut for an extra hour and kept duplicates answering; one set forward opened the
  caps and forgot an acked alert's instance (so its repeat pushed again). What a person
  or an ack reads (`since`, `at`) and resolveDown's "raised before the lead's message"
  stay on the wall clock. `view(t)` still takes a wall time (the routes pass one) and
  reads it as that far from now. Tests that move one fake clock pass it as both `now`
  and `mono`.
- **L3, the race: already closed by §65 (313455c), not redone.** The slot is taken with
  no await between the cap checks and `pushed.push`, and a push that is off, throws or
  reaches nobody settles to `reached: 0`, which counts for nothing (the give-back).
  Checked: §65's "two posts of one alert while its push is going can't both pass its
  cap" and "a push still going counts until it answers" fail on 42fc77b's lib and pass
  here.

**Checked (2026-11-28).** `cd server && npm test` 2,139 of 2,139 (6 new tests, §63's
count test updated, the wiring test pins the exit handler), and `TZ=Asia/Tokyo` 2,139
of 2,139. Server only, so no web run. oxlint on the changed files: one warning, at
`server.mjs` 163, which is main's. Main's lib (313455c) fails all 5 new L2 tests that
test old behaviour, plus the wiring and updated count tests (the sixth new test, a
duplicate keeps its entry a day from its last repeat, guards the new `seen` field and
passes on main too). Mutants over a scratch copy: 14 caught, 0 missed, a baseline
passing (the names dropped, not capped, or kept past the flush, the others count kept,
the count left out, close doing nothing, no exit handler, the default `mono` being
Date.now, the post or the clear on the wall clock, the keep time on the wall, `view`
ignoring its time or taking it as monotonic, a duplicate not refreshing `seen`). A real
process: `process.exit` and a throw log the count; SIGTERM (exit 143) does not.

**Not verified:** the live log (needs a restart and a real clear loop), and a real
wall-clock step on the mini.

**Go-live (after C&P):** one Control Room restart (server only), with no agent runs
going; no caller changes.

## 67. A subagent stuck on a prompt is visible: its open card is a wait (board 3af59c93, P2; merged as main dda495d, 2026-12-01; Ultron's L1 and L2 merged as main 6a9c544, below; both live since the Control Room restart at 10:26 ET, 2026-12-01)

**What happened (read from the service log, `jarvis-prompt-wait.log`, the #jarvis feed log
and the lead's transcripts, 2026-12-01).** Ultron's background re-read in the lead's
session asked for a Bash call at 04:06:32Z (23:06 ET); the push gate hook said
`ask`. It got its result at 13:18:10Z. The board item's three premises, checked:

- **"No card to approve": not so.** The card (`ozbmn`) was relayed at 04:06:32 ("opened
  with no page open on the chat"), its approval push reached the iPhone and the iPad at
  04:06:33, and answered-elsewhere kept it open through the lead's turns all night (14
  "kept open ... a subagent's, and its thread has not moved past it: ozbmn" lines). Jeff
  allowed it from his iPhone at 13:17:59Z, then Ultron's next card (`qvnoc`) at 13:24:47Z.
  His "There's no card here to approve" at 13:26:56Z came after both, and the lead then
  stopped (13:27:01Z) a run that was working again. The only weak spot: one push at 23:06,
  a minute after Jeff's last tap on the iPad, and no reminder push after it (next point).
- **"No reminder reached #jarvis": not so for the jarvis repo's prompt watch.**
  `jarvis-prompt-wait.log` has the ping at 23:11:38 ET and a reminder each hour to 08:12,
  ten in all, and the wait's end at 08:18:07. Each is in `~/.local/state/jarvis/feed/
  jarvis.jsonl` (kept only after the webhook took it), naming "Tool: Bash, asked by ultron
  ("Verify negated brackets in real shells and probe more glob forms")". Whether Jeff's
  Discord rang for them is not known here. Their words, "his turn waits until it is
  answered", are wrong for a subagent's prompt (the lead's turns went on): the jarvis
  repo's `prompt_wait.ping_text`, reported, not changed.
  **What did miss is this server's reminder push** (`approval-wait`), which would have
  gone at 07:00 ET: it reads the needs-you waits, and the hooks' wait opened at 04:06:38
  and closed at 04:06:50 on another thread's PostToolUse ("needs-you: PostToolUse, 0
  open"). The live hooks are still the 11-12 entries with no `agent_id` or `tool_name`
  (§28's `deploy/add-needs-you-matching.py --apply` never ran; checked in
  `~/.claude/settings.json` 2026-12-01), so any tool call in the session ends the wait.
- **The wake-ups said "no agent run is live": the real miss.** The run wrote nothing
  after 04:06:32, so it left the live agents list after 15 minutes (`live-agents.mjs`,
  `LIVE_WINDOW_MS`), and `idleCheck`'s `approvals` (the same empty needs-you waits) gave no
  card. The wake-ups at 05:55, 06:55, 08:55, 11:10 and 12:10Z all said "Idle: no agent run
  is live". The words for a subagent's card ("Waiting on an approval card: ...") were
  there since §54; they never got a wait to say.

**What changed.** `lib/approval-wait.mjs`: `cardWaits` makes a wait of each card a
sessions pass put on threads of the lead's (answered-elsewhere's new `refsOf`, which is
`threadsOf` with each call's tool and time), from the chat store's `closablePermissions()`,
since the card's relay time. A thread the latest pass shows past the card (`pastOf`, i.e.
`threadPast` over `threadsNow`) is dropped, since the refs are found once and never
updated. Only subagent threads left: the subagent's wait, named from the roster. Any lead's
own thread left: his wait (`own: true`, no run). `approvalWaits` takes `threadOf`
(needs-you's `permissionThread`) and says whether the hooks named the thread (`thread`
'own', 'sub' or null). `mergeCardWaits` joins the lists, each prompt once: the named hooks
waits pair first and keep their place (a 'sub' one with a card that may be that run, an
'own' one with a card that may be his); then one that names no thread gives way to a
subagent's card within `CARD_NEAR_MS` unless a card that may be his is that near, which
it then pairs with; a card left unpaired is a wait of its own. `hasCardFor` treats a card
wait as its own card (open and Allow offered). `server.mjs`: `approvalWaitsNow` merges in
`chatCardWaits`, set once the chat is on. So the reminder push, `data/approval-waits.json`
and the idle wake-up's words see a stuck subagent however the hooks behave.
README "Approval cards left waiting".

**Ultron's review (2026-12-01): GO with M1, folded in the same day.** M1: the first draft
let a wait on the lead's own prompt be relabeled as a subagent's. `mergeCardWaits` read
any `run: null` hooks wait as "names no thread", but the §28 hooks give `run: null` to his
own named prompt too; and `cardWaits` called a mixed card (his thread and a subagent's)
the subagent's. The idle hold, the answer watch's cause (answer_watch.py reads only
`own: true`) and the push's name would then have been wrong. Fixed as he proposed (the
`thread` word, named pairs first, mixed cards his, past threads dropped), with tests for
"§28 own hooks wait plus a nearby subagent card" and "a mixed card", and the mixed
expectation updated. His L1 (a timed-out card from a dead run stays a wait until the store
prunes it, up to 7 days) and L2 (a tool hint taken from another card can count one prompt
twice) are fixed on `jos/stuck-run-lows` (the last part of this section).

**Choices to defend.** (1) The card, not the live agents list: a run silent on a prompt
and a run that died look alike in its transcript (§55's lesson), while an open card a
pass matched to a thread that has not moved past it is the prompt itself. The run still
leaves the live list, so the wake-up goes and says the card, rather than being held as
"running". (2) Ambiguity fails toward the lead: a card that may be his holds the wake-up
and is his in the answer watch's file. A card of only his own thread is a wait too, so
his own prompt is no longer lost when the 11-12 hooks drop it. (3) No change to quiet
hours: the push waits for 07:00, as for any card. (4) Cards come from
`closablePermissions`, so a card the page timed out (12 h 3 min) still counts while Claude
Code may wait; the words then leave the chat out (L1 was the cost, fixed below).

**Checked (2026-12-01, after M1).** `cd server && npm test` 2,150 of 2,150 (11 new in
`test/stuck-run-card.test.mjs`, among them the night replayed over the real chat store,
answered-elsewhere and needs-you store with the 11-12 hook shape, and a mixed card over the
same real modules: held as the lead's while his call is open, Ultron's once it has its
result), and the new file under `TZ=UTC`, `Asia/Tokyo` and `America/Los_Angeles`. Mutants
over a scratch copy: 22 caught, 0 missed (one missed at first: `refsOf` without `toolAt`;
a test now pins its shape). A read-only replay of the real transcripts, cut in memory at
04:07:30, 05:55:57 and 12:10:57Z, through the branch's `threadTimes`, `cardThreads`,
`threadPast` and `cardWaits` (with `pastOf`): each time the card's one thread is Ultron's
open Bash call of 04:06:32.425, not past, and the wait reads `{ run: 'Ultron', tool:
'Bash', own: false }`.

**Not verified:** the live server (needs a restart), and the 07:00 reminder push on a device.

**Go-live (after C&P):** one Control Room restart (server only), with no agent runs going.
Separately, Jeff's run of `deploy/add-needs-you-matching.py` (dry run, then `--apply`)
makes the hooks name the thread, so the hooks' own wait lasts too (§28).

### 67b. Ultron's L1 and L2 (boards fab14fd3, 068c7504, P3; merged as main 6a9c544, live since 10:26 ET, 2026-12-01; his two lows on it, L-A and L-B (board 560fbf92), staged 2026-12-01 on `jos/stuck-run-lows-2`, off main 6a9c544, below)

**L1: a dead run's timed-out card stayed a wait up to 7 days.** `closablePermissions`
keeps a card the page timed out; `newPermissionSession` ends only open ones; the old
transcript never moves, so the card's thread still reads held. And the sessions pass
reads transcripts back 7 days, the same as the store's prune, so "every thread is null"
(one of Ultron's options) would never come first. **Fix:** `cardWaits` takes `sessionAt`
(the store's `permissionSessionAt`, server.mjs passes it) and skips a card relayed before
it. A run can only die with its prompt open through TaskStop (the pass's `stopped`, which
already closes the card) or the lead's process ending, and that brings a new channel
hello or the old one's bye, which moves `permissionSessionAt`. A Control Room restart
with the same channel process restores the session's start (`channelHello`), so its cards
still count (tested). Not an age cap: a real prompt may wait longer than any cap.
Left: a channel that went silent with no bye or new hello keeps its timed-out cards as
waits until the next hello; the lead is down then, and the reminders stop at six anyway.
Left (Ultron's L-B, board 560fbf92): an MCP reconnect or a restart of the channel plugin
inside a live Claude Code session also brings a new hello, so a card the page had already
timed out stops being a wait though its prompt may still wait in the terminal; the hooks'
wait for it goes on under the same schedule, so the pushes are unaffected, but the wait
reads as the lead's own (no subagent name, the wake-up holds) until the prompt is answered.

**L2: a hint from another card counted one prompt twice, and a late swap could send a 7th
push.** Two parts. (1) `mergeCardWaits`: a hooks wait with `thread` null (its tool can
only be the hint, `cardToolHint`'s newest open card) pairs with cards by time alone. A
wait whose tool is the hooks' own (`thread` 'own'/'sub', or an older caller's undefined)
still needs the tool to match. (2) The wait kept for a pair carries `twin` (`waitId` of
the other half), and `createApprovalReminders` keeps one schedule under both ids (when
both already had one, the one with more pushes sent). So a mixed card that becomes a
subagent's after the lead's own call ends, which also ends the 11-12 hooks' wait and
puts the card's key in the list for the first time, goes on with the hooks' count instead
of `firstSchedule` sending one more at, say, 165 minutes. Not "carry which card the hint
came from": the hint card is the one that may be wrong, so pairing to it would keep the
miss. The cost: an unnamed hooks wait may pair with a different prompt's card within 2
minutes when its own card isn't judged yet; that undercounts for about a pass, never
doubles.

**A pair that breaks (Ultron's L-A, board 560fbf92; test only, no code change).** A
schedule shared by a pair stays shared after the pair breaks, and when ids meet with
different schedules the higher count wins. The case: the 11-12 hooks' wait H (for the
lead's own prompt) pairs by time with a subagent's card C while the lead's card A is not
judged yet, then at the next pass H pairs with A and C stands alone. C's, H's and A's ids
then share the one schedule, so both prompts are due together and each push names both;
C gets exactly six, at the same times as before, and either prompt answered leaves the
other's count where it was (`test/stuck-run-lows.test.mjs`, the three L-A tests, with the
break at 3, 25, 41, 45, 100.5 and 165 minutes). If A's card is never judged (`threadsOf`
answers [] for it, so `cardWaits` leaves it out), H stays paired with C and the lead's
prompt shows as the subagent's card: one wait named for the subagent, the push and the
wake-up say the subagent's, and the count is still one schedule of six, never doubled; once
C is answered, H stands alone as the lead's with the count it had.

**Checked (2026-12-01).** `cd server && npm test` 2,157 of 2,157 (7 new in
`test/stuck-run-lows.test.mjs`; 13 assertions in `test/stuck-run-card.test.mjs` now
carry `twin`, and its tool-mismatch case is split into the hint-only one, which now pairs,
and the hooks-named ones, which don't). The three approval-wait files also under
`TZ=UTC`, `Asia/Tokyo` and `America/Los_Angeles`. Mutants over a scratch copy: 11 of 11
caught (and a no-op baseline passing), among them each old behaviour put back (no
`sessionAt` skip; `<=` at the hello; the server.mjs argument dropped; the tool required
for a hint-only wait; time-only for every unnamed wait; no `twin`; a twin naming itself;
the reminders ignoring `twin`; the fewest pushes winning; `size()` counting ids, not
schedules; a fresh schedule every time). New tests over the real chat store, answered-elsewhere and
needs-you store (with server.mjs's `detailFor` and `cardToolHint`): the timed-out card
gone at the next hello and for the rest of its 7 days, a card of the new session still a
wait; a Control Room restart keeping it; the hint from a card denied on the page no
longer doubling the prompt or holding the wake-up as the lead's.

**Not verified:** a real stuck prompt on the live server (live since the 10:26 ET restart,
2026-12-01).

**Checked for L-A and L-B (2026-12-01).** `cd server && npm test` 2,160 of 2,160 (3 new,
the L-A tests above); `test/stuck-run-lows.test.mjs` also under `TZ=UTC`, `Asia/Tokyo`
and `America/Los_Angeles`. No bug found, so no code change and no restart. Mutants over a
scratch copy, against the three approval-wait files: 8 of 8 caught (and a no-op baseline
passing); the L-A tests alone catch 5 (the reminders ignoring `twin`, no `twin` on a
pair, the lead's own card not preferred over a subagent's, a push counted once per wait
instead of once per schedule, each id given its own copy of the schedule); the other 3
(twin ids not kept alive, the fewest pushes winning, the lookup ignoring `twin`) make no
difference in this sequence and are caught by the L2 tests.

## 68. A run waiting on its own background command counts as live (board 6282899a, P2; merged as main befd4a8, 2026-12-01, live per Jarvis)

**The bug.** On 2026-12-01 at 10:54 ET Vision's fence run started its test suite in the
foreground; after the 180 s a subagent's call may take, Claude Code moved it to the
background, and at 10:57 the run ended its turn ("Waiting for the suite runs.") and wrote
nothing until the suite's notice woke it at 11:09. An `end_turn` reads as a final answer
(`endsRun`), so the live agents list dropped the run at once, not even after the 15-minute
window, and the idle wake-up at 11:06 said no agent run was live. A replay of the real
transcripts at each of the day's 25 made wake-ups (cut in memory at each moment, main's
code against the branch's) finds 5 that a waiting Vision run should have held: 19:25 ET
on 11-30, then 09:10, 11:06, 12:21 and 15:06 ET on 12-01 (each run quiet 4 to 13 minutes,
one or two children going); the other 20 read idle on both.

**The signal: the transcript itself.** Over the week to 12-01 (every transcript, read-only)
a background child shows as: a start, a user line whose `toolUseResult` has
`backgroundTaskId` (273 Bash results: run with `run_in_background`, or moved there) or
`taskId` with `timeoutMs` (37 Monitor results); an end, a `<task-notification>` with the
task's id and a `<status>` (completed 9,228, failed 340, killed 72; nothing else seen), in
a user line's text when it woke an idle run (154) or in an `attachment` line's `prompt`
(`queued_command`) when it came mid-turn (457); or a TaskStop's result (23), whose
`toolUseResult.task_id` names it and after which no notice comes. Every started child
ended one of those ways except 9, all in runs that handed back afterwards (and 6 of them
monitors with their own timeouts). Bash durations: median 4.7 min, p99 25, longest 32;
monitors up to 17.5. The parser keeps the open ones (`background`: kind, start, a
monitor's own end) and `buildLiveAgents` counts a run live while one is open
(`backgroundLive`), with `background: <n>` on its row.

**Why not the tasks folder or ps.** The tasks folder (`<tmp>/claude-<uid>/<project>/<session>/tasks/`)
is per session, not per run (a run's Bash outputs sit beside the lead's, with no owner),
its files outlive the session (the 11-30 lead's 42 were still there on 12-01), and an
output file's time says nothing for a quiet command (the 12-01 suite piped to `tail` and
wrote only at the end). Its `[exited with code N]` / `[killed]` last line would say a child
ended, but the notice already does. A process table can't tie a pid to a task id.

**What drops a child with no notice.** A handback or an interruption mark (the run is
over, its children with it); a monitor's own timeout (`persistent` false); the run's
session exiting: Claude Code writes `cost-state` as an exiting session's very last line
(2,732 of 2,749 transcripts that have one; in the other 17 the session was resumed and wrote
on), so the parser's `closed` is "the last line is the exit line" and the collector's
`closedSessions` names those sessions for their subagents (a `--agent` run reads its own);
and, for a session killed with no exit line, `BACKGROUND_MAX_MS`, 2 hours after the
child started. Choices to defend: 2 h, not the 15-minute window (the 12-01 suite ran 12
minutes, the week's longest 32) and not unbounded (a crash would hold the idle wake-up for
good); a notice's text isn't checked for who wrote it (a typed one can only end a child
early, which is today's behaviour), and its `origin` isn't required (if Claude Code
dropped that field, every run would hold the wake-up for 2 hours a child); a status of
`running` or `pending` ends nothing (none seen; kept for a watch's events).

**Left as is.** Between a child's notice and the run's next line (2 s on 12-01) a run that
had ended its turn reads not live; a pass that lands there sees idle for that pass. The
needs-you threads' `stoppedAt` is unchanged (a run waiting at an `end_turn` holds no
prompt). The page showed a waiting run as "quiet N min", like a long tool call; §69 makes
it "waiting on a command N min". Restart Jarvis's run warning and the Stop buttons now also see a
waiting run, which is right: a restart would kill its child.

**Checked (2026-12-01).** `cd server && npm test` 2,180 of 2,180 under umask 077 (20 new
in `test/live-background.test.mjs`: the 12-01 run's lines, with their real shapes and
times and invented text, read as the sessions pass saw them at 15:57:11, 16:00, 16:06:09
(the wake-up that went out: now `running`, and `idle` without the child), 16:09 and 40
minutes on; not live once the notice is in and the run has handed back, or once a
notice ends the last child of a run that ended its turn; plus mid-turn notices, several
in one line, TaskStop vs another tool naming a `task_id`, monitors, the ceiling, exited
sessions, `unplaced`, the exit line, the collector and server.mjs's wiring). The touched
files and the proactive tests also under `TZ=Asia/Tokyo`. Mutants over a scratch copy: 34
of 34 caught, with a no-op baseline passing (each start, end, bound and drop rule taken
out or loosened, the server.mjs argument dropped). oxlint clean. The replay above over the
real transcripts (read-only, cut in memory; types and counts only).

**Not verified:** the live server (no restart in this brief). After the restart, the next
run that waits on a background command should stay on the Now tab with "quiet" growing,
and no `idle wake-up ... (made)` line should go out while it waits.

## 69. The Now tab says "waiting on a command", not "quiet", for a run waiting on its own background command (board 0929e4a8, P3; merged as main c0c2bcf, 2026-12-01; the page built in the main checkout per Jarvis, the server parts live at the next Control Room restart)

**What changed.** The page (`web/src/lib/orbit/live.js`, `quietWords`): a live row silent for
2 minutes or more reads "waiting on a command 12 min" (or "waiting on 2 commands 1 h 05
min") when the server's `background` is a positive whole number, else "quiet 6 min" as
before; both count from the run's last line, and nothing shows while it writes. The
Restart Jarvis sheet's run names (`recover.js`, `runNames`) use the same words, so they
no longer say "Vision (quiet 12 min)" for a run that waits on its suite. The Now tab's
meta line now keeps each piece whole ("58K tokens", "in Atlas") and lets the chip wrap
inside itself only when wider than the row: the longer chip had left "in" on one line and
the session name on the next, and at 320 px ran past the row.

The server, two small parts. `lib/live-agents.mjs` sends `background` only when the run
ended its turn to wait (`t.ended`); a run still in its turn with a child going stays live
as §68 made it, but unmarked, since its silence may be a call of its own or a prompt
waiting on Jeff, and "waiting on a command" would tell him there is nothing to do.
`lib/jarvis-recover.mjs` (`runsAtRisk`) passes the row's `background` on to the sheet.

**Check 1: a run waiting on a subagent approval card (§67), next to this.** Its row reads
"quiet N min", which is true and no longer looks like the waiting rows, but it doesn't say
the card. Two gaps, both from before this change and not fixed here: (1) the run writes
nothing while its prompt waits, so it leaves the Now tab after the 15-minute window
(§67 chose this: the wake-up then goes and names the card); (2) the Now tab's empty
line (`approvalNote`) reads the page's `needsYou`, which is the hooks' waits only
(`routes.mjs`, `needsYou.view`). The §67 card waits (`approvalWaitsNow` in server.mjs,
merged with `cardWaits`) feed the reminder push, the answer watch's file and the idle
wake-up, never the page, and the live 11-12 hooks close a subagent's wait at the
session's next tool call. So 15 minutes into the 11-30 night, the Now tab would have said
"No agents running." while Ultron's card waited. Fixed in §70 (board c096fc21): the merged
waits reach the page, the run's row reads "waiting on your OK N min", and the tab names
the card once the run has left the list.

**Check 2: nothing else says "quiet" for a live background wait.** Every use of the live
rows was read: the Now tab (fixed), the Agents card's tab label and subtitle (counts
only), Restart Jarvis's sheet (fixed, above), the Stop sheet (`stop.js`, names and task,
no quiet word), the idle wake-up (`proactive.mjs`, `idleCheck`: `running`, no words per
run), and the mod (no live list). Every other "quiet" in `web/src` and `server/lib` is a
job's heal state, quiet hours, an events status or a button class.

**Checked (2026-12-01).** `cd web && npm test` 421 of 421 (3 new in
`test/orbit-live.test.js`: the words for one and two commands, the boundary at 2 minutes,
non-counts read as quiet, the chip and pieces in Live.jsx and orbit.css; new assertions in
`test/orbit-recover.test.js`). `cd server && npm test` 2,182 of 2,182 under umask 077 (2
new: a run mid-turn with a child is live but unmarked, inside and past the window, then
marked once it ends its turn; `runsAtRisk` passes a count and drops anything else). The
touched files also under `TZ=Asia/Tokyo`. Mutants over a scratch copy: 15 of 15 caught,
with a no-op baseline passing (the server marking mid-turn, only mid-turn or never;
`runsAtRisk` dropping or loosening the count; the words always quiet, "1 commands", the
boundary moved, non-integers or any type taken, waiting shown before 2 minutes, the row
or the sheet ignoring `background`; the chip not drawn). oxlint clean on the touched
files. A build to a scratch folder (the main checkout's `web/dist` untouched, mtime
checked) served by a scratch server with invented rows, in headless Chrome at 320, 360,
390 (light and dark), 820 and 1440: every chip and piece inside its row, no sideways
scroll; at 320 the longest chip wraps inside itself.

**Not verified:** Safari/WebKit (no WebKit on the mini) and the live server.

**Go-live (after C&P).** A web build in the main checkout (`cd ~/Projects/claude-control-room/web
&& npm run build`), which is live at once, and one Control Room restart for the two server
parts, with no agent runs going. Safe in either order: the page reads a missing
`background` as quiet. Between the build and the restart, the live server still sends
`background` for a run in its turn with a child, so such a run quiet for 2 minutes reads
"waiting on a command" until the restart, and the sheet keeps "quiet".

## 70. The Now tab sees a run stuck on an approval card: its row says "waiting on your OK", and once it has left, the tab names the card (board c096fc21, P2, §69's check 1; merged as main 7509daa, 2026-12-02; live state not checked)

**The gap.** On 11-30 Ultron's run in the lead's session stopped at a Bash prompt at 23:06
ET and waited until 08:17. §67 made its open card a wait for the reminder push, the answer
watch's file and the idle wake-up (`approvalWaitsNow` in server.mjs: the hooks' waits merged
with the chat's cards), but the page read only the hooks' waits (`needsYou`), which the live
11-12 hooks closed twelve seconds in. So the row read "quiet N min", the run left the live
list after 15 minutes (§67 chose that: a run silent on a prompt and a dead one look alike in
a transcript), and the Now tab said "No agents running." all night.

**What changed.** Server: `/api/dashboard` also sends `approvalWaits` (routes.mjs, from
server.mjs's `pageApprovalWaits`; a view that throws leaves the key out and is logged once
until it works). `lib/approval-wait.mjs`, `pageWaits`: the merged waits, plus the needs-you
view's permission waits in sessions not the lead's (so the tab loses none it showed
before), each as `{ who, run, tool, since, row, chat }` and nothing else, oldest first.
`who`/`run` pass SAFE_NAME (roster names or "a subagent"), `tool` is one of TOOL_LABELS,
`chat` is the reminders' `hasCardFor` (the Chat tab can take the answer now). `row` is the
live row id (the hash of the transcript path the page already gets) of the one subagent run
the prompt is: for a card wait that is a subagent's (`own: false`), its threads
(`refsOf`) less those past it (`threadPast` over the latest pass), when exactly one
subagent thread is left; for a hooks wait the §28 hooks named a subagent's (`thread`
'sub'), its oldest ask's thread. `lib/live-agents.mjs`, `runIds`: each subagent
transcript's row id by session and agent key (the newest file when a thread has two), kept
from each sessions pass as `runIdsNow` and never sent. Page (`web/src/lib/orbit/live.js`):
`okWaits` reads `approvalWaits`, or, from a server without it, `needsYou`'s permission waits
with no row and `chat` unknown; `liveRows` marks the row a wait names "waiting on your OK
N min", counted from the card, at once, in place of "quiet" and "waiting on a command";
`approvalNote` names the oldest card no marked row shows ("Ultron is waiting on your OK
(Bash) 2 h 05 min. Answer it on the Chat tab.", or "in Discord or the terminal." once the
page's card has timed out, or "Needs you has it." from an old server; "N more cards wait
too."). `Live.jsx` puts that line in place of "No agents running." when no run is live, and
under the list when some are. The marked chip has the alert card's chip colours
(`.o-live-ok`: white on `--accent` in light, 5.18:1; navy on `#FF7A45` in dark, 6.2:1).

**Choices to defend.** (1) The row is matched on the server by thread and sent as the row
id the page already has: no session id, agent id, request id or key goes out, and nothing
model-written (names and tools are the fixed labels and roster names, checked on both
sides). (2) A card that may be two runs, or may be the lead's own (a mixed card), marks no
row: marking both would say a run waits that doesn't, and the line under the list names it
instead; a mixed card becomes the subagent's once the lead's call ends (§67's M1), and the
row is marked then. (3) The mark shows from the card's first pass, not after 2 minutes: the
run is stopped on Jeff, not merely silent. (4) The run still leaves the list after 15
minutes (§67's choice stands); the tab's line is what keeps it visible. (5) The other
sessions' permission waits are added so the switch from `needsYou` drops nothing the tab
used to name. (6) The Alerts tile (Needs you) is left on `needsYou`: the brief was the Now
tab, and changing the tile's cards is its own change (proposed below).

**Interactions checked.** §69's "waiting on a command": `background` is sent only after a
run ended its turn, and a run on a prompt is mid-turn, so the two don't meet; if both came,
the OK mark wins (tested). The lead's own waits: never a row (the lead is not a row); with
no run live they are named as before (new words), and with runs live they are now named
under the list, where the tab used to say nothing of them. The idle wake-up, reminders and
answer watch are unchanged (they read `approvalWaitsNow` directly).

**Found, not fixed.** Restart Jarvis's run warning (`runsAtRisk`) reads the live list, so a
run stuck on a card for more than 15 minutes is not among the runs it says a restart would
stop, though a restart would end it. Proposed as a follow-up.

**Checked (2026-12-01).** `cd server && npm test` 2,189 of 2,189 under umask 077 (7 new in
`test/card-wait-page.test.mjs`: `pageWaits` rows, hooks rows, other sessions, labels and
throwing parts; `runIds` against `buildLiveAgents`'s ids; the 11-30 night replayed over the
real chat store, answered-elsewhere and needs-you store with the 11-12 hook shape, with
transcripts through `threadTimes`, `runIds` and `buildLiveAgents`: at 23:07 and 23:20 the
wait names the live row, at 23:22 and 05:55 the run is off the list and the wait still
there, after 12 h 3 min `chat` false, and no session id, agent id, card id, key, path or
command in it; the route; server.mjs's wiring). `cd web && npm test` 426 of 426 (5 new in
`test/orbit-card-wait.test.js`, the night as the Now tab shows it among them; the
`approvalNote` test in `orbit-approval-wait.test.js` rewritten for the new words). The touched
server files under `TZ=UTC`, `Asia/Tokyo` and `America/Los_Angeles`, the web suite under
`Asia/Tokyo`. Mutants over a scratch copy: 40 of 40 caught, with a no-op baseline passing.
oxlint: the touched web files clean; on the server files only two warnings that were there
before (routes.mjs:165, server.mjs:163). A build to a scratch folder (the main checkout's
`web/dist` untouched, mtime checked) served by a scratch server with invented rows and
waits, in headless Chrome at 320 and 390 (light and dark), 820 and 1440: the marked chip,
the command and quiet chips and the line each inside the card, no sideways scroll.

**Not verified:** Safari/WebKit (no WebKit on the mini) and the live server.

**Go-live (after C&P).** A web build in the main checkout (`cd ~/Projects/claude-control-room/web
&& npm run build`), live at once, and the Control Room restart already pending for §69,
with no agent runs going. Safe in either order: a page built first reads `needsYou` until
the restart (same waits as today, new words), and a server restarted first sends
`approvalWaits` the old page ignores.

## 71. A write token for the board, dormant until its file exists (board aa307679; merged as main 2eb4d3e, 2026-12-02; live but dormant since the Control Room restart that day, per Jarvis; Ultron GO, his M2 and L1-L4 are §72)

**The gap.** Only Jarvis writes the board (rule 7), but nothing in the server held anyone
to that. The port is on loopback, and with the sandbox on, a sandboxed command still
reaches loopback, so any agent's `curl -X PUT 127.0.0.1:8322/api/todos` would land. The
agent fence refuses such a line by reading its text, which is the kind of guard Jeff asked
to stop leaning on (12-01, "structural, not spelling").

**What changed.** `server/lib/board-token.mjs` (new), `server/routes.mjs`,
`server/server.mjs`; README "The board's write token" has the full account. While the
file `~/.local/state/jarvis-os/board-token` exists, `PUT /api/todos` and
`POST /api/todos/archive/restore` take a write only with the file's token in
`X-Board-Token`, or from the page on a paired device (the chat's read rule,
`deviceReadGuard`: the cookie, and the owner's login when `chat.login` is set). Anything
else is a 403 in fixed words, logged without any header's value (first of a route and
reason at once, then counted hourly, as the ingest refusals are). Reads stay open. With
no file every write is taken exactly as before: the dormant test compares ten answers
with a server that has no check at all. The file is looked for on every board write, so
making, changing or removing it needs no restart once this code runs. The token is
compared as SHA-256 digests with `timingSafeEqual` and never reaches a line, an answer or
an error.

**Choices to defend.**

- **The page on a paired device still writes** (the brief said token only). Jeff's taps
  on the Board tab (New item, moves, Bring back) are board writes from a browser that can
  never read a file on the mini; token-only would have ended them the moment the file
  appeared. The device cookie is as strong as the chat it already guards (approvals
  included): only its SHA-256 is on disk, in `server/data/chat`, which the sandbox already
  read-denies. If Jeff wants token-only after all, it is one line in server.mjs (leave
  `boardPageWriter` unset). A request that names a token is judged on the token alone.
- **A file that is there but unusable fails closed** (a link, another owner, group or
  world bits, empty, under 32 characters): a named token gets 503, never "no file, so
  open". Only ENOENT is dormant.
- **The token's check comes first**, before the origin, content-type and revision rules,
  so every refused write is counted under the token (the login's order on the chat
  routes, §40). With the token, 415, 428 and 409 answer as before.
- **A refused write's body is drained, not cut off** (no `Connection: close`): a writer
  still sending a 600 KB board must read its 403, never a broken pipe, which Jarvis's
  board-write would report as "may have landed".
- **No config key.** The file is the switch, so switching on needs no restart and no
  config edit, and removing the file is the way back.
- **`JARVIS_OS_BOARD_TOKEN`** names another path, like the sockets' variables, so a
  scratch `server.mjs` never reads the real file.

**What it does not cover** (README lists these too): direct writes of `server/todos.json`
and `restore-todos.mjs` (the sandbox write-denies `server/`); the Claude Code mod, which
sends no token and has no cookie, so its board edits answer 403 while the token is on (it
still reads); the OpenTelemetry receiver on its own port. Acknowledgements were open when
this merged (`POST`/`DELETE /api/acks` took a write from any program on loopback); §72
puts them behind the same check.

**Not in this repo, needed before switch-on** (the report of 12-02 spells each out):
Jarvis's `bin/board-write` sends the header (jarvis repo); the sandbox's `denyRead` and
the agent fence's secret files name the token file (Vision, Jarvis); the file is made
(Jeff's go).

**Verified.** `cd server && npm test` 2,224 of 2,224 (35 new in
`test/board-token.test.mjs`; main is 2,189), also under `TZ=Asia/Tokyo` and `umask 077`.
`cd web && npm test` 426 of 426 (nothing there changed). Mutants over a scratch copy: 93
of 93 caught, with two no-op baselines passing. On a scratch server (port 8397, temp board, temp token file): Python's
urllib GET and http.client PUT, as board-write sends them, with the proposed header: 200
with no file, 403 with none or a wrong token once the file is made (a 911 KB body
included, the 403 read whole), 200 with the right one, 503 when the file's mode is 0644,
open again when it is removed. The live page's build (a copy) in headless Chrome against
a scratch server on 8396 with the chat's own device store: a paired browser's New item
lands with the cookie and no token header, a revoked one gets "Not saved: the board takes
writes only with its write token or from a paired device", an unpaired one still reads.

**Not verified:** Safari (no WebKit on the mini), a write through Tailscale Serve with
`chat.login` set (the unit test covers the header rule), the live server, and
`bin/board-write` itself (the fence keeps agents from running it).

**Go-live (after C&P).** One Control Room restart, with no agent runs going; no web
build. The log then says `board: no write token file (~/.local/state/jarvis-os/board-token),
so board writes are open, as before`, and nothing else changes until the file is made.
(Done: the live log has that line at 2026-12-02T21:48:01Z.)

## 72. The write token's follow-ups: acks behind it, a replaced token and refused writes told, a hard link refused, the mode on the strip (boards 3ad5dadb P2 and e5e837ed P3, Ultron's M2 and L1-L4 on §71; merged as main 1f0c936, seen 2026-12-03; live state not checked)

**What Ultron found.** His read of §71 was GO, with one medium and four lows. M2: `POST`
and `DELETE /api/acks` kept only the origin rule, so with the token on a sandboxed agent
could still acknowledge a live alert and quiet its push. L1: a replaced token was silent.
L2: a refused write was only a log line. L3: a hard link to the token file read as a good
file. L4: nothing on the page said which mode the token was in.

**What changed.** `server/lib/board-token.mjs`, `server/routes.mjs`, `server/server.mjs`,
`server/lib/events.mjs`, `server/collectors/health.mjs`, `web/src/lib/orbit/health.js`;
README "The board's write token" has the full account.

- **M2, acks.** Both ack write routes call the token's check first: before the origin
  rule, before the 10-a-minute limit counts the request, before the body is read. With
  the file there, an ack or un-ack needs `X-Board-Token` or the page on a paired device;
  anything else is a 403 (`an acknowledgement is taken only with the board's write token
  or from a paired device`). `GET /api/acks` stays open. With no file both routes answer
  as before: the dormant test compares twelve answers, and the log lines beside them,
  with a server that has no check at all. A refusal is logged by the board's counter
  under a fixed route name (`/api/acks`, `/api/acks/<key>`, never the key).
- **L1, a replaced token.** The check keeps the last usable token's SHA-256 in memory.
  A different one logs `board: the write token changed (…)` and tells `token-changed`; a
  token that was on and whose file is gone tells `token-off`. Reads are now one at a
  time, in order, so two that overlap can't tell one change twice or backwards.
- **L2, refused writes.** Each refusal's kind (`none`, `wrong`, `broken`) goes to
  `onBoardRefusal`. server.mjs hands both to `events.board(...)`: source `board`, types
  `board-token-changed`, `board-token-off`, `board-write-refused`, fixed words with whole
  numbers and a time. The first of a kind is told at once; later ones are counted in
  memory and told as one event at the notifier's first pass after the hour (`3 more
  writes … refused since HH:MM`), 6 of a kind a day at most. They are counted under
  their own names in the ledger, so they never use a job failure's place in the day's
  30, and a counted refusal writes no file. With the kill switch on they are only
  counted into its "suppressed" line.
- **L3, a hard link.** `nlink > 1` on the open file is `broken` (`it has more than one
  name (a hard link)`), checked before the file is read: 503 for a named token, like
  every other unusable file.
- **L4, the strip.** The health collector asks `boardAuth.view()` on each pass and the
  `health` panel carries `boardToken: { state, why? }`. The page draws a last chip,
  `Board token` `off` (grey), `on` (green) or `broken` (red), with one row of details.
  That minute's look is also what notices a replaced or removed file when no write comes.

**Choices to defend.**

- **Events, not local alerts.** A local alert pushes the owner's phone; these go to the
  lead, who can read the log and decide. They are told at any hour (no push follows).
- **Their own hour and their own six a day**, outside the shared caps: a loop of refused
  writes must not be able to use up the 30 a day that job failures and outages share,
  and must not make more than one event an hour.
- **The count that waits is memory only.** A restart loses it; each refusal's log line is
  still there. Persisting it would mean a file write per refused request.
- **`token-off` only for a token this run saw on,** and nothing on a run's first read:
  the digest is not written to disk (a hash of a weak token on disk invites guessing), so
  a file changed or removed while the server is down shows only as the start's mode line
  and the strip's chip. If that gap matters, a small marker file ("the token was on", no
  hash) would close the off case; not built.
- **`broken` tells no event.** It fails closed, the log says why, the chip turns red, and
  the lead's own write gets a 503 that says so.
- **An un-ack is guarded too** (the brief said both routes), though it only makes an
  alert loud again: one rule for both is simpler to hold than "quieting needs the token,
  un-quieting doesn't".
- **Reads serialized.** A read that hung would now hold every later check; the open is
  `O_NONBLOCK` and a non-regular file is refused before any read, so nothing can hold it.
- **The `board:` prefix on an ack's refusal line.** It is the board token's refusal, and
  one grep (`board: refused`) finds every write the token turned away.

**What it changes for people.** While the token is on, a browser that is not a paired
device (a tailnet device never paired; Ultron's 12-15 L5, §120) can't acknowledge or un-ack:
the form says why. The paired iPhone and iPad ack as before. Every ack in the live log to
date was `by jeff`, from the page; no script acks.

**Not in this repo.**

- The channel's `EVENT_NAMES` (jarvis repo) doesn't know the three new names, so until a
  channel release adds them the lead's tag reads `event="unknown"` with the words intact
  (0.4.10's rule, checked then). The staged 0.4.12 drift guard (`test/e2e/event-names`)
  will want them too, and `BOARD_EVENTS` in events.mjs is where they are listed.
- The lead's style has no line for a `board-*` event. An event is data: a line there
  could say to read `control-room.log` for `board:` lines and tell the owner.
- Unchanged from §71: board-write sends the header, the sandbox's `denyRead` and the
  fence's secret files name the token file, then the file is made (Jeff's go). If a
  script ever acks, it sends the same header.

**Verified.** `cd server && npm test` 2,262 of 2,262 (38 new: 20 in
`test/board-token.test.mjs`, 15 in the new `test/board-events.test.mjs`, 3 in
`test/health-collector.test.mjs`; main is 2,224), also under `TZ=Asia/Tokyo` and
`umask 077`. `cd web && npm test` 429 of 429 (3 new), also under `TZ=Asia/Tokyo`; lint
clean. Mutants over a scratch copy: 175 of 175 caught, with four no-op baselines passing
(the first run left three alive or hanging: a dead `typeof` guard, now removed; a queue
test that did not count its reads; and a listener test that compared a whole request).
On a scratch server (port 8395: temp board, ack store, chat store, device store and token
file, wired as server.mjs wires them) with the branch's page built to a scratch folder,
in headless Chrome, 25 checks: the chip reads off, on and broken with the right tone and
row, last on the strip, and the page doesn't scroll sideways at 390 px; the real
Acknowledge form saves with the token off, shows `Couldn't save: an acknowledgement is
taken only with the board's write token or from a paired device` when the token is on and
the browser unpaired, and saves again once paired (also while the file is broken); a
replaced token, noticed by the health pass alone, makes one `board-token-changed`; a hard
link turns the chip red and its removal makes no second "changed"; removing the file
makes one `board-token-off`; the first refused ack is an event at once and the next one
is told an hour later as `1 more write …`. The live `web/dist` was not touched (its
mtime is unchanged).

**Not verified:** the live server and `server.mjs` itself beyond `node --check` and the
source tests on its wiring; Safari (no WebKit on the mini); a real channel reading the new
event names; the events with the real chat store under load.

**Go-live (after C&P).** One Control Room restart, with no agent runs going, and one web
build for the chip (`cd ~/Projects/claude-control-room/web && npm run build`), in either
order: an old page ignores `boardToken`, and an old server sends none. Until the token
file exists, the only visible change is a grey `Board token off` chip.

## 73. Every program the server starts gets `xcrun_nocache=1` (part of board 434c0ddd, Ultron's H2, 2026-12-03; merged as main 596b668, seen 2026-12-03; live state not checked; Ultron's M1 and lows on it are §75)

**What Ultron found.** `/usr/bin/python3` and `/usr/bin/git` are xcrun's shims, and the
per-user lookup cache that tells a shim which binary to start is a file anything running
as the owner can write, an agent included. `xcrun_nocache=1` makes the shim ignore it.
The server's timed Python programs had the variable (`programEnv`), but the #pepper
poster (`notify.mjs`, discord-post, whose first line is `#!/usr/bin/python3 -I`) ran with
the server's own environment, and so did `claude` (the `/usage` poll and the plan check),
which starts `/usr/bin/git`.

**Checked first.** `xcrun --verbose --find python3` says `lookup resolved in
'<temp>/xcrun_db'` without the variable, and no such line with `xcrun_nocache=1`. The
mini has no `/opt/homebrew/bin/git`, so the git that `claude` finds on the service's
`PATH` is the shim.

**What changed.**

- **`server/lib/child-process.mjs` (new): the one way to start a program.** Its `spawn`
  and `execFile` (callback and promisified) take node's arguments and add the variable to
  the child's environment: over an `env` the caller passes, or over this process's own
  when none is passed. It is the only file under `server/`, `bin/`, `mod/`, `deploy/` and
  `web/src/` that names `node:child_process`; the twelve files that start programs
  changed their import line and nothing else (`notify.mjs`, the collectors `crons`,
  `health`, `plan`, `to-push`, `usage`, and `lib/` `chat-speech`, `chat-verify`,
  `heal-programs`, `heic-convert`, `jarvis-recover`, `vapid-store`). So `security`, `ps`,
  `launchctl`, `plutil`, `say` and `sips` get it too; none is a shim, and one rule with
  no exceptions is the one a test can hold.
- **The poster gets the short environment** (`runPoster`: `env = programEnv()`), like
  the other Python programs, no longer the whole of the service's.
- **The two `claude` launches** pass `noCacheEnv(claudeEnv(env))`: the server's
  environment, updates off, and the variable.
- **`deploy/control-room.plist.example`** sets the variable in `EnvironmentVariables`.
  A second layer only: the wrapper adds it whatever the plist says.

**Choices worth a second look.**

- **A wrapper, not `env:` at each call.** The brief allowed either. A per-site rule holds
  only for the sites that exist; "no other file names `node:child_process`" also holds
  for the next one, and fails a new file loudly.
- **`claude` keeps the whole environment.** It is not a shim and needs what it is given;
  only the variable is added. The poster is a Python script through the shim, so it is
  cut to the short list.
- **`say` and `sips` no longer get a strictly empty environment:** `{ xcrun_nocache: '1' }`.
- **The other variables that move the shim** (`DEVELOPER_DIR`, `SDKROOT`, `TOOLCHAINS`,
  `xcrun_db`) are not stripped by the wrapper. Only the plist could set them in the
  service's environment, and the short environment already drops them for the Python
  programs. Stripping them for `claude` too would be one line in `noCacheEnv`; not done,
  since Ultron's finding is the cache file.

**Cost.** A shim that may not use its cache looks the tool up each time. Measured on the
mini, 15 runs each, nothing else running: `/usr/bin/git --version` a median of 7 ms with
the cache and 25 ms without (worst 132 ms); `/usr/bin/python3 -I -c pass` 27 ms and 44 ms
(worst 151 ms). Under three test suites §60 saw python3 take 0.5 to 1.1 s. The poster
runs on an alert and has six minutes; the `/usage` poll has 120 s and the plan check
30 s, so about 20 ms more for each git that `claude` starts is far from any limit (how
many it starts in one poll was not counted).

**Verified** (2026-12-03, in the worktree and a scratch copy; nothing live touched).
- The full server suite passes, in the local zone and with `TZ=Asia/Tokyo` (counts in
  the 12-03 report). `server/test/child-process.test.mjs` reads `xcrun_nocache=1` back
  from real children (`/usr/bin/env`) started every way `spawn` and `execFile` can be
  called, callback and promisified, with no `env`, an empty one and one that says `0`.
- A mutation run over a scratch copy: 27 rows (two of them the same callback mutant
  respelled) over the wrapper, the poster, the two
  `claude` launches, the guard (a file importing `node:child_process` again, a bin
  script requiring it, the mod naming `node:cluster`) and the plist template, all caught.
- The real discord-post started through `runPoster` with `--dry-run`: it got `HOME
  LOGNAME PATH TMPDIR USER xcrun_nocache` and exited 0; with an unknown agent it exited
  2, its own usage error, so it ran its checks under the short environment.
- `xcrun --verbose --find python3` prints `lookup resolved in` twice without the
  variable and not at all with it.

**Not verified:** the live service; the live plist's `EnvironmentVariables` (the session's
permission check refused a read of `~/Library/LaunchAgents`, so whether it sets any
variable the poster relied on is not known: the dry run above says the poster starts
with the short list); a real `claude -p /usage` with the variable (an agent never starts
`claude`); discord-post's Keychain read and its send under the short environment (the
dry run does neither; the lead's routines run the same script from launchd jobs).

**Go-live (after C&P).** One Control Room restart, with no agent runs going; no web
build. The log's first `usage` pass and the next alert's #pepper copy are the check: a
poster that could not start logs `discord-post failed (...)` or `push: the #pepper copy
of an alert was not sent`. The plist change is optional (README "Run it as a background
service"): it is Vision's file.

## 74. The idle wake-up's weekly gate reads only the all-models limit; a model's own weekly limit is said, never a hold (Jeff, 2026-12-03, through Jarvis; merged as main 596b668 with §73; its silent case now raises an alert, §75)

**Why.** Jeff, 12-03: Opus runs should not stop because the Fable-only weekly limit is
high. The live panel that afternoon read `Weekly · all models` 76% and `Weekly · Fable`
95%, and §29's gate ("every weekly limit under 90%") held the wake-up as `week-high`.

**The rule now** (`idleCheck` in `lib/proactive.mjs`):

- The gate is the weekly limit that covers every model (`ruleFor(label).full ===
  'weekly'`, the same mark the full line uses): under 90% now, or `week-high`.
- A model's own weekly limit never holds the wake-up, at 100% or over either. One at 90%
  or over goes in the wake-up's fields as `models` (`[{ name: 'week (Fable)', pct: 95 }]`,
  the highest first, three at most), and the words say `Fable weekly at 95%: runs on
  other models only.` after the percents. `checkIdle` keeps an entry only with a name in
  ruleFor's shape (never `week (all models)`) and a whole percent from 90 to 1000.
- With no all-models limit read, the answer is `usage-not-current`, whatever the models'
  own limits say (before, one weekly limit of any kind was enough). In the 9,112 readings
  of November and December (to 12-03) the panel always had both lines.
- `week` in the fields and the words is the all-models percent, so the sentence reads
  `Session at 12%; weekly (all models) at 61%.` (it was `weekly limits at most 61%.`).
- The wake-up's log line adds `; week (Fable) at 95% said, not a hold` after the count,
  and the held line for `usage-not-current` ends `no session or all-models weekly percent`.

**Choices worth a second look.**

- **"Runs on other models only", not "Opus runs only".** The server doesn't know which
  model the lead would pick, and the limited model need not be Fable.
- **Fail closed without an all-models reading.** A label that drifted would otherwise
  open the gate at any percent; the held line names the reason.
- **Unchanged:** the limit warnings (a model's weekly limit still warns at 90% and its
  push still goes), the full line (only the all-models limit at 100% says the lead is
  stopped), the proactive check's `week` rule, and the session gate.

**Not in this repo.** The lead's own usage gate (`jarvis/usage_gate.py` in the jarvis
repo) asks at any limit whose label starts with `Weekly` at 90% or over, so with Fable at
95% it still asks before an agent run whatever this wake-up says. That is Jarvis's file.
The lead's style line for the idle event could say what the new sentence means (start
runs on another model); an event is data either way.

**Verified** (2026-12-03, tests and the usage history only; nothing live touched).
- `server/test/proactive-idle.test.mjs`: a model at 95% with all models at 70% makes
  the wake-up (through `idleCheck` and through the whole check with its log line); all
  models at 90% holds it as `week-high`, with the model at 95% or 10%; the 12-03 panel
  (session 9%, all models 76%, Fable 95%) reads `idle`; only a model's own limit, at 0,
  85 or 95%, is `usage-not-current`. The three other proactive test files follow the
  new sentence.
- A mutation run: 33 mutants of `idleCheck`, `checkIdle`, the words and the log line
  (every weekly limit the gate again, `week` the highest again, models unsorted or
  uncapped, a name not anchored, a percent under the step kept, and so on), all caught;
  one more row no longer matched the code and was replaced by "a null entry throws",
  caught.
- The usage history (`server/data/usage-history-2026-11.jsonl` and `-12`, 9,112 readings
  to 2026-12-03): every reading has `Weekly · all models` and `Weekly · Fable`, and 374
  of them (the first 2026-11-13, the last 2026-12-03 19:50Z) had the session under 75%,
  all models under 90% and Fable at 90% or over: about 31 hours of five-minute polls in
  which the old gate held on Fable alone and the new one opens.

**Go-live (after C&P).** The same Control Room restart as §73; no web build. With the
panel as it read on 12-03, the first wake-up comes 5 minutes after the restart's first
pass that finds the board idle (quiet hours and the back-off as before).

## 75. Every program by its absolute path, `claude` alone excepted; the wrapper reads node's call shapes as node does; a wider scan; an alert when the all-models weekly limit is missing (board 6deb4fa8, Ultron's M1 and three lows on §73/§74, 2026-12-03; merged as main 20a923e, seen 2026-12-04; live since the 2026-12-04 restarts; Ultron's six lows on it, and the flake below, are §77)

**What Ultron found (M1).** Three programs were started by bare name, through a `PATH`
whose first two folders this user can write (`~/.local/bin`, `/opt/homebrew/bin`):
`security` in `notify.mjs` (the ntfy topic's Keychain read, so a planted `security`
could forge the topic), and `launchctl list` and `plutil` in `collectors/crons.mjs`.

**What changed.**

- **The three sites** name `/usr/bin/security`, `/bin/launchctl` and `/usr/bin/plutil`
  (a constant at the top of each file).
- **`lib/child-process.mjs` refuses any other program name** before a child starts:
  `checkProgram(file)` passes an absolute path or exactly `claude` (`BY_NAME`), and
  throws a `TypeError` with code `ERR_PROGRAM_NOT_ABSOLUTE` otherwise (`spawn` and the
  callback `execFile` throw, the promisified one rejects, as node does for its own bad
  arguments). Every file that starts programs already named absolute paths but for the
  three above, so nothing live changes behaviour.
- **Call shapes as node reads them** (Ultron's low). The old `shape()` took any
  non-list, non-function value as the options: `execFile(f, 'a b')` ran `f` with no
  arguments and the string's characters copied in as options. Arguments are now read by
  position like node's (an object where the list goes is the options, a function there
  the callback for `execFile`), a string or number where the list goes throws node's
  `ERR_INVALID_ARG_TYPE` naming `"args"`, and options that are not a plain object (a
  class instance, a `Map`, an array, a string) throw it naming `"options"`. A callback
  that is not a function reaches node's own check unchanged.
- **The scan in `test/child-process.test.mjs`** (Ultron's low): reads `.mts` and `.cts`;
  skips `server/test`, `server/data`, `server/todos-history`, `mod/tests` (and
  `node_modules`, `.git`) only at those paths, so a `test`, `data` or `dist` folder made
  anywhere else is read; and fails on `process.binding`, `process._linkedBinding`,
  `process.execve`, `process.dlopen` (dot or quoted-bracket form) and a
  `getBuiltinModule(...)` whose argument is anything but one quoted name. A new test
  scans every file that imports the wrapper for a program named at a call site, a quoted
  name or a `const NAME = '...'` constant (looked up across the sources) as a call's
  first argument, and fails on any that is neither absolute nor `claude`; it also checks
  it sees the known sites (the three above, both `claude` launches, `ps`, `python3`).
- **No all-models weekly limit, told** (Ultron's low on §74). A usage panel with
  `Weekly · ` labels but none of them `Weekly · all models` raises one alert in
  `buildAlerts` (`lib/alerts.mjs`): kind `usage`, key `usage:no-all-models-week`, fixed
  words (`NO_ALL_MODELS_TEXT`), nothing from the panel. The notifier tells a key once
  while it lasts; `usage` is observable when the usage panel is `ok`, so it is forgotten
  once a current reading has the limit again, and kept while the panel can't be read. It
  is a quoted kind (`DISCLOSED_KINDS`, its words are fixed), ntfy's title "Needs
  attention". The page shows it as a plain alert card (chip "Alert"), no web change.

**Choices worth a second look.**

- **A refusal in the wrapper, not only a test.** Ultron asked for a test; a scan of
  call sites can't follow a name through a parameter (`run(say, ...)`, `spawn(file,
  ...)` in `runPoster`, a catalog's `program.file`), the wrapper sees every one. Both are
  there: the scan fails the tests on a bare name written in the source, even on a path no
  test runs; the refusal holds whatever the scan misses. The cost: a future site with a
  bare name fails at run time (the feature errors) rather than starting the wrong
  program.
- **`claude` stays on `PATH`**, as the brief says: it lives where its installer puts it
  (and updates move it). Pinning it would be a config value, not done here.
- **Options must be plain, stricter than node** (node takes any non-array object). That
  is the low's ask; every current caller passes a literal.
- **`process.dlopen` and `_linkedBinding`** are flagged beside Ultron's three: both reach
  native code without `child_process`. The scan is a review aid for code written here,
  not a wall against hostile code (a destructured `const { binding } = process` passes).
- **The alert only for "weekly limits, none for all models"**, as the low says. A panel
  with no weekly line at all also holds the wake-up as `usage-not-current` and raises
  nothing; the parser already fails the whole panel on a limit line whose format drifted
  (`LOOKS_LIKE_LIMIT_RE`), so that case shows as a usage panel error.

**Found, not changed.** `notify.mjs`'s `security find-generic-password` names no keychain
file, so it searches the user's keychain search list; `vapid-store.mjs` names the login
keychain's file on every call for that reason. A keychain added to the search list ahead
of the login one could answer first. Low; a one-line follow-up (pass the login
keychain's path) if wanted. `collectors/crons.mjs` imports `readFile` and never uses it
(oxlint warns; older than this branch).

**Verified** (2026-12-03, in the worktree and a scratch copy; nothing live touched).
- The full server suite: 2283 tests, all pass in the local zone; with `TZ=Asia/Tokyo`
  2282 passed and one failed in `approvals.test.mjs` ("each request logs which paired
  devices had the chat open"), a flake older than this branch: on an export of main
  596b668 that file failed 1 or 2 of 63 in 3 of 12 runs, in both zones (it and "a card
  answered somewhere else closes on the open page"). Web untouched.
- Mutation runs over a scratch copy: 39 rows over the three sites back to bare or
  relative names (quoted and through their constants), `ps` and `PYTHON` bare, every
  part of `checkProgram` and `shape()`, the alert's condition and words, and its
  disclosure, observability and ntfy title: all caught but one, a callback check of my
  own that node's execFile already makes (removed). Then 14 planted files: a `.mts` and a
  `.cts` naming `child_process`, `test`/`data`/`tests`/`dist` folders outside the known
  paths, `process.binding`, `process.execve`, a built `getBuiltinModule` name and a bare
  `osascript` through the wrapper, all caught; a plain `getBuiltinModule('node:fs')`
  passes, as it should.

- The three paths exist on the mini (`/usr/bin/security`, `/bin/launchctl`,
  `/usr/bin/plutil`), and none of the three names is in `~/.local/bin` or
  `/opt/homebrew/bin` today, so the service most likely ran these same binaries before
(the live plist's `PATH` was not read).

**Not verified:** the live service. Nothing new runs on a schedule.

**Go-live (after C&P).** One Control Room restart (server only, no web build). Checks
after it: the crons panel reads as before (launchctl and plutil), and the next alert's
ntfy push still goes (the Keychain read of the topic); a refused name would log the
collector's error with `ERR_PROGRAM_NOT_ABSOLUTE`.

## 76. The old TCP ingest route is gone: the TCP port refuses every ingest post, `PROXY_HEADERS` has its own module, a leftover `ingest` key is ignored with one line (board 4f457fe5, P3; merged as main c1cd973, live since the Control Room restart of 2026-12-04, read in the log; Ultron GO, his four lows are §77)

**The gate, read from `~/Library/Logs/control-room.log` on 2026-12-04 (read only).** The
first start to log `ingest: socket at …; the TCP port takes no ingest posts` was
2026-11-26 02:16:52Z; all 18 starts since then, through 2026-12-04 13:32Z, log the same,
and none logs `ingest.tcp "legacy"`. In that time the log has no `over TCP, the old route`
line and no `ingest: refused` line at all: **0 refusals on the TCP port in the week**
(each start logs a route's first refusal at once, so even one post would show). The last
TCP posts are 2026-11-12 (the hourly line at 16:35Z, 179 taken, before the hooks moved;
one refused crons post at 15:36Z; one proxied crons post on 11-11). No file under
`~/Projects/jarvis` or `~/Library/LaunchAgents` names `8322/api/ingest`.

**What changed.**

- `server/lib/proxy-headers.mjs` (new) holds `PROXY_HEADERS`, now frozen, with the note on
  what Serve adds. `lib/local-alerts.mjs` (`proxyHeaderOf`) and `lib/board-token.mjs`
  (`boardCaller`, a log hint) import it from there; both had imported it from
  `lib/local-caller.mjs`. The board-token user was new since the 11-25 plan.
- `server/lib/local-caller.mjs` deleted. `routes.mjs`: `LEGACY_TCP_ROUTES`,
  `INGEST_TCP_MODES`, `readIngestConfig`, `guardLocal` and the legacy branch go; the TCP
  handler refuses every `INGEST_ROUTES` post unread (403, `Connection: close`, the
  counted `on the TCP port` line). `createHandler` no longer takes `onBlock`, `onExact`,
  `onMoved` or `onIngestTcp` (only the legacy branch used them; the socket's
  `createIngestHandler` still takes the first three).
- `lib/ingest-socket.mjs`: `createLegacyNotice`, `legacyLogLine`, `LEGACY_*` go; new
  `ingestConfigLeftover(config)` and `INGEST_KEY_IGNORED`: any `ingest` key, whatever it
  holds, gives one fixed line, and server.mjs logs it at the start as `config: ingest is
  no longer read: the TCP port takes no ingest posts, whatever it says; the key can go`.
  Not fatal, nothing closed: Jeff's config still has `"ingest": { "tcp": "off" }`. Dead
  to this code, but **keep it until at least 2026-12-18** as the rollback guard (§77,
  Ultron's L2): code from before this reads no key as `"legacy"`.
- `server.mjs`: `ingestOk = () => ingestSocket.check()` (what `"off"` ran all week); the
  start line keeps its words; the ntfy title `ingestLegacy` and its `sendAlert` go.
- `deploy/swap-needs-you-hooks.py` and `server/test/swap-needs-you-hooks.test.mjs`
  deleted (the one-shot migration, done 11-12; my pick on 11-25, taken). The frozen
  hook helper stays for `add-needs-you-matching.py`'s test.
- Tests: `ingest-local.test.mjs` became `ingest-tcp.test.mjs` (every ingest route refused
  on TCP under any leftover key, through Serve and from the tailnet too, one log line per
  route, a real-socket run, `PROXY_HEADERS`' contents and freeze, and a scan that the old
  names and `local-caller.mjs` are gone from server.mjs, routes.mjs and lib/). The
  needs-you route tests in `needs-you.test.mjs` now post on `createIngestHandler` and read
  the page on `createHandler`, as server.mjs does; the refusal-count, parity and ntfy
  source tests follow the change. README: "What the ingest endpoints require" and the
  config table.

**Choices worth a second look.** (1) The leftover key logs on `console.log`, not
`console.error` like the config problems: it is not wrong, only dead. (2) I kept the
start line's exact words, so a grep for `takes no ingest posts` keeps working across the
change. (3) `PROXY_HEADERS` frozen: no caller mutates it; a test pins it.

**Verified** (2026-12-04, worktree `~/Projects/.worktrees/ccr-tcp-remove`; nothing live
touched). Full server suite: 2275 tests, all pass, local zone and `TZ=Asia/Tokyo` (main
had 2283: the legacy notice, swap-script and loopback-guard tests went, new TCP and
leftover-key tests came). Main's baseline failed one test on its first run and passed on
two reruns (the known `approvals.test.mjs` flake, §75). Mutations over a scratch copy: 11
of 11 caught (needs-you let through on TCP, the leftover line never written, written with
the value, written only for an object, `ingestOk` that lets a dead socket pass, the
server's leftover line or start words changed, `PROXY_HEADERS` unfrozen or short of
`via`, an old wiring name back in server.mjs, `onMoved` off the socket's handler). Web
untouched.

**Go-live (after C&P).** One Control Room restart (server only, no web build). After it,
the start says `config: ingest is no longer read: …` once and `ingest: socket at …; the
TCP port takes no ingest posts`; from the mini, `curl -s -o /dev/null -w '%{http_code}' -X
POST http://127.0.0.1:8322/api/ingest/needs-you -H 'Content-Type: application/json' -d
'{}'` answers 403 (it answered 403 under `"off"` too), and Needs you still opens and
clears from the hooks over the socket.

**Went live** at the 2026-12-04 14:41:59Z restart (both start lines in the log). One
refused post followed at 14:42:10Z (`/api/ingest/needs-you`, from this machine), most
likely that curl check; none since, as of 2026-12-05.

## 77. The 12-03/12-04 lows bundle: the usage alert on the gate's own reading with a kind of its own, no shell, a wider loader scan, the topic from the login Keychain, `.claude/` ignored, the approvals flake, and the TCP refusal told (board 01c73164, P3; Ultron's lows on §75 and §76; merged as main 14d5983, 2026-12-05; built on `jos/lows-1205`; live at the next Control Room restart)

**What changed.**

- **The usage alert is the gate's own condition** (§75's L1). New `server/lib/usage-gate.mjs`:
  `readGate(usage)` is how the idle gate reads the panel (`not-read`, `no-session`,
  `no-all-models`, `ok` with session, all-models and the models' own), and
  `lib/proactive.mjs` `idleCheck` now calls it instead of reading the limits itself
  (same states, same order). `gateAlert(usage)` raises the alert from that same reading,
  so it is raised exactly when the gate holds on a panel read this pass, a test holds
  that across ten panels. New: a panel with a session line and no weekly line at all is
  told (`usage:no-all-models-week`, the key told before, so a live one is not told
  again), and so is one with no session line (`usage:no-session`; a renamed "Current
  session" line is dropped as silently as a renamed week). Not raised while the panel is
  not current (its own error says so).
- **Its own kind** (§75's L3): `usage-gate`. `lib/push-alerts.mjs` no longer discloses
  kind `usage`; an alert of kind `usage-gate` goes out as `GATE_WORDS[key]` (frozen, fixed
  words), never its own text, and only for its two keys; anything else of that kind, or
  of the old `usage` kind, is counted ("1 item needs attention").
- `lib/alerts.mjs`: a null entry or a non-array list in the usage limits no longer
  throws (it would have taken every alert down; my 12-03 note).
- **No shell** (§75's L2): `lib/child-process.mjs` refuses a truthy `shell` (own or
  inherited) with `ERR_SHELL_REFUSED` in all three call forms, before any child starts.
  Node 26 itself refuses a number for `shell` and ignores an inherited one (it copies
  options onto a null prototype), so the first draft's `shell: false` in every copy was
  an equivalent mutant and went.
- **Loader scan** (§75's L4): `test/child-process.test.mjs` fails on `import(` given
  anything but one plain quoted name, and on `createRequire` in any form. An empty
  `import()` (prose in a comment) and `import.meta` pass. No file in the tree uses
  either today. The scan's `QUOTED_FIRST` still needs a literal `[` after a quoted
  program name (Ultron noted it; not in the brief; the run-time refusal is the guard).
- **The ntfy topic from the login Keychain** (§75's L5): `notify.mjs` `getTopic` names
  `~/Library/Keychains/login.keychain-db` (vapid-store's `LOGIN_KEYCHAIN`) as the last
  argument; `run(file, args)` is now the seam, so a test sees the arguments. Live effect:
  none today, since no `ntfy-topic` item exists in any keychain on the mini (looked up by
  attributes, no secret read), so ntfy stays off as before. README's one-time setup line
  now names the login Keychain.
- **`.gitignore` has `.claude/`** (§75's L6, §76's L4), with a `git check-ignore` test.
  The two 11-11 worktrees under the main checkout's `.claude/worktrees/` are already gone
  (the folder is empty since 2026-12-04 09:42); their branches `jos/polish` and
  `jos/events` remain, both merged into main. Removing the empty folder and the branches
  is a delete: listed for Jeff, not done.
- **The approvals.test flake** (§75): `each request logs which paired devices had the
  chat open` (and its neighbour `a card answered somewhere else closes on the open page`)
  slept a fixed 60 ms for the page streams to join before opening a request. Under load
  the stream joined later, and the request opened "with no page open". `pageStream` now
  has `.opened`, settled by the stream's first bytes (the server joins the stream in the
  same tick it writes them), and both tests await it. Shown on a `git archive` of main
  with a 100 ms delay put in the stream route: the old tests fail with the 12-03 message,
  the new ones pass.
- **A refused TCP ingest post is told** (§76's L1): new `server/lib/ingest-refusal-alert.mjs`,
  one alert a day at most (from the first, per process), fixed words naming the route
  (checked against `INGEST_ROUTES`) and whether a proxy brought it; #pepper the words,
  ntfy the new title "Ingest post refused". `routes.mjs` hands each refusal to
  `onIngestRefusal({ route, proxied })`, not awaited, a failure logged once until one
  works; `server.mjs` wires it (a source test holds the line).
- **A proxied refusal has its own reason** (§76's L3): `on the TCP port through a proxy
  (it carried <header name>; …)`, counted apart from `on the TCP port`. A tailnet
  address with no proxy header reads as this machine (Serve always adds one).
- **The `ingest` key is the rollback guard** (§76's L2): README ("What the ingest
  endpoints require" and the config table) and §76 now say keep `"ingest": { "tcp":
  "off" }` until at least 2026-12-18; code from before §76 reads no key as `"legacy"`.
  Nothing deleted.
- Tests: `test/helpers/real-panel.mjs` adds a real panel's session and all-models lines
  (at 1%, only when a test gave none) to the usage fixtures of alerts, notifier,
  notifier-limit, notifier-limit-full, limit-early-reset, limit-hardening, collectors and
  acks, so the new alert stays out of tests about other things. One notifier-limit case
  ("a debt whose key is still told is kept") now reads the week at 50%: the filler's 1%
  would read as a reset and forget the key.

**Found, not changed.** `~/.claude/settings.json.bak-20261112-110534` (Ultron's named
backup) no longer exists. Two older ones still post the hooks to the TCP port, five hooks
each: `~/.claude/settings.json.bak-20261111-165651` and `…-20261111-203047` (counted with
`grep -c`, nothing else read). Restoring either now raises the new alert; deleting them is
Vision's, with Jeff's OK.

**Verified** (2026-12-05, worktree `~/Projects/.worktrees/ccr-lows-1205`; nothing live
touched, no server started). Server suite 2288 tests, all pass, local zone and
`TZ=Asia/Tokyo` (main 2275); web suite 429, all pass. Mutations over a scratch copy: 49
rows, 44 caught on the first pass; of the five missed, the `shell: false` copy was
equivalent (removed), the truthy rule replaced the first draft's and its four variants
are caught, the failure-flag reset got a test and is caught, the scan line removed on a
clean tree is equivalent (four planted files, in server/lib, bin, mod and web/src, are
caught), and a plain quoted `import('./x.mjs')` passes as meant. approvals.test: 12 runs
beside a full-suite run each, alternating UTC and New York: 63 of 63 every time, and all
12 full suites beside them passed 2288 of 2288 (main failed it in 3 of 12 on 12-03).

**Go-live (after C&P).** One Control Room restart (server only, no web build). After it:
the start lines as before (and still the one `config: ingest is no longer read` line,
expected until the key goes after 2026-12-18); the usage panel's alert strip unchanged
(a real panel has both lines); a `curl` POST to the TCP needs-you route still answers
403, and now also posts one #pepper alert ("The Control Room's TCP port refused a post
to /api/ingest/needs-you from this machine. …"), so make that check once and expect the
post.

## 78. The Control Room lows bundle (board c2bbb2a1, P3, 21 items folded in on 12-02; and board 8ba7011b, which had landed; merged as main 627d888, 2026-12-05; built on `jos/lows2-1205`; live at the next Control Room restart; Ultron GO, his nine lows are §79)

Built in the worktree `~/Projects/.worktrees/ccr-lows2-1205` (it can go once Jarvis
confirms). Server, page
and mod. Fifteen of the bundle's twenty-one are built or closed here, one was already
done, and five are left with the reason each (the table at the end). Board 8ba7011b
("Control Room lows staged on jos/lows-1126") needed nothing: that branch is main acdcef6
since 2026-11-26 (0 commits ahead of main, 25 behind) and has been in every server
started since; §53's header says so now.

**What changed, item by item.**

- **c7831a40, a local alert never taken is no duplicate** (Ultron's 11-28 L1 on §66).
  `lib/local-alerts.mjs`'s duplicate check now asks `before.takenAt !== null` itself.
  `m - null` is `m`, under ten minutes for the first ten minutes of a monotonic clock that
  starts at 0, and only the reached count stood between that and a "duplicate" answer.
  One test with a clock that starts at 0. (Dropping the guard alone changes nothing a
  test can see, since an entry never taken has no push that reached anyone: said, not
  hidden.)
- **5057beb8, the live agents panel** (Ultron's 11-13 L1-L5).
  L1: `taskLine` (`lib/agent-work.mjs`; the briefs' lines and the health panel's job
  reasons) cleans with the one-line set of `lib/hidden-chars.mjs`, not a list of its own:
  a control or a line or paragraph separator becomes a space, every other hidden
  character (zero-width, tag block, variation selectors, soft hyphen, lone surrogate)
  goes with no gap. One visible change: a direction mark between two words used to
  become a space and now joins them, since none was written there.
  L2: a line dated more than 5 minutes ahead (`FUTURE_MAX_MS`) is no time: not a
  request (its tokens and model go with it), not a last line, not a background child's
  start. One request dated next year used to keep a run live until next year.
  L3: the comment that the panel "says no more than Latest runs" now says what is true:
  of each run, no more; which runs, more (every session's live subagents), kept as built.
  L4: past the 20-row cap, the runs in the lead's session and the roster's agents' come
  before another session's helpers, and the list stays newest first.
  L5: no absolute path in the `sessions` panel. New `lib/path-id.mjs`: a recent
  session's `id`, and each entry of `unreadablePaths` and `unavailableRoots`, is the hash
  the live rows already use (the first 16 hex digits of the path's SHA-256; the lead
  recomputes it to find a run, so it must never change). The page and the mod read those
  lists only by length, so a page built before this is unaffected. The paths go to the
  service log instead, once each time the set changes (`sessions: N transcript roots or
  paths could not be read …`, each shown through the one-line guard). `unavailableRoots`
  was not on Ultron's list; it carried the same home path, so it is hashed too.
- **aa99cb32, a loopback Host through a proxy** (Vision and Ultron, 11-29).
  `lib/host-guard.mjs`: a request whose `Host` is `127.0.0.1:<port>` or `localhost:<port>`
  and that carries any header a proxy adds (`lib/proxy-headers.mjs`) is treated as an
  unlisted `Host`: one log line for each header name, and 421 under `hostCheck: "enforce"`
  (the live setting, since the chat needs it). The Serve name with its headers passes as
  before. README, "The Host check". This is defence in depth: a relay that adds no
  header still passes.
- **be178c63 and 01c44f6a, the board token** (Ultron's 12-02 B-L1, B-L3, B-L4).
  B-L1: a file that can't be used is an event, `board-token-broken`, each time it turns
  unusable or unusable for another reason, the first read of a run included. The README
  now says a hard link means rotate the token.
  B-L4 / 01c44f6a: a marker, `<token file>.was-on` (0600), holds which file was on (inode
  number and two times; no hash, no length), so a start can tell the file removed
  (`token-off-down`, sent as `board-token-off`) or written (`token-written-down`, sent as
  `board-token-changed`, in words that don't claim the token changed) while the server
  was down. The start's read comes before the events exist, so what it tells waits in a
  short list (`lib/board-told.mjs`) and goes once they do. Dormant servers write nothing.
  B-L3: the test that failed now and then was a real race, not only a test's. A writer
  that asks for `Connection: close` had the socket closed right behind an early 403
  while its 800 KB body was still going; one slow to read got EPIPE and no answer (2 of
  300 with a writer 30 ms slow on main; 0 of 300 here, same script). A refusal of a
  write whose length is declared and within the cap now reads the body to its end,
  keeping none, then answers (`dropBody` in `routes.mjs`; 5 s at most).
- **d5aaa1cf and 237a2e15 L3, the card watch** (Ultron's 11-27 lows on §56).
  d5aaa1cf: the minute pass asks "no thread found" again at every pass instead of keeping
  the first answer, so a session that becomes current after a card's first pass can still
  give the card its thread (`lib/answered-elsewhere.mjs`). Its second half, "hold every
  card while more than one lead session is current", is **not built**: see below.
  237a2e15 L3: the watch looks at a session's folder and its `subagents` folder before it
  lists them and holds on one that is a link or a file; and a transcript in the lead's
  project folder that the pass has not read and that is no plain file holds every card,
  whatever its age.
- **3e5ab5f8, the Alerts tile reads the merged waits** (page). With `approvalWaits` in the
  payload, Needs you's approval cards come from it (`okCard`, `alertCards` in
  `web/src/lib/orbit/waiting.js`), one a prompt, and say where to answer from the wait's
  `chat`. A server from before `approvalWaits` leaves the tile on `needsYou`.
- **2b012916, a run stuck on a card is at risk** (server and page). `runsAtRisk` takes
  the page's approval waits: one with a row is a run, added by name when it has left the
  live list, and the sheet says "Ultron (waiting on your OK 9 h 00 min)". Its id must be
  confirmed like any run's.
- **e4ff133c, this repo's half.** `data/approval-waits.json` says for each wait whether
  the Chat tab can take the answer now (`card`, the reminder push's own test). The file's
  version stays 1; the answer watch reads the fields it knows (checked in the lead's
  repo, read only) and does not read `card` yet: that half is the lead's repo's.
- **3d59b66b, the mod's "acked".** A failing job with an ack on its row says "Failed · 1 ·
  acked", the Crons heading "1 failing (1 acked)", the text summary "nightly (acked)".
- **2228df3c, the mod and the write token.** The pane never reads the token file (the
  file is kept from every program but the lead's write tool, and a pane is in every
  session), so with the token on its To-dos tab is read-only: the list, a line saying
  why, no actions, no fields, no add form. It knows from the health panel's `boardToken`
  (`on` or `broken`), or from a write refused in the token's words. mod/README.md, "To-do
  writes".
- **6c783368 and c879594c, two stale lines here.** §18 names channel 0.4.10 for the idle
  event's name; §62 says the clear's callers are written (read in the lead's repo on
  12-05). The headers of §50-§53, §61, §63-§66 and §77 said "staged" for branches that
  are on main; each now names its merge.
- **Found on the way, fixed.** `lib/chat-devices.mjs` (`cleanName`'s pattern) held four
  direction characters typed as themselves, and `lib/chat-catchup.mjs` the line and
  paragraph separators: invisible in the source. Both are built from code points now;
  what they match is unchanged (chat and catch-up tests as before). `test/chat.test.mjs`
  lines 305-306 still held two as test data; §79 builds those from code points too.

**Choices to defend.**
(1) L5 sends hashes, not a bare count: the page, the mod and the restart warning all
read `.length`, so a list of hashes changes nothing for a page built earlier, and a
number would have dropped the page's "some transcripts could not be read" note until its
next build. (2) The proxy rule follows `hostCheck`, with no setting of its own: under
"log" it only logs, as the allowlist did for its first day. Live is "enforce", so the
rule refuses from the restart, with no log-only day of its own. What says that is safe:
the page's writes already prove which `Host` Serve hands on. A write from the page
passes the same-origin rule only when its `Origin`'s host equals the request's `Host`
(`isCrossOrigin` in `routes.mjs`), and the log has acks made on the page through Serve
(`ack: … by jeff`, 2026-11-20 and 11-28), so the page arrives as the Serve name, never
as a loopback one. And no local caller sends a proxy's headers (the watchdog, the mod,
the lead's write tool, curl; the lead's channel tests build their own guard without the
loopback set, so they are untouched). If it ever misfires, `hostCheck: "log"` is the
switch that turns both rules to logging, at the cost of the chat, which needs "enforce".
(3) `token-broken` is told at the first read too, and for a file that was never on: a
token file that exists and can't be used was meant to be on. (4) The marker holds the
file's identity, so a rewrite while down is told as "written", never as "changed"; the
written time is in it beside the change time although the second covers the first (kept
as what `ls -l` shows). (5) The drain waits on the writer for at most 5 s and reads at
most the route's own cap, both of which the route would have spent on an allowed write.
(6) The mod is read-only rather than given the token: the token's whole point is that
one tool holds it. (7) A waiting run's name on the Restart sheet is the wait's roster
name, checked again as plain words; "a subagent" is "subagent" there.

**Not built, and why** (each stays on the board).

| Item | Why not here |
|---|---|
| 11f65441 and 237a2e15 L2 (the lead's sessions by live pid) | `~/.claude/sessions/<pid>.json` is there on 2.1.332 (read 12-05: `pid`, `sessionId`, `name`, `procStart`, `status`, `updatedAt`; never the `.key` beside it). Whether `sessionId` follows a `/clear` is still unseen, and a rule that drops a session from "current" on a wrong answer closes cards early. One `/clear` on a session that can afford it settles it (Jeff). |
| d5aaa1cf's watch half | "More than one lead session current" by today's meaning (written since the hello) does not cover the proven case: there the card's own session has written nothing since the hello. It needs the pid file. A way that does not wait on the `/clear` answer: use the pid file only to **add** holds (hold every card while a live lead process's session is not among the current ones, or more than one lead process is live). A hold is always the safe side, whatever `/clear` does. For Ultron to read before it is built. |
| 2804029b and f4946829 (an open call holds only if it can be the card's) | The relayed preview is a lossy rendering (§58), so "can't produce the preview" can only be decided safely for a Bash card that has its exact command (`p.exact`): an open Bash call whose `input.command` is another text is not the card's. That needs the parser's `openTools` to carry a digest of the command (the watch's own reads can, a seed can't), the minute pass to use it too, and a replay over real transcripts. A design read first; the card watch is where a wrong rule froze the lead on 11-26. |
| 9ad847ce (a restored card drawn from the transcript's input) | The same parser change, and it reads tool input into a card. After the item above. |
| 0d6ff782 (limit steps in config) | "If Jeff wants other numbers." Nobody has asked for other numbers. |
| 9ac75537 (the pace line in the mod and Safari) | The mod's words are held by `mod/tests/model.test.ts` ("… at the last 24 h rate"); the mod harness is not mine to run (below). Safari is Jeff's device. |
| dcd87ee0, and e4ff133c's reading half | The lead's repo (`watch.py`, `login_watch.py`, `answer_watch.py`). |

**Not verified.**
- `mod/tests/control-room.test.ts` gained five tests and `fixtures.ts` a `putError` option,
  and **I could not run them**: the agent fence refuses `claude plugin test` to a subagent.
  The same rules are checked outside the harness by `server/test/mod-lows.test.mjs` (the
  pane drawn with plain element constructors; `register.js`'s two steps read from its
  source). Run `claude plugin test` in the worktree's `mod/` before C&P: a merge is the
  mod's go-live.
- No server was started and nothing live was touched; the proxy rule, the marker and the
  drain are proven on handlers and temp folders, not on the running service.
- The page changes are in `src/lib/orbit` logic with tests; no headless look at the tile
  or the sheet was made.

**Verified** (2026-12-05, in the worktree; nothing live touched, no server started).
- `cd server && npm test`: 2,339 of 2,339 (main 2,288; 51 new), the same under
  `TZ=Asia/Tokyo` and under `umask 077`. `cd web && npm test`: 432 of 432 (main 429), the
  same under `TZ=Asia/Tokyo`. Run again after the last change.
- Mutations over a scratch copy, one exact replacement each, every test file's no-op
  baseline passing: 116, of which 115 caught. The one missed is the `takenAt` guard
  dropped alone, equivalent while the reached count stands (the first bullet above);
  dropping both is caught. Not run: `dropBody` without its `close` listener (its mutant
  hangs the test until the runner's limit) and the marker's written-time comparison (the
  change time covers it). The first pass read two local-alerts mutants as caught because
  the copy had no `NEXT.md` and that file's baseline failed; they were run again on a
  copy that has it.
- The refused-write race, by a script (refused 800 KB PUTs with a wrong token from a
  `Connection: close` writer that spins 30 ms after sending): main lost the answer in 2
  of 300 and 125 of 1,000 (EPIPE or ECONNRESET, no status; the rate swings with what else
  the machine does), this branch in 0 of 300 and 0 of 1,000.
- `test/board-token.test.mjs` 12 times beside a full-suite run each, alternating UTC and
  New York: 68 of 68 every time, and the 12 suites beside them 2,339 of 2,339. (Main's
  file also passed 12 of 12 that way: the flake did not show in 12 runs, which is why the
  script above was written.)
- `oxlint` on the changed files: clean. The page builds (`vite build` to a scratch
  folder; the live `web/dist/index.html`'s time did not move).
- A scan of `server`, `web/src`, `web/test` and `mod/hooks` for hidden characters: none
  left in `server/lib`; tests hold emoji joiners and the two data lines named above.

**Go-live (after C&P).** `claude plugin test` in `mod/` first (above). Then one Control
Room restart, with no agent runs going, and one web build (`cd web && npm run build`), in
either order: a page built before this reads the new server as it read the old (the
hashed lists by length, `waiting` ignored), and the new page reads an old server's
payload as before. After the restart, in the log: the start lines as before; no
`board:` marker line (no token file, so no marker); a `host: refused a request for a
loopback Host …` line only if something sends one. One check changes: a request through
Serve with `-H 'Host: 127.0.0.1:8322'` added now answers 421, not 403. The mod is live at
the merge itself (a session reloads its hooks when a file changes).

## 79. Ultron's nine 12-05 lows on §78, the board's size against its cap, and two characters in a test (board d057ed73, P3; merged as main db0e069, seen 2026-12-06, Ultron GO; built on `jos/lows3-1206`; live at the next restart, not checked; Ultron's six 12-06 lows on it are built in §105)

Worktree `~/Projects/.worktrees/ccr-lows3-1206` (can go once Jarvis confirms). Server
only: no page file and no mod file changed. Ultron's GO on `jos/lows2-1205` (§78, main
627d888) left nine lows, 0 high and 0 medium. All nine are built here, with the two
other things board d057ed73 names that needed no design first.

**What changed, low by low** (L1 to L9 are his labels).

- **L1, a refused tunnel request is told, and has its own count.** `lib/host-guard.mjs`
  keeps the proxy lines in a set of their own, keyed by a header's name (one of a fixed
  list, so the list is their bound): 20 made-up Hosts no longer use up the lines a
  tunnel's first request would have had. Each such request is handed to `onProxied`, and
  `lib/tunnel-alert.mjs` makes one alert a day of it for each kind (a loopback Host with
  a proxy's header; a Funnel request): #pepper the fixed words with the header's name,
  ntfy the new fixed title `Proxied request on the local port`. Never a header's value,
  a Host, an address or a path. The guard waits for none of it.
- **L2, a longer header list, and a Funnel rule.** `lib/proxy-headers.mjs` names 27
  headers (11 before): his six (`cf-connecting-ip`, `cf-ray`, `cdn-loop`,
  `x-forwarded-port`, `x-forwarded-server`, `true-client-ip`) and ten of the same kind
  (`cf-visitor`, `cf-ipcountry`, `x-forwarded-scheme`, `x-forwarded-ssl`,
  `x-original-forwarded-for`, `x-original-host`, `x-client-ip`, `fly-client-ip`,
  `fastly-client-ip`, `x-envoy-external-address`). A request that carries
  `tailscale-funnel-request` is refused with 421 under `hostCheck: "enforce"` whatever
  its Host, with a line and an alert of its own; under `"log"` it is logged and served.
  The list also feeds the local-alert routes and the board refusal's log hint, which
  get the longer list with it.
- **L3, no path in a failed panel's error.** `cache.mjs`'s `fail`, which every
  collector's error passes, keeps the text through `lib/page-error.mjs`: anything that
  reads as a path becomes `(a path)`, on one line, 300 characters at most. The sessions
  collector's own throw is fixed words, with the roots in `logDetail`. The whole text
  goes to the service log from `collectors/registry.mjs`, only when the page did not get
  it whole: the same text once an hour, six lines an hour a collector. README,
  Architecture.
- **L4, the two "could not read" lists are salted.** `pathIds(list, salt)` in
  `lib/path-id.mjs`; `server.mjs` makes 16 random bytes at the start and keeps them
  nowhere. A row's id and a recent session's id are not salted (the lead recomputes the
  row's).
- **L5, a run a card names with no row makes the Restart sheet's list not known.**
  `runsAtRisk` (`lib/jarvis-recover.mjs`): a wait in the lead's session with `run` set
  and no row. The sheet then asks for the "could not be seen" confirm.
- **L6, a standing hold on the fast close is told.** `lib/card-watch.mjs`: a link or a
  special file where a session folder, a subagents folder or a transcript of the lead's
  should be, seen at two looks five minutes or more apart with none between that found
  it gone, calls `onHeld` once; `createHoldAlert` makes one alert a day of it (#pepper
  fixed words with whole minutes; ntfy `Approval cards closing slowly`, low priority).
  The watch also answers `held()`. Not in the health panel: that would be a page change
  for a state that should never last.
- **L7, a line dated ahead is no time for the threads either.** `threadTimes`
  (`lib/approval-wait.mjs`), `runIds` and `endedThreads` (`lib/live-agents.mjs`) pass
  over anything dated more than `FUTURE_MAX_MS` (5 minutes) past the sessions pass's own
  clock. `endedThreads` was not on his list; a stop dated next year put a thread past
  its card the same way, so it has the rule too.
- **L8, a marker that can't be kept is an event while a token is on.** `marker-failed`
  in `lib/board-token.mjs`, once a spell, told under the name `board-token-broken`
  (`lib/events.mjs`), in its own words. The two false tellings he lists (a marker
  planted while the token is off; one edited while the server runs) are accepted and
  written down in the module and the README: each needs a write inside the 0700 state
  folder, and each costs one event, never a wrong answer to a write.
- **L9, at most four refused writes wait on their bodies at once.** `routes.mjs`,
  `REFUSED_DRAINS_MAX`; a fifth is answered at once. The stale comment on the guard is
  rewritten.
- **The board's size is measured as the cap measures it** (from the board item, not
  Ultron's list). The `board` panel's `bytes` is now `bodySize()` (`todos.mjs`): the
  list as compact JSON, which is what the page and the lead's write tool send. It was
  the indented file's length, some 6% more, so on 2026-12-05 the alert said 102% of a
  cap the board still fitted under (96%). Read from the file, never through the board's
  own read (which can seed a missing board); one stat a minute, one read when the file
  changed.
- **The two direction characters in `test/chat.test.mjs`** (lines 305-306) are built
  from their code points. The file's three remaining hidden characters are emoji
  joiners inside emoji, which is what those tests are about.

**Choices to defend.**
(1) The tunnel alert goes to #pepper and ntfy, not to the lead as an event: a new event
name would read `event="unknown"` in the lead's channel until a channel release, and
this alert is for the owner. (2) The Funnel rule has no setting of its own and no
log-only day: it follows `hostCheck`, live is "enforce", and nothing here uses Funnel
(the Serve status Ultron read on 12-05 shows one handler, a proxy). If Funnel were ever
wanted, the rule would have to go first. (3) The longer header list also tightens the
local-alert routes; no local caller sends any of the 27 (the list's test names what a
local program and a browser do send, and none is on it). (4) L3 cleans by pattern, at
the one choke point, and keeps the words, where Ultron's note said "fixed words": a
panel's error is how the page says why it is unavailable (a timed-out `/usage`, a
missing sign-in), and fixed words for every collector would lose that. The one error he
named is fixed words. What a pattern can miss: a bare path with a space in it is cut at
the space, and its tail stays. (5) L5 holds only for the lead's session (`who` is the
lead's roster name). A wait in a session with no name yet is left out, as before: the
live list's own `unplaced` count covers a fresh session's runs. (6) L6's "five minutes"
is between two looks, and a look happens only while a card is open: a link that sits
through an hour with no card is told at the first card after it, not before. (7) L8
tells under an existing event name, so the lead's channel needs only the one name it
already lacks. (8) L9's cap is per handler, four: the writers the wait is for come one
at a time.

**Not built** (each stays on the board, in d057ed73).

| Item | Why not here |
|---|---|
| 11f65441 and 237a2e15 L2, d5aaa1cf's watch half | As in §78: one observed `/clear`, or Ultron's read of the holds-only design. His 12-05 answer: acceptable in principle, if the hold lapses when the process is gone and checks `procStart`. Not built before he reads a design. |
| 2804029b, f4946829, 9ad847ce | The parser change and a replay over real transcripts (§78). |
| 0d6ff782, 9ac75537 | Nobody asked for other limit steps; the pace line is Safari's and the mod harness's. |
| The lead's channel learns `board-token-broken`; `answer_watch.py` reads the file's `card` field | The lead's repo. The channel's `EVENT_NAMES` needs `board-token-broken` (it already lacks it since §78; the marker's event uses the same name). `answer_watch.py` can read `card` (true: the Chat tab can take the answer now) from each wait in `data/approval-waits.json` to pick its words; the file's version is still 1. |

**Not verified.**
- No server was started and nothing live was touched. The Funnel rule, the alerts, the
  salt and the drain cap are proven on handlers and temp folders, not on the running
  service.
- Which `Host` and headers Tailscale Serve puts on the wire was not captured (Ultron's
  12-05 note stands: inferred from the code and the daily chat use).
- The mod harness (`claude plugin test` in `mod/`, 75 tests by its README) was not run:
  the agent fence refuses it to a subagent, as on 12-05. No file under `mod/` changed
  here, so its result is main's; `server/test/mod-lows.test.mjs`, which draws the pane
  outside the harness, passes in the server suite. Jarvis can run it in the worktree.
- The service log's mode (0644, Ultron's L3 note) is the LaunchAgent's, not this
  repo's: the paths now go there on a failure, as the unreadable ones have since §78.

**Verified** (2026-12-06, in the worktree).
- `cd server && npm test`: 2,373 of 2,373 (main 2,339; 34 new), the same under
  `TZ=Asia/Tokyo` and under `umask 077`. `cd web && npm test`: 432 of 432, the same
  under `TZ=Asia/Tokyo` (no page file changed). Run after the last code change.
- Mutations over a scratch copy, one exact replacement each, every one of the 17 test
  files' no-op baselines passing: 115, all 115 caught. Not run, as equivalent: the
  guard's `typeof onProxied` check alone (the call sits in a `try`), and cleaning after
  the cut in `pageErrorText` (either order leaves no path).
- Over real sockets, a scratch server on 127.0.0.1:8399 with the guard and the alert
  and nothing else (allowlist `mini.example.ts.net`, enforce): a plain local request
  200; `X-Forwarded-For` on the loopback Host 421, one log line, one alert; `CF-Ray`
  421, its own line, no second alert; the Serve name with Serve's headers 200; the same
  with `Tailscale-Funnel-Request` 421, a line and an alert of its own; an unlisted Host
  421. Stopped by its own pid; nothing left listening.
- Read-only, on the live server: no panel carries an error now, so the cleaning shows
  nothing there today; and the board (below).
- `node --check server/server.mjs`, and every name it imports from the modules touched
  here is exported. `oxlint` on the changed files: the eight warnings it prints are
  main's (the same eight there), none new. A scan of the changed and new code files for
  hidden characters: none but the three emoji joiners in `test/chat.test.mjs`.

**Found on the way, for Jarvis and Jeff** (not this branch's to fix). The live board,
read 2026-12-06 by GET: 1,081 items (260 open, 821 done), 1,025,681 bytes as a body,
which is **97.8% of the 1 MiB save cap, about 22 KB of room**; the file is 1,090,990
(104% by the old measure). A PUT past the cap is refused whole. The archive is on at 30
days; §52's open choice stands (archive at 14 days, or raise the cap), and it is close.

**Go-live (after C&P).** One Control Room restart, with no agent runs going; no web
build. It also brings §78 live if that restart has not happened yet. After it, in the
log: the start lines as before, and nothing new unless something happens (`host: …
Tailscale Funnel …`, `collector: … failed, and the page got its error without the paths
…`, `card-watch: …`). Three harmless checks, the first two Ultron's from §78:
`curl http://127.0.0.1:8322/api/health` answers 200; the same with
`-H 'X-Forwarded-For: 192.0.2.1'` answers 421, and now also posts one #pepper alert
("refused a request for its loopback Host …"), so say so before running it; and the
board alert's percent is about six points lower than before (the panel now measures
the body: 98% today where the old measure said 104%).

## 80. What Jeff sees says JarvisOS, not Control Room (board f9b7235a; Jeff 12-02 and 12-06; merged as main b4ab5df, Ultron GO; web built and server restarted 2026-12-06, live)

README "The name on the page" has the rule; this is what moved and what didn't. The
leftovers in (b) and (c) below are §81.

**Renamed** (shown text only): the tab title (`Board · JarvisOS` and so on) and the
header's h1 (`OrbitApp.jsx`), the crash page's h1, `index.html`'s `<title>` and
`apple-mobile-web-app-title`, the manifest's `name` and `short_name`, the owner on alert
and heal cards (`Waiting.jsx`), the restart card (**Restart the JarvisOS server (N
merges)**), the restart sheet's "can't see the runs" words (`recover.js` and the 409 in
`lib/jarvis-recover.mjs`), the restored-card line, and on the server every alert's title
(`server.mjs` x6, `lib/push-alerts.mjs` x5, `notify.mjs`, the notifier's back line):
Discord's `**JarvisOS**` header, the Web Push title of a limit warning, ntfy's `Title`,
its fallback `JarvisOS alert` and its words `details are in JarvisOS.`; the fixed words of
the tunnel, TCP-refusal, card-watch, board-token, heal and missed-run alerts, the
recover line ("Restart Jarvis in JarvisOS (Face ID)"), the recover event line, the
local-alert fallback body, the approval reasons ("JarvisOS's own code", "the JarvisOS
config", "JarvisOS's config or data", the lost exact copy), and heal's name for its own
target. A restart is "the JarvisOS server" throughout, so it never reads like
**Restart Jarvis**.

**Kept, and why:** the repo, the launchd label, paths, routes, config keys, the
`restart-control-room` action id, log prefixes (`control room on`, `control room render
failure`), the mod and `/control-room` (out of this brief), and the cut marker `⋯ N code
points cut by the Control Room ⋯`: `lib/approvals.mjs` and the page's `MARKER` read it, and
the jarvis channel's e2e test asserts the server did not add it (renaming would make that
check pass on nothing). `sw.js` had no shown "Control Room" and no cache name (it caches
nothing), so it is unchanged and the installed app updates as usual. The manifest's `id`
stays `/`.

**Not this branch's, for the board:** (a) the health strip's row for the server reads
`Control Room` from the live `server/config.json` (`health.services`, kind `self`); its
key `self:Control Room` is also its alert and ack key (`service:self:Control Room`), so
renaming it there drops any ack on that alert and needs a restart. (b) and (c), the
two-word "Jarvis OS" in the server's shown strings and the mod's and `bin/`'s "Control
Room", are done in §81 (staged). (d) In the jarvis repo, Jarvis's own words that say
Control Room (`jarvis/watch.py` posts "The Control Room is down", `bin/jarvis-recover`
verdicts, `jarvis/usage_gate.py`).

**Checked:** the server suite 2376 of 2376 in local time and in `TZ=Asia/Tokyo` (three
new tests in `test/name-jarvisos.test.mjs`); the web suite 432 of 432; a build to a
scratch `--outDir` (the bundle's only "Control Room" is the kept marker pattern; title,
apple title and manifest read JarvisOS); `oxlint` on the changed page files and the new
test, clean. The guard test against ten mutants in a scratch copy: eight put "Control
Room" back (two server titles, ntfy's header, the h1, the card owner, the manifest, the
`<title>`, the notifier) and one changed the cut marker, all caught; a no-op baseline and
"Control Room" added in a comment survived, as they should. **Not checked:** the page on a
device, or a real push, Discord post or ntfy note.

**Go-live (after C&P):** one web build in the main checkout and one server restart, with
no agent runs going. After it, the next push, ntfy note or #pepper post is titled
JarvisOS. On the iPad and iPhone the home-screen label still reads Control Room until
Jeff removes the icon and adds it again from Safari's Share menu (Add to Home Screen).
Unverified, and worth knowing first: iOS keeps a home-screen app's data apart from
Safari's, so a new icon most likely starts unpaired, and that device then needs pairing
and its notifications turned on again. Leaving the old label is harmless.
**If Jeff re-adds the icon (Ultron's A-L2, 12-06), revoke the old device entry in the same
sitting:** the removed icon's paired device (its cookie, its push subscription and any
Face ID approver right) stays on the server's device list until revoked, so revoke it
right after pairing the new one, from the new icon's Chat settings (Chat › ⋮) › Paired
devices (the new one is marked "this device"), while it is clear which entry is the old
one.

## 81. The rename's leftovers: the mod, bin/ and the two-word "Jarvis OS" (board a2c3dba9, parts 1 and 2; merged as main 552e7a8, Ultron GO 12-06; built on `jos/rename-leftovers`)

Worktree `~/Projects/.worktrees/ccr-rename-leftovers`, `--no-track`, not committed, not
reviewed. Same rule as §80: shown text only, and anything another program matches stays.

**Renamed:** "Jarvis OS" to "JarvisOS" in every Shortcut answer (`lib/shortcut-routes.mjs`:
`FILE_SAY`, `PAIR_SAY`, the refusals and "Paired with" / "Sent to Jarvis" lines), the
approval-card reasons `a JarvisOS flag name` and `the JarvisOS state folder`
(`lib/approvals.mjs`), the reminder's `REMINDER_TAIL` and the `REMINDER_SHAPE` pattern
that guards every reminder push (`lib/approval-wait.mjs`), and the passkey's shown name
`rpName` (`lib/stepup.mjs`). The mod: the pane title (`TITLE`), the command's
description, `**JarvisOS unreachable**` (both lines in `model.js`) and the pane's
`JarvisOS unreachable at …` (`view.js`), `plugin.json`'s `displayName` and two
descriptions. `bin/chat-pair` ("could not reach the JarvisOS server's admin socket") and
`bin/vapid-keygen` ("the Mac that serves JarvisOS", "restart the JarvisOS server"). The
docs that quote these: README (the reminder, the Shortcut answers, "The name on the
page"), `docs/jarvis-os-shortcuts-setup.md` (all fifteen, so its quotes match what the
phone shows), and `mod/README.md`.

**Checked before renaming, nothing matches the old words:** the jarvis repo at build/v1
391c69a (`answer_watch.py`, `prompt_wait.py`, the whole tree) has no matcher on the
reminder's text, a Shortcut answer, the reasons or "Control Room unreachable"; its own
"Jarvis OS chat" words are its own. The page's `sw.js` tells a reminder by ` on an approval
card.`, which did not change. The Shortcuts only show or speak `say` (the setup doc: no
"If" on it). The approval tests match `/flag name/`. A passkey is bound to `rpId` (the
host), not to `rp.name`, so old passkeys keep working and show their old name.

**Kept:** the plugin's `name` `control-room`, the pane id and the `/control-room` command
(install, settings and habits), and the mod's work prompt "Let's work on this to-do from
my Control Room board": Claude reads it, and the agent files name the board "the Control
Room board". Comments that say "Jarvis OS" (pillar and phase names) are history.

**Guard:** `server/test/name-jarvisos.test.mjs` now scans the mod's hooks, `plugin.json`
and the two tools too, fails on any "Jarvis OS" outside a comment as well, pins the mod's
kept names, and draws the mod's summary and pane status with plain constructors. Mutation
check in a scratch copy: 20 mutants (each renamed string put back, the pane id and plugin
name changed) all caught; a no-op baseline, the kept prompt and a comment survived.

**Checked:** the server suite 2380 of 2380 in local time and in `TZ=Asia/Tokyo`; the
guard's 7 tests in both; the web suite 432 of 432 in both; a web build to a scratch
`--outDir` (the live `web/dist` untouched); `oxlint` on the changed files (one old
warning in `mod/hooks/model.js:332`, not this change). **Not run:** the mod's own harness
tests (`mod/tests/*.test.ts`, five strings updated): the agent fence refuses `claude
plugin test` to a subagent, so Jarvis runs it in `mod/` before C&P. Not seen on a device.

**Go-live (after C&P):** a server restart, with no agent runs going, for the Shortcut
answers, reasons, reminder and passkey name; no web build is needed (no page file
changed). The mod's hooks reload in any open session as soon as the merge lands in the
main checkout; its `displayName` and the command's description most likely show at the
next Claude Code start (unverified). No reinstall: the plugin's name is unchanged.

## 82. Loops, idle wake-up and proactive lows: the code-only six (board e62e89af, P3, folded 12-02; merged as main 332492b, 2026-12-07, Ultron GO; built on `jos/idle-lows-1207`; live at the next Control Room restart; Ultron's six lows on it are §83)

Six of the bundle's thirteen, the ones that are code alone and need no answer
from Jeff, plus the docs line of 0bf28bcd.

- **b85ff845 (Ultron 11-19 N1), the lead's last request.** Its premise, that a future or
  null `leadLast` counted as quiet, went with board 638d21d2 (11-20): `idleCheck` no longer
  reads the lead's session at all. What is left is done: `buildAgentWork` never gives a
  `leadLast` in the future (a request up to `FUTURE_MAX_MS`, 5 minutes, ahead is now; one
  further ahead is not read, the live list's rule, so the Now tab can't say a request is
  still to come), the latest is chosen by its own time across the lead's sessions, and
  `GET /api/proactive`'s `idle` carries `leadLast` from the last pass's sessions panel, for
  a check (it holds nothing). `FUTURE_MAX_MS` now lives in `lib/agent-work.mjs` and
  `lib/live-agents.mjs` hands it on, so its readers' imports are unchanged.
- **6221fa3c (Ultron 11-20 L1), what answers a wake-up.** Only a run of the lead's own
  session that started at or after the last wake-up sets the back-off to none
  (`answersWakeUp`): a run on the live list whose `session` is the lead's roster name (the
  name the list gives a session named as his, the restart warning's test), not `direct`
  (a routine's `--agent` run). Another terminal's run, a routine's, one of the lead's from
  before the wake-up, or one in a session not yet named still holds the wake-up
  (`running`) but leaves the count. With no wake-up sent yet, any run of his counts; with
  no lead name, none does. Wired with `leadName: LEAD_NAME` (a source test pins it). The
  reset that a run ends (§45) still ends on any live run: the reset already set the count
  to none, so only its words are lost.
- **ee36c2b0 (Pepper/Ultron 11-21), a partial sessions read.** An empty live list means
  "no run is live" only when the read was whole: `sessionsMissedSome` (moved from
  `lib/jarvis-recover.mjs` to `lib/live-agents.mjs`, the restart warning's rule, now shared)
  on `unreadablePaths`/`unavailableRoots`, and an integer `unplaced`. Otherwise the new
  held state `sessions-partial` (said once a spell: `the sessions read missed a transcript
  or a folder this pass, so a run may be live`). A live subagent the list can't show (no
  `.meta.json`, counted in `unplaced` with no row) is `running`. The live log since its
  last rotation holds no "could not be read" line and the live panel read 0 and 0 (12-07),
  so this should hold nothing in practice.
- **e6477a55 (Ultron 11-19 L3 and L5), loop 1's guess and the kill files.** L3: after a
  restart, a target whose last ledger line is a heal counts as having ended its quiet at
  the restart, or when its instance passed the longest ceiling (`QUIET_CEILING_CAP_MS`, 7
  days from `since`) if that came first, so a heal line weeks old holds nothing. That end
  is marked a guess: an instance it alone holds off (a comeback with no real cap behind it)
  is held, shown on the Loops panel (`its last quiet may have ended at the restart; checked
  once the hour is up`), and checked once the hour is up, never closed as `came-back`. A
  real comeback (a heal of another instance in the ledger within the hour) closes as
  before. L5: `lib/kill-file.mjs`'s `killFileThere` (lstat: a dangling link counts, any
  error but ENOENT counts as there) now reads every kill file: events-off (`events.mjs`'s
  default, a missing path is no switch), approvals-off (`approvals.mjs`'s default),
  proactive-off (and the start line), idle-off, routine-chat-off, speech-off, recover-off,
  shortcuts-off and local-alerts-off in `server.mjs`. `heal.mjs` re-exports it. A source
  test (`kill-files.test.mjs`) allows `existsSync` in `server.mjs` only for `SAY` and
  `SIPS` and pins each switch to `killFileThere`. The lead's stop flag (`jarvis-recover`)
  is not a kill switch and still reads with `existsSync`.
- **ee8b767a (Ultron 11-15 N1), loop 3's silent clear.** When the 3-second re-read after a
  tap finds HEAD moved, the checkout unfit or unreadable, the tap closes as `cleared` (as
  before; the ledger line first) and one push now goes at default priority, outside the
  card cap: `The JarvisOS server was not restarted after your tap: <WHY_WORDS>. Needs you
  shows the card again while a restart is due.`, ntfy title `Server not restarted` (new in
  `NTFY`). Heals switched off in those 3 seconds push nothing (the owner's own switch).
- **dcd0df7a (Ultron 11-20 L4), a week's first 17 hours.** Nothing to build: the weekly
  gate has read the percent alone since 11-21 (§29), so the missing projection in a week's
  first 10% changes nothing. README "The idle wake-up" says so.
- **0bf28bcd, docs part only.** README's restart warning and §24's limits line said a run
  "in the last minute" isn't listed; it is about 2 minutes plus the restart's own time
  (the after-Face-ID check reads the same minute-old panel). Its two code parts stay open
  (below).

**Checked (2026-12-07):** server 2,392 of 2,392 (12 new tests, 2,380 before) under umask
077 and in `TZ=Asia/Tokyo`; web 432 of 432 (no page change). Mutation check in a scratch
copy: 51 mutants over the six fixes all caught, four no-op baselines survived. `oxlint` on
the changed files: only warnings that were there before. **Not checked:** anything live
(no restart); a real dangling-link kill file on the running server; Safari.

**Go-live (after C&P):** one Control Room server restart, with no agent runs going. No web
build (no page file changed). Nothing in config.

**Still open on e62e89af (need Jeff or a live check):** 37bbfd56 (heal-done event, the
"3 in 14 days" item, the counter chip: design Q3 and a channel release), 4152d8a6 (loop
2's window for jobs over 10 minutes), d3ef0305 (the session gate's pace: a choice for
Jeff, who cut three pace rules in three days in November, §29), e4dcf322 (a read path for the morning
brief: socket route or summary file), 9554e538 (the duration_ms live check in a
terminal), 9d5bfacb (re-check prompt-wait's session-status fields after each Claude Code
update), and 0bf28bcd's code parts (the sheet naming background commands Jarvis started,
`oneLine(name, 40)` for names in the log line).

## 83. Ultron's six lows on §82 (folded into board e62e89af, 2026-12-07; merged as main fdc3fb4, Ultron GO 12-07; built on `jos/idle-ultron-lows-1207`; live at the next Control Room restart; his re-read lows on it are §84)

Built in worktree `~/Projects/.worktrees/ccr-idle-ultron-lows-1207`. All six, code and
docs; nothing needs an answer from Jeff.

- **L1, a path that never reads held the idle wake-up for days.** `sessions-partial`
  (§82) held on any entry of `unreadablePaths`, so a broken `.meta.json`, a transcript
  that can't be read, or a malformed Cowork `local_*.json` held it until the file aged
  out of the week. Now the collector also says which of its misses could hide a run live
  now (`unreadableRecentPaths`; the panel sends only the count, `unreadableRecent`): a
  folder it could not list (or cut at the depth cap), a transcript it could not stat, and
  a transcript or `.meta.json` it could not read, or read only in part, when the
  transcript was written within `MISSED_RECENT_MS` (2 h 5 min: `BACKGROUND_MAX_MS`, the
  longest a run stays live, plus `FUTURE_MAX_MS`). A Cowork session file never counts: no
  live run is read from one. The idle check reads `sessionsMayHideRun` (a root missed,
  or `unreadableRecent` anything but exactly 0); the restart warning keeps the wider
  `sessionsMissedSome`, where "not known" costs one more confirm. Ultron's other half,
  an event after `sessions-partial` has held about 2 hours, is §84 (Jarvis's pick). With
  the filter only a folder that stays unlistable, or a recent transcript that keeps
  failing, can still hold it; the log's `sessions: N … could not be read` line names
  those.
- **L2, loop 1's restart guess: one extra quiet for a real comeback.** Documented, not
  changed (README "Limits" in the self-healing section): when the guess was right, a
  comeback is healed once more after its hour, where without the restart it would have
  closed as `came-back`; the other choice closes a new instance for good on a guess. A
  reading in the held hour can't tell the two apart, and a job that didn't run clean
  pushes red meanwhile (a held instance has no loop, so no push hold).
- **L3, the not-restarted push when heals go off in the 3 s.** Only the owner's own
  switch stays silent: the kill file, or heals or `restart-control-room` off in config
  (`heals-off`, as before). Anything else that turns the loop off (the ledger, the
  catalog, the self check, the start commit) closes as `cleared` with the new reason
  `heals-unready` and sends the not-restarted push, since the tap was answered
  "restarting". In practice those are fixed at start, so this is the safe side only.
- **L4, own keys only.** `whyWords` in `lib/heal-restart.mjs` reads `WHY_WORDS` with
  `Object.hasOwn`: the push, the 429 and 409 answers and the card's `blocked` line. A key
  such as `toString` or `__proto__` from the checkout reader gives the fallback words
  (`the checkout is not fit to run`, or for the push `the checkout changed`).
- **L5, a kill file that can't be read.** `lib/kill-file.mjs`'s `readKillFile` says why
  (`file`, `missing`, or the error's code), `killFileThere` is unchanged on top of it, and
  `killSwitch(path, { name, onError })` is how server.mjs reads every switch now (heal,
  local-alerts, events, approvals, routine-chat, speech, recover, shortcuts, proactive,
  idle): one log line when a switch reads as on only because its file can't be read
  (EACCES, ENOTDIR, ELOOP; the code, never the path), one when it can be read again. The
  two alert switches page once a spell through `sendAlert` (ntfy title `Alert switch
  unreadable`, #pepper the words, high priority): local-alerts-off ("no local alert is
  pushed to the devices") and events-off ("no event is delivered to Jarvis"). A page that
  fails is logged. The source test (`kill-files.test.mjs`) pins every switch to one
  `killSwitch` and no `killFileThere` left in server.mjs.
- **L6, future-dated lines in the agent views.** `buildAgentWork` drops a request dated
  more than `FUTURE_MAX_MS` ahead once, at the top, as the live list does: no agent's last
  activity, run start, last, tokens or the lead's model from it (it already did for
  `leadLast`).

**Checked (2026-12-07):** server 2,407 of 2,407 (15 new tests, 2,392 before) under umask
077 and in `TZ=Asia/Tokyo`; web 432 of 432 (no page change). Mutation check in a scratch
copy: 70 of 71 mutants caught, four no-op baselines survived; the one survivor drops the
Cowork walk's own unlistable folders, which the first walk has already listed (it matters
only for a folder that goes unreadable between the two walks, kept on the safe side).
`oxlint` on the changed files: only three warnings that were there before. **Not checked:**
anything live (no restart); a real EACCES kill file on the running server, and whether
the page reaches the phone (ntfy and #pepper are the same `sendAlert` the loops use).

**Go-live (after C&P):** one Control Room server restart, with no agent runs going. No web
build. Nothing in config.

## 84. Ultron's 12-07 re-read lows on §83 (board e62e89af; merged as main 3ca7735, Ultron GO 12-07; built on `jos/idle-r3-lows-1207`; live at the next Control Room restart; his three lows on it are §85)

Four items, code and docs; nothing needed an answer from Jeff. Three points below were
changed by §85: a switch that throws, and a kill file that can't be read, are no longer
the owner's switch for loop 3; a live run now starts the 2-hour count again; and a page
that failed no longer starts the 6-hour window.

- **The alert-switch page, capped per switch.** A kill file that flaps between readable
  and not started a new spell on every good read (`lib/kill-file.mjs`, `killSwitch`), and
  each spell paged at high priority through `sendAlert`, which has no limit. Now a switch
  pages at most once in 6 hours (`SWITCH_PAGE_EVERY_MS`). A spell that starts inside the
  window is still logged, with one more line (`kill switch <name>: not paged again yet
  (at most one page in 6 h); paged then if its file still can't be read`), and is owed
  its page: read again past the window's end while the file still can't be read, it pages
  then, once, so a long spell after a short one still reaches the owner; one that ends
  first owes nothing. The window runs on a monotonic clock (`performance.now`), in memory,
  so a restart may page again. I picked the cap over "a page only after the file read
  cleanly for some minutes" because the cap bounds pages whatever the flapping looks like,
  and the owed page keeps a real outage from going unsaid.
- **The stale comment in `lib/jarvis-recover.mjs`** said the idle wake-up reads the same
  rule as the restart warning; it now says the wake-up reads the narrower
  `sessionsMayHideRun` (§83 L1) and why the warning keeps the wider one.
- **Loop 3 reads the heal kill switch itself.** `createRestartLoop` takes `killed` (server.mjs
  passes `healOff`, the runner's own switch; source-pinned in `kill-files.test.mjs`), and
  `ownSwitchOff` reads it directly: the runner's status says `off` for a catalog or ledger
  problem before it reads the file, so a kill file the owner put there behind such a
  problem read as `heals-unready` and pushed. A switch that throws counts as on, as the
  runner reads it. Without `killed` the status alone decides, as before.
- **An event when the idle wake-up has been held as `sessions-partial` about 2 hours**
  (Ultron's (a), Jarvis's pick). Once a spell of it (the held spell of §82/§83: from when
  the reason was first seen; a run between doesn't end it) has lasted `PARTIAL_TELL_MS`
  (2 h), a pass that finds it again sends the lead one event through the events module
  (`idlePartial`): source `proactive`, type `heads-up`, a name the channel already knows,
  so no channel release is needed; fixed words with the time the spell began and no
  path, code or count ("Idle wake-up held since 14:05 EST: the sessions read keeps
  missing a transcript folder or a recently written transcript, so a live run could hide
  in what it missed, and no idle wake-up goes until a read is whole. The JarvisOS
  server's log names what it could not read (its "sessions:" line)."). Once a spell; a new
  spell (a wake-up offered, or another reason held two passes) may tell again. Not made
  (kill switch `off`, `quiet` at night unless config's nights are on, the module's own
  spacing `held`, a store that refuses it): asked again each pass, the status said once in
  the log. The module allows one in 2 hours whoever asks (`PARTIAL_GAP_MS`), counts it
  under `proactive-idle-partial`, toward neither the heads-ups' 8 nor the others' 30 (the
  day cap now leaves out every `proactive-` ledger name, which only the in-process sources
  use), and the 2-hour life of any event. The "allowlist" is code: `proactive-` names are
  reserved, so no socket source in config can take it. Jarvis's style has no line for it
  yet: the lead should read it as data, look at the server's `sessions:` log line, and tell
  Jeff only when a folder stays unreadable.

**Checked (2026-12-07):** server 2,419 of 2,419 (12 new tests, 2,407 before) under umask
077 and in `TZ=Asia/Tokyo`; web 432 of 432 (no page change). Mutation check in a scratch
copy: 51 of 51 mutants caught, four no-op baselines survived (one more, clearing the
owed flag when a spell ends, was dead code: removed, with a comment). `oxlint` on the
changed files: only the three warnings that were there before. **Not checked:** anything
live (no restart); the event reaching the lead through the real channel (it carries
type `heads-up`, which the released channel 0.4.12 names; the server side is tested to
the channel's `toInbound` line).

**Go-live (after C&P):** one Control Room server restart, with no agent runs going (it
also brings §82 and §83 live). No web build. Nothing in config.

## 85. Ultron's three lows on §84 (board e62e89af, his 12-07 read of main 3ca7735; merged as main ff82a2a, 2026-12-08; built on `jos/idle-r4-lows-1208`; live at the next Control Room restart)

Worktree `~/Projects/.worktrees/ccr-idle-r4-lows-1208`, `--no-track`, not committed, not
reviewed. Server code, tests and docs; nothing needs an answer from Jeff.

- **L1: the 2-hour heads-up counts from the last live run** (`lib/proactive.mjs`,
  `idleStep`, `tellPartial`). A run between doesn't end the held `sessions-partial`
  spell (the held-line rule of §82: `running` is not a held state), and the heads-up
  counted from the spell's start, so one pass after a long run ended it could tell the
  lead "held 2 h" when the wake-up had been held a few minutes. Now `partialFrom` is the
  first `sessions-partial` pass since the last pass that found a run live (`running`,
  a listed run or an unplaced live subagent), and the count runs from the later of it
  and the held spell's start; the event's `since` and the log line's span say that
  time. Choice: a live run also clears the spell's `told` (and the "not sent" status
  said), so a read that is still partial 2 hours after the run tells once more. The lead
  was working in between, and a read still partial after it is news; the events module
  still allows one in 2 hours (`PARTIAL_GAP_MS`). Passes that are neither (another
  reason for one pass, settling, `sessions-not-current`) don't touch the count.
- **L2: a heal-off file that can't be read is not the owner's switch** (`lib/heal-restart.mjs`,
  `killedNow`). Loop 3 took the runner's boolean, which reads an unreadable file
  (EACCES, ENOTDIR, ELOOP) as on, so a tapped restart that heals then stopped was closed
  `cleared (heals-off)` with no push, though no one put the file there. `killSwitch`'s
  function now has `.read()`, readKillFile's `{ there, why }` from the same read (the
  same spell lines and pages), and server.mjs gives loop 3 `healOff.read`
  (source-pinned in `kill-files.test.mjs`). Only `why` `'file'` is the owner's; any
  error, or a read that throws (§84 counted a throw as his), closes the tap as
  `heals-unready` and sends the not-restarted push. A plain `true` still counts (a
  `killFileThere`-shaped reader). `heals-unready`'s words now name "a heal-off file that
  can't be read" among the causes. The runner itself still reads the file as on: heals
  stay stopped, as the kill switch rule wants.
- **L3: only a page that went starts the alert-switch window** (`lib/kill-file.mjs`,
  `killSwitch`). `pagedAt` was set when the page was tried, so a page that failed
  (ntfy and #pepper both down) held every spell for 6 hours behind a page nobody got.
  Now `onError` answers whether it went (`pageSwitch` returns `sendAlert`'s
  `{ sent }`; `true` also counts; anything else, a throw or a rejection, is not sent).
  Sent: the window starts then, at the try's time. Not sent: the spell's page stays
  owed, tried again on a read at least 5 minutes later (`SWITCH_PAGE_RETRY_MS`; these
  switches can be read many times a minute, and each try is a `sendAlert` with a
  `discord-post` child) while the file still can't be read. One line a spell says the
  first failure (`kill switch <name>: telling the owner failed (not sent|<code>); tried
  again on a read at least 5 min on while its file can't be read`), one more when a later
  try goes (`paged on a later try`). A page in flight holds every other read's page; if
  its spell ended meanwhile, a failure is logged without the retry clause (nothing is
  owed), and a success still starts the window, so a spell that began during the flight
  is owed its page until the window ends. A plain (non-promise) answer is taken at once.

**Checked (2026-12-08):** server 2,424 of 2,424 (5 new tests, 2,419 before; existing
tests rewritten where the behaviour changed: the "a run between" heads-up test, loop 3's
throw row, every `onError` stub, which must now answer sent) under umask 077 and in
`TZ=Asia/Tokyo`; web 432 of 432 (no page change). Mutation check in a scratch copy: 50
of 50 mutants caught, three no-op baselines survived; a first run found three dead
checks (clearing `retryAt` on a page that went, `there === true` beside `why ===
'file'`, a reason test before clearing `told`), removed with comments, and three weak
spots, covered by new cases (a spell ended in flight, a second spell's own failure line,
no held line inside a retry gap). `oxlint` on the changed files: only the three
warnings that were there before. **Not checked:** anything live (no restart); a real
`sendAlert` failing (the tests stand in its `{ sent }` answer).

**Go-live (after C&P):** one Control Room server restart, with no agent runs going (it
also brings §82-§84 live). No web build. Nothing in config.

## 86. The approvals and card lows bundle: the code-only parts (board a2cf73ec, P3, 18 items folded on 12-02; merged as main 72aa492, seen 2026-12-08; built on `jos/approvals-lows-1208`; live at the next Control Room restart and web build; its `chat-pair <CODE>` terminal rule broke the channel's e2e, see §87)

Pepper's server and page parts of the bundle; the channel's parts (Jarvis's repo) and the
checks that need a device or the live server are listed at the end. Where a folded item is
named, it is its board id. Parity is live (`approvalsRules: "parity"`), so the guarded-mode
rules below (L4-L6) only matter if approvals go back to guarded.

**Server (12):**
- **Exact-command log cap** (ddb2abf7): `lib/line-cap.mjs`, a cap of `EXACT_LOG_MAX` (30)
  lines an hour for `exact-command: a Bash report, …`; the rest are counted by outcome
  into one line at the hour's end (`exact-command: N more Bash reports in the last 60
  minutes, past the 30 lines logged one by one (…)`). Never the command. `/usr/bin/curl`
  in the hook entries, the item's other half, was already done (README's entries all use it).
- **Fold drift** (f9e44a19, L4): a report in a card's window that matches its preview only
  under the old any-whitespace fold (`oldFoldWhitespace`) raises `approvals-fold-drift`
  (alerted, at most once in `FOLD_DRIFT_ALERT_MS`, 24 h); nothing is matched by it.
- **Quoted listed commands** (f9e44a19, L5): a `chat.approvalsBashCommands` entry with a
  quote, backtick or backslash is kept, with a `config:` line at each start. Warn, not
  refuse (my pick): the match is character for character either way.
- **N2** (e1554d4b): a verdict's log line records the card the tap was made on: a Deny on
  the pre-mark copy carries that copy's hash and `onPreMark: true`.
- **N3** (e1554d4b): `redrawPermission` tags its event `redraw: true`; chat-push sends no
  approval push for it, and the route log says `chat: request <id> changed (its card drawn
  again) with …`. A card put back after a restart is not a redraw and still pushes.
- **exactGained** (be4953e0): set only when the card has its message (`messageId` not
  null), so a report that lands during the card's own append gives it no earlier copy; a
  closed card drops `exactNote` with its texts.
- **Verdict pushes to ntfy** (a0c129c9): `createChatEventHandler` takes `sendPepper` and
  `sendNtfy`; a verdict goes to #pepper each time and to ntfy through the acks' budget
  (`createAckNtfyBudget`, now with a `lastTitle` option): first of an hour at once, one at
  the hour's end, at most `VERDICT_NTFY_DAY_MAX` (12) a day, the last titled
  `NTFY.verdictPaused`. `notify.mjs` gains `sendFeedAlert` (sendAlert's #pepper half) and
  `sendAckNtfy`'s `label`.
- **Burst alert retuned** (a0c129c9): `ALLOW_BURST` 3 to 8. Measured from the chat log
  (read-only, 12-08): 221 verdicts 11-12 to 12-08, 14 burst alerts on 8 days under the old
  rule, the most allows in any 5 minutes 6, the most taps from one device in an hour 10.
- **Tap limits** (4561cfa3): measured, no change. 6 a minute and 30 an hour per device
  were never reached (most: 4 a minute, 10 an hour). Said in the README.
- **Renewals louder** (3e642a68): a renewal's ntfy push is at `default` priority
  (`RENEW_NOTICE_PRIORITY`); a first ack stays `low`.
- **Shortcut request line** (d54451ed, B-L2): ` page=yes` when the request carries Origin or
  Sec-Fetch-Site, said only when so, like `drain=full` (my pick: every other line stays as
  it was). B-L3 (`Math.max` on the drain timer) was already in (`Math.max(1, …)`).
- **Slice 2, Pepper's parts** (b8853fae): `bin/chat-pair <CODE>` refuses without a TTY when
  its admin socket is the live one (by device and inode, so a link counts as live); a
  harness's own socket may approve. `chat-pair passkey` shows the device id's first 6
  characters (`pendingInfo().id`). The set-up slot: an ask for options from another device
  replaces one that has made no passkey yet; only a made passkey waiting for its code
  holds the slot (10 minutes, alerted).

**Guarded-mode rules (3, board 8d932ea9):** `..namedfork` anywhere is Deny-only;
`sensitiveWhy(…, { anchored: false })` for a Glob pattern or Grep glob, so a first folder
named `system`, `volumes`, `.vol` or `opt/homebrew` under the search's folder is an
ordinary one; a Grep glob `*.ext` whose last part is an `.env`/`.dev.vars` ending (`env`,
`vars`, `production`, `prod`, `local`, `development`, `dev`, `staging`, `test`) is
Deny-only. Not done: `~/NAS/Backup` as a private place (a private folder name; it belongs
in config, `approvalsDenyOnly`, which applies in parity too and would make the page
stricter than the app, so left alone).

**Page (4):** N1 (`redrawChanged`): the card from a `changed` 409 is drawn only over a copy
that is still open. A-L2 (`staleAskLine`): an open card asked 30 minutes ago or more says
"Asked N min ago: check it still applies." above its buttons. The acked row says
"renewed N times" (3e642a68). Doc: the 15 s window in which an Allow is acked but dropped
after `approvals-allow` is removed (a99f1a8b) is written in README as a known gap.

**Already done before this run:** 5926149a's edge spaces (the card has drawn leading and
trailing spaces since exact-bash-4; `spaceParts`); its `~/Library/Logs` read stays out (the
11-11 choice: no `~/Library` exception). ddb2abf7's names (11-11) and curl path.

**Left open, and why:**
- Channel (Jarvis's repo, a channel release): 594d8432 (terminal/Discord verdicts alert:
  the channel would have to report which surface answered), 4032740d (heartbeat lists held
  ids; a server half to end unlisted cards would follow the channel's field), 1abb2adf
  (re-post held bodies to a new server), 75c13c15 (poison a reused id), b8853fae's Jarvis
  part (ask rules for chat-pair/admin.sock in jarvis-start's settings), and a99f1a8b's
  fix (the channel reporting a dropped Allow).
- Needs the live server or a device: 10b83d69 (TOOL_KEYS against real Glob/Grep/channel
  prompts; under parity a missing key no longer makes a card Deny-only, so this matters
  only for guarded) and bfac4cf9 (the redraw after a `changed` 409 in a real browser; N1's
  rule is now a tested function, the drawing is not).

**Checked (2026-12-08):** server 2,438 of 2,438 (14 new tests; 2,424 before) in local time
and `TZ=Asia/Tokyo`; web 434 of 434 (2 new; 432 before); `vite build` to a scratch folder
(the live `web/dist` untouched). Mutation check in a scratch copy: 39 of 39 mutants caught.
`oxlint` on the changed files: only warnings that were there before. **Not checked:**
anything live; the stale mark and the renewal mark in a browser; `chat-pair` at a real
terminal (the tests run it without a TTY).

**Go-live (after C&P):** one Control Room server restart (it also brings §82-§85 live), with
no agent runs going, and a web build (`npm --prefix web run build`; the page parts: N1, the
stale mark, the renewal mark). Nothing in config. The ntfy budget starts counting at the
restart.

## 87. The admin socket no longer pairs a device or makes an approver by itself (board 14c24c04, Ultron's 12-08 M1 on JarvisOS pairing; merged as main f495b8a, web built and server restarted 2026-12-08 per Jarvis, live; Ultron GO, his two mediums and lows on it are §88)

**The hole (Ultron):** a process running as Jeff on the mini could `POST /api/pair/start` on
loopback with a made-up `Tailscale-User-Login`, approve the code through the admin
socket's `/admin/approve`, then use `approver … on` and `shortcut-code`, which had no
terminal check. Only the fence's word list and the alerts stood in the way. The admin
socket is 0600: that keeps other users out, not other processes of this user.

**What changed (Jarvis's pick, all three):**
1. **`/admin/approve` refuses while any device is active** (`lib/chat-devices.mjs`,
   `approve(…, { machine: true })`, which only the admin router passes). 409, no try
   counted against the code, one alert (`machine-refused`, capped to one per 10 minutes).
   A later device is approved from a paired device's page, as before
   (`POST /api/pair/approve`, that device's cookie). The pairing screen now says which
   way applies (`first` in `/api/pair/start`'s answer; `pairHow` on the page).
2. **`approver … on` and `shortcut-code` over the socket are asked, not done**
   (`lib/machine-asks.mjs`, new). The call answers 202 with an ask; every paired device's
   Chat tab shows a card ("The Mac mini asks", the status's `machineAsk`); an approver
   device that holds a passkey confirms it with Face ID, through the step-up a Stop and
   a Jarvis restart use (`lib/stepup.mjs`; the challenge's purpose is
   `machine-ask:<id>`, so an answer for anything else confirms nothing). `chat-pair`
   waits with a ticket only it holds and prints the result. A 4-letter check word is on
   the terminal and on the card. One ask at a time, 5 minutes, 6 in 10 minutes, Ctrl-C
   cancels. README, "What the admin socket does alone, and what it only asks", has the
   table and the routes.
3. **`bin/chat-pair approver <device> on` and `shortcut-code` want a terminal on the
   live socket**, like `<CODE>` and `passkey` (defence in depth: the server no longer
   relies on it). And the live socket is now also the one under this user's home as the
   password database has it, so `HOME=/elsewhere JARVIS_OS_ADMIN_SOCKET=<the real one>`
   no longer reads as "a harness's" (that got past §86's `<CODE>` rule).

**First-device bootstrap, as it works now.** With no active device, `bin/chat-pair <CODE>`
at the Mac's terminal approves the first one, exactly as before. With no approver holding
a passkey, `approver <device> on` is set from the socket as before (there is nobody to
ask): that is how the first approver is made. Face ID is then set up on it (the page's
sheet, `bin/chat-pair passkey <CODE>`), and from then on later devices, later approvers
and Shortcut codes go through a paired device. A Shortcut code has no such bootstrap:
with no passkey anywhere the socket refuses it (a paired page can still make one).
If every device is revoked, the machine approves the next first device again.

**On the live mini** (read 12-08): devices are paired and approver devices hold passkeys,
so after go-live `chat-pair <CODE>` is refused there, and `approver … on` and
`shortcut-code` wait for Face ID on a device that has it. (How many of each is the live
server's own state: its start line says, and this public file no longer does; Ultron's
12-08 L10.)

**Choices to defend:**
- An ask is never replaced by a newer one (a card can't change under a thumb); the price
  is that a process could hold the one slot. Jeff sees the card and the alert, and Refuse
  frees it.
- `approver … off` stayed direct in this change: it takes power away. It also meant the
  mark's no-passkey bootstrap could be brought back from the socket (turn every approver
  off; the passkeys go with the marks), which would matter to a process that also held a
  stolen device cookie. Ultron's medium on it is closed in §88: the last holder's off is
  an ask now, and every other off is still direct.
- With an approver but no passkey anywhere, `approver … on` is direct, not refused:
  there is nobody to ask (the first approver, and the state after §88's break-glass).
- Refuse needs no Face ID and any approver may tap it: saying no should be easy.
- The Shortcut code goes back to the waiting `chat-pair` (by ticket, once), not onto the
  page: the documented command keeps working, and the code is in no status or event.
- `machine-ask` pushes once per 10 minutes (the rest counted): six asks could open in that
  time, and ntfy.sh's day budget is shared.

**Not closed by this change, all of it this user's own reach:** the bootstrap states
above; `chat-pair passkey` was still confirmed from the socket, and any paired device's
page could revoke any other (a revoke of every approver also brought the bootstrap back).
Ultron read these as two mediums, and §88 closes both: a later passkey and the last
holder's off or revoke wait for Face ID. What stays: `server/data/chat/devices.json` and
`passkeys.json` can be written by this user and are read at start (his third medium, not
built here; a file that is lost or can't be read closes pairing since §91).

**Found on the way: the channel's e2e (Jarvis's repo) has been broken since §86 (72aa492),
and this needs one more change there.** `jarvis-local/plugins/jarvis-channel/test/e2e/
e2e.test.mjs` runs `bin/chat-pair` with `HOME` set to its scratch home and no
`JARVIS_OS_ADMIN_SOCKET`, so its harness socket is "the live one" to chat-pair and §86's
terminal rule exits 2: 20 of 21 scenarios fail against main (run 12-08 against an export
of 72aa492). The fix is the e2e's: name the harness socket in `JARVIS_OS_ADMIN_SOCKET` and
give chat-pair another `HOME`; and scenario 17 must approve its second device from the
first device's page, since the machine now refuses. With both, 19 of 21 pass against this
branch; 19 and 20 fail against main too and were failing on 11-30 (not this work). The
patch was handed to Jarvis in the 12-08 report, and the whole run is fixed in §98
(2026-12-13: that patch, and 19 and 20, whose cause was the e2e's own).

**Files:** `server/lib/machine-asks.mjs` (new), `lib/chat-devices.mjs`, `lib/chat-routes.mjs`,
`lib/shortcut-routes.mjs`, `lib/chat-events.mjs`, `lib/chat-alert-limit.mjs`, `server.mjs`,
`bin/chat-pair`; page: `web/src/lib/orbit/machine-ask.js`, `web/src/orbit/MachineAsk.jsx`,
`machineAskApi.js`, `Chat.jsx`, `useChat.js` (no new CSS: the permission card's classes).
Tests: `server/test/machine-asks.test.mjs` (new), `test/helpers/passkey.mjs` and
`fake-account-home.mjs` (new), `web/test/orbit-machine-ask.test.js` (new), and the pins in
`shortcuts`, `agent-stop` and `chat-alert-limit` tests.

**Checked (2026-12-08):** server 2,463 of 2,463 (25 new tests; 2,438 before) in local time,
`TZ=Asia/Tokyo` and under umask 077; web 441 of 441 (7 new; 434 before) in both time
zones; `vite build` to a scratch folder (this work never touched the live `web/dist`).
Mutation check in a scratch copy: 125 of 125 mutants caught (the first pass found two
missing tests, since written: an ask that ends while Face ID is being checked, and a busy
slot reported as "nobody has Face ID"). A headless pass, 34 checks, all passed: Chrome 158
through playwright-core, a scratch https server with the real routes and both admin
routers on a scratch socket, a virtual authenticator for Face ID, and the real
`bin/chat-pair` run against that scratch socket. It covered, at 390, 820 and 1440 px,
light and dark: the pairing screen's words for a first and a later device; `chat-pair
<CODE>` approving the first and refused for the second; the second approved from the
first one's Settings; the card on an approver and on a non-approver page with the
terminal's check word and "5 minutes left"; Confirm with Face ID ending `chat-pair` with
the result; Refuse; a Shortcut code printed only after Face ID; Ctrl-C; no sideways
scroll, buttons at least 44 px tall, no policy violation or page error. That pass found
one bug, fixed: the card counted down from the server's end time against the device's
clock and read "6 minutes left"; the status now carries what is left and the page counts
from when it got it. `oxlint` on the changed files: only the five warnings that were
there. The channel's e2e (Jarvis's repo), from a scratch copy with the patch: 19 of 21,
the two that fail (19 and 20) fail against main as well. **Not checked:** anything live;
Safari and a real Face ID sheet; `chat-pair` at a real terminal (the tests run it without
one, against a harness socket); `server.mjs` started as a whole (its new lines are pinned
by source tests, their order included).

**Go-live (after C&P):** one Control Room restart with no agent runs going, and a web
build (`npm --prefix web run build`). Either order is safe (the old page ignores
`machineAsk` and `first`; the new page shows no card against the old server), but until
both are done an ask opened at the terminal has no card to confirm it, so do them
together. `bin/chat-pair` itself changes at the merge: its terminal rule for
`approver … on` and `shortcut-code` is live from then. After the restart the log has one
line, `pairing: N devices paired, so the admin socket approves no pairing code (a paired
device's page does); the approver mark and a Shortcut code asked there wait for Face ID
on an approver device (M can confirm)`. Nothing in config.

**Jeff's checks after go-live (a device and a terminal; not checked here):** at the mini's
terminal, `bin/chat-pair shortcut-code Test`: the iPhone's Chat tab shows the card with
the terminal's check word; Refuse ends it with nothing made; again with Confirm, Face ID,
and the code prints (revoke or let it lapse). Safari's Face ID sheet for this purpose is
unverified (headless Chrome with a virtual authenticator only).

## 88. No way into "nobody has Face ID" without Face ID: a later passkey, and the last holder's off or revoke, are asks (boards 0a4fdfbb and 5cf02159, Ultron's two 12-08 mediums on §87; lows L5, L7-L11 of board 66782e2b; merged as main 6f9e92d, Ultron GO; built on `jos/passkey-asks-1209`; live since a start on 2026-12-09, read in the log; his M1 and lows on it are §89)

**The two holes (Ultron's read of §87).** §87 made the admin socket ask for Face ID once a
device holds a passkey, and left the socket its old reach while nobody does. Two ways led
back into that state, or around it, with no Face ID:
1. **A passkey was still confirmed from the socket (0a4fdfbb).** A process holding a
   device's cookie could start a new set-up for that device from loopback, sign it with a
   key of its own, and confirm it with `/admin/passkey`, which dropped the real passkey
   and left one the process controls. (`lib/stepup.mjs`, the old `confirm`.)
2. **`approver … off` was direct, and a passkey goes with its mark (5cf02159).** An off
   from the socket for each device that holds a passkey returned the mark to the socket
   alone and deleted Face ID for Stop and Restart. A page's Revoke of each holder did the
   same.

**What changed.**
1. **Once any approver device holds a passkey, a new passkey is an ask** (`passkey-new`),
   and so is a device's replacement of its own (`passkey-replace`). The set-up route
   (`POST /api/stepup/register`, `lib/agent-stop.mjs`) opens it through §87's module
   (`lib/machine-asks.mjs`) and answers `{ ask: { id, check, confirmOn }, expiresAt }`, no
   code. Every paired device's Chat tab shows the card ("iPad asks: Let "iPad" set up Face
   ID?"); a device that holds a passkey confirms it with Face ID, and only then does the
   store count the new passkey (`stepUp.confirmMade`, called from that ask's run and from
   nowhere else, pinned by a source test). A replacement can be confirmed by the device's
   own old passkey, which counts until the new one does. The set-up lives as long as its
   ask (5 minutes) and goes with it when it is refused or times out.
2. **The socket's confirm (`chat-pair passkey <CODE>`, `/admin/passkey`) works only for
   the very first passkey.** `stepUp.confirm` refuses, before the code is even looked at
   and with no try counted, while any active approver device holds a passkey (409, one
   `machine-refused` alert per 10 minutes). The rule is in the store, so no router can
   leave it out. `chat-pair passkey` at the terminal says where such a set-up is confirmed
   instead of asking for the name.
3. **The last holder's off and revoke are asks** (`approver-off` from the socket, `revoke`
   from a page; `asks.takeAway`). While another device holds a passkey, or the device
   holds none, both are done at once, as before: a lost or dead holder is revoked from any
   paired page while another holder stays. When the device is the last one that holds a
   passkey, the call answers 202 and the device's own Face ID confirms it. The check and a
   direct change run one at a time, so two offs at once can't each count on the other's
   device (tested: one is done, the other asked).

**The lows folded in (board 66782e2b).**
- **L5:** the busy refusal now reads "another ask is waiting for Face ID until <time>. If
  you did not start it, refuse it (an approver device's Chat tab shows its card); if you
  did, answer it there, or wait". The stronger form (the approver types the terminal's
  check word into the card) is **not built**: it only adds safety if the card stops
  showing the word, which changes what Jeff sees on every ask; a choice for him, below.
- **L6:** accepted, as the brief says (one slot and a shared 6-in-10-minutes limit can be
  held by a process; a paired page can now open asks too, the same limit).
- **L7:** `bin/chat-pair` cancels its ask on SIGHUP (a closed terminal) and SIGTERM as
  well as Ctrl-C, exit 129 and 143. Found on the way: the handlers were set after the
  words "Ctrl-C here cancels it" were printed, so a signal in that instant left the card;
  they are set first now.
- **L8:** Confirm is offered only on a device that holds a passkey (the status's
  `machineAsk.holders`); an approver without one gets Refuse alone and is told where to
  confirm. The card has a Device line with the first 6 characters of the id
  (`machineAsk.deviceId`), and `chat-pair` prints the same.
- **L9:** an admin router given Face ID (`stepUp`) but no asks changes no approver mark
  and confirms no passkey (503, `ADMIN_NO_ASKS`). One given neither is a server with no
  Face ID at all and works as before.
- **L10:** the live device counts and a paired device's name are out of this file (the
  11-16 push note under §10, and §87).
- **L11:** README, "When no device can confirm (break-glass)": the server stopped,
  `devices.json` rows marked revoked, `passkeys.json` rows removed. A test does exactly
  that over real stores and checks the Mac has its first-device reach back.

**Also changed, because the above needed it.** The two sheets that set Face ID up (Stop,
Restart Jarvis) say where a set-up is confirmed, and show the check word when it was only
asked for; the status routes carry `pendingHow` (`code` or `ask`). The Restart sheet reads
its status every 3 s while a set-up waits for Face ID elsewhere, and moves on by itself.
A tap on Stop while the last read showed no passkey reads the status again first (before
this the Now tab needed a reload after any set-up was confirmed). Settings says when a
Revoke was only asked for, with its check word.

**Choices to defend.**
- **"Holder" is one rule everywhere:** an active device, marked approver, with a
  confirmed passkey (`asks.holders()`; the store's own check uses the same approver test).
  A passkey row left behind for a device whose mark is gone holds nothing.
- **A page's asks reuse the one slot and the one card.** `from` says who asked ("iPad
  asks"), so a page's ask never reads as the Mac mini's, and the caution names that device.
- **No ticket for a page's ask.** The page that asked reads nothing back; its sheet or
  Settings shows the check word from the 202/200 answer, and the status says the rest.
- **The first passkey keeps the socket's code**, as the brief says. With no holder there
  is nobody to ask.
- **A replacement is not specially gated beyond "a holder confirms".** In practice the
  page never offers one (the sheets show Set up only without a passkey, and the browser
  refuses to make a second passkey beside the first: `excludeCredentials`), so this path
  is what a process with a device's cookie would try. It now needs Face ID on a holder.
- **The last holder confirms its own removal.** Nobody else can. If that device is lost,
  nothing can: that is the break-glass, at the Mac, server stopped, which is what Ultron's
  narrowed (b) trades for closing the socket-only way back.

**Not closed (for Ultron's judgement).** `devices.json` and `passkeys.json` are this user's
files, read at start, and an unreadable one loaded as empty (his third medium; not in this
brief; closed by §91). An approver device that holds no passkey can still Allow from its cookie alone
(Ultron's high on §87, which was there before; Jeff's 12-09 decision on it is on the
board). With this change such a cookie can no longer give that device, or any device, a
passkey without Face ID on a holder.
A paired page that is no approver can open a `revoke` ask for the last holder and so hold
the slot (L6's kind; §89 gives it one ask in 10 minutes). The typed check word (L5's
stronger form; still Jeff's pick, board 77b7180a).

**Files.** `server/lib/stepup.mjs`, `machine-asks.mjs`, `agent-stop.mjs`,
`chat-routes.mjs`, `chat-events.mjs`, `chat-alert-limit.mjs`, `jarvis-recover.mjs` (the
status's `pendingHow`), `server.mjs` (the set-up routes get the asks), `bin/chat-pair`;
page: `web/src/lib/orbit/machine-ask.js`, `stop.js`, `recover.js`,
`web/src/orbit/MachineAsk.jsx`, `Chat.jsx`, `useChat.js`, `Live.jsx`, `Recover.jsx`.
Tests: `server/test/passkey-asks.test.mjs` (new), and `machine-asks`, `agent-stop`,
`jarvis-recover` tests and `helpers/passkey.mjs`; `web/test/orbit-machine-ask.test.js`,
`orbit-stop.test.js`, `orbit-recover.test.js`.

**Checked (2026-12-09).** Server 2,483 of 2,483 (20 new tests, all in
`passkey-asks.test.mjs`; 2,463 before) in local time, `TZ=Asia/Tokyo` and under umask 077;
web 447 of 447 (6 new; 441 before) in both time zones; `oxlint` on `web/src` and
`web/test`: nothing; `vite build` to a scratch folder (the live `web/dist` did not move).
Mutation check in a scratch copy: 121 mutants, all caught (the first pass found two
missing tests, since written: a wrong code refused as a holder's refusal with no try
counted, and a set-up ended when its mark is lost at the confirm; and guards that could
never fire, removed rather than tested). A headless pass, 51
checks, all passed: Chrome through playwright-core, a scratch https server with the real
chat, set-up, restart and admin routes on a scratch socket, three devices each with its
own virtual authenticator, and the real `bin/chat-pair` against that scratch socket,
through a pty where it wants a terminal. It covered, at 390, 820 and 1440 px, light and
dark: the first passkey by its code at the terminal (a wrong name refused first); a
second device's passkey asked, its sheet's check word on the holder's card, Refuse alone
on the approver without a passkey, `chat-pair passkey` saying it is not confirmed there,
Confirm with Face ID, the sheet moving on by itself; Stop with the new passkey from the
Now tab with no reload; off at once beside another holder and asked for the last one;
the busy words; SIGTERM and SIGHUP taking the card away; a page's revoke at once, then
asked for the last holder with Settings' check word on the card, Refuse, then Confirm;
the socket's reach back once no holder is left; no sideways scroll, buttons at least
44 px, no policy violation or page error. The channel's e2e (Jarvis's repo), from a
scratch copy with the 12-08 patch: 19 of 21 against an export of this branch, the same
two (19 and 20) failing against an export of main. **Not checked:** anything live;
Safari and a real Face ID sheet; `chat-pair` at a real terminal by a person;
`server.mjs` started as a whole (its one changed line is pinned by a source test, its
order included); a replacement made in a real browser (it refuses a second passkey
beside the first, so only the routes were driven, in tests).

**Go-live (after C&P).** One Control Room restart with no agent runs going, and a web
build (`npm --prefix web run build`), together: the old page draws no card for the four
new kinds (it shows nothing for a kind it does not know), so between the two a later
passkey or a last-holder off would wait for a card nobody sees. The other order is
harmless: the new page against the old server finds no `holders` in an ask and offers
Confirm to any approver, as the old page did. `bin/chat-pair` changes at the merge.
Nothing in config. The start line is §87's, unchanged.

**Jeff's checks after go-live (a device and a terminal; not checked here).** Nothing
needs doing for the passkeys already set up. Two things to know before touching the
marks: `approver <device> off` for a device with Face ID is still done at once while
another device has Face ID, so it is no way to "try the card"; and the one check worth
doing is §87's (`bin/chat-pair shortcut-code Test`), where a device that is an approver
without Face ID now shows Refuse alone and says where to confirm. When a device without
Face ID sets it up (Restart Jarvis or Stop, Set up Face ID), its sheet shows a check word
and a device that has Face ID shows "<device> asks" with the same word; Confirm with
Face ID there. Safari's Face ID sheets for these are unverified (headless Chrome with
virtual authenticators only).

## 89. A card is never swapped under a thumb: the wait after a refusal, a new card per ask, Confirm's delay; and Ultron's five lows on §88 (his 12-09 M1 and lows 3-6 and 8 on main 6f9e92d, board 66782e2b; merged as main ac2d973, 2026-12-09; built on `jos/ask-swap-1209`; live since 2026-12-09 per Jarvis, the restart and the web build done; Ultron's medium and four lows on it are §90)

**The hole (Ultron's M1 on §88).** Refuse takes only an approver device's cookie, no Face
ID, and a new ask could open the instant the slot was free. The page drew the new ask in
the same component, buttons live, the old card's error still showing. So a process that
holds the cookie of an approver device (a browser on the Mac itself, say) could refuse
Jeff's real ask and open its own in the same moment, "Let <that device> set up Face ID?"
with a passkey it made. Jeff sees "that ask is no longer waiting" and taps again, on the other
card. Only the check word and the device name differ. The prize since §88 is a passkey
that confirms everything.

**What changed (the interim fixes Ultron listed; the typed check word is Jeff's open pick
and is not built).**
1. **Nothing new is asked for 30 s after a refusal** (`ASK_REFUSED_WAIT_MS`,
   `lib/machine-asks.mjs`, `busy`). Every way to open an ask answers 429 with who refused
   the last card and how many seconds are left; a Face ID set-up hears it at its first
   step, before the device makes a passkey. What needs no ask is done as ever (the revoke
   or mark-off of a device that is not the last holder). As built here a cancel by the
   asker, a timeout and a confirm started no wait; §90 changes that: a cancel and a
   start of the service now start it too, and a timeout leaves its note.
2. **The next card says how the last one ended.** An ask opened within 10 minutes of a
   refusal carries `after: { outcome, by, ago }` (in the status's `machineAsk`, and in the
   202 the terminal's caller gets). The card says, above what it asks: "The last card was
   refused on <device> 40 s ago. If you did not refuse it, something else did: read this
   one with care, and refuse it unless it is what you just asked for." `bin/chat-pair`
   prints "Note: the last card was refused on <device> 40 s ago. If that was not you,
   something else answered it." before it waits. The note is kept with the ask, so the
   card says the same from its first moment to its last.
3. **A new ask is a new card.** `Chat.jsx` keys the card by the ask's id, so React makes
   a new component: no error left from the last card, no button mid-tap.
4. **Confirm waits 2.5 s after a card appears** (`ASK_ARM_MS`, `MachineAsk.jsx`). Refuse
   is live at once: refusing the wrong card does nothing.

**The lows (board 66782e2b; his numbers 3-6 and 8).**
- **3, each opener's share.** Of the 6 asks in 10 minutes, at most 3 from one opener: the
  admin socket is one opener, each paired device's page another. A page whose device is
  no approver gets 1 (its only ask is the last holder's revoke, and it can refuse
  nothing), so it holds the slot for 5 minutes in 10 at most and never uses the others'
  room. The refusal says who and how many ("Watch asked for Face ID once in 10 minutes,
  all one device may; wait a little, or ask from an approver device").
- **4, `bin/chat-pair`'s signals.** The handlers are set before the call that may open an
  ask (`opening`), not after its 202. A signal that comes while the server has not
  answered prints "stopping: waiting for the server's answer …" and cancels the card the
  moment the answer says one opened; a second signal leaves at once. SIGQUIT (Ctrl-\) is
  caught too, exit 131.
- **5, an ask outlives its set-up.** `stepUp.handOver(reg, until, gone)` keeps a callback;
  `forget` (a revoke, or the mark off) calls it, and the set-up route passes
  `asks.withdraw(id)`. The ask ends `withdrawn` at once ("was taken back: the device it
  was for is no longer a paired approver"), the card goes, and the slot waits 30 s as
  after a refusal, because this is a second way for a cookie to end someone's card (it
  may revoke any device that is not the last holder).
- **6, write first.** `confirm` and `confirmMade` build the new list, write it, and only
  then swap it in and drop the set-up (`count`). A write that fails throws with nothing
  changed: the Mac's code can be tried again; an ask ends "failed" and drops the set-up.
  `forget` and the sign counter stay memory-first on purpose: taking a passkey away, or
  moving a counter up, must hold even when the write fails.
- **8, rows that count for nothing.** `stepUp.load({ isApprover, devicesRead })`: a row
  counts only for a device that is a paired approver as the file is read. With a device
  list that was read (`chatDevices.wasRead()`: the file parsed as a list), the other rows
  are taken out of `passkeys.json` at the load, so a later start can't find them beside a
  mark that returned (ignoring them in memory alone would not hold across two starts).
  With a device list that could not be read (missing, not JSON, no list) every device
  looks unpaired: no row counts, and none leaves the file, at the load or at any later
  save (they are set aside and written back). The start line says what it did, in counts.

**Choices to defend.**
- **The wait is on the slot, not on the refuser.** Whoever asks next, the card that
  follows a refusal comes 30 s later and says so. A wait per opener would let the socket
  and a cookie take turns.
- **A taking back starts the wait too**, and says which device went.
- **The note lasts 10 minutes and travels with the ask**, not with the clock: a card
  never changes its words while it shows.
- **Refuse is not delayed and needs no Face ID**, as before (§87): saying no must stay
  easy. So a cookie on an approver device can still refuse every ask; that is said in the
  README's "does not close".
- **Tiered shares, not one number.** One share for all would either pinch the terminal
  (two asks is a new phone's whole set-up) or let a device that can refuse nothing hold
  the slot back to back.
- **The page's state is not keyed by hand as well as by `key`.** One mechanism, pinned by
  a source test and driven in the headless check; a second would be dead code.
- **The break-glass keeps its by-hand step in the README**, and the start now does it
  too: a revoked device's passkey row is taken out at the next start.

**Not closed (for Ultron's judgement).** After the 30 s anyone may open the next ask, so
a card can still follow a refused one; it then carries the note, is a new card, and
its Confirm waits, but only reading it tells it from the expected one, since the check
word is on the card (the typed word, board 77b7180a, Jeff's pick). Removing a holder
that is not the last one still takes no Face ID (his M2, board 42278d8f, Jeff's pick).
`devices.json` and `passkeys.json` still loaded as empty when unreadable (his third
medium, closed by §91); the passkey rows now survive an unreadable device list, which is the half of it
this brief asked for. The wait, the note and the shares are kept in memory, so a restart
of the service cleared them (whoever can restart it runs as this user: the third medium's
ground again); since §90 a start begins with the wait and its own note, and only the
shares are forgotten. An approver-on ask for a device that is revoked while it waits
keeps its card until refused or timed out, and its confirm fails (only the set-up's ask
is taken back).

**Files.** `server/lib/machine-asks.mjs`, `stepup.mjs`, `agent-stop.mjs`,
`chat-devices.mjs` (`wasRead`), `chat-routes.mjs`, `shortcut-routes.mjs` (`askFields`),
`chat-events.mjs`, `server.mjs` (the passkey load and its start line), `bin/chat-pair`;
page: `web/src/lib/orbit/machine-ask.js`, `web/src/orbit/MachineAsk.jsx`, `Chat.jsx`.
Tests: `server/test/passkey-asks.test.mjs`, `machine-asks.test.mjs`,
`web/test/orbit-machine-ask.test.js`. README: "What the admin socket does alone, and
what it only asks", and the break-glass.

**Checked (2026-12-09).** Server 2,493 of 2,493 (10 new tests, in
`passkey-asks.test.mjs`; 2,483 before) in local time, `TZ=Asia/Tokyo` and under umask
077; web 449 of 449 (2 new; 447 before) in both time zones; `oxlint` on the touched
files: nothing new (five warnings that main has too); `vite build` to a scratch folder
(the live `web/dist` did not move). Mutation check in scratch copies: 103 mutants; 102
caught in the end, and one showed a copy that changed nothing, which is gone. The first
pass left five: that copy, a constant the test imported (its value is pinned now), and
three missing asserts, since written (a store read twice, "read" said by anything but
`true`, the Shortcut code's 202). A headless pass, 38 checks, all passed: Chrome through
playwright-core, a scratch https server with the real chat, set-up and admin routes on a
scratch socket and a clock the check moves on for the asks, three devices each with its
own virtual authenticator, and the real `bin/chat-pair` against that scratch socket. It
covered: Confirm off as a card appears and on 2 to 3.6 s later, Refuse live at once; the
swap as Ultron found it, with the phone's page in the background while an approver
device with no passkey refuses the real ask and starts a set-up of its own: the 429 from
the page, from the Restart sheet and at the terminal, nothing opened; after the wait the
other ask on the returning phone as a new card (a new node, none of the old card's "no
longer waiting" error, Confirm off again), with the note above what it asks; the note at
820 px with no buttons and at 1440 px dark with Refuse alone; the terminal's Note line
and the card that follows it; a set-up taken back the moment its device's mark goes off,
and the wait after it; SIGQUIT; no sideways scroll, buttons at least 44 px, no policy
violation or page error. The same check against the page built without the `key` failed
4 checks (the old node, the old error, Confirm live), and without Confirm's delay 5, so
it sees both. The channel's e2e (Jarvis's repo), from a scratch copy with the 12-08
patch: 19 of 21 against an export of this branch, the same two (19 and 20) that fail on
main. **Not checked:** anything live; Safari and a real Face ID sheet (the delay is a
timer and a `disabled` button, the note a paragraph); `chat-pair` at a real terminal by a
person; `server.mjs` started as a whole (its changed lines are pinned by a source test);
a real failed write to `passkeys.json` on the service's own disk (tests make a folder
read-only).

**Go-live: done.** ac2d973 went live 2026-12-10 01:05Z per Jarvis. What it took, for
the record: one Control Room restart with no agent runs going, and a web
build (`npm --prefix web run build`), in either order: the old page against the new
server ignores `after` and shows its card as before (no note, no delay), and the new
page against the old server finds no `after` and says nothing. `bin/chat-pair` changes
at the merge, and works against the old server (a 202 is a 202). Nothing in config. The
start then logs `stop: N Face ID passkeys on file for stops`, with a tail only if a row
was ignored. Then open JarvisOS on each device so it loads the new page (a page from
before draws the card with Confirm live at once).

**Jeff's checks after go-live (a device and a terminal; not checked here).** Nothing
needs doing. To see it: `bin/chat-pair shortcut-code Test` at the Mac, then on the phone
the card's Confirm is grey for about two seconds; Refuse it; the same command again
within 30 s answers "the last card was refused on <phone> … Try again in N s"; after
that it opens, the terminal prints the Note line, and the card says who refused the
last one. Ctrl-C ends it. Safari is unverified (headless Chrome only).

## 90. A cancel and a restart shut the slot too; a timeout leaves its note; a late answer is said in the chat (board d047203e, Ultron's 12-09 medium on main ac2d973, and his four lows left in board 66782e2b; merged as main 58ee3c5, built on `jos/ask-hold-1210`; live since 2026-12-09 per Jarvis; Ultron's lows on it, and his third medium, are §91)

**The hole (Ultron's medium on §89).** Only a refusal and a taking back started the 30 s
wait. A cancel did not, and `bin/chat-pair` cancels its own ask on SIGINT, SIGTERM,
SIGHUP and SIGQUIT. Any process running as this user may signal it. So such a process
could end the owner's real card with one signal and open its own ask on the admin socket
in the same moment, with no note on it: the swap §89 closed for a cookie, done with no
cookie at all, and the prize a Shortcut code.

**What changed.**
1. **A cancel starts the wait** (`HELD_AFTER` in `lib/machine-asks.mjs`: refused,
   withdrawn, cancelled, restarted). For 30 s after it every way to open an ask answers
   429, "the last card was cancelled at the Mac N s ago, and nothing new is asked for
   30 s after that …"; the card that follows says "The last card was cancelled at the Mac
   mini N s ago. If you did not cancel it there (Ctrl-C in its terminal), something else
   did …", and `bin/chat-pair` prints the same as its `Note:` line. The owner's own
   Ctrl-C costs the 30 s too, so the cancel's answer carries `wait` and the tool says it
   as it leaves: "cancelled: nothing was done (a new ask can open in 30 s)".
2. **A timeout leaves its note and no wait** (`NOTED_AFTER`: the four above and
   expired). "The last card timed out unanswered N minutes ago. If you did not ask for
   that one, something else did …". Counted from when the card's 5 minutes ran out, not
   from the sweep that noticed.
3. **A start begins as after a refusal** (Ultron's low: the wait lived in memory, so a
   restart cleared it). `createMachineAsks` seeds `lastEnd` with `restarted` at its own
   start: nothing is asked for 30 s ("the server restarted N s ago, …"), and the first
   card in the next 10 minutes says "JarvisOS restarted on the Mac mini N s ago, so it no
   longer knows how the last card ended." No file is kept. What needs no ask is done in
   those 30 s as ever: the first device, the first approver and the first passkey while
   nobody has Face ID (the new install and the break-glass way back), and the revoke or
   mark-off of a device that is not the last holder. For that the set-up route reads the
   wait only when a holder exists (`asks?.needed()` in `lib/agent-stop.mjs`).
4. **A late answer is said** (his low: a Confirm in flight on a card that is then refused
   failed with nothing shown). The 404 now says how that card ended: "that card was
   refused on <device>", "was cancelled at the Mac", "was taken back (…)", "timed out",
   "was already confirmed on <device>", "was confirmed on <device>, but it could not be
   done"; only for the last ask that ended, to an approver device that names its id (any
   other id hears the old words). The card is unmounted by then, so `MachineAskCard`
   hands the refusal up (`onLost`; 404, and the 409 of "Face ID passed, but it could not
   be done") and `Chat.jsx` shows it where the cards are, until dismissed: "Your Confirm
   came too late: that card was refused on <device>."
5. **Two README lines, no code** (his other two lows). Two openers together can use all 6
   asks in 10 minutes: a cookie's part ends with a direct revoke of the device it belongs
   to, from another paired page, which needs no ask and no free slot ("What this does not
   close"). The start's pruning of passkey rows goes one way: back up and restore
   `devices.json` and `passkeys.json` together, from the same moment, server stopped
   (after the break-glass).

**Choices to defend.**
- **`lastEnd` is the last end, whatever made it.** It carries the ask's id (for the 404)
  and its outcome; the two lists say what follows. So a card Face ID answered (done, or
  failed) leaves no wait and no note, and takes the note of the card before it away. In
  §89 a refusal's note stayed for 10 minutes across a confirmed card and read "the last
  card was refused" on a card that followed a confirmed one. Nothing is lost by it: only
  a holder's Face ID ends a card that way.
- **The seed is in the asks, not in `server.mjs`**, so nothing that builds them can leave
  it out. Tests build theirs ten minutes before their own clock (`setup`), and the tests
  of the start itself build them at it (`justStarted`); no option in the code pre-dates a
  start.
- **A timeout has no wait.** Nothing can make a card time out in under 5 minutes, and a
  wait there would hold the owner's next try for no gain.
- **The restart's note does not blame anyone.** A start has many causes (a crash, a
  reboot, a go-live), so the card says what is true: the server no longer knows how the
  last card ended. The cancel's and the timeout's notes say "something else did" only
  under "if you did not".
- **The late line is the server's words, not a guess from the status.** The page that
  sent the answer is the only one that says it; the others sent nothing.
- **Only 404 and 409 are handed up.** Any other refusal (403, 429, 400) leaves the card
  on the page with its own error line; handing those up would repeat them later, when
  the card times out.
- **`busy()`'s field is `held` now** (it was `refused`): no caller read it, and it now
  carries a cancel or a start.

**Not closed (for Ultron's judgement).** After the 30 s anyone may still open the next
ask; it carries the note, is a new card and its Confirm waits (§89), and only reading it
tells it from the expected one (the typed check word, board 77b7180a, Jeff's pick).
Removing a holder that is not the last takes no Face ID (42278d8f, Jeff's pick), and any
approver device may refuse (562fbb44, Jeff's pick). A SIGKILL to `chat-pair` cancels
nothing: the owner's card stays its 5 minutes with nobody to read the outcome, and the
next card then says the last one timed out. A restart still forgets who asked how often
(the 6 and the 3 in 10 minutes); it no longer forgets the wait. The wait goes by the
system clock: a clock moved forward ends it early, which takes root. Two things listed
here when this was written are closed by §91: `devices.json` and `passkeys.json` loading
as empty when unreadable (his third medium on §88), and `chat-pair` printing "cancelled:
nothing was done" when its cancel call had failed.

**Files.** `server/lib/machine-asks.mjs`, `server/lib/agent-stop.mjs` (one line),
`bin/chat-pair`; page: `web/src/lib/orbit/machine-ask.js`, `web/src/orbit/MachineAsk.jsx`,
`Chat.jsx`. Tests: `server/test/passkey-asks.test.mjs`, `machine-asks.test.mjs`,
`web/test/orbit-machine-ask.test.js`. README: "What the admin socket does alone, and what
it only asks" (the two bullets, the late-answer paragraph, the one-way note), the
break-glass's backup paragraph, "What this does not close".

**Checked (2026-12-09).** Server 2,498 of 2,498 (5 new tests; 2,493 before) in local
time, `TZ=Asia/Tokyo` and under umask 077; web 452 of 452 (3 new; 449 before) in both
time zones; `oxlint` on the touched files: nothing; `vite build` to a scratch folder
(the live `web/dist` did not move). Mutation check in scratch copies: 78 mutants, 77
caught on the first pass; the one left (a cancel call that fails ended the tool with no
words) got a test and is caught. A headless pass, 38 checks, all passed: Chrome through
playwright-core, a scratch https server with the real chat, set-up and admin routes on a
scratch socket and a clock the check moves on for the asks, three devices each with its
own virtual authenticator, and the real `bin/chat-pair` against that scratch socket. It
covered: a whole first install inside the start's first 30 s (pairing, the mark, the
first passkey by its code); an ask in those 30 s refused with the restart's words; the
restart's note at the terminal and above what the first card asks; no note after a card
Face ID confirmed; SIGTERM to the owner's `chat-pair` (143, the wait said), then a
Shortcut-code ask on the socket and a page's set-up at once, both 429 with the cancel's
words and nothing opened; the cancel's note at the terminal, at 390 px, at 820 px with
no buttons and at 1440 px dark with Refuse alone; the phone's Confirm held on its way
while the Mac's page refuses the card: the card leaves, nothing is said until the
answer is back, then "Your Confirm came too late: that card was refused on Mac." where
the cards are, with Dismiss at least 44 px, kept above the next card until dismissed,
and no code made; a card left 5 minutes, the next ask open at once with the timeout's
note at the terminal and on the card; no sideways scroll, no policy violation or page
error. The same check against the page built without the hand-up failed 3 checks, so it
sees it. The channel's e2e (Jarvis's repo), from the 12-09 scratch copy with the 12-08
patch, against a copy of this worktree's `server/` and `bin/`: 19 of 21, the same two
(19 and 20) that fail on main; its harness builds no asks. **Not checked:** anything
live; Safari and a real Face ID sheet (the hold in the check is a held request, not a
person's thumb); `chat-pair` at a real terminal by a person; `server.mjs` started as a
whole (it is not changed: the seed is inside the asks).

**Go-live: done.** 58ee3c5 went live 2026-12-10 01:52Z per Jarvis (§89 had gone live
at 01:05Z, on its own). What it took, for the record: one Control Room restart with no
agent runs going, and a web build (`npm --prefix web run build`), in either order: the
old page ignores the three new outcomes in `after` (it draws the card with no note) and
shows a late answer as before (nothing); the new page against the old server finds no
new outcome, and shows the old 404's words in its late line. `bin/chat-pair` changes at
the merge and works against the old server (no `wait` in the cancel's answer, so the
plain words). Nothing in config. For 30 s after that restart every ask is refused with
"the server restarted N s ago …", and the first card in the next 10 minutes carries the
restart's note: both are the change working. Then open JarvisOS on each device so it
loads the new page.

**Jeff's checks after go-live (a device and a terminal; not checked here).** Nothing
needs doing. To see it: `bin/chat-pair shortcut-code Test` at the Mac more than 30 s
after the restart; the card says JarvisOS restarted; Ctrl-C in the terminal, which
prints "cancelled: nothing was done (a new ask can open in 30 s)"; the same command at
once answers "the last card was cancelled at the Mac … Try again in N s"; after that it
opens, and the card says the last one was cancelled at the Mac mini. Ctrl-C ends it.

## 91. The two pairing files fail closed; the last refusal is kept apart from the last end; `chat-pair` says "cancelled" only when it was (board 087549a9, Ultron's third 12-08 medium on pairing; and his lows on §90, board 66782e2b; merged as main a18dcc8, 2026-12-10, Ultron GO with five lows; built on `jos/files-closed-1210`; live since the 2026-12-11 restart and web build; three of his lows on it are §92)

**The hole (his third medium).** "No device is paired" lets the admin socket approve the
first pairing code, and "no approver has Face ID" lets it set the approver mark and
confirm the first passkey: the new install, where there is nobody yet to ask. The
server read both from `server/data/chat/devices.json` and `passkeys.json` at its start,
and took a file that was missing, unreadable or malformed for an empty one
(`lib/chat-devices.mjs` and `lib/stepup.mjs`, `load`). So deleting a file and restarting
the service, both of which any process of this user can do, gave the socket a new
install's reach on a machine that had devices and passkeys the moment before.

**What changed.**
1. **A start tells three things apart, for each file** (`lib/pair-files.mjs`, `readRows`):
   *read* (a list of rows as the server writes them), *broken* (there, and not that:
   can't be read, not JSON, not a list, an entry that is no row, or an empty
   `devices.json`), *absent* (no such file).
2. **"Absent because never created" against "absent because deleted"** (the choice the
   brief asked for). Three things say a file was there before, and without any of them
   an absent file is a new install's:
   - **A note outside the data folder:** `~/.local/state/jarvis-os/pair-files-seen.json`
     (0600, beside the admin socket): each file's name, with the time it was first
     seen. Written when a start first reads the file, or when the server first writes
     it (the first pairing, the first passkey). An install from before this change gets
     its note at the first start that reads its files.
   - **The other file:** `passkeys.json` there with no `devices.json`, since a passkey is
     only ever made for a paired device. (Not the other way round: `devices.json` says
     nothing of whether a passkey was ever made.)
   - **A note that is there and can't be read:** it proves nothing was never there, so an
     absent file then counts as gone.
3. **A broken file, or one that is gone, closes pairing for the run** (`createPairGuard`,
   `closed()`; both stores hold it, and it is closed until it has judged). While closed:
   the admin socket approves no pairing code, sets no approver mark and takes none off,
   confirms no passkey and asks for no Shortcut code (each 503 with the file and the
   reason, each reported as `machine-refused`); no page starts a pairing; no device
   starts a Face ID set-up (the sheet's Set up Face ID says so, before the device makes
   a passkey nothing could confirm), and a Face ID challenge asked with no passkey read
   answers "pairing is closed", not "set up Face ID on this device first"; no ask opens. Nothing is written over a broken file or in the place
   of one that is gone (the stores' own writes throw `EPAIRCLOSED`), so what is on disk
   stays as found for whoever puts it right. The earlier rule holds and is wider: no
   passkey row is pruned against a device list that was not read, and an empty or
   foreign list is now "not read" too.
4. **A loud alert that names the file.** At the start, one page for each file at fault,
   at high priority, through `sendAlert` (ntfy and #pepper: the way that needs no paired
   device). #pepper gets the file and the reason ("devices.json is gone, though it was
   there at an earlier start", "passkeys.json could not be read (EACCES)": a code, never
   a path); ntfy one of two new fixed titles, "Paired-device list lost or unreadable"
   and "Face ID passkeys lost or unreadable". A page that did not go is tried again
   every 5 minutes until one does. The start's line reads `pairing: CLOSED: …`, and the
   passkeys' own line no longer says "0 on file" of a file it could not read.
5. **A check before a restart:** `node server/pair-files-check.mjs` reads the two files
   and the note with the stores' own checks, writes nothing, and prints each file's
   state and what the next start would conclude (exit 0 open, 1 closed; never a device
   or a count). For a go-live, a restore, or an edit by hand. (§92: it also says the
   folders it read, and a folder with neither file is `NEW INSTALL`, exit 3.)
6. **The last refusal is kept apart** (his low on §90: any later end replaced the note,
   so a refusal could be re-worded as "cancelled" or "restarted", and a confirmed card
   cleared it). `lib/machine-asks.mjs` keeps the last refusal or taking back
   (`NAMED_ENDS`) beside `lastEnd`, and each ask carries it as `named` when it is another
   end than `after`'s and less than 10 minutes old: the card says "An earlier card was
   refused on <device> N s ago. If you did not refuse it, something else did: read this
   one with care." under the first note, and `bin/chat-pair` prints a second `Note:`
   line. It is written to `server/data/chat/last-named-end.json` (0600) at each refusal
   or taking back and read at a start, so a restart inside the 10 minutes says both
   "JarvisOS restarted …" and the refusal. The wait and the 404's words stay on the last
   end, as the brief asked.
7. **`chat-pair` on a failed cancel** (his low): when the cancel call does not reach
   the server it prints "could not reach the server to cancel; a card may still be
   waiting — refuse it on a device". When the server refuses the cancel (404 or 409:
   the ask had just been answered or had ended) it prints "not cancelled: <the server's
   words> (it may have been answered a moment before; if it was confirmed, it was
   done)", where it used to print "cancelled: nothing was done" for both.
8. **§89 and §90 say when they went live** (01:05Z and 01:52Z on 2026-12-10), and their
   "not closed" lists point here for the two things this closes.

**Choices to defend.**
- **The note lives in the state folder, not beside the files.** `server/data/` is
  untracked, so a `git clean -fdx`, a wiped or re-cloned checkout, or a restore that
  leaves the folder empty takes the two files and anything kept beside them together,
  and that would read as a new install. The state folder is outside the repo, is made
  0700 at every start, and already holds the sockets and the kill files. A marker
  inside the files themselves (a count, a hash) can't say anything about a file that is
  gone.
- **Not "the folder is new or empty".** A server that ran before anything was paired
  leaves the chat's own files in the folder, so an empty-folder rule would close a new
  install at its second start. The test "a server restarted before anything was paired
  is a new install still" pins that.
- **A broken note closes; it is rewritten only by a start that read both files.** A
  note written anew from one file would make the next start read the other as never
  there: two restarts would open what one had closed.
- **An empty `devices.json` is broken.** §89 called an empty list that was read
  "knowledge: nobody is paired". The server never writes one (a revoked device keeps
  its row), so `[]` there is the same hole with two more characters. The README's
  break-glass marks rows revoked and still works (a test runs it under the guard). An
  empty `passkeys.json` is what the server writes when the last passkey went, and reads.
- **An entry that is no row breaks the file.** Such entries used to be dropped, and the
  next save then wrote the file without them. A dropped row could be the only device or
  the only holder, so the file is left alone and the run closed instead.
- **Either file closes everything the socket grants by itself.** One verdict is simpler
  to reason about than which power rests on which file, and no closed state has a
  holder, so nothing can be asked either.
- **Approver off is refused too.** With the passkeys unread nobody is a holder, so the
  last holder's off would pass for one that needs no Face ID, and after the file is put
  back its passkey would be pruned: the no-holder state by another road.
- **A paired page's revoke stays.** It takes power away and is how a lost device is
  shut out; refusing it while closed would be the worse failure.
- **Both lines refuse.** The admin router checks first and reports; each store refuses
  by itself, and its write throws even if nothing told it "closed" (tested with a store
  wired with no guard).
- **The page is the guard's own, not a chat event.** A chat event's ntfy half is one
  fixed title and its alerts are capped per kind; this needs the file in the title and
  must go out even with nothing paired. The socket's refused tries are chat events
  (`machine-refused`, capped at one push per 10 minutes).
- **`named` is beside `after`, not instead of it.** `after` still says how the LAST card
  ended, which §90 chose on purpose; `named` is only shown when it is another end. Its
  words are shorter than `after`'s, because two full warnings pushed the buttons off a
  phone's screen in the headless pass.
- **The file for it is read with suspicion:** only the two named ends, only with a
  time, a time ahead of the clock counted as now (so a forged one can't make a note
  that never ends), the name cleaned as a pairing cleans one. A file that can't be read
  is no note, and the restart's own note still shows.
- **One small fix on the way:** a pairing whose write failed left its device in the
  list in memory (never usable: its cookie was not handed over). It is taken out again.

**Not closed (for Ultron's judgement).** The guard tells a file that is gone or damaged
from one that was never there, and nothing more. A process of this user that writes
the files well is taken at its word: a row of its own in `devices.json`, a
`passkeys.json` emptied to `[]` (closed by §92, unless the note goes with it), or both
files and the note removed together, which is a new install. The README says so ("What
this does not close"). While pairing is
closed for `passkeys.json`, a paired page's revoke is done at once, the last holder's
too, since no Face ID can be asked; after the file is put back that device's passkey is
pruned. A Shortcut key made before `devices.json` was lost still sends. Closed lasts
for the run: nothing re-reads the files, so the fix needs a restart. A file removed
under a running server is written again at its next save, since memory is what counts;
it only bites at a restart that comes first, and then closes. The server keeps no
backup of the two files (a follow-up idea is on the report). ntfy carries only the
fixed title; the reason is in #pepper and the log. Jeff's three open picks are
untouched: the typed check word (77b7180a), removing any holder (42278d8f), who may
refuse (562fbb44).

**Files.** New: `server/lib/pair-files.mjs`, `server/pair-files-check.mjs`,
`server/test/pair-files.test.mjs`. Changed: `server/lib/chat-devices.mjs`, `stepup.mjs`,
`machine-asks.mjs`, `chat-routes.mjs` (the admin router), `shortcut-routes.mjs` (one
line), `chat-events.mjs`, `ntfy-note.mjs`, `server/server.mjs`, `bin/chat-pair`; page:
`web/src/lib/orbit/machine-ask.js`, `web/src/orbit/MachineAsk.jsx`. Tests:
`passkey-asks.test.mjs`, `machine-asks.test.mjs`, `web/test/orbit-machine-ask.test.js`.
README: "When a pairing file is lost or unreadable" (new), and lines in "What the admin
socket does alone", the break-glass, the backup paragraph and "What this does not
close".

**Checked (2026-12-09, evening ET).** Server 2,519 of 2,519 (21 new tests; 2,498
before) in local time, `TZ=Asia/Tokyo` and under umask 077; web 453 of 453 (1 new; 452
before) in both time zones; `oxlint` on the touched files: nothing new (`server.mjs` and
`chat-routes.mjs` warn on lines from before); `vite build` to a scratch folder (the live
`web/dist` did not move). Mutation check in scratch copies: 136 mutants, all caught,
each of the three runs with four no-change baselines that passed. A first pass had
found two test gaps and one dead check: the millisecond at which the kept refusal ends,
the socket's answer carrying `named`, and a check in the note's writer that its callers
already make; the tests were added and the dead check removed. It also showed a race in
the new tests themselves: the stores do not wait for the note's write, and a test that
"restarted" in the same moment could read the note before it landed. The tests now wait
for it; a real restart is another process. A headless pass, 53 checks, all passed:
Chrome through playwright-core, a scratch https server wired as `server.mjs` wires the
guard (the note in a state folder of its own, the two files in a data folder), started
five times by the check over one install, two devices each with its own virtual
authenticator, and the real `bin/chat-pair` against the scratch socket. It covered: a
whole new install under the guard (the first device, both marks, the first passkey by
its code at a pty) and the note written 0600 outside the data folder; a card refused on
an approver with no Face ID, the next one cancelled by SIGINT, and the third showing
both notes at the terminal and on the card, at 390 px and at 1440 px dark, both above
what the card asks, with no sideways scroll; that card confirmed with Face ID, and the
next one (a page's own ask) still saying the refusal, alone; a restart, after which the
terminal and the card say the restart and the refusal; `passkeys.json` torn: the
start's CLOSED line, the page under its title, `approver … on`, `approver … off` and
`shortcut-code` refused with the file and the reason, the paired phone still in the
chat, its Face ID set-up refused in the sheet with the same words (they fit 390 px),
the file byte for byte as found; `devices.json` moved away: CLOSED, the page, the
passkey rows kept, the phone on the pairing screen and its try answered with the reason
(fits 390 px), `chat-pair <CODE>` refused, nothing written in the file's place; the
file put back: open, the old cookie works, both passkeys count; no policy violation or
page error. The same check against a page built without the second note failed 5
checks, so it sees it. The channel's e2e (Jarvis's repo, the 12-09 scratch copy with
the 12-08 patch) against a copy of this worktree's `server/` and `bin/`: 19 of 21, the
same two (19 and 20) that fail on main. **Not checked:** anything live, the live files
included (step 1 of the go-live reads them; this run did not); Safari and a real Face
ID sheet; `chat-pair` at a real terminal by a person; `server.mjs` started as a whole
(its new lines are pinned by source tests: the guard made before both stores, judged
after both loads and before the asks and every router); a real ntfy or #pepper post of
the new page (the tests' pager is a stub; the two titles pass `ntfy-note`'s sweep).

**Go-live (merged 2026-12-10 13:45Z; the restart waits on Jeff; if §92 is merged
before it, one restart covers both and §92's go-live adds nothing to these steps).**
1. Before the restart, in the main checkout: `node server/pair-files-check.mjs`. It
   reads the live `devices.json`, `passkeys.json` and the note, writes nothing, and
   prints states only. It must end `the next start: pairing open` (the note will read
   "not there" the first time). If it says CLOSED, do not restart: with `devices.json`
   at fault the restart would leave no paired device until the file is put right.
2. One Control Room restart with no agent runs going, and a web build
   (`npm --prefix web run build`), in either order: the old page ignores `named`, and
   the new page against the old server finds none. `bin/chat-pair` changes at the merge
   and works against the old server. Nothing in config.
3. The start must log `pairing: N devices paired, so the admin socket approves no
   pairing code …`, not `pairing: CLOSED`, and
   `~/.local/state/jarvis-os/pair-files-seen.json` exists afterwards (0600, both
   names). For 30 s after the restart every ask is refused, as since §90.
4. Open JarvisOS on each device so it loads the new page.

To go back: revert the commit, restart, rebuild. The note and `last-named-end.json`
stay on disk and the older code reads neither.

**Jeff's checks after go-live (a device and a terminal; not checked here).** Nothing
needs doing. To see the second note: `bin/chat-pair shortcut-code Test` at the Mac,
Refuse on a device; 30 s later the same command, then Ctrl-C; 30 s later the same
command again: the terminal prints two `Note:` lines and the card two notes, "cancelled
at the Mac mini" and "An earlier card was refused on <device>". Ctrl-C ends it. The
closed state is not something to try on the live files.

## 92. Ultron's three lows on §91: the check's NEW INSTALL, the note's passkey mark, three tries of a file that can't be read (board 66782e2b, his 12-10 read of `jos/files-closed-1210`; merged as main 02706ff, built on `jos/files-lows-1210`; live since the 2026-12-11 restart, with §91; his second round of lows on it is §93)

Ultron's GO on §91 came with five lows. Three are built here; one is recorded; one
is folded into Jeff's open pick on removing a holder (42278d8f) and is not built.

**1. The check before a restart passed an empty folder.** `node
server/pair-files-check.mjs` run where there are no pairing files (a worktree, whose
`server/data/chat` is empty; a mistyped `--data`) printed both files "not there" and
"the next start: pairing open", exit 0: the words a go-live waits for, said of the
state in which the socket approves the first pairing code. Now:
- it prints the two folders it read first (`data folder:`, `state folder:`, whole
  paths), whatever it finds;
- a folder with neither file and nothing noted prints `NEW INSTALL: devices.json and
  passkeys.json are not in <folder>, and nothing says they ever were. At the next start
  no device would be known, and the admin socket would approve the first pairing
  code.`, a line on what to do, and exits 3. It never says "pairing open" there;
- `--new-install` says a new install is expected: exit 0, and the last line still says
  `pairing open, as a NEW INSTALL (--new-install)`. The flag only allows a new install:
  closed stays exit 1, and paired devices read as before;
- with paired devices and Face ID the output still ends `the next start: pairing open`,
  exit 0, so §91's go-live step reads as written.
Exit codes: 0 open, 1 closed, 2 usage, 3 a new install nobody announced.

**2. `[]` in `passkeys.json` reopened the Face ID bootstrap.** An empty list is what the
server writes when the last passkey went, so §91 read it as "no approver has Face ID":
with every device still paired, the socket then set approver marks and confirmed the
first passkey by itself. One small write and a restart, not "both files plus the note".
- **The note keeps a mark, `"passkey-held"`** (in
  `~/.local/state/jarvis-os/pair-files-seen.json`, beside the two names): set when a
  start, or a write of the server's, counts a passkey; taken off only when the running
  server itself writes a list in which none counts (the last holder's mark off or its
  revoke, each behind that device's Face ID since §88).
- **A start that finds the mark and no passkey that counts is closed**
  (`judgePairFiles`, `why: 'none-count'`): "passkeys.json holds no passkey that counts,
  though one counted before and this server did not take the last one away", paged
  under "Face ID passkeys lost or unreadable", with everything §91 closes.
- **"Counts" is the start's own count, not the file's length.** A row counts only for a
  device that is paired and marked approver, so the rule also catches rows swapped for
  rows that count for nothing, and the holder's row in `devices.json` unmarked or
  marked revoked by hand (or an older `devices.json` restored beside the passkeys).
  A rule on `[]` alone would have been passed by one made-up row.
- **Nothing is taken out of the file in that case.** The start used to take out every
  row whose device is no paired approver. When that would leave none counting, the
  passkey store first asks the guard's note (`held`); with the mark set the rows stay
  as found (`kept: 'last'`, said in the `stop:` line), so putting the right
  `devices.json` back brings the passkeys back. The judgement goes by that same read
  of the note.
- **A closed run never moves the mark.** A page's revoke of the last holder while
  pairing is closed for `passkeys.json` is done at once (§91), and would otherwise take
  the mark off and open the next start. That road now ends closed.
- **A note that can't be read closes this case too** (nothing says a passkey never
  counted), and such a note is no longer rewritten by a start at which none counts.
- **An install from before the mark** (the note has the two names, or is not there):
  a start that counts a passkey sets the mark; one that counts none is open, as it was.
  So the first start with this code closes nothing that §91 leaves open.
- `pair-files-check.mjs` counts the same way (`isPairedApprover`, one rule for the
  start and the check) and says "no passkey in it counts for a paired approver" and
  whether the note has the mark. Open with none counting ends `pairing open; no Face ID
  passkey counts, so the admin socket sets the approver mark and confirms the first
  passkey`.

**3. One read decided a whole run.** A file that can't be read (anything but "no such
file") is now tried three times, 300 ms and 700 ms apart, before it is called broken
(`readText`, `READ_RETRY_WAITS_MS`); the note is read the same way, and so does the
check. A file that is not there is an answer at any try; one that was read and is not
the list this server writes is not tried again (writes are a temp file and a rename, so
a torn read is not a thing). A read that came good is one log line: `pairing:
devices.json could not be read at first (EIO); it was read on try 2`.

**Recorded, not changed (his fifth low).** `saveNamed` is not awaited in `settle`
(`lib/machine-asks.mjs`), so a kill in the instant after a refusal can lose
`last-named-end.json`. The restart's own note and the 30 s hold still apply; the cost
is one "refused" note not shown beside "restarted". Left as it is.

**Not built (his third low, Jeff's pick 42278d8f).** While pairing is closed for
`passkeys.json` a page still revokes any device at once, the last holder included.
What changed here is only where that leads: the next start is closed, not the Mac's.

**What this costs: the break-glass has one more step.** The README's break-glass for a
lost last holder (rows marked revoked, passkey rows removed, by hand) now ends closed
unless the note is removed too: the note says a passkey counted, and a hand edit is
"something else than this server". The README says so, the check says CLOSED before
the start if it was forgotten, and the start writes the note anew from the files it
reads. That is the accepted line: getting back to "the Mac confirms by itself" takes a
write in the data folder and one in the state folder.

**Choices to defend.**
- **Count, not length** (above): the brief's example was the empty list; a rule that a
  one-row file walks past would have been the same low again next week.
- **The mark is taken off by the server's own write, not by Face ID as such.** The
  store's write of a list with none counting is the one place every legitimate removal
  passes through; who may ask for it is the routes' business (§88).
- **File first, then the note.** The server writes the emptied list, then the note,
  not awaited (as the names are). A stop between the two leaves the mark, and the next
  start closed: the safe side, said in the log if the note's write fails ("the next
  start closes pairing over passkeys.json until the note is removed"). Note first
  would fail open for that instant.
- **Remove the note, not edit it.** The break-glass says "remove the file": one step
  that can't leave bad JSON, and with both files read the start rebuilds it.
  (`"passkey-held": false` works too; only a time written as text is a mark.)
- **Exit 3, not 1, for NEW INSTALL.** Closed and "you are looking at the wrong folder"
  are different mistakes, and a script can tell them apart.
- **The flag allows, it does not assert.** `--new-install` on a paired install is
  exit 0 with the plain words; making it fail there would add a second way to be wrong.
- **The folders are printed.** The check's header promised "never a device, a name, a
  count": a path is none of those, it is what Ultron asked for, and it is the only
  thing that shows the wrong-folder mistake when the live note makes it read CLOSED.
- **Three tries, about a second, and the note too.** The start is held for at most a
  second a file; a transient that outlasts that is worth a page.
- **`isPairedApprover` is one function** (`lib/chat-devices.mjs`) for `server.mjs` and
  the check, so the check can't count differently from the start.

**Not closed (for Ultron's judgement).** Jeff accepted, for now, that a process
running as him outside the fence that can write both `server/data` and the note gets
in; this does not try to solve that. Concretely: `passkeys.json` emptied or removed
*with the note* is a paired install with no Face ID yet; a row forged whole (a device
row with the mark, and a passkey row for it) is a holder. Both are in the README. The
mark's own false alarms, all of which close and none of which lose anything: a stop
between the server's write of the emptied list and the note's; a note that could not
be written then; a removal whose passkey write failed (the row is still on file at the
next start). The way out of each is the break-glass's last step. A closed run still
serves what it read, so devices chat and answer cards meanwhile. Jeff's three open
picks are untouched: the typed check word (77b7180a), removing any holder (42278d8f),
who may refuse (562fbb44).

**Files.** `server/lib/pair-files.mjs` (`readText`, `HELD_MARK`, `judgePairFiles`,
the guard's `held`, `markFor`, `seen(file, count)`), `server/lib/stepup.mjs` (`load`'s
`held`, `onSaved(count)`, `readPause`, the `stop:` line), `server/lib/chat-devices.mjs`
(`isPairedApprover`, `readPause`), `server/server.mjs` (three lines),
`server/pair-files-check.mjs`. Tests: `server/test/pair-files.test.mjs` (18 to 23
tests), one source pin in `passkey-asks.test.mjs`. README: "When a pairing file is
lost or unreadable", the break-glass, the backup paragraph, "What this does not
close". No page change, nothing in config.

**Checked (2026-12-10).** Server 2,524 of 2,524 (5 new tests; 2,519 before) in local
time, `TZ=Asia/Tokyo` and under umask 077; web 453 of 453 in both time zones (no page
change); `oxlint` on the touched files: nothing new (`server.mjs` warns on a line from
before). The new tests against main's behaviour (an export of a18dcc8 with only the
three new names added): 14 of the 23 tests in `pair-files.test.mjs` fail, and the
source pin in `passkey-asks.test.mjs`. Mutation check in scratch copies: 118 mutants,
all caught, in two runs each with two no-change baselines that passed. A headless
pass, 83 checks, all passed: Chrome through playwright-core, a scratch https server
wired as `server.mjs` wires the guard (the note in a state folder of its own), started
nine times by the check over one install, two devices each with its own virtual
authenticator, the real `bin/chat-pair` and the real `pair-files-check.mjs` against the
scratch folders. Beyond §91's 53 it covered: the note with its three keys after the
first passkey; the check on the open install (the folders, `pairing open`, exit 0);
`passkeys.json` emptied to `[]`: the check says CLOSED first (exit 1), the start's
CLOSED line, the page under the passkeys' title, `approver … on`, `approver … off` and
`shortcut-code` refused with the reason, the phone still in the chat, its Face ID
set-up refused in the sheet with the same words (they fit 390 px; screenshot read),
the file and the note as found; both holders unmarked in `devices.json` by hand:
CLOSED, the `stop:` line saying two rows stay, the passkeys byte for byte, the Mac
unable to put a mark back; both files put back: open, two can confirm, and a card
confirmed with the phone's Face ID (nothing was lost); the server's own way: the Mac's
mark off at the socket (not the last holder, the mark stays in the note), the phone's
off confirmed with its own Face ID, the list written `[]` by the server, the mark gone
from the note, the check "open; no Face ID passkey counts", the next start open with
nothing paged, and the Mac setting the first mark again; the check on an empty folder:
`NEW INSTALL` with the folder, exit 3, and exit 0 with `--new-install`, nothing
written; no policy violation or page error. The same check against a copy with the
none-count rule and the NEW INSTALL answer taken out failed 8 checks and then stopped,
waiting for a refusal that never came (the Mac's mark came off, a first passkey was
made), so it sees the hole. The
channel's e2e (Jarvis's repo, the 12-09 scratch copy with the 12-08 patch) against a
copy of this worktree's `server/` and `bin/`: 19 of 21, the same two (19 and 20) that
fail on main. **Not checked:** anything live, the live files and the live note
included (the check was run only on scratch folders and on this worktree's own empty
data folder with a scratch `--state`); a file that is truly unreadable for a moment on
the real disk (the tests use an injected read, a folder in the file's place and
`chmod 000`); `server.mjs` started as a whole (its three changed lines are pinned by
source tests, and the scratch server uses the same three); a real ntfy or #pepper post
of the new reason (the pager is a stub; the title is §91's); Safari and a real Face ID
sheet.

**Go-live (after C&P).** Nothing beyond §91's steps, whichever lands first:
1. In the main checkout, `node server/pair-files-check.mjs`. With this merged it
   prints the two folders first and must still end `the next start: pairing open`
   (exit 0). `NEW INSTALL` (exit 3) means the wrong folder; CLOSED (exit 1) means do
   not restart.
2. One Control Room restart with no agent runs going. No web build is needed for §92
   (§91 needs one). `bin/chat-pair` is unchanged.
3. The start logs `pairing: N devices paired …` and the note then holds three keys:
   the two names and `passkey-held` (0600).
To go back: revert the commit and restart; the older code ignores the extra key.

**Jeff's checks after go-live.** Nothing needs doing. The closed state is not
something to try on the live files.

## 93. A phone paired again says how it gets Allow, and reads its mark again; Ultron's second round of lows on the pairing note (board 880d0333, and his four 12-10 lows on main 02706ff, board 66782e2b; merged as main fbf0bc2, live since the 2026-12-11 restart and web build, which brought §91 and §92 live too; his 12-11 lows on it are §94)

**The bug (880d0333).** A device's home-screen app was deleted and added again (to get
a new label). Removing a home-screen app on iOS takes its storage, the device cookie
included, so the app added again asked to pair and was approved from another device's
page as a new device. A new
pairing starts with no approver mark (`lib/chat-devices.mjs`: `approver: false`, and a
revoke clears it too), and the verdict route allows only from a device with the mark.
So that page's cards were Deny-only, while another device, which has the mark, could
Allow. Allow needs the mark, not a passkey: the brief's
guess (a counted passkey) was close but not it. The card did give a reason, `this device
is not marked as one that may allow (bin/chat-pair approver, on the machine)`, but only
when no other reason came first, without saying how, and since §87 that command alone
does nothing until a device with Face ID confirms it.

The old device's row stays as it was (its mark, its Face ID passkey if it had one, its
push subscription) until it is revoked: nobody holds its cookie any more, so it can never
answer again, yet it still counts as a device that "can confirm" and still gets pushes.

**What changed (page only).**
- An open card on a device with no approver mark says so whatever else it says
  (`notApprover` in `permissionView`), with new words: `this device has no approver mark
  yet: a device starts without one when it is paired, or paired again`.
- Under the reasons, folded so the buttons stay in view on a phone, "How to allow from
  this device": where (`At the Mac mini, in a terminal in the claude-control-room folder,
  run:`), the command for this device, and who confirms (`A card then shows on the Chat
  tab of each paired device: confirm it with Face ID on one that can already allow. Allow
  then shows here. Nothing on this page alone gives the mark.`). The command named the
  device by its name when the name was plain (`approverCommand`); §94 changed it to the
  device's id, since a name typed on a phone can hold a character typed otherwise at the
  Mac.
- The page read its own record (name, mark) only at load, so once the mark was given its
  cards stayed Deny-only until a reload. It now reads `/api/chat/status` again whenever
  an ask ends (`askEnded`, `lib/orbit/machine-ask.js`) and whenever its stream opens
  (back from the background). One more GET per stream open and per ask end.

**Not built (said, for Jeff or Ultron).** A way to ask for the mark from the page itself
(a button on the non-approver's card that opens the approver-on ask for a holder to
confirm): that is a new kind of ask a non-approver page may open, so a new budget and a
new surface; proposed on the board instead. Nothing changes on the server for the bug.

**Ultron's second round of lows on §92 (board 66782e2b).**
- **L1, the mark decided before the queue.** `seen()` compared the count with the note
  before its write was queued, so a write that counted one, told while the write of none
  was still taking the mark off, was skipped as "already marked" (and the other way
  round), leaving the mark wrong. Now `seen()` only records what it was told (the file,
  and the last whole count) and queues `settle`, which works out what the note owes
  inside the queue (`owed()`: the files this run knows are there, the mark as the last
  count says). Writes told while the queue is busy settle from the last count, so the
  mark is not taken off and put back in between. A write that tells no whole count
  leaves the last one standing.
- **L1, retry a failed mark-off.** A note that can't be written is tried three times over
  about a second (`READ_RETRY_WAITS_MS`, the guard's `pause`), then again every 5
  minutes (`retryMs`, one timer at a time) until nothing is owed. Any owed change is
  retried, not only the mark coming off: a mark that can't go on is the fail-open side.
- **L2, a mark that could not be written was only logged.** After the three tries it is
  paged once a spell (ntfy `Pairing note not written`, a new fixed title; #pepper gets
  `noteWords`: the code, the retry, and what a start would get wrong while it lasts).
  The page is not awaited, so a start is never held for it; one that did not go is a log
  line. A write that comes good is `pairing: the note (pair-files-seen.json) was written
  on a later try`, and the next failure is a new spell. `pair-files-check.mjs` also says
  `pair-files-seen.json: does not say that a passkey counts, though one does` when the
  mark is missing (open, exit 0).
- **L3, the false alarm read as tampering.** The none-count words now name both causes:
  `passkeys.json holds no passkey that counts, though the note says one counted before:
  either the files were changed outside this server (passkeys.json emptied or its rows
  swapped, the holder unmarked or revoked in devices.json by hand, an older copy put
  back), or this server took the last one away and a write of that failed or was cut
  short`. The comment over `forget` in `lib/stepup.mjs` said `load` drops the row a failed
  removal left; it does only while another passkey counts, and for the last one the start
  is closed (the false alarm, way out: the README's, remove the note). Rewritten.
- **L4, the check was silent with no device paired.** With every row in `devices.json`
  revoked it now prints `NO DEVICE PAIRED: every row in devices.json is revoked, so at the
  next start the admin socket would approve the first pairing code, from whoever asks
  first.` and ends `the next start: pairing open, with no device paired`. Still exit 0:
  the server reaches that state by itself (every device revoked from a page), unlike a
  wrong folder.
- One dead condition went: `judge` rewrote a broken note only when "both files were read
  and the start is open", but open with a broken note already means both were read
  (a missing file or none counting is closed then); a mutant showed it.

**Choices to defend.**
- The last count is kept as told (synchronously), not inside the queue: with the queue's
  order alone the note would still end right, but it would pass through "no mark" while a
  passkey counts, and a stop at that moment fails open. A test pins one write, mark set.
- Retry every owed change, page once a spell, every 5 minutes: the files' own pages use
  that interval, and a page per failed write would flood.
- The how-to is folded: two warnings on one card once pushed its buttons off a 390 px
  screen (§91). Folded, Deny stays in view at 390 x 844 (headless check).
- No live refresh pushed from the server: the page asks again when an ask ends, which is
  when a mark changes by the ways a page can see; a mark changed some other way (the
  socket while nobody has Face ID) shows at the next stream open.

**Files.** `server/lib/pair-files.mjs` (`owed`, `settle`, `tellNote`, `noteWords`, the
none-count words, `seen`, `judge`), `server/lib/ntfy-note.mjs` (`pairNote`),
`server/lib/stepup.mjs` (a comment), `server/pair-files-check.mjs` (two lines),
`server/test/pair-files.test.mjs`; `web/src/lib/orbit/chat.js` (`notApprover`,
`NOT_APPROVER`, `approverCommand`, `APPROVER_HOW`), `web/src/lib/orbit/machine-ask.js`
(`askId`, `askEnded`), `web/src/orbit/Chat.jsx` (`ApproverHow`), `web/src/orbit/useChat.js`
(`refreshDevice`), `web/src/orbit/orbit.css` (`.o-chat-card-how`), two web test files.
README: "Approvers", the home-screen paragraph, "When a pairing file is lost or
unreadable".

**Checked (2026-12-11).** Server 2,525 of 2,525 (one new test, and new checks in four)
in local time, `TZ=Asia/Tokyo` and under umask 077; web 455 of 455 in both zones (two new
tests); `oxlint` on the touched files: clean. Mutation check in scratch copies: 44
mutants, all caught, with three no-change baselines that passed (among them the old
`seen()` early return, the count told inside the queue, no retries, no page, a page every
failure, the timer flag, each check line, each name rule). A headless pass, 28 checks,
all passed: Chrome through playwright-core, a scratch https server with the worktree's
real chat routes, approvals on in parity, the real `bin/chat-pair` on a scratch socket,
CDP virtual authenticators. It played the case through with invented devices: a first
device (approver, Face ID by code), a second (marked and given Face ID through the
first's asks), the second's app gone and a new app paired on the first; the new card
Deny-only with the reason and the folded how-to, Deny in view at 390 x 844, no sideways
scroll, dark mode readable; the first device's card with Allow once and no how-to; the
card's own command run at the "Mac", the ask confirmed with the first device's Face ID,
Allow showing on the new page's open card with no reload, a two-tap Allow recorded as by
the new device; the old row revoked from the first device at once (it still a holder),
the new device's mark kept; no page errors or policy violations. The same check against main's
page failed at the reason and then stopped (no how-to), and before the `useChat` change
Allow showed only after a reload. **Not checked:** the live files and note (read
nothing in `server/data`), a real phone, Safari and a real Face ID sheet, a real ntfy
or #pepper post of the note's page (the pager is a stub), the 5-minute timer in real
time (tests fire it by hand), and `server.mjs` started as a whole (its lines are
unchanged).

**Go-live: done** (main fbf0bc2, one restart and one web build on 2026-12-11, with §91 and
§92). To go back: revert the commit, restart and build.

**For a device paired again (what the owner does; nothing here does it).** In order:
1. On the new page: Chat settings, turn notifications on (pushes go to the old row's
   subscription until it is revoked).
2. At the Mac, in the claude-control-room folder: `bin/chat-pair approver <id> on` (the
   card's how-to shows it; `bin/chat-pair --devices` lists the ids), then confirm the card with Face ID on a device that holds it. Allow then shows on the
   new page (before this change, after a reload of the app).
3. From a paired page, Chat settings: revoke the old row. It is done at once while
   another device holds Face ID, and takes the old row's mark, passkey and pushes. If the
   old row was the LAST holder, it is an ask its own Face ID must confirm, which a deleted
   app can't: that is the README's break-glass, so do step 4 first.
4. Optional (needed in that last case): Face ID on the new page (its Stop or Restart
   Jarvis sheet, Set up Face ID), confirmed on a holder.

**Renaming the home-screen label without a new pairing:** none that this repo controls.
The label is taken from the page (`apple-mobile-web-app-title`, the manifest's name) when
the app is added, and as far as known iOS offers no rename of an added web app (not
verified on a device). Any re-add is a new pairing, so the steps above follow it.

## 94. Revoked device rows: hidden from the lists, and taken out on a command; Ultron's 12-11 lows on §93 (boards f590c8c1 and 06223c6d; merged as main 02c69f7, built on `jos/devices-1211`; live with the next restart and web build; Ultron's lows on it are §95)

**Revoked rows (f590c8c1, Jeff 12-11: "clear out the revoked devices from the list").**
A revoked device keeps its row in `devices.json` (`revokedAt`, mark off, no push), so
the file is never an empty list (a start reads that as broken and closes pairing), and
every revoke stayed in both lists for good.
- **Hidden by default.** `bin/chat-pair --devices` lists active rows and ends `N revoked
  rows not shown: --devices --all lists them, forget-revoked takes them out` (`no active
  devices` when none is); `--devices --all` lists every row, a revoked one as `(revoked
  <time>)`. The Settings sheet lists active rows, with a "Show revoked (N)" button under
  the list when there are any; shown, the rows are greyed as before, with no Revoke, and a
  line says `bin/chat-pair forget-revoked` takes them out (`deviceRows`, `revokedToggle`,
  `REVOKED_FORGET_HINT` in `lib/orbit/chat.js`). Both read the same routes as before.
- **Taken out on a command.** `bin/chat-pair forget-revoked [--older-than <days>]` lists
  the revoked rows (all, or those revoked at least that long ago), waits for a typed
  `yes` at a terminal, and posts exactly the ids it listed to `POST
  /admin/devices/forget` (`forgetRevoked` in `lib/chat-devices.mjs`). An active id among
  them refuses the whole call (409, nothing changed); an id that is no row comes back as
  `missing`. When every row would go, the one revoked last stays (`kept`), so the file is
  never empty. On the live socket it runs only at a terminal (exit 2 otherwise, like
  `approver … on`); a harness's socket runs it without a terminal and without the
  question. Refused while pairing is closed (503 with the closed words, `machine-refused`
  as for the rest), since it writes `devices.json`.
- **Alerted, with an audit line per row.** Each row taken out is one log line
  (`device-forgotten`: the whole id, when it was paired and revoked, by whom); each call
  that takes any out is one alert (`devices-forgotten`, in `ALERTED_KINDS`: how many, up
  to 10 names, and the row kept if one was). A call that takes none out writes nothing
  and tells nothing.

**Why no Face ID for it (a choice to defend).** A revoked row grants nothing: no cookie
of it authenticates (`active()` only), a revoke took its mark and push subscription,
and its passkey went with the revoke (`deviceEvent` → `stepUp.forget`). So who is paired,
who may allow and who holds Face ID read the same before and after, and so do the
machine's first-device rule (active rows only), the passkey store's `isPairedApprover`
(a row that is gone and one that is revoked both answer false), the pairing note (it
names files and a passkey mark, never a device) and the start's `pairing:` line. A test
boots the whole start over the files before and after and compares the verdict, the
passkeys loaded, the start line and the note byte for byte; another runs the
every-row-revoked case (open, 0 paired, the last row kept). What it can remove is the
history, so `bin/chat-pair` makes it a person's step: a terminal on the live socket and
the typed `yes`. Those are the tool's checks only; the route takes ids from any caller on
the socket, so the alert and the log lines are the record (§95, L1). A `passkeys.json` row left on file for a device that is gone counts for
nothing at the next start, as for a revoked one (the `kept: 'last'` case of §91 is
unchanged: forgetting the row does not reopen it, the note still closes it).

**Not built.** No automatic pruning after N days (a timer that deletes would be a write
nobody asked for at that moment; `--older-than` covers the use); no button on the page
to take rows out (a new write surface from a page, for rows that already do nothing).

**Ultron's 12-11 lows on §93 (06223c6d).**
1. **The note's page covered only the first change owed in a spell**, and a spell that
   came to owe nothing ended without a write and so never ended: the next failure was
   neither said nor paged. Now the spell remembers which change it said and paged
   (`kindOf`: the files owed and the mark), says and pages again when the change owed is
   another, and ends when nothing is owed (`pairing: the note (pair-files-seen.json) owes
   no change any more: what it could not take no longer applies`). The words for a note
   owing files and the mark at once now name both (`markTail`).
2. **The how-to command names the device by its id** (`bin/chat-pair approver <id> on`;
   `approverCommand(id)` takes only 16 lower-case hex characters), with `bin/chat-pair
   --devices lists each device's id beside its name.` under it. A name typed on a phone
   can hold a curly apostrophe, which the Mac's keyboard types straight, and then the
   command finds `no such active device`. The status route already sent the id.
3. **§93 named live devices and restart times** in this public repo: rewritten in general
   terms ("a device", "another device"), times dropped, and §91-§93 marked live.
4. **`refreshDevice` could apply status answers out of order.** Every read of the page's
   own record now goes through one `latestReads()` (`lib/orbit/latest.js`): only the
   newest read applies, a failed one applies nothing, and an unpaired page takes a ticket
   so a read still in flight can't put the device back. The first load takes one too,
   and sets the record before applying the status (a read the status starts is newer).
5. **`NO DEVICE PAIRED` said "every row is revoked"** of a list with no rows: it now says
   `devices.json holds no active row`.

**Files.** `server/lib/chat-devices.mjs` (`forgetRevoked`, `FORGET_MAX`),
`server/lib/chat-routes.mjs` (`POST /admin/devices/forget`), `server/lib/chat-events.mjs`
(`device-forgotten`, `devices-forgotten`), `server/lib/pair-files.mjs` (`kindOf`,
`saidKind`, `pagedKind`, `markTail`), `server/pair-files-check.mjs`, `bin/chat-pair`
(`--devices [--all]`, `forget-revoked`); `web/src/lib/orbit/chat.js` (`approverCommand`,
`APPROVER_HOW`, `deviceRows`), `web/src/lib/orbit/latest.js` (new),
`web/src/orbit/useChat.js`, `web/src/orbit/Chat.jsx`, `web/src/orbit/orbit.css`
(`.o-chat-revoked-toggle`). Tests: `server/test/devices-forget.test.mjs` (new),
`server/test/pair-files.test.mjs`, `web/test/orbit-latest.test.js` (new),
`web/test/orbit-devices.test.js` (new), `web/test/orbit-chat-elsewhere.test.js`. README:
the page's routes, "Approvers", the admin socket's table, "Revoked rows" (new), the note's
retries, the check's lines.

**Checked (2026-12-11).** Server 2,532 of 2,532 in local time, `TZ=Asia/Tokyo` and under
umask 077 (seven new tests: five in `devices-forget.test.mjs`, a whole start before and
after taking rows out, the note's spell kinds; `allRefused` now tries forget-revoked on
every closed start); web 459 of 459 in both zones (four new tests, among them a pin of
`useChat`'s wiring); `oxlint` on the touched files: clean. Mutation check in scratch
copies: 76 mutants over four runs, with no-change baselines that passed in each; 71
caught at once. Of the five that survived, two pointed at redundant code (a per-name
one-line cut the whole line already makes; a count beside the names it counts) and two
were equivalent (a sort of files that only grow, the `'some'` of an empty event), all
four removed, and one (another file owed with the same mark) got a test; each change
re-run and caught. `bin/chat-pair forget-revoked` at a pseudo-terminal against a scratch
socket: `no` stops with nothing taken out (exit 1), `yes` and ` YES ` take the listed
rows out, `--older-than 30` takes only the row revoked 40 days before, not the one revoked 5 days before. A headless pass, 38
checks, all passed: §93's run (Chrome through playwright-core, a scratch https server
with the worktree's real chat routes, the real `bin/chat-pair` on a scratch socket, CDP
virtual authenticators) with the how-to's command now the new device's id, split and
run at the "Mac" as shown; then the Settings sheet after the revoke (the revoked row out
of the list, "Show revoked (1)", shown greyed with no Revoke and the hint, hidden again,
no sideways scroll at 390 px, dark mode), `chat-pair --devices` counting it,
`chat-pair forget-revoked` taking it out with holders and marks unchanged, and no
toggle after; no page errors or policy violations. **Not checked:** the live files
(nothing in `server/data` read), a real phone and Safari, the out-of-order status race
in a browser (a unit test and a source pin only), a real ntfy or #pepper post of the
new alert, and `server.mjs` started as a whole (its lines are unchanged).

**Go-live (after C&P).** Server and page both: one Control Room restart with no agent
runs going, and one web build, either order (the page reads the same routes; an old page
against the new server shows revoked rows as before, and the new page against the old
server works too). Then, at the Mac in a terminal: `bin/chat-pair --devices --all`, and
`bin/chat-pair forget-revoked` to clear the revoked rows (Jeff's ask). To go back: revert
the commit, restart and build; rows already taken out stay out (the log lines keep their
ids and dates).

## 95. Ultron's 12-11 lows on §94: who checks forget-revoked, an older good read applies, id before name, keys of a gone device (board 0fa88ee3; merged as main 94e2b80, built on `jos/devlows-1211`; live with the next restart and web build; Ultron's three lows on it are §96)

1. **L1, the docs read as if the server held forget-revoked's gate.** The terminal check
   and the typed `yes` are `bin/chat-pair`'s alone: `POST /admin/devices/forget` takes the
   revoked ids it is sent from any caller on the socket. The README's admin-socket table,
   its "Revoked rows" paragraph, §94 above and `bin/chat-pair`'s comments now say so, and
   that the alert (`devices-forgotten`) and the log lines (`device-forgotten`) are the
   record. The usage line cut off at `bin/chat-pair:23` is finished. Docs only.
2. **L2, a failed newer read threw away an older good one.** `latestReads`
   (`web/src/lib/orbit/latest.js`) now keeps the highest ticket applied and a floor that
   `reset()` raises; an answer applies when its ticket is above both (`claim`). So an older
   answer never undoes a newer one, an older good answer still applies when the newer read
   failed (a network blip no longer leaves the page Deny-only until the next read), and an
   unpaired page's `reset()` makes every read in flight stale. `useChat` calls `reset()`
   when unpaired and `claim(ticket)` at load; the source pin follows.
3. **L3, a name could stand in for another device's id.** `named()` (the approver mark,
   `find`) matches an active device's id first and a name only when no active id matches.
   A pairing whose cleaned name is 16 hex characters, either case, is refused at its start
   (400, "name must not look like a device id …"; the page shows it with Try again). A row
   on file from before may still carry such a name: the id-first match covers it.
4. **L4, keys of a device revoked while Shortcut keys were off stayed live.** Picked: a
   sweep at the start (`sweepAtStart` in `server/lib/shortcut-keys.mjs`, awaited in
   `server.mjs` once the keys file is read, after the pairing guard's judgement, before any
   Shortcut route exists). It revokes every key not revoked yet whose `madeById` names no
   active device (expired ones too), reports each
   as `shortcut-revoked` (alerted) "by the start's sweep: the device that made it is no
   longer paired", and logs a `shortcuts:` count line. Why not "forget calls revokeMadeBy
   first": with keys off there is no key store to call (the store exists only with keys
   on), it would not cover a device revoked while keys were off and never forgotten, nor a
   revoke whose key write failed. Keys can only come back on through a start, so a sweep
   at every start with keys on covers every path. It never takes a key whose maker is
   active: it runs only when the device list is known (read from its file, or absent with
   pairing open: a new install, no device at all); a broken file, or one gone while pairing
   is closed, sweeps nothing and says so. Pairing closed for `passkeys.json` alone still
   sweeps (the device list was read). Keys with no `madeById` (`chat-pair shortcut-code`)
   stay. A write that fails is an error line, and since §96 an alert per key too; those
   keys are revoked for that run and swept again next start. (As merged it also dropped a
   waiting code of a gone device, a line that could never run at a start: §96 took it out.)
5. **L5:** nothing to do.

**Files.** `bin/chat-pair` (comments), `README.md` (the admin-socket table, "Approvers",
"Revoked rows", "Shortcut keys"), `server/lib/chat-devices.mjs` (`named`, `ID_SHAPED`,
`ID_SHAPED_WORDS`, `start`), `server/lib/shortcut-keys.mjs` (`revokeMakersGone`,
`sweepAtStart`, `SWEEP_BY`), `server/server.mjs`, `web/src/lib/orbit/latest.js`,
`web/src/orbit/useChat.js`. Tests: `server/test/device-names-ids.test.mjs` (new, 3),
`server/test/shortcut-sweep.test.mjs` (new, 7, with a pin of the sweep's place in
`server.mjs`), `web/test/orbit-latest.test.js` (rewritten, 5).

**Checked (2026-12-11).** Server 2,542 of 2,542 in local time, `TZ=Asia/Tokyo` and under
umask 077 (ten new tests); web 461 of 461 in both zones (the latest-reads file rewritten:
five tests where there were three); `oxlint` on the touched files: clean but for one
warning in `server.mjs` that main already has (`{ then: 'notifier' }`); 29 mutants plus three
no-change baselines in a scratch copy, all 29 caught; a headless pass (39 checks: §94's run
plus an id-shaped name refused on the page with its words, then the same phone pairing as
"iPhone"; Allow shows without a reload once the mark is confirmed); `bin/chat-pair
forget-revoked` at a pseudo-terminal on a scratch socket (no, yes, ` YES `,
`--older-than 30`). **Not checked:** `server.mjs` started as a whole (a source pin holds
the sweep's place), the live keys and devices files (nothing in `server/data` read), a
real phone and Safari, the L2 race in a browser (unit tests only), a real alert post.

**Go-live (after C&P).** One Control Room restart with no agent runs going and one web
build (L2 is page code; L3 and L4 are server code; either order). The first start with
Shortcut keys on revokes, with an alert each, any key whose maker is no active device:
expect one alert per such key at that start if any exist. To go back: revert, restart,
build; keys the sweep revoked stay revoked (a new code makes a new key).

## 96. Ultron's three lows on §95: hidden characters in a device name, a failed key write alerted, a dead line (board ee05add0; merged as main be51bdc, 2026-12-11, built on `jos/devlows2-1212`; live with the next restart; Ultron's three lows on it are §97)

1. **A hidden character got an id-shaped name past the check, and chat-pair hid it.**
   `start` in `server/lib/chat-devices.mjs` now refuses a cleaned name holding any
   character of the cards' set (`lib/hidden-chars.mjs`, `card: true`: format and
   default-ignorable characters such as U+200B and the word joiner U+2060, the braille
   blank, private-use and unassigned code points), with words that name it
   (`⟦U+200B⟧`); and the id-shaped test runs on the NFKC form too (`idShaped`), so
   full-width digits and letters are refused. Controls, direction marks and what
   JavaScript counts as a space (the byte-order mark among them) are still made spaces,
   as before. `bin/chat-pair`'s `plain()` is now `revealHiddenChars(…, { card: true })`,
   and every name, key name and server error it prints goes through it (a control now
   shows as `⟦U+001B⟧` where it was a space; three tests in `passkey-asks.test.mjs`
   follow). Its help and the README's "Approvers" say to copy the id column of
   `--devices`, never the name. Choices: the cards' wider set, not the one-line set,
   since the braille blank also looks like nothing in a list; the check on the cleaned
   name, so a tab is still a space and not a refusal. **Known cost:** an emoji written
   with its hidden joiner (U+200D) or variation selector (U+FE0F) is refused at pairing,
   and the words name the character; a plain emoji passes. Lookalikes NFKC keeps apart
   (Cyrillic U+0430 for a Latin a) and an id with a combining mark were not caught here;
   §97 catches them.
2. **A failed sweep write sent no alert.** `writeRevokes` in
   `server/lib/shortcut-keys.mjs` reports each key revoked whether or not the keys file
   was written; a failed write marks the event `unwritten`, whose alert adds "the keys
   file could not be written, so this holds for this run only, and the next start's sweep
   revokes it again", and the error still goes on to the caller's log line. Used by the
   sweep and by `revokeMadeBy` (a device's revoke had the same gap; its log line in
   `server.mjs` now says the keys are revoked for the run). `revoke` of one key was left
   answering "internal error" with no alert; §97 sends it through `writeRevokes` too.
3. **The sweep's line dropping a waiting code was dead** (the sweep runs once at the
   start, before any code can be made), and every key a device made has had `madeById`
   since keys began (fc845fc), so there are no rows "from before the field". The line is
   gone, the comments, README and §95 say so, and a test pins that the sweep leaves a
   waiting code alone. §94's heading no longer carries a restart time.

**Files.** `bin/chat-pair`, `README.md` ("Approvers", "Shortcut keys"), `NEXT.md` (§94, §95
headings and L4, this section), `server/lib/chat-devices.mjs`, `server/lib/chat-events.mjs`,
`server/lib/shortcut-keys.mjs`, `server/server.mjs`. Tests:
`server/test/device-names-ids.test.mjs` (3 new), `server/test/shortcut-sweep.test.mjs`
(1 new, 2 changed), `server/test/passkey-asks.test.mjs` (3 expectations).

**Checked (2026-12-11).** Server 2,546 of 2,546 in local time, `TZ=Asia/Tokyo` and under
umask 077 (four new tests); web 461 of 461 in both zones; `oxlint` on the touched files:
clean but for the warning main already has in `server.mjs`; 17 mutants plus three no-change
baselines in a scratch copy, all 17 caught. **Not checked:** the page showing the new
refusal words (it shows any start error with Try again, seen in §95's headless pass), a
real failed write on the live keys file, a real alert post.

**Go-live (after C&P).** One Control Room restart with no agent runs going, no web build
(server code and `bin/chat-pair` only; `chat-pair` changes at the merge). Rows already on
file are not touched: a name with a hidden character stays, and now shows its codes in
`chat-pair --devices`. To go back: revert and restart.

## 97. Ultron's three lows on §96: lookalike names, a revoke whose write fails, clock times in headings (board 334dbd97; merged as main 91a71c3, seen 2026-12-13; built on `jos/devlows3-1212`; live with the next restart: on 2026-12-13 the server was still the one started 12-10)

Dates in headings are Jeff's local date (US Eastern) from here on, with no clock time.

1. **Lookalikes NFKC keeps apart still made an id-shaped name** (Cyrillic U+0430 for a
   Latin a; an id with a combining mark such as U+0345 or U+0338 after a character).
   `idShaped` in `server/lib/chat-devices.mjs` now also refuses a name whose `folded`
   form (NFKD, every combining mark out, then NFC: NFKC's form with the marks gone) is
   exactly 16 letters or digits of any script, with no space or punctuation. The words
   are now "name must not look like a device id (16 letters or digits with no space); add
   a word to it". Checked to pass: "iPhone", "iPad", "Mac", "This device", a name with a
   curly or plain apostrophe ("Sam's iPad"), 15 or 17 letters, a hyphenated 16.
   **Known cost:** one 16-letter word with no space (`abcdefghijklmnop`) is refused.
2. **A revoke whose write fails is told, and a retry writes it.** One Shortcut key's
   revoke (`revoke` in `server/lib/shortcut-keys.mjs`; the page's DELETE and `chat-pair
   shortcut-revoke`) now goes through `writeRevokes`. When the keys file can't be
   written, the key stays revoked for the run, is alerted as `unwritten` with
   `swept: false` ("… holds for this run only, and the key works again after a restart
   unless the revoke is made again", since its maker may be active and no sweep would
   take it), and the answer is a 507: "revoked for this run only; the keys file could not
   be written (EACCES), so the key works again after a restart: revoke it again to try
   the write once more". The page and `chat-pair` show those words (no page change: both
   already show a refusal's `error`). Each such key is held in `unwritten` until a write
   of the keys file lands (any write: the file is the whole list; a `shortcut:` line
   says so). Meanwhile a revoke of it by id or name tries the write again instead of
   answering "no such active Shortcut key"; once written it is told again (`retried`,
   "written to the keys file on a second try"), and only then does a revoke answer 404.
   The sweep's and a device revoke's keys are held the same way. A **device's revoke**
   (`revoke` in `server/lib/chat-devices.mjs`) does the same: the row stays revoked in
   memory, the `revoked` event goes out marked `unwritten` (alerted: "the device list
   could not be written, so this holds for this run only, and the device is paired again
   after a restart unless the revoke is made again"), so its Shortcut keys and passkey go
   for the run too, which they did not before; the answer is a 507 with words like the
   key's; the route closes the device's streams on that answer too; a revoke of it again
   retries the write. `server.mjs` tells `revokeMadeBy` when the device's own write
   failed (`swept: false`), so the keys' alerts don't promise a sweep that won't come.
   **Found on the way:** a working key named like another key's id made that id
   ambiguous (409), so the other key could not be revoked by its id while the named one
   was live. `revoke` now matches an id first, as its comment always said.
3. **Clock times out of the headings.** §53, §54, §71, §76, §87-§90 and §91 (Ultron
   listed all but §91, which had one too) now give only the date, in US Eastern: §87
   became 2026-12-08 and §89-§90 became 2026-12-09, since those UTC times were the
   evening before for Jeff. §96's heading and its Checked line say 2026-12-11. §18 and
   §67 give their times in ET and were left alone.

**Files.** `NEXT.md` (headings, §96, this section), `README.md` (the devices route,
"Approvers", "Shortcut keys"), `server/lib/chat-devices.mjs` (`folded`, `idShaped`,
`ID_SHAPED_WORDS`, `revoke`, `revokeUnwrittenWords`), `server/lib/chat-events.mjs`
(`revoked`, `shortcut-revoked` words), `server/lib/chat-routes.mjs` (streams closed on a
507), `server/lib/shortcut-keys.mjs` (`revoke`, `revokeAnswer`, `revokeMadeBy`'s `swept`,
`writeRevokes`, `keyUnwrittenWords`, `persist`), `server/server.mjs` (the revoke wiring).
Tests: `server/test/revoke-unwritten.test.mjs` (new, 7), `server/test/device-names-ids.test.mjs`
(1 new), `server/test/shortcut-sweep.test.mjs` and `server/test/shortcuts.test.mjs`
(pins on the new wiring and the event's `swept` field).

**Checked (2026-12-11).** Server 2,554 of 2,554 in local time, `TZ=Asia/Tokyo` and under
umask 077 (eight new tests); web 461 of 461 in both zones; `oxlint` on the touched files:
clean but for warnings main already has; 25 mutants plus three no-change baselines in a
scratch copy, all 25 caught. The failed writes are real ones (the test's folder made
read-only), over a loopback port and a socket, with `bin/chat-pair shortcut-revoke` run
against it. **Not checked:** the page showing the 507's words (it shows any refusal's
`error`), the passkey going with an unwritten device revoke (the existing `deviceEvent`
wiring, not exercised in these tests), a real failed write on the live files, a real alert
post.

**Go-live (after C&P).** One Control Room restart with no agent runs going, no web build
(server code only). To go back: revert and restart.

## 98. The channel's end-to-end run passes again: all of its causes were the run's own (board 81d045c4, P2; staged 2026-12-13 in Jarvis's repo on `pepper/channel-e2e-1213`, off build/v1 b60a826; this repo: notes only, `jos/e2e-note-1213`, off main 91a71c3)

The channel's end-to-end run (`tests/jarvis-channel/e2e/` in Jarvis's
repo: the channel's real process against an export of this repo's `server/` and
`bin/chat-pair`) had failed since §86: 1 of its 21 scenarios passed against main. It
passes whole again, 21 of 21 against main 91a71c3. **Nothing in this repo's code was
wrong, and nothing in it changed:** each cause was a place where the run had not followed
a change made here on purpose.

1. **Scenarios 2 to 18: `bin/chat-pair` took the run's admin socket for the live one**
   (§86, §87's note). The run gave the tool the harness's scratch `HOME` and named no
   socket, so the socket was the default one under `HOME`, which the tool's terminal rule
   counts as live: exit 2, nothing paired, every later scenario down with it. The run now
   names its socket in `JARVIS_OS_ADMIN_SOCKET` and gives the tool another `HOME`, the
   tool's own rule for a harness (the 12-08 patch).
2. **Scenario 17: the machine approves only the first device** (§87). The scenario checks
   that refusal and approves its second device from the first one's page.
3. **Scenario 19: the run folded previews the old way,** every run of whitespace to one
   space, line breaks too. This server has matched the real relay since 5cf038e of
   2026-11-13 (runs of spaces only; `foldWhitespace`, lib/exact-commands.mjs), so the
   scenario's "folded two-liner" card never got its exact text: failing since that day,
   not since 11-30 as §87 guessed. A probe of `createApprovals` alone shows it: the same
   report and preview match on 5cf038e's parent and not on main, where the gate raises
   `approvals-fold-drift` (§86) instead. The scenario now folds as the relay does and
   also checks, end to end, what it could not before: the drift alert for a preview
   folded the old way, and a report that comes after the card (the real hook's order)
   giving the open card its text and sending it to the page again. For that the harness
   hands the store to the gate (`cards`), as `server.mjs` does.
4. **Scenario 20 had no fault of its own.** 19 stopped half-way with its channel still
   running, so 20's channel was refused (409) while the socket still read as streaming.
   From scenario 13 on each scenario now closes whatever is still running and starts
   its own server.

**What it costs to land, and it is not this repo's:** every file in the folder the channel
runs from is under the reviewed hash, the tests too, so the fix is channel release 0.4.13
(Jarvis's repo, `docs/jarvis-os-channel-golive.md` §10: the pin moved with the channel,
the plugin update, a new reviewed hash, a Jarvis restart). The Control Room needs no
restart and no build for it. That release also carries one fix to the channel itself,
found while checking: its launch guard read its parent's start time (`ps`) in two
different time zones when the channel had a `TZ` set (a shell started from the mini's
Jarvis session had none on 12-13);
this server's own `ps` read (lib/chat-verify.mjs) already hands `TZ` on and needed
nothing.

**For the next change here:** README "Tests and build" now says when and how to run it
against a copy of a branch (before a change to `bin/chat-pair`, a socket, pairing, the
approvals gate or the exact-command match is handed over). Two things seen on the way,
neither a fault: the status route shows a new card a moment before the page's stream
does (the store awaits the card's message in between), so a report in that moment rides
on the card's first send, as lib/approvals.mjs says; and the harness is a hand-made copy
of `server.mjs`'s chat wiring, with no machine asks and no parity rules, so those are
checked only by this repo's own tests.

**Checked (2026-12-13), all against an export of main 91a71c3 with sockets, data and a
port of the run's own under the temp folder:** the e2e folder 26 of 26 (the 21 scenarios,
2 event-name guards, 3 harness guards; `server` and `bin/chat-pair` are enough for the
export); the channel's whole suite with it 141 of 141, in local time, under
`TZ=Asia/Tokyo` and under umask 077 (before: 120 of 140). The e2e file alone passed 10
runs of 10 in a row and 8 of 8 beside 20 CPU burners (13 s a run, 18 s under load). Each
of the four causes was reproduced before it was fixed: the unpatched run (1 of 21), the
12-08 patch alone (19 of 21), the fold alone (21 of 21), and 19 stopped half-way with and
without the new isolation (20 passes, 20 fails). Mutants of this repo's code in the
export, each failing the scenario that pins it: the old fold, no exact text for a card
from a late report, no fold-drift alert, a second report that is no conflict, a changed
card not sent again (all 19), a machine that approves a later device (17). An export
whose `chat-pair` has no terminal rule passes the run whole: that rule is pinned here
(`agent-stop.test.mjs`, `machine-asks.test.mjs`), not there. This repo's own suites, run once
on main for the README's numbers (it still said 1947 and 410): server 2,554 of 2,554, web
461 of 461, in local time. **Not checked:** anything live; that
Claude Code's relay still folds as it did on 2026-11-13 (the drift alert is the watch
for that); the channel release itself (Jarvis's repo, not run).

**Go-live.** None here: notes only (`NEXT.md`, `README.md`). The fix goes live with the
channel release in Jarvis's repo, and only matters to whoever next runs the e2e.

## 99. No xcrun shim: the Command Line Tools' python3 for the timed programs, and their bin ahead of /usr/bin for every claude (board 792b32ca, from Vision's 308bfc0c of 2026-12-13; staged 2026-12-14 on `pepper/clt-python`, off main 090340e; live at the next Control Room restart)

Vision found on 2026-12-13 that this server accounted for about half the growth of the
per-user `xcrun_db`, and that each run through `/usr/bin`'s shims costs a lookup. §73
(main 596b668, `xcrun_nocache=1` on every child) kept the shims from trusting that cache,
but the server still went through them. It no longer does (README "No xcrun shim"):

- `PYTHON` in `server/lib/program-check.mjs` is
  `/Library/Developer/CommandLineTools/usr/bin/python3`, the binary the shim started
  (3.9.6, the same `sys.executable`; `-I` behaves the same, checked 12-14). job-status,
  git-read and missed-runs run on it. The jarvis scripts' own first lines (discord-post,
  git-read) already name it, and git-read runs that folder's git.
- `claudeEnv` (`server/lib/claude-env.mjs`) now also puts
  `/Library/Developer/CommandLineTools/usr/bin` just before the first `/usr/bin` on
  `PATH` (`cltFirstPath`: left alone when already ahead, appended when there is no
  `/usr/bin`, launchd's default when unset), and sets
  `SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk` and `xcrun_nocache=1`,
  the values of the LinkedIn plists and `jarvis-start`/`jarvis-recover`. So the bare `git`
  claude runs for the `/usage` poll and `claude auth status` is the real binary.
  `recoverEnv` is unchanged: `jarvis-recover` sets its own PATH and SDKROOT.

**The stale worktree `ccr-xcrun-nocache`** (branch `pepper/xcrun-nocache`, 596b668) was
already merged into main (§73) and is clean; nothing in it was left to reuse. It, and the
other merged `ccr-*` worktrees, can go when Jarvis says.

**Checked (2026-12-14), in the worktree `~/Projects/.worktrees/ccr-clt-python`:** server
suite 2,560 of 2,560 in local time and under `TZ=Asia/Tokyo` (2,554 before; 6 new tests:
`claude-env.test.mjs` 4, one each in `health-collector` and `to-push-collector`). How a
shim run shows: xcrun's shim hands the python3 it starts `SDKROOT`, `CPATH`,
`LIBRARY_PATH` and `MANPATH` (a direct run gets none), so the two collector tests assert
none of them reaches job-status or git-read, and `claude-env.test.mjs` runs `which` and
`env python3` on claude's PATH. Ten mutants in a scratch copy (PYTHON back to the shim,
no PATH change, no SDKROOT/xcrun_nocache, base winning over them, each branch of
`cltFirstPath`, the SDK path), all caught. Of the CLT bin's 134 names, 75 are also in
`/usr/bin`; all but `stapler` are the shim there, so the new PATH order changes no other
tool claude might run. **Not checked:** a real `claude -p /usage` with the new
environment (I never start claude), and the live `xcrun_db` growth after the restart
(Vision's measure; ask him to look again a day after it).

**Still through a shim, and not the server's:** `deploy/add-needs-you-matching.py`
(run by hand), and README's by-hand token line (`/usr/bin/python3 -c 'import secrets…'`).
The tests' own shim runs went in §118.

**Go-live:** one Control Room restart (Jeff's, through Vision: no plist change, no web
build). Until then the running server keeps the shim.

## 100. Ultron's five lows on §97: symbol lookalikes, key names like ids, held revokes on the page, a held revoke that lands later, the Face ID path's 507 (board 70cb9658; merged as main d2ed112 and live 2026-12-14; Ultron's four lows on it are §101)

1. **A symbol that reads as a letter made an id-shaped name** (the music flat U+266D for a
   b, the partial sign U+2202 for a d: symbols, not letters). `idShaped` in
   `server/lib/chat-devices.mjs` now counts letters, digits and symbols of any script
   (`[\p{L}\p{N}\p{S}]{16}` on the folded form), and the words say "16 letters, digits or
   symbols with no space". A hyphen is punctuation, not a symbol, so a hyphenated 16 still
   passes. **Known cost:** a name of 16 emoji with no space is refused.
2. **A key named like another key's id made a revoke by that name take the other key**
   (ids are matched first). A new code's name may not look like a key id (`mint` in
   `server/lib/shortcut-keys.mjs`, the devices' `idShaped` rule; `KEY_ID_SHAPED_WORDS`),
   and the admin socket's `shortcut-code` refuses one before it opens an ask, so no Face
   ID is spent on a name `mint` would refuse. `chat-pair shortcut-revoke` now prints
   `revoked: the Shortcut key <name> (id <id>)`. Keys on file from before keep their names.
3. **A held revoke could not be retried from the page after a reload.** Both stores'
   `list()` now carry `unwritten` (true while a revoke holds for this run only). The
   Settings sheet lists a held device whatever "Show revoked" says (and leaves it out of
   the hidden count) and a held key always (beside the three most recent gone ones), each
   with its line ("revoked … for this run only: the device list could not be written, so
   a restart pairs it again") and a **Revoke again** button that sends the same DELETE,
   which tries the write again. A 507 on the page's own revoke reloads the list, so the
   mark shows at once. `chat-pair --devices` lists a held row without `--all` and says it
   on the row; `chat-pair shortcuts` says it on the key's line, with
   `shortcut-revoke <its id>` as the way to try again (devices have no revoke at the Mac).
4. **A held revoke that another write carried to the file was not told.** Both stores keep
   who made each held revoke; any write of the file that lands now tells each one it
   carried (`revoked` / `shortcut-revoked` with `landed: true`, alerted: "written to the
   device list with a later change: the revoke that had held for this run only is on file
   now"), except the one a retry is telling itself (`retried`, as before). A held device
   row that `forget-revoked` took out is told by its own event, not this one. The device
   wiring in `server.mjs` hears a second `revoked` for that device; its keys and passkey
   were taken at the first, so nothing more happens.
5. **The Face ID path said "could not be done" for a held revoke.** `handle` in
   `server/lib/machine-asks.mjs` now passes a run's 507 with `unwritten` through: the ask
   ends **done** (the device is revoked for the run) with the store's words as its error,
   the `machine-ask-ended` line adds them ("was confirmed with Face ID (on iPhone):
   revoked for this run only …"), and the confirming page gets 507 "Face ID passed:
   revoked for this run only; the device list could not be written (…), so the device is
   paired again after a restart: revoke it again to try the write once more". The card's
   `askFailure` (`web/src/lib/orbit/machine-ask.js`) treats 507 as the card's end, like
   409, so the chat says those words once the card is gone.

**Files.** `server/lib/chat-devices.mjs`, `server/lib/shortcut-keys.mjs`,
`server/lib/shortcut-routes.mjs`, `server/lib/machine-asks.mjs`,
`server/lib/chat-events.mjs`, `bin/chat-pair`, `web/src/lib/orbit/chat.js`,
`web/src/lib/orbit/machine-ask.js`, `web/src/orbit/Chat.jsx`, `README.md` (the devices
route, "Approvers", "Shortcut keys"), this section. Tests: `server/test/revoke-unwritten.test.mjs`
(2 new, 3 changed), `server/test/device-names-ids.test.mjs` (1 new, words),
`server/test/passkey-asks.test.mjs` (1 new), `server/test/shortcuts.test.mjs` (the list's
new field, the revoked line's id), `web/test/orbit-devices.test.js` (2 new),
`web/test/orbit-machine-ask.test.js` (the 507 case).

**Checked (2026-12-14).** Server 2,564 of 2,564 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,560 before: four new tests); web 463 of 463 in both zones (461 before);
`oxlint` on the touched files: clean. 31 mutants plus two no-change baselines in a scratch
copy, all 31 caught (each item's rule, the marks in both lists and both chat-pair lines,
the page's rows and words, the landed events, their `by` and their once-only, and the
Face ID path's state, status and words). The failed writes are real ones (the test's
folder made read-only; for the Face ID test, a folder in the place of `devices.json`, so
the passkeys file beside it still writes and the passkey is seen to go with the revoke,
which §97 left unchecked). A scratch build (to a scratch folder; the live `web/dist`
untouched) served by a scratch server with held revokes, in headless Chrome at 390 and
1,024 px: the held device and key are listed with their lines and Revoke again, a settled
revoked device stays under "Show revoked (1)", no sideways scroll; Revoke again while the
folder is shut shows the 507's words and keeps the row; once it is open, Revoke again
writes it and the row goes under "Show revoked (2)", the key's line settles, and both
`retried` events go out. **Not checked:** Safari/WebKit (none on the mini), the Face ID
card's 507 words on a real device, a real failed write on the live files, a real alert post.

**Go-live.** Live on 2026-12-14 (Jarvis's brief of that day): one Control Room restart and
one web build. To go back: revert, restart and build.

## 101. Ultron's four lows on §100: a stale Revoke again, a failed try again alerted on every tap, the landed alert's name, the Face ID path's kind (board 55d78cd7; merged as main 44e76e5, seen 2026-12-15; built on `pepper/devlows3-lows`; live with the next restart and web build)

1. **Revoke again on a list loaded before a restart revoked an active device or key in one
   tap.** A restart reads the files, where a held revoke never was, so the device (or key)
   is active again and the server's `unwritten` is empty; the page's stale Revoke again
   sent the plain DELETE, which revoked it with no Confirm. Revoke again now sends
   `?again=1` (`revokePath` in `web/src/lib/orbit/chat.js`, through `chatApi.js` and
   `useChat.js`), and both stores take `revoke(id, by, { again: true })` as "try a held
   revoke's write, nothing else": not held, a 409 that says why
   (`REVOKE_AGAIN_WORDS` / `KEY_REVOKE_AGAIN_WORDS`: "nothing was revoked: the revoke
   this list showed no longer holds (the server restarted since), so the device is paired
   again; revoke it from the list, with Confirm", or "nothing to try again: that revoke is
   on file already"), an id that is no row a 404. The device route never opens a Face ID
   ask for `again` (a held device is revoked, so it holds no passkey; the store decides).
   The sheet's 409 or 404 on a Revoke again loads its list again, so the row shows its
   plain Revoke. A first revoke (Confirm) and `chat-pair shortcut-revoke` send no mark and
   are as they were. **Found on the way:** the sheet loads its lists again on most
   re-renders of the Chat tab (its `load` depends on the hook's `chat` object, a new one
   each render), so a reopened stream after a restart usually refreshes a stale list
   first; the window was a tap before that, or a refresh that failed. The server-side
   mark closes it whatever the page does.
2. **A try again that failed as well pushed an alert on every tap.** The stores now mark
   such an event `repeat: true` (a held id whose write fails again; for keys, in
   `writeRevokes`, by name at the Mac too), and the chat's event handler
   (`server/lib/chat-events.mjs`, `isRepeat`) logs it and pushes nothing. Its line ends
   "tried again and still not written (alerted at the first failure only)", with who
   tried for a device. Per id, the first failure alerts, the rest are logged.
3. **The landed alert named the last one who tried again.** A held revoke keeps who made
   it: `unwritten` is set only at the first failure. The `retried` event still names who
   tried again (it is that try's own).
4. **The Face ID path's done-on-507 matched the answer's shape only.** `handle` in
   `server/lib/machine-asks.mjs` now also requires `a.kind === 'revoke'`; any other kind
   whose run answers that shape ends **failed** (409 "Face ID passed, but it could not be
   done: …"), status 507 in its outcome.

**Files.** `server/lib/chat-devices.mjs`, `server/lib/shortcut-keys.mjs`,
`server/lib/chat-routes.mjs`, `server/lib/shortcut-routes.mjs`,
`server/lib/chat-events.mjs`, `server/lib/machine-asks.mjs`, `web/src/lib/orbit/chat.js`,
`web/src/orbit/chatApi.js`, `web/src/orbit/useChat.js`, `web/src/orbit/Chat.jsx`,
`README.md` (the devices route, "Shortcut keys"), this section. Tests:
`server/test/revoke-unwritten.test.mjs` (2 new; 2 changed for `repeat`; a `restart`
helper), `server/test/passkey-asks.test.mjs` (1 new: `?again=1` on the last holder opens no
ask), `server/test/machine-asks.test.mjs` (1 new), `web/test/orbit-devices.test.js` (1
new), `web/test/orbit-machine-ask.test.js` (the hook's pinned line).

**Checked (2026-12-14).** Server 2,568 of 2,568 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,564 before: four new tests); web 464 of 464 in both zones (463 before);
`oxlint` on the touched page files: clean. 26 mutants plus two no-change baselines in a
scratch copy, all 26 caught (each store's and route's `again`, both 409 words, the 404,
the route's no-ask rule, the page's path, both Revoke again buttons, the API's options,
the stale test; the handler's `isRepeat`, both stores' `repeat`, its words; the first
`by` in both stores; the ask's kind). A scratch build (the live `web/dist` untouched)
served by a scratch server with a held device and key, in headless Chrome at 390 px: the
server restarted (files read again) while the sheet kept its old lists, Revoke again on
each showed the 409's words, revoked nothing, told nothing, and the lists came back with
a plain Revoke; both DELETEs carried `?again=1`; no sideways scroll, no page errors.
**Not checked:** Safari/WebKit (none on the mini), a real restart of the live service with
a held revoke, a real alert post.

**Go-live (after C&P).** One Control Room restart with no agent runs going, and one web
build. Either order is safe: the old page sends no mark, so on the new server it behaves
as today (the stale-tab hole stays open until the build); the new page's `?again=1` on the
old server is ignored, as today. The alert cap and the landed name need only the restart.
To go back: revert, restart and build.

## 102. A message that waited in the store goes to the lead marked late (board dacb4f5d, P2, Ultron's 2026-11-30 M1 on channel 0.4.12; merged as main 7c09ebb, 2026-12-15, built on `pepper/replay-late`; live with the next restart; the catch-up's half and Ultron's lows on it are §103)

**The hole.** A message stored on time while Jarvis's session or its channel was down
waited in the store, and the replay at the next `hello` sent it down `/v1/inbound` with
only `at`, the time it reached the server. The channel (0.4.12 on) puts `written=` and
`late="1"` in the tag only when the line's `composedAt` is more than 5 minutes before its
`at`, and the server sent `composedAt` only for a send stored late (§23). So a "C&P"
typed during an outage reached Jarvis hours later with no mark and no note, and the
channel's instruction ("ts when it arrived") called the arrival at the server the arrival
at the session.

**The fix (server only; the released channel 0.4.13 needs no change).** `leadTimes(m,
sentAt)` in `server/lib/chat-late.mjs` gives the two times the lead's copy carries: handed
over within `STALE_SEND_MS` (5 minutes) of reaching the server, `at` is `m.at` and
`composedAt` is the late send's own, as before; handed over later, `at` is the send time
and `composedAt` is the late send's own, else `m.at` (the Send tap is at most 5 minutes
before `m.at` for a message stored on time, so `written=` is right to within that).
`leadText(m, sentAt)` builds the note from the same times ("[Written 1:53 AM EST,
delivered 5:21 AM EST: 3 h 28 min late. …]", the prefix Jarvis's style keys on).
`toInbound(m, { sentAt })` uses both, and the stream's `deliver` passes `now()`. Callers
that pass no `sentAt` (the history call, older tests) get what they got; the restart
catch-up passes its own time since §103.
So the tag's `ts` is when the message reached the server, or, on a line sent more than
5 minutes after that, when the line went: within 5 minutes of when it reached the
session either way, which is what the channel's instruction already says. Proved with
the released channel's own code: a scratch script fed new and old lines to
`messageNotification` from the release worktree's `server.mjs` (0.4.13): a message
waited 3 h 28 min now gets `ts` = the send, `written=` = its arrival, `late="1"` (main:
`ts` only); 5 minutes exactly stays unmarked, 5 minutes and 1 ms is marked; a late send
delivered at once and a live one are as before.

**Choices.** The line's `at` moves rather than the channel learning a new field: it is the
only way the live channel marks the line, and the channel uses a message line's `at` only
for `ts` and the late check (dedup and acks go by `seq`). Ultron's own option (`written=ts`
with `ts` reworded as "when it reached the Control Room") needs a channel release, so it
is not taken; if the channel's instruction is ever reworded, `ts` is "when it reached
you", not "when it reached the Control Room". The store, the page and `/v1/history` keep
`m.at`. The restart catch-up (`/v1/unanswered`) added no wait note here; it does since
§103.

**Docs elsewhere, not changed (Jarvis's repo, busy):** `docs/jarvis-os-channel-golive.md`
§9 says the server sends `composedAt` "only for a message stored more than 5 minutes after
the page's Send tap"; it now also sends it for a message sent down more than 5 minutes
after it reached the server, with `at` the send time. The channel's comment above
`lateFields` says the same. Neither changes any behaviour.

**Tests.** `server/test/chat-late.test.mjs`: 2 new. A replay over a real socket of five
messages (on time at T0 and replayed 3 h 28 min later; stored late and replayed; a
millisecond over 5 minutes; 5 minutes exactly; stored as the channel came back), with the
channel's own rule applied to each line; and `leadTimes`/`toInbound` unit cases (the edge,
a clock set back, times that aren't ms, a verdict unchanged). The first fails on main
("C&P" goes with `at` T0 and no `composedAt`); both fail there (`leadTimes` is new).
`server/test/chat-socket.test.mjs`: the "between" fixture's `at: 0` (1970) now takes the
store's clock, since a message from 1970 is now sent marked late.

**Checked (2026-12-15).** Server 2,570 of 2,570 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,568 before: two new tests); web 464 of 464; `oxlint` on the touched
files: clean but one older warning in chat-socket.test (line 78). 12 mutants plus two
no-change baselines in a scratch copy, all 12 caught (no send time from the stream, `>=`
at the edge, `at` kept, the arrival over the tap time, no `composedAt`, either guard, the
note's delivered time, `leadText` or `toInbound` ignoring the send time, the line's `at`).
**Not checked:** a real outage replay through the live channel and session (the scratch
script ran the released channel's tag code, not the process).

**Go-live (after C&P).** One Control Room restart with no agent runs going; no web build
(no page code changed), no channel release. To go back: revert and restart.

## 103. The restart catch-up marks an owner message that waited (board a5824874, P2, Ultron's 2026-12-15 M1; with L3 and L4 of his lows on §102, board 52301e7b; merged as main 57b7acc, 2026-12-15, built on `pepper/catchup-late`; live with the next restart; Ultron's lows on it, and L2, are §104)

**The hole.** `/v1/unanswered` built the catch-up from `historyMessage`, which called
`leadText(m)` with no send time. The channel's `catchUp` lists the messages at or under
its cursor, ones a previous channel was handed and acked, as `[ISO m.at] jeff: text`
under `catch_up="1"`, with no `late="1"`. The case that got through: Jarvis's session is
alive but not working (a login lapse, a usage stop, a hung session) while its channel
stays up and acks; Jeff types "C&P"; Jarvis restarts hours later and the "C&P" comes back
in the catch-up as something to answer, marked only by the timestamp on its line. §102
covered only the stream's replay, which carries what was never acked.

**The fix (server only).** `leadMessage(m, sentAt)` in `server/lib/chat-socket.mjs` is
the lead's copy of a stored message (what `historyMessage` was, plus a send time).
`/v1/unanswered` passes its own `now()`, so an owner message that has waited more than 5
minutes since it reached the server starts with the late note, written at its arrival (or
the late send's tap) and delivered at the catch-up: "[Written 1:53 AM EST, delivered 5:21
AM EST: 3 h 28 min late. Read it as of when it was written.]". `historyMessage` is
`leadMessage(m)` and `/v1/history` is unchanged: a record, as of arrival. Each catch-up
message's `at`, the time on the channel's line, stays the arrival. `fitCatchUp` already
counts the note as part of the text (about 100 to 130 characters of the 7,600), so the
notes push the oldest out first, never the newest.

**Ultron's L3 (52301e7b): a clock set back is logged.** `leadTimes` marks nothing when
the send time is not later than the arrival, so a clock stepped back hides a wait.
`clockBehind(list, sentAt)` counts the owner's chat messages whose arrival is after the
send time, and `clockBehindLine` words it: once per inbound stream (the first such
message it sends) and once per catch-up (only messages the catch-up lists, at or under
the cursor). Logged, never alerted.

**Ultron's L4 (52301e7b): tests on the channel's own code.** `chat-late.test.mjs` now
imports the release worktree's channel (`~/Projects/.worktrees/jarvis-release/
jarvis-local/plugins/jarvis-channel/server.mjs`, which starts nothing on import) in place
of its copy of `lateFields`, and asks the tag `messageNotification` builds; the checks that
need it are skipped where the channel isn't on the machine, the server-side ones still
run.

**Ultron's L2 (tappedAt)** was left out here and is built in §104: smaller than it
looked, since the page already sends the tap with every message and a new field name
keeps the page's "written" line as it is.

**Channel side (Jarvis's repo, described, not built).** The catch-up tag could carry its
own mark at the next channel release: in `catchUp`, when any listed message's `at` is more
than `LATE_AFTER_MS` before the channel's clock (the same machine's clock as the server's),
add `late="1"` and `late_ids="<ids>"` to the tag's meta, and a line to `INSTRUCTIONS`
("a catch-up with late="1" lists messages Jeff wrote long before; never a fresh go"). No
server field is needed: `at` is already each message's arrival. Ultron's L5 on 52301e7b
(an instruction line that a message whose ts is more than 5 minutes old is late too) is
the same release.

**Tests.** `server/test/chat-late.test.mjs`, 4 new: the catch-up over a real socket of
five acked messages (waited 3 h 28 min; stored late and waited; a millisecond over 5
minutes; 5 minutes exactly; fresh) against the history call's copies of the same five;
`leadMessage` units with ten waited messages through `fitCatchUp`; with the channel's own
code, a stalled session's "C&P" handed over live (no `late`), then caught up 3 h 28 min
later (the catch-up line built with the channel's `isoOf` and `foldLine` carries the note)
while a message never handed over replays with `late="1"`, `written=` its arrival and
`ts` the replay; and the clock-set-back log in the catch-up. `server/test/chat-socket.
test.mjs`, 2 new: a live message that arrives while a slow replay waits for drain and goes
6 minutes later is marked late, the backlog's first line not; and the stream's
clock-set-back log, once. The four catch-up and log tests and the stream log test fail on
7c09ebb (5 of the 6); the drain test passes there too, since §102 already marks that
case: it is coverage Ultron asked for, not a regression test.

**Checked (2026-12-15).** Server 2,576 of 2,576 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,570 on 7c09ebb: six new tests); `oxlint` on the touched files: clean
but the older warning in chat-socket.test (line 78). 8 mutants in a scratch copy, all
caught: the history call given the send time, the catch-up given none, either log line
dropped, the catch-up counting messages past the cursor, the stream logging every
message, `>=` at the clock edge, the owner-chat guard dropped. Web untouched.
**Not checked:** a real catch-up through the live channel and session after a stall (the
test imports the released channel's functions; it does not run its process).

**Go-live (after C&P).** One Control Room restart with no agent runs going; it carries
§102 (7c09ebb) too if that hasn't gone live yet. No web build, no channel release. To go
back: revert and restart.

## 104. The late note stays first in the catch-up; the channel import can't reach the live socket; lateness is measured from the Send tap (board 52301e7b, P3, Ultron's 2026-12-15 lows on §102 and §103, with his L2; merged as main 30e3779, 2026-12-15, built on `pepper/late-lows`; live with the next restart; Ultron's three lows on it are §105)

**1. The catch-up's note order.** When older messages were left out, `fitCatchUp` put its
note in front of the oldest listed message, so a waited one read "[Catch-up: 3 older …]
⏎ ⏎ [Written 1:53 AM EST, delivered 5:21 AM EST: …] ⏎ C&P" and no longer *started* with
the late note, which is what Jarvis's style looks for. Now `withLeftOut` (in
`lib/chat-catchup.mjs`) puts the left-out note right after a late note at the very start
of the text ("[Written …] ⏎ ⏎ [Catch-up: …] ⏎ ⏎ C&P"), and in front only when there is
none. The late note is found by its shape (`lateNoteStart` in `lib/chat-late.mjs`, a regex
for exactly what `lateNote` writes, anchored at the start and followed by the gap or the
end), since the catch-up gets the lead-form text only. A text the owner typed in that
shape already starts with "[Written ", so nothing the lead reads changes for it. The
cost is the same note and gap as before, so the room accounting is unchanged.

**2. The test's channel import.** `chat-late.test.mjs` imported the release channel's
`server.mjs` with the real `$HOME` and environment and trusted its `isMain` guard: a
release whose guard broke would have run `main()` in the test process, and `makeConfig`
takes its socket from `$HOME` (`~/.local/state/jarvis-os/channel.sock`) or
`JARVIS_OS_SOCKET`. Now `test/helpers/channel-away.mjs` (`importAway`) first points `$HOME`
at a temp folder of its own and drops every `JARVIS_` and `XDG_` variable, and leaves it
so for the rest of the file's process (each test file is its own process under `node
--test`), so a channel that reads its config later, after an await, still finds the temp
folder. The channel's path is read under the real home before that. The account's own
home (`os.userInfo().homedir`) is left alone, so the channel's `isAccountSocket` still
knows the live socket when the test asks it. The import stays in-process (a child
process would have to serialise every `messageNotification` call). `chat-catchup.test`
reads the channel as text and imports nothing, so it needed no change.

**3. Ultron's L2: the tap time (`meta.tappedAt`).** Every message sent from the page now
keeps its Send tap: `sendMeta` (in `chat-late.mjs`, used by `POST /api/chat/messages`)
stores `{tappedAt}` (the body's `composedAt`, else the `clientId`'s stamp, as
`composedAtOf` already read it, never later than the arrival) and, for a send stored
late, `{composedAt, tappedAt}`. `leadTimes` measures from the tap (`tappedAtOf`: a valid
`tappedAt` at or before the arrival, else a late send's `composedAt`, else the arrival): a
message handed over more than 5 minutes after its tap is late on the stream and in the
catch-up even when neither leg was over 5 minutes, with `at` the send time and
`composedAt` (the tag's `written=` and the note's "Written") the tap itself. So 4 minutes
on the way plus 4 in the store is now marked "8 min late"; before, the two 5-minute
allowances could add up to about 10 minutes unmarked. A long wait in the store now gives
`written=` the tap rather than the arrival. Unchanged: the history call (a message stored
on time is within 5 minutes of its tap by definition), a send stored late handed over at
once, a Shortcut send or any message stored before this (no tap: measured from the
arrival), and a clock set back (marks nothing; §103's log). **The page needs no change**:
`meta.composedAt` still means "stored late", and the page's "written" line
(`writtenWords` in `web/src/lib/orbit/chat.js`) reads only that; `tappedAt` is a new key
the page and the channel ignore (the channel reads only `meta.routine`). No migration:
older messages just have no `tappedAt`. Device clock: the tap is the device's clock, which
the stale-send rule already trusts to within 5 minutes; a device a few minutes slow now
makes a replay marked late sooner.

**Tests (5 new, 7 changed).** `server/test/chat-catchup.test.mjs`, 2 new: ten waited
messages through `fitCatchUp` with the oldest left out, where every listed text starts
with "[Written ", the oldest reads late note, left-out note, message, the room holds and
the channel's line shows "] jeff: [Written … ⏎ [Catch-up: N older"; plus a plain message
(note in front, as before), a files-only waited one (no trailing gap), a cut one, and
look-alikes; and `lateNoteStart` against `lateNote`'s forms (same day, another day, days
late, a clock change) and non-notes. `server/test/chat-late.test.mjs`, 3 new: the import
guard (a stand-in channel with its guard "broken" records where it would dial, after the
test sets `JARVIS_OS_SOCKET` to the account's socket and `JARVIS_CHANNEL_TEST=1`: the
temp home's socket and no `JARVIS_` variables; the released channel's own `makeConfig()`
agrees and `isAccountSocket` says false); L2 over a real socket (tapped at T0, stored 4
min later, replayed and caught up at T0 + 8 min: marked, `written=` T0 through the
released channel's tag; 5 minutes from the tap exactly is not; a millisecond more is; no
tap known is measured from the arrival; history unchanged); and `sendMeta`/`tappedAtOf`/
`leadTimes` units (bad taps ignored, Shortcut and old messages, stored late with and
without `tappedAt`). Changed: 7 assertions in 5 older tests that pinned a send's `meta` as
`null` or `{composedAt}` now expect `tappedAt` beside it. **On 57b7acc** (its server code
with these test files laid over it, a scratch export): the 4 new behaviour tests fail
(the left-out order, `lateNoteStart`, both L2 tests), and the 5 older tests fail on the
new `meta` shape. The import-guard test is a test-file fix, so it passes on that export
(it carries the new import); it fails when the scrub is taken out (mutants below), which
is how 57b7acc imported.

**Checked (2026-12-15).** Server 2,581 of 2,581 in local time, under `TZ=Asia/Tokyo` and
under umask 077, on the default TMPDIR (2,576 on 57b7acc: five new tests), the channel
present (nothing skipped). 16 mutants in a scratch copy, all caught: the left-out note
always in front, the double gap kept, the trailing gap always added, the regex unanchored
or taking any follower, `sendMeta` without the tap, the route keeping only the late mark,
the tap branch removed or `>=`, a long wait written at the arrival, a tap after the
arrival or not a time accepted, the tap ignored, the stored-late case not first, and the
helper keeping `$HOME` or the `JARVIS_` variables. `oxlint` on the touched files: no new
warnings (four older ones in `chat-routes.mjs`, lines 14, 15, 194, 233). Web untouched,
so the web suite was not run. **Not checked:** a real send from the iPad through to the
live channel and session (the tests drive the page's routes and the released channel's
functions, not the device or the channel process).

**Go-live (after C&P).** One Control Room restart with no agent runs going; it carries
§102 and §103 too if they aren't live yet. No web build, no channel release. Messages
stored before the restart have no `tappedAt` and are measured from their arrival. To go
back: revert and restart (`tappedAt` keys already stored are then ignored).

## 105. Ultron's three lows on §104 and his six 12-06 lows on §79: a bounded late-note match, the tap's 2020 floor, glued paths, alerts that failed, a day per header, unreadable folders told, far-ahead lines, the error's head only (board d057ed73, P3; merged as main 5c7ab1b, 2026-12-15, built on `pepper/lows-1215`; live since the 2026-12-15 restart at 18:06Z, which carried §102-§104 too (the service's start in its log, after 5c7ab1b); Ultron's five lows on it are §106)

Server only (no page, no mod file, no channel). Each item below names its test; every
new test fails on 30e3779 except the one marked.

**§104 L1: the late-note match is bounded.** `LATE_NOTE_START` (`lib/chat-late.mjs`) had
three open `[^\]\n]*` runs, so a text the owner typed as "[Written " and then many ",
delivered " and ": " with no "]" backtracked about cubically: Ultron measured ~1 s for
7,250 characters, on every catch-up while that message waited (180 ms at 7,009 here).
Now the fields are `{1,40}`, `{1,40}` and `{1,20}`: the widest time `when` writes is 25
characters ("Nov 19 12:25 PM GMT+13:45", Chatham with a day in front; checked over 12
zones) and the longest lateness about 10 ("7305 days" for 2020 to 2040). Tests in
`chat-late.test.mjs`: the long forms in eight zones (Kolkata's "Nov 19 12:10 PM
GMT+5:30, delivered 12:10 PM GMT+5:30: 26 days late" among them) still match (a guard:
it passes on 30e3779 too); and the crafted text costs per character what ten texts a
tenth its size do (best of up to 30 samples, the two kinds alternating, the markdown
linear-time test's method; under 1 here, about 15 on 30e3779).

**§104 L2: the comment above `leadTimes`** said `at` is the send time only on a line
handed over more than 5 minutes after it reached the server; it is also on one handed
over more than 5 minutes after its Send tap. Comment only: the behaviour it describes is
pinned by §104's own L2 test (so no new test fails on 30e3779 for it).

**§104 L3: `tappedAtOf` has the 2020 floor** of `composedAtOf` and `badTime`. `sendMeta`
only stores a time past it, so an earlier `tappedAt` is a damaged or hand-made record,
and it used to mark the message late by decades. Test: 0, 1000 and 2019-12-31T23:59:59.999Z
are ignored (the arrival stands in), and 2020-01-01T00:00Z itself counts.

**Low 1: glued paths** (`lib/page-error.mjs`). `:` left the bare rule's lookbehind, so
`host:/…`, `file:/…`, `directory:/…` are paths (URLs keep their `/` after `/` or a digit:
`https://…`, `ws://…`, `host:8322/a` stay). Then a by-value backstop (`homeRules`): the
home folder (any case) with the rest of its run, its `-` spelling (`-Users-<name>-…`, a
transcript folder; only for a home of two parts or more, since `-root` is a common run)
and `~<name>` (names of two characters or more), wherever they stand. That catches
`-C/Users/…`, `//Users/…`, `…/Users/…`, the tail of `/Volumes/Macintosh HD/Users/…`. A
home of `/` or `/x` adds no rule. Tests pass an invented home; one builds its text from
`os.homedir()` at run time to prove the default is this account's (no name in the repo).

**Low 2: an alert that reached no one used its day.** `sendAlert` answers `sent: false`
rather than throwing when ntfy and #pepper both fail, and the tunnel, standing-hold and
ingest-refusal alerts counted anything that did not throw as sent. `sendAlertOrThrow`
(`notify.mjs`) throws `ENOTSENT` then (fixed words), and server.mjs sends those three
through it. Each tries again 15 minutes on (`TUNNEL_RETRY_MS`, `HOLD_ALERT_RETRY_MS`,
`INGEST_REFUSAL_RETRY_MS`) instead of a day. The hold's retry goes through the card
watch: it calls `onHeld` once a spell, so on `failed` (and `retry`, inside the wait) it
keeps the hold untold and a later look asks again; a hold gone by then is never told. A
machine with no topic and no poster (not the mini) now retries every 15 minutes, logged
once. Tests: `notify.test` (either channel is sent; neither throws), `tunnel-alert.test`,
`ingest-refusal-alert.test`, `card-watch.test` (failed, retry, then sent; `held` stays
told), and the three server.mjs wiring pins.

**Low 3: a day per header** (`lib/tunnel-alert.mjs`). Keyed by kind alone, a harmless
`X-Forwarded-For` (the go-live check, a local tool) silenced a real tunnel's `CF-Ray` that
day. Now `kind:header`: at most 27 alerts a day (the list's 26 loopback headers and
Funnel's; this said 28 until §106, which also caps loopback headers at three a day). Test: XFF then
CF-Ray the same day are both told; every header once, then held.

**Low 4: unreadable folders are told** (`lib/card-watch.mjs`). A session or `subagents`
folder whose `lstat` fails with anything but ENOENT, or a `subagents` folder whose
`readdir` does, holds every card as long as a link does and no pass ends it, so it is
`standing` now and told the same way. The alert's words say "a link, a special file or a
folder it may not read" and "taking it away, or letting it be read, ends this". The old
L6 test that pinned EACCES as "held, never told" changed; the new test covers lstat
EACCES, lstat ELOOP on `subagents`, readdir EACCES, and ENOENT (nothing held). Ultron's
wording nit (`heldSince` kept across spells with no card) is left, as he said.

**Low 5: far-ahead lines.** `lib/aggregate.mjs` drops a request dated more than
`FUTURE_MAX_MS` ahead (its tokens, its session's "when" and model, its place first among
recent sessions). `collectors/sessions.mjs` takes `lastTs` only from records within it,
never past now, so the projects panel never reads "edited 0m ago" for a line dated next
year and sorts it first. `agent-work.mjs`'s part was already done (§84's 12-07 L6, board
b85ff845). Tests: `aggregate.test` (5 minutes ahead counts, a millisecond more does not)
and `sessions.test` (the records stay as read; the panel's sort).

**Low 6: the error's head only.** `pageErrorText` and the log line clean and cut the
first 4,000 UTF-16 units of an error (`headOf`, never half a surrogate pair); the rest is
counted into the cut by length ("⋯ N more cut"; `oneLine` takes a `more` count for it). A
character outside the BMP past the head counts as two there: counting code points meant
reading every unit, about 1.9 ms of the 3 ms a 1 MB error cost. Test: the counts, a split
pair, a head that cleans to under the cap, and a 1 MB error costing under 10 times an
8 KB one for the page and the log line (about 80 times on 30e3779).

**Checked (2026-12-15).** Server 2,595 of 2,595 on the default TMPDIR in local time
(2,581 on 30e3779: 14 new tests), and 2,595 of 2,595 under `TZ=Asia/Tokyo`. On 30e3779's server with these test files
laid over it: 17 fail (the 14 new but the long-forms guard, the changed L6 alert test,
and the host-guard and ingest wiring pins and card-watch's). 37 mutants in a scratch copy,
5 baselines passing, all 37 caught (one survivor on the first pass, `oneLine`'s `more`
when the head cleans to under the cap, caught after a test was added). Web untouched, so
the web suite was not run. **Not checked:** a real alert failing on the network and its
retry reaching a device; a real EACCES session folder on the running server.

**Go-live (after C&P).** One Control Room restart with no agent runs going; it carries
§102-§104 too if they aren't live. No web build. After it, the go-live `X-Forwarded-For`
check uses only that header's day. To go back: revert and restart.

**Still on board d057ed73 after this:** 11f65441 + 237a2e15 L2 and d5aaa1cf's watch half
(Ultron reads the holds-only design first, §78); 2804029b / f4946829 / 9ad847ce (an
exact-Bash parser change plus a replay); 0d6ff782 (close, Pepper's pick); 9ac75537 (a
Safari look). Jarvis repo: the channel's `EVENT_NAMES` needs `board-token-broken`;
`answer_watch.py` can read `card`.

**Left on 52301e7b (Jarvis's repo, the next channel release):** the catch-up tag's own
`late="1"` and Ultron's L5 instruction line, as §103 describes; and the stale comment
above the channel's `lateFields` and `docs/jarvis-os-channel-golive.md` §9, which say the
server sends `composedAt` only for a send stored late (it now also does for a line handed
over more than 5 minutes after its tap).

## 106. Ultron's five lows on §105: a path across the head's end, the composedAt floor, alert retries capped and said once, three loopback headers a day, which errors stand (board eeb4b16c, P3; merged as main 8de9ca3, 2026-12-15 18:36Z, built on `pepper/lows2-1215`; live since the 2026-12-15 17:10 ET restart, which carried §107-§109 too (per Jarvis's brief); Ultron's three lows left on it are §107)

Server only (no page, no mod file, no channel). Every new test fails on 5c7ab1b.

**Low 1: a path across the head's end** (`lib/page-error.mjs`, `headOf`). §105 cut the
error at 4,000 UTF-16 units before cleaning, so a path straddling the cut could leave its
first part in the head (`HD/Users/someo`, `-Users-so`, `~so`), which no rule matched: each
needs the home folder's whole name. Now, when anything is cut, the head ends at its last
space or closing mark (the characters that end a path for the rules), and the unfinished
run is counted into the cut with the rest. That also never splits a surrogate pair (a
lone high surrogate is no stop character), so §105's explicit check went. A head with no
such mark (one run over 4,000) is dropped whole: the page then reads `⋯ N more cut` alone.
Test (`page-error.test`): four path shapes (a `/Volumes/… HD/Users/…` tail, `-C/Users/…`,
the `-` spelling, `~name`) with the cut at every place inside them, none leaves "so" of the
invented `someone`; the stop characters; a run longer than the head; and this account's
own home through `pageErrorText` (built at run time). §105's low-6 test had one 1 MB run
of `y` across the cut; its fixture is now four-letter words, so it still tests what it did.

**Low 2: the composedAt floor** (`lib/chat-late.mjs`). `lateComposedAt` had no 2020 floor,
and a `composedAt` below −8.64e15 (a safe integer past what a Date holds) made `when()`
throw a RangeError from Intl, so `leadText` threw for that record. Now `c >= FLOOR`, as
`composedAtOf`, `badTime` and `tappedAtOf` have, and `when()` answers the fixed words `an
unknown time` for any moment a Date can't hold (an arrival dated past +8.64e15 too).
Test (`chat-late.test`): −9e15, −MAX_SAFE_INTEGER, 0, 1000 and 2019-12-31T23:59:59.999Z are
ignored and `leadText` returns the text; the floor itself counts; `when()` on both sides of
the range and NaN; a far-future arrival still gets its note.

**Low 3: alert retries** (new `lib/alert-retry.mjs`, `notify.mjs`). Three parts:
- *A cap.* The tunnel, standing-hold and ingest-refusal alerts retried a failed send every
  15 minutes with no limit (96 a day for each key while ntfy and #pepper were down). They
  share one schedule now: the first failure and up to `ALERT_RETRIES_PER_DAY` (4) retries
  15 minutes apart, then a day after the last; a send that works, or a day since the
  series began, starts over. The hold alert still answers `retry` all that day, so the
  watch keeps the hold untold and its day's try still goes.
- *The "not sent" line once.* `sendFeedAlert` said `push: the #pepper copy of an alert was
  not sent (…)` at every retry. The three callers now pass a `logKey` (`tunnel:<kind>:<header>`,
  `card-watch-hold`, `ingest-refusal`; server.mjs), and with one the line is said once for
  that key until a send of it works (either channel, through `sendAlert`; #pepper alone
  through `sendFeedAlert`). Without a key (the verdicts; the notifier until §108, which
  gave it keys of its own) it is said every time, as before. At most `NOT_SENT_MAX` (64) keys are remembered; past that a new key is
  said every time.
- *No repost of a post Discord may have.* With ntfy down, a poster that sent the request
  and timed out on the answer exits 3, `sendAlertOrThrow` threw, and #pepper got the post
  again every 15 minutes. `runPoster` now also hands the poster's stderr to a `report`
  callback, and `publishDiscord` marks an exit 3 `maybe: true` when the poster's own line
  (`[discord] post to #pepper failed on message N of M: <note>`; the note is a status or a
  class name, jarvis `discord_post._send`) says the request was out. Only these cases are
  `maybe` (Ultron's M1, below): a later message failed (the first ones went), or message 1
  failed with `network failure (<name>)` for exactly one of `REPLY_STAGE_ERRORS`, the
  errors urllib lets through bare once the request is out and it waits for the answer:
  `timeout` (Python 3.9's name for socket.timeout, the mini's poster runs 3.9.6),
  `TimeoutError`, `ConnectionResetError`, `RemoteDisconnected`, `IncompleteRead`,
  `BadStatusLine`, `LineTooLong`, `SSLError`. Everything else (an HTTP status, 5xx
  included; a URLError, which is how urllib wraps a failure while it connects or sends;
  http.client's bare `InvalidURL` or `CannotSendRequest`; a line in any other shape) reads
  as nothing went, and is retried, at most four times a day. `sendAlertOrThrow` counts a
  `maybe` as sent (the caller uses its day), answers `maybe: true` and logs `push: an
  alert's #pepper copy may have posted (…); it counts as sent, so it is not posted again`.
  Reading the poster's stderr couples this repo to the wording of jarvis
  `discord_post.py`, so `notify.test` reads that file when it is on the machine (read
  only; skipped elsewhere) and checks it still holds `failed on message %d of %d: %s`,
  `"network failure (URLError`, `"HTTP %d"` and `"network failure (%s)" % type(err).__name__`.
  A rewording can then only make a maybe read as a retry (capped duplicates), never an
  alert lost for a day. The alternative was to count every exit 3 as sent, which would
  have undone most of §105's low 2 on the mini (no ntfy topic there, so #pepper is the
  only channel, and a network outage is an exit 3 too). The notifier's own retries
  (`sendAlert`, every 5 minutes) didn't read `maybe` here; §108 made them.
  **Ultron's M1 on the first version (GO with one medium, 2026-12-15):** it listed the
  "nothing went" cases (an HTTP 4xx, a URLError) and read everything else as maybe, which
  failed open three ways: an HTTP 5xx (usually nothing posted) used up the day, a reworded
  URLError note would have made every connect failure a maybe, and InvalidURL and
  CannotSendRequest come through bare in 3.9.6. On the mini each meant the alert lost for
  a day. Now inverted as above (his option a: retry).
The schedule has no `sent()`: a send holds the day, so by its next try the series has
run its day and starts over anyway (a mutation showed one that cleared the series changed
nothing in any of the three). Tests: `alert-retry.test` (the schedule, the day's edge to
the millisecond), a five-tries-then-a-day test each in `tunnel-alert.test`,
`ingest-refusal-alert.test` and `card-watch.test`, the tunnel's key handed to `send`, and
in `notify.test` the line once per key (with the bound), `mayHavePosted` over the notes,
the real runner's `report`, and a maybe through the tunnel alert posting once in two
hours. The three server.mjs wiring pins now include each `logKey`.

**Low 4: three loopback headers a day in all** (`lib/tunnel-alert.mjs`). A day per header
let any local process make 26 loopback alerts a day. Now `TUNNEL_HEADERS_PER_DAY` (3) in
any 24 hours over all of them; a header past that is answered `capped`, held (its own day
not used) and counted into the next loopback alert that goes (`It also saw N other proxy
headers on such requests, held by its limit of 3 headers a day.`), and told on its own
once the limit frees. A failed send gives its slot back. Funnel's alert is outside the
limit: it says the server is open to the internet, and a local process spending the
limit must not hold it back. A loopback request carrying Funnel's header is never a
loopback key (the guard always reports it as Funnel's), so there are 27 keys: §105's "at
most 28" was wrong, now fixed there, in the module's comment and in the README. Tests:
three told and 23 capped, Funnel still told, the count of 22 in the next one a day on, the
count cleared once said, no 24 hours with more than three over eight rounds of all 26; a
failed send keeps the limit free and its held count.

**Low 5: which errors stand** (`lib/card-watch.mjs`, `STANDING_CODES`). §105 made every
`lstat` or `readdir` error but ENOENT on a session or subagents folder a standing hold, so a
passing EMFILE or EIO could be told as if someone had to fix a folder. Only EACCES, EPERM,
ELOOP and ENOTDIR stand now; any other holds that look's cards (as before §105) and is
never told (since §107, unless every look hits the same code for five minutes). A link or a file where a folder should be still stands. Test: each of the
four, and EMFILE, ENFILE, EIO, EBUSY, ETIMEDOUT and no code, on `lstat` of the session
folder, `lstat` of `subagents` and `readdir` of `subagents`.

**Two of Ultron's L4 bits on the first version** (his L1-L3 are §107):
- *The service log's cut is a plain one* (`lib/page-error.mjs`, `sliceOf`). The log is the
  owner's file and gets the whole text, paths and all, so headOf's run drop only lost
  words there (an error of one long run logged as the count alone). It is cut at 4,000
  units, never half a surrogate pair; the page keeps headOf. Test: a one-run error's log
  line holds its words, the count, the pair, and exactly 4,000 units not cut.
- *The tunnel alert's give-back is guarded* (`i >= 0`): a failed send whose slot the day
  already let go (a send slower than a day) took the newest slot with `splice(-1)`. And
  only a loopback send gives one back, so a failing Funnel send in the same millisecond
  frees none. Test: both cases leave the limit full.

**Checked (2026-12-15, after M1 and the L4 bits).** Server 2,614 of 2,614 on the default
TMPDIR in local time (2,595 on 5c7ab1b: 19 new tests), and 2,614 of 2,614 under
`TZ=Asia/Tokyo`. On 5c7ab1b's server with these test files laid over it: 22 fail (18 of
the 19 new, §105's low-6 test with its new fixture, and the three server.mjs wiring pins);
the 19th, the check on the poster's wording, reads only jarvis's file and passes there
too. 79 mutants in a scratch copy, 11 baseline rows passing, all 79 caught. The first pass
on the first version left 7: four were `sent()`, which was dead and went, and the day's
edge, the tunnel's key and the note's anchor got tests. The M1 and L4 pass left 3: the
pattern's start anchor, the exact-length slice and Funnel's give-back got tests.
oxlint clean on the touched files (one older warning in server.mjs). No hidden characters
in them. Web untouched, so the web suite was not run.

**Go-live (after C&P).** One Control Room restart with no agent runs going (§102-§105 are
live already: the service started at 18:06Z on 2026-12-15, after 5c7ab1b). No web build.
To go back: revert and restart.

**Not checked:** a real poster's exit 3 after Discord took a post (only its line, fed to
the parser); a real retry series against a network outage; a real EMFILE.

## 107. Ultron's three lows left on §106: the most specific proxy header names the request, a held header is told when the limit frees, an error that keeps coming back stands (board 12141eef, P3; merged as main 7bca294, 2026-12-15, built on `pepper/lows3-1215`; live since the 2026-12-15 17:10 ET restart; Ultron's five lows on it are §108)

Server only (no page, no mod file, no channel). Every new test fails on 8de9ca3.

**L1: the most specific header names the request** (`lib/proxy-headers.mjs`, since
db0e069). The guard (`lib/host-guard.mjs`) files a proxied loopback request under the
first header present in `PROXY_HEADERS`' order, and the generic ones came first, so a
Cloudflare tunnel's request (which carries X-Forwarded-For too) was `loopback:x-forwarded-for`,
the same key as a local tool's request or the go-live check: that one used up the day,
and a real tunnel the same day was held. **Choice: reorder, not tell every header
present.** Telling all of them would spend the three a day on one tunnel's request
(`cf-connecting-ip`, `cf-ray`, `cdn-loop`), so a second, different tunnel the same day
would be held, and every request would cost up to 27 log lines and listener calls. The
order now: one tunnel's, CDN's or proxy's own (Cloudflare's five, Fly's, Fastly's,
Envoy's, Funnel's, Tailscale's four), then the client-address headers several front ends
add (`true-client-ip`, `x-client-ip`, `x-original-*`, `x-real-ip`), then `via`,
`forwarded` and the `x-forwarded-` family, `x-forwarded-for` last. Same 27 names. The order
also names the header in `proxyHeaderOf` (the local-alert refusal line) and the ingest
TCP refusal line: a request through Serve there now reads `tailscale-user-login`, not
`x-forwarded-for`, and one with `X-Forwarded-For` and `Via` reads `via`. Three tests that
pinned the old first name were updated (host-guard's first line and first told header,
its log-mode XFF+Via test, ingest-tcp's Serve refusal line). New test
(`tunnel-alert.test`): every specific name before every generic one, XFF last; through
the real guard and alert, a local XFF request, then a Cloudflare tunnel's request, then a
Fly one, are three alerts (`x-forwarded-for`, `cf-connecting-ip`, `fly-client-ip`).

**L2: a held header is told when the limit frees** (`lib/tunnel-alert.mjs`). A header
capped by the 3-a-day limit was told only when a later loopback alert went, so with no
later proxied request it never was. **Choice: a timer, not "the third alert says more are
held".** When a header is held, one wake-up is armed (`timers.set`, a real unref'd
`setTimeout` by default; one at a time, only while something is held) for when the
oldest of the day's alerts is a day old. It sends the first header still held as if its
request came again, its words saying `This was held by its limit of 3 headers a day and
is told now that the limit has freed.` with the others' count, and the request's own
enforce/log words (kept per header). A late alert that fails keeps its header held and
first; nothing held is tried before `notBefore` (the failure plus 15 minutes) and, when
every held header is waiting on its own retry or day, a wake-up is at least 15 minutes on,
so an outage is never a burst or a 1-second poll. Never sooner than
`TUNNEL_DRAIN_MIN_MS` (1 s). A header counted into a sent alert is no longer held (as
before). The failure path's `arm()` went: while a header is held a wake-up is always
armed (a mutation showed it changed nothing). Lost at a restart, like the day itself.
Tests (`tunnel-alert.test`, fake timers): the wake-up's delay to the millisecond, the late
words and count, one wake-up however many held, nothing armed once all is said; a held
header whose request comes again first is told then and the wake-up finds nothing; a
wake-up with the limit still full re-arms; a failing late alert re-arms at least a retry
on and keeps its place; one that keeps failing is tried 0/15/30/45/60 min, then a day on,
never a wake-up sooner than a retry, and a second held one goes when the first waits out
its day, with log-mode words.

**L3: an error that keeps coming back stands** (`lib/card-watch.mjs`, `recur`). A
non-standing error (EMFILE from a leak of open files, ENAMETOOLONG, EIO) held the cards
at every look and was never told. Now each look collects the passing codes it hit (on the
session folder's or `subagents`' lstat, the `subagents` listing, the project folder's
listing for any code but ENOENT, and a look cut short by a throw, such as EIO reading a
transcript), and a code hit by every look of one spell of open cards for `HOLD_TELL_MS`
(5 min) makes the hold stand from that code's first look: told at once, with the code
handed to `onHeld` (`{ since, at, code }`) and into the words (`… every look of the watch
… has hit the same error (EMFILE) since then, so it reads nothing. One that keeps coming
back has a cause to find: EMFILE or ENFILE is a process out of open files, EIO a disk that
fails to read. …`; a code not shaped `E[A-Z0-9]{1,23}` reads `an error with no code`).
Another code, a clean look, or a spell with no card open starts it over (the last so that
two busy moments an hour apart are not one error); a standing hold beside it keeps the
standing words. The project folder's listing error had no log line here (a session
that is not current names its folder there too); since §108 one that is not ENOENT has one. §106's low-5 test now
checks what is left of the difference: a standing code stands from its first look, a
passing one only at `HOLD_TELL_MS`. New tests (`card-watch.test`): EMFILE on the session
folder, ENAMETOOLONG on `subagents`, EIO on the project folder and EIO on a transcript's
read, each not told a minute short and told once at five; the words and the code check;
codes taking turns, a clean look, a spell with no card, a standing code beside it, and
ENOENT on the project folder, none told.

**Checked (2026-12-15).** Server 2,621 of 2,621 on the default TMPDIR in local time (2,614
on 8de9ca3: 7 new tests), and 2,621 of 2,621 under `TZ=Asia/Tokyo`. On 8de9ca3's server
with these four test files laid over it: 11 fail (the 7 new, §106's reworked low-5 test,
and the three tests that pinned the old first header). 27 mutants in a scratch copy, 2
baseline rows passing, all 27 caught. The first pass left five: four got tests (the
drain's re-arm, its skip of a waiting key, a held header's log-mode words, a standing
hold's words beside a recurring code) and one was the failure path's dead `arm()`, which
went; the stronger test then showed a 1 s poll once every held header waited, which the
`none` floor now stops. oxlint clean on the
touched files. No hidden characters in them (only §, …, ·, €). Web untouched, so the web
suite was not run.

**Go-live (after C&P).** One Control Room restart with no agent runs going; it also takes
§106 live (the service last started at 18:06Z on 2026-12-15, before 8de9ca3). No web
build. To go back: revert and restart.

**Not checked:** a real tunnel's request (only header sets written from Cloudflare's and
Fly's docs as I know them); a real day-long wake-up; a real EMFILE or EIO.

## 108. The notifier's retries read the possible-repost flag and say "not sent" once, and Ultron's five lows on §107: a failed alert waits for its wake-up, a day for each kind of hold, the project folder's line, no count across a hello gap, a capped wake-up (board 8481d564, P3; merged as main 19f20ce, 2026-12-15, built on `pepper/notifier-1215`; live since the 2026-12-15 17:10 ET restart; Ultron's five lows on it are §109)

Server only (no page, no mod file, no channel). Every new test but one fails on 7bca294
(that one is a guard, below).

**The notifier's retries** (`notify.mjs`, `entryAlert`). An alert that reached neither
channel is tried again at every five-minute pass for as long as it is raised. Two things
the day-limited alerts learned in §106 now hold there too:
- *A post that may have gone counts as sent.* With ntfy down, a #pepper post the poster
  failed with exit 3 after the request was out (publishDiscord's `maybe`, §106 low 3) was
  posted again at every pass, up to 12 an hour. `entryAlert` now answers it `sent: true,
  maybe: true`, so the notifier records the key, and logs `push: an alert's #<feed> copy
  may have posted …; it counts as sent, so it is not posted again` (one helper,
  `mayHaveGone`, shared with `sendAlertOrThrow`; the feed is named, #jarvis for a limit's
  full line). Only `maybe === true`: a sure failure stays not sent and is tried at the
  next pass, as before.
- *"Not sent" once per alert.* `entryAlert` passes a `logKey` (`notifier:` and the entry's
  alert keys, sorted, so a grouped cron entry is one alert whatever the order), and the
  line is said once until a send of it works. **Choice: a set of the notifier's own, with
  keys let go after `NOTIFIER_FORGET_MS` (1 h) untried**, rather than §106's shared set:
  an alert that clears before any send works never has its key deleted, so over weeks
  the notifier's keys would fill the shared 64 and the tunnel, hold and ingest lines would
  go back to every try. A pass tries every raised alert that was not sent, so a key not
  tried for an hour is one whose alert is gone; if it comes back, its line is said again.
  The sets are module-level defaults because server.mjs builds `entryAlert({ topic })`
  anew at each pass (its wiring is pinned by source tests and unchanged). An entry with no
  keys (or keys that are not strings) has no log key: said every time.
Tests (new `notifier-retry.test`, through `runNotifier` → `entrySender` → `entryAlert` →
`sendAlert` with fake channels): a maybe posted once in an hour of passes, with the two
lines; only `true` is a maybe; a sure failure tried at every pass and said once, said
again after the job ran clean and failed again; the key's order, the hour to the
millisecond, a NaN clock forgetting all, no-key entries; and (the guard, which passes on
7bca294 too) 70 failing notifier alerts leave the tunnel's line still said once.

**Low 1: a failed alert waits for its wake-up** (`lib/tunnel-alert.mjs`). A loopback alert
sent at its request whose send failed was not put back in `waiting`, so with no later
request for that header it was never tried again. Now any failed send waits again, first,
and arms the wake-up; it goes at its retry in its own words. `waiting` now holds `{ kind,
enforce, held }`: `held` is a header held by the 3-a-day limit (counted into the next
loopback alert as before, told late with the "held by its limit" words); a failed one is
not held, is never counted as held, and keeps `held` only if it was a late alert. Funnel's
alert waits the same way (the same gap; outside the limit, so the drain sends it with the
limit full). The drain picks the first waiting alert that may go now (Funnel's, or a
loopback one while the limit has room). One wake-up at a time, and a sooner one replaces it
(`timers.clear` when there; a replaced one that fires anyway is passed over): a Funnel
alert failing while held headers wait for the day goes at its retry, not at the day.
Tests: a failed on-request alert armed for 15 min, a header told meanwhile does not count
it, it goes then in its own log-mode words and uses its day; beside a held header it goes
first when the limit frees and counts that one; Funnel's goes at its retry while a held
header waits, the later wake-up cleared, a stale one doing nothing, then the held header at
the day.

**Low 2: a day for each kind of hold** (`lib/card-watch.mjs`). An error that kept coming
back (EMFILE) used the hold alert's one day, and the watch asked once a spell, so a link
the same day was never told. Now `createHoldAlert` keeps `hold` (a link, a special file, a
folder it may not read) and `hold:code` (an error that keeps coming back), and the watch's
standing hold has a kind: one that turns from one kind to the other is a new hold, asked
about again on its own terms (a link from its first look, five minutes on; a recurring code
from that code's first look, so at once when it has stood). **Choice: one key for every
code**, not one a code: a second code the same day (EMFILE then ENFILE) most often has the
first's cause, and the log says which. A late `failed` answer for the old kind no longer
un-tells the new hold (a counter, `heldSpell`, replaced the `heldSince` compare: a mutation
found the guard untested). Tests: the alert's two days; EMFILE told, then EACCES on the
session folder told at its own five minutes, then EMFILE again asked at once and held for
the day by the alert; the late answer.

**Low 3: the project folder's line** (`lib/card-watch.mjs`). An error listing the lead's
project folder could stand and be told with no `card-watch:` line. Now `card-watch: the
lead's project folder could not be listed (<code>); open cards wait for the sessions pass`,
once a spell under one fixed key, by code, no path. ENOENT still has none (a session that
is not current names its folder there too). The §107-era test that read a gone main's
folder failing with EIO as "no line" now expects that line, and a new case keeps ENOENT
silent. Test: EIO then EMFILE over five looks is one line, no path or message words; no
code reads `error`; ENOENT none.

**Low 4: no count across a hello gap** (`lib/card-watch.mjs`). A tick with no channel hello
(`permissionSessionAt` not a number) returned before `forget()`, so the passing errors'
count spanned the gap. It now clears `passing` there. Test: EMFILE before and after a gap
is told five minutes after the first look after it, not before.

**Low 5: a capped wake-up** (`lib/tunnel-alert.mjs`, `TUNNEL_DRAIN_MAX_MS` = 2^31-1). Node
fires a longer setTimeout after 1 ms. Only reachable with a longer `everyMs` (the day is
86.4e6 ms) or a clock that jumped, but a 1 ms poll is the failure. A cut wake-up finds
nothing and arms again for the rest. Test: a 40-day `everyMs`, armed at 2^31-1, again for
the rest, then the late alert.

**Checked (2026-12-15).** Server 2,632 of 2,632 on the default TMPDIR in local time
(2,621 on 7bca294: 11 new tests), and 2,632 of 2,632 under `TZ=Asia/Tokyo`. On 7bca294's
server with the five changed test files laid over it: the new `notifier-retry` file fails
to load (it imports `NOTIFIER_FORGET_MS`); with that constant written into a scratch copy,
3 of its 4 fail there (the fourth is the guard). In the other four files 9 fail: the 7 new
ones and two older tests updated here (the gone main's EIO folder now has its line, and
`entryAlert`'s arguments now carry the log key). 44 mutants in a scratch copy,
4 baseline rows passing: all caught but one (the late-answer guard), which got its test and
is caught now. Listing the mutants first found two dead bits, gone before the run: a
`code === undefined` the destructuring default already covers, and a reset of the hold's
kind on a path that sets it anyway. oxlint clean on the touched files. No hidden
characters in the diff (only §, …, →). Web untouched, so the web suite was not run.

**Go-live (after C&P).** One Control Room restart with no agent runs going; it also takes
§106 and §107 live (the service last started at 18:06Z on 2026-12-15, before 8de9ca3). No
web build. To go back: revert and restart.

**Not checked:** a real poster's exit 3 through the notifier (the line is §106's parser's);
a real outage across notifier passes; a real Funnel request; a real EMFILE.

## 109. Ultron's five lows on §108: a failed alert held at its retry, delete only the still-held, a maybe lets its log key go, a clock stepped back, a wake-up at the key's own next time (board 96a87bdb, P3; merged as main 0bee6d9, 2026-12-15, built on `pepper/lows4-1215`; live since the 2026-12-15 17:10 ET restart, which carried §106-§108 too (per Jarvis's brief); Ultron's four lows on it are §110)

Server only (no page, no mod file, no channel). Every new test fails on 19f20ce.

**Low 1: a failed loopback alert is held when its retry finds the limit full**
(`lib/tunnel-alert.mjs`, `settle`). Since §108 a loopback alert sent at its request whose
send failed waits, not held, for its retry. When the retry found the 3-a-day limit full it
waited for the limit's day and then went in its own words: a day late, saying nothing of
the wait, and never counted into another alert. During an outage the limit never fills (a
failed send gives its slot back), so a local flood of the 26 loopback headers queued one
alert each, told three a day for over a week once the network came back. **Choice: hold it
at its retry (Ultron's first option), not arrival order.** Keeping arrival order alone would
still tell each one on its own, a day late, in fresh words. Now `settle(now)` (run by the
request path, the drain and the wake-up's arming) drops expired alert times and, with the
limit full, marks each not-held loopback entry whose key may be tried now as held: it is
counted into the next loopback alert and, if told on its own, has the "held by its limit"
words. A not-held loopback entry is woken for at its retry whatever the limit (before, at
the limit's day), so the hold happens then. Loopback only: a Funnel alert held this way
would be counted into a loopback alert as one of its headers and dropped. One §108 test
changed its last line: beside a held header, the failed alert now goes at the day in held
words (`late`), not its own. Tests (`tunnel-alert.test`): six headers failing in an outage
end as three alerts at the retry in their own words and one at the day in held words
counting the other two (six alerts over three days on 19f20ce); Funnel failing twice with
the limit full is never counted by the next loopback alert and goes at its retry; a failed
loopback alert whose wake-up was taken by Funnel's is still woken for at its retry, held,
and told late at the day.

**Low 2: a sent alert deletes only the counted headers still held** (`tell`). A header
counted into an alert whose send was out could, meanwhile, be told on its own (a slot
freed), fail, and wait again not held; the first send's success then deleted it, so its
retry never came. Test: `x-forwarded-for`'s slow send counts `cf-ray`; `cf-ray`'s own
request fails during it; `cf-ray` then goes at its retry in its own words (never on
19f20ce).

**Low 3: a maybe lets its log key go** (`notify.mjs`, `mayHaveGone`). A post that may have
gone counts as sent, but `sendFeedAlert` had already put the key in the "not sent" set, so
the alert's next sure failure (raised again within the hour, or for the day-limited
alerts, their next series) logged nothing. `mayHaveGone` now deletes the key from the set
it was given: the notifier's own (`entryAlert` passes it) or the shared one
(`sendAlertOrThrow`). Tests (`notifier-retry.test`): through `runNotifier`, a maybe, the
job clean, the job failing again with a sure failure: the line is said again; the same
for `sendAlertOrThrow`'s key; no key lets nothing go.

**Low 4: a clock stepped back** (`tunnel-alert.mjs`, `lib/alert-retry.mjs`). The day's
alert times that lay ahead after a step back were kept and held the limit full until the
clock caught up. `settle` keeps only times no later than now. **Past the brief: the same
step left each key's wait in the schedule (a day held for three after a two-day step) and
the wake-up's `notBefore`.** The schedule now keeps the gap each wait was set for (`gap`:
the day after a claim or used-up retries, the retry otherwise), and a read cuts a wait that
ends further ahead than that to now plus the gap; a series that "began" after now starts
again. `notBefore` is cut to now plus a retry. The schedule is shared, so the standing-hold
and ingest-refusal alerts get the same cut. Tests: three alerts at T0, the clock two days
back, a fourth header sent; the first header held a day from the step, not three; a
Funnel retry armed before the step comes a retry after it; the schedule's day and retry
cut, a millisecond's step cut by a millisecond, a wait not ahead of its gap left alone, a
series begun in the future restarted.

**Low 5: the wake-up at the key's own next time** (`createAlertSchedule().nextAt(key,
now)`, new). While an alert's retries were used up (it waits a day), `arm()` armed for a
retry on, found it still waiting, and armed again: about 96 empty wake-ups a day. `arm()`
now takes each waiting alert's own next try from `nextAt` (a held header no sooner than the
limit frees as well), with the 1 s floor and `notBefore` as before. Tests: a Funnel alert
failing every time wakes at 15, 15, 15, 15 minutes, then a day, and is tried at 0-60 min
and a day and an hour on; `nextAt` answers a claim's day, a retry, the day after used-up
retries, a time gone by as it is, and null for a key never held. §106's "keeps failing"
test now counts tries within its three days only: with one wake-up for the day, its last
drive lands past the third day and starts a third series there.

**Checked (2026-12-15).** Server 2,640 of 2,640 under umask 077 in local time (2,632 on
19f20ce: 8 new tests), 2,640 of 2,640 under `TZ=Asia/Tokyo`, web 464 of 464 (untouched). On
19f20ce's server with the three changed test files laid over it: 9 fail, the 8 new and
§108's reworked low-1 test (the Funnel-never-held half of one new test is a guard and
passes there; its wake-up half fails). 22 mutants in a scratch copy, 4 baseline
rows passing: the first pass left two (Funnel marked held; a not-held alert woken at the
limit's day), both reachable, and the Funnel and wake-up test above catches both; all 22
caught after. Listing the mutants first found one dead bit, gone before the run: an outer
`Math.max(now, …)` on a key's next time, which the 1 s floor already covers. oxlint clean
on the touched files; no hidden characters in the diff (only § and …).

**Go-live:** done, the 2026-12-15 17:10 ET restart (per Jarvis's brief; not read in the
log by me). To go back: revert and restart.

**Not checked:** a real outage with a flood of proxied requests; a real clock step; a real
poster's exit 3 followed by a sure failure.

## 110. Ultron's four lows on §109: the wake-up on the timer's own clock, delete only the entries counted, the counted headers named, in-flight and tail hygiene (board 69d185bd, P3; merged as main 4ffe3c2, 2026-12-15, built on `pepper/lows5-1215`; live since the 2026-12-15 18:39 ET restart (per Jarvis's brief); Ultron's three lows on it are §111)

Server only (no page, no mod file, no channel), all in `lib/tunnel-alert.mjs` and its test.
Every new test fails on 0bee6d9.

**Low 1: the armed wake-up's due time on the timer's own clock** (`arm`). The due time was
kept on the wall clock, and a sooner wake-up replaced the armed one only when that time lay
further ahead. After the wall clock stepped forward past it, a wake-up still up to a day off
in real time (setTimeout counts on a monotonic clock) looked overdue and was kept: a Funnel
alert that failed then, and the held header the step had freed, waited that day. **Choice:
Ultron's second option, the due time on `performance.now()`,** not "treat an overdue timer as
stale": that one still keeps a wake-up the step left late but not yet overdue. The timers
object now carries its clock (`TUNNEL_TIMERS`, exported: `set`, `clear`, `now`); test timers
without `now` fall back to the alert's clock, as before. A forward step with no later
request or failure still waits for the armed wake-up's real time (nothing re-arms then); a
step back was already handled by §109's low 4. Test: three alerts, a held header, the wall
clock two days on and the timers a second on, Funnel's send fails: the day-long wake-up is
replaced by the retry's, Funnel goes 15 minutes after the step and the held header a second
later (a day later on 0bee6d9); `TUNNEL_TIMERS.now` follows `performance.now()` with
`Date.now` moved two days.

**Low 2: a send deletes only the very entries it counted** (`tell`). §109 deleted each
counted header still held. A held header counted into an alert in flight could be told late
by the wake-up meanwhile, fail, and wait again, still held (late words), so the first send's
success deleted it and its retry never came. `counted` now keeps the entries, and the
success deletes one only if `waiting.get(h)` is that same object. So that a header merely
seen again while held is still deleted (it was counted), the capped path now updates the
existing entry (its `enforce`, its place, its first sighting) instead of making a new one.
Test: `x-forwarded-for`'s slow send counts `cf-ray` and `cf-visitor`; `cf-visitor`'s
request comes again (capped); the wake-up tells `cf-ray` late and its send fails; after the
slow send, `cf-ray` goes at its retry in held words and `cf-visitor` is never told again
(on 0bee6d9 `cf-ray` is never told).

**Low 3: the counted headers named** (`tunnelAlertWords`, `TUNNEL_NAMED_OTHERS = 3`; since
§111 every counted name is said, the constant is gone, and `seen` is a count, not a time). A
local process could turn a real tunnel's header into a bare count: its send failed, its
retry found the limit full and held it, and a junk request when the limit freed counted it
as "1 other". **Choice: name them (Ultron's second option), not accept.** The words now read
`It also saw 5 other proxy headers on such requests (cf-ray, true-client-ip, x-client-ip
and 2 more), held by …`: up to three names, the first seen first (each waiting entry keeps
`seen`, when it first came to wait, through a failed send and a capped re-sighting; a stable
sort keeps the line's order on a tie), and only names on the fixed `PROXY_HEADERS` list
(Funnel's excluded); a name off the list is counted, never said. First seen, not the line's
order, because each failed send moves its header to the front of the line, so four junk
failures after the tunnel's would push it out of the first three. `others` takes the names
or, as before, a bare count. Tests: the words for one, two, three and five names, names off
the list, a bare count, none; a tunnel's `cf-ray` failing first, four junk headers failing
after it, all held at their retry, then a junk request at the limit's freeing names `cf-ray`
first; two held headers whose own requests fail in the other order are named in first-seen
order; a held header seen again in log mode is told late in log-mode words. Seven earlier
expectations changed from a count to the names.

**Low 4: hygiene.** An alert in flight counts as sent in `settle` (it is in `taken`): kept
and said in the comment on `taken` (if that send then fails the slot comes back, but an
alert held meanwhile stays held, which only changes its words; a send takes seconds). The
§106 "keeps failing" test now pins its whole list of tries, the third series' first try
included, instead of filtering to three days. The comment on the success path's delete is
rewritten for low 2 (it said "only those still held").

**Checked (2026-12-15).** Server 2,645 of 2,645 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,640 on 0bee6d9: 5 new tests), web 464 of 464 (untouched). On 0bee6d9's
server with the new test file laid over it: 12 fail, the 5 new and the 7 with changed
expectations. 24 mutants in a scratch copy, 2 baseline rows passing: the first pass left
three (a capped re-sighting keeping its old mode; first-seen reset by a failed send, two
ways), and the last test above catches all three; all 24 caught after. oxlint exit 0 on
the touched files; no hidden characters in the diff (only § and …).

**Go-live (after C&P).** One Control Room restart with no agent runs going. No web build.
To go back: revert and restart.

**Not checked:** a real wall-clock step on the mini; a real outage with a flood of proxied
requests.

## 111. Ultron's three lows on §110: every counted header named, first seen as a count, the real timers' wiring pinned (board e6ab1867, P3; merged as main 89d5289, 2026-12-15 18:49 ET, built on `pepper/lows6-1215`; not yet live, a restart is pending; Ultron's two lows on it are §112)

Server only (no page, no mod file, no channel), all in `lib/tunnel-alert.mjs` and its test.
Every new behaviour test fails on 4ffe3c2.

**Low 1: every counted header is named** (`tunnelAlertWords`). §110 named the first three
counted headers, first seen first, which keeps a flood that comes *after* a real tunnel's
header out of the names, but not one that comes before: four junk list headers held first
and then the tunnel's `cf-ray` read "(true-client-ip, x-client-ip, x-original-host and 2
more)". **Choice: name every one (Ultron's preferred option), not reword the README to "a
later flood".** `TUNNEL_NAMED_OTHERS` is gone. The names are deduplicated, so whatever a
caller passes there are at most the list's other 25 loopback names; the longest words (log
mode, told late, all 25 counted) are 968 characters, under Discord's 2,000. A name off the
list is still counted, never said, as "and N more" (the only case "more" is left for).
Tests: the junk-before-the-tunnel case names `cf-ray`; 25 names in full under 2,000
characters; a name passed 1,000 times is said once. Three earlier expectations went from "and
N more" to the full names.

**Low 2: first seen is a count that only goes up** (`tell`: `seen = prev?.seen ??
++sightings`). It was `clock()`, so a header held after the wall clock stepped back was
named before one held earlier. Test: `cf-ray` held at +10 min, the clock steps back to +5
min, `x-client-ip` held; the next alert names `cf-ray` first (on 4ffe3c2, `x-client-ip`).

**Low 3: the real timers' wiring pinned.** §110's test drove fake timers with their own
`now`, and its check of `TUNNEL_TIMERS` stubbed only `Date.now`, which `performance.now`
never reads, so nothing failed if `createTunnelAlert` stopped defaulting to `TUNNEL_TIMERS`
or `arm` stopped reading their clock. Now: a source test (comments left out, as
host-guard.test does for server.mjs) that the signature ends `timers = TUNNEL_TIMERS })`,
that `timersNow` reads `timers.now()`, that `arm`'s due time is `timersNow(now) + ms` and is
the only `due` it keeps, and that server.mjs passes no timers of its own; and the
`TUNNEL_TIMERS.now` check stubs `performance.now` as well, so a `now` on any other clock fails.

**Checked (2026-12-15).** Server 2,649 of 2,649 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,645 on 4ffe3c2: 4 new tests), web 464 of 464 (untouched). On 4ffe3c2 the
new test file has 6 failing: the 3 new behaviour tests and the 3 changed expectations (the
source test and the `performance.now` stub pass there, since the wiring was right; they
guard it). 30 mutants in a scratch copy, 2 baseline rows passing, all 30 caught: among them
three names, 24 names, no dedupe, `seen` back on the wall clock, a constant or a falling
count, a new `seen` on a failed send, the default timers without `now` or on `Date.now`,
the due time on the alert's clock or `Date.now()`, and server.mjs passing its own timers.
oxlint exit 0 on the touched files; no hidden characters in the diff (only § and …).

**Go-live (after C&P).** One Control Room restart with no agent runs going. No web build.
To go back: revert and restart.

**Not checked:** a real wall-clock step on the mini; a real flood of proxied requests.

## 112. Ultron's two lows on §111: the server.mjs timers check sees the whole call, a header counted once (board 435efb8e, P3; merged as main bd127b8 (seen 2026-12-15), built on `pepper/lows7-1215`; live with the next restart, the same one §111 waits on)

Server only (no page, no mod file, no channel): `lib/tunnel-alert.mjs`, its test, and the
README's tunnel paragraph.

**Low 1: the check that server.mjs passes no timers saw only the start of the call.** §111's
`/createTunnelAlert\(\{[^)]*\btimers\b/` stopped at the `)` of `(words, key)`, so a
`timers:` key added after `send` was never seen (host-guard.test's pin of the whole call
would still have caught it, but this check claimed to). **Choice: fix it, not drop it.** A
helper in the test, `tunnelAlertCall`, takes the text of server.mjs's one
`createTunnelAlert({ … })` call (comments left out) from its name to the `})` that closes
it, counting brackets, and the check looks for `\btimers\b` in that slice. A new test proves
the slice: it is the whole call (`send` through `logKey … })`), a `timers` key after `send`
or before it is in it, the old match misses the one after `send`, and text after the call
is not in it.

**Low 2: the count of other headers now counts each header once.** §111 deduplicated the
names but counted `others.length`, so one header passed 1,000 times read "1000 other proxy
headers on such requests (cf-ray and 999 more)". **Choice: every distinct value is counted
once, on the list or off it** (a step past the brief's "unique list names plus off-list
names": an off-list name passed twice is still one header; exact strings, so `CF-RAY` and
`cf-ray` are two, as before). No real caller passes duplicates (the held headers are Map
keys), so the words of a real alert do not change. The module comment, the README and the
1,000-times expectation say so. Test: 1,000 × `cf-ray` is "1 other proxy header (cf-ray)",
repeated list and off-list names count once, Funnel's header passed twice counts once.

**Checked (2026-12-15).** Server 2,651 of 2,651 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,649 on 89d5289: 2 new tests), web 464 of 464 (untouched). On 89d5289 the
low-2 test fails ("1000 other proxy headers … (cf-ray and 999 more)"); the low-1 test passes
there, since server.mjs is right, and guards it. 14 mutants in a scratch copy, 2 baseline
rows passing, all 14 caught: the count back to `others.length`, list names only, off-list
names counted raw, names not deduplicated, case folded, the number ignored, three names,
a bare count; server.mjs given `timers` after `send` (on its own line or the same line),
before `send`, and the host-guard pin for the first; the helper stopping at the first
closer or running to the end of the file. oxlint exit 0 on the touched files; no hidden
characters in the diff (only § and …).

**Go-live (after C&P).** With §111's restart (one Control Room restart, no agent runs
going). No web build. To go back: revert and restart.

**Not checked:** nothing live; no real caller passes duplicates.

## 113. Re-sends of pushes nobody opened (board a75fa56b, P2, Shuri's 11-26 idea; merged as main 0a50b82 (seen 2026-12-16), built on `pepper/repush-1215`; off by default behind `repush.enabled`: Jeff decides whether it is switched on; Ultron's 12-15 review, 2 mediums, 7 lows and a side finding, folded in the same day; his second read that night: GO, both switch-on holds lifted, two wording lows folded; the side finding's fix is not behind the flag)

A Web Push went once. A phone in a pocket and it sat until Jeff happened to look, which is
what his real-time rule (11-12) is against. Now, with config's `repush.enabled` true, the
server keeps a short ledger of the pushes that reached a device and that nothing has
acknowledged, and sends each again every 10 minutes, at most 3 times. With the flag unset
(today's config) no ledger is made, no file written and no re-send sent.

**Three things in this branch are not behind the flag** and go live with the next restart
(all from Ultron's review, below): the limit warning's Topic is renamed, so limit warnings
should now reach the devices, which the log says none had; a push the service refuses
is logged with the service's reason; and the small state files are read without following a
link or waiting on a FIFO.

Server only: `lib/repush.mjs` (new: the ledger, the config reader, the acknowledged test),
`lib/chat-push.mjs` (`resend`, the `repush` payload, the `onPushed` hook, the Topics, the
reason in the log), `lib/webpush.mjs` (`pushReason`), `lib/sent-store.mjs` (the read),
`lib/local-alerts.mjs` (`onPushed`, `pushState`), `server.mjs` (the wiring behind the
flag), `test/repush.test.mjs` (new, 44 tests), `test/repush-review.test.mjs` (new, 12
tests), one pin in `test/local-alerts.test.mjs`, the Topic in `test/chat-push.test.mjs` and
`test/limit-full.test.mjs`, and the README ("Re-sends of pushes nobody opened", "Push
Topics", the state files' read, and the `repush` row under Configuration). No page file,
no mod file, no channel change.

**What is re-sent (`kinds`, all three unless config narrows them).** One ledger entry each:
the approval card's push (one entry while any card is open), the "New message" push (one
while a message is unread), and a local alert's push (one per alert key; never an info
alert or a jarvis-back all-clear). Not limit warnings (the notifier already tries the
devices it missed again) and not "Jarvis is offline" (the watches' local alerts say that,
and those are covered).

**The six design points of the brief, as settled.**

- **Acknowledged** is what the server already records; the page sends nothing new.
  *Opened:* a device that takes pushes had the Chat tab's stream open at or after the
  item's last push (`lastStream` in chat-routes: the stream is open only while the Chat tab
  is in view, and that tab holds the card and the message). For a local alert, whose tap
  opens the Overview, a signed-in request from such a device after the push counts too (the
  device store's `lastSeenAt`). *Resolved:* no approval card is open on the page any more;
  the alert was acknowledged on the page, cleared by its caller, resolved, or forgotten;
  the kill file `local-alerts-off` is there. An acknowledged entry is dropped, and the next
  push of that kind starts a new one. **Only a device with a push subscription counts**
  (Ultron's M1): one that takes none was never told, so its look says nothing.
- **Interval and cap:** 10 minutes from the item's last push, 3 re-sends (the brief's
  numbers). A real push of the same item (a new message, a new card, the alert posted
  again) moves the next re-send 10 minutes past it and keeps the count.
- **Quiet hours:** the events module's own 22:00 to 07:00 (`isQuiet`), which the approval
  reminders and the idle wake-up already use. An entry due then waits for 07:00 and goes
  then if still unacknowledged. Not held: an approval card, and a local alert whose
  severity is `critical` or whose kind is `jarvis-down`. **A push has no P0**, so that pair
  is what stands in for it: say if another rule is wanted. A chat entry is never urgent,
  whatever a caller or the file says.
- **Across a restart:** the ledger is `server/data/repush.json` (0600, gitignored, written
  through `lib/sent-store.mjs`'s temp file and rename like the notifier's file), read once
  at start. Nothing restored is re-sent in the first 5 minutes (the devices' streams
  reconnect first, so "opened" can be read), then one at a time; counts go on from the
  file, so a restart gives no entry extra re-sends. The file holds kinds, alert keys (the
  hash of a title, as `notified.json` holds keys), counts and times: no text.
- **Rate limits:** one re-send a pass (each minute), never two within 2 minutes, at most 6
  an hour and 20 a day over everything, of which 2 an hour and 6 a day are the urgent
  ones' alone (so chat re-sends can't use up an approval card's); one alert key at most 6
  a day across its instances (a flapping alert). Only a re-send that reached a device
  counts. One that reached none is tried again 10 minutes on, 3 times, then the entry ends.
  The kill file `~/.local/state/jarvis-os/repush-off` stops every re-send at once.
- **Fixed labels only:** a re-send says one of three lines and nothing else: "An approval
  card is still waiting", "A message from Jarvis is still unread", "A local alert is still
  not acknowledged" (titled "Local alert", with none of the alert's own title or body,
  although the first push carried them: the text is never written to the ledger's file).

**The Pushover tier: there is none in this code**, so the cap is the end. Checked: no
Pushover sender, key or config anywhere in `server/`, `bin/`, `deploy/`, the README or
this file (the only mention was the board item's own text). After the third re-send the
log says `repush: … was re-sent 3 times and is still not opened; nothing further is sent
(this server has no Pushover tier to hand it to)`. What still runs after that: the
approval reminders (10 minutes, then each 30, six), and the strip, which keeps an alert.
Where a tier would attach: the two places in `pass()` that log `NO_TIER_WORDS`.

**Ultron's review (2026-12-15: GO to commit, switch-on held on M1, the chat kind on M2),
and what was done with each.**

- **M1, who counts as a look.** As first staged, any paired device's Chat stream or
  signed-in request ended an entry. A desktop browser that takes no pushes can sit on the
  Chat tab all day, and a hidden page that is still running asks for new messages every
  minute (`web/src/orbit/useUnseen.js`), which moves its `lastSeenAt`. So nearly
  every entry would have ended as "opened" with no re-send, silently. **Fixed:**
  `acknowledgedBy` counts only devices whose `push` is true (the device store's own flag,
  which `list()` already carries). **And made visible:** an entry that ends before any
  re-send still writes no line of its own, but they are counted by kind and reason, kept
  in the ledger's file, and logged once a day: `repush: in the last day 14 pushes needed
  no re-send: approval answered 9, chat opened 5`. **What is left:** a push-taking device
  whose hidden page the system has not frozen yet still asks, so an alert can read as
  "seen" for up to a minute after the phone was put away. The day's line is where that
  would show.
- **M2, the chat re-send's Topic.** It shared `jos-chat` with "Jarvis is offline", and a
  push replaces an undelivered one with the same Topic. **Fixed:** `jos-chat-re-send`.
- **L6 and the side finding S1, Topic lengths.** The limit warning's Topic was `jos-limit`,
  9 characters. I read the service log myself: every limit push in it was answered 400,
  and every `push: a limit warning went to …` line says it reached no device, so **the
  log shows no limit warning ever reaching a phone**
  (ntfy and the feed got them). The 8- and 12-character Topics
  went through. The suspected cause, not proven: Apple decodes the Topic as base64, where
  a length of 4n+1 is not a length. **Fixed:** every Topic is now a multiple of 4 long
  (`jos-at-limit`, `jos-chat-re-send`, `jos-re-alert`; my first `jos-alert-again` was 15),
  held by a test (base64url letters, 32 at most, a multiple of 4). **And** a refused push
  now logs the service's own reason, one checked word from a small JSON body: `push: a
  limit push to <device> failed (400 BadWebPushTopic)`, so if the length is not the cause
  the next line says what is.
- **L1, one timer.** The ledger's pass had a timer of its own, so a reminder due the same
  minute might or might not move the entry first. **Fixed:** the pass runs in the approval
  reminders' timer, after their step; a source test holds it to that one place.
- **L2, the read.** `sent-store.mjs`'s read followed links, had no size limit, and is
  awaited before the server listens, so a FIFO under `repush.json` (or `notified.json`,
  `needs-you.json`, `proactive.json`) would have hung the start for ever. **Fixed for all
  of them:** opened without following a link and without blocking, read only as a regular
  file within a cap (1 MB; 64 KB for the ledger). Anything else reads as empty. The
  caps are far above what any of these files holds. No-follow is for the file's own name:
  a link in a folder above it is followed as before.
- **L3, what the file may say.** Urgency is the kind's own (a chat entry never, an approval
  always, an alert as told), in `note` and in `load`; a sent time is kept only under a key
  an entry could have had.
- **L4, a kill file.** `repush-off` beside the sockets, read each pass through
  `killSwitch`: nothing is re-sent while it is there (one log line a spell); entries are
  still noted and acknowledged, so removing it sends only what is still unopened. A check
  that throws, or answers anything but false, reads as there.
- **L5, sw.js tags:** left for board 9e122b32, as asked. `web/public/sw.js` knows none of
  the three lines, so on a device that shows pushes through the service worker (iOS
  before 18.4) an approval's re-send takes the chat's tag, and a re-send that replaces a
  notification with its tag makes no second sound.
- **L7:** the wording of the two lines it named is gone (the paragraphs below).

**His second read (2026-12-15): GO, no mediums, 7 lows, both switch-on holds lifted.** Two
wording lows were folded before the C&P ask, with no change to what the code does: the
comments, this section and the README no longer describe the owner's own devices or how
long the limit warnings failed (his L4); and three statements were made exact (his L7):
the README no longer lists `approval-waits.json` as read (it is only written), the
read's no-follow is said to cover the file's own name only, and `pushReason`'s comment
says the whole answer is read first, with `REASON_BODY_MAX` only deciding whether a
reason is taken from it. His other five lows of that read were not given to me.

**Choices to defend.**

- **Approval cards get re-sends on top of the reminders, and through the night.** The
  brief asked for both. So an unopened card now rings at 0, 10 (the reminder, which moves
  the re-send), 20, 30, 40 (reminder), 50, then the reminders' own half hours: the reminder
  never starts a re-send entry, only moves one, so a card gets 3 re-sends in all, not 3
  after each reminder. At night the reminders still wait for 07:00 (unchanged, §54) while
  the 3 re-sends go. Whether a given past card would have rung again can't be said from
  here: it turns on which devices had the Chat open then, which no log holds.
- **A card the page can no longer answer is not re-sent** (its window ended, or the
  channel is gone): the line would send Jeff to a card with no buttons. The reminders say
  "Discord or the terminal" for that case and go on.
- **"Opened" is any device that takes pushes.** An iPad on the Chat tab ends the re-sends
  to the phone too. The server can't know who looked; the first push already goes only to
  devices that are not looking.
- **An alert's "seen" is coarse:** `lastSeenAt` moves at most once a minute, so a look
  within a minute of that device's last request can be missed. The cost is one extra
  re-send; the other way round (a tolerance) would call an alert seen that was not.
- **A restart forgets a local alert** (they are in memory, §20), so its re-sends end there;
  the caller posts it again if the condition holds, and that push starts a new entry.
- **`repush.enabled` with push off** (no VAPID key, no `push.subject`) makes nothing and
  logs one line saying so.
- **The first pushes' words and timing are unchanged.** With the flag off the re-send code
  that runs is two hooks that find `null`, and one `if (repush)` in the reminders' timer.

**Checked (2026-12-15).** Server 2,707 of 2,707 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,651 on bd127b8: 56 new tests); web 464 of 464 (untouched). Mutants in
a scratch copy, baseline rows passing: 131 of the first list's rows still apply and all
are caught (15 no longer match the code and are replaced in the second list; 1 is a
syntax error now and is replaced too), and 82 of the second list's 83 are caught. The one
not caught is dropping the regular-file check in the read: a FIFO or a folder reads as
nothing either way, and it differs only for a FIFO that a writer is feeding, which no
test here builds. The tests drive a fake clock a minute at a time: the 10/20/30 schedule
and the cap's line; quiet hours with the real `isQuiet` in local time; the gap, the hour
and day caps with their urgent share, the per-alert day cap; misses and no devices; a
restart through a real 0600 file; a forged or damaged file; a clock set back; a look from
a device with no push subscription (no look); the day's count and its line, across a
restart; the kill file, through the real `killSwitch` too; a read of a link, a folder, a
real FIFO (under a second for two reads) and a file one byte over its cap; and, end to
end through the real push service, chat store and chat routes with a fake push endpoint,
a card re-sent in the fixed words, ended by opening the Chat stream, moved by a reminder,
and a refused push logged with the reason. oxlint exit 0 on the touched files (its two
warnings are older lines); no character over U+007E in the new files or the code's diff.

**Go-live (after C&P).**

1. C&P. The flag is unset, so no re-send goes.
2. One Control Room restart, no agent runs going (it also brings §111 and §112 live). No
   web build. **This restart is what puts the limit warnings' new Topic live**, flag or
   not. Check, at the next limit warning (session 80% or 95%, weekly steps): the log
   should say `push: a limit warning went to N of M devices` with N above 0, and Jeff's
   phone should ring. If it still says 0, the line before it now carries Apple's reason
   (`failed (400 <Reason>)`): bring that word back.
3. Only if Jeff wants the re-sends on: before that restart, Jarvis adds to
   `server/config.json` (back it up first) `"repush": { "enabled": true }` for all three
   kinds, or `"repush": { "enabled": true, "kinds": ["approval", "alert"] }` to leave chat
   messages out at first (my pick: a day without chat, then add it). After the restart the
   log says `repush: on for approval, alert: a push no device has opened is sent again
   every 10 min, at most 3 times`, with no `config: repush…` line. A day on, read the
   `repush: in the last day …` line: if nearly every push "needed no re-send" as `opened`
   or `seen` while Jeff knows he missed some, M1's rule is still too loose; say so.

To stop the re-sends at once: `touch ~/.local/state/jarvis-os/repush-off`. To switch off
for good: remove the key (or `"enabled": false`) and restart; `data/repush.json` may stay,
nothing reads it then. To go back: revert and restart (the limit warnings' Topic goes back
to the refused one with it).

**Not checked, and can't be from here:** a real device (how iOS shows a re-send beside the
first notification, whether the same Topic replaces an undelivered first push at Apple);
the real push service (the tests' endpoint is a fake fetch), so **whether the new Topic
ends the 400s is not proven until a limit warning goes**; `server.mjs`'s wiring beyond
its source test (it can't run in a test); a real restart with a ledger on disk; which
notification path Jeff's devices take.

**Left for later.**

- sw.js tags for the three re-send lines: board 9e122b32 (L5 above).
- A Pushover tier, if Jeff wants one past the cap: an account, a key in the Keychain and a
  sender (an install question for Ultron first).
- "New message" and "Jarvis is offline" still share `jos-chat` (as since 11-11), so a new
  message can replace an undelivered offline push. Not asked for here; raised for Ultron.
- Older sections here and in the README that say limit warnings go "to the devices"
  describe the intent; until step 2's check passes, the log says none arrived.

## 114. Run B: due bundles offered to the lead and claimed against a ledger, built in soak (board 2f194102, P2; built 2026-12-16 on `pepper/runb-1216`, off main 0a50b82; merged as main 05f95b4, then d5ba569 and fd800b0 (M2), all live in soak 12-16 per Jarvis's briefs; Ultron's M-A and lows on M2 merged as main 6dccb2e, live since 15:15 ET 12-16 per Jarvis's brief; his six lows on that (board 8c1485b0) merged as main defeac6, live with §115 since the 17:15 ET 12-16 restart (per Jarvis's brief); his three lows on those are §116; the mode ships as `soak`: it records and starts nothing, and Jeff decides the switch-on later)

Run B of the self-healing work. A board item marked `bundle: true`, with an owner and a
due date, is offered to the lead when it comes due; the lead may start a run for it only
after claiming the offer back against a ledger here and getting a yes. Built to the spec
(`~/.local/state/jarvis/designs/2026-12-16-run-b-spec.md`) as changed by Ultron's 12-16
rulings (`~/.local/state/jarvis/reports/ultron-run-b-spec-2026-12-16.md`), which win
wherever the two differ. README "Bundles" has the contract; this section has what was
built, what was chosen, and what is left.

**It never starts anything.** In every mode the server only makes an event, keeps a
ledger and answers yes or no. In soak, as shipped, it makes no event either, and every
claim, hold and redo answers `stopped` before anything is read, counted or written.

**What was built**

| Piece | Where | What |
|---|---|---|
| The check | `server/lib/bundle-due.mjs` | Eligibility, the gates, the pass (offers, the backlog guard, the caps), the asks (claim, hold, redo), the breaker, the heads-ups' hits, the past-due skip, the view and the start line. |
| The ledger | `server/lib/bundle-ledger.mjs` | `data/bundles.json`, 0600, temp file and rename, 30 days, every line checked; a file it can't read is never written over. |
| Lists and words | `server/lib/bundle-text.mjs` | `BUNDLE_MODE = 'soak'`, the five owners, the actions, the hold reasons, the seven no-words, the trips, the event's words. |
| The id rule | `server/lib/opaque-id.mjs` | `OPAQUE_ID`, `opaqueId`, `saidId`, moved out of `proactive-text.mjs` (which still exports them) so the bundle words can share them without an import cycle. |
| The event | `server/lib/events.mjs` | `bundleDue`, handed out once by `takeBundleDue()`; source `bundle`, type `bundle-due`, 30-minute life, counted toward no cap; `bundle` and `bundle-*` refused as socket source names, in config and at the post. |
| The claim | `server/lib/chat-socket.mjs` | `POST /v1/bundle` behind `requireHolder`; whether the session's streams wrote that offer's line (`bundleSent`, since the 12-16 code read) handed to the check; answers in fixed shapes; a bundle offer never folded into a replay's summary. |
| The marker | `server/todos.mjs`, `server/routes.mjs` | `bundle` is `true` or left out; the marker going on, and a marked item's owner changing, only by a write that carried the write token (`markerRefusal`); the PUT carries who the write is by. |
| The pass | `server/lib/proactive.mjs`, `lib/proactive-text.mjs` | The bundle step rides each proactive pass; rules `bundle-soon` and `bundle`; the past-due hit asks `skipDue`; the view carries `bundle`. |
| The all-stop | `server/lib/kill-file.mjs`, `server/server.mjs` | `autonomy-off`, joined to heal-off, events-off, proactive-off and idle-off in `server.mjs` only (`withShared`). |
| The wiring | `server/server.mjs` | The check made with no mode passed; the maker taken right after the events load; each holder of the events module handed only the call it uses; the start line. |
| The page | `web/src/lib/orbit/headsup.js`, `web/src/orbit/HeadsUp.jsx`, `orbit.css` | Rows for the two rules; one line with the mode, a tripped breaker and the kill files that are there, shown for a stop even with no heads-up. |

**Ultron's rulings, as built**

- **Claim transport (ruling 1).** No HTTP route. The claim is `POST /v1/bundle` on the
  channel's socket, behind `requireHolder`, with a fixed action set and a fixed `why`
  list; a yes only for an offer whose line the session's streams wrote (since the 12-16
  code read; first it was any event at or below `sentSeq`). The dashboard port
  answers 404 to every bundle path. The tool that calls it belongs to the jarvis-channel
  plugin and is not built here; README "Bundles" ends with its contract.
- **The fifth kill file (ruling 2)** is `autonomy-off`, OR'd into the four switches in
  `server.mjs` only. One reader. Loop 3's `.read()` gets a real file of either before an
  error of the other, so the all-stop reads as the owner's file. It pages like
  `events-off` when it can't be read, since it stops events too.
- **`BUNDLE_MODE` (ruling 3)** is a code constant, `soak`, with no environment or config
  override. `server.mjs` passes the check no mode; only tests pass one. The start line
  and the page say the mode. The switch-on commit changes the constant and its pin in
  `test/bundle-source.test.mjs` and `test/bundle-events.test.mjs`, and the start line's
  expectation in `test/bundle-due.test.mjs`: three test lines, not one.
- **The marker (ruling 4)** is `bundle: true`, strict. Eligibility tests `=== true`. The
  page and the mod never send it.
- **M1.** The past-due heads-up is never skipped in soak. In `on` it is skipped only
  while an offer inside its 30 minutes, or a claim made that same local day, stands for
  that item and due date: tighter than Ultron's 24 hours, because a claim is never older
  than its day and an offer never older than 30 minutes, so the 24-hour test was dead code.
- **M2 (trips 3, 6, 7).** Only `unknown` asks count, and two in a local day trip.
  `expired` and `claimed` never count. A second redo ask just gets `claimed`; the third
  trips. The cap reached two days running is a heads-up. Four offers of one item and due
  date with no claim make it `stuck`, never offered again, one heads-up. A `model` or
  `staged-branch` hold is offered again the next day at 07:00, not hourly.
- **M3.** The offer id is minted and its line written before the event is stored; the
  event's meta carries the id, and the claim finds the line by it. Offers and asks run
  through one queue. At a start, the newest 100 stored messages are checked for a bundle
  event whose offer is on no line (a trip).
- **M4.** Outside `on` every ask is `stopped`, first. In `on`, the stops, the breaker,
  the token, the hour and usage are read again at each claim and each first redo, and the
  board is re-read.
- **M5.** `markerRefusal` in `todos.mjs`, applied by `save()` (the PUT's path). With no
  token set, or no check at all, nobody can mark a bundle, which agrees with gate 3.
- **M6.** A claimed line still due on a later local day gets one heads-up, and its
  past-due heads-up comes back. `closed` is defined (the item is no longer a due bundle
  with that owner and date; `done` or `changed`). A claimed item and due date is never
  offered again, closed or not.
- **L1** marker validated in `todos.mjs` (the `board.py` half is the jarvis repo's).
  **L2** the file is named for its scope. **L3** `takeBundleDue` once, the maker off the
  shared object, each holder handed one call, a source test. **L4** stored uncounted.
  **L5** `OPAQUE_ID`, both shapes. **L6** an unclaimed offer is `held`, why `unclaimed`,
  with a re-offer time. **L7** `bundle-tripped` by `lstat` on each pass and each ask,
  unreadable counts as tripped. **L8** pinned in `test/bundle-events.test.mjs`. **L9** is
  Jarvis's (the style keys on the tag's `source` and `event`); the server's half is that
  a bundle offer is never inside a summary.

**Choices to defend**

- **Trip 4 is gone** (no token on a socket ask), and **trip 5 reads the token's own
  tellings** (`token-changed`, `token-off`, `token-broken`, and the two found at a start)
  rather than polling the token: `server.mjs` hands each to `bundles.noteToken`.
- **Gate 3 holds in soak too**, so soak records nothing while the write token is off.
  That is today's state: the token is dormant and no item is marked. Soak's log then
  says `bundle (soak): N due, held (token-off)` once a spell, which is what `on` would do.
- **Soak writes one `would-offer` line per item and due date**, under the 3-a-day and
  6-a-day guards, and never re-offers, holds or marks an item stuck: those would need
  heads-ups that soak may not send.
- **A redo on an event that was never claimed is `expired`**, and a claim of a line that
  was claimed and later closed is `claimed`. Neither counts toward a trip.
- **A claim refused as `changed` ends that offer** (`held`, why `changed`); the next pass
  offers the item anew if it is still a due bundle, and that counts toward its four.
- **An offer whose event could not be made** is `held`, why `not-sent`, and the pass
  stops there; it counts toward the day's six.
- **`restore-todos.mjs` and the archive are not asked for the token** when they put a
  marked item back: they are file-level writers inside the trust gap already, and a
  restore that refused marked items would be a restore that fails.
- **The page shows the stop even when the proactive check itself is stopped** (status
  `killed`), with no rows: before this the section vanished, so the all-stop was invisible.
- **The tripped file's contents are for a person** (`{"why","at"}`); the server never
  reads them back, only whether the file is there, so after a restart the heads-up says
  "tripped" without the reason. Reading it back would mean trusting a same-user file.

**Known lows, not fixed here**

- In `on`, an item re-offered after its offer went unclaimed has its past-due heads-up
  skipped and then told again each time (up to four offers a due date), because a
  skipped hit is forgotten by the proactive check. Bounded by the heads-ups' 8 a day.
- M5 names the marker and the owner. A paired device can still change a marked item's
  `due`, lane or `ask`, which can make it eligible sooner or later. For Ultron: whether
  `due` on a marked item should need the token too (the page edits due dates).
- A claim of an offer whose line this session's streams never wrote counts as `unknown`.
  A channel that claimed between its hello and its first stream would count one, and so
  would a new channel process, or any claim after a server restart (the set lives in memory), claiming an offer sent before it; two in a day
  trip.
- The second `requireHolder` in `/v1/bundle` (after the body is read) has no test: it
  guards a race that needs a hello between two awaits.
- The bundle check's `state` on the page is from the last pass; while the proactive
  check is stopped it goes stale (the stops and the breaker are read live).

**What is left, and whose**

1. **The channel tool** (jarvis repo, Jarvis's release; Ultron re-vets): the tool that
   posts `/v1/bundle`, `bundle-due` in `EVENT_NAMES`, denied to subagents with a test,
   place 1 of the style. Contract: README "Bundles", last bullet.
2. **`board.py` and `board-write`** (jarvis repo, Vision): accept `bundle: true` strictly
   and `owner` in a changes file (Ultron's L1).
3. **The board token on** (aa514741, 1313b257, 8067672f), then Jeff makes the file.
4. **Sandbox trial rows** for `server/todos.json`, `server/data/bundles.json`,
   `bundle-tripped` and `autonomy-off` (write, rename-over, unlink all refused): 8067672f.
5. **Check the live board for stray `bundle` keys** before switch-on (none on 12-16:
   no item carried `bundle` or `owner`, per Ultron's read).
6. **Markers, owners and dates on the board** (Jarvis, with Jeff), soak days, then Jeff's
   switch-on commit, which Ultron reads.
7. **Go-live of this branch:** one Control Room restart (Jeff, at a gap) and one web
   build. Either order: an older page drops the two new rules' rows, and an older server
   sends no `bundle`.

**After the restart, check**

- The log has `bundle: soak: a pass logs and records what it would offer, makes no event,
  and every claim answers stopped`.
- No `bundle:` line says tripped, and `~/.local/state/jarvis-os/bundle-tripped` is absent.
- `GET /api/proactive` (a paired device) carries `bundle` with `mode: "soak"`.
- `server/data/bundles.json` does not exist until a marked item is due with the token on.

**Verified (2026-12-16)**

- `cd server && npm test`: 2788 pass, 0 fail (2707 before this branch; 81 new tests in
  seven `test/bundle-*.test.mjs` files, and changed pins in nine older files), in the
  local time zone, under `TZ=Asia/Tokyo` and under `umask 077`.
- `cd web && npm test`: 466 pass, 0 fail (464 before), in both time zones. The page
  built to a scratch folder; the live `web/dist` was not touched.
- Mutation check, in a scratch copy: 236 single changes to the new code and its wiring
  (eligibility, each gate, the caps, each ask, each trip, the ledger's line checks and
  file handling, the event's maker and names, the socket route's checks, the marker rule,
  the pass, `server.mjs`'s wiring, the page's line). 234 were caught. Two survive, each
  because a second check does the same job: taking `sentSeq` from the body (the body's
  field check refuses a `sentSeq` field first), and letting `/v1/bundle` past the first
  holder check (the second one, after the body is read, still answers 409).
- The guard: each `test/bundle-*.test.mjs` imports `test/helpers/no-live-port.mjs`, which
  refuses and counts any connect to port 8322 and fails the file if one was tried; its
  own test proves it catches `net.connect` and `fetch`.
- No hidden or direction characters in the touched files (a scan); `oxlint` adds no
  warning on them.
- **Not verified.** `server.mjs` can't run in a test: its wiring is held by source tests,
  a syntax check and an import check. The channel tool does not exist yet, so no real
  claim has crossed a real channel, and no real board carried a marker when this was
  built. How the Chat and Feed
  tabs draw a stored `bundle-due` event is unseen (soak stores none). The page's bundle
  line and rows were checked in headless Chrome only (220 checks on a scratch server
  with an invented `/api/proactive` answer: 360, 390, 440, 820 and 1440 px, light and
  dark; no sideways scroll, no policy violation, no page error); Safari on the iPad and
  iPhone is Jeff's.
  `board-write` sending `bundle` was not run (the fence refuses it to an agent).

**Ultron's 12-16 code read of the merged branch (board 1601ddcd; fixed 2026-12-16 on
`pepper/runb-m1-1216`, off main 05f95b4; merged as main d5ba569, live in soak 12-16)**

- **M1, fixed.** A hold's yes was `{ ok: true, item, owner, redo: false }`, the same
  shape as a claim's yes. It is now `{ ok: true, held: true }`, with no item or owner, in
  `bundle-due.mjs`; and the socket route answers a `hold` only in that shape, whatever
  the module hands back, and passes a claim's or redo's yes only when it names an item
  and an owner as strings. README "Bundles": a run starts only on the `ok: true` answer
  to a `claim` or a `redo`.
- **M2, built later the same day in Jeff's shape (a), below.** Not in that branch.
- **L1, fixed.** `sentSeq` also moves past lines a stream passes over unsent (a channel
  without the `events` capability, an event past its life, a stream's `after`). Each
  session now keeps `bundleSent`, the ids of the bundle offer lines its streams wrote
  (added only when the write went into the stream and did not cut it), and the module
  is handed `sent: true` only for one of those; it no longer reads seqs. A hello again
  from the holder, proven by its token, keeps the set; any other hello starts empty. The
  set grows by at most the day's six offers, so it has no cap. `sentSeq` still bounds
  acks, unchanged.
- **L2, fixed.** The held reasons now say `the kill file idle-off, or the all-stop
  autonomy-off, is there` and `the kill switch is on (the heal-off file, or autonomy-off,
  is there)`. The source test that allowed only `proactive.mjs` to name `autonomy-off`
  in words now allows `heal.mjs` too.
- **L3, fixed.** In `on`, the pass tidies the ledger (stale offers held, lines closed)
  only after every gate passes, so a stopped, tripped or held pass writes nothing.
- **L4, said, not gated (my pick).** `bundle-soon` and `tripped` heads-ups don't wait on
  the token: README "Bundles" says so. Gating `bundle-soon` would need an async token
  read inside `hits()`, which the proactive pass calls synchronously, for a heads-up
  that starts nothing and tells the owner something true.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2790 tests: 2718 pass,
  72 fail, all 72 in 14 files this branch does not touch (pairing files, passkey and
  machine asks, revokes, the Feed, speech, HEIC, recover, shortcuts, agent stop, two
  health and heal-route tests), refused by the sandbox (`EPERM: operation not permitted,
  mkdtemp '/tmp/…'`, `spawn EPERM`); the same tests fail the same way on a copy of main
  05f95b4. Outside the sandbox, Jarvis ran the full suite on 12-16 (`cd server && npm test`): 2790/2790. The touched areas (`bundle-*`,
  `chat-socket`, `heal*`, `proactive*`: 481 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`, but for the same two sandbox refusals. `cd web
  && npm test`: 466 pass. Mutation check in a scratch copy: 23 single changes (each
  fix undone or bent, the hold shape at both ends, `sent` strict and defaulted, the
  set's keep and drop rules, the tidy's place, both words, two source pins), all caught.
  Not covered: a line added to `bundleSent` and then lost when a later write cuts the
  stream (the cut needs a stalled reader; the line is replayed on the next stream).

**M2 of the code read, in Jeff's shape (a) (board 1601ddcd; built 2026-12-16 on
`pepper/runb-m2-1216`, off main d5ba569; merged as main fd800b0, live since about 14:05
ET on 12-16, per Jarvis's brief; Ultron's read of it is the next block)**

The finding: the marker rule took the token only for the marker going on and an owner
change, so a paired session (any paired device's browser) could rewrite a marked item's
text, due date or ask, move it out of Done, or bring a marked item back from the archive,
and a run is briefed from the item's text. Jeff picked (a) on 12-16 ("and a").

- **The rule now** (`markerRefusal` in `todos.mjs`; README "Bundles", "Who may mark a
  bundle"): without the token, a write may on an item that stays marked only move it to
  Done or set an ask (put on or changed, never cleared); taking the marker off is always
  allowed, with any other change in the same write, and so is removing the item. Every
  other change, alone or with others, refuses the whole write with a 400 whose words
  start `This item is marked for agents: unmark it first to edit it`. Keys are compared
  as the board reads them (left out, null and '' are all none; an object is compared all
  the way down, its keys' order not counted); `createdAt` and `restoredAt` are the
  server's and not compared; a `doneAt` is compared only for an item in Done before and
  after. The owner's own refusal is gone: an owner change is one of "every other change".
- **The archive restore** (`unarchive(ids, { by })`, the route hands its `by` on): an
  item that carries the marker comes back only with the token, and a request naming it
  with plain items is refused as a whole (400, `This item is marked for agents, so only a
  write with the board's write token can bring it back`). No word on who it is by is the
  strict side, as for `save()`. `restore-todos.mjs` is still not asked.
- **The page** (`web/src/orbit/Board.jsx`, `lib/orbit/board.js`: `isMarked`,
  `withoutMarker`, `MARKED_NOTE`): a marked card shows a `For agents` chip and, opened,
  `Marked for agents: unmark it to edit it or reopen it.` with an Unmark button. Without
  that button "unmark it first" would have no way to do it on the page (the page never
  had a marker control). The other controls stay; a refusal shows after `Not saved:`
  through the page's existing error line (`useBoard.js`, unchanged), and the board is
  re-read. **Needs a web rebuild** (`cd web && npm run build`) to reach the page; the
  server half needs a restart.
- **Picks of mine, open to Ultron:** removing a marked item without the token is allowed
  (the item is not marked after the write, as with unmark plus edit; a removal stops
  things); changing an existing ask's words is allowed (any ask keeps the item from being
  offered); a marked Done item may be given an ask. The refusal names the first marked
  item it meets, by id; the page says "This item".
- **Tests:** `server/test/bundle-board.test.mjs` (11 tests: 27 refused and 17 allowed
  shapes of `markerRefusal` for eight non-token words and the token; the page's
  whole-board PUT over HTTP by a paired device with the token on, by anyone with no token
  file and with no check, each refused kind checked to leave the board as it was; the
  archive restore alone and mixed, three ways, and by the token; the store's `unarchive`
  with no word), `board-token.test.mjs` (the route pins: both write routes keep `by`, the
  restore hands it on), `web/test/orbit-board.test.js` (the marker helpers). There is no
  per-item write route: the PUT and the restore are the only two board writes.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2793: 2721 pass, 72 fail,
  the same 72 in the same 14 untouched files as the code-read run (`EPERM: operation not
  permitted, mkdtemp '/tmp/…'`, `spawn EPERM`). The board, bundle, todos and routes files
  (328 tests) pass in local time, under `TZ=Asia/Tokyo` and under `umask 077`. `cd web &&
  npm test`: 467 pass. Mutation check in a scratch copy: 26 single changes (each rule
  dropped or loosened, the three server-kept keys, none and deep equality, the restore's
  check, its default, the route's hand-off, the page's two helpers), all caught. The
  page built to a scratch `--outDir`; the page's own requests (its If-Match and Origin)
  against a scratch server on 8397 with that build: priority, Edit text, Clear due,
  Start it and Reopen refused with the words, a plain item beside it taken, Unmark taken
  and the edit after it taken, Bring back refused with the words.
- **Not verified:** the card itself in a browser. Headless Chrome would not start in the
  sandbox (`Failed to create a ProcessSingleton for your profile directory`, after
  `sandbox_extension_issue_file_to_process failed … (Operation not permitted)`), so the
  chip, the note, the Unmark button's layout at phone width and both themes are unseen;
  the scratch kit (`serve.mjs`, `check.mjs`: 5 passes at 390-1440 px, light and dark) is
  ready to run outside it. Safari on the iPad and iPhone is Jeff's.

**Ultron's 12-16 read of the marker rule: M-A and the cheap lows (boards b6bf25ff and
767cc0b3; built 2026-12-16 on `pepper/dup-id-1216`, off main fd800b0; merged as main
6dccb2e, live since 15:15 ET 12-16 per Jarvis's brief)**

The finding (M-A): nothing refused two items with one id. The marker check skips
unmarked items, so a write without the token of `[X' (id X, unmarked, other words), X
(unchanged, marked)]` was taken; the bundle check reads only marked items, so it would
offer X, and the lead's lookup (`jarvis/board.py` `find`) takes the first match, so the
run would be briefed from X' words. A dated check, read-only, on 2026-12-16 before the
change (counts as of then, not now): the live board held 862 items, its archive 617 and
the kept copies 21, none with an id twice, as text or otherwise, and no item carried the
marker, so nothing live was refused by it then. Re-check before relying on it.

- **M-A, fixed.** `validate()` in `todos.mjs` refuses any write whose list holds an id
  twice, from every writer (the token's PUT, `restore-todos.mjs`, the archive move and
  bring-back), with a 400: `item "<id>": this id is on more than one item (places <n>
  and <m> in the list); every item needs an id of its own`. Ids are compared as text, so
  `7` and `"7"` are one id (my pick: `board.py`'s prefix match reads ids as text; every
  live id is text). `markerRefusal` treats an id the previous board held twice strictly:
  that id may be unmarked or removed, never kept marked, without the token (words end
  `(item "<id>", which the board held more than once)`). The archive's bring-back,
  single or `--unarchive-all`, is refused by the same check when it would put a second
  copy on the board (only possible as `7` beside `"7"`: an id on the board as the same
  value is the existing 409), and nothing moves in either file.
- **L1, done.** A marked item a write without the token moves into Done gets the
  server's `doneAt`; a sent one is dropped (`markedIntoDone`). The token's is kept.
- **L2, done (run on the unified list).** The marker check reads `unifyTags(todos)`, the
  list as written. A spaced or recased tag the write turns back is no longer refused.
  (A write whose other items would recase a marked item's tag was refused here; since
  L-e below, the marked casing wins and such a write is saved.)
- **L3, done.** Keys are read only when the item holds them itself (`Object.hasOwn`), in
  `sameValue` and `markedChange`: a sent `"__proto__": {}` used to compare equal to the
  missing key's prototype. README says "none-valued".
- **L4, done.** One log line per write without the token that unmarks, removes or is
  refused on a marked item, and per refused bring-back: ids, the `by` word (`device`,
  `open`, `none`; anything else `unknown`), and the outcome, never the words
  (`markerNote`).
- **L5, done.** The chip is `o-card-marked`, a dashed pill (`--heading` border and
  words, tokens only, so dark mode follows); a tag stays `o-card-tag`.
- **L6, half.** The archive's chip is done (an archived marked card shows `For agents`,
  so a refused Bring back is foreseen). The Unmark confirm is left: it is a design
  choice (a confirm sheet on the iPad) for Jeff, not a one-liner.
- **L7, done.** The live fact "No real board carries a marker yet" is gone from this
  section.
- **L8, done.** `server/test/bundle-board-dup.test.mjs` (12 tests and the port guard),
  added to `bundle-source`'s pinned list; `web/test/orbit-board.test.js` (the chip's
  class on both cards).
- **L4's ids in the log** are quoted, cut to 64 characters, and anything outside
  printable ASCII is written `\uXXXX`, so an id can't break or disguise the line.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2807: 2735 pass, 72 fail,
  all in the same 14 untouched files as before (`EPERM … mkdtemp '/tmp/…'`, `spawn
  EPERM`); `oxlint` is clean on the touched code files. The board,
  bundle, todos and routes files (18 files, 342 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`. `cd web && npm test`: 468 pass. The page built
  to a scratch `--outDir` (the chip's rule is in the built CSS). Mutation check in a
  scratch copy: 29 single changes, 28 caught; the one left (L1 without its "entering
  Done" test) is equivalent, since `stampDone` drops a `doneAt` outside Done anyway.
- **Verified outside the sandbox (Jarvis, 12-16):** `cd server && npm test` 2807/2807,
  `cd web && npm test` 468/468.
- **Not verified:** the chip in a browser (same sandbox limit as M2).

**Ultron's 12-16 lows on M-A (board 8c1485b0; built 2026-12-16 on
`pepper/dupid-lows-1216`, off main 6dccb2e; merged as main defeac6, live since the 17:15
ET 12-16 restart with §115, per Jarvis's brief; no web rebuild was needed)**

- **L-a, fixed.** The archive move ran `validate()` only on what stayed, after picking by
  id, so on a hand-edited board with an id twice (one copy due, one not) it archived the
  due copy and silently dropped the other from the board. It now validates the whole
  board before picking anything, so such a board stops the move with the 400's words
  (`… this id is on more than one item …`), logged once per failing spell by the sweeper,
  and both files stay as they were. It now refuses even when nothing is due.
- **L-b, fixed.** `pickItems` (`server/lib/bundle-due.mjs`) skips every bundle whose id
  the board holds more than once (`twiceIds`: text, every item counted, marked or not),
  so it is not offered, the claim's re-check answers `changed`, the tidy closes a
  claimed or held line for it, and no heads-up names it. A pass logs `bundle: item <id>
  is on the board more than once, so not offered: …` once per change of that set,
  whatever the gates say. The old "first copy wins" is gone.
- **L-c, fixed throughout `todos.mjs`.** One helper, `idText` (exported; text for a
  string or finite number, else null), is how every id is matched: `boardById`,
  `markerCheck`, `markerLeaves`, `markedIntoDone`, `stampDone`, `stampCreated`,
  `carryRestored`, `checkClock`, the archive's id summary, the save's archive check, the
  move, `unarchive`, `unarchiveAll` and the pinned restore's `lacking` count. So a bring-
  back of an archived `7` beside the board's `"7"` is now the 409 `item 7 is on the board
  already` (was the 400 duplicate), asking for `"7"` finds an archived `7`, and a save
  adding `"7"` while the archive holds `7` is the archive 409 (`ARCHIVED`). My pick for
  `unarchiveAll`: an archived item whose id the board holds written the other way is
  neither brought back nor dropped; it stays in the archive, counted as `clashing`, and
  `restore-todos.mjs --unarchive-all` says so. Only a leftover with the very same id
  leaves the archive, as before. Two archive copies with `7` and `"7"` both still come
  back and so refuse the whole write (one id, one item) rather than one being dropped.
- **L-d, fixed.** `logId` is `String(JSON.stringify(id))`, so an item with no id logs
  `undefined`; `markerLeaves` now walks the previous board itself, so a hand-edited
  marked item with no id that a write removes is logged as `removed undefined` (it was
  the throw's trigger). The log line after the rename sits in a `try`: a failing log can
  no longer answer 500 for a write that landed.
- **L-e, done in `unifyTags` (the preferred way).** A tag group that holds a marked item
  (`bundle: true`) takes the marked items' casing (their majority, ties to the first),
  so other items join it and a write adding `INFRA` items beside a marked `Infra` one is
  saved instead of refused with "unmark it first". The marked item's own tag sent in
  another casing is still refused as a change. A token write that marks an item in a new
  casing recases its group to it (the token may change anything).
- **L-f, done.** The M-A block's counts above are a dated check; the outside-sandbox
  totals are in; README "One id, one item" has the recovery line for a board that
  already holds an id twice (hand edit, or a kept copy with `restore-todos.mjs`; the
  page has no delete and the mod's delete removes both copies).
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2812 (5 new tests): 2740
  pass, 72 fail, the same 72 in the same 14 untouched files that fail on a `git archive`
  copy of main 6dccb2e there (`EPERM`, and heal-routes' group-writable temp folder). The
  board, bundle, todos and routes files (18 files, 347 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`. `restore-todos.mjs
  --unarchive-all` run on an invented board in a scratch copy printed the clash words
  and left the clashing item in the archive. Mutation check in a scratch copy: 29 rows
  (2 baselines), 26 of 27 mutants caught; the one left (the move's stay filter by raw
  id) is equivalent once the whole board has passed `validate()`.
- **Dated check, 2026-12-16 (read-only, on scratch copies of the live board and
  archive):** 864 board items and 619 archived, every id text, none twice, none shared
  between the files under either spelling, no item marked; this branch's archive move
  over the copies validated the whole board and took nothing. So nothing live changes
  at the restart; re-check before relying on it later.
- **Verified outside the sandbox (Jarvis, 12-16):** `cd server && npm test` on
  `pepper/dupid-lows-1216`, 2812/2812.
- **Two holes Ultron found in this block** (the move dropping an archived copy written
  the other way, and a bring-back by id collapsing `7` and `"7"`) are fixed in §116.

## 115. The board's size: a size guard on the archive move, and a size alert in steps that reaches the lead (board 4a5bcb4d, P1; built 2026-12-16 on `pepper/board-size-1216`, off main defeac6; merged as main e27a41b, live since the 17:15 ET 12-16 restart, whose first move took 295 Done items and left the archive at 918, per Jarvis's brief)

**Why.** Ultron saw it in his 12-16 read: the board's save body was 89% of the 1 MiB
cap, the 14-day move had taken 4 items that day, and a bring-back (which needs 128 KB
free) was refused. Past the cap every board write fails, the lead's included.

**Measured 2026-12-16 16:08 ET, read only** (`server/todos.json`, the archive, the 20
history copies, `notified.json`, the service log; counts and sizes only):
- 873 items, 936,604 bytes as compact JSON (89.3%): Done 563 items, 596 KB (64%), 1.06 KB
  each on average; idea 253, 214 KB; doing 57, 126 KB (2.2 KB each). Item text is 724 KB
  of it (77%). 18 items are over 4 KB (91 KB together; the largest 7.5 KB, a Done bundle);
  the 20 largest are 103 KB.
- Growth: the board file went from 817 KB after the 12-06 move to 964 KB on 12-16 with
  the 14-day move running, about 15 KB a day net. Done added 46, 57 and 94 KB on
  12-14, 12-15 and 12-16 (54 items that last day). The open lanes grew from 261 KB (12-03
  pinned copy) to 340 KB, about 6 KB a day. The 20 history copies span only today
  (933 to 937 KB), so the log's `board: archived` lines were the long series.
- Why the 14-day move took 4: 334 items were closed in one sweep at about 02:00Z on 12-03
  (232 KB on the board today). They turn 14 days at about 02:00Z 12-17 (21:00 ET 12-16),
  so the hourly move takes them tonight with no change, and the board drops to about
  67%. After that, 14 days of Done at this month's pace (27 to 66 KB a day) plus the open
  lanes is 75% to over 100%: 14 days alone isn't safe.
- On 2026-12-03 the board was 1,047,988 of 1,048,576 bytes (the pinned pre-archive copy),
  588 bytes from refusing every write, when the archive's first move ran.

**The 75% alert, as it was.** It fired once: `notified.json` holds `board:size` told
2026-11-28 01:12Z, which the notifier records only for a send that landed (ntfy, title
`Board nearly full`, or `#pepper`, `The board is at N% of its save limit`; the log
doesn't say which). Then nothing: one key, kept while the condition lasts, so it stayed
quiet through 99.9% (12-03) and 97.8% (12-06). It never reached the lead (events left
board alerts out) nor the paired devices.

**My pick, and why.**
1. **Config `board.archiveDays: 7`** (Jeff's call; a config line by Jarvis and a
   restart). On today's board it moves 425 items, to 56%; afterwards the board is the
   open lanes plus a week of Done, about 55% to 65% at this month's pace. 14 days keeps
   a two-week look-back nobody reads on the board (the Done lane shows its newest 8),
   and costs 25 points of the cap.
2. **The size guard, in code** (whatever the days): each move, if what would stay is
   over 80% of the cap, it also moves Done items finished at least a day ago, oldest
   first, until the board is at 70%. So the Done lane can never fill the board again,
   with no one watching. On today's board with 14 days kept it would move 294 more (to
   70%); with 7 days it does nothing.
3. **The size alert in steps that reaches the lead**: 85% and 95% (75% too while the
   archive is off), once a board day per step (07:00 to 07:00 local), to ntfy, `#pepper`
   and the lead as a `board-size` event. Over 85% with the guard on means the open lanes
   are the bulk, which only the lead (the board's writer) can trim.
4. **Not raised: the 1 MiB cap.** What it protects is every reader's copy: each page
   load and re-read on the iPad and iPhone, the mod, `board-write`'s GET and PUT, the 20
   history copies, all carry the whole board. Parse time is no reason (a few ms even at
   4 MiB). Raising it moves the wall and pushes every warning later; with the guard
   there's nothing it buys. It stays one constant (`BOARD_MAX_BODY`) if wanted later.
5. **Not changed: the 128 KB bring-back headroom.** With the guard holding 80%, a
   bring-back has 7.5 points to spare; today's refusals were the board's size, not the
   headroom's.

**What Jeff would see** (for his OK before go-live):
- With 7 days: the Done lane's count drops from about 560 to about 140 at the first move
  after the restart, and items finished more than 7 days ago are under **Show archived**
  instead of in Done. The 8 Done items shown don't change. `board-write` can't edit an
  archived item until it is brought back.
- The guard (goes live with the code, whatever the days): while the board is over 80%,
  Done items finished more than a day ago may leave before their day. With 7 days I
  don't expect it to act for about two months (the open lanes would have to grow about
  440 KB first).
- Alerts: with the archive on, none under 85% (was 75%); over a step, one each morning
  while it lasts, and Jarvis hears it too. If the board is still over 85% at the restart
  (it won't be after tonight's move), one alert goes out within a minute of the start,
  before the guard's first move two minutes in.

**What is built.**
- `server/todos.mjs`: `pickUnderPressure` (`PRESSURE_HIGH_SHARE` 0.8,
  `PRESSURE_LOW_SHARE` 0.7, `PRESSURE_MIN_AGE_MS` one day), called by the move after the
  day rule with the store's `maxBytes`; the move's answer carries `early` and the shares.
- `server/lib/board-archive.mjs`: the log line says the early items apart; the panel's
  last run carries `early`.
- `server/archive-preview.mjs`: the guard's line, only when it would act.
- `server/lib/alerts.mjs`: `BOARD_STEPS` (85, 95), `BOARD_STEPS_ARCHIVE_OFF` (75, 85, 95),
  `boardDay`, `boardSizeKey`; one alert for the highest step with `covers`, `pct`, `kb`,
  `capKb`, `guard`; the percent rounded down.
- `server/lib/push-alerts.mjs`: a board entry's keys include its `covers`, and `prune`
  keeps a live board alert's covered keys.
- `server/lib/events.mjs`: board size candidates (typed numbers only, source `board`,
  type `board-size`, the 95% step `immediate`), `boardSizeText`, covered keys recorded.
- README ("The board's size", the archive's size guard and preview, Events), this §, §52's
  header.

**Go-live:** C&P; a service restart (Vision's scope: Needs Jeff). Then the config line if
Jeff picks 7 (Jarvis, with a backup, and the restart after it; the two can be one
restart). Check: the log's `board: the done-lane archive is on` line, then within two
minutes a `board: archived N done items ...` line (with 7 days, N about 425); the panel's
size under 80%; no `board-size` event unless the board is over 85%.
**Owed elsewhere:** the channel's `EVENT_NAMES` should gain `board-size` (jarvis repo,
`jarvis-local/plugins/jarvis-channel/server.mjs`; its e2e drift test
`tests/jarvis-channel/e2e/event-names.test.mjs` will list it as missing when run against
this server; until then the line arrives as `event="unknown"`, words intact), and a line
in Jarvis's style for what a `board-size` event asks of him (Jarvis and Jeff).

**Verified (in the OS sandbox):** `cd server && npm test` ran 2831: 2759 pass, 72 fail,
all in 14 files this change doesn't touch (pair-files, feed, revoke-unwritten,
passkey-asks, devices-forget and others: `EPERM`, as in §114). The touched and nearby
files (board-size 20 tests new, board-archive, board-archive-safety, alerts,
push-alerts, events, the four notifier files, board-events, bundle-events,
proactive-events: 261 tests) pass in local time; the first five also under
`TZ=Asia/Tokyo`, and board-size under `TZ=UTC`. 31 mutants in a scratch copy (one per
behaviour: the guard's marks, order, minimum age, lane, taken set and low-mark stop; the
move's call and limit; the steps, day key, day start, covers, rounding and highest step;
push covers and prune both ways; the event's immediacy, covers, type, covers filter,
guard and candidates; the sweeper status and log count; the move's shares; the
preview's guard, line and stay count): all caught.
oxlint clean on the changed files but for one warning that was already there.
`archive-preview.mjs` run read-only on the live board for 14, 7 and 3 days (numbers above).
**Not verified:** the full suites outside the sandbox (Jarvis runs them); a real
`board-size` event through the channel to the lead's session.
**Left open:** the open lanes (310 items, 340 KB, +6 KB a day) are what the guard can't
move; Jeff's target of under about 150 open is what keeps the board under the steps in
the long run.

## 116. Ultron's three lows on §114's L-a..L-f block: an archived copy written the other way is never dropped, by the move or a bring-back (board 3f219dfa, P3; built 2026-12-16 on `pepper/dupid-lows2-1216`, off main e27a41b; merged as main 3354a2c, live per Jarvis's 12-16 brief; no web build: nothing under `web/` changed)

**Why.** Ultron's 12-16 read of the L-a..L-f change (main defeac6) found two ways the
promise "an archived item whose id the board holds written the other way stays in the
archive for a hand fix" did not hold, and a wording slip. Both holes need a hand edit (or
a board from before ids were matched as text) to arise; the live files held none (below).

- **1, fixed: the move kept it.** The move took every archived copy whose id matched a
  moving item as text out of the archive before appending the moved items, so with the
  board's `"7"` moving and an archived `7`, the `7` was dropped. Now the move replaces
  only a copy with the same id written the same way (a crash's leftover of that very
  item); a copy written the other way is kept beside the moved one, counted in the
  answer as `clashing` (the key is there only when it is 1 or more), and the log line
  adds `; N archived item(s) hold(s) the id of a moved item written the other way (7 and
  "7"), so both are in the archive: change one id by hand`. My pick of the two ways
  Ultron offered: keep, not refuse. A refused move would also stop the size guard (§115)
  until someone edits a file by hand; a kept pair is refused loudly at every way back
  (the 409 below, and `--unarchive-all`'s one-id-one-item refusal), so nothing is lost
  or quietly merged.
- **2, fixed both ways Ultron offered.** A bring-back by id (`POST
  /api/todos/archive/restore`, the page's Bring back) of an id the archive holds more
  than once (`7` and `"7"`, or the same id twice) is now a 409 with a new code,
  `ARCHIVED_TWICE`: `item 7 is in the archive more than once (7 and "7"), so nothing was
  brought back: change one id in the archive by hand, then ask again` (several such ids
  are named once each, as first asked: `items 7, 8 are each …`). Nothing is written. And
  the store's write (`writeUnlocked`) now takes out of the archive only the copies that
  came back (`archivedCopies`: the same id written the same way, or, when there is none,
  the one written the other way, so asking for `"7"` still brings back a lone archived
  `7`), and reads the returning item's createdAt and doneAt from that copy. So a kept
  board copy restored with `restore-todos.mjs` that holds `"7"` while the archive holds
  `7` and `"7"` brings back `"7"` and leaves `7` in the archive.
- **3, done.** README "One id, one item" and §114's L-c line say "the archive 409
  (`ARCHIVED`)" for a save adding `"7"` while the archive holds `7`, not "the stale-copy
  409" (that name belongs to the If-Match 409). §114 records Jarvis's outside-sandbox
  run of `pepper/dupid-lows-1216`: 2812/2812. README has a new paragraph, "An id the
  archive holds twice", with the words and the hand fix.

**Changed:** `server/todos.mjs` (`archivedCopies`; the move's kept list, `clashing`,
`archived` count; `writeUnlocked`'s prior copy and archive removal; `unarchive`'s
`ARCHIVED_TWICE` check; the code's status), `server/lib/board-archive.mjs`
(`archiveLogLine`'s clash words), `server/test/bundle-board-dup.test.mjs` (two tests),
README, this §.

**Verified (in the OS sandbox):** `cd server && npm test` ran 2834 (2 new tests): 2762
pass, 72 fail, all in the same 14 untouched files as §114 and §115 (`EPERM`). The board,
bundle, todos and routes files (19 files, 369 tests) pass in local time, under
`TZ=Asia/Tokyo` and under `umask 077`. Mutation check in a scratch copy: 16 single
changes (the old text filter in the move and in the bring-back, no leftover replacement,
the `clashing` key's presence, count and absence, the `archived` count, the log words
both ways, both halves of `archivedCopies`, the createdAt source, the 409 check, its
dedupe, its text match and its status): all caught. oxlint was not run (no binary in
this worktree).
**Dated check, 2026-12-16 after 17:15 ET (read-only, counts only, on scratch copies of
the live board and archive):** 575 board items and 918 archived, every id text, none
twice in either file, none shared between them under either spelling. An archive move
over the copies with main e27a41b's code and with this branch's gave the same files
(archivedAt aside): with 7 days, 130 moved, archive 1048; with every Done item due, 265
moved, archive 1183; both times 1493 items before and after, no id lost, none doubled,
`clashing` 0. So fix 1 can't strand or drop any of the 918; re-check before relying on
it later.
**Not verified:** the full suites outside the sandbox (Jarvis runs them); the page's
Bring back showing the new 409's words (it shows any refusal's `error` as `Not brought
back: …`, unchanged code).
**Left open, then done:** the page's archive list keyed cards by `archive-${t.id}`, so an
archive holding `7` and `"7"` gave React two equal keys and one open state for both; fixed
in §117.

## 117. The archive list keys and opens each archived copy on its own (board 2362078d, P3; built 2026-12-16 on `pepper/archive-key-1216`, off main 3354a2c (§116, live per Jarvis's brief); merged as main a547e8a (seen 2026-12-16); a web rebuild, no restart; whether that build ran is not known to me; Show more's id match is §119)

**Why.** My 12-16 find in §116: the Done lane's archive view keyed each card by
`archive-${t.id}`, opened cards by `String(t.id)`, and named each card's body
`domId('archive-body', id)`. An archive that holds `7` and `"7"` (a pair §116 keeps for a
hand fix) or one id twice (a hand edit) gave two cards one React key, one open state
(tapping one opened both) and one body id. A hand-edit case only: the live archive held no
such pair on 12-16 (§116's dated check).

- **Fixed.** `archiveKeys(items)` in `web/src/lib/orbit/board.js` gives each shown copy
  a key `<count>:<type>:<id>` (`1:number:7`, `1:string:7`, `2:string:7` for a second
  `"7"`): the count among copies of the same id written the same way, then the id's
  type, then the id. The count and type hold no colon, so no two copies share a key, and
  a key does not move when an item before it leaves (a Bring back), as a list index
  would. `ArchivePanel` (`web/src/orbit/Board.jsx`) uses it for the React key and the
  open state, and names each body `archive-body-<position>` (an id cleaned for the DOM
  can clash: `a b` and `a_b`). What the page shows is unchanged: the same cards, words,
  order and Bring back (which still sends the bare id; the server's `ARCHIVED_TWICE` 409
  answers a doubled one).
- **Left as is here, then done in §119: `joinArchivePage` matched ids as text** when it
  added a further page (Show more), so a `7` on one page hid a `"7"` on a later one. Its
  "ids compared as text" test was pinned in §114's L-a..L-f round; flipping it was a
  behaviour change for Ultron's read, so it went to the board (0e290542) and §119.
- **Ultron's L6 leftover (Unmark confirm): not built,** Jeff's call on 429b807f. No hook
  is needed: the Unmark button in `ItemCard` (`Board.jsx`) calls `update(item.id, …)`
  straight from its `onClick`, so a confirm wraps that one handler.

**Changed:** `web/src/lib/orbit/board.js` (`archiveKeys`), `web/src/orbit/Board.jsx`
(`ArchivePanel`'s keys, open state and body ids; `ArchivedCard` takes `bodyId`),
`web/test/orbit-board-archive.test.js` (two tests: the keys, and a source pin on the
panel's wiring; the join test's message no longer says "as the page does"), this §.

**Verified (in the OS sandbox):** `cd web && npm test` 470/470, also under
`TZ=Asia/Tokyo`; oxlint clean on `src` and `test`; `npx vite build` to a scratch
`--outDir` built (the live `web/dist/index.html` mtime did not move). Mutation check in a
scratch copy: 10 single changes (no type, no count, the count as a suffix, a count that
never grows, a list-index key, the old React key, open and toggle by text id, the body
id from the id, keys from the unsorted items) all caught; two no-op BASELINE rows
survived.
**Not verified:** the headless Chrome check of the built page (tap each of `7`, `"7"`, a
second `"7"`, `a b`, `a_b` and see one card open at a time, with unique body ids): the OS
sandbox stops Chrome from starting ("Failed to create a ProcessSingleton"). The stub
server and check script are in my scratchpad folder `pepper-1216-archkey/` (`stub.mjs
<dist> <port>`, invented items only; `check.mjs <port>`) for a run outside the sandbox.
Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge (the
running service serves `web/dist` from disk); no server change, no restart.

## 118. The tests go through no xcrun shim either (board 26f83e22, P2, Vision 2026-12-16; built 2026-12-16 on `pepper/xcrun-tests-1216`, off main a547e8a; merged as main 80b42bc (seen 2026-12-16); tests and docs only: no restart, no web build)

Vision found on 2026-12-16 that `heal-restart.test.mjs` and `heal-restart-paths.test.mjs`
ran `/usr/bin/git` (xcrun's shim) dozens of times a run with `xcrun_nocache=1`, so each
full suite run outside the sandbox (Jarvis's, before every C&P) added to the real
per-user `xcrun_db` (37.7 MB that day).

**Measured here (2026-12-16), and wider than the tests:** with `xcrun_nocache=1` a shim
skips its cache read but still writes, about 251 bytes on every run; without it the entry
is written once per tool and environment (491 bytes, then no growth). The Command Line
Tools' binaries run directly write nothing. So the variable (§73) guards against a forged
entry but makes every shim run grow the file; it only stopped mattering for the server
because §99 took the server off the shims. Anything else that runs a shim with the
variable set still adds to the file on every run (see "Not this repo's" below).

**Choice: the Command Line Tools' binaries by full path, not a scratch `xcrun_db`.** No
xcrun runs at all, so nothing is written anywhere; it matches what §99 did for the server
and what Jarvis's git-read and commit-check do; and it needs no undocumented variable to
reach children given an explicit `env` (the two heal-restart tests and
add-needs-you-matching pass their own, so a scratch `xcrun_db` set on the suite would not
have reached them). The scratch file is kept only as a check (below).

**Changed (tests and docs only):**
- `server/test/helpers/clt.mjs` (new): `GIT` and `PYTHON` (the `<CLT>` binaries, from
  `CLT_BIN` and program-check's `PYTHON`), `XCRUN_SHIMS` (the 78 shim names on the mini,
  12-16), `shimsBySize()` (every `/usr/bin` file the size of `/usr/bin/git`) and
  `xcrunShims()` (the two joined, so a shim a later macOS adds is covered unedited).
- `heal-restart.test.mjs`, `heal-restart-paths.test.mjs`: their scratch repos run `GIT`;
  `xcrun_nocache` is gone from their env and `xcrun_db` points at a scratch file, which
  each test asserts never appears (skip when the CLT git is missing).
- `gitignore.test.mjs` runs `GIT`; `add-needs-you-matching.test.mjs` runs the deploy
  script with `PYTHON` (the binary `/usr/bin/python3` hands over to).
- Fixture `#!` lines in `health-collector`, `to-push-collector` and `heal-routes` tests
  name the CLT python3 (never run by that line: the collectors start `PYTHON <script>`).
- `program-check.test.mjs`: "PYTHON is not under /usr/bin" in place of a literal shim path.
- `no-shim-in-tests.test.mjs` (new, 4 tests): reads `server/test` (helpers included),
  `web/test` and `mod/tests` and fails on a shim's path as a whole string, a shim named
  first in `execFile`/`spawn`/`exec` (and their Sync forms), or a shim in a `#!` line; it
  skips its own file, whose examples name shims.
- `child-process.test.mjs`: one new test, no file that starts programs names a `/usr/bin`
  shim at a call site (the existing call-site scan, constants included). It passes today.
- README "No xcrun shim" (the measured write, the tests' paragraph) and "Every program the
  server starts gets `xcrun_nocache=1`" (one sentence); §99's "Still through a shim" line.

**Verified (in the OS sandbox):** the ten touched server files, 149 tests: all pass but
the real-`ps` test in health-collector (EPERM in the sandbox, as on main), with `TMPDIR`
under `~/.local/state/jarvis` (heal-routes' script check refuses `/private/tmp`, which is
world-writable); the same under `TZ=Asia/Tokyo`. `cd web && npm test` 470/470. Twelve
mutants in a scratch copy, all caught: each heal-restart test back on `/usr/bin/git` (the
scratch-cache check fails), gitignore back on the shim, python3 by name in a call, a shim
`#!`, `web/test` not read, no recursion into helpers, the call pattern dropped, the
`env` form of `#!` dropped, the size scan finding nothing, production `PYTHON` back on
the shim, a new production call site on `/usr/bin/git`. A per-file probe of both suites
with `xcrun_db` aimed at a scratch file found one file writing before the fix
(`gitignore.test.mjs`, 4.5 KB in one run) and none after, over all 166 server files and
the web files. (That probe sees only children that inherit the suite's environment; the
heal-restart and add-needs-you-matching runs pass their own, which is why the scan and
the two scratch-cache checks exist.) The same per-file runs failed 72 tests in the
sandbox before and after, in the same 14 files: no new failure.
**Not verified:** the full server suite outside the sandbox (Jarvis); the real
`xcrun_db`'s growth after the merge (Vision's measure).

**Production, reported and not changed (the brief's limit):**
- The server names no shim at a call site (the new child-process test). But it sets
  `xcrun_nocache=1` on every child and the plist sets it on itself, so any shim a child
  starts in turn appends on every run: for example a hook a `claude -p /usage` poll runs
  (every 5 min) that names `/usr/bin/python3`. Not checked: the hooks in
  `~/.claude/settings.json` (I can't read that file).
- `deploy/add-needs-you-matching.py`: its `#!` line and usage name `/usr/bin/python3`;
  run by hand, rarely. README's by-hand token line too.
- **Not this repo's** (for Jarvis and Vision): in `~/Projects/jarvis`, `jarvis/backup.py`
  runs `git` by name, `jarvis/load_scan.py`'s `#!` is `/usr/bin/python3`, and
  `repo_visibility.py` hands `gh` `xcrun_nocache=1`: wherever those reach a shim with the
  variable set, each run appends.

## 119. Show more adds an archived copy written the other way: ids matched by type and text (board 0e290542, P3, my 12-16 find in §117; built 2026-12-16 on `pepper/archive-page-ids`, off main 80b42bc; merged as main 57ed24c (per Jarvis's brief); a web rebuild, no restart; Ultron's two lows on it, board 33a807a5, in the last block)

**Why.** When the archive view's Show more loaded a further page, `joinArchivePage`
(`web/src/lib/orbit/board.js`) left out any item whose id was already loaded, comparing
ids as text. The archive can hold `7` and `"7"` as two copies (§116 keeps such a pair for
a hand fix rather than drop one), and since §117 the page keys and opens them apart. But
if the `7` was on the first page and the `"7"` on a later one, the join hid the `"7"`: the
list showed one card fewer than the archive held, with no sign of it. Only a hand edit of
the archive can make such a pair; the live archive held none on 12-16 (§116's dated check;
not re-read in this run).

**Changed: the join matches by type and text, the same identity `archiveKeys` counts.**
A new private helper `typedId(id)` (`"number:7"`, `"string:7"`) is what both use, so the
join and the keys can't drift apart. A loaded `7` no longer hides a `"7"` on a later page,
or the other way round. A copy already loaded, written the same way, is still left out:
that is the case the join exists for (a page that shifted under an unchanged total, Ultron's
re-read L-C), and it can't be told apart from a second copy written the same way (a hand
edit that writes one id twice), which therefore stays hidden as before. No id, `null` and
the strings `"undefined"` and `"null"` are four different ids now (they were two).

**The flipped test, and why it was flipped.** §114's L-a..L-f round pinned the old
behaviour in `web/test/orbit-board-archive.test.js` ("ids compared as text": a loaded `1`
plus a page of `"1"` and `2` gave `[1, 2]`). That pin recorded the behaviour as it was so
a change would be a visible decision, not a fix it asked for; §117 then made the archive
show `7` and `"7"` as two cards, so text matching in the join became the one place on the
page that still treated them as one item. The assertion is gone from the join test and a
new test states the reverse: `[1]` plus a page of `"1"`, `2` gives `[1, "1", 2]`, and `["1"]`
plus `1`, `2` gives `["1", 1, 2]`; a page repeating both copies adds neither; no id, `null`
and their words stay four; and the joined copies get the keys `1:number:7`, `1:string:7`.
For Ultron's read: the server already treats `7` and `"7"` as one id on the board (M-A's
`validate()`) but keeps both archive copies apart when it moves, clears or brings back
(§116's raw-first rule). The page now follows the archive's rule, not the board's.

**Changed:** `web/src/lib/orbit/board.js` (`joinArchivePage`, new `typedId`,
`archiveKeys` uses it), `web/test/orbit-board-archive.test.js` (the pin removed, one new
test), this §, and §117's and §118's headers (merged as main a547e8a and 80b42bc).

**Verified (in the OS sandbox):** `cd web && npm test` 471/471, also under
`TZ=Asia/Tokyo`; oxlint clean on `web/src` and `web/test`; `npx vite build` to a scratch
`--outDir` built, and the live `web/dist/index.html` mtime did not move. The server's two
test files that read `web/src` (board-new-tag, bundle-source): 14/14. Mutation check in a
scratch copy, 8 single changes, all caught: the old text match, `typedId` without the type,
no dedupe at all, each side of the match by text alone, `typedId` by `JSON.stringify`,
`archiveKeys` by text alone, the total check gone; the no-op BASELINE passed.
**Not verified:** a headless look at Show more on the built page (Chrome does not start in
the OS sandbox; nothing in the page's markup changed); the full suites outside the sandbox
(Jarvis). Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge (the
running service serves `web/dist` from disk); no server change, no restart. If §117's
build has not run yet, this one build covers both.

**Ultron's two 12-16 lows on this § (board 33a807a5, P3; built 2026-12-16 on
`pepper/page-ids-lows`, off main 57ed24c; merged as main ecc4964 (seen 2026-12-17); a web rebuild, no restart).**
- **L1, done in code, not just the comment.** `typedId`'s comment said no two ids share a
  key, which held only for text and number ids: an object gave `object:[object Object]`,
  and `[1,2]` and `["1","2"]` both gave `object:1,2`. The board takes only text and number
  ids (`validate()`), but the archive file is read as it is (`readArchive` checks only that
  it is a list), and a hand edit of that file is exactly the case §116, §117 and this §
  exist for. So `typedId` now writes an object or list id as JSON (`object:[1,2]`,
  `object:["1","2"]`, `object:{"a":1}`); every other id keeps its old key (`null` is
  `object:null` both ways), so no key on the live page moves. Two equal objects with their
  keys in a different order get two keys, which can only show a hand-edited copy as two
  cards, never hide one. The comment now says all this.
- **L2, the display-only case.** A type-only hand edit of an archived id (7 rewritten
  `"7"`) plus a page shift that leaves the total unchanged can show that copy twice, as a
  stale `7` card and a fresh `"7"` one, until the next reload. Nothing is written twice:
  each card's Bring back sends its own id, the server matches it as text against the one
  archived copy, so the first press (on either card) brings back that one item as the
  archive holds it, and the second press gets 404 (no longer archived), or 409 if the
  board or a second archive copy already holds the id. (The brief said the stale card's
  press gets 404 or 409; on a throwaway store it gets 200 when pressed first, bringing
  back the right item.)

**Changed:** `web/src/lib/orbit/board.js` (`typedId` and its comment),
`web/test/orbit-board-archive.test.js` (one new test: object, list, boolean and `null` ids
keyed apart, the same object id twice counted 1 and 2, Show more adding a list id beside a
loaded one with the same text and leaving out the same list again), and this block.
**Verified (in the OS sandbox):** `cd web && npm test` 472/472, also under
`TZ=Asia/Tokyo`; oxlint on the two files, exit 0; the server's two tests that read
`web/src` (board-new-tag, bundle-source) 14/14. Mutation check in a scratch copy, 11 single
changes plus a BASELINE: 10 caught (the L1 change undone, JSON for every id, and the 8
earlier rows); one survived, a `null` guard on the object branch, which is equivalent
(`JSON.stringify(null)` is `"null"`, as `String(null)` is). L2's two orders on a throwaway
store (`createTodoStore` in a temp dir, invented items): stale first 200 then 404, fresh
first 200 then 404, archive empty after both. `vite build` to a scratch `--outDir` built
(through a node_modules link, removed after), and the live `web/dist/index.html` mtime did
not move.
**Not verified:** a headless look at the built page (Chrome does not start in the OS
sandbox; no markup changed); Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge; no restart.

## 120. The server's part before the board write token is switched on: the variable ignored under launchd, and X-Board-Write-By on every answer (board aa514741, from Ultron's 12-15 pre-review of board 1313b257; built 2026-12-17 on `pepper/board-token-prep`, off main ecc4964; merged as main b974fe2 (Ultron GO, 1 medium and 4 lows, all but his L3 and L5 built in §121); a restart takes it live, no web build)

**Why.** Ultron's GO on board-write sending the token (spec:
`~/.local/state/jarvis/reports/ultron-board-token-prereview-2026-12-15.md`) put three
server pieces before the switch-on: his M2, an answer header saying how a write was
taken, and his L5 README fix. M3 (an HMAC proof) is a later layer and is left out, as the
brief said.

**M2: `JARVIS_OS_BOARD_TOKEN` is ignored under launchd.** server.mjs read the token's
path from the variable whenever it was set, so a variable launchd handed down (from
`launchctl setenv`, which sets one for every job started after it, or a plist entry)
naming a path with no file there would switch the token off: no `board-token-off` event,
no marker, only the start's `no write token file` line with another path in it. Now
`boardTokenPathFor` (`server/lib/board-token.mjs`) decides: no variable or an empty one is
the own path; a start launchd made sets the variable aside, the server logs `board:
JARVIS_OS_BOARD_TOKEN is set, and ignored because launchd started this server: the
write token is read from its own path` (fixed words, never the value), and reads
`~/.local/state/jarvis-os/board-token`; any other start takes the variable, for a scratch
server. Launchd's start is `process.ppid === 1` (what heal-restart's `self.launchd`
already uses; the live plist runs `launchd-exec`, which execs node, so node's parent is
launchd) or an `XPC_SERVICE_NAME` that is set and not `0` (launchd gives a job its label
there; a Terminal shell carries `0`), so a wrapper that someday doesn't exec is still
caught. Choices to defend:
- **Ignore, not an event.** Ultron offered either. Ignoring means the variable can't
  switch anything off, so there is nothing to tell the lead; the log line is for whoever
  wonders why a launchd start didn't take it. An event would need a new name the channel
  doesn't know (§72's `event="unknown"` problem).
- **No new command-line argument.** Ultron's "(tests pass the path as an argument)" is
  already true: the tests and my scratch kits pass the path to `createBoardAuth`; nothing
  in the repo set the variable. An argument would be one more thing a plist could carry.
- **A false "launchd" reading was not read-only (corrected 2026-12-17, Ultron's 12-17
  L2 on this §; fixed in §121).** This bullet said a scratch server wrongly read as
  launchd's (an app that sets its own `XPC_SERVICE_NAME`, iTerm's or a shell under a
  launchd job; or one orphaned to launchd) would read the real path "read-only". It would
  not: the marker's path follows the token's, so such a start also writes or removes the
  live `board-token.was-on`, and one start while the token file is gone and the live
  server is down would delete the only witness for `board-token-off-down`. It could
  never switch the live token off. Since §121 the variable is set aside only for this
  server's own job (its label), and any other launchd-looking start stops.

**X-Board-Write-By: `token`, `device` or `open`.** The check already said who a write was
by (`check().by`), but only the PUT and the archive's bring-back kept it, for the bundle
marker's rule, and no answer carried it. Now `guardBoardWrite(req, res, path)` stamps it
on the response once the check takes a write (`stampWriteBy` in `server/routes.mjs`),
so every answer to that write carries it: the 200, and a later rule's 409, 400, 415, 413
or cross-origin 403. The token's own 403/503 and every read carry none; a server with no
check (`boardAuth` null) sends none; the value is always one of the three words, never
anything from the request. All four guarded routes (PUT /api/todos, POST
/api/todos/archive/restore, POST /api/acks, DELETE /api/acks/<key>). The point
(spec, "Server side before switch-on" 2): board-write warns when it sent a token and got
`open` back, which means the server's token is off although the writer read one.
- **Through `writeHead`, not `setHeader`.** Node merges `setHeader` into `writeHead`, but
  half the test files' bare responses have no `setHeader`, and the 413 path answers with
  its own `writeHead`. `stampWriteBy` wraps the response's `writeHead` once, adding the
  one header to the object (or Node's flat-array form, or after a status message).
- **Dormant now answers `open`.** The dormant test compares status, body, ETag, cache and
  type with a no-check server, and still passes; the one new difference with no file is
  this header.

**L5: the README said a browser on this machine isn't paired.** That was wrong (board
aa307679, 12-02, per Ultron). The README line was corrected; since §121 (Ultron's 12-17
L4: which device is paired is no fact for a public repo) it says only "a paired
device's browser acks as before", and §72's and §114's lines no longer name the device.

**L7, sticky-off on file removal: not built.** The finding is one line ("removing the
file reopens writes (optional fix)") with no rule for when "sticky" ends, and removing the
file is the documented way to switch the token off (README, and the spec's own rollback
step 9). Any sticky-off makes that rollback need a restart or a second file. A removal
was told as `board-token-off` (and at the next start as `board-token-off-down` when it
happened while down), but those reach only the lead (Ultron's 12-17 M1). Replaced by
§121: removal stays the rollback, and each removal also goes to the owner's phone.

**Changed:** `server/lib/board-token.mjs` (`BOARD_TOKEN_ENV`, `startedByLaunchd`,
`BOARD_TOKEN_ENV_IGNORED_LINE`, `boardTokenPathFor`), `server/server.mjs` (the path from
`boardTokenPathFor`, the line when ignored), `server/routes.mjs` (`BOARD_WRITE_BY_HEADER`,
`BOARD_WRITE_BY`, `stampWriteBy`, `guardBoardWrite` takes `res`),
`server/test/board-token.test.mjs` (8 new tests, the source pins updated), README "The
board's write token" (the variable, the header, the paired-browser line, the tests line), this
§, §72's line and §119's last block header (merged as main ecc4964).

**Verified (in the OS sandbox):** `node --test test/board-token.test.mjs` 79/79; that file
with routes, acks, bundle-board, host-guard, board-events and todos under `TZ=Asia/Tokyo`
223/223. The full server suite: 2847 tests, 2775 pass, 72 fail, and the same 72 fail on a
clean `git archive` of ecc4964 run the same way (the sandbox: `mkdtemp` under `/tmp`,
spawn EPERM, the feed's folder checks; the base copy fails 3 more for lacking
`.gitignore` and `NEXT.md`), so none is new. `cd web && npm test` 472/472. Mutation check
in a scratch copy, 21 single changes plus a no-op BASELINE (passed), all caught: launchd
by ppid, by XPC (dropped, `0` counted, empty counted), never ignoring, the flag, an empty
variable taken, the defaults (env, ppid), server.mjs's line dropped and the variable read
back in; the stamp dropped, any word stamped, no response guard, a status message read as
headers, the array form, headers replaced, no return value, stamped before the check, a
fixed `token`, and `open` stamped with no check.
**Not verified:** the full suite outside the sandbox (Jarvis); the live log line (needs
a launchd start with the variable set, which nobody should do).
**To go live:** a Control Room restart at a gap (Jeff or Vision; launchctl is not mine).
No web build. Dormant either way until the token file exists.
**Not mine, still owed for the switch-on:** board-write per the spec (Vision, jarvis
repo), the sandbox read-denies and fence entry (Vision), the channel's `EVENT_NAMES`
for the `board-*` events (L6), and Jeff's two questions (bearer now, proof later; switch
on before the sandbox).

## 121. A removed write token also reaches the owner's phone; the variable set aside only for this server's own job (board a56680f6, Ultron's 12-17 M1 on §120, which replaces his 12-15 L7; with his 12-17 lows L2 and L4, board b718c6a8; built 2026-12-17 on `pepper/token-off-push`, off main b974fe2; merged as main 7fcf21e; a restart takes it live, no web build; Ultron's 12-17 lows on it are §122)

**Why.** Ultron's GO on §120 came with one medium: §120 left L7 (sticky-off) unbuilt
because removing the file is the rollback, and said a removal "is told at once as
`board-token-off`". That event, and `board-token-off-down` for a removal while the
server was down, reach only the lead, and the lead and his agents are who the token
guards against. His fix, a condition for the switch-on: each removal also goes to the
owner's phone, one push a spell, fixed title and words. Jeff's pick among Ultron's three
options is not known to me; the brief asked for his (a), which this is.

**The push (`server/lib/board-token-push.mjs`, `createBoardOffPush`).** server.mjs makes
it before the token's first read and hands it every word `boardAuth`'s `onChange` hears,
before the events (which may not exist yet: the start's read comes first). Only
`token-off` and `token-off-down` start a spell; board-token.mjs already says each once a
spell, so one word is one push owed. Three halves, each sent once and tracked alone:
ntfy through `publish` (title `Board write token removed`, new in `NTFY`, priority
`high`), the paired devices through the chat's push service (`boardTokenOff`, kind
`token-off` in `payloadFor`: `JarvisOS` / `BOARD_OFF_WORDS`, urgent, no Topic, an
alert's TTL, a tap to `#overview`), and #pepper through `sendFeedAlert` (same words,
`logKey` `board-token-off`). The devices' half waits for `ready()`, called right after
the chat's block (null with the chat or its push off: nothing to try). A failed half is
tried again 15 minutes on (a pass each minute, unref'd), five tries in all; then one log
line for the spell: `board: the write token's removal was pushed: ntfy sent, 2 of 2
devices, #pepper sent`. Removing the file stays the rollback: nothing is sticky, nothing
is written to disk. Choices to defend:
- **ntfy and the devices both, plus #pepper.** The brief said ntfy and "the existing path
  the limit warnings take": those go to ntfy (fixed title), #pepper and the paired
  devices' Web Push (`entrySender`). Whether an ntfy topic is set on this machine is not
  known to me (the notifier's `configured` is not served), and the limit warnings'
  history (§113: no Web Push of theirs reached a phone for four weeks) says not to lean on
  one channel. ntfy alone would be one `publish` call; dropping the device half is one line.
- **Each half tracked on its own** (Ultron's 11-17 lesson on the limit warnings): "landed
  on either" would let #pepper, which rings nothing, mark it told. #pepper counts for
  nothing toward the phone, and a retry never repeats a half that went (so one ntfy push a
  spell holds even while the devices' half retries).
- **High priority and urgent, no quiet hours.** Only the owner removes the file, so a push
  is his own rollback or an alarm; at night it is the alarm that matters.
- **No kill switch.** `events-off` and `local-alerts-off` sit in the same folder as the
  token: whoever could remove the file could make one, and a switch that silences the
  alarm about the folder from inside the folder is no switch.
- **At most six spells in any 24 hours (memory only).** Ultron's rule for every
  once-a-key alert ("a rate cap underneath"): a file that flaps, or a start that keeps
  finding a marker it can't remove (each restart tells `token-off-down` again), can't
  flood the phone. The seventh is one log line, not pushed. A restart forgets the count.
- **What is owed lives in memory.** A restart inside a failed half's retries loses it;
  the run that saw the removal also removed the marker, so the next start has nothing to
  tell. The lead's event and the log line are there either way. Persisting it would put a
  file in the state folder that a removal should never need.
- **A word heard while one is owed joins it** (`joined`): no second push for one spell.

**L1 (his 12-17 L2 on §120): the variable set aside only for this server's own job.**
`boardTokenPathFor` takes `ownLabel`, the label of config's heal `self` target (the one
loop 3 checks, `heal.targets`, the target listing `restart-control-room`), and
server.mjs now decides the path right after reading the heal settings, before anything
listens. Variable unset: the own path, as before. A start that doesn't look like
launchd's: the variable's path, as before. Looks like launchd's and `XPC_SERVICE_NAME`
is that label: set aside, as before. Looks like launchd's otherwise (another label, `0`
or none with launchd as the parent, or no self target in config): **stop**, `board:
JARVIS_OS_BOARD_TOKEN is set and this start looks like launchd's, but not like this
server's own job (…)`, exit 78 (EX_CONFIG), never the variable's value or the label in
the line. The live plist's label is the config target's (checked 12-17 by reading
`heal.targets` labels only), so the live server is unchanged; only a scratch start that
was wrongly read as launchd's now stops instead of reading the live token and marker.
- **Stop with no self target.** With the variable set under launchd and no self target,
  launchd's KeepAlive restarts the server each 10 s with that line. Loud, and the
  variable can come only from `launchctl setenv` (fenced) or the plist; the README says
  what to do. The other way (fall back to the old rule without a label) is the hole L1 is.

**L2 (§120's "read-only" wording).** Rewritten in §120: such a start would also write or
remove the live marker. **L4 (a paired device named in the public README).** The line
now says "a paired device's browser"; §72's, §114's and §120's lines name no device either.
(His L3 is Vision's board-write; his L5, `NODE_OPTIONS` in the plists, is Vision's.)

**Changed:** `server/lib/board-token-push.mjs` (new), `server/lib/chat-push.mjs` (kind
`token-off`, `boardTokenOff`), `server/lib/ntfy-note.mjs` (`NTFY.boardTokenOff`),
`server/lib/board-token.mjs` (`ownLabel`, `stop`, `BOARD_TOKEN_ENV_STOP_LINE`,
`BOARD_TOKEN_ENV_STOP_EXIT`), `server/server.mjs` (the path decided after the heal
settings, the stop, `boardOffPush` and its wiring), `server/test/board-token-push.test.mjs`
(new, 16 tests), `server/test/chat-push.test.mjs` (2 tests), `server/test/board-token.test.mjs`
(the variable's tests and the source pin rewritten), README ("The board's write token":
the label rule and the stop, the removal's push, the paired-browser line, the tests line;
"Push notifications": the ntfy title), this §, §120 (header, the "read-only" bullet, L5,
L7), and the device lines of §72 and §114.

**Verified (in the OS sandbox):** the full server suite 2865 tests, 72 fail, and the same
72 fail on a clean `git archive` of b974fe2 run the same way (2847 tests; sandbox causes:
`mkdtemp` under `/tmp`, spawn EPERM, the feed's folder checks), compared by name in local
time and `TZ=Asia/Tokyo`: no new failure, none gone. `cd web && npm test` 472/472, as on
b974fe2. The stop end to end: a scratch copy of `server/` with an invented self label,
`node server.mjs` under `env -i` with a temp `HOME`, `PORT=8391`, the variable set and
`XPC_SERVICE_NAME` another label (an app's, and the label plus a suffix): the stop line,
exit 78 within a second, nothing written under the temp `HOME`. Mutation check in a
scratch copy, 71 single changes plus four no-op baselines (all passed), all caught: the
two words and their set, the words, priority, cap, retry and tries constants, each half's
done rule (ntfy's sent and no-topic, #pepper's maybe, the devices' none and reached and
their defaults), the wait for `ready`, the due time, a done half tried again, a throw as
sent, the try count and its edge, the retry time, the line logged early, the spell never
ended, the ignore, the join, the cap (dropped, unlogged, its edge, not counted, never
trimmed, the day's edge, a stepped-back clock), the note's own pass, `ready`'s type check
and pass, the queue, `owed`; the ntfy title; the Web Push body, tap, urgency, TTL, push
off, reached count and log line; the label rule (ignored, empty, any type, the three
fallbacks, the default, the exit status); server.mjs's stop, its line, the self target,
the note, `ready` (dropped, null), the devices' hook, the minute's pass (dropped, ref'd),
ntfy's title and priority, #pepper's words.
**Not verified:** a push on a real phone (ntfy or Web Push: no token file is ever
removed here); the full suite outside the sandbox (Jarvis); a real launchd start with
the variable set (nobody should).
**To go live:** a Control Room restart at a gap (Jeff or Vision). No web build: the page
and `sw.js` take the new push as they take a limit warning. Dormant until the token
file exists: with no file there is never a removal to push.
**Still owed for the switch-on, not mine:** as in §120 (board-write, the read-denies and
fence entry, the channel's `EVENT_NAMES`, Jeff's two questions), plus Vision's
`NODE_OPTIONS` pin (Ultron's 12-17 L5; in machine-setup main dc75c34 since, and in this
repo's template since §122) and board-write's reading of `X-Board-Write-By` (his L3).

## 122. Ultron's 12-17 lows on §121: the removal's push survives a restart, the halves go at once, a failed Keychain read is retried, and a changed token is pushed too; the launchd template pins NODE_OPTIONS (boards 53607d86 and 8eade32a, Pepper's half; built 2026-12-17 on `pepper/token-lows`, off main 7fcf21e; staged, not committed; a restart takes it live, no web build)

**L3 (the marker was removed before the push went).** A removal's marker now stays while
its push is owed (`holdOff` in `createBoardAuth`, asked after `token-off` is told in the
same look) and holds what each half has done: `{"v":1, <the gone file's facts>, "push":
{"ntfy": {"done", "tries"}, "devices": …, "feed": …}}`, written (`keepOff`) before each try
and after it. When the spell is over, `settled` asks for a look and that look removes the
marker. A start that finds such a marker with the file still gone hands the record to the
push (`onOffOwed` -> `resume`) and tells nothing (the last run told the removal; the log
says `board: a removal's push of the write token was still owed when the last run
stopped: …`); a record the push won't take (not the three halves, a count past five) is
told as `token-off-down` and pushed whole, as before. A token back on rewrites the marker
for the new file, with no push in it, and the old spell's end then removes nothing.
**L2 (the day cap reset at each start).** Both halves of his option: the comment and the
README now say the cap is per run, and across starts the marker's counts bound it: a
crash loop sends each owed half at most five times in all (tested: four restarts after the
first try, then the marker goes). Not covered, and said so: a state folder that can't be
written (no record, no removal: each start pushes again, and logs the marker line).
**L4.** A pass tries every due half at once (`Promise.all`), and ntfy's `publish` has an
`AbortSignal.timeout` of 20 s (`NTFY_TIMEOUT_MS`), for every ntfy caller, which ends as
`request failed`. **L5.** `lookupTopic` (notify.mjs) answers null only for `security`'s exit
44 (no item) and throws `ETOPIC` (fixed words) for anything else; the push's ntfy half
uses it, so a failed read is a failed try, retried. `getTopic` is unchanged for every other
caller (it reads both as null), since they retry or page anyway. **L6 (built).** A second
kind, `changed`, for `token-changed` and `token-written-down`: ntfy title `Board write token
changed`, devices and `#pepper` `Board write token changed: its file was replaced or
written, and whoever wrote it can write the board. Details are in JarvisOS.` Own spell, own
day cap, kept in memory only (the marker is rewritten for the new file at once, so a
restart before it settles loses it; the lead's event and log line stand).

**Choices to defend.** Persisting in the marker, not a second file: the marker is what a
start already reads, and a removal's record dies with it when a token comes back (a second
file would need its own identity check). A try counts before it is made, so a crash in the
middle of a try counts it. Resumed spells don't count toward the day's cap (same spell).
The halves of a resumed spell that were done before say `settled before a restart` in the
line (the marker keeps done and tries, not the outcome's words). The change kind pushes
every rotation, including the owner's own (he is the only one who should write the file,
the same reasoning as a removal); if that is noise, the change kind can go on its own.

**8eade32a (Pepper's half).** `deploy/control-room.plist.example` gets
`<key>NODE_OPTIONS</key><string></string>` with machine-setup dc75c34's comment; the
template test in `server/test/child-process.test.mjs` now asserts the four keys, the empty
value and that the job runs node; README "Run it as a background service" says why and how
to add it to an installed plist. Noticed, Vision's: the installed copy in machine-setup has
no `xcrun_nocache` (the server sets it on every child anyway, so nothing breaks).

**Changed:** `server/lib/board-token-push.mjs` (kinds, halves at once, `save`, `settled`,
`resume`, `carriedHalves`), `server/lib/board-token.mjs` (the marker's `push`, `holdOff`,
`keepOff`, `onOffOwed`, the write's size check), `server/notify.mjs` (`lookupTopic`,
`TOPIC_NOT_FOUND_EXIT`, `NTFY_TIMEOUT_MS`), `server/lib/chat-push.mjs` (`token-changed`,
`boardTokenChanged`), `server/lib/ntfy-note.mjs` (`NTFY.boardTokenChanged`),
`server/server.mjs` (the wiring), `deploy/control-room.plist.example`, tests in
`board-token-push.test.mjs`, `board-token.test.mjs`, `chat-push.test.mjs`,
`child-process.test.mjs`, README ("The board's write token", the ntfy titles, the launchd
template), this §, §121's header.

**Verified (in the OS sandbox, umask 077):** the full server suite 2887 tests, 72 fail;
a clean `git archive` of 7fcf21e run the same way: 2865 tests, 72 fail (3 skipped there);
the failing names are the same in local time and `TZ=Asia/Tokyo` (sandbox causes, as in
§121): no new failure, none gone. `cd web && npm test` 472/472 on both. Mutation check in
a scratch copy: 58 single changes plus no-op baselines, all caught (the halves at once,
the timeout and its value, the lookup's 44 rule and its throw, `getTopic` unchanged, the
server's `lookupTopic`, the change kind's words, title, join, day, kind passed to each
half and its Web Push words, urgency and kind; the save before and after a try, a
change never saved, `settled` and its kind, the synchronous note, resume's cap, done
halves, given-up halves, carried tries, an owed spell, every `carriedHalves` rule, the
resume line, the "settled before a restart" words; `holdOff` dropped, truthy, throwing;
`onOffOwed` ignored or always telling; the marker's push not read, kept when on, written
with no marker, unlogged, its facts dropped, its push dropped, no size check, an array or
another version read; the server's hold, resume and save; the template's pin, its value
and `xcrun_nocache`). One survivor on the first pass (a keepOff with no marker threw
inside its try and looked like nothing done); the test now also asserts no failure line.
**Not verified:** a push on a real phone; a real restart or crash loop of the service
(the restart and the crash loop are tested with real files over a temp marker and two
module instances); the full suite outside the sandbox (Jarvis); `security`'s exit status
44 for a missing item read live (Apple's documented `errSecItemNotFound` exit; not run
here, the Keychain is outside the sandbox).
**To go live:** a Control Room restart at a gap. No web build. Dormant until the token
file exists. An installed plist needs the `NODE_OPTIONS` key only through machine-setup
(dc75c34, Vision's); this repo's template is documentation.

## 123. A card is closed only by its own call's answer: Bash cards matched by command, and the asking thread must show its call (board 71bdc8ad, from card uhwpj on 2026-12-17, board e7427be1; built 2026-12-17 on `pepper/card-match`, off main 200d155; staged, not committed; a restart takes it live, no web build)

**What happened (12-17 18:30Z, read-only diagnosis the same day):** Jarvis's
`commit-check-card` call for fantasy-football was relayed as card uhwpj at 18:30:12.528,
pushed to the iPhone and iPad, and shown on the mini's open Chat page; at 18:30:19.588 the
card watch closed it (`its thread's transcript shows the call answered`). The prompt
still waited, and Jeff allowed it in the Claude app at 18:59:34; with the card closed,
no reminder went and the idle wake-up's hold let go at 18:46:55 while the lead was
blocked. Cause: the lead's call line (timestamped 18:30:12.352) reached his transcript only
at about 18:30:40. The timeless `data-flow-records` lines put it after the record of a
response that began at 18:30:40.508. Meanwhile his review subagent's Bash of another
command was written at 18:30:13.41 and answered at 18:30:14.13, inside the card's
window. To the watch that was an answered call of the card's tool with none open, so it
closed the card. The late write is Claude Code's. Calls asked by a settings ask rule
(`permissionDecision.reasonCode "rule:flagSettings"`, the commit-check-card rule) were
written 3-5 s late (soyhb 12-16), 13+ s (zcbpr 12-17) and 25+ s (uhwpj); calls asked any
other way were written at once. Over the 50 lead cards relayed since 12-14, uhwpj is the
only one where a late line met another thread's same-tool answer in the window (soyhb's
line landed 2 s before its judging). Not the 11-26 failure (a card left unanswered past
the page's 10 minutes); a new false close in §56's fast path.

**Built:**
- `server/lib/call-match.mjs` (new): `commandKey` (a 32-hex sha256 of the command under
  `foldWhitespace`, the relay's fold, the exact-command match's own), `callKey(name,
  input)` (Bash calls only) and `callIsCards(match, key)`.
- The parser keeps `key` on a Bash call in `openTools`, so the watch's seeds and the pass
  have it. The watch keeps it on each call it follows.
- `closablePermissions` gives a Bash card's `match`. That is the exact report's text when
  the card has one, else the preview's `command`. It is null for a card cut here, a
  preview that is no object or has no command, or a command elided, masked or cut, and
  also once the preview is dropped at 24 h.
- The watch counts an answered call only when `callIsCards` says it can be the card's.
  Any open call of the tool still holds the card, as before. When only other commands
  were answered, it logs once a card: `card-watch: a Bash call answered near card <id> is
  not its own call (another command); it stays open for the sessions pass`.
- The asking thread (the brief's second half): `createCardWatch({ asking })`, wired in
  server.mjs to the new `needsYou.asksBetween(tool, from, to)` over `askWindow(card)`,
  which runs from 2 s before the relay to 5 s after. When asks name threads of the lead's
  sessions, each must show a call that can be the card's: open, or written in the window.
  The watch knows each file's thread: `agentKey` of the id in `agent-<id>.jsonl`, null
  for his own file. Otherwise it holds, saying `card-watch: card <id> stays open: the thread that
  asked shows no <tool> call of its own yet` (or `the session that asked is not read here`
  for a lead session that is not current). Asks from other sessions are ignored.
- `cardThreads` takes the card's `match` too, so the minute pass never takes an open call of
  another command for the card's thread (without it, a subagent's long Bash open at a pass
  while the lead's line was still unwritten would have become the card's thread, and the
  card would have closed when it finished). Calls with no key, and cards whose command is
  not known, count as before.

**Choices to defend (mine):**
- Matching by input for Bash only. The command is the one field whose preview-vs-input
  equality is proven: the exact-command match rests on it, and the 11-13 scratch test
  checked it against the relay. Other tools' previews were never checked against
  transcript input, and a rule that silently matched nothing would end their fast close
  (and, in the pass, send a subagent's card back to the pre-48308589 close at the lead's
  turn). So a Write or Agent card keeps the name-and-time rule, plus the asking-thread
  check once the hooks feed it.
- A Bash card whose command is not known never closes in seconds. The minute pass and the
  lead's turn still close it. The safe side, as in §56.
- Open calls still hold whatever their command. Only the answering side narrowed, so no
  card closes sooner than before.
- The asking-thread check is inert today: the live hooks are still the 2026-11-12 entries,
  and no `PermissionRequest` reaches needs-you until `deploy/add-needs-you-matching.py
  --apply` (§28) runs. I did not add `agent_id` to the exact-command hook instead: that is a
  settings.json change (Jeff's), and the Bash half is already closed by the command match.
- Only a hash of the folded command is kept, never the command (the server never logged or
  kept commands outside the exact store).
- The existing card-watch tests' Bash calls and cards now share one command (`CMD`), so
  they mean what they meant. Previously they used `{}` previews and inputs; a Bash
  preview with no command is now "not known".

**Changed:** `server/lib/call-match.mjs` (new), `server/lib/card-watch.mjs`,
`server/lib/parse-transcript.mjs`, `server/lib/chat-store.mjs`, `server/lib/approval-wait.mjs`,
`server/lib/answered-elsewhere.mjs`, `server/lib/needs-you.mjs`, `server/server.mjs`; tests
`server/test/card-match.test.mjs` (new, 14), `server/test/fixtures/card-match-1217.mjs`
(the 12-17 order as offsets from the relay, times only), `card-watch.test.mjs` (fixtures,
the wiring's source test), `answered-elsewhere-thread.test.mjs` (`match` in the copies);
README "A card answered somewhere else"; this §.

**Verified (in the OS sandbox):**
- The server suite (after Ultron's fixes below): 2903 tests, 72 fail. A clean `git
  archive` of 200d155 run the same way: 2887 tests, 72 fail. The failing names are the same, in local time and in
  `TZ=Asia/Tokyo` (sandbox causes, as in §121-§122).
- `cd web && npm test`: 472/472 on both.
- The 12-17 test fails on the old judging rule with `still open at +7000 ms`, the
  incident's moment.
- Mutation check in a scratch copy: 26 single changes and a no-op baseline. All caught
  after two more tests: an asker's call of another command, and an asker's call answered
  before the window, both of which had survived the first pass.

**Not verified:**
- A real late-written call under the live server. The fixture replays the order with
  invented lines.
- That a relayed preview's `command` always equals the transcript's `input.command` under
  the fold for rule-asked calls. It held for every live exact match since 11-13, which
  rests on the hook's `tool_input.command`, not the transcript.
- The asking-thread check against real hook posts (none until §28's script runs).

**To go live:** a Control Room restart at a gap, with no card open if possible (open
cards are judged by the new rule at once). No web build.

**Ultron's 12-17 read (GO with conditions: 0 critical, 0 high, 2 medium, 2 low), folded in
the same day on the same branch:**
- **M1, key drift:** if a preview's command never equalled the transcript's, the keyed
  pass search found no thread and stored "no thread". A subagent's card then closed at
  the lead's turn, and the lead's own card dropped out of `cardWaits` and its reminders.
  Fix: when the keyed search finds nothing and the card is at least `LATE_WRITE_GRACE_MS`
  (90 s) old, the pass searches by tool and time as before. When that finds a thread it
  is used, with one line: `chat: card <id>: no call in the lead's threads has its command
  90 s on, so its thread is taken by tool and time (the preview's command may differ from
  the transcript's)`. It is said once because a found thread is kept, so the card is never
  searched again. I first kept a "said" set, but a mutant showed it was dead, so it went.
- **L1:** under the grace, a Bash card whose keyed search finds nothing is not judged at
  that pass (no "no thread" stored). A lead's turn meanwhile defers it on the existing
  path. Cost: a Bash card answered elsewhere whose watch close didn't fire can close up to
  90 s plus a pass later than before.
- **L2:** a card whose command is not known has its own watch line: `card-watch: card
  <id>'s command is not known in full (its preview is elided, masked or cut), so no call
  can be shown to be its own; it stays open for the sessions pass`. "Another command" is
  kept for a real mismatch.
- **M2 (a same-command call in the late-line gap), left alone on purpose:** it waits on
  the §28 hooks (Jeff's call).
- **Residual risk of the M1 fallback:** a call line later than 90 s, with a subagent's
  Bash of another command open in the card's window at that pass, gets the old
  (pre-fix) tie again.
- **Tests:**
  - New: a subagent's drifted card (not judged at +30 s or at grace minus 1 ms, deferred at
    the lead's Stop, found by name at the grace, kept at his turns, in the waits, line
    said once, closed when its call is answered); the lead's own drifted card stays in
    the waits; no call at all past the grace gives no thread and no line; the L2 line.
  - Updated: four clock steps in `answered-elsewhere-thread.test.mjs` move past the grace,
    since those tests need a Bash card judged "no thread". Two `threadsOf` assertions in
    `card-match.test.mjs` now read "not judged yet".
  - Mutation: 10 more single changes plus a baseline, all caught; the earlier 26 rerun,
    all caught.

**Still open:** a non-Bash card asked by a rule and written late keeps the 12-17 hole until
the needs-you matching hooks are on (every rule-asked card in the 12-14 to 12-17 lead
transcripts was a Bash call). Why Claude Code writes rule-asked call lines late is not
known; I did not look past the transcripts.
