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

