### A local script's alert: Jarvis down without Discord (board 5f892918; live since 2026-11-20, on whenever the server runs)

The lead's start script (`bin/jarvis-start` in the Jarvis repo) and its routines alert to
Discord first. Every fallback after Discord has a weak spot: an ntfy topic is only as good
as its setup on the machine, and an inbox only the lead reads is no help when the lead is
the thing that is down. So a local script can also post an alert to the ingest socket, and
the server pushes it to every paired device (the same Web Push as "Jarvis is offline") and
shows it in the page's alert strip and in Needs you (`server/lib/local-alerts.mjs`; tested
by `server/test/local-alerts.test.mjs`, `server/test/alert-reach.test.mjs` and `web/test/orbit-local-alerts.test.js`). No
config key: the route is on whenever the server runs, and the push whenever the chat's
push is on.

```bash
printf '%s' '{"title":"Jarvis failed to start","body":"The Discord plugin did not load. Log: ~/.local/state/jarvis/start.log","severity":"critical","kind":"jarvis-down"}' |
  curl -sS --max-time 20 --unix-socket ~/.local/state/jarvis-os/ingest.sock \
    -H 'Content-Type: application/json' --data-binary @- http://localhost/api/ingest/local-alert
# {"ok":true,"id":"4483d6a405de","key":"local:jarvis-down:4483d6a405de","push":"on","devices":{"tried":2,"reached":2}}
```

Build the body with `jq -n --arg title "$t" --arg body "$b" '{title: $title, body: $body,
severity: "critical", kind: "jarvis-down"}'` when the words come from a variable, so a
quote in them can't break the JSON.

**The call:** `POST /api/ingest/local-alert` on the ingest socket
(`~/.local/state/jarvis-os/ingest.sock`, or `JARVIS_OS_INGEST_SOCKET`), `Content-Type:
application/json`, body `{ "title", "body"?, "severity"?, "kind"? }` and no other field:

- `title`: required. One plain line: line breaks, tabs and the line separators become
  spaces, hidden characters are taken out (the shared set, `server/lib/hidden-chars.mjs`),
  runs of spaces become one. At most **120** characters (code points); longer is cut with
  an ellipsis, not refused, so a failing script's alert still arrives. Empty after
  cleaning is refused. The title names the condition: it is half of the alert's key.
- `body`: optional. Plain text that keeps its line breaks (CRLF and the separators become
  `\n`, tabs spaces, hidden characters out, trailing spaces off each line, at most one
  blank line in a row). At most **1,000** characters, cut the same way. The request is
  capped at 16 KB.
- `severity`: `"info"`, `"warning"` (the default) or `"critical"`. A `jarvis-down` alert sent
  as `info` is taken as `warning`. Info pushes at normal
  urgency, and at night [without a sound](a-quiet-night.md); the other two at high. The card's chip says Critical, Warning or Notice.
- `kind`: `"jarvis-down"` (the lead is not running, or started degraded), `"jarvis-back"`
  (he is answering again: it ends the earlier `jarvis-down` alerts, below) or `"other"`
  (the default). A `jarvis-down` alert gets the "Bring Jarvis Back" button in the strip
  and on its card, its chip reads "Jarvis down", it has a reserve in the
  intake below, and its pushes count apart from every other kind's.

Text shaped like a credential (`server/lib/secret-shape.mjs`, checked before the cut so a
token the cut would split is still found) is withheld: the body becomes "The text was
withheld: it looked like a GitHub token. The script's own log has it." (and the title "Local
alert (its title was withheld)" when the title was the one), and the answer names the
pattern in `withheld`, never the match.

**One alert per condition.** Its key is `local:<kind>:<the first 12 hex digits of the
SHA-256 of the cleaned title>`. A repeat with the same kind and title updates the one
entry (its body, severity and time) and moves it to the front; its `since`, what an ack is
keyed on, stays the first time it was raised. So **one Acknowledge covers every repeat**
until the ack runs out (24 hours), the alert has been quiet for 24 hours and is
forgotten, or its caller clears it (below): a repeat of an acknowledged alert is shown
(under `acked`) and never pushed. A local alert's ack matches its `since` exactly (other
kinds allow 5 minutes, for readings that wander), so an alert cleared or resolved and
raised again a minute later is a new instance, which the old ack does not cover.

