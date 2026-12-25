### The board's write token (board aa307679; built 2026-12-02, dormant until its file exists; acks, events and the strip's chip added the same day, boards 3ad5dadb and e5e837ed; the token moved to the board's socket 2026-12-22, board ed679e56)

The revision check stops a writer from undoing another's write. It does not say who may
write at all: the port is on loopback, so any program on the machine can PUT the board,
and a sandboxed command still reaches loopback. The write token closes that: while it is
on, the port takes a write only from the page on a paired device, and the token's writer
writes on a Unix socket no sandboxed command can connect to. It is
**dormant by default**: with no token file, every write is taken exactly as before, on
the port and on the socket, and nothing below applies.

The file is `~/.local/state/jarvis-os/board-token`, beside the server's sockets. The
environment variable `JARVIS_OS_BOARD_TOKEN` names another path, for a scratch server
started from a shell only. **A server launchd started ignores it** (Ultron's 12-15 M2 on
board 1313b257; `boardTokenPathFor` in `server/lib/board-token.mjs`): a variable naming a
path with no file there would switch the token off with no sign, and under launchd a
variable can come from outside the plist (`launchctl setenv` sets one for every job
started after it). Such a start logs `board: JARVIS_OS_BOARD_TOKEN is set, and ignored
because launchd started this server: the write token is read from its own path` (never
the value) and reads the file above. Launchd's start is a process whose parent is
launchd (the plist's `launchd-exec` wrapper execs node) or one carrying a job's
`XPC_SERVICE_NAME` (a Terminal shell carries `0`). The variable is set aside only for
**this server's own job** (board a56680f6, Ultron's 12-17 L1): its `XPC_SERVICE_NAME`
must be the label of config's heal `self` target (`heal.targets`, the one listing
`restart-control-room`; the same label loop 3 checks). A start that looks like launchd's
but carries another label or none (a scratch server started from an app that sets its
own `XPC_SERVICE_NAME`, a shell under some other launchd job, or one orphaned to launchd)
would otherwise read the live token and write or remove its live marker, so with the
variable set it **stops** at once, before it listens or touches anything else, with
`board: JARVIS_OS_BOARD_TOKEN is set and this start looks like launchd's, but not like
this server's own job (…): the server stops rather than read the live write token file
and its marker` and exit status 78. With no `self` target in config, a launchd start
with the variable set stops too (launchd's KeepAlive then starts it again and again, each
time with that line): either unset the variable or add the target.
**The board has two ways in, and while the file exists each takes one kind of writer**
(board ed679e56, built 2026-12-22; `check` and `checkSocket` in
`server/lib/board-token.mjs`, `createBoardRoute` and `createSocketBoard` in
`server/routes.mjs`):

- **The board's socket takes the token, and only the token.** The socket is the
  ingest's, `~/.local/state/jarvis-os/ingest.sock` (0600 in a 0700 folder; "What the
  ingest endpoints require"), and it serves `GET /api/todos` and `PUT /api/todos` beside
  the ingest routes.
  A script on this machine (the lead's write tool) sends its write there with the token
  in the `X-Board-Token` header. A sandboxed command cannot connect to a Unix socket
  outside its own folders, so the place the token is compared is a place a guess cannot
  be sent. A cookie counts for nothing there: a write with no token is a 403 whoever it
  claims to be.
- **The TCP port takes the page on a paired device, and no token at all.** The chat's own
  rule (a paired device's cookie, and the owner's tailnet login when `chat.login` is
  set), which a tap on the Board tab already carries. **Any request on the port that
  carries `X-Board-Token` is refused, 403, before its route and without the token being
  compared**: a read, a write, a page, the chat, anything (`createTokenOnTcpGuard`, the
  first thing `server.mjs` does after the Host check). The right token and a wrong one
  get the same answer, so the port a sandboxed command can still reach says nothing
  about a guess. With the chat off no device is paired, and only the token writes, on the
  socket.

Which rule judges a write is fixed by which listener's handler ran: `createHandler` (the
port) is made with `check`, `createIngestHandler` (the socket) with `checkSocket`, and no
header, path, query or body field is asked. Behind the rule both run the same route, so
the origin and content-type rules, the 1 MiB cap, `If-Match`, the `ETag` and the 409s are
written once and are the same on both (415, 428, 409, 413).

