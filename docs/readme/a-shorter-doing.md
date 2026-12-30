### A shorter Doing (single-pane build 100; built 2026-12-29)

The Board's Doing lane opens on what is the owner's, and the rest stands folded under one line:

> **Moved since you last looked here** · **Asks you** · **Due within two weeks** · then: 44 more in Doing. Show them.

One tap shows the rest under the line ("Below: the other 44 in Doing. Fold them."), on that device and until the end of the day, or until he taps the line again. The number at the top of the lane is still all of Doing.

**The groups,** in this order. A card stands in the first that it fits, in the order the Sort has it, and a group with no card has no heading:

| Heading | Which cards |
| --- | --- |
| Moved since you last looked here | what [What moved on the Board](what-moved-on-the-board.md) counts on this device: new, moved here, new notes, reworded, another priority, a new question. After **Seen** it reads "Had moved" and the cards stay until he comes again |
| Asks you | an open question (`ask`), also one he has answered or put off, for as long as it is on the item |
| Due within two weeks | a date up to fourteen days from today, or one that is past |
| P0 | a P0 that is in none of the others |
| Opened here | a card he has open, edits, or has typed an answer in, and one that a link, a notification, Find or Calendar opened |

- **So what asks him, a P0, and a card he is at work in never fold.** A card opened by its address also stands in the box above the lanes, as before.
- **When the lane is whole, as it was:** with an owner or a priority filter on, under **Show them** of what moved, and with fewer than twelve cards in Doing (`SHORT_FROM`). Also when nothing would fold.
- **What folds is settled as he comes to the Board:** when the tab opens, or when he comes back to a page that was away for ten minutes or for which a new look began. After that a card only comes out: one that asks him by now, say. None folds or changes its group while he is there, whatever he or another does to it, and neither does the whole lane at the twelfth card.
- **While the rest is shown,** nothing moves up out of it during that visit. What he has open there comes out when he folds it, or when the lane is settled anew as he comes back. Then the open card stays where it is on his screen, with the caret, the notes he unfolded and what he typed: all of the lane is one flat list, so a card is moved in it and not drawn anew.
- **A Board that stays on the screen** past midnight brings out a card whose date is near by then. The rest stays shown, and the cards under "Moved since you last looked here" stay, until he opens the Board again or comes back to the page.
- **A device with no mark yet** (its first look) has the groups by question, date and priority.
- **What keeps its place on the screen as the lane changes** (`keepPlace`): the card he has open, wherever it goes, when any part of it is in sight below the pinned tabs. With none open there, the first card in sight that stays in its group, under the line, or in another lane. A card that is not open and goes to another group, or across the line, goes without the page. When every card in sight does, the page does not scroll. In a lane drawn whole every card counts as one under the line. What stands wholly behind the pinned tabs is not in sight.
- **While cards come out or change places,** for 0.7 s the Board takes no tap, as when the line of what moved changes, and in this lane the buttons are dim meanwhile. The line rests just as long after a tap and after it was moved, so a double tap shows the rest and does not fold it again.
- Kept in the browser: the day on which the rest was last shown (`ccr.orbit.doing-shown`). Nothing goes to the server, and the count of [what gets opened](what-gets-opened.md) has no name for the line.
- **To turn it off:** `SHORT_ON = false` in `web/src/lib/orbit/short-doing.js`, and build the page.

Code: `web/src/lib/orbit/short-doing.js` (the rules; no React), `web/src/orbit/useShortDoing.js` (when it is settled), `ShortDoing.js`, `short-doing.css`. Tests: `web/test/orbit-short-doing.test.js`.
