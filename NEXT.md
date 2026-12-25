# Next

What's unfinished on this dashboard, written so a fresh session can pick it up cold.
The README covers setup and architecture; this file is only the open items.

§1–§100 are in [docs/NEXT-archive-1.md](docs/NEXT-archive-1.md), with their text and numbers unchanged, so a "NEXT §n" or "NEXT.md §n" with n up to 100, anywhere in the repo, means that file's §n.

## 101. Ultron's four lows on §100: a stale Revoke again, a failed try again alerted on every tap, the landed alert's name, the Face ID path's kind (board 55d78cd7; merged as main 44e76e5, seen 2026-12-15; built on `pepper/devlows3-lows`; live with the next restart and web build)

1. **Revoke again on a list loaded before a restart revoked an active device or key in one
   tap.** A restart reads the files, where a held revoke never was, so the device (or key)
   is active again and the server's `unwritten` is empty; the page's stale Revoke again
   sent the plain DELETE, which revoked it with no Confirm. Revoke again now sends
   `?again=1` (`revokePath` in `web/src/lib/orbit/chat.js`, through `chatApi.js` and
   `useChat.js`), and both stores take `revoke(id, by, { again: true })` as "try a held
   revoke's write, nothing else": not held, a 409 that says why
   (`REVOKE_AGAIN_WORDS` / `KEY_REVOKE_AGAIN_WORDS`: "nothing was revoked: the revoke
   this list showed no longer holds (the server restarted since), so the device is paired
   again; revoke it from the list, with Confirm", or "nothing to try again: that revoke is
   on file already"), an id that is no row a 404. The device route never opens a Face ID
   ask for `again` (a held device is revoked, so it holds no passkey; the store decides).
   The sheet's 409 or 404 on a Revoke again loads its list again, so the row shows its
   plain Revoke. A first revoke (Confirm) and `chat-pair shortcut-revoke` send no mark and
   are as they were. **Found on the way:** the sheet loads its lists again on most
   re-renders of the Chat tab (its `load` depends on the hook's `chat` object, a new one
   each render), so a reopened stream after a restart usually refreshes a stale list
   first; the window was a tap before that, or a refresh that failed. The server-side
   mark closes it whatever the page does.
2. **A try again that failed as well pushed an alert on every tap.** The stores now mark
   such an event `repeat: true` (a held id whose write fails again; for keys, in
   `writeRevokes`, by name at the Mac too), and the chat's event handler
   (`server/lib/chat-events.mjs`, `isRepeat`) logs it and pushes nothing. Its line ends
   "tried again and still not written (alerted at the first failure only)", with who
   tried for a device. Per id, the first failure alerts, the rest are logged.
3. **The landed alert named the last one who tried again.** A held revoke keeps who made
   it: `unwritten` is set only at the first failure. The `retried` event still names who
   tried again (it is that try's own).
4. **The Face ID path's done-on-507 matched the answer's shape only.** `handle` in
   `server/lib/machine-asks.mjs` now also requires `a.kind === 'revoke'`; any other kind
   whose run answers that shape ends **failed** (409 "Face ID passed, but it could not be
   done: …"), status 507 in its outcome.

**Files.** `server/lib/chat-devices.mjs`, `server/lib/shortcut-keys.mjs`,
`server/lib/chat-routes.mjs`, `server/lib/shortcut-routes.mjs`,
`server/lib/chat-events.mjs`, `server/lib/machine-asks.mjs`, `web/src/lib/orbit/chat.js`,
`web/src/orbit/chatApi.js`, `web/src/orbit/useChat.js`, `web/src/orbit/Chat.jsx`,
`README.md` (the devices route, "Shortcut keys"), this section. Tests:
`server/test/revoke-unwritten.test.mjs` (2 new; 2 changed for `repeat`; a `restart`
helper), `server/test/passkey-asks.test.mjs` (1 new: `?again=1` on the last holder opens no
ask), `server/test/machine-asks.test.mjs` (1 new), `web/test/orbit-devices.test.js` (1
new), `web/test/orbit-machine-ask.test.js` (the hook's pinned line).

**Checked (2026-12-14).** Server 2,568 of 2,568 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,564 before: four new tests); web 464 of 464 in both zones (463 before);
`oxlint` on the touched page files: clean. 26 mutants plus two no-change baselines in a
scratch copy, all 26 caught (each store's and route's `again`, both 409 words, the 404,
the route's no-ask rule, the page's path, both Revoke again buttons, the API's options,
the stale test; the handler's `isRepeat`, both stores' `repeat`, its words; the first
`by` in both stores; the ask's kind). A scratch build (the live `web/dist` untouched)
served by a scratch server with a held device and key, in headless Chrome at 390 px: the
server restarted (files read again) while the sheet kept its old lists, Revoke again on
each showed the 409's words, revoked nothing, told nothing, and the lists came back with
a plain Revoke; both DELETEs carried `?again=1`; no sideways scroll, no page errors.
**Not checked:** Safari/WebKit (none on the mini), a real restart of the live service with
a held revoke, a real alert post.

**Go-live (after C&P).** One Control Room restart with no agent runs going, and one web
build. Either order is safe: the old page sends no mark, so on the new server it behaves
as today (the stale-tab hole stays open until the build); the new page's `?again=1` on the
old server is ignored, as today. The alert cap and the landed name need only the restart.
To go back: revert, restart and build.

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

## 104. The late note stays first in the catch-up; the channel import can't reach the live socket; lateness is measured from the Send tap (board 52301e7b, P3, Ultron's 2026-12-15 lows on §102 and §103, with his L2; merged as main 30e3779, 2026-12-15, built on `pepper/late-lows`; live with the next restart; Ultron's three lows on it are §105)

**1. The catch-up's note order.** When older messages were left out, `fitCatchUp` put its
note in front of the oldest listed message, so a waited one read "[Catch-up: 3 older …]
⏎ ⏎ [Written 1:53 AM EST, delivered 5:21 AM EST: …] ⏎ C&P" and no longer *started* with
the late note, which is what Jarvis's style looks for. Now `withLeftOut` (in
`lib/chat-catchup.mjs`) puts the left-out note right after a late note at the very start
of the text ("[Written …] ⏎ ⏎ [Catch-up: …] ⏎ ⏎ C&P"), and in front only when there is
none. The late note is found by its shape (`lateNoteStart` in `lib/chat-late.mjs`, a regex
for exactly what `lateNote` writes, anchored at the start and followed by the gap or the
end), since the catch-up gets the lead-form text only. A text the owner typed in that
shape already starts with "[Written ", so nothing the lead reads changes for it. The
cost is the same note and gap as before, so the room accounting is unchanged.

**2. The test's channel import.** `chat-late.test.mjs` imported the release channel's
`server.mjs` with the real `$HOME` and environment and trusted its `isMain` guard: a
release whose guard broke would have run `main()` in the test process, and `makeConfig`
takes its socket from `$HOME` (`~/.local/state/jarvis-os/channel.sock`) or
`JARVIS_OS_SOCKET`. Now `test/helpers/channel-away.mjs` (`importAway`) first points `$HOME`
at a temp folder of its own and drops every `JARVIS_` and `XDG_` variable, and leaves it
so for the rest of the file's process (each test file is its own process under `node
--test`), so a channel that reads its config later, after an await, still finds the temp
folder. The channel's path is read under the real home before that. The account's own
home (`os.userInfo().homedir`) is left alone, so the channel's `isAccountSocket` still
knows the live socket when the test asks it. The import stays in-process (a child
process would have to serialise every `messageNotification` call). `chat-catchup.test`
reads the channel as text and imports nothing, so it needed no change.

**3. Ultron's L2: the tap time (`meta.tappedAt`).** Every message sent from the page now
keeps its Send tap: `sendMeta` (in `chat-late.mjs`, used by `POST /api/chat/messages`)
stores `{tappedAt}` (the body's `composedAt`, else the `clientId`'s stamp, as
`composedAtOf` already read it, never later than the arrival) and, for a send stored
late, `{composedAt, tappedAt}`. `leadTimes` measures from the tap (`tappedAtOf`: a valid
`tappedAt` at or before the arrival, else a late send's `composedAt`, else the arrival): a
message handed over more than 5 minutes after its tap is late on the stream and in the
catch-up even when neither leg was over 5 minutes, with `at` the send time and
`composedAt` (the tag's `written=` and the note's "Written") the tap itself. So 4 minutes
on the way plus 4 in the store is now marked "8 min late"; before, the two 5-minute
allowances could add up to about 10 minutes unmarked. A long wait in the store now gives
`written=` the tap rather than the arrival. Unchanged: the history call (a message stored
on time is within 5 minutes of its tap by definition), a send stored late handed over at
once, a Shortcut send or any message stored before this (no tap: measured from the
arrival), and a clock set back (marks nothing; §103's log). **The page needs no change**:
`meta.composedAt` still means "stored late", and the page's "written" line
(`writtenWords` in `web/src/lib/orbit/chat.js`) reads only that; `tappedAt` is a new key
the page and the channel ignore (the channel reads only `meta.routine`). No migration:
older messages just have no `tappedAt`. Device clock: the tap is the device's clock, which
the stale-send rule already trusts to within 5 minutes; a device a few minutes slow now
makes a replay marked late sooner.

**Tests (5 new, 7 changed).** `server/test/chat-catchup.test.mjs`, 2 new: ten waited
messages through `fitCatchUp` with the oldest left out, where every listed text starts
with "[Written ", the oldest reads late note, left-out note, message, the room holds and
the channel's line shows "] jeff: [Written … ⏎ [Catch-up: N older"; plus a plain message
(note in front, as before), a files-only waited one (no trailing gap), a cut one, and
look-alikes; and `lateNoteStart` against `lateNote`'s forms (same day, another day, days
late, a clock change) and non-notes. `server/test/chat-late.test.mjs`, 3 new: the import
guard (a stand-in channel with its guard "broken" records where it would dial, after the
test sets `JARVIS_OS_SOCKET` to the account's socket and `JARVIS_CHANNEL_TEST=1`: the
temp home's socket and no `JARVIS_` variables; the released channel's own `makeConfig()`
agrees and `isAccountSocket` says false); L2 over a real socket (tapped at T0, stored 4
min later, replayed and caught up at T0 + 8 min: marked, `written=` T0 through the
released channel's tag; 5 minutes from the tap exactly is not; a millisecond more is; no
tap known is measured from the arrival; history unchanged); and `sendMeta`/`tappedAtOf`/
`leadTimes` units (bad taps ignored, Shortcut and old messages, stored late with and
without `tappedAt`). Changed: 7 assertions in 5 older tests that pinned a send's `meta` as
`null` or `{composedAt}` now expect `tappedAt` beside it. **On 57b7acc** (its server code
with these test files laid over it, a scratch export): the 4 new behaviour tests fail
(the left-out order, `lateNoteStart`, both L2 tests), and the 5 older tests fail on the
new `meta` shape. The import-guard test is a test-file fix, so it passes on that export
(it carries the new import); it fails when the scrub is taken out (mutants below), which
is how 57b7acc imported.

**Checked (2026-12-15).** Server 2,581 of 2,581 in local time, under `TZ=Asia/Tokyo` and
under umask 077, on the default TMPDIR (2,576 on 57b7acc: five new tests), the channel
present (nothing skipped). 16 mutants in a scratch copy, all caught: the left-out note
always in front, the double gap kept, the trailing gap always added, the regex unanchored
or taking any follower, `sendMeta` without the tap, the route keeping only the late mark,
the tap branch removed or `>=`, a long wait written at the arrival, a tap after the
arrival or not a time accepted, the tap ignored, the stored-late case not first, and the
helper keeping `$HOME` or the `JARVIS_` variables. `oxlint` on the touched files: no new
warnings (four older ones in `chat-routes.mjs`, lines 14, 15, 194, 233). Web untouched,
so the web suite was not run. **Not checked:** a real send from the iPad through to the
live channel and session (the tests drive the page's routes and the released channel's
functions, not the device or the channel process).

**Go-live (after C&P).** One Control Room restart with no agent runs going; it carries
§102 and §103 too if they aren't live yet. No web build, no channel release. Messages
stored before the restart have no `tappedAt` and are measured from their arrival. To go
back: revert and restart (`tappedAt` keys already stored are then ignored).

## 105. Ultron's three lows on §104 and his six 12-06 lows on §79: a bounded late-note match, the tap's 2020 floor, glued paths, alerts that failed, a day per header, unreadable folders told, far-ahead lines, the error's head only (board d057ed73, P3; merged as main 5c7ab1b, 2026-12-15, built on `pepper/lows-1215`; live since the 2026-12-15 restart at 18:06Z, which carried §102-§104 too (the service's start in its log, after 5c7ab1b); Ultron's five lows on it are §106)

Server only (no page, no mod file, no channel). Each item below names its test; every
new test fails on 30e3779 except the one marked.

**§104 L1: the late-note match is bounded.** `LATE_NOTE_START` (`lib/chat-late.mjs`) had
three open `[^\]\n]*` runs, so a text the owner typed as "[Written " and then many ",
delivered " and ": " with no "]" backtracked about cubically: Ultron measured ~1 s for
7,250 characters, on every catch-up while that message waited (180 ms at 7,009 here).
Now the fields are `{1,40}`, `{1,40}` and `{1,20}`: the widest time `when` writes is 25
characters ("Nov 19 12:25 PM GMT+13:45", Chatham with a day in front; checked over 12
zones) and the longest lateness about 10 ("7305 days" for 2020 to 2040). Tests in
`chat-late.test.mjs`: the long forms in eight zones (Kolkata's "Nov 19 12:10 PM
GMT+5:30, delivered 12:10 PM GMT+5:30: 26 days late" among them) still match (a guard:
it passes on 30e3779 too); and the crafted text costs per character what ten texts a
tenth its size do (best of up to 30 samples, the two kinds alternating, the markdown
linear-time test's method; under 1 here, about 15 on 30e3779).

**§104 L2: the comment above `leadTimes`** said `at` is the send time only on a line
handed over more than 5 minutes after it reached the server; it is also on one handed
over more than 5 minutes after its Send tap. Comment only: the behaviour it describes is
pinned by §104's own L2 test (so no new test fails on 30e3779 for it).

**§104 L3: `tappedAtOf` has the 2020 floor** of `composedAtOf` and `badTime`. `sendMeta`
only stores a time past it, so an earlier `tappedAt` is a damaged or hand-made record,
and it used to mark the message late by decades. Test: 0, 1000 and 2019-12-31T23:59:59.999Z
are ignored (the arrival stands in), and 2020-01-01T00:00Z itself counts.

**Low 1: glued paths** (`lib/page-error.mjs`). `:` left the bare rule's lookbehind, so
`host:/…`, `file:/…`, `directory:/…` are paths (URLs keep their `/` after `/` or a digit:
`https://…`, `ws://…`, `host:8322/a` stay). Then a by-value backstop (`homeRules`): the
home folder (any case) with the rest of its run, its `-` spelling (`-Users-<name>-…`, a
transcript folder; only for a home of two parts or more, since `-root` is a common run)
and `~<name>` (names of two characters or more), wherever they stand. That catches
`-C/Users/…`, `//Users/…`, `…/Users/…`, the tail of `/Volumes/Macintosh HD/Users/…`. A
home of `/` or `/x` adds no rule. Tests pass an invented home; one builds its text from
`os.homedir()` at run time to prove the default is this account's (no name in the repo).

**Low 2: an alert that reached no one used its day.** `sendAlert` answers `sent: false`
rather than throwing when ntfy and #pepper both fail, and the tunnel, standing-hold and
ingest-refusal alerts counted anything that did not throw as sent. `sendAlertOrThrow`
(`notify.mjs`) throws `ENOTSENT` then (fixed words), and server.mjs sends those three
through it. Each tries again 15 minutes on (`TUNNEL_RETRY_MS`, `HOLD_ALERT_RETRY_MS`,
`INGEST_REFUSAL_RETRY_MS`) instead of a day. The hold's retry goes through the card
watch: it calls `onHeld` once a spell, so on `failed` (and `retry`, inside the wait) it
keeps the hold untold and a later look asks again; a hold gone by then is never told. A
machine with no topic and no poster (not the mini) now retries every 15 minutes, logged
once. Tests: `notify.test` (either channel is sent; neither throws), `tunnel-alert.test`,
`ingest-refusal-alert.test`, `card-watch.test` (failed, retry, then sent; `held` stays
told), and the three server.mjs wiring pins.

**Low 3: a day per header** (`lib/tunnel-alert.mjs`). Keyed by kind alone, a harmless
`X-Forwarded-For` (the go-live check, a local tool) silenced a real tunnel's `CF-Ray` that
day. Now `kind:header`: at most 27 alerts a day (the list's 26 loopback headers and
Funnel's; this said 28 until §106, which also caps loopback headers at three a day). Test: XFF then
CF-Ray the same day are both told; every header once, then held.

**Low 4: unreadable folders are told** (`lib/card-watch.mjs`). A session or `subagents`
folder whose `lstat` fails with anything but ENOENT, or a `subagents` folder whose
`readdir` does, holds every card as long as a link does and no pass ends it, so it is
`standing` now and told the same way. The alert's words say "a link, a special file or a
folder it may not read" and "taking it away, or letting it be read, ends this". The old
L6 test that pinned EACCES as "held, never told" changed; the new test covers lstat
EACCES, lstat ELOOP on `subagents`, readdir EACCES, and ENOENT (nothing held). Ultron's
wording nit (`heldSince` kept across spells with no card) is left, as he said.

**Low 5: far-ahead lines.** `lib/aggregate.mjs` drops a request dated more than
`FUTURE_MAX_MS` ahead (its tokens, its session's "when" and model, its place first among
recent sessions). `collectors/sessions.mjs` takes `lastTs` only from records within it,
never past now, so the projects panel never reads "edited 0m ago" for a line dated next
year and sorts it first. `agent-work.mjs`'s part was already done (§84's 12-07 L6, board
b85ff845). Tests: `aggregate.test` (5 minutes ahead counts, a millisecond more does not)
and `sessions.test` (the records stay as read; the panel's sort).

**Low 6: the error's head only.** `pageErrorText` and the log line clean and cut the
first 4,000 UTF-16 units of an error (`headOf`, never half a surrogate pair); the rest is
counted into the cut by length ("⋯ N more cut"; `oneLine` takes a `more` count for it). A
character outside the BMP past the head counts as two there: counting code points meant
reading every unit, about 1.9 ms of the 3 ms a 1 MB error cost. Test: the counts, a split
pair, a head that cleans to under the cap, and a 1 MB error costing under 10 times an
8 KB one for the page and the log line (about 80 times on 30e3779).

**Checked (2026-12-15).** Server 2,595 of 2,595 on the default TMPDIR in local time
(2,581 on 30e3779: 14 new tests), and 2,595 of 2,595 under `TZ=Asia/Tokyo`. On 30e3779's server with these test files
laid over it: 17 fail (the 14 new but the long-forms guard, the changed L6 alert test,
and the host-guard and ingest wiring pins and card-watch's). 37 mutants in a scratch copy,
5 baselines passing, all 37 caught (one survivor on the first pass, `oneLine`'s `more`
when the head cleans to under the cap, caught after a test was added). Web untouched, so
the web suite was not run. **Not checked:** a real alert failing on the network and its
retry reaching a device; a real EACCES session folder on the running server.

**Go-live (after C&P).** One Control Room restart with no agent runs going; it carries
§102-§104 too if they aren't live. No web build. After it, the go-live `X-Forwarded-For`
check uses only that header's day. To go back: revert and restart.

**Still on board d057ed73 after this:** 11f65441 + 237a2e15 L2 and d5aaa1cf's watch half
(Ultron reads the holds-only design first, §78); 2804029b / f4946829 / 9ad847ce (an
exact-Bash parser change plus a replay); 0d6ff782 (close, Pepper's pick); 9ac75537 (a
Safari look). Jarvis repo: the channel's `EVENT_NAMES` needs `board-token-broken`;
`answer_watch.py` can read `card`.

**Left on 52301e7b (Jarvis's repo, the next channel release):** the catch-up tag's own
`late="1"` and Ultron's L5 instruction line, as §103 describes; and the stale comment
above the channel's `lateFields` and `docs/jarvis-os-channel-golive.md` §9, which say the
server sends `composedAt` only for a send stored late (it now also does for a line handed
over more than 5 minutes after its tap).

## 106. Ultron's five lows on §105: a path across the head's end, the composedAt floor, alert retries capped and said once, three loopback headers a day, which errors stand (board eeb4b16c, P3; merged as main 8de9ca3, 2026-12-15 18:36Z, built on `pepper/lows2-1215`; live since the 2026-12-15 17:10 ET restart, which carried §107-§109 too (per Jarvis's brief); Ultron's three lows left on it are §107)

Server only (no page, no mod file, no channel). Every new test fails on 5c7ab1b.

**Low 1: a path across the head's end** (`lib/page-error.mjs`, `headOf`). §105 cut the
error at 4,000 UTF-16 units before cleaning, so a path straddling the cut could leave its
first part in the head (`HD/Users/someo`, `-Users-so`, `~so`), which no rule matched: each
needs the home folder's whole name. Now, when anything is cut, the head ends at its last
space or closing mark (the characters that end a path for the rules), and the unfinished
run is counted into the cut with the rest. That also never splits a surrogate pair (a
lone high surrogate is no stop character), so §105's explicit check went. A head with no
such mark (one run over 4,000) is dropped whole: the page then reads `⋯ N more cut` alone.
Test (`page-error.test`): four path shapes (a `/Volumes/… HD/Users/…` tail, `-C/Users/…`,
the `-` spelling, `~name`) with the cut at every place inside them, none leaves "so" of the
invented `someone`; the stop characters; a run longer than the head; and this account's
own home through `pageErrorText` (built at run time). §105's low-6 test had one 1 MB run
of `y` across the cut; its fixture is now four-letter words, so it still tests what it did.

**Low 2: the composedAt floor** (`lib/chat-late.mjs`). `lateComposedAt` had no 2020 floor,
and a `composedAt` below −8.64e15 (a safe integer past what a Date holds) made `when()`
throw a RangeError from Intl, so `leadText` threw for that record. Now `c >= FLOOR`, as
`composedAtOf`, `badTime` and `tappedAtOf` have, and `when()` answers the fixed words `an
unknown time` for any moment a Date can't hold (an arrival dated past +8.64e15 too).
Test (`chat-late.test`): −9e15, −MAX_SAFE_INTEGER, 0, 1000 and 2019-12-31T23:59:59.999Z are
ignored and `leadText` returns the text; the floor itself counts; `when()` on both sides of
the range and NaN; a far-future arrival still gets its note.

**Low 3: alert retries** (new `lib/alert-retry.mjs`, `notify.mjs`). Three parts:
- *A cap.* The tunnel, standing-hold and ingest-refusal alerts retried a failed send every
  15 minutes with no limit (96 a day for each key while ntfy and #pepper were down). They
  share one schedule now: the first failure and up to `ALERT_RETRIES_PER_DAY` (4) retries
  15 minutes apart, then a day after the last; a send that works, or a day since the
  series began, starts over. The hold alert still answers `retry` all that day, so the
  watch keeps the hold untold and its day's try still goes.
- *The "not sent" line once.* `sendFeedAlert` said `push: the #pepper copy of an alert was
  not sent (…)` at every retry. The three callers now pass a `logKey` (`tunnel:<kind>:<header>`,
  `card-watch-hold`, `ingest-refusal`; server.mjs), and with one the line is said once for
  that key until a send of it works (either channel, through `sendAlert`; #pepper alone
  through `sendFeedAlert`). Without a key (the verdicts; the notifier until §108, which
  gave it keys of its own) it is said every time, as before. At most `NOT_SENT_MAX` (64) keys are remembered; past that a new key is
  said every time.
- *No repost of a post Discord may have.* With ntfy down, a poster that sent the request
  and timed out on the answer exits 3, `sendAlertOrThrow` threw, and #pepper got the post
  again every 15 minutes. `runPoster` now also hands the poster's stderr to a `report`
  callback, and `publishDiscord` marks an exit 3 `maybe: true` when the poster's own line
  (`[discord] post to #pepper failed on message N of M: <note>`; the note is a status or a
  class name, jarvis `discord_post._send`) says the request was out. Only these cases are
  `maybe` (Ultron's M1, below): a later message failed (the first ones went), or message 1
  failed with `network failure (<name>)` for exactly one of `REPLY_STAGE_ERRORS`, the
  errors urllib lets through bare once the request is out and it waits for the answer:
  `timeout` (Python 3.9's name for socket.timeout, the mini's poster runs 3.9.6),
  `TimeoutError`, `ConnectionResetError`, `RemoteDisconnected`, `IncompleteRead`,
  `BadStatusLine`, `LineTooLong`, `SSLError`. Everything else (an HTTP status, 5xx
  included; a URLError, which is how urllib wraps a failure while it connects or sends;
  http.client's bare `InvalidURL` or `CannotSendRequest`; a line in any other shape) reads
  as nothing went, and is retried, at most four times a day. `sendAlertOrThrow` counts a
  `maybe` as sent (the caller uses its day), answers `maybe: true` and logs `push: an
  alert's #pepper copy may have posted (…); it counts as sent, so it is not posted again`.
  Reading the poster's stderr couples this repo to the wording of jarvis
  `discord_post.py`, so `notify.test` reads that file when it is on the machine (read
  only; skipped elsewhere) and checks it still holds `failed on message %d of %d: %s`,
  `"network failure (URLError`, `"HTTP %d"` and `"network failure (%s)" % type(err).__name__`.
  A rewording can then only make a maybe read as a retry (capped duplicates), never an
  alert lost for a day. The alternative was to count every exit 3 as sent, which would
  have undone most of §105's low 2 on the mini (no ntfy topic there, so #pepper is the
  only channel, and a network outage is an exit 3 too). The notifier's own retries
  (`sendAlert`, every 5 minutes) didn't read `maybe` here; §108 made them.
  **Ultron's M1 on the first version (GO with one medium, 2026-12-15):** it listed the
  "nothing went" cases (an HTTP 4xx, a URLError) and read everything else as maybe, which
  failed open three ways: an HTTP 5xx (usually nothing posted) used up the day, a reworded
  URLError note would have made every connect failure a maybe, and InvalidURL and
  CannotSendRequest come through bare in 3.9.6. On the mini each meant the alert lost for
  a day. Now inverted as above (his option a: retry).
The schedule has no `sent()`: a send holds the day, so by its next try the series has
run its day and starts over anyway (a mutation showed one that cleared the series changed
nothing in any of the three). Tests: `alert-retry.test` (the schedule, the day's edge to
the millisecond), a five-tries-then-a-day test each in `tunnel-alert.test`,
`ingest-refusal-alert.test` and `card-watch.test`, the tunnel's key handed to `send`, and
in `notify.test` the line once per key (with the bound), `mayHavePosted` over the notes,
the real runner's `report`, and a maybe through the tunnel alert posting once in two
hours. The three server.mjs wiring pins now include each `logKey`.

**Low 4: three loopback headers a day in all** (`lib/tunnel-alert.mjs`). A day per header
let any local process make 26 loopback alerts a day. Now `TUNNEL_HEADERS_PER_DAY` (3) in
any 24 hours over all of them; a header past that is answered `capped`, held (its own day
not used) and counted into the next loopback alert that goes (`It also saw N other proxy
headers on such requests, held by its limit of 3 headers a day.`), and told on its own
once the limit frees. A failed send gives its slot back. Funnel's alert is outside the
limit: it says the server is open to the internet, and a local process spending the
limit must not hold it back. A loopback request carrying Funnel's header is never a
loopback key (the guard always reports it as Funnel's), so there are 27 keys: §105's "at
most 28" was wrong, now fixed there, in the module's comment and in the README. Tests:
three told and 23 capped, Funnel still told, the count of 22 in the next one a day on, the
count cleared once said, no 24 hours with more than three over eight rounds of all 26; a
failed send keeps the limit free and its held count.

**Low 5: which errors stand** (`lib/card-watch.mjs`, `STANDING_CODES`). §105 made every
`lstat` or `readdir` error but ENOENT on a session or subagents folder a standing hold, so a
passing EMFILE or EIO could be told as if someone had to fix a folder. Only EACCES, EPERM,
ELOOP and ENOTDIR stand now; any other holds that look's cards (as before §105) and is
never told (since §107, unless every look hits the same code for five minutes). A link or a file where a folder should be still stands. Test: each of the
four, and EMFILE, ENFILE, EIO, EBUSY, ETIMEDOUT and no code, on `lstat` of the session
folder, `lstat` of `subagents` and `readdir` of `subagents`.

**Two of Ultron's L4 bits on the first version** (his L1-L3 are §107):
- *The service log's cut is a plain one* (`lib/page-error.mjs`, `sliceOf`). The log is the
  owner's file and gets the whole text, paths and all, so headOf's run drop only lost
  words there (an error of one long run logged as the count alone). It is cut at 4,000
  units, never half a surrogate pair; the page keeps headOf. Test: a one-run error's log
  line holds its words, the count, the pair, and exactly 4,000 units not cut.
- *The tunnel alert's give-back is guarded* (`i >= 0`): a failed send whose slot the day
  already let go (a send slower than a day) took the newest slot with `splice(-1)`. And
  only a loopback send gives one back, so a failing Funnel send in the same millisecond
  frees none. Test: both cases leave the limit full.

**Checked (2026-12-15, after M1 and the L4 bits).** Server 2,614 of 2,614 on the default
TMPDIR in local time (2,595 on 5c7ab1b: 19 new tests), and 2,614 of 2,614 under
`TZ=Asia/Tokyo`. On 5c7ab1b's server with these test files laid over it: 22 fail (18 of
the 19 new, §105's low-6 test with its new fixture, and the three server.mjs wiring pins);
the 19th, the check on the poster's wording, reads only jarvis's file and passes there
too. 79 mutants in a scratch copy, 11 baseline rows passing, all 79 caught. The first pass
on the first version left 7: four were `sent()`, which was dead and went, and the day's
edge, the tunnel's key and the note's anchor got tests. The M1 and L4 pass left 3: the
pattern's start anchor, the exact-length slice and Funnel's give-back got tests.
oxlint clean on the touched files (one older warning in server.mjs). No hidden characters
in them. Web untouched, so the web suite was not run.

**Go-live (after C&P).** One Control Room restart with no agent runs going (§102-§105 are
live already: the service started at 18:06Z on 2026-12-15, after 5c7ab1b). No web build.
To go back: revert and restart.

**Not checked:** a real poster's exit 3 after Discord took a post (only its line, fed to
the parser); a real retry series against a network outage; a real EMFILE.

## 107. Ultron's three lows left on §106: the most specific proxy header names the request, a held header is told when the limit frees, an error that keeps coming back stands (board 12141eef, P3; merged as main 7bca294, 2026-12-15, built on `pepper/lows3-1215`; live since the 2026-12-15 17:10 ET restart; Ultron's five lows on it are §108)

Server only (no page, no mod file, no channel). Every new test fails on 8de9ca3.

**L1: the most specific header names the request** (`lib/proxy-headers.mjs`, since
db0e069). The guard (`lib/host-guard.mjs`) files a proxied loopback request under the
first header present in `PROXY_HEADERS`' order, and the generic ones came first, so a
Cloudflare tunnel's request (which carries X-Forwarded-For too) was `loopback:x-forwarded-for`,
the same key as a local tool's request or the go-live check: that one used up the day,
and a real tunnel the same day was held. **Choice: reorder, not tell every header
present.** Telling all of them would spend the three a day on one tunnel's request
(`cf-connecting-ip`, `cf-ray`, `cdn-loop`), so a second, different tunnel the same day
would be held, and every request would cost up to 27 log lines and listener calls. The
order now: one tunnel's, CDN's or proxy's own (Cloudflare's five, Fly's, Fastly's,
Envoy's, Funnel's, Tailscale's four), then the client-address headers several front ends
add (`true-client-ip`, `x-client-ip`, `x-original-*`, `x-real-ip`), then `via`,
`forwarded` and the `x-forwarded-` family, `x-forwarded-for` last. Same 27 names. The order
also names the header in `proxyHeaderOf` (the local-alert refusal line) and the ingest
TCP refusal line: a request through Serve there now reads `tailscale-user-login`, not
`x-forwarded-for`, and one with `X-Forwarded-For` and `Via` reads `via`. Three tests that
pinned the old first name were updated (host-guard's first line and first told header,
its log-mode XFF+Via test, ingest-tcp's Serve refusal line). New test
(`tunnel-alert.test`): every specific name before every generic one, XFF last; through
the real guard and alert, a local XFF request, then a Cloudflare tunnel's request, then a
Fly one, are three alerts (`x-forwarded-for`, `cf-connecting-ip`, `fly-client-ip`).

**L2: a held header is told when the limit frees** (`lib/tunnel-alert.mjs`). A header
capped by the 3-a-day limit was told only when a later loopback alert went, so with no
later proxied request it never was. **Choice: a timer, not "the third alert says more are
held".** When a header is held, one wake-up is armed (`timers.set`, a real unref'd
`setTimeout` by default; one at a time, only while something is held) for when the
oldest of the day's alerts is a day old. It sends the first header still held as if its
request came again, its words saying `This was held by its limit of 3 headers a day and
is told now that the limit has freed.` with the others' count, and the request's own
enforce/log words (kept per header). A late alert that fails keeps its header held and
first; nothing held is tried before `notBefore` (the failure plus 15 minutes) and, when
every held header is waiting on its own retry or day, a wake-up is at least 15 minutes on,
so an outage is never a burst or a 1-second poll. Never sooner than
`TUNNEL_DRAIN_MIN_MS` (1 s). A header counted into a sent alert is no longer held (as
before). The failure path's `arm()` went: while a header is held a wake-up is always
armed (a mutation showed it changed nothing). Lost at a restart, like the day itself.
Tests (`tunnel-alert.test`, fake timers): the wake-up's delay to the millisecond, the late
words and count, one wake-up however many held, nothing armed once all is said; a held
header whose request comes again first is told then and the wake-up finds nothing; a
wake-up with the limit still full re-arms; a failing late alert re-arms at least a retry
on and keeps its place; one that keeps failing is tried 0/15/30/45/60 min, then a day on,
never a wake-up sooner than a retry, and a second held one goes when the first waits out
its day, with log-mode words.

**L3: an error that keeps coming back stands** (`lib/card-watch.mjs`, `recur`). A
non-standing error (EMFILE from a leak of open files, ENAMETOOLONG, EIO) held the cards
at every look and was never told. Now each look collects the passing codes it hit (on the
session folder's or `subagents`' lstat, the `subagents` listing, the project folder's
listing for any code but ENOENT, and a look cut short by a throw, such as EIO reading a
transcript), and a code hit by every look of one spell of open cards for `HOLD_TELL_MS`
(5 min) makes the hold stand from that code's first look: told at once, with the code
handed to `onHeld` (`{ since, at, code }`) and into the words (`… every look of the watch
… has hit the same error (EMFILE) since then, so it reads nothing. One that keeps coming
back has a cause to find: EMFILE or ENFILE is a process out of open files, EIO a disk that
fails to read. …`; a code not shaped `E[A-Z0-9]{1,23}` reads `an error with no code`).
Another code, a clean look, or a spell with no card open starts it over (the last so that
two busy moments an hour apart are not one error); a standing hold beside it keeps the
standing words. The project folder's listing error had no log line here (a session
that is not current names its folder there too); since §108 one that is not ENOENT has one. §106's low-5 test now
checks what is left of the difference: a standing code stands from its first look, a
passing one only at `HOLD_TELL_MS`. New tests (`card-watch.test`): EMFILE on the session
folder, ENAMETOOLONG on `subagents`, EIO on the project folder and EIO on a transcript's
read, each not told a minute short and told once at five; the words and the code check;
codes taking turns, a clean look, a spell with no card, a standing code beside it, and
ENOENT on the project folder, none told.

**Checked (2026-12-15).** Server 2,621 of 2,621 on the default TMPDIR in local time (2,614
on 8de9ca3: 7 new tests), and 2,621 of 2,621 under `TZ=Asia/Tokyo`. On 8de9ca3's server
with these four test files laid over it: 11 fail (the 7 new, §106's reworked low-5 test,
and the three tests that pinned the old first header). 27 mutants in a scratch copy, 2
baseline rows passing, all 27 caught. The first pass left five: four got tests (the
drain's re-arm, its skip of a waiting key, a held header's log-mode words, a standing
hold's words beside a recurring code) and one was the failure path's dead `arm()`, which
went; the stronger test then showed a 1 s poll once every held header waited, which the
`none` floor now stops. oxlint clean on the
touched files. No hidden characters in them (only §, …, ·, €). Web untouched, so the web
suite was not run.

**Go-live (after C&P).** One Control Room restart with no agent runs going; it also takes
§106 live (the service last started at 18:06Z on 2026-12-15, before 8de9ca3). No web
build. To go back: revert and restart.

**Not checked:** a real tunnel's request (only header sets written from Cloudflare's and
Fly's docs as I know them); a real day-long wake-up; a real EMFILE or EIO.

## 108. The notifier's retries read the possible-repost flag and say "not sent" once, and Ultron's five lows on §107: a failed alert waits for its wake-up, a day for each kind of hold, the project folder's line, no count across a hello gap, a capped wake-up (board 8481d564, P3; merged as main 19f20ce, 2026-12-15, built on `pepper/notifier-1215`; live since the 2026-12-15 17:10 ET restart; Ultron's five lows on it are §109)

Server only (no page, no mod file, no channel). Every new test but one fails on 7bca294
(that one is a guard, below).

**The notifier's retries** (`notify.mjs`, `entryAlert`). An alert that reached neither
channel is tried again at every five-minute pass for as long as it is raised. Two things
the day-limited alerts learned in §106 now hold there too:
- *A post that may have gone counts as sent.* With ntfy down, a #pepper post the poster
  failed with exit 3 after the request was out (publishDiscord's `maybe`, §106 low 3) was
  posted again at every pass, up to 12 an hour. `entryAlert` now answers it `sent: true,
  maybe: true`, so the notifier records the key, and logs `push: an alert's #<feed> copy
  may have posted …; it counts as sent, so it is not posted again` (one helper,
  `mayHaveGone`, shared with `sendAlertOrThrow`; the feed is named, #jarvis for a limit's
  full line). Only `maybe === true`: a sure failure stays not sent and is tried at the
  next pass, as before.
- *"Not sent" once per alert.* `entryAlert` passes a `logKey` (`notifier:` and the entry's
  alert keys, sorted, so a grouped cron entry is one alert whatever the order), and the
  line is said once until a send of it works. **Choice: a set of the notifier's own, with
  keys let go after `NOTIFIER_FORGET_MS` (1 h) untried**, rather than §106's shared set:
  an alert that clears before any send works never has its key deleted, so over weeks
  the notifier's keys would fill the shared 64 and the tunnel, hold and ingest lines would
  go back to every try. A pass tries every raised alert that was not sent, so a key not
  tried for an hour is one whose alert is gone; if it comes back, its line is said again.
  The sets are module-level defaults because server.mjs builds `entryAlert({ topic })`
  anew at each pass (its wiring is pinned by source tests and unchanged). An entry with no
  keys (or keys that are not strings) has no log key: said every time.
Tests (new `notifier-retry.test`, through `runNotifier` → `entrySender` → `entryAlert` →
`sendAlert` with fake channels): a maybe posted once in an hour of passes, with the two
lines; only `true` is a maybe; a sure failure tried at every pass and said once, said
again after the job ran clean and failed again; the key's order, the hour to the
millisecond, a NaN clock forgetting all, no-key entries; and (the guard, which passes on
7bca294 too) 70 failing notifier alerts leave the tunnel's line still said once.

**Low 1: a failed alert waits for its wake-up** (`lib/tunnel-alert.mjs`). A loopback alert
sent at its request whose send failed was not put back in `waiting`, so with no later
request for that header it was never tried again. Now any failed send waits again, first,
and arms the wake-up; it goes at its retry in its own words. `waiting` now holds `{ kind,
enforce, held }`: `held` is a header held by the 3-a-day limit (counted into the next
loopback alert as before, told late with the "held by its limit" words); a failed one is
not held, is never counted as held, and keeps `held` only if it was a late alert. Funnel's
alert waits the same way (the same gap; outside the limit, so the drain sends it with the
limit full). The drain picks the first waiting alert that may go now (Funnel's, or a
loopback one while the limit has room). One wake-up at a time, and a sooner one replaces it
(`timers.clear` when there; a replaced one that fires anyway is passed over): a Funnel
alert failing while held headers wait for the day goes at its retry, not at the day.
Tests: a failed on-request alert armed for 15 min, a header told meanwhile does not count
it, it goes then in its own log-mode words and uses its day; beside a held header it goes
first when the limit frees and counts that one; Funnel's goes at its retry while a held
header waits, the later wake-up cleared, a stale one doing nothing, then the held header at
the day.

**Low 2: a day for each kind of hold** (`lib/card-watch.mjs`). An error that kept coming
back (EMFILE) used the hold alert's one day, and the watch asked once a spell, so a link
the same day was never told. Now `createHoldAlert` keeps `hold` (a link, a special file, a
folder it may not read) and `hold:code` (an error that keeps coming back), and the watch's
standing hold has a kind: one that turns from one kind to the other is a new hold, asked
about again on its own terms (a link from its first look, five minutes on; a recurring code
from that code's first look, so at once when it has stood). **Choice: one key for every
code**, not one a code: a second code the same day (EMFILE then ENFILE) most often has the
first's cause, and the log says which. A late `failed` answer for the old kind no longer
un-tells the new hold (a counter, `heldSpell`, replaced the `heldSince` compare: a mutation
found the guard untested). Tests: the alert's two days; EMFILE told, then EACCES on the
session folder told at its own five minutes, then EMFILE again asked at once and held for
the day by the alert; the late answer.

**Low 3: the project folder's line** (`lib/card-watch.mjs`). An error listing the lead's
project folder could stand and be told with no `card-watch:` line. Now `card-watch: the
lead's project folder could not be listed (<code>); open cards wait for the sessions pass`,
once a spell under one fixed key, by code, no path. ENOENT still has none (a session that
is not current names its folder there too). The §107-era test that read a gone main's
folder failing with EIO as "no line" now expects that line, and a new case keeps ENOENT
silent. Test: EIO then EMFILE over five looks is one line, no path or message words; no
code reads `error`; ENOENT none.

**Low 4: no count across a hello gap** (`lib/card-watch.mjs`). A tick with no channel hello
(`permissionSessionAt` not a number) returned before `forget()`, so the passing errors'
count spanned the gap. It now clears `passing` there. Test: EMFILE before and after a gap
is told five minutes after the first look after it, not before.

**Low 5: a capped wake-up** (`lib/tunnel-alert.mjs`, `TUNNEL_DRAIN_MAX_MS` = 2^31-1). Node
fires a longer setTimeout after 1 ms. Only reachable with a longer `everyMs` (the day is
86.4e6 ms) or a clock that jumped, but a 1 ms poll is the failure. A cut wake-up finds
nothing and arms again for the rest. Test: a 40-day `everyMs`, armed at 2^31-1, again for
the rest, then the late alert.

**Checked (2026-12-15).** Server 2,632 of 2,632 on the default TMPDIR in local time
(2,621 on 7bca294: 11 new tests), and 2,632 of 2,632 under `TZ=Asia/Tokyo`. On 7bca294's
server with the five changed test files laid over it: the new `notifier-retry` file fails
to load (it imports `NOTIFIER_FORGET_MS`); with that constant written into a scratch copy,
3 of its 4 fail there (the fourth is the guard). In the other four files 9 fail: the 7 new
ones and two older tests updated here (the gone main's EIO folder now has its line, and
`entryAlert`'s arguments now carry the log key). 44 mutants in a scratch copy,
4 baseline rows passing: all caught but one (the late-answer guard), which got its test and
is caught now. Listing the mutants first found two dead bits, gone before the run: a
`code === undefined` the destructuring default already covers, and a reset of the hold's
kind on a path that sets it anyway. oxlint clean on the touched files. No hidden
characters in the diff (only §, …, →). Web untouched, so the web suite was not run.

**Go-live (after C&P).** One Control Room restart with no agent runs going; it also takes
§106 and §107 live (the service last started at 18:06Z on 2026-12-15, before 8de9ca3). No
web build. To go back: revert and restart.

**Not checked:** a real poster's exit 3 through the notifier (the line is §106's parser's);
a real outage across notifier passes; a real Funnel request; a real EMFILE.

## 109. Ultron's five lows on §108: a failed alert held at its retry, delete only the still-held, a maybe lets its log key go, a clock stepped back, a wake-up at the key's own next time (board 96a87bdb, P3; merged as main 0bee6d9, 2026-12-15, built on `pepper/lows4-1215`; live since the 2026-12-15 17:10 ET restart, which carried §106-§108 too (per Jarvis's brief); Ultron's four lows on it are §110)

Server only (no page, no mod file, no channel). Every new test fails on 19f20ce.

**Low 1: a failed loopback alert is held when its retry finds the limit full**
(`lib/tunnel-alert.mjs`, `settle`). Since §108 a loopback alert sent at its request whose
send failed waits, not held, for its retry. When the retry found the 3-a-day limit full it
waited for the limit's day and then went in its own words: a day late, saying nothing of
the wait, and never counted into another alert. During an outage the limit never fills (a
failed send gives its slot back), so a local flood of the 26 loopback headers queued one
alert each, told three a day for over a week once the network came back. **Choice: hold it
at its retry (Ultron's first option), not arrival order.** Keeping arrival order alone would
still tell each one on its own, a day late, in fresh words. Now `settle(now)` (run by the
request path, the drain and the wake-up's arming) drops expired alert times and, with the
limit full, marks each not-held loopback entry whose key may be tried now as held: it is
counted into the next loopback alert and, if told on its own, has the "held by its limit"
words. A not-held loopback entry is woken for at its retry whatever the limit (before, at
the limit's day), so the hold happens then. Loopback only: a Funnel alert held this way
would be counted into a loopback alert as one of its headers and dropped. One §108 test
changed its last line: beside a held header, the failed alert now goes at the day in held
words (`late`), not its own. Tests (`tunnel-alert.test`): six headers failing in an outage
end as three alerts at the retry in their own words and one at the day in held words
counting the other two (six alerts over three days on 19f20ce); Funnel failing twice with
the limit full is never counted by the next loopback alert and goes at its retry; a failed
loopback alert whose wake-up was taken by Funnel's is still woken for at its retry, held,
and told late at the day.

**Low 2: a sent alert deletes only the counted headers still held** (`tell`). A header
counted into an alert whose send was out could, meanwhile, be told on its own (a slot
freed), fail, and wait again not held; the first send's success then deleted it, so its
retry never came. Test: `x-forwarded-for`'s slow send counts `cf-ray`; `cf-ray`'s own
request fails during it; `cf-ray` then goes at its retry in its own words (never on
19f20ce).

**Low 3: a maybe lets its log key go** (`notify.mjs`, `mayHaveGone`). A post that may have
gone counts as sent, but `sendFeedAlert` had already put the key in the "not sent" set, so
the alert's next sure failure (raised again within the hour, or for the day-limited
alerts, their next series) logged nothing. `mayHaveGone` now deletes the key from the set
it was given: the notifier's own (`entryAlert` passes it) or the shared one
(`sendAlertOrThrow`). Tests (`notifier-retry.test`): through `runNotifier`, a maybe, the
job clean, the job failing again with a sure failure: the line is said again; the same
for `sendAlertOrThrow`'s key; no key lets nothing go.

**Low 4: a clock stepped back** (`tunnel-alert.mjs`, `lib/alert-retry.mjs`). The day's
alert times that lay ahead after a step back were kept and held the limit full until the
clock caught up. `settle` keeps only times no later than now. **Past the brief: the same
step left each key's wait in the schedule (a day held for three after a two-day step) and
the wake-up's `notBefore`.** The schedule now keeps the gap each wait was set for (`gap`:
the day after a claim or used-up retries, the retry otherwise), and a read cuts a wait that
ends further ahead than that to now plus the gap; a series that "began" after now starts
again. `notBefore` is cut to now plus a retry. The schedule is shared, so the standing-hold
and ingest-refusal alerts get the same cut. Tests: three alerts at T0, the clock two days
back, a fourth header sent; the first header held a day from the step, not three; a
Funnel retry armed before the step comes a retry after it; the schedule's day and retry
cut, a millisecond's step cut by a millisecond, a wait not ahead of its gap left alone, a
series begun in the future restarted.

**Low 5: the wake-up at the key's own next time** (`createAlertSchedule().nextAt(key,
now)`, new). While an alert's retries were used up (it waits a day), `arm()` armed for a
retry on, found it still waiting, and armed again: about 96 empty wake-ups a day. `arm()`
now takes each waiting alert's own next try from `nextAt` (a held header no sooner than the
limit frees as well), with the 1 s floor and `notBefore` as before. Tests: a Funnel alert
failing every time wakes at 15, 15, 15, 15 minutes, then a day, and is tried at 0-60 min
and a day and an hour on; `nextAt` answers a claim's day, a retry, the day after used-up
retries, a time gone by as it is, and null for a key never held. §106's "keeps failing"
test now counts tries within its three days only: with one wake-up for the day, its last
drive lands past the third day and starts a third series there.

**Checked (2026-12-15).** Server 2,640 of 2,640 under umask 077 in local time (2,632 on
19f20ce: 8 new tests), 2,640 of 2,640 under `TZ=Asia/Tokyo`, web 464 of 464 (untouched). On
19f20ce's server with the three changed test files laid over it: 9 fail, the 8 new and
§108's reworked low-1 test (the Funnel-never-held half of one new test is a guard and
passes there; its wake-up half fails). 22 mutants in a scratch copy, 4 baseline
rows passing: the first pass left two (Funnel marked held; a not-held alert woken at the
limit's day), both reachable, and the Funnel and wake-up test above catches both; all 22
caught after. Listing the mutants first found one dead bit, gone before the run: an outer
`Math.max(now, …)` on a key's next time, which the 1 s floor already covers. oxlint clean
on the touched files; no hidden characters in the diff (only § and …).

**Go-live:** done, the 2026-12-15 17:10 ET restart (per Jarvis's brief; not read in the
log by me). To go back: revert and restart.

**Not checked:** a real outage with a flood of proxied requests; a real clock step; a real
poster's exit 3 followed by a sure failure.

## 110. Ultron's four lows on §109: the wake-up on the timer's own clock, delete only the entries counted, the counted headers named, in-flight and tail hygiene (board 69d185bd, P3; merged as main 4ffe3c2, 2026-12-15, built on `pepper/lows5-1215`; live since the 2026-12-15 18:39 ET restart (per Jarvis's brief); Ultron's three lows on it are §111)

Server only (no page, no mod file, no channel), all in `lib/tunnel-alert.mjs` and its test.
Every new test fails on 0bee6d9.

**Low 1: the armed wake-up's due time on the timer's own clock** (`arm`). The due time was
kept on the wall clock, and a sooner wake-up replaced the armed one only when that time lay
further ahead. After the wall clock stepped forward past it, a wake-up still up to a day off
in real time (setTimeout counts on a monotonic clock) looked overdue and was kept: a Funnel
alert that failed then, and the held header the step had freed, waited that day. **Choice:
Ultron's second option, the due time on `performance.now()`,** not "treat an overdue timer as
stale": that one still keeps a wake-up the step left late but not yet overdue. The timers
object now carries its clock (`TUNNEL_TIMERS`, exported: `set`, `clear`, `now`); test timers
without `now` fall back to the alert's clock, as before. A forward step with no later
request or failure still waits for the armed wake-up's real time (nothing re-arms then); a
step back was already handled by §109's low 4. Test: three alerts, a held header, the wall
clock two days on and the timers a second on, Funnel's send fails: the day-long wake-up is
replaced by the retry's, Funnel goes 15 minutes after the step and the held header a second
later (a day later on 0bee6d9); `TUNNEL_TIMERS.now` follows `performance.now()` with
`Date.now` moved two days.

**Low 2: a send deletes only the very entries it counted** (`tell`). §109 deleted each
counted header still held. A held header counted into an alert in flight could be told late
by the wake-up meanwhile, fail, and wait again, still held (late words), so the first send's
success deleted it and its retry never came. `counted` now keeps the entries, and the
success deletes one only if `waiting.get(h)` is that same object. So that a header merely
seen again while held is still deleted (it was counted), the capped path now updates the
existing entry (its `enforce`, its place, its first sighting) instead of making a new one.
Test: `x-forwarded-for`'s slow send counts `cf-ray` and `cf-visitor`; `cf-visitor`'s
request comes again (capped); the wake-up tells `cf-ray` late and its send fails; after the
slow send, `cf-ray` goes at its retry in held words and `cf-visitor` is never told again
(on 0bee6d9 `cf-ray` is never told).

**Low 3: the counted headers named** (`tunnelAlertWords`, `TUNNEL_NAMED_OTHERS = 3`; since
§111 every counted name is said, the constant is gone, and `seen` is a count, not a time). A
local process could turn a real tunnel's header into a bare count: its send failed, its
retry found the limit full and held it, and a junk request when the limit freed counted it
as "1 other". **Choice: name them (Ultron's second option), not accept.** The words now read
`It also saw 5 other proxy headers on such requests (cf-ray, true-client-ip, x-client-ip
and 2 more), held by …`: up to three names, the first seen first (each waiting entry keeps
`seen`, when it first came to wait, through a failed send and a capped re-sighting; a stable
sort keeps the line's order on a tie), and only names on the fixed `PROXY_HEADERS` list
(Funnel's excluded); a name off the list is counted, never said. First seen, not the line's
order, because each failed send moves its header to the front of the line, so four junk
failures after the tunnel's would push it out of the first three. `others` takes the names
or, as before, a bare count. Tests: the words for one, two, three and five names, names off
the list, a bare count, none; a tunnel's `cf-ray` failing first, four junk headers failing
after it, all held at their retry, then a junk request at the limit's freeing names `cf-ray`
first; two held headers whose own requests fail in the other order are named in first-seen
order; a held header seen again in log mode is told late in log-mode words. Seven earlier
expectations changed from a count to the names.

**Low 4: hygiene.** An alert in flight counts as sent in `settle` (it is in `taken`): kept
and said in the comment on `taken` (if that send then fails the slot comes back, but an
alert held meanwhile stays held, which only changes its words; a send takes seconds). The
§106 "keeps failing" test now pins its whole list of tries, the third series' first try
included, instead of filtering to three days. The comment on the success path's delete is
rewritten for low 2 (it said "only those still held").

**Checked (2026-12-15).** Server 2,645 of 2,645 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,640 on 0bee6d9: 5 new tests), web 464 of 464 (untouched). On 0bee6d9's
server with the new test file laid over it: 12 fail, the 5 new and the 7 with changed
expectations. 24 mutants in a scratch copy, 2 baseline rows passing: the first pass left
three (a capped re-sighting keeping its old mode; first-seen reset by a failed send, two
ways), and the last test above catches all three; all 24 caught after. oxlint exit 0 on
the touched files; no hidden characters in the diff (only § and …).

**Go-live (after C&P).** One Control Room restart with no agent runs going. No web build.
To go back: revert and restart.

**Not checked:** a real wall-clock step on the mini; a real outage with a flood of proxied
requests.

## 111. Ultron's three lows on §110: every counted header named, first seen as a count, the real timers' wiring pinned (board e6ab1867, P3; merged as main 89d5289, 2026-12-15 18:49 ET, built on `pepper/lows6-1215`; not yet live, a restart is pending; Ultron's two lows on it are §112)

Server only (no page, no mod file, no channel), all in `lib/tunnel-alert.mjs` and its test.
Every new behaviour test fails on 4ffe3c2.

**Low 1: every counted header is named** (`tunnelAlertWords`). §110 named the first three
counted headers, first seen first, which keeps a flood that comes *after* a real tunnel's
header out of the names, but not one that comes before: four junk list headers held first
and then the tunnel's `cf-ray` read "(true-client-ip, x-client-ip, x-original-host and 2
more)". **Choice: name every one (Ultron's preferred option), not reword the README to "a
later flood".** `TUNNEL_NAMED_OTHERS` is gone. The names are deduplicated, so whatever a
caller passes there are at most the list's other 25 loopback names; the longest words (log
mode, told late, all 25 counted) are 968 characters, under Discord's 2,000. A name off the
list is still counted, never said, as "and N more" (the only case "more" is left for).
Tests: the junk-before-the-tunnel case names `cf-ray`; 25 names in full under 2,000
characters; a name passed 1,000 times is said once. Three earlier expectations went from "and
N more" to the full names.

**Low 2: first seen is a count that only goes up** (`tell`: `seen = prev?.seen ??
++sightings`). It was `clock()`, so a header held after the wall clock stepped back was
named before one held earlier. Test: `cf-ray` held at +10 min, the clock steps back to +5
min, `x-client-ip` held; the next alert names `cf-ray` first (on 4ffe3c2, `x-client-ip`).

**Low 3: the real timers' wiring pinned.** §110's test drove fake timers with their own
`now`, and its check of `TUNNEL_TIMERS` stubbed only `Date.now`, which `performance.now`
never reads, so nothing failed if `createTunnelAlert` stopped defaulting to `TUNNEL_TIMERS`
or `arm` stopped reading their clock. Now: a source test (comments left out, as
host-guard.test does for server.mjs) that the signature ends `timers = TUNNEL_TIMERS })`,
that `timersNow` reads `timers.now()`, that `arm`'s due time is `timersNow(now) + ms` and is
the only `due` it keeps, and that server.mjs passes no timers of its own; and the
`TUNNEL_TIMERS.now` check stubs `performance.now` as well, so a `now` on any other clock fails.

**Checked (2026-12-15).** Server 2,649 of 2,649 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,645 on 4ffe3c2: 4 new tests), web 464 of 464 (untouched). On 4ffe3c2 the
new test file has 6 failing: the 3 new behaviour tests and the 3 changed expectations (the
source test and the `performance.now` stub pass there, since the wiring was right; they
guard it). 30 mutants in a scratch copy, 2 baseline rows passing, all 30 caught: among them
three names, 24 names, no dedupe, `seen` back on the wall clock, a constant or a falling
count, a new `seen` on a failed send, the default timers without `now` or on `Date.now`,
the due time on the alert's clock or `Date.now()`, and server.mjs passing its own timers.
oxlint exit 0 on the touched files; no hidden characters in the diff (only § and …).

**Go-live (after C&P).** One Control Room restart with no agent runs going. No web build.
To go back: revert and restart.

**Not checked:** a real wall-clock step on the mini; a real flood of proxied requests.

## 112. Ultron's two lows on §111: the server.mjs timers check sees the whole call, a header counted once (board 435efb8e, P3; merged as main bd127b8 (seen 2026-12-15), built on `pepper/lows7-1215`; live with the next restart, the same one §111 waits on)

Server only (no page, no mod file, no channel): `lib/tunnel-alert.mjs`, its test, and the
README's tunnel paragraph.

**Low 1: the check that server.mjs passes no timers saw only the start of the call.** §111's
`/createTunnelAlert\(\{[^)]*\btimers\b/` stopped at the `)` of `(words, key)`, so a
`timers:` key added after `send` was never seen (host-guard.test's pin of the whole call
would still have caught it, but this check claimed to). **Choice: fix it, not drop it.** A
helper in the test, `tunnelAlertCall`, takes the text of server.mjs's one
`createTunnelAlert({ … })` call (comments left out) from its name to the `})` that closes
it, counting brackets, and the check looks for `\btimers\b` in that slice. A new test proves
the slice: it is the whole call (`send` through `logKey … })`), a `timers` key after `send`
or before it is in it, the old match misses the one after `send`, and text after the call
is not in it.

**Low 2: the count of other headers now counts each header once.** §111 deduplicated the
names but counted `others.length`, so one header passed 1,000 times read "1000 other proxy
headers on such requests (cf-ray and 999 more)". **Choice: every distinct value is counted
once, on the list or off it** (a step past the brief's "unique list names plus off-list
names": an off-list name passed twice is still one header; exact strings, so `CF-RAY` and
`cf-ray` are two, as before). No real caller passes duplicates (the held headers are Map
keys), so the words of a real alert do not change. The module comment, the README and the
1,000-times expectation say so. Test: 1,000 × `cf-ray` is "1 other proxy header (cf-ray)",
repeated list and off-list names count once, Funnel's header passed twice counts once.

**Checked (2026-12-15).** Server 2,651 of 2,651 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,649 on 89d5289: 2 new tests), web 464 of 464 (untouched). On 89d5289 the
low-2 test fails ("1000 other proxy headers … (cf-ray and 999 more)"); the low-1 test passes
there, since server.mjs is right, and guards it. 14 mutants in a scratch copy, 2 baseline
rows passing, all 14 caught: the count back to `others.length`, list names only, off-list
names counted raw, names not deduplicated, case folded, the number ignored, three names,
a bare count; server.mjs given `timers` after `send` (on its own line or the same line),
before `send`, and the host-guard pin for the first; the helper stopping at the first
closer or running to the end of the file. oxlint exit 0 on the touched files; no hidden
characters in the diff (only § and …).

**Go-live (after C&P).** With §111's restart (one Control Room restart, no agent runs
going). No web build. To go back: revert and restart.

**Not checked:** nothing live; no real caller passes duplicates.

## 113. Re-sends of pushes nobody opened (board a75fa56b, P2, Shuri's 11-26 idea; merged as main 0a50b82 (seen 2026-12-16), built on `pepper/repush-1215`; off by default behind `repush.enabled`: Jeff decides whether it is switched on; Ultron's 12-15 review, 2 mediums, 7 lows and a side finding, folded in the same day; his second read that night: GO, both switch-on holds lifted, two wording lows folded; the side finding's fix is not behind the flag)

A Web Push went once. A phone in a pocket and it sat until Jeff happened to look, which is
what his real-time rule (11-12) is against. Now, with config's `repush.enabled` true, the
server keeps a short ledger of the pushes that reached a device and that nothing has
acknowledged, and sends each again every 10 minutes, at most 3 times. With the flag unset
(today's config) no ledger is made, no file written and no re-send sent.

**Three things in this branch are not behind the flag** and go live with the next restart
(all from Ultron's review, below): the limit warning's Topic is renamed, so limit warnings
should now reach the devices, which the log says none had; a push the service refuses
is logged with the service's reason; and the small state files are read without following a
link or waiting on a FIFO.

Server only: `lib/repush.mjs` (new: the ledger, the config reader, the acknowledged test),
`lib/chat-push.mjs` (`resend`, the `repush` payload, the `onPushed` hook, the Topics, the
reason in the log), `lib/webpush.mjs` (`pushReason`), `lib/sent-store.mjs` (the read),
`lib/local-alerts.mjs` (`onPushed`, `pushState`), `server.mjs` (the wiring behind the
flag), `test/repush.test.mjs` (new, 44 tests), `test/repush-review.test.mjs` (new, 12
tests), one pin in `test/local-alerts.test.mjs`, the Topic in `test/chat-push.test.mjs` and
`test/limit-full.test.mjs`, and the README ("Re-sends of pushes nobody opened", "Push
Topics", the state files' read, and the `repush` row under Configuration). No page file,
no mod file, no channel change.

**What is re-sent (`kinds`, all three unless config narrows them).** One ledger entry each:
the approval card's push (one entry while any card is open), the "New message" push (one
while a message is unread), and a local alert's push (one per alert key; never an info
alert or a jarvis-back all-clear). Not limit warnings (the notifier already tries the
devices it missed again) and not "Jarvis is offline" (the watches' local alerts say that,
and those are covered).

**The six design points of the brief, as settled.**

- **Acknowledged** is what the server already records; the page sends nothing new.
  *Opened:* a device that takes pushes had the Chat tab's stream open at or after the
  item's last push (`lastStream` in chat-routes: the stream is open only while the Chat tab
  is in view, and that tab holds the card and the message). For a local alert, whose tap
  opens the Overview, a signed-in request from such a device after the push counts too (the
  device store's `lastSeenAt`). *Resolved:* no approval card is open on the page any more;
  the alert was acknowledged on the page, cleared by its caller, resolved, or forgotten;
  the kill file `local-alerts-off` is there. An acknowledged entry is dropped, and the next
  push of that kind starts a new one. **Only a device with a push subscription counts**
  (Ultron's M1): one that takes none was never told, so its look says nothing.
- **Interval and cap:** 10 minutes from the item's last push, 3 re-sends (the brief's
  numbers). A real push of the same item (a new message, a new card, the alert posted
  again) moves the next re-send 10 minutes past it and keeps the count.
- **Quiet hours:** the events module's own 22:00 to 07:00 (`isQuiet`), which the approval
  reminders and the idle wake-up already use. An entry due then waits for 07:00 and goes
  then if still unacknowledged. Not held: an approval card, and a local alert whose
  severity is `critical` or whose kind is `jarvis-down`. **A push has no P0**, so that pair
  is what stands in for it: say if another rule is wanted. A chat entry is never urgent,
  whatever a caller or the file says.
- **Across a restart:** the ledger is `server/data/repush.json` (0600, gitignored, written
  through `lib/sent-store.mjs`'s temp file and rename like the notifier's file), read once
  at start. Nothing restored is re-sent in the first 5 minutes (the devices' streams
  reconnect first, so "opened" can be read), then one at a time; counts go on from the
  file, so a restart gives no entry extra re-sends. The file holds kinds, alert keys (the
  hash of a title, as `notified.json` holds keys), counts and times: no text.
- **Rate limits:** one re-send a pass (each minute), never two within 2 minutes, at most 6
  an hour and 20 a day over everything, of which 2 an hour and 6 a day are the urgent
  ones' alone (so chat re-sends can't use up an approval card's); one alert key at most 6
  a day across its instances (a flapping alert). Only a re-send that reached a device
  counts. One that reached none is tried again 10 minutes on, 3 times, then the entry ends.
  The kill file `~/.local/state/jarvis-os/repush-off` stops every re-send at once.
- **Fixed labels only:** a re-send says one of three lines and nothing else: "An approval
  card is still waiting", "A message from Jarvis is still unread", "A local alert is still
  not acknowledged" (titled "Local alert", with none of the alert's own title or body,
  although the first push carried them: the text is never written to the ledger's file).

**The Pushover tier: there is none in this code**, so the cap is the end. Checked: no
Pushover sender, key or config anywhere in `server/`, `bin/`, `deploy/`, the README or
this file (the only mention was the board item's own text). After the third re-send the
log says `repush: … was re-sent 3 times and is still not opened; nothing further is sent
(this server has no Pushover tier to hand it to)`. What still runs after that: the
approval reminders (10 minutes, then each 30, six), and the strip, which keeps an alert.
Where a tier would attach: the two places in `pass()` that log `NO_TIER_WORDS`.

**Ultron's review (2026-12-15: GO to commit, switch-on held on M1, the chat kind on M2),
and what was done with each.**

- **M1, who counts as a look.** As first staged, any paired device's Chat stream or
  signed-in request ended an entry. A desktop browser that takes no pushes can sit on the
  Chat tab all day, and a hidden page that is still running asks for new messages every
  minute (`web/src/orbit/useUnseen.js`), which moves its `lastSeenAt`. So nearly
  every entry would have ended as "opened" with no re-send, silently. **Fixed:**
  `acknowledgedBy` counts only devices whose `push` is true (the device store's own flag,
  which `list()` already carries). **And made visible:** an entry that ends before any
  re-send still writes no line of its own, but they are counted by kind and reason, kept
  in the ledger's file, and logged once a day: `repush: in the last day 14 pushes needed
  no re-send: approval answered 9, chat opened 5`. **What is left:** a push-taking device
  whose hidden page the system has not frozen yet still asks, so an alert can read as
  "seen" for up to a minute after the phone was put away. The day's line is where that
  would show.
- **M2, the chat re-send's Topic.** It shared `jos-chat` with "Jarvis is offline", and a
  push replaces an undelivered one with the same Topic. **Fixed:** `jos-chat-re-send`.
- **L6 and the side finding S1, Topic lengths.** The limit warning's Topic was `jos-limit`,
  9 characters. I read the service log myself: every limit push in it was answered 400,
  and every `push: a limit warning went to …` line says it reached no device, so **the
  log shows no limit warning ever reaching a phone**
  (ntfy and the feed got them). The 8- and 12-character Topics
  went through. The suspected cause, not proven: Apple decodes the Topic as base64, where
  a length of 4n+1 is not a length. **Fixed:** every Topic is now a multiple of 4 long
  (`jos-at-limit`, `jos-chat-re-send`, `jos-re-alert`; my first `jos-alert-again` was 15),
  held by a test (base64url letters, 32 at most, a multiple of 4). **And** a refused push
  now logs the service's own reason, one checked word from a small JSON body: `push: a
  limit push to <device> failed (400 BadWebPushTopic)`, so if the length is not the cause
  the next line says what is.
- **L1, one timer.** The ledger's pass had a timer of its own, so a reminder due the same
  minute might or might not move the entry first. **Fixed:** the pass runs in the approval
  reminders' timer, after their step; a source test holds it to that one place.
- **L2, the read.** `sent-store.mjs`'s read followed links, had no size limit, and is
  awaited before the server listens, so a FIFO under `repush.json` (or `notified.json`,
  `needs-you.json`, `proactive.json`) would have hung the start for ever. **Fixed for all
  of them:** opened without following a link and without blocking, read only as a regular
  file within a cap (1 MB; 64 KB for the ledger). Anything else reads as empty. The
  caps are far above what any of these files holds. No-follow is for the file's own name:
  a link in a folder above it is followed as before.
- **L3, what the file may say.** Urgency is the kind's own (a chat entry never, an approval
  always, an alert as told), in `note` and in `load`; a sent time is kept only under a key
  an entry could have had.
- **L4, a kill file.** `repush-off` beside the sockets, read each pass through
  `killSwitch`: nothing is re-sent while it is there (one log line a spell); entries are
  still noted and acknowledged, so removing it sends only what is still unopened. A check
  that throws, or answers anything but false, reads as there.
- **L5, sw.js tags:** left for board 9e122b32, as asked. `web/public/sw.js` knows none of
  the three lines, so on a device that shows pushes through the service worker (iOS
  before 18.4) an approval's re-send takes the chat's tag, and a re-send that replaces a
  notification with its tag makes no second sound.
- **L7:** the wording of the two lines it named is gone (the paragraphs below).

**His second read (2026-12-15): GO, no mediums, 7 lows, both switch-on holds lifted.** Two
wording lows were folded before the C&P ask, with no change to what the code does: the
comments, this section and the README no longer describe the owner's own devices or how
long the limit warnings failed (his L4); and three statements were made exact (his L7):
the README no longer lists `approval-waits.json` as read (it is only written), the
read's no-follow is said to cover the file's own name only, and `pushReason`'s comment
says the whole answer is read first, with `REASON_BODY_MAX` only deciding whether a
reason is taken from it. His other five lows of that read were not given to me.

**Choices to defend.**

- **Approval cards get re-sends on top of the reminders, and through the night.** The
  brief asked for both. So an unopened card now rings at 0, 10 (the reminder, which moves
  the re-send), 20, 30, 40 (reminder), 50, then the reminders' own half hours: the reminder
  never starts a re-send entry, only moves one, so a card gets 3 re-sends in all, not 3
  after each reminder. At night the reminders still wait for 07:00 (unchanged, §54) while
  the 3 re-sends go. Whether a given past card would have rung again can't be said from
  here: it turns on which devices had the Chat open then, which no log holds.
- **A card the page can no longer answer is not re-sent** (its window ended, or the
  channel is gone): the line would send Jeff to a card with no buttons. The reminders say
  "Discord or the terminal" for that case and go on.
- **"Opened" is any device that takes pushes.** An iPad on the Chat tab ends the re-sends
  to the phone too. The server can't know who looked; the first push already goes only to
  devices that are not looking.
- **An alert's "seen" is coarse:** `lastSeenAt` moves at most once a minute, so a look
  within a minute of that device's last request can be missed. The cost is one extra
  re-send; the other way round (a tolerance) would call an alert seen that was not.
- **A restart forgets a local alert** (they are in memory, §20), so its re-sends end there;
  the caller posts it again if the condition holds, and that push starts a new entry.
- **`repush.enabled` with push off** (no VAPID key, no `push.subject`) makes nothing and
  logs one line saying so.
- **The first pushes' words and timing are unchanged.** With the flag off the re-send code
  that runs is two hooks that find `null`, and one `if (repush)` in the reminders' timer.

**Checked (2026-12-15).** Server 2,707 of 2,707 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,651 on bd127b8: 56 new tests); web 464 of 464 (untouched). Mutants in
a scratch copy, baseline rows passing: 131 of the first list's rows still apply and all
are caught (15 no longer match the code and are replaced in the second list; 1 is a
syntax error now and is replaced too), and 82 of the second list's 83 are caught. The one
not caught is dropping the regular-file check in the read: a FIFO or a folder reads as
nothing either way, and it differs only for a FIFO that a writer is feeding, which no
test here builds. The tests drive a fake clock a minute at a time: the 10/20/30 schedule
and the cap's line; quiet hours with the real `isQuiet` in local time; the gap, the hour
and day caps with their urgent share, the per-alert day cap; misses and no devices; a
restart through a real 0600 file; a forged or damaged file; a clock set back; a look from
a device with no push subscription (no look); the day's count and its line, across a
restart; the kill file, through the real `killSwitch` too; a read of a link, a folder, a
real FIFO (under a second for two reads) and a file one byte over its cap; and, end to
end through the real push service, chat store and chat routes with a fake push endpoint,
a card re-sent in the fixed words, ended by opening the Chat stream, moved by a reminder,
and a refused push logged with the reason. oxlint exit 0 on the touched files (its two
warnings are older lines); no character over U+007E in the new files or the code's diff.

**Go-live (after C&P).**

1. C&P. The flag is unset, so no re-send goes.
2. One Control Room restart, no agent runs going (it also brings §111 and §112 live). No
   web build. **This restart is what puts the limit warnings' new Topic live**, flag or
   not. Check, at the next limit warning (session 80% or 95%, weekly steps): the log
   should say `push: a limit warning went to N of M devices` with N above 0, and Jeff's
   phone should ring. If it still says 0, the line before it now carries Apple's reason
   (`failed (400 <Reason>)`): bring that word back.
3. Only if Jeff wants the re-sends on: before that restart, Jarvis adds to
   `server/config.json` (back it up first) `"repush": { "enabled": true }` for all three
   kinds, or `"repush": { "enabled": true, "kinds": ["approval", "alert"] }` to leave chat
   messages out at first (my pick: a day without chat, then add it). After the restart the
   log says `repush: on for approval, alert: a push no device has opened is sent again
   every 10 min, at most 3 times`, with no `config: repush…` line. A day on, read the
   `repush: in the last day …` line: if nearly every push "needed no re-send" as `opened`
   or `seen` while Jeff knows he missed some, M1's rule is still too loose; say so.

To stop the re-sends at once: `touch ~/.local/state/jarvis-os/repush-off`. To switch off
for good: remove the key (or `"enabled": false`) and restart; `data/repush.json` may stay,
nothing reads it then. To go back: revert and restart (the limit warnings' Topic goes back
to the refused one with it).

**Not checked, and can't be from here:** a real device (how iOS shows a re-send beside the
first notification, whether the same Topic replaces an undelivered first push at Apple);
the real push service (the tests' endpoint is a fake fetch), so **whether the new Topic
ends the 400s is not proven until a limit warning goes**; `server.mjs`'s wiring beyond
its source test (it can't run in a test); a real restart with a ledger on disk; which
notification path Jeff's devices take.

**Left for later.**

- sw.js tags for the three re-send lines: board 9e122b32 (L5 above).
- A Pushover tier, if Jeff wants one past the cap: an account, a key in the Keychain and a
  sender (an install question for Ultron first).
- "New message" and "Jarvis is offline" still share `jos-chat` (as since 11-11), so a new
  message can replace an undelivered offline push. Not asked for here; raised for Ultron.
- Older sections here and in the README that say limit warnings go "to the devices"
  describe the intent; until step 2's check passes, the log says none arrived.

## 114. Run B: due bundles offered to the lead and claimed against a ledger, built in soak (board 2f194102, P2; built 2026-12-16 on `pepper/runb-1216`, off main 0a50b82; merged as main 05f95b4, then d5ba569 and fd800b0 (M2), all live in soak 12-16 per Jarvis's briefs; Ultron's M-A and lows on M2 merged as main 6dccb2e, live since 15:15 ET 12-16 per Jarvis's brief; his six lows on that (board 8c1485b0) merged as main defeac6, live with §115 since the 17:15 ET 12-16 restart (per Jarvis's brief); his three lows on those are §116; the mode ships as `soak`: it records and starts nothing, and Jeff decides the switch-on later)

Run B of the self-healing work. A board item marked `bundle: true`, with an owner and a
due date, is offered to the lead when it comes due; the lead may start a run for it only
after claiming the offer back against a ledger here and getting a yes. Built to the spec
(`~/.local/state/jarvis/designs/2026-12-16-run-b-spec.md`) as changed by Ultron's 12-16
rulings (`~/.local/state/jarvis/reports/ultron-run-b-spec-2026-12-16.md`), which win
wherever the two differ. README "Bundles" has the contract; this section has what was
built, what was chosen, and what is left.

**It never starts anything.** In every mode the server only makes an event, keeps a
ledger and answers yes or no. In soak, as shipped, it makes no event either, and every
claim, hold and redo answers `stopped` before anything is read, counted or written.

**What was built**

| Piece | Where | What |
|---|---|---|
| The check | `server/lib/bundle-due.mjs` | Eligibility, the gates, the pass (offers, the backlog guard, the caps), the asks (claim, hold, redo), the breaker, the heads-ups' hits, the past-due skip, the view and the start line. |
| The ledger | `server/lib/bundle-ledger.mjs` | `data/bundles.json`, 0600, temp file and rename, 30 days, every line checked; a file it can't read is never written over. |
| Lists and words | `server/lib/bundle-text.mjs` | `BUNDLE_MODE = 'soak'`, the five owners, the actions, the hold reasons, the seven no-words, the trips, the event's words. |
| The id rule | `server/lib/opaque-id.mjs` | `OPAQUE_ID`, `opaqueId`, `saidId`, moved out of `proactive-text.mjs` (which still exports them) so the bundle words can share them without an import cycle. |
| The event | `server/lib/events.mjs` | `bundleDue`, handed out once by `takeBundleDue()`; source `bundle`, type `bundle-due`, 30-minute life, counted toward no cap; `bundle` and `bundle-*` refused as socket source names, in config and at the post. |
| The claim | `server/lib/chat-socket.mjs` | `POST /v1/bundle` behind `requireHolder`; whether the session's streams wrote that offer's line (`bundleSent`, since the 12-16 code read) handed to the check; answers in fixed shapes; a bundle offer never folded into a replay's summary. |
| The marker | `server/todos.mjs`, `server/routes.mjs` | `bundle` is `true` or left out; the marker going on, and a marked item's owner changing, only by a write that carried the write token (`markerRefusal`); the PUT carries who the write is by. |
| The pass | `server/lib/proactive.mjs`, `lib/proactive-text.mjs` | The bundle step rides each proactive pass; rules `bundle-soon` and `bundle`; the past-due hit asks `skipDue`; the view carries `bundle`. |
| The all-stop | `server/lib/kill-file.mjs`, `server/server.mjs` | `autonomy-off`, joined to heal-off, events-off, proactive-off and idle-off in `server.mjs` only (`withShared`). |
| The wiring | `server/server.mjs` | The check made with no mode passed; the maker taken right after the events load; each holder of the events module handed only the call it uses; the start line. |
| The page | `web/src/lib/orbit/headsup.js`, `web/src/orbit/HeadsUp.jsx`, `orbit.css` | Rows for the two rules; one line with the mode, a tripped breaker and the kill files that are there, shown for a stop even with no heads-up. |

**Ultron's rulings, as built**

- **Claim transport (ruling 1).** No HTTP route. The claim is `POST /v1/bundle` on the
  channel's socket, behind `requireHolder`, with a fixed action set and a fixed `why`
  list; a yes only for an offer whose line the session's streams wrote (since the 12-16
  code read; first it was any event at or below `sentSeq`). The dashboard port
  answers 404 to every bundle path. The tool that calls it belongs to the jarvis-channel
  plugin and is not built here; README "Bundles" ends with its contract.
- **The fifth kill file (ruling 2)** is `autonomy-off`, OR'd into the four switches in
  `server.mjs` only. One reader. Loop 3's `.read()` gets a real file of either before an
  error of the other, so the all-stop reads as the owner's file. It pages like
  `events-off` when it can't be read, since it stops events too.
- **`BUNDLE_MODE` (ruling 3)** is a code constant, `soak`, with no environment or config
  override. `server.mjs` passes the check no mode; only tests pass one. The start line
  and the page say the mode. The switch-on commit changes the constant and its pin in
  `test/bundle-source.test.mjs` and `test/bundle-events.test.mjs`, and the start line's
  expectation in `test/bundle-due.test.mjs`: three test lines, not one.
- **The marker (ruling 4)** is `bundle: true`, strict. Eligibility tests `=== true`. The
  page and the mod never send it.
- **M1.** The past-due heads-up is never skipped in soak. In `on` it is skipped only
  while an offer inside its 30 minutes, or a claim made that same local day, stands for
  that item and due date: tighter than Ultron's 24 hours, because a claim is never older
  than its day and an offer never older than 30 minutes, so the 24-hour test was dead code.
- **M2 (trips 3, 6, 7).** Only `unknown` asks count, and two in a local day trip.
  `expired` and `claimed` never count. A second redo ask just gets `claimed`; the third
  trips. The cap reached two days running is a heads-up. Four offers of one item and due
  date with no claim make it `stuck`, never offered again, one heads-up. A `model` or
  `staged-branch` hold is offered again the next day at 07:00, not hourly.
- **M3.** The offer id is minted and its line written before the event is stored; the
  event's meta carries the id, and the claim finds the line by it. Offers and asks run
  through one queue. At a start, the newest 100 stored messages are checked for a bundle
  event whose offer is on no line (a trip).
- **M4.** Outside `on` every ask is `stopped`, first. In `on`, the stops, the breaker,
  the token, the hour and usage are read again at each claim and each first redo, and the
  board is re-read.
- **M5.** `markerRefusal` in `todos.mjs`, applied by `save()` (the PUT's path). With no
  token set, or no check at all, nobody can mark a bundle, which agrees with gate 3.
- **M6.** A claimed line still due on a later local day gets one heads-up, and its
  past-due heads-up comes back. `closed` is defined (the item is no longer a due bundle
  with that owner and date; `done` or `changed`). A claimed item and due date is never
  offered again, closed or not.
- **L1** marker validated in `todos.mjs` (the `board.py` half is the jarvis repo's).
  **L2** the file is named for its scope. **L3** `takeBundleDue` once, the maker off the
  shared object, each holder handed one call, a source test. **L4** stored uncounted.
  **L5** `OPAQUE_ID`, both shapes. **L6** an unclaimed offer is `held`, why `unclaimed`,
  with a re-offer time. **L7** `bundle-tripped` by `lstat` on each pass and each ask,
  unreadable counts as tripped. **L8** pinned in `test/bundle-events.test.mjs`. **L9** is
  Jarvis's (the style keys on the tag's `source` and `event`); the server's half is that
  a bundle offer is never inside a summary.

**Choices to defend**

- **Trip 4 is gone** (no token on a socket ask), and **trip 5 reads the token's own
  tellings** (`token-changed`, `token-off`, `token-broken`, and the two found at a start)
  rather than polling the token: `server.mjs` hands each to `bundles.noteToken`.
- **Gate 3 holds in soak too**, so soak records nothing while the write token is off.
  That is today's state: the token is dormant and no item is marked. Soak's log then
  says `bundle (soak): N due, held (token-off)` once a spell, which is what `on` would do.
- **Soak writes one `would-offer` line per item and due date**, under the 3-a-day and
  6-a-day guards, and never re-offers, holds or marks an item stuck: those would need
  heads-ups that soak may not send.
- **A redo on an event that was never claimed is `expired`**, and a claim of a line that
  was claimed and later closed is `claimed`. Neither counts toward a trip.
- **A claim refused as `changed` ends that offer** (`held`, why `changed`); the next pass
  offers the item anew if it is still a due bundle, and that counts toward its four.
- **An offer whose event could not be made** is `held`, why `not-sent`, and the pass
  stops there; it counts toward the day's six.
- **`restore-todos.mjs` and the archive are not asked for the token** when they put a
  marked item back: they are file-level writers inside the trust gap already, and a
  restore that refused marked items would be a restore that fails.
- **The page shows the stop even when the proactive check itself is stopped** (status
  `killed`), with no rows: before this the section vanished, so the all-stop was invisible.
- **The tripped file's contents are for a person** (`{"why","at"}`); the server never
  reads them back, only whether the file is there, so after a restart the heads-up says
  "tripped" without the reason. Reading it back would mean trusting a same-user file.

**Known lows, not fixed here**

- In `on`, an item re-offered after its offer went unclaimed has its past-due heads-up
  skipped and then told again each time (up to four offers a due date), because a
  skipped hit is forgotten by the proactive check. Bounded by the heads-ups' 8 a day.
- M5 names the marker and the owner. A paired device can still change a marked item's
  `due`, lane or `ask`, which can make it eligible sooner or later. For Ultron: whether
  `due` on a marked item should need the token too (the page edits due dates).
- A claim of an offer whose line this session's streams never wrote counts as `unknown`.
  A channel that claimed between its hello and its first stream would count one, and so
  would a new channel process, or any claim after a server restart (the set lives in memory), claiming an offer sent before it; two in a day
  trip.
- The second `requireHolder` in `/v1/bundle` (after the body is read) has no test: it
  guards a race that needs a hello between two awaits.
- The bundle check's `state` on the page is from the last pass; while the proactive
  check is stopped it goes stale (the stops and the breaker are read live).

**What is left, and whose**

1. **The channel tool** (jarvis repo, Jarvis's release; Ultron re-vets): the tool that
   posts `/v1/bundle`, `bundle-due` in `EVENT_NAMES`, denied to subagents with a test,
   place 1 of the style. Contract: README "Bundles", last bullet.
2. **`board.py` and `board-write`** (jarvis repo, Vision): accept `bundle: true` strictly
   and `owner` in a changes file (Ultron's L1).
3. **The board token on** (aa514741, 1313b257, 8067672f), then Jeff makes the file.
4. **Sandbox trial rows** for `server/todos.json`, `server/data/bundles.json`,
   `bundle-tripped` and `autonomy-off` (write, rename-over, unlink all refused): 8067672f.
5. **Check the live board for stray `bundle` keys** before switch-on (none on 12-16:
   no item carried `bundle` or `owner`, per Ultron's read).
6. **Markers, owners and dates on the board** (Jarvis, with Jeff), soak days, then Jeff's
   switch-on commit, which Ultron reads.
7. **Go-live of this branch:** one Control Room restart (Jeff, at a gap) and one web
   build. Either order: an older page drops the two new rules' rows, and an older server
   sends no `bundle`.

**After the restart, check**

- The log has `bundle: soak: a pass logs and records what it would offer, makes no event,
  and every claim answers stopped`.
- No `bundle:` line says tripped, and `~/.local/state/jarvis-os/bundle-tripped` is absent.
- `GET /api/proactive` (a paired device) carries `bundle` with `mode: "soak"`.
- `server/data/bundles.json` does not exist until a marked item is due with the token on.

**Verified (2026-12-16)**

- `cd server && npm test`: 2788 pass, 0 fail (2707 before this branch; 81 new tests in
  seven `test/bundle-*.test.mjs` files, and changed pins in nine older files), in the
  local time zone, under `TZ=Asia/Tokyo` and under `umask 077`.
- `cd web && npm test`: 466 pass, 0 fail (464 before), in both time zones. The page
  built to a scratch folder; the live `web/dist` was not touched.
- Mutation check, in a scratch copy: 236 single changes to the new code and its wiring
  (eligibility, each gate, the caps, each ask, each trip, the ledger's line checks and
  file handling, the event's maker and names, the socket route's checks, the marker rule,
  the pass, `server.mjs`'s wiring, the page's line). 234 were caught. Two survive, each
  because a second check does the same job: taking `sentSeq` from the body (the body's
  field check refuses a `sentSeq` field first), and letting `/v1/bundle` past the first
  holder check (the second one, after the body is read, still answers 409).
- The guard: each `test/bundle-*.test.mjs` imports `test/helpers/no-live-port.mjs`, which
  refuses and counts any connect to port 8322 and fails the file if one was tried; its
  own test proves it catches `net.connect` and `fetch`.
- No hidden or direction characters in the touched files (a scan); `oxlint` adds no
  warning on them.
- **Not verified.** `server.mjs` can't run in a test: its wiring is held by source tests,
  a syntax check and an import check. The channel tool does not exist yet, so no real
  claim has crossed a real channel, and no real board carried a marker when this was
  built. How the Chat and Feed
  tabs draw a stored `bundle-due` event is unseen (soak stores none). The page's bundle
  line and rows were checked in headless Chrome only (220 checks on a scratch server
  with an invented `/api/proactive` answer: 360, 390, 440, 820 and 1440 px, light and
  dark; no sideways scroll, no policy violation, no page error); Safari on the iPad and
  iPhone is Jeff's.
  `board-write` sending `bundle` was not run (the fence refuses it to an agent).

**Ultron's 12-16 code read of the merged branch (board 1601ddcd; fixed 2026-12-16 on
`pepper/runb-m1-1216`, off main 05f95b4; merged as main d5ba569, live in soak 12-16)**

- **M1, fixed.** A hold's yes was `{ ok: true, item, owner, redo: false }`, the same
  shape as a claim's yes. It is now `{ ok: true, held: true }`, with no item or owner, in
  `bundle-due.mjs`; and the socket route answers a `hold` only in that shape, whatever
  the module hands back, and passes a claim's or redo's yes only when it names an item
  and an owner as strings. README "Bundles": a run starts only on the `ok: true` answer
  to a `claim` or a `redo`.
- **M2, built later the same day in Jeff's shape (a), below.** Not in that branch.
- **L1, fixed.** `sentSeq` also moves past lines a stream passes over unsent (a channel
  without the `events` capability, an event past its life, a stream's `after`). Each
  session now keeps `bundleSent`, the ids of the bundle offer lines its streams wrote
  (added only when the write went into the stream and did not cut it), and the module
  is handed `sent: true` only for one of those; it no longer reads seqs. A hello again
  from the holder, proven by its token, keeps the set; any other hello starts empty. The
  set grows by at most the day's six offers, so it has no cap. `sentSeq` still bounds
  acks, unchanged.
- **L2, fixed.** The held reasons now say `the kill file idle-off, or the all-stop
  autonomy-off, is there` and `the kill switch is on (the heal-off file, or autonomy-off,
  is there)`. The source test that allowed only `proactive.mjs` to name `autonomy-off`
  in words now allows `heal.mjs` too.
- **L3, fixed.** In `on`, the pass tidies the ledger (stale offers held, lines closed)
  only after every gate passes, so a stopped, tripped or held pass writes nothing.
- **L4, said, not gated (my pick).** `bundle-soon` and `tripped` heads-ups don't wait on
  the token: README "Bundles" says so. Gating `bundle-soon` would need an async token
  read inside `hits()`, which the proactive pass calls synchronously, for a heads-up
  that starts nothing and tells the owner something true.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2790 tests: 2718 pass,
  72 fail, all 72 in 14 files this branch does not touch (pairing files, passkey and
  machine asks, revokes, the Feed, speech, HEIC, recover, shortcuts, agent stop, two
  health and heal-route tests), refused by the sandbox (`EPERM: operation not permitted,
  mkdtemp '/tmp/…'`, `spawn EPERM`); the same tests fail the same way on a copy of main
  05f95b4. Outside the sandbox, Jarvis ran the full suite on 12-16 (`cd server && npm test`): 2790/2790. The touched areas (`bundle-*`,
  `chat-socket`, `heal*`, `proactive*`: 481 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`, but for the same two sandbox refusals. `cd web
  && npm test`: 466 pass. Mutation check in a scratch copy: 23 single changes (each
  fix undone or bent, the hold shape at both ends, `sent` strict and defaulted, the
  set's keep and drop rules, the tidy's place, both words, two source pins), all caught.
  Not covered: a line added to `bundleSent` and then lost when a later write cuts the
  stream (the cut needs a stalled reader; the line is replayed on the next stream).

**M2 of the code read, in Jeff's shape (a) (board 1601ddcd; built 2026-12-16 on
`pepper/runb-m2-1216`, off main d5ba569; merged as main fd800b0, live since about 14:05
ET on 12-16, per Jarvis's brief; Ultron's read of it is the next block)**

The finding: the marker rule took the token only for the marker going on and an owner
change, so a paired session (any paired device's browser) could rewrite a marked item's
text, due date or ask, move it out of Done, or bring a marked item back from the archive,
and a run is briefed from the item's text. Jeff picked (a) on 12-16 ("and a").

- **The rule now** (`markerRefusal` in `todos.mjs`; README "Bundles", "Who may mark a
  bundle"): without the token, a write may on an item that stays marked only move it to
  Done or set an ask (put on or changed, never cleared); taking the marker off is always
  allowed, with any other change in the same write, and so is removing the item. Every
  other change, alone or with others, refuses the whole write with a 400 whose words
  start `This item is marked for agents: unmark it first to edit it`. Keys are compared
  as the board reads them (left out, null and '' are all none; an object is compared all
  the way down, its keys' order not counted); `createdAt` and `restoredAt` are the
  server's and not compared; a `doneAt` is compared only for an item in Done before and
  after. The owner's own refusal is gone: an owner change is one of "every other change".
- **The archive restore** (`unarchive(ids, { by })`, the route hands its `by` on): an
  item that carries the marker comes back only with the token, and a request naming it
  with plain items is refused as a whole (400, `This item is marked for agents, so only a
  write with the board's write token can bring it back`). No word on who it is by is the
  strict side, as for `save()`. `restore-todos.mjs` is still not asked.
- **The page** (`web/src/orbit/Board.jsx`, `lib/orbit/board.js`: `isMarked`,
  `withoutMarker`, `MARKED_NOTE`): a marked card shows a `For agents` chip and, opened,
  `Marked for agents: unmark it to edit it or reopen it.` with an Unmark button. Without
  that button "unmark it first" would have no way to do it on the page (the page never
  had a marker control). The other controls stay; a refusal shows after `Not saved:`
  through the page's existing error line (`useBoard.js`, unchanged), and the board is
  re-read. **Needs a web rebuild** (`cd web && npm run build`) to reach the page; the
  server half needs a restart.
- **Picks of mine, open to Ultron:** removing a marked item without the token is allowed
  (the item is not marked after the write, as with unmark plus edit; a removal stops
  things); changing an existing ask's words is allowed (any ask keeps the item from being
  offered); a marked Done item may be given an ask. The refusal names the first marked
  item it meets, by id; the page says "This item".
- **Tests:** `server/test/bundle-board.test.mjs` (11 tests: 27 refused and 17 allowed
  shapes of `markerRefusal` for eight non-token words and the token; the page's
  whole-board PUT over HTTP by a paired device with the token on, by anyone with no token
  file and with no check, each refused kind checked to leave the board as it was; the
  archive restore alone and mixed, three ways, and by the token; the store's `unarchive`
  with no word), `board-token.test.mjs` (the route pins: both write routes keep `by`, the
  restore hands it on), `web/test/orbit-board.test.js` (the marker helpers). There is no
  per-item write route: the PUT and the restore are the only two board writes.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2793: 2721 pass, 72 fail,
  the same 72 in the same 14 untouched files as the code-read run (`EPERM: operation not
  permitted, mkdtemp '/tmp/…'`, `spawn EPERM`). The board, bundle, todos and routes files
  (328 tests) pass in local time, under `TZ=Asia/Tokyo` and under `umask 077`. `cd web &&
  npm test`: 467 pass. Mutation check in a scratch copy: 26 single changes (each rule
  dropped or loosened, the three server-kept keys, none and deep equality, the restore's
  check, its default, the route's hand-off, the page's two helpers), all caught. The
  page built to a scratch `--outDir`; the page's own requests (its If-Match and Origin)
  against a scratch server on 8397 with that build: priority, Edit text, Clear due,
  Start it and Reopen refused with the words, a plain item beside it taken, Unmark taken
  and the edit after it taken, Bring back refused with the words.
- **Not verified:** the card itself in a browser. Headless Chrome would not start in the
  sandbox (`Failed to create a ProcessSingleton for your profile directory`, after
  `sandbox_extension_issue_file_to_process failed … (Operation not permitted)`), so the
  chip, the note, the Unmark button's layout at phone width and both themes are unseen;
  the scratch kit (`serve.mjs`, `check.mjs`: 5 passes at 390-1440 px, light and dark) is
  ready to run outside it. Safari on the iPad and iPhone is Jeff's.

**Ultron's 12-16 read of the marker rule: M-A and the cheap lows (boards b6bf25ff and
767cc0b3; built 2026-12-16 on `pepper/dup-id-1216`, off main fd800b0; merged as main
6dccb2e, live since 15:15 ET 12-16 per Jarvis's brief)**

The finding (M-A): nothing refused two items with one id. The marker check skips
unmarked items, so a write without the token of `[X' (id X, unmarked, other words), X
(unchanged, marked)]` was taken; the bundle check reads only marked items, so it would
offer X, and the lead's lookup (`jarvis/board.py` `find`) takes the first match, so the
run would be briefed from X' words. A dated check, read-only, on 2026-12-16 before the
change (counts as of then, not now): the live board held 862 items, its archive 617 and
the kept copies 21, none with an id twice, as text or otherwise, and no item carried the
marker, so nothing live was refused by it then. Re-check before relying on it.

- **M-A, fixed.** `validate()` in `todos.mjs` refuses any write whose list holds an id
  twice, from every writer (the token's PUT, `restore-todos.mjs`, the archive move and
  bring-back), with a 400: `item "<id>": this id is on more than one item (places <n>
  and <m> in the list); every item needs an id of its own`. Ids are compared as text, so
  `7` and `"7"` are one id (my pick: `board.py`'s prefix match reads ids as text; every
  live id is text). `markerRefusal` treats an id the previous board held twice strictly:
  that id may be unmarked or removed, never kept marked, without the token (words end
  `(item "<id>", which the board held more than once)`). The archive's bring-back,
  single or `--unarchive-all`, is refused by the same check when it would put a second
  copy on the board (only possible as `7` beside `"7"`: an id on the board as the same
  value is the existing 409), and nothing moves in either file.
- **L1, done.** A marked item a write without the token moves into Done gets the
  server's `doneAt`; a sent one is dropped (`markedIntoDone`). The token's is kept.
- **L2, done (run on the unified list).** The marker check reads `unifyTags(todos)`, the
  list as written. A spaced or recased tag the write turns back is no longer refused.
  (A write whose other items would recase a marked item's tag was refused here; since
  L-e below, the marked casing wins and such a write is saved.)
- **L3, done.** Keys are read only when the item holds them itself (`Object.hasOwn`), in
  `sameValue` and `markedChange`: a sent `"__proto__": {}` used to compare equal to the
  missing key's prototype. README says "none-valued".
- **L4, done.** One log line per write without the token that unmarks, removes or is
  refused on a marked item, and per refused bring-back: ids, the `by` word (`device`,
  `open`, `none`; anything else `unknown`), and the outcome, never the words
  (`markerNote`).
- **L5, done.** The chip is `o-card-marked`, a dashed pill (`--heading` border and
  words, tokens only, so dark mode follows); a tag stays `o-card-tag`.
- **L6, half.** The archive's chip is done (an archived marked card shows `For agents`,
  so a refused Bring back is foreseen). The Unmark confirm is left: it is a design
  choice (a confirm sheet on the iPad) for Jeff, not a one-liner.
- **L7, done.** The live fact "No real board carries a marker yet" is gone from this
  section.
- **L8, done.** `server/test/bundle-board-dup.test.mjs` (12 tests and the port guard),
  added to `bundle-source`'s pinned list; `web/test/orbit-board.test.js` (the chip's
  class on both cards).
- **L4's ids in the log** are quoted, cut to 64 characters, and anything outside
  printable ASCII is written `\uXXXX`, so an id can't break or disguise the line.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2807: 2735 pass, 72 fail,
  all in the same 14 untouched files as before (`EPERM … mkdtemp '/tmp/…'`, `spawn
  EPERM`); `oxlint` is clean on the touched code files. The board,
  bundle, todos and routes files (18 files, 342 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`. `cd web && npm test`: 468 pass. The page built
  to a scratch `--outDir` (the chip's rule is in the built CSS). Mutation check in a
  scratch copy: 29 single changes, 28 caught; the one left (L1 without its "entering
  Done" test) is equivalent, since `stampDone` drops a `doneAt` outside Done anyway.
- **Verified outside the sandbox (Jarvis, 12-16):** `cd server && npm test` 2807/2807,
  `cd web && npm test` 468/468.
- **Not verified:** the chip in a browser (same sandbox limit as M2).

**Ultron's 12-16 lows on M-A (board 8c1485b0; built 2026-12-16 on
`pepper/dupid-lows-1216`, off main 6dccb2e; merged as main defeac6, live since the 17:15
ET 12-16 restart with §115, per Jarvis's brief; no web rebuild was needed)**

- **L-a, fixed.** The archive move ran `validate()` only on what stayed, after picking by
  id, so on a hand-edited board with an id twice (one copy due, one not) it archived the
  due copy and silently dropped the other from the board. It now validates the whole
  board before picking anything, so such a board stops the move with the 400's words
  (`… this id is on more than one item …`), logged once per failing spell by the sweeper,
  and both files stay as they were. It now refuses even when nothing is due.
- **L-b, fixed.** `pickItems` (`server/lib/bundle-due.mjs`) skips every bundle whose id
  the board holds more than once (`twiceIds`: text, every item counted, marked or not),
  so it is not offered, the claim's re-check answers `changed`, the tidy closes a
  claimed or held line for it, and no heads-up names it. A pass logs `bundle: item <id>
  is on the board more than once, so not offered: …` once per change of that set,
  whatever the gates say. The old "first copy wins" is gone.
- **L-c, fixed throughout `todos.mjs`.** One helper, `idText` (exported; text for a
  string or finite number, else null), is how every id is matched: `boardById`,
  `markerCheck`, `markerLeaves`, `markedIntoDone`, `stampDone`, `stampCreated`,
  `carryRestored`, `checkClock`, the archive's id summary, the save's archive check, the
  move, `unarchive`, `unarchiveAll` and the pinned restore's `lacking` count. So a bring-
  back of an archived `7` beside the board's `"7"` is now the 409 `item 7 is on the board
  already` (was the 400 duplicate), asking for `"7"` finds an archived `7`, and a save
  adding `"7"` while the archive holds `7` is the archive 409 (`ARCHIVED`). My pick for
  `unarchiveAll`: an archived item whose id the board holds written the other way is
  neither brought back nor dropped; it stays in the archive, counted as `clashing`, and
  `restore-todos.mjs --unarchive-all` says so. Only a leftover with the very same id
  leaves the archive, as before. Two archive copies with `7` and `"7"` both still come
  back and so refuse the whole write (one id, one item) rather than one being dropped.
- **L-d, fixed.** `logId` is `String(JSON.stringify(id))`, so an item with no id logs
  `undefined`; `markerLeaves` now walks the previous board itself, so a hand-edited
  marked item with no id that a write removes is logged as `removed undefined` (it was
  the throw's trigger). The log line after the rename sits in a `try`: a failing log can
  no longer answer 500 for a write that landed.
- **L-e, done in `unifyTags` (the preferred way).** A tag group that holds a marked item
  (`bundle: true`) takes the marked items' casing (their majority, ties to the first),
  so other items join it and a write adding `INFRA` items beside a marked `Infra` one is
  saved instead of refused with "unmark it first". The marked item's own tag sent in
  another casing is still refused as a change. A token write that marks an item in a new
  casing recases its group to it (the token may change anything).
- **L-f, done.** The M-A block's counts above are a dated check; the outside-sandbox
  totals are in; README "One id, one item" has the recovery line for a board that
  already holds an id twice (hand edit, or a kept copy with `restore-todos.mjs`; the
  page has no delete and the mod's delete removes both copies).
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2812 (5 new tests): 2740
  pass, 72 fail, the same 72 in the same 14 untouched files that fail on a `git archive`
  copy of main 6dccb2e there (`EPERM`, and heal-routes' group-writable temp folder). The
  board, bundle, todos and routes files (18 files, 347 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`. `restore-todos.mjs
  --unarchive-all` run on an invented board in a scratch copy printed the clash words
  and left the clashing item in the archive. Mutation check in a scratch copy: 29 rows
  (2 baselines), 26 of 27 mutants caught; the one left (the move's stay filter by raw
  id) is equivalent once the whole board has passed `validate()`.
- **Dated check, 2026-12-16 (read-only, on scratch copies of the live board and
  archive):** 864 board items and 619 archived, every id text, none twice, none shared
  between the files under either spelling, no item marked; this branch's archive move
  over the copies validated the whole board and took nothing. So nothing live changes
  at the restart; re-check before relying on it later.
- **Verified outside the sandbox (Jarvis, 12-16):** `cd server && npm test` on
  `pepper/dupid-lows-1216`, 2812/2812.
- **Two holes Ultron found in this block** (the move dropping an archived copy written
  the other way, and a bring-back by id collapsing `7` and `"7"`) are fixed in §116.

## 115. The board's size: a size guard on the archive move, and a size alert in steps that reaches the lead (board 4a5bcb4d, P1; built 2026-12-16 on `pepper/board-size-1216`, off main defeac6; merged as main e27a41b, live since the 17:15 ET 12-16 restart, whose first move took 295 Done items and left the archive at 918, per Jarvis's brief)

**Why.** Ultron saw it in his 12-16 read: the board's save body was 89% of the 1 MiB
cap, the 14-day move had taken 4 items that day, and a bring-back (which needs 128 KB
free) was refused. Past the cap every board write fails, the lead's included.

**Measured 2026-12-16 16:08 ET, read only** (`server/todos.json`, the archive, the 20
history copies, `notified.json`, the service log; counts and sizes only):
- 873 items, 936,604 bytes as compact JSON (89.3%): Done 563 items, 596 KB (64%), 1.06 KB
  each on average; idea 253, 214 KB; doing 57, 126 KB (2.2 KB each). Item text is 724 KB
  of it (77%). 18 items are over 4 KB (91 KB together; the largest 7.5 KB, a Done bundle);
  the 20 largest are 103 KB.
- Growth: the board file went from 817 KB after the 12-06 move to 964 KB on 12-16 with
  the 14-day move running, about 15 KB a day net. Done added 46, 57 and 94 KB on
  12-14, 12-15 and 12-16 (54 items that last day). The open lanes grew from 261 KB (12-03
  pinned copy) to 340 KB, about 6 KB a day. The 20 history copies span only today
  (933 to 937 KB), so the log's `board: archived` lines were the long series.
- Why the 14-day move took 4: 334 items were closed in one sweep at about 02:00Z on 12-03
  (232 KB on the board today). They turn 14 days at about 02:00Z 12-17 (21:00 ET 12-16),
  so the hourly move takes them tonight with no change, and the board drops to about
  67%. After that, 14 days of Done at this month's pace (27 to 66 KB a day) plus the open
  lanes is 75% to over 100%: 14 days alone isn't safe.
- On 2026-12-03 the board was 1,047,988 of 1,048,576 bytes (the pinned pre-archive copy),
  588 bytes from refusing every write, when the archive's first move ran.

**The 75% alert, as it was.** It fired once: `notified.json` holds `board:size` told
2026-11-28 01:12Z, which the notifier records only for a send that landed (ntfy, title
`Board nearly full`, or `#pepper`, `The board is at N% of its save limit`; the log
doesn't say which). Then nothing: one key, kept while the condition lasts, so it stayed
quiet through 99.9% (12-03) and 97.8% (12-06). It never reached the lead (events left
board alerts out) nor the paired devices.

**My pick, and why.**
1. **Config `board.archiveDays: 7`** (Jeff's call; a config line by Jarvis and a
   restart). On today's board it moves 425 items, to 56%; afterwards the board is the
   open lanes plus a week of Done, about 55% to 65% at this month's pace. 14 days keeps
   a two-week look-back nobody reads on the board (the Done lane shows its newest 8),
   and costs 25 points of the cap.
2. **The size guard, in code** (whatever the days): each move, if what would stay is
   over 80% of the cap, it also moves Done items finished at least a day ago, oldest
   first, until the board is at 70%. So the Done lane can never fill the board again,
   with no one watching. On today's board with 14 days kept it would move 294 more (to
   70%); with 7 days it does nothing.
3. **The size alert in steps that reaches the lead**: 85% and 95% (75% too while the
   archive is off), once a board day per step (07:00 to 07:00 local), to ntfy, `#pepper`
   and the lead as a `board-size` event. Over 85% with the guard on means the open lanes
   are the bulk, which only the lead (the board's writer) can trim.
4. **Not raised: the 1 MiB cap.** What it protects is every reader's copy: each page
   load and re-read on the iPad and iPhone, the mod, `board-write`'s GET and PUT, the 20
   history copies, all carry the whole board. Parse time is no reason (a few ms even at
   4 MiB). Raising it moves the wall and pushes every warning later; with the guard
   there's nothing it buys. It stays one constant (`BOARD_MAX_BODY`) if wanted later.
5. **Not changed: the 128 KB bring-back headroom.** With the guard holding 80%, a
   bring-back has 7.5 points to spare; today's refusals were the board's size, not the
   headroom's.

**What Jeff would see** (for his OK before go-live):
- With 7 days: the Done lane's count drops from about 560 to about 140 at the first move
  after the restart, and items finished more than 7 days ago are under **Show archived**
  instead of in Done. The 8 Done items shown don't change. `board-write` can't edit an
  archived item until it is brought back.
- The guard (goes live with the code, whatever the days): while the board is over 80%,
  Done items finished more than a day ago may leave before their day. With 7 days I
  don't expect it to act for about two months (the open lanes would have to grow about
  440 KB first).
- Alerts: with the archive on, none under 85% (was 75%); over a step, one each morning
  while it lasts, and Jarvis hears it too. If the board is still over 85% at the restart
  (it won't be after tonight's move), one alert goes out within a minute of the start,
  before the guard's first move two minutes in.

**What is built.**
- `server/todos.mjs`: `pickUnderPressure` (`PRESSURE_HIGH_SHARE` 0.8,
  `PRESSURE_LOW_SHARE` 0.7, `PRESSURE_MIN_AGE_MS` one day), called by the move after the
  day rule with the store's `maxBytes`; the move's answer carries `early` and the shares.
- `server/lib/board-archive.mjs`: the log line says the early items apart; the panel's
  last run carries `early`.
- `server/archive-preview.mjs`: the guard's line, only when it would act.
- `server/lib/alerts.mjs`: `BOARD_STEPS` (85, 95), `BOARD_STEPS_ARCHIVE_OFF` (75, 85, 95),
  `boardDay`, `boardSizeKey`; one alert for the highest step with `covers`, `pct`, `kb`,
  `capKb`, `guard`; the percent rounded down.
- `server/lib/push-alerts.mjs`: a board entry's keys include its `covers`, and `prune`
  keeps a live board alert's covered keys.
- `server/lib/events.mjs`: board size candidates (typed numbers only, source `board`,
  type `board-size`, the 95% step `immediate`), `boardSizeText`, covered keys recorded.
- README ("The board's size", the archive's size guard and preview, Events), this §, §52's
  header.

**Go-live:** C&P; a service restart (Vision's scope: Needs Jeff). Then the config line if
Jeff picks 7 (Jarvis, with a backup, and the restart after it; the two can be one
restart). Check: the log's `board: the done-lane archive is on` line, then within two
minutes a `board: archived N done items ...` line (with 7 days, N about 425); the panel's
size under 80%; no `board-size` event unless the board is over 85%.
**Owed elsewhere:** the channel's `EVENT_NAMES` should gain `board-size` (jarvis repo,
`jarvis-local/plugins/jarvis-channel/server.mjs`; its e2e drift test
`tests/jarvis-channel/e2e/event-names.test.mjs` will list it as missing when run against
this server; until then the line arrives as `event="unknown"`, words intact), and a line
in Jarvis's style for what a `board-size` event asks of him (Jarvis and Jeff).

**Verified (in the OS sandbox):** `cd server && npm test` ran 2831: 2759 pass, 72 fail,
all in 14 files this change doesn't touch (pair-files, feed, revoke-unwritten,
passkey-asks, devices-forget and others: `EPERM`, as in §114). The touched and nearby
files (board-size 20 tests new, board-archive, board-archive-safety, alerts,
push-alerts, events, the four notifier files, board-events, bundle-events,
proactive-events: 261 tests) pass in local time; the first five also under
`TZ=Asia/Tokyo`, and board-size under `TZ=UTC`. 31 mutants in a scratch copy (one per
behaviour: the guard's marks, order, minimum age, lane, taken set and low-mark stop; the
move's call and limit; the steps, day key, day start, covers, rounding and highest step;
push covers and prune both ways; the event's immediacy, covers, type, covers filter,
guard and candidates; the sweeper status and log count; the move's shares; the
preview's guard, line and stay count): all caught.
oxlint clean on the changed files but for one warning that was already there.
`archive-preview.mjs` run read-only on the live board for 14, 7 and 3 days (numbers above).
**Not verified:** the full suites outside the sandbox (Jarvis runs them); a real
`board-size` event through the channel to the lead's session.
**Left open:** the open lanes (310 items, 340 KB, +6 KB a day) are what the guard can't
move; Jeff's target of under about 150 open is what keeps the board under the steps in
the long run.

## 116. Ultron's three lows on §114's L-a..L-f block: an archived copy written the other way is never dropped, by the move or a bring-back (board 3f219dfa, P3; built 2026-12-16 on `pepper/dupid-lows2-1216`, off main e27a41b; merged as main 3354a2c, live per Jarvis's 12-16 brief; no web build: nothing under `web/` changed)

**Why.** Ultron's 12-16 read of the L-a..L-f change (main defeac6) found two ways the
promise "an archived item whose id the board holds written the other way stays in the
archive for a hand fix" did not hold, and a wording slip. Both holes need a hand edit (or
a board from before ids were matched as text) to arise; the live files held none (below).

- **1, fixed: the move kept it.** The move took every archived copy whose id matched a
  moving item as text out of the archive before appending the moved items, so with the
  board's `"7"` moving and an archived `7`, the `7` was dropped. Now the move replaces
  only a copy with the same id written the same way (a crash's leftover of that very
  item); a copy written the other way is kept beside the moved one, counted in the
  answer as `clashing` (the key is there only when it is 1 or more), and the log line
  adds `; N archived item(s) hold(s) the id of a moved item written the other way (7 and
  "7"), so both are in the archive: change one id by hand`. My pick of the two ways
  Ultron offered: keep, not refuse. A refused move would also stop the size guard (§115)
  until someone edits a file by hand; a kept pair is refused loudly at every way back
  (the 409 below, and `--unarchive-all`'s one-id-one-item refusal), so nothing is lost
  or quietly merged.
- **2, fixed both ways Ultron offered.** A bring-back by id (`POST
  /api/todos/archive/restore`, the page's Bring back) of an id the archive holds more
  than once (`7` and `"7"`, or the same id twice) is now a 409 with a new code,
  `ARCHIVED_TWICE`: `item 7 is in the archive more than once (7 and "7"), so nothing was
  brought back: change one id in the archive by hand, then ask again` (several such ids
  are named once each, as first asked: `items 7, 8 are each …`). Nothing is written. And
  the store's write (`writeUnlocked`) now takes out of the archive only the copies that
  came back (`archivedCopies`: the same id written the same way, or, when there is none,
  the one written the other way, so asking for `"7"` still brings back a lone archived
  `7`), and reads the returning item's createdAt and doneAt from that copy. So a kept
  board copy restored with `restore-todos.mjs` that holds `"7"` while the archive holds
  `7` and `"7"` brings back `"7"` and leaves `7` in the archive.
- **3, done.** README "One id, one item" and §114's L-c line say "the archive 409
  (`ARCHIVED`)" for a save adding `"7"` while the archive holds `7`, not "the stale-copy
  409" (that name belongs to the If-Match 409). §114 records Jarvis's outside-sandbox
  run of `pepper/dupid-lows-1216`: 2812/2812. README has a new paragraph, "An id the
  archive holds twice", with the words and the hand fix.

**Changed:** `server/todos.mjs` (`archivedCopies`; the move's kept list, `clashing`,
`archived` count; `writeUnlocked`'s prior copy and archive removal; `unarchive`'s
`ARCHIVED_TWICE` check; the code's status), `server/lib/board-archive.mjs`
(`archiveLogLine`'s clash words), `server/test/bundle-board-dup.test.mjs` (two tests),
README, this §.

**Verified (in the OS sandbox):** `cd server && npm test` ran 2834 (2 new tests): 2762
pass, 72 fail, all in the same 14 untouched files as §114 and §115 (`EPERM`). The board,
bundle, todos and routes files (19 files, 369 tests) pass in local time, under
`TZ=Asia/Tokyo` and under `umask 077`. Mutation check in a scratch copy: 16 single
changes (the old text filter in the move and in the bring-back, no leftover replacement,
the `clashing` key's presence, count and absence, the `archived` count, the log words
both ways, both halves of `archivedCopies`, the createdAt source, the 409 check, its
dedupe, its text match and its status): all caught. oxlint was not run (no binary in
this worktree).
**Dated check, 2026-12-16 after 17:15 ET (read-only, counts only, on scratch copies of
the live board and archive):** 575 board items and 918 archived, every id text, none
twice in either file, none shared between them under either spelling. An archive move
over the copies with main e27a41b's code and with this branch's gave the same files
(archivedAt aside): with 7 days, 130 moved, archive 1048; with every Done item due, 265
moved, archive 1183; both times 1493 items before and after, no id lost, none doubled,
`clashing` 0. So fix 1 can't strand or drop any of the 918; re-check before relying on
it later.
**Not verified:** the full suites outside the sandbox (Jarvis runs them); the page's
Bring back showing the new 409's words (it shows any refusal's `error` as `Not brought
back: …`, unchanged code).
**Left open, then done:** the page's archive list keyed cards by `archive-${t.id}`, so an
archive holding `7` and `"7"` gave React two equal keys and one open state for both; fixed
in §117.

## 117. The archive list keys and opens each archived copy on its own (board 2362078d, P3; built 2026-12-16 on `pepper/archive-key-1216`, off main 3354a2c (§116, live per Jarvis's brief); merged as main a547e8a (seen 2026-12-16); a web rebuild, no restart; whether that build ran is not known to me; Show more's id match is §119)

**Why.** My 12-16 find in §116: the Done lane's archive view keyed each card by
`archive-${t.id}`, opened cards by `String(t.id)`, and named each card's body
`domId('archive-body', id)`. An archive that holds `7` and `"7"` (a pair §116 keeps for a
hand fix) or one id twice (a hand edit) gave two cards one React key, one open state
(tapping one opened both) and one body id. A hand-edit case only: the live archive held no
such pair on 12-16 (§116's dated check).

- **Fixed.** `archiveKeys(items)` in `web/src/lib/orbit/board.js` gives each shown copy
  a key `<count>:<type>:<id>` (`1:number:7`, `1:string:7`, `2:string:7` for a second
  `"7"`): the count among copies of the same id written the same way, then the id's
  type, then the id. The count and type hold no colon, so no two copies share a key, and
  a key does not move when an item before it leaves (a Bring back), as a list index
  would. `ArchivePanel` (`web/src/orbit/Board.jsx`) uses it for the React key and the
  open state, and names each body `archive-body-<position>` (an id cleaned for the DOM
  can clash: `a b` and `a_b`). What the page shows is unchanged: the same cards, words,
  order and Bring back (which still sends the bare id; the server's `ARCHIVED_TWICE` 409
  answers a doubled one).
- **Left as is here, then done in §119: `joinArchivePage` matched ids as text** when it
  added a further page (Show more), so a `7` on one page hid a `"7"` on a later one. Its
  "ids compared as text" test was pinned in §114's L-a..L-f round; flipping it was a
  behaviour change for Ultron's read, so it went to the board (0e290542) and §119.
- **Ultron's L6 leftover (Unmark confirm): not built,** Jeff's call on 429b807f. No hook
  is needed: the Unmark button in `ItemCard` (`Board.jsx`) calls `update(item.id, …)`
  straight from its `onClick`, so a confirm wraps that one handler.

**Changed:** `web/src/lib/orbit/board.js` (`archiveKeys`), `web/src/orbit/Board.jsx`
(`ArchivePanel`'s keys, open state and body ids; `ArchivedCard` takes `bodyId`),
`web/test/orbit-board-archive.test.js` (two tests: the keys, and a source pin on the
panel's wiring; the join test's message no longer says "as the page does"), this §.

**Verified (in the OS sandbox):** `cd web && npm test` 470/470, also under
`TZ=Asia/Tokyo`; oxlint clean on `src` and `test`; `npx vite build` to a scratch
`--outDir` built (the live `web/dist/index.html` mtime did not move). Mutation check in a
scratch copy: 10 single changes (no type, no count, the count as a suffix, a count that
never grows, a list-index key, the old React key, open and toggle by text id, the body
id from the id, keys from the unsorted items) all caught; two no-op BASELINE rows
survived.
**Not verified:** the headless Chrome check of the built page (tap each of `7`, `"7"`, a
second `"7"`, `a b`, `a_b` and see one card open at a time, with unique body ids): the OS
sandbox stops Chrome from starting ("Failed to create a ProcessSingleton"). The stub
server and check script are in my scratchpad folder `pepper-1216-archkey/` (`stub.mjs
<dist> <port>`, invented items only; `check.mjs <port>`) for a run outside the sandbox.
Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge (the
running service serves `web/dist` from disk); no server change, no restart.

## 118. The tests go through no xcrun shim either (board 26f83e22, P2, Vision 2026-12-16; built 2026-12-16 on `pepper/xcrun-tests-1216`, off main a547e8a; merged as main 80b42bc (seen 2026-12-16); tests and docs only: no restart, no web build)

Vision found on 2026-12-16 that `heal-restart.test.mjs` and `heal-restart-paths.test.mjs`
ran `/usr/bin/git` (xcrun's shim) dozens of times a run with `xcrun_nocache=1`, so each
full suite run outside the sandbox (Jarvis's, before every C&P) added to the real
per-user `xcrun_db` (37.7 MB that day).

**Measured here (2026-12-16), and wider than the tests:** with `xcrun_nocache=1` a shim
skips its cache read but still writes, about 251 bytes on every run; without it the entry
is written once per tool and environment (491 bytes, then no growth). The Command Line
Tools' binaries run directly write nothing. So the variable (§73) guards against a forged
entry but makes every shim run grow the file; it only stopped mattering for the server
because §99 took the server off the shims. Anything else that runs a shim with the
variable set still adds to the file on every run (see "Not this repo's" below).

**Choice: the Command Line Tools' binaries by full path, not a scratch `xcrun_db`.** No
xcrun runs at all, so nothing is written anywhere; it matches what §99 did for the server
and what Jarvis's git-read and commit-check do; and it needs no undocumented variable to
reach children given an explicit `env` (the two heal-restart tests and
add-needs-you-matching pass their own, so a scratch `xcrun_db` set on the suite would not
have reached them). The scratch file is kept only as a check (below).

**Changed (tests and docs only):**
- `server/test/helpers/clt.mjs` (new): `GIT` and `PYTHON` (the `<CLT>` binaries, from
  `CLT_BIN` and program-check's `PYTHON`), `XCRUN_SHIMS` (the 78 shim names on the mini,
  12-16), `shimsBySize()` (every `/usr/bin` file the size of `/usr/bin/git`) and
  `xcrunShims()` (the two joined, so a shim a later macOS adds is covered unedited).
- `heal-restart.test.mjs`, `heal-restart-paths.test.mjs`: their scratch repos run `GIT`;
  `xcrun_nocache` is gone from their env and `xcrun_db` points at a scratch file, which
  each test asserts never appears (skip when the CLT git is missing).
- `gitignore.test.mjs` runs `GIT`; `add-needs-you-matching.test.mjs` runs the deploy
  script with `PYTHON` (the binary `/usr/bin/python3` hands over to).
- Fixture `#!` lines in `health-collector`, `to-push-collector` and `heal-routes` tests
  name the CLT python3 (never run by that line: the collectors start `PYTHON <script>`).
- `program-check.test.mjs`: "PYTHON is not under /usr/bin" in place of a literal shim path.
- `no-shim-in-tests.test.mjs` (new, 4 tests): reads `server/test` (helpers included),
  `web/test` and `mod/tests` and fails on a shim's path as a whole string, a shim named
  first in `execFile`/`spawn`/`exec` (and their Sync forms), or a shim in a `#!` line; it
  skips its own file, whose examples name shims.
- `child-process.test.mjs`: one new test, no file that starts programs names a `/usr/bin`
  shim at a call site (the existing call-site scan, constants included). It passes today.
- README "No xcrun shim" (the measured write, the tests' paragraph) and "Every program the
  server starts gets `xcrun_nocache=1`" (one sentence); §99's "Still through a shim" line.

**Verified (in the OS sandbox):** the ten touched server files, 149 tests: all pass but
the real-`ps` test in health-collector (EPERM in the sandbox, as on main), with `TMPDIR`
under `~/.local/state/jarvis` (heal-routes' script check refuses `/private/tmp`, which is
world-writable); the same under `TZ=Asia/Tokyo`. `cd web && npm test` 470/470. Twelve
mutants in a scratch copy, all caught: each heal-restart test back on `/usr/bin/git` (the
scratch-cache check fails), gitignore back on the shim, python3 by name in a call, a shim
`#!`, `web/test` not read, no recursion into helpers, the call pattern dropped, the
`env` form of `#!` dropped, the size scan finding nothing, production `PYTHON` back on
the shim, a new production call site on `/usr/bin/git`. A per-file probe of both suites
with `xcrun_db` aimed at a scratch file found one file writing before the fix
(`gitignore.test.mjs`, 4.5 KB in one run) and none after, over all 166 server files and
the web files. (That probe sees only children that inherit the suite's environment; the
heal-restart and add-needs-you-matching runs pass their own, which is why the scan and
the two scratch-cache checks exist.) The same per-file runs failed 72 tests in the
sandbox before and after, in the same 14 files: no new failure.
**Not verified:** the full server suite outside the sandbox (Jarvis); the real
`xcrun_db`'s growth after the merge (Vision's measure).

**Production, reported and not changed (the brief's limit):**
- The server names no shim at a call site (the new child-process test). But it sets
  `xcrun_nocache=1` on every child and the plist sets it on itself, so any shim a child
  starts in turn appends on every run: for example a hook a `claude -p /usage` poll runs
  (every 5 min) that names `/usr/bin/python3`. Not checked: the hooks in
  `~/.claude/settings.json` (I can't read that file).
- `deploy/add-needs-you-matching.py`: its `#!` line and usage name `/usr/bin/python3`;
  run by hand, rarely. README's by-hand token line too.
- **Not this repo's** (for Jarvis and Vision): in `~/Projects/jarvis`, `jarvis/backup.py`
  runs `git` by name, `jarvis/load_scan.py`'s `#!` is `/usr/bin/python3`, and
  `repo_visibility.py` hands `gh` `xcrun_nocache=1`: wherever those reach a shim with the
  variable set, each run appends.

## 119. Show more adds an archived copy written the other way: ids matched by type and text (board 0e290542, P3, my 12-16 find in §117; built 2026-12-16 on `pepper/archive-page-ids`, off main 80b42bc; merged as main 57ed24c (per Jarvis's brief); a web rebuild, no restart; Ultron's two lows on it, board 33a807a5, in the last block)

**Why.** When the archive view's Show more loaded a further page, `joinArchivePage`
(`web/src/lib/orbit/board.js`) left out any item whose id was already loaded, comparing
ids as text. The archive can hold `7` and `"7"` as two copies (§116 keeps such a pair for
a hand fix rather than drop one), and since §117 the page keys and opens them apart. But
if the `7` was on the first page and the `"7"` on a later one, the join hid the `"7"`: the
list showed one card fewer than the archive held, with no sign of it. Only a hand edit of
the archive can make such a pair; the live archive held none on 12-16 (§116's dated check;
not re-read in this run).

**Changed: the join matches by type and text, the same identity `archiveKeys` counts.**
A new private helper `typedId(id)` (`"number:7"`, `"string:7"`) is what both use, so the
join and the keys can't drift apart. A loaded `7` no longer hides a `"7"` on a later page,
or the other way round. A copy already loaded, written the same way, is still left out:
that is the case the join exists for (a page that shifted under an unchanged total, Ultron's
re-read L-C), and it can't be told apart from a second copy written the same way (a hand
edit that writes one id twice), which therefore stays hidden as before. No id, `null` and
the strings `"undefined"` and `"null"` are four different ids now (they were two).

**The flipped test, and why it was flipped.** §114's L-a..L-f round pinned the old
behaviour in `web/test/orbit-board-archive.test.js` ("ids compared as text": a loaded `1`
plus a page of `"1"` and `2` gave `[1, 2]`). That pin recorded the behaviour as it was so
a change would be a visible decision, not a fix it asked for; §117 then made the archive
show `7` and `"7"` as two cards, so text matching in the join became the one place on the
page that still treated them as one item. The assertion is gone from the join test and a
new test states the reverse: `[1]` plus a page of `"1"`, `2` gives `[1, "1", 2]`, and `["1"]`
plus `1`, `2` gives `["1", 1, 2]`; a page repeating both copies adds neither; no id, `null`
and their words stay four; and the joined copies get the keys `1:number:7`, `1:string:7`.
For Ultron's read: the server already treats `7` and `"7"` as one id on the board (M-A's
`validate()`) but keeps both archive copies apart when it moves, clears or brings back
(§116's raw-first rule). The page now follows the archive's rule, not the board's.

**Changed:** `web/src/lib/orbit/board.js` (`joinArchivePage`, new `typedId`,
`archiveKeys` uses it), `web/test/orbit-board-archive.test.js` (the pin removed, one new
test), this §, and §117's and §118's headers (merged as main a547e8a and 80b42bc).

**Verified (in the OS sandbox):** `cd web && npm test` 471/471, also under
`TZ=Asia/Tokyo`; oxlint clean on `web/src` and `web/test`; `npx vite build` to a scratch
`--outDir` built, and the live `web/dist/index.html` mtime did not move. The server's two
test files that read `web/src` (board-new-tag, bundle-source): 14/14. Mutation check in a
scratch copy, 8 single changes, all caught: the old text match, `typedId` without the type,
no dedupe at all, each side of the match by text alone, `typedId` by `JSON.stringify`,
`archiveKeys` by text alone, the total check gone; the no-op BASELINE passed.
**Not verified:** a headless look at Show more on the built page (Chrome does not start in
the OS sandbox; nothing in the page's markup changed); the full suites outside the sandbox
(Jarvis). Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge (the
running service serves `web/dist` from disk); no server change, no restart. If §117's
build has not run yet, this one build covers both.

**Ultron's two 12-16 lows on this § (board 33a807a5, P3; built 2026-12-16 on
`pepper/page-ids-lows`, off main 57ed24c; merged as main ecc4964 (seen 2026-12-17); a web rebuild, no restart).**
- **L1, done in code, not just the comment.** `typedId`'s comment said no two ids share a
  key, which held only for text and number ids: an object gave `object:[object Object]`,
  and `[1,2]` and `["1","2"]` both gave `object:1,2`. The board takes only text and number
  ids (`validate()`), but the archive file is read as it is (`readArchive` checks only that
  it is a list), and a hand edit of that file is exactly the case §116, §117 and this §
  exist for. So `typedId` now writes an object or list id as JSON (`object:[1,2]`,
  `object:["1","2"]`, `object:{"a":1}`); every other id keeps its old key (`null` is
  `object:null` both ways), so no key on the live page moves. Two equal objects with their
  keys in a different order get two keys, which can only show a hand-edited copy as two
  cards, never hide one. The comment now says all this.
- **L2, the display-only case.** A type-only hand edit of an archived id (7 rewritten
  `"7"`) plus a page shift that leaves the total unchanged can show that copy twice, as a
  stale `7` card and a fresh `"7"` one, until the next reload. Nothing is written twice:
  each card's Bring back sends its own id, the server matches it as text against the one
  archived copy, so the first press (on either card) brings back that one item as the
  archive holds it, and the second press gets 404 (no longer archived), or 409 if the
  board or a second archive copy already holds the id. (The brief said the stale card's
  press gets 404 or 409; on a throwaway store it gets 200 when pressed first, bringing
  back the right item.)

**Changed:** `web/src/lib/orbit/board.js` (`typedId` and its comment),
`web/test/orbit-board-archive.test.js` (one new test: object, list, boolean and `null` ids
keyed apart, the same object id twice counted 1 and 2, Show more adding a list id beside a
loaded one with the same text and leaving out the same list again), and this block.
**Verified (in the OS sandbox):** `cd web && npm test` 472/472, also under
`TZ=Asia/Tokyo`; oxlint on the two files, exit 0; the server's two tests that read
`web/src` (board-new-tag, bundle-source) 14/14. Mutation check in a scratch copy, 11 single
changes plus a BASELINE: 10 caught (the L1 change undone, JSON for every id, and the 8
earlier rows); one survived, a `null` guard on the object branch, which is equivalent
(`JSON.stringify(null)` is `"null"`, as `String(null)` is). L2's two orders on a throwaway
store (`createTodoStore` in a temp dir, invented items): stale first 200 then 404, fresh
first 200 then 404, archive empty after both. `vite build` to a scratch `--outDir` built
(through a node_modules link, removed after), and the live `web/dist/index.html` mtime did
not move.
**Not verified:** a headless look at the built page (Chrome does not start in the OS
sandbox; no markup changed); Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge; no restart.

## 120. The server's part before the board write token is switched on: the variable ignored under launchd, and X-Board-Write-By on every answer (board aa514741, from Ultron's 12-15 pre-review of board 1313b257; built 2026-12-17 on `pepper/board-token-prep`, off main ecc4964; merged as main b974fe2 (Ultron GO, 1 medium and 4 lows, all but his L3 and L5 built in §121); a restart takes it live, no web build)

**Why.** Ultron's GO on board-write sending the token (spec:
`~/.local/state/jarvis/reports/ultron-board-token-prereview-2026-12-15.md`) put three
server pieces before the switch-on: his M2, an answer header saying how a write was
taken, and his L5 README fix. M3 (an HMAC proof) is a later layer and is left out, as the
brief said.

**M2: `JARVIS_OS_BOARD_TOKEN` is ignored under launchd.** server.mjs read the token's
path from the variable whenever it was set, so a variable launchd handed down (from
`launchctl setenv`, which sets one for every job started after it, or a plist entry)
naming a path with no file there would switch the token off: no `board-token-off` event,
no marker, only the start's `no write token file` line with another path in it. Now
`boardTokenPathFor` (`server/lib/board-token.mjs`) decides: no variable or an empty one is
the own path; a start launchd made sets the variable aside, the server logs `board:
JARVIS_OS_BOARD_TOKEN is set, and ignored because launchd started this server: the
write token is read from its own path` (fixed words, never the value), and reads
`~/.local/state/jarvis-os/board-token`; any other start takes the variable, for a scratch
server. Launchd's start is `process.ppid === 1` (what heal-restart's `self.launchd`
already uses; the live plist runs `launchd-exec`, which execs node, so node's parent is
launchd) or an `XPC_SERVICE_NAME` that is set and not `0` (launchd gives a job its label
there; a Terminal shell carries `0`), so a wrapper that someday doesn't exec is still
caught. Choices to defend:
- **Ignore, not an event.** Ultron offered either. Ignoring means the variable can't
  switch anything off, so there is nothing to tell the lead; the log line is for whoever
  wonders why a launchd start didn't take it. An event would need a new name the channel
  doesn't know (§72's `event="unknown"` problem).
- **No new command-line argument.** Ultron's "(tests pass the path as an argument)" is
  already true: the tests and my scratch kits pass the path to `createBoardAuth`; nothing
  in the repo set the variable. An argument would be one more thing a plist could carry.
- **A false "launchd" reading was not read-only (corrected 2026-12-17, Ultron's 12-17
  L2 on this §; fixed in §121).** This bullet said a scratch server wrongly read as
  launchd's (an app that sets its own `XPC_SERVICE_NAME`, iTerm's or a shell under a
  launchd job; or one orphaned to launchd) would read the real path "read-only". It would
  not: the marker's path follows the token's, so such a start also writes or removes the
  live `board-token.was-on`, and one start while the token file is gone and the live
  server is down would delete the only witness for `board-token-off-down`. It could
  never switch the live token off. Since §121 the variable is set aside only for this
  server's own job (its label), and any other launchd-looking start stops.

**X-Board-Write-By: `token`, `device` or `open`.** The check already said who a write was
by (`check().by`), but only the PUT and the archive's bring-back kept it, for the bundle
marker's rule, and no answer carried it. Now `guardBoardWrite(req, res, path)` stamps it
on the response once the check takes a write (`stampWriteBy` in `server/routes.mjs`),
so every answer to that write carries it: the 200, and a later rule's 409, 400, 415, 413
or cross-origin 403. The token's own 403/503 and every read carry none; a server with no
check (`boardAuth` null) sends none; the value is always one of the three words, never
anything from the request. All four guarded routes (PUT /api/todos, POST
/api/todos/archive/restore, POST /api/acks, DELETE /api/acks/<key>). The point
(spec, "Server side before switch-on" 2): board-write warns when it sent a token and got
`open` back, which means the server's token is off although the writer read one.
- **Through `writeHead`, not `setHeader`.** Node merges `setHeader` into `writeHead`, but
  half the test files' bare responses have no `setHeader`, and the 413 path answers with
  its own `writeHead`. `stampWriteBy` wraps the response's `writeHead` once, adding the
  one header to the object (or Node's flat-array form, or after a status message).
- **Dormant now answers `open`.** The dormant test compares status, body, ETag, cache and
  type with a no-check server, and still passes; the one new difference with no file is
  this header.

**L5: the README said a browser on this machine isn't paired.** That was wrong (board
aa307679, 12-02, per Ultron). The README line was corrected; since §121 (Ultron's 12-17
L4: which device is paired is no fact for a public repo) it says only "a paired
device's browser acks as before", and §72's and §114's lines no longer name the device.

**L7, sticky-off on file removal: not built.** The finding is one line ("removing the
file reopens writes (optional fix)") with no rule for when "sticky" ends, and removing the
file is the documented way to switch the token off (README, and the spec's own rollback
step 9). Any sticky-off makes that rollback need a restart or a second file. A removal
was told as `board-token-off` (and at the next start as `board-token-off-down` when it
happened while down), but those reach only the lead (Ultron's 12-17 M1). Replaced by
§121: removal stays the rollback, and each removal also goes to the owner's phone.

**Changed:** `server/lib/board-token.mjs` (`BOARD_TOKEN_ENV`, `startedByLaunchd`,
`BOARD_TOKEN_ENV_IGNORED_LINE`, `boardTokenPathFor`), `server/server.mjs` (the path from
`boardTokenPathFor`, the line when ignored), `server/routes.mjs` (`BOARD_WRITE_BY_HEADER`,
`BOARD_WRITE_BY`, `stampWriteBy`, `guardBoardWrite` takes `res`),
`server/test/board-token.test.mjs` (8 new tests, the source pins updated), README "The
board's write token" (the variable, the header, the paired-browser line, the tests line), this
§, §72's line and §119's last block header (merged as main ecc4964).

**Verified (in the OS sandbox):** `node --test test/board-token.test.mjs` 79/79; that file
with routes, acks, bundle-board, host-guard, board-events and todos under `TZ=Asia/Tokyo`
223/223. The full server suite: 2847 tests, 2775 pass, 72 fail, and the same 72 fail on a
clean `git archive` of ecc4964 run the same way (the sandbox: `mkdtemp` under `/tmp`,
spawn EPERM, the feed's folder checks; the base copy fails 3 more for lacking
`.gitignore` and `NEXT.md`), so none is new. `cd web && npm test` 472/472. Mutation check
in a scratch copy, 21 single changes plus a no-op BASELINE (passed), all caught: launchd
by ppid, by XPC (dropped, `0` counted, empty counted), never ignoring, the flag, an empty
variable taken, the defaults (env, ppid), server.mjs's line dropped and the variable read
back in; the stamp dropped, any word stamped, no response guard, a status message read as
headers, the array form, headers replaced, no return value, stamped before the check, a
fixed `token`, and `open` stamped with no check.
**Not verified:** the full suite outside the sandbox (Jarvis); the live log line (needs
a launchd start with the variable set, which nobody should do).
**To go live:** a Control Room restart at a gap (Jeff or Vision; launchctl is not mine).
No web build. Dormant either way until the token file exists.
**Not mine, still owed for the switch-on:** board-write per the spec (Vision, jarvis
repo), the sandbox read-denies and fence entry (Vision), the channel's `EVENT_NAMES`
for the `board-*` events (L6), and Jeff's two questions (bearer now, proof later; switch
on before the sandbox).

## 121. A removed write token also reaches the owner's phone; the variable set aside only for this server's own job (board a56680f6, Ultron's 12-17 M1 on §120, which replaces his 12-15 L7; with his 12-17 lows L2 and L4, board b718c6a8; built 2026-12-17 on `pepper/token-off-push`, off main b974fe2; merged as main 7fcf21e; a restart takes it live, no web build; Ultron's 12-17 lows on it are §122)

**Why.** Ultron's GO on §120 came with one medium: §120 left L7 (sticky-off) unbuilt
because removing the file is the rollback, and said a removal "is told at once as
`board-token-off`". That event, and `board-token-off-down` for a removal while the
server was down, reach only the lead, and the lead and his agents are who the token
guards against. His fix, a condition for the switch-on: each removal also goes to the
owner's phone, one push a spell, fixed title and words. Jeff's pick among Ultron's three
options is not known to me; the brief asked for his (a), which this is.

**The push (`server/lib/board-token-push.mjs`, `createBoardOffPush`).** server.mjs makes
it before the token's first read and hands it every word `boardAuth`'s `onChange` hears,
before the events (which may not exist yet: the start's read comes first). Only
`token-off` and `token-off-down` start a spell; board-token.mjs already says each once a
spell, so one word is one push owed. Three halves, each sent once and tracked alone:
ntfy through `publish` (title `Board write token removed`, new in `NTFY`, priority
`high`), the paired devices through the chat's push service (`boardTokenOff`, kind
`token-off` in `payloadFor`: `JarvisOS` / `BOARD_OFF_WORDS`, urgent, no Topic, an
alert's TTL, a tap to `#overview`), and #pepper through `sendFeedAlert` (same words,
`logKey` `board-token-off`). The devices' half waits for `ready()`, called right after
the chat's block (null with the chat or its push off: nothing to try). A failed half is
tried again 15 minutes on (a pass each minute, unref'd), five tries in all; then one log
line for the spell: `board: the write token's removal was pushed: ntfy sent, 2 of 2
devices, #pepper sent`. Removing the file stays the rollback: nothing is sticky, nothing
is written to disk. Choices to defend:
- **ntfy and the devices both, plus #pepper.** The brief said ntfy and "the existing path
  the limit warnings take": those go to ntfy (fixed title), #pepper and the paired
  devices' Web Push (`entrySender`). Whether an ntfy topic is set on this machine is not
  known to me (the notifier's `configured` is not served), and the limit warnings'
  history (§113: no Web Push of theirs reached a phone for four weeks) says not to lean on
  one channel. ntfy alone would be one `publish` call; dropping the device half is one line.
- **Each half tracked on its own** (Ultron's 11-17 lesson on the limit warnings): "landed
  on either" would let #pepper, which rings nothing, mark it told. #pepper counts for
  nothing toward the phone, and a retry never repeats a half that went (so one ntfy push a
  spell holds even while the devices' half retries).
- **High priority and urgent, no quiet hours.** Only the owner removes the file, so a push
  is his own rollback or an alarm; at night it is the alarm that matters.
- **No kill switch.** `events-off` and `local-alerts-off` sit in the same folder as the
  token: whoever could remove the file could make one, and a switch that silences the
  alarm about the folder from inside the folder is no switch.
- **At most six spells in any 24 hours (memory only).** Ultron's rule for every
  once-a-key alert ("a rate cap underneath"): a file that flaps, or a start that keeps
  finding a marker it can't remove (each restart tells `token-off-down` again), can't
  flood the phone. The seventh is one log line, not pushed. A restart forgets the count.
- **What is owed lives in memory.** A restart inside a failed half's retries loses it;
  the run that saw the removal also removed the marker, so the next start has nothing to
  tell. The lead's event and the log line are there either way. Persisting it would put a
  file in the state folder that a removal should never need.
- **A word heard while one is owed joins it** (`joined`): no second push for one spell.

**L1 (his 12-17 L2 on §120): the variable set aside only for this server's own job.**
`boardTokenPathFor` takes `ownLabel`, the label of config's heal `self` target (the one
loop 3 checks, `heal.targets`, the target listing `restart-control-room`), and
server.mjs now decides the path right after reading the heal settings, before anything
listens. Variable unset: the own path, as before. A start that doesn't look like
launchd's: the variable's path, as before. Looks like launchd's and `XPC_SERVICE_NAME`
is that label: set aside, as before. Looks like launchd's otherwise (another label, `0`
or none with launchd as the parent, or no self target in config): **stop**, `board:
JARVIS_OS_BOARD_TOKEN is set and this start looks like launchd's, but not like this
server's own job (…)`, exit 78 (EX_CONFIG), never the variable's value or the label in
the line. The live plist's label is the config target's (checked 12-17 by reading
`heal.targets` labels only), so the live server is unchanged; only a scratch start that
was wrongly read as launchd's now stops instead of reading the live token and marker.
- **Stop with no self target.** With the variable set under launchd and no self target,
  launchd's KeepAlive restarts the server each 10 s with that line. Loud, and the
  variable can come only from `launchctl setenv` (fenced) or the plist; the README says
  what to do. The other way (fall back to the old rule without a label) is the hole L1 is.

**L2 (§120's "read-only" wording).** Rewritten in §120: such a start would also write or
remove the live marker. **L4 (a paired device named in the public README).** The line
now says "a paired device's browser"; §72's, §114's and §120's lines name no device either.
(His L3 is Vision's board-write; his L5, `NODE_OPTIONS` in the plists, is Vision's.)

**Changed:** `server/lib/board-token-push.mjs` (new), `server/lib/chat-push.mjs` (kind
`token-off`, `boardTokenOff`), `server/lib/ntfy-note.mjs` (`NTFY.boardTokenOff`),
`server/lib/board-token.mjs` (`ownLabel`, `stop`, `BOARD_TOKEN_ENV_STOP_LINE`,
`BOARD_TOKEN_ENV_STOP_EXIT`), `server/server.mjs` (the path decided after the heal
settings, the stop, `boardOffPush` and its wiring), `server/test/board-token-push.test.mjs`
(new, 16 tests), `server/test/chat-push.test.mjs` (2 tests), `server/test/board-token.test.mjs`
(the variable's tests and the source pin rewritten), README ("The board's write token":
the label rule and the stop, the removal's push, the paired-browser line, the tests line;
"Push notifications": the ntfy title), this §, §120 (header, the "read-only" bullet, L5,
L7), and the device lines of §72 and §114.

**Verified (in the OS sandbox):** the full server suite 2865 tests, 72 fail, and the same
72 fail on a clean `git archive` of b974fe2 run the same way (2847 tests; sandbox causes:
`mkdtemp` under `/tmp`, spawn EPERM, the feed's folder checks), compared by name in local
time and `TZ=Asia/Tokyo`: no new failure, none gone. `cd web && npm test` 472/472, as on
b974fe2. The stop end to end: a scratch copy of `server/` with an invented self label,
`node server.mjs` under `env -i` with a temp `HOME`, `PORT=8391`, the variable set and
`XPC_SERVICE_NAME` another label (an app's, and the label plus a suffix): the stop line,
exit 78 within a second, nothing written under the temp `HOME`. Mutation check in a
scratch copy, 71 single changes plus four no-op baselines (all passed), all caught: the
two words and their set, the words, priority, cap, retry and tries constants, each half's
done rule (ntfy's sent and no-topic, #pepper's maybe, the devices' none and reached and
their defaults), the wait for `ready`, the due time, a done half tried again, a throw as
sent, the try count and its edge, the retry time, the line logged early, the spell never
ended, the ignore, the join, the cap (dropped, unlogged, its edge, not counted, never
trimmed, the day's edge, a stepped-back clock), the note's own pass, `ready`'s type check
and pass, the queue, `owed`; the ntfy title; the Web Push body, tap, urgency, TTL, push
off, reached count and log line; the label rule (ignored, empty, any type, the three
fallbacks, the default, the exit status); server.mjs's stop, its line, the self target,
the note, `ready` (dropped, null), the devices' hook, the minute's pass (dropped, ref'd),
ntfy's title and priority, #pepper's words.
**Not verified:** a push on a real phone (ntfy or Web Push: no token file is ever
removed here); the full suite outside the sandbox (Jarvis); a real launchd start with
the variable set (nobody should).
**To go live:** a Control Room restart at a gap (Jeff or Vision). No web build: the page
and `sw.js` take the new push as they take a limit warning. Dormant until the token
file exists: with no file there is never a removal to push.
**Still owed for the switch-on, not mine:** as in §120 (board-write, the read-denies and
fence entry, the channel's `EVENT_NAMES`, Jeff's two questions), plus Vision's
`NODE_OPTIONS` pin (Ultron's 12-17 L5; in machine-setup main dc75c34 since, and in this
repo's template since §122) and board-write's reading of `X-Board-Write-By` (his L3).

## 122. Ultron's 12-17 lows on §121: the removal's push survives a restart, the halves go at once, a failed Keychain read is retried, and a changed token is pushed too; the launchd template pins NODE_OPTIONS (boards 53607d86 and 8eade32a, Pepper's half; built 2026-12-17 on `pepper/token-lows`, off main 7fcf21e; merged as main 200d155; a restart takes it live, no web build; Ultron's 12-17 lows on it, B1-B5, are §124)

**L3 (the marker was removed before the push went).** A removal's marker now stays while
its push is owed (`holdOff` in `createBoardAuth`, asked after `token-off` is told in the
same look) and holds what each half has done: `{"v":1, <the gone file's facts>, "push":
{"ntfy": {"done", "tries"}, "devices": …, "feed": …}}`, written (`keepOff`) before each try
and after it. When the spell is over, `settled` asks for a look and that look removes the
marker. A start that finds such a marker with the file still gone hands the record to the
push (`onOffOwed` -> `resume`) and tells nothing (the last run told the removal; the log
says `board: a removal's push of the write token was still owed when the last run
stopped: …`); a record the push won't take (not the three halves, a count past five) is
told as `token-off-down` and pushed whole, as before. A token back on rewrites the marker
for the new file, with no push in it, and the old spell's end then removes nothing.
**L2 (the day cap reset at each start).** Both halves of his option: the comment and the
README now say the cap is per run, and across starts the marker's counts bound it: a
crash loop sends each owed half at most five times in all (tested: four restarts after the
first try, then the marker goes). Not covered, and said so: a state folder that can't be
written (no record, no removal: each start pushes again, and logs the marker line).
**L4.** A pass tries every due half at once (`Promise.all`), and ntfy's `publish` has an
`AbortSignal.timeout` of 20 s (`NTFY_TIMEOUT_MS`), for every ntfy caller, which ends as
`request failed`. **L5.** `lookupTopic` (notify.mjs) answers null only for `security`'s exit
44 (no item) and throws `ETOPIC` (fixed words) for anything else; the push's ntfy half
uses it, so a failed read is a failed try, retried. `getTopic` is unchanged for every other
caller (it reads both as null), since they retry or page anyway. **L6 (built).** A second
kind, `changed`, for `token-changed` and `token-written-down`: ntfy title `Board write token
changed`, devices and `#pepper` `Board write token changed: its file was replaced or
written, and whoever wrote it can write the board. Details are in JarvisOS.` Own spell, own
day cap, kept in memory only (the marker is rewritten for the new file at once, so a
restart before it settles loses it; the lead's event and log line stand).

**Choices to defend.** Persisting in the marker, not a second file: the marker is what a
start already reads, and a removal's record dies with it when a token comes back (a second
file would need its own identity check). A try counts before it is made, so a crash in the
middle of a try counts it. Resumed spells don't count toward the day's cap (same spell).
The halves of a resumed spell that were done before say `settled before a restart` in the
line (the marker keeps done and tries, not the outcome's words). The change kind pushes
every rotation, including the owner's own (he is the only one who should write the file,
the same reasoning as a removal); if that is noise, the change kind can go on its own.

**8eade32a (Pepper's half).** `deploy/control-room.plist.example` gets
`<key>NODE_OPTIONS</key><string></string>` with machine-setup dc75c34's comment; the
template test in `server/test/child-process.test.mjs` now asserts the four keys, the empty
value and that the job runs node; README "Run it as a background service" says why and how
to add it to an installed plist. Noticed, Vision's: the installed copy in machine-setup has
no `xcrun_nocache` (the server sets it on every child anyway, so nothing breaks).

**Changed:** `server/lib/board-token-push.mjs` (kinds, halves at once, `save`, `settled`,
`resume`, `carriedHalves`), `server/lib/board-token.mjs` (the marker's `push`, `holdOff`,
`keepOff`, `onOffOwed`, the write's size check), `server/notify.mjs` (`lookupTopic`,
`TOPIC_NOT_FOUND_EXIT`, `NTFY_TIMEOUT_MS`), `server/lib/chat-push.mjs` (`token-changed`,
`boardTokenChanged`), `server/lib/ntfy-note.mjs` (`NTFY.boardTokenChanged`),
`server/server.mjs` (the wiring), `deploy/control-room.plist.example`, tests in
`board-token-push.test.mjs`, `board-token.test.mjs`, `chat-push.test.mjs`,
`child-process.test.mjs`, README ("The board's write token", the ntfy titles, the launchd
template), this §, §121's header.

**Verified (in the OS sandbox, umask 077):** the full server suite 2887 tests, 72 fail;
a clean `git archive` of 7fcf21e run the same way: 2865 tests, 72 fail (3 skipped there);
the failing names are the same in local time and `TZ=Asia/Tokyo` (sandbox causes, as in
§121): no new failure, none gone. `cd web && npm test` 472/472 on both. Mutation check in
a scratch copy: 58 single changes plus no-op baselines, all caught (the halves at once,
the timeout and its value, the lookup's 44 rule and its throw, `getTopic` unchanged, the
server's `lookupTopic`, the change kind's words, title, join, day, kind passed to each
half and its Web Push words, urgency and kind; the save before and after a try, a
change never saved, `settled` and its kind, the synchronous note, resume's cap, done
halves, given-up halves, carried tries, an owed spell, every `carriedHalves` rule, the
resume line, the "settled before a restart" words; `holdOff` dropped, truthy, throwing;
`onOffOwed` ignored or always telling; the marker's push not read, kept when on, written
with no marker, unlogged, its facts dropped, its push dropped, no size check, an array or
another version read; the server's hold, resume and save; the template's pin, its value
and `xcrun_nocache`). One survivor on the first pass (a keepOff with no marker threw
inside its try and looked like nothing done); the test now also asserts no failure line.
**Not verified:** a push on a real phone; a real restart or crash loop of the service
(the restart and the crash loop are tested with real files over a temp marker and two
module instances); the full suite outside the sandbox (Jarvis); `security`'s exit status
44 for a missing item read live (Apple's documented `errSecItemNotFound` exit; not run
here, the Keychain is outside the sandbox).
**To go live:** a Control Room restart at a gap. No web build. Dormant until the token
file exists. An installed plist needs the `NODE_OPTIONS` key only through machine-setup
(dc75c34, Vision's); this repo's template is documentation.

## 123. A card is closed only by its own call's answer: Bash cards matched by command, and the asking thread must show its call (board 71bdc8ad, from card uhwpj on 2026-12-17, board e7427be1; built 2026-12-17 on `pepper/card-match`, off main 200d155; merged as main f358166; a restart takes it live, no web build)

**What happened (12-17 18:30Z, read-only diagnosis the same day):** Jarvis's
`commit-check-card` call for fantasy-football was relayed as card uhwpj at 18:30:12.528,
pushed to the iPhone and iPad, and shown on the mini's open Chat page; at 18:30:19.588 the
card watch closed it (`its thread's transcript shows the call answered`). The prompt
still waited, and Jeff allowed it in the Claude app at 18:59:34; with the card closed,
no reminder went and the idle wake-up's hold let go at 18:46:55 while the lead was
blocked. Cause: the lead's call line (timestamped 18:30:12.352) reached his transcript only
at about 18:30:40. The timeless `data-flow-records` lines put it after the record of a
response that began at 18:30:40.508. Meanwhile his review subagent's Bash of another
command was written at 18:30:13.41 and answered at 18:30:14.13, inside the card's
window. To the watch that was an answered call of the card's tool with none open, so it
closed the card. The late write is Claude Code's. Calls asked by a settings ask rule
(`permissionDecision.reasonCode "rule:flagSettings"`, the commit-check-card rule) were
written 3-5 s late (soyhb 12-16), 13+ s (zcbpr 12-17) and 25+ s (uhwpj); calls asked any
other way were written at once. Over the 50 lead cards relayed since 12-14, uhwpj is the
only one where a late line met another thread's same-tool answer in the window (soyhb's
line landed 2 s before its judging). Not the 11-26 failure (a card left unanswered past
the page's 10 minutes); a new false close in §56's fast path.

**Built:**
- `server/lib/call-match.mjs` (new): `commandKey` (a 32-hex sha256 of the command under
  `foldWhitespace`, the relay's fold, the exact-command match's own), `callKey(name,
  input)` (Bash calls only) and `callIsCards(match, key)`.
- The parser keeps `key` on a Bash call in `openTools`, so the watch's seeds and the pass
  have it. The watch keeps it on each call it follows.
- `closablePermissions` gives a Bash card's `match`. That is the exact report's text when
  the card has one, else the preview's `command`. It is null for a card cut here, a
  preview that is no object or has no command, or a command elided, masked or cut, and
  also once the preview is dropped at 24 h.
- The watch counts an answered call only when `callIsCards` says it can be the card's.
  Any open call of the tool still holds the card, as before. When only other commands
  were answered, it logs once a card: `card-watch: a Bash call answered near card <id> is
  not its own call (another command); it stays open for the sessions pass`.
- The asking thread (the brief's second half): `createCardWatch({ asking })`, wired in
  server.mjs to the new `needsYou.asksBetween(tool, from, to)` over `askWindow(card)`,
  which runs from 2 s before the relay to 5 s after. When asks name threads of the lead's
  sessions, each must show a call that can be the card's: open, or written in the window.
  The watch knows each file's thread: `agentKey` of the id in `agent-<id>.jsonl`, null
  for his own file. Otherwise it holds, saying `card-watch: card <id> stays open: the thread that
  asked shows no <tool> call of its own yet` (or `the session that asked is not read here`
  for a lead session that is not current). Asks from other sessions are ignored.
- `cardThreads` takes the card's `match` too, so the minute pass never takes an open call of
  another command for the card's thread (without it, a subagent's long Bash open at a pass
  while the lead's line was still unwritten would have become the card's thread, and the
  card would have closed when it finished). Calls with no key, and cards whose command is
  not known, count as before.

**Choices to defend (mine):**
- Matching by input for Bash only. The command is the one field whose preview-vs-input
  equality is proven: the exact-command match rests on it, and the 11-13 scratch test
  checked it against the relay. Other tools' previews were never checked against
  transcript input, and a rule that silently matched nothing would end their fast close
  (and, in the pass, send a subagent's card back to the pre-48308589 close at the lead's
  turn). So a Write or Agent card keeps the name-and-time rule, plus the asking-thread
  check once the hooks feed it.
- A Bash card whose command is not known never closes in seconds. The minute pass and the
  lead's turn still close it. The safe side, as in §56.
- Open calls still hold whatever their command. Only the answering side narrowed, so no
  card closes sooner than before.
- The asking-thread check is inert today: the live hooks are still the 2026-11-12 entries,
  and no `PermissionRequest` reaches needs-you until `deploy/add-needs-you-matching.py
  --apply` (§28) runs. I did not add `agent_id` to the exact-command hook instead: that is a
  settings.json change (Jeff's), and the Bash half is already closed by the command match.
- Only a hash of the folded command is kept, never the command (the server never logged or
  kept commands outside the exact store).
- The existing card-watch tests' Bash calls and cards now share one command (`CMD`), so
  they mean what they meant. Previously they used `{}` previews and inputs; a Bash
  preview with no command is now "not known".

**Changed:** `server/lib/call-match.mjs` (new), `server/lib/card-watch.mjs`,
`server/lib/parse-transcript.mjs`, `server/lib/chat-store.mjs`, `server/lib/approval-wait.mjs`,
`server/lib/answered-elsewhere.mjs`, `server/lib/needs-you.mjs`, `server/server.mjs`; tests
`server/test/card-match.test.mjs` (new, 14), `server/test/fixtures/card-match-1217.mjs`
(the 12-17 order as offsets from the relay, times only), `card-watch.test.mjs` (fixtures,
the wiring's source test), `answered-elsewhere-thread.test.mjs` (`match` in the copies);
README "A card answered somewhere else"; this §.

**Verified (in the OS sandbox):**
- The server suite (after Ultron's fixes below): 2903 tests, 72 fail. A clean `git
  archive` of 200d155 run the same way: 2887 tests, 72 fail. The failing names are the same, in local time and in
  `TZ=Asia/Tokyo` (sandbox causes, as in §121-§122).
- `cd web && npm test`: 472/472 on both.
- The 12-17 test fails on the old judging rule with `still open at +7000 ms`, the
  incident's moment.
- Mutation check in a scratch copy: 26 single changes and a no-op baseline. All caught
  after two more tests: an asker's call of another command, and an asker's call answered
  before the window, both of which had survived the first pass.

**Not verified:**
- A real late-written call under the live server. The fixture replays the order with
  invented lines.
- That a relayed preview's `command` always equals the transcript's `input.command` under
  the fold for rule-asked calls. It held for every live exact match since 11-13, which
  rests on the hook's `tool_input.command`, not the transcript.
- The asking-thread check against real hook posts (none until §28's script runs).

**To go live:** a Control Room restart at a gap, with no card open if possible (open
cards are judged by the new rule at once). No web build.

**Ultron's 12-17 read (GO with conditions: 0 critical, 0 high, 2 medium, 2 low), folded in
the same day on the same branch:**
- **M1, key drift:** if a preview's command never equalled the transcript's, the keyed
  pass search found no thread and stored "no thread". A subagent's card then closed at
  the lead's turn, and the lead's own card dropped out of `cardWaits` and its reminders.
  Fix: when the keyed search finds nothing and the card is at least `LATE_WRITE_GRACE_MS`
  (90 s) old, the pass searches by tool and time as before. When that finds a thread it
  is used, with one line: `chat: card <id>: no call in the lead's threads has its command
  90 s on, so its thread is taken by tool and time (the preview's command may differ from
  the transcript's)`. It is said once because a found thread is kept, so the card is never
  searched again. I first kept a "said" set, but a mutant showed it was dead, so it went.
- **L1:** under the grace, a Bash card whose keyed search finds nothing is not judged at
  that pass (no "no thread" stored). A lead's turn meanwhile defers it on the existing
  path. Cost: a Bash card answered elsewhere whose watch close didn't fire can close up to
  90 s plus a pass later than before.
- **L2:** a card whose command is not known has its own watch line: `card-watch: card
  <id>'s command is not known in full (its preview is elided, masked or cut), so no call
  can be shown to be its own; it stays open for the sessions pass`. "Another command" is
  kept for a real mismatch.
- **M2 (a same-command call in the late-line gap), left alone on purpose:** it waits on
  the §28 hooks (Jeff's call).
- **Residual risk of the M1 fallback:** a call line later than 90 s, with a subagent's
  Bash of another command open in the card's window at that pass, gets the old
  (pre-fix) tie again.
- **Tests:**
  - New: a subagent's drifted card (not judged at +30 s or at grace minus 1 ms, deferred at
    the lead's Stop, found by name at the grace, kept at his turns, in the waits, line
    said once, closed when its call is answered); the lead's own drifted card stays in
    the waits; no call at all past the grace gives no thread and no line; the L2 line.
  - Updated: four clock steps in `answered-elsewhere-thread.test.mjs` move past the grace,
    since those tests need a Bash card judged "no thread". Two `threadsOf` assertions in
    `card-match.test.mjs` now read "not judged yet".
  - Mutation: 10 more single changes plus a baseline, all caught; the earlier 26 rerun,
    all caught.

**Still open:** a non-Bash card asked by a rule and written late keeps the 12-17 hole until
the needs-you matching hooks are on (every rule-asked card in the 12-14 to 12-17 lead
transcripts was a Bash call). Why Claude Code writes rule-asked call lines late is not
known; I did not look past the transcripts.

## 124. Ultron's 12-17 lows B1-B5 on §122: a spent marker is told anew, exit 44 needs a keychain file, the topic lookup has a limit (board 95bd0117; built 2026-12-17 on `pepper/token-lows-b`, off main f358166; merged as main d41f5a0; a restart takes it live, no web build; Ultron's 12-17 lows on it are §125, which changes the spent line and the carried half's words below)

**B1 (a spent marker silenced the removal).** A start that found a marker whose every half
was done or out of tries took it back (`resume` true), told nothing, and logged at once
that the removal "was pushed", though the last tries may never have landed. Now `resume`
turns such a record down, so the start tells `token-off-down` and the removal is pushed
whole. My addition, to keep §122's crash-loop bound: that renewed spell is marked
`"again": true` in the marker, and a start that finds a spent `again` record tells the
removal but does not push it (`board: a removal of the write token was not pushed again:
its tries were used up before a restart, twice`; `note` answers `spent`), and the marker
goes. Without it, a crash loop whose restarts land mid-try would push a fresh spell every
sixth start, for ever. So the bound is now five tries per half, or ten when restarts land
between the last tries and the marker's removal. Also: a half carried with its tries used
(others still owed) now says `not sent` / `devices failed`, not `settled before a
restart`. The renewal is taken by the next removal word only (a change doesn't take it),
and it counts against the day's six like any new spell.
**B2.** `security` exits 44 for a missing or unreadable keychain too. `keychainReadable`
(lib/vapid-store.mjs) opens the named keychain file read-only and non-blocking and
answers whether it is a regular file; it never reads it. Exit 44 is "none" only when that
holds, else `lookupTopic` throws ETOPIC and `keyExists` / `readStoredKey` throw (`exit 44:
the keychain file is missing or can't be read`), so `bin/vapid-keygen` makes no key over
a Keychain it can't see. The check runs only after an exit 44, so a found topic or key
never waits on it. `getTopic` still reads every failure as none.
**B3.** `readTopic` runs `security` with `timeout: 20000, killSignal: 'SIGKILL'`
(`TOPIC_TIMEOUT_MS`); a lookup past it throws ETOPIC.
**B4, B5.** One sentence each in the README ("Across a restart"; the timeout sentence)
and in the code comments (board-token-push.mjs header; notify.mjs at NTFY_TIMEOUT_MS).

**Tests:** server suite 2909 tests (f358166: 2903), the same 72 sandbox failures by name,
in local TZ and Tokyo; web 472/472, both trees. New: B1 unit (spent records not taken,
renewal once then `spent`, `again` kept across a resume, a change doesn't take it, day
cap), B1 over a real temp marker (told anew and pushed whole, then told without a push,
then nothing), B2 (real temp file and missing file, folder, FIFO, mode 000, the check only
after 44, the ntfy half retried), B3 (options, source pins, `/bin/sleep 30` ended at
200 ms). Updated: tests that fed exit 44 now fake the file check or use a real temp
keychain stand-in (vapid-store, chat-push, lookupTopic). Mutation: 29 single changes plus
5 baselines, all caught (kit: my scratchpad `pepper-1217-tokenlows-b/`).

**Not verified:** that the live server (launchd, not sandboxed) can open
`~/Library/Keychains/login.keychain-db`: my sandbox can't read that folder. It matters only
on an exit 44; were it unreadable, a missing topic would read as a failed lookup (the
token push retries ntfy five times and logs `ntfy not sent`), and a missing VAPID key as
"the Keychain could not be read". After the restart, a found topic and key are untouched.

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

## 127. Switching the board write token on: Ultron's two switch-on lows on §126, and the runbook (boards c6639ebd and ed679e56; built 2026-12-17 on `pepper/token-switchon-prep`, off main b2af8da; staged, not committed; a restart takes it live, no web build)

Ultron's token-lows-d review named two lows as conditions for switching the token on.

**L1 (a marker holding a push outlived a run that found the file broken).** `mark()` in
`server/lib/board-token.mjs` rewrote the marker only for a usable file. A start that found
the marker holding a removal's push and a file there that can't be used (mode 0644, say)
left the push on the marker. If the file was then removed while the server was down, the
next start took that old push back for the new removal: it resumed the old halves (only
what was left of them went) or found the old push over and sent nothing. Now any look
(a start's or a later one) that finds a file there and a marker holding a push takes the
push off: the marker is rewritten with the same file facts and no push. For a usable file
nothing changes: it is another file, so the marker gets that file's facts with no push, as
before. For an unusable file the old facts are kept. A write that fails is said as any
marker that can't be kept, and tried again at the next look; with the file gone, nothing
is written for the push (this run's own removal owns the marker then: `keepOff`,
`dropOff`). The README's marker table has the new row. The first build did this at a
run's first look only (a `pushOver` flag); Ultron's L1-a on it (below) widened it to
every look, which also covers a file put back unusable while the same run's push is still
owed. That push goes on (its tries are in memory), and its saves wait for the file to go
again, as before.

**L2 (#pepper's "maybe" left its log key set).** The board push's #pepper half called
`sendFeedAlert` directly, so a `maybe` (the poster failed after its request was out) left
`board-token-off` (or `-changed`) in the "not sent" set, and the next sure failure of that
post logged nothing. The fix is a new `sendFeedAlertOnce` in `server/notify.mjs`:
`sendFeedAlert`, then `mayHaveGone` on a post that did not surely go. That lets the key go
and logs the "may have posted" line, as the alerts that go through `sendAlert` already do.
It answers `sendFeedAlert`'s own result, so the push still ends that half `maybe`.
server.mjs's feed half uses it, and the source pin in board-token-push.test checks that
call and its import. The ack and verdict `#pepper` posts are unchanged: they pass no key.

**Ultron's 12-17 read of this branch: GO with conditions (0 critical, 0 high, 3 medium,
4 low), folded in the same day.** M1 and M2 replace step 2's command (python isolated, the
file made new with `O_EXCL | O_NOFOLLOW`; rotation is remove then make). M3 is an
accepted residual (below). L1-a is the every-look change above. L2-a tightens the
token-reading probe and names the no-token probe's event. Step 0 gains three pieces, and
the Run B note is put in terms of its code constant.

**Tests (rerun after Ultron's conditions were folded in):** in each TZ (local and
Tokyo) the server suite ran 2928 tests (b2af8da: 2923) with the same 72 sandbox failures,
by name. I compared it with a full `git archive b2af8da` run the same way, in the same
sitting. Web: 472/472 on both trees. The three touched test files also pass under umask
077 and 022. Mutation: 14 single changes plus 4 baselines, all 14 caught (8 for L1 and
L1-a, 6 for L2). Control: the two L1-a tests fail against the first build's
board-token.mjs (the `pushOver` one) and pass against this one.
New tests:
- board-token.test, L1: a broken file at a start takes the push off and keeps the facts;
  a later removal while down is told `token-off-down` and `onOffOwed` is never asked; a
  marker with no push gets no write; a failed write is said once, retried and then
  stops; and nothing is written for the old push once the file is gone.
- board-token.test, L1-a: a run whose own removal saved its push, then sees the file put
  back unusable, takes the push off at that look (facts kept); `keepOff` then writes
  nothing; a stop and the file removed while down are told `token-off-down`.
- board-token-push.test, L1 end to end through `serverRun`, for an owed push and for an
  over one: removal, then a broken file put back while down, then removed while down. The
  third start tells `token-off-down` and pushes whole (ntfy 1, #pepper 1). And L1-a end
  to end: the broken file put back while the same run's push is owed, the push's next
  try saving nothing, then a stop and the removal while down, pushed whole.
- notifier-retry.test, L2: a maybe lets its key go and the next sure failure is said
  again; a sure failure keeps its key; a sent post clears it; no key and other keys are
  left alone.

Kit: my scratchpad `pepper-1217-switchon/` (suites.sh, mutate.py, mutants.py).
**Not verified:** a real restart, a real #pepper `maybe`, a broken file on the mini, and
step 2's new command (the agent fence refused my run of it on a scratch path; it was not
respelled).

### The switch-on runbook (for Jarvis and Jeff; nothing here has been run)

**Rewritten 2026-12-22 for §148 (board ed679e56):** the token is taken on the board's
socket only, the TCP port takes none, and the check that sent the token by hand is gone.

The token file is `~/.local/state/jarvis-os/board-token`. Once it exists, a board write
is taken on the board's socket (`~/.local/state/jarvis-os/ingest.sock`) with the token
in the `X-Board-Token` header, or on the TCP port from the page on a paired device, and
an ack only from the page on a paired device. Any other write is refused, and so is any
request on the port that carries a token. Removing the file switches it off again with
no restart. In order:

**0. Before anything (other agents' work; none of it is the Control Room's):**
- §148 itself is merged and live (a restart): until then the socket serves no board.
- Vision's board-write change (boards 1313b257 and ed679e56, `~/Projects/jarvis`):
  `bin/board-write` reads and writes the board on the socket, and sends the file's line
  as `X-Board-Token` on the PUT only, over the socket only (§148's contract). With no
  file it sends none (and may fall back to the port only then), any other open error
  stops with nothing written, and the token never goes into argv, the environment or a
  log line. A 403 or 503 means nothing was written. It warns when the answer's
  `X-Board-Write-By` is not `token` after a token was sent. On jarvis main as of
  2026-12-17 (4da5881) board-write has no token code, so this must merge first. While
  there is no file the server ignores the header, so it is safe to ship early.
- The sandbox's `denyRead` gets `~/.local/state/jarvis-os/board-token`, in
  `jarvis/sandbox-settings.json` and the claude-config trial copy together. Vision is
  adding it. Checked 2026-12-17: the list names only `admin.sock` in that folder, and
  this run's own sandbox can read the folder. With the deny in place, Jarvis's own
  sandboxed Bash can't read the file either, so his board-write call runs outside the
  sandbox (`dangerouslyDisableSandbox: true`).
- The agent fence's `SECRET_FILES` (`~/.claude/hooks/agent-fence.py`) gets the same path,
  for a subagent's Read and Grep, which the sandbox does not cover. Checked 2026-12-17:
  not there yet.
- The lead's own file tools get a read rule for the same path (Read, Grep and the like
  are not bound by the sandbox either). Vision has these staged.
- The same deny for the routines and the `claude -p` jobs, which run with their own
  settings: Vision's branch adds the path to `routine.py`'s `SECRET_PATHS`.
- **Accepted residual (Ultron's M3), pending board 0bcbd8b7:** the Read tool's path checks
  look at the path, and a link swapped in between the check and the read (a race) could
  still reach the file. The OS-level guard redesign (0bcbd8b7) is what closes it; until
  then this is known and accepted.

**1. Merge and restart (Jeff's C&P, then a restart by Vision or Jeff).** Merge this
branch, then restart the Control Room:
`launchctl kickstart -k gui/$(id -u)/net.milleradvisorypartners.control-room`. Before the
restart, check for live runs (the restart rule). Checks in `~/Library/Logs/control-room.log`:
- the start's first `board:` line is `board: no write token file
  (~/.local/state/jarvis-os/board-token), so board writes are open, as before`;
- there is no `board: JARVIS_OS_BOARD_TOKEN is set …` line (the plist sets no such
  variable).

The restart also takes §120 to §126 live, if no restart since their merges has.

**2. Make the file (Jeff, in his own terminal on the mini; never inside an agent's
sandbox, and never printed).** One command (Ultron's, M1 and M2). Python runs isolated
(`-I`): without it, the Command Line Tools' python3 (3.9.6) looks in the current folder
first, so a `secrets.py` planted in `~/Projects` would run as Jeff. The file is created
new under its own name, mode 0600, owned by jeff, with one name and no temp copy anywhere
(`O_EXCL`: it fails if anything is already at the path; `O_NOFOLLOW`: never through a
link). A shell `>` would follow a planted link and reuse an existing file's inode. The
line is written and synced before the file is closed:

```bash
/usr/bin/python3 -I -c 'import os,secrets; p=os.path.expanduser("~/.local/state/jarvis-os/board-token"); fd=os.open(p, os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW, 0o600); os.write(fd, (secrets.token_urlsafe(32)+"\n").encode()); os.fsync(fd); os.close(fd)'
```

A `FileExistsError` means something is already at the path: find out what before going
on (never remove it blindly). Not run by me: the agent fence refused my try of it on a
scratch path.

Then check its mode, owner and link count. This prints no contents; expect
`-rw------- jeff 1`:

```bash
stat -f '%Sp %Su %l' ~/.local/state/jarvis-os/board-token
```

The folder should read `drwx------ jeff` (`stat -f '%Sp %Su' ~/.local/state/jarvis-os`).
Never read the file by hand, copy it or keep a backup beside it: board-write is its only
reader. If the
server looks in the instant between python creating the file and writing the line, it logs
one `can't be used: it is empty` line and one `board-token-broken` event, then on at its
next look. That is harmless while Run B's mode is `soak`. The mode is the code constant
`BUNDLE_MODE` (`server/lib/bundle-text.mjs`), shipped as `soak`; no config or file sets
it. Only a commit that changes it to `on` (and a restart) makes the token's words trip the
bundles' breaker: `token-broken`, `-off`, `-changed` and `-written-down` all do (the
`bundle-tripped` file; §114). So switch the token on while that constant is `soak`. If it
is ever `on`, expect to clear the breaker after a broken read, a rotation or a rollback.

**3. Live checks. None of them can write the board: each sends `Content-Type:
text/plain`, which the route refuses with 415 right after the token check and before the
body is read or the board is touched.**
- The log's next `board:` line is `board: writes need the write token
  (~/.local/state/jarvis-os/board-token) or a paired device`, within a minute (the health
  collector looks once a minute). The Overview's `Board token` chip reads `on`.
- A write without the token is refused. Expect `HTTP/1.1 403 Forbidden` and no
  `X-Board-Write-By` line:

  ```bash
  curl -sS -o /dev/null -D - -X PUT -H 'Content-Type: text/plain' --data-binary x http://127.0.0.1:8322/api/todos | grep -i -E '^HTTP|^x-board-write-by'
  ```

  `415` with `X-Board-Write-By: open` means the token is not on: stop and read the log's
  `board:` lines. Nothing was written either way. **This probe raises one
  `board-write-refused` event to the lead** (`Board write token: 1 write to the board or
  the acks refused at HH:MM (1 with no token). …`), and the log adds `board: refused a
  write to /api/todos with no write token (from this machine, with no page or proxy
  headers)`. Both are expected: tell Jarvis before running it, so he reads the event as
  the check, not an intrusion.
- The socket refuses a write without the token too (optional; **Jeff's terminal**, since a
  sandboxed command cannot connect to the socket). The same shape, sent to the socket;
  expect `HTTP/1.1 403 Forbidden` and no `X-Board-Write-By` line, and one more
  `board-write-refused` event (`1 with no token`). Checked 2026-12-22 against a scratch
  server on a scratch socket, never the real one:

  ```bash
  curl -sS -o /dev/null -D - --unix-socket ~/.local/state/jarvis-os/ingest.sock -X PUT -H 'Content-Type: text/plain' --data-binary x http://localhost/api/todos | grep -i -E '^HTTP|^x-board-write-by'
  ```

- **No check sends the token by hand** (the command that did, on the TCP port, was
  removed 2026-12-22: the port takes no token now, and a hand-built request is one more
  place the token could leak). The token's proof is board-write: Jarvis's next real board
  write (read, change, PUT, all on the socket) answers 200 with `X-Board-Write-By: token`,
  and board-write warns if it says anything else. A tap on the Board tab from a paired
  device saves as before, and answers `X-Board-Write-By: device`.

What changes once it is on: the Claude Code mod's board edits answer `Not saved: HTTP
403` (it sends no token; it still reads the board). A browser on a device that was never
paired can no longer save the board or ack an alert. No script acks an alert or brings
an archived item back (those are a paired device's, on the port), so a bundle-marked
item in the archive has no way back while the token is on (§148). `server/todos.json` and
`node server/restore-todos.mjs` write the board directly, so the token doesn't guard them
(README, "What the token does not do").

**4. Rollback: remove the file. No restart is needed.**

```bash
rm ~/.local/state/jarvis-os/board-token
```

Board writes are open again from the server's next look (any write, or within a minute).
The log says `board: the write token file (…) is gone, so board writes are open again`.
The lead gets `board-token-off`, and the owner's phone gets the removal push: ntfy
`Board write token removed: details are in JarvisOS.`, the paired devices, and #pepper.
That push is expected after a rollback and is the alarm in any other case. Leave the
marker (`board-token.was-on`) alone: the server removes it once the push is over.

**Rotation: remove, then make.** Step 2's command never writes over a file (`O_EXCL`), so
rotating is the rollback's `rm`, then step 2's command. **The removal push fires**
(ntfy, devices, #pepper, as above) whenever the server looks between the two commands,
and in the instant between them board writes are open. The new file is then pushed as a
change (`Board write token changed: …`) once a look sees it. If no look comes between the
two, only the change push goes. Either way, both pushes are expected after a rotation.
board-write sends the new token at its next write. A token file with a second name (a
hard link) means rotate: remove it and make a new one, then remove the second name too
(README).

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

## 129. The home screen says what is running: builds and reviews in the Now chip and on the Now tab (board 4a8037e0, JarvisOS 1, the home screen; built 2026-12-17 on `pepper/home-next`, off main 21bbfea; merged as main 56b42cf, web built 2026-12-18, live)

**Why this slice.** The design's phases are all on main: 1a acks, 1b the home layout (Now
chip, Needs you, Today's routines, the manifest), the 11-to-5 home merge (800b70a),
Phase 2 the Feed tab and Phase 3 approvals as buttons (§10). What Jeff sees first is the
band's Now chip, and on 12-17 his standing rule became "2 builds at all times" (board
1defcada, §128). The chip said who had made a request in the last 5 minutes, not whether
anything was being built, and a review looked the same as a build. §128 gives each live
run a `kind`; this puts it where Jeff looks.

**What it does (page only, `web/`).**
- The Now chip, right after the lead: "2 builds, 1 review", "1 build", "no builds, 1
  review" or "no builds". An `other` run (a helper, a routine's run, the lead's own type)
  is left out of the chip.
- The chip's details open on a Running row: "building: Quill, Forge · reviewing: Judge"
  (each agent once, newest start first), or "no build or review is running"; green while a
  build runs, grey otherwise.
- The Now tab: a "Build" or "Review" mark beside the agent's name (the P2 chip's colours,
  which hold in dark mode), and the card's line "4 running: 2 builds, 1 review, 1 other ·
  each minute".
- `src/lib/orbit/live.js`: `RUN_KINDS`, `runKind`, `KIND_MARKS`, `runKinds`, `kindLine`,
  `liveRows`' `kind`, `liveSummary(live, roster)`; `src/lib/orbit/now.js`: `nowChip`'s
  `live`, `runningRow`; `Live.jsx`, `Agents.jsx`, `orbit.css` (`.o-live-kind`).

**Works without §128.** The page never works a kind out itself (which agents review is
config's `roster.reviewers`, never on the page). Until §128 is live every row lacks
`kind`, so the chip, the tab and the details read exactly as on main. A list cut at 20
(`more`) is also "not known", never a smaller count. One case shows on main's server
too: with no live run at all there is no row to say whether the server sends kinds, so
the chip reads "no builds" on any server. That is true on either one, so it was kept. No
file overlaps §128's branch except NEXT.md, where both sections append at the end (a
conflict whose fix is to keep both, §128 first).

**Checked.** Web 482/482 in local time and in `TZ=Asia/Tokyo` (main 21bbfea: 472/472;
the 10 new tests are in `orbit-live.test.js` and `orbit-now.test.js`); server suite
2856/2928 in the agent sandbox, the same 72 sandbox-only failures (sips, chat-pair, the
feed folder's owner checks) as main 21bbfea run the same way, and no server file
changed; 28/28 mutants caught (two no-op baselines pass) over the helpers, the JSX
wiring and the CSS rule; oxlint clean; `vite build` to a scratch `--outDir`, the live
`web/dist` untouched. **Not checked:** a headless look (the agent fence refused the
check's time-limit wrapper, so the browser check never ran), Safari, real devices.

**Go-live:** C&P, then a web build. It is safe before or after §128 (above). After both:
the chip should read "N builds" with the lead's runs going, and Ultron's reviews should
show as "Review" on the Now tab, once Jarvis has put `roster.reviewers` in config.

**Open:** whether the chip should say the rule's target ("1 of 2 builds") belongs with
Jeff and Jarvis: the 2 is the lead's style, not anything the page or the server reads.

**Next slice:** built 2026-12-21, §137 (a build or review stopped on a card says so in
the chip).

## 130. A card opened just after a restart showed Deny only: the page kept the start's "deny" status until its next ping; now the change goes to every open page at once, and every Deny-only card is logged with its reason (board 135a8fd5, card phcxd of 2026-12-18; built 2026-12-18 on `pepper/denyonly-card`, off main e9d15bb; staged, not committed; a restart takes it live, no web build)

**What happened.** The Control Room restarted at 03:42:40Z on 12-18 (a launchctl bootout
and bootstrap, allowed from Jeff's iPhone at 03:42:39). It listened at 03:42:41.571; the
channel's hello, `relay is allow`, came at 03:42:43.202. At 03:42:50.192 the lead asked
for a Bash permission: `request phcxd opened with the chat open on Jeff's Mac Mini,
Jeff's iPhone`. The page offered Deny only. The card closed at 03:43:16, answered at the
terminal. No line said why.

**The cause.** The server would have taken an Allow. Live rules are parity with hidden
characters allowed, so the server's reasons for a card are only config's Deny-only
patterns, hidden characters (allowed here), the relay (allow since 03:42:43) and a test
channel (no such event in the log). phcxd was a new card, not one put back after the
restart, and both open pages belong to approvers (the iPhone allowed hbkmw 11 s before
and xojow at 03:44:34; the Mac mini allowed four cards on 12-17). The Deny only came from
the page. The page judges a card partly by the `approvals.mode` of the last status it got
(`web/src/lib/orbit/chat.js`, `permissionView`: `mode` "deny" means Deny only, "approvals
are Deny only for now"). Status goes out when a stream opens and then once per ping, every
20 s. Between the start and the channel's hello the gate's mode is "deny", because the
channel has not yet said it delivers Allow. A page whose stream reconnected in that 1.6 s
window (both reconnect every 3 s while the server is down) kept the "deny" status until its
next ping, up to 20 s later. phcxd opened 7 s after the hello, inside that time. The hello
sent nothing to the open pages. **Inferred, not seen:** no line logs when a stream opens,
so the reconnect times are worked out from the retry interval, not read. Every other way
to Deny only is ruled out by the log. The search for others: phcxd is the only card in the
log that opened within 20 s of a hello. The test "the cause, replayed" rebuilds it from
the routes with the old wiring: the page's own `permissionView` gives Deny only with "approvals are Deny
only for now" on a card the server sent with `canAllow: true`.

**The fix.**
- `lib/approvals.mjs`: `onChange(listener)` hears each change in what a page may offer
  (the mode, the relay, the test cap) as `{ mode, relay, test }`, once per change. A
  heartbeat that repeats the relay tells nothing, and a listener that throws never stops
  the others. The reasons that come from config or the moment are now one string each in
  `MOMENT_REASONS`, with unchanged words.
- `lib/chat-routes.mjs`: on a change (coalesced to one send per tick, so a hello's relay
  and test switch go once) every open page gets the status and then the open cards again,
  in that order, and the log says `chat: the approvals changed (<mode>, relay <relay>):
  the status and N open cards went again to M open pages`. A card the store is still
  writing down is not sent again (its first send goes out as things are then, as for a
  redraw). This covers the restart, and also a relay or test-switch change while a card
  is open. Until now that change reached the page only for cards opened later, and only
  after a ping.
- `lib/deny-only-log.mjs` (new) and `lib/chat-routes.mjs`: each time a card goes out (as
  it opened, drawn again, sent again after the approvals changed, or to a page whose
  stream opened) and an open page will show it Deny only, one line names the pages and
  the reasons, grouped: `chat: request <id> goes out Deny only (as it opened) on <name>:
  <reason>; <reason> | <name>: <reason>`. With no page open, the server's own reasons go
  `on any page (none had the chat open)`. The reasons are fixed words: the relay's (not
  said, Deny only), test mode, Deny only by config or the kill file, a config pattern,
  hidden characters, the ingest socket off, the exact command lost in a restart or not
  usable, a block window, a flood, "the page's own rules for what it asks (guarded)" for
  any other guarded reason, and three that come from the page: "the page's last status
  said approvals are Deny only", "the page's last status had a Deny-only window running"
  and "the device has no approver mark". No request text reaches the line. Each stream
  keeps the approvals part of the last status it was sent, so the line describes what that
  page shows. A test runs the line's rule against the page's own `permissionView` over 192
  mixes, and the two agree on every one.
- Nothing under `web/` changed. The page already redraws a card from a status or a card
  event.

**What the new lines will show.** A device with no approver mark that has the chat open
gets a line for each card. The iPhone and the Mac mini hold the mark (both allowed cards
this week); the iPad's mark was not checked (its 12-11 ask is in the log, its outcome is
not read here). After the next restart the log should show `the approvals changed (on,
relay allow): the status went again to N open pages` about a second after `relay is allow`.

**Tests.** Server: 2940 tests in each TZ (local and Tokyo, umask 077), and the same 72
sandbox failures by name as e9d15bb's 2933. Web: 472/472, as on e9d15bb. New file
`deny-only-restart.test.mjs` (7 tests): the gate's change notes; the fixed words, with
no request text; the log rule equal to the page's rule over every mix; the 12-18 restart
through the real routes (a stream that opened before the hello gets "on" at the hello, and
a card 10 s later offers Allow on the page); the cause replayed with the old wiring; a
relay change by heartbeat sending an open card again with Allow, status first; and each
Deny-only line (no mark, a pattern without its text, drawn again, a stream that opens on
the cards, no page open). Two existing tests now expect the new behaviour: chat.test's
permission event comes twice (Deny only, then Allow at the heartbeat's relay), and
approvals.test's "which devices had the chat open" sees the Deny-only line after the
opening line. Mutation: 31 single changes plus 2 baselines, all 31 caught. They cover no
tell on relay or test, never or always telling, each part of the snapshot, a throwing
listener, unsubscribe, the routes not wired, no status, no cards, cards before status, a
card still being written sent again, the status not kept per stream, each of the four
lines and the summary dropped, every device an approver, the coalescing flag stuck, and
each of the log's rules, mappings, groups and the closed-card case.

**Go-live:** C&P this branch, then restart the Control Room (Jeff, or Vision's runbook).
No web build and no config. **Not verified:** a real restart with a page open, and the
lines in the live log.

**Left for later (ideas, not built):** a kill file put in place or taken away still
reaches the pages only at their next ping. Taking it away leaves them Deny only for up to
20 s. Putting it in place leaves Allow showing, and the server refuses that Allow. The
page could also judge by the card's own `mode`, which is newer than a status it got
earlier, instead of only by the status. That needs a web build.

## 131. Retiring Discord, Phase 1, the Control Room's half: alerts reach the devices when Discord is switched off, the poster is the pinned release, its exit 0 fails closed, and the switch is read and watched (board e5157761; built 2026-12-18 on `pepper/discord-retire-push`, off main 8bf169a; staged, not committed; inert until the switch file exists; a restart takes it live, no web build)

Jeff, 12-17: "Discord is about to get deprecated". The spec is
`~/.local/state/jarvis/designs/2026-12-15-retire-discord-phase1-spec.md` on the mini, with
Ultron's 12-15 rulings (GO once they are in). This run is Ultron's M5 and M9, plus the
parts of M1, M6 and M7 that are the Control Room's. README: "The Discord switch".

**What changed.**
- **M9, the pinned poster** (`notify.mjs`): `DISCORD_POSTER` is
  `~/Projects/.worktrees/jarvis-release/bin/discord-post`, not the development checkout's.
  `notify.test.mjs` reads the poster's wording from the release's
  `jarvis/discord_post.py`, checks that `DISCORD_POSTER` is that release's wrapper and that
  the wrapper loads the package beside it, and pins the `[discord] posted N message(s) to
  #<feed>` line. Today the release's and the development copy's `discord_post.py` are the
  same file.
- **M1, exit 0 fails closed** (`publishDiscord`): the runner now hands stdout to `report`
  as well as stderr. Exit 0 counts as sent only with the posted line on stdout. With the
  switched-off line on stderr (`[discord] kept in the feed; Discord is switched off`, the
  spec's words) the answer is `{ sent: false, skipped: true, kept: true }`, and that line
  wins over a posted line beside it. Exit 0 with neither is not sent, with one log line.
  The switched-off line's test is skipped until the pinned poster has the switch; it then
  checks the line is in its source as a double-quoted literal, beside the `jarvis-os` path.
- **M5, the device leg** (`sendAlert`, `lib/alert-devices.mjs`, `alertCopy` in
  `lib/chat-push.mjs`): when the switch reads on at an alert, or the poster says it kept
  the post, the alert also goes to every paired device, after the Discord half. The words
  are ntfy's fixed words for its title, titled `JarvisOS`, urgent unless the priority is
  low or min, with no Topic, a 6 h TTL and a tap to `#feed`. It counts as delivered only
  when a push service took it for at least one device. A 429 or other refusal, a push
  still going after 15 s, push off, no device and a throw are not delivered, and a kept
  post never counts as sent. `sent` is now ntfy, or a real Discord post, or a delivered
  leg. This covers every `sendAlert` and `sendAlertOrThrow` caller: the brief's five sites
  (the two heal notifies, the ingest-off alert, the chat's alert, the heal page), the
  switch pages, the tunnel, card-watch and ingest-refusal alerts, and the notifier's
  entries. With the switch off and a real post, there is no leg and every answer is as
  before.
- **M6, the read rule** (`lib/discord-switch.mjs`): the switch is
  `~/.local/state/jarvis-os/discord-feeds-off`, on only for a regular file of this user's
  read by `lstat`. A link, folder, FIFO, socket, another user's file or an lstat error is
  off, with one `discord switch …` line a spell. Its absence is off and quiet. The table
  `server/test/fixtures/discord-switch-cases.json` (12 cases) is meant for the lead's
  Python test to run too.
- **M7, the watch, server half** (`lib/discord-switch-watch.mjs`, `server.mjs`): it reads
  the switch at start (after the chat's push is set up) and every minute, and keeps
  `{ on, since }` in `server/data/discord-switch.json`, where `since` is this server's
  first-seen time, never the file's mtime. A change, or a start that finds it on with no
  record, is told once through `sendAlertOrThrow` at high priority, with fixed words and
  the new ntfy titles `Discord switched off` and `Discord switched back on`. One not told
  is tried again at most every 15 minutes. The start line says `discord: the switch
  (discord-feeds-off) reads off: alerts post to Discord`.

**Choices to defend.**
- The leg is fixed words, not the alert's text. An alert's text could go through Web
  Push, which is encrypted to the device, but the fixed words match ntfy's rule
  (704e981b), and the poster keeps the whole text in the Feed tab, where the tap goes.
- The leg goes through its own push kind, not the local-alert store. These are the
  server's own alerts, already shown on the page. The store would show them twice in the
  strip and use up the local alerts' shared push caps (3 an hour), which Jarvis's own
  "Jarvis down" alerts need. The leg has no cap of its own. Alerts reach it at most as
  often as they reached Discord before: the notifier repeats only what was not sent, and
  the push queue (4 in flight, 16 waiting) bounds a burst.
- The leg runs on the poster's skipped answer **or** the server's own read, so an older
  poster that knows no switch still gets the devices (Discord gets it too then). It does
  not run when Discord merely fails with the switch off. That is today's behaviour, and
  the brief's scope. See the idea below.
- The switch's read rule deliberately does not reuse `killSwitch`, which reads an error
  as on (Ultron's M6).

**Verified.** Server, in this sandbox: before, 8bf169a gave 2940 tests, 2868 passed, 72
failed. After, local TZ and `TZ=Asia/Tokyo`, both under umask 077, each gave 2993 tests:
2920 passed, 1 skipped (the switched-off line's pin, above), and the same 72 failed, by
name. The 72 are the sandbox's own (a world-writable temp folder, real ps, sips, sockets and chat-pair).
Web: 482/482, the same before and after (nothing under `web/` changed). New test files:
`discord-switch.test.mjs` (20 tests, every case of the table built on disk, the EACCES one
included), `alert-devices.test.mjs` (13), `discord-switch-watch.test.mjs` (13). There are
new cases in `notify.test.mjs` (M1, the M9 pins, the real runner's stdout, the ack's
skipped words) and `chat-push.test.mjs` (`alertCopy` through the real routes and push
encryption: two devices, a 429, push off). Mutation: 73 single changes plus 5 no-op
baselines, all 73 caught. They cover each line of the poster reading, each part of the
leg's "delivered", the pending wait (unref, clear), each push header, each read-rule
branch, the spell lines, each watch rule (record, retry wait, one at a time, a newer
change) and the server.mjs wiring. **Not verified:** a real push to a real phone, a real
restart, and the real switch file. None was made, and none should be made before the
lead's half and the pin are live.

**Go-live.** Order, per Ultron's M1: this branch first (C&P, then one Control Room
restart; no web build, no config), then the lead's half (Vision/Jarvis: `discord_post.py`'s
switch and outcome lines, `routine.py`'s `alert()`, `chat_post.py`), then the release pin.
After the pin moves, the skipped M1 test in `notify.test.mjs` runs and must pass. Only
then may Jeff make the file by hand. Until the file exists this branch changes three
things: the poster's path, a post with exit 0 and no posted line now counting as not sent,
and one start line.

**Left for later (the rest of Phase 1's Control Room side, not built):**
- Built since: `parseLine` (M8, L1, L2) and the `Feed.jsx`:35 reword are §133; the event
  to the lead, `/api/dashboard`'s `discordSwitch` with the banner, and the "feed lines
  disagree" check are §134. Still open from this list: L9's collapse of consecutive retry
  duplicates.
- `feed.js`'s unread mark (`jos.feed.seen`, `unreadAfter`).
- The board token's #pepper half (`lib/board-token-push.mjs`): with the switch on, a kept
  post is not `sent`, so that half is tried until its tries are used up, and each try
  leaves a kept line in the feed. Its devices half already reaches the phone. It needs
  its own end word, `kept`, in the marker. Ultron should look first.
- `sw.js` tags any `JarvisOS`-titled push as `jos-chat`. On a device where the service
  worker shows the push (before iOS 18.4), an alert copy can take a "New message"
  notification's place, as the limit and token pushes already can.
- An idea, not in the spec: the device leg could also run when Discord fails with the
  switch off and ntfy failed too. Today such an alert waits for the notifier's next pass.
## 132. An approval card left all night: the morning reminder says since when, and what quiet hours do to a reminder is a setting (board e7427be1, the 2026-12-18 night; built 2026-12-18 on `pepper/card-freeze-1217`, off main 8bf169a; staged, not committed; a restart takes it live, no web build; the setting stays `hold` until Jeff picks)

**What happened (the service log, the answer watch's and prompt-wait's logs; UTC, with
ET).** 04:04:13 (23:04) Jeff's "Yes all 3" reached the lead. 04:04:56 the lead asked to run
`launchctl kickstart -k` of this service; the channel relayed it as card `rzkcz`, and the
approval push landed on the iPhone and the iPad (`push: an approval push went to ...`, both
at 04:04:56). 04:05:02 the needs-you wait opened and 04:05:04 a background run's
PostToolUse closed it: the live hooks are still the 2026-11-12 entries (no `needs-you:
PermissionRequest` line in the whole log; §28's `--apply` never ran). The chat's card kept
the wait anyway (§67's merge), so the reminders, the idle hold, the Needs you card and the
answer watch's file all had it all night. 04:15:41 the first reminder fell due and was held:
`a reminder for Jarvis's approval card (Bash), open 10 min waits for the end of quiet hours`
(quiet hours 22:00-07:00, as built in §54). 04:17:46 the idle wake-up was held
(`approval-wait`), correctly: the lead could not read it. The background run's tool calls
stopped about 04:15. After that nothing ran until the 07:30 routine. The answer watch's
"Jarvis is not answering" alerts went as critical local alerts, pushed to 2 of 2 devices at
04:35, 05:35, 06:35, 07:35 and 11:36 (23:35, 00:35, 01:35, 02:35 and 06:36 ET). Its code
puts an open card of the lead's first in the cause ("waiting on an approval card (Bash),
open since ..."), but the pushed bodies are not logged, so that is **not verified**.
Prompt-wait posted "Jarvis is waiting on a permission prompt" to #jarvis hourly from 00:10
to 07:11 ET (Discord only). 12:00:05 the proactive check sent two heads-ups to the lead's
event, which he could not read. 12:00:42, 12:30:42 and 13:00:42 (07:00, 07:30, 08:00 ET)
reminders 1 to 3 reached 2 of 2 devices ("475 min", "505", "535"). The iPhone's page was
last opened at 03:54:50 (22:54 ET; each open logs `turned notifications on`) and next at
13:06:13 (08:06 ET). Jeff allowed the card 6 s later, at 13:06:19, and the service
restarted as the card asked.

**The cause.** No push was lost, and nothing closed the card. It stayed open (no
card-watch close, no late-write gap), and every push this server sends landed at Apple's
service: the card's push at 23:04, five urgent "not answering" pushes overnight, and three
reminders from 07:00. The only push held back was the reminder, by quiet hours, as
designed. Jeff was asleep. The phones do not log whether a push was shown or sounded, so
whether a Focus (Sleep) silenced them is **not known**. Five urgent pushes at 23:35-02:35 did
not wake him, so more Web Push at night will not do it alone. Web Push has nothing
stronger than `Urgency: high`, which these already use. Critical Alerts need a native
app's entitlement. The one push with a real chance was the reminder at 23:14, ten minutes
after his last message. Quiet hours held it.

**Built (server only).**
- `lib/approval-wait.mjs`, `reminderBody`: from an hour on, the reminder says hours and
  when the card opened: "Jarvis has waited 7 h 55 min on an approval card. Stopped since
  11:04 pm. Answer it in ..." (`waitedWords`, `clockOf`, local time). Under an hour the
  words are unchanged. The fixed shape (`isReminderPush`) takes only these forms and
  refuses the old "475 min". The words still hold " on an approval card.", which `sw.js`
  tags them by, so no web build is needed.
- `approvalReminders.night` in config (`readReminderConfig`, `ownerSeen`, `nightThrough`,
  `createApprovalReminders`' `night` and `seenAt`), read at start, with a start line
  (`approval-wait: reminders in quiet hours: held to 07:00 (approvalReminders.night:
  hold)`). It has three values. `hold` is the default and today's rule. `awake` sends a
  reminder due in quiet hours while a device that takes pushes used JarvisOS in the last
  30 min (its Chat tab open, its stream closed, or a signed-in request; the Mac mini's
  page takes no pushes and does not count, nor does a revoked device), and holds it
  otherwise. `always` sends each one at its time. Under every value the sixth reminder
  waits for 07:00, so a card left all night still gets its morning "Stopped since" line.
  A reminder sent in quiet hours ends its log line with `, in quiet hours (night: awake,
  JarvisOS seen 10 min ago)` or `(night: always)`.
- README: "Approval cards left waiting" (the words, and a new "At night" item) and the
  config table's `approvalReminders` row.

**The night under each value** (replayed minute by minute in
`test/approval-night.test.mjs`): with `hold`, three reminders from 07:00, the first
"7 h 56 min ... Stopped since 11:04 pm"; with `awake`, the 23:14 one goes (the phone was
used 10 min before), the 23:44 one waits, then three from 07:00; with `always`, five from
23:14 to 01:14, then the sixth at 07:00 with the since line.

**Options for Jeff (night policy; my pick is 2 with 5).**
1. `hold`: as today. Nothing between the card's push and 07:00 but the answer watch's
   hourly alerts.
2. `awake`: one more push while he is probably still up. Last night that was 23:14.
3. `always`: reminders at 10, 40, 70, 100 and 130 min whatever the hour, like the "not
   answering" alerts. Last night's evidence says these would not have woken him either.
4. Re-sends (§113, built and reviewed, off): `"repush": { "enabled": true }`. An unopened
   card push goes again 3 times, 10 min apart, and an approval card does not wait for
   quiet hours. Last night that was 23:15, 23:25 and 23:35. It covers chat messages and
   local alerts too.
5. On the phone (Jeff only): allow the JarvisOS Home Screen app through the Sleep Focus
   (Settings, Focus, Sleep, Apps). If a Focus is what silenced the night's pushes, this
   is the only change that lets any of them sound. **Not verified** that a web app is
   listed there on his iOS version.

**Checked (2026-12-18).** Server, under umask 077: 2,952 tests, 12 of them new in
`approval-night.test.mjs`. The same 72 sandbox failures, by name, as 8bf169a's 2,940
(compared with `fails.py`). The touched files also pass under `TZ=Asia/Tokyo` and
`America/Los_Angeles`. Web: 482 of 482, as on 8bf169a (nothing under `web/` changed).
Seven existing assertions now expect the hour form: two in `approval-wait.test.mjs`, one
in `stuck-run-card.test.mjs` and four in `stuck-run-lows.test.mjs`. The server.mjs
source test in `approval-wait.test.mjs` matches the new wiring and the config read. Mutation testing on a
scratch copy: 30 single changes plus a baseline, all 30 caught. They cover each threshold,
the am/pm and 12 o'clock, the shape, the config reader's four refusals, each `ownerSeen`
filter, clamp and catch, the 30-minute edge, each value, the kept sixth, the log suffix
and both server.mjs lines. **Not verified:** a push on the phones, and the live start line.

**Go-live:** C&P, then a Control Room restart. No web build. The words change at once.
The night stays `hold` until a config line and a restart.

**Hand back (not this repo).** Jarvis's morning brief could lead with an open card from
`data/approval-waits.json` ("Jarvis has been stopped on an approval card since 11:04
pm"); the brief ran at 07:31 while the lead was blocked. The lead could also say in the
chat "an Allow card is coming" before a late-night step that needs one.
**Ideas (not built).** The 07:00 heads-ups went to a lead blocked on a card. Whether they
should wait like the idle wake-up is not checked. §28's hook entries are still not applied,
so a needs-you wait still closes seconds after it opens.

## 133. The Feed reads Retire Discord Phase 1's two-line records, and each post shows whether Discord got it (board 308d6f8f, Ultron's M8, L1 and L2 on the 12-15 spec; built 2026-12-18 on `pepper/feed-parseline` off 8bf169a, then moved onto main 798ed97 as `pepper/feed-parseline-v2`; staged, not committed; a restart and a web build take it live)

**Why.** Vision's jarvis half (`vision/discord-retire-p1`, Ultron GO) changes what
`discord-post` keeps in `~/.local/state/jarvis/feed/<agent>.jsonl`. A post that goes to
Discord is now two lines: the post line with `"discord": "pending"` and a 16-hex
`"nonce"`, then an outcome line `{ts, agent, of: <nonce>, discord: ok|failed|partial,
sent}`. With the Discord switch on, a post is one `"discord": "skipped", "sent": 0` line.
A line can hold up to 20,009 characters of text. The reader before this counted every
outcome line as garbage and showed no Discord state. The Feed has to show which posts
Discord didn't get before Jeff can switch Discord off.

**What changed.**
- `server/lib/feed.mjs`: `parseLine` (now exported) returns `{post}` or `{outcome}`. A
  line with an `of` field is an outcome line: the file's agent, an ISO `ts`, a 16-hex `of`,
  and its `discord` if it is ok, failed or partial, otherwise `unknown`. An outcome line is
  not a post and not counted as skipped. A post line's `discord` goes on the post. A value
  off the fixed list (pending, skipped, ok, failed, partial), `null` included, reads as
  `unknown`. A pending line whose nonce isn't 16 lowercase hex digits is `unknown` at once,
  since nothing can close it. `foldOutcomes(posts, outcomes, at)` runs after both of an
  agent's files are joined, so a post line in `<agent>.1.jsonl` meets its outcome in
  `<agent>.jsonl`. Each pending post takes the worst outcome for its nonce, in the order
  `ok < partial < unknown < failed` (`DISCORD_WORST`), so it never claims more reached
  Discord than the least any line says. With no outcome, a post is `pending` until
  `PENDING_MAX_MS` (7 minutes) after its `ts`, then `unknown` (a poster killed
  mid-post). The poster's longest post is about 5 minutes: ten messages a second apart,
  each with a 30 s timeout. An outcome for no post line is ignored. Outcomes apply only to
  pending lines and only within an agent's own files. The nonce is dropped and never
  leaves the server. A post's id is still the hash of its post line alone. The clock is
  read at fold time, not parse time, so the file cache stays clock-free, and old posts keep
  their cached objects. `TEXT_MAX` went from 16,384 to 20,009, the writer's
  `FEED_TEXT_MAX` (Ultron's L2). `LINE_MAX` stays 128 KB. The writer's worst line, with
  every character of a full text and title a control escaped as `\u00XX`, is about
  121.4 KB (121,388 bytes against 131,072), and a test builds it.
- `web/src/lib/orbit/feed.js`: `discordMark(post)` returns the state's tone and words, or
  `null` for a post with no `discord` field (an old line). The states are: ok, "Sent to
  Discord"; skipped, tone `kept`, "Feed only, Discord off"; failed, "Not sent to Discord";
  partial, "Partly sent to Discord" (both in the `failed` tone); pending, "Sending to
  Discord"; and unknown, "Discord: unknown". Any value the page doesn't know reads as
  unknown, never as sent. `cutWords(post)` keeps "the full text is in Discord" on a cut
  post only when Discord took it, or when the post predates Phase 1. This is the spec's
  Feed.jsx:35 reword.
- `web/src/orbit/Feed.jsx` shows the mark in each card's header, between the name and the
  time. `orbit.css` (`.o-feed-discord`) draws a dot and the words. Sent and feed-only
  posts are muted, with a green dot for sent. Failed and partial posts use the bad
  colour, and unknown uses amber. All of these use the chat's light and dark tokens.
- README "The Feed" now gives both record shapes, the fold rules, the new cap and the mark.

**Tests.**
- Server, `feed.test.mjs`: 35, of which 9 are new. They cover:
  - the fold for each outcome, a skipped line, and an old line read as before
  - the worst of every disagreeing pair, in both orders
  - pending at exactly 7 minutes and unknown 1 ms later, on the same unchanged file, then
    settled by a late outcome
  - unknown values and bad nonces
  - orphan, misfiled and malformed outcome lines
  - no outcome crossing agents or landing on a skipped line that carries a nonce
  - the fold across the rolled file, onto a pin
  - an id that doesn't move when the outcome lands
  - the 121 KB line
- The feed tests need a TMPDIR without a world-writable folder above it, because the
  folder rule refuses one. With `TMPDIR=~/.local/state/jarvis/scratch-…` they pass 35/35,
  in local time and in `TZ=Asia/Tokyo`.
- Full server suite on 798ed97, under the sandbox's default TMPDIR: 3005 tests with 73
  failures on a scratch copy of main, and 3014 with 82 on the branch. The failures match by
  name, except for the 9 new feed tests, which fail there for the same reason as every
  existing feed test (the folder is refused). The README and NEXT readers fail or pass the
  same on both.
- Web on 798ed97: 485/485, also in Tokyo time. The web build to a scratch `--outDir` is
  clean, and oxlint is clean on the two changed files. On 8bf169a a server-side render of
  `FeedTab` with every state showed each mark and the right cut note.
- Mutation (on 8bf169a): 25 single changes to `feed.mjs` and 8 to `feed.js`, each with a
  baseline row. All 33 were caught.
- **Trap:** with that private TMPDIR, `chat-catchup.test.mjs` passes its 14 tests but
  never exits. It does the same on 8bf169a. Run the full suite under the default TMPDIR,
  and only `feed.test.mjs` with the private one.

**Go-live.** C&P this branch, then restart the Control Room and run a web build (Jeff,
or Vision's runbook). There is no config change. This must be live before the jarvis half
is pinned. Until then the live reader counts each outcome line as skipped, shows pending
lines with no state, and shows nothing that is wrong. The first build sat on 8bf169a; it
was moved onto 798ed97 (the NEXT split, §131, §132) by applying its staged diff, since no
code file overlapped and README's hunks applied cleanly.

**Not verified:** Safari on a real device, the header at 375 px with the longest mark
("Feed only, Discord off"; the header wraps), and real two-line files from Vision's
writer. The shapes come from reading `jarvis/discord_post.py` on his branch, not from a
run.

**Left for later (not built, per the brief):**
- the banner, the lead event and the feed-vs-switch check: built in §134
- the Feed tab's unread mark (`jos.feed.seen`)
- L9's collapse of consecutive retry duplicates
## 134. Retiring Discord, Phase 1, the rest of the Control Room's half: the "Discord is off since …" banner, one lead event per flip, and the feed-vs-switch check (board bd50bcd2, Ultron's 12-15 M7; built 2026-12-18 on `pepper/discord-banner`, off main 46c306d; staged, not committed; a restart and a web build take it live; inert until the switch file exists)

**Why.** These are the parts of Phase 1 that §131 and §133 left for later. Jeff must be
able to see that Discord is off, the lead must hear each flip, and the server must notice
when the poster and the switch disagree (Ultron's M7: "event when feed lines disagree
with its read"). README "The Discord switch" has the full rules.

**What changed.**
- **The lead event** (`server/lib/events.mjs`, a new `discord(what, fields)`): source
  `discord`, type `discord-switch` for a flip (`on`, `off`, `start-on`) and
  `discord-feed-disagrees` for the check below. The words are fixed, with the time this
  server first saw the state and, for the check, a post count. There is no path, no text
  and no alert key, and the event has the usual 2-hour life. Each name is told at any
  hour, at most 6 an hour and 24 a day. Past that the newest is held in memory and told
  at a later pass (`release()`), saying how many flips it stands for. These events count
  toward neither the day's 30 nor anyone's hour. The events kill switch holds them, and
  they join the suppressed line. A store that refuses one leaves it held, with one log
  line, and the next pass tells it. `discord` and `discord-…` are now reserved source
  names, so the config's problem line lists them (four existing tests pin that line).
  Jeff's config has only `answer-watch`.
- **The watch** (`server/lib/discord-switch-watch.mjs`): every change it tells also asks
  for the event once, through `event(kind, { since })`. A refusal or a throw is logged
  once until an event goes. The owner's alert keeps its own 15-minute retry.
- **The feed check** (`feedDisagrees`, in the watch): each pass with no change reads the
  Feed with the Feed tab's own reader. It counts the posts stamped more than 2 minutes
  after the first-seen time whose state goes the other way. With the switch on, that is
  `pending`, `ok`, `partial` or `failed`. With it off, that is `skipped`. `unknown` and
  posts with no state are ignored. The check writes one log line per switch spell and
  makes one event for posts newer than the last told, at most one every 6 hours. The
  newest told post's time is saved as `feedToldUpTo` in `data/discord-switch.json`, so a
  restart doesn't repeat it. A flip clears the mark, the gap and the spell.
- **The dashboard** (`routes.mjs`): a new `discordSwitch` option. `/api/dashboard` carries
  `discordSwitch: { on, since }` and nothing else of the view. The key is left out when
  there is no view yet or the view is the wrong shape. A view that throws is logged once.
  In `server.mjs`, the watch gets `event` (only `events.discord`; with the chat off it
  answers a status and the log says so once) and `feed` (the same `feedReader` the Feed
  route uses). The handler reads the watch through `discordSwitchView`, which is set once
  the watch exists.
- **The banner** (`web/src/orbit/DiscordBanner.jsx`, `discordBanner` and `discordOffSince`
  in `web/src/lib/orbit/feed.js`, `OrbitApp.jsx`, `orbit.css`): while `discordSwitch.on`
  is `true`, a band under the alert strip on the Overview and the Feed tab reads
  `Discord is off since 2:05 PM; feeds go to the Feed tab.` (or "yesterday 2:05 PM", or
  "Tue 12-15, 2:05 PM"). Off the Feed tab, "the Feed tab" is a link. It uses paper tokens
  only, and dark mode gives it `.o-recover`'s dark values. A missing key or anything odd
  shows no band.

**Choices to defend.**
- **The event is asked once and the events module holds it.** The watch doesn't retry it
  as it does the owner's alert. A repeated event would only repeat the same state, and a
  held one says where the switch stands now.
- **The check counts only clear decisions.** A post's own state shows what the poster read:
  `skipped` means on, and anything that went toward Discord means off. `unknown` (a value
  off the list, or a pending post with no outcome after 7 minutes) could be either, so
  it is ignored. The 2-minute grace covers the watch's 1-minute lag and a poster's clock.
- **The time shown is the server's first-seen time, never the file's mtime** (Ultron's
  M7). It is up to a minute late, which the banner's minute precision hides.
- **The banner sits on the Overview and the Feed tab, not on the Board or the Chat.** The
  brief said dashboard/Home, and the spec said the Feed.

**Verified.** In this sandbox, under umask 077:
- **Server suite.** 46c306d gave 3014 tests, 82 failed, 4 skipped. The branch gives 3040
  tests with the same 82 failures by name, in local time and in `TZ=Asia/Tokyo`. The 82
  are the sandbox's own (the feed folder rule in a world-writable TMPDIR, real ps, sips,
  sockets and chat-pair).
- **Web suite.** 485/485 before and 488/488 after, in both time zones.
- **Build and lint.** The web build to a scratch `--outDir` is clean, the live `web/dist`
  mtime didn't move, and oxlint is clean on the changed web files.
- **New tests.** `discord-events.test.mjs` (12), `discord-dashboard.test.mjs` (3), seven
  new tests in `discord-switch-watch.test.mjs` plus a longer source test, and
  `orbit-discord-banner.test.js` (3). The two new server files also carry the :8322 guard.
- **Mutation.** 72 single changes, with 4 no-op baselines, and all 72 were caught. They
  cover every cap, hold, kill-switch and store-refusal rule, the reserved names, every
  watch rule (event, spell, grace, gap, mark, pins, flip reset), the route's shape and
  once-logging, the server.mjs wiring, the banner's rules, its placement and its tokens.
- **Render.** A server-side render of `DiscordBanner` showed each case: on (with the
  link), on the Feed tab (without it), yesterday, off (nothing) and none (nothing).

**Not verified:**
- **In a browser.** Headless Chrome was refused in the sandbox (it couldn't make its
  profile socket), so the band's layout at 390 px and its contrast are checked only by
  the CSS test. Its tokens are the ones `.o-recover-running` already uses.
- **Live.** There was no real switch file, restart or event to the lead.

**Go-live.** C&P this branch, then restart the Control Room and run a web build. There is
no config change. §131's order still holds: no switch file until the lead's half and the
pin are live. A channel release (Jarvis's repo) adding `discord-switch` and
`discord-feed-disagrees` to `EVENT_NAMES` makes the lead see them by name; until then they
arrive as `event="unknown"`, with their words intact.

**Left for later:** the Feed tab's unread mark (`jos.feed.seen`), L9's collapse of retry
duplicates, the brief's line (the lead's routine), and the channel release above.

## 135. Voice notes: Jeff talks, the Mac transcribes on the device, he reads the text in the composer and taps Send (board 0b4ca0a2, JarvisOS; built 2026-12-18 on `pepper/voice-notes`, off main 0ce8631; staged, not committed; off until config has `chat.voice` and the helper is built; a restart and a web build take it live)

**Why.** Jeff picked voice notes as the one feature to build with the week's usage left
(12-18). The design is `~/.local/state/jarvis/designs/2026-12-18-jarvisos-voice-notes.md`
(not in the repo), and his picks were all mine: Apple's on-device engine through a Swift
helper under `sandbox-exec`, review before send, tap to start and stop, a 5-minute cap,
audio kept 90 days, English only. README "Voice notes: talk, read, send" has the full rules.

**What changed.**
- **Server.** `server/lib/chat-voice.mjs` is new: the config rule, the job list (one at a
  time, 4 waiting, a 60 s limit, fixed arguments, an empty environment, a temp work folder
  removed afterwards), the helper's answer checked again, and logs without the words.
  `chat-routes.mjs` takes `audio/mp4` uploads from the page while voice can run, starts
  the job, adds `GET /api/chat/voice/<id>` (uploader only) and byte ranges on audio
  GETs, takes `voice: {id}` on a send and stores `meta.voice`, and puts `voice` in the
  status. `chat-store.mjs` gains `sniffAudio`, which only the page's upload asks;
  `sniffType` is unchanged. In `chat-late.mjs`, `voiceNote` puts the lead's line after
  any late note. `parseRange` moved to `lib/byte-range.mjs`, and `chat-speech.mjs`
  re-exports it. In `server.mjs`, `chat.voice` and the `voice-off` kill switch are passed
  to the chat routes.
- **Helper.** `tools/voice-helper/transcribe.swift` (`--file`, `--check`, `--download`),
  `jos-transcribe.sb` (the profile), `Info.plist`, `bin/build-voice-helper` and
  `bin/voice-probe.mjs`. The build output `tools/voice-helper/build/` is gitignored.
- **Page.** `web/src/lib/orbit/voice.js` (pure rules), `web/src/orbit/useVoiceNote.js` (the
  recorder, upload and polls), and in the composer the microphone, the recording strip and
  the note's chip. The bubble has a play control and a "voice note" mark. `sendBody` sends
  `voice` only when it is set, and `useChat.send` takes an uploaded note as its first file.

**Choices I'd defend.**
- **The kill file also turns off when the helper isn't built** (`available()` reads both
  on every call), so a restart before the build shows no microphone instead of failing
  every note.
- **The server decides `edited` and the length**, from its own job, never the page. A
  `voice` send needs text (otherwise the line would claim words that aren't there). A note
  with no words heard, or one that failed, goes as the audio alone.
- **The profile allows by default and then denies** the network, writes, file contents
  under `/Users` and other programs. Apple doesn't document what the speech engine reaches
  (its daemon, its model under `/System`), so a deny-by-default profile would be guesswork
  I can't test here. Ultron's one read (tree 4f972127) gave C&P a GO but held switch-on
  on H1; H1, M1 and L1 are folded in below.
- **Ultron's H1 (12-18): what "allow default" left open is now denied.** That covers
  launchd job submission (which would run unsandboxed), Launch Services opens, Apple
  events, signals to and process-info on other processes, and preference writes. The mach
  names for the pasteboard, launchservicesd and nsurlsessiond are denied too. File
  contents are denied under `/Users`, `/private/tmp`, `/private/var/folders` and
  `/Volumes`, and under each of the first three's `/System/Volumes/Data` mirror, with only
  the helper and the work folder allowed back. **One narrowing, which Ultron should know
  about:** Ultron asked for a deny on all of `/System/Volumes/Data`, but I deny only its
  mirrors of the denied folders. The rest of the data volume holds `/Library`,
  `/private/var/db` and the downloaded model assets (firmlinked from `/System/Library`),
  and denying it would most likely stop the engine. The probe still reads a home file
  through `/System/Volumes/Data` and must be refused. The profile was syntax-checked
  here: `sandbox-exec` compiles it and then fails only at the apply step (an unknown rule
  fails at parse, exit 65), but nothing in it has been seen to work.
- **L1: WORK is the folder's real path** (`realpath` after `mkdtemp`), so the allow
  matches `/private/var/folders/...` and not the `/var` link.
- **M1: the helper reads the container's format first.** It uses `AudioFileOpenURL` and
  `kAudioFilePropertyDataFormat`, before any decoder and before the model check, and
  refuses anything but AAC (`kAudioFormatMPEG4AAC`, the AAC-LC id), with 1 or 2 channels
  and at most 48 kHz (exit 4).
- **`node bin/voice-probe.mjs --profile-check`** runs system tools in the helper's place
  under the real profile, with one PASS or FAIL line each. Two controls must work: a
  `cat` of a file in the work folder, and the helper's own `--check`. Without them, a
  sandbox that never ran would pass every refusal. Then each of these must be refused: a
  home file read through `/System/Volumes/Data`, the same file by its plain path,
  `kill -0` on the probe's own process, `pbpaste`, and
  `launchctl submit -l local.voice.test -- /usr/bin/true`. Whatever exit code launchctl
  gives, the job must not exist afterwards, and one that does is removed at once and
  counted as FAIL. `pbpaste` passes if it can't print the pasteboard. When the pasteboard
  is empty, the probe puts a marker there and empties it again afterwards.
- **`chat-voice.mjs` is imported statically**, unlike read aloud. It loads no page code,
  so the reason for read aloud's lazy import doesn't apply. It is inert without the config
  key.
- **`Jeff` is in the word list and `Control Room` isn't**: the rename test refuses the old
  name in shown strings.

**Verified (in the agent sandbox).**
- **Suites against base 0ce8631.** I compared the failing tests by name. Server: base 3040
  tests with 82 failing, branch 3059 with 84 failing, and the 2 extra failures were mine:
  my word list said "Control Room", and the order of the `createChatRoutes` arguments broke
  the restart's wiring test. After fixing both, the files involved pass, except the 2
  known sandbox failures (the real `say`, the real recover script), which fail at base
  too. In the final full run, 3059 tests ran and the same 82 failed, name for name, as at
  base. The base copy skipped 3 git-ignore tests because it is not a checkout; they run
  and pass in the worktree. Web: base 488 and branch 495 (7 new), none failing. Under
  `TZ=Asia/Tokyo`, the voice, late and upload files pass (53 tests).
- **New tests.** `server/test/chat-voice.test.mjs` has 21 tests (after H1, M1 and L1)
  and `web/test/orbit-voice.test.js` has 7.
- **H1, M1, L1 pass.** 22 more single changes plus a baseline, all 22 caught. They cover
  each new profile rule, the read deny's order and places, the format check's limits and
  its place before the decoder, the probe list, the job's removal, the probe's profile
  and WORK's real path. The suites were run again after the fold (below).
- **M1 on real files.** System `.m4a` files that hold AAC at 22 and 48 kHz pass the format
  check (and then stop at exit 3, no model). An `.m4a` that holds LPCM, and `/etc/hosts`,
  exit 4. Not tried: Safari's fragmented MP4, HE-AAC, more than 2 channels or over
  48 kHz, since the sandbox's `afconvert` and `say` can't encode.
- **Mutation.** 49 single changes plus 2 no-op baselines, all 49 caught. They cover every
  route rule, the job rules, the lead's line, the profile's two denies, the helper's
  no-download rule, the server.mjs wiring, and the page's cap, hidden-stop, merge, send
  and wiring rules. Two checks that were masked by others were removed after the
  pass: `sniffAudio`'s photo check and the store's `audio` type check.
- **Build and lint.** `oxlint` exits 0, and `vite build` to a scratch `--outDir` passes;
  the live `web/dist/index.html` mtime didn't move.
- **Helper.** It compiles (Swift 6, macOS 26 target) into the scratchpad with
  `bin/build-voice-helper --out`. `--check` printed `available: true` and
  `status: unsupported`, with no supported or installed locale, which matches the design's
  probe (the sandbox hides the speech service). Bad arguments exit 2, and a `--file` run
  exits 3 without downloading.

**Not verified.**
- **A real transcription.** Whether the English model is installed, whether `AVAudioFile`
  reads Safari's MediaRecorder MP4, whether the profile lets the engine work, and whether a
  helper started by the LaunchAgent needs a Speech permission it can't be asked for.
  `sandbox-exec` can't nest, so none of this can run inside the agent sandbox.
- **The page in a browser.** There was no headless check (Chrome is refused in the
  sandbox), so the recorder, the strip at 390 px and playback are unseen. The wiring is
  pinned by source tests.
- **Jeff's devices.** The microphone prompt on a home-screen app, the stop when the screen
  locks, and `<audio>` playback through Serve.

**Go-live** (after C&P; Ultron's read is done, with no second read under Jeff's rule, so
step 3's profile check is the proof; each step is Jeff's, in a terminal on the mini):
1. **Build the helper:** `cd ~/Projects/claude-control-room && bin/build-voice-helper`.
2. **Check the model:**
   `tools/voice-helper/build/jos-transcribe --check --locale en-US`. Go by `ready`: only
   `true` means a voice note can be transcribed. `next` says what to do otherwise. If it
   says `--download (with Jeff's OK)`, run
   `tools/voice-helper/build/jos-transcribe --download --locale en-US`
   (Apple's English model, through macOS), then `--check` again until `ready` is `true`.
   **On Jeff's mini (12-18 14:01, before `ready` existed):** `status: supported` with
   `installedLocale: true`. That is **not** ready. A `--file` run goes ahead only on
   `status: installed`, so it would have exited 3 (no model), and step 2's download is
   needed. My best reading is that the English files are on the Mac (installed for
   something else, such as dictation), but not installed or reserved for this
   transcriber. The download then probably finishes quickly, though that is unverified.
3. **Probe the profile, then one real note.** First run
   `node bin/voice-probe.mjs --profile-check`. Every line must be PASS, including both
   controls. This is the proof Ultron's H1 asked for, and a FAIL holds switch-on. Then
   record a short note on the iPhone (Voice Memos, shared as .m4a, is close; a page
   recording is the true test after step 5) and run
   `node bin/voice-probe.mjs <file.m4a>`. It must print `state: done` and the words. If
   it says `no model`, go back to step 2. For `failed` or `unreadable`, run the helper
   without the sandbox
   (`tools/voice-helper/build/jos-transcribe --file <file.m4a> --locale en-US`) to tell
   the profile from the engine, and bring the result back to Pepper.
4. **Config:** add `"voice": true` inside `chat` in `server/config.json`.
5. **Restart the Control Room** (Vision's LaunchAgent), then **build the page**:
   `cd ~/Projects/claude-control-room/web && npm run build`. The log should say
   `voice: notes are on, 8 expected words`.
6. **Jeff's device checks:** the microphone prompt, a 20-second note (its text fills the
   box, the chip plays), Send (the bubble plays and has its mark, and Jarvis's copy
   starts with the voice line), the 5:00 stop, and locking the screen while recording.

**Rollback:** create `~/.local/state/jarvis-os/voice-off` (no restart needed), or remove
`chat.voice` and restart.

**Left for later:** a channel release (Jarvis's repo) to save audio as `.m4a`, not `.bin`,
if Jarvis should ever open the audio; transcribing again from the chip; a 10-note
accuracy check of our names against whisper.cpp (the design's fallback), if Apple misses
them.

**Jeff's 12-18 go-live run: a signal hole, and `--check`'s wording** (built 2026-12-18 on
`pepper/voice-signal`, off main 2749da4, where voice notes landed; staged, not committed;
no restart or web build needed, since only the helper's profile, its `--check` output and
the probe change):
- **What he saw.** The helper built. `--check` printed `status: supported` with
  `installedLocale: true`. `--profile-check` passed every line except
  `signal another process (kill -0): it got through`.
- **The profile.** `(deny signal (target others))` is replaced by `(deny signal)` and
  `(allow signal (target self))`, the forms Apple's own profiles use (I grepped
  `/System/Library/Sandbox/Profiles`). It compiles here (exit 71 at the apply step). I
  don't know why `(target others)` let `kill -0` through. Signal 0 sends nothing, and an
  Apple profile allows `(signal (signal-number 0))` separately "for kill(pid, 0) liveness
  checks", which suggests it is mediated. The probe below settles what matters.
- **The probe.** It now starts a throwaway `/bin/sleep 30` outside the sandbox, sends it
  SIGTERM from inside, waits 0.5 s, and passes only if the sleep is still alive. The
  sleep is killed in `finally`. `kill -0` on the probe's own process stays as an `INFO`
  line (got through or refused), which is never counted.
- **`--check`** now prints `ready` (true only on `installed`) and `next` (`none`,
  `--download (with Jeff's OK)`, `wait, then --check again` or
  `unsupported on this Mac`). Step 2 above goes by `ready`.
- **Verified.** 9 single changes plus a baseline, all 9 caught: the signal rules, the
  probe's SIGTERM, its wait and its cleanup, the info line, and `ready` on `supported`.
  Suites against base 2749da4: server 3061 tests with the same 82 failures, name for name; web 495, none failing. Not verified: the profile on the mini. Jeff reruns step 1's
  build (the helper changed), step 2, then step 3's `--profile-check`, which must show
  the SIGTERM line PASS.

## 136. Jeff's first voice note said "no model" though his Terminal's check said ready: a note's run now reserves the English model for itself, and the log says Apple's state (board 0b4ca0a2; built 2026-12-21 off main 36a32c0 as a patch, branch `pepper/voice-nomodel-1221` to be made by Jarvis; a helper rebuild takes the fix live, a restart the log lines, no web build)

**What happened.** 2026-12-21 21:01:39Z the log said `voice: a note from Jeff's iPhone could
not be transcribed (no model)`: the helper's exit 3, `status` not `installed`. The page then
sent the raw `.m4a`. On 12-18 Jeff's `--download` and `--check` in Terminal had said ready;
no note had run through the server before today.

**What I found (read on the mini, no engine run: the agent sandbox can't run sandbox-exec
or the speech service).**
- The model was not purged: the English ASR asset is still in
  `/System/Library/AssetsV2/com_apple_MobileAsset_UAF_Speech_AutomaticSpeechRecognition/`.
- macOS keeps reservations per app:
  `~/Library/Preferences/com.apple.speech.localspeechrecognition.plist` holds
  `AssetInventoryAllocatedLocales/<app>` lists, one for `com.apple.AppStore` and one for
  `local.jarvisos.jos-transcribe` (written 12-18 15:28, by Jeff's `--download`). That is why
  12-18's first `--check` said `supported` with the locale on the Mac: installed for
  another app, not reserved for this one.
- The app name is the Info.plist's bundle id, not the code signature's (the linker's
  ad-hoc identifier is the build's temp name, `.jos-transcribe.<pid>`). So how the
  speech service names its caller decides whether it sees that reservation.
- **Most likely cause:** run as the server runs it (sandbox-exec, the profile, an empty
  environment, under launchd), the service does not name the helper
  `local.jarvisos.jos-transcribe`, so it finds no reservation and answers `supported`.
  The profile denies the Launch Services lookup (`com.apple.coreservices.launchservicesd`),
  one way a framework learns the app's bundle id. **Not proven:** the status word was not
  logged, and I could not run the helper the server's way.

**The fix (server + helper, no page change).**
- `transcribe.swift`: a `--file` run that finds `supported` with the English files on the
  Mac reserves the locale (`AssetInventory.reserve`, which downloads nothing) and asks
  again, so the reservation is made under whatever name this launch has. Exit 3 now writes
  one fixed stderr line: `no model: status=… onMac=… reserved=… reserveNow=no|yes|refused`.
  `--check` also prints `reserved`.
- `chat-voice.mjs`: a failure keeps the helper's stderr; on `no model` the log line adds
  that line in words (`modelWords`, which reads only the exact fixed line). New `check()`
  runs `--check` exactly as a note runs; `parseCheck`, `checkLine`.
- `server.mjs`: at each start with voice notes on, one line says whether the model is
  ready for the helper under its sandbox.
- `bin/voice-probe.mjs --check`: the bare check beside the server-style check.

**Checked.** `chat-voice.test.mjs` 23/23 (2 new tests, 3 widened); server suite 3063
tests, 82 failing, the same sandbox-only classes as 12-18's base (sips, say, passkey and
pairing files, feed owner checks, real ps), none in voice. The helper compiles with the
Tools' `swiftc` to a scratch folder (so `AssetInventory.reservedLocales` exists); its
`--check` in the agent sandbox says `unsupported`, as expected there. **Not checked:** a
real note, and whether a reservation from inside the profile is allowed. If it is
refused, the log now says `reserving them was refused`, and the next step is to allow the
Launch Services lookup in the profile (Ultron reads that first).

**Go-live (after C&P).** The reservation is in the helper, which the server starts fresh
for each note, so the rebuild alone puts it live; the log words and the start's line wait
for the next restart.
1. Jeff, at the mini: `cd ~/Projects/claude-control-room && bin/build-voice-helper`
2. Optional, reads only: `node bin/voice-probe.mjs --check` (both checks side by side).
3. One voice note from the phone. The log should say `transcribed`; until a restart a
   failure still reads only `(no model)`.
4. At the next restart: read the start's `voice: the speech model …` line.

## 137. The Now chip says when a build or review is stopped on your OK: "1 build, waiting on your OK 40 min", amber (board 4a8037e0, JarvisOS 1, the home screen; built 2026-12-21 off main ffbe55d as a patch; page only, a web build takes it live)

**Why.** §129 put the builds and reviews in the band's Now chip, but a build sitting on an
approval card still read "1 build", green, as on the 12-13 and 12-18 nights. The Now tab
already marked that row "waiting on your OK" (board c096fc21); the band, which Jeff sees
first, did not.

**What it does (page only, `web/`).**
- The chip: "1 build, waiting on your OK 40 min"; "2 builds, both waiting on your OK
  40 min"; "3 builds, 1 review, all waiting …"; "2 builds, 1 review, 1 waiting on your OK
  40 min". The time is the oldest card's among the builds and reviews. The chip's dot turns
  amber (`warn`); a lead that is down still reads red.
- The details' Running row names who is held: "building: Quill (waiting on your OK
  1 h 05 min), Forge · reviewing: Judge", amber dot and amber state words.
- Only builds and reviews count. A card on a helper's run, the lead's own card (no row) or a
  run that left changes nothing here; the Now tab's note and Needs you still show those.
- How: `nowFromPayload` passes `okWaits(payload)` (the Now tab's list) to `nowChip`;
  `runKinds(live, roster, waits)` adds `held` (counts, oldest `since`, per agent) by matching
  a wait's `row` to the run's `id`, as `liveRows` does; `heldWords`, `kindLine(k, now)`,
  `runningRow(chip, now)`; `orbit.css` gets `.o-tone-warn` for the dot and the row's state.

**Works on any server.** A server without `approvalWaits` (or with waits that carry no
`row`) holds nothing, and one without kinds shows no builds piece at all: the band reads
as before. The Now tab's subtitle is unchanged.

**Checked.** Web 501/501 in local time and in `TZ=Asia/Tokyo` (ffbe55d: 495/495; 6 new
tests in `orbit-live.test.js` and `orbit-now.test.js`, two exact-shape asserts widened for
`held`); 30/30 mutants caught (28 + 2 no-op baselines) over the matching, the oldest-card
choice, the words, the tone order, the payload wiring and the CSS; oxlint clean; `vite
build` to a scratch `--outDir`. Server suite 3063 tests, 82 failing, the sandbox-only
count of today's base (no server file changed). **Not checked:** a headless look, Safari,
real devices, and a live build on a card.

**Go-live:** C&P, then a web build (`cd ~/Projects/claude-control-room/web && npm run
build`). No restart.

**Open:** whether the chip should also say the target ("1 of 2 builds") is still Jeff's
and Jarvis's call (§129).

## 138. The open approval card, with Deny and Allow, on the home screen (board 4a8037e0, JarvisOS 1; built 2026-12-21 off main edb0013 with §139, one commit; a web build and a restart take it live)

**Why.** An approval card is what stops work until Jeff acts, and the home screen only
described it: its one button was "Answer in Discord". Jeff wants one place for everything.
Plan: `~/.local/state/jarvis/designs/2026-12-21-home-approval-card.md`, Part A.

**What it does.** README, "The open approval card on the Overview", has the states and
rules. In short: Needs you shows the chat's first open card between the tiles and the list,
with the Chat tab's own checks (approver mark, second tap for Allow, hash of the shown copy,
409 redraw), read by polling the status route and never by the stream.

**Where it departs from the plan, and why.**
- A card's wait is matched by the card's own time, not by counting: a card the page can only
  deny comes in `approvalWaits` as `chat: false`, so counts would show it twice. The server
  sends that time with each wait (`cardSince`), and the match leaves the list and its words
  ("Quill is waiting on an approval card (Bash, in …)") head the card.
- A card that stops being the first open one is shown closed for 3 seconds before the next
  comes up, and a new card takes no tap for 1 second (`hold` on `PermissionCard`; the Chat
  tab passes none).
- Every 5 seconds only while a card is open or a wait has `chat: true`: a prompt at a
  terminal is nothing this page can answer. A change in the waits is read at once.
- The card shows under every tile filter, and while the board is loading or can't be read.
- An answered card's wait comes back to the list after a minute if it is still there.

**Ultron's read (12-21: 1 M, 3 L), fixed here.**
- M1: the wait was matched by the nearest time within two minutes. With two prompts seconds
  apart that could put another agent's name on the card, take his prompt out of the list,
  and say "Nothing is waiting on you" for up to a minute. Now `cardSince` only, with the
  card open and after the answer. No match, or two in the same millisecond: nothing hidden,
  nobody named.
- L1: a dismissed card the server lists as open shows again (it hid the ones behind it).
- L2: the closed line says only what the page knows, and "Nothing is waiting on you" is not
  said while the server counts an open request (`stillOpen`). For those few seconds the
  list is blank, with no words of its own.
- L3: a space lost in `orbit.css`.

**Checked.** §138 and §139 together: web 534/534 in local time and in `TZ=Asia/Tokyo`
(edb0013: 501/501); server numbers in §139. Mutants: 43 of 44 on the first build (the last
one a no-op), then 31 of 31 on Ultron's fixes. oxlint clean; `vite build` to a scratch
folder. In a headless Chrome over a scratch server (the real chat routes, gate and
dashboard handler, invented data): phone and iPad widths, light and dark, Allow in two taps,
Deny, two cards, another agent's prompt beside the open card, an answer from another device, a failed check, a device with no mark, an
unpaired one, and that the Overview never asks for the stream. **Not checked:** Safari, a
real iPhone, and a live card from Claude Code.

**The headless recipe that works in the agents' sandbox:** playwright's own
`chromium_headless_shell` with `--single-process --no-zygote --in-process-gpu
--disable-gpu`; one browser per page, because closing a context ends that process.

**Go-live:** C&P, then a web build (`cd ~/Projects/claude-control-room/web && npm run
build`), then §139's restart. Between the two the server sends no `cardSince`, so an open
card counts twice and names nobody.

## 139. "Claude usage readings have stopped": an alert, one push and an amber line (board 4a8037e0; built 2026-12-21 with §138, one commit; server and page, so a restart and a web build)

**Why.** Claude Code 2.1.354 changed `/usage`'s words on 12-21. The reader threw on every
poll, the page's numbers froze from 17:10 to 17:33, and nobody was told. The reader is fixed
(b8111bc, edb0013); this is so the next freeze says so. Plan, Part B:
`~/.local/state/jarvis/designs/2026-12-21-home-approval-card.md`.

**What it does.** README, "The usage readings have stopped". In short: the second failed
poll in a row raises `usage:not-read` on the strip and in Needs you and pushes one fixed
line to the devices, ntfy and #pepper; the Usage panel says "Not updating. Last reading …"
in amber and dims the rings. On 12-21 it would have told Jeff at about 17:20.

**Where it departs from the plan, and why.**
- A cap: one push in two hours, four in 24, put off and not dropped. The plan pushed once
  an outage with no other limit, so a reader that fails twice and recovers all day could
  have pushed 96 times.
- Its own push Topic, `jos-no-usage`: under the limit warnings' it could have replaced an
  undelivered "session at 95%" on a phone that was off.
- A session whose reset has passed shows no countdown either ("no current reading").

**A bug found on the way, fixed here.** `server.mjs` passed the notifier's device push only
the words (`limitPush = body => …`), so a later try "for the devices it missed" (README,
Limit warnings) went to every device: a limit warning that missed one phone could ring the
others up to three more times. It passes the device list now; a source test holds it.

**Ultron's read (12-21: 2 L), fixed here.**
- L4: a reader that hangs raised no alert. The 120 s limit sent SIGTERM only, and one that
  ignored it kept the poll "running", so no later poll started and nothing counted as
  failed. SIGKILL now follows, 60 s after the SIGTERM. Not SIGKILL first (round 2 had that;
  his M1b): the run shares the machine's Claude sign-in, and a kill during a renewal can
  sign every `claude` out (claude-code issue 102265).
- L5: the log line for a push that missed a device says "a usage push", since it is no
  longer only limit warnings.

**Checked.** Server 3081 tests, 81 failing, the same 81 by name as edb0013 (3065 tests; the
sandbox-only failures). A test in neither count, discord-switch-watch's "a change while its
alert is still going", fails on some runs on edb0013 too: it waits a fixed 100 turns for a
file write. Web: §138's count. 52 of 52 mutants caught on the first build. oxlint clean, scratch `vite build`. Headless Chrome over a scratch server at phone
and iPad widths, light and dark: the strip, the card, the amber line, a passed reset, no
reading since a start, and all of it gone at the next good reading. **Not checked:** a real
push to a phone (the encryption, words and Topic are tested against a fake push service),
and a real failing `/usage`.

**Go-live:** C&P with §138, a web build, and one restart of the server. The page's amber
line needs only the build; the alert and the push need the restart.

**Open:** the lead gets no event for this alert, and nothing is pushed when the readings
come back.

## 140. Waiting post drafts in Needs you (board 73fbf9a2, "single pane" 1; built 2026-12-21 off main 40b7431 on `pepper/single-pane-1221`, with §141 on top; off until config has `reviewQueue`)

Don's drafts that wait on the LinkedIn review page now show on the home screen, whole, with
one button to that page. How it works: README, "Post drafts in Needs you".

**Choices.**
- **No Approve in JarvisOS.** Publishing stays behind the review page's sign-in, nonce and
  timed buttons. The page has one GET and no write.
- **The file formats are the other project's, copied by hand** (its `lib/drafts.mjs` and
  review page, read 2026-12-21). If it renames `state: "pending"`, the `pending/` or `held/`
  folder, or moves the text out of `text`, drafts turn into "N draft files couldn't be read
  here" (or, for a renamed folder, "Couldn't check the drafts"), never into "nothing waits".
- **The date is the id,** which is a day for every scheduled draft; the "[hold until …]" note
  at the end of a title is dropped, since the card says the date.
- **Drafts sit after heal cards and before Due soon.** The board's own asks run to dozens and
  only nine cards show, so further down a dated draft would be behind "Show all".

**Checked.** Numbers for both parts are in §141. Headless Chrome over the real reader and
route, with an invented folder, at phone and iPad widths, light and dark: closed, open, held,
a dry run, markup in the text, answered on the review page, a failed read, a torn file, no
folder, off, and an unpaired browser. **Not checked:** a real iPhone, where the button opens
the review page (inside the installed app or in Safari), and whether its sign-in is asked for.

**Go-live:** C&P, the `reviewQueue` block in `server/config.json`, a web build and a restart.
Then the board's own "approve the posts" items count the same draft a second time (board
4b0d7ed0); close or reword those.

## 141. One ping, not two, once Discord is off (board 30c7d80c, retire Discord's step 1; built 2026-12-21 on top of §140, same branch; changes nothing until `discord-feeds-off` exists)

With the switch on, every `sendAlert` also pushes to every device, so an approval or a limit
warning that had already rung the phone rang it again minutes later. Jeff said on 12-21 to stop
the second one. How it works: README, "One ping, not two" under The Discord switch.

**Where it departs from the plan, and why.**
- **An open card is not enough; its push must have landed on every device.** The plan reused
  `hasCardFor`, which only asks whether a card is open. A card whose push Apple refused would
  then have silenced the one alert that could still reach him.
- **Every ask needs its own card.** `hasCardFor` looks at the oldest ask only.
- **A limit warning is covered when it missed no device,** not when it reached one: the iPad
  taking it at home says nothing about the phone.
- **The approvals notice compares more than the mode.** Rules, hidden characters and the kill
  file are what it says, so a change in any of them pushes.
- **That notice moved after the push service is made.** It went before, when no device could be
  reached, so with the switch on a changed mode would have reached no device at all.

**Known, and left.** The live hooks send no `PermissionRequest`, so every live wait is the
"names no tool" kind, matched by the card it opened with. If a second prompt that never got a
card waits in the same session meanwhile, the one alert for that session stays covered by the
first card; today's single alert says no more. ntfy still gets every covered alert, which
matters only if this server is ever given a topic. A #pepper post the board token's push `kept`
is a new word on its marker: a server from before this reads that marker as not its own and
pushes that removal once more, whole, after a rollback.

**The limit push refused with a 400 (the log, 2026-12-16 08:15Z):** not open. The Topic was
`jos-limit`, 9 characters, and Apple refused every push that carried it. §113 made it
`jos-at-limit` that day; since then a limit warning went to 2 of 2 devices three times on
12-18, and no push has been refused. "The readings have stopped" uses `jos-no-usage`, 12
characters, held to the same length rule by the same test, so it can't hit it.

**Checked (§140 and §141 together).** Server 3125 tests, 81 failing, the same 81 by name as main
40b7431 (3083 tests; the sandbox-only failures); §140 alone 3104. Web 548/548 in local time and in
`TZ=Asia/Tokyo` (40b7431: 534). Mutants: every one that changes behaviour is caught, 85 for §140
and 47 for §141; two that only remove a second check of the same thing survive. **Not checked:**
a real push to a phone, and the whole thing with the switch really on.

**Go-live:** with §140, one restart. No web build of its own. The first start after it pushes the
approvals notice only if the switch is already on. **Next:** retire Discord's step 2, the channel
release.

## 142. The Control Room's side of moving every alert into JarvisOS: a push route for other projects' alerts, `pushed` on the approval waits, approval and limit pushes kept 6 hours, and Ultron's four lows on §141 (boards 9d5a7f83, d7138927, 6e5e7858, 30c7d80c; built 2026-12-21 on `pepper/alert-route-1221`, off main 7c22d6f; merged as main f2b5be4, live since 22:20 ET on 2026-12-21; the counting waits for the iPhone's id in config, `push.countedDevices`)

The contract is the jarvis repo's `docs/job-alerts.md`, "The Control Room's side". How it works:
README, "Project alerts", and `pushed` under the answer watch.

**What changed.**
- **M1.** An approval, its reminder and re-send, and a limit warning are now kept 6 hours for a
  device that is away, as the alert they can stand in for is. They were kept 1. This has to be
  live before Discord is switched off.
- **`POST /api/ingest/project-alert`,** on the ingest socket only, with its own limits.
- **`pushed`** in `approval-waits.json`: a counted device took a push that was queued while that
  card was open. The file stays version 1.
- **L1.** Approvals switched off, with a notice that reached nobody, are told again at each start.
  **L2.** The start no longer waits for that notice. **L3.** Under the guarded rules a changed
  allowlist is a change, and the notice says so. **L4.** A draft's card says how many hidden
  characters its text has.

**Where it departs from the contract, and why.**
- **Limits and duplicates count a push that any device took,** not only a counted one. Otherwise,
  with no list in config, nothing would ever be a duplicate or use a slot, and one alert retried
  in a loop would ring the phone every time. `reached` still counts only the listed devices, so
  the caller's ntfy goes just the same.
- **The tag is `jos-project-` and a hash of the source and the ref,** not the ref itself, which is
  a hash of the words alone: two agents with the same words would have replaced each other. It has
  the shape the contract gives.

**The device id: the iPhone's only, never the iPad's** (once, and again after the iPhone is paired
again). One counted device is enough to say he was reached, so with the iPad listed too, an iPad
at home would hold back ntfy while the phone in his pocket got nothing (Ultron's 12-21 M1; this
section first said both). Since §183 the owner taps **Count this iPhone** in Chat's settings, and
no terminal is needed. The other way still works: `bin/chat-pair --devices`, and the iPhone's id in
`server/config.json`: `"push": { "subject": "…", "countedDevices": ["<id>"] }`, then a restart.
After the restart the log says `push: 1 of 2 devices with notifications on are counted`, which is
right. Until then it says 0 of 2, every count is 0 and ntfy always goes, which is the safe side.

**Ultron's read (GO, 0H/1M/3L), fixed with §143.** M1 is above. **L1:** a push that hangs held its
slot for a day; after 2 minutes without an answer it stops counting against the limits, and counts
again if a device took it after all. **L3:** a note on file from before `lists` read as if nobody
had ever been told anything, so approvals switched off with a notice that reached nobody were not
told again; now only `lists` is unknown, which is a change.

**Expect once:** the first start with this code sends the approvals notice as a change, since the
last one told has no `lists` field.

**Checked.** Server 3152 tests, 81 failing, all of them among the 82 that
fail on main 7c22d6f (3125 tests; the sandbox-only failures, and one known flake that passed). Web 550/550 in local time and in `TZ=Asia/Tokyo` (7c22d6f: 548). A scratch
web build, and the headless check of the draft cards. Mutants all caught: 73 in the server, 7 in
the page. **Not checked:** a real push to a phone or iPad (the tag, the tap to the Feed, six hours
away), the live socket, the real `bin/job-alert` and `prompt-wait` against it, and `server.mjs`
itself, whose wiring is held by tests that read its source.

**Left to do:** the iPhone's id in config and a restart. Then the jarvis half, then Discord's
switch. **Next:** retire ntfy after its two weeks alongside.

## 143. Files in the Feed tab: the agents' plans, reports and notes, read from a phone or an iPad (board 7584596d, "single pane" 2; built 2026-12-21, now on `pepper/papers-1221b` off main f2b5be4; off until config has `papers`; a restart and a web build take it live)

How it works: README, "Files in the Feed tab". The plan was "Build 2" of the 12-21 single-pane
design.

**Choices, and where it departs from the plan.**
- **256 KB a file, not 64.** A long report is the kind most worth reading away from the desk, and
  the page draws one that size without trouble.
- **One list, newest first over all folders,** with buttons to pick one, as the Posts have for the
  agents. By folder first, the newest report could sit under a hundred plans.
- **Each file has an address** (`#feed/files/<id>`), so the system's Back works, and a link to a
  plan can be sent in the chat.
- **The file rule is one module now** (`own-file.mjs`). The Feed and the review queue use it too;
  their tests pass unchanged.
- **Headings, rules and quotes are drawn too, not only tables.** The chat's parser shows a heading
  as a bold line and a quote as its marks, which is hard to follow in a long report. The parser
  itself is untouched.
- **The age is when the file last changed,** so a plan that is touched again comes back to the top.

**Ultron's read (GO, 0H/1M/2L), fixed the same day.**
- **M1:** a table's short rows were padded to the header's width with no limit, so 5 KB could ask
  for a million cells. Past 40 columns or 5,000 cells a table is now its own text. Two more limits
  he didn't ask for close the same hole: 20,000 cells over a whole file (460 tables just under
  the limit fit in 256 KB), and the header's words times the rows (a phone's cards say the header
  again in every row).
- **L1:** files are checked for every shape `jarvis/secrets.py` knows. Only files: in the chat a
  false alarm would refuse a reply. A Discord bot token must start with M, N or O, which every
  real one does, so a dotted file name isn't taken for one.
- **L2:** an opened file with hidden characters says how many under its title, counted as a post
  draft's are (`hiddenIn`, now in `hidden-chars.mjs`).

**Known, and left.** A password in plain words would be shown, and a file that quotes an ntfy
address with a made-up topic is withheld. A swipe or a tap on the Feed tab goes back to Posts, not to the open file. There
is no unread mark, no search, and nothing under a folder's top level.

**Checked.** Server 3140 tests, 81 failing, the same 81 by name as main 7c22d6f (3125 tests; the
sandbox-only failures). With the temp folder at one that passes the folder rule, the Feed's, the
review queue's and the Files' own 72 all pass. Web 562/562 in local time and in
`TZ=Asia/Tokyo` (7c22d6f: 548). Mutants: 72 of 75 caught; the three left only remove a second check
of the same thing. Headless Chrome over the real reader and route with invented folders, at 320,
390 and 820 px, light and dark, with a long report and a wide table: 137 checks. **Not checked:** a
real iPhone or iPad (Safari's own Back swipe most of all), the real folders, and `server.mjs`
itself, whose wiring is held by a test that reads its source.

**Go-live:** C&P, the `papers` block in config, a web build and one restart.

## 144. This morning on the Overview (board 5afa1e99, "single pane" 3; built 2026-12-21, now on `pepper/papers-1221b` on top of §143; page only, a web build takes it live)

How it works: README, "This morning". The plan was "Build 3" of the 12-21 single-pane design.

**Where it departs from the plan, and why.**
- **New means first listed in this brief, not "within a day".** An item listed yesterday was in
  yesterday's brief, so he has read it. (Since §146 the routine keeps one record for briefs and
  digests, so a digest's new items are new since Friday's brief too.)
- **The updates share one line.** They stay for weeks, and as three lines they would take three of
  the five every day.
- **A digest's first line must sit under "Week ahead".** The leftover progress text above it never
  stands in for it.

**Known, and left.** It reads the routine's wording. All 28 briefs and digests in the feed log
(11-12 to 12-21) parse. In the reader a brief is titled "Morning brief, Mon Dec 21" (§143's
names, for any file whose name ends in a day). Read is kept per device, so the iPad shows a brief that was read on the phone. A device
many time zones away can have another date than the mini, and then shows no new items.

**Checked, with §143's fixes.** Server 3143 tests, 81 failing, the same 81 by name as main
7c22d6f (3125 tests; the sandbox-only failures); with a temp folder that passes the folder rule,
the Files', the Feed's and the review queue's 75 all pass. Web 579/579 in local time and in
`TZ=Asia/Tokyo` (7c22d6f: 548). Mutants: 63 of 63 caught. Headless Chrome at 320, 390 and 820 px,
light and dark: 102 checks for the card and the big table, and §143's 137 again. **Not checked:** a
real iPhone or iPad, and the wider secret check on the real folders.

**Checked again on main f2b5be4,** with §142's M1, L1 and L3 and the reader's L2 and titles. Server
3173 tests, 81 failing, the same 81 by name as f2b5be4 (3152 tests); the Files', the Feed's and the
review queue's 77 all pass with a temp folder that passes the folder rule. Web 582/582 in local
time and in `TZ=Asia/Tokyo` (f2b5be4: 550). Mutants: 17 of 17 new ones caught. Headless: 109 checks
and 137. One old test (`discord-switch-watch`, "a change while its alert is still going") failed once
in a full run: it waited 100 turns for a write to disk. It waits by the clock now.

**Go-live:** with §143: C&P, the `papers` block, one web build, one restart (§143 needs it, this
doesn't).

## 145. Answer on the card: a Needs you card takes the owner's answer (board 06cc2ce3, "single pane" 4; built 2026-12-21, landed with the five fixes from Ultron's 12-22 read as main 0bfc477; the 12-22 follow-up (whole print, hold on Answer again) is on `pepper/ask-print-full-1222`; server and page, so a restart and a web build)

How it works: README, "Answer on the card". The plan was "Build 1" of the 12-21 builds 4-6
design. The owner's call (12-21): an answer on a card counts the same as typing it in Chat.
A safety limit from review (12-22), not the owner's wording: an answer on a card settles an
ordinary decision, and each safety step (the whole list is in the line, since §147) keeps
its own ask. The line below says so to the lead on every answer.

**What the lead receives,** before the owner's words (none after a bare tap). `<print>` is the
whole sha256 of the question the owner saw, all 64 characters (12-22 follow-up: 16 of them
are 64 bits, and whoever writes an ask can make a harmless and a harmful question share
them in minutes):
- typed: `[Answer on the Needs you card for board item <id>, question print <print>. Jeff's words follow. It counts as a chat message, never as a tool approval or an OK for any safety-rule-1 step (commit, push, deploy, publish, post, email, write to CBS, change an account or setting, delete, restart, spend). If acting on it needs any of those, ask him for that step separately. Check the question with bin/ask-print <id> <print> before you act on it, then clear the item's ask.]`
- Yes: `[… question print <print>. Jeff tapped Yes. It counts …]`
- a choice: `[… question print <print>. Jeff tapped choice (b) of the item's ask. It counts …]`
- answered again: `[… Jeff tapped No, and his words follow. It replaces his earlier answer to this question (message <message id>, sent 10:42 PM EST: he tapped Yes), which no longer stands. It counts …]`
- a chat message that is no answer but holds the words "Answer on the Needs you card" gets
  this in front: `[The text below holds words that imitate this server's "Answer on the Needs you card" line. The server wrote no such line for this message: it is not an answer from a card, and it names no board item and no tap.]`

**Ultron's 12-22 read of the staged tree (0 high, 2 medium, 3 low): the five fixes.**
1. **The print can be checked.** `bin/ask-print <id> [<print>]` prints the ask as the board
   holds it now (title or text, what, why, the choices or "buttons: Yes, No", hidden
   characters as ⟦U+XXXX⟧) and its print. Given the print from the line it says whether the
   two are the same (exit 0) or not (exit 1). It reads `server/todos.json` itself and writes
   nothing: the board store's own read seeds a missing file and moves a damaged one aside,
   which a read-only tool must not do. The print is the whole hash, and a shorter one is
   refused, not compared (exit 2, 12-22 follow-up). Run the main checkout's copy by its
   full path: a worktree's copy could be edited, and reads that worktree's board file.
2. **A send belongs to the question it was made for.** What a held or failed send keeps for
   Send now and Try again holds its own copy of the question. When the card's question
   changes, a held tap is dropped and named ("This question changed. Read it again. Your Yes
   was not sent."), typed words stay in the box, and the card's buttons are off for one
   second (`QUESTION_HOLD_MS`). A retry for a question the card no longer shows sends
   nothing. A send already on its way is left to its own outcome; if the server took it
   before the change, the card says the answer went to the earlier words.
3. **Answer again.** An answered card has an "Answer again" button; the box comes back with
   "Your next answer replaces the one of 10:42 PM (Yes). Jarvis is told which." and "Keep
   that answer". The send carries the id of the answer it replaces; the server takes it only
   if that is the answer that stands now (else 409 with the newest), and writes the replaced
   answer's id, time and tap into the new line from its own record. A plain second answer is
   still refused. The buttons Answer again brings back wait the same one second (12-22
   follow-up), so the second tap of a double tap on it replaces nothing.
4. **Yes and No only where no choices are listed.** A card whose ask lists (a), (b)… shows
   those and Send. `choiceOffered` refuses `yes` and `no` for such an ask, and a letter for
   an ask that lists none, whatever a page sends.
5. **Imitation and hidden characters.** `leadText` puts the note above in front of an
   owner's chat message whose text holds the line's opening words (letters only, case and
   spacing ignored, full-width forms folded) without a valid `about`; a real answer whose
   typed words do the same gets a second note after the real line. The card says "This
   question has N hidden characters" from the server's count (`hiddenIn` over the title or
   text, what and why; `hidden` in `GET /api/answers`). The board store already refuses such
   characters in a title, `ask.what` and `ask.why` on every save, so the count is for an
   untitled item's text and for a board file written past the store.

**The 12-22 follow-up, after 0bfc477** (on `pepper/ask-print-full-1222`; server and page, so
it goes live with a web build and a restart after its own C&P):
- **The print is the whole hash.** The line and `bin/ask-print` carried 16 characters, which
  is 64 bits: whoever writes an ask can find a harmless and a harmful question that share
  them in minutes, show one and swap in the other. Both now carry all 64 (`PRINT_SHOWN`),
  `bin/ask-print` refuses a shorter print with exit 2 and says why, and it compares the
  whole of what it is given.
- **Answer again waits a second.** `again()` starts the same hold as a changed question, so
  the buttons it brings back under the finger take no tap for `QUESTION_HOLD_MS`. "Keep
  that answer" is not held.
- **Where the ban comes from.** The notes credited the owner with "never an OK to commit,
  push, deploy…". His call was only that an answer counts like a chat message; the ban is a
  safety limit from review. Reworded here, in the README and in `answers.mjs`.
- **Checked.** Server 3195 tests, 81 failing in the sandbox, the same 81 by name as 0bfc477;
  the answers file's 22 pass in local time, `TZ=Asia/Tokyo` and umask 077. Web 611/611 in
  both time zones. Mutants: 23 on the new lines, 22 caught at first; the one that survived
  compared only the first 16 characters of a 64-character print, and now has a test.
  Headless 113 checks. Not checked: a real thumb's double tap on an iPhone, and the live
  server.

**Where it departs from the plan, and why.**
- **`sendBody` in `chat.js` is not edited.** `answerBody` wraps it, so the chat's own send
  can't grow an `about` by mistake. The requests are in a small `answersApi.js`.
- **The approval cards' `shown` check is not reused, only its idea.** Nothing here imports or
  calls the approvals code, so an answer can't come near a verdict; a source test holds that.
- **The fingerprint is the card as shown, not the whole item:** the id, the kind, what to do,
  why, and the title (or the whole text of an item with no title). Detail an agent adds under
  a title does not refuse an answer; a change to anything he read does.
- **One answer per question, unless he taps Answer again** (fix 3 above). A second tap or a
  second device gets the first answer back. That is what makes "a double tap or two devices
  send one answer" true on the server, not only on the page. A rewritten ask is a new question.
- **A tap stores a message with no text.** The token is in `meta.about.choice`; the Chat tab
  shows the bubble as "Yes", "No" or "(b)", marked "answered a card" ("answered a card
  again" for one that replaced another).
- **A `decide` card has its listed choices, or Yes and No when it lists none** (fix 4 above).
  A `do` card has the box alone, even if its words hold "(a)".
- **An answered card stays in the Needs you count** until the lead clears the ask: it is
  still open, and the count would otherwise move without the board moving.
- **`useBoard` gained `reload`,** so a "question changed" refusal shows the new question at
  once, not at the next poll.
- **The lead's line says more than the plan:** that it is never a tool approval or an OK
  for a safety step (a safety limit from the 12-22 review: those keep their own ask), to check the question with `bin/ask-print`, and
  to clear the item's ask after acting. The last is the only thing that ends "waiting for
  Jarvis".

**Known, and left.**
- **A letter means what the ask says when the lead reads it.** An agent that rewrites the ask
  after the tap changes what (b) points at. `bin/ask-print <id> <print>` now shows that: the
  print differs, exit 1. The line does not carry the choice's label (board text in the
  lead's copy), so the check is the lead's to run.
- **The imitation note is loose and not complete.** Any chat message of the owner's with
  those five words in a row gets it, a quote included. A letter from another script that only
  looks like a Latin one is not caught.
- **The hold is for a question that changes on a card already shown.** A card that appears
  for the first time, or moves on the page, is not held.
- **The lead has to clear the ask.** Until his own rules say so, only the line tells him.
- **No push to the other devices** when one answers: they see it at their next look (30 s).
- **Page newer than server** (a web build before the restart): `/api/answers` is a 404, so
  the cards are as before, with one console line.

**Checked.** Server 3190 tests, 81 failing, the same 81 by name as f2b5be4 (3152 tests; that
run failed 82, the 81 plus the `discord-switch-watch` timing test §144 fixed); the new file's 17
pass in local time and `TZ=Asia/Tokyo`. Web 602/602 in both (with §143-§144: 582). Mutants:
server 47 of 47 caught, page 50 caught and one equivalent whose line was removed; they found
two tests that passed for another reason (a blank ask, the text-only rule), now fixed. Lint
clean on the new and changed files. Headless Chrome at 320, 390 and 820 px, light and dark, two
devices, 88 checks: the box and buttons inside the screen and at least 44 px tall, 4.5:1 on the
plain and the due-today card, a hostile title and ask drawn as characters, a typed send, a
double tap on a choice, the second device told and its words kept, a changed and a finished
item, queued while the lead's channel is down, the Chat bubble.

**Checked after the five fixes (12-22).** Server 3195 tests, 81 failing in the sandbox, the
same 81 by name as the staged tree (3190 tests); the answers file's 22 pass. Web 610/610 in
local time and `TZ=Asia/Tokyo` (28 in the answers file). Mutants: server and `bin/ask-print`
62, of which 58 caught at first; one of the four was a line that did nothing (removed) and
three got tests; page 68, of which 64 caught at first, three got tests and one is
equivalent (the hash of the pending copy and of the card's question are the same string by
then). Lint clean. Headless, 111 checks: no Yes or No on a card with choices and a forced Yes
refused with 400, the hidden-character line at three sizes in light and dark, the one-second
hold after a changed question, "Your Yes was not sent.", Answer again with Keep that answer,
the line that names the replaced answer, "answered a card again" in Chat. **Not checked:** a
real iPhone or iPad (the keyboard over the box, dictation into it, Safari, whether one second
is the right hold for a thumb), the live server, `bin/ask-print` on a real open ask (run
against the live board file with an invented id it read the file and found no such item),
and a real lead reading the line.

**Go-live:** landed 0bfc477 (2026-12-22); to go live, one web build and one restart (either order; until the
restart the cards are as before). No config, no channel release.

## 146. The This morning card reads the short brief and digest, and nine follow-ups on it and the Files reader (board bdc6d26d; built 2026-12-22 on `pepper/morning-lows-1222`, off main ad3f6a9; page only but for one comment, a web build takes it live. To land before the jarvis release with the short brief)

Since jarvis a3f98ca the routine's code prints every line of the brief and the digest, shows at
most a set number of board items and counts the rest on one line: "- 80 more waiting on you, on the
board: 22 P1, 58 lower; 1 new today". README, "This morning", has the rules.

- **The count line:** the old card called it one more line and said "Nothing new" on a day when the
  only new item was in it. Its items are now said apart, with how many are new. "Nothing new today"
  needs all three places to say so, and is left out when the board couldn't be read, the post failed
  its own check, or the line says "new" in words the card can't read.
- **New is "today", in both kinds.** The routine keeps the day an item was first listed in one
  file for briefs and digests, so "since last week's digest" was wrong.
- **First line:** "Couldn't tell how the jobs ran." is one now, so the fixes still show; it had
  left the link alone. "All quiet, 23 of 25 jobs ran clean" gets the marked edge.
- **Rows:** all of "Needs fixing" is a fix; an update is one only in the routine's own words; a
  digest's rows are from "Week ahead" alone; "Couldn't work out …" is a fix wherever it stands.
- **Missing parts:** both one-run lines ("Claude's news and post ideas are missing today (…)",
  "Claude's short sentences on what to do are missing today (…)"), the line for both, and "This
  failed its own check (…)" show above the five rows. The two one-run lines are from the jarvis
  branch that splits the digest in two runs, not merged when this was built.
- **The button** promises the full post only when it opens it; else "Read it in the Feed".
- **Files (Ultron's medium):** a table's header words times its rows now count over the whole
  file, quotes included, with the same 200,000. Per table, a file of many wide tables passed.
- **Comment:** `PROJECT_STALL_MS` in `project-alerts.mjs` said the same alert isn't pushed twice
  until the first answers. The ten-minute dedupe is what holds it, answered or not.

**Known, and left.** A long new item is cut at 160 characters, which can lose its due date; the
ellipsis says so. The lead's own open approval card, which can open the post, isn't repeated: Needs
you has it, live. "All 25 jobs ran clean. The lead isn't running." has no marked edge.

**Checked.** Web 588/588 in local time and in `TZ=Asia/Tokyo` (ad3f6a9: 582). The 28 briefs and
digests in the feed log (11-12 to 12-21) read the same as before, and one real brief and digest in
the new shape read right. Mutants: 28 of 28 caught. Headless Chrome: 117 checks for the card and 137
for Files. **Not checked:** a real iPhone or iPad.

## 147. What Jarvis found, on a failure's card, with Go ahead (board 72f95f18, "single pane" 5; built 2026-12-22, merged as main 53cae91; server and page, so a restart and a web build)

A failed job's or a downed service's card says when the lead was told, shows his reply, and takes Go
ahead or typed words. README, "What Jarvis found, on a failure's card", has the states and the rules.
New: `findings.mjs`, `finding-note.mjs`, `findings-routes.mjs`, `orbit/findings.js`,
`Finding.jsx`, `useFindings.js`, `findingsApi.js`. Changed: the chat's send (`finding`), `leadText`,
the socket's ack (which records when an event was told), the store (`noteTold`), `events.knownAt`
(`events.known` since §149, which also changed what a repeat failure shows).

**Where the design didn't fit the code**

- **Nothing recorded when an event was told, or in which line.** An event's own time can be up to 2
  hours before it, and a summary's reply names only its last event. The ack now writes both on the
  event. Events from before this show "after <their time>" and can't be joined to a summary's reply.
- **"What he would do" can't be told from any other text**, so Go ahead needs exactly three lines,
  the third starting "Would do:". A finding in any other shape has the box alone.
- **A job that fails again without a good run between makes no second event** (the events' dedupe), so
  its card said he was told of an earlier failure and showed no finding. Since §149 it keeps the
  finding, marked as about an earlier run (or, since §151, as maybe about one), with no Go ahead.
- **Several cards can share one reply**, so one Go ahead counts for that reply on all of them, and
  the lead's line says how many failures the reply answered.

**Ultron's 12-22 read (0 high, 2 medium, 4 low), all six in, on `pepper/found2-1222` off 5b8a81a**

1. The line's list of steps a card can't settle is the whole of safety rule 1, from one constant
   (`SAFETY_STEPS` in `answers.mjs`), on the card-answer line too, and in plain words on both cards.
2. A quick recovery and a new failure (down 10:00, told 10:06, up 10:08, down 10:10) showed the old
   finding with Go ahead. An event older than its key in the events' ledger no longer counts, and
   with no key there the card says he has not been told yet.
3. Go ahead needs "Would do:". 4. The line says to read the reply again first. 5. It says when the
   reply answered several failures; only failures are counted there, while the card's "3 things"
   counts all the line held.
6. With no known time of failure the card says so, and Go ahead ends 24 hours after he was told.

**Left:** a job that recovers and fails again between two passes of the notifier is one failure to
the events. The card tells the two apart since §149, by the failure's start, and since §151 also by
the exit code and launchd's run count.

**The lead's style line** (his own repo) has the "Would do:" shape and, for the `summary` line after a
restart, a reply to each event by its own id where the findings differ.

**Checked (with the six in).** Server: 28 new tests over the real store, events, chat routes and channel router;
whole suite 3,223, with the same 81 failing as 5b8a81a (the sandbox refuses Unix sockets). The socket
tests were also run with their sockets as loopback ports: none failed. Web 634/634 in
local time and in `TZ=Asia/Tokyo`. Mutants: 62 of 62 on the build, 34 of 34 on the six. Headless Chrome at 320, 390 and 820, light
and dark: every state, no reply at all, unpaired, two devices, an edited reply, a recovery and a
repeat failure with the card open, events off. **Not checked:** a real iPhone or iPad, the live
server, a real lead's reply and what he does with the line.

**Go-live:** C&P, one web build, one restart (either order). No config, no channel release. The style
line is a separate C&P and install; the cards are right without it.

## 148. The board on the ingest's socket, and no write token on the TCP port: the server half of the token's switch-on (board ed679e56; built 2026-12-22, merged as main 51d75c2; a restart takes it live; one line of the health chip's words wants a web build, any time)

How it works: README, "The board's write token". The plan and the eight requirements are
Jarvis's 12-22 design (`2026-12-22-board-token-requirements.md`, items 1 to 8; Vision builds
items 9 to 16, the board-write client, against the contract at the end of this section).
Why: the TCP port is loopback, which a sandboxed command still reaches, so a token
compared there can be guessed at there. A Unix socket outside a sandbox's folders cannot
be connected to from inside one. **With no token file nothing changes for any writer:**
board-write over TCP, the page, the Claude Code pane.

**What was built, by requirement.**

1. **The board is read and written on the socket, with the port's own rules.** One route,
   `createBoardRoute` (`server/routes.mjs`), serves `GET` and `PUT /api/todos` for both
   listeners: the origin and content-type rules, the 1 MiB cap, `If-Match`, the `ETag`,
   the 409s and `X-Board-Write-By` are written once. `createSocketBoard` puts it on the
   ingest's handler. The acks and the archive's bring-back are not served there (404), so
   they stay a paired device's.
2. **"Came by the socket" is which handler ran.** `createBoardAuth` has two rules, `check`
   (the port) and `checkSocket` (the socket). `createHandler` is made with the first,
   `createIngestHandler` with the second, and nothing in a request picks between them.
3. **Token on: the socket takes the token only, the port a paired device only.**
   `checkSocket` reads the header and never the cookie; `check` reads the device and
   refuses anything that carries a token.
4. **Token on or broken: the port refuses any request that carries a token, uncompared.**
   `createTokenOnTcpGuard`, the first thing in `server.mjs`'s dispatcher after the Host
   check, ahead of every route (the chat's, the Feed's, the pages'): 403, one answer for
   any header value. `check` refuses the same on the write routes, so `createHandler`
   alone is as strict. The one comparison in the module (`tokenMatches`) is in
   `checkSocket`. Each refusal is logged (counted after the first) and handed to the
   lead's event.
5. **No file: both ways as before** (`X-Board-Write-By: open`, a token header ignored).
   **A broken file: every write on the socket is a 503**, with a token or without.
6. **The socket refuses a request for the board that carries a proxy's header** (403,
   connection closed, the header named in the log, never its value). **A lost socket
   never loosens the port:** nothing on the port reads the socket's state.
7. **The token is in no log line, answer or error** (the tests search every line and
   answer for the tokens they sent). The README and §127's runbook are rewritten to the
   new rule, and **§127's check that sent the token by hand (a curl fed the token's file
   as a header on stdin) is removed**; a test fails if a command like it comes back.
8. **Tests:** `server/test/board-socket.test.mjs`: socket and port, token off, on and
   broken, against the right token, a wrong one, a cookie and nothing (24 cells), and the
   rest of the list in the README.

**Choices to defend.**

- **A token sent to the port** was counted as a wrong token in the lead's event. It has a
  reason of its own since §149. A write with no token on the socket is `no token`.
- **403 on the port for a token while the file is broken too** (not 503): the port never
  looks at the token, so it has nothing to say about the file.
- **Reads are open on the socket in every mode**, a broken file included: a read carries
  no token (Vision's item 13), and the port's read is open anyway. "503 on the socket"
  is every write.
- **The whole port refuses a token, not only the write routes**: a read, a page, the
  chat. A sandboxed command then learns nothing from any route. The OpenTelemetry
  receiver is its own port and reads no such header.
- **The proxy rule covers the board's path on the socket**, any method. The ingest's
  alert routes had the rule already; its other routes (needs-you, the exact command,
  crons) are as they were.
- **The mode's log line is unchanged** (`board: writes need the write token (…) or a
  paired device`): the runbook quotes it. The broken file's line said only that "a write
  that names a token is refused"; since §149 it says every write on the socket is.
- **The health chip's row** now reads "a board write needs the token, on the board's
  socket, or the page on a paired device; an acknowledgement needs the page on a paired
  device" (`web/src/lib/orbit/health.js`). Words only; the old line shows until a web
  build.

**What this takes away, to know before the switch-on.**

- **No script can acknowledge an alert or bring an archived item back while the token is
  on.** Before, the token did both on the port. Nothing of Jarvis's does either today
  (`jarvis/board.py` reads and PUTs the board only; checked 12-22).
- **A bundle-marked item in the archive has no way back while the token is on.** The
  store brings one back only for a write by the token, the bring-back route is on the port
  alone, and the port takes no token. `restore-todos.mjs` on the machine is not asked.
  If that matters, the fix is the bring-back on the socket (small: one more route behind
  the same guard); requirement 1 says to keep it on paired devices, so it was not built.

**Open.**

- Before the switch-on, Vision's client (items 9 to 16) and one restart with this live.
  Then §127's runbook, as rewritten.

**Checked (12-22).** Server suite 3225 tests, 81 failing in the sandbox, the same 81 by
name as 0bfc477 (3195 tests). The new file's 29 tests, `board-token.test.mjs`'s 86 and the
two bundle files' 31 pass in local time and `TZ=Asia/Tokyo`, the first two under umask 077
too; the bundle files changed because their token writes go to a scratch socket now.
The 16 test files that read these notes pass with this section written. Web 610/610 in
both timezones. Mutants: 51, of which 48 caught at first, two got tests (the refusal's
`Connection: close` was the test client's own; a read that carried a token with a
cookie) and one is equivalent. Lint clean on the changed files (the two warnings in
`routes.mjs` and `server.mjs` are 0bfc477's). End to end with curl against a scratch
port and a scratch socket in a temp folder, 25 of 25: §127's no-write probes, each
refusal, the token's write, a broken file, the socket gone.

**Not checked:** the live server (nothing here ran against :8322, the real socket or a
real token file; no restart); the server started whole from `server.mjs` with a socket
(its wiring is held by source tests, and the handlers were run as `server.mjs` composes
them); board-write against it (Vision's); the page's new words in a browser.

### The contract for board-write (Vision's items 9 to 16)

**Where.** HTTP/1.1 over the Unix socket `~/.local/state/jarvis-os/ingest.sock`, a fixed
path in the client. `JARVIS_OS_INGEST_SOCKET` moves the socket of a scratch server or a
test, and is for those only: **the client never takes its socket path from it when it
sends the real token**, or whoever sets the variable gets the token. The socket is 0600
in a 0700 folder. Any `Host` (`localhost`); send no `Origin`, no cookie
and no proxy header. The fence refuses agents' commands that name the socket and a
sandboxed command cannot connect to it, so board-write runs outside the sandbox, as it
must to read the token file.

**Read.** `GET /api/todos`. No token, in any mode: do not send one. `200`, the body the
bare JSON list, `ETag: "<revision>"`, `Cache-Control: no-store`.

**Write.** `PUT /api/todos` with `Content-Type: application/json`, `If-Match: <the
read's ETag, quotes and all>`, the body the whole list (at most 1,048,576 bytes), and,
only when the token file exists, `X-Board-Token: <the file's one line, without its line
break>`. On this request only, on the socket only.

| Status | Body's `error` | `X-Board-Write-By` | Means |
|---|---|---|---|
| 200 | (the saved list; `ETag` is the new revision) | `token` | Written, by the token. |
| 200 | (the saved list) | `open` | Written, but the server has no token file: if a token was sent, warn. |
| 400 | what is wrong with the list | `token` or `open` | Nothing written; the caller's list is invalid (a marker rule included). |
| 403 | `while the board's write token is on, the board's socket takes a write only with the write token (README, "The board's write token")` | none | Token on, none sent. Nothing written. |
| 403 | `the write token is wrong (README, "The board's write token")` | none | Nothing written. The file was replaced since it was read, or another file was read. |
| 403 | `the board's socket never takes a request that came through a proxy` | none | A proxy header was sent (`Connection: close`). Nothing written or read. |
| 404 | `not found` | none | A server from before this section: the socket has no board. Nothing written. |
| 409 | `the board changed since this copy was read` (with `revision`) | `token` or `open` | Nothing written: read again, apply the change again, PUT again. |
| 409 | names archived items (with `archived`, `revision`) | `token` or `open` | Nothing written: the copy was read before an archive move; read again. |
| 413 | body too large | `token` or `open` | Over 1 MiB (`Connection: close`). Nothing written. |
| 415 | `Content-Type must be application/json` | `token` or `open` | Nothing written. |
| 503 | `the board's write token file can't be used, so no token can be checked; the server log says why` | none | The file is there and broken. Nothing written, with a token or without. Never fall back to the port. |
| 503 | `the board is being written by another process; try again in a moment` | `token` or `open` | Nothing written; try again. |

**"By token" is the answer's `X-Board-Write-By: token` header.** It is the check's own
word, never an echo, and it is on the 200 and on every later refusal of a write the
check took (400, 409, 413, 415, the second 503). The token's own refusals (both 403s and
the first 503) carry no such header, which is how the two 503s are told apart. After a
token was sent, anything but `token` on a 200 is the warning of item 15. `device` is
never said on the socket. A 428 is for a request with an `Origin` and cannot happen here.

**The port (`127.0.0.1:8322`) takes no token.** While the token file exists, usable or
not, any request there that carries `X-Board-Token` gets `403`, `this port takes no write
token, and the one sent was not compared: the write token is taken on the board's socket
only (README, "The board's write token")`, whatever it asked for. Never send the token
there. With no token file the port's `PUT /api/todos` works as today (`X-Board-Write-By:
open`), which is the only case for a fallback to it (item 14): the socket missing or
answering 404, and no token file. With a token file there, usable or not, and no usable
socket, stop with nothing written.

**Every refused write is told to the lead** as a `board-write-refused` event and logged,
so a board-write that retries a 403 in a loop is noise in his chat: stop on the first.
The acks and `POST /api/todos/archive/restore` are not on the socket (404).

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

## 150. The lead is told when a subagent's approval card has waited 10 minutes (board 8057522c; built 2026-12-22, merged as main 732abbe; server only, a restart takes it live, no web build)

How it works: README, "Approval cards left waiting" ("The lead is told of a subagent's card").

**Why.** On 2026-12-22 a run of the lead's sat on one card from 02:44 to 03:37 while he told the owner
it was working. The card was a wait here all along (`approvalWaitsNow`), and the log said so at each
of his Stops. But the waits went only to the devices, the page, the answer watch's file and the idle
wake-up, which two live builds held.

**Built.** `stuckCards` (`lib/approval-wait.mjs`) picks the due cards from the merged waits in the
reminders' own minute timer; `cards` (`lib/events.mjs`) makes one event of each. Source `card`, type
`heads-up`.

**Choices**

- **Type `heads-up`, not a new name.** The released channel shows a name it doesn't know as
  `event="unknown"`, so this needs no channel release. The source tells it from the proactive check's.
- **Its own caps:** the 6 an hour every source has, and 24 a day outside the shared 30. In the 30, a
  bad night of job failures could use up its place, and the other way round.
- **One event a card, never coalesced,** so each is delivered or dropped by its own card's state.
- **Made now or offered again.** The kill switch, a cap or a store error holds and counts nothing: the
  card is still there next minute.
- **The card goes in the ledger before the event is stored.** A server killed between the two (a few
  ms) tells it never. The other order would tell it twice. It can still be told twice when the ledger
  can't be saved (a full disk: `save` logs it and goes on) and the server then restarts while the card
  waits.
- **A card that may be the lead's own makes none** (a call of the same tool of his was open beside it),
  until his call has its result.

**Left**

- **An Allow given in Discord or at the terminal still looks like a waiting card until the call ends,**
  so the event goes while the run works once the wait and the run time together pass 10 minutes (a
  card allowed at 9 minutes needs a call of only one). The words say so. The lead should
  look at the run before he stops it. An answer on the page is known at once.
- A card no sessions pass could put on a thread, or one in a session not the lead's, makes none.
- After a restart of this server, a card comes back only when `chat.channelServer` lets the hello be
  checked (§59); one that does not come back is no wait here, so it makes none either.
- What the lead does on a `card` event is his own style's rule, in his repo.
- **Going back to a build before this one:** it doesn't know the ledger's `card-waiting` entries, so it
  counts them toward the 30 a day the other sources share, for up to a day after the last one (24 at
  most). Nothing needs a fix by hand: they age out.

**Checked.** Server 3,277 tests (15 new, `test/stuck-card-event.test.mjs`), the same 81 failing by name
as §149's tree (the sandbox refuses Unix sockets, `ps` and the like); web 638/638, nothing there
changed. The new file also in `TZ=Asia/Tokyo`. Mutants: 44 of 44. The real `server.mjs` on scratch
everything, with an invented channel and transcripts: three cards, the lead's own, one answered at 8.5
minutes and one left; one event, 11 minutes in (the timer is each minute), at night, and none in the
two minutes after a restart. That restart did not bring the card back (above), so a card that does come
back and is not told twice is the test's alone. **Not checked:** the live server, the released channel,
the lead's session taking the event.

## 151. The stuck card's event says which run it is, and a failure's card knows which run failed (boards 0f77afb8 and 2863300e, Ultron's reviews of §150 and §149, merged as main 7b96728; board 66075dc2, his review of that, built 2026-12-22 on `pepper/over-only-ok-1222`, base 7b96728, not committed; server and page, so a restart and a web build, in either order)

### Part 1: the stuck card's event (board 0f77afb8; server only)

How it works: README, "The lead is told of a subagent's card".

- **As of when.** The words end their first sentence with "as of 02:54", and say that an answer on the
  page since then isn't in the line. The lead can read it after a long turn, up to two hours on. To stay
  short, "The run does nothing while its card waits" went.
- **Which run.** `stuckCards` takes the card's threads (`refsOf`), less the ones past the call or stopped,
  and hands on how many runs are left (`runs`) and, for exactly one, its live row id (`row`). Two runs of
  one name: "The waiting run is one of 2 runs it may be; the server can't say which." One: "The
  transcripts show one run it can be, row <16 hex>." Not known (the lead's own thread among them):
  "The server can't say which run it is."
- **The row id is safe to show:** the first 16 hex characters of the sha256 of the run's transcript path,
  which the page and a stop tag carry already. The lead matches it with the channel's
  `stop-match.mjs <row> <agent>`, which only reads: it prints the run's task id, or why not (another
  session's, finished, or in the foreground). A match says which run, not that it should be stopped.
- **An answered Bash card with a second Bash call beside it in the same response** read as waiting until
  that one ended too: `threadPast` compared tool names. A thread found by the card's command key now
  carries it, so the card closes at the next pass once its own call has its result.

**Left**

- **Other tools, and a Bash card taken by tool and time, keep the name rule.** Which of two parallel calls
  such a card is for isn't known, and closing a card that waits is worse than keeping an answered one.
- **The count is what the transcripts showed at the last pass before the event** (part 3). A second run
  whose call line is still unwritten ten minutes on isn't in it. That is why the words say "the
  transcripts show".
- The page's row (`pageWaits`) still counts a stopped run whose call was left open, so it can mark no row
  where the event names one.
- The seconds-fast close (`card-watch.mjs`) still holds while any call of the tool is open, on purpose.

**Checked.** Server 3,282 tests (5 new), the same 81 failing by name as at 732abbe; the two changed test
files also in `TZ=Asia/Tokyo`. Mutants: 31 of 32; the one left drops `pageWaits`' check for the lead's
own thread, which a wait that is a subagent's never has. The row from an event given to a scratch copy
of `stop-match.mjs` over an invented home named the right one of two runs. **Not checked:** the real
`server.mjs` running, the lead's session taking the event.

### Part 2: which run failed (board 2863300e)

How it works: README, "What Jarvis found, on a failure's card" ("A newer failure he was not told of").
The other half is in the lead's repo: job-status gives each job `runs`, how many times launchd has
started it since it was loaded. Either half can land first: without `runs`, only the exit code is new.

- **Which run.** `failedRun` is `runs`, less one while the next run is going (`failedRunOf`,
  `lib/health.mjs`), for every failed job since part 3. It goes with the alert into the
  events' ledger, with the exit code, beside `since`. Another number or another code is another failure
  (`earlier`) whatever `since` says (`compareFailure`, `lib/findings.mjs`). Null on either side leaves
  today's rule.
- **The same number is no proof** (counts begin again when a job is loaded again), so a moved `since`
  still takes the Go ahead away. But then only the log's time says it, and four routines share one log:
  the finding is marked `maybe`, and the card, the refusal and the lead's line say "may be about an
  earlier run". That holds for every job known by its log alone, so until `runs` is there too. A
  service's start is this server's own, and keeps the plain words.
- **A newer failure the log doesn't show has no known time,** so the card no longer says that he wrote
  "after the latest one began" for it.
- **A Go ahead that waited** is compared again as the lead is handed it, on the stream and in the
  restart catch-up (`standing`). The message keeps the failure it was for (`meta.finding.was`), not the
  ledger's, which forgets a key that is acknowledged. One sentence more in his line: run again, may
  have, over, or can't be told. "Over" needs the panel to read the job as OK, and since part 3 a last
  exit of 0: just after a start no alert is raised because nothing has been read.
- **The token sent to the TCP port:** that event says "The JarvisOS log has the details."

**Left, with both halves in**

- A job loaded again between two polls (a minute apart) that fails at the same count and code without
  writing to its log reads as the same run, Go ahead included. Nothing read here can show it.
- A failure is seen at the next poll, so for up to a minute or so a tap can be for the run before.
- A shared log still costs a job its Go ahead when another job writes there; the card now says "may be".
- An entry the ledger wrote before this has no count or code, until that job recovers. The card can't
  tell another run by them then; a Go ahead given on it can, from the tap on (part 3).
- A Go ahead stored before this gets no sentence. Typed words get none either: only their send is checked.
- A count read while launchd is between "started" and "running" could be one too high for that poll. Not
  seen; the contract knows only `running`.

**Checked.** Server 3,289 tests (12 new in all), the same 81 failing by name as 732abbe; web 640/640. The
findings and health tests also in `TZ=Asia/Tokyo`. Mutants: 49 of 49 on part 2. **Not checked:** the
lead's job-status with `runs` feeding this for real, a browser, a web build, the live server.

### Part 3: Ultron's findings on parts 1 and 2 (board 66075dc2: 1 medium, 3 lows)

- **"That failure is over" only after exit code 0** (his medium). job-status gives OK for a job with no
  exit code and a log on disk: loaded again and nothing more, or its newest run ended by a signal. The
  overlay now carries `lastExit`, and `subjectReads` answers OK for a job only when it is 0; else the
  line says that it can't be told. A service is as before: its panel's own word.
- **A run number for every failed job** (L1). Overdue, not loaded or killed, `failedRun` is the last run
  that ended. Told "overdue", then a silent failure: another number. Told "exit 1", then a clean run
  that wrote no log, still red for the log's age: another number too. Not run since: the same number, so
  the Go ahead stays. 0 means that none has ended since the job was loaded. (A 0 now used to say
  nothing, so an old Go ahead could come back with an unload or a reload; since §153 it is `maybe`.)
- **So the words no longer say "failed again".** The newer run may have ended well. The line says "The job
  has run again since and still reads as failed"; the words sent from a marked card, "That event is about
  an earlier run or outage than the one the card now shows"; the card, where the newer run's time isn't
  known, "The job has run again since, and when is not known, so this may be about either run".
- **A Go ahead's `was`** (L2) takes from the alert at the tap each thing the ledger's entry lacks.
- **The threads are searched for again** (L3, L4) in the last pass's own reading, twice: before that pass
  closes a card because its threads are all past it (a run still at it keeps the card, in the same
  window and by the same command as before), and each minute for a card open 10 minutes or more, before
  the waits are read, so the event's count, its row and its run's name are all of the same threads.

**Left, from part 3**

- A job that runs every few minutes and stays red (its log never written, say) keeps a Go ahead only until
  its next run ends. Typed words still go, and since §153 "Look again" asks for a finding on the newest run.
- A server that must stay up (KeepAlive), back up after the exit that was told, reads "can't tell", not
  "over": its last exit is still the bad one.
- A second run whose line is on disk at neither moment can still lose its card, or its place in the count.
  The seconds-fast close (`card-watch.mjs`) has the same limit, and reads later than any pass, so it is
  not asked twice.
- A run's own next call of the same tool within 5 s of the card's relay now holds the card until that
  call ends, as the seconds-fast close already did: which of the two the card is for isn't known. So
  can another run's: a call of the same tool that another run made in that window, and whose line came
  late, is found by the second search, and an answered card then stays up until that run's call ends too.

**Checked.** Server 3,296 tests (7 new), the same 81 failing by name as in part 2's run; web 640/640. The
changed test files also in `TZ=Asia/Tokyo`. Mutants: 32 of 32. "Over" is tested from job-status's own
JSON through the overlay; the late lines, from transcript files through the real sessions collector.
**Not checked:** the real `server.mjs` running, the live job-status feeding this, a browser, a web
build.

## 152. Needs you by place: an ask can say where it is done, and the panel lists one place at a time (board 44267fad, "single pane" 5; built 2026-12-22; server and page, so a restart and a web build)

How it works: README, "Needs you by place". An ask takes an optional `where`: `here`, `mini`, `pi`
or `web`. The page gets a row of places with counts, and a picked place lists all of its asks.

**Before the first label is saved**

1. This server is live (the restart). The page can come before or after: an old page keeps the label
   on every save and shows nothing of it.
2. **The lead's `board-write` takes `where`.** Today's checks every item of the list it is about to
   send, so one labelled item, whoever saved it, makes it refuse every write ("ask.where is not a
   field ask takes"). Its contract, for the lead's repo: `where` joins the ask's fields, with the
   server's rule (one of the four words exactly; absent, `null` or `""` for none).
3. Then the lead labels the open asks, once, by reading them. Nothing here guesses.

**Choices**

- **Filters, not folded groups.** The list with nothing picked stays in urgency order, across places.
- **Asks without a place** are "Place not set", counted and listed like the rest. No row at all until
  one ask names a place, so nothing changes on the page until the labels come.
- **"Urgent elsewhere" sits above a picked place's list**, as short cards: P0, due today, overdue,
  heal cards, alerts and sessions waiting. It pushes the picked list down (about 440 px on a 390 px
  phone with three of them), which is the price of never hiding one.
- **The first 9 grew a rule:** an urgent ask past the ninth card shows as well. Before, a P0 with no date
  could sit behind "Show all" once nine cards came first.
- **A label is not an edit** to the proactive check, and not part of an answer's print.

**Left**

- `board-write`'s `set` replaces the whole ask, so an ask rewritten without `where` goes back to "Place
  not set". The server doesn't carry the old label over: a new question may be for another place.
- The tiles still hide other cards when picked, urgent ones too, as they always have.
- An undated P0's chip says "Do" or "Decide", not "P0"; the priority is in the open card.
- An ask done away from all four (a phone call, a shop) has no word yet. Leave its place out.
- Going back to a server from before this. If there is time, take `where` off every ask first, Done items
  included, in one save. In a hurry, go back first and then send that one save: the older server checks
  the list it is sent, not the one on disk. Until it lands, every other save and the archive move are
  refused; reads work and nothing is lost. A history copy or an archived item that carries a label can't
  be brought back until a server that knows `where` runs again. Going back on the page alone needs none of this.

**Checked.** Server 3,296 tests (7 new, `test/ask-place.test.mjs`), the same 81 failing by name as at
7b96728 in the sandbox; web 649/649 (9 new, `test/orbit-places.test.js`); the new files also in
`TZ=Asia/Tokyo`. Mutants: 32 of 32. Headless Chrome over the real board store, answers and approval
routes with an invented board, at 320, 390, 820 and 1180 px, light and dark: 126 checks (the row, the
order, contrast, 44 px, nothing sideways, Back from the board, an answer given with a place picked and
a label changed after it, the approval card on top, nothing in the address, storage or requests), and
the answer card's own 113 again. **Not checked:** a real iPhone or Safari, the live server, and
`board-write` against a labelled board (read, not run).

## 153. Look again on a failure's card; alerts never behind "Show all"; and truer run numbers (boards d6cc41df and 3af6ddec, Ultron's reviews of §152 and §151; built 2026-12-22 on `pepper/look-again-1222`, base e4c11b5, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "Needs you by place" and "What Jarvis found, on a failure's card" ("Look again").

**1. Always in sight** (his medium on §152). One test, `inSight` in `waiting.js`, now decides both what
joins the first nine and what goes under "Urgent elsewhere": a P0, anything dated today or earlier,
heal cards, alerts, sessions waiting, a second approval wait. A post draft dated today or earlier counts
as well. So twelve alerts are twelve cards, and the Alerts tile is never cut. With nothing picked, and
in "Urgent elsewhere", sessions waiting on an approval lead, then the P0 asks, then the order as it was
(his low on this section): thirty alerts can't push a P0 down. A question that waits is not moved up.

**2. Look again.** On an `earlier` or `maybe` card. The tap is a chat message with no words; the page
can't add any (400). The server writes the line, with the failure it reads at that moment (run number,
exit code, log time), and keeps that failure on the message (`meta.finding.was`).

- **A message, not a new event.** The lead replies to it as he does to any message of Jeff's, it counts
  against no event cap, and it waits, goes late and comes back after a restart by the chat's own rules.
- **Tied to the run it names,** not to the one that is newest when he replies. If he looks later and
  reads a newer run, the card still says "earlier": it can take a Go ahead away, never give one.
- **Since §155 its buttons wait for "Show what changed"** when his reply or the run it is about changes
  on an open card. At first they were only off for a second.
- **Limits.** One waits at a time, 5 minutes between, an hour while the newest failure is still the one
  he was asked about (he may be at it, and typed words go any time).
- **For a job that fails every 5 minutes: "Go ahead if it still fits".** Even the new reply may be one run
  old by the tap. The server can't tell whether run 9 failed for run 8's reason, and the same exit code
  is no proof. So the tap says what it is: a Go ahead with a condition that the lead checks by looking
  at the newest failure first, and does nothing if the cause or the proposal differs. Offered only on a
  reply to a Look again, so never on an old finding Jeff has not asked about anew. One a reply. Since his
  medium on it, the server also refuses it (and the card says why) when that Look again is over 24 hours
  old, or the newest run ended with another exit code or none. "Or none" goes one step past what he
  asked: the alert drops a 0, so a clean run that is red for its log's age would have counted as not known. It is
  one flag, one line of words and one button (`check`); to drop it, take out `canCheck` in `findings.js`
  and the `check` lines in `findings.mjs` and `finding-note.mjs`.

**3. Run numbers** (his lows on §151)

- **L1.** Another number now that is 0 (loaded, none ended since) or -1 (not loaded, `NOT_LOADED`; it
  was 0 as well) is `maybe`: an unload or a reload no longer brings an old Go ahead back, and "not
  loaded" that becomes "loaded, still overdue" is told apart. The card says "The job was loaded or
  unloaded since".
- **Known then, missing now is `unread`** (his low): a count or an exit code gone from one reading no
  longer turns an `earlier` card back into this failure's own. No Go ahead of any kind, whatever the log
  says, and the card says why. A Go ahead handed over then says "can't tell".
- **No Look again without a run number** (his low): refused rather than tied to a failure that no later
  silent one could be told from. The card says he can't be asked yet.
- **Services say "may have gone down again"** (his low), in both new lines: a service that stayed down
  gets a new start when this server restarts. The card itself still says "an earlier outage".
- **L2.** "That failure is over" needs a last exit of 0 from another run than the failure's own:
  `endedRun`, on the crons row of a job that is OK, against the kept `failedRun`. Lower counts too (a
  fresh load, then a good run). Either one unknown: "can't tell".
- **L3.** Said in §151.

**Left**

- After the restart, a job that is red for "not loaded" at that moment has 0 in the ledger and -1 now, so
  its finding is `maybe` until it recovers. Look again clears that.
- Without `runs` from job-status, "over" is never said of a job, only "can't tell", and there is no Look
  again for one. An event made during a failed reading has no number either, so its own finding still goes
  by exit code and log time until the job recovers, as in §151's "Left".
- A Look again that waited hours goes to the lead with how things stand, but its reply is still about the
  run at the tap. Jeff can ask anew as soon as it has been handed over.
- A reply to typed words is not on the card, as before; only one to the event or to a Look again is.
- `FINDING_OVER` at the tap ("This failure is over, so nothing was sent") still rests on the alert being
  gone, so an overdue job whose next run has just started reads so. Nothing is sent, and the card goes.
- Going back to a server from before this: a Look again already stored reads as "Words typed" with no
  words, and a Go ahead if it still fits as an empty message, if either is still to be handed over.
  Let those be handed over first. The older page shows neither button.

**Checked.** Server 3,317 tests (14 new), the same 81 failing by name in the sandbox as at e4c11b5
(3,303); web 659/659 (10 new). The findings, health and page tests also in `TZ=Asia/Tokyo`. Mutants: 71 of 73
on the build (48 server, 25 web); one of the two is caught by the other side's test, the other keeps replies
nothing reads. 25 of 25 on the round after Ultron's GO. Headless Chrome over the real chat send, events, findings and routes with one invented job, at 320,
390 and 820 px, light and dark: 331 checks (each state's buttons and words, 44 px, contrast, nothing
sideways, a tap that keeps the typed words, his reply, the next run, the two bubbles in Chat, nothing in
the dashboard payload), and `check-places.mjs` again. **Not checked:** a real iPhone or Safari, the live
server and job-status, and the lead's session answering a Look again.

## 154. Listen: This morning, read aloud (Jeff's yes of 2026-11-11; built 2026-12-22, with the five findings of Ultron's review, on `pepper/hear-morning2-1222`, base 14d2e88, not committed; server and page, so a restart and a web build)

One tap on the This morning card reads the short version in the Mac's voice: what waits on him, what
broke, what is due. README, "This morning", says how it works.

**Choices**

- **The server makes the words, from its own data.** The browser's own voice was the other safe way, but
  on an iPhone that is only the compact system voices. `GET /api/morning-words` gives the words and an
  id; the speech route reads only what this server holds under that id. A page has no way to send text.
- **From the board and the alerts now, not from the brief's list.** The long brief's list is mostly the
  agents' own work and is hours old by the time he listens; the board's asks are what Needs you shows.
- **P0, overdue and due today are "today".** Then up to five in all by title, then counts, then at most three
  due within a week. No priorities are spoken.
- **No all-clear over anything it left out** (Ultron, medium). The first version knew only the board, the jobs
  and the services, and said "Nothing is waiting on you" over an open approval card. Now everything Needs you
  shows is named or counted, a part that couldn't be read is named before "That's it", and the sentence is
  "Nothing on the board is waiting on you" always, so it is true by itself. What a card asks, and what a
  local alert says, stays off the speaker: a count is enough to send him to the page. A stale reading counts
  as not checked, because that is what it is.
- **A board title is the one outside text the voice reads** (Ultron, medium), with the names of jobs and
  services. So it is one phrase (no sentence end, no line break), behind words that say it is the board's.
  A comma is still a pause: the words before the list are what tells the two apart, not the comma.
- **It plays on when the screen locks,** and on a Mac it keeps playing from a background tab, which is
  the same event to a page. A phone left on the counter locks within the minute. Chat's messages still stop
  there. `useStopSpeechWhenAway({ throughLock })` is the one switch. The device's own voice never takes
  over on a page hidden since the tap (`leftAlone`): it would start on a locked phone, or on unlocking it.
- **A failed job is said by its label** where config's `jobs` has no name for it: the page's short name is the
  label's last part, and "friday" alone tells the ear nothing. To hear better words, name the job in `jobs`.
- **The cloud jobs** (the ingest's) are a gap once their last report is old, and "No job is failing" is left out
  then. With no report held, as after a restart, nothing is said of them.
- **Stop stays while it plays:** `keepWhileReading` holds the card, without a word of the brief on it.
- **A killed render's folder goes at the next start,** told by the process number in its name (`workLeft`),
  so a second server's live render on the same folder is safe from the sweep. Turning read aloud off
  (`clearSpeechCache`) still removes every folder: that is its job, and a render tries once more.
- **Nothing records a listen:** no cache file, no log line, no device named in a failure.
- **No brief is still a morning.** From 5 AM a small card with Listen shows on a day without one, weekends too.

**Either half first is safe.** The page before the restart: its read of the words answers 404, so there is no
button and the card is as it was. The server before the web build: nobody asks.

**Left**

- On the iPhone, once live: the first tap starts Evan, it goes on after the screen locks, the lock screen's
  pause leaves the button on Listen, and a call or another app's sound doesn't leave it stuck on Stop.
- A title that is jargon is still jargon ("fence escape via zsh"). The fix is the title.
- The words' day is this server's. On a device in a time zone where the date differs, there is no button until
  the dates agree.
- A new word the brief's routine uses for its jobs line makes it "I can't follow this morning's brief":
  `RAN`, `FAILED`, `PART_GONE` and `DRAFTS` in `morning-words.mjs` go with `morning.js`'s own.

**Checked.** Server 3,344 tests, 81 failing in the sandbox, the same names as at e4c11b5 there; web 666/666;
the words' tests also in `TZ=Asia/Tokyo`. Mutants: 56 of 59 on the first build (the three left were second
guards), then 55 of 55 on what the review changed, and 15 of 15 on the jobs' names and the cloud jobs. Headless Chrome over the real words, routes and speech
code with `say` and the page's Audio faked, at 320, 390 and 820 px, light and dark: 102 checks (the tap,
Stop, loading, the lock, folded, leaving the tab, the device's voice taking over in view and not on a
hidden page, words that change while it reads, no brief, the card held when the feed's read fails, nothing
on disk or in the log). On the page before the review's fixes the same script fails six of them, all of the
hidden page and the held card. **Not checked:** any sound at all, a real iPhone or Safari, the live server.

## 155. Answer one at a time: the open questions one by one over the whole screen; and two small fixes to Look again (Jarvis's idea, 2026-12-22, not a request from Jeff; the fixes are board 09a94313; built 2026-12-22, with Ultron's five points on it, on `pepper/question-run2-1222`, merged as main d498c59; the run is page only, the fixes are server and page, so a restart and a web build, in either order)

How it works: README, "Answer one at a time". On that day 67 questions were open, most with buttons.

**Choices**

- **Steps to do are left out,** not put last. They can't be finished from a phone on the couch, so each
  would only be a skip, and a run that ends in a dozen skips feels unfinished. The end counts them.
- **The next one comes at once** after an answer, with what was sent said at the top and "See it" back.
  A pause on the answered card would cost ten taps in ten questions.
- **One second's hold on every new question,** Skip included. It is the price of moving on under a finger.
- **No list is kept,** so a new P0 comes next, never in place of the one he reads, and a question Jarvis
  rewords after he passed it comes up again in the same run.
- **The end is a screen,** not a loop back into what he skipped. One tap there goes through the rest.
- **It lives in the panel's state,** so a push that takes him to Chat brings him back to the same question.
- **A native `<dialog>`,** the page's first: what is behind it takes no tap, key or screen reader. The
  other sheets are plain boxes that Tab can leave.

**The two fixes** (Ultron's last points on §153)

- A job with no run number at all said it can't be asked to look again "yet". Now: "JarvisOS has no run
  number for this job. Type to him instead." (`noNumber`: none for the failure he was told of, and none
  now.) The refusal says the same, and the card no longer says he is told again "when you ask him to".
- "Go ahead if it still fits" compares launchd's own last exit code. The alert's `exit` drops a 0, so a
  clean run that was red for its log's age and one that a signal ended both read as "none", and the check
  was offered across the two. The alert and the stored Look again carry `lastExit` now.

**Ultron's five points** (GO with 1 medium and 4 low, all built the same day)

- *Medium: words that change while he is scrolled down could be answered unread,* here and on the
  ordinary card, which had nothing to say when he had typed nothing. The desk now marks the item
  `reworded` and sends nothing for it until `hold()` says its words were put before him. The run does that
  itself (up to the top, focus on the title). The card asks for a tap on "Show the new words", right above
  the buttons. A longer hold with a notice was the other way: it still ends by itself while he looks
  elsewhere, and how long is long enough can't be known. The page never scrolls under a finger for this.
- *The approval line's going moved the buttons:* its room stays until the next question (`lineRoom`).
- *A send that failed after Close was said nowhere:* "Not sent" on the closed card. Most of a long list is
  behind "Show all", so that card also joins the nine that show.
- *A clock set back left the buttons off for good:* each hold has a number, not an end time. The failure
  cards had the same lines (`findings.js`) and got the same fix.
- *The iPhone's keyboard over Skip:* `inSightBox`. Only tried with a pretend `visualViewport`.

**The two gaps that left, closed in the same landing**

- *The failure cards had the same weakness,* and a tap there is a Go ahead. They now wait for "Show what
  changed" (README, "What Jarvis found", has what counts). `findingChange` compares the fields a tap acts on
  with the finding he was last shown, not the texts on the card: those hold clock times. A first reply on an
  open card counts too, since Go ahead appears where Send was. "Acknowledge" stays on: it opens a form.
- *An ask cleared and asked anew on the same item* is now a change: the desk remembers a question that has
  left the list. One line, and the card that comes back open says so.

**Left**

- A card already marked "earlier" does not ask him to read it again for one more run that ended alike: by
  choice since §157.
- A question whose card says Answered can be changed from its card only, or from "See it" while it is the last one.
- Alerts other than approval cards don't show over the run. They are in Needs you when he closes it.
- "Answer again" left without an answer (from "See it", then Carry on) keeps that card asking, as it does in the panel.
- On a 320 px phone a question with a long "why" has its choices below the fold; the box scrolls.

**To take it out:** `question-run.js`, `QuestionRun.jsx`, `question-run.css` and their test; in `Waiting.jsx`
the block from `const list`, the button, `<QuestionRun>` and `!running`. `hold` in `answers.js` and `useAnswers.js`
stays: the ordinary card needs it.

**Checked.** Server 3,346 tests (2 new), the same 81 failing by name in the sandbox as before this section;
web 690/690, also in `TZ=Asia/Tokyo`. Mutants: 45 of 45 on the page and 9 of 9 on the server for the first
build, 38 of 38 for Ultron's points, 33 of 33 for the two gaps.
Headless Chrome over the real chat send, answers and approval routes with an invented board, at 320,
390 and 820 px, light and dark: 115 checks (`check-run.mjs`: order, focus, 44 px, contrast, nothing
sideways, a double tap, eight quick taps, Enter held down, a swipe, Tab, offline and Try again, reworded,
cleared, answered on a second device, an approval card, one place, ten answers in 14 seconds of the
page's own time), and the checks of the answer cards (113), places (126) and Look again (331) again.
For Ultron's points 103 more (`check-reread.mjs`): a card whose question is off the top of the screen, at
three widths, light and dark; the run scrolled down; twelve approval cards, one, none; a send that fails after
Close; a keyboard. For the two gaps, 8 more on Look again (339: his reply edited or overtaken on an open card,
on a closed one, and back from another tab) and 2 on an ask cleared and asked anew (105).
**Not checked:** a real iPhone or Safari (the keyboard over the bottom bar, dictation, VoiceOver, the
home-screen app's edges), the live server, and a real job-status with a signal.

## 156. The server never cuts off a `claude` (board 20d5f287; built 2026-12-22 on `vision/claude-timeouts-1222`, base 2b9aa11, merged as main 51c8d29; server only, a restart takes it live, no web build)

Every `claude` on a machine shares one sign-in. One that is ended while it renews that sign-in can leave
the old one spent and the new one unsaved, and then every `claude` is signed out until its owner signs in
at a terminal (claude-code issue 102265). The server had two that it could cut off: the plan panel's
`claude auth status` (SIGTERM after 30 s, daily and at each start) and the usage poll's `claude -p /usage`
(SIGTERM after two minutes and SIGKILL a minute later, every five minutes). A restart of the server also
ended a poll in flight, because launchd kills what is left of the job's process group.

- **The plan panel starts no `claude`.** `collectors/plan.mjs` reads `oauthAccount.organizationType` from
  Claude Code's own `~/.claude.json`, which the credits already read. The sign-in is not kept there. Only the
  plan's word leaves the function, and its errors are fixed words. It is read hourly now.
- **The usage poll is waited for, never ended** (`lib/let-finish.mjs`). Past two minutes the poll fails as
  before, and the run finishes by itself. It has its own process group and writes to a nameless file, so a
  restart neither ends it nor waits for it.
- **One that hangs doesn't stop the readings for good** (review, medium). No other poll starts for half an
  hour; then one does, beside it, and if that one answers the readings go on. Two at most are left behind.
  Past that every poll is refused until one ends or the server is restarted, and the panel's reason says so
  with both pids. The alert's fixed words (`NOT_READ_TEXT`) now say this too, and never to end a hung run.
- **A run that prints without end can't fill the disk unseen** (review, low). Its file is checked every five
  seconds and emptied over the poll's 4 MB, and the poll fails. It is opened for appending, so what the run
  writes next starts at the beginning again and leaves no hole.
- **The credits' error no longer quotes `~/.claude.json`** (review, low, older than this change):
  `collectors/account-credits.mjs` says the plan panel's fixed words when the file is not JSON.
- **SIGTERM first was not enough.** By the issue's reports, `claude`'s own exit waits about 2 s for a renewal
  whose request may take 30.
- **`test/no-autoupdate.test.mjs` holds the rule:** a server file that starts `claude` must go through
  `let-finish.mjs`, with no `execFile`, `spawn` or `.kill` of its own.

**The cost.** A poll that hangs used to be killed after three minutes, and the next came two minutes later.
Now one that hangs stops the readings for up to half an hour, and two that hang stop them until one ends or
the server is restarted. A restarted server doesn't know of the old runs: it starts its own beside them, so
each restart can leave two more, and nothing empties an old run's file any more.

The account file's `organizationType` was seen on the live machine in the form `plan.mjs` expects. If a new
Claude Code drops it, the plan panel says it is unavailable, and nothing else changes.

**Checked.** Server 3,352 tests, 81 failing in the sandbox, the same names as at 2b9aa11 there; web 666/666.
Mutants all caught: 14 on the first build (among them the old SIGTERM, a run in the server's group, a pipe and
no guard against a second run), then 11 on what the review changed (among them three left behind and a file
never emptied). **Not checked:** any real `claude`, `/usage` writing to a file and not a pipe, and launchd's own
kill of the group (the test kills a group itself).

**Left.** The alert goes once an outage, at the second failed poll, about five minutes after the one that hung
began. That a second one hangs too is only said on the panel, not pushed again.

## 157. A send that did not go, and a job that fails again and again (board 1e666903, Ultron's three lows on §155; built 2026-12-22 on `pepper/card-followups-1222`, base d498c59, merged as main 1a0aab8; page only, so a web build and no restart)

How it works: README, "Answer on the card" and "What Jarvis found, on a failure's card".

1. **"Not sent" on a closed failure card** (`Waiting.jsx`, `findingView`'s `unsent`). Its place needed no
   change: `waitingView` never puts an alert behind "Show all" or a picked place (§153). A test holds that now.
2. **One look when a card turns "earlier", and no more.** `findingChange` ignores `since` on such a card, as it
   did on a "maybe" one. Safe, read in `server/lib/findings.mjs`: `noGo` refuses a plain Go ahead on it;
   `take` stores the failure it reads at the tap (`was: latest`) for Look again and for Go ahead if it still
   fits, whose line has Jarvis look at the newest failure before anything; and it refuses the second one past 24
   hours or when the newest exit code differs. That exit code still asks him to look, since it takes the
   button away. The browser check taps both after one more failure and reads the run number that was stored.
   A dropped tap of those two now stays his to send when the job fails once more, for the same reason.
3. **Discard on every unsent note,** on both kinds of card. The mark and the kept place end when the card
   turns out to have its answer (`settleAnswered` in `answers.js`, `settle` in `findings.js`).

**Choices**

- **Whether it landed is told by its content** (the same button and words), not by its time: the server
  stamps a message when it gets it, and does not say whether it was this page's send.
- **Not beside "Show the new words".** Discard drops typed words too, so it comes with the note after that tap.
- Words typed with a Go ahead that another device gave first stay marked "Not sent": they did not go.

**Left**

- A job whose exit code changes from run to run still asks him to look each time, on a card with a reply to a Look
  again only.
- A send that landed with its answer lost, on a card whose question or reply was then rewritten, still says it was
  not sent: nothing the page reads tells it otherwise.
- "Your Yes was not sent." on an answered card has no Discard. It is on the open card only, and goes with a reload.

**Checked.** Web 695/695 (5 new), also in `TZ=Asia/Tokyo`; 44 of 44 mutants that change something. No server
file changed; its findings and answers tests 82/82. Headless Chrome over the real send, findings and answers
routes with an invented job and board, at 320, 390 and 820 px, light and dark (`check-unsent.mjs`, new: 63 checks:
dropped after the card was closed, refused for good, landed with the answer lost, done on a second device, five more
failures on an open card), and again the checks of the failure cards (`check-look.mjs` 339, `check-found.mjs` 109,
with its two expectations from before the "maybe" wording brought up to date), the answer cards (113), changed words
(105), the run (115) and places (126).
**Not checked:** a real iPhone or Safari, the live server, a real failing job.

## 158. Find: one search box for the board, the files and the chat (board 565d5fb5, "single pane" build 9; built 2026-12-22 on `pepper/find-1222`, base 51c8d29, not committed; server and page, so a restart and a web build, in either order)

A magnifier beside the tabs, on every page. Two letters list what matches under Board, Files and Chat; a tap
opens it, and Back returns to the list. The README's "Find" has how it matches, its limits and the route.
Until the restart the page says "This server doesn't have Find yet"; until the web build nothing shows.

**What differs from the planner's sketch, and why**
- **The words go in an `X-Find` header, not in `?q=`.** Addresses are kept in histories and logs.
- **One search at a time for a device,** with the older one's work really stopped. The sketch only
  waited between letters.
- **Whole words first.** With plain matching, "ups" put "groups" and "backups" above the UPS.
- **No cache of file texts.** Measured on several times a real size it was not needed (236 to 400 ms), and
  every search judges each file again, so one that turned secret-shaped a second ago is out.
- **An archived item opens.** Its address used to say "not on the board any more". Now any `#board/<id>` whose
  item moved to the archive shows it from there, with Bring back to Done.
- **The chat's own search is left as it was.** It shares the piece-cutting (`snippetFor`), and its tests are
  unchanged.

**Fixed on the way:** a jump to an old chat message started from the thread's oldest message, so a thread kept
open while more than a page of messages came could miss one in the gap. It starts from the nearest message
after the target now (`reachFrom`).

**After Ultron's review (GO: 0 high, 1 medium, 3 low; all fixed on `pepper/find2-1222`, on tree b4cdb842)**
- **Find's classes are `o-seek-…`.** They were `o-find-…`, which the failure cards (`Finding.jsx`) already had, so
  each restyled the other. A test now refuses a class of Find's anywhere else.
- **The server is let in every 12 ms,** counted once for all sources, and also inside a long text and between two
  results drawn. The README has the measurements. Parsing the archive on each search is 1 to 2 ms, so it stays.
- **A waiting jump is given up** on a tap, a scroll or a key, or after ten seconds. That note, and "Loading earlier
  messages", moved from the top of the thread, where nobody at the newest message saw them, to over the message box.
- **An archive that can't be read is said** above the board's own item with the same id.
- **Close is a word:** two crosses stood side by side (Jarvis).

**Checked.** Server 3,387 tests, 81 failing in the sandbox, the same names as at 51c8d29 there; web 713/713, in
a second time zone too. 169 checks in a headless Chromium at 320, 390, 820 and 1180 wide, light and dark, the
tabs at 15 widths; 115 on the failure cards, whose new style check fails on the page as it was; and the older
sets for Files, by place, This morning and unsent notes. Every fix has a mutant that its test catches. Before the review, the real `server.mjs`
from a scratch copy, with its own home, port, sockets and board, answered Find rightly and refused what it should;
that was not run again.

**Not checked:** Safari, a real iPhone or iPad (whether its keyboard comes up with the sheet, and its swipe
back), VoiceOver, and the live board, files and chat. The keyboard was only faked. The gap in a chat thread
is tested in the function, not in a page.

**Left, on purpose**
- The Feed's posts are not searched.
- A chat message more than 2,000 back is found, but the jump says it is too far: the Chat's own limit.
- A word that is only a link's address, or a Markdown mark, is found and may look odd in its piece.

## 159. Done, Send me the steps, and Not now, on a Needs you card (board f4d73848; with Ultron's low on §157 and the usage alert's wording; built 2026-12-22 on `pepper/done-steps-later-1222`, base 1a0aab8, merged as main e8ff790; server and page, so a restart and a web build, in either order)

How it works: README, "Done, Send me the steps, and Not now". Written from "Build 7" of the planner's sketch of 2026-12-22.

**What the sketch had otherwise**

- **What is put off is read with `GET /api/answers`,** not by a route of its own: one read, so a card's answer and its
  place on the list can't disagree. `steps` and `putOff` being there is also how the page knows the server is new.
- **The Mac says which day it is and when 07:00 comes.** The page counts from the server's "today", never the device's
  clock: a phone in another time zone would offer the wrong Tomorrow.
- **Send me the steps goes alone.** Words in the box are his answer to the question, so they stay there, and the server
  refuses them with a request (400) and does not drop them.
- **Not now is held while words are typed or a send did not go,** since it would put them out of sight with the card.
- **The proactive check's clocks start anew** while a question is away. Only leaving the hit out would have nagged at
  07:00 on the very morning it came back.
- **An entry that no longer holds is dropped from the file,** so a question reworded and then worded back does not vanish again.

**Choices**

- Taking a due date off doesn't bring a question back; a new date, a moved one or a new time does. A priority above the one
  it had when he put it off does too, and a lower one doesn't. New detail text under the title never counts.
- A due time before 07:00 leaves the due day out: at 07:00 it would be late already.
- "Next 24 hours" still lists a put-off step with a time today or tomorrow: a schedule, not a count of asks.
- A link only where the text is the address itself. No Markdown labels: `[your bank](https://…)` stays text around its link.
- In the run, Done goes on to the next question, asking for the steps does not, and Not now is counted apart from Skip.

**Ultron's four lows on it (12-22, GO), fixed**

1. A higher priority brings a put-off question back: the entry keeps the priority he saw (`raised` in `put-off.mjs`, `isAway`
   on the page).
2. No link to this Mac, the home network or a tailnet (`onTheWeb` in `links.js`). Every bare number address stays text, not
   only the private ranges: nothing he is asked to open is one, and a list of ranges is easy to get wrong for IPv6.
3. No links in a question with a hidden character (`linksFit`, the rule the card counts them by), and `dir="ltr"` with
   `unicode-bidi: isolate` on the link and its note.
4. The put-off file's leftovers are swept at start, before it is read.

**Two small ones**

- **"Not sent" on a failure's card ends when the card shows another failure** (`another` in `findings.js`, Ultron's low on
  §157): it was about the failure before, and nothing there could send it. Typed words stay. `settleAnswered` in
  `answers.js` waits until the hash of the question on the card is known.
- **The usage alert** (`NOT_READ_TEXT`) says to restart the JarvisOS server once, and if the readings still don't return,
  that the cause needs a look and not another restart.

**Left**

- **The morning brief's own list still names a put-off question:** it is made in the lead's repo from the board. What it
  would need: `server/data/put-off.json`, or a read for a script, which has no device cookie. Not decided.
- An older page shows put-off questions as if they weren't. It ends with that device's next reload.
- The lead's words for the steps are his to write; nothing checks that he sent them. The card says when they were asked for.

**Checked.** Web 722/722 (27 new), also in `TZ=Asia/Tokyo`. Server 3,377 tests, 81 failing in the sandbox,
the same names as before this change. 125 mutants: 121 caught, and four that
change nothing seen from outside. Headless Chrome over the
real send, answers and put-off routes with an invented board, at 320, 390 and 820 px, light and dark (`check-later.mjs`,
new, 124 checks: the steps and then Done, two devices, a day past the due date, a server that fails, a reworded question,
06:59 and 07:00, past midnight, an older server, the run), and again the answer cards (113), changed words (105), the run
(115), places (126), sends that did not go (63) and the failure cards (339 and 109).
**Not checked:** a real iPhone, iPad or Safari (its date picker above all), the live server or its board, a real
Done or steps request read by the lead.

## 160. What came of your answers: the lead's reply on the card, and the week's answers in one folded list (board 0e9c1b7d, "single pane" build 8; built 2026-12-22 on `pepper/outcomes-1222`, on top of §159, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "What came of your answers". Written from "Build 8" of the planner's sketch of 2026-12-22.

**What the sketch had otherwise**

- **A fifth status, "Jarvis replied".** With a reply and the question still standing, "Waiting for Jarvis" would be false:
  his reply may be a question to Jeff. The answered card drops the words for the same reason.
- **A row opens in place** and holds both ways on, to the message in Chat and to the item. Jumping at the first tap would
  need two taps and a Back to read ten replies.

**Choices**

- The join is made at each read from what the chat store holds, so a restart finds every reply again and nothing can go stale.
- A reply to a replaced answer is not shown for the new one, and the steps are not shown as the answer to Done: each was
  about something else.
- The archive has no time a question was cleared either, so an archived item reads "Done" with no time.
- "Open it in Chat" uses Find's address (§158), so the two lines for it in `parseRoute` are the same as Find's.

**Left**

- An archived item had words only here. It has a button to `#board/archived/<id>` since §166.
- The lead has to answer with `reply_to` for a reply to show. The line asks for it; nothing checks that he does.
- Replies to every answer can mean more pushes, and reading one on a card doesn't clear the Chat badge.

**Checked.** Web 737/737 (15 new), also in `TZ=Asia/Tokyo`. Server 3,391 tests, 81 failing in the sandbox, the same names as
before this change. 75 deliberate breakages: 73 caught, two that change nothing seen from outside. Headless Chrome with an
invented board at 320, 390 and 820 px, light and dark (`check-outcomes.mjs`, new, 135 checks). Then the same on a scratch copy
of main dd4b1e0 with this change merged in (no conflict): web 756/756, a reply 420 messages back reached from its card
(`check-reach.mjs`, new), and the card checks of before: answers (113), steps and Not now (124), the run (115), changed
words (105), places (126), sends that did not go (63), failure cards (109 and 339). Today's live page (dd4b1e0) against the
new server: the 124 of §159 pass.
**Not checked:** a real iPhone, iPad or Safari, the live server or its board, a real reply by the lead to a real answer.

**Merged with Ultron's low on §158** (board d6bbb9ae): a jump to a message that is given up no longer keeps the gate, so the next one
starts at once, also after Back, and its loading note goes with it; and an old jump that ends late leaves the new one's address alone (`singleFlight`'s `givenUp`,
`watchJump`'s `off`).

## 161. One place, one step at a time (Jarvis's brief, 2026-12-22; built that day on `pepper/place-run-1222`, base dd4b1e0, not committed; page only, so a web build and no restart)

How it works: README, "Answer one at a time". For a sitting at one place (the mini, the Pi, a computer): pick the
place, then go through its steps without scrolling. §160 is another build.

**What was there already.** The run followed the picked place since §155, in that place's order, and its rules
for a list that changes held. So there is one run, not two. New: the place's name on the button, on the progress line and to a
screen reader; Next in place of Skip once the steps are asked for; an end that counts Done, answers, steps, skips
and Not now apart, says what still waits there, and offers one other place.

**Choices**

- **The next place is the next in the row, round again:** mini, Pi, website, here. The most urgent one first would
  change the button while he reads it. The panel's pick moves along, so closing shows the place he is at.
- **"Asked for the steps on 2", not "2 are waiting for them":** it stays true when they have come.
- **The end's words are the same with no place picked.** Done was counted as "answered" there before.
- **Its buttons are held a second** (`END`, a hold of the desk's under a name of its own). A second tap on the last
  Done could start another round, and now another place.
- **Due first means within 7 days,** as in the panel's list, so a P0 with no date comes after those.
- **One question at a place: no button,** as before. "Next place" does go to a place with one.
- **The steps themselves are not shown by this build.** The run draws the card's own box, so what §160 puts there
  shows in the run too. Until then its line says that they come in the Chat tab.

**Left**

- Something urgent that comes up elsewhere is not said in the run. It is above the list when he closes it (§152).
- When §160 lands: check that a card with its steps on it still reads "Next", and that `answerView`'s `asked` is still null for a
  question reworded since. `question-run.js` reads nothing else of it.
- A P0 at a place can't be put off (§159), so in the run it has Done, the steps or Skip.

**To take it out:** `runName`, `nextPlace`, `boxless` and `END` in `question-run.js`, `onPlace` in `Waiting.jsx` and
`QuestionRun.jsx`.

**Checked.** Web 748/748 (7 new), also in `TZ=Asia/Tokyo`. Server 3,411 tests, 81 failing in the sandbox, the same names as at
dd4b1e0 there; no server file changed. 43 deliberate breakages: 42 caught, one after a test was added, and one that showed a
needless condition, now gone. Headless Chrome over the real send, answers and put-off routes with an invented board, at 320, 390 and
820 px, light and dark (`check-place-run.mjs`, new, 126 checks: the order, the steps and Next, the end, the next place, a new label, a new
item and an urgent one elsewhere while he reads, put off and reworded on another device, quick taps on the last one), and again
the run (115), Done and Not now (124), changed words (105), places (126) and sends that did not go (63).
**Not checked:** a real iPhone, iPad or Safari, the live server and board, the steps shown on a card (§160), and a real
sitting.

## 162. After Allow or Deny, nothing still says it waits on you (board 383b8656; built 2026-12-22 on `pepper/after-allow-1222`, base 132b6cd, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "Once a card is answered here". On 12-22 a command allowed at 11:42 ran until 11:44, and at
11:44 the Agents box still said that it waited on his OK, and to answer it in Discord.

**Cause.** Two sources tell of a card. The chat's ended at the tap; the hooks' wait ends only with the call. With the chat's card
gone, the wait also lost its "the page can take it", so the words sent him to Discord.

**Choices**

- **The tap alone is not enough.** The channel must have taken the answer, in time. Until then it is "on its way", and after
  two minutes it is a wait again, with what is known. A card still open must never read as answered.
- **One place, the needs-you store,** not each reader. A reader added later gets it right with no work.
- **In doubt it waits.** Two cards at once, or a second card of the same run: a prompt is answered only when every card it can be was.
- **The Loops line does not guess.** It can't know that an allowed command is its restart, so it says where its card is.
- **Discord is named nowhere for a card.** The page and pushes say Needs you, or the terminal at the Mac mini. Only a prompt
  with no card here names it, until Discord is switched off (Ultron's L5: he may be out, and it still works there).

**Round 2, after Ultron's review (GO; his M1, L1, L2, L4 and L5 done the same day)**

- **M1: a prompt that never got a card could be marked answered by another's card.** Two guards, each enough for his example:
  only a card relayed at most 15 s before the Notification can mark it, and a Bash prompt that the command hook reports with no
  card near is never marked.
- Such prompts are real: 12-09 19:15:48, 12-18 16:32:54 and 12-22 09:27:15 UTC. Jarvis traced the last two (not the first) in the
  transcripts: Claude Code's built-in check on a removal whose target it can't resolve (an `rm` with a variable). It
  asks in the terminal only, relays nothing, and refuses by itself after 2 minutes, so a false mark on one costs little. Both
  guards stay, since another kind may not end by itself; nothing more is built for it.
- **L1:** an Allow is "taken" only if the channel's relay was still in allow mode by its last report. **L2:** a mark in
  `needs-you.json` needs the message log's word. **L4:** the restart sheet names the lead's own allowed command that still runs.
- **L3, a condition: before hooks that name the tool (`PermissionRequest` entries) are installed, `judgeWait` needs a fresh
  review.** Neither guard of M1 is asked for a named ask, so one with no card could take another's by its tool and time.

**Left**

- **It rests on one assumption about Claude Code:** one permission Notification for each prompt, some 6 seconds after it shows. Not proved from
  the program. A second one for the same prompt, after the answer, would show it as waiting until its call ends.
- A tap in those first seconds, before the Notification, leaves one that comes after the answer: the wait then lasts until
  the call ends, as before this build.
- A card queued behind another is relayed long before its own Notification, so once answered it still reads as waiting until its call
  ends (M1's price, the safe way round).
- A prompt with no card and no command report (any tool but Bash) that shows within 15 s of another's card can still be marked by it. So can
  a Bash one if the server restarts in the 6 s between its report and its Notification.
- The channel tells its relay mode with each heartbeat. A switch to deny-only since the last one is not seen yet, and an Allow dropped
  in that gap still reads as taken.
- "Answer it in Discord" is not true of the terminal-only prompts above, which Discord never got; the terminal half is. It is right
  when the prompt was relayed while this server was down.
- A server that was down for over two minutes between the tap and the channel's acknowledgement reads the answer as not known to have arrived.
  So does this build for a card answered under the server before it: the card that allows the go-live restart itself may say so
  until its command ends.
- A subagent's card answered before a sessions pass found its thread (up to a minute) is named as the lead's.
- The lead's repo still names Discord: `jarvis/routine.py` ("answer it in Discord or the terminal") and
  `jarvis/answer_watch.py` ("Answer the card in JarvisOS chat, Discord or his window").

**To take it out:** `cardsFor` and `approvalsAnswered` in `server.mjs`. Without them the store marks nothing and the page says nothing of it.

**Checked.** Web 771/771 (8 new), also in `TZ=Asia/Tokyo`. Server 3,454 tests (29 new), 81 failing in the sandbox, the same names as at 132b6cd
there. 58 deliberate breakages: 55 caught; of the others one is equal in effect, one was a second guard, now gone, and one is a second guard that no test reaches (`card` taken off an unpaired wait in `mergeCardWaits`). Headless Chrome over the real chat routes, stores and
waits, 390, 820 and 1440 px, light and dark (`check-after-allow.mjs`, new, 198 checks): the Agents box and Needs you with a card open, tapped,
taken, on a second page, once the call has ended, and with an answer not known to have arrived; for the lead's card and a run's.
The page at 132b6cd with the new server, and the new page with the server at 132b6cd: both work, with the old words where the old half says them.
Round 2: web 773/773, server 3,471 tests with the same 81 failing in the sandbox; 41 more deliberate breakages, all caught (one only after
a check was added); 258 browser checks, with a prompt that has no card (Discord on and off) and the restart sheet's line.
**Not checked:** a real iPhone or iPad, a real approval card from Claude Code, a push on a device, and Deny in the browser (it is in the tests).

## 163. Copy a command, paste its result (board 5f602302, "single pane" build 12; built 2026-12-22 on `pepper/copy-commands-1222`, base 132b6cd, not committed; page only, so a web build and no restart)

How it works: README, "Copy a command, paste its result". Written from "Build 12" of the planner's sketch of 2026-12-22. §162 is another
build, made the same day.

**Found on the way, fixed**

- **A code block did not keep its tabs.** The parser turned the tabs at the start of every line into spaces, code too, so a
  copied Makefile or `<<-` heredoc would have been another text. Now a block keeps them (`raws` in `markdown.js`), also in a list.
- **A long paste into the message box was cut to 8,000 characters without a word:** the browser does that by itself. A
  paste by hand that does not fit is now refused with words.
- **A reply on a card can end in half a command** (it holds the first 4,000 characters). That block has no Copy.

**Choices**

- **Copy is under the block, not in its corner:** he passes the last line on the way to it. Left, away from the reply arrow and Send.
- **Every code block has both buttons,** a log or a table too: the page can't tell a command from other code.
- **The other spaces count as hidden** (a no-break space above all), as on an approval card. The brief named the page's
  check alone, which lets them through; in a command they look right and are not.
- **"3 lines. Pasted into a terminal, each may run on its own."** Terminals with bracketed paste wait for Enter; not all do.
- **Take it out,** since the clipboard may hold something else by then, a password for one.
- **Tapping Paste the result with the command still on the clipboard** says so, and puts nothing in.
- **With an approval card up, the box stays one line tall** after a paste, showing the result's last line, until he touches
  it, and the reply line goes above the card (for the reply arrow as well). Otherwise the tap would have moved Allow and Deny.
- **What he pastes by hand after a refusal goes in as plain text,** not in a code block.

**Left**

- A message with several commands: the reply names the message, not which command.
- A result over 8,000 characters has to be shortened by hand. A button for "only its last lines", with a line that says
  so, would be a small step if it comes up.
- A command edited by the lead between the reading and the tap is copied as it is now. "Copied" ends with the edit; nothing else says so.
- Look-alike letters (a Cyrillic a) are not marked.

**To take it out:** `tools` in `Chat.jsx` and `Outcomes.jsx`. Every block is then drawn as before.

**The put-off table** (board db7ece05): `server/test/fixtures/put-off-cases.json` and `put-off-cases.test.mjs` came with this build, as the
lead's repo has them. The brief there runs the same cases over its copy of the Not now rules.

**Checked.** Web 777/777 (14 new), also in `TZ=Asia/Tokyo`. Server 3,427 tests, 81 failing in the sandbox, the same names as at 132b6cd
there; the only change is the table's 2 tests, which pass. 69 deliberate breakages, all caught, two of them after a test was
added. Headless Chrome with a stand-in for the clipboard (the real one is never touched) and invented messages, over the real send, store,
approvals and answers, at 390, 820 and 1440 px, light and dark (`check-copy.mjs`, new, 202 checks: the exact text, the room each
button takes, a refused, missing, empty or slow clipboard, a draft kept, too long, a held Enter, an approval card up, a reply
on a card, contrast, names). It found two faults that the unit tests had passed: the block did not wrap, and the card didn't know that a
reply was cut. Then the cards' checks of before: those that fail there fail by the same names on 132b6cd.
**Not checked:** a real iPhone, iPad or Safari, so its Paste prompt, its keyboard after a paste, and the way to Termius and back.

## 164. Waiting on your word (board c7492856, "single pane" build 11; built 2026-12-22 on `pepper/your-word-1222`, base 1e7ee9a, not committed; the server and the page, so a restart and a web build)

How it works, and the order of going live and back: README, "Waiting on your word". The board's writer in the lead's repo has the same
rules (`jarvis/board.py`, its own branch) and must not save a `word` ask before this server runs.

**The way back, in short:** the lead's writer stops making `word` asks. Then one board save that clears every ask of kind `word` (or
gives it another kind) and every `asked`, Done items included. Then the older server. The other way round, that server refuses every save until it
is done. It refuses a kept copy in `todos-history/` or an archived item with such an ask as well: each needs the same clearing before it is
restored (README has the steps).

**Who reads an ask's kind** (each was changed or looked at): `todos.mjs`; `answers.mjs`; `put-off.mjs`, `chat-routes.mjs` and `answers-routes.mjs`
through it; `proactive.mjs` and `proactive-text.mjs`; `morning-words.mjs`; `bin/ask-print`; on the page `waiting.js`, `answers.js`, `put-off.js`,
`question-run.js`, `headsup.js`, `Waiting.jsx`. The idle wake-up and the bundles skip any item with an ask, whatever its kind. `find.mjs`, the push
texts, the counts on the tab and the icon, the Board tab and the mod don't read it.

**Choices**

- **Left out of "Answer one at a time",** not shown there without buttons: a screen with nothing to tap but Skip would be in the way. The
  counts agree, and the end says how many wait in Chat.
- **What the line calls an ask comes from its first word** (C&P, Release, Restart), else "go-ahead". Guessing from the middle would call "Nothing to C&P" a C&P.
- **To push is not in the line.** A staged repo is not a recorded question, and it has its own tile.
- **"Nothing is waiting on you" is gone from the empty list** ("Your list is empty."): under the new line it would have claimed what
  the line is careful not to.
- **The server takes `next` off a done item without a word,** also when the save itself puts it there. The lead's writer refuses that second case on its side. Here a
  refusal could fail a Done tap from a page with an older list.
- **An answer to a question that has become a `word` ask** gets the 409 of a changed question; what he typed stays in Needs you.

**Found on the way, fixed:** the tap on the line sometimes opened the card without going to it, on a phone after a scroll. An effect from the
render before took the target. It is state now (`goTo` in `Waiting.jsx`); only the browser check sees this.

**Ultron's lows, fixed in the merge with §165** (2026-12-22, on `pepper/builds-11-13-1222`)

- **L1, "Nothing is recorded" from an old board.** A failed re-read left `loaded` and `error` as they were. `useBoard` and `useDashboard` now keep when
  the last good read began (`readAt`; a save the server took counts), and past 3 minutes the line says that time. A page just back says it is checking for
  up to 30 s, drawn in the event that shows it, so the old words don't get a frame. An answer that began before the last good read is dropped.
- **L2,** the way back, above and in the README. **L4,** Your answers says of a question that became a `word` ask that it waits for his own words in Chat. **L5,** the
  notes that no page shows `next`: §165 does.

**Left:** L3, who may write a `word` ask while the board token is off, waits for the token's switch-on. The line does not count asks put on the
board as `decide` that are really a C&P: they need their kind changed by hand. The rest of Needs you did not say that the board is old; it does since §166.

**To take it out:** the way back above, then `WordLine` in `Waiting.jsx` and `wordCard` in `waiting.js`.

**Checked.** Web 803/803 (16 new). Server 3,487 tests (14 new), with the same 81 failing in the sandbox as at 1e7ee9a, by name. 30 deliberate breakages:
29 caught, one of them after a check was added, and one was a rule with no effect, now gone. Headless Chrome over an invented board and the real routes, at
390, 820 and 1440 px, light and dark (`check-word.mjs`, new, 149 checks): none, one, several, with a restart card, with an approval
card, in the run; the message box focused and empty; contrast; long words. The page before this build over this server shows no
card for such an ask, and this page over the server before it works.
The lows: web 829/829 on the merged tree. `check-stale.mjs` (new, 50 checks, 390 px, light and dark, the page's clock moved by hand): the board and the dashboard failing after a good
load and coming back, beside a count, 8 hours asleep in view, 5 hours hidden, a minute away, back with the server gone.
**Not checked:** a real iPhone or iPad (iOS may not raise the keyboard for a cursor set by the page), and a real `word` ask from the lead's writer.

## 165. Up next: the builds running, why no other starts, and what comes next (board 93133dbf, "single pane" build 13; built 2026-12-22 on `pepper/up-next-1222`, base 1e7ee9a, not committed; server and page, so a restart and a web build)

How it works: README, "Up next: the builds running, and what comes after them". §164 is another build of the same day; it
brings the server's checks for `next` and the ask kind `word`.

**Choices**

- **Never "room for 1 more".** The only number the server has is the 2 below which the idle wake-up asks. There is no
  upper limit anywhere, so with 2 running "room for 0 more" would be false, and "room for 1 more" a guess. It says what is true: "Below
  2, JarvisOS asks Jarvis to start another", and with 2 or more "Jarvis keeps at least 2 going while usage allows, and may start more".
- **At a limit it says "JarvisOS asks Jarvis for no new build", not "no build starts".** The lead does start one over the line at times:
  when the owner said to use it all, or with the reset close.
- **A subagent's card is no reason.** It stops that run ("1 of them waiting on your OK"), not another build. The lead's own does.
- **The lead's card is dropped as soon as the dashboard's newer read has no such card,** so nothing says it waits after Allow (§162).
- **Two items with one number are both left out.** Showing the first would be a guess.
- **The titles come from the board the page has,** so a paired device isn't needed for them, and the server sends none.
- **The order's time is a look every 5 minutes, not a hook on the board's writes:** that would have touched `todos.mjs`, which §164 changes.
- **`proactive.mjs` is not changed.** `server.mjs` puts `builds` beside the check's view.

**Left**

- An item marked next that is already being built still shows as next: no run names its board item. The lead clears the mark when he starts it.
- The channel gone while the session is up is not told apart: "offline" is the health panel's word on the session.
- A "This one first" button is left out until the list has been used (the planner's word).

**Checked.** Web 807/807 (20 new). Server 3,486 tests (13 new), 81 failing in the sandbox, the same names as at 1e7ee9a there. The new tests
also in `TZ=Asia/Tokyo`. 47 deliberate breakages, all caught, one of them after a test was added. The real `server.mjs` from a
scratch copy, on its own port, board and home: the part is in the paired device's answer, 401 without a device, 403 without the login, and
nothing of it in the dashboard. Headless Chrome over the real stores and routes with an invented board, 16 cases at 390, 820 and 1440 px, light and
dark (`check-up-next.mjs`, new, 611 checks): three marked, none, two with one number, all wrong, a finished one, each reason, unknown
kinds, limits not read, an old order, a server from before this, a device that isn't paired; the tap opens the item and sends no write.
**Not checked:** a real iPhone, iPad or Safari; the live board and its limits; the merge with §164 (its `headsup.js` change is another line).

## 166. Four everyday things: photos of a held message, HEIC from the page, an archived item's button, an old board in Needs you (boards 3076dfea, 851e7078, 4c71e349 and §164's "Left"; built 2026-12-22 on `pepper/everyday-1222`, base a92f196, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "A held message's photos" (under Late sends), "From the page" (under "Shortcut keys", A HEIC photo), "What came of
your answers" and "Waiting on your word". All four were still true at a92f196.

**Choices**

- **The server names the uploads it does not have (`gone`), and the page asks nothing first.** A question before every send would be one more
  request, and its answer could be old by the time of the send. A server from before this says it in words only; the page knows those too, and
  uploads all the message's files again.
- **Once by itself in a try.** An upload that is gone again right after ends the try with words; the next tap starts anew.
- **No "Send without the photo".** The brief says never without its photos. Discard is there, and the words can be copied.
- **Added photos don't send by themselves.** Picking is not a send; Send now is one more tap.
- **The page keeps a copy of a PDF's or a HEIC's bytes from the start.** Before, it held the picked file, which a phone can take back. Photos it can
  read were its own JPEGs already.
- **HEIC from the page follows `chat.shortcutHeic`.** That is absent in the live config, which means refuse, and it is off because `sips`
  decodes outside bytes with no sandbox (the review of the Shortcut route asked for a `sandbox-exec` wrap first). Turning it on for the page alone would
  have gone around that. So as things stand such a photo is refused in plain words, where it was taken and could not be opened.
- **The metadata is taken out in our own code,** since whether `sips` keeps it was not measured (it can't write in the sandbox). Shortcut shares are left as they were.
- **"Open in the archive" goes to the archive's copy and says "From the archive" there,** scrolled into view like an item from Find.
- **A dash, not a grey number.** A zero is the one number that reads as "nothing to do". A count of cards that are there stays, under the time it is from.
- **To push and Alerts have the dashboard's age, the rest the board's.** The two reads fail apart. Post drafts have a read and words of their own.

**Left**

- A `sandbox-exec` wrap for `sips`, as voice notes have; then `chat.shortcutHeic: "convert"` in `server/config.json` and a restart.
- A held message lives in the page's memory. If iOS ends the page, the words and the photos are gone, as before.
- The buttons of a message that fails at the end of the thread came up under the message box: fixed in §168.

**To take it out:** revert the commit, build the page and restart. Nothing stored changes shape: no new field, file or setting.

**Checked.** Web 852/852 (23 new), the new files also in `TZ=Asia/Tokyo`. Server 3,512 tests (12 new), 81 failing in the sandbox, the same names as at
a92f196 there. 63 deliberate breakages: 61 caught, two that change nothing seen from outside. Headless Chrome over the real routes with an invented board and chat, at 390,
820 and 1440 px, light and dark (`check-everyday.mjs`, new, 138 checks): an hour passing on both clocks, an upload that fails halfway, two taps on
Send now in one go, a photo the page can't read any more and the one picked for it, a HEIC with an invented converter that works and one that fails, the archive's button
and Back, an old board with and without cards. `check-stale`, `check-word` and `check-outcomes` (its words brought up to date) pass on this build. The new page over the
server from before it sends held photos again as well, and keeps a HEIC as before; the old page over the new server reads as it did.
**Not checked:** a real iPhone or iPad, and Safari; a HEIC through the real `sips` on the mini (the suite's own test of it can't run in the
sandbox); desktop Chrome with a real HEIC; the live board.

## 167. What is live: the model, the server and the page in one line under the Now chip; a held message keeps its photo (board c151649b, "single pane" build 15, and L1 of Ultron's 2026-12-22 lows on §166; built 2026-12-22 on `pepper/whats-live-1222`, base 0e2b8e8, not committed; server and page, so a restart and a web build, in either order)

Jeff, 12-22: "how do you know which version of opus you're running? You could be on 5 for all I know." How it works: README, "What is live".

**Choices**

- **The line says "Server", not "Control Room"** as the brief had it: since the rename (§80) no shown words say Control Room, and a test holds that.
- **The build names its commit.** The brief said merges since the build was made. By time that goes wrong: a commit made before a build can land after
  it, and would read "up to date". So `vite build` writes the commit into `build.json`, and the page part starts with the first build after this lands.
- **Against the branch `main`, not HEAD.** The restart card compares with HEAD and waits while the checkout is on another branch; this line needn't.
  So for a moment the two can differ, and the line says "its card is in Needs you" only when the card is there.
- **A failed look takes the last answer away** instead of keeping it with an old time.
- **The chip has the whole name too,** "Opus 5.6" in place of "Opus", and none before the session's first answer.
- **L1:** a message's uploads leave the waiting list just before the save and come back if it fails, unless a message already has them. With two sends of
  one file at once, the last to end decides. The sweep also looks again at each file just before it takes it. While the save runs, its sender still sees the photo.

**Left**

- L2 to L4 of Ultron's lows on §166.
- A hand edit to a server file with no commit isn't seen, and neither is a merge not yet in the checkout's `main` (README).

**To take it out:** revert the commit, build the page and restart. Nothing stored changes shape. A `build.json` with a commit in it does the old page no harm: it reads the id alone.

**Checked.** Web 860/860 (8 new). Server 3,532 tests (20 new), 81 failing in the sandbox, the same names as at 0e2b8e8 there. The changed test files also pass in
`TZ=Asia/Tokyo`. 65 deliberate breakages, all caught. Scratch git repos: a land that touches only `web/` and the build that clears it, a checkout on another branch, notes and
tests only, a change taken back, a build from changed files, reads that fail, hang or go old. Headless Chrome with invented data at 390, 820 and 1440 px, light and
dark (`check-whats-live.mjs`, new, 8 cases, 312 checks); `check-up-next` and `check-everyday` pass on this build. The real `server.mjs` on a scratch repo,
home and port, with a stand-in for `git-read`: two lands and a build seen through `/api/dashboard`. The real `git-read` on the real checkout, read only: a look takes about 75 ms, half a second when
something moved; the lead's real transcript reads "Opus 5.6" and 2.1.354.
**Not checked:** a real iPhone or iPad, and Safari; the live server and page; a real model switch.

## 168. This device first; a failed message's buttons in sight; a half-written chat line takes nothing with it (boards a97c82ef, "single pane" build 16, and 0c5390ba, and L3 of Ultron's 2026-12-22 lows on §167; built 2026-12-22 on `pepper/this-device-1222`, base a75cf26, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "Needs you by place" (This device first), "The store" and the Chat tab's ticks and Retry.

**Choices**

- **The start is the place filter that was there, picked by the page.** So what is urgent elsewhere, the approval card, the one-at-a-time run and
  the chips work as they did for a tap.
- **Cut at the first 9, unlike a place he picks.** With dozens to answer here, the whole of them would push the rest of the Overview far down the phone.
- **The phone's line names every place that has something,** a website and "no place set" too, not only the mini and the Pi: the start takes those away as well.
- **An empty start ends for good.** Otherwise an ask that comes in later would swap the list under his finger. It never changes under an open run.
- **An answer that did not go is among the urgent ones** above the start (not above a place he picked, as before).
- **"Show all 27" shows all 27,** not the first 9 with a second Show all under them. A tap on the lit place gives the usual first 9.
- **The chat follows its end until he scrolls up himself.** Asking "is he near the end?" when the buttons come up goes wrong while the page still
  glides down to a long message, and after the buttons have already moved the end away.
- **A failed chat write is cut back, and only when what stands there is the start of that very write.** A line break before the next message alone would
  save that one, but a whole line whose sync failed would come back after a restart beside its second send, with the same number.
- **Half a line found at start stays in the file.** It is the only trace of what was being written.

**Left**

- L1, L2 and L4 of Ultron's lows on §167.
- `server/history.mjs` adds its lines the old way; there a torn line costs two usage readings, no message.

**To take it out:** revert the commit, build the page and restart. Nothing stored changes shape; a file with half a line in it reads the same in the older server.

**Checked.** Web 869/869 (9 new). Server 3,537 tests (5 new), 81 failing in the sandbox, the same names as at a75cf26 there. The changed test files also in `TZ=Asia/Tokyo`.
44 deliberate breakages, all caught, and the five new server tests fail on a75cf26. Headless Chrome with invented data (`check-this-device.mjs`, new, 179 checks): an iPhone at 390 px, an iPad that says it is a
Mac at 820, a Mac at 1440, light and dark, that the whole list never shows for a moment first, a place that empties or fills while he looks and under
a run, an approval card and a P0 above the start; for the chat also 390 by 430 px, short and long messages, a fast and a slow failure, with and without
motion, and scrolled up. On a75cf26 the buttons were 87 px under the message box at 390 px, and 37 at 820 and 1440. Of the older checks, places, stale and unsent pass; run, word and place-run fail or stop at the same steps as on a75cf26.
**Checked on a real iPhone** (live on 9bf9100): in airplane mode with the keyboard up, Retry and Discard are both in sight above the message box.
**Not checked:** a real iPad; a disk that is really full (the failed write is simulated); the live board.

## 169. Since you were last here, and five small ones (board f2de89a1, and lows of Ultron's 2026-12-22 reviews of §167 and §168; built 2026-12-22 on `pepper/since-1222`, merged as main f802500; server and page, so a restart and a web build, in either order)

How it works: README, "Since you were last here".

**The small ones**

- The drafts' note is there in the opening view of a phone or a pad too, and "8 wait at the mini, 2 drafts." counts them.
- A jump from Find to a message stops the chat following its end, so the next message doesn't pull it away.
- A start keeps one of two stored lines with the same `clientId` when they are alike in all but number, id and time, and no reply names the first: the
  one trace of a failed write that could not be taken back. Anything else keeps both. The chat file has one writer, which a comment there now says.
- A transcript line dated more than five minutes ahead no longer blanks the model's name in What is live.
- A chat message that never reached the server says "Not sent: you're offline" or "Not sent: can't reach Jarvis", not Safari's "Load failed" (from the iPhone check above).

**Choices**

- **The starts have a ledger of their own.** The heal ledger was to be the source, but it holds only the cards the server offered; a restart the lead makes isn't in it.
- **"Went live" is a start on another commit than the start before.** A crash or a restart on the same code is not an update, and two merges taken in one restart are one.
- **The questions need a ledger too:** the board says what is asked, not since when. A reworded question keeps its time.
- **Nothing found is no line,** and neither is the session's peak alone, so he can't take a quiet page for a check that passed.
- **A part that is short is said to be:** "at least", or by name. A read that fails later in the visit takes nothing back that was shown.
- **Jobs open Needs you's Alerts,** where a failed job's card is. The Schedule shows today only.
- **By the server's clock,** so a phone set to a wrong time counts right, and a mark ahead of the clock starts over.

**Left**

- What isn't counted (README's list). The one that may be missed most: a new page build with no restart.
- `since.mjs` waits for the notifier's file to know when an alert with no time of its own began; one not told yet counts as new.
- Nothing says on the card itself which question is new.

**To take it out:** revert the commit, build the page and restart. `starts.json`, `asks-seen.json` and the browser's `jos.since.here` are then read by nothing and may stay. Nothing else stored changes shape.

**Checked.** Web 887/887 (18 new). Server 3,573 tests (36 new), 81 failing in the sandbox, the same names as at 9bf9100 there. The changed test files, and the whole web suite,
also in `TZ=Asia/Tokyo` and `America/New_York`. 114 deliberate breakages: five got through at first, closed by a stronger test or by taking the needless line out; all caught now. The real
`server.mjs` started three times on a scratch home, port and board with a stand-in for `git-read`: a first start, a new commit, the same commit again, a run that finished and a question put on
an old item, the refusals, and nothing of it in the log or `/api/dashboard`. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-since.mjs`, new, 164 checks); this-device,
places, up-next, whats-live and unsent pass on this build. The Find jump fails there on 9bf9100, with the page's scroll events held back. The usage history and transcripts of the mini, read only: no hole over half an hour in a week's readings.
**Not checked:** a real iPhone or iPad, and Safari (above all what "here" is there after a night in the background); the live server's own first count; a real land seen through the real `git-read`.

## 170. Room in this session: where the session window is heading, under Up next; and five lows of §169 ("single pane" build 17, and Ultron's 2026-12-22 reviews of §169 and of this; built 2026-12-22 on `pepper/session-room-1222`, base f802500, merged as main 1ff3060; server and page, so a restart and a web build, in either order)

How it works: README, "Where the session is heading, from its last hour", and "Since you were last here".

**Choices**

- **A figure only when the hour ran evenly.** The spread between the hour's thirds decides between a figure, a range and nothing. The replay
  showed the plain projection far off at the start of a window and close only later, and that spread told the two apart.
- **Nothing in a window's first hour,** though the plan said its first tenth (half an hour): "the last hour's pace" is not true there, and the replay was at its worst.
- **Beside `pace`, not in it.** The `projection` alert reads the session's `pace.projectedPct`; an hour's pace would set it off and take it back.
- **"It may end lower" with no build running.** With builds running and a slow last hour it says nothing of the sort: a new build's pace isn't known.
- **The words are the page's, the numbers the server's.** An older server sends none, and there is no line.

**The lows**

- L1: a message sent again more than five minutes later no longer leaves two lines after a restart (`meta.composedAt` doesn't count).
- L2: a rollback is said as one, and an update that was taken back is not counted. A commit of notes alone still counts: only its hash is kept.
- L3: a question that went keeps its time for a day. The same question put back within the day is then not new; other words on the item are, unless
  the server restarted in between (the words are never written to the file).
- L4: a credits panel that can't be read makes the alerts "at least" or "couldn't check"; a restart makes them "at least".
- L5: a service already down before a restart is not new. The time first told was not enough alone: the notifier forgot it in the five minutes
  a fresh server needs to call a service down, and told the outage again. It no longer does, but for the lead's own session, which is told
  again on purpose, and so counts as new.
- Both new stores sweep their temp files at start.

**From the review of this build** (a medium and three lows)

- M1: L5's fix kept every told service for ten minutes after a start, so the next outage of a service was never told when it came within them, or
  when the service had been up only over restarts less than ten minutes apart. In those minutes a service read as up is now forgotten at once
  (`servicesUp` in `lib/push-alerts.mjs`); down, unknown and no longer listed are kept. The events' ledger is cleared by the same set, so it had the same hole and has the same fix.
- L1: "just before it ends" is said only when the earlier of the two times is there too; else it is from when to when.
- L2: an acknowledged outage is told again after a restart, and counts as new. **Left, and said in the README.** The ack holds the time the service
  was first seen down, which a restart starts anew. Keeping that time in a file would do it, but a service that came up and went down while this server was off
  would then be the old outage still, and its ack would silence a new one. One alert too many is the better mistake.
- L3: "it would be full", not "it is full".

**Left**

- The line knows nothing of what is planned: a build about to start or end moves it. It is a pace, and says so.
- A day of finished sessions with the line on would tell whether 10 and 40 points are the right cuts.

**To take it out:** revert the commit, build the page and restart. `asks-seen.json` gets a `gone` part, which the code before it ignores and drops.

**Checked.** Web 894/894 (7 new). Server 3,592 tests (19 new), 81 failing in the sandbox, the same names as at f802500 there. The changed test files, and the whole web suite,
also in `TZ=Asia/Tokyo` and `America/New_York`. Deliberate breakages, 77 and then 19 of the review's fixes: seven of the first got through at first, closed by stronger tests or by taking the needless line out; all caught now. The heading was
replayed over the finished sessions of the usage history, read only. The real `server.mjs` started four times on a scratch home, port and board: an update, a restart, a rollback, a board that
lost its questions, two leftover temp files. Headless Chrome with invented readings at 390, 820 and 1440 px, light and dark (`check-up-next.mjs`, seven new cases, 870 checks; `check-since.mjs`, 164); after the review the seven cases again (259) and the four starts.
**Not checked:** a real iPhone, iPad or Safari; the line on the live server's own next readings; a service really down over a restart (the notifier's passes were run by hand).

## 171. Before bed: what could stop the night, on one folded line from 8 PM to 2 AM; and two lows of §170 ("single pane" build 18; built 2026-12-22 on `pepper/before-bed-1222`, base 1ff3060, not committed; server and page, so a restart and a web build: restart first, else the line says for that while that it couldn't check the session limit)

How it works: README, "Before bed".

**Choices**

- **"Nothing is marked next" was dropped.** The lead also starts work with no `next` mark, so it stops nothing, and the row
  would soon be read past. "Everything marked next waits on you" stayed: it is true as it stands, and the row adds that other work can still start.
- **A card brings it back by its time, not by a count.** The mark holds the times of the cards that waited when he closed it. Each has two (the prompt's and
  its card's), and either is enough, since a card is listed under the one before it has the other.
- **The rows in the order of what they stop,** so the line names the worst. The lead's own card comes before an older one of a run's: it stops all he does.
- **It waits for every check, up to half a minute,** and then speaks once, rather than growing row by row.
- **The session's row is about the wake-up's stop, not about full:** at that percent no new build is asked for. It gives the reset beside it.
- **The notifications' row leaves Macs out.** Nobody takes one to bed, and it would be the same line every night.
- **Its own words for a night's reminders come from the server** (`night`), as `approvalReminders.night` is in `server/config.json`, which the page doesn't see.
- **`Strip.jsx`** is the folded line taken out of `Since.jsx`, whose look and words are as they were.

**The lows**

- N1: a minute in which a service reads as unknown no longer lets go of what was told, at any uptime. So one unreadable minute in an outage doesn't
  push it again, and neither the events' ledger, which is cleared by the same set. Down is not held in that way: it needs nothing, and an ack's expiry is told as before.
- N2: "full between" and "as early as" never give a time after the session's end (`nearFive` in `web/src/lib/orbit/up-next.js`).

**Left**

- A service that is unknown for over ten minutes right after a restart and then turns out to be down may be told once more, as before.
- A post draft that waits for his review is not in it; it stops no build.
- The card's row is as old as the page's last read, 30 seconds at most while the page is open.

**To take it out:** revert the commit, build the page and restart. `jos.bed.closed` in the browsers does no harm.

**Checked.** Web 917/917 (23 new). Server 3,596 tests (4 new), 81 failing in the sandbox, the same names as at 1ff3060 there. The web suite and the changed server test files
also in `TZ=Asia/Tokyo` and `America/New_York`; the hours at 7:59 PM, 8 PM, midnight, 1:59 and 2 AM, and both changes of the clocks. Deliberate breakages, 91: twelve got through at first, closed by stronger tests or by
taking the needless code out; all caught now. The real `server.mjs` started twice on a scratch home, port and board, for `night` with and without the setting. Headless Chrome with invented
data at 390, 820 and 1440 px, light and dark (`check-bed.mjs`, about 180 checks: every row opens its place, the edges of the hours with a shifted clock, eight states of the notifications, closing, a later card, reads that fail);
`check-since.mjs` and `check-up-next.mjs` again on the same build.
**Not checked:** a real iPhone, iPad or Safari, so the notifications' row against real ones; the line on the live server's data; a service really down.

## 172. When JarvisOS can't be reached: one fixed screen in place of a blank page or the browser's error ("single pane" build 20; built 2026-12-22 on `pepper/unreachable-1222`, merged as main 1d05b53 and live that evening; Ultron's five findings fixed the same night on `pepper/reload-fix-1222`, not committed; page only, so a web build and no restart)

How it works, and the way back: README, "When JarvisOS can't be reached".

**A decision this changes.** `sw.js` had no fetch handler on purpose, because a cached page once saved an old board over a newer one. It now has one that keeps a
single fixed screen with no board code, checked by its bytes, and never the app, its assets or an API answer.

**Choices**

- **Tailscale Serve's bare 502 counts as "no server".** The brief said "only when the network itself fails". But with this server stopped, Serve still answers, with
  Go's stock 502: no body and none of our headers. So the network never fails in a restart, the case Jeff meets several times a day. A 502 that carries the server's policy header is the server's own and passes.
- **The three files are checked by hash, when kept and when shown.** The server answers a missing file with the app's page, so a plain "cache /offline.html" against an
  older build would have kept the app itself: the very thing the old rule was there to prevent.
- **Three files, not one,** because the page's policy allows no inline script or style. The worker answers the two extra ones only by their exact paths.
- **No navigation preload:** WebKit bug 236483 had it opening home-screen apps on an empty page. A test holds it out.
- **No time limit in the worker on a page opening.** One would turn a slow connection into "isn't answering". A hung connection stays blank until the browser gives up, as before.
  Its reads of the kept screen do have one (3 s, and 15 s to fetch it), so a browser store that hangs can't hold up a page or a new worker.
- **The screen sets no next try once it starts to load the page,** or a slow load would be started over every 5 seconds, for good.
- **One reload, then JarvisOS starts inside the screen** (Ultron's medium, 2026-12-22). If the worker's requests failed while the page's worked, the screen reloaded
  every 5 seconds for good, and the help's minute began again each time. He proposed a marked address (`/?direct=1`) that the worker leaves to the browser. Not taken: a server
  that drops out just then would leave the browser's error or Serve's blank 502, with nobody there to try again; and the mark would have to be cleaned out of the address, the history and a bookmark.
  Started in place, the screen goes only when the app's style and script are in, and the address is never touched. The first try is still the plain reload, the way seen working on the iPad.
- **The kept screen's headers come from the worker's own code,** not from the copy, because the hash covers only the body.
- **A tapped notification with the screen open** moves its address to that tab, so the chat is what opens.

**The iPhone, from WebKit's own code and bug list (read 2026-12-22, not tried on a device).** For a page opening, WebKit gives a worker 70 s and then goes to the network
without it, and the same when the worker is stopped before it has answered. So a stuck worker can't hold a page *opening* shut for longer than that. This is true of openings only: every other request of a page under
a worker (its script, its style, `/api`) goes to the worker first with no such limit, so a stuck worker can hold those up; the way out is a new worker (README, "The way back").
The old bugs with home-screen apps and workers (225083, 211018, 256219) are closed. Bug 319985, files sent empty from pages under a worker, is closed as fixed: in WebKit's main line on 2026-10-10 and
on a Safari release branch on 2026-10-17. The bug doesn't say which iOS has it, and reports go up to iOS 27, so the page keeps sending a copy from memory.

**Seen on Jeff's iPad on 2026-12-22, at 1d05b53:** reopening, the chat, a photo, the screen with Tailscale off, and JarvisOS opening by itself when it came back.

**Still owed on a device**

- After a minute with Tailscale off, Bring Jarvis Back opens, and coming back to JarvisOS works.
- JarvisOS starting inside the screen, in Safari. By hand: open JarvisOS in a Safari tab, turn Tailscale off, reload the tab (the screen), turn Tailscale on. The reload that he made himself counts as the one reload, so it starts in place.
- A push arrives and its tap opens the chat; VoiceOver reads the two lines that come after a minute.
- The same on the iPhone.

**Left:** no offline board or chat, and no queued sends, as planned. Build 21 also touches `sw.js`, so it goes on top of this. With the Mac asleep, an iPhone may get the browser's error rather than the screen
(README, "Known limit"); a limit in the worker a little under WebKit's 70 s would bring the screen instead. Not built: it changes the choice above.

**The five findings, checked (2026-12-22).** Web 946/946, also in `TZ=Asia/Tokyo` and `America/New_York`; the four server files that read these ones, 72/72. 111 deliberate breakages, all caught. The real `server.mjs` with headless
Chrome: 1d05b53's screen going round with the server up, and out of it by itself once the new worker is served; a worker that never reaches the server, ending in JarvisOS after one reload, the page the same as in a plain opening; the
page never coming, ending in the help; a server that drops again before the page, its style and its script; tonight's worker to this one; the way back from both; and every earlier case again.

**Checked.** Web 914/914 (20 new), also in `TZ=Asia/Tokyo` and `America/New_York`. Server 3,592 tests, 81 failing in the sandbox, the same names as at 1ff3060 there. 62 deliberate breakages, all caught; five got through at first, closed by
stronger tests or by taking the needless line out. The real `server.mjs` on a scratch home, port and board behind a stand-in for Tailscale Serve, with headless Chrome: stopped and started, no network, its own 404, 500 and refusal, a new build
while up and while down, a device with the old worker, a broken screen, real pushes with the server up and down, both ways back, a worker that answers every page wrongly, and the
minute at 320, 390, 820 and 1440 px, light and dark.
**Not checked:** a real iPhone or iPad, Safari, VoiceOver itself, and the live Tailscale Serve's 502 (read in its source and seen in a report by someone else, not tried here).

## 173. Ask Jarvis: a question about a board item, a Feed post or a file; and the four lows of §171 ("single pane" build 19, board 1910a82f for the lows; built 2026-12-22 on `pepper/ask-about-1222`, base 8c8c483, not committed; server and page, so a restart and a web build: restart first, else a message with a thing attached is not sent and says so)

How it works: README, "Ask Jarvis" and "Before bed".

**Choices**

- **The lead gets an id, never a title.** Even marked as not his, a title in the line is an agent's sentence in front of the owner's. The id is enough to look it up.
- **Changed goes, gone doesn't.** A question about an item that was edited a minute ago is still a question, and both sides are told. One about nothing would be a guess.
- **The button stays off the Needs you cards** (two boxes side by side), and is on the board's open card also when the item asks him something.
- **A post's button is one word in its header,** no line more; a card's and a file's are among the buttons they have. A file has it at its end too, since that is where he is when he has read it.
- **The draft moved out of the Chat tab,** since the tap comes from another one. It holds back the page's own reload while it holds words or photos.
- **Titles on the bubbles are read, not stored:** ten bubbles about one thing ask once, one read at a time, kept a minute.

**The lows of §171**

- L1: a later card listed under the closed prompt's time stayed hidden. The mark now keeps cards and prompts apart, each prompt with the latest time its card can have. A mark from before is read as cards.
- L2: a card closed in its first minute, listed by its prompt's time and later by its own, brought the line back once. The card on the page now gives its time to the prompt listed without one, when that is the only such prompt and no run's; else it counts as one more.
- L3: one failed read of the session limit made the line speak at once. The last answer stands until it is five minutes old, and a refusal ends it. Up next and Heads up read the same answer, so they stay too.
- L4: the lead offline is the first check and opens Restart Jarvis.
- **Left out: an alert when the job list itself can't be read for hours.** It needs a rule for how long, a place in the alerts' ledger and words for a cause that isn't known; that is a build of its own.

**Left**

- 6,000 characters is the page's rule, not the server's: a message sent past it by other means loses its last words at the channel's 8,000, as a full 8,000 with any note before it did already.
- A draft with words in it on a tab left open keeps an old page there until he sends or clears it.
- A mod-made item's id is said by its first 13 digits (its random part could spell a word), so two made in the same millisecond would read the same.
- A rewritten post counts as gone, since its id is a hash of its words.
- No button on an event line, an alert or a run.

**Ultron's review (3 medium, 8 low): what was fixed**

- M1: words whose thing was gone were sent bare, so a "yes" could answer something else. They go back to the message box instead, and he sends them.
- M2: Open Chat kept a reply begun earlier with nothing written, so his OK could be tied to another message. It goes too. With something written, both the thing and the reply stay:
  they are in sight, and dropping them would turn words about one thing into the word asked for here, which is M1 again.
- M3: to an item that changed since the tap, his words are said not to be the answer. To one that didn't, the line has the question's print and the check.
- L2, half: how a send ended is kept whatever tab he is on; before, a bubble stayed on Sending. L3: a card is paired with a prompt only when there is no doubt.
- L4: real lines come before every note on an imitated one, "Jeff has tapped" counts as an imitation, and the longest message with every note there is stays under 8,000 (the page's limit went from 6,500 to 6,000 for it).
- L6: a stored record that can't be read is said, never dropped.
- Left: L1, the other half of L2, L5 and L7 (why: §179, where L8 and the next review's N1 to N3 are fixed).
- A voice note that goes back to the box goes again as a recording with its words, no more marked as a voice note.

**To take it out: answer or close every open Ask Jarvis message first.** Going back to 1d05b53 drops the line from the stored messages, so after a restart they reach the lead as his words alone,
and a "yes" among them would read as the answer to something else. Then revert the commit, build the page and restart.

**Checked before the review.** Web 930/930 (13 new). Server 3,614 tests (18 new), 81 failing in the sandbox, the same names as at 8c8c483 there. The new and changed test files also in `TZ=Asia/Tokyo` and
`America/New_York`. Hostile titles, texts, asks, areas, file names and post texts, six kinds for each of the three things, against the line, the catch-up, the history, the stored record and the log: the
lead's line is the very one an innocent thing gets. Deliberate breakages, 49, one of which got through at first and is caught now. Channel 0.4.15's own text functions over 22 forms of the line: handed on unchanged, on the way in and in the history.
The real `server.mjs` on a scratch home, port and board: an item, a post and a file sent, a made-up file refused, a device without a cookie or with another login refused. Headless Chrome with invented data at 390, 820 and 1440 px, light and
dark (`check-about.mjs`, about 160 checks, with a waiting card, an unpaired device and an older server); `check-bed.mjs` again with the four lows; the checks of ten earlier builds on the same page.
**And after it,** on 1d05b53: web 953/953; server 3,614 tests, 81 failing in the sandbox, the same names; 20 more deliberate breakages of the fixes, all caught; hostile words in every field of a damaged record; `check-about.mjs` again
(181 checks: back in the box, the box in use, a send that ends on another tab). The channel's text functions hand the new forms on unchanged too. The real `server.mjs` and the other builds' checks were not run again.
**Not checked:** a real iPhone, iPad or Safari (whether the keyboard comes up by itself after the button, which iOS may refuse); a real message through the channel to the lead; the live board, Feed and files.

## 174. Remind me: a time picked on a board item ("single pane" build 21, board 54b42be4; built 2026-12-22, the review's lows the same day, on `pepper/remind-1222b`, base ddba0c4, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "Remind me".

**Choices**

- **Tried before, sent after.** A stop in the moment between the two sends it a second time, under the same tag. The other order would lose it there, without a word.
- **Not re-sent, and no part of the re-sends:** he chose the time, and the card waits in Needs you. A push that no device took is another matter and is tried again.
- **Its own tag, no `Topic`.** With a `Topic` two reminders due at one time would have been one.
- **The address holds a hash,** not the item's id: the notification says nothing of the item, also to who reads its payload.
- **A tap carries the time the page showed,** so Clear reminder on one device can't undo Remind me in 1 hour on another.
- **An item that asks nothing gets a card of its own** for as long as its reminder is due, with the start of its own words. It counts in the number, and in no place and no run.
- **In Needs you Clear reminder and Remind me in 1 hour stand on the closed card too.** On a card with an ask they are above it, and end nothing but the reminder. They said OK and In 1 hour at first: on a card that
  waits for his word an OK reads as the OK to that. In a narrow card they stand one above the other: side by side they are 309 px wide, and a phone's card has 286.
- **A line of its own under Due on the board's card,** not a fifth button in its last row. While the times are open the same button says Cancel.
- **A missing item keeps its entry until a day past its time.** A bad board write and its undo would otherwise take every reminder with them.

**Left**

- No list of all the reminders that are set: each shows on its item's card.
- An answer to a question with a reminder does not end the reminder; Clear reminder does. The item being finished does.
- Up to ten seconds late, by the look every ten seconds.
- After a restart a device that missed one another device took is not tried again.
- A device whose clock is an hour or more behind is told that the time has passed when it taps In 1 hour.
- Repeats, places, reminders with words of his own and telling the lead were left out by the plan.
- Low, from the review: a full disk together with a server that keeps stopping can send one again at each start. A reminder set in the very moment the server reads the board, on an item just opened again, can be taken
  and then dropped. A whole but empty `server/data/reminders.json` put there by hand before a start clears them all with no word. The old worker shows one still on its way as a chat message's.
  (`offline.js` knows the address `#reminder/…` since §179.)

**The review's lows, fixed (12-22).** The two buttons' words. Not now inside Answer one at a time ended no reminder (`answersEnding`, now one desk for the cards and the run). A tap held only its own item's buttons, so a
double tap could clear the next card's, which moves up into its place: now every reminder button of the page waits. A start read the first 60 entries, the oldest, while the cap counted only items on the board: a missing
item's makes room now, so there are never more than 60. An item marked done and opened again within seconds had lost its reminder without a word: the card says so. The test of Find's hook looked for a line that was gone.

**To take it out:** revert the commit, build the page and restart. 5db70c3 never reads `server/data/reminders.json`, and sends none while it runs; what passed meanwhile goes with "was due" if this comes back.
The old page reads a reminder's address as the Overview, and the old worker shows one that is still on its way as a chat message's, which opens the Chat.

**Checked.** Web 985/985 (23 new). Server 3,650 tests (36 new), 81 failing in the sandbox, the same names as at 5db70c3 there (ddba0c4 changed no server file). The new test files also in `TZ=Asia/Tokyo` and `America/New_York`, and both changes
of the clocks in a child of their own. Deliberate breakages, 64 and 23 more for the lows; the four that got through at first are a needless line, now gone, and three that are caught now.
The real `server.mjs` on a scratch home, port and board, with an invented push key and a `fetch` that only writes down: a restart before, at and after the time, killed in the middle of a push, back to 5db70c3 with
reminders stored and here again, a damaged file. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-remind.mjs`, 204 checks: two devices, no device, a card that waits for his word, a double tap over three due ones, Not now in the run, done and undone, an older server, an unpaired device, Not now, places, a
tapped address with the page open and from cold); the checks of Not now, Before bed, Ask Jarvis and the answers again and the run on the same page, all good.
Five checks of the run had failed on this page and on 5db70c3's: the check scripts were at fault, not the page. Four wanted the sentence about the steps as it was before §160 added "and they show here"; one tapped the
run's button where it lies below a 844 px screen, and with that the rest of `check-run.mjs` never ran. Both are mended.
**Not checked:** a real iPhone or iPad, Safari's own date and time box, a real push, what a Sleep Focus does with it, and that a tap opens Needs you at the item on iOS (it is this server's address and tag, read by the worker's tests and by a page opened on that address here).

## 175. Stepping out: what waits before he leaves, and a drafted message he sends himself ("single pane" build 23; built 2026-12-22, the review's two mediums and six lows on 2026-12-23, on `pepper/stepping-out-1222b`, base 801db77)

**Why.** Approval cards that waited while Jeff was away are the biggest stall: 28 of 232 cards made up 95% of the waiting, and half of those began in the daytime (the plan, `designs/2026-12-23-single-pane-builds-22-25.md`).
Before bed looks only at the night. **How it works:** README, "Stepping out". Page only: the server and the channel are untouched.

**Choices.**
- **"Use last time's words" was built and taken out before it went live.** It kept what he had added, for the next time, unless a list of words said it could be an OK. In review about 100 of 125 ways to give an OK or an exception ("Except the
  Pi.") passed the list, and no list can hold that. Don't build it again.
- **A message already in the box is never mixed or lost.** Words, a file, a file still being made ready, an Ask Jarvis thing and a reply all count. He opens it, or sets it aside whole. It comes back only by his tap: by itself, it could land
  under a second tap on Send.
- **Send, Enter and the approval cards' buttons take no tap from the one that fills the box until a second after the box is drawn,** because the button that filled it can stand where one of them is, and the first visit to Chat can take longer than
  a second to open. The cards use the hold the Overview's card has (`PermissionCard`'s `hold`); their own rules are as they were. A machine's Face ID ask, over the same box, isn't held: Face ID is the second step of its Confirm. Its Refuse has none and takes a tap at once,
  as that card's own rule wants; a stray tap there fails safe, and he asks again after 30 seconds.
- **The all-clear is about the work, not about him:** "nothing found that would stop the work". The rest is one row with Needs you's own number. `Waiting.jsx` tells it (`needsCount.js`), so there is one count. The row says "4 things wait", not "4 more":
  that number counts some of the sheet's own rows too.
- **Departures from the plan.** The words always name the day too ("until 6:00 PM on Tue, Dec 22"), so they read right the next day. Each card, and each ask for his word, is a row of its own. A session that waits on an answer in its
  terminal and a restart card that waits for a tap are listed as well. From 8 PM the sheet gives the count of what Before bed's line holds and a row that opens it, not the things again.
- **The lead's own waiting card** says that he reads nothing sent to him until it is answered, since the drafted message would wait behind it.

**Left.**
- Times are by the device's own clock: on a trip, "6:00 PM" is the time where he is, and the lead reads it as the Mac mini's.
- A message set aside lives in the page's memory, like any draft in Chat: closing the app loses it.
- On a phone, Back while the sheet is open leaves the Overview.
- It helps only when he taps it. Whether the waits get shorter will show in the approvals' log after a week or two.

**To take it out:** revert the commit and rebuild the page. It leaves nothing in the browser's storage.

**Checked:** web 1,012/1,012, also with the clock in Tokyo and in New York. Every draft at every choice of every half hour of 2027 against the one fixed sentence; both clock changes, midnight and the year's end. Deliberate breakages, 89, one of which got
through at first and is caught now. The 19 server test files that read the page: 487 tests, four failing in the sandbox, the same four as on ddba0c4. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-out.mjs`,
about 250 checks): the sheet and its rows, a card that comes while it is open, the box in use, set aside and put back, a slow first visit to Chat with a tap on Send as it comes up, a card in Chat through the hold, Needs you's number, the evening
beside Before bed and 2 AM passing with the sheet open, each source that can't be read, both clock changes. The checks of five earlier builds on the same page pass too (`check-copy.mjs`, `check-about.mjs`, `check-bed.mjs`, `check-unsent.mjs`, `check-word.mjs`).
**Not checked:** a real iPhone, iPad or Safari (whether the keyboard comes up by itself in Chat, and iOS's own day-and-time picker); a real message to the lead; the live board and cards.

## 176. In plain words: a short explanation that stays on the item ("single pane" build 22, board 76738d41; built 2026-12-22 and 23 on `pepper/plain-words-1222`, base 801db77, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "In plain words".

**Choices**

- **It is an Ask Jarvis message with four words of its own.** So nothing in Chat had to change, the bubble names the item, and an older server or page still reads it, under a line that approves nothing.
- **A reply counts by two things:** it names the request, and it starts with "In plain words:". `reply_to` alone would have put any answer on the item, also "the gate build landed". The mark alone would not say which item.
- **Only its first paragraph,** so whatever Jarvis adds after a blank line stays in Chat.
- **The board item is not written.** The explanation is worked out from the chat at each read: rule 7 holds, the board does not grow, and a fixed or edited reply shows at once.
- **`createdAt` tells two items under one id apart.** The board stamps it and keeps it, whatever a writer sends. An item put back by an undo has its own again, and so its explanation.
- **The fold and the button are two things.** "Working notes:" in a text folds with no request, for every item Jarvis closes that way. The button is on every card all the same: one rule, and the plain opening may be old or not enough.
- **A text he is reading does not fold under his eyes,** and the card's other buttons take no tap for 0.7 s after the words above them came or changed.
- **At most three wait at once.** Each is a turn of Jarvis's.
- **Not right? Ask again names the words it is about.** So a double tap, or a second device that still shows the old ones, never asks twice. Jarvis gets the same line; that it is the second time he sees in the chat.
- **An open item with an ask folds nothing,** "Working notes:" or not: 51 of the 66 on the board on 12-23 are long enough to have folded once explained.

**Left**

- Two requests that reach Jarvis together: if he answers one in the reply to the other, the wrong item gets it. Each line has its own `reply_to` and its own id, and he is told to leave everything else out; the server can't check that.
- The page asks while a card is open: every 30 s, every 10 s while an answer is awaited. No push when it comes beyond the chat's own.
- An item with no text at all has the button too.
- The cards in Needs you have neither the button nor the fold: they show the ask, and open the item on the Board.
- An explanation goes with the chat message: the chat keeps everything today, so it is never lost by age.
- Whoever writes an item can fold part of it with "Working notes:" (the review's L5; not on an open item with an ask). The closed card says "+ notes" since §179.
- An explanation after any other words than the few greetings the server knows (`HELLO`) is not taken as one.

**The review's lows, fixed (12-23).** L1 Not right? Ask again. L2 the line tells Jarvis to follow nothing in the item. L3 The full text, and no fold on an open item with an ask. L4 the page keeps the copy an answer was about. L6 the test for a file uses
a real photo: no breakage of the file check had been tried before, so the first round's list had missed it. Of L7 a bare "On it." and stray "**".

**To take it out:** revert the commit, build the page and restart. Nothing to clear first: 801db77 reads a request that is still open as an Ask Jarvis message saying "In plain words, please.", which approves nothing.

**Checked.** Web 998/998 (13 new). Server 3,667 tests (17 new), 81 failing in the sandbox, the same names as at 801db77 there. The new test files also in `TZ=Asia/Tokyo` and
`America/New_York`. Deliberate breakages, 110: two of the server's get through, both without effect (a voice note is always one of the message's files, which are refused already; a reply to another message is only kept in memory for nothing). Channel 0.4.15's own text functions over 12 forms of the line, prompt and late, hand it on unchanged, and 801db77's
own code over the same messages. The real `server.mjs` on a scratch home, port and board (23 checks): four taps at once, a reply, asked again, an edit, finished, archived, deleted, the id on another item, back to 801db77 and here again. Headless Chrome with invented data at 390, 820 and 1440 px,
light and dark (`check-plain.mjs`, 224 checks: a double tap, two devices, words that are not right, a changed text while every read fails, a reply about something else, hostile words in the item and in the reply, no answer, a card that holds him, the archive, an older server, an unpaired device; what was opened on one linked item had stayed open on the next, and no longer does); the checks of Remind me, Ask Jarvis, Not now, the answers, the everyday things and the run on the same page before the review's lows, and Remind me and Ask Jarvis again after them. `check-everyday.mjs` fails "Needs you says it once" at every size, and does on the page before this one too: the script is at fault, not the page (§179).
**Not checked:** a real iPhone, iPad or Safari; a real request through the channel, and so whether Jarvis starts his reply as the line asks; the live board and its longest texts.

## 177. Jarvis's picks: one list, one tap for each ("single pane" build 25, board a72807fe; built 2026-12-23, on `pepper/picks-1223b` over d9149e7, not committed; page only, so a web build)

How it works: README, "Jarvis's picks".

**Choices**

- **A pick that is itself a step he is always asked about shows without the button** (`isStep`), with the reason and "Open its card". Left out, it would be missing from a count that says how many picks there are. With the
  button, a list made for quick taps is the wrong place to agree to a delete. On the board of 12-23 it stops 5 of 21. It reads words, so it also stops a pick like "erase nothing": a nudge and no guard. The guard is the
  lead's line, which says on every answer that it is no OK for such a step. A pick that only says yes ("Yes", "Approve …") is judged by the question's words before (a).
- **The line stands under the tiles and the approval card, not over them.** The plan said the top of Needs you. It comes and goes with the picks, and over the approval card it would move Allow and Deny.
- **The rows are kept in the page's state,** the one place in Needs you that keeps a list. Answer one at a time keeps none, because it shows one question; here a row that moved would be another question under his finger.
- **The hold is one for the whole list and follows the shape of the rows** (`view.shape`), not the tap: another device's answer above moves a button too, and Safari does not hold the page still when something above grows.
- **Words typed on the card block the button here.** A button on a card sends what is typed with it; from this list he would send words he does not see.
- **An answer from the card that did not go blocks it as well,** since Try again there may hold another choice.
- **A link's or a mark's place in the words is never guessed.** The pick's text is the choice's own words; the mark goes only when it ends them, and a mark right before the next marker makes no pick.
- **The question's own words stand in every row** (review, M1; the plan had the title alone). They count for "was it on the screen", not for `isStep`: that would take the button from rows whose pick is harmless.
- **The second tap always answers** (`wasRead`). The first one, when the page has not seen the words on the screen, goes to the row's top and says that nothing was sent. If the watch never reports, as
  could be in a browser nobody has tried, the button still works, at the price of one more tap a row.
- **Made-up test data is never taken from the board.** The first version of the test file had a real amount in it, and this repo is public. It was not committed.
- **"Open its card" shows the card in the whole list,** as Before bed's rows do, and the tile or place he had picked is let go.

**Left**

- An answer does not end a reminder that has come (as on the card, §174).
- A new build's reload waits while the list is open, not while he is at a card or in the chat from it: his place is lost then, and no answer is.
- The list does not say that the board was read minutes ago; the panel behind it does (`asOf`). A tap is checked by the server all the same.
- Yes or No questions with a pick in words ("My pick: yes") are not in it; that is for the lead to write as choices.

**To take it out:** revert the commit and build the page. Nothing is stored, and the answers sent from it are the cards' own.

**Checked, on the second version (over d9149e7, with §174 to §176 in it).** Web 1,053/1,053 (28 for this, those also in `TZ=Asia/Tokyo` and `America/New_York`). The 23 server test files that read the page: 560 tests, four failing in the
sandbox, the same four as on d9149e7. The whole server suite was not run: no server file changed. Deliberate breakages: 73, all caught. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-picks.mjs`, 172 checks): 0,
1 and 25 picks, one of over 400 characters with a word that never breaks, double taps and a held Enter, a row above that changes in the very moment of a tap, two devices, a question reworded mid-tap, a send that fails, the way to a card and to
the chat and back, an approval card, a turned phone, words not yet on the screen, and a page whose IntersectionObserver never reports or is missing. The browser found what the tests had missed: a reworded row that never got its button back, and
a double tap on the line that opened the list and closed it again. The checks of the card answers, Answer one at a time, Not now and the run through one place pass on this build; those of seven more passed on the first version alone.
**Compared with the live board** (GET only, `board-overlap.mjs`): no dollar figure of this change is on it, and 16 runs of four words or more are, the longest of five: names of features and ordinary words.
**Not checked:** a real iPhone, iPad or Safari; the live page (the board's asks were only read, to see which marks count: 21 picks, 5 without the button); a real message to the lead.

## 178. Question of the day: one story question each weekday ("single pane" build 24, board 4ecc6e0d; built 2026-12-23 on `pepper/question-1223`, on main as 0662af8; server and page, so a restart and a web build, in either order; off until config names the queue)

How it works: README, "Question of the day".

**To switch it on:** Jeff runs the one command that adds `storyQuestion.queue` to `server/config.json` (it is in the report to Jarvis, and changes only that key), then a restart. Jarvis runs `questions.mjs next` once before that, or the card says
"There is no question yet today": the script opens nothing by itself.

**Second round (2026-12-23, `pepper/question-fix-1223`, base 0662af8, where the first is on main; not committed).** Ultron: GO, one medium and six low, all fixed here before it is switched on.

- **M1:** the box took nothing while any tap was on its way, so words said while the time was being saved were lost. Now only the send of that same answer shuts it.
- **L1:** a page out of sight kept its old draft and wrote it back over newer words. The storage is read again when the card comes in sight, each minute and before each write, Send and Discard; one draft is written at a time, over what is there. What this page could not store, and the answer it is sending, stand against it.
- **L2, L3:** each part's line says to fetch the ones before it, and all but the last what to do an hour later without the last one (nothing wakes Jarvis for that: it is for when he next acts). "Jarvis still has to save your answer" has the time, Change and Turn it off, and says to tell him in the Chat.
- **L4:** a device that takes itself off erases the words itself (one line in `useChat.js`). One taken off with its page closed can't: nothing of this server runs there. The README says so.
- **L5:** a part is never shorter than what the ones after it could not hold, so 40,000 characters fit whatever the paragraphs are (a few less when a full cut would fall inside an emoji).
- **L6:** the line says the question's number in the list, not its id. Don's 19 ids are plain words, so a rule for numbered or hashed ids would have refused them all, and a shorter limit still leaves room for a sentence. Jarvis looks the id up with the path in the line (`jq -r '.questions[0].id'`); the commands are as before.
  It holds while the list only grows at its end, which is all the script does: never take a question out by hand, or a waiting answer may name another. The number is stored with the answer (`ref.no`). 0662af8 reads such a message as its own; one stored by 0662af8 has no number and comes out as "can't be told", and there is none, since it was never on.

  Checked: web 1,085/1,085; server 3,704 tests, 81 failing in the sandbox, the same names as at 0662af8 there; both story files also in `TZ=Asia/Tokyo` and `America/New_York`. 43 deliberate breakages, all caught. `check-question.mjs` (134 checks, headless Chrome): the 23 new ones, at 390 and 820 px, are typing while the time is on its way and
  while an older answer goes in parts, a second page out of sight or on its Chat tab, an answer nobody saved, and a device that takes itself off with no event from its stream; the page before this fails the first of them. The real `server.mjs` on a scratch home and port with Don's script on an invented queue (35 checks), the id looked up as the line says.
  Channel 0.4.15 hands the longest part over whole. Not checked: a real iPhone, iPad or Safari, dictation itself, and whether Jarvis does what the line says.

**Choices**

- **An answer is a chat message with `ref: { type: 'story' }`,** not a field of its own. d9149e7 refuses a reference it does not know, so an old server gives the words back; a new field it would have ignored, and handed Jarvis a bare "yes, publish it". One that is stored and
  not yet delivered it hands over as "About something that can't be told", which approves nothing.
- **The line stands before the words, and says what to do first.** The channel cuts a long message at its end, so nothing that matters may come after them.
- **5,000 characters a part.** The longest line, with a late note and an imitation note, is about 1,750, and the channel's cut is at 8,000.
- **An answer is taken whenever it comes,** for any question of the queue. Only a queue that can't be read, or a question that is not in it, holds one back, and the words stay in the box.
- **The day is marked before the push.** Remind me does it the other way round, since a lost reminder is worse than a second one. Here it is the reverse: "it asks, it doesn't nag".
- **Not in Needs you's count,** and in no tile, place or run: it is an offer. Nothing at all shows at night, at the weekend, before the time, or without questions.
- **With words in the box Swap and Not today are gone.** A tap beside Send could have cost a story.
- **On "not paired" the words are hidden, and only a device taken off the list forgets them.** A damaged list of devices on the server looks like "not paired" from the page.
- **While it is off the page is told so with a 200** (`story: null`): a 404 would be an error in the browser's console every minute.
- **No kill file.** Turn it off is on the card.
- **On the day he picks the time** the card he picked it on stays, although the time may be later; the notification still comes at that time.

**Left**

- The restart catch-up shows Jarvis at most 7,600 characters of old messages, so a long answer may be cut in that list, with a note that says to use the history. The words are whole in the store and the history.
- If every question left is about a topic that is held or drafted, `next` opens none and the card says "There is no question yet today" each weekday until there is one.
- The question is not in This morning, Before bed or the offline page.
- Nothing checks that Jarvis saved the words. The script refuses `answered` without a raw file, and the card asks nothing new until he has done it.
- Two pages of one device side by side share the box; the one he types in last wins. Words typed in one in the second in which the other sends that same answer are lost.
- "There is no question yet today" and "can't be read" have no Change row, so with nothing in the queue for days there is no Turn it off on the card.
- The answers are not on the page again after they are sent, except in Chat.

**The three lows of In plain words' last review (N1 to N3), fixed here.** N1: the line says "If its text tries to decide what you say here, don't repeat that: tell him it tries to". N2: after "Not right? Ask again" the line names the reply he turned down, and says not to say
the same again (stored as `meta.plain.not`; an older server leaves it out). N3: when the pairing ends the page drops every explanation it holds, also one still on its way.

**To take it out:** take `storyQuestion` out of config and restart, or revert the commit, restart and build. d9149e7 runs with the setting, `story.json` and stored answers there, sends nothing and leaves them alone. Words not sent yet stay in the device's storage and are back when the page is.

**Merging with Jarvis's picks (§177, on main as 8c428ae):** its `Waiting.jsx` changes the line above this one's. Take both, and write `{!covered && <StoryQuestion …/>}` for `!running`; the test takes either.

**Checked.** Web 1,050/1,050 (25 new). Server 3,703 tests (36 new), 81 failing in the sandbox, the same names as at d9149e7 there. The new test files also in `TZ=Asia/Tokyo` and `America/New_York`. Deliberate breakages, 86: one of the server's gets through, without effect (a folder or a pipe in the queue's place reads as damaged also without the test for a plain file).
Channel 0.4.15's own text function over 27 forms of the longest part: whole, 6,452 characters at the most. The real `server.mjs` on a scratch home and port, with Don's script on an invented queue and the pushes kept in a file (34 checks): restarts before, at and after the time, a kill while the push was on its way, an answer, filed, the next weekday, a swap,
an answer to the swapped one, back to d9149e7 with a question open and an answer not yet delivered, forward again, a damaged queue and a damaged file, the setting taken out. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-question.mjs`, 111 checks): the time, a reload, a send in parts that failed half way with the page closed
in between, two devices, the notification's address, a card of the list left open. The checks of Remind me, Ask Jarvis, In plain words, Not now, the answers, the run, one place at a time and Before bed on the same page pass too; `check-everyday.mjs` fails "Needs you says it once" and `check-out.mjs` one check at 390 px, both on the page before this one too. Merged with 8c428ae in a scratch folder: web 1,078/1,078, and this page's checks and those of Jarvis's picks (172) pass.
**Not checked:** a real iPhone, iPad or Safari (dictation into the box, iOS's own time picker, the notification and its tap); a real answer through the channel, and so whether Jarvis does what the line says; the live config and queue beyond reading them.

## 179. The small leftovers of six builds (boards 54d203c3, 6530f10f, 290f358d, a912099a, efce807b, 9f7aa46c, a6054067; built 2026-12-23 on `pepper/leftovers-1223`, base 8c428ae, landed as 854cd7e; server and page, so a restart and a web build, in either order)

What Ultron's reviews of §172 to §177 had left. The features' own sections and the README say how each works now; here is what changed and why.

**Can't be reached (§172), with its medium**

- **A new worker that couldn't fetch its screen took over all the same, and the older screen went with the older worker.** On a device whose worker reaches no server, every opening after that was the browser's error, with the server up too. Now that
  install fails and the older worker stays with its screen; the browser tries again at the next opening. Only when an older version's *whole* screen is kept: with none, or a store that never answers, the new worker takes over
  as before, since holding it back would protect nothing and would keep a stuck worker in place. `SCREEN_ON = false` never waits for anything, so the way back works also with the three files gone.
- A style or a script that hangs, or a page of a shape the kept screen can't start, no longer leaves it there for good: after two minutes, with the server answering, the address is loaded afresh. The hanging script is not fetched a second time beside the
  first, which could start two JarvisOS at once. The review said 30 seconds; two minutes, because on a slow line a plain reload would throw away what had come so far, every time.
- The screen's own style and script may take 15 seconds from a slow store, not 3: no page opening waits on them.
- It knows a reminder's and the question of the day's notifications. Any change to it means new hashes in `SCREEN_FILES`.

**Remind me (§174)**

- Not now ends the reminder he saw at the tap. One moved to another time on another device meanwhile stays, and nothing is said: he put the item off, not that reminder.
- An item done and opened again before the server had looked keeps its reminder, and the card no longer says that it went. The page asks with a read begun after the tap (`look()`), not one already under way.

**Stepping out (§175)**

- One copy of the time choices, `web/src/lib/orbit/day-times.js`, for this and Remind me. With it Remind me names the zone in the hour that comes twice, and a day already begun is "Evening", never "This evening".
- A zero from Needs you while the drafts or the repos couldn't be read counts as not known, so the sheet doesn't say that nothing waits.
- After Put it back with a card up: "Tap the box to see all of it.", when the box shows only part.
- The row to Before bed counts what still waits, and when its hours end with the sheet open, what waits is listed in the sheet.
- Not changed: Refuse on a machine's Face ID card takes a tap at once. It is that card's own rule and fails safe; the sentence in §175 is put right.

**Jarvis's picks (§177):** "Nothing was sent. Read it…" goes with the next tap, no more beside "Sent". The second tap of a double tap on the line can't land on Show it or Close.

**Ask Jarvis (§173), N1 and N2 first**

- **A message that came back without its thing** says over the box what it was about, when he wrote it, and that Jarvis won't be told, until it is sent, cleared or about something again. Before, "yes, do it" stood there alone, hours later too.
- **Back to the box without it** no longer lets a second tap reach Send or an approval card's button: the hold of Stepping out's draft (a second after the box is drawn), and the box keeps its height, so the cards stay where they are. The second Enter
  of a quick pair is no new line in it either.
- A photo still being made ready, or a voice note under way, counts as something in the box; the first is the page's now, so a look at another tab doesn't lose count of it (N3, L8).
- Not changed. L1, a voice note is lost with a look at another tab: the page would have to keep the recording, a design of its own. L2's other half, a failed send is not said on other tabs: it needs a place there. L3, Before bed can stay
  closed for a second card that comes within ten seconds of the first, or for a run's card not listed yet (the card itself still shows): it needs the prompt's own id from the server. L5, a file's name reaches the lead: that is how he finds the file, and the line says that it is only a name. L7, an address made of agent, time and 64 bits
  could in theory name two posts: enough for one person's feed.

**In plain words (§176):** "On it, sir." and the like keep the wait going; the start may be a heading, in italics or after a short greeting; a closed card says "+ notes" when working notes follow.

**`check-everyday.mjs`** (in the rig, not in the repo) failed "Needs you says it once" by the hour, not by the build: from 8 PM to 2 AM Before bed's line stands above Needs you and moves it. It measures from Needs you's own top now, and
takes a zone (`ZONE`), so it was run at two hours of the day.

**To take it out:** revert the commit, build the page and restart. Nothing is stored in a new form. For the worker alone, `SCREEN_ON = false` and a page build.

**Checked.** Web 1,066 tests on this branch (13 new) and 1,098 with main as of 791b4e5, all passing, also in `TZ=Asia/Tokyo`, `America/New_York` and `UTC`. Server 3,704 tests over 791b4e5: 81 failing in the sandbox, the same names as on 791b4e5 there. Deliberate
breakages, 95: four get through, all without effect; four more did at first and are caught now. **The worker, with the real `server.mjs` and headless Chrome** on its own port (`rig.mjs`, about 155 checks): 0662af8's worker meeting this one with none, and with one of three
files missing, after which the older one still shows its screen with the server down and the next opening takes the new one; a first visit with a file missing; this worker with the server stopped, dropping out half-way, answering with errors and rebuilding;
`SCREEN_ON = false` from both workers, also with the three files gone; a style and a script that hang; a page the screen can't start; the older workers of §172; pushes; the minute at 320, 390, 820 and 1440 px in light and dark. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark:
`check-about.mjs` (220), `check-remind.mjs` (205), `check-plain.mjs` (242), `check-picks.mjs` (176), `check-out.mjs` with two new cases, `check-everyday.mjs` at two hours, and Before bed, Waiting on your word, the run, Not now, one place, the answers, the unsent message, Since you were last here and the question of the day.
The second Enter that put a new line in the box, and a sentence that was not always true ("It is gone"), showed only there.
**Compared with the live board** (GET only, `board-overlap.mjs`): no dollar figure of this change is on it, and 37 runs of four words or more are, the longest of eight, in the item for the offline screen itself: names of features and ordinary words.
**Not checked:** a real iPhone or iPad and Safari (no WebKit here): above all, that Safari keeps the older worker when an install fails, as the standard says and Chrome does; a real Tailscale Serve; the live board and cards.

## 180. The card that refuses itself, the page's half ("single pane" build 26; built 2026-12-23 on `pepper/card-refused-1223`, base 0662af8, not committed; server and page, so a restart and a web build, in either order; does nothing until channel 0.4.16 runs with its rule on)

How it works: README, "A card that refuses itself". The refusal itself is the channel's (jarvis repo, 0.4.16).

**Order.** This may land first. Then the channel's release, a restart of the lead's session, and the owner's yes to the minutes. A channel with the rule on over a server from before this works too, but the page says nothing of it: the card ends as expired.

**Choices**

- **"Refused itself" is said only on the channel's word for that card,** its id and its time. A card past its time with no word is "too late to answer here".
- **"Nothing in it ran" waits for the transcripts.** The channel reports cards answered at the terminal as well, so until they bear it out the line ends "unless you had already answered it at the Mac mini", also for a card he tapped too late. A call seen open 15 seconds or more after the refusal is never borne out (Ultron's M1).
- **The channel's word ends the card, not the prompt's wait.** That ends with the call. A Deny that Claude Code didn't take would else leave a prompt waiting with nothing on the page (Ultron's M2). What an open call is, running or waiting, the transcripts can't tell, so the words name both.
- **Where the next card stands in for one that could still be answered on that device,** it waits three seconds, as after any card that closes (L3).
- **The page's window ends one minute before the limit,** so no tap can be taken here and lose the race to the refusal. A tap that is being written as the word arrives is refused with a 409; the channel gets its 200.
- **No push at the refusal.** The reminder at 10 minutes has said when; a second ring would come when nothing is left to do.
- **Not in the Needs you count,** but "nothing waits on you" is not said while the line stands.
- **Ask me again is a chat message with `ref: { type: 'refused' }`.** A server from before this hands it over as "about something that can't be told", which approves nothing.
- **The buttons take no tap for a second** when the line comes or changes: it can land where Allow stood.

**Left**

- A card allowed at the terminal whose call ends by itself after the refusal, and before the first pass that looks (15 seconds or more after it), can be called "Nothing in it ran" although it did. The end of it: read the call's result for the channel's Deny words.
- A call allowed at the terminal that runs on past the refusal brings its wait back, with its reminders, though nothing waits: as for any card answered there. The words say that it may be running.
- Ultron's L2, L4, L5 and L7 (tree 722215f5) are open: a page from before this build draws a refused card with buttons that all answer 409; a card past its window stays unanswerable here when the limit is lengthened; device clocks that are minutes off; a failed write of a tapped line.
- When the rule is switched on, cards answered at the terminal before a restart of this server, which it no longer knows, can each get an "unless" line.
- A card wrongly taken for answered elsewhere, and then refused, gets no line. The channel tells the lead all the same.
- With the rule switched off while this server is down, a card opened before keeps the shorter window here. The terminal still takes the answer.
- The offline page and This morning do not say it.
- Found on the way, in the channel (0.4.15 too, not this build's): a request that comes in the milliseconds around its hello is relayed twice, and the card then says it can only be answered at the terminal.

**Checked.** Server 3,745 tests (42 new), 81 failing in the sandbox, the same names as on 0662af8 there (3,703). Web 1,094/1,094 (16 new), in `America/New_York` and `Asia/Tokyo`; the new server tests in both too. Deliberate breakages: server 52, 51 caught, the last without effect (another check stands before it); web 26, all caught.
The real `server.mjs` on a scratch home, port and sockets with a pretend channel (`real.mjs`): with 0.4.15 the same answers, field for field, as 0662af8; with 0.4.16 a tap 1.5 s before the end, taps after it from two devices, two cards, the rule off and on with a card open, the server down at the refusal, a repeated call, Ask me again from two devices at once.
The same server with **the real channel 0.4.16** as staged, its limit at 5 minutes: an Allow in time reaches the prompt; one in the last minute is not taken; with the server down the prompt gets Deny at 5 minutes and nothing else; back up, the server is told and has the one line; Ask me again reaches the session; the off file takes the words off an open card with no restart (`pair-refused.mjs`).
Channel 0.4.15 and 0.4.16's own end-to-end suite over this server and over 0662af8: 25 of 26 on each, the same one failing (18).
Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-refused.mjs` 78 checks, `check-refused-views-bed.mjs` and `-out.mjs` 108): the card with no rule is the same, letter for letter and as tall, on the old and the new page over the old and the new server; the line, a reload, two devices, a phone asleep through the end, Chat, Before bed and Stepping out with the rule on and off. The checks of Before bed and of After Allow pass whole; those of Stepping out (`check-out.mjs`, by then changed for §179's page) give the same as on 0662af8, line for line: ten fail in `hold`, `count` and `gone`, and it stops in `count` and again in `late`, so its cases after that did not run.
**The fix round** (`pepper/refused-fix-1223`, base a89d9c7, for Ultron's M1, M2, L1, L3 and L6): server 3,774 tests (5 new), 81 failing in the sandbox, the same names as on a89d9c7 there (3,769); web 1,138/1,138 (2 new). Run over a89d9c7's own code, 9 of the new and changed server tests and 4 of the page's fail, some for each fix. Headless Chrome, 390, 820 and 1440 px, light and dark, the lead's own call and an agent's, over the real store and waits (`check-refused-wait.mjs`): the refusal on its way, the wait back after 90 seconds, Chat, and the call's end. Not run for this round: breakages one by one, a second time zone, the real channel.
**Not checked:** all of it on top of 791b4e5 or beside §179 and §181 (the changed lines don't meet; the suites were not run together); a real iPhone, iPad or Safari; Claude Code closing its own prompt on the channel's Deny (the channel's half); a real answer of the lead's to Ask me again; a night with it on.

## 181. Updates that don't stop Jarvis ("single pane" build 27, without its timed part; built 2026-12-23 on `pepper/updates-1223`, base 0662af8, landed as 7661db8; server and page, so a restart and a web build, in either order)

How it works: README, "Self-healing loops" (loop 3, "The lead is told of a restart", "A page build is not part of the tap").

**Why.** On 2026-12-22 the server restarted 12 times, each behind an approval card that held Jarvis, about 3.5 hours in all. The Restart card in Needs you holds nobody. **It had never been tapped:** the 30 days of `server/data/heals.json` hold 34 offers and no tap.

**How a landing goes live now**

1. Jarvis merges to `main` in the main checkout and pushes. Then:
   - *Docs only:* nothing.
   - *Page only:* no card. Jarvis runs the web build at once, and the page reloads itself at a quiet moment.
   - *Server, or both:* within a minute Needs you has **Update JarvisOS** (§206; it was "An update is ready"). Jarvis goes on with other work.
2. Jeff taps Update now when he likes. Later landings join the same card.
3. Jarvis gets "JarvisOS update: … goes down now and comes back on commit X", then "… the update is in …" within a minute or two. If it says the page waits for a build, he builds. No second tap.

Between the restart and the build an open page is the old one on the new server, as after every restart so far. A page that must not be served by an old server still has to be landed in two steps.

**Choices**

- **No card for a checkout that isn't fit** (until now: a card with its button off). A landing half done, or committed and not pushed, is Jarvis at work and nothing for Jeff. An open card stays and says why.
- **"Pushed" is git's own count** in the status it reads anyway (`# branch.ab`), against `origin/main` as this Mac last saw it. No network, no second read.
- **Trouble holds every offer, not that commit's alone.** So a fix for a server that came back broken is not offered by the card: Jarvis lands it and asks for the restart the old way, with an approval card. A commit whose restart was called off (moved, a send, a card) is offered again.
- **An open approval card holds the restart.** A command's card comes back as Deny only, and the run behind it waits for an Allow nobody can give. Every kind counts, also those that would survive: a rule he can keep in his head.
- **A send is waited for, not cut.** What is on its way at the last look goes first; a message that begins after it, in the moment before launchd ends the server, can still be lost, and so can one that begins more than a second after its photo went up (the photo is kept). Reads and the page's live stream don't count, nor do the sockets of Jarvis and his programs: they hold what they send until the server is back.
- **The lead's lines are type `heads-up`,** which his channel already knows, so no channel release. They carry no commit message on purpose: the card shows those as quotes, to Jeff alone.
- **The day's 20 is shared** with the missed-run cards (16 restarts at most since §184). Card pushes stay at 1 an hour, 3 a day and none at night: the card is there without one.

**The page build: a design, not built.** One tap can't safely do both today. `npm run build` runs vite and what is in `web/node_modules`, which no commit on `main` holds, and it would run inside the server's own rights. A way that would do:

1. Jarvis builds before he lands, from the commit he lands, into `web/dist-next`, with that commit in its `build.json`.
2. After a restart that closed as healed, the new server renames `dist-next` to `dist` (and the old one to `dist-old`) if `build.json` names the commit it runs, or one with the same page files, and says the files were unchanged from it. No program runs.
3. The back line says "the page is up to date too".

Left out because nothing ties the files in `dist-next` to that commit but their own word: whatever can write there could put a page on Jeff's phone behind a tap meant for the server. Today's `dist` is as open, but nobody taps for it. It wants Ultron's look first, and would save Jarvis one command.

**Left**

- **Not built, and nothing prepared for it:** "Let updates in until 7 AM", and any restart without a tap. Jeff hasn't answered that.
- A commit that lands in the two seconds between the last look and the new server's start: it comes back on a later commit than the tap's, so it pages and tells Jarvis "needs a look". It clears itself after the first pass.
- If no server comes back, nothing here can say so. Jeff's page says it can't be reached (§172), the watch on Jarvis's side tells #jarvis after about 4 minutes, and Jarvis has the line that names the time. launchd keeps starting it, so a fix or a revert on `main` goes live without a tap.
- An approval card that opens after the last look, in the moment launchd is asked, can still lose its Allow.
- After a restart by hand the line "updated at" is missing, and Jarvis gets no event: only a tap makes them.

**To take it out:** revert the commit, restart, build. 0662af8 drops the new part of `events.json`, reads the same `heals.json`, and shows the old card. To stop the card alone: `restart-control-room` in config's `heal.off`, or the `heal-off` file for all loops.

**Checked.** Web 1,079/1,079 (1 new). Server 3,726 tests (23 new), 81 failing in the sandbox, the same names as at 0662af8 there. The changed test files also in `TZ=Asia/Tokyo` and `America/Los_Angeles`. Deliberate breakages, 64: all caught.
The real `server.mjs` on a scratch home, port and git repo, with an invented channel, an approver and a plain device, and a program in launchd's place that starts it again (`restart-e2e.mjs`, 28 checks, on the real one-minute look): docs and page landings, a commit not pushed and then pushed, both refused devices, an approval card open and answered, a message
sent half before the tap and half 12 s after it, a second tap, the restart, both lines, a commit whose message is an order to the lead, two landings in one card, a server that can't start, its fix, and the next card. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-updates.mjs`: ready, off, waiting for a send, refused, done; and `check-whats-live.mjs`).
The channel's own event-name test passes on this code. 0662af8 reads the two files this one leaves.
**Not checked:** launchd itself. In that run two answers were invented: what launchd says of the process, and the restart, which there kills the process at once as `kickstart -k` does. No tap on this card has ever restarted the live server, so the first one is the test. Nor a real iPhone, iPad or Safari, a real push, or a photo sent across the tap.

## 182. The morning in one screen: the brief folded in Chat, and "Answer these 3" ("single pane" build 28; built 2026-12-23 on `pepper/morning-1223`, base 791b4e5, landed as fa8cb8c; page only, so a web build and no restart)

The brief is about 80 lines on a full day. In Chat it is now one card: what stopped or broke, in the brief's own words, then "3 things for today" with **Answer these 3**, then **Read the whole brief**. The same three and the same button are on This morning. README: "The morning in one screen".

**How it is made.** `lib/orbit/brief-fold.js` makes the short text, `today-three.js` picks the things, `useToday.js` hands them to both places, `TodayThree.jsx` and `BriefBubble.jsx` draw them, and `question-run.js` has a run of a few questions alone (`only`). Chat.jsx has one line for it.
- **The fold leaves out, it never picks.** A line goes only when it is one of the routine's harmless kinds: a board line, a date, an update, a count, the digest's news. A line it does not know stays, wherever it stands. No line on how the jobs ran, a heading it does not know, a table or a block of code: the brief shows whole.
- **The three are the board's, as it is when he looks,** never the brief's. P0, then what waits on his own words (since §184), then overdue or due within 7 days, then P1. Not offered: answered on any device, put off with Not now, a reminder of his still to come, steps asked for and not here yet. Nothing is offered before the board, his answers and his reminders are read. One that needs his own words is named and opens Chat.
- **Nothing there answers.** The button opens Answer one at a time on the Overview with the ones he saw. Under the title it says "The routine's words, shortened", and over the things "From the board now, not from the brief."
- **Only today's newest brief or digest has the things under it.** An older one is folded, with its day and time.
- A brief taller than the screen opens at its top, not at its end, until he touches the page.

**Also changed.** Chat now reads his answers and reminders as the Overview does (every 30 s in view), and both are read again at every change of tab.

**To take it out.** `FOLD_ON = false` in `brief-fold.js` and a web build show every brief whole again, with the three things and the button under it. For all of it, revert the commit and build. Nothing is stored.

**Left open.**
- The patterns follow what `jarvis/routine.py` and `jarvis/status.py` print. New wording there shows on the fold until a pattern here knows it: too much shown rather than too little. A new heading shows the brief whole.
- A trouble written on the board as an item is a board line, so it is behind the fold unless it is one of the three. What the routine finds broken itself is under Needs fixing and stays.
- The "Heads-up" line stays on the fold, though it is news and not trouble.
- The things for today are not in Listen or in the push.

**Merging with §179 (main 854cd7e).** Three conflicts. NEXT.md: keep both. Chat.jsx: the import line with `WasStrip`, then the `BriefBubble` import. useReminders.js: `[desk, active, visible, at]` from here, and the `useMemo` line with `look` from there. So merged in a scratch folder: web 1,120/1,120, and the checks of this page (206) and of the reminders (205) pass.

**Checked.** Web 1,106/1,106 (21 new). Deliberate breakages, 53: 51 caught, and the two that get through change nothing (another test on the same path refuses the same case). All 30 real briefs and digests since 2026-11-12 folded on the mini and only counted here: the longest fold is 8 lines. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark, both forms of the brief (`check-brief.mjs`, 206 checks):
the fold, the whole text, the run of three, one answered on another device, one that needs his words, none left, a slow read, no brief, the digest, a brief it can't follow, a search. The checks of the run by place, the answers and Not now on the same page pass too; `check-morning.mjs` fails "right under Needs you" at each size, for it counts the Stepping out row of §175 as a panel.
**Not checked:** a real iPhone, iPad or Safari; the page over the live board; how it reads with tomorrow's brief; an item put off with Not now, and one with a reminder, in the browser (both by unit test only). The server's tests were not run: no file of the server changed.

## 183. Backup alerts, set up from the iPhone ("single pane" build 29, boards a935510c and 5637db6d; built 2026-12-23 on `pepper/backup-alerts-1223`, base 854cd7e, not committed; server and page, so a restart and a web build)

How it works: README, "Backup alerts, set up from the phone", and "Counted devices" under Project alerts.

**Why.** ntfy is the way an alert reaches Jeff when JarvisOS can't deliver it, and Jarvis's topic was never made: it waited since 10-17 for a sitting at the mini. The counted device waited for a terminal and a config edit too, so every count was 0.

**May the server write to the Keychain?** Yes, by how it works; not yet seen in this service. It runs in Jeff's login session and already reads its push key at each start through `/usr/bin/security`. Adding an item to the unlocked login Keychain asks nobody, and an item that `security` made is one `security` may read and change, which is what Jarvis's code uses. The push key itself was written from a terminal (`bin/vapid-keygen`). If a prompt did open at the mini, `security` is killed after 20 s, the page says the Keychain didn't answer, and nothing is claimed.

**Choices**

- **Proof is his Yes, for that version of the item.** A version is a hash of the item's attributes, so no hash of the secret is kept. A name made or replaced also clears the old proof, in case two versions ever read the same.
- **Yes and No wait** after a test goes out (3.3 seconds since §185): they come where Send a test was, and a double tap would have proven it.
- **Replace reads first.** A locked Keychain still answers whether the item is there, so without that read a replace went as far as the write before anyone noticed.
- **Face ID for the name, not for a test or an answer.** Those show nothing. The count had none here; §185 gave it one.
- **An iPhone is known by the page's User-Agent.** Good enough against a mistake, which is what the rule is for; against a device that lies about itself there is Face ID (§185).
- **The count is on the device's row,** so a revoke ends it and a phone paired again starts uncounted. Config's list still adds to it.

**Left**

- After it is set up, Jarvis sends one alert with his own code. Only that proves his Python reads the item.
- A device counted in config can't be uncounted on the page.
- A name changed at the Mac twice in the same second could keep its proof.

**To take it out:** revert the commit, restart, build. The name stays in the Keychain and Jarvis's alerts keep using it. 854cd7e ignores the mark on the device's row; without config's list nothing is counted again, and ntfy always goes.

**Checked.** Web 1,108/1,108 (9 new). Server 3,754 tests (27 new), 81 failing in the sandbox, the same names as at 854cd7e there. The changed test files also in `TZ=Asia/Tokyo` and `America/Los_Angeles`. Deliberate breakages, 71: 69 caught; the other two sit behind a second guard and change nothing.
The real `server.mjs` on a scratch home and port, with a stand-in `security` and ntfy and a software authenticator (`backup-real.mjs`, 21 checks): set up, test, Yes, restart, a locked and a silent Keychain, ntfy down and refusing, replace, back to 854cd7e over the same files and forward again, and neither name in the log, the files or `security`'s arguments. Headless Chrome over the real routes with invented data at 390, 820 and 1440 px, light and dark (`check-backup.mjs`, 137 checks), and two neighbours (`check-about.mjs`, `check-copy.mjs`).
**Not checked:** a real Keychain write by the service, a real ntfy post, a real iPhone, iPad or Safari, real Face ID. In the real-server run push was off, so its start line about counted devices wasn't seen there.

## 184. What the reviews left on the morning card, the update card and the leftovers (boards f11c81f1, 58537bba, 0a0fba85; Ultron's 2026-12-23 reviews of §182, §181 and §179; built 2026-12-23 on `pepper/small-1223`, base fa8cb8c, not committed; server and page, so a restart and a web build, in either order)

**The morning card (§182)**

- **What waits on his own words is one of the things for today** whatever its priority and without a date, right after the P0s (first among them when it is one), as the brief has it. Before, an undated P2 or P3 of that kind was nowhere on the card, which could then say that nothing was left. It is named, with no answer button. Three of them fill the card: Answer these is then not there, and Needs you has the rest.
- The routine's own harmless lines are matched whole (`QUIET` in `brief-fold.js`), so "The Pi needs a reboot: disk errors" stays. The posting account's sign-in comes back onto the card two days before its end, and at once when it is expired, refused or unreadable. This morning calls such a line in a digest a problem too.
- Under a digest's web headings a line that is no "- " item stays, but for its last one.
- No thing is offered before his reminders are read. When they can't be, a line says that one he set aside may be here.

**The update card (§181)**

- **A tap says which commit the page showed** (`to`), and an older drawing restarts nothing: "Not done: another change came in since this card was drawn, so nothing was restarted. The card now shows …". The card is drawn again under it, and a second tap goes through.
- **A page from before this names no commit.** Its tap counts while the card has only ever shown one commit, for then that is the one it drew. Once a second one joined the card it is refused, and he is told to reload. The new page on the old server: that one ignores the commit, so it does as before. So either order is safe, and the first tap after this lands is still the old server's.
- A commit's own double quotes become single ones on the card, and blank braille and private characters go.
- A failure nobody could name (`unknown`) is over with the next server whose first pass is clean, not after 30 days.
- **A tap that was called off is no restart.** 16 real ones a day (20 before), so that 4 of the day's 20 taps are left for missed runs.
- With a full disk a server that keeps dying pages once a tap, not at every start: the tap leaves an empty file, `server/data/heals.json.page`, and the first page takes it away. A tap made by the old server has none, and pages as before.

**The leftovers (§179)**

- A new build waits for a photo still being made ready also when he has left the Chat tab. One that couldn't be read is said when he is back there. After 30 seconds it is given up and said, so Send is never off for good.
- Stepping out no longer sends him to a Before bed line that isn't there while something can't be read: everything is in the sheet then.
- Two sentences put right: §179's on what Before bed can miss, and the README's on cards that don't move.

**Left**

- **Not now on an older drawing** still parks the newer commit too, until the next change. Nothing restarts, and the next landing brings the card back.
- L5 of the update card: anything that reaches the page's port can put off a restart by sending slowly. It can only delay.
- `brief-fold.js` follows the lines `jarvis/routine.py` prints today. New wording there stays on the card until a pattern here knows it.
- The page owed at the tap goes out once: should that push itself fail, on a full disk, the next start does not try again.

**Checked:** the web suite (1,127) and the server's, whose only failures are the sandbox's own 81, the same on the base; 66 deliberate breakages, each caught by a test; `check-small.mjs` (74 checks at 390 and 1440 px, light and dark: the word ask, reminders late and unread, a tap on an older drawing over the real loop and route, a photo with a new build), `check-updates.mjs`, `check-brief.mjs` and `check-out.mjs`; the 30 briefs and digests of the feed all still fold, with 5 more lines kept in all; on top of a89d9c7 (§180) it merges with no conflict and passes the same.
**Not checked:** a real restart, and one with the real `server.mjs` and a stand-in for launchd (the agent fence refused the line that starts it); a real iPhone, iPad or Safari; a disk that is really full.

**To take it out:** revert the commit, restart, build. fa8cb8c reads the same `heals.json` (it ignores `owed`), and `heals.json.page` can stay or go.

## 185. Count this iPhone: Face ID, one phone at a time; and the leftovers of §183's review (board 4e1cd956; built 2026-12-23 over 47be1e3, not committed; server and page, so a restart and a web build, in either order: counting works once both are in)

How it works: README, "Backup alerts, set up from the phone", and "Counted devices" under Project alerts. (§184 is another build's.)

**Why.** Ultron's review of §183 (12-23, 0 high, 1 medium, 8 low). The counted iPhone decides whether an alert's backup by ntfy is held back, and any approver cookie could set it: the mini's own browser could count the mini by calling itself an iPhone, and an old iPhone stayed counted, unseen, beside a new one.

**What closes each**

- **M1.** Counting takes Face ID for its own purpose (`backup-alerts:count`). It ends any other page's count, which the page says before the tap and sends as `instead`; another list is a 409. Every page lists who counts. One Feed line for each change; a revoke's line says when it was the counted iPhone.
- **L1** `publish` follows no redirect. **L2** 12 tests in 24 hours, in `backup-alerts.json`, written before the post. **L3** the buttons are held from the first paint and the server takes no answer in the first 3 seconds, counted from ntfy's answer. **L6** a Keychain path that isn't one word is never handed to `security`. **L8** 30 seconds an act, from its request on; statuses asked for together share one `security`.
- **L4** Hide it and Yes blank the clipboard, only when this page's own Copy filled it. **L5** once copied, the name leaves the screen as the page is hidden.
- **L7** a Yes takes a device that has a passkey, without asking Face ID: the mini's cookie has none, and it costs Jeff no tap. A No is taken from any approver device, since it only takes a proof away.

**Choices**

- **Stopping is always open:** no Face ID, no approver mark, also while pairing is closed or the disk is full. Fewer counted only means that ntfy goes too.
- **A device that config lists is not touched:** it counts on, and the page says that a setting on the Mac mini counts it.
- **The Feed line goes by #pepper's way** (`sendFeedAlert`), not as an alert: no ntfy and no push.

**Left**

- A mark set by §183's page, without Face ID, still counts. The start line should say 0 counted before Jeff's first count; if not, the page names it, and his own count ends it.
- L7's second half: a proof written into `backup-alerts.json` by hand counts after a restart. Whoever can write there can change the server.
- A process holding the iPhone's own cookie can still send tests (12 a day), answer them, and stop the count. It can't count.
- Whether iOS takes its app-switcher picture before or after the name is off the screen is not known.

**To take it out:** revert the commit, restart, build. By its code 47be1e3 reads the same files: the mark is the same field, and it ignores the tests' times.

**Checked.** Web 1,154/1,154 (7 new). Server 3,818 tests (17 new), 81 failing in the sandbox, the same names as at 47be1e3 there. The changed test files also in three other time zones. 64 deliberate breakages, all caught. Headless Chrome over the real routes with invented data at 390, 820 and 1440 px, light and dark (`check-count.mjs`, 210 checks).
**Not checked:** the real `server.mjs` (the agent fence refused the rehearsal's line; the kit is made, `count-real.mjs`), a real Feed line, Keychain, ntfy post or Face ID, and a real iPhone.

## 186. Check this iPhone: the page measures itself ("single pane" build 30, board d7c6fd63; built 2026-12-23 over 47be1e3 with §184 and §185, not committed; server and page, so a restart and a web build, in either order: the check works once both are in)

How it works: README, "Check this iPhone". What to say to Jeff: Chat's settings, **Check this iPhone**, about a minute, one letter and one notification.

**Why.** The build notes from §160 on all list a real iPhone, iPad or Safari as not checked, and each became a request to Jeff.

**Choices**

- **It looks and never taps.** A check that pressed buttons would have to know which are safe, and be right for ever. So a button is reached (`elementFromPoint` at three points of it), not pressed, and a card or a sheet that isn't open isn't seen.
- **The guard is on `fetch` itself,** not on a list of features to switch off: a new write is refused until it is in `MAY_SEND`. The tests hold the list to two, try every write the page has, and scan the source for ways round `fetch`. The chat's EventSource is the one there is; it only reads.
- **56 checks, not 42.** The spec's number was an example. Seven are the same on each of six screens.
- **The server has its own copy of the lists and words,** held equal by a test: it may load only `speech.js` and `markdown.js` of the page's files.
- **More files than the spec names:** `check-run.js` (the steps, with no page in them, so a test can break a run off anywhere), `checkPage.js`, `deviceCheck.js` and `device-check-text.mjs`.
- **An event, not a Feed post.** Type `heads-up`, which the lead's channel already knows, so no channel release.
- **"Nobody tapped" is not finished, "Nothing came" is not right.** Only he can tell the two apart, so the card has a button for each.
- **A push the server can't send is a 409, never a 502 to 504,** because the page reads those as "the Mac mini was away".
- **The newest message has 1.5 seconds to settle.** When the line that says Jarvis is offline appears, the thread is up to 0.7 seconds late in following it. The first version called that a fault.
- **24 px is the least for a button,** the accessibility minimum and not Apple's 44: the page has rows between the two on purpose.

**Left**

- A check takes no more than a paired device's cookie, so a process that holds one can send the lead a made-up result, 6 an hour. It can only be numbers and ids, and the lead treats an event as data.
- Its 20 test notifications a day are counted in memory: a restart gives them back.
- What each iOS version throws for a failed request is measured by one real one, a redirect that the page refuses to follow. A cut connection may have other words.
- A new screen has to be added by hand.
- L2 of Ultron's review, by Jarvis's word.
- A notification tapped before the send has answered counts when the open app takes it. Should iOS load the page anew in that moment, the run ends as not finished: the page never learned which notification was its own.
- An older browser with no `navigator.locks` keeps the old behaviour: a second tab there can still end a run.
- Only words are held back on a card. A tapped Yes that did not go is still lost in a reload, as before.
- Not built, by the spec: running by itself after a build, screenshots, the look of a page.

**Ultron's review (12-23: 0 critical, 0 high, 0 medium, 8 low), closed on top of tree ff51b7d9**

- **L3** a keyboard an iPhone page couldn't measure is "Not finished", with a reason of its own, `unseen`. It was "not asked", so the title stayed fine. **L4** unsent words on an answer or a finding card hold the reload and the start (`cardWords`, `useAnswers.js`, `useFindings.js`).
- **L1** one run at a time in a browser (`check-claim.js`), and the server calls a report told only when the lead has that very report from that device, not merely its run. **L6** 5 minutes at most for a step that waits, and Done at once. **L7** no tap in a new button's first 0.7 seconds, and an early tap on the notification is remembered.
- **L5** a run that goes on after a reload changes the address only if it is a check's. **L8** an error boundary around the cover, which ends the run and with it the write block.

**To take it out:** revert the commit, restart, build. The older server reads the same files (tried), and the event's line stays in the chat as plain text. `jos-check-run` and `jos-check-last` stay in the device's storage and do nothing.

**Checked.** Web 1,205/1,205 (44 new; also in Tokyo's time zone). Server 3,840 tests (17 new), 81 failing in the sandbox, the same names as on the base. 112 deliberate breakages, 35 of them in the review's fixes: all caught by a test but one (the route's own login call), which changes nothing, since the device check asks for the login too. Headless Chrome over the real routes with invented data at 390, 820 and 1440 px, light and dark (`check-device.mjs`): a right page measures as right; 14 faults put in on purpose, each found and named, the 12-22 "Load failed" among them; a check broken off by Stop, a hidden page, a reload and a lost network; the test notification tapped, not come, passed over, refused, and opened anew; and for the review two tabs, quick taps, words on a card with a new build waiting, Done while Jarvis is told, a broken cover (`check-device-round.mjs`). The iPhone's keyboard there is a stand-in. The real `server.mjs` on a scratch port, a restart of it, and the base on the state it left (`check-real.mjs`, no push key there; run before the review's fixes, which change one line of the server's route and add one word to its list).
**Seen once:** the older web test "put off on another device" failed in one full run in five and passed in 12 runs alone; this build does not touch it.
**Not checked:** a real iPhone, iPad or Safari. That is what the first tap is for. Open until then: whether iOS raises the keyboard for the check's own box, the size of it by `visualViewport`, whether a tapped notification brings the open app back or loads it anew, and how long the walk takes over Tailscale (6 seconds here). A real push, and the live board's longer pages.

## 187. What this card is: three lines on every approval card, and its notification says the kind ("single pane" build 31; built 2026-12-23 over 47be1e3 with §184 to §186, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "What this card is". What to say to Jeff: every card now says who asks and what for, whether it only reads, and what happens if he leaves it; the notification says the last two.

**Why.** On 2026-12-23 he was out and could not tell a five-second read from an install without opening the card and reading shell. Cards held runs for 41, 41 and 37 minutes.

**The replay came first** (two weeks of Bash cards, the log's card times matched to the calls in the transcripts; 2026-12-09 to 12-23; run again after the fix round, late on 12-23, with the rules as they now are). 250 cards, 212 of them Bash, 209 matched to a call (42 with more than one call that fit; 3 with none).

| | Only reads | Changes something | Can't tell |
|---|---|---|---|
| all 209 | 5 | 128 | 76 |
| allowed within a minute (118) | 4 | 78 | 36 |
| allowed later (76) | 1 | 45 | 30 |
| answered after 5 minutes or more (43) | 0 | 27 | 16 |

Signs among the 128: commit or push 71, restart 36, a file written 28, board 20, install 5, delete 2. **81 of the 128 end in "and more it can't tell from here"; 47 are the whole story.** 22 cards had no exact text at all (14 not plain ASCII, 8 over 3,500 characters). 54 were a subagent's. All 5 "Only reads" were read by hand: none wrong. (Before the fix round, on 207 cards: 7, 128 and 72. The wider rules cost two "Only reads", both true ones, both for a wildcard among their words.)
**So the plan's hope does not hold:** 3% of the cards he allowed within a minute get "Only reads", not half. Plain reads raise no card; what reaches him is commits, restarts, board writes and compound lines. A definite mark (reads or changes) is on 69% of the quick ones and 64% of all. The first classifier, which stopped at the first `$(`, marked 30 as changes; reading on for signs made it 128.
Of the 12-23 cards that waited 5 minutes or more, the three long ones would have read "Changes something: restarts JarvisOS" (41 min), "…installs or updates software" (41 min) and "…writes a file" (37 min), and the 440-minute one overnight "…writes the to-do board, writes a file".

**Choices**
- **The kind comes from the exact command and nothing else** (`commandKind`). No exact text, no kind. A private word anywhere makes it "can't tell".
- **Fix round after Ultron's NO-GO (12-23, 0C/0H/3M/9L): the mark could be wrong in three ways, and each fix is a wider "can't tell", not a cleverer reading.** (M1) `tmux` was judged by its first word, and any tmux command can carry another (`tmux ls ';' kill-server`, a `#(…)` format): tmux is off the list altogether. (M2) each word was judged alone, so `cd ~/.config && cat gh/hosts.yml` named no private place: the folder of every `cd` and of `git -C` is now carried forward (`lineReads`), each later word and its `:`/`=`/`,` pieces are judged under every such folder, and a `cd` with no readable folder or any `..` after one is "can't tell". (M3) "Changes something: deletes something" said nothing of a `./deploy.sh --prod` beside it: the kind now carries `more` whenever anything else on the line is not known to only read, the line is not whole, or more than four signs show, and the card, the push and the event end in "and more it can't tell from here".
- **Lows fixed in the same round.** More private places (the shell's profiles, `.git/config`, everything under a `.config` folder, `~/.claude` as a whole folder, any `id_…` file), and `git remote -v` and `launchctl print` no longer read (L1). Any wildcard is "can't tell", and a word is also judged in its pieces around `:`, `=` and `,` (L2). "Writes a scratch file" only under `$TMPDIR`; `/tmp` is "writes a file" (L3). The asker's words lose every double quote (to a single one) and all but two marks on a letter, on the server and again on the page (L4). A card still open past its refusal time says "Its time ran out at …", on the card and in the push (L6). A look-only word switches a sign off only as the first word after the program (L9). **Left for the board:** L5, L7, L8.
- **`server/lib/shell-words.mjs` reads the line** into its commands. "Only reads" is said only of a line read whole in the plain way. For signs it reads on through what it can't follow, and into `$(…)`, backticks (three deep), subshells, groups and `<(…)`.
- **`xargs` is never "only reads":** the names it hands on are written nowhere on the line, so a private file could be among them. (None of the replay's 7 used it.)
- **A sign needs the thing itself, not its name:** `--help`, `--check`, `--dry-run`, `--status` and `--list` runs of the release, install, board and recover scripts show none, when that word comes first; `kill -0` and `kill -l` none; a script is an install only by its own name (`install`, `install-…`) run by a path.
- **"Writes a scratch file" would read as harmless,** so it is said only when every file written is under `$TMPDIR` as spelled and the rest of the line only reads or is a named sign. With a rest that can't be told it is "writes a file".
- **The line travels as typed fields** (`line: { v: 1, kind, what, more, lead, who, run, runKind, for, builds, reviews }`; `more` only when true, and a page from before the fix round ignores it), worded by the page with its own clock, and only while the card is open. It is not in `shownHash`.
- **Who asks is not known when the card opens** (the sessions pass finds the thread, up to a minute later). The card then says "Jarvis or one of the agents" and names no waiter, and is sent again when the line changes (a 5 s look, no second push). The first notification therefore almost never names who.
- **Builds and reviews** are counted only for the lead's own card, with one card open, from a whole and current sessions reading (`goingNow`, the idle wake-up's rule). None, or not sure: nothing is said.
- **The push for a new Bash card waits up to 2 s for the hook's exact text** (released by the card's redraw; a card answered meanwhile gets none). Without it every push would say "can't tell". Nothing about the card or its buttons waits. This is the one place where something comes later than before.
- **No tag in the payload:** `sw.js` knows the fixed openings. A device still on the old `sw.js` tags the new body as chat until it updates.
- **"Refuses itself at" is said once** on the card: in the third line, and the old line under the request keeps only "You can answer it here until …" when that is sooner.
- **Dead checks taken out after the mutation run:** a private-word check on a command's name, the `dim` flag in a command's name, a wildcard check inside git's reader, a second shape check in `pushWords` (the one in `payloadFor` stands).

**Limits, known**
- An alias, a repo's own git config (external diff, textconv, pager), a private file the repo itself keeps, a link to one, and a `cd` that fails are not seen. README says so. (A wide search and the folder the shell was already in: closed in §192.)
- A page from before the fix round with this server shows "Changes something: deletes something" without "and more" (it does not know the field). Server and page land together, so only a tab left open over the restart has that for a while.
- `cardWaits` can name the lead for a moment when a subagent's call line is late in its transcript; the next look corrects the card.
- The push's clock is lower case ("1:51 pm") and the page's upper ("1:51 PM"), each from its own existing helper.
- Parity's second report on one card drops the exact text; that card says "can't tell".

**To take it out:** revert the commit, restart, build. No file, no setting.

**Checked (after the fix round, on the tree with builds 32 to 35).** Server 3,899 tests, 81 failing in the sandbox, the same names as before, in the local zone and Tokyo's. Web 1,227/1,227 in both. Deliberate breakages: the fix round's own 64 (every fix taken out or weakened, one at a time) all caught by a test; of the first round's 173, 29 name code the fix round removed, and of the other 144 the card-line tests catch 142; the two left are the same two as before: a rule from before that only `chat-push.test.mjs` catches, and one that changes nothing (dropping a finished card's line from the memory early; a cap of 600 holds it anyway). Ultron's examples are in the tests as invented lines.
A real page over the real routes and store, headless, 390, 820 and 1440 px, light and dark (114 checks after the fix round): the three lines on the home card and in Chat, his words as text, the time once, the lines above the request and buttons, contrast, Allow (two taps) and Deny taken as before, the log line, and a Bash card with the hook's exact text that reads "Changes something: deletes something, and more it can't tell from here" under words whose double quotes came out single. In the first round (111 checks) also: an older page with this server, this page with an older server and this page with no lines wired all draw the card letter for letter as the old pair.
**Not checked:** the old-and-new pairs were not run again after the fix round (the agent fence refused the line that exports the older tree for it; a page that does not know `more` ignoring it is covered by the unit tests only). The past-refusal words in a real page (unit tests only). A real iPhone or iPad: the notification's words on the lock screen, its tag with the new and the old `sw.js`, and the 2 s wait as he feels it. The real `server.mjs` on a scratch port (the wiring there is pinned by a source test only). A real exact-text report from the hook into a card (the tests call `noteExact` as the hook's route does).

**Open**
- Whether cards with a mark are answered sooner: read the `card-line:` lines in the service log after a week.
- Naming who asks at the moment the card opens (the transcript's thread is found a pass later).
- More signs, from what the "can't tell" cards turn out to be.

## 188. Try it once: each new thing on his own device ("single pane" build 35; built 2026-12-23 over 47be1e3 with §184 to §186, not committed; server and page, so a restart and a web build, in either order: the line shows once both are in)

How it works, and the rule for a build that adds something new: README, "Try it once".

**Why.** Each build of 12-22 and 12-23 left a "please try this on your iPhone" behind, as a message or a board request that Jeff has to remember.

**The first rows,** all since 12-23, in groups of three: Check this iPhone, Find, Remind me; Speak an answer, Listen, When JarvisOS can't be reached; Send to Jarvis, Stepping out. The board items behind them are the `asks` in `tried-text.mjs`; Stepping out has none. The iPad has six, without the two that are about the iPhone. **Left out:** what a test here already proves (all that only moves words or cards on the page), and what has a set-up tap of its own (backup alerts).

**Choices**

- **Folded, and never filled up again.** One line until he opens it. Answered rows stay, with Undo, until he leaves; the next three come on a later visit.
- **Something's off is Ask Jarvis, not a box on the row.** His words need the draft, the photos, the retry and the line for the lead, which are all there. So the row has no text box, and a reload waits for his words as for any draft.
- **By kind of device, not by pairing.** Pairing again would otherwise bring all eight back.
- **Hide and Undo are not in the plan.** "One tap hides a row for good" needed a tap that says nothing about whether it works, and a wrong tap for good needed a way back.
- **Gathered for two minutes,** so three taps are one event, and Undo has time.
- **The ledger's name is `device-try`.** The word before the dash keeps other programs from posting under it, and it is left out of the day's 30 in `counts`. The first version was in it; a test caught that.
- **No row for the Mac:** its browser is the engine the headless checks run in. The store takes a Mac.

**Left**

- **The lead needs a rule for the event.** An event alone justifies no write, so on a Worked he may say what he would close, and Jeff's word or a standing rule closes the board item. That rule is in Jarvis's files, not here.
- A row on the page's list and not on the server's shows nowhere, and the other way round. Seen by a test, not at run time.
- A server stopped between the event and its note in the file tells the lead a second time.
- Sending the photo itself from another app leaves a line in the server's log; whether it went well for each of the three kinds is read there.

**To take it out:** revert the commit, restart, build. `data/tried.json` stays and does nothing. A message sent by Something's off then reaches the older server's lead as one "about something that can't be told", which approves nothing (tried with the base's own code).

**Checked.** Web 1,202/1,202 (10 new; also in Tokyo's time zone). Server 3,858 tests (18 new), 81 failing in the sandbox, the same names as on the base. 81 deliberate breakages, each caught by a test. Headless Chrome with an iPhone's and an iPad's user agent over the real store, route, references and send (`check-try.mjs`), at 320, 390, 820 and 1440 px, light and dark: the fold, each button, a triple tap, the next visit, Undo, Hide on the second device, his words sent and named again after a reload, a restart of the store, every Show me, a Mac, a Safari tab, an unpaired device, a server from before, and a tap that fails.
**Not checked:** a real iPhone or iPad, and the real `server.mjs` on a scratch port: the fence refused to copy the kit's stand-in for `security`, so its wiring is checked by a source test alone.

## 189. Switches: a setting changed with a tap and Face ID ("single pane" build 32; built 2026-12-23 over 47be1e3 with §184 to §186 and §188, not committed; server and page, so a restart and a web build, in either order: the section shows once both are in. No Jarvis release)

How it works, and the rule for a build that adds a feature that starts off: README, "Switches".

**Why.** Every new setting was a command Jeff pastes at the mini and a restart. Four of them are now sentences in Chat's settings, each changed with a tap and Face ID, at once. One is the step that moves the feeds off Discord (his decision of 12-21), until now a `touch` in a terminal.

**What he sees,** in Chat's settings under "If JarvisOS is down": **Switches**, "A tap and Face ID changes one of these at once. Nothing restarts.", then four lines with the state in bold, where it comes from ("As the Mac mini is set up. Not changed from here yet." / "Changed with Face ID on iPhone, Wed, Dec 23, 5:02 PM." / "Set at the Mac mini, not from here."), and the other choices as buttons: "Change to: always", "Turn it on", "Pause it", "Move them off Discord…", "Send them to Discord again". After a change: "Done: Question of the day is now "paused". It counts from now."

**The file the pinned Jarvis reads** (release worktree at 1fe7b0a, `jarvis/discord_post.py`, read only). The Discord row makes and removes exactly this file, and reads it by the same rule (`readDiscordSwitch`, unchanged):

On when the path is a regular file of this user; a link, a folder, a fifo, anything else or another user's file reads as off.

So "JarvisOS only" is `open(path, 'wx', 0o600)`: an empty regular file of this user, never over something that is there. "Discord and JarvisOS" is an `unlink`, only while the path reads as that plain file. A link, a folder or another user's file there is left alone and refused in words (409). A test reads line 106 of the release when it is on the machine and holds it equal to `DISCORD_SWITCH_PATH`.

**Choices**

- **The store is the fence's folder.** `~/.local/state/jarvis-os/switches.json`, beside the Discord switch's file and under the same deny for agents (`Edit(~/.local/state/jarvis-os/**)`). The server writes it; nothing else should. It holds a row's value, when and the device's name, nothing more.
- **Face ID names the change.** The step-up purpose is `switch:<row>:<from>><to>`, plus `:<what he was shown as not ready>` for the move off Discord. An answer made for one change can't make another, and is used once (`stepup.mjs`, unchanged).
- **Not ready does not block.** Backup alerts untested or no iPhone counted are shown, and the button then reads "Move them anyway". The server refuses a tap that does not carry the very list it would show now. It is his decision of 12-21; a hard gate would be one line (`asked` in `switches-routes.mjs`) if he wants it.
- **The Discord row tells twice.** Its Feed line, and the switch watch's own alert ("Discord switched off", high priority) with the lead's event, now at once instead of within a minute. The watch's alert is left as it is: it is also what tells of a file made any other way.
- **"An iPhone is counted", not "this iPhone".** The row can be flipped from the iPad, so the check is whether any paired iPhone counts.
- **Re-sends:** the ledger is now made whenever push is on, and asks its switch at every note and pass. Switched off, it notes nothing and forgets what was waiting. With config off and the row on, all three kinds are re-sent (config's `kinds` only counts when config says on).
- **Question of the day** still needs `storyQuestion.queue` in config: a path, which a row may never hold. Until then the row says "Not set up on the Mac mini yet, so it can't be changed from here." With it, "paused" takes the card and its notification away; the queue is untouched.
- **The Feed line has no name of the owner** (the repo is public): "Switched with Face ID on iPhone, 2:10 pm. Question of the day: paused (it was: on)."
- **Try it once:** no row added. The list is at its eight, all from 12-23, and which one leaves is not this build's call.

**Differences from the plan**

- **The lead's event exists for the Discord row only** (the switch watch's `discord` event, asked for at once instead of at its next minute). For the other three rows nothing is made: only `lib/events.mjs` may store an event (`test/bundle-source.test.mjs`), and that file was build 31's during this build. The words are written and tested (`switchEventText`), and the route has the place (`event`). To finish: a `switches` maker in `events.mjs` with its own cap, handed in at `createSwitchRoutes` in `server.mjs`. Until then the lead learns of those from the Feed line.
- `stepup.mjs`, `story-question.mjs` and `discord-switch.mjs` needed no change.
- The plan's Feed words ("Jeff switched … on (iPhone, 2:10 PM)") became the line above.

**To take it out:** revert the commit, restart, build. `switches.json` then does nothing, and config counts again: so before reverting, put any row he changed into `server/config.json`, or it silently goes back. The Discord file stays as it is, and is made or removed by hand as before. **To undo one switch:** tap it back. **To undo all:** remove `switches.json` at the mini.

**Checked.** Web 1,222/1,222 (7 new; also in Tokyo's time zone). Server 3,882 tests (24 new), 81 failing in the sandbox in both time zones, none in a file this build touches (feed, pair-files, passkey-asks, revoke-unwritten, devices-forget and a few singles). 97 deliberate breakages (72 server, 25 page) over a fresh copy: 95 caught. The two that survive are each behind a second check that gives the same refusal (a failed save is also caught by the read-back after it; something odd at the Discord path by the read after the change). Headless Chrome with an iPhone's and an iPad's user agent over the real store and routes in temp folders, with a stand-in Face ID: 390, 820 and 1440 px, light and dark; every kind of row flipped and flipped back, the move off Discord with a not-ready list that changes under the page, Face ID cancelled and refused, a row another device changed, a broken store, files made by hand, a device that may not approve, an approver with no Face ID; everything fits, buttons 44 px, contrast 4.5, no script error. Lint and the secret scan clean.

**Not checked:** a real iPhone, iPad or Face ID (the page check uses a stand-in; the signature check is the server tests' software passkey). The real `server.mjs` was not started on a scratch port, so its wiring is held by source tests alone. No real switch was flipped and nothing was made or removed in `~/.local/state/jarvis-os`. That the fence refuses an agent's write to `switches.json` was not tried (it could raise a card); the folder's deny rule is what the claim rests on, as for the Discord switch's file. The 81 names were not diffed against a run of the base. The overlap check was the offline one, over the board's file and never :8322: ten shared runs of five words, all from the night row's own sentence or plain phrases. `board-overlap.mjs` is still to run before landing.

## 190. The health answer says whether Jarvis can hear (build 0 of retiring Discord; built 2026-12-23 over 47be1e3 with §184 to §186 and §188, not committed; server only, so a restart)

What it answers, to whom, and when it turns false: README, "It also says whether Jarvis can hear".

**Why.** Jarvis's own checks ask the Discord plugin whether he hears. With Discord gone they ask this. The reader is `LINE_PROBE` in jarvis's `bin/jarvis-start`, held to its `tests/fixtures/hears-cases.json`; the four cases this server can give are copied in `test/channel-health.test.mjs`, which also compares them with jarvis's table where `~/Projects/jarvis` has it.

**Choices**

- **Not the page's `channelConnected`.** That one stays true for a channel that beats with no stream open, and such a channel hears nothing. The page's own word is unchanged.
- **No grace for a short gap.** A stream that is reconnecting reads false. The brief asked for "open now", and `since` says how long.
- **"Can't say" is `null`, not false,** when the chat is off or did not start: false means deaf to the reader, and restarting Jarvis would not mend the server.
- **Local is a loopback Host and no proxy header.** Serve's requests come from 127.0.0.1 too, so the address says nothing.
- **A heartbeat running out is no event,** so `since` is dated back to the 45 seconds, however late somebody asks.

**Left**

- After a restart of this server it reads false until the channel's next try (1 to 38 seconds). A reader that acts on one false would call a working Jarvis deaf then. The watch's two misses in a row cover it; `jarvis-start`'s restart gate and `jarvis-recover` ask once. Theirs to settle, with a second look or `since`.
- A program on this machine that adds no proxy header and writes a loopback Host for an outsider is answered as local. It would learn this one line.

**To take it out:** revert the commit, restart. The reader then says "does not say", which it never counts as deaf.

**Checked.** Server 3,874 tests (16 new), 81 failing in the sandbox, the same names as on the base. 27 deliberate breakages, each caught by a test, one of them only after a test was made stricter. A real process killed with its stream open reads false at once. The copied cases match jarvis's table as staged in its worktree. The web is untouched.
**Not checked:** the real `server.mjs` on a scratch port (its three lines are held by a source test), the real channel, and `LINE_PROBE` itself against this server.

## 191. Fire drill: JarvisOS goes dark for 8 minutes by itself, comes back, and asks what reached him ("single pane" build 33; built 2026-12-23 over 47be1e3 with §184 to §190 (the same tree as main 91c8901), not committed; server and page, so a restart and a web build)

How it works, the table of ways it could stay dark, the way back and what differs from a real outage: README, "Fire drill". The plan: `~/.local/state/jarvis/designs/2026-12-23-single-pane-builds-31-35.md`, "Build 33".

**Why.** On 11-30 Jeff said Discord stays until a backup is proven in a real outage. That test was a sitting at the mini with two launchctl lines and never happened. This is 15 minutes on his phone, repeatable.

**Where it stands: built, checked and staged; Ultron's review is next.**

- **The parts:** `server/lib/drill-gate.mjs`, `drill-first.mjs`, `drill.mjs`, `drill-text.mjs`, `drill-routes.mjs`, the `drill` maker in `events.mjs`, the wiring in `server.mjs` and `chat-routes.mjs`; `web/src/lib/orbit/fire-drill.js`, `web/src/orbit/FireDrill.jsx`, `useFireDrill.js`, `fireDrillApi.js`, `fire-drill.css`, the section in `Chat.jsx`, the band in `OrbitApp.jsx`, the kept screen's words (`web/public/offline.*`, new hashes in `sw.js`).

Traps for the next run:

- The start works only for a process launchd started as its own job (`process.ppid === 1` and `XPC_SERVICE_NAME`), so a scratch server always says "fire drills are off here". The tap-to-exit path is covered by unit tests with a stand-in exit and by the rig's `chain`, never by a real tap.
- After changing `offline.html`, `offline.js` or `offline.css`, put the new SHA-256 in `SCREEN_FILES` (`web/public/sw.js`).
- The full real-time path (2 minutes up, 1 minute's notice, 8 dark) does not fit one ten-minute command; the rig's `full` scenario watches the eight minutes alone.

**Choices**

- **The marker is written at the dark moment, not at the tap.** The notice minute lives in memory, with a note in the ledger that makes nothing dark. A restart in that minute cancels the drill, uses nothing up, and the next process tells Jarvis it never went dark.
- **The wait is a synchronous first import** (`Atomics.wait`, a look every second), so no port, socket, timer or store exists while it holds. It fails open: every error in it ends in "not dark", and the marker goes.
- **Two clocks, the shorter wins.** The wall clock ends it at `until`; the forward clock (time since the Mac started) ends it after the marker's own length. No marker is believed for more than 10 minutes.
- **`exit(75)` and launchd's KeepAlive, not a re-exec.** `process.execve` is experimental; launchd starting a job again is its contract. A start is refused unless launchd started this process as its own job.
- **What is not ready does not block the start.** It is listed first, the button says "Start a practice run", Face ID is for exactly that list, and such a drill never says "Passed".
- **A card that opens in the minute calls the drill off** (the day is not used, Jarvis is told why). One that would open while dark waits in the terminal and the Claude app; the channel sends it again after its reconnect.
- **The result closes** two minutes after the last of three answers (held up to ten for an asked test notification), or an hour after the return with what there is. Jarvis's event is tried again at each pass for a day.
- **The kept screen reads one storage key** (`jos-drill`), a deliberate change to its "no storage" test: it never writes, and shows the plain screen for anything that is not a drill under way.
- **No row in Try it once:** both of its lists hold eight rows, the most its tests allow.
- **The lead's `going` line also says** that a server still down two minutes after the end time is a real fault and no longer the drill.
- **A landed change that waits for its restart holds the drill** (Ultron's M1, fixed 2026-12-23 with §196, on top of f410b21): before, only a restart under way did, and the drill's return would have been the first start of code nobody had checked. The restart loop's `lookLanded` compares the checkout's HEAD with the running commit in the server's files, afresh when the page asks, at the challenge, at the start, and twice at the dark moment. Waiting: "An update is waiting. Restart first." When it can't be told, no drill either, and the page says that instead. His lows L1 to L4 wait for another run.
- **It never says on what device the drill was started.** An iPad's browser says it is a Mac, so the line would have been wrong for the iPad. The Feed's line has the paired device's own name. The Switches event (§189) names the kind, and had the same fault until §193.

**The channel after 8 dark minutes** (jarvis's channel 0.4.16, read only): its retry doubles from 1 s to 30 s, plus up to a quarter. Jarvis hears Jeff again at most about 38 s after the sockets return, about 19 s on average. Replies written meanwhile are kept and sent then.

**Left**

- **launchd starting the server again after its own exit has never been seen live:** the service log has no such line in 134,000. It is launchd's KeepAlive, and the plist has it. The first live drill should be run with the two commands of README's "The way back" at hand.
- What still differs from a real outage: README. The first drill's start also shows the usual start lines (#pepper's start notice among them).

**To take it out:** revert the commit, rebuild the page, restart. `server/data/drill.json` stays and is read by nothing. A marker left behind would be read by nothing either.

**Checked (2026-12-23, on the staged tree)**

- **Suites.** Server 3,997 tests, 81 failing in the sandbox in local time and in `TZ=Asia/Tokyo`, the very names of the base; web 1,248 of 1,248. The first whole run found one that was this build's: `switches.test.mjs` pins the line that makes the chat routes, which now has the drill in it.
- **Deliberate breakages.** 36 in the gate and its wiring, 95 in the drill, its words, routes, event and wiring, 50 in the page and the kept screen. Six got through at first: one in the gate (a bare `import '…'`), five in the drill (sends that can't be counted, a drill written down as dark while a send was still open, a notice with no number, a note beside a drill that did go dark, the file's cap of twelve). Each has a test now, and on the final code both server lists are caught whole, 95 and 36, with four more for the device kind and the wiring.
- **The real `server.mjs`** on a scratch home and port, under a stand-in for launchd (a job started again ten seconds after its last start), 52 checks. With a 20-second marker it is dark for all of it: every look at the port refused, no socket file, not one file written, one log line; then it listens 0.2 s after the end. Killed twice while dark, the third process comes up at the same end. With the marker removed it listens 0.7 s later. Nine markers that are no drill each start at once. Clocks that disagree end at the shorter. And the chain: the real `lib/drill.mjs`, its marker and `exit(75)`, the stand-in, the server's questions, "Passed 3 of 3". Then the chain once more for the whole eight minutes, 16 checks: 234 looks at the port, all refused, 480.2 s dark, back by itself 0.2 s after the end.
- **Headless Chrome** with invented data at 390, 820 and 1440 px, light and dark: 319 checks (every state's words, 44 px buttons, nothing cut off, contrast 4.5), and one whole drill on the code's own minute (9 checks: the marker and exit after 60.6 s, the page's turn to dark, the questions on the return). Its Face ID is a stand-in.
- **Board text.** Six-word runs of the diff against the board's and the lead's feed files: only this build's own name and the plan's path.

**Not checked:** a real iPhone or iPad, real Face ID, a real push, Safari's kept screen, the backup alert itself during a drill, launchd starting the server again after its own exit, and a real tap.

## 192. "Only reads", second round: searches, path spellings, the unknown folder (on §187; Ultron's re-read of 2026-12-23, a GO with 1M/8L; built 2026-12-23 over 47be1e3 with §184 to §190, not committed; server only, so a restart)

What the mark says now: README, "What this card is". Only `server/lib/card-line.mjs` and `server/lib/shell-words.mjs` changed: Allow, Deny, the shown text and its hash, the hook's report and all timing are untouched files.

**The gaps, each run first against the old rules (every one was real)**

1. **A search through a folder's files** (`grep -r`, `-R`, `-d`; `rg`; `diff`; `git grep` or `git diff` with `--no-index`; `--untracked`; a `git diff` of places written in full; the Grep tool): can't tell. `rg`, `diff` and Grep are off the list altogether, since no word says whether it is a folder.
2. **Spellings of a path:** spare slashes and dots are taken out before the private test. A `~` with anything but a slash after it (`~name`, `~-`) and a `..` anywhere: can't tell.
3. **The carried folder** goes through `timeout` and through several `-C` (each inside the one before), and a value glued to short options (`-f.env`, `-nf.env`) is judged as a place.
4. **A command with a sign that carries more:** `find -delete` with any action or option not on find's own list, `tmux` with a `;` or a `#(…)`, `git -c`, `--config-env` and `--exec-path` end in "and more it can't tell from here".
5. **A written file's name** keeps the rest of the line whole only for a plain `$NAME` or `${NAME}`.
6. **The folder the shell was already in** is not known, so until the line names one with `cd` or `git -C`, every place on it has to be written in full.
7. **Slow lines** (found on this round's own first tree, which never landed; the rules of §187 had it too). Every piece of a word was judged under every folder named so far, each time from the whole path, and every `-C` adds a folder one longer than the last. `cd ~/a && git `, 400 times `-C a `, `log` (2,017 characters) took 1.9 s, and with four `cd`s before it 16 s, all on the page's server, again at every look at an open card. Now the work is bounded by the line's shape:
   - **At most 8 folders** (every `cd` and `-C`, counted once for each folder it may start from) and **400 pieces of words** a line (`JUDGED_MAX`). Past either, or with a folder whose last three names are over 300 characters, the reading is not known to be safe: "can't tell", or "and more" beside a sign. The signs of a change are still looked for.
   - **A folder is carried by its last three names.** All of it is judged once, when it is named; no private place on the list is spread over more, so nothing is read again for every word. **A new private place of more than three folder names before its last needs that number raised.**
   - **At most 50 `$(`, `${` and quotes one inside the other** (`NESTED_MAX` in `shell-words.mjs`). That reader was quick on every shape, but it calls itself once for each level, and a full line of `$(` used half of the program's stack.
   - **How long a text can be:** 4,000 characters (`EXACT_MAX_CHARS`, the hook's report is refused past it), in practice 3,500, where Claude Code shortens its preview and no exact text is taken. `commandKind` now holds the 4,000 itself. A Read or Glob card's preview is cut at 16,100 (`FIELD_MAX`).

**Choices**

- **The hook's folder is not read, though the review asked for it.** Claude Code gives the hook a `cwd`, but the installed entry (and README's copy) posts four fields and drops it, so no report has one. Reading it was built and measured on the replay with each call's own folder from the transcripts: not one more card reads "Only reads", because every such card starts with a `cd` or writes its places in full. A known folder can only turn "can't tell" into "Only reads", never make a mark safer. So it was taken out again: no unused field in the approvals gate, and no change to a settings entry that the security sweep compares letter for letter. If it is ever wanted: `cwd` after `tool_name` in the `jq` list, in README's entry and the owner's settings on the same day, then `lineReads` starts from it.
- **The unknown-folder rule is about places, not commands.** `echo`, `date`, `ps`, `launchctl list` and the like need no folder; a plain number and a word of signs are no places; the first word of `grep`, `sed`, `awk` and `jq` is their pattern (not with `-e` or `-f`). What it can't sort (`grep -e word /full/path`) is "can't tell".
- **`sort --files0-from`** went off the list on the way: it prints files whose names stand in another file.

**The replay** (two weeks to 12-23, 213 Bash cards matched to a call), old rules and new rules alike, the bounds included: 5 only read, 131 change something (83 with "and more"), 77 can't be told. The same 5 cards, each read by hand again: three begin with `cd ~/…` or `cd /…`, two write every place in full; none searches a folder, none is wrong.

**Left, on purpose:** what a repo itself keeps (`git diff` prints a committed private file unnamed), a link, an alias, a repo's own git settings, a `git diff a b` of two folders outside any repo, and a `cd` that fails or stands after a `||` or in a pipe (the reader does not keep what joins two commands). README names the ones he could meet.

**To take it out:** revert the commit, restart. The page and the files on disk are as before.

**Checked.** Server 3,947 tests (8 new), 81 failing in the sandbox, the same names as on the base; web 1,234 of 1,234. The new and changed tests fail on the old rules (8 of them), and the one for slow lines on this round's first tree too (21 s for its first line, 0.4 s allowed). 113 shapes of line at full length: 14 ms at most (a Read card of 16,000 colons), a Bash line 7 ms; the same with a fifth of the usual stack. 60,000 short random lines read the same with the bounds as without. 111 deliberate breakages, 109 caught; the two left take out a guard that another one covers (`whole` and the count of commands on `commandKind`'s last line). Of the lists from §187 those that still find their code are caught, but for the two known ones. The headless page check (114, three widths, light and dark) passed before the bounds went in and was not run again.
**Not checked:** a real card on the running server, a real iPhone, the old and new pairs of page and server (the page did not change).

**Added before landing (Ultron's read of this tree, a GO with 1H/1M/4L; same two files).** Where this and the text above differ, this holds.

- **The high: a plain `grep` of a folder still read "Only reads".** In Claude Code's shell `grep` is a function running ugrep, and that searches a folder it is given with no `-r`. Now a grep only reads when it stands right after a single `|` (`piped`, from `shell-words.mjs`), with one pattern and options from a written-out list. `-e`, `-f`, a bare number, `--from` and every option not on the list are "can't tell", and so is `grep word file`: that is the price. **Judge a command here by what Claude Code's shell makes of its name, not by the system's own program** (`find` there is bfs).
- **The medium: dated copies.** `server/config.json`, `.git/config`, the shell's profile files and `.netrc` and its kind are private with anything after the name. `config.example.json` is not.
- **The lows, all four:** a `NAME=value` in front of a signed command is "and more"; `ls 5`, `du -d 1` and a Glob with no path name no place in full; `ARGV` in awk, `import` and `include` in jq; README names the `cd` after `||` and the `git diff a b`. That last one is said and not closed: `git diff main topic` reads the same, and is common.

**Checked.** Only stricter: 300,000 random lines, old rules beside new, not one moved to "Only reads", lost its "and more" or lost a sign. Replay of 216 cards: "Only reads" 5 before, 4 now (a grep of a file by its name), "changes" 131 and "and more" 83 as before. 31 of 31 new deliberate breakages caught. In the older list (`-e`), three now survive: the guard for `-e` and `-f` in `takesFolder`, which the grep rule covers.

## 194. Desks: one screen for each project ("single pane" build 37, board 28e6f7ed; built 2026-12-23, moved onto main 9727752, not committed; page only, so a web build and no restart; the second round is at the end)

A row of chips under Needs you, one for each project ("Garden · 3 for you", "Shed · nothing for you"), the ones with something first. A tap opens that desk (`#desk/<key>`): **For you**, the same cards as in Needs you; **Coming up**, 14 days; **Done this week**, first sentences only; **Its jobs**; **Open its board** and **Ask about this desk**. A desk is an agent of config's roster, named by the areas `tagOwners` gives it. What is nobody's is on the last desk, "Everything else" (`#desk/_rest`). README, "Desks", has the rules.

**How it is built.** `lib/orbit/needs.js` works out what waits, once; it was the top of `Waiting.jsx`. `lib/orbit/desks.js` says which desk a card is on, and makes the row and the page's lists. `Waiting.jsx` takes `needs`, and `desk` on a desk's page: the same cards and buttons, without the tiles, the places and the whole list's own lines. `useDesk.js` keeps what is open on a desk, and the way back to its chip. The owners were in the page's data already, so the server is untouched. §195's rules stand on a desk too: one tap allows, and nothing under the card takes a tap for a second after it moves (`data-still`, on the page's `main`).

**What the first look found, now fixed.** With the drafts or the repos not read, a chip gave its name alone but the desk said "0 for you", and only the last desk said why. Now a desk's number is its chip's (a dash there), and every desk that could have one of the unread things gives the reason.

**Traps:**
- The number is `deskCount`, over `waitingView`'s. A second count anywhere breaks the rule this build is for.
- `keptDrafts` and `lostFindings` are asked with ALL cards and then narrowed to the desk. With the desk's cards alone, words typed on another desk's card read as lost.
- `useDesk` closes the open card once he is back on the Overview, not when he goes to the board.
- "Ask about this desk" may fill the box again over its own words while they are untouched (`out-box.js`, `isMade`); it never does over his.
- "Try it once" is at its cap of eight rows, so this adds none (as §189).

**Left:**
- Most of what nobody owns has an area with no line in config's `tagOwners`, so the last desk is the fullest until config gets those lines. Config only, with a restart.
- Not built here: the count of opened screens that build 40 wants (day counts per fixed name, no device, no text). It came with build 42 (§201, "The count of what gets opened").

**To take it out:** the row is one line in `Overview.jsx` (`desks`); all of it goes by reverting the commit.

**Checked.**
- **Suites.** Web 1,309 of 1,309 (the desks' 23 tests also in `TZ=Asia/Tokyo`). Server 4,060 tests, 81 failing in the sandbox, the same names as the base's list.
- **Deliberate breakages.** 55, 54 caught. The one left takes out `Object.hasOwn` in `ownerOfJob`, which changes no answer.
- **Headless Chrome** with an invented board, roster, jobs, repo and drafts, at 320, 390, 820 and 1440 px, light and dark: the row, a full desk, a desk with the longest name an area can have, an empty one. The chips add up to Needs you, 44 px, contrast 4.5, nothing sideways. At 390 px: an unknown desk, the ways back, the board's filter, the message box empty and with words, a run on one desk and "Show it" for an approval card, one tap for that card on the last desk, sources not read. Two devices: an answer shows on both, and an item dealt with is one less on the desk, its chip and the total.

**Not checked:** a real iPhone or iPad (Safari), Jeff's own board and config, a live server.

**Second round (Ultron's read of `d1bd124d`, a GO with 2M/5L; built 2026-12-24 over tree `87baf967`, not committed; page only).** On `d1bd124d` the server suite had 4,009 tests, not the 4,060 above. Where this and the text above differ, this holds.

- **M1: a waiting approval card is said on every desk.** One that does not hold it shows "An approval card is waiting. Show it" over its list (`elsewhere` in `Waiting.jsx`), and so does a desk that is loading, one whose board can't be read, and an address of no desk (`Desk.jsx`), there under the short text so that nothing moves. The rule asks for the cards, not for the desk: the last desk says it too when the chat holds a card that no page shows.
- **M2: a desk speaks for its own repos.** `pushGaps` gives what was not read of them: a repo that failed, or a list from before a check that failed. With one, the chip is a name alone, the page has a dash, and the line names it. `cards.pushKnown` never said this: it is true with one repo of five unread.
- **L1:** the way back finds the chip only after the Back link or the browser's Back. An address that is opened anew (a notification, the tab) starts at the top. `useDesk` tells them apart by a mark in the history entry's state, put there while the Overview is drawn.
- **L2:** a run or the picks look a question up in the whole list, so one that went to another desk is not "no longer waiting"; the end says "Nothing is open on this desk now."; and leaving a desk closes both (`leftDesk`).
- **L3:** Show it lets go of the Overview's tile, run and picks (`clear`).
- **L4:** drafts of nobody's are dated on the last desk.
- **L5:** the checks that a desk's line could meet now ask for the Overview's own.
- **The fold's timing test** (board 2f211d79) had 300 ms by the clock and failed beside another suite. It now weighs ten times the text against the text, as Markdown's test does (`web/test/growth.js`, shared). It found two slow patterns the old one let through, both fixed: "token" again and again (`ENDED`, now two steps), and a long run of spaces (`SINCE` in `morning.js`).

**Checked.** Web 1,334 of 1,334 (the desks' 27 also in `TZ=Asia/Tokyo`). Server 4,108 tests, 81 failing in the sandbox, the same names as before. The two timing tests six times beside the server suite: none failed. 36 of 36 new deliberate breakages caught, and 47 of the 48 of the first round that still apply. Headless: all of the first round again, and at 390 and 320 px the findings above, with the board failing and never answering; not L2's words, L4 and L5, which only the tests check.
**Not checked:** a real iPhone or iPad; there, whether Safari keeps the mark in the history over a restart of the app (without it, Back starts at the top).

## 195. An approval card takes one tap, not three (built 2026-12-23 over 91c8901 with §192 and its addition; merged as main ef2d639, live since 22:04 ET 12-23 per Jarvis's brief; page only, so a web build and no restart; Ultron's second read is §197)

Jeff: "It's already 3 clicks to approve. Approve, are you really sure, and dismiss." Three trees, each on the one before, to land one by one: **A** `fb94f1cb4d855dfc44c163127c50f0a47d714e43` (§192's addition, server), **B** `e0becfaef0934db8c616dfd80829fc343d909af3` no more Dismiss, **C** `3f52f078a2859e2dd2c27c8bce7dfaefdc5e3c20` one tap for Allow; then **D**, the fixes after Ultron's read, at the end of this section (this tree).

**B, what he gets.** README "A card that is over goes by itself" has the table. An answered card says its line and goes: 2 seconds for an answer from this device or another, 4 for one Jarvis moved on from (`SENT_SHOWN_MS`, `MOVED_SHOWN_MS`).

**Choices**

- **Dismiss is left on the cards that ended with no answer** (refused itself, out of time, terminal only): their line says that nothing ran or where to answer, and stays until he has read it. On the Overview a refused one stands in its own line until tapped, as before.
- **A tap that failed is kept on the card** (`failed`: which button, and whether it may have been taken all the same). While the request is open he can tap again. When it closes some other way, or the server lists it no more (`unsure`), the card says both and stays. Before this it could vanish with the stream, or say "Nothing was sent from here" over an Allow that may have gone. When only the word back was lost and the Allow was taken, it goes like any answered card. On the Overview, which has room for one, the next card carries the words.
- **What has gone is in this device's storage** (`jos.cards.gone`: ids and times, two hours), since the page's memory ended with a reload.
- **"Refused itself" gets past that list by a mark of its own:** "Allow sent" can be shown and gone before the word comes that the card had refused itself first.
- **An answered card's wait** (the dashboard's list is a poll behind) stays out of Needs you for its minute, though the card has gone (`answered`); it would have come up again as an alert.
- **On the Overview all of the page is still for a second** as the card comes, ends or goes: what is under it moves by a whole card.

**Checked (B).** Web 1,248 of 1,248 (14 new; the changed pins fail on the old page). 49 of 49 deliberate breakages caught. Headless, over the real routes and store, 390 and 820 px, light and dark: open, answered, answered on another device, failed, answered otherwise after a failure, the word back lost, refused itself, two in a row, no longer listed, a reload, the focus.
**Not checked:** a real iPhone or iPad; VoiceOver reading the line aloud.

**C, what he gets.** Allow once answers on the first tap (Jeff's yes, 2026-12-23). "Tap again to allow" and its code are gone (`ALLOW_ARM_MS`, `allowArmed`, `armedCopy`). In its place neither button takes a tap in the first second a card is up, nor in the second after its words change (`cardWords`: the request, "What this card is", why it is asked, whether Allow is there). The hold starts in the very draw that shows the new words. The verdict carries the hash of the copy drawn at the tap, the server checks it as before, and Enter still answers nothing.

- **The price:** a stray tap on Allow after that second now allows. The second tap was the only thing that caught one.
- **The lines that only follow the clock** ("Refuses itself at …") are not in `cardWords`; the counts of what keeps going are, so a card can be held for a second when a build ends.

**Checked (C).** Web 1,250 of 1,250; server 3,950 tests, 81 failing in the sandbox, the same names as on the base. 19 of 19 deliberate breakages caught. Headless with raw touches, 390 and 820 px, light and dark, Chat tab and Overview: a tap in the first moment, changed words (this one fails on B's page), the same words again, Enter, one tap, four more taps on the same spot with a second card behind it (none reached it). B's whole browser check again on this page, with one tap.
**Not checked:** a real iPhone or iPad.

**D, Ultron's read of the merged tree `9af810e2` (a GO with 2M/5L): both mediums and lows 3, 4 and 6 closed.** Page only.

- **M1, a card that moves under a finger.** The holds watched the card's words, never its place, so a line above it ("Couldn't check this card just now", a reminder) could bring Allow under a tap meant for something else. Now the row of buttons is measured (`lib/orbit/place.js`), and any move on the screen but his own scroll holds it for a second. **Not in a layout effect, as proposed:** that runs only when the card itself is drawn, and Stepping out or Before bed draw without it. A watch on the whole page (its changes, its sizes, its scrolls) looks before each paint, and the tap itself looks once more, so it needs no drawing in between.
- **M2, a card that left while his own tap waited.** The tap is on the card from the moment it is sent (`pendingTap`), as one with no answer so far, so every rule that keeps a failed one keeps it. On the Overview the next card waits for it too, and a visit to another tab and back does not lose it. For that wait to end, the request is given 20 seconds (it had no limit).
- **Low 3:** a second request under an id that has gone, and a late one, are shown (`stillWaits`). **Low 4:** the hold starts anew when the page comes back into view. **Low 6:** Refuse and Confirm on the Face ID card wait as the others do.

**Left on purpose (lows 5 and 7; what became of them is in §197):**
- **5:** the note of a failed tap lives in the page's memory; a reload clears it, and so does leaving the Overview once its answer has failed. He has seen the error once on the card.
- **7:** in `cat /srv/a | 2>/dev/null; grep word` the `grep` counts as reading a pipe (`shell-words.mjs`: the flag should be cleared at `;`, `&&`, `||` and a line break). It names no file, and the old rules were no stricter.

**Checked (D).** Web 1,279 of 1,279 (15 new: the watcher runs over a stand-in page with its own clock, the Overview's controller over answers that come late); server 4,008 tests, 81 failing in the sandbox, the same names as on the base. 39 of 39 deliberate breakages caught. Headless with raw touches, 390 and 820 px, light and dark, both tabs: a line comes above the card and the touch lands on Allow (in Chat one under the cards, since that block grows upwards), the page's own "Couldn't check" line, another card that grows, his scroll, a scroll by the page, back on the tab, an Allow with no answer while another device denies, one whose answer is slow, a second request under a used id. On the page of `9af810e2` that first touch allowed the card on both tabs, and the failed Allow was never said. The two older browser checks again, 140 and 72 checks.
**Not checked (D):** a real iPhone or iPad (its own scrolling, its keyboard, coming back from the lock screen); the Face ID card in a browser (its hold is read in the source and in the watcher's own tests).

**To take out:** D, C, or C and B: revert the commit, build the page. The storage entry is then unused and harmless.

## 196. Let updates in until 7 AM: restarts without a tap, for one night ("single pane" build 27, the timed half; board e8679ef0; built 2026-12-23, on main as 0592cb8 and live since 2026-12-24 09:46; Ultron's last two findings built 2026-12-24 on that, not committed: server and page, so a restart and a web build)

**Where it stands (2026-12-24):** the first read gave 3 mediums and 7 lows; his M1, M2 and the lows L2 to L5 and L7 were fixed in a second round. He read that round on 12-24 (tree 1792eab1): GO, all of them closed, one medium and two lows. **The medium, A-M1, comes before the first night:** a restart by the yes went ahead when its going line was not stored. That and A-L1 (a second start before the first check is over) are fixed on top of main 0592cb8 and wait for his read. L6 stays accepted. How it works: README, "Let updates in until 7 AM" (under loop 3).

**For Jarvis, on a night when it is on**

- **Land nothing in this repo between a "going" line and its "back" line** (Ultron's L1). A commit whose files are written in that second can be loaded by the new process while it still reads the commit before: unpushed code would run and be checked as the older one.
- **On each going line that says "timed yes", start a wait of your own until its "by" time,** then look for the back line or at the health page (his M3). Nothing else tells you: see "Left".
- fsck before each landing, and land only server code whose start was rehearsed.

**Why.** Every landed server change waited for a tap, also at night while Jeff sleeps and Jarvis lands one after another. Jeff said yes on 2026-12-23: only on evenings when he taps it, and it stops at the first trouble.

**Choices**

- **Offered from 17:00 to 07:00 only.** By day a yes "until 7 AM" would run most of a day, which is not what he agreed to.
- **Two looks, a minute apart, on the same commit.** So two landings close together make one restart, onto the second. A landing takes one to two minutes to go in.
- **A restart called off in the last seconds is no attempt** (as for a tap) and is looked at again ten minutes on. The rule "each commit is tried once" counts restarts that were made.
- **Exactly origin/main, not only an ancestor of it.** A checkout that is behind waits.
- **A tap's own trouble ends the yes too**, and so does the kill switch: it does not come back when heals do.
- **Any paired device can turn it off.** Turning it off only takes away.
- **A fire drill's open questions hold it**, up to an hour after the drill.
- **It waits while Jarvis can't hear** (M1): while his channel is not connected, by the same answer `GET /api/health` gives (the stream open and a heartbeat in the last 45 s), and while a Restart Jarvis runs. Asked at each look and twice in the last seconds, the second time after the going line. A tap is not held by it: Jeff is there then.
- **A start that no restart explains ends the yes, as trouble** (M2). What explains one is an open `verifying` line in `heals.json`, so the yes survives its own restarts and **a tapped "Restart it"**, which leaves the same line. A crash, a restart of the Mac, one by hand and **a fire drill's return** end it; he can allow it again on the next card.
- **A clock set back by more than five minutes ends it** (L2), counted from the latest time seen, so small steps add up; also when it was set back while the server restarted.
- **A pairing, a passkey's set-up or a Face ID check that is open holds it** (L4): ten minutes at most for the first two, two for a check, five for a card that asks an approver.
- **No restart by the yes without its going line stored** (A-M1): only `made` or `known` lets it go on; `off`, `held`, `failed`, a throw and no answer in 2 s call it off, no attempt, again ten minutes on. The card and the Overview's line say why. Where the line may still reach him (a throw, no answer), he is told that it was called off. A tap is unchanged.
- **The open `verifying` line explains one start only** (A-L1): the start before this one, in `starts.json`, must be on the commit the restart was made from. Else, or when that can't be told, the yes is over as trouble; the restart itself is still checked. By commits and not by times, so a clock set back can't hide it.
- **None by the yes past 12 restarts in 24 hours, taps counted** (L5), so 4 are always left for taps. Counting the yes's own alone would leave fewer after a day of taps.
- **Accepted (L6): a file planted before the server starts counts as a yes given with Face ID.** It takes a program that runs as Jeff outside the sandbox and knows a paired approver's id, and such a program can restart the server itself. Since M2 it would also need an open restart in the ledger.
- **No push for a card that goes in by itself.** One that is still open when the yes ends pushes as always.
- **What went in by a tap that night is not in the morning's line:** it says what went in without one.
- **The page's own clock ends the line's "on" too**, so a page that lost the server never says at 08:00 that updates still go in.
- **The line sits above Since you were last here**, with Turn off on it: the card is gone most of the night, so the way off can't be on the card alone.
- **No row in Try it once:** both of its lists hold eight rows, the most its tests allow.

**Left**

- **A change that keeps the server from starting stays down until somebody lands a fix.** It is the same after a tap; at night nobody may be looking, and **no alert wakes anybody who can fix it** (Ultron's M3): the watch on Jarvis's side sees it after about four minutes, but with Discord on it posts to #jarvis, which never wakes him, and with Discord off it sends Jeff's phone an ntfy note. The going line names a time and nothing wakes Jarvis at that time. So he runs a check of his own from each going line until its "by" time (above). His `open` line asks him to land only server code whose start was rehearsed. launchd keeps trying, so a fix or a revert on `main` comes up without a command.
- **A crash so early that the start was not noted is not seen as a second start:** the server notes a start once it has read its commit, in its first second. One that dies before that, again and again, is not back within the ten minutes, and that is trouble.
- **Stored is not read.** The going line is in his events before the restart, and his channel was connected a moment before; whether he acts on it is his own (M3).
- A landing in the few seconds between the last look and the new process's own read comes up on another commit: that counts as trouble, pages and ends the yes. Rare, and it fails to the safe side.
- The words of what went in come up to a minute after the time does.

**To take it out:** revert the commit, build the page, restart. `updates-until.json` stays and is read by nothing.

**Checked (2026-12-23, on the staged tree)**

- **Suites.** Server 4,049 tests, 81 failing in the sandbox, the same names as the base's; web 1,255 of 1,255. The new files also in `TZ=Asia/Tokyo`.
- **Deliberate breakages.** 61 in the yes, its routes, the loop, the drill's new hold and the wiring; 15 in the page. Seven got through at first. Four have a test now: the card gone while the answer is checked, a restart begun by a yes that was turned off and given again, something that begins while git is asked, a tapped restart counted as one that went in by itself. The three still uncaught change nothing seen from outside, since a second check says the same (the route's write guard beside the origin check, the end checked again when the file's text is made, trouble that already leaves no card).
- **Headless Chrome** with invented data at 390, 820 and 1440 px, light and dark: the button, Face ID (a stand-in) given and cancelled, the line on, turned off, in the morning, after trouble, with one word of 140 letters. 44 px, contrast 4.5, nothing cut off.
- **The real `server.mjs`** on scratch homes and ports, under a stand-in for launchd: the night 25 checks of 25, the end of it 13 of 13 (the server in a zone where 07:00 was 38 minutes away). Allowed with a software passkey, a commit went in by itself 67 s later and the yes was still on after it; one not on origin/main did nothing for 200 s; pushed with a message on its way in it waited, the message was answered and then it went in; two landings close together made one restart, onto the second; an open approval card held it for 200 s; a server that won't start was started again and again, the fix that landed came up, the yes was over by "trouble", the lead was told, and the next change waited for a tap. At 07:00 it was over, and what had landed 50 s before waited for a tap.

**Checked again after Ultron's review (2026-12-23, late evening)**

- **Suites.** Server 4,070 tests, 81 failing in the sandbox, the same names as before this round; web 1,286 of 1,286. The changed server test files also in `TZ=Asia/Tokyo`.
- **Deliberate breakages.** 36 in what this round added, all caught (one only after a test was added: a yes that had ended already, said again in the log at the next start).
- **Headless Chrome,** the same sizes: also the card waiting for Jarvis, past the 12, and with its button off, where it no longer says "Restart it does it now".
- **The real `server.mjs`,** as above on a scratch home and port, 21 checks of 21: with the lead's channel away it waited and the card said so; with the channel gone in the last second it was called off, and he heard so when he was back; a tapped "Restart it" kept the yes; an open pairing held it; after a crash the yes was over as trouble, on disk too, the lead was told, and the next change waited for a tap; allowed again, it waited while Restart Jarvis ran, then went in. The whole night of the first round again: 25 of 25 (the end at 07:00 was not run again).

**Not checked:** a real iPhone or iPad, real Face ID, launchd's own restart by the timed yes (a stand-in ended and started the server), a real night, a real push, a real Restart Jarvis (a stand-in process with its line in `recover.json`).

## 197. One tap, second round: what lies over a card and is closed (on §195; Ultron's read of `cf80bdc6`, a GO with 1M/3L; board fe71e614; built 2026-12-23 over ef2d639, not committed; page only, so a web build and no restart)

A tap must never approve a card he did not mean to approve. With a card waiting behind an open photo, a double tap on the photo closed it with the first tap and could land the second on Allow: the buttons had not moved, so nothing held them.

**What he gets.** When anything that lay over a card's buttons goes, they take no tap for a second, on both tabs and on the Face ID card. A tap with no answer, on a card that is still open, says "No answer came to your Allow, so this page can't say whether it was taken." and not the browser's words for a timeout.

**Choices**

- **What a tap would hit is asked of the browser** (`elementFromPoint` in `lib/orbit/place.js`, over the row's middle and each button's), not a list of overlays: a new full-screen layer is then covered with nothing to remember. Waiting for `aria-modal` to go would miss one that has no such mark.
- **Also looked at as a tap or a key begins,** before it does its work. A layer that slides in tells of itself only before it is over the buttons; the tap that closes it finds it there.
- **His own scroll still holds nothing:** a row that comes out from under the edge of its list was not laid bare. That is so only if the row moved with his scroll and what covered it is still on the page. A photo closed while his finger moves is held.
- **Low, his scroll and the page's own:** keys typed in a text field are no scroll of his, and only a scroll of what the row is in makes the 300 ms last on (the thread that follows an answer coming in did). Small drifts under his scroll now add up to a move.
- **Low, a 200 whose words were lost** counts as no answer (`tapAnswer` in `chat.js`, both tabs): the card keeps the tap, and says so.

**Left on purpose:** the note of a failed tap is still gone after a reload. The one that matters is on a card that has closed meanwhile; the server no longer sends that card, so the note could only name it by keeping its words on the device.

**Checked.** Web 1,288 of 1,288 (9 new). 68 of 68 deliberate breakages caught (29 new, and §195's 39). Headless with raw touches, 390 and 820 px wide, light and dark, 76 of 76: the photo, Settings and Search over a card in Chat, Find and Stepping out over one on the Overview; the first touch closes it, the second lands on Allow and answers nothing, the buttons are free again about a second later, and then one tap allows; a 200 with no words. On the page of `cf80bdc6` the second touch allowed the card under all five. §195's check of moves and waiting taps again on this page, 104 of 104.
**Not checked:** a real iPhone or iPad. **Not covered:** the iPhone's own layers, which a page can't see (its keyboard closing with nothing moving, a system sheet); coming back from another app is held as before.

**To take out:** revert the commit, build the page. Nothing is stored.

**A tree of its own on top (§195's low 7; server only, so a restart; no web build).** In `cat /srv/a | 2>/dev/null` and then, on the next line, `grep word`, the `grep` was taken for one that reads the pipe, and the card could say "Only reads". A redirect with no program is a command, and the pipe is its own: what stands after it reads none (`shell-words.mjs`). A mark on the card, never a gate. **Checked:** server 4,009 tests (1 new), 81 failing in the sandbox, the same names as on the tree below it; 8 of 8 deliberate breakages caught; old rules against new over 200,000 invented lines: none read less carefully. **To take out:** revert the commit, restart.

## 193. The device in your hand first ("single pane" build 36, board 2128ccc6; built 2026-12-23 over tree 6e73af45, main ef2d639 with §196, not committed; server and page, so a restart and a web build, in either order: it does nothing until both are in and its row is on)

**What it is.** With a fifth row in Switches on, an approval card's push goes at once to the device in use, and to the others only if the card is still open a minute later. Off by default. Everything else goes to every device at once, as today. README, "Tell the device in my hand first", says how it works.

**When nobody is known to be holding a device: every device buzzes at once, as today.** The same for anything that can't be told, read or saved. A test plays 60 invented days (touches, devices put down, cards that come and go, the switch and the night on and off, a device whose pushes fail) and asks after every step that each open card has reached every device whose pushes work, 81 seconds after it opened at the latest: the minute, one look (5 s), the 15 s cap.

**Added in the second half**
- **The page:** `web/src/lib/orbit/front.js` (when a mark goes, and the words), `orbit/inHand.js` (his touches, started from `main.jsx`, not `OrbitApp.jsx`: nothing is drawn by it), the row and its two lines in `Switches.jsx`.
- **At night the row says that nothing waits** (`said`, `night`): "Your iPhone waits one minute" would have been wrong from 22:00 to 07:00.
- **An iPad in the Switches' event** (board 1ca8156f) was "a Mac", since its browser says so. The change now carries `touch`, and `kindOf` reads it. A page from before says neither: "an approver device". No event is made of these rows yet (§189), so nobody has read the wrong word.
- **`switches.test.mjs` no longer hangs** when its set-up fails, and takes its temp folders away.

**Left out:** the plan's rider (the stuck-card event says when and where he was last seen); a row in Try it once (its lists hold the eight they may, and this starts off).

**Known and left**
- **A program that drives a page on a paired approver device counts as a hand:** its taps are the browser's own. That costs the other devices a minute at most, a card.
- **Two tabs on one device:** putting one away says that the device was put away. Every device is told then; the other tab's next mark is at most 20 seconds off.

**After it is on, for a week:** `grep ' first; ' ~/Library/Logs/control-room.log`: how many waits, and how many ended "was not needed".

**The two questions the plan left open**
- **The backup ping (§183, `pushed` in `data/approval-waits.json`): the hold can't set it off by itself.** `pushed` is a no while the counted phone waits, but the ping's reader first looks when a card is three minutes old at the least, and a wait is over well before that (a test does the sum). If the held push fails, `pushed` stays a no and the ping goes, as today.
- **The alert's device copy (`approvalReached`) would have fired because of it**, when a session already waiting five minutes got a second card whose push was held. A device whose push for that card is still waiting now counts as reached. Once that push has failed it doesn't.
- **The re-sends (§113): a held push is not a miss.** Only re-sends count as those. But an older card's re-send could have come due during the wait, so a hold tells the ledger at its start what a reminder does: an entry already there moves, and none is made.

**Choices.** A device counts only if it may approve, and takes pushes or has its Chat in view. The wait ends early when the device in use is put down, stops sending marks (45 s), or its push fails; when the switch goes off; and nothing waits in quiet hours. Whatever can't be read or saved means every device at once. Ages run on the process's own clock.

**Traps**
- A wall clock set forward past a card's own time closes the card, and a closed card tells nobody. That is the chat store's rule, as today.
- With the clock set back, the 15 s cap (`considerApproval`) holds pushes for as long as it was set back. That fault is older than this build. The held push gets round it; the first push does not. Not fixed, so that off stays as it was.
- Close every test rig after a failure too (`afterEach`), or the file hangs.
- After a restart in that minute the waiting device is told at once and again when the card comes back: twice, never not at all.

**Checked**
- The server suite: 4,097 tests, the 81 known sandbox failures by name and no other. The web suite: 1,298 tests, one failed under load (the speed test of the morning brief's folds) and passes alone, 14 of 14.
- 75 deliberate breakages (52 server, 23 page). Nine got through at first, and each has a test now.
- Headless Chromium over the real push and switch code, with a stand-in push service: iPhone (390) and iPad (820), light and dark, the Overview, the night, and silence while "Check this iPhone" runs.
- The real `server.mjs` on scratch state: off, on, in hand, put away, the night, refusals, and a stopped server's owed file taken up at the start.

**Not checked:** Safari, a real iPhone or iPad, a real push.

## 198. Release from the phone: the card, Face ID and the holds (build 34, board 39486e01; built 2026-12-24, live the same day (main `0592cb8`); second round after Ultron's read staged 12-24, not committed: server and page, so a restart and a web build; off until its row is on)

A release of Jarvis's programs starts with two taps and Face ID in Needs you, instead of a long paste at the mini. The card shows only what the pinned script worked out itself, and the tap starts exactly that release. README "Release from the phone" has the rules and the table of endings; the contract is section 9 of the design of 2026-12-23, as rewritten on 12-24.

**It does nothing yet.** Two things are needed, in this order: the script in the pinned folder (the other half, by a last release at the mini), and the row **Start a release from here** on. Then an offer file makes a card.

**Second round (12-24), after Ultron's read.**

- **M1, and M2 of the script's read: the hold follows what is there now.** It looked at the newest state file only, so a release B that stopped at its tests freed Restart Jarvis while A was in place with a failed test start. Now each release that moved and ended badly is remembered (`standing` in `server/data/release.json`), and `--card` is asked about it: `moved` false with `needs_mini` false ends the hold, anything else keeps it. Every such release is kept with how it ended, not only the last: with B taken back, A counts again, also when B had ended well and the folder is rolled back from it. The kept ones hold nothing while the folder stands on a later release that ended well.
- **A run counts by how it ended, not by a `moved` it had on the way.** `moved` is null while `release-pin` runs its tests, so "true or null at any time" would let a B that failed its tests take A's place. Ultron says the same of the design's text (his finding 1 on the script's merged tree). One that ended "can't tell" stands beside A, not in its place.
- **The pin on another commit no longer frees it by itself, and three days no longer do either.** Only the script knows whether something is left. A pinned folder rolled back to before the script can't be asked: the kill file ends that hold.
- **L1** the script is run only if nobody else can write it, for a look at a cut-off too; README says what is still asked with the switch off. **L2** three looks a minute apart before "no answer" means the mini. **L3** a try that never reached the tests is none of the two. **L4** the "started" line is offered again each minute while it runs. **L5** an unreadable state file holds the drill and this server's own restart. **L6** a pid that began after the run is another program (`ps`, with two minutes of slack; when that fails it counts as the run). **L7** the words no longer send anybody to a card that isn't there.
- **E-L4** moved, and the review refuses it now: "needs you at the mini", with no button that would only stop again.

**Where the contract was open, and what was chosen**

- **"In place" is said only** when the script's own ending says so, in the state file of the start made here, with the exit code that goes with it, while the pinned folder's `HEAD` is that commit. Anything else is "JarvisOS can't tell".
- **A record without a proper `moved` or `needs_mini` is no record.** An exit 0 whose `moved` is not `finishing` is no card.
- **Two taps, not one.** `--card` asks GitHub and can take many seconds, and Safari opens Face ID only right after a tap. The first tap looks and gets the challenge, the second is Face ID.
- **One push for a run cut off,** sent when `--card` has said what is so, not a "cut off" first and a second one after it. Until then every hold stays.
- **After a cut-off, `quiet` ends the wait,** at exit 0 or 1 (the script's exit-1 record has it since 12-24): with `release-pin`, `unknown` or a word this server does not know, every hold stays and it asks again each minute; anything else ends it at once. That can last, so the "stuck" push covers this wait too. The fixed 75 minutes are left only for an exit 1 without the list and for no usable answer.
- **A release waits for a restart of this server from the moment it is taken up** until the new process has checked it, and in a new process from its first moment (`going()` in `heal-restart.mjs`). The drill's own check, which only sees an open card or check, missed the seconds of the last looks and the start. A landed update that only waits stops no release: it waits for the release instead.
- **On the desks** the card is in Needs you, and with the desks open on the one that holds the rest, where the refused cards are.
- **"This one needs you at the mini" holds Restart Jarvis until `--card` finds it right again,** some minutes after the repair, and shows as long. The kill file ends it at once.
- **After such an ending there is no new card** until the offer file is newer than it.
- **"Can't tell" advises against a restart and holds nothing:** the contract has no row for it, and a wrong hold would close the way back.
- **The two starts per commit (that reached the tests) and three a day (of any kind)** do not count a try that only finishes a release.
- **40 minutes for "stuck" in the test start** is the script's author's number; the reviewer has still to confirm it.
- **The big number in Needs you does not count the release,** as it does not count a card that refused itself.

**Found by the rehearsal, not by the unit tests:** Node's `uptime()` can be refused (it is in the agents' sandbox), and every look then failed while a release was alive. When that can't be read, a live pid now counts as this start's: a wait too long, never a restart beside a release. Also, the chat's `--c-bad` and `--c-ok` are not defined on the Overview in light: the card has its own colours. RefusedCards' red note had the same gap (plain ink in light) and now falls back to the page's accent, which is that red.

**Checked, second round.** Server 4,170 tests, 82 failing in the sandbox: the 81 known names, and one that has nothing to do with this, "the copied cases are still jarvis's own" (`channel-health.test.mjs`). It has failed since jarvis's `ffe60a7` of 12-24, whose table of cases has another word (`fresh`) for a channel not connected with no `since`: the copy here must follow. Web 1,344 of 1,344. Deliberate breakages: 53 of 53. Headless with the two-line card at 390 and 1180 px, light and dark, among 286 checks. The real `server.mjs` with the fake script: a release that stopped after its move, a second one that stopped at its tests, a restart of the server, and a rollback that no state file tells of.
**Checked, first round.** On the merged tree: server 4,153 tests, 81 failing in the sandbox, the known names; web 1,344 of 1,344. Under `TZ=Asia/Tokyo` the new server tests too. Deliberate breakages: 36 of 36 on the page; 66 of 70 on the server, the other four change nothing that can be seen. For the merge 23 more, in the holds between a release and a restart of this server and in `quiet`: 22 caught, the last after its test was tightened. The real `server.mjs` on a scratch port and home, with a fake script and a software passkey, 99 checks: off as it ships (the script is never run), a whole release with the server restarted in the middle, all the ways the contract names for it to end, the script gone while the program it waited for lives, a cut-off where the script can't tell and then can, a release that changed under the card, and Restart Jarvis and the drill held. Headless at 390, 430, 820 and 1180 px, light and dark, 258 checks: fits, 44 px, contrast 4.5, the two taps, another release between the taps, a start with no answer; and with the desks open. The holds between a release and a timed update, each way, are unit tests with the real loop, yes and release (`heal-timed.test.mjs`).
**Not checked:** the real script (never run here, not even `--card`); Face ID on a real iPhone or iPad; a real push; a timed update beside a release on a running server.

**To take out:** turn the row off, or `touch ~/.local/state/jarvis-os/release-off` at the mini; for good, revert the commit, build the page, restart. `server/data/release.json` and `server/data/release/` can then go.

## 199. Tell me when it's done: a bell on a run, a board item and the update ("single pane" build 39; built 2026-12-24, on main as `c556961`; server and page, so a restart and a web build; the page shows no bell until the server has it; second round after Ultron's read on main as `6a6946d`: server only, so a restart; its 2 lows are on board 303b0654)

One tap on a running agent's row, an open board item's card or the update card, and one notification when that thing ends. README "Tell me when it's done" has the rules.

**Second round (12-24), Ultron's 1M/3L.**

- **M1** "Went quiet" now also waits while the command allowed on a card still runs (`cardHolds` reads both lists, as the restart sheet does). Before, a card answered after 13 minutes could end the bell two minutes later.
- **L2** The last bell told with its file not writable: the file is written at the next look, so a restart does not tell it again.
- **L1** A run whose handback was refused keeps its background commands (`behind` in the parser), and words that come in after its end, a command's notice or new orders, count as a wake-up at once (`woken`). Only `runState` reads these two; the live list, the finished counts and Restart Jarvis's warning are as before. Replayed over 798 agent runs of 21 days: 11 pauses were called an end before, 5 now, and in those 5 the run had ended for good and a leftover command's notice woke it. In return a run stopped right after such words is told after 15 minutes instead of one (2 of the 798).
- **L3** is a sentence in the README: a usage limit's stop uses up the bell.
- Checked: server 4,213 tests with the 81 known sandbox failures and no other, web 1,353 of 1,353. Not checked: M1 on a running server.

**Where it differs from the plan, and why**

- **A run's end is read from its transcript,** not from its row leaving the live list: the list drops a run after 15 silent minutes, and one that waits on an approval card is silent too. So a run that stops without a last word is told as "went quiet after 42 min, with no final answer", and never while an approval card may be what it waits on.
- **No "Done:" before the words:** a stopped run isn't done. "Ended with trouble" needs a failed API call as the last thing in the transcript (one run in 569 of two weeks).
- **To every device.** "The device in your hand first" (§193) is for approval cards and their reminders only.
- **A restart by hand that brings a new commit live ends the update's bell too.**
- **No row in Try it once:** the list is at its eight, all a day old, and "an old one goes first" would have thrown away a question he has not answered.

**Choices**

- Only roster agents' runs, never the lead's or a helper's. A stopped run says "ended": the server knows no more, and he stopped it himself.
- An item that is gone from the board keeps its bell, unseen and out of the 20, until the 7 days are over, so a board put back from a copy loses none.
- An update that ends with trouble gives its usual alert and this line: two notifications.
- The update's bell must be set before the tap on Restart it: once the restart goes, the card offers nothing to wait for.
- Told means one device took it. A device that missed it is tried alone for some hours; a restart ends that.
- No kill file: Undo, the 7 days and the cap are the limits. With no push set up, a tap is refused with the reason.

**Checked.** Server 4,209 tests, 81 failing in the sandbox, the known names and no other, also with the rehearsal running beside it; web 1,353 of 1,353. Deliberate breakages: 43 of 44, the last changes nothing that can be seen. Headless at 390, 820 and 1440 px, light and dark, 84 checks: 44 px, contrast 4.5, a double tap that undoes nothing, the row as high before the server's answer as after a tap. The real `server.mjs` on a scratch port and home, with invented runs and a push service that is a file, 36 checks: a run that ends, one that is stopped, one that outlives a restart, one that ends while the server is down; an item done, opened again, deleted, undone; the 21st; the night with a restart in it; an update tapped, and one restarted by hand; refusals. A run's end was told up to two minutes after its last word.
**Not checked:** Safari, a real iPhone or iPad, a real push, a real agent's run, an update let in by the night's yes with a bell on it (the same end as the tapped one, in the loop's own record).

**To take out:** revert the commit, build the page, restart. `server/data/tell-when.json` can then go.

## 200. On the desk: the counts in large type, on a screen that stays awake ("single pane" build 38; built 2026-12-24, main `5791f45`; page only, so a web build and no restart)

README "On the desk" has what it shows and its rules. The plan had it for the iPad and the Mac; Jeff wants it on every device, so the phone, held upright in one hand, was laid out first.

**Where it differs from the plan, and why**

- **The agents are a row of pictures, not the work map:** the map draws every agent's day with its counts, and across a room, or 390 px wide, it can't be read. The row has who builds, reviews or works now, six at most.
- **The session's words are Up next's,** with a range or "would be full at about" when that is what the server says. Without its reckoning only the end is said.
- **A card that refused itself does not light the night.** Its line stands until he taps it, so it would have lit the room until morning. It is one dim line.
- **No row in Try it once:** the list is still at its eight, none of them answered as far as the code can tell.
- `nav.js` and `needsCount.js` did not change: the swipe is off by the page's own mark (`data-noswipe`), and the count comes from `needs.js`, since `needsCount.js` holds a number only while Needs you is drawn.

**Choices**

- The browser's full-screen mode is not used: from the home screen there are no bars, and an iPhone has no such mode for a page. In a Mac's browser the window's own bars stay.
- An approval card shows its whole command, in a room. He can't answer what he can't read.
- The names of scheduled jobs show, as the plan has them.
- Hidden for a while (a phone locked), it goes on when the page is back, until its 12 hours are over.

**Checked.** Web 1,370 of 1,370; server 4,213 tests with the 81 known sandbox failures and no other. Deliberate breakages: all 24 caught. Headless over the real chat routes, at 390, 820 and 1440 px and 320, each upright and on its side, light, dark and night: it fills the screen with nothing behind it, nothing cut or overlapping, no scroll but on a 320 px phone or under a card, 44 px, contrast 4.5, no title and no task anywhere; each tap opens its place; a double tap on the button leaves it open; a card that comes, lights the night, takes no tap in its first second, allows on one tap, and goes; the card's colours and sizes the same as in Needs you; a stand-in Wake Lock granted, refused, missing, and lost as the page hides; the 12 hours; the server gone.
**Not checked:** Safari; a real Wake Lock on an iPhone or iPad (from the home screen it needs iOS 18.4, as far as known); how dim the night is in a dark room; a screen left on for hours.

**Open:** nothing moves on the night's screen but the minute, so a screen that keeps an image (OLED) shows the clock in one place for up to nine hours.

**To take out:** revert the commit and build the page.


## 201. Nothing waits a day unseen: one notification for a post or a question left a day, and a job's silence said on its desk ("single pane" build 42; built 2026-12-24, staged over main `5791f45`, not committed; server and page, so a restart and a web build)

A post draft sat in Needs you for a day: the page showed it and nothing told Jeff. Now one notification a day, at most, says that a post or a question has waited a day, its card says "Waited a day", and a desk's job that ran and posted nothing says so. README "Nothing waits a day unseen" and "Desks" have the rules.

**What Jeff sees**

- A notification, 8 AM to 9 PM: "A post has waited a day for your review." or "A post and 2 questions have waited a day for you." A tap opens the Overview; the cards it spoke of say "Waited a day".
- In Switches, "Tell me when something has waited a day": on, with a Turn it off button.
- On a desk, under Its jobs: "ran OK 9:00 AM, posted nothing", and "no run yet today, due 9:00 AM; last ran OK Tue 9:00 AM".

**Where it differs from the plan, and why**

- **A draft's day counts from its own date** when that is later than its filing (Jarvis, 12-24): drafts filed early for later weeks would have fired on day one.
- **Questions use the ask log's clock,** not a second one, and the ones that had already waited a day at the first look are "from before": never told, never marked. The plan said "first seen after this goes live"; this is the same rule read from the clock that was already there, so the open questions of that day bring nothing.
- **Things to do are not counted,** only what asks him to decide or waits on his word. A thing to do waits for a sitting, and its card says where.
- **The mark is read when the page opens and when he comes back,** not on a timer, so a line never appears in a card he is reading.
- **The tap opens the Overview,** by the bell's own message to an open page, not "Needs you at it": two or three things can be in one notification, and OrbitApp.jsx was build 38's to change.
- **The job line says "no run yet today", not "Didn't run today":** the last run is when the job's log was last written, which is the Scheduled lane's own reading. And "posted nothing" is of the desk's agent, since the Feed keeps posts by agent, not by job. It is said only of a calendar job due at most twice a day, and only when the Feed read is whole and reaches back past the run.
- **No row in Try it once:** the list is still at its eight (§199).

**Choices**

- One notification a day, to every device, normal urgency, no badge, kept 6 hours. "The device in your hand first" is for approval cards.
- With its switch off, what passes its day is marked told: turning it on brings nothing old.
- A question put off counts again on the morning it comes back, since its first-seen time is the old one.
- A draft with no time in its file counts from when this server first saw it; that time is on disk before anything is said of it.
- A new Switches row breaks the pinned lists in `server/test/switches.test.mjs` and `web/test/orbit-switches.test.js`; both are updated. `web/test/orbit-desks.test.js` gained four tests and two allowed words in its "names no desk" pin, and build 38 changes that file too.

**Checked.** Server 4,260 tests in the Mac mini's zone and in Tokyo's, 81 failing in the sandbox each time, the known names and no other; web 1,375 of 1,375 (the count below was in the tree for both runs: 14 of the server's tests and 11 of the page's are its own). Deliberate breakages: 87 of 87 on the server side, 18 of 18 on the page's, 44 of 44 on the job line. Headless at 390, 820 and 1440 px, light and dark, 100 checks: the mark on the post and the two questions and on no other card, contrast 4.5, nothing sideways, the two job lines, the line gone once the desk has posted, the Switches row at 44 px. The real `server.mjs` of this tree on a scratch port, home and sockets: it starts, `/api/waited` answers a paired device and refuses an unpaired one, and the page loads with no error.
**Not checked:** a real push, the tap on a real notification, Safari, a real iPhone or iPad, the live review queue and the live board (nothing here read them), a real job's line against the live Feed.

**Review round (Ultron, 12-24: GO with five lows, all fixed the same day, each with a test that fails without it).**

- **Nothing is forgotten at one look.** A question or a draft that is not there keeps its entry (told, or from before) for 24 hours from the first look that missed it, as the ask log keeps its time. A question keeps it for as long as its item asks anything, so one changed to a thing to do and back is told once. A folder with a file that can't be read keeps every draft's entry. A draft filed again after it went is still a new draft. Before, a board written once without its questions made every old one new, and they went out as a pile.
- **After a lost ask log** (`asks-seen.json`), a question this already knows whose first-seen time comes back the same or earlier is the same asking. Still open: a question younger than a day at that moment takes its item's age, so it can be told early, once.
- **A damaged `waited.json`** now uses up the day, and the drafts that wait at the next look that reads the folder count as told (in the file as `lost`, so a restart in between changes nothing). The day's tries are in the file before each send, so a restart gives no new ones.
- **"Posted nothing"** is not said when the Feed skipped a line (it does not say whose), and a run's posts count from the time it was due when that is more than an hour before its log last moved. If the live Feed always skips some old line, the words never show: a count of skips for each agent would be the fix.
- **This section named the dates of his drafts;** it no longer does.
- Checked after the round: server 4,266 tests in the Mac mini's zone and in Tokyo's, the 81 known sandbox failures and no other; web 1,393 of 1,393; deliberate breakages of the new lines 54 of 54 and 10 of 10. The headless checks and the real-server start were not run again.

**Next:** after a week, read the log for `waited: told of` lines and ask Jeff whether one a day is right. The jobs that say "posted nothing" every day are the ones to ask their owners for a "nothing to do" line.

**To take out:** turn its row off in Switches (no restart), or revert the commit, build the page and restart. `server/data/waited.json` can then go.

### The count of what gets opened (the rider for build 40)

Build 37 landed without the count build 40 needs (§194), so build 40's two weeks had not started. The page now counts which screens and panels Jeff opens, and the server keeps a fixed name and a number for each day, nothing else. README "What gets opened" has the rules. **Build 40's two weeks start the day this is live.**

- Sixteen names: six screens by the address's tab, ten panels by a tap inside their section. Which desk, item or file is never kept, and no device.
- A screen counts once a look (going to it, or coming back to the page), a panel once a look however often it is tapped.
- Sent once an hour and as the page is put away. 60 days kept in `server/data/used.json`; one log line for each day that is over.
- **Where it differs from the plan:** no device in the count (Jarvis, 12-24: names and numbers per day, nothing else), so "two devices that differ" in build 40's check has nothing to read; sent on the way out as well as hourly, since an iPhone page rarely lives an hour; a panel is "opened" by a tap inside it, since the Overview's panels are always open.
- **It stays out of OrbitApp.jsx:** it listens to the address and to taps from `main.jsx`, beside the in-hand mark. A new tab (build 38's stand, say) counts nothing until its name is added to both lists.
- **To take it out** alone: remove `server/lib/used.mjs`, `used-routes.mjs`, `server/test/used.test.mjs`, `web/src/lib/orbit/used.js`, `web/src/orbit/used.js`, `web/test/orbit-used.test.js`, the three `used` spots in `server/server.mjs`, the two lines in `web/src/orbit/main.jsx`, the README section and this part; then a web build and a restart.
- Checked: its 14 server tests and 11 page tests; deliberate breakages 52 of 52 and 32 of 32; headless, a real page's taps and screens arrive as one send when it is put away, and the file holds names and numbers only; on the real `server.mjs` on scratch, a paired page's send is taken, an unpaired one and an unknown name are refused.
- Not checked: Safari's `pagehide` and keepalive on a real iPhone (if the last send is lost there, the hourly one still goes), a day's log line on the live server.

## 202. Keep building until the reset: the Control Room half (board 226ff963; built 2026-12-24, on main as `aeeac2a` with its second round and `9a73311` with its third; a fourth, of five lows, staged over `3053818`; server and page, so a restart and a web build, in either order; off until its row in Switches is on)

From 90% of a weekly limit the lead's usage gate raises a card before every agent start. One tap with Face ID by the usage line now says "keep building", and those cards stop until the week resets, 98%, or 24 hours. This is the server's and the page's half: the yes, as a file the gate reads. README "Keep building until the reset" has the rules, the file and the way back. The design is of 2026-12-24, with Ultron's read of it the same day; the owner's three picks (weekly limits only, 98%, 24 hours) are one constant each.

**It does nothing yet.** Three things are needed: the gate's half in the lead's repo released (it reads the file; built against its tree `57ffe66c`), this commit with a restart and a web build, and the row **Keep building until the reset** turned on in Switches with Face ID. Until the row is on there is no button and no yes is written. Without the gate's half a yes is a file nobody reads.

**What was built**

- **The yes** (`server/lib/keep-building.mjs`): written only by `grant`, called only by the route. Every field is the server's own at the allow; `until` is fixed at the challenge, named in the Face ID purpose and checked again. Offered for weekly limits from 90% and under 98%, from a reading at most 6 minutes old.
- **The routes** (`keep-building-routes.mjs`, behind the chat's router): look, challenge, allow, stop, seen. Turning on takes the owner's login, a paired approver device with a passkey, the page's own origin and Face ID for that one purpose. Turning off and OK take any paired device.
- **The watch:** the file is read every 30 seconds and at every look, with the row off and with no yes held. A file this process did not give is ended or taken away, and the owner paged. A yes found at a start counts only if the ledger (`server/data/keep-building.json`) names it.
- **The ends:** the reset, 24 hours, a refill, Turn off, the row switched off, the device revoked or no longer an approver, the clock set back, the file gone or changed. Each is a Feed line and one record for the lead that approves nothing.
- **At 98%:** one notification with how many agents still run; it opens the Overview, where the line has **Show what is running**.
- **The page** (`web/src/orbit/KeepBuilding.jsx`): the offer in the Usage panel with what it does, when it ends and the cost before the button; one line above the sections while on and after an end.
- **The row** in Switches starts off whatever config says (`STARTS_OFF`).

**Ultron's seven conditions for this half:** (1) lands behind a row that is off: met. (2) every field from the server's state at the allow, `until` fixed at the challenge, in the purpose, checked again: met. (3) the purpose starts `keep-building:`, made by one function from a JSON list of a fixed shape: met. (4) the file read at every pass and look, also with no yes held, a file not its own ended with a page: met. (5) the cost and the reset named at the tap and in the purpose: met, with the cost in the purpose as its key (`stops`) and the sentence on the page. (6) the button only on a device that holds a passkey and may approve: met. (7) the tests he named: met (a planted file with the row off, another id while one is on, a body whose end, percent, label or reset differs, an answer for "Let updates in" tried here and one for this tried there). L8 (the device's id is readable by agents) is accepted and said in README; L5 (the way back) is in README; L9 (invented ids, the hash pinned once) is kept.

**Where the design was open, and what was chosen**

- **Stricter than the design at a start:** a yes on disk counts only if the ledger names it, and the ledger forgets a yes once its end is on disk (third round, N3). So a file planted while the server is down, or a saved copy put back, is ended at the start.
- **Wider than the gate when reading:** any regular file there that is not an ended record and not this process's own yes is "not ours", so no file the gate would honour is missed.
- **The count is starts, not cards saved.** "3 agents started since you turned it on." From 95% the gate still asks for some starts, and the server can't see which.
- **The cost is one sentence** (`KEEP_COST` in `web/src/lib/orbit/keep-building.js`): the "stops until the reset" wording only. That is the whole cost on a plan that stops at its limits; for any other plan the sentence would need another key and other words. For a limit of one model it is the worst case.
- **The device, the clock and the file are looked at every 30 seconds,** so those ends take up to 30 seconds, and the file follows the page's answer by a few milliseconds. Turn off is saved before it answers, and the row switched off is looked at at once (second round, L4).
- **No row in "Try it once":** its list is full (8 of 8). The row's button in Switches reads "Change to: on".
- **The 98% notification uses the limit warnings' push** (`isLimitPush` lets its fixed words through), and falls back to ntfy when no device was reached.

**Checked.** Server 4,259 tests with the 81 known sandbox failures and no other (46 new); web 1,379 of 1,379; the new tests in three time zones. Deliberate breakages: server 94 of 95 caught (the one left adds a field nobody reads), page 30 of 30. Headless over the real module and routes with a stand-in Face ID, at 390, 820 and 1440 px, light and dark, 189 checks: the offer's lines before its button, Face ID cancelled, on, the percent and the count, 98% with Show what is running, Turn off with no Face ID, a refill's line and OK, a planted file's line; nothing over the side, 44 px, contrast 4.5; no button on a device that may not approve, with no passkey, or with the row off. The real `server.mjs` of this tree on scratch everything, with a software passkey: a file planted before the start ended at the start with the row off; one planted with no page open ended by the timer; the row turned on in Switches with Face ID; the yes written 0600 with every field the server's; another yes written over it ended; Turn off from a second device; the row switched off ending one that was on; six records for the lead. The gate's own reader (tree `57ffe66c`, `parse_yes` and `read_yes`) took the file the real server wrote.
**Not checked:** Safari and a real Face ID (the tap goes fetch, then `credentials.get`, as Let updates in and Switches do); a real push at 98%; the page for the foreign file (ntfy and the feed are stand-ins or absent in scratch); the gate and this server together on the mini; a real restart with a yes on.

**Second round (12-24), after Ultron's GO with one medium and six lows.** The numbers under Checked are the first round's, over `5791f45`; this round's are here.

- **M1: a file that can't be ended is said, not only logged.** When the end of a yes can't be written and its file can't be removed, or a file nobody gave can be neither rewritten nor removed, and that file still reads as a yes that is on, the owner is paged through the same `sendAlert` at the first failure and again each hour while it lasts (`KEEP_STUCK`, ntfy title "Keep-building file still on"), and the page shows one line above the sections that says the usage card may still be silenced and which file to remove at the Mac mini. It stops when the file is gone, reads ended, or no longer counts by its own time. Text that is no yes silences nothing and pages nobody.
- **L1: the ledger keeps the limits.** A yes found at a start counts only if its id, times, device and limits are the ledger's, so a file rewritten in place with wider limits while the server was down is ended as nobody's.
- **L4: the row switched off ends a yes at once.** The Switches routes call the server after each saved change; for this row that is one look (`event` in server.mjs).
- **L6: these notes.** The header names the base it is staged over; the paragraph on merging with §201 is gone, since Jarvis stacked the three builds. Nothing here says how any plan is set up.
- **Left for the board:** L2, L3 and L5.

Checked this round, over the stacked tree `64ce94ab`: server 4,345 tests with the same 81 known sandbox failures and no other; web 1,420 of 1,420. Deliberate breakages for M1, L1 and L4: server 24 of 24 caught, page 4 of 4. The real `server.mjs` of this tree on scratch, as before, all passing; the row switched off ended a yes within 20 ms with no page looking. The tests of this module now wait on the module's own `idle()` and no longer on 15 ms, which a busy Mac outran (up to 14 failures at a load of 8, none since). Not checked: the alert on a real device, the stuck line in a browser (it is the ended line's component with other words), and a folder that the real server can't write.

**Third round (12-24), after Ultron's second GO (no medium, six lows: N1 to N6), on main as `9a73311`.**

- **N1: the alert's words.** The alert, the page's line and README say that agent starts *may* still raise no usage card, and that a file this server could not remove may not go with a plain `rm` either. The alert stays short and points at README "An end that can't be saved", which has the lines.
- **N2: one alert in ten minutes, whatever comes and goes.** The time of the last alert is kept apart from the spell (`stuckPaged`), so a file that is stuck, gone and stuck again pages once in `KEEP_STUCK_AGAIN_MS` (10 minutes) and not at each return. A spell that began unsaid is said as soon as the ten minutes are over; from then it is hourly as before.
- **N4: an alert that reached nothing is no alert.** `page` in server.mjs is now `sendAlertOrThrow`; a throw or `sent: false` leaves the alert owed. It is tried again after one pass (30 s), then at doubling waits up to 10 minutes, never two at a time; a post that may have gone counts as sent.
- **N5: said once it is so.** The Feed line and the lead's record of an end ("The usage card is back") go out when the file no longer reads as on (the fourth round's rule; in this one, when the end was on disk), and the page of another file that stood in its place when that one is written over. While the file is stuck and on, only the alert speaks.
- **N3: the ledger and an end.** Three changes, and what the check of their orders found:
  - `end()` writes the ledger before the file, as "this yes is over" (`over: { at, why }` beside `given`), and forgets the yes once the file has the end. A ledger that could not be written is written again at each look.
  - `load()` forgets an entry whose file is not that yes and on. If the entry says "over" and the file still says on (the server stopped between the two writes, or the file is stuck), the yes is ended as the server's own, with its own reason and no alarm of a file nobody gave. With a plain "forget" in that place, a restart inside those few milliseconds would have paged him of a foreign file that was his own: that is the one case where the order could alarm without need, and `over` is the quiet side of it.
  - `grant` puts the ledger back when the yes does not reach its file, and gives nothing while the last one's end is not on disk (507, "Try again"): a new entry would write "over" away while the old file may still say on.
  - No order ends a yes that would have lived. One case stays on the safe side and is not quiet: a file that can't be read at a start (an error opening it) is not taken as given, and once it reads again it is ended as nobody's, as before this round.
- **N6: public notes.** README and this section no longer say when a file that should be over still counts; README's two lines on the account say "an account with no Console org" and "one consumer subscription". The comment that named a constant of the gate names none now.
- **Still on the board:** the first round's L2, L3 and L5.

Checked this round, over `44776d00`: server 4,353 tests (8 new) with the same 81 known sandbox failures and no other; web 1,420 of 1,420; the module's tests in two more time zones. Deliberate breakages for N1 to N5: server 39 of 39 caught, page 3 of 3. The real `server.mjs` of this tree on scratch, 42 checks, with the file locked by `chflags uchg`: Turn off was taken with its note, the page showed the stuck line, the ledger said "over" at once, a tap meanwhile gave nothing, the lead had no record yet, the alert reached nothing there and the log said it is tried again; unlocked, the next look ended it as the owner's and the record came. Not checked: the alert on a real device, the stuck line in a browser, and the waits between tries against a real ntfy.

**Fourth round (12-24), after Ultron's third GO (five lows), staged over `3053818`.** To be in before the row goes on.

- **An end is said once, also over a restart (L1).** It used to be said only when the end reached the disk, from memory. So one whose file could not be changed but no longer read as on (past its time, or a folder in its place) was never said, nor was one from before a stop of the server. Now the ledger holds what is still to be said (`unsaid`: the end, and which of the Feed and the lead has not heard), written together with "over". It is said as soon as the file no longer reads as on, and each of the two is struck off when it has heard. At a start the Feed is read for the line before it is posted, and the lead's event goes by the yes's id (`clientId` in `lib/events.mjs`), so a stop between the saying and the striking off gives no second one. A new yes drops what is left of an older end. After a start the lead's record comes with the first 30-second pass.
- **A send with no answer (L2)** counts as missed after 10 minutes, so it can't silence the next alert. **The alert of a file nobody gave (L3)** is tried again with the same waits; both go through one helper (`sender`).
- **README's unlock steps (L4)** cover the folder too, tried one lock at a time and all at once.

Checked this round: server 4,400 tests (13 new, for all three sections of this round) with the 81 known sandbox failures and no other; web 1,429 of 1,429; the touched tests in Tokyo's time zone. One test stops the server at each step of an end, stuck and not, and starts it again: each of the two has the end once. Deliberate breakages for L1 to L3: 43 of 44 caught; the one left keeps an entry that owes nobody anything, and nothing is said of it. The real `server.mjs` on scratch, 12 starts with a stand-in for the Feed's poster: locked, turned off, stopped, the file removed, started; started while still locked; killed after the Feed had the line and before the ledger knew; killed 0 to 60 ms after Turn off, five times; a folder in the file's place. Each time the Feed and the lead had the end once, and no more after another start. The third round's 42 checks still pass. Not checked: the alert on a real device, the real poster, and the stuck line in a browser.

**Open (lows):** a temp file of a write cut off by a crash stays in the state folder (nothing reads it); the row's button says "Change to: on"; no "Try it once" row.

**To take out:** turn it off first (its line, or its row), check that `~/.local/state/jarvis-os/keep-building.json` is gone or reads ended, or remove it; then revert the commit, restart and build the page. A server without this code never ends that file.

## 203. A tap is coming, and two things for On the desk ("single pane" build 44; built 2026-12-24, stacked on main `096a10c`, not committed; server and page, so a restart and a web build)

### First part: a tap is coming

README "A tap is coming" has the call, its answers and every rule. **Nothing calls the route yet:** the jarvis program that does is the next step (Vision's), and until then the page and the notification never show.

**Where it differs from the plan and the brief, or fills a gap in them**

- **`count` is cards in all, the rest within the hour after the first.** The call has one time, so "2 more before 5 PM" had to come from somewhere: it is that hour's end, rounded up. The caller must mean it so.
- **Any approval card ends the line, also with more to come.** The server can't tell which card was meant. A program with three cards says it again after each.
- **The answer to the call says until when he asked for an hour** (`askedUntil`), so the program can hold its card without reading the chat. Nothing here makes it: the hour is a request to the lead.
- **Not for an hour shows only while the tap is under an hour away.** Before that there is nothing to put off.
- **"In his hand" is worked out for this too, with the front row (§193) off,** which it is by default. So every paired approver's page now sends its marks while it is touched. They are two times, kept in memory; no card waits because of them.
- **The notification uses the bell's tag form,** so `web/public/sw.js` did not change. It goes in the minute from two to one before the time, never after: a device put down in that minute still gets it.
- **On the desk's night screen does not have the line.** No notification goes at night either, so a card said for 6 AM is on the Now tab alone.
- **No row in Try it once:** the list is still at its eight.

**After Ultron's read (12-24, GO with six lows), a second round,** each with a test that fails without it: ten minutes at least between two notifications, whatever the call changed; "tomorrow" only for a time still ahead; at most 30 log lines an hour from the calls; an Undo on the line after Not for an hour; the first look 25 seconds after a start; one sentence out of these notes.

- **For the program that calls:** read `askedUntil` in each answer, since an Undo sets it back to null, and keep the line up while the hour runs: Undo is on the line, so a program that clears it takes the Undo away too.
- **A line held back by the ten minutes is not used up.** It goes if they end inside its own minute, and does not count toward the six.

**Checked.** New tests: 29 on the server, 17 on the page; the first round's also in Tokyo's time zone. Whole suites, deliberate breakages and the headless figures are at the end of this section. The real `server.mjs` on a scratch port, home and sockets, 14 checks: told on the socket, refused on the TCP port, a restart keeps it, Not for an hour stored in the chat, a card from the channel ends it.
**Not checked:** a real push, Safari, a real iPhone or iPad, how the lead acts on the hour's line, and the call from a real jarvis program.

**To take out:** revert the commit, build the page, restart. `server/data/coming.json` can then go; a `coming` row saved in `switches.json` is ignored by the older build.

### Second part: On the desk

- **Keep this screen on** stands in the place of "This screen will sleep as usual." when the browser has a Wake Lock and refused it. It asks inside the tap, which is what Safari wants after a reload, and stays on the screen. A second no is said beside it. In a browser with none the plain line stays.
- An open card there has its usual buttons.

**Not checked:** a real Wake Lock on an iPad. The stand-in refuses every request that is not made in a tap, which is Safari's rule as far as known.

### Figures for both

After the second round, on main `096a10c`: server 4,295 tests, the 81 known sandbox failures and no other; web 1,410 of 1,410; its own deliberate breakages 18 of 18. Undo was not looked at in a browser: it is the first button's own class and hold, checked by the source test and a page build.

The first round, before the stacking: deliberate breakages 62, of which 60 were caught at once and the other two after a check was added. Headless at 390, 820 and 1440 px and on their sides, light, dark and night, 142 checks: the words, 44 px, contrast 4.5, nothing over the side, a tap in the button's first second that sends nothing, one message for a double tap, the other device saying so, a card that takes the line away on both.

## 204. The session is there to be used up: the wake-up's stop at 97%, and a build count that follows the pace (Jeff 2026-12-24; built 12-24, second round after Ultron's read the same day, stacked on main `aeeac2a`, staged, not committed; server only, so a restart and no web build)

Jeff asked on 12-24 that a session with builds going should end as near full as it can; a session limit is no reason to hold work. The 75% stop had kept the wake-up silent while there was still room. README "The session is there to be used up" (under "The idle wake-up") has the rules.

**What changed**

- **The session's stop is 97%, not 75** (`IDLE.sessionPct`): above 97 the session is about one reading from full.
- **From 23:00 to 07:00 the stop stays 75** (`NIGHT_SESSION`, one constant, with the reason and "delete me" beside it). The lead's own usage gate still asks Jeff before each agent start from 75% of the session, and a card at night may wait unanswered. **When the jarvis release without that gate is live: delete `NIGHT_SESSION`, make `sessionBarAt` return `IDLE.sessionPct`, and take out the three tests that name it** (`proactive-idle`, `build-room`, `session-heading`).
- **The build count follows the pace.** With the session heading for under 85% by its reset the wake-up goes below 3 builds, under 60% below 4, never more. It reads the usage panel's `heading` (§170), its top figure. With no heading, or a limit in the way, the count is 2 as before.
- **The wake-up says it:** "At the last hour's pace the session is heading for 58% by its reset, so the build count is 4, not 2." One whole percent; the count is worked out from it wherever it is needed and is never a field.
- **The page needed nothing:** Up next and Before bed already say the server's `floor` and `sessionBar`, which are now the moment's.

**Where the numbers come from.** The steps were set from a replay of past sessions; the figures are kept out of this public repo. From 85% up a session often fills by itself, so nothing is added there.

**Choices**

- **The proactive check's "session" heads-up keeps 75** (`RULES.sessionPct`); the two numbers were one and are now apart. It only tells the lead, and whether it should still exist is Jeff's.
- **The bundle path keeps 75**, as its own `BUNDLE_SESSION_PCT`: it starts runs nobody asked for and is still in soak, and each such start from 75% meets the same card.
- **The night is 23:00 to 07:00, the brief's and the card rule's, not the reminders' quiet hours from 22:00.** So from 22:00 to 23:00 a wake-up can still go over 75%.
- **The count rises only where a wake-up can go.** At a held limit two builds still read as "enough", so no log line or page text changes there.
- **A source test was changed on purpose:** "no alert, wake-up or push reads the heading" now lets the wake-up read it in one place (`paceNow`), and pins that place. The heading can only raise the count; it holds, warns and pushes nothing.

**Not done, or open**

- **The lead's own rules still say 75** (his style file and the gate in his repo). This change wakes him; what he does then is his.
- **By day each agent start from 75% still raises the gate's card** until that release. Jeff is asked more often between 75% and 97% than before.
- **Before bed before 23:00 says nothing of the night's 75.** A time the session would reach its stop is left out when the stop is another by then (`stopOfNow`), so no line is wrong, but the night's lower stop is not announced. It ends with the constant.
- **"Keep building until the reset" (§202) and the night's 75 don't know each other.** With that switch on, the gate asks for no card, so the night's 75 holds more than it must. One line once both are on main, if the constant is still there.
- **The pushes at 80% and 95% of the session are as they were.**

**After Ultron's read (12-24, the code fit, two mediums and three lows), a second round:**

- **The usage figures left this repo.** The comments, the README and this section said how past sessions had gone. They now say only that the steps come from a replay; the tests use invented percents.
- **A wake-up that asked for more than two builds no longer spends an idle room's back-off.** With two builds live and the session running slow, each unanswered wake-up doubled the wait, up to four hours. When those two then finished, an empty room waited out that back-off. Now the wake-up remembers that it went with two or more live (`busy`, in `proactive.json`'s `idle`), and when the live builds next fall under two the back-off starts again, once: the settle from that pass, and the quarter hour since the last wake-up as ever. It uses the reset a message or a merge makes (§45), with no words of either.
- **README "Where the session is heading" said no wake-up reads the heading.** It now says which one does, and for what.
- **Accepted as they are:** his other two lows. The first goes when `NIGHT_SESSION` does.

**Checked,** after the second round, stacked on main `aeeac2a`. Server, in two time zones: 4,355 tests, the 81 known sandbox failures and no other (a copy of that main beside it had the same 81). Web 1,420 of 1,420, and the page builds, though no page file changed. Eleven new tests, one of them through the whole check from 19:00 to 07:10, one through the back-off with two and three builds live and across a restart. Deliberate breakages on a scratch copy, 67 of 67 caught in both zones: the stop at 75, 98 and 100, the night's percent and each of its hours, each pace step and its count, the count as a claim of the caller's, the heading's checks, the page's floor and stop, the bundle path's 75, and 13 on the back-off (the mark, when it is set and dropped, the settle, the state file, which runs count). The board-overlap check: no sentence from the board, no figure. **Not checked:** the real server, a real wake-up reaching the lead, and what he does with one over 75%.

**To take out:** revert the commit and restart. The one thing written is the `busy` mark in `proactive.json`, which an older build drops on its first read.

## 205. Cards that say what they are: an agent start and a landing by name, and the day's cards by kind ("single pane" build 48; built 2026-12-24, on main as `fa24cb3`; its five lows staged over `3053818`; server and page, so a restart and a web build)

README "Cards that say what they are" has the names, the whole-line rule, the notification words, the count and how to turn it off. What to say to Jeff: an agent-start card now says "Starts one agent: Ultron" (or "Starts an agent"), a landing says "Lands and pushes a commit", the notification opens with the same words, and Before bed shows the day's cards by kind under its rows. Nothing about what is asked, who may answer, the buttons or the hold changed.

**The count that came first.** Before a row was written, three days of cards were counted, from the log's card lines matched to the calls that raised them; every card was matched. The figures are in the build's report, not here.

- **So the table has one row, and the gain is the agent starts.** An agent start said no kind before, and each one does now. A Bash line that is not one program by its full path, as a whole, reads as it did.
- **The landing program was the only one that reached the bar.** A landing with a `cd` in front, or its output cut short after, is not named. That is the rule working, not a gap to close by reading more: the way to a named landing is a caller that writes the line alone.
- **Full-path programs that were never a whole line** (an interpreter, the board's writer, the plain check) got no row.

**Where it differs from the plan, or fills a gap in it**

- **"Lands and pushes a commit", not "Lands a reviewed build".** The option it needs does push. No line proves a review, or that the commit is a build.
- **The agent's name comes from `subagent_type` against the roster, and from nothing else.** The preview has to be whole JSON with only the tool's known fields; any other shape says "Starts an agent". What a real card's preview looks like when the brief is long was not seen (see Not checked).
- **The landing program's other uses are not named:** a merge, a check with no commit, the board's own, a dry run, its help. They read as before ("Changes something: commits or pushes" where the line shows it).
- **The reader for the whole-line rule is its own, strict one,** not the one the three kinds use: that one reads as much as it can, this one refuses what it does not know to the letter.
- **Before bed shows the count under its rows and never by itself.** A night with nothing found shows no Before bed, so no count: the line stays what it was for.
- **No row in Try it once:** the list is still at its eight.
- **`chat.cardNames: false`** turns the names off without a new build; the count goes on by the three kinds.

**Open**

- **Who asks, at the moment the card opens** (also open in §187). The card's For row and "Only Ultron waits" name the asker once the sessions pass has found the card's thread, about a minute later; a card answered sooner never had it, and the first notification never does. Naming it at once needs the asker to come with the request, which is the channel's and the hook's side. With it, a card whose command can't be told could still say whose it is from its first second.
- **More rows** when another program is a card's whole line three times in three days. The counting script is in the kit, not in the repo (it reads transcripts).
- **Whether named cards are answered sooner:** the log's `card-line:` lines say each card's kind and minutes; the daily `card-count:` line says the mix.

**Checked.** Whole suites over main `4c11af1`: server 4,315 tests, the 81 known sandbox failures and no new one; web 1,415 of 1,415. On a trial merge with main `e57b42c` (these notes the only conflict): server 4,375 tests, the 81 known and no other; web 1,425 of 1,425. New tests: 20 on the server (`card-names.test.mjs`, `card-count.test.mjs`), 5 on the page (`orbit-card-names.test.js`), also run in Tokyo's time zone. About eighty lines that must not be named, each also held against the three kinds' reader. Deliberate breakages, 193: the whole-line rule 58 (55 caught; the other three change nothing a line can show: a space in the home folder's own path, an option with `=`, which then fails what the row needs, a note of words that is never read), the roster rule and the words 60 of 60, the count 39 of 39, the page 36 of 36; 17 of them were caught only after a check was added, and one more showed a spare condition, which went. Headless at 390 px light and dark and 820 px light, 83 checks: the Kind row on the Chat card and the home card for an agent on the roster, one off it, a call with a field the rule does not know, a landing, a landing with its output cut short (not named), the names off; contrast 4.5, nothing over the side, the brief nowhere on the lines; the count under Before bed's rows in light and dark.
**After Ultron's read (12-24, GO with five lows),** in the round staged over `3053818`: a landing says that it pushes, in the amber of "Changes something" (its own class, `o-cline-land`); the lead's event about a card left open takes the kind without the names (`plainKindOf`), so its sentence for a landing is back; a count file that names a day after today is damaged; the test's file name in a comment; the shares and habits out of these notes. Deliberate breakages of these and of §206's words: 22 of 22 caught. Headless as below, with the landing's words in amber in light and dark, and no other name in it.
**Not checked:** a real card from the channel (so: whether a long brief leaves the preview whole JSON; if not, that card says "Starts an agent" with no name), a real push, Safari, a real iPhone or iPad, the real `server.mjs` on a scratch port.

**To take out:** `chat.cardNames: false` and a restart for the names; or revert the commit, build the page, restart. `server/data/card-count.json` can then go.

## 206. "Update JarvisOS" and "Restart Jarvis": two things, two names (Jeff, 2026-12-24; on main as `3053818`, over `fa24cb3`; two texts after Ultron's read staged over it; server and page, so a restart and a web build)

Jeff: the chat and the card can't both say restart when they do two different things. Words only: every action id, class, route, ledger and config key, file name and log prefix is as it was, and so are who may tap, Face ID and the overnight rules.

- **The rule** is in the README ("The name on the page"): a new version going live is an *update*; **Restart Jarvis** is only Jarvis; a restart of the server that is no update names JarvisOS. `server/test/update-words.test.mjs` and `web/test/orbit-update-words.test.js` hold it, so a new sentence about the update that says "restart" fails there. A new reason in `WHY_WORDS` is checked by itself.
- **The card:** Update JarvisOS, Update now; tapped, Updating JarvisOS; on the Loops panel "updated to the new version", "the update needs a look", "not updated". When the update moved into its title, "put in at" became "Ready since" in the text.
- **One more page text.** When the old process is still the one running (launchd refused, or nothing happened in a minute), the high-priority page used to say it "didn't come back as expected", though it never went down. It now says the update did not go in and the version from before still runs (`NOT_IN_PAGE`). Same moment, priority and ntfy title.
- **Restart Jarvis** has one line under it in the Chat menu and on its sheet: "Stops what he's doing and starts him fresh." On the sheet it stands after the warning about runs that would stop, which stays first.
- **The lead's lines** (`lib/restart-text.mjs`) now start "JarvisOS update:" and "JarvisOS updates:", for "Server restart:" and "Server updates:". Still fixed words over the same checked fields.
- **Still says restart, on purpose:** the release card (it means Jarvis's own restart, by the button next to it), the approval card's line for a command that restarts the server ("restarts the JarvisOS server"), what a restart undoes (a revoke that could not be written down), and the log.
- **After Ultron's read (12-24, GO):** the notification of a missed run says "missed while the Mac mini was off or asleep", which is true of both ways a run is missed; and where Face ID is not set up, the way there says that Restart Jarvis "opens a sheet that sets Face ID up first. Nothing restarts.", since the line under that button now says it stops him. Both are held by tests.

**Checked,** on the tree over `fa24cb3`. Server 4,387 tests with the 81 known sandbox failures and no new one; web 1,428 of 1,428. A word put back, one at a time: 36 of 36 caught. Headless at 390 px, light and dark, 76 checks (the card ready, held, tapped and going, the Chat menu, the sheet with and without a run going): the words, no "restart" but Restart Jarvis on the page, contrast 4.5, nothing over the side, the tap sends the same action.
**Not checked:** Safari, a real iPhone or iPad, a real push, and a real update by the card.

**Between the two steps** an older page on the new server, or the reverse, shows both sets of words for a moment. Nothing breaks: they share ids, not words.
## 207. Always something ready: the builds that can start, listed under Up next and named in the idle wake-up ("single pane" build 46; built 2026-12-24, stacked on main `6f56f0f` with §208's tree `4fc039cd` under it, staged, not committed; server and page, so a restart and a web build; off until config names two folders)

Jeff asked on 12-23 for more autonomy and on 12-24 that a session with builds going should end as near full as it can. A free slot used to wait until someone thought of the next build. Now the lead keeps a short list of the builds that could start at once; the page shows it, with **Yes, build it** and **Not now** on the entries that wait on Jeff, and the idle wake-up names the first that could start. README "Always something ready" has the rules, the call and every answer.

**What it is**

- **A list of twenty entries at most** (`server/lib/ready.mjs`, kept in `server/data/ready.json`): a board item's id, a repo this server lists, the names of a worktree and a design file, a state (`ready`, `needs-yes`, `blocked`) and an optional item it comes after. Fixed fields, no free text.
- **Written only on the ingest socket** (`POST /api/ingest/ready`: add, drop, list; 512 bytes). The server checks each entry against the board, the worktrees folder and the designs folder, and says what it found.
- **The server lists, checks and tells. It starts nothing.** It picks no order and estimates no cost: the list's order is its caller's.
- **On the page** (`web/src/orbit/Ready.jsx`, under what comes next on the Overview's Now tab): a head with the counts, a row for each entry that says by whose word it stands, the two buttons where it waits on him, ten seconds of Undo, and **Plan the next five**.
- **In the wake-up's event** (`readyWords` in `server/lib/proactive-text.mjs`): the first entry of each repo that could start, three at most, as ids and names in one fixed shape, last in the event.
- **One notification** when the builds that could start fall under two, with a Switches row, **Tell me when few builds are ready**, that starts on.

**Choices**

- **A yes can't be set on the socket.** No field of a call is read as one and a body with any other key is refused. It is recorded only from a tap on a paired device that may approve, and it says one thing: this build may start.
- **Either answer to "may planned builds start without a yes on each?" works.** The state is the caller's, entry by entry, and the page claims no rule. `ready` said by the list reads "Ready, by Jarvis's list."; his own yes reads "You said yes at …".
- **`ready` said by the list of an entry that waited on him is marked as the list's doing** (`lifted`), and the mark belongs to the item: on the list it stays through another change and a hold until he says yes himself, and for an item that left (a drop, the 14 days, or done and opened again) the server remembers it for 14 days, so a new add is marked the same. A hold or a drop ends a yes he gave, so the next `ready` by the list is marked too, with the same build or another.
- **His Not now stays with the item until his yes** (second round): through another repo, worktree or design, a hold, a drop and a new add. An entry the list then calls `ready` says so, stands as `not-yet` and is never offered or named. Of the items that left, one he said Not now to is never pushed out of the server's memory by others; 40 at most, and a drop that would make one more is refused.
- **His yes is for the build he saw.** It stays only while repo, worktree and design file are the same and the file reads as it did when it was listed: the server keeps its SHA-256 from the add and looks again for the page, at the tap, as the tap goes and for the wake-up. A tap carries the entry's `key`; one on an entry that changed is refused, and a change while a tap waits drops the tap.
- **Undo is the server's ten seconds**, not the page's: a tap that is undone sends nothing at all, and a tap survives a restart inside its wait. One that could not go within five minutes is dropped.
- **The taps are his own chat messages in fixed words** (`server/lib/ready-note.mjs`), and the line in front says what each is and that it approves nothing (`readyNote`, with the other notes in `chat-late.mjs`). They never count as an unread reference (`ref-note.mjs`).
- **The event names an entry only when** it counts as ready, its item is open and asks nothing of him on a board read at that moment, its design file is the one that was listed, its `after` is done, and he never said Not now to it. One with no worktree yet is said as "no worktree yet", without the folder's name; one the list made ready after it had waited on him has "(it had waited on the owner's yes)" after it. What may start is decided in one place (`checked` in `server/lib/ready.mjs`), so the page, the count, the notification and the event agree. When the wake-up goes is unchanged, and a list that throws names nothing.
- **A route of its own,** not a part of the build room or of what is coming: those say what runs and what will ask; this is a list a program keeps. It is not a second Bundles either: it makes no event and claims nothing, it only adds names to the idle event.
- **The list is off without its config block** (`"ready": { "worktrees", "designs" }`, two folders whose names the entries give), and `"enabled": false` turns it off whole. Off, the socket route answers 503 and the page draws nothing.
- **The notification's row starts on** (`STARTS_ON` in `server/lib/switches.mjs`), fires only on a fall from two or more to under two that holds ten minutes, three a day at most, never at night, never for a list that was never fed.
- **"Yes, build it" is the one solid button** of the part; Not now, Undo and Plan are quiet ones.

**Not done, or open**

- **The program that writes the list is the lead's side:** `bin/ready-build` (add, drop, list) in his repo, from the contract in his designs folder (`2026-12-24-ready-build-contract.md`). Until it exists the list is empty and the page shows nothing.
- **Going live needs the config block** in the live `server/config.json` with the two real folders, a web build and a restart.
- **No row in Try it once.** Both of its lists are at their cap of eight, so a row there means taking one out, which is Jeff's choice.
- **Not on On the desk,** and not in the build room's counts. The plan's "touches" named `build-room.mjs`, `up-next.js`, `stand.js` and `try-once.js`; none was changed.
- **No `available` check for the Switches row,** so the row shows on a server where the list is off. Flipping it there does nothing.
- **The idle line in the service log does not say how many builds the event named.** The event's own text does.
- **The idle event's words changed in one place of the README:** the paragraph that said the event carries no id now says the ready list's builds are named last, never by title.
- **Whether a wake-up that names builds leads to more of them started** is the thing to look at after a week of use.

**Checked,** over main `e57b42c`. Server, in two time zones: 4,388 tests, the 81 known sandbox failures by name and no other (that main alone has the same 81). Web 1,438 of 1,438, the page builds, and lint says nothing. 51 new tests: 30 on the list (`server/test/ready.test.mjs`), 3 on the wake-up and its event, 18 on the page. The plan's cases each have one: an unknown repo, a done item, a missing worktree, the 21st entry, a `needs-yes` entry never in the event, two entries for one repo, a restart, the tap's words and its Undo. Deliberate breakages on a scratch copy: 118 of 120 caught on the server (the route's guards, every field's shape, the caps, each check, who may say yes, the mark, Undo, the event's words and its order, the notification's rules) and 62 of 62 on the page. The two left change nothing that can be seen: a second guard on the mark that the first already implies, and the notification's count, which says "Only 1" for any number but 0. The breakages found three real faults on the way, all in the mark: it was lost on a change of build, on a hold in between, and a drop washed off a yes. The real `server.mjs` on a scratch port with its own home, sockets and config, 83 checks: the socket calls and each refusal, the list across a restart, two paired scratch devices (one that may approve, one that may not), every tap and its Undo through the page's route, the lead's messages on file, and the page in a headless browser at 390 px in light and dark (every text at 4.5:1 or over, every button 44 px or more, no sideways scroll, a tap on a title opens its board item). The board-overlap check: no figure, and no run of words from an item's ask. The runs over five words are the feature's own phrase for the list, which this build's board item shares, and one stock phrase of these headings.

**Main moved on to `3053818` while this was built** (§205, §206 and the follow-ups of §202). A three-way merge of each file both sides changed, in a scratch copy: README, `server/routes.mjs`, `server/server.mjs`, `web/src/lib/orbit/switches.js`, `web/src/orbit/Agents.jsx` and `web/test/orbit-switches.test.js` merge clean; this file conflicts at its end only, where both add a section. Both suites on that merged copy: server 4,420 tests in two time zones with the same 81 and no other, web 1,446 of 1,446.

**Second round, 12-24, after the review** (go to land with the list off; four mediums to close before it is switched on, and seven lows). Built on the tree stacked over main `3053818`.

- **M1, a yes that ended always leaves the mark.** His yes, then a hold, then `ready` by the list is `lifted` now, with the same repo, worktree and design or with any of them changed at either step. Before, a hold of the same build forgot that he had been asked.
- **M2, an item that asks something of him is not offered.** The board's `ask` is read with the item (`checks.ask`); such an entry stands as `not-yet`, is not counted and not named, and its row says "Its board item waits on your answer".
- **M3, the design file is the one that was listed.** A SHA-256 at the add (a regular file, opened without following a link, 2 MiB at most), held against the file for the page, at his tap, as the tap goes and for the wake-up. A changed file reads `changed`, is not offered and takes no yes; a new add takes the new hash and a new key, and ends his yes.
- **M4, his Not now is never overridden by the list.** An entry the list calls `ready` after his Not now stands as `not-yet` and is never named. Any other entry the list made ready after it had waited on him is named with "(it had waited on the owner's yes)".
- **The lows:** a remembered Not now is never pushed out by other items (40 at most, then a drop is refused; a done item is remembered too); the event says "no worktree yet" without the folder's name; the row has the worktree, and what is in the way stands beside the buttons; an `after` item that left the board reads `gone`, not "still open"; a tap found on file at a start that is dated ahead or over five minutes old is dropped unread; pasted text that copies the opening of one of the three tap lines gets a line in front saying no tap was made (the older notes of other features have no such line yet); and a second Undo says "That was undone already" where it said the tap had gone.
- **One place decides what may start** (`checked`), so the page, the two counts, the notification and the event can't disagree. The first round had the event and the page each deciding a part.
- **For the program that keeps the list** the requests are unchanged. An entry in an answer gains `sha` and `checks.ask`; `checks.design` gains `changed` and `checks.after` gains `gone`; a drop can now be a 409.

Checked the same way. Server, in two time zones: 4,424 tests, the same 81 known sandbox failures by name and no other; web 1,447 of 1,447; lint says nothing of these files. Deliberate breakages: 61 new ones on the server and 9 on the page, all caught (each of M1 to M4 from several sides: the mark's line, the ask's reading and its use, the hash's compare at each of the four places, the open's flags and both size limits, the Not now's check and its carry, the event's words); the first round's 182 run again, the 21 whose lines had changed rewritten for the new lines, with the same two left that change nothing visible. The real `server.mjs` on a scratch port, 135 checks: every refusal's words on the socket, the hash and the fifteen keys of an entry, a design file rewritten under a listed build and under a build that waits (his yes refused with the reason), yes then hold then ready with and without another worktree, an item with an ask, the Not now through another design file and through a drop, a tap dated ahead written into the file while the server was stopped, and the new rows at 390 px in light and dark. Not run on a real server: the 41st Not now (it takes forty taps of ten seconds each; a test covers it) and the line in front of pasted text.

**Third round, 12-24, after the second review** (go to land with the list off; one medium left before it is switched on). Built on the tree stacked over main `6f56f0f` and §208.

- **No yes without the file.** The second round refused a yes for a design file that had changed and still took one for a file that was not there. Now a yes is taken, and goes, only while the file is there and reads as listed: with none, the tap is refused with the reason, a yes whose file went inside the ten seconds is dropped as it would go, and the row offers no Yes (Not now stays) and says why. A file that can't be read just then still answers "try again".
- **The lead's line for a yes says what to do first** (`YES_CHECK` in `server/lib/ready-note.mjs`): run `ready-build list`, start only if the entry reads 'could start now', and only from a design file whose SHA-256 is the `sha` in `ready-build list --json` (§211; the plain list shows no hash). His own message (`yesSay`) is unchanged. The line quotes the lead's program, so that program's words for an entry that could start are now fixed from this side too.
- **The file is written only when something changed.** With the forty Not nows remembered, an entry over 14 days old has to stay listed, and each look wrote the file again for it.
- **Nothing on the socket changed:** no field, value, status or text of an answer.

Checked: server, in two time zones, 4,468 tests, with the same 81 known sandbox failures by name and no other; web 1,460 of 1,460; lint says nothing of these files. Deliberate breakages for the round, 19 on the server and 9 on the page, all caught (one found that nothing tested the forgetting after 14 days, which has a test now); the real `server.mjs` on a scratch port again, 139 checks, with a build that waits with no design file (refused, and its row at 390 px in light and dark) and a file removed inside the wait. One test of another feature (`heal-timed.test.mjs`, the second start on a commit) failed once in a full run just before midnight and passed alone and in the next full run; nothing of it was touched here.

**Not checked:** a real iPhone or iPad, a real notification, the socket called from the lead's own session, a start under launchd, and the idle event with names on a real server (a scratch server has no usage readings, so no wake-up goes; the event's words are checked through the event service in tests).

**To take out:** take the `ready` block out of config and restart; the file `server/data/ready.json` can stay or go. Or revert the commit, build the page and restart.

## 208. Used it all? How full each session got, and why the agents stood idle ("single pane" build 47; built 2026-12-24, stacked on main `6f56f0f`, staged, not committed; server and page, so a restart and a web build)

The owner wants a session used up when there is work, and nothing on the page said whether it was, or what stood in the way. README "Used it all?" has the rules.

**What changed**

- **A ring** for the session on the Now tab and On the desk: what is used, when it ends, where it is heading.
- **One line** under Before bed (today) and in This morning (yesterday): how full each session ended, how long fewer than two builds ran, and why. A tap shows seven days.
- **A count of idle minutes** (`server/data/filled.json`), fed by each pass of the proactive check, under the idle check's own reasons. The session ends come from the usage history, so those are there from the first day; the idle minutes start with the restart.

**Choices**

- **Idle is fewer than two builds,** whatever higher count the pace asks for (§204). Otherwise two builds running would read as idle on a slow session.
- **"With room, and no build started" also holds the time the lead was offline.** The idle check gives no reason for that, and this build adds none of its own.
- **The line is its own card under Before bed, not a row in it.** Before bed shows only when something could stop the night, and §205 changes its rows. It has no Close: it goes with the evening, and the morning's with "Mark read".
- **On a phone on its side** On the desk has no height to spare: the ring is small there, with its figure beside it. At full size three agents and a next job made the screen scroll.
- **No row in "Try it once":** that list is at its cap of eight.
- **Nothing in Switches:** it changes nothing, so config's `filled.ledger` is enough.

**Open**

- **"Always something ready" (build 46, not on main yet; its section will be 207) may bring the idle check a new state.** Until it has a word (README says where) its minutes read "for other reasons"; none are lost.
- **When `NIGHT_SESSION` goes (§204),** the `night` reason simply stops occurring. Keep the word for a week, for the days already counted.
- **Look at after a week:** whether the largest reason is one of the other builds' to fix.

**After Ultron's read (12-24, a GO with these to fix), a second round:**

- **A session at 97% or more at night was counted under the night's lower stop.** It is a full session, and is now counted as one.
- **"Agents never stood idle" was said of a day with hours not counted.** It now takes a day that was counted whole.
- **A write that hung could have held up the proactive check's own queue.** The check no longer waits for the count, and the count writes one at a time: what comes meanwhile goes with the next write.
- **The line doesn't say idle any more,** since one build may have been running: "Fewer than two builds ran for 3 h: ...".
- **On the desk says "or lower" again when no build runs,** as its sentence did before the ring ("it may end lower").
- README's example has plainly invented figures, and its table the page's own words.

**Checked.** After the second round: server, in two time zones, 4,430 tests, the 81 known sandbox failures and no other; web 1,441 of 1,441. Deliberate breakages of what changed, 22 of 22 caught, one of them after a check was added; those of the first round that still apply, as before. The real `server.mjs` on scratch again, all of it; a write that hangs is in the tests only. Headless at 320 to 1440 px, light and dark, evening and morning, 662 checks.

The first round, before the stacking: server, in two time zones: 4,391 tests, the 81 known sandbox failures and no other. (`heal-timed.test.mjs` fails now and then in the second zone, on main as well: one run in eight.) Web 1,431 of 1,431. Deliberate breakages of the counting, the words and the wiring: 91 of 92 caught, six of them after checks were added; the last changes nothing (a pass with the clock set back adds nothing either way). The cases asked for are in `filled.test.mjs`: a stubbed clock, a reset inside a pass, a restart in mid-day, a day with no reading, both clock-change days, two time zones. The real `server.mjs` on scratch: the file after the first pass, the count going on after a restart, a damaged file, the count off, and the route refusing an unpaired device, another login and a POST. A headless look at 320 to 1440 px, light and dark, evening and morning, 534 checks: words, contrast, 44 px, nothing over the side, the ring full, wide, unread and between sessions, an older server. The rule for a session's end was held against several days of the real history by hand and agreed.

**Not checked:** a real iPhone or iPad, Safari, and the count over a live day. After the first full day, compare one line with the usage history by hand.

**To take out:** revert the commit, build the page, restart; `server/data/filled.json` can then go. An older build never reads it.

## 209. How fast a device may answer approval cards: 20 a minute, and a tap that is only too fast is no wrong try (the owner, 2026-12-24; built 12-24 over main `6f56f0f`, staged, not committed; server and page, so a restart and a web build, in either order)

README "How fast a device may answer" has the rule and the words. What to say to Jeff: answer cards as quickly as you like, up to 20 a minute. One tap past that says when to try again, the card stays, and it never locks the device out. Real wrong tries still do.

- **Changed:** the minute's limit (6 to 20), and what a tap past a limit counts toward (nothing, from a device that may approve). The hour's 30, the ten refusals and the ten minutes of a lockout are as they were, and so are the refusals with no device behind them, who may approve, Face ID, the hash, the hold and exact mode.
- **The pace is looked at first and said last.** A tap past it goes through every check (`judge` in `answerPermission`, `server/lib/chat-store.mjs`, stops just before the answer is written), so whatever else is wrong with it is what it is refused for, and is counted. A new check on a verdict belongs before that point.
- **The lockout is looked at again once the body is in.**
- **On the page:** `tapWait` and `waitLine` in `web/src/lib/orbit/chat.js`. The line changes once, when the time is up, and does not count down, because a screen reader says it at each change. Nothing on the page holds the buttons for the pace.
- **Between the two steps** an older page shows the server's own sentence, which says the same; a newer page on the older server reads as before. Nothing breaks.

**Checked.** Server 4,416 tests, the 81 known sandbox failures and no other in Tokyo's time zone; in local time, before the last three tests were added, the same and one more (`updates-yes.test.mjs`, "an end that cannot be written"), which this change does not touch, and which then passed in every one of 3 more runs of its share and 240 by itself. Web 1,435 of 1,435. New tests: 16 on the server (`tap-limit.test.mjs`), 6 on the page (`orbit-tap-limit.test.js`). Deliberate breakages, 56 of 56 caught: the server 37 (five only after a check was added), the page 19. Headless at 390 px, light and dark, on the Chat tab and the Overview: past the minute, its end, the tap after it, past the hour, locked out; contrast 4.5 and nothing over the side. The real `server.mjs` on a scratch port, home, sockets and store: 20 taken, 41 more told to wait, taken at the time it named, the hour, ten wrong ones past it lock, a restart.
**Not checked:** Safari, a real iPhone or iPad, a real push of the lockout's alert.

**To take out:** revert the commit, build the page, restart. Nothing is written to disk.

## 210. Discord: what is left, one card until Discord is off ("single pane" build 49; built 2026-12-25 on top of §207, §208 and §209, staged, not committed; server and page, so a restart and a web build)

Retiring Discord is a long job in many hands, and no place said how far it is. README "Discord: what is left" has the rows, their rules and the config block.

**What changed**

- **A folded card on the Overview,** above Usage: how many of the rows are done, and the first that is not. A tap opens the rows, each with where it was read.
- **`GET /api/retire`,** paired devices only. One small file is written (`server/data/retire.json`): when Discord was first seen off, and when each agent was first seen in the Feed.
- **The two buttons open Chat's settings at the right part** (`useLandOn.js`). It follows the page while the parts above it load, for four seconds at most, and stops at his first touch.
- **The feeds' banner says "off for the feeds".** It said "Discord is off", which would have stood beside a card that says it is not.

**Choices**

- **Every doubt is "Can't tell".** The count holds only what was read as done.
- **The feeds' switch is not the end.** Discord counts as off only with the start's own switch, a start since that says in `launch.json` that it left Discord out (`"discord": false`), and the feeds' switch. A newer `launch.json` alone shows only that he started: a start that doesn't know the switch would write one too, so the card then asks the owner to look at the bot.
- **The all-clear takes a whole list:** no unread row, steps in config, and nothing odd or unread about the switch.
- **The drill's row says what its record says.** Whether one pass is enough is the owner's to answer. Until he has, no page, test or doc may say that it is.
- **An unanswered drill or a practice run takes no earlier pass away;** a drill that did not pass does.
- **The agents' row asks whether posts arrive, not who was busy.** Each agent once, at any time, and anybody in the last 7 days. It first asked each for a post in 7 days, and one who posts seldom could have held the list short for ever.
- **Who has posted is kept,** because the Feed leaves old posts out. A record that can't be read names nobody as missing until every agent is in it again.
- **No row in "Try it once",** whose list is at its cap of eight, and nothing in Switches: the card changes nothing.

**Open**

- **The owner's answer about the drill.** If he wants more than one, or the backup alert to have arrived, that goes in `drillRow` and in the row's words.
- **Config's steps** are the lead's to name; without them the card shows the six rows.
- **The start has to write the field** (the lead's repo, next). Until then a switch day ends at "Check that the bot shows offline", and the card stays.
- **After the switch day:** the card goes by itself. Take the code out then (the `<Retire>` line, the retire block in `server.mjs`, the files in README's list); `useLandOn.js` can stay.

**Checked.** Server, in two time zones: 4,520 tests, the 81 known sandbox failures and no other. Web 1,477 of 1,477. Deliberate breakages: 93 of 94 caught in the first round, five of them after checks were added; the last changes nothing (it only matters for a map that nothing makes). For the agents' new rule and its record, 52 of 52, two after checks were added; for the start's own word and the all-clear (third round), 29 of 29. The real `server.mjs` on scratch, 36 checks, with a `launch.json` from before the field and after it: every row read, not read and changing while it runs, an agent's proof kept across a restart with his posts gone, a record that can't be read, the route refusing an unpaired device, another login and a write, nothing in `/api/dashboard`, the switch day with its restart, and the way back. Headless at 320, 390 and 1180 px, light and dark, 108 checks: the line, the rows, contrast, 44 px buttons, both buttons landing on their part, off, gone and taken out.

**Not checked:** a real iPhone or iPad, Safari, the live server, a Keychain with a topic in it, and a real switch day.

**To take out:** config's `"retire": { "off": true }` and a restart, or revert the commit, build the page and restart. `server/data/retire.json` can then go.

## 211. After the looser pace, the ready list and the ring: small points of three reviews (built 2026-12-25 over the tree of §207 to §209, staged, not committed; server and page, so a restart and a web build, in either order)

What to say to Jeff: how you answer cards has not changed. Past the hour's limit the card now also says that you can answer on another device or at the Mac mini, and you are told if a device sends answers far faster than they are taken. Who may approve, and every limit, are as they were.

**Approval cards (§209)**

- **The device is read again once the body is in** (`deviceNow` in `verdict`, `server/lib/chat-routes.mjs`). One revoked meanwhile gets the 401 of a device that is not paired, counted with those; one whose approver mark went may not allow. A new wait added to that route belongs before this look.
- **An alert, never a lockout:** ten taps in ten minutes that were refused for the pace and counted toward nothing raise `approvals-too-fast`, once an hour at most for a device (`noteTooFast`, `server/lib/approvals.mjs`). `check` never reads what it keeps. From a device that may not approve such taps still count, so it gets the lockout's alert and not this one.
- **A verdict's body is read up to 4096 bytes** (`VERDICT_BODY_MAX`). The page sends `behavior` and a 64-character hash, about 100 bytes; no passkey answer travels with a verdict. If one ever does, look at this limit first.
- **Words:** after a lockout "The lockout is over. Try again.", since the hour's limit may still hold; the hour's line adds "or answer on another device or at the Mac mini", in the server's own sentence too; the log no longer says "only too fast" of a tap on a card that had changed.

**Always something ready (§207)**

- The line a yes sends names the `sha` in `ready-build list --json`, since the plain list shows no hash.
- A tap, or a plan, that a clock set back leaves dated ahead is dropped at the next look, as one found so at a start already was. Nothing is sent, and he is asked again.

**Used it all? (§208)**

- A single figure that, to the nearest 5, is not above what is used reads "staying at about 61%" in the ring and "stays at about 61%" in the sentence on the Now tab, and neither adds that it may end lower.

**Checked.** Server 4,490 tests, the 81 known sandbox failures and no other in local time. In Tokyo's time zone the same, and a few of `heal-timed.test.mjs` and `outcomes.test.mjs` when several shares ran at once; this change touches neither, and each then passed 12 of 12 runs by itself in both zones. Web 1,466 of 1,466. Deliberate breakages, 35 of 35 caught, one after a test was made stronger. The real `server.mjs` on scratch sockets and store: the alert once and in its words, the hour's sentence, a body over the limit, two taps on their way when their device was revoked, a restart. The approver mark taken away meanwhile is in the tests only.
**Not checked:** the new words in a browser (the page was not built for this round; look at the hour's line first, on a phone, since it is now the longest), Safari, a real iPhone or iPad, a real push of the new alert, a real clock set back.

**To take out:** revert the commit, build the page, restart. Nothing is written to disk.