What each refusal says, all **403** with nothing written: on the port, `while the board's
write token is on, this port takes a board write only from a paired device; the write
token itself is taken on the board's socket` for a write with no token and no device,
and `this port takes no write token, and the one sent was not compared: the write token
is taken on the board's socket only` for anything that carried one; on the socket,
`while the board's write token is on, the board's socket takes a write only with the
write token` for a write with none, and `the write token is wrong` for a header that
doesn't match. Each ends with where to read more, and each holds the words "write
token", which is what the Claude Code pane looks for before it stops writing. Reads
stay open on both: `GET /api/todos` on the socket and the port, `GET /api/todos/archive`
and `/api/dashboard` on the port, with no token (and on the port, with none sent). The
check comes before the origin, content-type and revision rules.

**The socket serves the board's read and write and nothing else of the board.**
`POST /api/todos/archive/restore`, `POST /api/acks` and `DELETE /api/acks/<key>` are on
the port only (404 on the socket), so while the token is on they are a paired device's
alone and no token makes one. One thing follows: an archived item that carries the
bundle marker comes back only by a write with the token ("Bundles"), and no route makes
such a write now, so with the token on it stays in the archive until the socket serves
the bring-back too (not built; NEXT §148).

**The socket refuses a request that carries a proxy's header** (`Forwarded`, `Via`,
`X-Forwarded-For`, a tailnet or tunnel header: the list in `server/lib/proxy-headers.mjs`),
read or write, 403 with the connection closed, before the token is looked at: nothing
that came through a proxy is a program on this machine talking to the socket. The log
names the header, never its value. And **nothing on the port reads the socket's state**:
a socket that failed to start or was lost leaves the port exactly as strict (the token's
writer then cannot write until the socket is back; it never falls back to the port
while the file exists).

**Every answer to a write the check took says how, in `X-Board-Write-By`** (Ultron's
12-15 pre-review of board 1313b257): `token` (the right token was sent, on the socket),
`device` (the page on a paired device, on the port) or `open` (no token file, so the
write was taken as before, on either). Never `device` on the socket, never `token` on
the port. It is on the 200 and on every later refusal of the same write (a 409, a 400, a
415, a 413, a cross-origin 403), on the board's write on both listeners and on the
port's bring-back and ack routes; the token's own refusals (its 403 and 503) and a read
carry none, and the value is the check's own word, never anything the request sent. A
writer that sent the token and got `open` back knows the token is off on the server (no
file, or the file somewhere else) although it read one: the lead's write tool is to warn
on that. A server from before this change sends no header at all.

**Acknowledgements stand behind the port's check** (board 3ad5dadb, Ultron's M2 on the
token). An ack quiets a live alert's push, so it is no more any local program's to make
than a board write. While the file exists, `POST /api/acks` and `DELETE /api/acks/<key>`
are taken only from the page on a paired device, and anything else gets a 403 (`while
the board's write token is on, an acknowledgement is taken only from a paired device`;
one that carries a token gets the port's answer for any token).
`GET /api/acks` stays open. The check is the first thing either route does: before the
origin rule, before the limit of 10 acks a minute counts the request (so refused ones can
never use up the minute and lock the page out), and before the body is read. With no
file, both routes answer exactly as they did before: the dormant test compares twelve
answers with a server that has no check at all.

The file must be a regular file of the server's own user, mode `0600` (no group or world
bits), with one name (no hard link), holding one line of 32 to 512 printable ASCII
characters with no spaces; a line break at its end is not part of the token. A file that
is there but breaks one of those rules (a link, a second name, another owner, readable by
others, empty, too short) is **never read as
"no file"**: the token was meant to be on, so **every write on the socket gets 503**
(`the board's write token file can't be used`), with a token or without, until the file
is fixed or removed, and the port stays as strict as with the token on: a request that
carries a token is refused uncompared, and only a
paired device's write still goes through. A second name counts because a hard link is the
same token readable at a path nothing guards: the one path is all the sandbox and the
agent fence keep hands off. The server looks at the file on every board write and every
ack, and once a minute for the health strip, so making it switches the token on,
replacing it changes the token, and removing it switches the token off, each with no
restart, and each is noticed within a minute even when no write comes.

