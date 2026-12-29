# A running job is not a failed one, and the release card comes with its switch (boards e75fda2f and 8758cada; built and live 2026-12-28; what its review found is in `2026-12-28-ready-list-switch.md`)

**The false alarm of 12-27.** A clean run of a weekly job was told to the owner as a failure. Proven from the event's own
words, the log and the code: the event had exit code 1 with the time of the new run, and those two go together only in a reading
from the middle of the run. Before it the time is the week-old run's, after it the code is 0. The run took under a minute and the server looks once a
minute. The event went out nearly two minutes after the clean end, because the crons panel may use a reading a minute old and the notifier looks later still.
`server/test/running-job.test.mjs` shows it: most of its tests fail on the code before.
How it works now: `docs/readme/a-job-that-is-running.md`.

**The release card.** The page asked every five minutes while the switch was off and nothing told it that it had gone on; the
server looks only when a page asks. Now the switch does both: the page asks right after Face ID (and once more if a request was
on its way already), and the server asks the script for its card at once. Until the card is there, the row in Switches and
Needs you say "Checking the release". Face ID, the checks and the card's words are untouched.

**Choices**
- The server's look is the one a page's request makes (`lookNow` is `refresh`): the same conditions, `--card` only.
- The line also shows for the seconds after a new offer or a restart of this server: it is the server's `checking`, not the page's guess.
  With no answer from the server it is not shown.
- A held job is `quiet` on both panels, not a new state: a page from before would draw an unknown one as failed.

**Left**
- A switch turned on with another device shows here at the page's next look (up to five minutes, or on coming back to it).
- When job-status gives no answer, an acknowledged failure reads as new, as before: launchd's list has no time to match.
