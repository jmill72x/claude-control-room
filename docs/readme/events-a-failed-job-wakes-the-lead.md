### Events: a failed job wakes the lead (Jarvis OS pillar 3, slice 1; live since 2026-11-11, on whenever the chat is)

An event is a short line from `system` (kind `event`) in the chat store, handed to the lead's
live session by the channel. Slice 1 makes one only for a **failed launchd job** or a **down
service**, so a failure reaches the lead without anyone typing. The design and its review
are in the planner's notes (`2026-11-11-jos-pillar3-events.md`, sections 6 and 7); the code
is `server/lib/events.mjs`, `server/lib/event-socket.mjs`, the event case in
`server/lib/chat-socket.mjs` and the notifier's hook; tests in `server/test/events.test.mjs`
and `web/test/orbit-events.test.js`. Events run only while the chat is on.

- **The proactive check is a third kind** (2026-11-18, off by default): source `proactive`,
  type `heads-up`, one event for a pass's new hits (see "The proactive check"). Its idle
  wake-up (2026-11-19, off by default) is type `idle`, at most one an hour, counted toward
  neither the heads-ups' 8 a day nor the others' 30.
- **The board's write token is a fourth kind** (2026-12-02; boards 3ad5dadb, e5e837ed):
  source `board`, types `board-token-changed`, `board-token-off` and
  `board-write-refused`, each at most once an hour and 6 a day, counted toward nobody
  else's caps and told at any hour (see "The board's write token").
- **The Discord switch is a fifth kind** (2026-12-18; board bd50bcd2): source `discord`,
  types `discord-switch` (each change) and `discord-feed-disagrees` (feed lines that
  went the other way), each at most 6 an hour and 24 a day, the newest held past that,
  counted toward nobody else's caps and told at any hour (see "The Discord switch").
- **A subagent's approval card left waiting is a sixth kind** (2026-12-22; board 8057522c):
  source `card`, type `heads-up`, one event a card once it has waited 10 minutes, at most 6
  an hour and 24 a day, counted toward nobody else's caps and told at any hour (see "The lead
  is told of a subagent's card" under "Approval cards left waiting").
- **A tapped restart of this server is a seventh kind** (2026-12-23): source `server`, type
  `heads-up`, two events a restart (three if it is called off late): that it is happening now, and how it ended. At most 20 an
  hour and 60 a day, counted toward nobody else's caps, told at any hour (see "The lead is told
  of a restart" under "Self-healing loops"). A line about trouble (an update that needs a look,
  or a yes that anything but the owner's tap or its hours ended) still goes when those are
  full, up to 25 an hour and 70 a day in the same count, so that a loop of trouble can't flood
  him either. No socket source may be named `server` or
  `server-` anything.
- **A device's own check is an eighth kind** (2026-12-23): source `device`, type `heads-up`, one
  event a check that somebody started by a tap (see "Check this iPhone"). At most 6 an hour and 20
  a day, counted toward nobody else's caps, told at any hour. The server writes the sentence; from
  the page come only ids and numbers. No socket source may be named `device` or `device-` anything.
  Since 2026-12-25 the source has one more, once an hour for a reason: [several taps were
  refused](taps-that-arent-taken.md).
- **Presence is a second kind** (2026-11-12): a paired Shortcut's `arrived-home` report
  (see "Shortcut keys") is an event of source `presence`, made at once at any hour, with
  the same caps, staleness rule and kill switch. Since 2026-12-25 the source has one more, type
  `heads-up`, with caps and a life of its own: [somebody is at JarvisOS again](the-lead-knows-when-somebody-is-here.md).
- **What makes one.** The notifier, every 5 minutes, from its alerts *after acks*: only kind
  `cron` with a `cron:launchd:*` key and kind `service`, never `service:session:*` (the
  lead's own session) and never a key in config's `events.excludeKeys`. **Since
  2026-11-17 a limit warning makes one too** (kind `limit-step`, source `limit`, type
  `limit-warning`; see "Limit warnings" under "Push notifications"): the session at 80% and
  95%, a weekly limit at 90%. This is a deliberate change to the rule that limits never
  make events. It was made after a morning when two agent runs took the session limit from
  3% to 100% in three hours and one died mid-fix, so the lead now hears of it while there
  is room to stop starting work. The full line at 100% makes none (the lead is the one at
  the limit); **since 2026-11-20 the reset after it makes one instead** (source `limit`,
  type `limit-reset`; see "The full line and the back line" under "Push notifications"),
  told at any hour. **Since 2026-12-16 the board's size steps make one too** (source
  `board`, type `board-size`; board 4a5bcb4d; "The board's size" under "The board's
  items"): `The board is at 89% of its save limit (912 of 1024 KB). At the limit every
  board write is refused, the lead's included.` and one fixed sentence on whether the
  archive's size guard is on, once a board day per step, the 85% step held in quiet hours
  and the 95% step at any hour, counted toward the 6 an hour and the 30 a day. The
  board writes are the lead's alone, so he is the one who can act; until then the alert
  reached only ntfy and `#pepper`, once, on 2026-11-28. The channel names `board-size` from
  its next release; before that the line reaches the session as `event="unknown"`, words
  intact. The alert bar's own `limit` line (config's `warnThreshold`), ingested crons,
  waits, projections and credits still never make events. An acked alert makes none.
