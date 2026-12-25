## 113. Re-sends of pushes nobody opened (board a75fa56b, P2, Shuri's 11-26 idea; merged as main 0a50b82 (seen 2026-12-16), built on `pepper/repush-1215`; off by default behind `repush.enabled`: Jeff decides whether it is switched on; Ultron's 12-15 review, 2 mediums, 7 lows and a side finding, folded in the same day; his second read that night: GO, both switch-on holds lifted, two wording lows folded; the side finding's fix is not behind the flag)

A Web Push went once. A phone in a pocket and it sat until Jeff happened to look, which is
what his real-time rule (11-12) is against. Now, with config's `repush.enabled` true, the
server keeps a short ledger of the pushes that reached a device and that nothing has
acknowledged, and sends each again every 10 minutes, at most 3 times. With the flag unset
(today's config) no ledger is made, no file written and no re-send sent.

**Three things in this branch are not behind the flag** and go live with the next restart
(all from Ultron's review, below): the limit warning's Topic is renamed, so limit warnings
should now reach the devices, which the log says none had; a push the service refuses
is logged with the service's reason; and the small state files are read without following a
link or waiting on a FIFO.

Server only: `lib/repush.mjs` (new: the ledger, the config reader, the acknowledged test),
`lib/chat-push.mjs` (`resend`, the `repush` payload, the `onPushed` hook, the Topics, the
reason in the log), `lib/webpush.mjs` (`pushReason`), `lib/sent-store.mjs` (the read),
`lib/local-alerts.mjs` (`onPushed`, `pushState`), `server.mjs` (the wiring behind the
flag), `test/repush.test.mjs` (new, 44 tests), `test/repush-review.test.mjs` (new, 12
tests), one pin in `test/local-alerts.test.mjs`, the Topic in `test/chat-push.test.mjs` and
`test/limit-full.test.mjs`, and the README ("Re-sends of pushes nobody opened", "Push
Topics", the state files' read, and the `repush` row under Configuration). No page file,
no mod file, no channel change.

**What is re-sent (`kinds`, all three unless config narrows them).** One ledger entry each:
the approval card's push (one entry while any card is open), the "New message" push (one
while a message is unread), and a local alert's push (one per alert key; never an info
alert or a jarvis-back all-clear). Not limit warnings (the notifier already tries the
devices it missed again) and not "Jarvis is offline" (the watches' local alerts say that,
and those are covered).

**The six design points of the brief, as settled.**

- **Acknowledged** is what the server already records; the page sends nothing new.
  *Opened:* a device that takes pushes had the Chat tab's stream open at or after the
  item's last push (`lastStream` in chat-routes: the stream is open only while the Chat tab
  is in view, and that tab holds the card and the message). For a local alert, whose tap
  opens the Overview, a signed-in request from such a device after the push counts too (the
  device store's `lastSeenAt`). *Resolved:* no approval card is open on the page any more;
  the alert was acknowledged on the page, cleared by its caller, resolved, or forgotten;
  the kill file `local-alerts-off` is there. An acknowledged entry is dropped, and the next
  push of that kind starts a new one. **Only a device with a push subscription counts**
  (Ultron's M1): one that takes none was never told, so its look says nothing.
- **Interval and cap:** 10 minutes from the item's last push, 3 re-sends (the brief's
  numbers). A real push of the same item (a new message, a new card, the alert posted
  again) moves the next re-send 10 minutes past it and keeps the count.
- **Quiet hours:** the events module's own 22:00 to 07:00 (`isQuiet`), which the approval
  reminders and the idle wake-up already use. An entry due then waits for 07:00 and goes
  then if still unacknowledged. Not held: an approval card, and a local alert whose
  severity is `critical` or whose kind is `jarvis-down`. **A push has no P0**, so that pair
  is what stands in for it: say if another rule is wanted. A chat entry is never urgent,
  whatever a caller or the file says.
- **Across a restart:** the ledger is `server/data/repush.json` (0600, gitignored, written
  through `lib/sent-store.mjs`'s temp file and rename like the notifier's file), read once
  at start. Nothing restored is re-sent in the first 5 minutes (the devices' streams
  reconnect first, so "opened" can be read), then one at a time; counts go on from the
  file, so a restart gives no entry extra re-sends. The file holds kinds, alert keys (the
  hash of a title, as `notified.json` holds keys), counts and times: no text.
- **Rate limits:** one re-send a pass (each minute), never two within 2 minutes, at most 6
  an hour and 20 a day over everything, of which 2 an hour and 6 a day are the urgent
  ones' alone (so chat re-sends can't use up an approval card's); one alert key at most 6
  a day across its instances (a flapping alert). Only a re-send that reached a device
  counts. One that reached none is tried again 10 minutes on, 3 times, then the entry ends.
  The kill file `~/.local/state/jarvis-os/repush-off` stops every re-send at once.
- **Fixed labels only:** a re-send says one of three lines and nothing else: "An approval
  card is still waiting", "A message from Jarvis is still unread", "A local alert is still
  not acknowledged" (titled "Local alert", with none of the alert's own title or body,
  although the first push carried them: the text is never written to the ledger's file).

**The Pushover tier: there is none in this code**, so the cap is the end. Checked: no
Pushover sender, key or config anywhere in `server/`, `bin/`, `deploy/`, the README or
this file (the only mention was the board item's own text). After the third re-send the
log says `repush: … was re-sent 3 times and is still not opened; nothing further is sent
(this server has no Pushover tier to hand it to)`. What still runs after that: the
approval reminders (10 minutes, then each 30, six), and the strip, which keeps an alert.
Where a tier would attach: the two places in `pass()` that log `NO_TIER_WORDS`.

**Ultron's review (2026-12-15: GO to commit, switch-on held on M1, the chat kind on M2),
and what was done with each.**

- **M1, who counts as a look.** As first staged, any paired device's Chat stream or
  signed-in request ended an entry. A desktop browser that takes no pushes can sit on the
  Chat tab all day, and a hidden page that is still running asks for new messages every
  minute (`web/src/orbit/useUnseen.js`), which moves its `lastSeenAt`. So nearly
  every entry would have ended as "opened" with no re-send, silently. **Fixed:**
  `acknowledgedBy` counts only devices whose `push` is true (the device store's own flag,
  which `list()` already carries). **And made visible:** an entry that ends before any
  re-send still writes no line of its own, but they are counted by kind and reason, kept
  in the ledger's file, and logged once a day: `repush: in the last day 14 pushes needed
  no re-send: approval answered 9, chat opened 5`. **What is left:** a push-taking device
  whose hidden page the system has not frozen yet still asks, so an alert can read as
  "seen" for up to a minute after the phone was put away. The day's line is where that
  would show.
- **M2, the chat re-send's Topic.** It shared `jos-chat` with "Jarvis is offline", and a
  push replaces an undelivered one with the same Topic. **Fixed:** `jos-chat-re-send`.
- **L6 and the side finding S1, Topic lengths.** The limit warning's Topic was `jos-limit`,
  9 characters. I read the service log myself: every limit push in it was answered 400,
  and every `push: a limit warning went to …` line says it reached no device, so **the
  log shows no limit warning ever reaching a phone**
  (ntfy and the feed got them). The 8- and 12-character Topics
  went through. The suspected cause, not proven: Apple decodes the Topic as base64, where
  a length of 4n+1 is not a length. **Fixed:** every Topic is now a multiple of 4 long
  (`jos-at-limit`, `jos-chat-re-send`, `jos-re-alert`; my first `jos-alert-again` was 15),
  held by a test (base64url letters, 32 at most, a multiple of 4). **And** a refused push
  now logs the service's own reason, one checked word from a small JSON body: `push: a
  limit push to <device> failed (400 BadWebPushTopic)`, so if the length is not the cause
  the next line says what is.
- **L1, one timer.** The ledger's pass had a timer of its own, so a reminder due the same
  minute might or might not move the entry first. **Fixed:** the pass runs in the approval
  reminders' timer, after their step; a source test holds it to that one place.
- **L2, the read.** `sent-store.mjs`'s read followed links, had no size limit, and is
  awaited before the server listens, so a FIFO under `repush.json` (or `notified.json`,
  `needs-you.json`, `proactive.json`) would have hung the start for ever. **Fixed for all
  of them:** opened without following a link and without blocking, read only as a regular
  file within a cap (1 MB; 64 KB for the ledger). Anything else reads as empty. The
  caps are far above what any of these files holds. No-follow is for the file's own name:
  a link in a folder above it is followed as before.
- **L3, what the file may say.** Urgency is the kind's own (a chat entry never, an approval
  always, an alert as told), in `note` and in `load`; a sent time is kept only under a key
  an entry could have had.
- **L4, a kill file.** `repush-off` beside the sockets, read each pass through
  `killSwitch`: nothing is re-sent while it is there (one log line a spell); entries are
  still noted and acknowledged, so removing it sends only what is still unopened. A check
  that throws, or answers anything but false, reads as there.
- **L5, sw.js tags:** left for board 9e122b32, as asked. `web/public/sw.js` knows none of
  the three lines, so on a device that shows pushes through the service worker (iOS
  before 18.4) an approval's re-send takes the chat's tag, and a re-send that replaces a
  notification with its tag makes no second sound.
- **L7:** the wording of the two lines it named is gone (the paragraphs below).

**His second read (2026-12-15): GO, no mediums, 7 lows, both switch-on holds lifted.** Two
wording lows were folded before the C&P ask, with no change to what the code does: the
comments, this section and the README no longer describe the owner's own devices or how
long the limit warnings failed (his L4); and three statements were made exact (his L7):
the README no longer lists `approval-waits.json` as read (it is only written), the
read's no-follow is said to cover the file's own name only, and `pushReason`'s comment
says the whole answer is read first, with `REASON_BODY_MAX` only deciding whether a
reason is taken from it. His other five lows of that read were not given to me.

**Choices to defend.**

- **Approval cards get re-sends on top of the reminders, and through the night.** The
  brief asked for both. So an unopened card now rings at 0, 10 (the reminder, which moves
  the re-send), 20, 30, 40 (reminder), 50, then the reminders' own half hours: the reminder
  never starts a re-send entry, only moves one, so a card gets 3 re-sends in all, not 3
  after each reminder. At night the reminders still wait for 07:00 (unchanged, §54) while
  the 3 re-sends go. Whether a given past card would have rung again can't be said from
  here: it turns on which devices had the Chat open then, which no log holds.
- **A card the page can no longer answer is not re-sent** (its window ended, or the
  channel is gone): the line would send Jeff to a card with no buttons. The reminders say
  "Discord or the terminal" for that case and go on.
- **"Opened" is any device that takes pushes.** An iPad on the Chat tab ends the re-sends
  to the phone too. The server can't know who looked; the first push already goes only to
  devices that are not looking.
- **An alert's "seen" is coarse:** `lastSeenAt` moves at most once a minute, so a look
  within a minute of that device's last request can be missed. The cost is one extra
  re-send; the other way round (a tolerance) would call an alert seen that was not.
- **A restart forgets a local alert** (they are in memory, §20), so its re-sends end there;
  the caller posts it again if the condition holds, and that push starts a new entry.
- **`repush.enabled` with push off** (no VAPID key, no `push.subject`) makes nothing and
  logs one line saying so.
- **The first pushes' words and timing are unchanged.** With the flag off the re-send code
  that runs is two hooks that find `null`, and one `if (repush)` in the reminders' timer.

**Checked (2026-12-15).** Server 2,707 of 2,707 in local time, under `TZ=Asia/Tokyo` and
under umask 077 (2,651 on bd127b8: 56 new tests); web 464 of 464 (untouched). Mutants in
a scratch copy, baseline rows passing: 131 of the first list's rows still apply and all
are caught (15 no longer match the code and are replaced in the second list; 1 is a
syntax error now and is replaced too), and 82 of the second list's 83 are caught. The one
not caught is dropping the regular-file check in the read: a FIFO or a folder reads as
nothing either way, and it differs only for a FIFO that a writer is feeding, which no
test here builds. The tests drive a fake clock a minute at a time: the 10/20/30 schedule
and the cap's line; quiet hours with the real `isQuiet` in local time; the gap, the hour
and day caps with their urgent share, the per-alert day cap; misses and no devices; a
restart through a real 0600 file; a forged or damaged file; a clock set back; a look from
a device with no push subscription (no look); the day's count and its line, across a
restart; the kill file, through the real `killSwitch` too; a read of a link, a folder, a
real FIFO (under a second for two reads) and a file one byte over its cap; and, end to
end through the real push service, chat store and chat routes with a fake push endpoint,
a card re-sent in the fixed words, ended by opening the Chat stream, moved by a reminder,
and a refused push logged with the reason. oxlint exit 0 on the touched files (its two
warnings are older lines); no character over U+007E in the new files or the code's diff.

**Go-live (after C&P).**

1. C&P. The flag is unset, so no re-send goes.
2. One Control Room restart, no agent runs going (it also brings §111 and §112 live). No
   web build. **This restart is what puts the limit warnings' new Topic live**, flag or
   not. Check, at the next limit warning (session 80% or 95%, weekly steps): the log
   should say `push: a limit warning went to N of M devices` with N above 0, and Jeff's
   phone should ring. If it still says 0, the line before it now carries Apple's reason
   (`failed (400 <Reason>)`): bring that word back.
3. Only if Jeff wants the re-sends on: before that restart, Jarvis adds to
   `server/config.json` (back it up first) `"repush": { "enabled": true }` for all three
   kinds, or `"repush": { "enabled": true, "kinds": ["approval", "alert"] }` to leave chat
   messages out at first (my pick: a day without chat, then add it). After the restart the
   log says `repush: on for approval, alert: a push no device has opened is sent again
   every 10 min, at most 3 times`, with no `config: repush…` line. A day on, read the
   `repush: in the last day …` line: if nearly every push "needed no re-send" as `opened`
   or `seen` while Jeff knows he missed some, M1's rule is still too loose; say so.

To stop the re-sends at once: `touch ~/.local/state/jarvis-os/repush-off`. To switch off
for good: remove the key (or `"enabled": false`) and restart; `data/repush.json` may stay,
nothing reads it then. To go back: revert and restart (the limit warnings' Topic goes back
to the refused one with it).

**Not checked, and can't be from here:** a real device (how iOS shows a re-send beside the
first notification, whether the same Topic replaces an undelivered first push at Apple);
the real push service (the tests' endpoint is a fake fetch), so **whether the new Topic
ends the 400s is not proven until a limit warning goes**; `server.mjs`'s wiring beyond
its source test (it can't run in a test); a real restart with a ledger on disk; which
notification path Jeff's devices take.

**Left for later.**

- sw.js tags for the three re-send lines: board 9e122b32 (L5 above).
- A Pushover tier, if Jeff wants one past the cap: an account, a key in the Keychain and a
  sender (an install question for Ultron first).
- "New message" and "Jarvis is offline" still share `jos-chat` (as since 11-11), so a new
  message can replace an undelivered offline push. Not asked for here; raised for Ultron.
- Older sections here and in the README that say limit warnings go "to the devices"
  describe the intent; until step 2's check passes, the log says none arrived.

