### Find: one search over the board, the files and the chat (board 565d5fb5; built 2026-12-22, on whenever the chat is)

The magnifier beside the tabs, on every page, opens a sheet with one box. From two letters on it
lists what matches, under **Board**, **Files** and **Chat**, with a short piece of the text and
the words marked. A tap opens the item, the file or the chat at that message; Back, or
**‹ Results** on an item or a file, returns to the list as it was.

- **What is searched** (`server/lib/find.mjs`). Board: each item's title, text, area and ask, and
  **the archive's items too**, marked Done; one word of 6 characters or more also finds the item
  whose id starts with it. Files: the title and text of the ones the Feed tab's Files would open.
  Chat: the newest 20,000 chat and event lines, as in the chat's own search. The Feed's posts are
  not searched.
- **How it matches.** Every word must be there, in any order, ignoring case, accents, curly quotes
  and hidden characters. A word is found inside a longer one too, but results that hold every word
  at the start of a word come first: "ups" is also in "groups" and "backups". Then a match in the
  title, then open items before finished ones and by priority, then the newest.
- **A file that Files withholds is never searched.** `papers.mjs` hands Find one readable file at
  a time (`texts()`), read and judged again on each search, so one shaped like a secret, too long
  or unreadable gives no result, name, piece or count. The answer holds no path. "Only each
  folder's newest files are searched" appears when Files itself says a folder has more than 100.
- **The route** (`server/lib/find-routes.mjs`): `GET /api/find`, with the words percent-encoded in
  an **`X-Find` header**. They are never in an address, because addresses are kept in histories and
  logs: a request with a `?` is refused unread. The Feed's rule exactly: a paired device's cookie
  and the owner's tailnet login, uncached. Never in `/api/dashboard`, and no log line, error or
  history entry holds the words.
- **Limits:** 2 to 100 characters, 8 words, the best 30 results of each source with the count of
  all of them, 32 MB of files, and 2.5 seconds a source, after which it gives what it has and says
  so. **One search at a time for a device:** a newer one drops the older (409), and so does a page
  that hangs up, which it does on the next letter. The page waits 250 ms after a letter.
- **No index and no cache.** Each search reads the board, the archive and the files again. On
  invented data several times a real size (450 items and 1,500 archived, 330 files of 20 KB, 20,000
  messages) it took 236 to 400 ms. The three sources share one stop: after 12 ms of work the
  server's other requests get their turn, also inside one long text and between two results
  drawn. The longest wait measured was 22 ms there, and 38 ms with 60 files near the size limit,
  since one file is read and judged in one go. The archive is parsed afresh each time: 1 to 2 ms
  for 962 KB.
- **Titles:** all of a long one is searched, and its first 300 characters are shown.
- **When one source fails,** its group says so and the others still show. An archive that can't be
  read costs only its own items.
- **What is found is data.** Board and file text can come from outside, so titles and pieces are
  drawn as text, never as HTML, Markdown or links. Markdown's marks are left out of a piece.
- **Two addresses came with it:** `#board/archived/<id>` is the archive's copy of an item, and
  `#chat/<seq>/<message id>` opens the chat at a message, then becomes `#chat`. A plain
  `#board/<id>` whose item has since been archived now shows it from there, read-only, with
  **Bring back to Done**. If the archive can't be read and the board has an item with that id,
  that one is shown, with a line above it saying so.
- **A jump to a message can have to wait** for the chat's stream or for older messages. It is
  given up, with nothing moved, as soon as the owner taps, scrolls or types, and after ten
  seconds, which the chat then says over the message box (`watchJump` in
  `web/src/lib/orbit/chat-search.js`).
- **The sheet closes with the word Close.** The cross in the box is the browser's, and only clears it.
- **The words stay in the page's memory** until it is closed or reloaded. The magnifier opens with
  the last ones selected, so typing replaces them.
- Code on the page: `web/src/orbit/Find.jsx`, `useFind.js`, `findApi.js`, and the rules in
  `web/src/lib/orbit/find.js`. Its classes start with `o-seek`, which nothing else may use (the
  failure cards own `o-find`). Tests: `server/test/find.test.mjs` and `web/test/orbit-find.test.js`.

