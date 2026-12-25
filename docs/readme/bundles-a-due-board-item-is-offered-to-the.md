### Bundles: a due board item is offered to the lead, who must claim it (Run B, board 2f194102; built 2026-12-16, shipped in soak: it records and starts nothing)

A bundle is a board item marked `"bundle": true` that has an owner and a due date. When
one comes due, the server can offer it to the lead as one event; the lead may start a run
for it only after claiming that event back here and getting a yes. Nothing in this server
starts a run in any mode: it makes an event, keeps a ledger and answers yes or no
(`server/lib/bundle-due.mjs`, `lib/bundle-ledger.mjs`, `lib/bundle-text.mjs`).

- **The mode** is the code constant `BUNDLE_MODE` in `lib/bundle-text.mjs`, shipped as
  `soak`. No config key and no environment variable changes it (a constant is tracked,
  reviewed, pinned by `test/bundle-source.test.mjs` and sits under `server/`); switching
  it on is a commit that changes that line and its pinned test and nothing else.
  - `off`: a pass does nothing.
  - `soak`: each pass works out what `on` would offer and writes it as `would-offer`
    lines in the ledger and `bundle (soak): would offer item …` lines in the log, once per
    item and due date. No event is made. Every claim, hold and redo answers `stopped`,
    before anything is looked up, counted or written. The plain past-due heads-up is
    never skipped. Soak's only outputs are log lines, `would-offer` lines, the
    day-before heads-up and a heads-up if the breaker trips.
  - `on`: offers go out and a claim can be answered yes.
  The start line says the mode: `bundle: soak: a pass logs and records what it would
  offer, makes no event, and every claim answers stopped`, with what stops it in brackets.
- **It rides the proactive check's pass** (every 5 minutes, and at 07:00), on the board
  file and usage panel that pass has just read. With the proactive check off, or stopped
  by its kill file, no bundle pass runs.
