## 151. The stuck card's event says which run it is, and a failure's card knows which run failed (boards 0f77afb8 and 2863300e, Ultron's reviews of §150 and §149, merged as main 7b96728; board 66075dc2, his review of that, built 2026-12-22 on `pepper/over-only-ok-1222`, base 7b96728, not committed; server and page, so a restart and a web build, in either order)

### Part 1: the stuck card's event (board 0f77afb8; server only)

How it works: README, "The lead is told of a subagent's card".

- **As of when.** The words end their first sentence with "as of 02:54", and say that an answer on the
  page since then isn't in the line. The lead can read it after a long turn, up to two hours on. To stay
  short, "The run does nothing while its card waits" went.
- **Which run.** `stuckCards` takes the card's threads (`refsOf`), less the ones past the call or stopped,
  and hands on how many runs are left (`runs`) and, for exactly one, its live row id (`row`). Two runs of
  one name: "The waiting run is one of 2 runs it may be; the server can't say which." One: "The
  transcripts show one run it can be, row <16 hex>." Not known (the lead's own thread among them):
  "The server can't say which run it is."
- **The row id is safe to show:** the first 16 hex characters of the sha256 of the run's transcript path,
  which the page and a stop tag carry already. The lead matches it with the channel's
  `stop-match.mjs <row> <agent>`, which only reads: it prints the run's task id, or why not (another
  session's, finished, or in the foreground). A match says which run, not that it should be stopped.
- **An answered Bash card with a second Bash call beside it in the same response** read as waiting until
  that one ended too: `threadPast` compared tool names. A thread found by the card's command key now
  carries it, so the card closes at the next pass once its own call has its result.

**Left**

- **Other tools, and a Bash card taken by tool and time, keep the name rule.** Which of two parallel calls
  such a card is for isn't known, and closing a card that waits is worse than keeping an answered one.
- **The count is what the transcripts showed at the last pass before the event** (part 3). A second run
  whose call line is still unwritten ten minutes on isn't in it. That is why the words say "the
  transcripts show".
- The page's row (`pageWaits`) still counts a stopped run whose call was left open, so it can mark no row
  where the event names one.
- The seconds-fast close (`card-watch.mjs`) still holds while any call of the tool is open, on purpose.

**Checked.** Server 3,282 tests (5 new), the same 81 failing by name as at 732abbe; the two changed test
files also in `TZ=Asia/Tokyo`. Mutants: 31 of 32; the one left drops `pageWaits`' check for the lead's
own thread, which a wait that is a subagent's never has. The row from an event given to a scratch copy
of `stop-match.mjs` over an invented home named the right one of two runs. **Not checked:** the real
`server.mjs` running, the lead's session taking the event.

### Part 2: which run failed (board 2863300e)

How it works: README, "What Jarvis found, on a failure's card" ("A newer failure he was not told of").
The other half is in the lead's repo: job-status gives each job `runs`, how many times launchd has
started it since it was loaded. Either half can land first: without `runs`, only the exit code is new.

- **Which run.** `failedRun` is `runs`, less one while the next run is going (`failedRunOf`,
  `lib/health.mjs`), for every failed job since part 3. It goes with the alert into the
  events' ledger, with the exit code, beside `since`. Another number or another code is another failure
  (`earlier`) whatever `since` says (`compareFailure`, `lib/findings.mjs`). Null on either side leaves
  today's rule.
- **The same number is no proof** (counts begin again when a job is loaded again), so a moved `since`
  still takes the Go ahead away. But then only the log's time says it, and four routines share one log:
  the finding is marked `maybe`, and the card, the refusal and the lead's line say "may be about an
  earlier run". That holds for every job known by its log alone, so until `runs` is there too. A
  service's start is this server's own, and keeps the plain words.
- **A newer failure the log doesn't show has no known time,** so the card no longer says that he wrote
  "after the latest one began" for it.
- **A Go ahead that waited** is compared again as the lead is handed it, on the stream and in the
  restart catch-up (`standing`). The message keeps the failure it was for (`meta.finding.was`), not the
  ledger's, which forgets a key that is acknowledged. One sentence more in his line: run again, may
  have, over, or can't be told. "Over" needs the panel to read the job as OK, and since part 3 a last
  exit of 0: just after a start no alert is raised because nothing has been read.
