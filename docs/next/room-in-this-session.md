## 170. Room in this session: where the session window is heading, under Up next; and five lows of §169 ("single pane" build 17, and Ultron's 2026-12-22 reviews of §169 and of this; built 2026-12-22 on `pepper/session-room-1222`, base f802500, merged as main 1ff3060; server and page, so a restart and a web build, in either order)

How it works: README, "Where the session is heading, from its last hour", and "Since you were last here".

**Choices**

- **A figure only when the hour ran evenly.** The spread between the hour's thirds decides between a figure, a range and nothing. The replay
  showed the plain projection far off at the start of a window and close only later, and that spread told the two apart.
- **Nothing in a window's first hour,** though the plan said its first tenth (half an hour): "the last hour's pace" is not true there, and the replay was at its worst.
- **Beside `pace`, not in it.** The `projection` alert reads the session's `pace.projectedPct`; an hour's pace would set it off and take it back.
- **"It may end lower" with no build running.** With builds running and a slow last hour it says nothing of the sort: a new build's pace isn't known.
- **The words are the page's, the numbers the server's.** An older server sends none, and there is no line.

**The lows**

- L1: a message sent again more than five minutes later no longer leaves two lines after a restart (`meta.composedAt` doesn't count).
- L2: a rollback is said as one, and an update that was taken back is not counted. A commit of notes alone still counts: only its hash is kept.
- L3: a question that went keeps its time for a day. The same question put back within the day is then not new; other words on the item are, unless
  the server restarted in between (the words are never written to the file).
- L4: a credits panel that can't be read makes the alerts "at least" or "couldn't check"; a restart makes them "at least".
- L5: a service already down before a restart is not new. The time first told was not enough alone: the notifier forgot it in the five minutes
  a fresh server needs to call a service down, and told the outage again. It no longer does, but for the lead's own session, which is told
  again on purpose, and so counts as new.
- Both new stores sweep their temp files at start.

**From the review of this build** (a medium and three lows)

- M1: L5's fix kept every told service for ten minutes after a start, so the next outage of a service was never told when it came within them, or
  when the service had been up only over restarts less than ten minutes apart. In those minutes a service read as up is now forgotten at once
  (`servicesUp` in `lib/push-alerts.mjs`); down, unknown and no longer listed are kept. The events' ledger is cleared by the same set, so it had the same hole and has the same fix.
- L1: "just before it ends" is said only when the earlier of the two times is there too; else it is from when to when.
- L2: an acknowledged outage is told again after a restart, and counts as new. **Left, and said in the README.** The ack holds the time the service
  was first seen down, which a restart starts anew. Keeping that time in a file would do it, but a service that came up and went down while this server was off
  would then be the old outage still, and its ack would silence a new one. One alert too many is the better mistake.
- L3: "it would be full", not "it is full".

**Left**

- The line knows nothing of what is planned: a build about to start or end moves it. It is a pace, and says so.
- A day of finished sessions with the line on would tell whether 10 and 40 points are the right cuts.

**To take it out:** revert the commit, build the page and restart. `asks-seen.json` gets a `gone` part, which the code before it ignores and drops.

**Checked.** Web 894/894 (7 new). Server 3,592 tests (19 new), 81 failing in the sandbox, the same names as at f802500 there. The changed test files, and the whole web suite,
also in `TZ=Asia/Tokyo` and `America/New_York`. Deliberate breakages, 77 and then 19 of the review's fixes: seven of the first got through at first, closed by stronger tests or by taking the needless line out; all caught now. The heading was
replayed over the finished sessions of the usage history, read only. The real `server.mjs` started four times on a scratch home, port and board: an update, a restart, a rollback, a board that
lost its questions, two leftover temp files. Headless Chrome with invented readings at 390, 820 and 1440 px, light and dark (`check-up-next.mjs`, seven new cases, 870 checks; `check-since.mjs`, 164); after the review the seven cases again (259) and the four starts.
**Not checked:** a real iPhone, iPad or Safari; the line on the live server's own next readings; a service really down over a restart (the notifier's passes were run by hand).

