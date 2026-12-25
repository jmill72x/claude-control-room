## 116. Ultron's three lows on §114's L-a..L-f block: an archived copy written the other way is never dropped, by the move or a bring-back (board 3f219dfa, P3; built 2026-12-16 on `pepper/dupid-lows2-1216`, off main e27a41b; merged as main 3354a2c, live per Jarvis's 12-16 brief; no web build: nothing under `web/` changed)

**Why.** Ultron's 12-16 read of the L-a..L-f change (main defeac6) found two ways the
promise "an archived item whose id the board holds written the other way stays in the
archive for a hand fix" did not hold, and a wording slip. Both holes need a hand edit (or
a board from before ids were matched as text) to arise; the live files held none (below).

- **1, fixed: the move kept it.** The move took every archived copy whose id matched a
  moving item as text out of the archive before appending the moved items, so with the
  board's `"7"` moving and an archived `7`, the `7` was dropped. Now the move replaces
  only a copy with the same id written the same way (a crash's leftover of that very
  item); a copy written the other way is kept beside the moved one, counted in the
  answer as `clashing` (the key is there only when it is 1 or more), and the log line
  adds `; N archived item(s) hold(s) the id of a moved item written the other way (7 and
  "7"), so both are in the archive: change one id by hand`. My pick of the two ways
  Ultron offered: keep, not refuse. A refused move would also stop the size guard (§115)
  until someone edits a file by hand; a kept pair is refused loudly at every way back
  (the 409 below, and `--unarchive-all`'s one-id-one-item refusal), so nothing is lost
  or quietly merged.
- **2, fixed both ways Ultron offered.** A bring-back by id (`POST
  /api/todos/archive/restore`, the page's Bring back) of an id the archive holds more
  than once (`7` and `"7"`, or the same id twice) is now a 409 with a new code,
  `ARCHIVED_TWICE`: `item 7 is in the archive more than once (7 and "7"), so nothing was
  brought back: change one id in the archive by hand, then ask again` (several such ids
  are named once each, as first asked: `items 7, 8 are each …`). Nothing is written. And
  the store's write (`writeUnlocked`) now takes out of the archive only the copies that
  came back (`archivedCopies`: the same id written the same way, or, when there is none,
  the one written the other way, so asking for `"7"` still brings back a lone archived
  `7`), and reads the returning item's createdAt and doneAt from that copy. So a kept
  board copy restored with `restore-todos.mjs` that holds `"7"` while the archive holds
  `7` and `"7"` brings back `"7"` and leaves `7` in the archive.
- **3, done.** README "One id, one item" and §114's L-c line say "the archive 409
  (`ARCHIVED`)" for a save adding `"7"` while the archive holds `7`, not "the stale-copy
  409" (that name belongs to the If-Match 409). §114 records Jarvis's outside-sandbox
  run of `pepper/dupid-lows-1216`: 2812/2812. README has a new paragraph, "An id the
  archive holds twice", with the words and the hand fix.

**Changed:** `server/todos.mjs` (`archivedCopies`; the move's kept list, `clashing`,
`archived` count; `writeUnlocked`'s prior copy and archive removal; `unarchive`'s
`ARCHIVED_TWICE` check; the code's status), `server/lib/board-archive.mjs`
(`archiveLogLine`'s clash words), `server/test/bundle-board-dup.test.mjs` (two tests),
README, this §.

**Verified (in the OS sandbox):** `cd server && npm test` ran 2834 (2 new tests): 2762
pass, 72 fail, all in the same 14 untouched files as §114 and §115 (`EPERM`). The board,
bundle, todos and routes files (19 files, 369 tests) pass in local time, under
`TZ=Asia/Tokyo` and under `umask 077`. Mutation check in a scratch copy: 16 single
changes (the old text filter in the move and in the bring-back, no leftover replacement,
the `clashing` key's presence, count and absence, the `archived` count, the log words
both ways, both halves of `archivedCopies`, the createdAt source, the 409 check, its
dedupe, its text match and its status): all caught. oxlint was not run (no binary in
this worktree).
**Dated check, 2026-12-16 after 17:15 ET (read-only, counts only, on scratch copies of
the live board and archive):** 575 board items and 918 archived, every id text, none
twice in either file, none shared between them under either spelling. An archive move
over the copies with main e27a41b's code and with this branch's gave the same files
(archivedAt aside): with 7 days, 130 moved, archive 1048; with every Done item due, 265
moved, archive 1183; both times 1493 items before and after, no id lost, none doubled,
`clashing` 0. So fix 1 can't strand or drop any of the 918; re-check before relying on
it later.
**Not verified:** the full suites outside the sandbox (Jarvis runs them); the page's
Bring back showing the new 409's words (it shows any refusal's `error` as `Not brought
back: …`, unchanged code).
**Left open, then done:** the page's archive list keyed cards by `archive-${t.id}`, so an
archive holding `7` and `"7"` gave React two equal keys and one open state for both; fixed
in §117.

