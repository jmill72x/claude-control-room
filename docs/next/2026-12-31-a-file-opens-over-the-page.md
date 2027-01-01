# A file in Chat opens over the page (built 2026-12-31, staged, not committed; needs a web build, no restart)

A tap on a Markdown file in the Home Screen app showed the file full screen with no way back: the chip was a download link, and iOS gives such a link the
app's only view. How it works now: [A file in Chat](../readme/a-file-in-chat.md).

**Try once on the iPad, after the page is built** (close and reopen JarvisOS first)

1. In Chat, tap a Markdown file. It opens over the page. Tap Close: the thread is where it was.
2. Open it again and tap Share. The iPad's share sheet comes up. Close it: the file is still there.
3. Tap a PDF's chip: the share sheet again. If the chip says "Tap again to share", tap once more, and say so: the file took longer than iOS waits.

**Choices**

- **The sheet that was there,** not a new one: the same reader, the same Close, the same rules for outside text. The title is the file's name, since a file from
  a message has no entry in Files.
- **On the Mac a text opens too,** with Download in the sheet. Before, a tap downloaded it.
- **The start of a very long text, not a refusal.** Files refuses past 256 KB; here the file came to him, so he sees what fits and how much that is.
- **The share sheet is asked for first, and a second tap only if the system refuses.** No time limit is guessed.
- **No link at all where nothing can be shared.** A dead chip that says where to open the file is better than one that ends the app.
- **A PDF is not drawn in the page.** As far as known, Safari on iOS shows only a PDF's first page inside another page, and the server's policy forbids it on
  purpose. Doing it well needs a PDF package.

**Checked:** the web suite; the page in headless Chrome over the real route at 320, 393, 834 and 1440 px, light and dark, with a pretend share sheet that is open only for a moment after a
tap.

**Not checked:** Safari, a real iPhone or iPad, its share sheet, VoiceOver.

**Left**

- A link in a message to JarvisOS's own address opens as any web link does. What the Home Screen app does with one is not known; one that names an attachment might strand him the same way.
- A photo has no Share; on iOS, holding a finger on it should give the system's menu.
