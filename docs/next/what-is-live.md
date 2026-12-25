## 167. What is live: the model, the server and the page in one line under the Now chip; a held message keeps its photo (board c151649b, "single pane" build 15, and L1 of Ultron's 2026-12-22 lows on §166; built 2026-12-22 on `pepper/whats-live-1222`, base 0e2b8e8, not committed; server and page, so a restart and a web build, in either order)

Jeff, 12-22: "how do you know which version of opus you're running? You could be on 5 for all I know." How it works: README, "What is live".

**Choices**

- **The line says "Server", not "Control Room"** as the brief had it: since the rename (§80) no shown words say Control Room, and a test holds that.
- **The build names its commit.** The brief said merges since the build was made. By time that goes wrong: a commit made before a build can land after
  it, and would read "up to date". So `vite build` writes the commit into `build.json`, and the page part starts with the first build after this lands.
- **Against the branch `main`, not HEAD.** The restart card compares with HEAD and waits while the checkout is on another branch; this line needn't.
  So for a moment the two can differ, and the line says "its card is in Needs you" only when the card is there.
- **A failed look takes the last answer away** instead of keeping it with an old time.
- **The chip has the whole name too,** "Opus 5.6" in place of "Opus", and none before the session's first answer.
- **L1:** a message's uploads leave the waiting list just before the save and come back if it fails, unless a message already has them. With two sends of
  one file at once, the last to end decides. The sweep also looks again at each file just before it takes it. While the save runs, its sender still sees the photo.

**Left**

- L2 to L4 of Ultron's lows on §166.
- A hand edit to a server file with no commit isn't seen, and neither is a merge not yet in the checkout's `main` (README).

**To take it out:** revert the commit, build the page and restart. Nothing stored changes shape. A `build.json` with a commit in it does the old page no harm: it reads the id alone.

**Checked.** Web 860/860 (8 new). Server 3,532 tests (20 new), 81 failing in the sandbox, the same names as at 0e2b8e8 there. The changed test files also pass in
`TZ=Asia/Tokyo`. 65 deliberate breakages, all caught. Scratch git repos: a land that touches only `web/` and the build that clears it, a checkout on another branch, notes and
tests only, a change taken back, a build from changed files, reads that fail, hang or go old. Headless Chrome with invented data at 390, 820 and 1440 px, light and
dark (`check-whats-live.mjs`, new, 8 cases, 312 checks); `check-up-next` and `check-everyday` pass on this build. The real `server.mjs` on a scratch repo,
home and port, with a stand-in for `git-read`: two lands and a build seen through `/api/dashboard`. The real `git-read` on the real checkout, read only: a look takes about 75 ms, half a second when
something moved; the lead's real transcript reads "Opus 5.6" and 2.1.354.
**Not checked:** a real iPhone or iPad, and Safari; the live server and page; a real model switch.

