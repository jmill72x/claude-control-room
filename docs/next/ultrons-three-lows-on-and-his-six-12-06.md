## 105. Ultron's three lows on §104 and his six 12-06 lows on §79: a bounded late-note match, the tap's 2020 floor, glued paths, alerts that failed, a day per header, unreadable folders told, far-ahead lines, the error's head only (board d057ed73, P3; merged as main 5c7ab1b, 2026-12-15, built on `pepper/lows-1215`; live since the 2026-12-15 restart at 18:06Z, which carried §102-§104 too (the service's start in its log, after 5c7ab1b); Ultron's five lows on it are §106)

Server only (no page, no mod file, no channel). Each item below names its test; every
new test fails on 30e3779 except the one marked.

**§104 L1: the late-note match is bounded.** `LATE_NOTE_START` (`lib/chat-late.mjs`) had
three open `[^\]\n]*` runs, so a text the owner typed as "[Written " and then many ",
delivered " and ": " with no "]" backtracked about cubically: Ultron measured ~1 s for
7,250 characters, on every catch-up while that message waited (180 ms at 7,009 here).
Now the fields are `{1,40}`, `{1,40}` and `{1,20}`: the widest time `when` writes is 25
characters ("Nov 19 12:25 PM GMT+13:45", Chatham with a day in front; checked over 12
zones) and the longest lateness about 10 ("7305 days" for 2020 to 2040). Tests in
`chat-late.test.mjs`: the long forms in eight zones (Kolkata's "Nov 19 12:10 PM
GMT+5:30, delivered 12:10 PM GMT+5:30: 26 days late" among them) still match (a guard:
it passes on 30e3779 too); and the crafted text costs per character what ten texts a
tenth its size do (best of up to 30 samples, the two kinds alternating, the markdown
linear-time test's method; under 1 here, about 15 on 30e3779).

**§104 L2: the comment above `leadTimes`** said `at` is the send time only on a line
handed over more than 5 minutes after it reached the server; it is also on one handed
over more than 5 minutes after its Send tap. Comment only: the behaviour it describes is
pinned by §104's own L2 test (so no new test fails on 30e3779 for it).

**§104 L3: `tappedAtOf` has the 2020 floor** of `composedAtOf` and `badTime`. `sendMeta`
only stores a time past it, so an earlier `tappedAt` is a damaged or hand-made record,
and it used to mark the message late by decades. Test: 0, 1000 and 2019-12-31T23:59:59.999Z
are ignored (the arrival stands in), and 2020-01-01T00:00Z itself counts.

**Low 1: glued paths** (`lib/page-error.mjs`). `:` left the bare rule's lookbehind, so
`host:/…`, `file:/…`, `directory:/…` are paths (URLs keep their `/` after `/` or a digit:
`https://…`, `ws://…`, `host:8322/a` stay). Then a by-value backstop (`homeRules`): the
home folder (any case) with the rest of its run, its `-` spelling (`-Users-<name>-…`, a
transcript folder; only for a home of two parts or more, since `-root` is a common run)
and `~<name>` (names of two characters or more), wherever they stand. That catches
`-C/Users/…`, `//Users/…`, `…/Users/…`, the tail of `/Volumes/Macintosh HD/Users/…`. A
home of `/` or `/x` adds no rule. Tests pass an invented home; one builds its text from
`os.homedir()` at run time to prove the default is this account's (no name in the repo).

**Low 2: an alert that reached no one used its day.** `sendAlert` answers `sent: false`
rather than throwing when ntfy and #pepper both fail, and the tunnel, standing-hold and
ingest-refusal alerts counted anything that did not throw as sent. `sendAlertOrThrow`
(`notify.mjs`) throws `ENOTSENT` then (fixed words), and server.mjs sends those three
through it. Each tries again 15 minutes on (`TUNNEL_RETRY_MS`, `HOLD_ALERT_RETRY_MS`,
`INGEST_REFUSAL_RETRY_MS`) instead of a day. The hold's retry goes through the card
watch: it calls `onHeld` once a spell, so on `failed` (and `retry`, inside the wait) it
keeps the hold untold and a later look asks again; a hold gone by then is never told. A
machine with no topic and no poster (not the mini) now retries every 15 minutes, logged
once. Tests: `notify.test` (either channel is sent; neither throws), `tunnel-alert.test`,
`ingest-refusal-alert.test`, `card-watch.test` (failed, retry, then sent; `held` stays
told), and the three server.mjs wiring pins.

**Low 3: a day per header** (`lib/tunnel-alert.mjs`). Keyed by kind alone, a harmless
`X-Forwarded-For` (the go-live check, a local tool) silenced a real tunnel's `CF-Ray` that
day. Now `kind:header`: at most 27 alerts a day (the list's 26 loopback headers and
Funnel's; this said 28 until §106, which also caps loopback headers at three a day). Test: XFF then
CF-Ray the same day are both told; every header once, then held.

**Low 4: unreadable folders are told** (`lib/card-watch.mjs`). A session or `subagents`
folder whose `lstat` fails with anything but ENOENT, or a `subagents` folder whose
`readdir` does, holds every card as long as a link does and no pass ends it, so it is
`standing` now and told the same way. The alert's words say "a link, a special file or a
folder it may not read" and "taking it away, or letting it be read, ends this". The old
L6 test that pinned EACCES as "held, never told" changed; the new test covers lstat
EACCES, lstat ELOOP on `subagents`, readdir EACCES, and ENOENT (nothing held). Ultron's
wording nit (`heldSince` kept across spells with no card) is left, as he said.

**Low 5: far-ahead lines.** `lib/aggregate.mjs` drops a request dated more than
`FUTURE_MAX_MS` ahead (its tokens, its session's "when" and model, its place first among
recent sessions). `collectors/sessions.mjs` takes `lastTs` only from records within it,
never past now, so the projects panel never reads "edited 0m ago" for a line dated next
year and sorts it first. `agent-work.mjs`'s part was already done (§84's 12-07 L6, board
b85ff845). Tests: `aggregate.test` (5 minutes ahead counts, a millisecond more does not)
and `sessions.test` (the records stay as read; the panel's sort).

**Low 6: the error's head only.** `pageErrorText` and the log line clean and cut the
first 4,000 UTF-16 units of an error (`headOf`, never half a surrogate pair); the rest is
counted into the cut by length ("⋯ N more cut"; `oneLine` takes a `more` count for it). A
character outside the BMP past the head counts as two there: counting code points meant
reading every unit, about 1.9 ms of the 3 ms a 1 MB error cost. Test: the counts, a split
pair, a head that cleans to under the cap, and a 1 MB error costing under 10 times an
8 KB one for the page and the log line (about 80 times on 30e3779).

**Checked (2026-12-15).** Server 2,595 of 2,595 on the default TMPDIR in local time
(2,581 on 30e3779: 14 new tests), and 2,595 of 2,595 under `TZ=Asia/Tokyo`. On 30e3779's server with these test files
laid over it: 17 fail (the 14 new but the long-forms guard, the changed L6 alert test,
and the host-guard and ingest wiring pins and card-watch's). 37 mutants in a scratch copy,
5 baselines passing, all 37 caught (one survivor on the first pass, `oneLine`'s `more`
when the head cleans to under the cap, caught after a test was added). Web untouched, so
the web suite was not run. **Not checked:** a real alert failing on the network and its
retry reaching a device; a real EACCES session folder on the running server.

**Go-live (after C&P).** One Control Room restart with no agent runs going; it carries
§102-§104 too if they aren't live. No web build. After it, the go-live `X-Forwarded-For`
check uses only that header's day. To go back: revert and restart.

**Still on board d057ed73 after this:** 11f65441 + 237a2e15 L2 and d5aaa1cf's watch half
(Ultron reads the holds-only design first, §78); 2804029b / f4946829 / 9ad847ce (an
exact-Bash parser change plus a replay); 0d6ff782 (close, Pepper's pick); 9ac75537 (a
Safari look). Jarvis repo: the channel's `EVENT_NAMES` needs `board-token-broken`;
`answer_watch.py` can read `card`.

**Left on 52301e7b (Jarvis's repo, the next channel release):** the catch-up tag's own
`late="1"` and Ultron's L5 instruction line, as §103 describes; and the stale comment
above the channel's `lateFields` and `docs/jarvis-os-channel-golive.md` §9, which say the
server sends `composedAt` only for a send stored late (it now also does for a line handed
over more than 5 minutes after its tap).

