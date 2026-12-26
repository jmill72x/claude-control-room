# Tests of an exact tree (built 2026-12-26; a program to run, no restart and no web build)

What is tested before a landing should be what was reviewed, and a worktree's files can have changed since. `bin/test-tree.mjs` takes a tree id, staged or committed, and runs both suites on a fresh copy made of that tree's objects alone. How it works and what it does not do: [Tests of an exact tree](../readme/tests-of-an-exact-tree.md).

**Choices**

- **The objects come over as a pack** (`git pack-objects`, then `git index-pack --strict` in a new repository) and not by a fetch as for the page: a staged tree has no commit, and git serves no fetch of a bare tree unless the store it comes from is set up for that. The check is the same one, each object named by its content again.
- **React is installed, as for the page.** Five web tests load it, through the message box's store. The README said that the web suite has nothing to install, which was no longer so: it passed where a checkout's `web/node_modules` stood beside it. The server's suite needs none.
- **A skipped test is no pass.** None is skipped today in a copy that is a git repository; three were in an export without one.
- **The account's own home and temp folder** stay, since tests compare with files there and socket paths have to stay short.
- **`bin/build-page.mjs` changed too:** its folder, its git, its steps and its `npm ci` moved to `bin/closed-folder.mjs`, which both use. Each does what it did, with three small differences: git's output may be larger, its input is closed at once, and an error whose output is empty falls back on the error's own words.

**Checked**

- 7 tests, on small checkouts of their own with real git and the real runner. They cover a staged tree beside changed files, a forged object, a replaced one, a skipped test, one still to do, a file that breaks, a test that prints totals of its own, the order of the suites, a worktree as the place to run from, and a folder others can read.
- This repo's own tree, staged, in a scratch folder with the real npm: server 5,083 tests, seven of them this program's and one a push's, 5,002 pass, and 81 fail in the agents' sandbox, the same by name as in the worktree; web 1,874 of 1,874; none skipped. About a minute.
- The page build after the change: its 8 tests, and the real npm and vite on a scratch clone, twice.
- 31 deliberate breakages: 25 caught, three of them only after a test was made stricter. Of the six that got through, one led to simpler code, and five are second guards: git's switch against replaced objects (the pack is read without them), the totals of one file taken for all (the last ones count), and the runner's exit code, its own word for success and a run with no totals (each also shows in the counts, or ends the step).

**Not checked:** a run outside the agents' sandbox and in the real folder. That is the first real run, and there the server's suite should show no failure at all.
