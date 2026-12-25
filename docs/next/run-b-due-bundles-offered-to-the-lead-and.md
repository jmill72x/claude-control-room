## 114. Run B: due bundles offered to the lead and claimed against a ledger, built in soak (board 2f194102, P2; built 2026-12-16 on `pepper/runb-1216`, off main 0a50b82; merged as main 05f95b4, then d5ba569 and fd800b0 (M2), all live in soak 12-16 per Jarvis's briefs; Ultron's M-A and lows on M2 merged as main 6dccb2e, live since 15:15 ET 12-16 per Jarvis's brief; his six lows on that (board 8c1485b0) merged as main defeac6, live with §115 since the 17:15 ET 12-16 restart (per Jarvis's brief); his three lows on those are §116; the mode ships as `soak`: it records and starts nothing, and Jeff decides the switch-on later)

Run B of the self-healing work. A board item marked `bundle: true`, with an owner and a
due date, is offered to the lead when it comes due; the lead may start a run for it only
after claiming the offer back against a ledger here and getting a yes. Built to the spec
(`~/.local/state/jarvis/designs/2026-12-16-run-b-spec.md`) as changed by Ultron's 12-16
rulings (`~/.local/state/jarvis/reports/ultron-run-b-spec-2026-12-16.md`), which win
wherever the two differ. README "Bundles" has the contract; this section has what was
built, what was chosen, and what is left.

**It never starts anything.** In every mode the server only makes an event, keeps a
ledger and answers yes or no. In soak, as shipped, it makes no event either, and every
claim, hold and redo answers `stopped` before anything is read, counted or written.

**What was built**

| Piece | Where | What |
|---|---|---|
| The check | `server/lib/bundle-due.mjs` | Eligibility, the gates, the pass (offers, the backlog guard, the caps), the asks (claim, hold, redo), the breaker, the heads-ups' hits, the past-due skip, the view and the start line. |
| The ledger | `server/lib/bundle-ledger.mjs` | `data/bundles.json`, 0600, temp file and rename, 30 days, every line checked; a file it can't read is never written over. |
| Lists and words | `server/lib/bundle-text.mjs` | `BUNDLE_MODE = 'soak'`, the five owners, the actions, the hold reasons, the seven no-words, the trips, the event's words. |
| The id rule | `server/lib/opaque-id.mjs` | `OPAQUE_ID`, `opaqueId`, `saidId`, moved out of `proactive-text.mjs` (which still exports them) so the bundle words can share them without an import cycle. |
| The event | `server/lib/events.mjs` | `bundleDue`, handed out once by `takeBundleDue()`; source `bundle`, type `bundle-due`, 30-minute life, counted toward no cap; `bundle` and `bundle-*` refused as socket source names, in config and at the post. |
| The claim | `server/lib/chat-socket.mjs` | `POST /v1/bundle` behind `requireHolder`; whether the session's streams wrote that offer's line (`bundleSent`, since the 12-16 code read) handed to the check; answers in fixed shapes; a bundle offer never folded into a replay's summary. |
| The marker | `server/todos.mjs`, `server/routes.mjs` | `bundle` is `true` or left out; the marker going on, and a marked item's owner changing, only by a write that carried the write token (`markerRefusal`); the PUT carries who the write is by. |
| The pass | `server/lib/proactive.mjs`, `lib/proactive-text.mjs` | The bundle step rides each proactive pass; rules `bundle-soon` and `bundle`; the past-due hit asks `skipDue`; the view carries `bundle`. |
| The all-stop | `server/lib/kill-file.mjs`, `server/server.mjs` | `autonomy-off`, joined to heal-off, events-off, proactive-off and idle-off in `server.mjs` only (`withShared`). |
| The wiring | `server/server.mjs` | The check made with no mode passed; the maker taken right after the events load; each holder of the events module handed only the call it uses; the start line. |
| The page | `web/src/lib/orbit/headsup.js`, `web/src/orbit/HeadsUp.jsx`, `orbit.css` | Rows for the two rules; one line with the mode, a tripped breaker and the kill files that are there, shown for a stop even with no heads-up. |

