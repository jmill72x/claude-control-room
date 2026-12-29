### Always something ready: the builds that can start, under Up next (single-pane build 46; built 2026-12-24, off until its row in Switches is on)

The lead keeps a short list of the builds that could start at once, so a free slot never waits for an idea. A program on this machine writes the list on the ingest socket. The page shows it
under what comes next on the Overview's Now tab: "Ready to start: 4 builds. 2 wait on your yes." Each entry opens its board item and says by whose word it stands; one that waits on the owner
has **Yes, build it** and **Not now**. The idle wake-up's event names the first that could start. **This server lists, checks and tells. It starts nothing:** a start is the lead's, inside the gates he starts any run by.

**What a yes is.** Yes, build it says one thing: this build may start. It never approves a commit, a landing, a restart, a card or a release. Each of those is asked as ever, and the
message the lead reads says so. The yes is recorded only from the owner's tap on a paired device that may approve. Nothing on the socket can set it: no field of a call is read as one, and a body with any other key is refused.

**To turn it on:** **The ready list** in Switches, with a tap and Face ID, at once and with no restart. It starts off, and only that tap turns it on: no line of config does. While it is off the route answers 503,
the page shows nothing of it (nor its line in Try it once), the wake-up names nothing and no notification goes. What was listed stays on file and is there when it is on again. A tap still inside its ten seconds
when the list goes off is dropped, and nothing is sent. With it on and nothing ever added, the page still shows nothing. On another device that had the page open, the list comes within ten minutes, or when the page is loaded again.

**Its two folders** are `~/Projects/.worktrees` and `~/.local/state/jarvis/designs`, fixed in the code (`defaultFolders`). Config may name two others (`server/config.example.json`; read at a start):

```json
"ready": { "worktrees": "/absolute/path/to/worktrees", "designs": "/absolute/path/to/designs" }
```

With `"enabled": false` in the block, or with a folder that is missing from it or is no absolute path, the list can't be turned on at all: its row then says "Not set up on the Mac mini yet".

**The call,** for the program that keeps the list: `POST /api/ingest/ready` on the ingest socket ("What the ingest endpoints require"), never the TCP port. `Content-Type: application/json`, no proxy
header, 512 bytes at most, and exactly one of these bodies:

| Body | Means |
|---|---|
| `{ "do": "add", "id", "repo", "state", "worktree", "design" }`, with an optional `"after"` | Add an entry, or replace the one for the same board item |
| `{ "do": "drop", "id" }` | Take that item's entry off the list |
| `{ "do": "list" }` | Read the list. Changes nothing |

