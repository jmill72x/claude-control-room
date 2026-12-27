# Your dates in Calendar (build 81, built 2026-12-26; needs a restart and a web build)

The board's dated questions show in the owner's own calendar. How it works, and who may read it, is in [the README's section](../readme/your-dates-in-calendar.md).

**What was chosen, and why**

- **The board's own rule for who may read it,** because the Calendar app sends no cookie. Asking for the owner's tailnet login as well would be one line, and would keep out nobody who can't read the whole board next to it.
- **No key in the address.** One would take a file of its own (0600), a route for a paired device to read it, a way to change it, and each device adding the calendar again after that. iCloud would hold it with the address, and the
  server's own error lines hold a request's address. It earns that once the board's GET asks who is reading, and then both should change together.
- **A title and a place, nothing of the question** (after the review). Widgets, and any app allowed to read the calendars, show an entry, and the board's own guard does not reach there. An item with no title gets fixed words, or its question would come in that way.
- **No `webcal:` button** (after the review): nobody could confirm that it stays on https.
- **No address on a page opened by a loopback name** (after the review): copied to a phone or into iCloud, it would name that device.
- **The variation selectors past U+FE0F go with the hidden characters,** because no emoji uses them and they can carry text nobody sees.
- **No link to JarvisOS in an entry,** though the plan had one. It would carry the server's name into the calendar, and iOS opens it in Safari, which is not the paired app on the home screen.
- **An empty board is a failed read.** A bad write has emptied the board once.
- **The place stands after the title,** not in the entry's location, which Calendar may try to find on a map.
- **The page asks the address before it shows it:** the page is built before the server is updated, and an older server has no such address.
- **`calendar` and `week` in the count of what gets opened** go only to a server that lists them.

**Next**

- The first real subscription, on the owner's iPhone: whether the pasted address is taken, how often it refreshes, and whether an item moved to another day moves there too (its `DTSTAMP` stays the same).

**Checked**

- The feed is read back by a parser written for the test, line by line: CRLF, 75 octets, no character cut, escaping, one UID for each entry.
- The real `server.mjs` in a scratch copy: the address and the board's GET gave the same answer to seven kinds of caller. That was before the review's changes, which touch neither the route nor `server.mjs`.
- Chromium at iPhone and iPad widths, light and dark. Not Safari, not the Calendar app, not iCloud.