**Ultron's rulings, as built**

- **Claim transport (ruling 1).** No HTTP route. The claim is `POST /v1/bundle` on the
  channel's socket, behind `requireHolder`, with a fixed action set and a fixed `why`
  list; a yes only for an offer whose line the session's streams wrote (since the 12-16
  code read; first it was any event at or below `sentSeq`). The dashboard port
  answers 404 to every bundle path. The tool that calls it belongs to the jarvis-channel
  plugin and is not built here; README "Bundles" ends with its contract.
- **The fifth kill file (ruling 2)** is `autonomy-off`, OR'd into the four switches in
  `server.mjs` only. One reader. Loop 3's `.read()` gets a real file of either before an
  error of the other, so the all-stop reads as the owner's file. It pages like
  `events-off` when it can't be read, since it stops events too.
- **`BUNDLE_MODE` (ruling 3)** is a code constant, `soak`, with no environment or config
  override. `server.mjs` passes the check no mode; only tests pass one. The start line
  and the page say the mode. The switch-on commit changes the constant and its pin in
  `test/bundle-source.test.mjs` and `test/bundle-events.test.mjs`, and the start line's
  expectation in `test/bundle-due.test.mjs`: three test lines, not one.
- **The marker (ruling 4)** is `bundle: true`, strict. Eligibility tests `=== true`. The
  page and the mod never send it.
- **M1.** The past-due heads-up is never skipped in soak. In `on` it is skipped only
  while an offer inside its 30 minutes, or a claim made that same local day, stands for
  that item and due date: tighter than Ultron's 24 hours, because a claim is never older
  than its day and an offer never older than 30 minutes, so the 24-hour test was dead code.
- **M2 (trips 3, 6, 7).** Only `unknown` asks count, and two in a local day trip.
  `expired` and `claimed` never count. A second redo ask just gets `claimed`; the third
  trips. The cap reached two days running is a heads-up. Four offers of one item and due
  date with no claim make it `stuck`, never offered again, one heads-up. A `model` or
  `staged-branch` hold is offered again the next day at 07:00, not hourly.
- **M3.** The offer id is minted and its line written before the event is stored; the
  event's meta carries the id, and the claim finds the line by it. Offers and asks run
  through one queue. At a start, the newest 100 stored messages are checked for a bundle
  event whose offer is on no line (a trip).
- **M4.** Outside `on` every ask is `stopped`, first. In `on`, the stops, the breaker,
  the token, the hour and usage are read again at each claim and each first redo, and the
  board is re-read.
