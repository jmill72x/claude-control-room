## 134. Retiring Discord, Phase 1, the rest of the Control Room's half: the "Discord is off since …" banner, one lead event per flip, and the feed-vs-switch check (board bd50bcd2, Ultron's 12-15 M7; built 2026-12-18 on `pepper/discord-banner`, off main 46c306d; staged, not committed; a restart and a web build take it live; inert until the switch file exists)

**Why.** These are the parts of Phase 1 that §131 and §133 left for later. Jeff must be
able to see that Discord is off, the lead must hear each flip, and the server must notice
when the poster and the switch disagree (Ultron's M7: "event when feed lines disagree
with its read"). README "The Discord switch" has the full rules.

**What changed.**
- **The lead event** (`server/lib/events.mjs`, a new `discord(what, fields)`): source
  `discord`, type `discord-switch` for a flip (`on`, `off`, `start-on`) and
  `discord-feed-disagrees` for the check below. The words are fixed, with the time this
  server first saw the state and, for the check, a post count. There is no path, no text
  and no alert key, and the event has the usual 2-hour life. Each name is told at any
  hour, at most 6 an hour and 24 a day. Past that the newest is held in memory and told
  at a later pass (`release()`), saying how many flips it stands for. These events count
  toward neither the day's 30 nor anyone's hour. The events kill switch holds them, and
  they join the suppressed line. A store that refuses one leaves it held, with one log
  line, and the next pass tells it. `discord` and `discord-…` are now reserved source
  names, so the config's problem line lists them (four existing tests pin that line).
  Jeff's config has only `answer-watch`.
- **The watch** (`server/lib/discord-switch-watch.mjs`): every change it tells also asks
  for the event once, through `event(kind, { since })`. A refusal or a throw is logged
  once until an event goes. The owner's alert keeps its own 15-minute retry.
- **The feed check** (`feedDisagrees`, in the watch): each pass with no change reads the
  Feed with the Feed tab's own reader. It counts the posts stamped more than 2 minutes
  after the first-seen time whose state goes the other way. With the switch on, that is
  `pending`, `ok`, `partial` or `failed`. With it off, that is `skipped`. `unknown` and
  posts with no state are ignored. The check writes one log line per switch spell and
  makes one event for posts newer than the last told, at most one every 6 hours. The
  newest told post's time is saved as `feedToldUpTo` in `data/discord-switch.json`, so a
  restart doesn't repeat it. A flip clears the mark, the gap and the spell.
- **The dashboard** (`routes.mjs`): a new `discordSwitch` option. `/api/dashboard` carries
  `discordSwitch: { on, since }` and nothing else of the view. The key is left out when
  there is no view yet or the view is the wrong shape. A view that throws is logged once.
  In `server.mjs`, the watch gets `event` (only `events.discord`; with the chat off it
  answers a status and the log says so once) and `feed` (the same `feedReader` the Feed
  route uses). The handler reads the watch through `discordSwitchView`, which is set once
  the watch exists.
- **The banner** (`web/src/orbit/DiscordBanner.jsx`, `discordBanner` and `discordOffSince`
  in `web/src/lib/orbit/feed.js`, `OrbitApp.jsx`, `orbit.css`): while `discordSwitch.on`
  is `true`, a band under the alert strip on the Overview and the Feed tab reads
  `Discord is off since 2:05 PM; feeds go to the Feed tab.` (or "yesterday 2:05 PM", or
  "Tue 12-15, 2:05 PM"). Off the Feed tab, "the Feed tab" is a link. It uses paper tokens
  only, and dark mode gives it `.o-recover`'s dark values. A missing key or anything odd
  shows no band.

**Choices to defend.**
- **The event is asked once and the events module holds it.** The watch doesn't retry it
  as it does the owner's alert. A repeated event would only repeat the same state, and a
  held one says where the switch stands now.
- **The check counts only clear decisions.** A post's own state shows what the poster read:
  `skipped` means on, and anything that went toward Discord means off. `unknown` (a value
  off the list, or a pending post with no outcome after 7 minutes) could be either, so
  it is ignored. The 2-minute grace covers the watch's 1-minute lag and a poster's clock.
- **The time shown is the server's first-seen time, never the file's mtime** (Ultron's
  M7). It is up to a minute late, which the banner's minute precision hides.
- **The banner sits on the Overview and the Feed tab, not on the Board or the Chat.** The
  brief said dashboard/Home, and the spec said the Feed.

**Verified.** In this sandbox, under umask 077:
- **Server suite.** 46c306d gave 3014 tests, 82 failed, 4 skipped. The branch gives 3040
  tests with the same 82 failures by name, in local time and in `TZ=Asia/Tokyo`. The 82
  are the sandbox's own (the feed folder rule in a world-writable TMPDIR, real ps, sips,
  sockets and chat-pair).
- **Web suite.** 485/485 before and 488/488 after, in both time zones.
- **Build and lint.** The web build to a scratch `--outDir` is clean, the live `web/dist`
  mtime didn't move, and oxlint is clean on the changed web files.
- **New tests.** `discord-events.test.mjs` (12), `discord-dashboard.test.mjs` (3), seven
  new tests in `discord-switch-watch.test.mjs` plus a longer source test, and
  `orbit-discord-banner.test.js` (3). The two new server files also carry the :8322 guard.
- **Mutation.** 72 single changes, with 4 no-op baselines, and all 72 were caught. They
  cover every cap, hold, kill-switch and store-refusal rule, the reserved names, every
  watch rule (event, spell, grace, gap, mark, pins, flip reset), the route's shape and
  once-logging, the server.mjs wiring, the banner's rules, its placement and its tokens.
- **Render.** A server-side render of `DiscordBanner` showed each case: on (with the
  link), on the Feed tab (without it), yesterday, off (nothing) and none (nothing).

**Not verified:**
- **In a browser.** Headless Chrome was refused in the sandbox (it couldn't make its
  profile socket), so the band's layout at 390 px and its contrast are checked only by
  the CSS test. Its tokens are the ones `.o-recover-running` already uses.
- **Live.** There was no real switch file, restart or event to the lead.

**Go-live.** C&P this branch, then restart the Control Room and run a web build. There is
no config change. §131's order still holds: no switch file until the lead's half and the
pin are live. A channel release (Jarvis's repo) adding `discord-switch` and
`discord-feed-disagrees` to `EVENT_NAMES` makes the lead see them by name; until then they
arrive as `event="unknown"`, with their words intact.

**Left for later:** the Feed tab's unread mark (`jos.feed.seen`), L9's collapse of retry
duplicates, the brief's line (the lead's routine), and the channel release above.

