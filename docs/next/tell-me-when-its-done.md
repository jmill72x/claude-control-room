## 199. Tell me when it's done: a bell on a run, a board item and the update ("single pane" build 39; built 2026-12-24, on main as `c556961`; server and page, so a restart and a web build; the page shows no bell until the server has it; second round after Ultron's read on main as `6a6946d`: server only, so a restart; its 2 lows are on board 303b0654)

One tap on a running agent's row, an open board item's card or the update card, and one notification when that thing ends. README "Tell me when it's done" has the rules.

**Second round (12-24), Ultron's 1M/3L.**

- **M1** "Went quiet" now also waits while the command allowed on a card still runs (`cardHolds` reads both lists, as the restart sheet does). Before, a card answered after 13 minutes could end the bell two minutes later.
- **L2** The last bell told with its file not writable: the file is written at the next look, so a restart does not tell it again.
- **L1** A run whose handback was refused keeps its background commands (`behind` in the parser), and words that come in after its end, a command's notice or new orders, count as a wake-up at once (`woken`). Only `runState` reads these two; the live list, the finished counts and Restart Jarvis's warning are as before. Replayed over 798 agent runs of 21 days: 11 pauses were called an end before, 5 now, and in those 5 the run had ended for good and a leftover command's notice woke it. In return a run stopped right after such words is told after 15 minutes instead of one (2 of the 798).
- **L3** is a sentence in the README: a usage limit's stop uses up the bell.
- Checked: server 4,213 tests with the 81 known sandbox failures and no other, web 1,353 of 1,353. Not checked: M1 on a running server.

**Where it differs from the plan, and why**

- **A run's end is read from its transcript,** not from its row leaving the live list: the list drops a run after 15 silent minutes, and one that waits on an approval card is silent too. So a run that stops without a last word is told as "went quiet after 42 min, with no final answer", and never while an approval card may be what it waits on.
- **No "Done:" before the words:** a stopped run isn't done. "Ended with trouble" needs a failed API call as the last thing in the transcript (one run in 569 of two weeks).
- **To every device.** "The device in your hand first" (§193) is for approval cards and their reminders only.
- **A restart by hand that brings a new commit live ends the update's bell too.**
- **No row in Try it once:** the list is at its eight, all a day old, and "an old one goes first" would have thrown away a question he has not answered.

**Choices**

- Only roster agents' runs, never the lead's or a helper's. A stopped run says "ended": the server knows no more, and he stopped it himself.
- An item that is gone from the board keeps its bell, unseen and out of the 20, until the 7 days are over, so a board put back from a copy loses none.
- An update that ends with trouble gives its usual alert and this line: two notifications.
- The update's bell must be set before the tap on Restart it: once the restart goes, the card offers nothing to wait for.
- Told means one device took it. A device that missed it is tried alone for some hours; a restart ends that.
- No kill file: Undo, the 7 days and the cap are the limits. With no push set up, a tap is refused with the reason.

**Checked.** Server 4,209 tests, 81 failing in the sandbox, the known names and no other, also with the rehearsal running beside it; web 1,353 of 1,353. Deliberate breakages: 43 of 44, the last changes nothing that can be seen. Headless at 390, 820 and 1440 px, light and dark, 84 checks: 44 px, contrast 4.5, a double tap that undoes nothing, the row as high before the server's answer as after a tap. The real `server.mjs` on a scratch port and home, with invented runs and a push service that is a file, 36 checks: a run that ends, one that is stopped, one that outlives a restart, one that ends while the server is down; an item done, opened again, deleted, undone; the 21st; the night with a restart in it; an update tapped, and one restarted by hand; refusals. A run's end was told up to two minutes after its last word.
**Not checked:** Safari, a real iPhone or iPad, a real push, a real agent's run, an update let in by the night's yes with a bell on it (the same end as the tapped one, in the loop's own record).

**To take out:** revert the commit, build the page, restart. `server/data/tell-when.json` can then go.

