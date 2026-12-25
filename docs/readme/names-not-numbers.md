### Names, not numbers: a board item's title where a text has its number (board b28b6e4d; built 2026-12-25)

The agents name a board item by the first eight characters of its id. Where a message in Chat, a board card or a Feed post does
so, the page shows the item's title and lane as a small chip, **Order the ferns** and Idea, and a tap opens the item in a sheet over
the page. Closing the sheet leaves the page where it was.

- **Which eight characters.** Small letters a to f and digits, standing alone: not in a longer run, a whole id, a path, a web
  address, a link's label or a code block. In inline code only when the number is all of the code. And only when it is the whole
  first part of an item's id, before its first hyphen, and no other item in the same list starts so. A commit, a tree, or a
  number that two items start with stays as it was written. So does the start of an id of the old shape, 13 digits with no
  hyphen: it is a time, which other ids share.
- **Where the name comes from.** For an item on the board, the list the page has already; the archive is not asked about
  it as well. For an archived one ("Done, archived"),
  `GET /api/refs/short/<number>`: a paired device of the owner only, asked one at a time, an answer kept for a minute, at most 20
  numbers of one message. It looks in the board and the archive, and answers `ok` with the item's id, its title (its first
  words when it has none) and whether it is archived; `none`; `many`; or `unread` when either could not be read, since nobody can
  then say that it is the only one. It writes nothing, and logs no number
  and no title. After a 401, 403 or 404 the page asks for nothing more for a minute.
- **Whatever goes wrong, the number shows as written.** An item that moves changes its chip with the page's next read of the board;
  one that leaves the board keeps its last name until the archive answers.
- **The title can't pass for the lane.** The title is bold and underlined; the lane is a small tag on a shade of its own. For an item that asks the owner
  something the tag says "asks you", "answered", "Jarvis replied" or "your word", and its sheet has [the answer box](answer-there.md).
- **The title is outside text.** One line of plain text, without hidden or direction-changing characters, cut at 48 characters on a
  whole letter. It is in no notification and no address, and a chip changes nothing that is sent.
- **Copying** gives the number as it was written and no title: the stylesheet draws the name, and a copy with a chip in it is plain
  text alone. A copy from a box he types in is the browser's own. A screen reader says the title and the lane, never the eight characters.
- **The sheet** has the lane, the priority and the number, the whole title, the first sentence, **Open on the board**
  (an archived item opens from the archive) and **Ask Jarvis**, which puts the item over the message box and sends nothing. A second tap of a double tap does
  nothing in it.
- **Where names are not shown:** in an approval card's command, a file, a card's own title, the questions in Needs you, the search
  results, the voice that reads aloud and the message box. A closed board card shows them with nothing to tap, since the whole card
  is a button already.
- **The switch:** `NAMES_ON` in `web/src/lib/orbit/id-names.js`. False, and every number stays as written, with no request.

Names come in after the messages do, and are longer than numbers. The page holds the line being read in its place meanwhile, and a
thread that was at its end stays there (`keepPlace` in `idNames.js`). On an open board card the buttons stay where they are, the
words grow upwards, and the buttons take no tap for a moment. An answer that changes no name on the page draws nothing.

Code: `web/src/lib/orbit/id-names.js` and `name-sheet.js` (no React), `web/src/orbit/idNames.js`, `IdName.jsx`, `id-name.css`;
`names` on `Markdown.jsx`; `short` in `server/lib/refs.mjs`. Tests: `web/test/orbit-id-names.test.js`, `server/test/refs.test.mjs`.