- **The Pi's fault makes one too** (2026-12-31): source `service`, type `service-down`, so its card, the
  three-line answer and Go ahead are those of any service. It comes from the state word of the watch
  that `health.services` names under `kind: "pi"`, and from a second file beside it, five minutes after
  the fault began.
  - **The second file** is the state file's path with `.faults` at its end: a line `WORD <seconds>` for each of a safety
    job that is off, a share not mounted, a late disk check and a lost disk, then `END`. They can be there
    whatever the state word is. It is written at every run, and counts while it is at most 15 minutes old.
    No file is an older watch. The contract: [more of the Pi's faults](../next/2026-12-31-more-pi-faults.md).
  - The words are `PI_TOKENS`' own (`lib/health.mjs`): `Service <name> is up, but its own monitoring
    doesn't answer, since HH:MM` (a day or more ago, with its date), and for several at once `Service <name> has 2 faults: disk lost
    since HH:MM; …`. Never a byte of a file but the time.
  - Each of the nine faults has a key of its own (`service:pi:<name>:<FAULT>`), so an outage after a late
    backup is told, and the same fault going on is not. Its end makes no event, as for any service. A
    `DEGRADED` that came with a lost disk is that loss, and no second fault.
  - **Its start is the watch's:** the state file's modification time (it is written only when its word
    changes), or the time in the second file. So an acknowledgement and a Go ahead outlive a restart of this
    server. A time ahead of the clock is dropped for what the server saw.
  - It counts only while the watch runs: the service list's own rule (job-status calls the watch OK, or
    without job-status its log is at most 15 minutes old). Otherwise, or with a word not on the list, it
    is no fault and no all-clear: a fault already told stays told.
  - At most 3 an hour and 8 a day, counted toward nobody else's caps. Past that a lost disk is still told, once an hour.
  - It is never pushed from here (`ownPush` on the alert, `lib/push-alerts.mjs`), since the watch pages by itself.
  - `events-off` stops it with the rest. `events.excludeKeys` takes its keys, one a fault.
- **What it says.** Fixed templates with typed fields only: `Job <name> failed (exit N) at
  HH:MM`, `Service <name> is down since HH:MM`, `N jobs failed: …` for several at once, and
  `N more job failures held back since HH:MM (limits: …)`. A job whose run has gone on for two hours after a
  failed one is said as `Job <name> is still running after 2 h, at HH:MM`, and among several as `(still
  running after 2 h)`, after `N jobs failed or are still running: …`. A job is named only by its own
  entry in config's `jobs` (a plain name; never an inherited property), else "a launchd
  job": a launchd label is a plist file name any program running as the owner can pick, so
  it never goes in. A service's name goes in only when `health.services` lists it. A limit
  warning's line (`Claude session at 80%, resets 5:30 pm`) is checked against its fixed
  shape before it becomes a candidate and again when the event's words are written (a
  candidate held overnight comes back from the ledger's file); one that does not fit is
  said as `a limit warning`. The reset's event is one fixed line, `Limit reset: Jarvis is
  back under the Claude limit; messages may have come in while he was at the limit.`, a
  fact and not an instruction (an event is data to the lead; what he does on it is his
  own style's rule), with no count, time or message's words. Several at once are joined with `; `. A cron's
  `last` words, labels, log text and ingest names never go in. The exit code
  comes from the crons panel's numeric `exit` field. Times are the server's local time.
- **Limits, on the server.** Dedupe by alert key while the condition lives, in a ledger of
  its own (`server/data/events.json`, 0600, apart from `notified.json`, so a failed push and
  a failed event never block each other). A burst within 60 s of a source's last event waits
  for the window's end and goes as one. At most 6 an hour per source and 30 a day in all
  (rolling; the proactive check's heads-ups have their own 8 a day outside the 30, and the Pi its
  own 3 an hour and 8 a day, so they never push out a failure); past that the candidates are held and counted, and once the source is under
  its caps again one "held back" line goes, which counts toward no cap and starts no other
  summary. Quiet hours (22:00 to 07:00) hold events that are not failures until 07:00, at
  most 100 of them; past that they are only counted and join the held-back summary at 07:00.
  A limit warning is not a failure, so it is held overnight, and at 07:00 it goes only if
  it is still true: one whose limit has since reset or moved on to its next step (its key
  is forgotten), or whose window has ended, is dropped. One copy is held per alert: a
  warning that clears and comes back during the night takes the place of its earlier
  copy. Every other alert event is a failure. A store that refuses an event leaves no dedupe key behind, so
  the next pass tries again. `takeTriage()` keeps a daily budget (`events.triagePerDay`,
  default 10) for slice 2's headless triage runs; nothing spends it yet.
- **The kill switch** is the file `~/.local/state/jarvis-os/events-off`. While it exists no
  event is delivered (checked at delivery), and what would have been made meanwhile is only
  counted (and deduped): at most one line an hour, `N events suppressed since HH:MM: events
  were off` (type `suppressed`), stored with `state: "off"`, counted toward no cap and never
  delivered, even after the file goes; what is left when it goes comes in one last line. The
  page shows those with "Not sent to Jarvis: events were off". The all-stop file
  `autonomy-off` beside it reads as this switch too ("Bundles", below).
- **Delivery.** An event goes to the channel only when the channel's `hello` said
  `"capabilities": ["events"]` (an older channel acks line types it doesn't know, which would
  swallow events), while it is under 2 hours old (an idle wake-up: 15 minutes) and, if it came from an alert, while at
  least one of its alert keys is still live (present and unacked at the last pass). Anything
  else fails closed: the event is skipped on the stream, the cursor moves past it as usual,
  and the store marks it `state: "undelivered"` (never delivered later), which the page
  shows as "Not delivered to Jarvis". Web Push never fires for an event; the
  alert's own push already did.
- **Replies.** The lead answers an event with `reply` and `replyTo` set to the event's `id`
  (or a summary's `id`). `unanswered()`, the page's ticks and its "slow" state ignore such a
  reply: answering an event answers nothing the owner said. Events are never the owner's.
- **The page** shows an event as a notice line, its words as plain text (React text nodes;
  the tab has no HTML sinks, and a test checks that).

**The channel's side.** `POST /v1/hello` takes an optional `capabilities`, a list of
strings; `["events"]` asks for event lines. Without it (absent, not a list, or no
`"events"`), the session gets no event line at all. The inbound line (`GET /v1/inbound`,
one ndjson line; every value is the server's):

```json
{"type":"event","seq":42,"id":"m_mh8x2k9qabcdefgh","at":1794380040000,"source":"launchd",
 "event":"job-failed","text":"Job Morning digest failed (exit 1) at 09:14","count":1,
 "ids":["m_mh8x2k9qabcdefgh"]}
```

- `source`: `launchd`, `service`, or a socket source's name; `mixed` on a summary of several.
- `event`: `job-failed`, `service-down`, `held-back`, `count` (a socket source), or `summary`.
- `count`: the failures (or the socket source's count) the line stands for.
- `ids`: the event messages the line covers; one for a single event.
- **After `hello`** (the replay of the backlog, and whatever arrives during it), the events
  waiting are merged into one line with `"event":"summary"`, `text` = `N events while the
  channel was away: <each event's words, "; " between, at most 10, then "; and N more">`,
  and `seq` and `id` those of the last event it covers, so seq order holds and one ack
  covers them all. An owner's message in the backlog sends the events gathered before it
  first, so a replay can carry more than one summary. One waiting event goes as itself.
  Live events go one by one. The channel acks an event line's `seq` like any other.

**The event socket** (Ultron's M4), `~/.local/state/jarvis-os/events.sock`
(`JARVIS_OS_EVENTS_SOCKET`), 0600 in the 0700 folder, apart from the channel's and the
admin socket, with one route: `POST /v1/event` with the body `{ "source": "<name>",
"count": N, "ref": "<opaque id>" }` and nothing else (`ref` optional: letters, digits, `_`
and `-`, at most 64; a repeated `ref` within 24 hours answers `{"status":"duplicate"}`).
The source must be on config's `events.sources` allowlist, `{ "<name>": { "title": "NAS
drop", "failure": false } }`, which is **empty by default, so slice 1 refuses every post**
(403). `launchd`, `service`, `limit`, `presence`, `proactive`, `board`, `bundle`, `card`,
`discord` and any name starting with one of those last five and a hyphen are the server's own and
can't be listed. Free text, an unknown field or source, a bad count (1 to 10000) and a body over 1 KB
are refused with fixed words; the words are built on the server (`<title>: N new at
HH:MM`), and the caps, quiet hours and kill switch apply. Answers: 201 `{"status":"made"}`,
or 202 with `held`, `coalescing`, `quiet` or `off`. Any process running as the owner may
post (the owner's decision, 2026-11-11). A problem with its path keeps this socket off and
leaves the chat up.

