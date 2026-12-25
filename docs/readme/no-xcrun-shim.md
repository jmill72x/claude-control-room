### No xcrun shim: the Command Line Tools' python3 and git (board 792b32ca, 2026-12-14)

`xcrun_nocache=1` keeps a shim from trusting its cache, but every shim run still costs a
lookup, and Vision found on 2026-12-13 that this server accounted for about half the
growth of the per-user `xcrun_db`. With the variable set, the shim skips the cache read
yet still writes its answer to the cache, about 250 bytes on every run; without it, the
answer is written once per tool and environment and read back after (measured
2026-12-16 with `xcrun_db` aimed at a scratch file). The variable stops a forged entry
from choosing the binary, but makes each shim run add to the file. So the server no
longer goes through the shims at all. `<CLT>` below is `/Library/Developer/CommandLineTools/usr/bin`, where the binaries
the shims start live:

- **The timed Python programs** (job-status, git-read, missed-runs) run as
  `<CLT>/python3 -I <path> …` (`PYTHON` in `server/lib/program-check.mjs`), the same
  binary `/usr/bin/python3` ends up starting (Python 3.9.6 on 2026-12-14). Their short
  environment is unchanged.
- **Every `claude` the server starts** (the `/usage` poll) gets,
  from `claudeEnv` in `server/lib/claude-env.mjs`: `<CLT>` just before the first
  `/usr/bin` on `PATH` (left as it is when it is already ahead of `/usr/bin`; at the end
  when there is no `/usr/bin`; launchd's `/usr/bin:/bin:/usr/sbin:/sbin` when `PATH` is
  unset), `SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk` (the shim used to
  hand its child one) and `xcrun_nocache=1`, each set over whatever the server's own
  environment says. The bare `git` claude runs is then the real binary. These are the
  values the LinkedIn jobs' plists and the lead's `jarvis-start` and `jarvis-recover` set.
  Restart Jarvis's script sets its own `PATH` and `SDKROOT`, so `recoverEnv` is unchanged.

How to tell a shim ran: it hands the program it starts `SDKROOT`, `CPATH`,
`LIBRARY_PATH` and `MANPATH`, which the short environment never passes on.
`server/test/health-collector.test.mjs` and `to-push-collector.test.mjs` check that
job-status and git-read see none of them, and `server/test/claude-env.test.mjs` that a
bare `git` and `python3` on claude's `PATH` are `<CLT>`'s. This needs the Command Line
Tools installed (`xcode-select --install`), which `/usr/bin/python3` needed anyway.
`server/test/child-process.test.mjs` also fails if any file that starts programs names a
`/usr/bin` shim at a call site (by path, or through a `const NAME = '...'`).

**The tests go through no shim either** (board 26f83e22, 2026-12-16). The suite is run
outside the sandbox before each release, and its scratch git repos (`gitignore`,
`heal-restart*` tests) ran `/usr/bin/git` dozens of times with `xcrun_nocache=1`, each run
adding to the real cache. A test that runs git or python3 takes `GIT` or `PYTHON` from
`server/test/helpers/clt.mjs` (the `<CLT>` binaries; on a host without the Command Line
Tools those tests skip). The two `heal-restart*` scratch-repo tests also aim `xcrun_db` at
a scratch file and fail if it appears. `server/test/no-shim-in-tests.test.mjs` reads
`server/test`, `web/test` and `mod/tests` and fails on a shim's path as a whole string, a
shim named first in a call that starts a program, or a shim in a fixture's `#!` line; its
list of shim names (`XCRUN_SHIMS`) is joined at run time by every `/usr/bin` file the size
of `/usr/bin/git` (the shims are one program). Still through a shim, and not the server's:
`deploy/add-needs-you-matching.py` (its `#!` line and usage name `/usr/bin/python3`), run
by hand, and the by-hand token line further down.

