### What gets opened: a count by day, for the Overview's fold (single-pane build 42, for build 40; built 2026-12-24, on whenever the chat is)

Until this, nothing recorded which screens and panels of the page are used, so each plan guessed. The page now counts, and the server keeps, **a fixed name and a number for
each day, and nothing else**: no device, no time of day, no title, no id, no word of the owner's.

- **The names** are a fixed list in code (`USED_NAMES` in `server/lib/used.mjs`, and the page's copy in `web/src/lib/orbit/used.js`; a test holds them equal). Six screens,
  named by the address's own tab: `overview`, `chat`, `feed`, `files`, `board`, `desk` (which desk, item or file is not kept). Ten panels, named by a fixed mark of their section:
  `needs`, `desks`, `morning`, `agents`, `usage`, `schedule`, `loops`, `headsup`, `tryonce`, `switches`. A panel counts by a tap inside it; the page asks only where the tapped
  element is, never what it says.
- **Eight parts** (2026-12-25) are counted beside the panel around them, by a tap inside: `boardanswer` and `sheetanswer` (the answer box on the Board's card and in a name's
  sheet), `story`, `find`, `picks`, `onebyone`, `listen` and `bell`. `moved` is a tap on **Show them** on the Board ([what moved on the Board](what-moved-on-the-board.md)). `paper` is on the list already for a thing the page does not have yet. A tap in the box is not
  yet an answer. **A new name needs the server first:** it refuses a send with a name it does not know, whole, so restart before the page build.
- **A look** is one screen until the owner goes to another or comes back to the page. A screen counts once a look, and so does each panel tapped in it, however often.
- **The page sends** its counts once an hour while it is on screen and once more as it is put away (`POST /api/used`, `{ "counts": { "chat": 2 } }`). A send that fails is kept
  for the next; a page closed without warning loses what it had not sent. A send the server refuses (a device that is not paired, a server without the route) ends the counting for
  that page. Nothing counts while "Check this iPhone" runs: the check walks the screens itself.
- **The server** takes a send only whole: every name on the list, every number a whole one from 1 to 500, from a paired device with the owner's login, the page's own origin and no
  Shortcut key (`server/lib/used-routes.mjs`). The device is checked and then forgotten. Counts go under the Mac mini's own day as they arrive. 60 days are kept.
- **One line a day in the log,** for a day that is over, at the next day's first count: `used: 2026-05-19: overview 12, chat 9, needs 4`.
- **Reading it:** `GET /api/used` gives a paired device every day kept. Nothing on the page shows it yet; build 40 (fold what was not opened in two weeks) is its first reader. Not in `/api/dashboard`.
- **The file** is `server/data/used.json` (0600, gitignored). One that can't be read as written is set aside as `used.json.damaged` and the count starts again.
  A name in it that this server does not know, from a newer one, is skipped, and leaves the file with the next count; the rest stays. A server from before 2026-12-25's names
  sets the whole file aside instead: copy it before going back to one.
- Code: `server/lib/used.mjs`, `server/lib/used-routes.mjs`, `web/src/lib/orbit/used.js`, `web/src/orbit/used.js` (started from `main.jsx`). Tests: `server/test/used.test.mjs`, `web/test/orbit-used.test.js`.
- **To take out:** it is a commit of its own. Revert it, build the page, restart; `server/data/used.json` can then go.

