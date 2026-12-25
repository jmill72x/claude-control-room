## 121. A removed write token also reaches the owner's phone; the variable set aside only for this server's own job (board a56680f6, Ultron's 12-17 M1 on §120, which replaces his 12-15 L7; with his 12-17 lows L2 and L4, board b718c6a8; built 2026-12-17 on `pepper/token-off-push`, off main b974fe2; merged as main 7fcf21e; a restart takes it live, no web build; Ultron's 12-17 lows on it are §122)

**Why.** Ultron's GO on §120 came with one medium: §120 left L7 (sticky-off) unbuilt
because removing the file is the rollback, and said a removal "is told at once as
`board-token-off`". That event, and `board-token-off-down` for a removal while the
server was down, reach only the lead, and the lead and his agents are who the token
guards against. His fix, a condition for the switch-on: each removal also goes to the
owner's phone, one push a spell, fixed title and words. Jeff's pick among Ultron's three
options is not known to me; the brief asked for his (a), which this is.

**The push (`server/lib/board-token-push.mjs`, `createBoardOffPush`).** server.mjs makes
it before the token's first read and hands it every word `boardAuth`'s `onChange` hears,
before the events (which may not exist yet: the start's read comes first). Only
`token-off` and `token-off-down` start a spell; board-token.mjs already says each once a
spell, so one word is one push owed. Three halves, each sent once and tracked alone:
ntfy through `publish` (title `Board write token removed`, new in `NTFY`, priority
`high`), the paired devices through the chat's push service (`boardTokenOff`, kind
`token-off` in `payloadFor`: `JarvisOS` / `BOARD_OFF_WORDS`, urgent, no Topic, an
alert's TTL, a tap to `#overview`), and #pepper through `sendFeedAlert` (same words,
`logKey` `board-token-off`). The devices' half waits for `ready()`, called right after
the chat's block (null with the chat or its push off: nothing to try). A failed half is
tried again 15 minutes on (a pass each minute, unref'd), five tries in all; then one log
line for the spell: `board: the write token's removal was pushed: ntfy sent, 2 of 2
devices, #pepper sent`. Removing the file stays the rollback: nothing is sticky, nothing
is written to disk. Choices to defend:
- **ntfy and the devices both, plus #pepper.** The brief said ntfy and "the existing path
  the limit warnings take": those go to ntfy (fixed title), #pepper and the paired
  devices' Web Push (`entrySender`). Whether an ntfy topic is set on this machine is not
  known to me (the notifier's `configured` is not served), and the limit warnings'
  history (§113: no Web Push of theirs reached a phone for four weeks) says not to lean on
  one channel. ntfy alone would be one `publish` call; dropping the device half is one line.
- **Each half tracked on its own** (Ultron's 11-17 lesson on the limit warnings): "landed
  on either" would let #pepper, which rings nothing, mark it told. #pepper counts for
  nothing toward the phone, and a retry never repeats a half that went (so one ntfy push a
  spell holds even while the devices' half retries).
- **High priority and urgent, no quiet hours.** Only the owner removes the file, so a push
  is his own rollback or an alarm; at night it is the alarm that matters.
- **No kill switch.** `events-off` and `local-alerts-off` sit in the same folder as the
  token: whoever could remove the file could make one, and a switch that silences the
  alarm about the folder from inside the folder is no switch.
- **At most six spells in any 24 hours (memory only).** Ultron's rule for every
  once-a-key alert ("a rate cap underneath"): a file that flaps, or a start that keeps
  finding a marker it can't remove (each restart tells `token-off-down` again), can't
  flood the phone. The seventh is one log line, not pushed. A restart forgets the count.
- **What is owed lives in memory.** A restart inside a failed half's retries loses it;
  the run that saw the removal also removed the marker, so the next start has nothing to
  tell. The lead's event and the log line are there either way. Persisting it would put a
  file in the state folder that a removal should never need.
- **A word heard while one is owed joins it** (`joined`): no second push for one spell.

**L1 (his 12-17 L2 on §120): the variable set aside only for this server's own job.**
`boardTokenPathFor` takes `ownLabel`, the label of config's heal `self` target (the one
loop 3 checks, `heal.targets`, the target listing `restart-control-room`), and
server.mjs now decides the path right after reading the heal settings, before anything
listens. Variable unset: the own path, as before. A start that doesn't look like
launchd's: the variable's path, as before. Looks like launchd's and `XPC_SERVICE_NAME`
is that label: set aside, as before. Looks like launchd's otherwise (another label, `0`
or none with launchd as the parent, or no self target in config): **stop**, `board:
JARVIS_OS_BOARD_TOKEN is set and this start looks like launchd's, but not like this
server's own job (…)`, exit 78 (EX_CONFIG), never the variable's value or the label in
the line. The live plist's label is the config target's (checked 12-17 by reading
`heal.targets` labels only), so the live server is unchanged; only a scratch start that
was wrongly read as launchd's now stops instead of reading the live token and marker.
- **Stop with no self target.** With the variable set under launchd and no self target,
  launchd's KeepAlive restarts the server each 10 s with that line. Loud, and the
  variable can come only from `launchctl setenv` (fenced) or the plist; the README says
  what to do. The other way (fall back to the old rule without a label) is the hole L1 is.

**L2 (§120's "read-only" wording).** Rewritten in §120: such a start would also write or
remove the live marker. **L4 (a paired device named in the public README).** The line
now says "a paired device's browser"; §72's, §114's and §120's lines name no device either.
(His L3 is Vision's board-write; his L5, `NODE_OPTIONS` in the plists, is Vision's.)

**Changed:** `server/lib/board-token-push.mjs` (new), `server/lib/chat-push.mjs` (kind
`token-off`, `boardTokenOff`), `server/lib/ntfy-note.mjs` (`NTFY.boardTokenOff`),
`server/lib/board-token.mjs` (`ownLabel`, `stop`, `BOARD_TOKEN_ENV_STOP_LINE`,
`BOARD_TOKEN_ENV_STOP_EXIT`), `server/server.mjs` (the path decided after the heal
settings, the stop, `boardOffPush` and its wiring), `server/test/board-token-push.test.mjs`
(new, 16 tests), `server/test/chat-push.test.mjs` (2 tests), `server/test/board-token.test.mjs`
(the variable's tests and the source pin rewritten), README ("The board's write token":
the label rule and the stop, the removal's push, the paired-browser line, the tests line;
"Push notifications": the ntfy title), this §, §120 (header, the "read-only" bullet, L5,
L7), and the device lines of §72 and §114.

**Verified (in the OS sandbox):** the full server suite 2865 tests, 72 fail, and the same
72 fail on a clean `git archive` of b974fe2 run the same way (2847 tests; sandbox causes:
`mkdtemp` under `/tmp`, spawn EPERM, the feed's folder checks), compared by name in local
time and `TZ=Asia/Tokyo`: no new failure, none gone. `cd web && npm test` 472/472, as on
b974fe2. The stop end to end: a scratch copy of `server/` with an invented self label,
`node server.mjs` under `env -i` with a temp `HOME`, `PORT=8391`, the variable set and
`XPC_SERVICE_NAME` another label (an app's, and the label plus a suffix): the stop line,
exit 78 within a second, nothing written under the temp `HOME`. Mutation check in a
scratch copy, 71 single changes plus four no-op baselines (all passed), all caught: the
two words and their set, the words, priority, cap, retry and tries constants, each half's
done rule (ntfy's sent and no-topic, #pepper's maybe, the devices' none and reached and
their defaults), the wait for `ready`, the due time, a done half tried again, a throw as
sent, the try count and its edge, the retry time, the line logged early, the spell never
ended, the ignore, the join, the cap (dropped, unlogged, its edge, not counted, never
trimmed, the day's edge, a stepped-back clock), the note's own pass, `ready`'s type check
and pass, the queue, `owed`; the ntfy title; the Web Push body, tap, urgency, TTL, push
off, reached count and log line; the label rule (ignored, empty, any type, the three
fallbacks, the default, the exit status); server.mjs's stop, its line, the self target,
the note, `ready` (dropped, null), the devices' hook, the minute's pass (dropped, ref'd),
ntfy's title and priority, #pepper's words.
**Not verified:** a push on a real phone (ntfy or Web Push: no token file is ever
removed here); the full suite outside the sandbox (Jarvis); a real launchd start with
the variable set (nobody should).
**To go live:** a Control Room restart at a gap (Jeff or Vision). No web build: the page
and `sw.js` take the new push as they take a limit warning. Dormant until the token
file exists: with no file there is never a removal to push.
**Still owed for the switch-on, not mine:** as in §120 (board-write, the read-denies and
fence entry, the channel's `EVENT_NAMES`, Jeff's two questions), plus Vision's
`NODE_OPTIONS` pin (Ultron's 12-17 L5; in machine-setup main dc75c34 since, and in this
repo's template since §122) and board-write's reading of `X-Board-Write-By` (his L3).

