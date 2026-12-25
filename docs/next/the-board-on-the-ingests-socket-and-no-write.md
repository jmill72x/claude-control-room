## 148. The board on the ingest's socket, and no write token on the TCP port: the server half of the token's switch-on (board ed679e56; built 2026-12-22, merged as main 51d75c2; a restart takes it live; one line of the health chip's words wants a web build, any time)

How it works: README, "The board's write token". The plan and the eight requirements are
Jarvis's 12-22 design (`2026-12-22-board-token-requirements.md`, items 1 to 8; Vision builds
items 9 to 16, the board-write client, against the contract at the end of this section).
Why: the TCP port is loopback, which a sandboxed command still reaches, so a token
compared there can be guessed at there. A Unix socket outside a sandbox's folders cannot
be connected to from inside one. **With no token file nothing changes for any writer:**
board-write over TCP, the page, the Claude Code pane.

**What was built, by requirement.**

1. **The board is read and written on the socket, with the port's own rules.** One route,
   `createBoardRoute` (`server/routes.mjs`), serves `GET` and `PUT /api/todos` for both
   listeners: the origin and content-type rules, the 1 MiB cap, `If-Match`, the `ETag`,
   the 409s and `X-Board-Write-By` are written once. `createSocketBoard` puts it on the
   ingest's handler. The acks and the archive's bring-back are not served there (404), so
   they stay a paired device's.
2. **"Came by the socket" is which handler ran.** `createBoardAuth` has two rules, `check`
   (the port) and `checkSocket` (the socket). `createHandler` is made with the first,
   `createIngestHandler` with the second, and nothing in a request picks between them.
3. **Token on: the socket takes the token only, the port a paired device only.**
   `checkSocket` reads the header and never the cookie; `check` reads the device and
   refuses anything that carries a token.
4. **Token on or broken: the port refuses any request that carries a token, uncompared.**
   `createTokenOnTcpGuard`, the first thing in `server.mjs`'s dispatcher after the Host
   check, ahead of every route (the chat's, the Feed's, the pages'): 403, one answer for
   any header value. `check` refuses the same on the write routes, so `createHandler`
   alone is as strict. The one comparison in the module (`tokenMatches`) is in
   `checkSocket`. Each refusal is logged (counted after the first) and handed to the
   lead's event.
5. **No file: both ways as before** (`X-Board-Write-By: open`, a token header ignored).
   **A broken file: every write on the socket is a 503**, with a token or without.
6. **The socket refuses a request for the board that carries a proxy's header** (403,
   connection closed, the header named in the log, never its value). **A lost socket
   never loosens the port:** nothing on the port reads the socket's state.
7. **The token is in no log line, answer or error** (the tests search every line and
   answer for the tokens they sent). The README and §127's runbook are rewritten to the
   new rule, and **§127's check that sent the token by hand (a curl fed the token's file
   as a header on stdin) is removed**; a test fails if a command like it comes back.
8. **Tests:** `server/test/board-socket.test.mjs`: socket and port, token off, on and
   broken, against the right token, a wrong one, a cookie and nothing (24 cells), and the
   rest of the list in the README.

**Choices to defend.**

- **A token sent to the port** was counted as a wrong token in the lead's event. It has a
  reason of its own since §149. A write with no token on the socket is `no token`.
- **403 on the port for a token while the file is broken too** (not 503): the port never
  looks at the token, so it has nothing to say about the file.
