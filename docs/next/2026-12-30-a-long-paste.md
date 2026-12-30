# A long paste goes whole, as a file (built 2026-12-30, staged, not committed; needs a web build and a restart)

How it works now: `docs/readme/a-long-paste.md`. Before, a paste over the 8,000 characters of a message was refused with words.

**Choices**

- **Text from the page, which the first design ruled out.** That rule came with the PDFs: a file's first bytes had to say what it is, and text has none that do. A Shortcut has sent text since. So the page may send text as a paste only: a header, a size, one name of the server's, and a download.
- **No words of the server's in his message.** A message with only a paste has an empty text. "Pasted text" there would read as something he wrote, to the lead, the search and the rule on a plain OK.
- **The line for the lead is the server's, not the channel's.** The channel already says that attachments are data. The line says it of this file, right in front of his words, and needs no release of the channel. It says too that the file is plain text whatever its ending, since the channel gives a kept file the ending of the kinds it knows.
- **What he pasted is kept on the device, other drafts are not.** What he types he can type again. What he copied may be gone from the clipboard. It is in the browser's storage as plain text until the message is sent, seven days at most.
- **A lock of the browser's, not a time stamp, says whether a page is still there.** iOS stops a page's timers in the background, so a page that is silent may be alive.
- **A refused paste is never "pick the file again".** Another file in its place would be the end of what he pasted, so the bubble keeps it, with Retry.
- **No setting.** A server that gives no limit in its status takes no paste, and the page then says what it said before.

**In two weeks:** count the lines "a pasted text of" in the server's log. If there are none, he doesn't need it.

**Left as it is**

- A paste that fits in the box is in the box among his own words.
- The boxes on the Needs you cards take no file.
- A box that the page filled sends nothing in its first second, also after a paste came back. That is the rule of `out-box.js` for every box it fills.

**Checked:** both suites, with the same server tests failing as on the commit this stands on, by name; the page's own code over the real routes; the real page on a scratch server with invented text, 390 and 820 px, light and dark, with a reload, no signal, a lost answer, two tabs, full storage and an older server; 78 broken versions of the code each fail a test.

**Not checked:** Safari, a real iPhone or iPad (its Paste button, its storage after days in the background), the real `server.mjs` running, the lead's own session reading the file.
