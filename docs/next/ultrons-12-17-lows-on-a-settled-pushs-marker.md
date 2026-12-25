## 126. Ultron's 12-17 lows on §125: a settled push's marker goes in one step, #pepper's "may have posted" is its own end, two wording fixes (board d89ab36f; built 2026-12-17 on `pepper/token-lows-d`, off main f3cec42; merged as main b2af8da; a restart takes it live, no web build; Ultron's two switch-on lows on it are §127)

**T1 (a stop between the settling save and the marker's removal).** Through §125 the
pass that settled a removal's push saved its last record (every half over) as one step
of the token's queue; then `settled()` asked for a look (`boardAuth.status()`), and only
that look removed the marker. A stop between the two left a marker that the next start
read as a push that was over. Now `settled(record)` hands the last record to
board-token.mjs's new `dropOff`, which writes it and removes the marker in one queue
step, so no look, `keepOff` or other step comes between them. `dropOff` does nothing
unless the last look found no file, a marker is there and no removal's push is owed (a
later removal's spell, taken before the step runs, keeps the marker for its own push).
The record still goes first, so a removal that fails leaves how the push ended (said as
any marker that can't be kept; the next look that finds the file gone removes it), and a
record that can't be written doesn't stop the removal. The push waits for the step, as it
does for a save; the settling pass no longer calls `save`.
What T1 does not change (a premise check for Ultron): a token put back and removed again
while the server is down is still not told at the next start, with or without the fix,
because no run saw it on. Before, the start found the over marker and said the push was
over; now it finds no marker, and a start with no marker tells nothing (README, the
marker's table). What T1 closes is the over marker left between two queue steps; only a
stop between the step's two file calls (or a §125 run stopped in its gap) leaves one now,
and the start then logs the over line as before. One difference to name: a token put
back while the server is down and still there at the start was told as
`token-written-down` when the over marker was left (its file facts differ); with no
marker nothing is told, the same as after any push that settled normally.
**T2 (#pepper's `maybe` recorded as `sent`).** A #pepper post whose poster failed after
the request was out (sendFeedAlert's `maybe`) is still done and not tried again, but now
ends `maybe`, said `#pepper sent (answer not seen)` in the pushed, resumed, over and spent
lines. Ends are per half now (`BOARD_PUSH_HALF_ENDS`): ntfy and the devices keep the four,
#pepper adds `maybe`, and `carriedHalves` turns down `maybe` on ntfy or the devices. Old
markers read as before: a `maybe` that §125 kept as `sent` still reads `sent` (the two
can't be told apart), and a marker from before `end` with every half done still takes
the B1 path (told anew, pushed whole; tested). A server older than §126 (a rollback)
reads a marker holding `maybe` as not one of its records and pushes that removal whole.
**T3.** README: the crash-loop bound (five tries a half, or ten) is per removal; a token put
back and removed again is another removal, with a bound of its own. The same in
board-token-push.mjs's head comment and at `note`. `note`'s comment also names
board-token.mjs's other way to tell a removal: a start that finds the file still there
beside the marker (usable or not) and then sees it gone. That comes first in its run,
before any spell could be owed, so it never joins one.

**Tests:** server suite 2923 tests (f3cec42: 2919), the same 72 sandbox failures by name
in local TZ and Tokyo (compared with a full `git archive f3cec42`); web 472/472, both
trees. New: a `dropOff` unit test (no marker path, the token on, a push owed: nothing;
the record then the removal with no token read between; the marker already gone; a
failed removal: false, said once, the record left, the next look removes it; a failed
write: the marker still goes; a `dropOff` asked while a look waits on its read comes
after it); T1 over a real temp marker (the settling pass ends with the marker gone though
every later token read hangs, and the next start finds nothing; a later removal heard
before the step runs keeps the marker, holding its own record); T2's words in the
resumed, spent and over lines, `maybe` not tried again, a sure send over `maybe`,
per-half ends in `carriedHalves`, old markers' `sent` and B1 paths. Updated: the
save/settled expectations (the settling record goes to `settled`, not `save`), the
server.mjs wiring pin, and board-token.test's list of log calls (one more marker-failed
line). Mutation: 19 single changes plus 2 baselines, all 19 caught. Kit: my scratchpad
`pepper-1217-tokenlows-d/`.
**Not verified:** a real restart, or a real stop between the step's two file calls (the
stop is modelled by token reads that never answer); a real #pepper `maybe`.