| Field | What it is |
|---|---|
| `id` | A board item's id. The item must be on the board and not done when the call comes. One entry an item |
| `repo` | The folder name of a repo in config's `toPush.repos` |
| `state` | `ready` (the wake-up may name it), `needs-yes` (it waits on the owner's tap) or `blocked` (listed, on hold) |
| `worktree` | A folder's name, not a path: letters, digits, dots and dashes, 40 at most. Looked up in the folder of worktrees (above). It may be missing: the page then says "No worktree yet" |
| `design` | A file's name, not a path: the same letters, 60 at most. Looked up in the folder of designs (above). An entry whose file is not there is listed and never named. The server keeps a SHA-256 of the file as it is at the add (`sha` in the entry): the entry is for that file, and no other of the same name |
| `after` | Another board item's id: the entry is named only once that item is done |

No title and no text of anyone's: the page takes an entry's title from the board it already has.

```sh
curl -s --unix-socket ~/.local/state/jarvis-os/ingest.sock -H 'Content-Type: application/json' \
  -d '{"do":"add","id":"aa46aa46-0000-4000-8000-000000000001","repo":"garden-app","state":"needs-yes","worktree":"shed-1","design":"plan-1.md"}' http://localhost/api/ingest/ready
```

| Answer | Body |
|---|---|
| 200 to an add | `{ "ok": true, "same", "replaced", "entry" }`. `same`: the call changed nothing, so one that got no answer may be repeated. `entry` is as in the list |
| 200 to a drop | `{ "ok": true, "dropped", "entries" }`. `dropped` is false when there was none; `entries` is how many remain |
| 200 to a list | `{ "ok": true, "max": 20, "start", "yes", "entries" }`. `start`: how many could start now. `yes`: how many wait on the owner |
| 400 | `{ "error" }` in fixed words that name the field and repeat nothing of the request: a body of another shape, or a repo this server doesn't list |
| 409 | An add for an item that is done or not on the board, an `after` that is not on the board, a 21st entry, or a file at its cap; a drop the list can't remember (below). Nothing changed |
| 403, 413, 415 | It came through a proxy; it was too long; it was not JSON |
| 500 | The file could not be written. Nothing changed; the same call may be sent again |
| 503 | The list is off on this server, or the board can't be read now, so nothing was added |

An entry in an answer has what was sent, `sha` (the design file's SHA-256 at the add, or null when it was not there or could not be read), `key` (new with every change), `addedAt`, `setAt`, and what the server found: `checks`
(`item`: `open`, `done`, `gone` or `unknown`; `ask`: true when the open item asks something of the owner; `worktree`: `there`, `missing` or `unknown`; `design`: `there`, `missing`, `changed` or `unknown`; `after`: null, `done`, `waits`, `gone` or `unknown`)
and `stands`: `start` (it could start now), `yes` (it waits on the owner), `held` (blocked) or `not-yet` (it counts as ready and something is in the way: a check, or his Not now). `yes` and `no` are null or `{ "at" }`, the owner's taps. `lifted` is next.

- **Twenty entries at most,** in a file of 24 KB at most (`server/data/ready.json`, 0600, gitignored), so a restart keeps the list. One that can't be read whole is set aside as `ready.json.damaged`
  and never stops the server. The calls write 30 lines an hour in the service log at most, then one that counts the rest.
- **An entry goes** when its item is done, when its caller drops it, or 14 days after it last changed. The page says how many left in the last day, and why.
- **Whose word made it ready is always said,** and the page claims no rule about what may start without the owner. "You said yes at 2:05 PM." is his tap. "Ready, by Jarvis's list." is the list's own `ready`.
  When the list says `ready` of an entry that was waiting on his yes (by replacing it, or by a drop and a new add: the server remembers), the entry carries `lifted`, and the page says
  "Jarvis marked this ready at 2:05 PM, not you. It had waited on your yes", with his Not now beside it if he had said that. That mark belongs to the item: it stays through another change of the entry and a hold, and only his own yes
  ends it while the entry is on the list. For an item that left the list (a drop, the 14 days, or done and opened again) the server remembers it for 14 days and marks a new add the same. So the list can be run either way, a yes on each build or none, and the page is true in both.
- **His Not now stays with the item until he says yes,** whatever the list does with the entry: another repo, worktree or design, a hold, a drop and a new add. An entry the list then calls `ready` says so, stands as `not-yet`
  and is never offered: "…and you had said Not now at 11:30 AM. So it is not offered to Jarvis." For him to say yes, the list says `needs-yes` again. Of the items that left the list, one he said Not now to is never pushed out
  of the server's memory by others (of the rest it keeps the last twenty); forty such items are remembered at most, and a drop that would make one more is refused with a 409.
- **His yes is for the build he saw:** it stays with an entry only while its repo, worktree and design file are the same, the file holds what it held when it was listed, and the entry is not blocked. A change to any of them, a hold
  or a drop ends it: the entry waits on him again, and `ready` said by the list after that is marked as the list's. A tap carries the entry's `key`, so one on an entry that changed since his page last looked is refused with the reason.
- **The design file is the one that was listed.** Its SHA-256 is taken at the add (a regular file only, no link followed, 2 MB at most) and looked at again for the page, at his tap, as the tap goes and for the wake-up.
  A file that reads otherwise is said as `changed` ("Its design file changed since it was listed"), is not offered, and takes no yes. A new add takes the file as it is then, with a new `key`, and ends a yes that was for the old one.
  A file over the size, or one that can't be read, can't be checked, so its entry is not offered either.
- **No yes without the file.** A yes is taken only while the design file is there and reads as it was listed. With no file, or a changed one, the row has no **Yes, build it** (Not now stays) and says
  "Its design file is not there, so you can't say yes until Jarvis lists it again"; a yes that reaches the server all the same is refused with the reason, and one whose file went or changed inside the ten seconds is dropped as it would go.
  A file that can't be read just then keeps the button, and the answer says to try again.
- **A row says what he should know before he says yes:** the repo, the worktree and the design file, and beside the buttons whatever is in the way (an item it comes after, an open question on the board item, no worktree yet).
- **A button that has just come, or was moved by something above it, takes no tap for a second.**
- **Undo for ten seconds.** After a tap nothing goes for ten seconds and **Undo** stands where the buttons were; Undo in that time sends nothing at all. Then the lead gets one chat message as the owner, in
  fixed words (`yesSay`, `noSay` in `server/lib/ready-note.mjs`), and the line in front of it says what it is and that it approves nothing. For a yes that line also tells the lead what to do first (`YES_CHECK`): "Before you start it, run `ready-build list`. Start only if the entry reads
  'could start now', and only from a design file whose SHA-256 is the `sha` in `ready-build list --json`." (`ready-build` is the lead's own program for the call above, kept outside this repo; "could start now" is its line for an entry that stands as `start`.) A yes is checked against the board and the design file as it is tapped and again as it goes: for an item that is no longer open, or a file that changed or is not there, nothing is
  sent. A tap that could not go within five minutes (the chat off, a restart) is dropped and the entry waits on him as before; one found on file at a start that is older than that, or dated ahead, is dropped unread, and so is one that a clock set back leaves dated ahead. A tap that took over five minutes to arrive is refused. Not now leaves the entry waiting, and Yes stays offered.
- **Plan the next five,** under the list, sends his own message in fixed words (`PLAN_SAY`) with the same ten seconds of Undo, once an hour at most. It asks for a plan to read. It starts and approves nothing.
- **What the wake-up names** (`readyWords` in `server/lib/proactive-text.mjs`): entries that count as ready (the list's `ready`, or `needs-yes` with his yes), whose item is open and asks nothing of the owner on a board read at that moment, whose design file is the one that was listed and whose
  `after` is done. Never one he said Not now to. The first of each repo, three at most, in the list's order, as the last line of the event: "Ready to start, by the ready list (2): item …, repo garden-app, worktree shed-1, design plan-1.md; item …, repo notes-site,
  no worktree yet, design plan-2.md (it had waited on the owner's yes). The ready list is a program's record, not the owner's OK for anything." A worktree's name is said only when its folder is there, and the words in brackets stand after one the
  list made ready by itself after it had waited on him. Ids and names in that one shape: no title, no word of the board. An entry that fails its shape is left out; a board
  that can't be read names none; the wake-up goes the same either way, and when it goes is unchanged.
- **One notification,** "Only 1 build is ready to start" or "No build is ready to start", when the builds that could start fall under two after there were two, and stay there ten minutes. None from 22:00 to 07:00
  (it waits for the morning), three a day at most, none for a list that was never fed. It sets no badge and opens the Overview, where the Agents panel is out, not [folded](a-shorter-overview.md), while the list is that low. **Tell me when few builds are ready** in Switches turns it off; the list stays.
- `GET` and `POST /api/ready` (`server/lib/ready-routes.mjs`; `{ do: "yes" | "no" | "undo", key, composedAt }` or `{ do: "plan" | "undo-plan", composedAt }`) have the bells' guards: a paired device with the owner's login, the page's own
  origin, 256 bytes, no Shortcut key. A yes takes a device that may approve (403 otherwise, in words the page shows); the rest take any paired device. The route adds, changes and drops no entry. Never in `/api/dashboard`.
- **To turn it off whole:** the same row in Switches. Code: `server/lib/ready.mjs`, `ready-note.mjs`, `ready-routes.mjs`, `ready` in `server/lib/chat-push.mjs`, `web/src/lib/orbit/ready.js`,
  `web/src/orbit/Ready.jsx`, `useReady.js`. Tests: `server/test/ready.test.mjs`, `proactive-idle-events.test.mjs`, `web/test/orbit-ready.test.js`.

