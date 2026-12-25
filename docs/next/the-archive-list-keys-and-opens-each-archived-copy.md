## 117. The archive list keys and opens each archived copy on its own (board 2362078d, P3; built 2026-12-16 on `pepper/archive-key-1216`, off main 3354a2c (§116, live per Jarvis's brief); merged as main a547e8a (seen 2026-12-16); a web rebuild, no restart; whether that build ran is not known to me; Show more's id match is §119)

**Why.** My 12-16 find in §116: the Done lane's archive view keyed each card by
`archive-${t.id}`, opened cards by `String(t.id)`, and named each card's body
`domId('archive-body', id)`. An archive that holds `7` and `"7"` (a pair §116 keeps for a
hand fix) or one id twice (a hand edit) gave two cards one React key, one open state
(tapping one opened both) and one body id. A hand-edit case only: the live archive held no
such pair on 12-16 (§116's dated check).

- **Fixed.** `archiveKeys(items)` in `web/src/lib/orbit/board.js` gives each shown copy
  a key `<count>:<type>:<id>` (`1:number:7`, `1:string:7`, `2:string:7` for a second
  `"7"`): the count among copies of the same id written the same way, then the id's
  type, then the id. The count and type hold no colon, so no two copies share a key, and
  a key does not move when an item before it leaves (a Bring back), as a list index
  would. `ArchivePanel` (`web/src/orbit/Board.jsx`) uses it for the React key and the
  open state, and names each body `archive-body-<position>` (an id cleaned for the DOM
  can clash: `a b` and `a_b`). What the page shows is unchanged: the same cards, words,
  order and Bring back (which still sends the bare id; the server's `ARCHIVED_TWICE` 409
  answers a doubled one).
- **Left as is here, then done in §119: `joinArchivePage` matched ids as text** when it
  added a further page (Show more), so a `7` on one page hid a `"7"` on a later one. Its
  "ids compared as text" test was pinned in §114's L-a..L-f round; flipping it was a
  behaviour change for Ultron's read, so it went to the board (0e290542) and §119.
- **Ultron's L6 leftover (Unmark confirm): not built,** Jeff's call on 429b807f. No hook
  is needed: the Unmark button in `ItemCard` (`Board.jsx`) calls `update(item.id, …)`
  straight from its `onClick`, so a confirm wraps that one handler.

**Changed:** `web/src/lib/orbit/board.js` (`archiveKeys`), `web/src/orbit/Board.jsx`
(`ArchivePanel`'s keys, open state and body ids; `ArchivedCard` takes `bodyId`),
`web/test/orbit-board-archive.test.js` (two tests: the keys, and a source pin on the
panel's wiring; the join test's message no longer says "as the page does"), this §.

**Verified (in the OS sandbox):** `cd web && npm test` 470/470, also under
`TZ=Asia/Tokyo`; oxlint clean on `src` and `test`; `npx vite build` to a scratch
`--outDir` built (the live `web/dist/index.html` mtime did not move). Mutation check in a
scratch copy: 10 single changes (no type, no count, the count as a suffix, a count that
never grows, a list-index key, the old React key, open and toggle by text id, the body
id from the id, keys from the unsorted items) all caught; two no-op BASELINE rows
survived.
**Not verified:** the headless Chrome check of the built page (tap each of `7`, `"7"`, a
second `"7"`, `a b`, `a_b` and see one card open at a time, with unique body ids): the OS
sandbox stops Chrome from starting ("Failed to create a ProcessSingleton"). The stub
server and check script are in my scratchpad folder `pepper-1216-archkey/` (`stub.mjs
<dist> <port>`, invented items only; `check.mjs <port>`) for a run outside the sandbox.
Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge (the
running service serves `web/dist` from disk); no server change, no restart.

