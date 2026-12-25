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