The token itself never reaches a log line, an answer, an error or an event. The server
keeps only its SHA-256, in memory (the last one stays while the server runs, so a
replaced token can be told from the same one read again), and compares digests in
constant time. What the log gets (`server/lib/board-token.mjs`):

- one `board:` line for the mode at the start and at each change: `no write token file
  (…), so board writes are open, as before`, `writes need the write token (…) or a
  paired device`, `the write token file (…) can't be used: <why>. Until it is fixed or
  removed, every write on the board's socket is refused, with a token or without; only
  the page on a paired device can write`, `the write token file (…) is gone, so board
  writes are open again`;
- `board: the write token changed (…): a write with the token it held before is refused
  from now on`, when the file holds a token other than the last one this server read
  (through a spell with no file, or an unusable one, too);
- one line for the first refused write of each route and reason, such as `board: refused
  a write to /api/todos with no write token (from this machine, with no page or proxy
  headers)`, and after that a count, one line an hour at most. The words in brackets say
  which kind of header the request carried (a page's `Origin`, a proxy's headers, or
  neither), never a header's value; any caller can send any header, so they are a hint.
  The acks' routes are named `/api/acks` and `/api/acks/<key>` (those words, never the
  key), under the same `board:` prefix: it is the board token's refusal. A write refused
  on the socket says `(on the board's socket)` in the brackets;
- for a token sent to the port, `board: refused a request to /api/todos that carried a
  write token on the TCP port, where none is taken (it was not compared) (from this
  machine, with no page or proxy headers)`, counted the same way. The route is one of the
  four write routes' fixed names or `another route`, never the request's own path or
  query; and for a proxied request on the socket, `board: refused a request to
  /api/todos through a proxy (it carried x-forwarded-for; on the board's socket)`.

