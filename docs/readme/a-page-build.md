### A page build from a landed commit alone (built 2026-12-26; a program to run, nothing runs it by itself)

```sh
node bin/build-page.mjs <the commit main is at, all 40 digits>
```

It builds the page the server serves (`web/dist`) and takes nothing from the checkout but that commit. What is served should be what was reviewed, and
the packages installed in a checkout are no part of any commit. `npm run build` in `web/` uses those and writes to the `web/dist` beside it, so it is only for a worktree or a scratch clone, never for the checkout that is served.

| Step | What holds |
|---|---|
| 1. The commit | All 40 digits, and `main`'s tip, asked again right before the swap. Something older or on a branch is not built: to go back, revert on `main` and build that |
| 2. A folder of its own | New each time, in `~/.local/state/jarvis-os/page-builds/` (0700). It is refused if anyone else can read it, or if it is a link |
| 3. A fresh clone | That one commit is fetched into a new repository, which names every object by its content again. One that was forged in the checkout's store makes the fetch fail |
| 4. `npm ci` | The packages `web/package-lock.json` names, each checked against its hash there. No install scripts, no settings file, no cache but its own, and nothing of the caller's environment |
| 5. The build | `build.json` must name the commit and say that nothing was changed, the page must name a script, and every file it names must be there |
| 6. The swap | The new folder and `web/dist` trade places in one step (macOS `renamex_np` with `RENAME_SWAP`). The server reads files from there at each request, so it serves the old page or the new one, never a half |

A step that fails ends it before the swap: the old page stays, the last line says so, and the exit code is 1 (2 for a wrong call). The build's folder goes either way; one that a killed build left goes a day later. It needs `registry.npmjs.org`, and it restarts nothing.

**Why that folder.** It is the state folder that holds the server's sockets and the owner's switches. The agents' sandbox denies them every write under it, by name, as it does for `web/dist` and `bin/`, so neither the build, nor the page, nor this program can be changed from an agent's shell. It is
on the same disk as the checkout, which the swap needs. A machine with no such sandbox gains steps 1 and 3 to 6 alone.

What stands in the folders above a build matters as well: vite climbs from `web/` to the first folder that says it is a workspace (`pnpm-workspace.yaml`, `lerna.json`, a `package.json` with `workspaces`), and runs a PostCSS config it finds
on the way. The build's own folder says that it is one, so the climb ends there whatever stands above. npm climbs as well, and `--prefix` ends that.

**What it does not do.** The packages themselves are trusted as the lock file names them, and the build runs with the caller's rights, as before: a bad version that somebody lands in the lock file is built. That is for the review of a commit.

Code: `bin/build-page.mjs`, and `bin/closed-folder.mjs`, which it shares with [the tests of an exact tree](tests-of-an-exact-tree.md). Tests: `server/test/build-page.test.mjs`, on small checkouts of their own. Notes: [the build's](../next/2026-12-26-a-page-build.md).
