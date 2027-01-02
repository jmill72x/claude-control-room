# Claude Control Room

An operational dashboard for one person's Claude account and the agents working on it:
spend against limits, what the agents are doing, the scheduled jobs and services, what
is waiting on the owner, and a personal board. One page, the Orbit page, with four tabs
(Overview, Board, Chat, Feed), built to be read at a glance on a phone, an iPad and a
desk browser. It runs as a background service on an always-on Mac and shows real data
pulled from the local machine — nothing is faked, and anything that has no real source
says so. The same server feeds a Claude Code mod (`mod/`), a side pane with the usage
breakdowns, the projects and the board.

No live screenshot is checked in: a live one would show one person's account (see
[Fragility](#fragility)); the pictures under `design_handoff_claude_control_room/` are
the first design's handoff, not the running page. **The first dashboard is gone.** Until 2026-11-10 the page at
`/` was a three-column dashboard (Usage, Projects, Ideas & to-dos); the Orbit page took
its place that day (Orbit plan, Phase 5), the old one stayed at `/classic.html` for a
week, and on 2026-11-18 its page, components, CSS and build entry were deleted.
`design_handoff_claude_control_room/` is that first design's handoff, kept as history.
What the old page showed and the Orbit page does not (this week by surface, project and
model, recent sessions, the usage drivers, the sparklines and pace line on each limit,
the Projects list, price and seats) is still served by `/api/dashboard` and drawn by the
mod; the "Shown" column below says which is where.

**This is a personal tool for one machine and one account.** The source is public so it
can be read, learned from, and adapted, but it is not a product: it targets one person's
file layout, one person's home directory, and CLI output that Anthropic does not
document or version. See [Adapting it](#adapting-it) before assuming it will run
anywhere else unmodified.

**What is still open is in each build's notes in `docs/next/`, and on the board.** The
§1–§100 of `NEXT.md` moved to
[docs/NEXT-archive-1.md](docs/NEXT-archive-1.md) on 2026-12-18 with their text and
numbers unchanged, so a "NEXT §n" or "NEXT.md §n" with n up to 100, here or in the code,
means that file's §n.

**Where the rest is.** The long sections of this README are files of their own in
[docs/readme/](docs/readme/), with their headings and text unchanged, so README, "Some
heading", here, in the code or in the notes, is the section with that heading, wherever it
stands: `grep -rn 'Some heading' README.md docs/readme/` finds it. "Above", "below" and "the
next section" in them still speak of the old order. A new feature's section is a new file
there, named by a few words. Where a build writes its notes, and how to find a "NEXT §n", is
at the top of [NEXT.md](NEXT.md).

## What it shows, and where the numbers come from

Every panel is wrapped in a status of `ok`, `stale`, or `unavailable`. A `stale` panel
shows the last good data with a visible marker instead of silently going quiet, and an
`unavailable` panel shows its frame and heading with an explicit no-source state —
never a zero or an empty bar standing in for missing data.

This table is the server's panels as `/api/dashboard` sends them, and "Shown" says what
draws each since the first dashboard was removed (2026-11-18): the page (the Orbit
page, described in [its own section](docs/readme/the-orbit-page.md#the-orbit-page-the-page-at--since-phase-5), which
also covers the panels made for it: the health strip, Needs you, the agents, Burn and
the week's heat map) or the mod (`mod/README.md`).

| Panel | Shown | Source | Reality |
|---|---|---|---|
| Session reset countdown | Page (inside the Usage rings), mod | `claude -p "/usage"` reset timestamp | Real |
| Plan — tier | Page (a chip in Usage), mod | Claude Code's account record in `~/.claude.json` (`oauthAccount.organizationType`) | Real, but coarse and can lag a plan change by days — see below |
| Plan — price, renews, seats | Page: days left to the renewal only; mod: all three | `config.json` | Static — no API exposes pricing, renewal date, or seat count |
| Credits (included, promotional and cloud-session grants; usage-credit balance) | Page (the grants, as chips in Usage), mod | The CLI's cached usage response in `~/.claude.json` (`cachedUsageUtilization`), refreshed by every `/usage` poll; falls back to the `/api/ingest/credits` feed, then `config.json`, only when that cache cannot be read | Real, read automatically every minute. Undocumented cache with codenamed buckets — see below |
| Three limits (session, weekly all-models, weekly per-model) | Page (rings), mod (bars) | `claude -p "/usage"` | Real |
| By surface · this week (Cowork / Code / Chat) | Mod | Session-log token sums under both transcript roots | Real for Cowork and Code; **Chat is permanently unmeasurable** — see below |
| By project · this week | Mod | Same transcript roots, top 3 by tokens + Other | Real |
| By model · this week | Mod (the page's Burn splits the last 24 hours by model family instead) | Same transcript roots | Real |
| Recent sessions | Mod | Same transcript roots; percent = that session's share of the week's tokens | Real |
| Pace and projection on each limit | Mod (a line under each bar); on the page a line under each weekly figure ("heading for 64% at the last 24 h rate"), and a projection past 100% is an alert-bar line | `/usage` history (see below) plus an observed window length; a weekly limit is projected from its last day's rate | Real, but the session bar has no fallback — see below |
| Sparklines on each limit | Mod | Same history store | Real; needs at least two readings, else says so |
| Usage drivers | Mod | `/usage`'s contributing-factors block | Real, but **local-machine-only and approximate** — unlike the account-wide limit percentages, see below |
| Projects | Mod | Cowork session metadata + transcript logs + git branch | Real; no running/idle state since 2026-10-30 (the `claude agents --json` poll was dropped, see [How often the server starts `claude`](#how-often-the-server-starts-claude)) |
| Scheduled jobs | Page (the Jobs chip, Today's routines, Next 24 hours), mod (the cron list) | `~/Library/LaunchAgents/*.plist` + `launchctl list`, plus `/api/ingest/crons` for anything that reports in from elsewhere | Real |
| The board (ideas, doing, done) | Page (the Board tab), mod (To-dos) | `server/todos.json`, read and written through the server | Real, but local state, not derived from any external source. Each item carries a stage, a tag and an optional `P0`–`P3` priority, and is sorted by priority within its lane, unset last. An item can carry an optional due date, shown as a chip on its card (red once it has passed, unless the item is done) and on the mod's row, where it is set, changed or cleared too (or given in the same step as Add an idea), and a per-viewer sort by due date puts dated items first, soonest first (see "The board's items" below). Tags are printed uppercase, so the server unifies tags that differ only by case on every write (majority casing wins) rather than letting `Pi` and `pi` fork invisibly |

**Chat (claude.ai) is not a temporary gap — it has no local source and never will.**
Conversations there are server-side; the client never computes or exposes
per-conversation token usage anywhere on disk. The UI renders the Chat segment
explicitly labeled "not measurable locally" rather than omitting it or showing zero.

**The token figures count each API request once, in new tokens.** By surface, by
project, by model and recent sessions all add up `input + output + cache creation`
per API request, from each transcript line's `message.usage`. Cache reads are left
out: they re-serve the same context on every request and are over 95% of the raw sum
(the server keeps them as `cacheReadTokens`, but no panel prints them). Claude Code
writes one response as several lines, one per content block (thinking, text, each tool
call), and every line repeats the response's usage, so `server/lib/parse-transcript.mjs`
merges the lines that share a `requestId` and message id. It keeps each usage field's
largest reading (a line written mid-stream can carry a smaller output count) and the
first line's time and model; a line that lacks either id counts on its own. A forked
subagent's transcript opens with a copy of the parent's line that launched it, so the
sessions collector also counts a request found in two files once, in the earlier copy.
Until 2026-10-20 the lines were summed one by one, and the week read 3x too high:
149.7M new tokens instead of 49.9M.

**Transcripts are read as a stream, and only when they change.** The sessions
collector reads each transcript a line at a time (`parseTranscriptFile` in
`server/lib/parse-transcript.mjs`), never as one string. Node can't hold a string
longer than about 512 MiB, and a long-running session's transcript gets there within
a week: Jarvis's was 145 MB after 31 hours on 2026-10-20. Read whole, that file would
have failed and dropped his session out of every total. The server also keeps each
file's result between passes and reads a file again only when its size, mtime or
inode changes, so a pass costs about a tenth of a second when little has changed.
Measured 2026-10-20 on the real transcripts: a first pass took 2.1 s with a 276 MB
peak, where the old whole-file reads took 3.4 s and peaked at 1.55 GB. A line too long
to decode is skipped and the file is listed as not fully read. Its other lines still
count.

**Credits are read, not typed.** Every `claude -p "/usage"` — which the usage collector
already runs every five minutes — refreshes `cachedUsageUtilization` in `~/.claude.json`
with the account's full usage response, including every dollar-denominated credit
bucket. `server/lib/account-credits.mjs` treats any bucket with a dollar limit as a
grant and shows what is left and when it expires. The bucket names are internal
codenames, so only ones verified against claude.ai's usage page get a real label
(`Cloud session credits`, `Promotional credit`); an unrecognised one is still shown,
as `Included credit`, rather than hidden or guessed at. A cache older than 30 minutes is
refused, so a dead poll marks the panel stale instead of passing an old balance off as
current. Only the parsed figures leave the collector — the account id and everything
else in that file are discarded at the parse boundary. While this source is readable,
hand-entered `config.json` credits are neither shown nor alerted on.

**Project task counts are not shown.** No source (agents JSON, session logs, or
anything else on this machine) reliably gives an open-task count per project, so that
field is `null` end-to-end and the UI simply doesn't print the line — it does not
invent a number.

## Pace, history, and the usage-drivers panel

### Why there's a history store at all

The transcript-backed panels this dashboard shows can be recomputed after the
fact — token counts, project activity, and session lists all live on disk in
transcripts that aren't going anywhere. The `/usage` percentages are different: they are a
point-in-time reading with no record behind them. Miss a poll, or don't capture
the number the moment it's printed, and that moment is gone permanently — there is
no transcript to recompute it from later. That's the entire reason
`server/history.mjs` exists: it appends every successful `/usage` reading to
`server/data/usage-history-YYYY-MM.jsonl` (gitignored — this is runtime data, not
source) so the dashboard can show a trend instead of only a snapshot.

The store is append-only and month-rotated, one record per **successful** poll —
a failed, stale, or absent reading writes nothing, so a gap in the file always
means "no reading," never "a reading of zero." Retention is indefinite (the data
is non-recoverable and the volume is trivial — roughly 21 MB a year at one
reading every five minutes), while the server keeps the most recent 30 days in
memory to serve sparklines. That 30 days is a **single constant**,
`RETENTION_MS` in `server/history.mjs`: `server.mjs` asks the store for exactly
that span and `lib/usage-panel.mjs` caps a sparkline's range to it, so widening
retention actually widens the series instead of silently doing nothing. At startup it warms that window by loading enough
trailing month files to cover the configured retention, not a fixed count — a
walk-back derived from retention rather than fixed to two months, precisely so a
longer retention setting doesn't silently lose its oldest data. At the default
30-day retention that currently means three month files (the current month plus
the two before it). A corrupt line is skipped on read, the same tolerance the
transcript parser already has — the store never seeds, fabricates, or rewrites a
file to "repair" it.

### Pace: the session window length is observed, not assumed

`/usage` tells you when a limit's window *ends* but never how long that window
*is*. Weekly windows can fall back to a plausible default because the label
itself says "Current week" — seven days. **The session window has no such
label and gets no fallback.** Instead, the dashboard watches the history for a
window rolling over and reads the length off the jump.

A forward jump is **not** automatically one window length, and treating it as
one produced real, wrong numbers on this dashboard. Session windows are
user-initiated, so they aren't contiguous: after an idle spell the next window
starts when you send the next message, and the jump spans *idle + window*. The
printed reset also flaps by a minute between polls (`07:49` / `07:50` both
appear in captured history), so a rollover first caught on the low side
"recovers" into a one-minute jump. `server/lib/pace.mjs` therefore accepts a
jump as evidence only when all of these hold:

- **We saw it happen.** The jump must be first seen within
  `MAX_ROLLOVER_LATENESS_MS` (15 minutes, three poll intervals) of the reset it
  supersedes. This is not a confidence heuristic: since the new window began at
  or after the old reset and had certainly begun by the time we saw its new
  reset, the lateness of that sighting is an *exact upper bound* on how much of
  the jump could be idle — so a punctual sighting is an accurate measurement,
  and a late one measures nothing. The bound is two-sided — a sighting up to
  15 minutes *before* the old reset is accepted too, since the CLI prints resets
  rounded to the minute and a poll can land seconds ahead of a reset that has in
  fact rolled; anything further out on either side is refused.
- **It is a plausible window.** Anything under `MIN_PLAUSIBLE_WINDOW_MS`
  (30 minutes) is rejected outright — that is the minute-flap, not a window. A
  flap caught right at a rollover is perfectly punctual, so this floor, not the
  lateness rule, is the only thing that rejects it.
- **The most recent accepted observation wins**, rounded to the minute. That is
  what makes the inference self-correcting: if Anthropic changes a window
  length, the next clean rollover reports it. Preferring a *repeated* length
  instead would keep reporting the old window until the new one had been seen
  more often — days of a knowingly stale number.
- **The baseline only ever advances**, so a backward blip followed by a recovery
  can't manufacture a rollover that never happened.

If nothing survives, the answer is `null` — window length not yet observed — and
no pace is shown. Accepting a suspicious jump just to have an answer is exactly
the failure this project exists to avoid.

The practical consequence: **pace is unavailable on a freshly-started history**
for the session bar, until the first rollover is observed — potentially the
first several hours of running the dashboard for the first time. The bar states
this plainly (`window length not yet observed`) rather than guessing a number that would
look real but isn't. Once a rollover has been seen, pace shows a tick mark at
where you'd be if usage were burning evenly, plus a line reading `on pace`,
`ahead of pace · projected N% by reset`, or `under pace` — with no projection
at all when less than 10% of the window has elapsed, since dividing by a small
elapsed fraction produces wild, trust-eroding numbers. If the reset being held
has already passed — a stale reading with the countdown beside it reading
`00:00` — the line says `window ended · awaiting a fresh reading` rather than
projecting to a deadline that is behind us.

### The weekly projection follows the last day's rate (2026-11-19)

A straight line from the start of the week (the percent divided by the share of the week
gone) keeps one heavy day in the projection for the rest of the week: on 2026-11-19 it
read 104% and 157% for two weekly limits, one of which had gained two points overnight
and the other none for a day. A weekly limit is now projected as **its percent plus the
rate of its last 24 hours over the time left** (`recentBaseline` and `computePace` in
`server/lib/pace.mjs`; design `docs/design/2026-11-19-dynamic-projection-idle-wake.md`).
On the same readings that is 64% and 78%.

- **The rate** is what the limit gained since the newest reading at least 24 hours old
  (`RATE_LOOKBACK_MS`), so it always holds one whole day and night. A gap in the readings
  makes the span longer, and the basis says the true span ("at the last 31 h rate"). A
  dip is a rate of 0, never a negative one.
- **Only this window's readings count.** Walking back from now, a reading belongs while
  its printed reset is within 30 minutes of the current one, or, when it prints none (a
  weekly limit at 0% prints no reset), while it was taken after the window's start. The
  walk stops at another window's reading and at a fall of more than 5 points
  (`RESET_DROP_PCT`): a limit reset before its printed time.
- **The fallback is the straight line**: until a reading of this window is 24 hours old
  (the first day of the week, and after a reset), and when the history does not reach
  back. Under 10% of the window there is still no projection.
- **The session limit keeps the straight line** here. The Now tab's line on it is the next section's.
- **The basis travels with the number.** `pace.basis` is `recent` or `window` and
  `pace.basisMs` the span the rate covers; `basisWords` says it ("at the last 24 h rate",
  "at the week's average rate"). The alert line, the Heads up row, the lead's heads-up
  event, the line under each weekly figure on the Usage panel and the mod's pace line all
  say the basis beside the number. `pace.state` (ahead, on, under) still compares the
  percent with an even pace, so "ahead of pace" can stand beside a projection under 100%.
- **Why 24 hours**: over every complete week in the history on 2026-11-19 (12 and 8 weeks
  for two limits, a reading each 30 minutes after a quarter of the week) the 24-hour rate
  was wrongly over 100% on 8% of readings against the straight line's 12%, and in the one
  week that reached 100% it said so on every reading. The sample is small.
- **Who reads it**: `lib/alerts.mjs` (the `projection` alert, over 100%) and the proactive
  check (`week`). The limit warnings and the idle wake-up (since 2026-11-21) never use a
  projection: they read the percent itself.

Tests: `server/test/pace-recent.test.mjs`, `web/test/orbit-overview.test.js`.

### Where the session is heading, from its last hour (2026-12-22)

The Now tab says, under Up next, "This session ends at 4:50 PM. At the last hour's pace it gets to about
45%." (`sessionHeading` in `server/lib/pace.mjs`, `heading` on the session's entry of the usage panel.) It is
words for a person: no alert or push reads it; the idle wake-up reads it only for its build count ("The session is there to
be used up", under "The idle wake-up"). The session's own `pace` is as it was.

- **The rate** is the last hour's: from the newest reading at least an hour old to the one now. A fall is a rate of 0.
- **How sure it is comes from the hour itself.** Its three thirds each have a rate. Carried to the reset, the slowest and the
  fastest end within 10 points of each other: one figure, to the nearest 5 (`HEADING_FIGURE_PTS`). Within 40: a range,
  "between 35% and 60%" (`HEADING_RANGE_PTS`). Further apart: nothing. A replay over the history's finished sessions set
  these: a single figure was close when the hour ran evenly, and far off when it didn't.
- **At 100% or more** it says about when: "it would be full at about 3:10 PM", from when to when if the thirds are over 20 minutes apart, and
  "could be full as early as" when only the fastest gets there. It takes the pace as going on past the session's stop (97%), where JarvisOS asks for
  no more builds, so the session may well end short of full. The line below it gives that stop.
- **Nothing is said** in the first hour of a window (nor its first tenth, should windows get longer): the pace of an hour the
  window doesn't have would be a guess. Nor with no known window length or reset, with two polls in a row missed in the hour, after a reset
  before its printed time, at 100% already, or while the usage panel is not current.
- **With no build running** it adds "No build is running now, so it may end lower": the hour's pace was of builds that are over. When the line
  above has just given the session's reset (the session at its stop), the end is not said again.
- **When it reaches that stop** is in the same answer (`stopFrom`, `stopBy`, by the same rules as full; both null when it is there already or doesn't get there).
  The Now tab doesn't say it; Before bed does. No time in either is later than the session's end.

Tests: `server/test/session-heading.test.mjs`, `web/test/orbit-up-next.test.js`.

Two further honesty rules on the sparklines. A series is **decimated
server-side** to `MAX_SERIES_POINTS` (240) before it goes on the wire: the line
is 120 CSS pixels wide, so a full 30-day series at one poll per five minutes
would ship ~72 points per pixel every 30 seconds, over a tunnel, to be drawn on
top of each other. Decimation keeps each bucket's highest and lowest *actual*
readings plus the newest one — it never averages, smooths or invents a point. And
if the store cannot read or write its own files, the bar says **`History
unavailable`** with the failure code rather than `Not enough history yet`: the
second promises that waiting will fill the line, and when `server/data/` is
unwritable, waiting fixes nothing.

### The usage-drivers panel is local-machine-only, and does not sum to 100

Every poll of `/usage` also prints a contributing-factors block — request and
session counts plus behavioural percentages like "74% of your usage was at
>150k context" — that earlier versions of this dashboard parsed and discarded.
The server now sends it as the usage panel's drivers, and the mod's Usage tab lists
them (the first dashboard drew them at the bottom of its Usage column; the Orbit page
does not show them), one name and percentage a row, deliberately
**not** as a stacked bar or pie: Anthropic's own output describes these as
independent characteristics, not a breakdown, and they do not sum to 100.

Unlike the account-wide limit percentages, this panel
is **local-machine-only and approximate** — it reflects sessions on this
machine only, not other devices and not claude.ai, and it is labelled so
rather than leaving two figures of different provenance side by side
with no distinction between them. The factors block also parses
leniently, unlike the limit lines above it: a malformed or missing factors
block yields an unavailable drivers panel without ever affecting the limit
bars, which still parse strictly and throw on drift.

## Why it shells out to the `claude` CLI

**There is no usage or cost API for a consumer Claude subscription.** The Console
usage/cost endpoints and the Admin API exist for Console organizations only, and this
dashboard is for an account with no Console org behind it. The only place this
machine's actual usage percentages and reset timestamps exist is the text that
`claude -p "/usage"` prints to a terminal.

So the server runs that command non-interactively on a timer, parses the output, and
caches the result. This is deliberate and is the documented reason it works this way —
**do not "fix" this into an API call.** If Anthropic ships a usage API for consumer
accounts, that would be a real improvement; until then, shelling out to the CLI the
user is already authenticated with is the only source that exists, and it is exactly
why `usage` is the collector that can go `unavailable` if
`claude` isn't on the service's `PATH` (see [Running it](#running-it)).

### How often the server starts `claude`

Each run of that command starts a short-lived `claude` that loads the machine's one
shared sign-in. Open Claude Code bugs (anthropics/claude-code#102265, #88583) show that
a short-lived `claude` which exits in the middle of a token renewal, or loses a renewal
race, can blank that sign-in for every Claude process on the machine; the 2026-10-21
sign-in lapse may have been one (not verified). So since 2026-10-30 the server starts
as few as it can:

| Run | Before 2026-10-30 | Since |
|---|---|---|
| `claude agents --json` | every 30 s (120 an hour) | never: the poll is gone |
| `claude -p "/usage"` | every 5 min (12 an hour) | unchanged: every 5 min (12 an hour) |
| `claude auth status --json` | hourly (1 an hour) | daily, and once at start; never since 2026-12-22 (the plan's tier is read from a file) |
| **All** | **about 133 an hour** | **12 an hour** |

**And it never cuts one off** (`server/lib/let-finish.mjs`, board 20d5f287, 2026-12-22). A
`claude` ended in the middle of a renewal can sign every `claude` on the machine out, and
SIGTERM is no safe way to end it: by the reports on #102265, claude's own exit waits about
two seconds for a renewal whose request may take 30. So a `/usage` poll still going after
two minutes is a failed poll, and the run is left to finish by itself, with no signal. No
other poll starts for half an hour, or until it has ended; each one refused is a failed poll
too, so a run that hangs shows as "Claude usage readings have stopped" (below) with its pid
in the panel's reason. After the half hour one more poll starts beside it. If that one
answers, the readings are back, every five minutes as before, whatever the first one does. If
it hangs too, the two are the most that are left behind: no other starts until one ends, the
panel's reason names both, and a restart of this server is what tries again. Never end a hung
`claude` by hand. The run
has a process group of its own and writes to a nameless file, not a pipe, so a restart of the
server neither waits for it nor ends it; before, launchd ended a poll that was in flight with
the server. The new server doesn't know of runs left by the old one, and starts its own
beside them. Nobody could see a nameless file fill the disk, so it is checked every five
seconds and emptied once it is over the poll's limit (4 MB), and that poll is a failed one; a
run left by a server that was restarted is no longer checked. A new command of this kind goes through the same function
(`server/test/no-autoupdate.test.mjs` holds that).

The agents poll fed only the first dashboard's Projects column (removed 2026-11-18) and
the mod's Projects tab, which now lists projects with their last activity and no
running/idle state. The Orbit page never used it; its "is the lead's session up" check
reads `ps`.

The `/usage` poll stays at five minutes on purpose. An hourly schedule (hourly, plus a
reading on each side of every reset and every 15 minutes near a limit, about 1.5 runs
an hour) was built and rejected by Jeff on 2026-10-30: the session limit is a
five-hour window, and bars that move once an hour don't track it. The pace code (15
minutes, three polls, see the next section), the last-window arc and the credits
parser's 30-minute limit all assume this cadence, so a slower poll would have to
revisit each of them.

Reading the limits from `cachedUsageUtilization` in `~/.claude.json` instead, with no
`claude` at all, was considered and left out: watched for 15 minutes on 2026-10-30, that
cache changed only at this poll's own runs, so nothing else on the machine keeps it
fresh, and it doesn't hold the drivers block either.

## Architecture

```
claude-control-room/
  server/
    collectors/     one module per source, each on its own timer, cache-only reads at request time
    cache.mjs        in-memory: { data, fetchedAt, status, error } per panel
    history.mjs      append-only /usage snapshot store — see "Pace, history, and the usage-drivers panel"
    routes.mjs        /api/dashboard · /api/todos · /api/acks, and /api/ingest/* plus the board's read and write for the ingest socket (and server.mjs serves /avatars/<key>.png)
    acks.mjs           the acknowledgement file — see "Acknowledging a known miss"
    config.json        user-set values with no API source (gitignored, and so is a dated copy, config.json.bak-* — see config.example.json)
    todos.json          the board (gitignored)
    todos-history/      the last 20 boards a write replaced (gitignored) — see "Undo a bad board write"
    data/              usage-history-YYYY-MM.jsonl, append-only, plus notified.json, acks.json, starts.json, asks-seen.json and others; gitignored (runtime data, not source)
  web/               React + Vite, one page: index.html (the Orbit page, src/orbit/ with its pure logic in
                     src/lib/orbit/); the server serves the built web/dist bundle
  deploy/            launchd plist template for running the server as a background service
  mod/               Claude Code mod: the dashboard as a side pane, and /control-room summary
```

Collectors write to cache on a timer; HTTP requests only ever read cache — nothing
shells out on page load. Each collector fails independently: one dying (e.g. `claude`
not being reachable) leaves every other panel intact.

**A failed collector's error reaches the page with no path in it** (board d057ed73,
2026-12-06). A panel that fails sends its error's text in its envelope, and the page and
the mod show it ("Unavailable: …"). That text is whatever failed wrote: Node quotes the
path in a file error, a failed program's error names the program and its arguments, and
the sessions collector used to list the transcript roots it could not read, each one a
path under the owner's home on a page every tailnet device can load. So the cache keeps
every failure's text cleaned (`server/lib/page-error.mjs`, called from `cache.mjs`'s
`fail`, the one place every collector's error passes): anything that reads as a path
becomes `(a path)` (a `file://` URL, a quoted run that starts `~/`, `./`, `../`, or `/`
with a second `/` in it, and a bare run of two or more `/segment`s, glued to a `:` or
not), on one line, cut at 300 characters. After those patterns, the owner's home folder
is taken out by value wherever it stands, with the rest of its run: the folder itself
(any case), its `-` spelling (a transcript folder's `-Users-<name>-Projects`) and `~<name>`
(since 2026-12-15, Ultron's 12-06 low 1: `-C/Users/…`, `//Users/…` and the tail of a
path with a space passed whole). Only the first 4,000 characters of an error are cleaned
and cut, for the page and for the log line alike; the rest is counted into the cut
("⋯ N more cut", in UTF-16 units past that point), so a 1 MB error costs what a short
one does (Ultron's 12-06 low 6). When anything is cut there, the head ends at its last
space or closing mark, and the run across the cut is counted with the rest, so a path
straddling it never leaves a part of the home folder's name that no rule can match
(Ultron's 12-15 low 1; one run longer than 4,000 shows only the count). The service
log's line, which keeps paths, is cut plainly at 4,000 instead (`sliceOf`). The words around it stay (`ENOENT: no such file or directory, open (a
path)`), and so does what is no path: another URL's path, a date, the CLI's own `/usage`.
The sessions collector's own error is fixed words now (`no transcript root is readable (2
tried; the service log names them)`). The whole text goes to the service log instead,
only when the page did not get it whole (`collector: sessions failed, and the page got
its error without the paths; the whole of it: …`): the same text at most once an hour,
six lines an hour a collector, the rest counted into its next line. A bare path with a
space in it is cut at the space, so its tail stays on the page; the head, which holds
the home folder's name, is what goes.

| Collector | Source | Interval |
|---|---|---|
| `usage` | `claude -p "/usage"` | 5 min |
| `sessions` | Claude Code and Cowork transcript roots (`~/.claude/projects` and the Cowork session directory), each file streamed a line at a time and read again only when its size, mtime or inode changes | 60 s |
| `crons` | `~/Library/LaunchAgents/*.plist` + `launchctl list` | 60 s |
| `plan` | `~/.claude.json` (tier only — see [Configuration](#configuration)) | 1 h |
| `ingest` | inbound `POST` to `/api/ingest/{crons,projects,credits}` on the ingest socket, no timer | — |
| `otel` | OTLP metrics posted to the OpenTelemetry receiver's own loopback port (off by default), summed against the transcripts' hours | 60 s |

The server holds no API key — there is nothing to hold. It shells out to the `claude`
CLI the user is already logged into, and reads local files. It binds to
`127.0.0.1` only; nothing about it is exposed to the network by the server itself.

The `/usage` poll runs `claude -p "/usage" --strict-mcp-config --permission-mode
manual --no-session-persistence`. The first flag starts no plugin servers: a failed
plugin start is cached for 15 minutes across every session, and on 2026-10-17 that
kept Jarvis's Discord connector down. The second keeps the poll out of any looser
default mode. The third stops the poll saving a transcript every five minutes: 2,022
of them in the week to 2026-10-20.

Every `claude` the server starts runs with `DISABLE_AUTOUPDATER=1` in its environment
(`server/lib/claude-env.mjs`, since 2026-11-21): the `/usage` poll and Restart Jarvis's recovery script, whose environment is built from scratch. Claude
Code's self-update is turned off in the user settings' `env`, but a process the server
starts can't count on that, and a `--setting-sources project` session (the console test,
`bin/exact-hook-check.mjs`) never reads it, so that kit's scratch settings carry the
same `env`. `server/test/no-autoupdate.test.mjs` pins each one, and fails when a new
file starts `claude` without the module.

### Usage by agent from OpenTelemetry (Orbit Phase 6, board 1e46584d; built 2026-11-25, off by default)

A second, independent count of each agent's tokens, from Claude Code's own OpenTelemetry
metrics, set beside the transcripts' count of the same hours (`server/lib/otel.mjs`;
tested by `server/test/otel.test.mjs`, and `agentHours` in `server/test/agent-work.test.mjs`).
The transcripts stay the source of every other figure on the page; this one only checks
them. A gap like the 3x over-count of 2026-10-20 would show here the day it began.

**The receiver.** With config's `otel.enabled` true, the server opens a second listener,
on `127.0.0.1` at `otel.port` (default 8323: not 4318, the OTLP default, so no other
program's exporter lands in it by default). Tailscale Serve forwards only the dashboard's
port, so the tailnet never reaches it. It takes OTLP over HTTP with JSON, metrics only,
and refuses, in this order and before reading a body: a `Host` that isn't `127.0.0.1` or
`localhost` on its own port (421, so a page re-pointed at loopback by DNS rebinding is
refused), any request with `Origin` (403: exporters send none, a browser always does on a
POST), any path but `/v1/metrics` (404, `/v1/logs` and `/v1/traces` included), any method
but POST (405), more than 120 posts in any minute (429 with `Retry-After`), a
`Content-Encoding` (415), anything but `application/json` (415), and a body over 256 KB
(413, by `Content-Length` or as it streams). Then a body that isn't an export of metrics,
has more than 5,000 data points, more than 64 attributes on a point, or an attribute value
over 1,024 characters is refused whole (400). Each refusal is answered with
`Connection: close`, and logged as `otel: refused …` with the path (one of the three OTLP
paths, or "another path") and a fixed reason, never a header's value; the first of each
kind at once, then at most one line an hour (`lib/refusal-counts.mjs`). The whole request
must arrive within 10 s; at most 32 connections are open at once, and an idle keep-alive
connection closes after 2 s. Nothing it receives feeds an alert, a push or an event.

The 120 a minute is one budget for every sender, charged before the encoding, type and
body checks, so a local program that floods the port (even with bad posts) holds back
the real exporters for that minute. Accepted (Ultron's L2, 2026-11-25): only a process on
this machine can reach the port, a cumulative exporter's next export carries what a
refused one held, and the first 429 of a run is logged at once, then counted hourly.

**What is kept.** Only `claude_code.token.usage` from a resource whose `service.name` is
`claude-code`, as sums (cumulative or delta). For each hour, each roster agent's (or
Other's) new tokens (input, output and cache creation, as the transcripts count them),
cache reads apart, and background requests apart (`query_source` auxiliary or
`plugin_model_*`: titles, summaries, a plugin's model calls, which no transcript holds).
In `server/data/otel.json` (gitignored with `data/`), written through a temp file, 0600,
at most once a minute, hours older than 8 days dropped. No attribute's value is stored,
logged or sent to the page: not the session id, the account, the email address, the
model, or any skill, plugin, MCP server or tool name. A cumulative series is remembered by
a hash of its attributes and start time only, to take the difference between exports
(at most 20,000; the ones seen longest ago go first, and the time that happened is kept:
an unknown series that started before it may be a forgotten one, so it is a baseline and
never counted twice). A cell's key must be a roster key's spelling or Other's, and cells
have no prototype, so a store file can't name `__proto__`. A series that began before the
store did (a session already running when the receiver first came up) is a baseline:
only what it adds afterwards counts, since when its earlier tokens were spent is unknown.
A restart of the server loses nothing a cumulative exporter sends: its next export carries
the running total.

**Whose tokens.** By the transcripts' own rules (`lib/agent-work.mjs`): a point whose
`agent.name` is a roster agent (a subagent's request) is that agent's; a point with no
`agent.name` belongs to its session's tag, `control_room.agent` (set with
`OTEL_RESOURCE_ATTRIBUTES` when the lead's session or a routine starts); another
`agent.name` (a built-in helper such as general-purpose) in the lead's tagged session is
the lead's; anything else is Other. A custom agent's `agent.name` reads "custom" unless
`OTEL_LOG_TOOL_DETAILS` is set; such tokens fall to the lead or to Other, and the tab says
so for a day after the last one.

**The check.** Each minute the `otel` panel sums the last 24 complete hours (fewer in the
first day; nothing until a complete hour has passed since the store began) for each
roster agent and in all, foreground requests only, against the transcripts' sums of the
same hours (`agentHours`, Cowork left out of the total). Two counts differ when they are
more than 20% apart and the larger is at least 50,000 tokens; smaller ones are "too little
to check". A difference is logged once when it begins (`otel: the cross-check differs for
<agent>: …`) and once when it ends.

**The page.** The Agents card's fourth tab, **Tokens**: each roster agent's new tokens
over 24 hours and 7 days, with the check under its name ("matches the transcripts", or
"differs: transcripts say 3.6M" in the accent), then Other (sessions without an agent
tag) and the total line. Before the first export it reads "No data yet"; with the
receiver off, unset or unable to listen it says which; against a server from before this
it says the figures arrive with the next JarvisOS update.

**The settings Claude Code needs** (for the mini's user settings `env`, so every session
there exports; nothing in this repo sets them):

| Variable | Value | Why |
|---|---|---|
| `CLAUDE_CODE_ENABLE_TELEMETRY` | `1` | Turns the export on. |
| `OTEL_METRICS_EXPORTER` | `otlp` | Metrics over OTLP. |
| `OTEL_LOGS_EXPORTER` | `none` | No events (prompts, tool calls) leave the process. |
| `OTEL_TRACES_EXPORTER` | `none` | No traces either. |
| `OTEL_EXPORTER_OTLP_METRICS_PROTOCOL` | `http/json` | The receiver takes JSON only. |
| `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` | `http://127.0.0.1:8323/v1/metrics` | The receiver; the metrics-only variable, so no other signal has an address. |
| `OTEL_METRIC_EXPORT_INTERVAL` | `60000` | Once a minute (the default, stated). |
| `OTEL_LOG_TOOL_DETAILS` | `1` | Names custom agents in `agent.name` (else "custom"). It also names skills, plugins and MCP servers and tools, which the receiver drops; with logs `none`, nothing else carries them. |
| `OTEL_METRICS_INCLUDE_ACCOUNT_UUID` | `false` | The account id stays off the points. |

Left unset on purpose: `OTEL_EXPORTER_OTLP_ENDPOINT` (the all-signals address),
`OTEL_EXPORTER_OTLP_HEADERS` (no token: the port is loopback only), any compression,
`OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` (cumulative, the default, recovers a
missed export), `OTEL_LOG_USER_PROMPTS`, `OTEL_LOG_TOOL_CONTENT`,
`OTEL_LOG_ASSISTANT_RESPONSES`, `OTEL_LOG_RAW_API_BODIES`, and `OTEL_RESOURCE_ATTRIBUTES`:
the session's tag is per launch (`control_room.agent=<roster key>`), set by whatever
starts the lead's session or a routine, and a value in the settings' `env` would replace
it in every session. A child process inherits its parent's environment, so every launcher first removes any `control_room.agent=` pair already in
`OTEL_RESOURCE_ATTRIBUTES` (one it inherited from the process that started it), then
appends its own, so a session never carries two tags. Points also carry `user.email`, `user.id`, `organization.id` and
`session.id` whatever is set; the receiver drops them.

What was read from the 2.1.330 binary and not yet seen live: the metric and attribute
names above, the "custom" redaction, and the variables' names. Before relying on a figure,
check one real export reached the store (the panel leaves "No data yet").

## Running it

### Prerequisites

- Node.js (developed against v26; anything reasonably current should work)
- The `claude` CLI installed and already authenticated (`claude auth status` should
  show a logged-in session)
- The Command Line Tools (`xcode-select --install`): their own
  `/Library/Developer/CommandLineTools/usr/bin/python3`, not `/usr/bin/python3`'s shim,
  runs the health strip's job-status and To push's git-read, and the tests' stand-ins for
  them; their `git` is the one on `claude`'s `PATH` (see "No xcrun shim")
- macOS, since crons are read from `launchd` and `plutil`, and Cowork sessions are read
  from a macOS-specific path — this has not been ported to another OS

### Tests and build

```bash
cd server && npm test      # 2788 tests (2026-12-16), pure-function and collector-seam unit tests, no network, no shelling out to `claude`
cd web && npm test         # 466 tests of the Orbit page's logic (node --test; a few load React, so `npm ci` first)
node bin/test-tree.mjs <tree>      # both suites on a fresh copy of one exact tree (all 40 digits), before it lands
node bin/build-page.mjs <commit>   # web/dist, the page the server serves, from main's tip alone (all 40 digits)
cd web && npm run build    # only in a worktree or a scratch clone, never in the checkout that is served
```

The served page is built by `bin/build-page.mjs` alone. `npm run build` writes to the `web/dist` beside it, so in the served
checkout it would replace the live page: [A page build from a landed commit alone](docs/readme/a-page-build.md).
Before a landing both suites run on the reviewed tree itself: [Tests of an exact tree](docs/readme/tests-of-an-exact-tree.md).

**Each build reloads open pages, once (2026-11-11).** The build gets an id, compiled into
the page as `__BUILD_ID__` and written as `web/dist/build.json` (a plugin in
`web/vite.config.js`), with the commit it was made from ("What is live", above). The Orbit page (`web/src/orbit/buildWatch.js`) reads `/build.json`
at start, whenever it comes back into view and every minute while shown; when the id there
differs from its own, it reloads, but not while the composer has text or files, a message
is still sending (or failed and not yet retried or discarded), or a focused field has
something typed in it: then it looks again every 5 s. It notes the id it reloaded for in
session storage and never reloads twice for one id, so a cached old page can't loop. The
dev server has no id and never reloads. The static handler sends `Cache-Control: no-cache`
on every file outside `assets/` (whose names carry their content's hash), so a reload
fetches the new page. `web/public/sw.js` hands every page opening to the server and keeps
no page, so it never serves an old one ("When JarvisOS can't be reached").

**The channel's end-to-end run is in the lead's repo, and a chat change runs it too
(2026-12-13).** `tests/jarvis-channel/e2e/` there starts the channel's
real process against a copy of this repo's `server/` and `bin/chat-pair` (the store, the
devices, both sockets, the page routes behind the Host check), all under the temp folder
and on a port of its own, never the live server's. The two suites above never see a
change from the channel's side: `chat-pair`'s terminal rule for a code (NEXT.md §86) broke
20 of its 21 scenarios and was merged before anyone ran it. So before a change to `bin/chat-pair`,
the admin or channel socket, pairing, the approvals gate or the exact-command match is
handed over, run it against a copy of the branch:

```bash
# the tracked and staged files as they are on disk (a commit: git archive <commit> server bin/chat-pair | tar -x -C "$S")
S=$(mktemp -d) && git ls-files -z server bin/chat-pair | tar --null -T - -cf - | tar -x -C "$S"
cd <a checkout of the lead's repo>
CCR_SERVER_DIR="$S/server" node --test tests/jarvis-channel/e2e/  # 26 tests: 21 scenarios, 2 event-name guards, 3 harness guards
```

Copy by `git ls-files` or `git archive`, never the folder whole: `server/` in the running
checkout also holds the board, the config and the chat's data, which are not tracked. Use
a development checkout of the lead's repo, never its release worktree (a stray file in the
folder the channel runs from keeps the channel off at the next start). A scenario that
fails because this server's behaviour changed on purpose is fixed there, in the same
hand-over (the lead's repo; say so in the report).

### Run it directly (foreground, for trying it out)

```bash
cd server && node server.mjs
# then open http://127.0.0.1:8322/
```

### Try a change on a scratch server, and stop it by its own pid or port

On a machine where the service already runs, never start a second `server.mjs` to try a
change: it starts the collectors and the notifier, and wants the same ports (8322, and
8323 for OpenTelemetry). Serve the change from a short script of your own instead, on
another port, with the repo's `createHandler` (routes.mjs) on an empty `createCache()`, a
`createTodoStore` on a temp file, and `createStaticHandler` over a build made with
`npx vite build --outDir <scratch>/dist`. The test suites start their own servers in
process, on port 0 or on Unix sockets in temp folders, and close them when they end;
nothing they start outlives a run.

Stop a scratch server in a way that can only reach it, because the service is also a
`node server.mjs` that launchd brings back (and restarts on whatever is on disk):

```bash
# start and stop in one line or one script: keep the pid on the line that started it
node <scratch>/serve.mjs … 8399 & PID=$!; …checks…; kill $PID

# from a later command: by the port it listens on (tcp and LISTEN, or lsof also lists
# every process connected to the port), or by the script's full path
kill $(lsof -ti tcp:8399 -sTCP:LISTEN)
pkill -f "<scratch>/serve.mjs"

# a pid you read yourself: write the number
kill 12345
```

Never stop one by a pattern the service also matches (`pkill -f "node server.mjs"`,
`killall node`), by `lsof -ti :PORT` without `tcp` and `-sTCP:LISTEN`, or by a pid read
from a file at run time (`kill "$(cat x.pid)"`): each can reach the service. Check that
nothing is left with `lsof -nP -i tcp -sTCP:LISTEN`.

### Run it as a background service (launchd)

The repo is public, so what's checked in is `deploy/control-room.plist.example` — a
template with `__HOME__` and `__REPO__` placeholders — not a real plist with this
machine's absolute paths. Generate the real one locally and keep it out of git (the
`.gitignore` already excludes `deploy/*.plist` while keeping `*.plist.example`):

The label in the example is `local.control-room`. It is arbitrary — any reverse-DNS
label works, as long as the filename, the `Label` key and every `launchctl` command
you run agree. Substitute your own below if you prefer.

```bash
LABEL=local.control-room

sed -e "s#__HOME__#$HOME#g" -e "s#__REPO__#$(pwd)#g" \
  deploy/control-room.plist.example > "deploy/$LABEL.plist"

cp "deploy/$LABEL.plist" ~/Library/LaunchAgents/
launchctl load ~/Library/LaunchAgents/"$LABEL".plist
```

The template's `EnvironmentVariables` are `HOME`, `PATH`, since 2026-12-03
`xcrun_nocache=1` (see "Every program the server starts gets `xcrun_nocache=1`") and,
since 2026-12-17, `NODE_OPTIONS` set to an empty string (board 8eade32a). The server adds
`xcrun_nocache` to every program it starts whether the plist has it or not, so a plist
installed earlier still works; to add it there as well, put
`<key>xcrun_nocache</key><string>1</string>` in its `EnvironmentVariables` and load the
job again. The empty `NODE_OPTIONS` is there because `launchctl setenv NODE_OPTIONS …` (a
preload `--require`, say) reaches every job launchd starts after it, and launchd applies a
plist's own values over the domain's, so the empty one keeps such a value from node. A
plist installed earlier needs `<key>NODE_OPTIONS</key><string></string>` added the same
way, and the job loaded again. `server/test/child-process.test.mjs` checks the template's
four keys.

Give it a minute or two — the `usage` collector shells out to `claude` and that call
alone can take up to 90 seconds — then check:

```bash
launchctl list | grep control-room
curl -s http://127.0.0.1:8322/api/dashboard \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print({k: v.get('status') for k,v in d.items() if isinstance(v, dict)})"
```

`usage`, `sessions`, and `crons` should all read `ok`. If any of them says
`unavailable`, check `~/Library/Logs/control-room.log` (both stdout and stderr are
routed there per the plist). **The single most common cause is that `claude` is not on
the launchd service's `PATH`** — launchd services do not inherit your shell's PATH, so
if `claude` lives somewhere non-standard (this machine keeps it in
`~/.local/bin/claude`), the plist's `EnvironmentVariables.PATH` must include that
directory explicitly. The checked-in example already does:

```xml
<key>PATH</key><string>__HOME__/.local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
```

If you installed `claude` somewhere else, add that directory to `PATH` in the plist and
reload the service (`launchctl unload` then `launchctl load` the same path).

**The service restarts itself if it stops answering.** On 2026-10-02 it was found alive
for four days with its collectors still running but no listening socket: every request
hung, the page loaded blank, and nothing was logged. The cause was not identifiable from
the logs. Now the server requests its own `/api/health` every minute; three consecutive
failures, or the listener closing, make it log the reason and exit, and the plist's
`KeepAlive` brings it back within seconds. A `watchdog:` line in the log means this
happened. Every line in the log starts with its UTC time (ISO 8601), the Discord
poster's lines included, so a restart (`control room on …`) or a watchdog exit can be
dated; lines written before 2026-10-19 have no time.

**It also says whether Jarvis can hear** (2026-12-23, `server/lib/channel-health.mjs`).
Asked on this machine, `GET /api/health` answers
`{"ok":true,"channel":{"connected":true,"since":"2026-12-23T12:00:00.000Z","version":"0.4.16"},"server":{"commit":"ab12cd3","startedAt":"2026-12-23T11:59:00.000Z"}}`:

- `connected`: the stream his channel receives your messages on is open now, and its last
  heartbeat is under 45 seconds old. A channel that exits or is killed reads false at once;
  one that hangs with its stream open reads false 45 seconds after its last heartbeat (it
  sends one every 15). This is stricter than the chat page's own "connected", which goes
  by heartbeats.
- `since`: when that state began. Before the first connection, when this server started.
- `version`: the channel's own, or null while it isn't connected or gave no plain one.
- `"channel":null` means it can't say: the chat is off or did not start.
- `server`: the commit this server started on, and when it started. `null` for either means it
  can't say. How to tell from it that an update came back:
  [Did it come back](docs/readme/did-it-come-back.md).

After a restart of this server it reads false until the channel has reconnected, usually
within seconds, about 40 at most once the server answers. So one false is not yet a deaf
Jarvis: ask twice, or look at `since`.

The route needs no login, so anyone else on the tailnet gets `{"ok":true}` and nothing
more, as before: a request with a Host that is not loopback, or with any header a proxy
adds. `jarvis-start --hears-status` (jarvis repo) reads the longer answer; everything else
that asks reads only the status or `"ok":true`.

### Undo a bad board write

Every `PUT /api/todos` replaces `server/todos.json` whole, so a single bad write used to
be enough to lose the board (it happened on 2026-10-07). Now each write first copies the
board it is about to replace into `server/todos-history/` (gitignored) and keeps the
newest 20, so the newest copy is always the board as it was just before the latest write.
Each save makes a copy, so the window is the last 20 saves rather than a span of time: a
busy hour of edits can push yesterday's board out.

```bash
node server/restore-todos.mjs --list                            # newest first: <file>  <n> items
node server/restore-todos.mjs todos-20261017T175800123Z.json    # put that copy back
```

A restore is checked like any other write and keeps the board it replaces first, so it
can be undone the same way. The server needs no restart, and an open page can no longer
write its old list back over the restore (see the next section).

With the done-lane archive on (below), the copy taken just before the first archive move
is kept as `todos-pre-archive-<time>.json`, listed with `pinned` after its item count and
never pruned. Restoring a copy that holds items archived since brings those items back to
the board and takes them out of the archive, so no item is ever in both files. The pinned
copy is the board as it was then, so every item added since would leave the board:
restoring it is refused unless `--force` is added, and the refusal says how many current
items the copy lacks. To bring archived items back without losing anything, use
`node server/restore-todos.mjs --unarchive-all` (below).

The server and `restore-todos.mjs` take the same lock file, `server/todos.json.lock`
(gitignored), around every write of the board and the archive, so they never write at
the same moment: the script waits up to 10 seconds for the server's write. A lock is
written whole to a temp file and linked into place, so it is never seen half written; a
lock left by a process that has stopped, or held over 60 seconds, is broken, and every
break is logged as a `board:` line. The board, its
history copies and a corrupt board set aside are written `0600`, and the folders the
store creates `0700`; a file or folder made before keeps its mode until changed by hand
(the board itself becomes `0600` at its next write).

The two pairing files have copies too, for when one is lost and no device can open the page: `bin/pair-copies`
lists them and puts one back, at a terminal with the server stopped ([Pairing closed over a lost file](docs/readme/pairing-copies.md)).

### Two writers, one board: the revision check

The page used to read the board once and PUT its whole copy on every tap, so a tab left
open on the iPad silently undid every write made since it loaded (Jarvis's included).
Now the board has a revision: a hash of `server/todos.json` as it sits on disk.

- `GET /api/todos` answers with the bare list, as before, plus `ETag: "<revision>"` and
  `Cache-Control: no-store`.
- `PUT /api/todos` with `If-Match: "<revision>"` lands only if the board is still at that
  revision; otherwise it is refused with **409** `{error, revision}` and nothing is
  written. A successful PUT answers with the new `ETag`.
- **A PUT with no `If-Match` still writes**, unconditionally, so a plain curl GET →
  modify → PUT needs no change. Jarvis's `board-write` and the Claude Code mod send the
  `ETag` of their GET back as `If-Match` (the mod since `jos/mod-ifmatch`): on a 409 the
  mod writes nothing, shows the board it re-reads and says "Not saved: the board changed
  elsewhere", and it never retries on its own. The exception is a PUT from a browser (it carries an `Origin` header) with no
  `If-Match`: that can only be a page loaded before this check existed, so it gets
  **428** and writes nothing; the old page then re-reads the board on its own.
- The page sends `If-Match` on every save and sends saves one at a time. On a 409 it
  re-reads the board and says the change was not saved. It also re-reads the board when
  the tab comes back into view and every minute while it is visible.

A script that wants the same protection reads the `ETag` from its GET and sends it back:

```bash
tag=$(curl -sD - -o board.json http://127.0.0.1:8322/api/todos | awk -F': ' 'tolower($1)=="etag"{print $2}' | tr -d '\r')
# … edit board.json …
curl -s -X PUT -H 'Content-Type: application/json' -H "If-Match: $tag" \
  --data-binary @board.json http://127.0.0.1:8322/api/todos   # 409 = someone saved first: GET again
```

The revision is a hash of the file, so it survives a restart, and a restore or a hand
edit of `todos.json` changes it like any other write.

### The board's items

`GET /api/todos` returns, and `PUT /api/todos` takes, a bare JSON list of items:

```json
{ "id": "72e9717d-8d7c-458f-8f90-d92d9f52d693", "text": "Renew the domain", "lane": "idea", "tag": "MAP", "priority": "P1", "due": "2026-10-21" }
```

| Field | Required | Values |
|---|---|---|
| `id` | yes | non-empty text or a number, unique on the board (the page makes a UUID); a write that holds one twice is refused, and `7` and `"7"` count as one (README "Bundles", "One id, one item") |
| `text` | yes | free text (it may be empty) |
| `lane` | yes | `idea`, `doing` or `done` |
| `tag` | no | text of at most 40 characters once trimmed, with none of the shared hidden characters (below), or left out (not `null`); tags that differ only by case are unified on every write |
| `priority` | no | `P0` to `P3`; absent or `null` means none |
| `due` | no | a plain local date `YYYY-MM-DD` (US Eastern, the mini's clock), no time of day; absent, `null` or `""` means none |
| `title` | no | a short label for the card, at most 120 characters; absent or `""` means none. Without one, the Orbit page shows the first sentence of `text`, cut at a word to 72 characters |
| `ask` | no | what waits on the board's owner: `{ "what", "kind", "why", "time", "where", "asked" }`. `what` is 1 to 500 characters, `kind` is `decide`, `do` or `word` ("Waiting on your word", above), `asked` (optional, only with `word`) when he was asked, an ISO 8601 date and time with its offset, at most a minute ahead, `why` (optional) at most 300 characters, `time` (optional) a 24-hour `HH:MM`, `where` (optional) one of `here`, `mini`, `pi` or `web` ("Needs you by place", above), and no other key is taken. `why`, `time` and `where` may be `null` or `""` for none. Absent or `null` means none (Phase 4 of the Orbit plan shows it) |
| `owner` | no | an agent key (lowercase letters, digits and hyphens) that overrides the tag's owner; absent or `""` means none |
| `bundle` | no | literal `true`, or left out (not `false`, not `null`): the item is a bundle the server may offer to the lead when it comes due ("Bundles", above). Setting it, or changing the owner of an item that has it, needs the board's write token |
| `next` | no | `1`, `2` or `3`: what comes next, each number on one item at most (a list with one twice is refused). `null` clears it, and the server takes it off an item that is or becomes done. The Agents card's Now tab lists them ("Up next", above) |
| `doneAt` | no | when the item was finished, kept by the server (below); a writer may send one, as an ISO 8601 date and time with its offset |
| `createdAt` | no | when the item was added, kept by the server (below): an ISO 8601 date and time, or `null` for "unknown" (made before the server began stamping it); never changed once the item is on the board |
| `restoredAt` | no | when the item last came back from the done-lane archive, set by the server only; the archive counts the item's days from it |

The server checks `id`, `text`, `tag`, `lane`, `priority`, `due`, `title`, `ask`, `owner`,
`bundle`, `doneAt`, `createdAt` and `restoredAt` on every write, and refuses an `archivedAt` (only
the archive's items carry one). A bad one (an empty `id`, a `tag` of `null`, an unknown lane,
`P4`, a due date like `10/21` or `2026-02-30`, an `ask` whose `kind` is `maybe`) is refused
with **400** and a message naming the item and the field, and nothing is written. `title`,
`ask.what` and `ask.why` (and an ack's note) may not hold control characters (a newline or
a tab included), the characters that reorder text (U+202A to U+202E and U+2066 to U+2069),
the zero-width space (U+200B), the word joiner (U+2060), the byte-order mark (U+FEFF), the
direction marks (U+200E, U+200F and U+061C) or, since 2026-11-19 (board 32769ce5), the line
and paragraph separators (U+2028, U+2029); `text` may. The joiners U+200C and U+200D are
allowed, since U+200D sits inside combined emoji. A `tag` takes the wider shared set
(`server/lib/hidden-chars.mjs`, the one-line guard's: Unicode's controls, format and
default-ignorable characters, separators and lone surrogates, so also the soft hyphen, tag
characters, variation selectors and Hangul fillers; board e6178bb9), because a chip with
an invisible character can pass for another area ("Vision" and a soft hyphen); no tag on
the live board held one (checked 2026-11-19). Every field is stored and returned exactly as
sent, except `doneAt`, `createdAt` and `restoredAt`; other fields an item carries are kept too.

A board PUT may carry up to **1 MiB**, since every write sends every item still on the
board; every other write keeps the 256 KB limit. The `board` panel reports the
board's size against that cap each minute.

**The board's size (board 4a5bcb4d, 2026-12-16).** Past the cap every save from every
writer fails, so two things keep it off it. The done-lane archive's **size guard** (below)
moves Done items out early whenever the board passes 80%. And the **size alert** comes in
steps: 85% and 95% of the cap while the archive is on (under 85% the guard is the
answer), and 75%, 85% and 95% while it is off. One alert names the highest step reached
(`The board is at 89% of its save limit`, the percent rounded down), keyed by step and
*board day* (`board:size:85:2026-12-16`; a board day starts at 07:00 local, when quiet
hours end), so a step that lasts is told again each morning, and a fall back to a lower
step the same day is not told (the higher step carries the lower ones' keys, `covers`).
It goes to ntfy (`Board nearly full`, no number), `#pepper` and, as an event, the lead
("Events" above). Before this the alert had one key, `board:size`, at 75%: it was told
once, on 2026-11-28, and never again while the board stayed over 75%, through 99.9% on
2026-12-03 (588 bytes under the cap when the archive's first move ran) and 97.8% on
2026-12-06; and the lead never heard of it.

The size is the list's as a writer sends it, compact JSON, which is what the cap
measures (`bodySize` in `server/todos.mjs`; board d057ed73, 2026-12-06). The file on
disk is the same list written with indents, some 6% longer, and until then the panel
measured the file: on 2026-12-05 the alert said 102% of a cap the board still fitted
under (file 1,073,372 bytes, body 1,010,607 of 1,048,576: 96%).

`doneAt` is worked out against the board each write replaces: an item that enters Done
without one gets the write's time; an item still in Done that arrives without one gets its
old value back, so a writer that rebuilds its items can't wipe it; and an item outside Done
never carries one, so reopening an item drops it. A restore follows the same rules. Items
finished before 2026-10-21 have none and keep having none while they stay in Done; the
Orbit page lists them after the dated ones. Because the server may add a `doneAt`, the
answer to a PUT can differ from what was sent, and its `ETag` is the revision of what was
written.

`createdAt` (board 17924110) is worked out the same way, against the board each write
replaces: an item already on it keeps the `createdAt` it had there, whatever the writer
sends (so an edit, or a writer that rebuilds its items, never changes it); an item that
was on it with no `createdAt` at all was made before the field existed and gets `null`,
"unknown", which it keeps (the first save after the change backfills every such item; no
date is ever guessed); and an item new to the board gets the write's time, unless it
brings a `createdAt` of its own (an instant or `null`), as an item restored from
`todos-history/` or brought back from the archive does. A restore from `todos-history/`
marks an item it brings with none as unknown, not as made at the restore. A `createdAt`
that is neither an instant nor `null` is a 400. Readers (the morning brief nagging about
old P1s, say) treat `null` and a missing key alike: unknown. The Orbit page shows it on an
opened card as `Added Wed 11-05`, or `Added before dates were kept`.

### The done-lane archive (board 17924110; built 2026-11-25, off by default; on in the live config since 2026-12-03; size guard 2026-12-16)

Every PUT carries every item, Done included, and Done only grows: on 2026-11-25 the board
was 632 KB of the 1 MiB save limit (60%), 64% of it Done items, growing about 16 KB a day.
Past the limit every save from every writer fails with a 413. With the archive on, the
server moves Done items finished at least N days ago out of `server/todos.json` into
`server/data/todos-archive.json` (gitignored with the rest of `server/data/`, written
`0600`), so the save body shrinks and stays small, and moves more, sooner, while the board
is over 80% of the limit (the size guard, below). Nothing is ever deleted: each item is
in exactly one of the two files, an archived item stays readable and can be brought back.
The Done lane on the page shows its newest eight either way; what changes is its count.

Turn it on in `server/config.json` and restart; it is off without the block, or with
`null`:

```json
"board": { "archiveDays": 14 }
```

`archiveDays` is a whole number from 1 to 365; anything else logs a `config:` line and
leaves it off. At start the log says `board: the done-lane archive is on: ...` or `... is
off`.

- **When it moves.** Two minutes after a start, then hourly. An item's days are counted
  from its `doneAt`, or from its `restoredAt` if it came back from the archive later. A
  Done item with no `doneAt` has been in Done since before the server stamped one
  (2026-10-21), so it counts from the end of 2026-10-21, the latest it can have been
  finished; its `doneAt` stays absent in the archive. Each move logs one line with counts
  and sizes only (`board: archived 12 done items finished 14 or more days ago (board file
  632 KB -> 498 KB; the archive holds 170)`), and a failure once per failing spell.
- **The size guard** (board 4a5bcb4d, 2026-12-16). The day rule alone can't keep the board
  under its cap: Done items carry their outcome text, a busy day closes 50 or more of them
  (94 KB on 2026-12-16), and 14 days of that plus the open items is close to the whole
  cap. So each move also measures what would stay, and while that is over **80%** of the
  cap it moves more Done items, oldest finished first (by the same clock: the later of
  `doneAt` and `restoredAt`), until the board is at **70%** or under. It never takes an
  open item, nor a Done item finished or brought back less than a day ago, so today's work
  stays in Done. It runs only while the archive is on, on the same timer, lock and quiet
  window. Its move logs one line that says the early items apart:
  `board: archived 3 done items finished 7 or more days ago, and 40 more finished less than
  7 days ago, because the board was at 83% of its save limit (now 69%) (board file ...)`,
  and the panel's last run carries `early`. A bring-back of one item stays possible
  (the guard keeps the board under 80%; a bring-back needs it under the cap less 128 KB,
  87.5%), and a brought-back item counts from its return, so the guard takes it again
  only a day later and only if the board is still over 80%. What the guard can't move is
  the open lanes: when they alone are past 80%, the size alert (above) tells the lead.
- **Under the board's lock and revision.** The move runs in the same queue as every PUT,
  restore and bring-back, so it never interleaves with a save, and it is an ordinary
  write of the board: it keeps a copy in `todos-history/` first and changes the `ETag`.
  A writer holding the old `ETag` (a tab, the mod, `board-write`) gets the usual 409 and
  re-reads; its re-read has no archived items, so a GET-modify-PUT never sees them as
  dropped. It waits for the board to have been quiet two minutes, so it never lands
  between a writer's PUT and the GET that checks it.
- **A stale copy can't bring archived items back.** A PUT with no `If-Match` that carries
  an id now in the archive (a copy read before the move) is refused with **409**
  `{ error, archived: [ids], revision }` and nothing is written. A PUT that only adds new
  items is never refused for the archive, and an archive file that can't be read never
  blocks a save (the move itself then refuses to run, and says so in the log).
- **Before the first move** the whole board is copied to
  `todos-history/todos-pre-archive-<time>.json`, which is never pruned, so the board as it
  was before any archiving can always be put back (above).
- **Reading it:** `GET /api/todos/archive?offset=0&limit=50` answers a page of it,
  newest finished first: `{ "days": 14, "total": 170, "offset": 0, "items": [ ... ] }`
  (`days` is `null` when the archive is off; `limit` is 1 to 200, 50 by default), each
  item as it left the board plus its `archivedAt`. With `&id=<id>`, only the copies of that
  one item, which is how a board address whose item was archived still shows it. On the Orbit page, the Done lane's
  **Show archived** opens the archive under the lanes, 20 at a time (**Show 20 more of
  170**; if the archive changed in between, it reads again from the start), each card with
  its finished and archived dates. A file that can't be read is
  answered in fixed words (`the board's archive could not be read; the server log says
  why`), the detail only in the log.
- **Bringing an item back:** `POST /api/todos/archive/restore` with
  `{ "ids": ["<id>", ...] }` (1 to 50 ids; the board's write guards: same origin, JSON)
  puts each back on the board as it was, in Done, stamped `restoredAt`, and takes it out of
  the archive. It answers like a PUT: the board as written, with its new `ETag`. An id the
  archive doesn't hold is a 404, one already on the board a 409, a board that can't be
  read a 500, and a bring-back that would leave the board within 128 KB of the save limit
  a 409 that says so; in each case nothing is written. An edit made on the page while a
  Bring back is on its way is not sent, and the page says so, as for any stale edit. On the page it is the archived card's **Bring back to Done**, and the item then
  opens in the box at the top of the Board tab (it keeps its old `doneAt`, so it would
  otherwise sit below the eight the Done lane shows).
- **The `board` panel** in `/api/dashboard` carries `archive`: on or off, its days, the
  archive's item count and bytes (kept in memory and read again only when the file
  changes), and the last run (moved, held, or `failed: true`, never the error's words:
  those go to the log). Past 10 MB, each move also logs the archive's size.
- **Instants from the future are refused.** A `createdAt`, `restoredAt` or `doneAt` more
  than 5 minutes ahead of the server's clock is a 400 (one already on the board as it is
  still saves): a far-future `doneAt` would keep an item off the archive for ever.
- **Before turning it on or changing its days**, `node server/archive-preview.mjs --days 14`
  prints what a move would take, what the size guard would add (a line of its own, only
  when it would act), and the save body before and after, as counts and sizes only, and
  writes nothing (`--file` reads a copy instead of `server/todos.json`). On the live board
  of 2026-12-16 (915 KB, 89%): `--days 14` moves 4, and the guard 294 more (to 70%);
  `--days 7` moves 425 (to 56%), and the guard nothing.
- **Turning it off and putting everything back.** `archiveDays: null` and a restart stop
  new moves; what is archived stays archived and readable. Then
  `node server/restore-todos.mjs --unarchive-all` merges every archived item into the
  board as it is now, so nothing added or changed since is lost: each comes back as it
  was, stamped `restoredAt`, at the end of the board, and the archive is left empty (an
  item already on the board keeps the board's copy; one whose id the board holds written
  another way, `7` beside `"7"`, stays in the archive and the command says so, for a
  hand fix). It takes the shared lock, so it is
  safe with the server running, and it is refused (writing nothing) if the board would
  then be within 128 KB of the save limit: raise the limit first in that case. Restoring
  the pinned pre-archive copy instead (`--force`) would drop every item added since.

How the page shows `due`: a chip on the card reads `Due today`, `Due tomorrow` or
`Due Wed 10-21` (the year is added when it is not this year). Once the date has passed it
reads `Overdue Thu 10-15` and is marked overdue; due within 2 days it is marked soon; on a
done item it is plain. "Today" is the viewer's date, re-checked every minute. Opening a
card shows a native date input and, when a date is set, a Clear button; the Board tab's
**New item** form has the same optional Due field (with a title, a tag, details, a
priority and a lane). Its Area list offers the tags in use and, last, **Other…**, which
opens a box for a new tag: checked as the server checks one (at most 40 characters, none
of the shared hidden characters, the page's copy being `HIDDEN_CHAR` in
`web/src/lib/orbit/markdown.js`, held to the server's at every code point by
`server/test/board-new-tag.test.mjs`) before Add is allowed, and a name that matches a tag in
use in another case says it joins that tag. When no date is picked the page writes no `due` key at all, and an
item whose date is left alone keeps what it had (even `""`). **Sort: Priority / Due** is
a per-viewer choice kept in `localStorage` (`ccr.orbit.sortBy`): with Due on, each lane
lists its dated items first, soonest first, then the rest in the usual priority order.
The page has no delete (the Orbit plan's decision 6: a dead item moves to Done); the
mod's To-dos tab still has one, behind a confirmation.

### Remote access

The service binds to `127.0.0.1` only (see `server.mjs`) — it never listens on the
LAN interface, and nothing below changes that. Both routes described here reach it by
proxying to that loopback address from somewhere else; there is no second listener to
lock down separately.

#### Recommended: Tailscale Serve

If the host is already on a [Tailscale](https://tailscale.com) tailnet, this is the
lowest-effort and lowest-risk path — no extra process, no separate config file, and
nothing to review for breaking an unrelated production tunnel.

```bash
tailscale serve --bg --http=80 8322
```

This tells `tailscaled` (already running on the host for the tailnet connection) to
proxy port 80 to `127.0.0.1:8322` **for tailnet traffic only**. What that does and does
not expose:

- Reachable at `http://<mini-hostname>.<tailnet>.ts.net/` from any device that is on
  the same tailnet, from anywhere — no VPN client config, no port forwarding.
- **Not** reachable from the LAN. The server still only binds `127.0.0.1`; a device on
  the same Wi-Fi that isn't on the tailnet gets connection refused, verified live.
- Traffic rides the tailnet's WireGuard tunnel, which is encrypted end-to-end between
  devices regardless of what's inside it.

**The inside-the-tunnel leg is plain HTTP, not HTTPS**, because `--http=80` is what
works without first turning on HTTPS certificates for the tailnet (`tailscale cert`
requires `CertDomains` to be enabled in the admin console's DNS settings, which is off
by default). The WireGuard encryption still applies — this is "encrypted transport,
unencrypted inside it," not "unencrypted." One concrete consequence: the browser
considers a plain-HTTP tailnet page a non-secure context, so `crypto.randomUUID()` is
unavailable there and the to-do board's id generator falls back to a non-crypto
alternative (see `newId` in `web/src/orbit/useBoard.js`) — that fallback is
correct and this is exactly the scenario it exists for.

**Upgrade path to a real cert and `https://`:** enable HTTPS certificates for the
tailnet in the Tailscale admin console (DNS settings → HTTPS Certificates), then
re-run:

```bash
tailscale serve --bg 8322
```

(omitting `--http=80` lets it default to serving HTTPS with a real cert on 443). This
also restores a secure context, so the `crypto.randomUUID()` fallback above stops being
exercised.

**To turn it off:**

```bash
tailscale serve --http=80 off
```

#### When JarvisOS can't be reached (built 2026-12-22, page only)

Opening the page while the server restarts, or with Tailscale off, shows one plain screen
in place of a blank page or the browser's error: "JarvisOS isn't answering. It may be
updating, or the connection is slow. Trying again." Under it stands what may still work: the Claude app, and Termius with Tailscale on, if the Mac
is on and logged in. JarvisOS opens by itself, at the address and tab that were being opened. After a
minute it adds "Check that Tailscale is on." and **Bring Jarvis Back**, a claude.ai page that
needs the internet but not this server. The screen can't tell an update from Tailscale being off, so it says "may".

It is `web/public/offline.html`, `offline.js` and `offline.css`, kept on the device and shown
by the service worker (`sw.js`). It holds no data and names no host. It needs `https`, as
pushes do, and a device has it from its first opening of a build that carries it.
During a fire drill it also says what to do meanwhile, from two times the page kept on the device
("Fire drill", under Push notifications): the one thing it reads from the browser's storage. It writes nothing there.

**What the worker answers, and what it never does**

- **Only page openings, and only when no server answered.** Every opening goes to the server
  first. The screen comes when the network fails, when nothing answers for eight seconds (below), or on the bare 502 that Tailscale Serve
  sends for a server that is down: a 502 without the policy header that every answer
  of this server's own carries (`setBaseHeaders`). An error from the server itself passes through.
- **Never the app, its assets or `/api`:** those requests are left to the browser. A page that is
  already open works, and fails, as before.
- **Only the exact screen is kept.** The worker holds the SHA-256 of the three files and
  neither keeps nor shows any other bytes. That matters because the server
  answers a missing file with the app's own page. If one of the three is missing or broken, the
  browser's own error shows, as with no worker, and the next opening that reaches the server mends it.
- **Its headers are written in the worker** (`SCREEN_POLICY`, `SCREEN_TYPES`), so a copy kept long ago can't carry
  old ones. A test holds them equal to what the server sends.
- **A browser store that never answers** (Cache Storage) holds up nothing for more than a few seconds: not a page
  opening, not a new worker.
- **A new worker never leaves a device without a screen it had.** Taking over deletes the older worker's screen, so if the new one can't fetch its own three files its install fails: the older worker stays, with its screen, and the browser tries
  again at the next opening. The page is the new one all the same. A device with no whole screen gets the new worker at once, and so does every device with the way back below.
- After changing one of the three files, put its new hash in `SCREEN_FILES`; the test prints it.

**The screen** asks for `/build.json` at once, every 5 s in the first minute and every 15 s after it, only while in
view, and at once when it comes back into view or the network returns. Once the server itself answers, whatever it answers, it loads the
address again. A 404 is a page build being written, so it waits for the next try.

It reloads **once**. If that brings the screen back, the server went away again, or the worker can't reach a
server that the page can. From then on the screen starts JarvisOS where it is: with its own requests, which the worker leaves alone, it
fetches the page afresh, adds the page's style and script, and takes itself away only when both have loaded (`startHere` in
`offline.js`). So it never goes round, the address, the tab and Back stay as they were, and a server that drops out half-way
leaves the screen there, trying on, with the help after its minute. After two minutes, with the server answering, it does load the address afresh if a style or a script
hangs, or if the page has another shape than it knows how to start (a later build's, met by an older screen): then every two minutes at most. It needs the app to be one script
and `index.html` to be one `#root`; a test fails if either changes.

**The way back.** Set `SCREEN_ON` to `false` in `web/public/sw.js` and build the page; no restart.
The new worker has no fetch handler, takes over at once and deletes the kept screen.
Reverting the commit works too, but leaves the three small files behind, unused.
Either reaches a device a few seconds after its next opening with the server up; the browser
looks for a new worker by itself, even when the one it has answers every page wrongly. Last
resort for one iPhone: delete the home-screen app and add it again, then pair it and turn notifications on again.

**A device with an older worker** sees what it saw before, until it has opened JarvisOS once.
Its pushes are the same under either worker: same registration, subscription and permission.

**A server that never answers:** a Mac that is off or asleep neither answers nor refuses, so no request fails until the browser gives up.
The screen then comes after **8 seconds** (60 until 2027-01-01). Before that the page stays blank. At 3 s without the first line of the page the worker asks for
`/build.json` beside it. If neither has brought an answer of the server's own 5 s later, the screen comes. If the small file is answered, whatever the answer, the
server is only slow, and the page is waited for as long as the browser will. Once the first line of the page is there nothing limits the rest. Only page openings
are counted, never a file, an upload, the event stream, `/api` or a push. Why not sooner: the first word of a phone that is waking may be lost on the way,
and Tailscale's WireGuard says it again after 5 to 5.33 s.

**A slow line gets the screen for a moment, and JarvisOS after it.** Three things see to that:

- **Each of the screen's questions is open for 30 s, and the next goes out beside it,** so an answer that takes longer than the pause still counts.
- **The opening right after an answer is waited for 60 seconds.** The page tells the worker before it loads again (`server-answered`; `buildWatch.js` does too, for a new
  build) and loads once the worker has noted it, or after a second; the screen stays in view until the page's first line is there. Why not longer: after 70 s WebKit stops waiting for the worker and opens the page without it,
  which ends in the browser's own error (read in its source, not tried).
- **If the worker has forgotten that,** the screen comes once more and starts JarvisOS where it is, as above.

**An alert that says what is wrong** opens an address of its own, and the worker answers that from the kept screen at once:
[docs/readme/when-jarvisos-is-down.md](docs/readme/when-jarvisos-is-down.md). The Pi sends them, from a pack this server makes for it, once `piPack` is on:
[docs/readme/a-pack-for-the-pi.md](docs/readme/a-pack-for-the-pi.md).

Tests: `web/test/orbit-unreachable.test.js`.

#### Alternative: Cloudflare Tunnel + Access

Use this instead when a device that needs access can't run Tailscale — Tailscale Serve
above is the plan for everything else.

**This step is documented here, not automated, and intentionally not applied by any
script in this repo.** The dashboard is meant to ride an existing `cloudflared` tunnel
that's already serving other traffic on the host — adding a route to a live tunnel
config is the kind of change that should be reviewed and applied by hand, not run
unattended, especially since a mistake there can take down whatever else that tunnel
serves.

To expose the dashboard through Cloudflare Tunnel + Access:

1. Add a hostname to the **existing** tunnel's config (do not create a second tunnel) —
   in the tunnel's `config.yml`, add an ingress rule pointing at this service before the
   catch-all `service: http_status:404` rule:

   ```yaml
   ingress:
     - hostname: control-room.<your-domain>
       service: http://127.0.0.1:8322
     # ...existing rules above this line...
     - service: http_status:404
   ```

2. Restart the tunnel service so it picks up the new route:

   ```bash
   # substitute your own cloudflared service label — `launchctl list | grep cloudflared`
   launchctl kickstart -k gui/$(id -u)/<your-cloudflared-label>
   ```

3. **In the Cloudflare dashboard**, add a Zero Trust Access policy for that hostname
   *before* testing it from outside the LAN. This is not optional: without an Access
   policy the hostname is public the moment the tunnel route exists, and this dashboard
   shows account usage, project names, and spend figures.

4. Verify from a device off the LAN that the hostname prompts for Access
   authentication first, and only renders the dashboard after that succeeds.

Two things the Host check asks of such a route (Security, "The Host check"): the public
hostname goes in config's `allowedHosts`, since `cloudflared` passes it on as the
request's `Host`; and the route must never be told to send the loopback name instead
(`httpHostHeader: 127.0.0.1:8322`), because a loopback `Host` beside Cloudflare's own
headers is exactly what the server takes for a tunnel aimed at its port: a 421 under
`hostCheck: "enforce"`, and an alert.

## Configuration

Real configuration lives in `server/config.json`, which is gitignored because it holds
personal figures (spend, plan pricing). `server/config.example.json` is the checked-in
template — copy it to `server/config.json` and fill in real values before running the
server for the first time (if it's missing, the server falls back to the built-in
defaults shown below rather than failing to start). If it is there but can't be read or
parsed, the page says only `config.json could not be read; the service log says why`, and
the log line (`config: …`) has the error: a parse error quotes the file around the fault,
and that must not reach every device on the tailnet.

| Field | Type | Meaning |
|---|---|---|
| `warnThreshold` | number, default `85` | Percent at which any limit bar, and credits spend, turn accent-colored and produce an alert-bar line. Also drives the "70% of threshold" mid heat tier. It does not move the limit warnings' steps (80% and 95% of the session, 90% of a week), which are what is pushed for those limits. |
| `limitWarnings` | object, optional | `limitWarnings.sessionPush`: which of the session limit's lines ring a device. `"full"`, the default, only the full line; `"all"` also the steps at 80% and at 95%, and the line that the session is projected to run out; `"none"` none. Any other value counts as `"all"`. The lead's events, the feed, the alert bar and the weekly limits are the same for each (see "Limit warnings"). Read at start. |
| `showAlertBanner` | bool, default `true` | Whether the alert bar renders at all. Alerts themselves are always computed; this only controls whether they're shown. |
| `allowedHosts` | list of strings, optional | The host names this server answers to besides `127.0.0.1:<port>` and `localhost:<port>`: the Tailscale Serve name (`<mini-hostname>.<tailnet>.ts.net`, which the proxy passes through as the request's `Host`). A name without a port also matches its `:80` and `:443` spellings. See "The Host check" under Security. |
| `push` | object, optional | `push.subject`: the `mailto:` address the chat's Web Push names in its VAPID JWT (see "The chat with the lead agent", Notifications). Without it, or without the VAPID key in the Keychain (`bin/vapid-keygen`), a `push:` line at start and no notifications. `push.countedDevices`, optional, and not needed once the phone was counted on the page (Count this iPhone, in Chat's settings): the id of the owner's phone alone, never the iPad's (`bin/chat-pair --devices`), counted when another program asks whether he was reached (see "Project alerts"). With neither, none is counted. An entry that isn't an id is left out with a `config:` line. Read at start. |
| `chat` | object, optional | Turns the chat on (see "The chat with the lead agent"), only with `chat.login` set and `hostCheck` `"enforce"`; otherwise a `config:` line and the chat stays off. `chat.login` is the owner's tailnet login, which every chat request's `Tailscale-User-Login` header (the pairing routes' too) must match. `chat.channelServer` is the absolute path of the released channel's `server.mjs` (`…/jarvis-local/plugins/jarvis-channel/server.mjs`), for the restart check; unset, a `config:` line, and every hello after a bye is refused. The approvals keys (`approvals`, `approvalsRules` `"guarded"` or `"parity"`, `approvalsHidden` `"deny"` or `"allow"`, `approvalsBash`, `approvalsBashCommands`, `approvalsWriteFolders`, `approvalsWriteProtected`, `approvalsDenyOnly`) are in "Approvals as buttons". |
| `chat.shortcuts` | bool, default `false` | Turns on Shortcut keys (see "Shortcut keys"): the `/api/shortcut/*` routes and the section in the Chat tab's settings. Only with the chat on. Anything but `true` or `false` is a `config:` line, and off. |
| `chat.shortcutHeic` | `"refuse"` (default) or `"convert"` | What happens to a HEIC photo shared through a Shortcut, or uploaded from the page by a browser that can't read one (see "Shortcut keys"): refused in words that say what to do (for a share, Most Compatible; the Shortcut's own Convert Image step is what normally makes a photo a JPEG), or made a JPEG on this machine with `/usr/bin/sips`, which runs an image decoder on outside bytes with no sandbox. Anything else is a `config:` line, and refuses. The start logs which: `shortcuts: a shared HEIC photo is …`. |
| `chat.speech` | object, optional | Turns on read aloud in the Mac's own voice (see "Read aloud in the Mac's own voice"): `GET /api/chat/speech/<message id>`, rendered here by `/usr/bin/say`; This morning's Listen uses it too. `chat.speech.voice` is the voice's name as `say -v ?` lists it (default `"Evan (Enhanced)"`); `chat.speech.fallback` an optional stand-in while that one is not installed. Only with the chat on. Absent, `null` or `false` is off; anything else that isn't such an object, or a name with characters no voice has, is a `config:` line, and off. Off at a start, the audio cached by an earlier run (`~/.local/state/jarvis-os/speech-cache/`) is removed. The file `~/.local/state/jarvis-os/speech-off` turns it off without a restart (the cache then stays, and ages out). |
| `chat.voice` | `true` or object, optional | Turns on voice notes (see "Voice notes: talk, read, send"): the page records, the Mac transcribes with `tools/voice-helper/build/jos-transcribe` (built by `bin/build-voice-helper`) under `sandbox-exec`. `true` uses the built-in word list; `{ "words": [...] }` replaces it (at most 50 words or names the engine should expect, 40 characters each, letters, digits, spaces and `& ' . -`). Only with the chat on. Absent, `null` or `false` is off; anything else is a `config:` line, and off. On but with the helper not built, or the file `~/.local/state/jarvis-os/voice-off` there, the page shows no microphone. |
| `events` | object, optional | Events for the lead (see "Events"), on whenever the chat is: `events.sources` is the event socket's allowlist (`{ "<name>": { "title", "failure" } }`, empty by default, so every post is refused), `events.excludeKeys` lists alert keys never to make an event from, `events.triagePerDay` (0 to 200, default 10) the daily triage budget. A bad entry is a `config:` line and is left out. |
| `proactive` | object, optional | The proactive check (see "The proactive check"): `{ "enabled": true }` turns it on; absent is `unset`, `false` is off. Anything else is a `config:` line and off; another key is a `config:` line and ignored. `"idle": { "enabled": true, "quietHours": true }` turns the idle wake-up on (off without it); `quietHours: false` lets it go from 23:00 to 07:00 too. The rules' numbers are constants, not config. |
| `recover` | object, optional | Restart Jarvis from the page (see "Restart Jarvis from the page"): `{ "enabled": true }` turns it on; absent is `unset`, `false` is off. Anything else is a `config:` line and off; another key is a `config:` line and ignored. Only with the chat on. What runs is fixed in code, never config. The file `~/.local/state/jarvis-os/recover-off` turns it off without a restart. |
| `otel` | object, optional | Usage by agent from OpenTelemetry (see "Usage by agent from OpenTelemetry"): `{ "enabled": true }` opens the receiver on `127.0.0.1`; `port` (default `8323`, 1024 to 65535, not the dashboard's own) moves it. Absent is `unset`; `false` is off. A bad port, or `enabled` that isn't true or false, is a `config:` line and off; another key is a `config:` line and ignored. The start logs `otel: listening on 127.0.0.1:<port> …` or `otel: off …`. |
| `piPack` | object, optional | A pack of finished alerts for the Pi, which sends them to the owner's iPhone while this Mac is off (see [A pack for the Pi](docs/readme/a-pack-for-the-pi.md)): `{ "enabled": true }` makes it, on a Unix socket of its own. Without `"enabled": true` there is no socket; a value that is no object, or an `enabled` that isn't true or false, also gives a `config:` line; another key is a `config:` line and ignored. Only with the chat on. Read at start; the log says `pi pack: on, socket at …` or `pi pack: off`. |
| `reviewQueue` | object, optional | Post drafts in Needs you (see "Post drafts in Needs you"): `{ "dir", "reviewUrl", "owner" }`. `dir` is the absolute path of the drafts folder, the one that holds `pending/` and `held/`; `reviewUrl` the review page's `https` address, with no user, password, query or fragment; `owner`, optional, the roster key whose avatar the cards show. Absent is off. A bad `dir` or `reviewUrl` is a `config:` line (which quotes neither) and off; a bad `owner` costs only the owner. Read at start, and the address reaches only a paired device. The start logs `review queue: on …` or `review queue: off`. |
| `papers` | object, optional | The Files in the Feed tab (see "Files in the Feed tab"): `{ "folders": [{ "name", "dir" }] }`, at most 8. Only the folders named here are read, `.md` files at their top level only, for a paired device only. Absent is off. A bad entry is a `config:` line (which quotes nothing) and left out. Read at start. |
| `storyQuestion` | object, optional | The question of the day (see "Question of the day"): `{ "queue": "/absolute/path/questions.json" }`, the list of questions, which is only read. Only with the chat on. Absent is off. Anything else is a `config:` line (which quotes nothing) and off. With it set, the Switches' "Question of the day" row pauses it and turns it on again with no restart (see "Switches"). Read at start. |
| `repush` | object, optional | Re-sends of pushes nobody opened (see "Re-sends of pushes nobody opened"): `{ "enabled": true }` is the default of their row in Switches (see "Switches"), which turns them on and off with no restart, only with push on; absent or `false` is off until that row says on. `kinds` (optional) is a list of `approval`, `chat`, `alert`, all three when left out. `enabled` that isn't true or false, or a bad `kinds`, is a `config:` line and off; another key is a `config:` line and ignored. With config off and the row on, all three kinds are re-sent. The start logs `repush: on; …` or `repush: off (…)`. |
| `approvalReminders` | object, optional | What quiet hours do to an approval card's reminder (see "Approval cards left waiting", "At night"): the default of the Switches' night row (see "Switches"), which changes it with no restart. `{ "night": "hold" }` (the default, also when absent) holds it to 07:00, `"awake"` sends it while a device that takes pushes used JarvisOS in the last 30 minutes, `"always"` sends it at its time; the sixth always waits for 07:00. Any other value, or a non-object, is a `config:` line and `hold`; another key is a `config:` line and ignored. The start logs `approval-wait: reminders in quiet hours: …`. |
| `release` | object, optional | A release of the lead's programs started from the page (see "Release from the phone"): `{ "enabled": true }` is the default of its row in Switches (see "Switches"), which turns it on and off with no restart; absent is off. Anything else is a `config:` line and off; another key is a `config:` line and ignored. The start logs `release: releases from the page are …`. |
| `ingest` | no longer read | It chose whether the TCP port still took `POST /api/ingest/needs-you` during the move to the ingest socket; that route is gone (see "What the ingest endpoints require"). A copy left in config is ignored with one `config:` line at the start, whatever it holds. Keep `{ "tcp": "off" }` until at least 2026-12-18 as a rollback guard (code from before the removal reads no key as `"legacy"`), then delete it (see "What the ingest endpoints require"). |
| `hostCheck` | `"log"` \| `"enforce"`, default `"log"` | What happens to a request whose `Host` is not on that list: `log` writes one `host:` line per distinct value (the first 20) and serves it; `enforce` refuses it with 421. Run a day on `log`, read the lines, then switch. Any other value is logged as a `config:` problem and **enforces**, so a typo never leaves the check off. |
| `plan.price` | string, optional | Plan price, shown as free text (e.g. `"$200 / month"`). Hand-entered — no API exposes it. Omit the field and the price line simply doesn't render; it is never invented. |
| `plan.renews` | ISO date string, optional | An **anchor** renewal date, not necessarily the next one — the server rolls it forward to the next occurrence on or after today (see note below) and that resolved date drives both the RENEWS cell and the "Billing cycle · N days left" note. Hand-entered. |
| `plan.cycle` | `"monthly"` \| `"30d"`, default `"monthly"` | How the anchor rolls forward. `"monthly"` repeats on the same day-of-month (clamped at short months: a 31st anchor becomes the 30th in April, the 28th/29th in February) — this is how Anthropic actually bills. `"30d"` advances in fixed 30-day blocks instead. Change this in one place if the billing model turns out not to be monthly. |
| `plan.seats` | string, optional | Free-text seats line (e.g. `"1 · none"`). Hand-entered — nothing exposes it. |
| `credits.balance` | number | Current credit balance shown in the Credits panel. |
| `credits.spent` | number | Amount spent this cycle; combined with `monthlyLimit` to drive the spend bar and its heat color. |
| `credits.monthlyLimit` | number | Denominator for the spend bar. The printed percent can exceed 100%; the bar fill itself clamps at 100%. |
| `credits.resetsOn` | ISO date string | Shown in the Credits panel's two-cell grid. |
| `credits.promoAmount` | number | Promotional credit amount, if any. |
| `credits.promoExpiresOn` | ISO date string | Drives an alert-bar line when within 30 days of expiring. |
| `credits.updatedAt` | ISO date string | When the credits figures were last hand-updated. The staleness line switches to the accent color past 7 days old, and an alert fires past 14 days old. |

### The roster, the job names and the avatars (the Orbit page)

| Field | Type | Meaning |
|---|---|---|
| `roster.agents` | list of `{ "key", "name" }` | The agents, in order. A key is lowercase letters, digits and hyphens, at most 40. The first agent is the lead: the header names it, and the Board tab names it as the board's other writer. The order picks each agent's colour. |
| `roster.tagOwners` | object, tag → key | Whose area each board tag is. Tags match without regard to case, and a key that isn't on the roster is left out. |
| `roster.reviewers` | list of keys, optional | The review agents (board 1defcada). A live run of one is a review, never a build, for the idle wake-up's count ("The idle wake-up"). Each key must be on the roster and not the lead's; anything else is a `config:` line and left out. Absent or empty: every roster agent's run but the lead's counts as a build, a review too, and the proactive start line says so. Read at start, never sent to the page. |
| `roster.avatarDir` | absolute path | A folder of `<key>.png` pictures, served at `/avatars/<key>.png`. |
| `jobs` | object, launchd label → `{ "name", "owner" }` | Names for Next 24 hours and the health strip's Jobs list, and (with `owner`, optional) whose colour the job's dot takes. |

A bad entry is left out and named once in the service log at startup (`config: …`).

### The health strip (the Orbit page)

| Field | Type | Meaning |
|---|---|---|
| `health.jobStatus` | absolute path | The job-status program, a Python script, run every minute as `<CLT>/python3 -I <path> --json --only jobs`, with 20 s for the whole call and then SIGKILL. It and the package it imports must pass the program check below. Without it, Jobs reads "not set up" and the KeepAlive jobs "unknown". |
| `health.services` | list | The service chips, in order after Jobs. Each has a `kind`, a `name` (the chip's word, unique, at most 40 characters) and an optional `about` line (at most 120) for its details. |
| … `kind: "session"` | `session`, `launcher` | `session`: the name the lead's session was started with (`claude -n <name>`, no spaces). `launcher`, optional: the label of the job that starts it, shown as a detail. |
| … `kind: "self"` | `label` | This server's own launchd label. |
| … `kind: "launchd"` | `label` | A KeepAlive job's label. |
| … `kind: "pi"` | `stateFile`, `log`, `watchJob` | The NAS watch's state file and log (absolute paths), and its job's label. |

At most one `session`, one `self` and one `pi`. A bad entry is left out and named once in
the service log at startup, as above. The labels a service chip names (and the
launcher's) are left out of the Jobs list. None of this block reaches the page.

### Self-healing loops (config's `heal`)

| Field | Type | Meaning |
|---|---|---|
| `heal.enabled` | `true` or `false` | Off unless exactly `true`. |
| `heal.targets` | object | The jobs a loop may heal, by an id of your choosing (lower case, digits and `-`, at most 40): `{ "nas-mount": { "label": "com.example.nas-mount", "actions": ["mark-quiet"] } }`. `label` is the job's launchd label; `actions` lists the catalog actions allowed for it: `mark-quiet` (loop 1), and for loop 2 `rerun-job` (the card offers Run it now) and `ack-until-next-run` (the card offers the ack). A job not listed is never read or healed. A target listing `restart-control-room` (loop 3: Restart it, `launchctl kickstart -k`) is this server's own job, a `self` target: `{ "control-room": { "label": "com.example.control-room", "actions": ["restart-control-room"] } }`. It may list no other action, only one target may be one, and its label must be the one launchd runs this server as (`XPC_SERVICE_NAME`), or no card is made. |
| `heal.missedRuns` | absolute path | The machine's `missed-runs` (loop 2's detector). Checked at start like job-status (owned by this user, nobody else can write it or a folder above it); a path that fails is left out and logged, and loop 2 makes no cards. |
| `heal.off` | list | Catalog actions turned off, each by id (`mark-quiet`, `rerun-job`, `ack-until-next-run`, `restart-control-room`). |

A bad entry is left out and named once in the service log at startup. The ids and labels
never reach the page; the page names a target by config's `jobs` name for its label. The
kill switch is a file, not config (Architecture, "Self-healing loops").

### To push (the Orbit page)

| Field | Type | Meaning |
|---|---|---|
| `toPush.gitRead` | absolute path | The hardened git-read program, a Python script, run every 5 minutes as `<CLT>/python3 -I <path> <repo> status --porcelain=v2 --branch --untracked-files=no` for each repo, with 10 s for each run. It and the package it imports must pass the program check below. Without it, or with no repos, To push reads "not set up". |
| `toPush.repos` | list of `{ "path", "owner" }` | The repos to check, at most 20, in order. `path` is the repo's top folder (absolute); its folder's name is the repo's name on the page, and must be unique. `owner`, optional, is the roster key whose avatar the card shows. |

A bad entry is left out and named once in the service log at startup. Only the folder's
name, the owner, the branch and the counts reach the page; the paths stay on the server.

**The program check** (`server/lib/program-check.mjs`). job-status and git-read run on a
timer, so at startup each must be code only the service's own user can change. Each is a
launcher of a few lines that puts its repo's top folder on `sys.path` and imports the
package beside its own folder, `../jarvis`, where the code that runs lives. The launcher,
the package folder and everything in it (each `.py` file, the compiled copies in
`__pycache__`, any sub-package) must each be, at its real path (symlinks followed), a
regular file or folder that user owns and that neither its group nor anyone else may
write, and every folder above it must be owned by that user or root and be writable by
neither. Mode bits only; an ACL isn't read. A package of more than 500 entries, or
nested more than 4 deep, is refused rather than walked. A launcher that passes is run
from its real path from then on, so every run starts the file that was checked. One that
fails is left out like any bad entry, with one line in the service log
(`config: toPush.gitRead imports ../jarvis/git_read.py, which can be changed by other
users (group- or world-writable), so it is left out`), and its part of the page reads
"not set up" until it is fixed and the service restarts.

Both run as `<CLT>/python3 -I <path> …` (the Command Line Tools' own python3, never
`/usr/bin/python3`'s shim; see "No xcrun shim"): isolated mode reads no `PYTHON*` variable and
puts neither the script's own folder nor the user's site-packages on `sys.path`, and it
turns off the per-user cache of compiled code that Apple's python3 keeps under
`~/Library/Caches`, so the package's compiled copies can come only from its own
`__pycache__`. Each must therefore be a Python 3.9 script that puts
its own package on `sys.path`, as the lead's two do. Both get the same short
environment: `HOME`, `PATH`, `TMPDIR`, `USER`, `LOGNAME`, `LANG` and `LC_*` from the
service's, nothing else, plus `xcrun_nocache=1`. None of what moves xcrun's shims
(`DEVELOPER_DIR`, `SDKROOT`, `TOOLCHAINS` and a lookup cache) comes through, and a shim
the script still reaches looks its tool up afresh. A path that
goes missing later fails as missing, since the file is looked at before python3 starts.

`/avatars/<key>.png` (`server/lib/avatars.mjs`) serves only `<roster.avatarDir>/<key>.png`,
and only for a key on the roster. It matches the raw request path against the key pattern
without decoding it, refuses a symlink (`O_NOFOLLOW`), can't wait on a FIFO
(`O_NONBLOCK`), and sends only a regular file of at most 2 MB that starts with the PNG
signature, as `image/png` with `Cache-Control: max-age=86400` and `nosniff`. Anything else
is a plain 404. The folder's path never reaches the page.

**What of `config.json` reaches the page.** `/api/dashboard` used to send the whole config
object, so anything added to `config.json` reached every device on the tailnet. It now
sends an allowlist (`pageConfig()` in `server/routes.mjs`): `warnThreshold`,
`showAlertBanner`, the documented `plan` and `credits` fields, the roster's keys, names and
`tagOwners`, and the `jobs` names. Everything else in `config.json`, the avatar folder
included, stays on the server.

Nothing in `config.json` is fetched automatically — every credits field, and every
remaining plan field, is either typed in by hand or pushed in via
`POST /api/ingest/credits` on the ingest socket. There is no browser automation or scraping step that keeps
it current; that's a deliberate scope cut (see spec §12), not an oversight.

**The plan tier is no longer a config field — it's read from Claude Code's account
record, `oauthAccount.organizationType` in `~/.claude.json` (`claude_max`, `claude_pro`,
…), once an hour (the `plan` collector, `server/collectors/plan.mjs`).** The sign-in is not
kept there but in the Keychain, and the credits already come from this file. The record also carries the
signed-in email, org id, and org name; only the plan's word is taken; the rest is
discarded at the parse boundary and never cached, logged, or returned by the API, and an
error names nothing from the file. Until 2026-12-22 it came from `claude auth status
--json`, whose `subscriptionType` is the same word without `claude_`: see [How often the
server starts `claude`](#how-often-the-server-starts-claude) for why no `claude` is
started for it any more.

This is a real value, but a coarse and laggy one: it is reported at
the account level, does not tell the Max tiers apart, and has been observed to lag an actual
plan change by at least a couple of days. The deliberate choice here is to show that
lagging real value rather than a hand-typed guess — "Pro" that was true until
recently is still more honest than a tier that was never true. If the `plan` panel is
`unavailable` (the file can't be read, or its account record names no plan), the
page leaves its tier chip out and the mod's plan line says the plan is unavailable;
neither falls back to a config value, and there isn't one to fall back to.

`plan.price` stays hand-entered because no local or remote source exposes pricing at
all, and the code deliberately does not map tier → price, since Anthropic's pricing
can change independently of this repo. `plan.renews` and `plan.seats` stay
hand-entered too — nothing on this machine exposes a renewal date or a seat count.

`plan.renews` is deliberately an anchor, not a value you have to keep updating by
hand every cycle. `server/lib/renewal.mjs` rolls it forward to the next occurrence
on or after "today" — server-side, so it's unit-tested and computed once rather
than re-derived (and potentially re-derived wrong) in the browser — and ships the
resolved date as `plan.nextRenewal` in the `/api/dashboard` payload; the client
renders that value and never recomputes it. Set the anchor once (e.g. the date a
subscription started or last renewed) and it keeps rolling forward correctly,
including across month-end (a 31st-of-the-month anchor clamps to the last real day
of a shorter month, it does not overflow into the next one). If `plan.renews` is
absent or not a real calendar date, both the RENEWS cell and the billing-cycle note
render as unknown rather than a guess.

## Push notifications

Alerts (the same ones the on-page alert bar shows, except a local script's alert, which
is pushed to the paired devices by its own route: "A local script's alert" above) can
also be pushed to a phone via
[ntfy.sh](https://ntfy.sh), so you hear that a limit crossed 85% or a cron job failed
when you are not looking at the dashboard. This is off by default: with no topic
configured, nothing goes to ntfy and the rest of the dashboard is completely
unaffected — the notifier reports `configured: false` rather than erroring.

Each alert is also posted to the `#pepper` Discord feed through the Jarvis toolkit's
poster, topic or no topic: the pinned release copy,
`~/Projects/.worktrees/jarvis-release/bin/discord-post` (since board e5157761, 2026-12-18;
the development checkout's before), so a branch checked out there never decides how
alerts leave. A post counts as sent only when the poster prints its `[discord] posted N
message(s) to #<feed>` line (exit 0 alone does not), and one it kept in the feed with
Discord switched off is not sent ("The Discord switch" below). The poster reads the
feed's webhook URL from Keychain itself, so that URL never passes through this repo.
It runs with the short environment of the server's other Python programs (`HOME`,
`PATH`, `TMPDIR`, `USER`, `LOGNAME`, `LANG`, `LC_*` and `xcrun_nocache=1`; see "Every
program the server starts gets `xcrun_nocache=1`"). Where there is no poster, or no webhook stored for it, the post fails and nothing else
changes. An alert that lands on either channel counts as notified: a channel that is down
can't make the next run post it again on the one that worked. One that landed on neither
is tried again at every five-minute pass for as long as it is raised, and since board
8481d564 (2026-12-15) those passes read what the day-limited alerts below do: a #pepper
post the poster failed after the request was out (`mayHavePosted`) counts as notified, with
one `push: an alert's #pepper copy may have posted …` line, so it is not posted again every
five minutes while ntfy is down too; and `push: the #pepper copy of an alert was not sent
(…)` is said once for the alert until a send of it works, not at every pass (keyed by the
alert's keys, in a set of the notifier's own; a key not tried for an hour is let go, and
since board 96a87bdb so is one whose post may have posted, so the alert's next sure
failure is said).

**ntfy gets a fixed title and fixed words, never an alert's text** (board 704e981b,
2026-11-21). Anyone who knows the topic can publish to it, so the rule for the phone is:
an ntfy alert that tells you to run something, or has a link or a button, is forged. For
that to hold, every ntfy push from this server is one of the titles in
`server/lib/ntfy-note.mjs` followed by `: details are in JarvisOS.`, for example
`Job failure: details are in JarvisOS.`, with the fixed `Title: JarvisOS`
header and a priority, and no other header (no Click, Actions or Attach). The titles are
plain names of what happened, never an order: `Claude usage limit`, `Jarvis at a usage
limit`, `Claude credits`, `Board nearly full`, `Jarvis down`, `Job failure`, `Service down`,
`Waiting on you`, `Needs attention`, `Missed runs`, `Missed-run heal needs a look`, `JarvisOS
update ready`, `JarvisOS update needs a look`, `JarvisOS not updated`, `Ingest socket off`, `Ingest post
refused`, `Proxied request on the local port`, `Approval cards closing slowly`, `Chat
security event`, `Alert switch unreadable`, `Board write token removed`, `Board write token changed`, `Discord switched off`, `Discord switched back on`, `Alert acknowledged`, `Acknowledgement
renewed`, `Ack notices paused until tomorrow`, `Backup alert test`. A title not on the list goes as `JarvisOS alert`. No number or
label goes either: a limit's percent, a credit grant's label, a count. `publish` in
`server/notify.mjs` is the only code that posts to ntfy and takes no text at all
(`test/ntfy-note.test.mjs` sweeps the titles and checks that no other file names ntfy's
URL). The details stay where they were: `#pepper`, the page, the service log, and for a
limit warning or the lead-down alert the paired devices' Web Push.

Before 2026-11-21 ntfy got the text below for most alerts. Of those, the old-ingest-route
alert told you to move a hook or set `ingest.tcp` in config, the lead-down one to paste the
run sheet's line in a terminal, and a limit's or a credit grant's label came from the
`/usage` reading or a feed, so it could in principle have held a link.

**What `#pepper` gets.**

Only six kinds of alert are quoted in full — everything else is counted, never
quoted:

| kind | pushed as |
|---|---|
| `limit` | full text — e.g. `Monthly spend at 88%`. Only for a limit with no warning steps of its own: the session and the weekly limits are told by `limit-step` instead, and their alert-bar line is not pushed |
| `limit-step` | full text, and to the paired devices too — e.g. `Claude week (all models) at 90%, resets Mon 7:00 pm` (see "Limit warnings" below). The session's steps before its full one go to the feed alone unless `limitWarnings.sessionPush` is `all`. At 100% the session's and the all-models week's line is `Jarvis is at the session limit until 5:30 pm`, posted to `#jarvis` in place of `#pepper` ("The full line and the back line" below) |
| `projection` | full text — e.g. `Weekly · all models projected to reach 140% by reset at the last 24 h rate`. The session's own goes to the feed alone unless `limitWarnings.sessionPush` is `all` |
| `credits` | full text — e.g. `Promotional credit expires in 12 days` |
| `board` | full text — e.g. `The board is at 89% of its save limit`; it is built from two numbers, never from an item; one a step and board day (see "The board's size" under "The board's items") |
| `usage-gate` | said by its key alone, never the alert's own text: `The usage panel has no weekly limit for all models, so the idle wake-up holds until one is read` (`usage:no-all-models-week`) or `The usage panel has no session limit, so the idle wake-up holds until one is read` (`usage:no-session`); and, to the paired devices too, `Claude usage readings have stopped, …` and what to do about a poll that hangs (`usage:not-read`; "The usage readings have stopped" below); an alert of this kind with any other key is only counted (boards 6deb4fa8, 01c73164; `lib/usage-gate.mjs`, `GATE_WORDS`; "The idle wake-up" below). ntfy's title is "Needs attention" |
| `cron` | **counted, never quoted** — `1 job failed — open the dashboard for detail`. A launchd job's verdict is job-status's when it answers (`crons[]` above) |
| `service` | **counted, never quoted** — `1 service is down — open the dashboard for detail`. Raised once the lead's session or a KeepAlive job has been down for five minutes, so a restart never pushes. A job told down before this server restarted is not told again after it while it stays down (`SERVICE_SEEN_MS`); once it is read as up, its next outage is new. A minute in which its state can't be read ends nothing. Two are told again: the lead's session, and an outage that was acknowledged, since a restart gives it a new start time and an ack covers one. Never for the NAS, whose watch pages on every change itself, and never for this server |
| heal card (loop 2) | **counted, never quoted** — `1 scheduled run missed while the Mac mini was off or asleep waits for your tap: Needs you in JarvisOS.`; its page after a failed run says only that one needs a look (ntfy priority `high`). Sent by the heal runner, not the notifier |
| update card (loop 3) | **counted, never quoted** — `An update is ready for JarvisOS (1 change to its server). Tap Update now in Needs you when it suits you; nothing waits on it.`, at most 1 an hour and 3 a day; its page after an update that needs a look says only that it does (ntfy priority `high`). Sent by the loop, not the notifier |
| anything else | **counted, never quoted** — e.g. `1 item needs attention — open the dashboard for detail` |

Each counted kind goes out as its own message, so a new failure of one kind doesn't
repeat another.

This is an **allowlist**, deliberately: only the six kinds above are named as safe to
quote. A kind that is missing, misspelled, or added later by someone who has not read
this rule is counted rather than disclosed, so the failure mode of a future mistake is
over-redaction, not a private name leaving the machine. Cron alerts never include a job
name or exit status — their identifiers come from `~/Library/LaunchAgents` and can
include jobs from a private repo, and this project deliberately scrubbed those names
from its own committed fixtures. Discord is a third party too, so the same allowlist
holds there. Usage and credits figures are your own, so they're worth sending in full to
`#pepper`; ntfy, whose topic is the only access control there is, gets none of it (above).

Each alert notifies once per condition, keyed on its subject rather than its wording
(a limit's percentage moves every poll; the key does not), and a persisted set of
already-notified keys survives a service restart. If a condition clears and later
returns, it notifies again — but "cleared" is only believed when the alert's own
source was readable that run. Launchd crons, ingested crons, usage, the board's size, the
health panel's services and the ingested credits feed are tracked as separate sources, so a poster gap or a cold start where
one feed is absent or stale keeps that feed's keys rather than re-pushing them when it
comes back.

## Security

The server binds `127.0.0.1`, and the tailnet reaches it only through Tailscale Serve.
The ingest is not on that port: it has a Unix socket of its own, 0600 in the owner's 0700
folder (see "What the ingest endpoints require"). Writes take JSON only, from the same origin, at most 256 KB (the board 1 MiB, an
acknowledgement 4 KB; its DELETE has no body and keeps the origin rule). A board write
can also be held to a paired device on this port and to a token on the ingest's socket,
which serves the board's read and write too (off until the token's file exists; see "The
board's write token"). What
reaches the page is an allowlist: `pageConfig()` for `config.json`, and the panels built
field by field (the health strip's and To push's above).

**The Host check** (`server/lib/host-guard.mjs`, the 2026-11-10 review) runs before any
route, API and pages alike. The same-origin rule compares `Origin` with `Host`, and DNS
rebinding defeats that on its own: a page on an attacker's name, re-pointed at
`127.0.0.1`, sends `Origin: http://attacker.example` with `Host: attacker.example:8322`,
and the two match. So the request's `Host` must be one this server answers to:
`127.0.0.1:<port>`, `localhost:<port>`, or a name in config's `allowedHosts` (the Serve
name, with or without a port; a bare name also matches `:80` and `:443`). `hostCheck`
in config is `"log"` by default, which serves the request and writes one `host:` line
per distinct unlisted value (the first 20; the proxy lines below are counted apart), so
the list is proven against real traffic
before `"enforce"` turns a miss into a 421; a value that is neither is a `config:`
problem and enforces. The service log, not an assumption, says which `Host` the Serve
proxy passes. A refused request never reaches a route. A body that isn't JSON gets a
fixed `invalid JSON`, never the parser's message, which quotes the body around the fault.

**A loopback `Host` that came through a proxy is treated as a `Host` that is not listed**
(board aa99cb32, 2026-12-05). The allowlist can't stop a tunnel: a raw TCP relay lets its
visitor write `Host: 127.0.0.1:<port>` himself, and a tunnel told to rewrite `Host` writes
it for him. What such a request still shows is the proxy: `X-Forwarded-For` and the rest
(`server/lib/proxy-headers.mjs`), which a program on this machine has no reason to send,
and which Tailscale Serve sends beside the client's own `Host`, the Serve name. So a
request for `127.0.0.1:<port>` or `localhost:<port>` that carries any of those headers is
logged once for each header name (`host: refused a request for a loopback Host that
carried a proxy's header (x-forwarded-for): …`, never the header's value) and, with
`hostCheck: "enforce"`, answered **421** (`this server does not answer a proxy on its
loopback Host`) before any route; with `"log"` it is logged and served. The Serve name
with its proxy headers passes as before, and so does every local program, which sends
none of them. Defence in depth, no more: a relay that adds no header still passes, and the
sandbox and the agent fence are what keep a tunnel from being started on this machine.
One check changes with it: a request through Serve with `-H 'Host: 127.0.0.1:<port>'`
added, which the ingest routes used to answer 403, is now a 421 from this guard.

Three things since 2026-12-06 (board d057ed73, Ultron's 12-05 L1 and L2). **The list of
proxy headers is longer**: beside Serve's own and `Forwarded`, `X-Real-IP` and `Via`, it
names what Cloudflare's tunnel adds (`CF-Connecting-IP`, `CF-Ray`, `CF-Visitor`,
`CF-IPCountry`, `CDN-Loop`), the rest of the `X-Forwarded-` family (`-Port`, `-Server`,
`-Scheme`, `-Ssl`), and other front ends' client-address headers (`True-Client-IP`,
`X-Client-IP`, `X-Original-Forwarded-For`, `X-Original-Host`, `Fly-Client-IP`,
`Fastly-Client-IP`, `X-Envoy-External-Address`): 27 names, none of which a program on
this machine or a browser sends by itself. **A request through Tailscale Funnel is
refused on any `Host`**: Funnel opens a Serve name to the whole internet, and its request
arrives under that name with Serve's own headers, so nothing above tells it from the
tailnet's; what it carries is `Tailscale-Funnel-Request`, which Serve alone never sends.
With `"enforce"` it is a 421 (`this server does not answer a request through Tailscale
Funnel`) and one `host: refused a request that came through Tailscale Funnel …` line;
with `"log"`, the line and the page. Funnel is off here and should stay off; this is
what answers if that ever changes. **And both are told, not only logged**: the first
such request of a day is one alert (`server/lib/tunnel-alert.mjs`: #pepper the fixed
words with the header's name, never its value, a `Host` or an address; ntfy `Proxied
request on the local port`), one a day for each header and one for Funnel's (27 keys:
the list's 26 loopback headers and Funnel's; since 2026-12-15, Ultron's 12-06 low 3: a
day kept for the kind alone let a harmless `X-Forwarded-For`, such as the go-live
check's, silence a real tunnel's `CF-Ray` that day), and at most three loopback headers
in any 24 hours in all (Ultron's 12-15 low 4: any local process could make 26 alerts a
day). A header past that limit is held and counted into the next loopback alert that
goes (`It also saw N other proxy headers on such requests (cf-ray, via, forwarded and
x-real-ip), held by its limit of 3 headers a day.`: since board 69d185bd, Ultron's 12-15 low 3
on §109, they are named, the first seen first, and only names on the fixed list, so a local
flood can't turn a real tunnel's header into a bare count; since board e6ab1867, Ultron's
12-15 lows on §110, every one of them, not only the first three, so a flood sent before the
real header can't hide it as "and N more" either, and "first seen" is the order they came
to wait, not a wall-clock time a step of the clock could reorder; at most 25 names, the
longest words under 1,000 characters; since board 435efb8e, Ultron's 12-15 low 2 on §111,
`N` counts each header once, as the names do, on the list or off it, so one header passed
many times is "1 other", not "cf-ray and 999 more"), and is told on
its own once the limit frees; Funnel's alert is outside the limit. Since board 12141eef (Ultron's 12-15 L2 on §106) the limit freeing is enough:
a wake-up (one unref'd timer, armed only while a header is held) fires when the oldest of
the day's three is a day old, and the first header still held goes then, with `This was
held by its limit of 3 headers a day and is told now that the limit has freed.` and the
others' count; a late alert that fails keeps its header held and first, and nothing held
is tried again before its retry. Since board 96a87bdb (Ultron's 12-15 lows on §108) a
loopback alert whose send failed and whose retry finds the limit full is held the same
way (counted, then told late), so a flood of headers during an outage ends as three
alerts and one count; the wake-up comes at the soonest waiting alert's own next try (not
every 15 minutes while one waits out its day); and a clock stepped back drops alert times
that lie ahead and cuts each wait to what it was set for. The armed wake-up's due time is
kept on the timer's own clock (`performance.now()`, as `setTimeout` counts), so after the
clock steps forward a sooner wake-up still replaces it (board 69d185bd low 1); and an
alert that counted a header deletes only that very entry, so a header told late meanwhile
whose send failed still goes at its retry (low 2). **Which header a request is filed under** is the first
present in `PROXY_HEADERS`' order, which since board 12141eef (Ultron's 12-15 L1 on
§106) puts the most specific first: one tunnel's, CDN's or proxy's own (Cloudflare's,
Fly's, Fastly's, Envoy's, Tailscale's), then the client-address headers several front
ends add, then the generic `Via`, `Forwarded` and `X-Forwarded-` family with
`X-Forwarded-For` last. A Cloudflare tunnel's request, which also carries
`X-Forwarded-For`, is `cf-connecting-ip`, so a local request or the go-live check with
`X-Forwarded-For` alone no longer uses up its day. (The other choice, telling every
header present, would spend the three a day on one tunnel's request.) The same order
names the header in the local-alert and ingest refusal lines: a request through Serve now
reads `tailscale-user-login` there. An alert that reached neither ntfy nor #pepper is tried again for its header
15 minutes on, not the next day, whether or not its request comes again (since board
8481d564, Ultron's 12-15 low 1 on §107: one sent at its request and failed waited for a
later request; it now waits first for the same wake-up, in its own words, and Funnel's
does too, its sooner wake-up replacing a held header's; a wake-up is never set more than
2^31-1 ms ahead, past which Node fires at once) (`sendAlertOrThrow` in `notify.mjs`: `sendAlert` answers
`sent: false` rather than throwing, which this alert, the standing-hold alert and the
ingest refusal alert read as sent; Ultron's 12-06 low 2), at most four times in a row,
then a day on (`server/lib/alert-retry.mjs`, Ultron's 12-15 low 3); the log says "not
sent" once for each header until a send of it works. A #pepper post the poster failed
with exit 3 after the request was out may have reached Discord, so it counts as sent and
is not posted again (`mayHavePosted`): only a later message of the post failing, or the
first failing with one of the errors that come bare while the answer is awaited
(`network failure (timeout)` and the rest of `REPLY_STAGE_ERRORS`). Anything else, an
HTTP 5xx included, is retried (Ultron's M1 on §106). A test checks the poster's wording
when Jarvis's repo is on the machine. The proxy
lines no longer share the unlisted Hosts' 20-line cap, which 20 made-up Hosts could use
up before a tunnel's first request: they are keyed by a header's name, so the list is
their bound. Any client can set any header, so the words say what was seen and what it
may be, never that a tunnel is proven.

Everything the static handler sends (the page, its scripts, styles and fonts, the
single-page fallback and its refusals) carries `Content-Security-Policy: default-src
'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';
form-action 'none'` (`script-src` spelled out since 2026-11-11, so widening `default-src`
later never lets an inline or outside script in) and `X-Content-Type-Options: nosniff`.
Every other answer (API JSON, streams, avatars, the Host check's and the server's own
refusals) gets `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action
'none'` and nosniff, set first on every request (`setBaseHeaders` in
`server/lib/static.mjs`; a page's or an attachment's own policy wins), so a browser never
reads JSON, a board item's text included, as a page or a script, and nothing opened from
the API can run anything. Tests: `server/test/static.test.mjs` (the policies parsed, the
headers over a real socket, the wiring in `server.mjs`). The build
needs nothing looser: it has no inline `<script>`, `<style>` or `style=""` (React's style
props are set through the CSSOM, which the policy doesn't govern), no `data:` or `blob:`
URL, no `eval`, it fetches only `/api/`, and its one form (the Board's New item) is
handled in the page, which stops the browser's own submit; `form-action 'none'` blocks
any form that would really submit, since `default-src` doesn't cover forms. A change that
adds any of those is blocked in the browser, so check a new page in a browser for policy
violations before it ships.

What it runs, as the service's own user: `claude -p /usage` every 5 minutes (with
`--strict-mcp-config`, `--permission-mode manual` and `--no-session-persistence`; see
[How often the server starts `claude`](#how-often-the-server-starts-claude)), `launchctl
list` and `plutil` on each LaunchAgent every minute, and for the health strip,
`<CLT>/python3 -I <health.jobStatus> --json --only jobs` (20 s, then SIGKILL) and `ps`
every minute and `launchctl print` for its own job once, and for To push, `<CLT>/python3
-I <toPush.gitRead> <repo> status --porcelain=v2 --branch --untracked-files=no` for each
repo in config every 5 minutes, one after another, each with 10 s and then SIGKILL to its
process group, both with the short environment under "The program check". **job-status
and git-read run from the paths in `config.json`, which are working trees: whatever is in
them runs on that schedule, uncommitted edits included.** At startup each, and the
package it imports, must pass the program check (Configuration, To push), which refuses
code anyone but the service's own user (or root, for the folders above) could change.

What it listens on besides this port: the ingest's Unix socket, the chat's sockets when the
chat is on, and, only with `otel.enabled`, the OpenTelemetry receiver on `127.0.0.1` at
`otel.port` (metrics only; see "Usage by agent from OpenTelemetry"). Only with `piPack.enabled`, one more Unix
socket: [A pack for the Pi](docs/readme/a-pack-for-the-pi.md).

What it reads besides the transcripts: `~/.claude.json` (the cached usage response and the plan's name),
the LaunchAgent plists, the avatar folder, the NAS watch's state file (a token) and the
modification time of its log.

## Fragility

This dashboard has no stable, documented interface to the things it reads. It depends
on:

- the exact text format of `claude -p "/usage"` output, parsed **by label, not
  position** so a reordering doesn't silently swap two numbers — but a genuinely
  reworded or restructured output can still break the parser. A parse failure marks the
  `usage` panel `stale` rather than fabricating zeros, but it will still need a fix.
- the account record in `~/.claude.json`, specifically that `oauthAccount.organizationType`
  keeps existing and keeps meaning the plan tier (`claude_` and the plan's name)
- the on-disk layout of Claude Code and Cowork transcripts under `~/.claude/projects`
  and the Cowork session directory — none of which is a documented, versioned format.
  The per-request count needs every line of a response to carry its `requestId` and
  message id: if a release drops either, the lines count one by one again and the token
  figures read 2–3x high with no error anywhere
- for the Orbit page's agent views: a subagent's `.meta.json` beside its transcript (its
  `agentType` and `description`), the `agent-setting` line a `claude -p --agent` run opens
  with, and the `agent-name` lines of a session started as `claude -n <name>`. If a release
  renames any of them, runs drop off those panels (they fall to "anything else") while
  every total stays right
- `launchctl list`'s column format and `plutil`'s JSON conversion of `.plist` files
- the shape of `cachedUsageUtilization` in `~/.claude.json`, and the codename of each
  credit bucket (the cloud-session grant is `iguana_necktie` as of 2026-09-28)

None of this is an Anthropic-published, versioned API. Any of it can change in any
Claude Code or Cowork release without notice, and probably will eventually. If a panel
starts going `stale` or `unavailable` after an update to `claude` or Claude Desktop,
that's the first thing to suspect.

The re-verification procedure is §2 of the design spec at
`docs/superpowers/specs/2026-08-05-claude-control-room-design.md` — it documents
exactly what was directly checked on this machine on 2026-08-05 (sample `/usage`
output, the `claude agents --json` shape (no longer used), the transcript file layout for both roots,
what's confirmed absent) and is the starting point for re-verifying any of it after a
CLI update.

## Adapting it

This was built for one person, one Mac, one consumer subscription, and one file layout.
Making it work elsewhere is not a supported path, but if you want to try:

- **Different machine, same account type:** the collectors assume macOS paths
  (`~/Library/LaunchAgents`, `~/Library/Application Support/Claude/...` for Cowork).
  Porting to Linux/Windows means rewriting `server/collectors/crons.mjs` and the Cowork
  half of `server/collectors/sessions.mjs` for whatever the equivalent scheduler and
  Cowork storage location are there — if either exists there at all.
- **Console org instead of a consumer subscription:** if you have a Console
  organization, the documented Admin/usage APIs are a *better* source than scraping
  `/usage` text, and would deserve a real HTTP-based `usage` collector instead of a CLI
  shell-out. This codebase does not attempt that; it optimizes for the account type
  that has no API at all.
- **Different home directory / repo location:** the launchd plist template already
  parameterizes these via `__HOME__` / `__REPO__`; nothing else in the server hardcodes
  a path outside of what `os.homedir()` and `import.meta.url` resolve at runtime.
- **Multiple users / shared deployment:** not designed for this at any layer — one
  `config.json`, one `todos.json`, one cache, no auth of its own. Access control is
  whatever sits in front of it: tailnet membership under Tailscale Serve, or a Zero
  Trust Access policy under Cloudflare Tunnel (see [Remote access](#remote-access)).
  Turning this into a multi-tenant service would be a rewrite, not a configuration
  change.

If you adapt a collector for a new source, keep the shape every panel already commits
to: `{ data, fetchedAt, status: 'ok' | 'stale' | 'unavailable', error }`, and prefer
failing to `stale`/`unavailable` over ever fabricating a number — that discipline is
the one thing in this codebase that isn't specific to this machine.
