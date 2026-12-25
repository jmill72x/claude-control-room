## 125. Ultron's 12-17 lows on §124: `again` stays with its own removal, the marker keeps how each half ended, listeners each on their own (board 419102e4; built 2026-12-17 on `pepper/token-lows-c`, off main d41f5a0; merged as main f3cec42; a restart takes it live, no web build; Ultron's 12-17 lows on it, T1-T3, are §126, which moves the settling save below into the marker's removal step)

**Low 1 (`again` carried over to a later removal).** A removal spell marked `again`
(§124) stayed marked when the token was put back and removed again while its push was
owed: the later removal joins the spell, so a restart that then found the record spent
told it without a push. Now `note` drops the mark when a removal word joins an owed
removal spell (board-token.mjs tells a removal only after a look saw the token on, so a
joining word is always a later removal) and saves the record at once, so the marker
loses it before the next try 15 minutes on. A save handed to `keepOff` before that look
can still land after it, but the join's save is queued behind it, so the marker ends
current. Not taken: a fresh spell for the later removal, which would push the same alarm
again while the first push is still retrying.
**Low 2 (spent couldn't tell sent from out of tries).** Each finished half now carries
`end` on the marker: `sent`, `none` (nothing to send to), `gave-up` (every try failed) or
`cut-off` (tries used up, the last cut off by a stop before its answer was kept). The
spent line names each: `...twice. How its last push ended: ntfy last try cut off by a
stop (whether it went is not known); no device to push to; #pepper sent`. A marker from
before `end` still reads (`settled (whether it was sent is not recorded)`). A carried half
whose tries were used now reads `last try cut off by a stop`, not `not sent` /
`devices failed` (§124), and a carried done half says how it ended (`ntfy sent before a
restart`). Two additions of mine, left for Ultron to judge (Jarvis, 12-17): (a) the
record is also kept after the pass that settles a push, since without it the halves
that finish on the last pass, the ones in question, never get an end (since §126 it is
written in the same step that removes the marker, not as a save of its own); (b) a record whose
halves are all done with known ends is a push that was over, so `resume` takes it, logs
`board: a removal's push of the write token was over when the last run stopped, before
its marker went (...): nothing is sent again`, sends nothing, and the start's own look
removes the marker. Without (b), (a) would make a stop just after the settling save tell
the removal anew and push it again through B1. Records with an end not known still go
the B1 way. The largest record (every half `gave-up`, `again`, extreme file facts) fits
the marker's 512 bytes (tested).
**Low 3.** A comment at `keychainReadable`: the open has no time limit; the file is taken
to be on local disk.
**Low 4.** server.mjs's `onChange` calls `boardOffPush.note` first, and each listener
(the push, the bundles' `noteToken`) sits in its own `try`, so one that throws never
keeps the next from hearing.

**Tests:** server suite 2919 tests (d41f5a0: 2909), the same 72 sandbox failures by name,
in local TZ and Tokyo; web 472/472, both trees. New: low 1 unit (mark
dropped and saved at once on a join, no save on a plain join or a change, a resumed
`again` spell too) and over a real temp marker (pushed anew, token back and removed
again, marker loses `again`, the run stopped after its last try, next start pushes the
later removal anew); low 2 ends per half (sent, none, gave-up, saved after the settling
pass, gave-up while another half is owed), `carriedHalves` takes `end` only on a done half
and only the four words, spent line words, resumed line words, the over record (unit and
real marker: nothing told or sent, marker gone), the largest marker fits; low 4 source
pin (order and wrapping). Updated: the saved-record and line expectations that now carry
`end`. Mutation: 30 single changes plus 3 baselines, 29 caught; the one survivor is
equivalent (`half()`'s `h.done &&` guard: a half not done never has an end). Kit: my
scratchpad `pepper-1217-tokenlows-c/`.

