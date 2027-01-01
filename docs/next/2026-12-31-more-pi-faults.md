# More of the Pi's faults wake the lead (built 2026-12-31; a restart, and a web build for one line of help)

The first build (`2026-12-31-a-pi-fault-wakes-the-lead.md`) told the lead of the five faults that the watch's state word can say.
Four more only rang through the watch's own page. The server can now tell him of those too, as soon as the watch writes them down.
**Until the watch's half is built, nothing new is told**; the rest below (the start, the cap, the words) works with the watch as it is.

| Word | What the event says after `Service <name>` | On the chip |
|---|---|---|
| `SAFETY_OFF` | has a safety job that is switched off | safety job off |
| `SHARE_GONE` | has a shared folder that isn't mounted on the mini | share not mounted |
| `CHECK_LATE` | is overdue for its monthly disk check | disk check late |
| `DISK_LOST` | has lost a disk from its mirror | disk lost |

They are rows of the same table as the five (`PI_TOKENS`, `server/lib/health.mjs`), marked `side`.

## The contract, for whoever builds the watch's half

**A second file, `<state file>.faults`,** in the state file's folder: its path is the state file's with `.faults` at the end, and
there is no setting for it. The state file, its words and its rules stay exactly as they are, with one rule more:

- **The state file's modification time is now the fault's start,** so it must never be written again with the word it already holds, nor touched.
  The watch keeps to that today (it writes only when the word changes). Its README says that the file's age means nothing; that line
  has to say this instead.
- **The watch must page for a lost disk by itself, whatever the state word is.** A watch that pages only when the word changes is silent when a disk goes while the
  Pi is `DEGRADED` already, and no push is made here for the Pi: the lead would get his event and the owner's phone would not ring. So this
  half goes on top of the watch that remembers the mirror's disks by themselves and pages for each loss, never on one from before it.

The second file:

```
SAFETY_OFF 1798700000
DISK_LOST 1798703600
END
```

- **One line a fault that is there now:** the word, one space, and since when, in whole seconds since 1970 (ten digits). Any order,
  each word at most once. Nothing else on the line: no name, no count, no reason.
- **`END` is the last line, always.** With nothing wrong the file is `END` alone. A newline after it may be there or not. At most 512 bytes, ASCII.
- **Written at every run,** also when nothing changed, as the run's last step but the house's line, and after the state file. Its age is how the server knows
  that this watch still writes it: over 15 minutes old, it says nothing.
- **Whole or not at all:** to a `.tmp` beside it, then renamed. If it can't be written, leave the old one.
- **The time is that of the run that put the word in, and it stays the same for as long as the word stays:** carry it over from the file before.
  A time made anew at each run (they are about 300 seconds apart) is never five minutes old here, so the fault would never be told. A carried
  time has to be ten digits and not ahead of the clock; one that isn't, or a file that is missing or can't be read, gives this run's time.
  **Test it:** two runs in a row with the same fault leave the same line.
- **Expected:** a `.faults` file lost while a disk is missing makes one extra event, since `DISK_LOST` then looks newer than the `DEGRADED` it caused.
- **When a word goes in and comes out,** each by the watch's own rule:

  | Word | In | Out |
  |---|---|---|
  | `SAFETY_OFF` | the run that pages that a job is off, after the watch's wait | the run that pages "back on", or drops that alert: so not when the job is on again, but half an hour later |
  | `SHARE_GONE` | the run that pages for it, after the watch's wait | the run that finds every share mounted |
  | `CHECK_LATE` | the run that pages for it | the run that sees a check running |
  | `DISK_LOST` | the first reading that misses a disk, with no wait | see below |

  A page that is held back or couldn't be sent changes nothing in this table: the word goes in and out as if it had gone out.
- **`DISK_LOST` goes in whatever the state word is,** `DEGRADED` too, and also when both disks are gone. A mirror that isn't there at all, or was never started,
  counts as lost when the rest of the Pi was read. The one wait is the watch's own: while the Pi is still starting, a mirror that isn't there takes a second
  reading, as its page does.
