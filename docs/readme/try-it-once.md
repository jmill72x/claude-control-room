### Try it once: each new thing, once on each device (built 2026-12-23, on whenever the chat is)

What a build adds and only a real iPhone or iPad can prove stands on the Overview as one folded line, **New: 3 things to try**, below
what waits on the owner, Heads up and This morning. Open, each thing has a name, one sentence on what to do, and **Show me** (opens
its place), **Worked**, **Something's off** and **Hide**.

- **It never nags.** Three at a time, in fixed groups; the next group comes on a later visit, so the count only goes down while he is
  there. No notification, no badge, no count anywhere else. One tap ends a row on this device, Hide on every device, and nothing
  is asked twice. With nothing to try, nothing shows. A row stops by itself 31 days after its `since`.
- **By the kind of device** (iPhone, iPad, Mac), not by the pairing, so a phone that is paired again is asked nothing a second time. An
  answered row says "Worked on the iPhone. Not tried on the iPad yet." and has **Undo** until he leaves the Overview or the lead has heard.
- **What he has used already is said on the row,** by the kind of device: "Used on the iPhone today. Not yet on the iPad." It is no answer, and the row keeps its buttons: [Used on this device](used-on-this-device.md).
- **Only where the thing is:** on its devices, in the app on the Home Screen when it needs that, Listen only while This morning can be read
  aloud, and only when page and server both know the row. A row for a part of the server that can be off (`needs` on the server's row, `live` in
  `server.mjs`: the ready list, the desks) is not told to the page while it is.
- **The newest of them also has one line a day at the top of Chat:** [New, where you are](new-where-you-are.md).
- **Something's off** sends nothing. It opens Chat with the thing over the message box, like Ask Jarvis, and his words go as his own
  message with `ref: {type: 'try', id, on}`. The lead reads a line of the server's with the thing and the device, then his words. The row is answered once the
  message is stored, over an earlier Worked. 12 an hour.
- **Worked and Hide** reach the lead as one event, two minutes after the last tap, in fixed words with the rows' ids, the board items'
  short ids and what is not tried yet (`triedText`). It is data: it approves nothing. 60 taps an hour, 6 events an hour and 20 a day, apart
  from the day's 30 of the alerts. One that can't be made (`events-off`, a cap, a full disk) is offered again every 30 seconds.

**The rule for a build.** One that adds something only a real device can prove adds a row, and the build that comes a month later takes it out.

1. In `TRY_ROWS` of both `web/src/lib/orbit/try-once.js` and `server/lib/tried-text.mjs`: a new `id` (never one used before: the answers
   are kept under it), the name on the screen, the devices, and `since`, the day it lands
   ([The week in a minute](the-week-in-a-minute.md) names what was new by it). A test holds the two equal.
2. On the page's row: `to`, the place Show me opens (`goTry` in `OrbitApp.jsx`), or null; `app: true` when it needs the Home Screen app;
   and `say`, one sentence of its own. The repo is public: never a board item's words, a figure or a name.
3. On the server's row: `asks`, the first eight characters of the ids of the board items that ask for the same; and `needs`, when its part of the server can be off.
4. Not a thing Check this iPhone measures, nothing he can't try by himself, and at most sixteen rows in all (a test): an old one goes first.
5. In `server/lib/proven.mjs`: the row's id with the request that shows its end, or in `PAGE_THINGS`, or in `NO_END` with the reason (a test; [Used on this device](used-on-this-device.md)).
6. After a month, take it out of both lists. A message about it then says "row <id>" to the lead.

`GET` and `POST /api/tried` (`server/lib/tried-routes.mjs`) have Remind me's guards: a paired device with the owner's login, the page's own origin, no
Shortcut key. The answers are in `server/data/tried.json` (0600, gitignored): row, device kind, what and when, for 120 days. One that can't
be read whole is set aside as `tried.json.damaged`, and what was lost is asked again. Code: `web/src/lib/orbit/try-once.js` (the rows and rules),
`orbit/TryOnce.jsx`, `orbit/useTried.js`, `server/lib/tried.mjs`, and `tried` in `events.mjs`.

