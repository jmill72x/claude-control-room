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

