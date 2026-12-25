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

