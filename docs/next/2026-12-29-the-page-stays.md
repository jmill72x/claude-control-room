# The page stays as the Doing lane is settled (follow-up to `docs/next/2026-12-29-a-shorter-doing.md`; built 2026-12-29, staged, not committed; needs a web build, no restart)

What holds: `docs/readme/a-shorter-doing.md`, "What keeps its place on the screen".

**What was wrong** (Ultron's third read: one medium, one low)

- `keepPlace` let go only of a card that went across the fold line. One that went from "Moved since you last looked here" to P0 stayed above the line, so the page followed it past all of "Asks you", also with the rest folded.
- An open card was held only when its question, its lower part or its top was in sight and no other card stood above it on the screen.

**The rule now, in place of the line:** a card he has open is held wherever it goes. Any other mark is held only while it stays in its group: the heading above it, or none, for a card under the line, in a lane drawn whole, or in another lane.

| What happens to the card as the lane is settled | Held? |
| --- | --- |
| It stays in its group, and cards above it come or go | yes |
| It goes to another group above the line, down or up | no, the next one in sight |
| It goes across the line, down or up | no, the next one in sight |
| It is folded away, or gone from the lane | no, the next one in sight |
| Its heading comes or goes, and with it its group | no, the next one in sight |
| The lane becomes whole (no line, no heading), or short again | yes when it was or will be under the line, no when it was or will be under a heading |
| It is in Ideas or Done, whatever Doing does | yes |
| It is open, and any part of it is in sight | yes, wherever it goes, before any other |
| Two are open, one of them in the box above the lanes | the one that fills more of the screen |
| It is open but out of sight | no, the first in sight by the rules above |
| It is open, and all that is left of it is behind the pinned tabs | no, nor its buttons there: the first in sight by the rules above |
| Every card in sight goes elsewhere | no scroll |

- **One thing differs from what the review proposed:** it would have held any card when the line comes or goes. By this rule the one that leaves its group is let go then too, so there is no case of its own. From the top of a lane that has just gone under twelve cards, the page would have run some 1,200 px after the first card.
- `keepPlace` takes a function now that gives a mark's group (`groupAt` in `useShortDoing.js`), where it took the line's selector. The other three callers give none, and nothing changes for them.

**Checked:** the unit tests, with a row for each line of the table; 85 broken versions of the code, each caught; the real page on a scratch server with invented cards, each case failing on the page before and passing on this one, with the browser's own scroll anchoring off, since Safari's differs from Chromium's; and all the earlier cases of the lane and of what moved.

**Left**

- As he comes back, the lane is settled by the Board the page already has, a moment before the fresh one is read. So what changed while he was away can only come out then, and is sorted into its group the next time.
- A first card that stays in its group keeps its place when others come in above it, so new cards under "Moved since you last looked here" can stand above the screen. The line of what moved, at the top, says so.
- Found with the browser's anchoring off, not changed here: when the masthead's figures have gone old, the row with their age wraps to a second line on a phone, and all below it goes down by about 23 px. `keepPlace` has no part in that.
- Not seen on a real iPhone or iPad.
