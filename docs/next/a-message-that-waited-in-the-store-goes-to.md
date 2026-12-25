## 102. A message that waited in the store goes to the lead marked late (board dacb4f5d, P2, Ultron's 2026-11-30 M1 on channel 0.4.12; merged as main 7c09ebb, 2026-12-15, built on `pepper/replay-late`; live with the next restart; the catch-up's half and Ultron's lows on it are §103)

**The hole.** A message stored on time while Jarvis's session or its channel was down
waited in the store, and the replay at the next `hello` sent it down `/v1/inbound` with
only `at`, the time it reached the server. The channel (0.4.12 on) puts `written=` and
`late="1"` in the tag only when the line's `composedAt` is more than 5 minutes before its
`at`, and the server sent `composedAt` only for a send stored late (§23). So a "C&P"
typed during an outage reached Jarvis hours later with no mark and no note, and the
channel's instruction ("ts when it arrived") called the arrival at the server the arrival
at the session.

**The fix (server only; the released channel 0.4.13 needs no change).** `leadTimes(m,
sentAt)` in `server/lib/chat-late.mjs` gives the two times the lead's copy carries: handed
over within `STALE_SEND_MS` (5 minutes) of reaching the server, `at` is `m.at` and
`composedAt` is the late send's own, as before; handed over later, `at` is the send time
and `composedAt` is the late send's own, else `m.at` (the Send tap is at most 5 minutes
before `m.at` for a message stored on time, so `written=` is right to within that).
`leadText(m, sentAt)` builds the note from the same times ("[Written 1:53 AM EST,
delivered 5:21 AM EST: 3 h 28 min late. …]", the prefix Jarvis's style keys on).
`toInbound(m, { sentAt })` uses both, and the stream's `deliver` passes `now()`. Callers
that pass no `sentAt` (the history call, older tests) get what they got; the restart
catch-up passes its own time since §103.
So the tag's `ts` is when the message reached the server, or, on a line sent more than
5 minutes after that, when the line went: within 5 minutes of when it reached the
session either way, which is what the channel's instruction already says. Proved with
the released channel's own code: a scratch script fed new and old lines to
`messageNotification` from the release worktree's `server.mjs` (0.4.13): a message
waited 3 h 28 min now gets `ts` = the send, `written=` = its arrival, `late="1"` (main:
`ts` only); 5 minutes exactly stays unmarked, 5 minutes and 1 ms is marked; a late send
delivered at once and a live one are as before.

**Choices.** The line's `at` moves rather than the channel learning a new field: it is the
only way the live channel marks the line, and the channel uses a message line's `at` only
for `ts` and the late check (dedup and acks go by `seq`). Ultron's own option (`written=ts`
with `ts` reworded as "when it reached the Control Room") needs a channel release, so it
is not taken; if the channel's instruction is ever reworded, `ts` is "when it reached
you", not "when it reached the Control Room". The store, the page and `/v1/history` keep
`m.at`. The restart catch-up (`/v1/unanswered`) added no wait note here; it does since
§103.

**Docs elsewhere, not changed (Jarvis's repo, busy):** `docs/jarvis-os-channel-golive.md`
§9 says the server sends `composedAt` "only for a message stored more than 5 minutes after
the page's Send tap"; it now also sends it for a message sent down more than 5 minutes
after it reached the server, with `at` the send time. The channel's comment above
`lateFields` says the same. Neither changes any behaviour.

**Tests.** `server/test/chat-late.test.mjs`: 2 new. A replay over a real socket of five
messages (on time at T0 and replayed 3 h 28 min later; stored late and replayed; a
millisecond over 5 minutes; 5 minutes exactly; stored as the channel came back), with the
channel's own rule applied to each line; and `leadTimes`/`toInbound` unit cases (the edge,
a clock set back, times that aren't ms, a verdict unchanged). The first fails on main
("C&P" goes with `at` T0 and no `composedAt`); both fail there (`leadTimes` is new).
`server/test/chat-socket.test.mjs`: the "between" fixture's `at: 0` (1970) now takes the
store's clock, since a message from 1970 is now sent marked late.

**Checked (2026-12-15).** Server 2,570 of 2,570 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,568 before: two new tests); web 464 of 464; `oxlint` on the touched
files: clean but one older warning in chat-socket.test (line 78). 12 mutants plus two
no-change baselines in a scratch copy, all 12 caught (no send time from the stream, `>=`
at the edge, `at` kept, the arrival over the tap time, no `composedAt`, either guard, the
note's delivered time, `leadText` or `toInbound` ignoring the send time, the line's `at`).
**Not checked:** a real outage replay through the live channel and session (the scratch
script ran the released channel's tag code, not the process).

**Go-live (after C&P).** One Control Room restart with no agent runs going; no web build
(no page code changed), no channel release. To go back: revert and restart.

