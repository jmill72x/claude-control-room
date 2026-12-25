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

