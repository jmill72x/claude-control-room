### The open approval card on the Overview (board 4a8037e0, 2026-12-21)

The Overview's Needs you shows the chat's open approval card between the tiles and the
list, with the Chat tab's Deny and Allow once. It is a second place to tap, not a second
set of rules: the card is judged by the same `permissionView` (the device's approver mark,
the server's reasons, the Deny-only window), drawn by the same `PermissionCard` (one tap,
and none in a card's first second), answered on the same route with the hash of the copy the
tap was made on, and redrawn on a 409 "changed". No route was added; the server's part is
one field, `cardSince` in `approvalWaits`.

| State | What the Overview shows |
|---|---|
| none open, the device not paired, or the chat off | nothing new |
| open | "Waiting on your OK", who asks (from `approvalWaits`), the card, its buttons |
| more than one | the first, with "1 of 3. The next one shows after you answer." |
| a device that can't allow | Deny only, with the reason |
| answered here | "Allow sent from … at …" for 2 seconds, then the card goes |
| no longer listed (answered somewhere else, or a server restart) | "The server no longer lists this one. If it is still open, it comes back here." for 4 seconds, then the card goes |
| no longer listed after a tap here that failed | "No answer came to your Allow, so this page can't say whether it was taken. …" until Dismiss; if another card comes first, that one carries the words |
| the check failed | the card stays, with "Couldn't check this card just now. It may already be answered." |

- **It never opens the chat's stream.** An open stream tells the server this device is
  looking at the chat, and its message pushes stop. The Overview reads
  `/api/chat/status` instead: every 30 seconds, every 5 while a card is open or the
  dashboard lists one the chat can answer, at once when that list changes, when the page
  comes back into view and when the network returns, and not at all while the page is
  hidden or another tab is up. A device that isn't paired asks `/api/pair/status` only,
  which answers 200 to anyone. A read with no answer in 15 seconds counts as failed.
- **An open card is never swapped for another under a finger.** One that stops being the
  first open card is shown closed, with no Deny or Allow, for at least 2 seconds before the
  next comes up, and a card that has just come up takes no tap for its first second (the
  page may have moved). Nor does anything else on the Overview in the second after the card
  came, ended or went (`data-still` on the page, `Waiting.jsx`). Answers to a read that began before a tap are dropped.
- **Counted once.** The card counts as one in the total and in the Alerts tile. Its own wait
  leaves the list and says who asks: the wait whose `cardSince` is the card's own time
  (`relayedAt`), never the nearest in time, which could be another agent's prompt. With no
  such wait (the list a poll behind, or a server from before the field), or two of them,
  nothing leaves the list and nobody is named, so a prompt can count twice for a moment and
  is never left out. An answered card's wait stays out for a minute, the card gone or not, and shows again after
  that if it is still there: Claude Code did not take the answer.
- **"Your list is empty" is never said while the server counts an open request,** also
  in the seconds between one card closing and the next coming up.
- **A closed card that goes is not a request that goes.** One the server lists as open again
  (it came back after a restart) shows again; hidden, it would hide every card behind it.
- Every other approval wait the chat can answer has an **Open the Chat tab** button.
  One it can't answer has none, and names the Claude app or the Mac mini.
- Code: `web/src/lib/orbit/home-card.js` (the rules and the timing, no React),
  `web/src/orbit/useHomeCard.js`, `web/src/orbit/HomeCard.jsx`. Tests:
  `web/test/orbit-home-card.test.js`.

