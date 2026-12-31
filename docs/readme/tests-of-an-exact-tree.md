### Tests of an exact tree (built 2026-12-26; a program to run, nothing runs it by itself)

```sh
node bin/test-tree.mjs <the tree, all 40 digits>
```

It runs the server's suite and then the web's on a fresh copy of exactly that tree, and is run from the main checkout before a landing. The tree may be staged and not committed: `git write-tree` in the build's worktree names it, and a review names the same one. What is tested is then what was reviewed, whatever has happened to the worktree's files since.

| Step | What holds |
|---|---|
| 1. The tree | All 40 digits, and a tree, not a commit (`git rev-parse '<commit>^{tree}'` gives a commit's) |
| 2. A folder of its own | New each time, in `~/.local/state/jarvis-os/test-runs/` (0700), made as [a page build](a-page-build.md)'s is and for the same reasons. The two share `bin/closed-folder.mjs` |
| 3. A fresh repository | The tree's objects are packed out of the checkout's store, which its worktrees share, and read into a new repository, which names each by its content again. With one forged or missing the tree is refused, and no test runs. No file of a worktree is read, and nothing is written in the checkout |
| 4. One commit | Made there of that tree, and checked out, since some tests ask git about the checkout they stand in |
| 5. `npm ci` in `web/` | A few web tests load React. It is installed as for the page: what the tree's lock file names, checked against its hash there, with no install scripts and no settings file. What only a build needs is left out. The server's suite needs no package |
| 6. The suites | One after the other, because some tests measure time. Each runs as its own `package.json` says (`node --test <files>`); a tree that says something else is refused, not guessed at |

It prints each suite's totals, the name, file and first line of whatever did not pass, and last the tree with "passed" or "did NOT pass". The totals come from the test runner's own events, so nothing a test prints can change them. The exit code is 0 only when every test
of both suites passed; a skipped one did not. It is 1 for anything else and 2 for a wrong call. The folder goes either way, and one that a killed run left goes a day later. It needs `registry.npmjs.org`.

**What the tests get from outside.** Nothing of the caller's environment, but the account's own home and temp folder: some tests compare a copy in this repo with the file it was made from there, and the paths of their sockets have to stay short.

**What it does not do.** The tests are code, and they run with the rights of whoever runs the program: it makes sure which tests run, not what they may do. That is for the review of the tree. It is no test of the page in a browser, and it builds nothing.

#### In an agent's sandbox

`cd server && npm test` there ends with **1 failed and 3 skipped**, and nothing has to be compared with an untouched base. The one that fails is "the real say, where there is one: a short reply becomes an MPEG-4 audio file" (`chat-speech.test.mjs`): `say` finds no AAC encoder there. Any other failure is the build's own.

- **A skip** is given by `server/test/helpers/sandbox.mjs`, and its reason begins with `sandbox:` and names what was refused. The helper tries the very thing the test needs, and skips only when that is refused with EPERM or EACCES: never on an environment variable, a guess, or because a test failed. The three need `/bin/ps` once and `sips` twice.
- **Outside a sandbox** nothing is refused, so nothing is skipped. If something were, `bin/test-tree.mjs` passes no tree with a skipped test in it, and names it.
- **A test's folder** comes from `os.tmpdir()`, never from `/tmp` written out. `helpers/temp.mjs` has `shortTmp()` for a socket, whose path must fit in 104 bytes, and `closedTmp()` for a folder the server must accept as closed to others.

Code: `bin/test-tree.mjs`, `bin/closed-folder.mjs`. Tests: `server/test/test-tree.test.mjs`, on small checkouts of their own. Notes: [the build's](../next/2026-12-26-tests-of-an-exact-tree.md).
