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

