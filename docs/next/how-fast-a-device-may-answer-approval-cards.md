## 209. How fast a device may answer approval cards: 20 a minute, and a tap that is only too fast is no wrong try (the owner, 2026-12-24; built 12-24 over main `6f56f0f`, staged, not committed; server and page, so a restart and a web build, in either order)

README "How fast a device may answer" has the rule and the words. What to say to Jeff: answer cards as quickly as you like, up to 20 a minute. One tap past that says when to try again, the card stays, and it never locks the device out. Real wrong tries still do.

- **Changed:** the minute's limit (6 to 20), and what a tap past a limit counts toward (nothing, from a device that may approve). The hour's 30, the ten refusals and the ten minutes of a lockout are as they were, and so are the refusals with no device behind them, who may approve, Face ID, the hash, the hold and exact mode.
- **The pace is looked at first and said last.** A tap past it goes through every check (`judge` in `answerPermission`, `server/lib/chat-store.mjs`, stops just before the answer is written), so whatever else is wrong with it is what it is refused for, and is counted. A new check on a verdict belongs before that point.
- **The lockout is looked at again once the body is in.**
- **On the page:** `tapWait` and `waitLine` in `web/src/lib/orbit/chat.js`. The line changes once, when the time is up, and does not count down, because a screen reader says it at each change. Nothing on the page holds the buttons for the pace.
- **Between the two steps** an older page shows the server's own sentence, which says the same; a newer page on the older server reads as before. Nothing breaks.

**Checked.** Server 4,416 tests, the 81 known sandbox failures and no other in Tokyo's time zone; in local time, before the last three tests were added, the same and one more (`updates-yes.test.mjs`, "an end that cannot be written"), which this change does not touch, and which then passed in every one of 3 more runs of its share and 240 by itself. Web 1,435 of 1,435. New tests: 16 on the server (`tap-limit.test.mjs`), 6 on the page (`orbit-tap-limit.test.js`). Deliberate breakages, 56 of 56 caught: the server 37 (five only after a check was added), the page 19. Headless at 390 px, light and dark, on the Chat tab and the Overview: past the minute, its end, the tap after it, past the hour, locked out; contrast 4.5 and nothing over the side. The real `server.mjs` on a scratch port, home, sockets and store: 20 taken, 41 more told to wait, taken at the time it named, the hour, ten wrong ones past it lock, a restart.
**Not checked:** Safari, a real iPhone or iPad, a real push of the lockout's alert.

**To take out:** revert the commit, build the page, restart. Nothing is written to disk.

