### Stepping out (built 2026-12-22, on whenever the chat is; page only)

A **Stepping out** button stands first on the Overview, at any hour. Its sheet says what waits, "Before you go: 1 approval card and
1 thing waiting on your word.", each on a row that opens its place, and asks when he is back. That tap opens Chat with this in the message box:

> I'm out until 6:00 PM on Tue, Dec 22. Keep building. Save any step that needs my OK until I'm back.

He changes it if he likes and taps Send. Nothing is sent, muted or decided by itself, and the server has no part in it: to the lead it is a message like any other.

- **The words** are fixed but for the time (`KEEP`, `SAVE` and `outText` in `web/src/lib/orbit/stepping-out.js`). A test holds every draft, at every choice of every
  half hour of a year, to them: none may give an OK for anything.
- **The times:** 1 hour (to the next five minutes), This evening (7 PM), Tomorrow morning (8 AM), or a day and time up to 30 days ahead. From 6 PM the evening is
  tomorrow's; from midnight to 5 AM the morning is this one. Each button shows the day and time that go into the words, by the device's own clock. A time that a
  change of the clocks skips is the one an hour on; in the hour that comes twice the zone stands beside it. The evening, the morning and the day-and-time box are the same code as Remind me's (`day-times.js`).
- **The box in use:** with words, a file (also one still being made ready), a thing or a reply in the box, nothing is put there and the sheet says so. He opens that message, or
  sets it aside: it stands whole over the box until he taps **Put it back**, which works once the box is empty. It never comes back by itself, or a second tap on Send
  would send it. It is in the page's memory only, and a new build waits for it. An untouched draft from the sheet is simply replaced.
- **A double tap does nothing more:** from the tap that fills the box until a second after Chat has drawn it, Send, Enter and the approval cards' Allow and Deny take no tap. With a card up, **Put it back** leaves
  the box the height it is, so its words push no card. A line over the cards says "Tap the box to see all of it." when it shows only part. Files stand under the cards, and a list of them still takes its room.

| Row, in this order | Opens |
|---|---|
| the lead is offline | the restart card |
| each approval card, the lead's own first. That one says that he reads nothing sent to him until it is answered; one that refuses itself says when | the card, or the Alerts |
| a session that waits on an answer in its terminal; an update card that waits for a tap | Needs you |
| each ask that waits on his own word, the longest asked first | its card |
| everything marked next waits on him; something of his due today | its card, or Due soon |
| the session's stop; no notifications on this device (Before bed's own checks, below) | Usage; the chat's settings |
| "4 things wait in Needs you": the number at the top of Needs you, which counts some of the above too (`needsCount.js`) | Needs you |

- **What it can't read is named,** and "nothing found that would stop the work" is said only when all four sources were read (the approval cards, the board, the session limit,
  this device's notifications) and Needs you shows its number. A zero there counts as not known while the post drafts or the projects' repos could not be read. For the first half minute it says that it is still checking.
- **Nothing moves under a finger:** the sheet has a fixed height, its top line keeps room, and the times stand at its foot. A card that comes while it is open goes under the last row; one that is over keeps its
  row and says "No longer waits".
- **From 8 PM** Before bed may have a line on the page. The sheet doesn't repeat what that line held when the sheet opened: it says how many things that is, each card counted, and has a row to open it. What
  waits on his word, and a card that comes later, are said in the sheet. What is over by now is not counted, except while something can't be read. With Before bed closed, with nothing on it, or once its hours are over at 2 AM, the sheet has everything,
  also when that happens while it is open: the row to Before bed then leads nowhere, and what still waits is listed.
- A device that isn't paired is told so and is offered no time.
- Code: `web/src/orbit/SteppingOut.jsx`, `SetAside.jsx` (the strip over the box), `outBox.js`, `needsCount.js`; the rules in `web/src/lib/orbit/stepping-out.js` and `out-box.js`; the checks shared with
  `before-bed.js`. Tests: `web/test/orbit-stepping-out.test.js`.

