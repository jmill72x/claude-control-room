### A card that is over goes by itself (2026-12-23)

On the Chat tab and on the Overview, with no Dismiss to tap (`leavesIn` in
`web/src/lib/orbit/chat.js`, `web/src/orbit/useLeaving.js`):

| How it ended | Its line | Then |
|---|---|---|
| answered, on this device or another paired one | "Allow sent from … at …" | gone after 2 seconds |
| answered in Claude Code, at the terminal, or no longer asked | "Jarvis moved on at …" (the Overview: "The server no longer lists this one …") | gone after 4 seconds |
| it refused itself | as before: what it was, and that nothing ran | in Chat gone once [the line about it](ask-me-again-in-chat.md) is answered on any device, or with Dismiss; on the Overview it is that line, which stands until tapped |
| its time ran out, or only the terminal can answer it | as before: what it was, and where to answer | stays until Dismiss |
| his own tap on it failed, and what became of the card is not what he tapped | also "Your Allow was not taken." or "No answer came to your Allow, so this page can't say whether it was taken." | stays until Dismiss, or until the server sends it as open again |

- **An answer that fails keeps the card open,** with its buttons, and with "Couldn't answer: …" when
  the server gave a reason. When no answer came, or one whose words were lost on the way, it says
  "No answer came to your Allow, so this page can't say whether it was taken." (`tapErrorLine`).
- **What has gone stays gone,** after a reload too: this device's storage keeps the ids and
  times of the last ones for two hours (`jos.cards.gone`), nothing of what they asked. Three
  exceptions: one the server sends as open again; a second request under the same id, or a late
  one, which waits at the terminal; and one that refused itself although "Allow sent" had been
  shown, since that is news.
- **While his own tap waits for its answer the card stays,** however it ended meanwhile, and no
  other takes its place on the Overview: "No answer has come to your Allow yet." The page waits 20
  seconds for it (`ANSWER_TIMEOUT_MS`); then it is one that got no answer, and the card says so.
- **No button on a card takes a tap as things move.** Deny and Allow, and a Face ID card's
  Refuse and Confirm, wait a second whenever a card comes, ends or goes, whenever they move on
  the screen by anything but his own scroll (a line that comes above the card, another card that
  grows, the keyboard, a page that scrolls by itself), when something that lay over them goes (an
  open photo, Settings, Search, Find, Stepping out: a double tap on it would land its second tap on
  Allow), and when the page comes back into view.
  Their place, and what a tap there would hit, are looked at on every change of the page, as a tap
  or a key begins, and once more at the tap itself
  (`web/src/lib/orbit/place.js`, `web/src/orbit/usePlace.js`). The Overview's other buttons wait
  only when the card itself comes, ends or goes.
- **Screen readers** hear the line (a `status` region that was there before it). The focus goes
  from the tapped button to the line, and from there to the next card, or to the message box's
  block (the Overview: the panel's name). It is left alone where he has moved it himself.
- Tests: `web/test/orbit-card-leaves.test.js`, `web/test/orbit-place.test.js`.