- **The token sent to the TCP port:** that event says "The JarvisOS log has the details."

**Left, with both halves in**

- A job loaded again between two polls (a minute apart) that fails at the same count and code without
  writing to its log reads as the same run, Go ahead included. Nothing read here can show it.
- A failure is seen at the next poll, so for up to a minute or so a tap can be for the run before.
- A shared log still costs a job its Go ahead when another job writes there; the card now says "may be".
- An entry the ledger wrote before this has no count or code, until that job recovers. The card can't
  tell another run by them then; a Go ahead given on it can, from the tap on (part 3).
- A Go ahead stored before this gets no sentence. Typed words get none either: only their send is checked.
- A count read while launchd is between "started" and "running" could be one too high for that poll. Not
  seen; the contract knows only `running`.

**Checked.** Server 3,289 tests (12 new in all), the same 81 failing by name as 732abbe; web 640/640. The
findings and health tests also in `TZ=Asia/Tokyo`. Mutants: 49 of 49 on part 2. **Not checked:** the
lead's job-status with `runs` feeding this for real, a browser, a web build, the live server.

### Part 3: Ultron's findings on parts 1 and 2 (board 66075dc2: 1 medium, 3 lows)

- **"That failure is over" only after exit code 0** (his medium). job-status gives OK for a job with no
  exit code and a log on disk: loaded again and nothing more, or its newest run ended by a signal. The
  overlay now carries `lastExit`, and `subjectReads` answers OK for a job only when it is 0; else the
  line says that it can't be told. A service is as before: its panel's own word.
- **A run number for every failed job** (L1). Overdue, not loaded or killed, `failedRun` is the last run
  that ended. Told "overdue", then a silent failure: another number. Told "exit 1", then a clean run
  that wrote no log, still red for the log's age: another number too. Not run since: the same number, so
  the Go ahead stays. 0 means that none has ended since the job was loaded. (A 0 now used to say
  nothing, so an old Go ahead could come back with an unload or a reload; since §153 it is `maybe`.)
- **So the words no longer say "failed again".** The newer run may have ended well. The line says "The job
  has run again since and still reads as failed"; the words sent from a marked card, "That event is about
  an earlier run or outage than the one the card now shows"; the card, where the newer run's time isn't
  known, "The job has run again since, and when is not known, so this may be about either run".
- **A Go ahead's `was`** (L2) takes from the alert at the tap each thing the ledger's entry lacks.
- **The threads are searched for again** (L3, L4) in the last pass's own reading, twice: before that pass
  closes a card because its threads are all past it (a run still at it keeps the card, in the same
  window and by the same command as before), and each minute for a card open 10 minutes or more, before
  the waits are read, so the event's count, its row and its run's name are all of the same threads.

**Left, from part 3**

- A job that runs every few minutes and stays red (its log never written, say) keeps a Go ahead only until
  its next run ends. Typed words still go, and since §153 "Look again" asks for a finding on the newest run.
- A server that must stay up (KeepAlive), back up after the exit that was told, reads "can't tell", not
  "over": its last exit is still the bad one.
- A second run whose line is on disk at neither moment can still lose its card, or its place in the count.
  The seconds-fast close (`card-watch.mjs`) has the same limit, and reads later than any pass, so it is
  not asked twice.
- A run's own next call of the same tool within 5 s of the card's relay now holds the card until that
  call ends, as the seconds-fast close already did: which of the two the card is for isn't known. So
  can another run's: a call of the same tool that another run made in that window, and whose line came
  late, is found by the second search, and an answered card then stays up until that run's call ends too.

**Checked.** Server 3,296 tests (7 new), the same 81 failing by name as in part 2's run; web 640/640. The
changed test files also in `TZ=Asia/Tokyo`. Mutants: 32 of 32. "Over" is tested from job-status's own
JSON through the overlay; the late lines, from transcript files through the real sessions collector.
**Not checked:** the real `server.mjs` running, the live job-status feeding this, a browser, a web
build.

