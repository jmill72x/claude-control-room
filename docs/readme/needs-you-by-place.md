### Needs you by place (board 44267fad; built 2026-12-22, on once an ask names a place)

Some asks can be answered from the couch, some need a trip to the Mac mini, the Pi or a
website. An ask can say which, in `where`, so everything for one place is cleared in one go.

| `where` | On the page | When |
|---|---|---|
| `here` | Answer here | an answer is all it takes, on the card or in the Chat tab |
| `mini` | At the mini | it needs the Mac mini: its screen, its terminal, a cable |
| `pi` | At the Pi | it needs the Pi |
| `web` | On a website | a site or an account the owner signs in to |
| none | Place not set | nobody has said; the place is never guessed from the words |

- **The row.** Under the tiles, each place with its count (a zero too), and "Place not set"
  while an ask has none. The counts add up to Due soon plus Decide or do: post drafts, repos to
  push and alerts have no place. While no ask on the board names one there is no row, and the
  panel is as it was.
- **A place picked** lists every ask for it, never cut at 9, in the usual order. A second tap
  takes it off; a tile and a place are one choice. A card says its place under its title,
  except in that place's own list.
- **Nothing urgent goes out of sight.** Above a picked place's list, "Urgent elsewhere" holds
  short cards for the asks of other places (or none) that are P0, due today or overdue, with
  the post drafts dated today or earlier, the heal cards, the alerts and the sessions waiting.
  The open approval card stays above it all. With nothing picked, the first 9 cards are joined
  by any of the same after them (`inSight` in `waiting.js` is the one test for both), so "Show
  all" never holds one back.
- **This device first (board a97c82ef; built 2026-12-22).** Until he picks a tile or a place,
  the panel opens on the place this device can clear. On a Mac that is "At the mini", with
  "You're on a Mac: showing the 8 that wait at the mini."; on an iPhone or iPad "Answer here",
  with "8 wait at the mini, 4 at the Pi, 2 drafts." When the drafts couldn't be read, that is said
  under the start's list as it is under the whole one. Beside the line, "Show all 27" shows every card. Any
  other device opens on the whole list, and so does one whose place has nothing in it. If the
  place empties later, the whole list comes and stays. The start is cut at the first 9 (on an iPhone
  or iPad at three, with one line for the rest: [Needs you opens on three](needs-you-opens-on-three.md)) like the
  list it stands in for ("Show all 11 to answer here"), and what is urgent elsewhere is above it as
  for a picked place, with any answer that did not go. "Answer one at a time" is that place's
  run. A new load starts over. A Mac is taken for the mini: on a second one, tap Show all.
  An iPad says it is a Mac, so its touch points decide (`defaultDeviceName` in `chat.js`).
- **It says nothing about where the owner is.** `where` is a label on a task, and the start
  knows the kind of device, no more. The place shown is kept in the page's memory alone: not
  saved, not in the address, not sent, gone on a reload.
- **What a label leaves alone.** It is not part of the question's print, so an answer already
  given stands. The proactive check doesn't count it as an edit, so labelling the board starts
  no item's "unchanged for days" clock again.

Code: `ASK_PLACES` in `server/todos.mjs`, `web/src/lib/orbit/places.js`, `waitingView` in
`waiting.js`.

**Order of going live, and back.** Every writer that checks the board's fields itself has to
know `where` before the first label is saved: one that doesn't refuses the whole list, so no
save of its own gets through, whatever it changes. The same goes for a server from before this
field. So: this server first, then the other writers, then the labels. To go back, take the
labels off first, Done items included (one save of every ask without `where`; the same save works right after going
back too, and until then every other save is refused).

