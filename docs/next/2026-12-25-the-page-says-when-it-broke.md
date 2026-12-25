# The page says when it broke (built 2026-12-25; needs a restart and a web build)

When a part of the page can't be drawn on Jeff's iPhone or iPad, the page sends one small report, so Jarvis hears of it before Jeff has to mention it. How it works is in [the README's section](../readme/the-page-says-when-it-broke.md).

**Where it stands:** reviewed and landed on main, on top of the voice note that is kept. A second round, for the review's three points, followed (below). Off by one constant, `PAGE_BROKE_ON` in `server/lib/page-broke.mjs`.

**Lines in shared files:** `server/server.mjs` 12 (two imports, eight for the file, the counts and the minute's look, one for Heads up, one for the route), `web/src/orbit/Chat.jsx` one changed (a message's net gets its number), `web/src/orbit/OrbitApp.jsx` one import and three changed (the words after a line at the top).

**Choices**

- **No field can hold a text.** Each is a name of a fixed list, a message's number, or the build's id, whose shape is a time and eight hex digits. One field more, or a value not on the lists, refuses the whole report. The lists stand twice, on the page and on the server, and a test holds them equal.
- **An approval card is one name.** The page's nets know four ways a card can fail; the report says `approvalcard` for each, with the class `Error`.
- **Two names more than the page's nets have:** `page`, when the last boundary caught everything, and `script`, for an error or a promise that nothing caught.
- **"Jarvis has been told" waits for the server, and its room does not.** The words are laid out from the start and made visible when the server has answered, so no line grows and no button moves.
- **"Told" means an event of the last hour that named it.** A message whose number came after the hour's event is answered "not told"; one more event names it when the hour is up. The page that asked doesn't hear of that later, and says nothing. For a part there can be several of and that has no number, the words are "Jarvis has been told that this happens." With the events' kill switch on, the caps used or the chat's store failing, the server answers that he was not told, keeps the event owed for two hours, and the page says nothing.
- **Dropped, never queued.** A page that kept its reports to send later could send them in a loop. One lost report is found again at the next opening.
- **Heads up shows it with the proactive check off too:** the line is this server's own and not the check's.

**Left**

- **Closing a stale approval notification, and the badge, are not in this.** Every approval notification has the same tag, so a page can't tell the one of an answered card from the one of a card that came a moment ago: closing it could take away a card that still waits. It needs a tag for each card first (done since: [a card's notification goes when the card is over](2026-12-25-a-cards-notification-goes-when-it-is-over.md)). The badge is set and cleared by the page already.
- A page whose script never starts sends nothing, and neither does one with no way to the server.
- The kind of device is the page's own cookie; a pairing keeps none. A page that has not set it is "a device".
- Several faults of one part that has no number (two posts, say) are one report from one opening of the page, and a later one in the hour brings no event of its own.
- A message is named while it is among the last twelve of its part and build; with more in one hour the event says that they are the last of them.
- The last plain line inside a net, and the lines of the new-thing and question settings, don't say that Jarvis has been told, though he is.
- Lead events are for Jarvis: no notification goes to Jeff.

**Second round (2026-12-25), from the review**

- "Jarvis has been told" stood under every message that failed, and he had been told of the first alone. Now it stands under the ones an event named, and an update names the others.
- A promise that was cut off or not allowed, and an error in a script from another origin, are no longer reported.

**Checked (2026-12-25)**

- Both suites. The server's fails in the same 81 tests, by name, as main does in the build sandbox (sockets, ports and programs it refuses); the page's passes whole. The new server tests also in Tokyo's zone.
- 113 breakages of the rules, one at a time in a scratch copy: all caught.
- The page with things made to fail on purpose, in headless Chromium at 390 and 820 px, light and dark, over the real routes, counts, events and chat store: 112 checks. With an approval card up, Allow stood still in every frame while the words came, and while the line came under Heads up.
- The real `server.mjs` on a scratch home and port, with a restart between: taken, told, refused, on the disk and still there (the first round only).
- **Not checked:** a real iPhone or iPad, Safari's own engine, and the event in a real session.