**The lead is told** (boards e5e837ed L1 and L2; `board` in `server/lib/events.mjs`), by a
Control Room event, of three things: `Board write token: the token in its file changed
at HH:MM. A write that sends an earlier token is refused.` (type `board-token-changed`),
`Board write token: its file was removed at HH:MM. While there is no file, any program on
this machine can write the board and acknowledge an alert.` (`board-token-off`: a token
that was on, and whose file is now gone), and `Board write token: 1 write to the board or
the acks refused at HH:MM (1 with no token). The JarvisOS log names each route.`
(`board-write-refused`). A refusal on the socket is told like one on the port. **A token
sent to the port has a reason of its own** (board 1af20f3c): `Board write token: 1 request
refused at HH:MM (1 with a token sent to the TCP port, which takes none). The JarvisOS log
has the details.` It is a writer sending its token to the wrong place, or a guess, and it
was not compared. It says "request", not "write to the board or the acks", because the
port refuses a token on every route, reads included; so does a count that holds one of
these beside other refusals. A proxied request on the socket is logged and not told. Fixed
words, whole numbers and a time: never the token, a header, a route or a path. Each of the three is told at once the first time, then at most
once an hour and 6 times a day, with later ones counted into the next event (sent at the
notifier's first pass after the hour: `3 more writes … refused since HH:MM (2 with no
token, 1 with a wrong token)`, `changed 2 times since HH:MM`), so a loop of refused
writes is one event an hour and costs no file write in between. They count toward nobody else's caps
(not the day's 30), are told at any hour (an event goes to the lead, never to a phone),
and while the events' kill switch is on they are only counted into its "suppressed" line.
No socket source may be named `board` or `board-` anything. Limits to know: events exist
only while the chat is on, and a count that was waiting is lost at a restart (the log has
each refusal either way). Until the channel knows the names, the lead's tag reads
`event="unknown"` with the words intact.

**A file that can't be used is told too** (board be178c63): `Board write token: its file
can't be used, seen at HH:MM. Until the file is fixed or removed, every write on the
board's socket is refused, with a token or without; only the page on a paired device can
write. The JarvisOS log says why.`
(type `board-token-broken`), each time the file turns unusable or unusable for another
reason, the first read of a run included; the reason stays in the log line and on the
strip's chip. **When the reason is a second name (a hard link), rotate the token:**
removing the second name is not enough, because whatever made it could read the token
through it, at a path nothing guards. Remove it and make a new one (step 2 below; the
lead's write tool picks it up at its next write, and the old one is refused from then
on), then remove the second name too. Never write a new token into the old file: that
keeps the inode, and the second name with it.

**A change while the server was down is told at the next start** (boards 01c44f6a and
be178c63). The digest lives in memory only, so a start has no earlier token to compare
with. A **marker** closes that without a hash: while a usable token is on, a small file
beside it, `~/.local/state/jarvis-os/board-token.was-on` (0600, written through a
temporary file and a rename), holds which file was on, as its inode number and its two
times: what `ls -li` prints, never the token, a hash of it or its length. At a start:

| The marker | The token file | What is told |
|---|---|---|
| there | gone | `Board write token: its file was removed while the Control Room was down, seen at HH:MM. …` (type `board-token-off`); the marker goes once the removal's push to the phone is over (below) |
| there, holding a removal's push still owed | gone | nothing: the last run told the removal and stopped before its push was over, so the push goes on (the log says `board: a removal's push of the write token was still owed when the last run stopped: …`) |
| there | usable, but not the file the marker names (another file, or written since) | `Board write token: its file was written while the Control Room was down, seen at HH:MM. If the token in it changed, a write that sends the earlier one is refused.` (type `board-token-changed`); whether the token changed can't be known, and the words say so |
| there | can't be used | the `board-token-broken` event above; the marker stays, and if the file then goes while this server runs, that is told as `board-token-off`, though this run never read the token as on |
| there, holding a removal's push | there (usable or not) | as the rows above for the file; and that removal is over (a file came back after it), so its push is taken off the marker: a usable file's facts replace the old ones, an unusable file's marker keeps them (at a start or at any later look, such as a file put back unusable while the removal's push is still owed; tried again at each look until it is written; Ultron's L1-a on §127). A later removal is then told and pushed as its own, never taken for the old push (Ultron's 12-17 L1 on board d89ab36f) |
| none | anything | nothing: no token was on when the last run last looked |

