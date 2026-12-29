### Acknowledging a known miss

A failed job or a down service can be **acknowledged**: silenced for a bounded time
without changing its verdict. The case: a weekly job misses one run (the machine
restarted before anyone logged in), job-status allows it 192 hours without a log write,
so it reads failed from day 8 until its next run on day 14, and the only answer used to
be "wait". The design is `docs/design/2026-11-10-jarvis-os-home.md`, section 6.

An ack covers **one instance of one condition**: the alert's `key` plus `since` (a
cron's `lastRunAt`, a service's `downSince`), both taken from the alert's own source,
never from the caller. While the job runs again, its failure keeps the time it had
([a job that is running](a-job-that-is-running.md)), so the ack holds until the run has ended. If the job runs again and fails again, `since` moves and the
alert is red again. `ok` stays `false` and `state` stays `failed` throughout; the page
sets the row aside in grey instead of painting it green. Only `cron`, `service` and
`local` alerts can be acked (a local script's alert: its `since` is when it was taken, so
the ack puts it away; "A local script's alert" above); a limit, a projection or a credit
expiry moves on its own.

- `POST /api/acks` with `{ "key", "note"?, "until"?, "by"? }`: the key must name an
  alert raised **now**, so nothing can be acked in advance. `until` is a time in
  milliseconds; left out, it is the job's next run plus 2 hours (24 hours when there
  is no next run), and it may never be more than 14 days away. When the alert's
  `since` is unknown (a job without the job-status overlay, an ingested cron) a new
  failure could not be told from the acked one, so the cap is 24 hours and the page
  offers no 7-day choice. `note` is one line of at most 200 characters with the board
  title's character rules. `by` is a word of at most 40 letters, digits and hyphens.
  Left out, it is the owner (`jeff`) when the request carries an `Origin` header,
  which a browser always sends and so the page does; with no `Origin` (curl, a
  script) it is recorded as `local`, so a script that wants its name on the ack says
  it (`"by": "jarvis"`). Answers the active list.