- **Reads are open on the socket in every mode**, a broken file included: a read carries
  no token (Vision's item 13), and the port's read is open anyway. "503 on the socket"
  is every write.
- **The whole port refuses a token, not only the write routes**: a read, a page, the
  chat. A sandboxed command then learns nothing from any route. The OpenTelemetry
  receiver is its own port and reads no such header.
- **The proxy rule covers the board's path on the socket**, any method. The ingest's
  alert routes had the rule already; its other routes (needs-you, the exact command,
  crons) are as they were.
- **The mode's log line is unchanged** (`board: writes need the write token (…) or a
  paired device`): the runbook quotes it. The broken file's line said only that "a write
  that names a token is refused"; since §149 it says every write on the socket is.
- **The health chip's row** now reads "a board write needs the token, on the board's
  socket, or the page on a paired device; an acknowledgement needs the page on a paired
  device" (`web/src/lib/orbit/health.js`). Words only; the old line shows until a web
  build.

**What this takes away, to know before the switch-on.**

- **No script can acknowledge an alert or bring an archived item back while the token is
  on.** Before, the token did both on the port. Nothing of Jarvis's does either today
  (`jarvis/board.py` reads and PUTs the board only; checked 12-22).
- **A bundle-marked item in the archive has no way back while the token is on.** The
  store brings one back only for a write by the token, the bring-back route is on the port
  alone, and the port takes no token. `restore-todos.mjs` on the machine is not asked.
  If that matters, the fix is the bring-back on the socket (small: one more route behind
  the same guard); requirement 1 says to keep it on paired devices, so it was not built.

**Open.**

- Before the switch-on, Vision's client (items 9 to 16) and one restart with this live.
  Then §127's runbook, as rewritten.

**Checked (12-22).** Server suite 3225 tests, 81 failing in the sandbox, the same 81 by
name as 0bfc477 (3195 tests). The new file's 29 tests, `board-token.test.mjs`'s 86 and the
two bundle files' 31 pass in local time and `TZ=Asia/Tokyo`, the first two under umask 077
too; the bundle files changed because their token writes go to a scratch socket now.
The 16 test files that read these notes pass with this section written. Web 610/610 in
both timezones. Mutants: 51, of which 48 caught at first, two got tests (the refusal's
`Connection: close` was the test client's own; a read that carried a token with a
cookie) and one is equivalent. Lint clean on the changed files (the two warnings in
`routes.mjs` and `server.mjs` are 0bfc477's). End to end with curl against a scratch
port and a scratch socket in a temp folder, 25 of 25: §127's no-write probes, each
refusal, the token's write, a broken file, the socket gone.

**Not checked:** the live server (nothing here ran against :8322, the real socket or a
real token file; no restart); the server started whole from `server.mjs` with a socket
(its wiring is held by source tests, and the handlers were run as `server.mjs` composes
them); board-write against it (Vision's); the page's new words in a browser.

### The contract for board-write (Vision's items 9 to 16)

**Where.** HTTP/1.1 over the Unix socket `~/.local/state/jarvis-os/ingest.sock`, a fixed
path in the client. `JARVIS_OS_INGEST_SOCKET` moves the socket of a scratch server or a
test, and is for those only: **the client never takes its socket path from it when it
sends the real token**, or whoever sets the variable gets the token. The socket is 0600
in a 0700 folder. Any `Host` (`localhost`); send no `Origin`, no cookie
and no proxy header. The fence refuses agents' commands that name the socket and a
sandboxed command cannot connect to it, so board-write runs outside the sandbox, as it
must to read the token file.

**Read.** `GET /api/todos`. No token, in any mode: do not send one. `200`, the body the
bare JSON list, `ETag: "<revision>"`, `Cache-Control: no-store`.

**Write.** `PUT /api/todos` with `Content-Type: application/json`, `If-Match: <the
read's ETag, quotes and all>`, the body the whole list (at most 1,048,576 bytes), and,
only when the token file exists, `X-Board-Token: <the file's one line, without its line
break>`. On this request only, on the socket only.

| Status | Body's `error` | `X-Board-Write-By` | Means |
|---|---|---|---|
| 200 | (the saved list; `ETag` is the new revision) | `token` | Written, by the token. |
| 200 | (the saved list) | `open` | Written, but the server has no token file: if a token was sent, warn. |
| 400 | what is wrong with the list | `token` or `open` | Nothing written; the caller's list is invalid (a marker rule included). |
| 403 | `while the board's write token is on, the board's socket takes a write only with the write token (README, "The board's write token")` | none | Token on, none sent. Nothing written. |
| 403 | `the write token is wrong (README, "The board's write token")` | none | Nothing written. The file was replaced since it was read, or another file was read. |
| 403 | `the board's socket never takes a request that came through a proxy` | none | A proxy header was sent (`Connection: close`). Nothing written or read. |
| 404 | `not found` | none | A server from before this section: the socket has no board. Nothing written. |
| 409 | `the board changed since this copy was read` (with `revision`) | `token` or `open` | Nothing written: read again, apply the change again, PUT again. |
| 409 | names archived items (with `archived`, `revision`) | `token` or `open` | Nothing written: the copy was read before an archive move; read again. |
| 413 | body too large | `token` or `open` | Over 1 MiB (`Connection: close`). Nothing written. |
| 415 | `Content-Type must be application/json` | `token` or `open` | Nothing written. |
| 503 | `the board's write token file can't be used, so no token can be checked; the server log says why` | none | The file is there and broken. Nothing written, with a token or without. Never fall back to the port. |
| 503 | `the board is being written by another process; try again in a moment` | `token` or `open` | Nothing written; try again. |

**"By token" is the answer's `X-Board-Write-By: token` header.** It is the check's own
word, never an echo, and it is on the 200 and on every later refusal of a write the
check took (400, 409, 413, 415, the second 503). The token's own refusals (both 403s and
the first 503) carry no such header, which is how the two 503s are told apart. After a
token was sent, anything but `token` on a 200 is the warning of item 15. `device` is
never said on the socket. A 428 is for a request with an `Origin` and cannot happen here.

**The port (`127.0.0.1:8322`) takes no token.** While the token file exists, usable or
not, any request there that carries `X-Board-Token` gets `403`, `this port takes no write
token, and the one sent was not compared: the write token is taken on the board's socket
only (README, "The board's write token")`, whatever it asked for. Never send the token
there. With no token file the port's `PUT /api/todos` works as today (`X-Board-Write-By:
open`), which is the only case for a fallback to it (item 14): the socket missing or
answering 404, and no token file. With a token file there, usable or not, and no usable
socket, stop with nothing written.

**Every refused write is told to the lead** as a `board-write-refused` event and logged,
so a board-write that retries a 403 in a loop is noise in his chat: stop on the first.
The acks and `POST /api/todos/archive/restore` are not on the socket (404).

