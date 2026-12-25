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

