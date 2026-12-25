## 149. What Jarvis found, when the job has failed again; and truer words for the board's token (board 1af20f3c; built 2026-12-22, merged as main e8ef74f; server and page, so a restart and a web build, in either order)

How it works: README, "What Jarvis found, on a failure's card" ("A newer failure he was not told
of") and "The board's write token" ("The lead is told").

1. **A job that fails again with no good run between keeps his last finding on its card**, marked
   as about an earlier run, with when that run was. No Go ahead: the page draws no button, and the
   server refuses one (400) whatever is sent. Typed words go. They are safe because the server works
   out the state again at the tap, the mark is part of the hash (`findingText`), so a card that did
   not show it is refused (409), and the lead's line says the card shows a newer failure.
2. **A fast flap** (recovers and fails again between two notifier passes). The events' ledger now
   keeps the alert's own `since` with each key (`events.known(key)`, was `knownAt`), and the card
   compares it with the alert's `since` now. Over `SAME_RUN_MS` (60 s) apart, either way, is another
   failure: the state of point 1. This replaces the 5 minutes' slack against the event's time.
3. **A broken token file:** the event, the log line and the health chip's row say that every write
   on the board's socket is refused, with a token or without. **A token sent to the TCP port** has its
   own reason in the lead's event (`port` in `BOARD_REASONS`), and that event says "request", since
   the port refuses a token on every route.

**Found on the way, and in**

- With a known start when he was told and none now (job-status gives no answer for a minute), an
  earlier finding would have turned back into a current one with Go ahead. It gets none until the
  start can be read (`failedAt` in `/api/findings`).
- An event still waiting, or never delivered, when the job failed again was shown as "not told of
  this one" (held back). The card now says where that event stands.

**Left**

- Two runs of a job that ended within about a minute of each other can read as one: job-status gives
  a log's age in hundredths of an hour, so one run read twice differs by up to about 37 s. Over 97 s
  apart is told apart, under 23 s never. Closing it needs the exact time from job-status.
- A job's start is its log's time, not the run's. §151 compares launchd's run count and the exit code
  as well, so a newer run that wrote nothing to its log is seen; what is left of it is there.
- With no start known when he was told, or an entry the ledger wrote before this went live, a newer
  failure is seen only when it began over 60 s after the event (or by §151's count or code, where the
  ledger has them). A job whose start is never known
  keeps §147's rule (said on the card, Go ahead for 24 h).
- A restart of the server gives a service that is still down a new start, so its finding can be
  marked as about an earlier outage when it is not. A late line in a job's log can do the same to a
  job. Both cost a Go ahead and give none.
- A Go ahead given before the job failed again, and still queued for him: since §151 its line says so.
- He is still told once while a job stays red. A new event for each failure would spend the caps.

**Checked.** Server 3,262 tests, the same 81 failing by name as 53cae91 (the sandbox refuses Unix
sockets); web 638/638, also in `TZ=Asia/Tokyo`. Mutants: server 35 of 37, web 18 of 19. Two of the
three left drop `since` at a ledger write that the same pass repeats with it; the third is the
page's `SAME_RUN_MS`, which the server's test holds equal to its own. Headless Chrome on a scratch server and build, 320, 390 and 820, light
and dark: every state of §147 and the earlier run, words sent from it, contrast and width.
**Not checked:** a real iPhone or iPad, the live server, a real job's flap.

