### A file in Chat opens over the page (built 2026-12-31; page only)

JarvisOS opened from the Home Screen of an iPhone or iPad has one view and no Back. A link to a file, a download too, makes iOS put
the file in that view, and then only closing the app gets back to Chat. So the page draws no link to a file there.

**What a tap on a sent file does.** The chip says it under the file's name, and VoiceOver says it with the name, kind and size.

| The file | Home Screen app on an iPhone or iPad | A browser, and the Mac |
|---|---|---|
| Text or Markdown, his or Jarvis's | Opens in a sheet over the page | The same |
| PDF | The system's share sheet, over the page | Downloads, as before |
| A long paste of his ([its section](a-long-paste.md)) | Copies; Share stands beside it | Copies; Download stands beside it |
| Photo, voice note | As before: shown, and played, in the page | The same |
| A video of Jarvis's ([its section](a-video-in-chat.md)) | Plays in the page; the chip under it shares it | Plays in the page; the chip downloads it |

- **The sheet** is the one a [file's name](paper-names.md) opens, with the Files' reader: Close stays above the text, Escape closes it, the thread stays
  where it was and the focus goes back to the chip. Share or Download stands beside Close. An approval card that waits has its line below the text. It closes by
  itself when Chat goes: another tab, a tapped notification, a device that is no longer paired.
- **What it draws.** Markdown by the reader's rules for outside text, links as in the thread. Characters that show as nothing are counted over the text, as in Files
  (in the part shown), and are marks in a file's name (⟦U+202E⟧). A file on a message of his is headed "On your message", since a Shortcut may have shared another's words. Any other text as it is, in one block. Nothing in a file
  becomes HTML, runs or is fetched.
- **A very long text:** the first 262,144 characters (256 × 1024), to the end of a line if one ends in the last tenth of that, and "Only the start of this file is shown here: … of its … characters" over the text and where it ends.
- **The bytes** come from `GET /api/chat/attachments/<id>`, which serves paired devices alone. The server is unchanged: still a download, with `nosniff` and the sandbox policy, so a
  file is never a page of this origin.
- **Share** gives the system the file and nothing else. iOS opens its sheet only for a moment after a tap. When getting the file takes longer, the chip
  says "Tap again to share", and that tap needs no wait. In the sheet the text is there already. He closes the share sheet: nothing is said. A file that is gone, no
  connection and a refusal each have their own words.
- **Never over something else he taps.** A browser counts any recent tap on the page, not only the one on the chip. So any other tap or key while the file is on
  its way makes the chip say "Tap again to share", and no sheet comes by itself. The same chip again is no other tap. Share on another chip ends the one still running.
- **A device that shares no files** (an old iOS): a PDF's chip says "Open it on the Mac" and does nothing, rather than strand him. Texts open.
- **A link to JarvisOS's own address** (http or https, the same port) is plain text in that app, in every Markdown text the page draws: what iOS does with one is not known. Links elsewhere, and
  other links there, stay links.
- **Which device** is read from the browser: `navigator.standalone` or the standalone display mode, and an iPhone or iPad. A Mac with a touch screen counts as an iPad, as elsewhere.

Code: `web/src/lib/orbit/sent-file.js` (the rules and words, no React), `web/src/orbit/FileChip.jsx`, `FileHand.jsx`, `useHand.js`, `useSentText.js`, `file-chip.css`,
and `Sent` in `PaperSheet.jsx`. Tests: `web/test/orbit-sent-file.test.js`. One of them fails if any component draws a link to an attachment outside the "link" way.
