# A page build from a landed commit alone (built 2026-12-26; not yet used on the real checkout)

What is served should be what was reviewed, and the packages installed in a checkout are no part of any commit. `bin/build-page.mjs` takes nothing from the checkout but the commit. `npm run build` stays for worktrees and scratch clones, and its shortcut in `server/package.json` is gone. How it works, and which folder it builds in: [A page build](../readme/a-page-build.md).

**Choices**

- **The folder** is `~/.local/state/jarvis-os/page-builds/`. The agents' sandbox denies it by name.
- **A clone and not an export,** so that `build.json` can name the commit. It is made by a fetch: a local `git clone` would link the checkout's own object files, with whatever is in them.
- **Only `main`'s tip.** An older page comes back by a revert on `main`.

**Checked**

- 8 tests with a stand-in npm and vite, but real git and a real swap. They cover a forged object, a commit that is not `main`'s tip, `main` moving during the build, a failed step at each point, links, and folders others can read.
- Suites: server 5,075 tests, eight of them this program's, 4,991 pass, and 81 fail in the agents' sandbox, the same by name as before; web 1,874 of 1,874.
- 26 deliberate breakages: 23 caught. The three that got through are second guards behind another: who owns the build folder (a link is refused by its mode already), the look at what was fetched (the checkout by full id would fail), and git's check of an object's form (its content is checked against its name anyway).
- The real npm and vite on a scratch clone, twice over: 2 seconds each, 14 files, the right commit, nothing left behind.
- With a workspace file and a PostCSS config planted in a folder above the build, the real vite did not run that config. With the program's own marker file left out, it did.

**Not checked:** a run on the real checkout, in the real folder, and a page open on a phone while the folders trade places. Each open page reloads once, as after any build.

**Next:** the first real run. If it is good, whatever tells the lead how to build the page should name this program.
