## 174. Remind me: a time picked on a board item ("single pane" build 21, board 54b42be4; built 2026-12-22, the review's lows the same day, on `pepper/remind-1222b`, base ddba0c4, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "Remind me".

**Choices**

- **Tried before, sent after.** A stop in the moment between the two sends it a second time, under the same tag. The other order would lose it there, without a word.
- **Not re-sent, and no part of the re-sends:** he chose the time, and the card waits in Needs you. A push that no device took is another matter and is tried again.
- **Its own tag, no `Topic`.** With a `Topic` two reminders due at one time would have been one.
- **The address holds a hash,** not the item's id: the notification says nothing of the item, also to who reads its payload.
- **A tap carries the time the page showed,** so Clear reminder on one device can't undo Remind me in 1 hour on another.
- **An item that asks nothing gets a card of its own** for as long as its reminder is due, with the start of its own words. It counts in the number, and in no place and no run.
- **In Needs you Clear reminder and Remind me in 1 hour stand on the closed card too.** On a card with an ask they are above it, and end nothing but the reminder. They said OK and In 1 hour at first: on a card that
  waits for his word an OK reads as the OK to that. In a narrow card they stand one above the other: side by side they are 309 px wide, and a phone's card has 286.
- **A line of its own under Due on the board's card,** not a fifth button in its last row. While the times are open the same button says Cancel.
- **A missing item keeps its entry until a day past its time.** A bad board write and its undo would otherwise take every reminder with them.

**Left**

- No list of all the reminders that are set: each shows on its item's card.
- An answer to a question with a reminder does not end the reminder; Clear reminder does. The item being finished does.
- Up to ten seconds late, by the look every ten seconds.
- After a restart a device that missed one another device took is not tried again.
- A device whose clock is an hour or more behind is told that the time has passed when it taps In 1 hour.
- Repeats, places, reminders with words of his own and telling the lead were left out by the plan.
- Low, from the review: a full disk together with a server that keeps stopping can send one again at each start. A reminder set in the very moment the server reads the board, on an item just opened again, can be taken
  and then dropped. A whole but empty `server/data/reminders.json` put there by hand before a start clears them all with no word. The old worker shows one still on its way as a chat message's.
  (`offline.js` knows the address `#reminder/…` since §179.)

**The review's lows, fixed (12-22).** The two buttons' words. Not now inside Answer one at a time ended no reminder (`answersEnding`, now one desk for the cards and the run). A tap held only its own item's buttons, so a
double tap could clear the next card's, which moves up into its place: now every reminder button of the page waits. A start read the first 60 entries, the oldest, while the cap counted only items on the board: a missing
item's makes room now, so there are never more than 60. An item marked done and opened again within seconds had lost its reminder without a word: the card says so. The test of Find's hook looked for a line that was gone.

**To take it out:** revert the commit, build the page and restart. 5db70c3 never reads `server/data/reminders.json`, and sends none while it runs; what passed meanwhile goes with "was due" if this comes back.
The old page reads a reminder's address as the Overview, and the old worker shows one that is still on its way as a chat message's, which opens the Chat.

**Checked.** Web 985/985 (23 new). Server 3,650 tests (36 new), 81 failing in the sandbox, the same names as at 5db70c3 there (ddba0c4 changed no server file). The new test files also in `TZ=Asia/Tokyo` and `America/New_York`, and both changes
of the clocks in a child of their own. Deliberate breakages, 64 and 23 more for the lows; the four that got through at first are a needless line, now gone, and three that are caught now.
The real `server.mjs` on a scratch home, port and board, with an invented push key and a `fetch` that only writes down: a restart before, at and after the time, killed in the middle of a push, back to 5db70c3 with
reminders stored and here again, a damaged file. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-remind.mjs`, 204 checks: two devices, no device, a card that waits for his word, a double tap over three due ones, Not now in the run, done and undone, an older server, an unpaired device, Not now, places, a
tapped address with the page open and from cold); the checks of Not now, Before bed, Ask Jarvis and the answers again and the run on the same page, all good.
Five checks of the run had failed on this page and on 5db70c3's: the check scripts were at fault, not the page. Four wanted the sentence about the steps as it was before §160 added "and they show here"; one tapped the
run's button where it lies below a 844 px screen, and with that the rest of `check-run.mjs` never ran. Both are mended.
**Not checked:** a real iPhone or iPad, Safari's own date and time box, a real push, what a Sleep Focus does with it, and that a tap opens Needs you at the item on iOS (it is this server's address and tag, read by the worker's tests and by a page opened on that address here).

