### Your dates in Calendar: a calendar the iPhone's own app subscribes to (built 2026-12-26)

Every open board item that has a date and a question for the owner is a whole-day entry in Calendar, on his iPhone, iPad or Mac, in a calendar named **Jarvis**. Calendar only
reads it. An item that is done, or that loses its date or its question, is gone at Calendar's next refresh.

**To add it:** Chat's settings, **Your dates in Calendar** (`open:calendar` in a message of Jarvis's opens it, see [Take me there](take-me-there.md)).

- **Copy the address,** then in the Calendar app: Calendars, Add Calendar, Add Subscription Calendar, and paste it. On a Mac: File, New Calendar Subscription.
- **There is no button that opens Calendar.** It would take a `webcal:` address, and no page of Apple's that could be read says that iOS stays on https with one.
- **Opened on the Mac mini by `127.0.0.1`, `localhost` or `[::1]`,** the row gives no address, since it would send any other device to itself. It says to open JarvisOS by its tailnet name.
- **iCloud.** Apple's help page has the owner pick iCloud as the account, and then the calendar shows on all his devices, so adding it on the second one as well would make two. iCloud then holds the address.
- The address is private to the tailnet, so a device refreshes it only while Tailscale is on.

One entry, invented:

```
BEGIN:VEVENT
UID:9f86d081884c7d659a2feaa0c55ad015@jarvisos
DTSTAMP:20260101T000000Z
DTSTART;VALUE=DATE:20270309
SUMMARY:Water the ferns (at the mini)
TRANSP:TRANSPARENT
END:VEVENT
```

- **What leaves the board:** the title (80 characters at most) and where it is done. Never the question's words, the item's text, tag, owner or id; the UID is a hash of the id. An item with no title reads "A question with no title".
- **Whole days, shown as free.** No alarm, no time of day, no guest, no link.
- **The same board gives the same bytes,** on any day, so nothing flickers. `DTSTAMP` is fixed for that reason. An entry past its day stays there until the item is done.
- **Sixty at most,** the earliest first, then one entry on the first day left out: "and 4 more, in JarvisOS".
- **Titles are data.** Each is made one line, without the characters that can't be seen or that turn text (`server/lib/hidden-chars.mjs`; an emoji keeps its joiner and its variation selectors, U+FE00 to U+FE0F), escaped, and folded at 75 octets (RFC 5545).
- **A board that can't be read whole is a 503, never a calendar:** no file, half a file, no list, an empty list, an item with no id or lane, a date that is not one. A calendar with fewer entries would take them off his phone. The file is read
  by itself, so this address never makes a first board or moves a damaged one aside, as the board's own read does. The log says it once, and once more when the board is back.

**Who may read it: whoever may read the board.** `GET /api/todos` asks for no device cookie, and the Calendar app has none to send. `GET /api/dates.ics` stands behind the same two checks and no other: the Host check (its own names; no tunnel, no Tailscale Funnel) and
the board token's (a request that carries the token is refused while it is on). So with `hostCheck` on `enforce` any device on the tailnet and any program on the Mac can read it, as each can read the whole board. A key in the address would keep nobody out while that is so.

**And on the device, more than Calendar.** His widgets, and any app he lets read his calendars, show these titles too, and the row says so. That is why an entry holds a title and a place, and nothing of the question.

**To turn it off,** set `DATES_ON` in `server/lib/dates-feed.mjs` to `false` and restart: the address answers 404. Each device then has to remove the calendar by hand.

Code: `server/lib/dates-feed.mjs` (the board's text in, the calendar out), `server/lib/dates-routes.mjs`, `web/src/lib/orbit/dates.js`, `web/src/orbit/DatesRow.jsx`. Tests: `server/test/dates-feed.test.mjs`, `web/test/orbit-dates.test.js`.