While the server runs, the marker follows the file with no word of its own (written when
a token is first on or its file is another; removed after the file, which is told as
`board-token-off`, as before, once the removal's push is over). The start's read comes before the events exist, so what it
has to tell waits and goes once they do (`server/lib/board-told.mjs`). The marker is
advice for that one comparison, never a rule: a write is checked against the token file
alone, and a marker that is a link, another user's, writable by others or not in its own
shape is no marker (or one with no facts), never followed. Whoever can write the folder
can remove the marker with the token, and then nothing is told; the folder is the
owner's (0700), the same trust the token file rests on. A marker that can't be kept is
one log line, `board: the write token's marker could not be kept (<code>); …`, until it
can; and while a token is on it is an event too, once a spell (board d057ed73,
2026-12-06: a folder put at the marker's path turned the marker off with that line
alone), told under the broken file's name, `board-token-broken`: `Board write token: the
marker beside its file could not be kept, seen at HH:MM. The token still guards every
write; but if its file is removed or written while the Control Room is down, the next
start will not say so. …`. With no token file there has never been a marker: a dormant
server writes nothing. Two false tellings stay possible, each needing a write inside
that folder and each costing one event, never a wrong answer to a write: a marker
planted while the token is off reads at the next start as "removed while down", and one
edited while the server runs reads at the next start as "written while down".

**A refused write is answered once its body has arrived** (board be178c63, Ultron's
B-L3). A writer that asks for `Connection: close` (Python's `urllib`, which the lead's
board tool uses) had the socket closed right behind an early 403, and one still sending
an 800 KB board could get a broken pipe instead of the answer (2 of 300 with a writer 30
ms slow; 0 of 300 since). So when the token refuses a write whose `Content-Length` is
declared and within the board's 1 MiB, the server first reads the body to its end,
keeping none of it, then answers; a body with no declared length, a longer one or none
is answered at once as before, and a writer that stalls is answered after 5 seconds.
At most four refused writes wait this way at once (`REFUSED_DRAINS_MAX`; board d057ed73,
2026-12-06): each wait holds a socket for up to those 5 seconds, so a fifth refusal
while four wait is answered at once, as every refusal was before the wait existed.

**The health strip shows the mode** (L4): a `Board token` chip, last on the strip, reads
`off` (grey: open by choice, as before the token), `on` (green) or `broken` (red), and
opens one row that says what the mode means and, for a file that can't be used, why (the
module's fixed words). The `health` panel carries it as `boardToken: { state, why? }`,
nothing else: no path, no hash. A page built before the chip ignores the key, and a
server from before it sends none, so the chip appears once both the restart and the web
build are done, in either order.

Switching it on changes who can write from that moment, so do it in this order (the
mini's own runbook, with the restart, checks that write nothing and the rollback, is
NEXT.md §127):

1. Every script that writes the board writes it on the board's socket first, with the
   header (the lead's write tool; board ed679e56). While there is no file the server
   ignores the header on the socket and on the port, so this is safe to ship early. No
   script acks (only the page does), and none can while the token is on.
2. Make the file, and never print it. It is written under its own name, with no copy
   or temp file beside it, so nothing but the one path ever holds the token. Python
   runs isolated (`-I`: no module from the current folder can stand in for `secrets`),
   and the file is created new, mode 0600, never through a link and never over an
   existing file (`O_EXCL | O_NOFOLLOW`; a shell `>` would follow a planted link and
   reuse an existing file's inode). It fails if a file is already there:

   ```bash
   /usr/bin/python3 -I -c 'import os,secrets; p=os.path.expanduser("~/.local/state/jarvis-os/board-token"); fd=os.open(p, os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW, 0o600); os.write(fd, (secrets.token_urlsafe(32)+"\n").encode()); os.fsync(fd); os.close(fd)'
   ```

   To rotate, remove the file and run the same command (NEXT.md §127 says which pushes
   that sends).

3. The log's next `board:` line says `writes need the write token`. A plain
   `curl -X PUT` to the port now answers 403, and so does one that carries a token. No
   check sends the token by hand: the write tool's own next write is the proof, and its
   answer says `X-Board-Write-By: token`.

To switch it off, remove the file. That stays the rollback: nothing keeps writes closed
after a removal, and no restart is needed. **A removal also goes to the owner's phone**
(board a56680f6, Ultron's 12-17 M1; `server/lib/board-token-push.mjs`), because the
`board-token-off` event above reaches only the lead, and the lead and the agents under him
are who the token guards against. Once a spell of the token being off (a removal seen
while the server runs, or one the marker shows at a start), in fixed words, with nothing
from a request, the file or the marker:

- ntfy: `Board write token removed: details are in JarvisOS.`, at high priority (no topic
  in the Keychain: nothing to try; a Keychain read that failed is a failed try, tried
  again: board 53607d86, L5). A read failed when `security` exits other than 44, takes
  more than 20 s (then it is ended), or exits 44 while the login Keychain's file is not a
  regular file the server can open: `security` says 44 for a missing keychain too, so
  that is not taken for "no topic" (Ultron's 12-17 B2, B3);
- the paired devices' Web Push, urgent, titled `JarvisOS`: `Board write token removed:
  board writes are open to any program on this machine until a token file is put back.
  Details are in JarvisOS.` (a tap opens the Overview, whose `Board token` chip reads
  `off`); with the chat or its push off, nothing to try;
- `#pepper`: the same words, as for every alert.

**A changed token goes the same way** (board 53607d86, Ultron's 12-17 L6): a token other
than the last one read (`board-token-changed`), or a file written or replaced while the
server was down (the marker's `token-written-down`), because whoever wrote the file can
write the board. ntfy says `Board write token changed: details are in JarvisOS.`; the
devices and `#pepper` say `Board write token changed: its file was replaced or written,
and whoever wrote it can write the board. Details are in JarvisOS.` A change and a
removal are spells of their own: neither joins nor caps the other.

Each of the three halves is tracked on its own, and a pass tries every half that is due
at the same time, so a slow ntfy or `#pepper` never holds up the devices (L4; an ntfy post
with no answer in 20 s is given up as `request failed`, for every ntfy caller. A post that
ntfy takes but answers after 20 s therefore counts as failed, and its retry may put it on
the phone twice: B5). One that
failed is tried again 15 minutes on, five tries in all, and one that went is never sent
again. Then one line, `board: the write token's removal was pushed: ntfy sent, 2 of 2
devices, #pepper sent` (`change` for a change; or `not set up`, `push off`, `not sent`,
`settled before a restart`, or `#pepper sent (answer not seen)` when the poster failed
after its request was out: the post may have gone, so it is not tried again, and it is
kept as its own end, never as sent; Ultron's 12-17 T2; its `#pepper` "not sent" log line is
then let go, as for every other alert, so the next sure failure of that kind's post is
said again: `sendFeedAlertOnce` in `server/notify.mjs`, his 12-17 L2). A word heard while the last push of its kind is still owed
adds nothing, and at most six of each kind are pushed in any 24 hours (a seventh logs
`board: a removal of the write token was not pushed to the phone: 6 went in the last 24
hours`). That cap is kept in memory: it holds within one run and starts again at each
start. No quiet hours, and no kill switch: the switches (`events-off`,
`local-alerts-off`) sit in the same folder as the token, so whoever could remove the file
could make one.

**Across a restart** (L2, L3). A removal's marker stays until its push is over, and holds
what each half has done, written before each try and after each pass that tried one
(`"push": {"ntfy": {"done": true, "tries": 1, "end": "sent"}, …}`, nothing else). The
pass that settles the push writes its last record and removes the marker in one step of
the token's queue (`dropOff`; Ultron's 12-17 T1), so no look comes between the two.
`end` says how a finished half ended: `sent`, `maybe` (`#pepper` only: its poster
failed after the request was out), `none` (nothing to send to: no ntfy topic, the chat's
push off or no device), `kept` (#pepper only, since board 30c7d80c: Discord is switched off and the post is in the
Feed, so it is not posted again; the other two halves go on), `gave-up` (every try failed) or
`cut-off` (its tries used up,
the last one cut off by a stop before its answer was kept). A server from before `maybe`
(or `kept`) reads a marker holding it as not one of its records, and pushes that removal whole. A start that finds the marker with the file still gone goes on with
the push instead of telling the removal again: a half that went is not sent again, and
each keeps its tries (a half whose five are used reads `last try cut off by a stop`, and
a half done before says how it ended, `ntfy sent before a restart`). A marker whose
halves are all over, each with its end, is a push that was over (the last run stopped
between that step's write and its removal, the removal failed, or the run was older
than T1 and stopped before the look that then removed the marker): the start logs `board: a removal's push of the
write token was over when the last run stopped, before its marker went (ntfy sent, no
device to push to, #pepper sent): nothing is sent again`, tells nothing, and the marker
goes. A marker with nothing left to try but some half's end not known (the last run
stopped after the last tries, before their answers were kept, or a marker from before
`end`) is not taken back, since that would log a push that may never have landed: the
start tells the removal anew (`token-off-down`) and pushes it whole, marked `"again":
true` in the marker; a second such marker, one marked `again`, is told but not pushed,
in a line that says how each half of that last push ended (`board: a removal of the
write token was not pushed again: its tries were used up before a restart, twice. How
its last push ended: ntfy last try cut off by a stop (whether it went is not known); no
device to push to; #pepper sent`), and the marker goes (Ultron's 12-17 B1, and his lows
on it, board 419102e4). The `again` mark belongs to the removal it was set for: a token
put back and removed again while the push is owed joins that push and takes the mark
off, saved at once, so the later removal can be pushed anew once in its turn. So a
server that restarts over and over (a crash loop) sends each half of a removal's push at
most five times in all, or ten when its restarts land between a spell's last tries and
the marker's removal. That bound is per removal, not per file: a token put back and
removed again is another removal, with five (or ten) of its own. Not covered: a state folder that can't be written, where
the marker can be neither rewritten nor removed, so each start pushes the removal again
(and logs that the marker could not be kept). A change's push is kept in memory only (the
marker is rewritten for the new file at once), so a restart before it is over loses it;
the lead's event and the log line are there either way. With a state folder that can't
be written, a change's push repeats at each start too: the marker still holds the old
file, so each start tells `token-written-down` again (B4).

