## 165. Up next: the builds running, why no other starts, and what comes next (board 93133dbf, "single pane" build 13; built 2026-12-22 on `pepper/up-next-1222`, base 1e7ee9a, not committed; server and page, so a restart and a web build)

How it works: README, "Up next: the builds running, and what comes after them". §164 is another build of the same day; it
brings the server's checks for `next` and the ask kind `word`.

**Choices**

- **Never "room for 1 more".** The only number the server has is the 2 below which the idle wake-up asks. There is no
  upper limit anywhere, so with 2 running "room for 0 more" would be false, and "room for 1 more" a guess. It says what is true: "Below
  2, JarvisOS asks Jarvis to start another", and with 2 or more "Jarvis keeps at least 2 going while usage allows, and may start more".
- **At a limit it says "JarvisOS asks Jarvis for no new build", not "no build starts".** The lead does start one over the line at times:
  when the owner said to use it all, or with the reset close.
- **A subagent's card is no reason.** It stops that run ("1 of them waiting on your OK"), not another build. The lead's own does.
- **The lead's card is dropped as soon as the dashboard's newer read has no such card,** so nothing says it waits after Allow (§162).
- **Two items with one number are both left out.** Showing the first would be a guess.
- **The titles come from the board the page has,** so a paired device isn't needed for them, and the server sends none.
- **The order's time is a look every 5 minutes, not a hook on the board's writes:** that would have touched `todos.mjs`, which §164 changes.
- **`proactive.mjs` is not changed.** `server.mjs` puts `builds` beside the check's view.

**Left**

- An item marked next that is already being built still shows as next: no run names its board item. The lead clears the mark when he starts it.
- The channel gone while the session is up is not told apart: "offline" is the health panel's word on the session.
- A "This one first" button is left out until the list has been used (the planner's word).

**Checked.** Web 807/807 (20 new). Server 3,486 tests (13 new), 81 failing in the sandbox, the same names as at 1e7ee9a there. The new tests
also in `TZ=Asia/Tokyo`. 47 deliberate breakages, all caught, one of them after a test was added. The real `server.mjs` from a
scratch copy, on its own port, board and home: the part is in the paired device's answer, 401 without a device, 403 without the login, and
nothing of it in the dashboard. Headless Chrome over the real stores and routes with an invented board, 16 cases at 390, 820 and 1440 px, light and
dark (`check-up-next.mjs`, new, 611 checks): three marked, none, two with one number, all wrong, a finished one, each reason, unknown
kinds, limits not read, an old order, a server from before this, a device that isn't paired; the tap opens the item and sends no write.
**Not checked:** a real iPhone, iPad or Safari; the live board and its limits; the merge with §164 (its `headsup.js` change is another line).

