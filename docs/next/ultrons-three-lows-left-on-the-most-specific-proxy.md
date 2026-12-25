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

