# A tap copies the paste (built 2026-12-31, staged, not committed; needs a web build)

What he pasted could be sent and downloaded, but not read back or copied out again. Now a tap on its chip copies it. How it works: [A long paste](../readme/a-long-paste.md).

**Try once on the iPhone, after the page is built**

1. In Chat, paste a text of more than 8,000 characters and tap Send.
2. Copy some other word, so that the clipboard holds something else.
3. Tap the words "Pasted text" in the sent message. It should say "Copied". Paste into Notes: all of the text should be there, to its last line.
4. If it says "Tap again to copy", tap once more. That works too, but say so: then the iPhone did not take the text while it was still on its way.
5. With the keyboard up and a paste in the box, tap that chip: the keyboard should stay and nothing should jump.

**Choices**

- **The write begins in the tap, with the text still to come.** iOS closes the clipboard to a page once the tap is over, and a request outlasts it. So the clipboard is handed a promise of the text. Where the browser refuses that, the text is held for a second tap.
- **Words under words.** The line under "Pasted text" says what a tap does and then what came of it. The room for each thing it can say is there from the start, in the bold it is shown in, so nothing moves under a finger.
- **Download is a word, not a second meaning of the chip.** It is the link of before, with the same name for a screen reader.
- **Only his own pastes.** A file of the same name from Jarvis stays a chip that downloads.
- **The × of a paste is 44 points now,** as the rest of the chip. For other files it is as it was.
- **A status line tells a screen reader what came of the tap;** the button itself is called "Copy: Pasted text" with the size.

**Checked:** the web suite; the real page on a scratch server at 393 and 834 px, light and dark, with a pretend clipboard that is open only during the tap: in the box, not sent, sent, a slow server, a browser that won't wait, no connection, a file that is gone, and Download.

**Not checked:** Safari, a real iPhone or iPad and their clipboard, VoiceOver.
