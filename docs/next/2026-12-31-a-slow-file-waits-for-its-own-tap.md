# A slow file waits for a tap of its own (built 2026-12-31, staged, not committed; needs a web build, and a restart for the Pi's part)

The six small points the review left on [files that open over the page](2026-12-31-a-file-opens-over-the-page.md) and
[more of the Pi's faults](2026-12-31-more-pi-faults.md). How the files work now: [A file in Chat](../readme/a-file-in-chat.md).

- **A slow file never brings the share sheet up over something else he taps,** an approval card say. Any other tap or key while it is on its way makes the chip
  say "Tap again to share". A scroll begins with a touch, so it counts too. The same chip again doesn't: he asks for the same. Share on another chip ends the first.
- **Hidden characters** in a sent text are counted as in Files, and are marks in a file's name. The file that is shared or downloaded keeps its real name.
- **"On your message"** for every file on a message of his, not only a Shortcut's: one rule, and true of both.
- **A link to JarvisOS's own address is plain text** in the installed iPhone and iPad app. It is decided where Markdown draws any link, so a Feed post has it
  too. The mini's other names (its short name, its number) are not known to the page, and stay links.
- **A long file is cut at a line break only in the last tenth** of what may be shown.
- **The Pi: after a start, `DOWN` is over when the state word is another fault,** because each of those says that the Pi is up. Before, a `DOWN` that came back within ten minutes of
  the start was not told. A running server already did this, so nothing new opens. Of the other words none is treated so: the file holds one word, and a worse fault
  may stand in front of one that is still there. So "each fault is judged by itself" in the other note holds for the side faults and `DOWN`, not for every state word.
  A card about `DOWN` still reads as not over until the Pi has no fault.

**Checked:** both suites; each new rule broken on purpose, and a test noticed; the page in headless Chrome at 320, 393, 834 and 1440 px, light and dark, with a pretend share sheet.

**Not checked:** Safari, a real iPhone or iPad, its share sheet.

**Try on the iPad, after the page is built:** tap a big PDF on a slow connection, then at once tap an empty part of the thread. No sheet may come up, and the chip says "Tap again to share".
