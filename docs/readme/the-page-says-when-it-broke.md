### The page says when it broke (built 2026-12-25)

When [a part of the page can't be drawn](when-a-part-cant-be-drawn.md) on the owner's iPhone or iPad, the page sends one small report. The lead hears of it as an event, and Heads up on the Overview has one line:
"A message in Chat couldn't be drawn on the iPhone, 3 times since 7:10 AM, in the page built 6:55 AM. Jarvis was told at 7:11 AM."

**A report holds five things and can hold no text:**

| Field | What it can be |
|---|---|
| `part` | A name from the page's list of parts (`KINDS` in `web/src/lib/orbit/net.js`), with `page` for the whole page and `script` for an error that nothing caught |
| `how` | `drawing`, `error` or `promise` |
| `build` | The page build's id: the time it was made in base 36, a dash and eight hex digits |
| `error` | The error's class: `TypeError`, `RangeError`, `ReferenceError`, `SyntaxError`, `DOMException`, and `Error` for any other |
| `n` | A message's number in the chat's store, with a message, a brief and the choices under one alone |

Never the error's message, a stack, a text, a title or an address: those can quote what somebody wrote. The server has the same lists (`server/lib/page-broke-text.mjs`; a test holds them equal) and refuses a report with
anything else in it whole. The build's id must be a time that can be one.

- **An approval card** that fails, in whichever of its ways, is `approvalcard` with the class `Error`. A Face ID request is `ask`, the same. Nothing else is said of either.
- **Where they come from:** every net, what is worked out for the whole page (`tried`), the page's last boundary, and the window's `error` and `unhandledrejection`. The harmless one that `checkPage.js` knows is not reported, nor a promise that was cut off or not allowed (`AbortError`, `NotAllowedError`), nor an error in a script from another origin, such as a browser's extension.
- **Not reported:** anything while [Check this iPhone](check-this-iphone.md) runs, which counts errors itself, and anything in the dev server.
- **How often.** The same fault goes once from one opening of the page. A page sends six an hour at most, and the server takes six an hour from a device. One that could not be sent is dropped: it is not kept and not tried again.
- **"Jarvis has been told."** stands after the words that say a part couldn't be drawn, once the server has answered that he has. Of a message it means that one, by its number. Of a part there can be several of and that has no number, a post say, the words are "Jarvis has been told that this happens." They stand on a message, a post, a text, a tab, a sheet, a line at the top and the whole page. Their room is kept from the
  start, so nothing moves when they come. An approval card never says it.

**On the server** (`server/lib/page-broke.mjs`), `POST /api/page-broke`: a paired device with the owner's login, the page's own origin, no Shortcut key. The kind of device is the page's own cookie, as in
[Used on this device](used-on-this-device.md), since a pairing keeps no kind; without it, "a device". Its name is never used.

- **One event an hour** for a part and a build, under caps of its own (6 an hour, 20 a day), in fixed words with the counts, the times and the messages' numbers. One that could not be made is tried again each minute, for two hours. A message
  that the hour's event did not name is owed as well: one more event names it when the hour is up. The page is answered `told: true` only while there is an event of the last hour, and of a message only if that event named it.
- **What is kept,** in `server/data/page-broke.json` (0600, gitignored), for 14 days after the last one: for each part and build the first and the last time, how often, by kind of device, by `how` and by class, the last twelve messages' numbers,
  when the lead was told, and of which numbers. One that can't be read is set aside as `page-broke.json.damaged`.
- **Heads up** has it for a day after the last one, whether the proactive check is on or not: the part that broke last, how many others, and when Jarvis was told, or "told of some" while an update waits for its hour. It is read with `GET /api/proactive` (`broke`), never in `/api/dashboard`.

**Off:** `PAGE_BROKE_ON` in `server/lib/page-broke.mjs` to `false`, and a restart. The route is a 404, at which a page stops asking, and nothing is told or shown. An older server answers the same, and an older page reports nothing.

**What it can't see:** a page whose script never starts (a browser that can't read it, a file that didn't load), one that has no way to the server at that moment, and a part that is drawn wrong without an error.

To add a part: add its kind to `KINDS` and to `PARTS` in `server/lib/page-broke-text.mjs`.

Tests: `server/test/page-broke.test.mjs`, `web/test/orbit-broke.test.js`.