- **M5.** `markerRefusal` in `todos.mjs`, applied by `save()` (the PUT's path). With no
  token set, or no check at all, nobody can mark a bundle, which agrees with gate 3.
- **M6.** A claimed line still due on a later local day gets one heads-up, and its
  past-due heads-up comes back. `closed` is defined (the item is no longer a due bundle
  with that owner and date; `done` or `changed`). A claimed item and due date is never
  offered again, closed or not.
- **L1** marker validated in `todos.mjs` (the `board.py` half is the jarvis repo's).
  **L2** the file is named for its scope. **L3** `takeBundleDue` once, the maker off the
  shared object, each holder handed one call, a source test. **L4** stored uncounted.
  **L5** `OPAQUE_ID`, both shapes. **L6** an unclaimed offer is `held`, why `unclaimed`,
  with a re-offer time. **L7** `bundle-tripped` by `lstat` on each pass and each ask,
  unreadable counts as tripped. **L8** pinned in `test/bundle-events.test.mjs`. **L9** is
  Jarvis's (the style keys on the tag's `source` and `event`); the server's half is that
  a bundle offer is never inside a summary.

**Choices to defend**

- **Trip 4 is gone** (no token on a socket ask), and **trip 5 reads the token's own
  tellings** (`token-changed`, `token-off`, `token-broken`, and the two found at a start)
  rather than polling the token: `server.mjs` hands each to `bundles.noteToken`.
- **Gate 3 holds in soak too**, so soak records nothing while the write token is off.
  That is today's state: the token is dormant and no item is marked. Soak's log then
  says `bundle (soak): N due, held (token-off)` once a spell, which is what `on` would do.
- **Soak writes one `would-offer` line per item and due date**, under the 3-a-day and
  6-a-day guards, and never re-offers, holds or marks an item stuck: those would need
  heads-ups that soak may not send.
- **A redo on an event that was never claimed is `expired`**, and a claim of a line that
  was claimed and later closed is `claimed`. Neither counts toward a trip.
- **A claim refused as `changed` ends that offer** (`held`, why `changed`); the next pass
  offers the item anew if it is still a due bundle, and that counts toward its four.
- **An offer whose event could not be made** is `held`, why `not-sent`, and the pass
  stops there; it counts toward the day's six.
- **`restore-todos.mjs` and the archive are not asked for the token** when they put a
  marked item back: they are file-level writers inside the trust gap already, and a
  restore that refused marked items would be a restore that fails.
- **The page shows the stop even when the proactive check itself is stopped** (status
  `killed`), with no rows: before this the section vanished, so the all-stop was invisible.
- **The tripped file's contents are for a person** (`{"why","at"}`); the server never
  reads them back, only whether the file is there, so after a restart the heads-up says
  "tripped" without the reason. Reading it back would mean trusting a same-user file.

**Known lows, not fixed here**

- In `on`, an item re-offered after its offer went unclaimed has its past-due heads-up
  skipped and then told again each time (up to four offers a due date), because a
  skipped hit is forgotten by the proactive check. Bounded by the heads-ups' 8 a day.
- M5 names the marker and the owner. A paired device can still change a marked item's
  `due`, lane or `ask`, which can make it eligible sooner or later. For Ultron: whether
  `due` on a marked item should need the token too (the page edits due dates).
- A claim of an offer whose line this session's streams never wrote counts as `unknown`.
  A channel that claimed between its hello and its first stream would count one, and so
  would a new channel process, or any claim after a server restart (the set lives in memory), claiming an offer sent before it; two in a day
  trip.
- The second `requireHolder` in `/v1/bundle` (after the body is read) has no test: it
  guards a race that needs a hello between two awaits.
- The bundle check's `state` on the page is from the last pass; while the proactive
  check is stopped it goes stale (the stops and the breaker are read live).

**What is left, and whose**

1. **The channel tool** (jarvis repo, Jarvis's release; Ultron re-vets): the tool that
   posts `/v1/bundle`, `bundle-due` in `EVENT_NAMES`, denied to subagents with a test,
   place 1 of the style. Contract: README "Bundles", last bullet.
2. **`board.py` and `board-write`** (jarvis repo, Vision): accept `bundle: true` strictly
   and `owner` in a changes file (Ultron's L1).
3. **The board token on** (aa514741, 1313b257, 8067672f), then Jeff makes the file.
4. **Sandbox trial rows** for `server/todos.json`, `server/data/bundles.json`,
   `bundle-tripped` and `autonomy-off` (write, rename-over, unlink all refused): 8067672f.
5. **Check the live board for stray `bundle` keys** before switch-on (none on 12-16:
   no item carried `bundle` or `owner`, per Ultron's read).
6. **Markers, owners and dates on the board** (Jarvis, with Jeff), soak days, then Jeff's
   switch-on commit, which Ultron reads.
7. **Go-live of this branch:** one Control Room restart (Jeff, at a gap) and one web
   build. Either order: an older page drops the two new rules' rows, and an older server
   sends no `bundle`.

**After the restart, check**

- The log has `bundle: soak: a pass logs and records what it would offer, makes no event,
  and every claim answers stopped`.
- No `bundle:` line says tripped, and `~/.local/state/jarvis-os/bundle-tripped` is absent.
- `GET /api/proactive` (a paired device) carries `bundle` with `mode: "soak"`.
- `server/data/bundles.json` does not exist until a marked item is due with the token on.

**Verified (2026-12-16)**

- `cd server && npm test`: 2788 pass, 0 fail (2707 before this branch; 81 new tests in
  seven `test/bundle-*.test.mjs` files, and changed pins in nine older files), in the
  local time zone, under `TZ=Asia/Tokyo` and under `umask 077`.
- `cd web && npm test`: 466 pass, 0 fail (464 before), in both time zones. The page
  built to a scratch folder; the live `web/dist` was not touched.
- Mutation check, in a scratch copy: 236 single changes to the new code and its wiring
  (eligibility, each gate, the caps, each ask, each trip, the ledger's line checks and
  file handling, the event's maker and names, the socket route's checks, the marker rule,
  the pass, `server.mjs`'s wiring, the page's line). 234 were caught. Two survive, each
  because a second check does the same job: taking `sentSeq` from the body (the body's
  field check refuses a `sentSeq` field first), and letting `/v1/bundle` past the first
  holder check (the second one, after the body is read, still answers 409).
- The guard: each `test/bundle-*.test.mjs` imports `test/helpers/no-live-port.mjs`, which
  refuses and counts any connect to port 8322 and fails the file if one was tried; its
  own test proves it catches `net.connect` and `fetch`.
- No hidden or direction characters in the touched files (a scan); `oxlint` adds no
  warning on them.
- **Not verified.** `server.mjs` can't run in a test: its wiring is held by source tests,
  a syntax check and an import check. The channel tool does not exist yet, so no real
  claim has crossed a real channel, and no real board carried a marker when this was
  built. How the Chat and Feed
  tabs draw a stored `bundle-due` event is unseen (soak stores none). The page's bundle
  line and rows were checked in headless Chrome only (220 checks on a scratch server
  with an invented `/api/proactive` answer: 360, 390, 440, 820 and 1440 px, light and
  dark; no sideways scroll, no policy violation, no page error); Safari on the iPad and
  iPhone is Jeff's.
  `board-write` sending `bundle` was not run (the fence refuses it to an agent).

**Ultron's 12-16 code read of the merged branch (board 1601ddcd; fixed 2026-12-16 on
`pepper/runb-m1-1216`, off main 05f95b4; merged as main d5ba569, live in soak 12-16)**

- **M1, fixed.** A hold's yes was `{ ok: true, item, owner, redo: false }`, the same
  shape as a claim's yes. It is now `{ ok: true, held: true }`, with no item or owner, in
  `bundle-due.mjs`; and the socket route answers a `hold` only in that shape, whatever
  the module hands back, and passes a claim's or redo's yes only when it names an item
  and an owner as strings. README "Bundles": a run starts only on the `ok: true` answer
  to a `claim` or a `redo`.
- **M2, built later the same day in Jeff's shape (a), below.** Not in that branch.
- **L1, fixed.** `sentSeq` also moves past lines a stream passes over unsent (a channel
  without the `events` capability, an event past its life, a stream's `after`). Each
  session now keeps `bundleSent`, the ids of the bundle offer lines its streams wrote
  (added only when the write went into the stream and did not cut it), and the module
  is handed `sent: true` only for one of those; it no longer reads seqs. A hello again
  from the holder, proven by its token, keeps the set; any other hello starts empty. The
  set grows by at most the day's six offers, so it has no cap. `sentSeq` still bounds
  acks, unchanged.
- **L2, fixed.** The held reasons now say `the kill file idle-off, or the all-stop
  autonomy-off, is there` and `the kill switch is on (the heal-off file, or autonomy-off,
  is there)`. The source test that allowed only `proactive.mjs` to name `autonomy-off`
  in words now allows `heal.mjs` too.
- **L3, fixed.** In `on`, the pass tidies the ledger (stale offers held, lines closed)
  only after every gate passes, so a stopped, tripped or held pass writes nothing.
- **L4, said, not gated (my pick).** `bundle-soon` and `tripped` heads-ups don't wait on
  the token: README "Bundles" says so. Gating `bundle-soon` would need an async token
  read inside `hits()`, which the proactive pass calls synchronously, for a heads-up
  that starts nothing and tells the owner something true.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2790 tests: 2718 pass,
  72 fail, all 72 in 14 files this branch does not touch (pairing files, passkey and
  machine asks, revokes, the Feed, speech, HEIC, recover, shortcuts, agent stop, two
  health and heal-route tests), refused by the sandbox (`EPERM: operation not permitted,
  mkdtemp '/tmp/…'`, `spawn EPERM`); the same tests fail the same way on a copy of main
  05f95b4. Outside the sandbox, Jarvis ran the full suite on 12-16 (`cd server && npm test`): 2790/2790. The touched areas (`bundle-*`,
  `chat-socket`, `heal*`, `proactive*`: 481 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`, but for the same two sandbox refusals. `cd web
  && npm test`: 466 pass. Mutation check in a scratch copy: 23 single changes (each
  fix undone or bent, the hold shape at both ends, `sent` strict and defaulted, the
  set's keep and drop rules, the tidy's place, both words, two source pins), all caught.
  Not covered: a line added to `bundleSent` and then lost when a later write cuts the
  stream (the cut needs a stalled reader; the line is replayed on the next stream).

**M2 of the code read, in Jeff's shape (a) (board 1601ddcd; built 2026-12-16 on
`pepper/runb-m2-1216`, off main d5ba569; merged as main fd800b0, live since about 14:05
ET on 12-16, per Jarvis's brief; Ultron's read of it is the next block)**

The finding: the marker rule took the token only for the marker going on and an owner
change, so a paired session (any paired device's browser) could rewrite a marked item's
text, due date or ask, move it out of Done, or bring a marked item back from the archive,
and a run is briefed from the item's text. Jeff picked (a) on 12-16 ("and a").

- **The rule now** (`markerRefusal` in `todos.mjs`; README "Bundles", "Who may mark a
  bundle"): without the token, a write may on an item that stays marked only move it to
  Done or set an ask (put on or changed, never cleared); taking the marker off is always
  allowed, with any other change in the same write, and so is removing the item. Every
  other change, alone or with others, refuses the whole write with a 400 whose words
  start `This item is marked for agents: unmark it first to edit it`. Keys are compared
  as the board reads them (left out, null and '' are all none; an object is compared all
  the way down, its keys' order not counted); `createdAt` and `restoredAt` are the
  server's and not compared; a `doneAt` is compared only for an item in Done before and
  after. The owner's own refusal is gone: an owner change is one of "every other change".
- **The archive restore** (`unarchive(ids, { by })`, the route hands its `by` on): an
  item that carries the marker comes back only with the token, and a request naming it
  with plain items is refused as a whole (400, `This item is marked for agents, so only a
  write with the board's write token can bring it back`). No word on who it is by is the
  strict side, as for `save()`. `restore-todos.mjs` is still not asked.
- **The page** (`web/src/orbit/Board.jsx`, `lib/orbit/board.js`: `isMarked`,
  `withoutMarker`, `MARKED_NOTE`): a marked card shows a `For agents` chip and, opened,
  `Marked for agents: unmark it to edit it or reopen it.` with an Unmark button. Without
  that button "unmark it first" would have no way to do it on the page (the page never
  had a marker control). The other controls stay; a refusal shows after `Not saved:`
  through the page's existing error line (`useBoard.js`, unchanged), and the board is
  re-read. **Needs a web rebuild** (`cd web && npm run build`) to reach the page; the
  server half needs a restart.
- **Picks of mine, open to Ultron:** removing a marked item without the token is allowed
  (the item is not marked after the write, as with unmark plus edit; a removal stops
  things); changing an existing ask's words is allowed (any ask keeps the item from being
  offered); a marked Done item may be given an ask. The refusal names the first marked
  item it meets, by id; the page says "This item".
- **Tests:** `server/test/bundle-board.test.mjs` (11 tests: 27 refused and 17 allowed
  shapes of `markerRefusal` for eight non-token words and the token; the page's
  whole-board PUT over HTTP by a paired device with the token on, by anyone with no token
  file and with no check, each refused kind checked to leave the board as it was; the
  archive restore alone and mixed, three ways, and by the token; the store's `unarchive`
  with no word), `board-token.test.mjs` (the route pins: both write routes keep `by`, the
  restore hands it on), `web/test/orbit-board.test.js` (the marker helpers). There is no
  per-item write route: the PUT and the restore are the only two board writes.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2793: 2721 pass, 72 fail,
  the same 72 in the same 14 untouched files as the code-read run (`EPERM: operation not
  permitted, mkdtemp '/tmp/…'`, `spawn EPERM`). The board, bundle, todos and routes files
  (328 tests) pass in local time, under `TZ=Asia/Tokyo` and under `umask 077`. `cd web &&
  npm test`: 467 pass. Mutation check in a scratch copy: 26 single changes (each rule
  dropped or loosened, the three server-kept keys, none and deep equality, the restore's
  check, its default, the route's hand-off, the page's two helpers), all caught. The
  page built to a scratch `--outDir`; the page's own requests (its If-Match and Origin)
  against a scratch server on 8397 with that build: priority, Edit text, Clear due,
  Start it and Reopen refused with the words, a plain item beside it taken, Unmark taken
  and the edit after it taken, Bring back refused with the words.
- **Not verified:** the card itself in a browser. Headless Chrome would not start in the
  sandbox (`Failed to create a ProcessSingleton for your profile directory`, after
  `sandbox_extension_issue_file_to_process failed … (Operation not permitted)`), so the
  chip, the note, the Unmark button's layout at phone width and both themes are unseen;
  the scratch kit (`serve.mjs`, `check.mjs`: 5 passes at 390-1440 px, light and dark) is
  ready to run outside it. Safari on the iPad and iPhone is Jeff's.

**Ultron's 12-16 read of the marker rule: M-A and the cheap lows (boards b6bf25ff and
767cc0b3; built 2026-12-16 on `pepper/dup-id-1216`, off main fd800b0; merged as main
6dccb2e, live since 15:15 ET 12-16 per Jarvis's brief)**

The finding (M-A): nothing refused two items with one id. The marker check skips
unmarked items, so a write without the token of `[X' (id X, unmarked, other words), X
(unchanged, marked)]` was taken; the bundle check reads only marked items, so it would
offer X, and the lead's lookup (`jarvis/board.py` `find`) takes the first match, so the
run would be briefed from X' words. A dated check, read-only, on 2026-12-16 before the
change (counts as of then, not now): the live board held 862 items, its archive 617 and
the kept copies 21, none with an id twice, as text or otherwise, and no item carried the
marker, so nothing live was refused by it then. Re-check before relying on it.

- **M-A, fixed.** `validate()` in `todos.mjs` refuses any write whose list holds an id
  twice, from every writer (the token's PUT, `restore-todos.mjs`, the archive move and
  bring-back), with a 400: `item "<id>": this id is on more than one item (places <n>
  and <m> in the list); every item needs an id of its own`. Ids are compared as text, so
  `7` and `"7"` are one id (my pick: `board.py`'s prefix match reads ids as text; every
  live id is text). `markerRefusal` treats an id the previous board held twice strictly:
  that id may be unmarked or removed, never kept marked, without the token (words end
  `(item "<id>", which the board held more than once)`). The archive's bring-back,
  single or `--unarchive-all`, is refused by the same check when it would put a second
  copy on the board (only possible as `7` beside `"7"`: an id on the board as the same
  value is the existing 409), and nothing moves in either file.
- **L1, done.** A marked item a write without the token moves into Done gets the
  server's `doneAt`; a sent one is dropped (`markedIntoDone`). The token's is kept.
- **L2, done (run on the unified list).** The marker check reads `unifyTags(todos)`, the
  list as written. A spaced or recased tag the write turns back is no longer refused.
  (A write whose other items would recase a marked item's tag was refused here; since
  L-e below, the marked casing wins and such a write is saved.)
- **L3, done.** Keys are read only when the item holds them itself (`Object.hasOwn`), in
  `sameValue` and `markedChange`: a sent `"__proto__": {}` used to compare equal to the
  missing key's prototype. README says "none-valued".
- **L4, done.** One log line per write without the token that unmarks, removes or is
  refused on a marked item, and per refused bring-back: ids, the `by` word (`device`,
  `open`, `none`; anything else `unknown`), and the outcome, never the words
  (`markerNote`).
- **L5, done.** The chip is `o-card-marked`, a dashed pill (`--heading` border and
  words, tokens only, so dark mode follows); a tag stays `o-card-tag`.
- **L6, half.** The archive's chip is done (an archived marked card shows `For agents`,
  so a refused Bring back is foreseen). The Unmark confirm is left: it is a design
  choice (a confirm sheet on the iPad) for Jeff, not a one-liner.
- **L7, done.** The live fact "No real board carries a marker yet" is gone from this
  section.
- **L8, done.** `server/test/bundle-board-dup.test.mjs` (12 tests and the port guard),
  added to `bundle-source`'s pinned list; `web/test/orbit-board.test.js` (the chip's
  class on both cards).
- **L4's ids in the log** are quoted, cut to 64 characters, and anything outside
  printable ASCII is written `\uXXXX`, so an id can't break or disguise the line.
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2807: 2735 pass, 72 fail,
  all in the same 14 untouched files as before (`EPERM … mkdtemp '/tmp/…'`, `spawn
  EPERM`); `oxlint` is clean on the touched code files. The board,
  bundle, todos and routes files (18 files, 342 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`. `cd web && npm test`: 468 pass. The page built
  to a scratch `--outDir` (the chip's rule is in the built CSS). Mutation check in a
  scratch copy: 29 single changes, 28 caught; the one left (L1 without its "entering
  Done" test) is equivalent, since `stampDone` drops a `doneAt` outside Done anyway.
- **Verified outside the sandbox (Jarvis, 12-16):** `cd server && npm test` 2807/2807,
  `cd web && npm test` 468/468.
- **Not verified:** the chip in a browser (same sandbox limit as M2).

**Ultron's 12-16 lows on M-A (board 8c1485b0; built 2026-12-16 on
`pepper/dupid-lows-1216`, off main 6dccb2e; merged as main defeac6, live since the 17:15
ET 12-16 restart with §115, per Jarvis's brief; no web rebuild was needed)**

- **L-a, fixed.** The archive move ran `validate()` only on what stayed, after picking by
  id, so on a hand-edited board with an id twice (one copy due, one not) it archived the
  due copy and silently dropped the other from the board. It now validates the whole
  board before picking anything, so such a board stops the move with the 400's words
  (`… this id is on more than one item …`), logged once per failing spell by the sweeper,
  and both files stay as they were. It now refuses even when nothing is due.
- **L-b, fixed.** `pickItems` (`server/lib/bundle-due.mjs`) skips every bundle whose id
  the board holds more than once (`twiceIds`: text, every item counted, marked or not),
  so it is not offered, the claim's re-check answers `changed`, the tidy closes a
  claimed or held line for it, and no heads-up names it. A pass logs `bundle: item <id>
  is on the board more than once, so not offered: …` once per change of that set,
  whatever the gates say. The old "first copy wins" is gone.
- **L-c, fixed throughout `todos.mjs`.** One helper, `idText` (exported; text for a
  string or finite number, else null), is how every id is matched: `boardById`,
  `markerCheck`, `markerLeaves`, `markedIntoDone`, `stampDone`, `stampCreated`,
  `carryRestored`, `checkClock`, the archive's id summary, the save's archive check, the
  move, `unarchive`, `unarchiveAll` and the pinned restore's `lacking` count. So a bring-
  back of an archived `7` beside the board's `"7"` is now the 409 `item 7 is on the board
  already` (was the 400 duplicate), asking for `"7"` finds an archived `7`, and a save
  adding `"7"` while the archive holds `7` is the archive 409 (`ARCHIVED`). My pick for
  `unarchiveAll`: an archived item whose id the board holds written the other way is
  neither brought back nor dropped; it stays in the archive, counted as `clashing`, and
  `restore-todos.mjs --unarchive-all` says so. Only a leftover with the very same id
  leaves the archive, as before. Two archive copies with `7` and `"7"` both still come
  back and so refuse the whole write (one id, one item) rather than one being dropped.
- **L-d, fixed.** `logId` is `String(JSON.stringify(id))`, so an item with no id logs
  `undefined`; `markerLeaves` now walks the previous board itself, so a hand-edited
  marked item with no id that a write removes is logged as `removed undefined` (it was
  the throw's trigger). The log line after the rename sits in a `try`: a failing log can
  no longer answer 500 for a write that landed.
- **L-e, done in `unifyTags` (the preferred way).** A tag group that holds a marked item
  (`bundle: true`) takes the marked items' casing (their majority, ties to the first),
  so other items join it and a write adding `INFRA` items beside a marked `Infra` one is
  saved instead of refused with "unmark it first". The marked item's own tag sent in
  another casing is still refused as a change. A token write that marks an item in a new
  casing recases its group to it (the token may change anything).
- **L-f, done.** The M-A block's counts above are a dated check; the outside-sandbox
  totals are in; README "One id, one item" has the recovery line for a board that
  already holds an id twice (hand edit, or a kept copy with `restore-todos.mjs`; the
  page has no delete and the mod's delete removes both copies).
- **Verified (in the OS sandbox):** `cd server && npm test` ran 2812 (5 new tests): 2740
  pass, 72 fail, the same 72 in the same 14 untouched files that fail on a `git archive`
  copy of main 6dccb2e there (`EPERM`, and heal-routes' group-writable temp folder). The
  board, bundle, todos and routes files (18 files, 347 tests) pass in local time, under
  `TZ=Asia/Tokyo` and under `umask 077`. `restore-todos.mjs
  --unarchive-all` run on an invented board in a scratch copy printed the clash words
  and left the clashing item in the archive. Mutation check in a scratch copy: 29 rows
  (2 baselines), 26 of 27 mutants caught; the one left (the move's stay filter by raw
  id) is equivalent once the whole board has passed `validate()`.
- **Dated check, 2026-12-16 (read-only, on scratch copies of the live board and
  archive):** 864 board items and 619 archived, every id text, none twice, none shared
  between the files under either spelling, no item marked; this branch's archive move
  over the copies validated the whole board and took nothing. So nothing live changes
  at the restart; re-check before relying on it later.
- **Verified outside the sandbox (Jarvis, 12-16):** `cd server && npm test` on
  `pepper/dupid-lows-1216`, 2812/2812.
- **Two holes Ultron found in this block** (the move dropping an archived copy written
  the other way, and a bring-back by id collapsing `7` and `"7"`) are fixed in §116.

