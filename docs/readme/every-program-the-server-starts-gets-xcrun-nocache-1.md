### Every program the server starts gets `xcrun_nocache=1` (board 434c0ddd, 2026-12-03)

`/usr/bin/python3` and `/usr/bin/git` are not the tools themselves but xcrun's shims.
A shim finds the real binary through a per-user lookup cache, a file under the user's
temp folder (`xcrun --verbose --find python3` prints it as `xcrun_db` and says `lookup
resolved in` it), and trusts the file as it stands. Anything running as this user can
write that file, an agent included, so a forged entry would choose which binary the shim
starts. With `xcrun_nocache=1` in its environment the shim ignores the cache and looks
the tool up afresh (checked on 2026-12-03: with the variable set, the `lookup resolved
in` line is gone). It still writes to the cache on every run (see "No xcrun shim"). The variable is inherited, so it also covers what a child starts
itself: the `git` that `claude` or git-read runs, the python3 behind a script's
`#!/usr/bin/python3` line.

Until 2026-12-03 only the timed Python programs had it (`programEnv` in
`lib/program-check.mjs`) and Restart Jarvis's script. The #pepper poster, the two `claude`
launches, `security`, `ps`, `launchctl`, `plutil`, `say` and `sips` ran without it. Now:

- **One way to start a program.** `server/lib/child-process.mjs` is the only file under
  `server/`, `bin/`, `mod/`, `deploy/` and `web/src/` that names `node:child_process`.
  Its `spawn` and `execFile` take node's own arguments and add the variable to the
  child's environment, whatever else that holds: an `env` the caller passes is kept and
  the variable set to `1` over any other value; with no `env`, the child gets this
  server's own plus the variable. An empty environment (`say`, `sips`) stays empty but
  for it. **To start a program from new code, import `spawn` or `execFile` from that
  file**, never from `node:child_process`.
- **Every program by its absolute path, `claude` alone excepted** (board 6deb4fa8,
  Ultron's M1, 2026-12-03). The service's `PATH` starts with folders this user can write
  (`~/.local/bin`, `/opt/homebrew/bin`), so a bare `security` would run whatever was
  planted there first, and a forged one could choose the ntfy topic. The wrapper refuses
  any other name before a child starts (`ERR_PROGRAM_NOT_ABSOLUTE`: thrown by `spawn`
  and the callback `execFile`, a rejection from the promisified one). `claude` is found
  through `PATH` on purpose: it lives where its own installer puts it. The same wrapper
  refuses node's call shapes it can't read as node does (a string where the argument
  list goes, options that are not a plain object, a callback that is not a function)
  with node's `ERR_INVALID_ARG_TYPE`, where before it read a string as options and ran
  the program with no arguments. **No shell** (board 01c73164, Ultron's low of
  2026-12-03): a `shell` option node would act on (any truthy value), own or inherited,
  is refused before a child starts (`ERR_SHELL_REFUSED`). With a shell, `/bin/sh` would read the joined command line and find
  names through `PATH`, so the absolute path would no longer say what runs.
- **The #pepper poster** (`runPoster` in `notify.mjs`) now gets the short environment
  the other Python programs get (`HOME`, `PATH`, `TMPDIR`, `USER`, `LOGNAME`, `LANG`,
  `LC_*` and the variable), no longer the whole of this service's: discord-post is a
  Python script (its first line names the Command Line Tools' python3 since 2026-12-13).
- **The one `claude` launch** (the `/usage` poll) keeps the
  server's environment, which `claude` needs, and says the variable itself
  (`noCacheEnv(claudeEnv(env))`; since board 792b32ca `claudeEnv` sets it too).
- **The launchd template** (`deploy/control-room.plist.example`) sets it for the server
  itself. That is a second layer, not what the rule rests on: a plist installed before
  2026-12-03 needs no change for the above to hold.

`server/test/child-process.test.mjs` holds all four: it scans the source for any other
file naming `node:child_process` (or `node:cluster`), reads the variable back from real
children started every way the two functions can be called, and checks the poster's and
`claude`'s environments and the template. Since board 6deb4fa8 it also holds the
absolute-path rule (the wrapper's refusal in every call shape, and a scan of every file
that starts programs for a quoted name, or a `const NAME = '...'` string, as a call's
first argument), reads `.mts` and `.cts` too, skips test and data folders only at their
known paths (`server/test`, `server/data`, `server/todos-history`, `mod/tests`), and
fails on `process.binding`, `process.execve`, `process.dlopen`, a `getBuiltinModule`
or `import()` given anything but one plain quoted name, and `createRequire` in any form
(the require it makes takes a name built at run time; board 01c73164). Not covered: a variable that moves the shim
set in the service's own environment (`DEVELOPER_DIR`, `SDKROOT`, `TOOLCHAINS`), which
only the plist could set; the short environment drops those for the Python programs.

