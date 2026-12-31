# What the reviews of the last builds left (built 2026-12-31, staged, not committed; needs a web build and a restart)

Small points from four reviews, in one build. How each thing works now is in its own section of the README.

**On the page** ([a long paste](../readme/a-long-paste.md), [Needs you opens on three](../readme/needs-you-opens-on-three.md), [when landings wait](../readme/when-landings-wait.md))

1. **The last copy counts.** The text of a sent paste may take seconds to come, and could land on the clipboard over something he copied since. Every copy of the page now begins with `startClip` (`copy.js`), which ends the one before it; so does a copy by hand.
2. **"Copied" stays with its own chip.** In the box, the second paste's chip took over the word when the first was taken out. The chip now remembers which text was tapped.
3. **A revoke heard on another tab empties the open page too,** not only what the device had stored.
4. **"No connection" only when there was none.** An error the server answered with says "Try once more".
5. **Show it stays where it is, and waits once.** The word of a new message came in under it and pushed it up; it stands over it now. The older rule in `orbit.css` that could make it wait again is gone.
6. **"You answered this list." waits until Jarvis has the answer,** and is not said when he wrote something before he had it, or of "C+P".

**On the server** ([the chat](../readme/the-chat-with-the-lead-agent.md), [project alerts](../readme/project-alerts.md))

7. **A denied card is named in the catch-up after a restart** (`deniedNote`). Since a card no longer counts as an answer, a request whose card he denied came back as one nobody had answered.
8. **A silent alert never stands for a louder one with the same words.**
9. **A full disk is the server's trouble.** A file of a reply that can't be written answers 500, so that the channel keeps the reply. The channel then sends all of it again, so whatever was written of it is deleted each time. From channel 0.4.18 on it does so every few seconds. The one before tries again only when it next says hello or has another reply to send, so until then that reply, and every later one behind it, can wait. The same mistake was on the page's uploads and the Shortcut's shares, and is fixed there ([an upload now says so in plain words](2026-12-31-when-he-tapped-send.md)).

**Choices**

- **The deny line is in the catch-up alone.** On the stream the lead hears the no itself. It says "if it was for what this message asks", because the server can't tell which request a card came from.
- **A second tap while a text is coming does nothing.** Beginning again would make a slow connection slower.
- **An answer to a list reads "it may be over" while it waits for the end of Jarvis's turn,** and changes to "You answered this list." when he has it.

**Left on purpose**

- **A card whose line can't be written still answers 400** (`/v1/permission-request`), so the prompt stays in the terminal. With a 500 the channel would post it again, the store would take it for a repeat, and a repeat can't be answered on the page. That needs a change in how a card is opened, not a number.
- **Three cases in which "You answered this list." is too sure** are named in its section. The page can't know them without the other program's rules.

**Checked:** the whole web suite; the server's test files for what changed; 26 broken versions of the code each fail a test; the real page on a scratch server at 393 and 834 px with invented text: Show it as a message comes in, two pastes on their way, a copy by hand, an error from the server, and a revoke heard on the Overview. The page from before fails the first of these.

**Not checked:** Safari, a real iPhone or iPad and their clipboard, a disk that is really full, the new channel with this server.
