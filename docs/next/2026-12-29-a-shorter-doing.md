# A shorter Doing (single-pane build 100; built 2026-12-29, staged, not committed; needs a web build, no restart)

What it does: `docs/readme/a-shorter-doing.md`.

**Choices**

- **Two groups more than the plan's three,** each there only when it has a card: a P0 may not fold, and neither may a card he has open, edits or was sent to, so both need a place.
- **The groups go by the question itself, not by the answer desk.** One he put off or answered stays under "Asks you" until the item's question is gone. The desk is read after the board, so by its word a card would have to fold or come out a moment later.
- **An overdue date counts as near.**
- **A card keeps its group for the visit.** Otherwise a tap on Seen, on a priority or on a date would take the card from under his finger.
- **Settled by the same look as the line of what moved** (`base` from `useBoardMoved.js`), so the heading and the line do not speak of two different looks.
- **The cards do not say what changed on them.** Show them of the line above does, as before.

**Found on the way**

- A button with `usePlace` on itself that is held by `pointer-events: none` as well rests twice: when the hold ends, it counts as laid bare. So the line is left out of that hold and rests by itself. Where `usePlace` is on the row around the buttons, as for the line of what moved, a tap meanwhile hits the row, and nothing counts as covered.
- `keepPlace` would measure a card that went with the change as standing at the top of the screen, and scroll by that much. It takes the next one in sight now.

**The fold of the same day (`docs/next/2026-12-29-a-shorter-overview.md`):** its line and the ready list's buttons are dim now while they take no tap. The review of it had left that open.

**After the review (Ultron, 2026-12-29: one medium, three lows), closed in the same commit**

- The rest stood in a box of its own, so a card that changed sides was destroyed and drawn anew. Coming back with a card open in the rest, he lost his place, the caret and the notes he had unfolded. It is one flat list now: the card is moved, and `keepPlace` follows it. The line lost its `aria-controls` with the box.
- The day is today's and not the one on which the lane was settled, so a Board that stays up past midnight brings out what has a date near by then.
- What the lane does when he comes back and at a tap on the line are plain functions (`arrive`, `step`, `toggled`, `createAway`, `keptOf`), and a test draws the lane on the server's side of React. `ShortDoing.js` has no JSX for that: the landing's test run (`bin/test-tree.mjs`) installs no Vite, so nothing there could read it.

**After the second read (the same day: one medium, one low), in the same commit**

- The flat list kept a card alive that went across the line, so with the rest shown and no card open the page ran after it: down some 3,600 px from the top of Doing as he came back, or up with a card that asks by now. `keepPlace` takes the line's selector from `useShortDoing.js` now and holds the first card in sight that stayed on its side. The card he has open is held wherever it goes. If none is left, the page does not scroll. The other three that use `keepPlace` name no line, so nothing changes for them.
- The three lines that tie `useShortDoing.js` to the plain functions are pinned, and `marksIn` is no longer exported.
- Seventy-three broken versions of the code, those both reviews named among them, each fail a test.

**Checked:** the unit tests, and the real page on a scratch server with sixty invented cards in Doing, 320, 390, 820 and 1440 px, light and dark: the groups, the line and its tap, a double tap, a reload, the next day; a priority filter; eleven and twelve cards; what moved, and Seen; a card that asks while he is there, with a look 40 ms later at what takes a tap; a card by its address; Edit text and a typed answer in a card of the rest; an idea he starts; away for five minutes and for eleven; a card open far down in the rest, and he comes back five seconds after Seen or eleven minutes later, taps a filter, folds the rest; no card open, and the first in sight goes down or up across the line as he comes back; past midnight; no storage.

**Left**

- The dim of the fold's line and of the ready list's buttons is pinned by a test of the stylesheet, not seen in a page.
- An open card's buttons in this lane are dim for a moment each time its question comes up, since they take no tap then.
- Coming back to the Board after ten minutes, the first card in sight that stays on its side of the line keeps its place. What stands below a card that folds moves up.
- Not seen on a real iPhone or iPad.
