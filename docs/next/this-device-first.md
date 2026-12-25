## 168. This device first; a failed message's buttons in sight; a half-written chat line takes nothing with it (boards a97c82ef, "single pane" build 16, and 0c5390ba, and L3 of Ultron's 2026-12-22 lows on §167; built 2026-12-22 on `pepper/this-device-1222`, base a75cf26, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "Needs you by place" (This device first), "The store" and the Chat tab's ticks and Retry.

**Choices**

- **The start is the place filter that was there, picked by the page.** So what is urgent elsewhere, the approval card, the one-at-a-time run and
  the chips work as they did for a tap.
- **Cut at the first 9, unlike a place he picks.** With dozens to answer here, the whole of them would push the rest of the Overview far down the phone.
- **The phone's line names every place that has something,** a website and "no place set" too, not only the mini and the Pi: the start takes those away as well.
- **An empty start ends for good.** Otherwise an ask that comes in later would swap the list under his finger. It never changes under an open run.
- **An answer that did not go is among the urgent ones** above the start (not above a place he picked, as before).
- **"Show all 27" shows all 27,** not the first 9 with a second Show all under them. A tap on the lit place gives the usual first 9.
- **The chat follows its end until he scrolls up himself.** Asking "is he near the end?" when the buttons come up goes wrong while the page still
  glides down to a long message, and after the buttons have already moved the end away.
- **A failed chat write is cut back, and only when what stands there is the start of that very write.** A line break before the next message alone would
  save that one, but a whole line whose sync failed would come back after a restart beside its second send, with the same number.
- **Half a line found at start stays in the file.** It is the only trace of what was being written.

**Left**

- L1, L2 and L4 of Ultron's lows on §167.
- `server/history.mjs` adds its lines the old way; there a torn line costs two usage readings, no message.

**To take it out:** revert the commit, build the page and restart. Nothing stored changes shape; a file with half a line in it reads the same in the older server.

**Checked.** Web 869/869 (9 new). Server 3,537 tests (5 new), 81 failing in the sandbox, the same names as at a75cf26 there. The changed test files also in `TZ=Asia/Tokyo`.
44 deliberate breakages, all caught, and the five new server tests fail on a75cf26. Headless Chrome with invented data (`check-this-device.mjs`, new, 179 checks): an iPhone at 390 px, an iPad that says it is a
Mac at 820, a Mac at 1440, light and dark, that the whole list never shows for a moment first, a place that empties or fills while he looks and under
a run, an approval card and a P0 above the start; for the chat also 390 by 430 px, short and long messages, a fast and a slow failure, with and without
motion, and scrolled up. On a75cf26 the buttons were 87 px under the message box at 390 px, and 37 at 820 and 1440. Of the older checks, places, stale and unsent pass; run, word and place-run fail or stop at the same steps as on a75cf26.
**Checked on a real iPhone** (live on 9bf9100): in airplane mode with the keyboard up, Retry and Discard are both in sight above the message box.
**Not checked:** a real iPad; a disk that is really full (the failed write is simulated); the live board.

