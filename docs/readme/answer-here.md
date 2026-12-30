### Answer here: the choices of the lead's newest message as buttons (board f35da066; built 2026-12-25)

When the newest message in Chat is the lead's and lists choices as (a), (b), (c), they stand under it as buttons. A tap shows
"Sending (b)… **Undo**" for ten seconds, on every open device; then the owner's own bubble "(b)" comes, with "answers Jarvis, 9:14 PM"
beside its time. Once either of them has written again, the buttons are gone. The notification of such a message says that
it asks: [when a message asks him something](when-a-message-asks.md).

- **Which choices** (`server/lib/choice-rule.mjs`, and the page's copy `web/src/lib/orbit/choice-rule.js`, held equal by a test). Two to
  six, in order from (a), each at the start of a line. Any doubt means no buttons for the whole message, and he types: a code block
  among them, a character that shows as nothing, a choice that is only a no or a go-ahead ("Do it", but not "Do it Tuesday"),
  one that starts with a yes, one with no letter or digit, or one with a C&P in it in one of the usual spellings. Those two go by lists, so an odd wording gets its button. A choice in a quoted line or in code is none.
- **A question about a step that needs the owner's own words** (a commit, an install, an account, a setting) has its buttons like any
  other, since 2026-12-28. Under them stands "A tap picks. It is not your go-ahead." That line goes by a list of words, which misses
  some (`namesStep`): what holds is the line the lead gets, below, which is in front of every tap.
- **Under the newest message only,** and only the lead's own: not the brief or another routine's post, an event or a notice. None
  while an approval card is open, or once the message is 12 hours old.
- **A tap** goes to `POST /api/chat/choice` at once: the message's id, the letter and a SHA-256 of the text the page drew, never
  the choice's words. A paired device of the owner only, from the page's own origin; a Shortcut key is refused. `server/lib/chat-choices.mjs`
  keeps it for ten seconds, in memory, and judges it at the tap, at each message or edit that comes in, and in the chat store's
  queue right before the line is written. If the lead has written since, or changed the message, or the owner has answered, nothing
  is sent, and the page says why in fixed words. Undo is another POST, from any of his devices. The first answer to a message is the only one, and
  the message can't be edited after it, so that the letter keeps its meaning. Twenty taps a minute at most from each device, those that came too late included, and a second copy of a tap that was undone starts nothing. A copy of the tap that waits is answered as that tap, however late it comes.
- **What the lead gets** is one line of the server's (`server/lib/choice-note.mjs`), with no text after it: which of his messages, which letter,
  that it was a tap, and what a tap is not. It counts as a chat message, never as a C&P, a tool approval or the OK for a step that needs
  the owner's own words: the steps it names, and anything else that reaches someone outside or can't be undone, whatever the choice says. A test holds the line word for word. Typed words that copy it are marked as typed.
- **With no network** a tap is not sent and not kept for later, and the page says so. If no answer comes, it says that the letter may
  not have gone. A restart of the server inside the ten seconds drops the tap; the page notices and says it, and a new build's reload waits until he has
  closed that line, an hour at most. The line is no unsent message, so "Check this iPhone" starts beside it.
- **A finger on its way to something else** presses nothing: no button takes a tap for 700 ms after it came or changed, after it
  moved on the screen, or after any scroll.
- **Off:** the row "Answer buttons in Chat" in Switches, on from the start. It takes effect at once, also for a tap that waits.
- **The log** says that a tap came, was undone, refused or dropped, and why, with the device's name; never a word of the message.
