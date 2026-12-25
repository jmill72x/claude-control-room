### Used on this device: what was used to its end, by kind of device (built 2026-12-25)

A row of [Try it once](try-it-once.md) says where its thing has been used already: "Used on the iPhone today. Not yet on the iPad." The line about
[a new thing in Chat](new-where-you-are.md) never names one that has been used on that device.

- **Used is not worked.** The row stays, with Worked, Something's off and Hide, and the count of things to try stays with it. Nothing is closed, nobody is told, and nothing asks why a thing was not used.
- **What is kept,** in `server/data/proven.json` (0600, gitignored): a name from a fixed table, a kind of device (iPhone, iPad, Mac), the first day and the last. No time of day, no count, no title, no text, no device's
  name or id. A phone that is paired again is the same iPhone. [What gets opened](what-gets-opened.md) is another count, which keeps no device.
- **Its end, not its start.** A search is not Find used; opening a result is. On the desk counts when a tap closes it.

| The end is seen by | Things |
|---|---|
| the server, in the request that did it | `check` a finished Check this iPhone, `remind` a reminder set, `bell` a bell set, `ready` a tap on the ready list, `choice` an answer button in Chat, `answer` a question answered from its card, `story` an answer to the question of the day, `plain` In plain words, `ask` a message about an item, a post or a file, `paper` a file opened |
| the page | `find` a result opened, `listen` This morning heard to its end or stopped while it read, `out` the message that says he is out, sent, `stand` On the desk closed by a tap, `desks` a chip tapped, `names` a name tapped, `there` a question answered on the Board's card or in a name's sheet, `outside` a button under a project's own words, `moved` Show them, `newhere` Show me in Chat |
| nobody | `speak` (the keyboard's own microphone), `away` (the page could not be reached), `share` (a Shortcut's key names no kind of device), `ring` (only looked at). These rows never say "Used". |

- **One place sees the answers go out:** `watch` in `server/lib/proven.mjs`, called in `server.mjs` before any route. A request that is not in the table costs one look-up. For the others `readBody` hands over the body once it is read, of which
  only the shape and fixed words are looked at, and the note is made after the answer is out. So it can't fail, delay or change a request. An answer that is not a 2xx, or that never went out, leaves no note.
- **An approval card's Allow or Deny is not in the table,** nor is anything that takes Face ID.
- **Which kind of device** the page says itself, in a session cookie, `jos-on`, that goes with every request to this host name (a cookie knows no port, so another service there gets it too; it holds the kind and nothing more): an iPad's browser calls itself a Mac. It gives no access: the pairing's cookie is
  checked as ever, and without it nothing is noted.
- **`POST /api/proven { things: [name] }`** is the page's word for the ends only it sees. A paired device with the owner's login, the page's own origin, no Shortcut key; names from the page's part of the table alone, or
  the send is refused whole; 30 sends an hour for a device. A name goes once a day from a page, not while Check this iPhone runs, and one that could not be sent waits for the next or for the page's coming back.
- **Read** with Try it once: `used` in the answer to `GET /api/tried`, every name with both days. Asked for at a visit's start alone. The answer can come a little later, so the rows' buttons take no tap for 700 ms after a line came or changed.
- **Off:** `PROVEN_ON` in `server/lib/proven.mjs` to `false`, and a restart. Nothing is noted, `/api/proven` is a 404, and the rows and the line are as they were. The file can be removed with the server stopped, at any time; it starts again. One that
  can't be read is set aside as `proven.json.damaged`.
- Code: `server/lib/proven.mjs` (the table and the rules), `proven-routes.mjs`, `web/src/lib/orbit/proven.js`, `orbit/proven.js`. Tests: `server/test/proven.test.mjs`, `web/test/orbit-proven.test.js`.

**For a build that adds a thing:** a new row of Try it once goes into the table, with its end, or into `NO_END` with the reason (a test). An end the page sees is also named in `PAGE_THINGS` of `web/src/lib/orbit/proven.js`, and said with
`proven('<name>')` where the thing is done, not where it begins.
