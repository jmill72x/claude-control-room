### Needs you opens on three (single-pane build 103; built 2026-12-30)

On an iPhone or iPad, Needs you opens on three cards where it had nine, and one line under them says how many more there are and where:

> 17 more to answer here, 6 at the mini, 5 on a website, 1 at the Pi. Show more.

(The numbers are invented.) The line counts everything that is not drawn; one tap draws the start as it was before this: nine cards, the line over them, Show all. It stays so on that device until the end of the day. The number at the top is still all that waits, and "Answer one at a time" still goes through all of its place.

**Which three.** They are taken in this order:

1. what may never be out of sight (below);
2. a date in the next seven days, the soonest first;
3. the oldest item on the board, by its `createdAt`; one from before the board kept that counts as older than all others;
4. one he has answered already, which waits for the lead agent and not for him.

**What never folds:** an approval card, an alert, a session that waits, a repair, what waits on his own word, a P0, what is due today or overdue, a draft dated today or earlier, a reminder that has come, an answer that did not go. That is the rule there was (`inSight` in `waiting.js`), and it is read, not copied. A card he has open and one with words of his in its box stay as well. With more than three of these there are more than three cards. What is urgent in another place stands above the list as before and counts among the three.

**The line** counts every card that is not drawn, once: what can be answered here first, then the most. A question he dropped is in no count, and one that is all there is to fold makes no line: the start is as before.

**As it was:**

- on a Mac (its start is "At the mini", where one trip clears them all), on a device the page can't tell, and on a desk;
- with a place or a tile he picked, and after Show all;
- with fewer than four cards, or when the three would leave out none that the start draws.

**A phone with nothing to answer here** starts on the whole list, as before, and that is as short.

**What stands there is settled as he comes:** when the panel comes up, or when he comes back to a page that was away for ten minutes. For the first 1.5 seconds, until he touches the page, what arrives late (the alerts, his answers) settles it anew. After that no card goes while its question is there and none changes places: one that can't wait comes in last, and a place left free is filled at the end.

**When the last folded card goes while he is there,** the cards stay in the order they stand in and no line comes in over them; the line under them goes, or says what waits in other places (a tap then shows all there are). The start as it was comes back the next time he comes.

**An approval that waits goes first**, as in the list this stands in for (on a phone with nothing to answer here; else it stands above, under Urgent elsewhere). There is one exception: while his finger is on a card of the list it comes in last, and stays there, because every card would move down under that finger.

One that comes in first stands in a row of its own over the others, so on an iPad they keep their columns, and the page scrolls by its height: the cards under it stay where they are on the screen, and what stands over them moves up. A second one goes over the first. The page does not scroll, and the cards move down by one, when

- the scroll would take the new card, or a part of it, out of sight (the list starts close under the tabs);
- the open approval card, one that ended, the update card or an urgent card of another place is on the screen, because its buttons would move;
- his finger is on something over the list;
- it is the first 1.5 seconds after he came.

**While cards come in,** the list and what is under it on the page take no tap for 0.7 s, and the line rests just as long after it moved. What stands over the list is held only when it moved too, by such a scroll or by a line that came in over it, and what stands over the panel on the page (Stepping out, Before bed and the like) rests with it. Each rest runs its whole time from its own last move: a second change that moves only the list does not end the one over it. The open approval card's Allow and Deny are never held by this. While that card, or another card over the list, is on the screen, the page scrolls for no card of the list: the card over it is the one that stays.

**When a card comes, goes or changes places under "Urgent elsewhere",** the whole list moves with it. The list, what is under it on the page and the other cards there then take no tap for 0.7 s, from the very draw that moves them, on every device and with any place picked. An approval's card there is never held by this. Nor does it happen when he picks another place himself.

**When the last card of the place he started on goes,** the page changes to the whole list by itself. All of the panel but the open approval card, what stands over the panel and what is under it then take no tap for 0.7 s, from the first draw of that list, on an iPhone, an iPad and a Mac. An approval's card that goes from Urgent elsewhere into the list rests with it; it has no Allow, only the way to Chat.

**The first line of the panel** is as high when it counts an approval as when nothing waits, so long as its words take as many lines, so nothing under it moves on an iPhone.

**Answer one at a time and Jarvis's picks** lie over the page, and nothing in them moves when the page does, so no rest of the page reaches them. One thing in them waits a second: Show it, in the line about an approval card, from the first draw of that line, also when the page has not read the card itself yet or it can be answered only at the mini. More cards, or another question, do not make it wait again; a line that went and comes again does. Nothing comes in under that line: the word of a new message, in a run opened from Chat, stands over it.

- Kept in the browser: the day on which they were last shown (`ccr.orbit.needs-shown`). Which place it is stays in the page's memory, as before.
- Counted: a tap on the line, as `needsmore` ([what gets opened](what-gets-opened.md)).
- **To turn it off:** `SHORT_ON = false` in `web/src/lib/orbit/short-needs.js`, and build the page.

Code: `web/src/lib/orbit/short-needs.js` (the rules; no React), `restLine` in `places.js`, `web/src/orbit/useShortNeeds.js` (when it is settled; `hold`, what stays in its place; `useElseRest`, the rest when Urgent elsewhere changes; `useTurnRest`, the one when the page goes to the whole list), `ShortNeeds.js`, `ShowIt.js`, `short-needs.css`; the first line's height is in `your-word.css`. Tests: `web/test/orbit-short-needs.test.js`.
