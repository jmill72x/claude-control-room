## 128. The idle wake-up counts builds: it goes while fewer than 2 build runs are live, a review running or not (board 1defcada, P1 by Jeff's 12-17 22:37 "Just get it fixed"; built 2026-12-17 on `pepper/idle-build-count`, off main 21bbfea; staged, not committed; a restart and one config line take it live, no web build)

**The cause.** The idle wake-up held whenever any agent run was live (`idleCheck`'s first
answer was `running` on any row of the live list). The standing rule is two build runs at
all times while the session is under 75% and the all-models weekly under 90%, and Jarvis
spends long stretches with only an Ultron review running. So 0 builds sat for hours with
no wake-up, and on 12-17 Jeff had to remind Jarvis four times or more that nothing was
building.

**The fix.**
- `lib/live-agents.mjs`: each live row gets a `kind` (`kindOf`): `build` (a subagent run
  of a roster agent that is neither the lead nor a reviewer), `review` (a run of one of
  `roster.reviewers`, a subagent or a `--agent` run) or `other` (a helper not on the
  roster, such as Explore, Plan, general-purpose and web-fetch; a run of the lead's own
  type; a routine's `--agent` run). Builds in any session count. The page gets the extra
  field and ignores it.
- `lib/roster.mjs`: `roster.reviewers`, a list of keys on the roster, never the lead's.
  Anything else is a `config:` line. The real keys live in the gitignored config only.
- `lib/proactive.mjs`, `idleCheck`: `running` (held) now means 2 or more rows that are, or
  may be, builds (`IDLE.builds`). A row of no known kind may be one, and so may a live
  subagent with no meta file (`unplaced` past the listed rows in no named session). A
  list cut at 20 (`more`) holds. With fewer, the rest of the checks run as before
  (partial read, the lead's own card, session 75%, all-models weekly 90%, open work) and
  the fields carry `builds`, `reviews` and `others`. A partial sessions read now also
  holds the wake-up while one build or a review is live, since a second build could hide
  in what it missed.
- The answer to a wake-up (`answersWakeUp`) is now read on every pass, not only while
  `running`, and only from rows that are or may be builds. So when Jarvis starts one build
  after a wake-up, the next one comes 15 minutes later, saying 1 build is live, rather
  than after the back-off. A review he starts answers nothing, and the back-off runs (1 h,
  2 h, 4 h).
- `lib/proactive-text.mjs`: `checkIdle` requires `builds` (0 or 1), `reviews` and
  `others`. The first sentence is now `Builds below 2: 0 build runs live (1 review).`,
  with the rest unchanged, for example `... 12 open board items have no ask (2 P1).
  Session at 41%; weekly (all models) at 73%.` A subagent's waiting card follows the
  count as its own sentence. The sent-log line starts `0 build runs live (1 review, 0
  other);`. The start line adds `below 2 builds` and the reviewers' keys, or says that
  none is set.
- Unchanged: the event's source and name (`proactive`/`idle`, already in the channel's
  `EVENT_NAMES`), the 5-minute settle, the 15-minute gap and the 1/2/4 h back-off, the
  events ledger's 15-minute floor and 48 a day, quiet hours and their switch, and the kill
  files.

**Go-live (all three for Jeff or Jarvis; none is done):**
1. C&P this branch.
2. Before the restart, add `"reviewers": ["ultron", "shuri"]` inside `roster` in
   `server/config.json` (Jarvis edits config; keep a backup). Without it, Ultron's and
   Shuri's runs count as builds. One review still fires (1 < 2) but is called "1 build
   run live", and two reviews hold the wake-up.
3. Restart the Control Room. The start line should end
   `idle wake-up on (nights too; below 2 builds, reviews by ultron, shuri are no builds)`.
   Check that there is no `config: roster.reviewers` line.
Jarvis's own style (`~/Projects/jarvis/output-styles/jarvis.md`) still says this event
"means no agent run is live". It needs the new reading (fewer than 2 builds live; start
2 minus the live builds), and that edit goes through Jarvis and Jeff.

**Tests.** The server suite ran 2933 tests in each TZ (local and Tokyo, umask 077); the
same run on 21bbfea gave 2928. Both had the same 72 sandbox failures, compared by name.
Web: 472/472 on both. New or rewritten tests:
- proactive-idle: a review alone fires, one build plus one review fires, two builds don't,
  and the gates (session 75%, weekly 90%) hold with a review live or none; reviews and
  helpers in any number never hold; unknown kinds and bare runs count as maybe-builds;
  a cut list holds. Through the check: a review running for hours still brings wake-ups
  on the back-off; one build after a wake-up brings the next 15 minutes on with `builds:
  1`; two builds stop them. The start line, and a source pin that server.mjs passes
  `roster.reviewers`.
- live-agents: each row's kind (build, review, other: the lead's type, Explore, Plan, a
  direct run of a non-reviewer); no reviewers means a roster run is a build.
- page-config: `roster.reviewers` parsing and its problems.
- The words and fixtures in proactive-approval-wait, proactive-idle-reset,
  proactive-idle-events, stuck-run-card and live-background (the 12-01 replay: its one
  run is now one build, and two such runs hold).
Mutation: 14 single changes plus a baseline, all 14 caught (the old any-run rule,
reviewers ignored, one build enough, a review answering, unknown and bare runs not
counted, the cut list, direct and lead-type runs as builds, answering only while
running, reviews dropped from the words, `checkIdle` without its builds check, the lead
as a reviewer, bare runs not net of placed rows).
**Not verified:** a real restart, a real wake-up reaching Jarvis with the new words, and
the live start line with the real reviewers.