- `DELETE /api/acks/<key>` (URL-encoded): un-ack. Answers the list.
- `GET /api/acks`: the active list, also in `/api/dashboard` as `acks`.
- `/api/dashboard`: `alerts` leaves out a covered alert, which goes in `acked` with its
  ack; the covered `crons[]`, `health.jobs.list[]` and `health.services[]` entries gain
  `ack: { key, kind, since, by, note, at, until, renewals }`. The health list carries no launchd
  labels, so its row is found by the display name; when two jobs share one (two labels
  with the same last part and no names for them in `jobs`, or two failed rows with one
  name) no health row is marked, since marking both would show an ack on a job nobody
  acked. The crons panel, keyed by label, still carries it, and the alert is in `acked`
  either way; distinct names in `jobs` lift the ambiguity. The notifier pushes nothing for a
  covered alert and forgets its key, so an ack that lapses with the condition still live
  pushes it again. The service log gets one line per ack
  (`ack: cron by jeff until <time> (<key>)`, with `(renewal N)` before the key for a
  renewal), without the note, and so does a refused one (`ack: refused (403: cross-origin
  write refused)`: the status and the server's own words, never the note or the key; each
  reason at most once a minute; board e7427be1's scope add, 11-26, when Jeff's Saves left
  no trace). On the page a Save that gets no answer in 15 s says so in the form ("Couldn't
  save: no answer from the server in 15 s"), and a saved alert leaves the strip at once,
  before the reload.

**Every ack and renewal is pushed, an ack at low priority and a renewal at default**
(boards a37d853e and 3e642a68), so an ack nobody
meant can't hide an outage quietly. An ack for a failure that already has a live ack
(same key, same `since`) is a **renewal**, and `renewals` counts them; a new failure or a
lapse starts again at 0. An un-ack does not: a re-ack of the same failure before the
removed ack would have run out counts on from it (kept in memory only, so a restart does
start again at 0; in the file, a rolled-back server would read it as a live ack). #pepper
gets who, the kind, how long it has been failing, how the ack arrived (`from the page`
for a request with an Origin header, `from a script, not the page` for one without,
`from a heal card on the page` for loop 2's tap: `by` is the caller's own word) and until
when, e.g. `jarvis renewed the acknowledgement of a down service (down
since Mon, Nov 9, 8:00 AM EST, 2 days ago), renewed 1 time for this failure: it is off the
alerts until …`. ntfy, which shows on a lock screen, gets only "Alert acknowledged:
details are in JarvisOS." (for a renewal, "Acknowledgement renewed: …"), at ntfy's
`low` priority for an ack and `default` for a renewal; the page's acked row says
"renewed N times" after the until. Neither gets the key, the job's or service's name or the note: those alerts are
counted, never quoted (see "Push notifications"), and the note is free text. The notice
and the log line go through a one-line guard: a line break or separator, another control
character or a direction or invisible character shows as `⟦U+XXXX⟧`. There is no cap on
renewals: the push is the guard, since a cap counted from the first ack resets on an
un-ack, and one counted from the failure's start would cut short the case acks exist for
(a weekly job that missed a run). An un-ack is not pushed: it only makes an alert
visible again.

**The notices are limited, each channel its own way** (`server/lib/ack-notice-limit.mjs`,
Ultron's 11-12 mediums). ntfy.sh allows 250 messages a day per home IP, shared with the Pi,
so renewal loops on even two alerts could otherwise spend the day's budget and silence real
outage alerts, and each #pepper notice starts a `discord-post` against #pepper's webhook
limit.

- **#pepper, per alert, never dropped.** The first notice for a key goes out at once and
  opens a 10-minute window; later ones for that key in the window are held and counted.
  The count rides on the key's next notice after the window (`… (and 3 more for this
  alert held back in the last 10 minutes)`) or, if none comes, goes out when the window
  ends on the latest held notice (`… (the latest of 3 …)`), so who and until when are
  current. Either push opens a new window, so one alert posts at most once per 10
  minutes. The key groups the notices and is never sent.
- **ntfy, one budget for every alert.** It says only a fixed title, with no count (a count
  is text of the alert's own, which ntfy never gets: "Push notifications"), so grouping
  alerts loses nothing: at most one push an hour (the first at once, later ones held for the
  hour's end, when the latest goes), and at most 12 a day. The day's 12th is titled `Ack
  notices paused until tomorrow` in place of its own; after it, ack notices go to #pepper
  only until the day ends, and the ones in between are not held over. **A day is the server's local calendar day**, ending at
  local midnight in the mini's time zone (so a daylight-saving day is 23 or 25 hours).
  With no ntfy topic set, the budget is still counted and nothing is logged.

**Acks are limited too:** more than 10 `POST /api/acks` in any minute, refused ones
included, answer 429 with `Retry-After` and the words the page shows ("Couldn't save: too
many acknowledgements this minute …"); the log notes it at most once a minute. An un-ack
(`DELETE /api/acks/<key>`) is never limited or counted: it only makes an alert visible
again, and a loop on this machine must never stop the page from un-acking.

The writes take the board's write guards (JSON only, same origin or no `Origin`),
a 4 KB body, and the file `server/data/acks.json` holds at most 50 entries, expired ones
pruned on each read and write. Each write goes to a temp file beside it (mode 0600) and
takes the file's place by rename, so a crash leaves the old list, never half a new one. With no board write token file, anyone who can reach the page can ack: the server binds
loopback and the tailnet is the owner's own devices. This is not a board write, but
**while the board's write token is on, an ack and an un-ack are taken only from a paired
device** ("The board's write token" below; boards 3ad5dadb, ed679e56): the check comes
first, ahead of everything in this section, and a request it refuses is not counted
toward the 10 a minute. No token makes one: the token is taken on the board's socket,
which serves the board's read and write and no ack, and a request on this port that
carries a token is refused unread. So with the token on, the lines below work only from
the page on a paired device; a script acks nothing.

```bash
curl -X POST http://127.0.0.1:8322/api/acks -H 'Content-Type: application/json' \
  -d '{"key":"cron:launchd:<label>","note":"restarted before login; next run Fri","by":"jarvis"}'
curl -X DELETE http://127.0.0.1:8322/api/acks/cron%3Alaunchd%3A<label>
```

On the Orbit page, each ack-able alert in the red strip has an **Acknowledge** button
that opens a two-field form (a note, and "until its next run" or "for 7 days"). The
Jobs chip then reads "all OK · 1 ack" in grey, its details show the row in grey with
"acknowledged by <who> until Fri 6:45 PM · <note>" and an **Un-ack** button, and a down
service's details gain the same row. The mod ignores the new
fields and keeps showing the job red. A Jobs row is marked from the crons panel's alert,
so right after a start the health strip's first pass waits for the crons panel's first
(`untilCached`, at most a minute; board 20620d37): the first payload with a strip already
reads "all OK · 1 ack", where it once showed "1 failed" for a minute.

