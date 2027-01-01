### Papers, where they're named: a file's title where a text has its name (board f3cc77e0; built 2026-12-25)

The agents name their plans and reports by file, `2026-05-04-garden-plan.md`. Where a message in Chat, a board card or a Feed post does
so and [Files](files-in-the-feed-tab.md) lists that file, the page shows its title and folder as a small chip, **Garden plan** and Plans, and a
tap opens the file in a sheet over the page. Closing the sheet leaves the page where it was.

- **What is a name.** A run of plain characters (letters a to z, digits, `.`, `_`, `-`) that ends in `.md`, alone or with one folder before it,
  standing where a word may stand. Not in a web address, with or without its scheme, in a link's label or in a code block, and no longer path:
  that says where the file is, and the page can't check it, for the server tells it only the last part of a folder's path. In inline code only when the name is all of the code. A name followed by a line number (`x.md:12`) is none.
- **Which file.** The last part has to be the name of exactly one file in Files' own list. A folder written before it has to be that file's folder, by its
  own name on the machine, letter for letter, or by its name in config: where the folder `designs` is called Plans, `designs/x.md` and `plans/x.md` both are. A word that could mean two
  of the folders means neither. The folder's own name comes with the server's list (`last`); without it, from an older server, only the name in config counts.
  Anything else stays as it was written: a name two folders share, a file past a folder's newest 100, one that no listed folder has.
- **A name with no folder says nothing of where its file is.** One in no listed folder that has a listed file's name shows the listed one's title. The sheet
  has the folder and the file's name.
- **Where he decides, a file's name stays as it is written:** in a board item that asks him (closed, open, its explanation in plain words, and the sheet of its
  name), in Jarvis's reply under an answer, and in a message of Jarvis's in Chat that has a question or lists choices, a brief or a digest too, and in the quote of such a message above a reply. Chat's event lines and notices never draw one. An item's name still shows there.
  A message that wants a yes without a question mark is not known for one. Approval cards never had such names.
- **A name never makes a path.** It picks an entry of the server's list, and the tap asks for that entry's id
  (`GET /api/papers/<id>`), which the server looks up in its own list again. Nothing written in a text is sent anywhere.
- **The list** is `GET /api/papers`, the same one Files reads. It is asked for only when a text on the page has such a name, once for all of them, and
  kept a minute. A name that isn't on it is looked for once more when the minute is over, since a file can be named seconds after it was written.
  A read that fails is tried again a minute later; a refusal (a device that is not paired, say) is not. Until there is a list, and without one, every name is as it was written.
- **The words are outside text:** the title as Files has it, on one line, without markup or hidden characters, cut at 48 characters on a whole
  letter; bold and underlined, with the folder as a tag on a shade of its own. Files of one folder whose titles read the same show their file names, whole.
- **Copying** gives the name as it was written, by the rule of [an item's name](names-not-numbers.md). A screen reader says the title and the folder.
- **The sheet** is the Files reader (`PaperText` in `Papers.jsx`), with its tables and its rules for outside text, read once at the tap. A file that Files would not open
  says why there, and one that has gone since says so, with Try again. A name inside a file is not a chip. **Close** and **Ask Jarvis** stay above the text and don't move while
  it loads; when an approval card is waiting, its line with Show it stands below the text, however far down the reader is. In Chat a card that waits for Face ID
  counts too, in this sheet and an item's; on the other tabs the page doesn't know of one. "Written as reports/x.md" stands under the file's name where the text had it otherwise.
- **A text on a message in Chat** opens in the same sheet, from its chip: [a file in Chat](a-file-in-chat.md).
- **Double taps.** The second tap of the one that opened the sheet does nothing in it. For 0.6 s after this sheet or an item's closes no tap does anything on the page
  (`holdTaps` in `web/src/lib/orbit/after-close.js`), so the second tap on Close lands on nothing below. A press that begins in that time and lifts after it does nothing either; a mouse's ends as it lifts.
- **The place is kept.** The page goes on under the sheet, and the thread may run on to a new message meanwhile; at Close the name that was tapped stands where it
  stood. Going elsewhere, or a tapped notification, closes the sheet.
- **Where names are not shown:** as for an item's name. A closed board card shows them with nothing to tap.
- **The count** ([What gets opened](what-gets-opened.md)) has it as `paper`.
- **The switch:** `PAPERS_ON` in `web/src/lib/orbit/paper-names.js`. False, and every name stays as written, with no request.

Code: `web/src/lib/orbit/paper-names.js` (no React), `web/src/orbit/paperNames.js`, `PaperName.jsx`, `PaperSheet.jsx`, `paper-sheet.css`. The rule for where a mark may
stand in Markdown is shared with the items' names (`withMarks` in `id-names.js`). On the server only `last` in the list (`server/lib/papers.mjs`). Tests: `web/test/orbit-paper-names.test.js`, `server/test/papers.test.mjs`.
