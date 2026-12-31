### Ask Jarvis: a question about an item, a post or a file (built 2026-12-22, on whenever the chat is)

An open card on the board, an archived one, each Feed post and an opened file have an **Ask Jarvis** button. It opens Chat with
that thing over the message box, a cross to drop it, and what is already written there kept. One thing goes with one message; a
second tap somewhere else takes the first one's place.

- **What is sent** is a type and an id, `ref: {type, id, shown}` on `POST /api/chat/messages`; `shown` is a hash of what he had in front of
  him (a post needs none, its id is a hash already). Never a title, a name, a path or a text.
- **What the lead reads** is a line in the server's own words, then his words (`server/lib/ref-note.mjs`, put on by
  `leadText`, so also in the catch-up and the history): which thing, by its id; that he tapped Ask Jarvis; whether it had changed since the copy he
  tapped; that its title and text are left out because they are not his words; and that the message approves nothing. For a post it gives the agent
  and the time, for a file the folder and its name, the name only when it is letters, digits, dots, dashes and underscores. Agents and jobs
  write titles, posts and files, so nothing of them reaches the line.
- **It answers nothing.** An item that asks him something keeps its card, and the line says that his words count as the answer only if they
  plainly give one and `bin/ask-print` shows that the question is still the one he saw; if the item changed since his tap, that they are not its answer. One that waits for his own word says that this message is not it; the strip over the box tells him to take it off first.
  **Open Chat** on such a card drops a thing, or a reply, left over the box with nothing written under it. With something written both stay, in sight.
- **A stored record that can't be read** never leaves his words bare: the line says they are about something that can't be told, and approve nothing.
- **No button in Needs you:** a card there has its own answer box, and a question typed into the wrong one of two would be taken as an answer. It is one tap away,
  through **Open on the board**.
- **Only what a paired device can open already** (`server/lib/refs.mjs`): an item on the board or in its archive, a post the Feed shows, a file Files opens. A file
  that Files withholds or finds too long has no button and is refused. What is gone or was never there is refused in the same fixed words, nothing is
  stored, and the bubble offers **Back to the box without it**: his words and files go back to the message box, nothing is sent, and he sends them himself (a
  "yes" sent bare would answer whatever the lead asked last). It works only while the box is empty; a photo still being made ready or a voice note under way counts as something in it.
  Over the box stands what the message was about and when he wrote it, until it is sent or cleared. From that tap until a second after it nothing can be sent, by Send or by Enter, and an approval card takes no tap, nor moves, unless a file comes back too: the list of files goes under the cards, which then stand higher. A source that can't be read is "try again", never "gone". One that changed goes, and both are told.
- **A message that failed, was held for being late or waits keeps it,** and Retry sends the same one. A server from before this would drop it
  unread, so the page sends nothing there and says so.
- **On the bubble:** what it was about, with its title as it is now, and a tap opens it. The titles are read when the bubble is
  drawn (`GET /api/refs/<type>/<id>`, a paired device and the owner's login, uncached), so no copy is kept. `#feed/post/<id>` is a post's own address.
- **5,900 characters** fit with a thing attached, not 8,000: the lead's channel cuts at 8,000 with the line in it, and it would be the end of his words.
- **The draft is the page's,** no more the Chat tab's: text, photos (also one still being made ready, which Send goes on waiting for, 30 seconds at most) and the thing stay when he looks at another tab, and a new build waits for them. A file that couldn't be read is said when he is back in Chat, also after the page loaded itself again for a new build,
  until he closes that line with its ×, picks a file again or sends (`web/src/lib/orbit/left-out.js`, in the tab's own storage; not when the app was closed).
  A voice note not yet sent doesn't stay. The log says the type, the device and why, never a title, a name or an id.
- Code: `server/lib/refs-routes.mjs`; `web/src/orbit/AskAbout.jsx`, `chatDraft.js`, `refLooks.js`, and the rules in `web/src/lib/orbit/ask-about.js`, `chat-draft.js`,
  `ref-looks.js`. Tests: `server/test/refs.test.mjs`, `web/test/orbit-ask-about.test.js`.