What the token does not do:

- It guards the HTTP routes, not the files. `server/todos.json` and
  `node server/restore-todos.mjs` write the board directly, so whatever keeps agents off
  the token file must keep them off those too.
- The token is only as private as its file. Keep its folder unreadable to anything that
  must not write the board, and never copy the file beside itself as a backup.
- The Claude Code mod sends no token and has no cookie, so while the token is on its
  board edits answer `Not saved: HTTP 403`; it still reads the board.
- A browser that is not a paired device (a tailnet device never paired) can no longer
  write the board, acknowledge or un-ack while the token is on: the form says `Couldn't
  save: while the board's write token is on, an acknowledgement is taken only from a
  paired device`. A paired device's browser acks as before.
- The token's holder cannot acknowledge an alert or bring an item back from the archive:
  those are the page's, on the port. A bundle-marked item in the archive therefore has no
  way back while the token is on (see above).
- The socket is as private as its folder: any program that runs as the owner outside a
  sandbox can connect to it, and such a program could read the token file as well. The
  token on the socket is what tells the lead's write from one of those that has no
  token, not a second wall.
- The local alerts' ingest (the same Unix socket), the pairing start and the
  OpenTelemetry receiver (its own port, which reads no board header and compares
  nothing) are not covered: none of them writes the board or quiets an alert.