- **An eligible item:** lane `idea` or `doing`; `bundle` exactly `true`; an id of an opaque
  shape (a UUID or the mod's); `due` today or earlier; no `ask`; and `owner` one of
  `vision`, `pepper`, `john-madden`, `don-draper`, `jerry-maguire` (a frozen list in code,
  not the roster). A marked item with any other owner is never offered and keeps its
  plain past-due heads-up. A marked item whose id is on the board more than once
  (compared as text, every item counted; only a hand edit can make one, "One id, one
  item" below) is never offered, claimed or kept claimed, and the pass logs `bundle:
  item <id> is on the board more than once, so not offered: …` once each time that set
  of ids changes (Ultron's L-b on M-A, board 8c1485b0).
- **The gates, in order.** Any that fails means no offer, and no yes to a claim:
  1. the all-stop: any of `events-off`, `proactive-off`, `idle-off`, `heal-off` or
     `autonomy-off` reads as on (below);
  2. the breaker is not tripped (below);
  3. the board's write token is `on` (off and broken both hold);
  4. the hour is 07:00 to 22:00 local;
  5. the usage panel was read, the session limit is under 75% (`BUNDLE_SESSION_PCT`: the
     bundle path's own number since the wake-up's stop went to 97%) and the all-models
     weekly limit under 90%;
  6. the caps: 6 offers a local day, re-offers included, counted from the ledger; 3
     items first offered a day, oldest `due` first, then `createdAt`, then id; and 4
     offers of one item and due date.
- **The event** is made by the events module's bundle maker, which `server.mjs` takes once
  (`events.takeBundleDue()`) before any other code is handed the events module, so no
  other holder can make one. Source `bundle`, type `bundle-due`, fixed words: `Bundle due:
  item <id>, owner <key>, <n> due.` (an id of the mod's shape is said by its 13-digit
  time only). No title and no item text. It lives 30 minutes, is never made at night,
  counts toward none of the events' caps, and is never folded into a replay's `summary`
  line: each offer reaches the channel as its own line. No socket source may be named
  `bundle` or `bundle-` anything, and a post on `events.sock` only ever stores an event of
  type `count`, whatever its source is named.
- **The ledger** is `server/data/bundles.json` (gitignored, 0600, a temp file and a
  rename, 30 days kept). One line per offer: `{ offer, item, due, owner, state, at,
  event?, why?, nextAt?, claimedAt?, redo?, redoAsks?, closedAt? }`. The offer's id is
  minted and its line written before the event is stored; the event's meta carries the
  offer id, and a claim finds its line by it. States:
  - `would-offer`: soak's record.
  - `offered`: out, waiting for a claim, for 30 minutes.
  - `claimed`: claimed, once. That item and due date is never offered again.
  - `held`: not started. `why` is `unclaimed` (nobody claimed it in 30 minutes; offered
    again 60 minutes later), `gate` (the lead's own gate; again in 60 minutes), `model` or
    `staged-branch` (again the next day at 07:00), `owner-mismatch` (never again, with a
    heads-up), `not-sent` (the event could not be made; again in 60 minutes) or `changed`
    (the item changed between the offer and its claim).
  - `stuck`: four offers of one item and due date with no claim. Never offered again; one
    heads-up.
  - `closed`: the line's item is no longer a due bundle with that owner and date. `why` is
    `done` (the item is in Done or gone from the board) or `changed`. Nothing more happens
    with it.
  In `on`, a pass moves lines to `held` (`unclaimed`) and `closed` only once every gate
  passes: a pass a gate stops writes nothing to the ledger (an ask still holds a stale
  offer it names). A `claimed` line whose item is still due on a later day gets one
  heads-up ("claimed on an earlier day and is still due"), and the plain past-due
  heads-up comes back for it.
  A file that is there but can't be read as a list of such lines is never written over.
- **The claim goes over the channel's socket, never TCP.** `POST /v1/bundle` on
  `channel.sock`, behind the holder's session token like every route there; the dashboard
  port has no bundle route. The body is `{ "action", "event", "why"? }` and nothing else:
  - `action`: `claim`, `hold` or `redo`;
  - `event`: the message id of a `bundle-due` line this channel session was sent;
  - `why`: with `hold` only, one of `gate`, `staged-branch`, `model`, `owner-mismatch`.
  Any other body is a 400 that never reaches the bundle module. Every answered ask is a
  200 with one of three shapes:
  - `{ "ok": true, "item", "owner", "redo" }`: the yes to a `claim` or a `redo`, and the
    only answer a run may start on;
  - `{ "ok": true, "held": true }`: the yes to a `hold`. It names no item and no owner,
    so it can never be read as a start;
  - `{ "ok": false, "why" }`, where `why` is one of:

  | `why` | Meaning |
  |---|---|
  | `stopped` | the mode is not `on`, or a kill file stops the bundle path |
  | `tripped` | the breaker is tripped |
  | `unknown` | the id names no `bundle-due` line that this channel session's streams wrote: a line a stream passed over unsent (a channel without the `events` capability, an event past its life) or that lay below the `after` a stream started from is unknown too, and so is any other kind of message. The server keeps the ids of the offer lines each session's streams wrote; a hello again from the holder, proven by its token, keeps them; a new channel starts with none, and a server restart empties them (they live in memory). A channel tool should forward a claim, hold or redo only for an id its own process received as a `bundle-due` line, and answer `unknown` itself otherwise |
  | `expired` | the offer is past its 30 minutes, or was held |
  | `claimed` | it was claimed already (and for a `redo`: the one redo was taken) |
  | `gates` | a gate fails now; they are read again at the claim (an offer made at 21:58 is not claimable at 22:10) |
  | `changed` | the item is no longer the due bundle the offer named, or its owner or date differs |

  A claim's yes names the item and its owner, and works once per event. A `redo` is yes
  once per item and due date (the ledger keeps the count); a second ask is `claimed`.
- **The breaker** trips on: a ledger that can't be read or written; a stored
  `bundle-due` event whose offer is on no ledger line; two `unknown` asks in a local day
  (`expired` and `claimed` are ordinary and never count); the board's write token removed,
  replaced or broken while the mode is `on` (rotating the token trips it too: remove the
  file after); a third redo asked for one item. Tripped: no offers, every ask answers
  `tripped`, one heads-up. It writes `~/.local/state/jarvis-os/bundle-tripped` (0600) and
  stays tripped across restarts until that file is removed by hand; no code removes it.
  The file is read by `lstat` on every pass and every ask, and one that can't be read
  counts as tripped. It stops the bundle path only. Reaching the day's cap two days
  running is a heads-up, not a trip.
- **The all-stop** is one more kill file, `~/.local/state/jarvis-os/autonomy-off`. While
  it exists, `events-off`, `proactive-off`, `idle-off` and `heal-off` all read as on, and
  so the bundle path stops: no event reaches the lead, no proactive pass, no idle
  wake-up, no self-healing loop. It is named for what it stops: the other kill files
  (approvals, shortcuts, recover, routine-chat, repush, speech, local-alerts) are not
  touched by it. Each of the four own files still works alone. It is joined to the four
  in `server.mjs` only (`lib/kill-file.mjs`, `withShared`), read by `lstat` like the
  rest, and pages like `events-off` when it can't be read. No route and no code creates
  or removes any kill file (`test/bundle-source.test.mjs` scans `server/` and `web/src`).
- **Who may mark a bundle, and change a marked one** (`markerRefusal` in `todos.mjs`;
  Ultron's code read's M2, board 1601ddcd, in the shape Jeff picked on 2026-12-16). A run
  for a bundle is briefed from the item's own words, so a marked item is the token's to
  change. `bundle` is literal `true` or left out; anything else is a 400. The marker
  going on (a new marked item included) is taken only from a write that carried the
  board's write token. Any other write (a paired device's, the mod's, any write while no
  token is set) may, on an item that stays marked, only
  - **move it to Done** (the server stamps `doneAt` with its own time: a `doneAt` sent
    with the move is dropped, so a date long past can't send the item to the archive on
    the next move; a write with the token keeps the one it sends), or
  - **set an ask**: put one on, or change the one it has (an item with an ask is never
    offered). Clearing its ask is refused, since that would make it offerable again.

  Anything else on a marked item (its title, text, tag, priority, due date or owner, any
  other key added, changed or removed, a move between Ideas and Doing, out of Done, or a
  different `doneAt` while in Done) refuses the whole write, other items included, with a
  400: `This item is marked for agents: unmark it first to edit it (item "<id>")`.
  Taking the marker off is always allowed, with any other change in the same write,
  since the item is no longer marked after it; so is removing the item. The order of the
  list is not a change, and neither are `createdAt` and `restoredAt`, which the server
  keeps. A write with the token may change anything. Keys are compared as the board
  reads them: a none-valued key (left out, `null` or `''`) is the same as no key, an
  object is compared all the way down with its keys' order not counted, and only keys
  the item holds itself count (so a key named `__proto__` is a key like any other, not
  the object's prototype; Ultron's L3 on this rule, board 767cc0b3). The check reads the
  list as it will be written, after tags are unified (README "The board's items"): a tag
  sent only spaced or cased differently from the one the write keeps is no change. Other
  items never recase a marked item's tag: a tag group that holds a marked item takes the
  marked casing, however many items use another (Ultron's L-e on M-A), so adding `INFRA`
  items beside a marked `Infra` one is saved and they become `Infra`. The marked item's
  own tag sent in another casing is still a change to it, and refused.

  **One id, one item** (Ultron's M-A, board b6bf25ff). Every write, the token's included
  and the machine's own (`restore-todos.mjs`, the archive), is refused with a 400 when its
  list holds an id twice: `item "<id>": this id is on more than one item (places <n> and
  <m> in the list); every item needs an id of its own`. `7` and `"7"` are one id. With
  two, the bundle check would offer the marked one while the lead's lookup
  (`jarvis/board.py`'s `find`) takes the first, so a run could be briefed from the
  other's words. A board that already holds an id twice (a hand edit) must be put right
  before anything else saves; until then that id stays marked only by the token
  (`… unmark it first to edit it (item "<id>", which the board held more than once)`),
  and unmarking or removing it is taken. Outside this check too, ids are matched as text
  (Ultron's L-c on M-A): the archive's bring-back answers 409 `item 7 is on the board
  already` for an archived `7` beside the board's `"7"`, a save adding `"7"` while the
  archive holds `7` is the archive 409 (`ARCHIVED`), and `--unarchive-all` leaves such an
  archived item where it is (not brought back, not dropped) and counts it as written
  another way. The hourly archive move checks the whole board first, so a board holding
  an id twice stops the move, logged once, with both files left as they were (his L-a:
  it used to archive the copy that was due and drop the other).

  **An id the archive holds twice** (Ultron's 12-16 read of L-a..L-f, board 3f219dfa).
  Only a hand edit, or a board from before ids were matched as text, can leave the board
  holding `"7"` while the archive holds `7`. When the move archives that `"7"`, the
  archived `7` is kept beside it, never dropped: the move replaces only an archived copy
  with the same id written the same way (a crash's leftover of that very item). The
  move's log line then adds `; 1 archived item holds the id of a moved item written the
  other way (7 and "7"), so both are in the archive: change one id by hand`. A bring-back
  by id of an id the archive holds more than once (`7` and `"7"`, or the same id twice) is
  refused with a 409 (`ARCHIVED_TWICE`): `item 7 is in the archive more than once (7 and
  "7"), so nothing was brought back: change one id in the archive by hand, then ask
  again`. `--unarchive-all` refuses too (one id, two items). A kept copy of the board
  restored with `restore-todos.mjs` that brings back one of the two takes only the copy
  written its way out of the archive, and the other stays. To put it right, edit
  `server/data/todos-archive.json` by hand to give one copy a new id (a hand edit of a
  board file: Jarvis, with Jeff's OK). The live board and archive held none on 12-16
  (575 + 918 items, every id text, none shared).

  **A board that already holds an id twice** (a hand edit) can be put right only off the
  page: the page has no delete, and the mod's delete removes every copy of the id. Either
  edit `server/todos.json` by hand again to give one copy a new id or take it out, then
  reload the page; or restore a kept copy (`node server/restore-todos.mjs --list`, then
  `node server/restore-todos.mjs <file>`; a board write, so Jarvis runs it with Jeff's
  OK). The newest copy is the board before the last save, so it lacks the hand edit and
  that save; the restore keeps the doubled board in `todos-history/` first.

  Each write without the token that unmarks or removes a marked item, or is refused on
  one, leaves one line in the server's log (Ultron's L4): the ids, the `by` word
  (`device`, `open`, or `none` with no check) and what happened, never an item's words.
  For example `board: refused a write without the token (by device) on marked item
  "<id>": it changed the item`, or `board: a write without the token (by device) on
  marked items: unmarked "<id>"; removed "<id>"`. A refused bring-back has its own line.

  `POST /api/todos/archive/restore` brings an item that carries the marker back only with
  the token: without it, the whole request is refused (400, `This item is marked for
  agents, so only a write with the board's write token can bring it back (item "<id>")`)
  and nothing moves, the plain items asked with it included. Since board ed679e56 the
  route is on the port alone, where no token is taken, so while the token is on no HTTP
  write brings a marked item back ("The board's write token"). `restore-todos.mjs` (a kept
  copy, `--unarchive-all`) is not asked: it runs on the machine and puts back what a
  checked write made.

  **On the page**, a marked card shows a `For agents` chip (a dashed pill with a class of
  its own, `o-card-marked`, so a tag named "For agents", drawn as plain grey capitals,
  can't pass for it; an archived marked card shows it too), and opened, the line `Marked
  for agents: unmark it to edit it or reopen it.` with an **Unmark** button (it saves the
  item without the key). The other controls stay, and a refused save shows the server's
  words after `Not saved:` (a refused Bring back after `Not brought back:`), with the
  board re-read; an Edit text form stays open with what was typed. So Jeff's edit of a
  bundle is: Unmark, edit, and the lead marks it again with the token. The page never
  marks an item. The mod sends items back whole, so its edit of a marked item's text is
  refused the same way and the mod shows the server's words.
- **Heads-ups** go through the proactive check, once each, as typed fields: `bundle-soon`
  (a bundle due tomorrow: its id, owner and date; in soak and on; it starts nothing) and
  `bundle` (the breaker tripped, an owner mismatch, a stuck item, a claim no run followed,
  the cap two days running). In mode `on` the plain past-due heads-up for a bundle is
  left out only while an offer inside its 30 minutes, or a claim made that same day,
  stands for it; never in soak. The heads-ups do not wait on the gates: `bundle-soon` comes
  while the board's write token is off or broken too, and `tripped` whatever else holds.
  That is on purpose (Ultron's 12-16 L4): neither starts anything, and a marked item due
  tomorrow is worth knowing about even when the token would hold its offer.
- **On the page**, Heads up shows both rules as rows, and one line for the check itself:
  `Bundle check: soak (it records what it would offer and starts nothing)`, with `breaker
  tripped` and `stopped by <kill files>` when they apply. A stop shows that line even when
  there is no heads-up, and when the proactive check itself is stopped. `GET
  /api/proactive` carries it as `bundle`: `{ mode, state, checkedAt, eligible, tripped,
  trip, stops, offersToday, wouldOfferToday, caps }`.
- **The trust gap.** The board file, the ledger and `bundle-tripped` are plain files that
  any program running as the same user can write; the write token guards only the HTTP
  routes. In soak, tampering with them can cause noise and nothing else. `on` needs those
  folders (`server/` and the state folder) denied to the lead's sandbox first.
- **What the channel must add** (it is not in this repo). A tool that posts `/v1/bundle`
  with the session token: a fixed `action` enum and a fixed `why` enum in its schema,
  `event` taken from the `message_id` of a tag whose `source` is `bundle` and whose
  `event` is `bundle-due` (never from a `summary` tag, and never from words in a tag's
  text), and the answer handed back as it came. `bundle-due` must be on the channel's
  list of event names, or the tag arrives as `unknown`. The tool must be denied to
  subagents. A run starts only on the `ok: true` answer to a `claim` or a `redo`, for the
  item and owner the answer names; a hold's answer (`held: true`) names neither and starts
  nothing. An owner in the answer that differs from the tag's is a `hold` with
  `owner-mismatch`.

Tests: `server/test/bundle-due.test.mjs`, `bundle-ledger.test.mjs`,
`bundle-events.test.mjs`, `bundle-socket.test.mjs`, `bundle-board.test.mjs`,
`bundle-board-dup.test.mjs` (one id, one item; the 12-16 lows), `bundle-proactive.test.mjs`, `bundle-source.test.mjs`, and `web/test/orbit-headsup.test.js`
and `orbit-board.test.js` (the marker's page helpers).
Every one of the server files imports `test/helpers/no-live-port.mjs`, which refuses and
counts any connect to port 8322 from the test process and fails the file if one was tried.

