### Copy a command, paste its result (board 5f602302; built 2026-12-22, page only)

The lead often sends a command to run in a terminal, on another device or in another app. Each code block in his own chat
messages has two buttons under it.

- **Copy** puts the block on the clipboard as it was sent: quotes, spaces, tabs and line breaks. Only the line breaks at its
  end are left off, since the last one would run the command as it is pasted. The button says "Copied" for two seconds, to a
  screen reader too. When the browser refuses, it says "Not copied" and the text is selected, to be copied by hand.
- **All of it is in sight.** The block wraps, and a line is never broken inside an option (`--log`). A block of several lines
  says so ("3 lines. Pasted into a terminal, each may run on its own."), and a ↵ marks where a line really ends. The mark is
  the stylesheet's, so it is in no copy.
- **Paste the result** reads the clipboard and puts it in the message box, under any draft, in a code block, as a reply to
  the command's message. Nothing is sent until Send is tapped. The page says how many lines came, that a result can hold a
  password or a key, and has Take it out. On an iPhone the system may ask first, with its own Paste button.
- **When nothing goes in, words say why:** the clipboard can't be read (the box has the focus, to paste by hand), is empty,
  or still holds the command itself; the result is in the box already; or it does not fit in the 8,000 characters of a
  message. A result is never cut. A paste by hand that is too long is refused the same way: the browser would have
  kept its start and said nothing.
- **Where the buttons are not.** Only a stored chat message from the lead has them (`takesCopy`), never a routine's message,
  an event, an approval card, the owner's own message, a post, a file, or board text. His reply on a Needs you card has
  Copy alone, and so has the page's own command on [the release card](release-from-the-phone.md). Of a long reply the card holds only the start, so a block with no end there has words in place of the button.
- **A block with a character that can't be seen has no button.** It is marked (`⟦U+202E⟧`), with a line that says why. That is
  the set of hidden and direction-changing characters used on a failure's card (`shownPieces`), and the other spaces, the
  braille blank and private-use characters, which an approval card marks too. Look-alike letters are not caught. Whatever
  script it is in, a block is drawn in the order its characters are copied.
- **Nothing moves under a finger.** Copied and Not copied take the room of Copy. While an approval card waits over the box,
  the reply line and the words about a paste stand above the card, and the box stays one line tall until it is touched. The
  count of characters left is above the box too, so Send stays where it is. The Enter that tapped Paste the result, held down,
  does not send.

What the buttons can't do: tell a command from other code, or say who wrote it. A command that the lead quotes from outside
in a code block has them as well, so what is copied is to be read first, as before.

Code: `web/src/lib/orbit/copy.js` (no React), `web/src/orbit/CodeBlock.jsx`, `code-block.css`, `pasteResult` in `Chat.jsx`;
`markdown.js` keeps a code block's tabs, and says when one has no closing fence. Tests: `web/test/orbit-copy.test.js`.

