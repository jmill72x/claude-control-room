# The ready list goes on with a tap, and what the review of the running job left (boards 59e8ac35 and 9f1033b4; built 2026-12-28, staged, not committed; needs a restart, then a web build)

**The ready list.** It was built on 12-24 and waited for a config block with two folders. Now the folders are defaults in the
code (`defaultFolders` in `server/lib/ready.mjs`), the list is made at every start, and a new row in Switches, **The ready list**, says
whether it is on. How it works: `docs/readme/always-something-ready.md`. The rule that came of it, the sixth for a build, is in the
README's Switches part: a folder is a default in the code, and config may name another.

- **Its row's id is `builds`:** `ready` is the row of the one notification, and a saved tap on that must not change its meaning.
- **Off whatever config says** (`STARTS_OFF`, as `keep`): the block names folders and can turn the list off for good, never on.
- **Asked at six places, never kept:** the ingest route (`readyOn`, before the body is read, with the words it had), the page's route
  (404, as a server without the list), the idle wake-up's names, the list's own look (taps, the 14 days, the notification), the line in
  Try it once, and the row itself (`available`). A list that is handed no answer is off.
- **Face ID as for every row.** There is no row without it: the rule is one for all ("Only the owner", in the README's part).
- **A tap in its ten seconds as the list goes off is dropped,** since the Undo is gone from the page with the list.
- **The page asks at once after the change** (`askReadyAgain`): a refused read is otherwise not tried again for ten minutes.
- **The program that keeps the list needs no change:** the 503 and its words are the same.

**The job that hangs** (`docs/readme/a-job-that-is-running.md`). The review of the build before found that a job which runs every few
minutes could hang under an old acknowledgement for good: its two-hour mark was the time of the first look, within five minutes of the
old failure, which counts as the same one. It is now two hours after that look. And:

- The lead's event says "is still running after 2 h". The exit code stays in the events' store, for the findings, and is not said.
- No false alarm when launchd is read just as it starts the next run, or gives no run number for a look. The first is bounded to one look,
  so a job that sits in a state of launchd's own is told a minute later, never hidden.
- A hang adds no failed run to the proactive count.
- A desk's page and the morning brief have true words for a job that is running after a failed run.
- The missed-run card's Ack is refused for such a job. Not for every job that reads as fine, which the review proposed: the card is
  for a run that was missed, so the job's last run was often a good one, and an Ack ahead of the alert is what the button is for.
- "Checking the release" is not said while the server only works out how a cut-off release ended (`cut` in its answer).
- Not changed: a restart of the server begins the two hours again. The doc says what follows from it.

**Left**
- On another device whose page was open, the list comes within ten minutes of the tap.