**The answers:** 200 `{ ok: true, id, key, push, devices: { tried, reached } }`, where
`push` is `on`, `off` (the chat or its push is off), `pending` (the pushes were still
going after 15 s; they go on), `failed`, `acked` (an ack covers it), `killed` (the kill
file) or `capped` (over a push limit), with `withheld` when it applies; in every case the
alert is on the page. `held: true` (on a 429 too) says that this `jarvis-down` alert was not
pushed yet and goes later if it is still raised (below). It is not delivered, so the caller's
next fallback goes as well. With `reached` of 1 or more it says that a device took it and the
counted phone did not: `devices` counts every paired device, so a caller that asks whether the
owner was told reads `held` too. 200 `{ ok: true, id, key, duplicate: true, push, devices }` for a
duplicate, with the earlier post's push outcome and counts (and `held` while it is). 429 with `Retry-After`
(seconds) and `{ error, id, key, shown: true }` over the hour's intake: the alert is still
on the page, not pushed. 400 `{ error }` for a body that fails a check, in fixed words that
never repeat the text; 403 for a request carrying any proxy header, or an `Origin` not its
own; 413 over the cap; 415 without the JSON content type; 503 when the server has no store
(not the case in `server.mjs`). On the TCP port, from loopback too: 403, `the ingest takes
posts on its Unix socket only`, unread.

**Its condition ended: the clear** (board a29e2dbc, Ultron's 11-19 M1; on the server
once its merge is restarted). Without it, an alert the owner acknowledged kept its `since`
for 24 hours, so a relapse within the day (a login that lapsed again an hour after it
came back) matched the old ack: Discord posted and no phone rang. A caller whose
condition has ended says so, and that one alert goes from the strip, Needs you and its
card (under `acked` too); its next post is a new instance, shown and pushed again.

```bash
jq -n --arg title "Claude Code's login on the mini has lapsed" '{kind: "jarvis-down", title: $title}' |
  curl -sS --max-time 5 --unix-socket ~/.local/state/jarvis-os/ingest.sock \
    -H 'Content-Type: application/json' --data-binary @- http://localhost/api/ingest/local-alert/clear
# {"ok":true,"id":"…","key":"local:jarvis-down:…","cleared":true}
```

- **The call:** `POST /api/ingest/local-alert/clear` on the ingest socket, the same
  socket, guards and refusals as the post (proxy headers refused unread, the JSON
  content type, no foreign `Origin`, 16 KB; on the TCP port 403 unread). The body is
  `{ "kind", "title" }` or `{ "key" }` and nothing else. `kind` is required with a title;
  the title is cleaned and cut exactly as the post's, so the words the caller posted name
  the same key. `key` is the post's answer's `key`, exactly `local:<kind>:<12 hex
  digits>`.
