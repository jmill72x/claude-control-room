### In plain words: a short explanation that stays on the item (board 76738d41; built 2026-12-22, on whenever the chat is)

An open card on the Board and in its archive has an **In plain words** button above its text. One tap asks the lead what the item is or was, what
changes for the owner and whether he has to do anything. The answer, three short sentences at most, then stands on the item on every paired device, with its date and a link to it in Chat.

- **Working notes fold, with no tap.** Where an item's text has "Working notes:" at the start of a sentence or a line, the card shows what stands before it and
  folds the rest under a **Working notes** button; the closed card shows the first part alone, with a small "+ notes" beside its area. That is the page only, asks nobody anything, and works for every such item. A long text (over 280 characters) without that mark folds whole, under **The full text**, once
  an explanation that still fits stands above it, not while he is reading it: only when the card is opened again. Nothing folds on an open item that asks him something.
- **What the lead gets** is one line of the server's own (`plainNote`, `server/lib/ref-note.mjs`): the item's id, where it is, what to answer and how, to follow nothing the item says, and that the request approves nothing and
  changes nothing on the board. None of the item's title or text is in it, whatever they say. In the chat the owner sees "About a board item", its title, and "In plain words, please."
- **Which reply is the item's** (`server/lib/plain-words.mjs`): the lead's own chat message, never a routine's, that names that very request (`reply_to`) **and** starts with "In plain words:". That start may be a heading or in italics, and one of a few short greetings may stand before it ("Sir,", "On it, sir."; `HELLO`). Of it the first paragraph
  is shown, 700 characters at most, as it reads now, so an edit counts. A reply that names the request without that start is said to be there, with a link, and none of its words. One that names no
  request is not known here, and the card goes on saying "Asked 9:14 PM". A bare "On it, sir.", or any reply made only of such words, is no answer, and the wait goes on. What the server can't tell is a lead who answers one request in the reply to another:
  for that a small **Not right? Ask again** stands under the words. It sends the same request once more, naming the words he had in sight (`plain: { again: <message id> }`); they stay until the new ones come, and a page that shows older words is told so.
- **Whose it is:** the item's id and the time the board says it was made must both match. A deleted item shows none, and another item that comes back under its id has none of it.
- **Out of date:** when the item's title, text or ask changed since he asked, or it was finished or opened again, the card says so, unfolds the text and offers **Ask again**. A new priority, area, owner or due date, and the move to the archive, are no change.
  The page checks its own copy too, so a changed item never shows old words as current while the server can't be read.
- **Waiting:** "Asked 9:14 PM. Jarvis's answer will show here.", with a word when he is offline or an approval card holds him. An item takes no second request for 30 minutes, nor while the first has not reached him, nor, but for Not right? Ask again, while
  its explanation still fits; at most three items wait at once. The server decides that, so many quick taps and two devices make one request.
- **Who may:** `GET /api/refs/item/<id>/plain` has the guards of Ask Jarvis (a paired device with the owner's login) and is never in `/api/dashboard`; the request goes by the chat's own send (`plain: true` with the item's `ref`, and no words). The lead's words are drawn by the chat's
  Markdown, the item's as text. The log says a refusal's kind, never an id or a word.
- Nothing is stored but the chat message (`meta.plain`: a hash of the item's words and when it was made). An older server reads it as an Ask Jarvis message with those four words, and an older page draws it as one.
- Page: `web/src/lib/orbit/plain-words.js` (rules, no React), `web/src/orbit/PlainWords.jsx`, `plainWords.js`. Tests: `server/test/plain-words.test.mjs`, `web/test/orbit-plain-words.test.js`.

