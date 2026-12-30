### What gets opened: a count by day, for the Overview's fold (single-pane build 42, for build 40; built 2026-12-24, on whenever the chat is)

Until this, nothing recorded which screens and panels of the page are used, so each plan guessed. The page now counts, and the server keeps, **a fixed name and a number for
each day, and nothing else**: no device, no time of day, no title, no id, no word of the owner's.

- **The names** are a fixed list in code (`USED_NAMES` in `server/lib/used.mjs`, and the page's copy in `web/src/lib/orbit/used.js`; a test holds them equal). Six screens,
  named by the address's own tab: `overview`, `chat`, `feed`, `files`, `board`, `desk` (which desk, item or file is not kept). Ten panels, named by a fixed mark of their section:
  `needs`, `desks`, `morning`, `agents`, `usage`, `schedule`, `loops`, `headsup`, `tryonce`, `switches`. A panel counts by a tap inside it; the page asks only where the tapped
  element is, never what it says.
- **Nine parts** (2026-12-25) are counted beside the panel around them, by a tap inside: `boardanswer` and `sheetanswer` (the answer box on the Board's card and in a name's
  sheet), `story`, `find`, `picks`, `onebyone`, `listen`, `bell` and `paper` (a file opened by its name). `moved` is a tap on **Show them** on the Board ([what moved on the Board](what-moved-on-the-board.md)). A tap in the box is not
  yet an answer.
- **`onebyone` is "Answer one at a time" opened from Needs you,** also on a desk. Opened from Chat it is `chatrun`. Up to the page build that brought `chatrun`, `onebyone` counted both,
  so its older numbers can't be split.
- **Seventeen more** (fourteen the same day, `calendar` and `week` on 2026-12-26, `needsmore` on 2026-12-30) are for what was built since 2026-12-20 and leaves no trace of its own. A tap may be in more than one of them, and counts for each, once a look:
  - `beforebed`, `since`, `without`: the lines Before bed, Since you were last here and What went without you, whatever is tapped in one, its Close too.
  - `steppingout`: the Stepping out button. `onthedesk`: the On the desk button, or the screen itself.
  - `outside`: a tap in "In its own words" on a desk. The same words under a desk's chip have nothing to tap, so a line that is only read can't be told.
  - `takemethere`: a button that a message of Jarvis's opens a place with, the one for "Go through them" included. `chatanswer`: a choice under his newest message.
  - `askjarvis`: Ask Jarvis on a card, a post, a file or a pick. `askagain`: Ask me again, not Leave it, in Needs you, in Chat or on the desk.
  - `notnow`, `dropit`: a tap in what Not now and Drop it open: a day or the second Drop it, and also Cancel or Keep it. The tap that only opens them is not counted.
  - `stillopen`: a tap in the row about a question that is still open, over the message box, its cross too. `chatrun`: a tap in "Go through them", the questions one at a time over the Chat.
  - `calendar`: a tap in [Your dates in Calendar](your-dates-in-calendar.md), in Chat's settings; whether the calendar was added is not known. `week`: Listen on the week's card, or its Stop; a week that is only read can't be told.
  - `needsmore`: Show more under the three cards that [Needs you opens on](needs-you-opens-on-three.md). Not what was shown.
- **A new name goes in `TAP_MARKS` and in the server's list, in any order of page build and restart.** A server refuses a send whole for one name it does not know, so the page
  sends a name of `TAP_MARKS` only once the server has listed it (`GET /api/used?names`, the names and no numbers), which it asks at the first tap that has one. A server that does not list it
  loses that count alone, and is asked again at the next such tap; with no answer the count waits. The older names are sent without asking, so nothing may be added to their lists.
- **A look** is one screen until the owner goes to another or comes back to the page. A screen counts once a look, and so does each panel tapped in it, however often.
- **The page sends** its counts once an hour while it is on screen and once more as it is put away (`POST /api/used`, `{ "counts": { "chat": 2 } }`). A send that fails is kept
  for the next; a page closed without warning loses what it had not sent. A send the server refuses (a device that is not paired, a server without the route) ends the counting for
  that page. Nothing counts while "Check this iPhone" runs: the check walks the screens itself.
- **The server** takes a send only whole: every name on the list, every number a whole one from 1 to 500, from a paired device with the owner's login, the page's own origin and no
  Shortcut key (`server/lib/used-routes.mjs`). The device is checked and then forgotten. Counts go under the Mac mini's own day as they arrive. 60 days are kept.
- **One line a day in the log,** for a day that is over, at the next day's first count: `used: 2026-05-19: overview 12, chat 9, needs 4`.
- **Reading it:** `GET /api/used` gives a paired device every day kept. The page reads it for one thing: [a shorter Overview](a-shorter-overview.md) folds the panels with no tap in fourteen days. Not in `/api/dashboard`.
- **The file** is `server/data/used.json` (0600, gitignored), at most 128 KB; the fullest one is under half of that. One that can't be read as written is set aside as `used.json.damaged` and the count starts again.
  A name in it that this server does not know, from a newer one, is skipped, and leaves the file with the next count; the rest stays. A server from before 2026-12-25's names
  sets the whole file aside instead: copy it before going back to one.
- Code: `server/lib/used.mjs`, `server/lib/used-routes.mjs`, `web/src/lib/orbit/used.js`, `web/src/orbit/used.js` (started from `main.jsx`). Tests: `server/test/used.test.mjs`, `web/test/orbit-used.test.js`.
- **To take out:** it is a commit of its own. Revert it, build the page, restart; `server/data/used.json` can then go.

