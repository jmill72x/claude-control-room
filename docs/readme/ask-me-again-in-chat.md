### Ask me again, in Chat (built 2026-12-25)

When approval cards have [refused themselves](a-card-that-refuses-itself.md) because nobody answered, the line about them stands at the end of
the Chat too, between the last message and the message box: "3 cards refused themselves, the last at 2:13 AM. Nothing in them ran." with
**Ask me again** and **Leave it**. It is the line of Needs you: the same words, the same two buttons, the same request.

- **The tap approves nothing.** Ask me again sends the server's fixed words, which say that he is here now and that this is no OK. A step runs only if
  the lead asks for it with a new card and that card is allowed. Leave it sends nothing.
- **One tap is for all of them, everywhere.** The first tap on any device, in Chat or in Needs you, ends the line in every place. A second one gets a 409, and says that it was answered already.
- **An open approval card comes first.** Cards stay in the block with the message box, at the foot of the screen, and the line stands in the thread over that block and scrolls with it. So
  no button of a card moves when the line comes, grows or goes. A card that waits for Face ID is in that block too.
- **When it takes no tap:** for its first second, for a second whenever another refused card joins it, and for a second after it moved or the thread scrolled.
- **Several cards:** what each one was is folded under the buttons, "What they were". It is open from the start when one of them has more to say than that it refused itself: an
  Allow that came too late, say.
- **One such row at a time.** While it stands, and while it says what became of the tap, the [question of the day](question-in-chat.md) and the [line about a new thing](new-where-you-are.md) wait
  (`whoseTurn` in `web/src/lib/orbit/chat-turn.js`).
- **After Ask me again** it says that a new card comes if the step is still needed, or that Jarvis is offline and reads it when he is back, until OK or until Chat is left.
- **What is in the message box stays as it is.** The line neither waits for it nor changes it.
- **Only on a paired device,** since only one has the chat's status. A status that can't be read shows no line here, and one that can't be drawn is left out; the one in Needs you does not depend on it.
- **The closed cards go with the line.** Each "Refused itself" card over the message box goes as the line about it is answered, with either button, in Chat or in Needs you, on every device and after a reload. The
  page goes by the server's own list of unanswered refusals and keeps nothing new. Until then each has its own Dismiss, and from two on there is one row over them, "3 cards that refused themselves" with **Dismiss all 3**. That row clears
  them on this device alone, sends nothing, and leaves the line as it is.
- **These stay until they are dismissed one by one,** since they say more: one he allowed too late, one his tap failed on, and one whose call still looks open at the Mac mini. That last one comes back if the word of it arrives after the card went.
- **A waiting card stays put.** The closed ones stand above those that wait, whichever came first. As cards come, close and go, the waiting card he sees keeps its place on the screen; when he sees none, the first one comes into view (`cards-kept.js`).
- **What went can still be found:** the thread keeps "Jarvis asked for a permission" with the tool, the summary and the time for each one. It does not say how a card ended, so one that refused itself reads there like one that was answered.
- **The switch:** `REFUSED_IN_CHAT` in `web/src/lib/orbit/refused.js`. False, and only Needs you has the line.

Code: `web/src/lib/orbit/refused.js` (rules and words), `web/src/orbit/RefusedHere.jsx` (its place in Chat), `RefusedCards.jsx` (the line), `ClearCards.jsx` (the row over the closed cards), `useCardsKept.js` and `web/src/lib/orbit/cards-kept.js` (the waiting card's place), `refused.css`. Tests: `web/test/orbit-refused.test.js`, `web/test/orbit-story-row.test.js`.
