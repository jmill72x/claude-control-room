# Needs you: the cards stay put (built 2026-12-30, staged, not committed; needs a web build, no restart)

Three rare moves that the re-read of "Needs you opens on three" found. How it works now: `docs/readme/needs-you-opens-on-three.md`.

1. **The last folded card goes while he is there.** The start as it was came back at once, by priority and with its line on top. Now the cards keep their order until he comes again.
2. **The page scrolled to hold a card of the list, and a card under "Urgent elsewhere" moved with it.** Now the card over the list is the one that stays. If something over the list moves all the same, it takes no tap for 0.7 s.
3. **An approval came in first and pushed the cards down.** Now it has a row of its own and the page scrolls by its height. `keepPlace` can't do this: it needs a card whose top is in sight, and it can't undo a card's way into the next column on an iPad. `hold` measures the list itself.

**Left as it is, because the approval would not be seen, or other buttons would move:** the four cases in the readme in which the cards still move down by one. They take no tap for 0.7 s then.

**Still open, older than this and outside the three (found by reading, but for the last):**

- An approval, an alert or a P0 that comes in under "Urgent elsewhere" pushes the list down at once, with no hold. (It rests now: [a tap in Needs you lands where he aimed](2026-12-30-a-tap-lands-where-he-aimed.md).) The same goes, with no rest either, for one that comes in first in a list drawn whole (after Show more, or with nothing to fold). These cards are drawn in the same step as the page's new data, so the place before it would have to be measured earlier.
- A card that goes lets those under it move up.
- When the last card to answer here goes while urgent ones of other places stand there, the panel changes to the whole list with no rest.
- The first line of the panel grows by 5 px on an iPhone when it begins to count an approval, and all under it moves by as much.

**Checked:** the whole web suite; the real page on a scratch server with invented asks, 390 and 820 px, every frame measured, and the same run on the commit this stands on; 35 broken versions of the code each fail a test.

**Not checked:** a real iPhone or iPad, Safari, the real `server.mjs` running. Of the server's suite only the 41 files that name the page's: the same four tests fail as on the commit this stands on (nothing under `server/` changed). The second move did not come up by itself in the browser on the old page; its test and the broken versions show it.