- **`DISK_LOST` comes out** in the first run that finds both disks in step and **either** finds the Pi `DEGRADED` all the same (something else is
  wrong), **or** leaves a state file that doesn't say `DEGRADED`. Not before: when the next word is waiting for its second reading, the state file says
  `DEGRADED` for one run more, and without `DISK_LOST` beside it that would be told as a new fault, days old. **Test it:** both disks back while Kuma
  doesn't answer leaves `DISK_LOST` in the first run, and takes it out in the second. A disk that is being rebuilt is still lost.
- **A run that can't tell** (the Pi is down, no SSH, half a reading, or parts of it that don't agree) keeps that word's line as it was. So does a check that didn't run. The file is
  written anew all the same.
- **Taking the watch's half out again:** delete the file. Left behind it does no harm, since it gets old.
- It is one more side file, so the watch's list of names that a test may never touch needs `.faults` and `.faults.tmp`.

**Old and new together**

| | Older server | This server |
|---|---|---|
| **Older watch** | as today | no second file: only the five words, and no trouble logged |
| **Newer watch** | reads the state file as ever, never opens the second | all nine |

So for these four words either half can go live first. **For any later word the server goes first.** A word it doesn't know makes no event; the known ones in the file
still count, but the file is then no all-clear: while it holds such a word, a told side fault that ends and comes back is not told again. That also holds for a file that is missing, old, cut off or unreadable. What is wrong with it is
logged once, in fixed words (`health: the Pi watch's faults file …`).

## Why so

- **Not more words in the state file.** An older server takes the whole file as one word: with two in it, it would read "unknown" and lose
  an outage it knows today. And that file's time is the fault's start (below), which a second list would move at each change.
- **A lost disk is one fault.** It makes the state word `DEGRADED` by itself, so a `DEGRADED` that began with the loss, or after it, raises no card of its
  own. One that was there five minutes or more before the loss stays, and the disk is told as a second.
- **No guard here against `DISK_LOST` coming out too early** (the contract above keeps it in). With that word gone, this server can't tell a state word that is
  one run late from a service that is really broken, and hiding the second would be worse. It could only wait, and a wait is lost at a
  restart and too short for a watch that runs late. The watch knows which it is.
- **A fault keeps its start.** Ultron proposed the state file's modification time, and it is right, because the watch writes that file only when the word changes and
  keeps everything else in other files (read in its script, not assumed). One thing is different from the proposal: a time ahead of the
  clock is not taken as now but dropped, for what the server saw itself. Taken as now it would move at every pass, and the fault would
  never be told. The side faults bring their own time, since their file is written at every run.
- So an acknowledgement, the Go ahead and "since you were last here" hold across a restart. An event for a fault a day old or more gives its date.
- **The Pi's own cap is 3 an hour and 8 a day** (`PI_LEDGER` in `lib/events.mjs`). It counts toward nobody else's 6 and 30.
  The source stays `service`, a name the lead's channel knows. **A lost disk goes past that cap,** by name, once an hour
  (`PI_DISK_LEDGER`): a count that comes hours later must not be how he hears of it. One that goes again within that hour is counted.
- **After a start each fault is judged by itself:** one that ended while the server was down is forgotten even when another is left, so its return is told.
- **Words:** the acknowledgement's notice says "a fault on the Pi (there since …)", the held-back line "N more faults on the Pi", and the card's
  help says neither outage nor down.

## Left

- The watch's half.
- **A second trouble under the same word is still not told here:** another safety job off while one is, or the second disk after the first. The first the watch
  pages for; the second only once it remembers the mirror's disks by themselves (above).
- A few other checks still reach only the watch's own page.
- The lines about a queued Go ahead (`lib/finding-note.mjs`, `web/src/lib/orbit/findings.js`) still say "outage" for any service, the Pi's faults too.
- Other services still begin again at a restart.

**Checked:** `server/test/pi-events.test.mjs` and `health-collector.test.mjs` (the real file read from a disk); 41 mutants, each caught. Not seen: a real
fault, and a file the watch wrote.
