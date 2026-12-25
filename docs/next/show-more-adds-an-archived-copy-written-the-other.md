## 119. Show more adds an archived copy written the other way: ids matched by type and text (board 0e290542, P3, my 12-16 find in §117; built 2026-12-16 on `pepper/archive-page-ids`, off main 80b42bc; merged as main 57ed24c (per Jarvis's brief); a web rebuild, no restart; Ultron's two lows on it, board 33a807a5, in the last block)

**Why.** When the archive view's Show more loaded a further page, `joinArchivePage`
(`web/src/lib/orbit/board.js`) left out any item whose id was already loaded, comparing
ids as text. The archive can hold `7` and `"7"` as two copies (§116 keeps such a pair for
a hand fix rather than drop one), and since §117 the page keys and opens them apart. But
if the `7` was on the first page and the `"7"` on a later one, the join hid the `"7"`: the
list showed one card fewer than the archive held, with no sign of it. Only a hand edit of
the archive can make such a pair; the live archive held none on 12-16 (§116's dated check;
not re-read in this run).

**Changed: the join matches by type and text, the same identity `archiveKeys` counts.**
A new private helper `typedId(id)` (`"number:7"`, `"string:7"`) is what both use, so the
join and the keys can't drift apart. A loaded `7` no longer hides a `"7"` on a later page,
or the other way round. A copy already loaded, written the same way, is still left out:
that is the case the join exists for (a page that shifted under an unchanged total, Ultron's
re-read L-C), and it can't be told apart from a second copy written the same way (a hand
edit that writes one id twice), which therefore stays hidden as before. No id, `null` and
the strings `"undefined"` and `"null"` are four different ids now (they were two).

**The flipped test, and why it was flipped.** §114's L-a..L-f round pinned the old
behaviour in `web/test/orbit-board-archive.test.js` ("ids compared as text": a loaded `1`
plus a page of `"1"` and `2` gave `[1, 2]`). That pin recorded the behaviour as it was so
a change would be a visible decision, not a fix it asked for; §117 then made the archive
show `7` and `"7"` as two cards, so text matching in the join became the one place on the
page that still treated them as one item. The assertion is gone from the join test and a
new test states the reverse: `[1]` plus a page of `"1"`, `2` gives `[1, "1", 2]`, and `["1"]`
plus `1`, `2` gives `["1", 1, 2]`; a page repeating both copies adds neither; no id, `null`
and their words stay four; and the joined copies get the keys `1:number:7`, `1:string:7`.
For Ultron's read: the server already treats `7` and `"7"` as one id on the board (M-A's
`validate()`) but keeps both archive copies apart when it moves, clears or brings back
(§116's raw-first rule). The page now follows the archive's rule, not the board's.

**Changed:** `web/src/lib/orbit/board.js` (`joinArchivePage`, new `typedId`,
`archiveKeys` uses it), `web/test/orbit-board-archive.test.js` (the pin removed, one new
test), this §, and §117's and §118's headers (merged as main a547e8a and 80b42bc).

**Verified (in the OS sandbox):** `cd web && npm test` 471/471, also under
`TZ=Asia/Tokyo`; oxlint clean on `web/src` and `web/test`; `npx vite build` to a scratch
`--outDir` built, and the live `web/dist/index.html` mtime did not move. The server's two
test files that read `web/src` (board-new-tag, bundle-source): 14/14. Mutation check in a
scratch copy, 8 single changes, all caught: the old text match, `typedId` without the type,
no dedupe at all, each side of the match by text alone, `typedId` by `JSON.stringify`,
`archiveKeys` by text alone, the total check gone; the no-op BASELINE passed.
**Not verified:** a headless look at Show more on the built page (Chrome does not start in
the OS sandbox; nothing in the page's markup changed); the full suites outside the sandbox
(Jarvis). Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge (the
running service serves `web/dist` from disk); no server change, no restart. If §117's
build has not run yet, this one build covers both.

**Ultron's two 12-16 lows on this § (board 33a807a5, P3; built 2026-12-16 on
`pepper/page-ids-lows`, off main 57ed24c; merged as main ecc4964 (seen 2026-12-17); a web rebuild, no restart).**
- **L1, done in code, not just the comment.** `typedId`'s comment said no two ids share a
  key, which held only for text and number ids: an object gave `object:[object Object]`,
  and `[1,2]` and `["1","2"]` both gave `object:1,2`. The board takes only text and number
  ids (`validate()`), but the archive file is read as it is (`readArchive` checks only that
  it is a list), and a hand edit of that file is exactly the case §116, §117 and this §
  exist for. So `typedId` now writes an object or list id as JSON (`object:[1,2]`,
  `object:["1","2"]`, `object:{"a":1}`); every other id keeps its old key (`null` is
  `object:null` both ways), so no key on the live page moves. Two equal objects with their
  keys in a different order get two keys, which can only show a hand-edited copy as two
  cards, never hide one. The comment now says all this.
- **L2, the display-only case.** A type-only hand edit of an archived id (7 rewritten
  `"7"`) plus a page shift that leaves the total unchanged can show that copy twice, as a
  stale `7` card and a fresh `"7"` one, until the next reload. Nothing is written twice:
  each card's Bring back sends its own id, the server matches it as text against the one
  archived copy, so the first press (on either card) brings back that one item as the
  archive holds it, and the second press gets 404 (no longer archived), or 409 if the
  board or a second archive copy already holds the id. (The brief said the stale card's
  press gets 404 or 409; on a throwaway store it gets 200 when pressed first, bringing
  back the right item.)

**Changed:** `web/src/lib/orbit/board.js` (`typedId` and its comment),
`web/test/orbit-board-archive.test.js` (one new test: object, list, boolean and `null` ids
keyed apart, the same object id twice counted 1 and 2, Show more adding a list id beside a
loaded one with the same text and leaving out the same list again), and this block.
**Verified (in the OS sandbox):** `cd web && npm test` 472/472, also under
`TZ=Asia/Tokyo`; oxlint on the two files, exit 0; the server's two tests that read
`web/src` (board-new-tag, bundle-source) 14/14. Mutation check in a scratch copy, 11 single
changes plus a BASELINE: 10 caught (the L1 change undone, JSON for every id, and the 8
earlier rows); one survived, a `null` guard on the object branch, which is equivalent
(`JSON.stringify(null)` is `"null"`, as `String(null)` is). L2's two orders on a throwaway
store (`createTodoStore` in a temp dir, invented items): stale first 200 then 404, fresh
first 200 then 404, archive empty after both. `vite build` to a scratch `--outDir` built
(through a node_modules link, removed after), and the live `web/dist/index.html` mtime did
not move.
**Not verified:** a headless look at the built page (Chrome does not start in the OS
sandbox; no markup changed); Safari/WebKit as always.
**To go live:** `cd web && npm run build` in the live checkout after the merge; no restart.

