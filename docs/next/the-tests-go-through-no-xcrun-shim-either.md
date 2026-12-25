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

