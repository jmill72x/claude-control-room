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