- **The answers:** 200 `{ ok: true, id, key, cleared: true }`, or `cleared: false` when
  no such alert is raised (never raised, already cleared, forgotten after 24 hours): a
  no-op, so a caller may clear on every all-clear. 400 `{ error }` in fixed words for a
  body that fails a check: a missing or unknown kind, an empty title, any other field, a
  key and a title together, a key of any other shape, or a title shaped like a
  credential (its alert was stored under the one withheld title that every such alert
  of its kind shares; clear that one by its key), or that withheld title itself ("Local
  alert (its title was withheld)", after cleaning), for the same reason. 503 without a
  store. A server older
  than the route answers 404: nothing cleared, never a reason to fail the caller.
- **Narrow by design.** One exact alert per call: no wildcard, pattern, list or kind on
  its own, so a clear reaches only an alert whose exact kind and words its caller names,
  never one another caller raised under other words (each caller keeps fixed titles,
  below). Who can call it is who can post: any process running as the owner, which could
  as well post, ack or stop the server, so a token would add nothing (the 11-12 choice).
  A clear pushes nothing and leaves the limits as they were: the push caps and the
  intake keep counting, so a condition that flaps (raised, cleared, raised) still pushes
  at most twice an hour and 4 times a day (8 for a `jarvis-down` one; below). It does end the 10-minute duplicate window with the entry, so the
  same post right after a clear is taken, not answered as a duplicate. The log names the
  id and kind (`local-alert: jarvis-down alert <id> cleared (its caller says the
  condition ended)`), never the title, at most once a minute: the clears after it in
  that minute are logged as one line when the minute ends, naming the kind, id and count
  of the first 5 alerts held and how many clears were of others (`local-alert: 12 more
  clears in the last minute, not logged one by one: jarvis-down <id> (11), other <id>
  (1)`), so a post-then-clear loop can't fill the log and is still traceable. A count
  still held when the process exits (the watchdog's exit, the listener closing, a crash)
  is logged then; one held at launchd's SIGTERM (a restart) is lost, because nothing in
  the server catches a signal. A clear that found nothing is logged at most once a minute. A notification already on a phone
  stays there: Web Push has no recall.

**What keeps it narrow:**

- **Local only, and the socket is the secret.** The route is on the ingest socket alone
  (0600 in the owner's 0700 folder, "What the ingest endpoints require" above); the TCP
  port that Tailscale Serve shares refuses it unread, from loopback too. A shared-secret file was the other option, as it was for the ingest
  (2026-11-12): any process that could read a 0600 token file runs as the owner and can
  open the 0600 socket as well, so a token would add a secret to keep and rotate and no
  protection. On top of that the route refuses a request that carries any header a proxy
  adds (the loopback guard's list: `Forwarded`, `Via`, `X-Forwarded-*`, `X-Real-IP`,
  `Tailscale-User-*`, `Tailscale-Funnel-Request`, `Tailscale-Headers-Info`), even empty,
  before reading it, so a forwarder put in front of the socket can't pass a tailnet
  request through. The log line names the header, never its value.
- **Limits, in memory** (a restart starts them again). Every window below, and how long
  an alert is kept, runs on a monotonic clock, so a wall clock set back or forward
  (a bad NTP step) neither holds a cap shut for the hour it went back nor opens it, or
  forgets an acknowledged alert, early. The times shown and acknowledged (`since`, `at`)
  are wall-clock times:
  - *Duplicates:* the same kind, title, severity and body within 10 minutes of the post
    that was taken is a duplicate, answered with that post's push outcome, only when that
    push reached a device. One that reached nobody (push off, failed, capped, killed) is
    taken again, so it gets another try.
  - *Intake:* at most **10** taken in any hour, of which **2** only a `jarvis-down` alert
    may use, so a chatty routine can't starve the start script. Past that: 429, and the
    alert is still shown, with no push. Duplicates and refusals are not counted.
  - *Pushes of every kind but `jarvis-down`,* below the intake: at most **2** an hour and
    **9** a day. Past them the alert is shown and the answer says `capped`.
  - *Pushes of `jarvis-down` alerts* count apart (2026-12-25), so no other alert can use them
    up. A repeat goes while fewer than **2** went in the last hour and **8** in the last day.
    The first of an outage goes ahead of the repeats: while fewer than **3** went in the
    hour, and once **12** went in the day, one an hour. An outage ends, for this count, only
    when the lead writes in the chat, which the server sees for itself: a clear or a
    `jarvis-back` takes the alert away and makes nothing a first. No title has a cap of its own here.
  - *One that was held back is not lost:* while it is still raised, the `jarvis-down` alert
    raised last goes as soon as those caps have room (looked at each minute), with "Raised at
    9:30 am, and nobody has said it is over. This push is late." above its words ("Raised on
    Friday at 9:30 am" once it is over 12 hours old). One whose push did not tell the owner is
    tried again ten minutes on. Never once it is resolved, cleared or acknowledged, or once
    another `jarvis-down` push of the same outage told him; a restart of the server forgets it.
  - *Told* means that a counted device took it ("Counted devices" under
    [project alerts](project-alerts.md)): an iPad at home that took it is no reason to stop
    trying the phone. The later tries then go to the counted device alone, so the iPad does not
    ring again, apart from [re-sends](re-sends-of-pushes-nobody-opened.md) when those are on.
    While no counted device takes pushes, any device is enough, and nothing is tried
    without end; an alert that has been on no device yet then goes to any of them; "Discord: what is left", the Switches and Chat's settings say that no iPhone is counted.
  - *What false `jarvis-down` alerts could do:* whoever can open the socket can post them (the
    agents' sandbox can't open it). While the lead writes nothing they ring twice an hour and
    eight times a day at most, whatever their titles and however often they are cleared, and one
    more, to the phone alone, when it missed the earlier ones; with
    the lead writing between them, three an hour up to twelve in the day, then one an hour. The
    second is the real limit: a process outside the sandbox that opens the chat's socket too can
    write as the lead. Only the pushes count apart. The intake above is shared, so ten false ones
    in an hour still make every alert of another kind answer 429: shown, not pushed.
    Pushes nobody opens may be sent again, under [caps of their own](re-sends-of-pushes-nobody-opened.md).
    The kill file (below) stops it all at once.
  - *Pushes of one alert of another kind* (one key, board 95e175f6), inside those: at most **2** an hour
    and **4** a day, counted across its clears and its being forgotten, so
    an alert that flaps can't use up the slots the other alerts share. Past them the alert is shown and the answer says `capped`, as for the shared
    caps; the log line says which (`not pushed: over this alert's own push limit (2 an
    hour, 4 a day)`). One that wasn't pushed counts against nothing. A script that repeats one
    alert every 10 minutes all night therefore pushes at most twice an hour and 4 times
    a day, and not at all once it is acknowledged.
  - *Only a push that got somewhere counts* (board 663c2264): both push caps count the
    pushes that reached at least one device, and those still going. One that reached
    nobody (a network failure, no device paired, a throw) counts against nothing, so a
    watch that retries an unreached alert every 15 minutes through an hour's outage still
    pushes as soon as the network is back. The intake's 10 an hour bounds how often a
    broken push path is tried. A push's slot is taken before it goes, so two posts of
    one alert while its push is going can't both get past the caps.
  - Duplicates and refusals are logged at most once a minute.
- **A kill file.** `touch ~/.local/state/jarvis-os/local-alerts-off` stops every local
  alert's push at once, with no restart; the alerts are still taken and shown. Removing
  the file turns the pushes back on. It is checked on every post.
- **Jarvis back ends the down alerts** (board 80bd2708; 11-26 the Overview still showed
  "Jarvis is not answering" and the "Jarvis is down" card 40 minutes after he answered).
  Every `jarvis-down` alert last raised before one of these goes from the strip, Needs you
  and the card on its own, with one log line (`local-alert: 2 jarvis-down alerts resolved
  (the lead wrote in the chat)`): the lead's own chat message (not a routine's brief or
  digest), or a post of `kind: "jarvis-back"` (the answer watch's "Jarvis is answering
  again"; a server older than this refuses that kind with 400). The entry is dropped, so a
  later repeat is a new instance, shown and pushed again, which an old ack can't cover.
- **Kept in memory only:** at most 20, each for 24 hours after it was last raised (an
  `info` one, an all-clear notice, for 1 hour), or until acknowledged or resolved. A restart forgets them. The body is never logged or written to a
  file: the log says `local-alert: jarvis-down critical alert 4483d6a405de taken; pushed
  to 2 of 2 devices` (or why it was not pushed) and `push: a local alert went to 2 of 2
  devices`. The notifier never sees these alerts, so neither `data/notified.json`, ntfy,
  `#pepper` nor the events do: the caller's own Discord post is the other path.
- **On the page.** `/api/dashboard` lists them first in `alerts` (the one raised last
  first), as kind `local` with `text` (the title), `body`, `severity`, `about` (the
  request's `kind`), `since` (first raised) and `at` (last raised). The strip shows the
  title and the time it was last raised ("Jarvis failed to start · 2:05 PM", so an old one
  reads as old); Needs you has a card in Alerts with the chip, the body in its own lines,
  "a local script · raised 2:05 PM", and Acknowledge (one choice, 24 hours; the notice goes
  out like any ack's). Nothing is parsed as Markup: React draws it as text. With config's
  `showAlertBanner` off, the page shows none of them (the push still goes). The mod's pane
  and the `/control-room` summary add "(local script)" to its line.
- **The push** (`server/lib/chat-push.mjs`, `localAlert`): to every paired device at
  once, looking or not, at any hour. The notification's title is the fixed marker
  "Local alert: " and the alert's title, so a script's words can never pass for one of the
  server's own lines; its body is the alert's body, cut (by whole code points, with an
  ellipsis) to keep the JSON under 3,072 bytes, one record; no Topic, so two alerts never
  replace each other at the push service; a TTL of 6 hours for a phone that is off; a tap
  opens the Overview; no badge (the badge counts chat messages). A device that misses one
  another device took is not tried again: the strip still holds it. Before iOS 18.4 the service worker
  (`web/public/sw.js`) shows it under a tag of its own (`jos-local`), never the approval's
  or the chat's, and a tap opens the Chat tab.

**For a caller** (the Jarvis repo's `bin/jarvis-start` and `bin/routine`, a separate
job):

- Post after the Discord attempt, not instead of it, with `--max-time 20` (the server
  answers within 15 s even when the push is slow).
- **The body never carries a log tail, command output or a URL with parameters:** only
  fixed words and the path of the log, such as "The Discord plugin did not load. Log:
  ~/.local/state/jarvis/start.log". The text goes to Apple's push service (encrypted)
  and onto a lock screen, and output can hold anything.
- Keep the title fixed for one condition ("Jarvis failed to start", "Jarvis started
  degraded", "Routine morning-brief failed"), so repeats share one key and one ack.
- Send `kind: "jarvis-down"` from the start script's `fail()` and its "Jarvis started
  degraded" alert, and `"other"` from a routine's failure.
- **Clear what you raised once its condition ends** (the clear, above): with the same
  kind and the very title you posted (after any cleaning of your own, such as dropped
  quotes or a fallback title), `--max-time 5`, after the all-clear's own post. Clear
  only titles that are yours alone: a shared fallback title ("Jarvis alert") names
  every caller's alert of that kind, so skip the clear for it. Which caller clears
  what, and when, is NEXT.md §62.
- **`reached` under 1 means not delivered:** a 200 with `devices.reached` of 0 (push off,
  failed, pending, acked, killed or capped), any 4xx or 5xx, a 429, or no answer at all
  (the server or the socket down) is "not delivered" for the next fallback, and never a
  reason to fail the run.

