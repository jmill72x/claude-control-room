### Chat opens at the newest message (built 2027-01-02)

He opens the Chat, comes back to JarvisOS, or taps an alert about a message, and stands at the newest message. The rules are `goesToEnd`, `endMove` and `watchHand` in
`web/src/lib/orbit/chat.js`; the thread follows them in `web/src/orbit/useThreadEnd.js`.

- **Arriving.** What came while he was away reaches the page only after he sees it. Until the stream's first page is in (`caught`, `web/src/orbit/useChat.js`) and three seconds more, whatever
  makes the thread longer takes him to its end again: messages, a picture, the names of items, a card. After that a message taller than 160 px leaves the view where it is, as before.
- **He had gone up to read.** Nothing that comes in moves him. Back within five minutes he finds his place; after longer away he is at the newest. Had he not gone up himself, he is at the newest
  however short he was away.
- **Never under his finger.** While a finger is down or the page still runs on, the move waits, and goes 0.3 seconds after. If he went up meanwhile, it doesn't come.
- **A link to one message** (a search result, Find, Still open) goes to that message and stays there.
- **An alert about a message opens `#chat/new`,** the Chat with no message named, which becomes `#chat` at once, so it steers nothing later. It is not plain `#chat`, because iOS opens the
  address by itself, and a page already at `#chat` would hear nothing. The list of builds that are ready opens there too: it used to open at the list, with what came after it below.
  An approval's alert still opens `#chat`: its card is over the message box wherever the thread stands.
- **A morning brief** that is the newest message still opens at its top, and a newer message takes him on.
