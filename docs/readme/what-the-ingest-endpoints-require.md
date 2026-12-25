### What the ingest endpoints require

Since 2026-11-12 they are served on a Unix socket of their own,
`~/.local/state/jarvis-os/ingest.sock` (or `JARVIS_OS_INGEST_SOCKET`), not on the TCP
port (`server/lib/ingest-socket.mjs`; tested by `server/test/ingest-socket.test.mjs`).
What an ingest accepts becomes alerts, pushes and the approvals gate's inputs, and the
TCP port is on the tailnet through Tailscale Serve. The loopback guard that came first
(below) tells a local program from the tailnet by the headers Serve adds, which holds
only while Serve proxies at the HTTP layer: a TCP forward, or any other forwarder on this
machine, would make a tailnet request look local (the 2026-11-11 security review, M1). The
socket file needs no such inference. Since 2026-12-22 it is **the board's socket too**
(board ed679e56): it serves `GET /api/todos` and `PUT /api/todos`, where the board's write
token is taken ("The board's write token"). The server starts it whether or not the chat is on:

- the folder must be this user's and mode 0700 (the server makes the default folder so at
  every start); a socket file there is removed only when nothing answers on it;
- it is bound under umask 077 (put back as soon as the listen settles), so it is never
  open to others, even for the moment before the chmod;
- after it listens, the socket is set to 0600 and checked: a socket, this user's, no group
  or world bits. A socket that failed its check is closed and removed. The file's device
  and inode are kept;
- while the server runs, the socket is watched: its server closing or failing, or the path
  no longer holding that same socket file (removed, or replaced by another file), turns it
  off until a restart, with one `ingest: … the ingest socket is off until a restart` line
  and one alert. The path is checked with a synchronous lstat each time the page's
  approvals are judged, since a socket file removed under a running server still listens
  but no hook can reach it. A file that isn't the bound one is left alone: closing a Unix
  socket server removes whatever is at its path.

