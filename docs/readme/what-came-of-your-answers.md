### What came of your answers (board 0e9c1b7d; built 2026-12-22, on whenever answers on the cards are)

An answer used to leave its card with the ask: once the lead cleared it, only the Chat tab knew what became of it.

- **On the card.** The lead's reply to the answer shows under it, "Jarvis's reply, 10:50 PM", and the card's line, closed
  and open, says "Answered 10:42 PM. Jarvis replied 10:50 PM". It no longer says who waits for whom: a reply can be the
  result or a question. After Send me the steps, the steps show there while the ask stays open, with Done beside them.
  The reply is the last thing in the answer box, under every button that sends, so none of those moves as it lands.
- **Which message is a reply.** The lead's newest chat message whose `replyTo` is the answer's (or the request's) message
  id, the join a failure's card uses. With several, the card shows the newest and says how many there are. A routine's
  message is never one; nor is a reply to the answer that an Answer again replaced, or the steps once Done is tapped. The
  line that starts each answer asks the lead to reply that way, last, after every word about what the answer is not an
  OK for. If he answers without naming the message, the card shows no reply; the Chat tab still has it.
- **Drawn as in Chat.** A reply can quote text from outside, so the chat's own Markdown draws it: no HTML, no image is
  fetched, a link says where it goes. It is words to read: whatever they propose, there is no Go ahead here, only Copy on a code block. A card gets
  the first 4,000 characters; it says so when there is more, and when files came along. "Open it in Chat" goes to
  `#chat/<seq>/<message id>`.
- **"Your answers · 6 this week"**, folded, last under the cards (it stays when no card is left; questions he [dropped](drop-it.md) are counted beside it): the answers of the last
  7 days, newest first. The count is of all of them, the list stops at 50; while [The week in a minute](the-week-in-a-minute.md) counts the answers, the line gives only how many he dropped. An answer that was replaced and a request for
  the steps are not among them. A tap on one opens it in place: what was answered, the reply, one sentence on where the
  question is, and a button to the item: **Open on the board** while the board has it, or **Open in the archive**
  (`#board/archived/<id>`) once it was archived. A deleted item has none. Each has one status:

| Status | When |
|---|---|
| Waiting for Jarvis | the item still asks what was answered, and he has not replied |
| Jarvis replied | the same, and he has |
| Asks again | it asks something else, or the same in other words (a new title counts) |
| Off your list | it is open and asks nothing, or it was deleted |
| Done | it is finished, on the board or in its archive |

- **Nothing new is stored.** Replies come from the chat store, the status from the board and its archive as they are at
  each read (the archive is opened only when a listed item is not on the board). The board keeps no time for a cleared
  ask, so the page says none. An archive that can't be read makes such an item "Off your list".
- **`GET /api/answers`** carries it, behind the same guard (a paired device's cookie), not logged, and not in
  `/api/dashboard`: `reply: { id, seq, at, text, cut, editedAt, files, n }` or null on each answer and request, and
  `outcomes: { days, count, list }`, whose rows are answers with `status` (`waiting`, `new`, `off`, `done`), `on` (`board`,
  `archive` or null), `since` (the new question is answered too) and `was` (an archived item's title).
- **An older page or server.** A page whose server sends no `outcomes` shows no list and no reply, and says the steps come in
  the Chat tab. An older page ignores the new fields.
- **Unread stays unread.** Reading a reply on a card does not clear the Chat tab's badge.

Code: `server/lib/answers.mjs` (`publicReply`, `outcomes`, `answerNote`); on the page `web/src/lib/orbit/reply.js` and
`outcomes.js` (no React), `web/src/orbit/Outcomes.jsx`, `outcomes.css`. Tests: `server/test/outcomes.test.mjs`,
`answers.test.mjs`, `web/test/orbit-outcomes.test.js`.

