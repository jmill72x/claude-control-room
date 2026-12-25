## 152. Needs you by place: an ask can say where it is done, and the panel lists one place at a time (board 44267fad, "single pane" 5; built 2026-12-22; server and page, so a restart and a web build)

How it works: README, "Needs you by place". An ask takes an optional `where`: `here`, `mini`, `pi`
or `web`. The page gets a row of places with counts, and a picked place lists all of its asks.

**Before the first label is saved**

1. This server is live (the restart). The page can come before or after: an old page keeps the label
   on every save and shows nothing of it.
2. **The lead's `board-write` takes `where`.** Today's checks every item of the list it is about to
   send, so one labelled item, whoever saved it, makes it refuse every write ("ask.where is not a
   field ask takes"). Its contract, for the lead's repo: `where` joins the ask's fields, with the
   server's rule (one of the four words exactly; absent, `null` or `""` for none).
3. Then the lead labels the open asks, once, by reading them. Nothing here guesses.

**Choices**

- **Filters, not folded groups.** The list with nothing picked stays in urgency order, across places.
- **Asks without a place** are "Place not set", counted and listed like the rest. No row at all until
  one ask names a place, so nothing changes on the page until the labels come.
- **"Urgent elsewhere" sits above a picked place's list**, as short cards: P0, due today, overdue,
  heal cards, alerts and sessions waiting. It pushes the picked list down (about 440 px on a 390 px
  phone with three of them), which is the price of never hiding one.
- **The first 9 grew a rule:** an urgent ask past the ninth card shows as well. Before, a P0 with no date
  could sit behind "Show all" once nine cards came first.
- **A label is not an edit** to the proactive check, and not part of an answer's print.

**Left**

- `board-write`'s `set` replaces the whole ask, so an ask rewritten without `where` goes back to "Place
  not set". The server doesn't carry the old label over: a new question may be for another place.
- The tiles still hide other cards when picked, urgent ones too, as they always have.
- An undated P0's chip says "Do" or "Decide", not "P0"; the priority is in the open card.
- An ask done away from all four (a phone call, a shop) has no word yet. Leave its place out.
- Going back to a server from before this. If there is time, take `where` off every ask first, Done items
  included, in one save. In a hurry, go back first and then send that one save: the older server checks
  the list it is sent, not the one on disk. Until it lands, every other save and the archive move are
  refused; reads work and nothing is lost. A history copy or an archived item that carries a label can't
  be brought back until a server that knows `where` runs again. Going back on the page alone needs none of this.

**Checked.** Server 3,296 tests (7 new, `test/ask-place.test.mjs`), the same 81 failing by name as at
7b96728 in the sandbox; web 649/649 (9 new, `test/orbit-places.test.js`); the new files also in
`TZ=Asia/Tokyo`. Mutants: 32 of 32. Headless Chrome over the real board store, answers and approval
routes with an invented board, at 320, 390, 820 and 1180 px, light and dark: 126 checks (the row, the
order, contrast, 44 px, nothing sideways, Back from the board, an answer given with a place picked and
a label changed after it, the approval card on top, nothing in the address, storage or requests), and
the answer card's own 113 again. **Not checked:** a real iPhone or Safari, the live server, and
`board-write` against a labelled board (read, not run).

