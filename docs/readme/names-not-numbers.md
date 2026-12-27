### Names, not numbers: a board item's title where a text has its number (board b28b6e4d; built 2026-12-25)

The agents name a board item by the first eight characters of its id. Where a message in Chat, a card on the Board or in Needs you, a
Feed post or a file does so, the page shows the item's title and lane as a small chip, **Order the ferns** and Idea, and a tap opens the item in a sheet over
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
- **In a question that asks him** (Needs you, the run through its questions, the picks, the Board's open card), the names stand in the question, why it
  matters and the choices' buttons. A web link in it stays whole and a file's name stays as written. What a tap sends is the letter, as before.
- **Two items that would read the same** both keep their numbers wherever he answers or picks: with nothing to tap, he could not tell (a) from (b).
  Compared together are:
  - a question's title, its words, why it matters and all its choices. On the Board's open card and in the sheet of a name, the item's own words too;
    one at a time, also the title of the question answered last;
  - all rows of Jarvis's picks, titles and words;
  - the titles of the cards listed in Needs you, of what is put off, and of the things for today;
  - and the names in any one title.

  Compared is what is shown, after the cut, and capitals make no difference. Letters of another alphabet that only look alike pass as different. When the
  second name comes in late, the first goes back to its number and the buttons wait their moment. In a message, and in the words of a file, nothing is compared.
- **In a card's title,** on the Board, in the archive, in Needs you, on a desk and in the lists beside them, names show with nothing to tap: the title is a
  button already, or stands in one. The same holds in a list of questions, and in the sheet of a name or of a file, where another sheet would take this one away.
- **In a file** (Feed, Files), in its words, headings, tables and title; not in its code blocks. The server is asked about at most 20 numbers of one file. The list of
  files names only what is on the board, and asks for nothing.
- **Where names are not shown:** in an approval card's command, the search results, Heads up, the voice that reads aloud and the message box. Nor inside a name: a
  title that has a number itself shows it in the chip as it was written.
- **The switch:** `NAMES_ON` in `web/src/lib/orbit/id-names.js`. False, and every number stays as written, with no request.

Names come in after the messages do, and are longer than numbers. The page holds the line being read in its place meanwhile, and a
thread that was at its end stays there (`keepPlace` in `idNames.js`). On an open board card the buttons stay where they are, the
words grow upwards, and the buttons take no tap for a moment. So do the answer's buttons in Needs you, one at a time and in the picks
(`useNamesHold`, `useNamesSaid`), and a list or a sheet that scrolls by itself holds its own place (`BOXES`). A question whose words changed keeps its
buttons off until they are read, whatever name comes in. An answer that changes no name on the page draws nothing.

Code: `web/src/lib/orbit/id-names.js` and `name-sheet.js` (no React), `web/src/orbit/idNames.js`, `IdName.jsx`, `id-name.css`;
`Question` in `IdName.jsx` around all that is compared (one inside another compares with both; `useNear` gives the numbers around, for whoever makes buttons wait); `names` on `Markdown.jsx`, `Linked.jsx` for a question's words and `Papers.jsx` for a file; `short` in `server/lib/refs.mjs`. Tests: `web/test/orbit-id-names.test.js`, `server/test/refs.test.mjs`.
