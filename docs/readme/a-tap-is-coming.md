### A tap is coming: an approval card said beforehand (built 2026-12-24, on whenever the chat is)

A program on this machine that knows an approval card is about to come says so on the ingest socket. The page then has one line, over what comes next on the Overview's Now tab
and On the desk (not on its night screen): "A tap is coming: about 3:40 PM, to land a build. 2 more before 5 PM." It is a word about a card and nothing more: it opens, holds, answers and shortens none.

**The call,** for the program that makes it: `POST /api/ingest/coming` on the ingest socket ("What the ingest endpoints require"), never the TCP port. `Content-Type: application/json`, no proxy
header, 256 bytes at most, and exactly one of these two bodies:

| Body | Means |
|---|---|
| `{ "kind", "at", "count" }` | A tap is coming. `kind` is `land`, `restart`, `agent`, `commit` or `other`. `at` is when the first card is expected, in whole ms since 1970, from now (a minute's grace) to 12 hours ahead. `count` is how many cards come in all, 1 to 9: the first about `at`, the rest within the hour after it |
| `{ "clear": true }` | It is not coming after all |

```sh
curl -s --unix-socket ~/.local/state/jarvis-os/ingest.sock -H 'Content-Type: application/json' \
  -d '{"kind":"land","at":1798144800000,"count":3}' http://localhost/api/ingest/coming
```

| Answer | Body |
|---|---|
| 200 to the first | `{ "ok": true, "replaced", "kind", "at", "count", "until", "askedUntil" }`. `replaced`: another line gave way to it. `until`: when the line goes by itself |
| 200 to a clear | `{ "ok": true, "cleared", "askedUntil" }`. `cleared` is false when there was none |
| 400 | `{ "error" }` in fixed words that name the field and repeat nothing of the request. Nothing changed |
| 403, 413, 415 | It came through a proxy; it was too long; it was not JSON |
| 500 | The file could not be written. Nothing changed; the same call may be sent again |
| 503 | This server has no such line |

`askedUntil` is null, or the ms until which the owner asked for no cards (**Not for an hour**, below): the program should then wait, and say a new time. There is one line: a call takes the place of the one
before, and the same call again changes nothing, so it is safe to repeat. A program that brings several cards says so again after each: the line goes with the first.

- **The line goes** when any approval card opens after the call, when it is cleared, or 30 minutes after its time ("it was due about 3:40 PM" until then). A card is never matched to it: what it is for is
  the caller's word. It is in `server/data/coming.json` (0600, gitignored), so a restart keeps it. One that can't be read whole is set aside as `coming.json.damaged` and stops nothing.
  The calls write 30 lines an hour in the service log at most, then one that counts the rest; a call that is not logged counts as any other.
- **"2 more before 5 PM"** is the end of that hour after the first, rounded up to a whole hour.
- **One notification,** "A card is coming in about 2 minutes", to every device, in the minute between two and one before its time. None while a device is in his hand (`POST /api/front`, next sections; it counts a
  paired approver touched in the last two minutes), from 22:00 to 07:00, within ten minutes of the last one (whatever the call changed, a clear in between included), past six in a day, inside an hour he asked for, or when that minute was missed (a restart, a card said too late): it is never sent late, nor tried again.
  After a start the first look waits 25 seconds, since the pages' marks (one each 20 s) are kept in memory only. It is urgent, kept two minutes at most, sets no badge and opens the Overview. **Tell me a card is coming** in Switches turns it off; the line stays.
- **Not for an hour** is under the line while the tap is less than an hour away. It sends the lead one chat message as the owner, in fixed words (`HOUR_SAY`), and the lead's line before it (`server/lib/coming-note.mjs`) asks for one thing, no new
  card before that time, and says that it approves nothing and refuses nothing. A card that is open stays as it is. The line then says he asked, on every device, until the hour is over. A second tap sends nothing. A tap is refused, with the
  reason, when the line has gone or changed, or when it took over five minutes to arrive. If the lead's session is down, the message waits like any other.
- **Undo** stands beside "You asked for an hour", on any paired device. The hour ends at once, everywhere: the line is as before, `askedUntil` is null again and the notification may go. The lead gets one fixed message (`UNDO_SAY`): the wait
  is over, and nothing is approved, the card that was put off included. A second Undo sends nothing. It is on the line only, so when the line has gone, or was said again for a time after the hour, the hour runs out by itself.
- `GET` and `POST /api/coming` (`server/lib/coming-routes.mjs`; `{ id, composedAt }`, and `undo: true` beside them for Undo) have the bells' guards: a paired device with the owner's login, the page's own origin, no Shortcut key. Never in `/api/dashboard`.
- **To turn it off whole:** have the program stop calling, or take the route out of `INGEST_ROUTES`. Code: `server/lib/coming.mjs`, `coming` in `server/lib/chat-push.mjs`, `web/src/lib/orbit/coming.js`, `web/src/orbit/Coming.jsx`, `useComing.js`.
  Tests: `server/test/coming.test.mjs`, `web/test/orbit-coming.test.js`.