Tests: `server/test/board-socket.test.mjs` (board ed679e56: the socket and the port, with
the token off, on and broken, against the right token, a wrong one, a cookie and nothing,
24 cells; reads; the same answers on both for the route's own rules; the 1 MiB cap on
the socket; no ack or bring-back there; a request dressed as the other listener; the
port's guard on every kind of route, one answer for any header value, its log lines and
a flood; a rule with no digest that still refuses; a broken file, mended and removed; a
proxied request on the socket; the port with the socket gone; the wiring in `server.mjs`
and `routes.mjs`; and no command in these notes that sends the token),
`server/test/board-token.test.mjs` (the file's rules, a hard link included, the
comparison, the board's write on both listeners and both ack routes over a real server
with a temp board,
a temp ack store and a temp token file, the page's rule with the chat's own device
store, the log lines, a replaced and a removed token, a refused 800 KB board that still
reads its 403, `X-Board-Write-By` on each route and answer, `JARVIS_OS_BOARD_TOKEN` set
aside under this server's own launchd job and the stop for any other (in a child process
too), and the wiring in `server.mjs` and `routes.mjs`),
`server/test/board-token-push.test.mjs` (the removal's and the change's push: the words,
one push a spell, each half once and the halves at once, the retries and their end,
nothing to try, a failed Keychain read, exit 44 with no keychain file, the lookup's and
ntfy's timeouts, the day's six, the marker's record and a restart or a crash loop over a
real temp marker, a marker with nothing left to try, the settling step that removes the
marker, `#pepper`'s `maybe`, the wiring),
`server/test/vapid-store.test.mjs` (the keychain file check),
`server/test/chat-push.test.mjs` (its Web Push: words, urgency, TTL, no Topic, counts),
`server/test/board-events.test.mjs` (the three events: words, the hour and the day's
six, the kill switch, a store that refuses, nobody else's caps),
`server/test/health-collector.test.mjs` (the mode in the panel) and
`web/test/orbit-health.test.js` (the chip and its row).