A start that fails is tried again: four tries, 10 s apart, without holding the dashboard's
start. Each failed try logs why (`ingest: the ingest socket … is mode 666, not 0600; trying
again in 10 s (try 1 of 4)`); after the last, `…; the ingest socket stays off after 4
tries`, and one alert goes out (#pepper the details, ntfy only `Ingest socket off: details are in JarvisOS.`). **While
the socket is off (never started, or lost at run time), every request on the page's
approvals is Deny-only** ("the ingest socket is off, so a block by auto mode would go
unseen"): the PermissionDenied hook is what opens the classifier-block window, and with no
way in, Allow would be offered blind. It is the same fail-closed path as a missing exact
report. A restart tries again.

So only a process running as the owner can post, the same trust as the files the
collectors read. A per-install token was the other option and was not taken: it is a
secret to mint, keep in a 0600 file, compare in constant time, keep out of logs and
rotate after a leak, and the hook would still send it to the TCP port. The socket has
nothing to leak and takes the ingest off the port Serve shares.

**The TCP port** refuses every ingest post with a 403 (`the ingest takes posts on its
Unix socket only`), before reading the body and with `Connection: close`, from this
machine too (`server/test/ingest-tcp.test.mjs`). A route's first refusal is logged at
once; later ones are counted, at most one line an hour per route and reason, written at
the hour's end when any were held (`ingest: refused 3 more posts to /api/ingest/crons on
the TCP port since the last such line (4 since the start)`; `lib/refusal-counts.mjs`). The
lines name the route and a fixed reason, never a body, header value or address; past 20
routes and reasons, the rest share one "other" line. `/api/health` is unchanged.

Until 2026-12 the port kept one route for a transition: `POST /api/ingest/needs-you` from
this machine, behind a loopback guard, while config's `ingest.tcp` was `"legacy"`, so the
six Claude Code hooks could move to the socket without a gap. They moved on 2026-11-12,
the route was closed in config on 2026-11-26, and after a week with no post to it the
route, its guard (`lib/local-caller.mjs`), its hourly log line and daily alert, and the
one-off script that moved the hooks were removed. An `ingest` key left in config is
ignored, with one line at the start (`config: ingest is no longer read: the TCP port
takes no ingest posts, whatever it says; the key can go`).

**Keep that key through the rollback window (Ultron's L2 of 2026-12-04, board 01c73164).**
The removal went live at the 2026-12-04 14:41Z restart. Code from before it (main
20a923e and older) reads a config with no `ingest` key as `"legacy"`, which reopens
`POST /api/ingest/needs-you` on the TCP port to callers on this machine. So while a
rollback to that code is still a real option, `"ingest": { "tcp": "off" }` is what keeps
one safe: leave it in config until at least 2026-12-18 (two weeks), and delete it at the
first config edit after that. The one `config:` line a start logs until then is expected.

A post to an ingest route on the TCP port now also raises one alert a day at most
(`server/lib/ingest-refusal-alert.mjs`, board 01c73164, Ultron's L1): #pepper gets fixed
words naming the route and whether it came through a proxy, ntfy the title "Ingest post
refused". One that reached neither is tried again at the next refusal 15 minutes or more
on (since 2026-12-15, `sendAlertOrThrow`), at most four times in a row, then a day on
(Ultron's 12-15 low 3). Every ingest post belongs on the socket, so such a post means a hook or script
points at the old place, and what it carries (a Needs-you wait, a PermissionDenied block)
is lost until it is moved. One way that happens: restoring a `~/.claude/settings.json`
backup from before 2026-11-12, whose hooks still post to the port. A post through a proxy
(a header from the list below) is logged with its own reason, `on the TCP port through a
proxy (it carried <header name>; …)`, so a tailnet caller is told apart from one on this
machine.

The list of headers a proxy adds (`server/lib/proxy-headers.mjs`) outlived that guard: the
local-alert and project-alert routes refuse a request carrying any of them, even on the socket, the board's
read and write on the socket refuse one the same way, and a board
write the write token refused on the port is logged as carrying them or not (a hint, not a check). A header counts even empty: `Forwarded`, `Via`,
`X-Forwarded-For`, `X-Forwarded-Host`, `X-Forwarded-Proto`, `X-Real-IP`,
`Tailscale-User-Login`, `-Name` and `-Profile-Pic`, `Tailscale-Funnel-Request` and
`Tailscale-Headers-Info`, and since 2026-12-06 sixteen more that other tunnels and front
proxies add (Security, "The Host check", has the list). Serve sets `X-Forwarded-For` and `X-Forwarded-Host` on every
request it passes on (and drops any `Tailscale-User-*` a client sent before adding its
own), but it passes on whatever `Host` the client sent, so a loopback `Host` proves
nothing through Serve.

Every poster found on 2026-11-11 posted on loopback: the README's own `curl` example and
the `needs-you` and `PermissionDenied` hooks below. No script, launchd job or other repo
under `~/Projects` posted to `crons`, `projects` or `credits` (no Claude cloud routine can
reach this machine, so one that wanted to report in would need a poster here). The board
(`/api/todos`) and the acks keep the tailnet: the page writes them through Serve.

They are narrow too, on the socket as on the port:

- `Content-Type: application/json` — required (it also keeps them from being CORS
  *simple* requests).
- an `Origin` header, if present, must match the request's own host; anything else
  is refused with a 403.
- bodies over 256 KB are refused with a 413 rather than buffered.
- each payload is validated before it is cached — `crons` and `projects` must be
  arrays of objects carrying at least a `name`, `credits` must be an object of
  numbers and date strings — and unknown fields are dropped rather than reaching
  the page. A feed that does not say whether a cron passed leaves that unknown; it
  is never filled in as a pass.

```bash
curl --unix-socket ~/.local/state/jarvis-os/ingest.sock -X POST http://localhost/api/ingest/crons \
  -H 'Content-Type: application/json' \
  -d '[{"name":"cloud-digest","ok":false,"last":"Failed · 1","schedule":"Daily, 07:00"}]'
```

