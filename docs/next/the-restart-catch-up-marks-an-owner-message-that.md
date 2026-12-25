## 103. The restart catch-up marks an owner message that waited (board a5824874, P2, Ultron's 2026-12-15 M1; with L3 and L4 of his lows on §102, board 52301e7b; merged as main 57b7acc, 2026-12-15, built on `pepper/catchup-late`; live with the next restart; Ultron's lows on it, and L2, are §104)

**The hole.** `/v1/unanswered` built the catch-up from `historyMessage`, which called
`leadText(m)` with no send time. The channel's `catchUp` lists the messages at or under
its cursor, ones a previous channel was handed and acked, as `[ISO m.at] jeff: text`
under `catch_up="1"`, with no `late="1"`. The case that got through: Jarvis's session is
alive but not working (a login lapse, a usage stop, a hung session) while its channel
stays up and acks; Jeff types "C&P"; Jarvis restarts hours later and the "C&P" comes back
in the catch-up as something to answer, marked only by the timestamp on its line. §102
covered only the stream's replay, which carries what was never acked.

**The fix (server only).** `leadMessage(m, sentAt)` in `server/lib/chat-socket.mjs` is
the lead's copy of a stored message (what `historyMessage` was, plus a send time).
`/v1/unanswered` passes its own `now()`, so an owner message that has waited more than 5
minutes since it reached the server starts with the late note, written at its arrival (or
the late send's tap) and delivered at the catch-up: "[Written 1:53 AM EST, delivered 5:21
AM EST: 3 h 28 min late. Read it as of when it was written.]". `historyMessage` is
`leadMessage(m)` and `/v1/history` is unchanged: a record, as of arrival. Each catch-up
message's `at`, the time on the channel's line, stays the arrival. `fitCatchUp` already
counts the note as part of the text (about 100 to 130 characters of the 7,600), so the
notes push the oldest out first, never the newest.

**Ultron's L3 (52301e7b): a clock set back is logged.** `leadTimes` marks nothing when
the send time is not later than the arrival, so a clock stepped back hides a wait.
`clockBehind(list, sentAt)` counts the owner's chat messages whose arrival is after the
send time, and `clockBehindLine` words it: once per inbound stream (the first such
message it sends) and once per catch-up (only messages the catch-up lists, at or under
the cursor). Logged, never alerted.

**Ultron's L4 (52301e7b): tests on the channel's own code.** `chat-late.test.mjs` now
imports the release worktree's channel (`~/Projects/.worktrees/jarvis-release/
jarvis-local/plugins/jarvis-channel/server.mjs`, which starts nothing on import) in place
of its copy of `lateFields`, and asks the tag `messageNotification` builds; the checks that
need it are skipped where the channel isn't on the machine, the server-side ones still
run.

**Ultron's L2 (tappedAt)** was left out here and is built in §104: smaller than it
looked, since the page already sends the tap with every message and a new field name
keeps the page's "written" line as it is.

**Channel side (Jarvis's repo, described, not built).** The catch-up tag could carry its
own mark at the next channel release: in `catchUp`, when any listed message's `at` is more
than `LATE_AFTER_MS` before the channel's clock (the same machine's clock as the server's),
add `late="1"` and `late_ids="<ids>"` to the tag's meta, and a line to `INSTRUCTIONS`
("a catch-up with late="1" lists messages Jeff wrote long before; never a fresh go"). No
server field is needed: `at` is already each message's arrival. Ultron's L5 on 52301e7b
(an instruction line that a message whose ts is more than 5 minutes old is late too) is
the same release.

**Tests.** `server/test/chat-late.test.mjs`, 4 new: the catch-up over a real socket of
five acked messages (waited 3 h 28 min; stored late and waited; a millisecond over 5
minutes; 5 minutes exactly; fresh) against the history call's copies of the same five;
`leadMessage` units with ten waited messages through `fitCatchUp`; with the channel's own
code, a stalled session's "C&P" handed over live (no `late`), then caught up 3 h 28 min
later (the catch-up line built with the channel's `isoOf` and `foldLine` carries the note)
while a message never handed over replays with `late="1"`, `written=` its arrival and
`ts` the replay; and the clock-set-back log in the catch-up. `server/test/chat-socket.
test.mjs`, 2 new: a live message that arrives while a slow replay waits for drain and goes
6 minutes later is marked late, the backlog's first line not; and the stream's
clock-set-back log, once. The four catch-up and log tests and the stream log test fail on
7c09ebb (5 of the 6); the drain test passes there too, since §102 already marks that
case: it is coverage Ultron asked for, not a regression test.

**Checked (2026-12-15).** Server 2,576 of 2,576 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,570 on 7c09ebb: six new tests); `oxlint` on the touched files: clean
but the older warning in chat-socket.test (line 78). 8 mutants in a scratch copy, all
caught: the history call given the send time, the catch-up given none, either log line
dropped, the catch-up counting messages past the cursor, the stream logging every
message, `>=` at the clock edge, the owner-chat guard dropped. Web untouched.
**Not checked:** a real catch-up through the live channel and session after a stall (the
test imports the released channel's functions; it does not run its process).

**Go-live (after C&P).** One Control Room restart with no agent runs going; it carries
§102 (7c09ebb) too if that hasn't gone live yet. No web build, no channel release. To go
back: revert and restart.

