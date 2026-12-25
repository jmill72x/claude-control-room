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

