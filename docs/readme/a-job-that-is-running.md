### A job that is running is not a failed one (2026-12-28)

launchd gives the exit code of the run that **ended**. While a job runs, that is still the run before's, but the job's log is
already this run's. The two read together, in the middle of a run, made an old failure look like a new one of this minute: an
event for the lead about a job that then ended clean, and an acknowledgement of the old failure that no longer matched, because
it is matched by the failure's time.

So the server keeps each job's last failure by its **run number** (`createRunWatch` in `server/lib/health.mjs`; launchd counts a
run as it starts, so the last one that ended is one back while a job runs). At each look at a job that is running:

| What the exit code belongs to | What is said |
|---|---|
| the failure that was known already | that failure, with the time it had: nothing new, and its acknowledgement goes on holding |
| a run that ended since the last look, with the next one already going | a new failure, told at once |
| nobody can say: this server started in the middle of the run | no failure, the row says "Running"; the look after the run's end decides |

- **A failure is told as soon as before.** The first look after a run's end (they come once a minute) has it.
- **Two hours at most** (`STILL_RUNNING_MS`), from the first look that saw the job running. After that it is failed as of that look, in
  the words "Still running after 2 h", also when the old failure was acknowledged for longer. So a job that hangs can't hide one for
  good. Two hours is what an acknowledgement allows after a job's next run. It is kept in memory: a restart of this server begins it again.
- **A failure for more than the exit code** (its log is too old as well, say) is never held back.
- One reading serves every reader: the crons panel, the Jobs list, the alerts, the acknowledgements, the lead's events and the
  proactive check's count of failed runs. A row's `lastRunAt` is still when its log was written; `failedAt`, on a failed job that is
  running, is when the failure was, and `failedSince` picks between them.
- **Without job-status** (it gave no answer) the crons panel has launchd's own list alone, with no times and no run numbers: none of this applies.
