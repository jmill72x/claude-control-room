### Files in the Feed tab: the plans and reports the agents keep (board 7584596d; built 2026-12-21, off until config names a folder)

The agents write their plans, reports and notes as Markdown files on this machine. **Posts |
Files** at the top of the Feed tab lists them, newest first, and opens one in the page, so they
can be read from a phone or an iPad. Read-only: nothing here edits, moves or deletes one.

- **Config:** `"papers": { "folders": [{ "name": "Plans", "dir": "/absolute/path" }, …] }`, at
  most 8. Without the block there is no switch and nothing is read. **Leave a folder out and
  none of it is read or listed.** The name (1 to 24 letters, digits and spaces) is what the page
  shows. A bad entry costs only itself, with a `config:` line that never quotes it. Read at
  start, which logs `papers: on: Plans, Reports, on paired devices only` or `papers: off`.
- **What is read** (`server/lib/papers.mjs`): the `.md` files at the top of each folder, never one
  in a folder inside it. The folder must pass the program check's folder rule, and each file the
  rule the Feed and the review queue use, now in one place, `server/lib/own-file.mjs`: no links,
  no pipes, this user's own, nobody else can write it. The newest 100 of a folder are listed.
  Files that couldn't be read, and older ones not listed, are counted under the list.
- **The list** has a title, the folder and the age (when the file last changed). The title is the
  heading the file opens with, or else its name in words ("2026-05-04-garden-plan.md" is "Garden
  plan", and "brief-2026-05-04.md" is "Morning brief, Mon May 4"). A row of buttons picks one folder.
- **Listed but not opened:** a file with text shaped like a key or password
  (`server/lib/secret-shape.mjs`), under its file name and never its heading, and one over 256 KB.
  Both are checked again as a file is opened. The check for files (`fileSecretShapes`) knows
  nearly every shape the lead's own scan does (Cloudflare, Discord, ntfy, npm, Google, Stripe and
  GitLab among them); the chat keeps the shorter list. It knows shapes, not every secret: a
  password in plain words would show. Cloudflare's tokens (`cfut_` and its like) and a tunnel's
  secrets are in both lists; its older keys, which look like much else, count only in a file and
  only after their own name.
- **Hidden characters:** an opened file with characters that show as nothing (zero-width ones,
  ones that turn the reading order) says so under its title: "has 3 hidden characters". The text
  is not changed.
- **The routes** (`server/lib/papers-routes.mjs`): `GET /api/papers` is the list, with no text and
  no path but the last part of each folder's (`last`, for [names in a text](paper-names.md)); `GET /api/papers/<id>` is one file. The id is a hash of the folder's name and the
  file's, and is only looked up in the list, so no request can name a path. The Feed's rule
  exactly: a paired device's cookie and the owner's tailnet login, uncached. **Never in
  `/api/dashboard`,** which any tailnet device can read: a report can describe a weakness that is
  still open. The log never says a title, a name or a path.
- **The text is data,** some of it written by runs that read the web. No HTML is built from it,
  a link must be a plain `http`, `https` or `mailto` one and shows its real host, and a picture is
  only its words, so opening a file fetches nothing but the file.
- **What a file may use:** the chat's Markdown, which is unchanged, and four things
  `web/src/lib/orbit/papers.js` cuts out before it: headings, rules, quotes and **tables**. A table
  too wide for a phone is drawn there as one card a row, the first cell as its heading and each
  other cell under its column's name; on an iPad it is a table, which scrolls in its own box if
  it must. A table over 40 columns or 5,000 cells (every short row counts as a full one), or past
  20,000 cells in the whole file, or whose header said again on every row takes the whole file's
  such characters past 200,000, is shown as its own text: a few KB can otherwise ask for a million cells and freeze
  the page. Lines an editor wrapped (60 characters or more) flow together; shorter ones stay.
- **Getting back:** the bar with "‹ Files" stays under the tabs however long the file is, and
  goes to the same place in the list, as the system's own Back does. A file has its own address,
  `#feed/files/<id>`, which stays the same when the file is edited.
- **When it is read:** the list as the Feed tab opens, then every minute while it shows; a file
  once, when it is opened, so the text doesn't move while you read. A failed read keeps the last
  list and says so.
- **A file named in Chat, on a board card or in a post** opens from there: [Papers, where they're named](paper-names.md).
- Code on the page: `web/src/orbit/Papers.jsx`, `usePapers.js`, `papersApi.js`. Tests:
  `server/test/papers.test.mjs` and `web/test/orbit-papers.test.js`.

