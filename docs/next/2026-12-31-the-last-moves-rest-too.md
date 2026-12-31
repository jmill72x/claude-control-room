# The last moves on the Overview rest too (built 2026-12-31, staged, not committed; needs a web build, no restart)

The second part of [a tap in Needs you lands where he aimed](2026-12-30-a-tap-lands-where-he-aimed.md). How it works now: [Needs you opens on three](../readme/needs-you-opens-on-three.md).

1. **Buttons over the panel** (Stepping out, Before bed, the lines about updates) moved with the scroll that keeps the list in its place, and took a tap at once. Now they rest 0.7 s with what stands over the list.
2. **A second change ended the rest over the list early.** The two rests are counted apart now, each for 0.7 s after its own last move.
3. **The last card of the place he started on goes, and the page changes to the whole list.** That rests now, the list and what is over it, on a Mac as well.
4. **Show it, in Answer one at a time and the picks,** waited only when the page had read the card itself. Now the button waits a second from the first draw of its line, by itself (`ShowIt.js`).
5. **The first line of the panel** grew by 5 px on an iPhone when it began to count an approval. Both looks of it have the same height now, on one line and on more.

**Choices**

- **An approval card's Allow and Deny are in none of these rests.** An approval's card in the list (no Allow, only the way to Chat) rests with the list when the page goes to the whole one, as it did at the list's other moves.
- **What did not move is held too when the page goes to the whole list** (the tiles, say): the page gets longer or shorter then, and the browser may move all of it.
- **The older rule for Show it** (`data-still` in `orbit.css`) stayed at first and made it wait a second time when the page read the card later than the line came. It went with [the next build](2026-12-31-what-the-reviews-left.md).

**Not done: the first eight rows of Try it once.** They were to go because they are a month old, but both lists say they were added 2026-12-23, so they are eight days old, are still shown, and stop by themselves on 2027-01-23. To take them out then: `TRY_ROWS` in `web/src/lib/orbit/try-once.js` and in `server/lib/tried-text.mjs` together (a test holds the two equal), their ids in `server/lib/proven.mjs`, and the tests that name them. The server's half needs a restart.

**Left:** a list drawn whole has no rest for a card that comes in first; "Show it" on a desk and in a name's or a file's sheet is not held by itself; words in the first line that take one more line than before still move what is under it.

**Checked:** the whole web suite; 18 broken versions of the code each fail a test; the real page on a scratch server with invented asks, as an iPhone and as an iPad, every frame: Stepping out while a scroll moves it with a second change on its heels, the last card of a place going, Show it in both dialogs with a card the page had not read, and the first line's height (66 and 66 px at 390 px wide, 48 and 48 on an iPad). On a phone 390 x 844 the first case can't be set up, because the list and Stepping out are never on one screen; it was run at 430 x 932.

**Not checked:** a real iPhone or iPad, Safari, the page from before this under the same check, the server's suites (nothing under `server/` changed).
