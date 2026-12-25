## 132. An approval card left all night: the morning reminder says since when, and what quiet hours do to a reminder is a setting (board e7427be1, the 2026-12-18 night; built 2026-12-18 on `pepper/card-freeze-1217`, off main 8bf169a; staged, not committed; a restart takes it live, no web build; the setting stays `hold` until Jeff picks)

**What happened (the service log, the answer watch's and prompt-wait's logs; UTC, with
ET).** 04:04:13 (23:04) Jeff's "Yes all 3" reached the lead. 04:04:56 the lead asked to run
`launchctl kickstart -k` of this service; the channel relayed it as card `rzkcz`, and the
approval push landed on the iPhone and the iPad (`push: an approval push went to ...`, both
at 04:04:56). 04:05:02 the needs-you wait opened and 04:05:04 a background run's
PostToolUse closed it: the live hooks are still the 2026-11-12 entries (no `needs-you:
PermissionRequest` line in the whole log; §28's `--apply` never ran). The chat's card kept
the wait anyway (§67's merge), so the reminders, the idle hold, the Needs you card and the
answer watch's file all had it all night. 04:15:41 the first reminder fell due and was held:
`a reminder for Jarvis's approval card (Bash), open 10 min waits for the end of quiet hours`
(quiet hours 22:00-07:00, as built in §54). 04:17:46 the idle wake-up was held
(`approval-wait`), correctly: the lead could not read it. The background run's tool calls
stopped about 04:15. After that nothing ran until the 07:30 routine. The answer watch's
"Jarvis is not answering" alerts went as critical local alerts, pushed to 2 of 2 devices at
04:35, 05:35, 06:35, 07:35 and 11:36 (23:35, 00:35, 01:35, 02:35 and 06:36 ET). Its code
puts an open card of the lead's first in the cause ("waiting on an approval card (Bash),
open since ..."), but the pushed bodies are not logged, so that is **not verified**.
Prompt-wait posted "Jarvis is waiting on a permission prompt" to #jarvis hourly from 00:10
to 07:11 ET (Discord only). 12:00:05 the proactive check sent two heads-ups to the lead's
event, which he could not read. 12:00:42, 12:30:42 and 13:00:42 (07:00, 07:30, 08:00 ET)
reminders 1 to 3 reached 2 of 2 devices ("475 min", "505", "535"). The iPhone's page was
last opened at 03:54:50 (22:54 ET; each open logs `turned notifications on`) and next at
13:06:13 (08:06 ET). Jeff allowed the card 6 s later, at 13:06:19, and the service
restarted as the card asked.

**The cause.** No push was lost, and nothing closed the card. It stayed open (no
card-watch close, no late-write gap), and every push this server sends landed at Apple's
service: the card's push at 23:04, five urgent "not answering" pushes overnight, and three
reminders from 07:00. The only push held back was the reminder, by quiet hours, as
designed. Jeff was asleep. The phones do not log whether a push was shown or sounded, so
whether a Focus (Sleep) silenced them is **not known**. Five urgent pushes at 23:35-02:35 did
not wake him, so more Web Push at night will not do it alone. Web Push has nothing
stronger than `Urgency: high`, which these already use. Critical Alerts need a native
app's entitlement. The one push with a real chance was the reminder at 23:14, ten minutes
after his last message. Quiet hours held it.

**Built (server only).**
- `lib/approval-wait.mjs`, `reminderBody`: from an hour on, the reminder says hours and
  when the card opened: "Jarvis has waited 7 h 55 min on an approval card. Stopped since
  11:04 pm. Answer it in ..." (`waitedWords`, `clockOf`, local time). Under an hour the
  words are unchanged. The fixed shape (`isReminderPush`) takes only these forms and
  refuses the old "475 min". The words still hold " on an approval card.", which `sw.js`
  tags them by, so no web build is needed.
- `approvalReminders.night` in config (`readReminderConfig`, `ownerSeen`, `nightThrough`,
  `createApprovalReminders`' `night` and `seenAt`), read at start, with a start line
  (`approval-wait: reminders in quiet hours: held to 07:00 (approvalReminders.night:
  hold)`). It has three values. `hold` is the default and today's rule. `awake` sends a
  reminder due in quiet hours while a device that takes pushes used JarvisOS in the last
  30 min (its Chat tab open, its stream closed, or a signed-in request; the Mac mini's
  page takes no pushes and does not count, nor does a revoked device), and holds it
  otherwise. `always` sends each one at its time. Under every value the sixth reminder
  waits for 07:00, so a card left all night still gets its morning "Stopped since" line.
  A reminder sent in quiet hours ends its log line with `, in quiet hours (night: awake,
  JarvisOS seen 10 min ago)` or `(night: always)`.
- README: "Approval cards left waiting" (the words, and a new "At night" item) and the
  config table's `approvalReminders` row.

**The night under each value** (replayed minute by minute in
`test/approval-night.test.mjs`): with `hold`, three reminders from 07:00, the first
"7 h 56 min ... Stopped since 11:04 pm"; with `awake`, the 23:14 one goes (the phone was
used 10 min before), the 23:44 one waits, then three from 07:00; with `always`, five from
23:14 to 01:14, then the sixth at 07:00 with the since line.

**Options for Jeff (night policy; my pick is 2 with 5).**
1. `hold`: as today. Nothing between the card's push and 07:00 but the answer watch's
   hourly alerts.
2. `awake`: one more push while he is probably still up. Last night that was 23:14.
3. `always`: reminders at 10, 40, 70, 100 and 130 min whatever the hour, like the "not
   answering" alerts. Last night's evidence says these would not have woken him either.
4. Re-sends (§113, built and reviewed, off): `"repush": { "enabled": true }`. An unopened
   card push goes again 3 times, 10 min apart, and an approval card does not wait for
   quiet hours. Last night that was 23:15, 23:25 and 23:35. It covers chat messages and
   local alerts too.
5. On the phone (Jeff only): allow the JarvisOS Home Screen app through the Sleep Focus
   (Settings, Focus, Sleep, Apps). If a Focus is what silenced the night's pushes, this
   is the only change that lets any of them sound. **Not verified** that a web app is
   listed there on his iOS version.

**Checked (2026-12-18).** Server, under umask 077: 2,952 tests, 12 of them new in
`approval-night.test.mjs`. The same 72 sandbox failures, by name, as 8bf169a's 2,940
(compared with `fails.py`). The touched files also pass under `TZ=Asia/Tokyo` and
`America/Los_Angeles`. Web: 482 of 482, as on 8bf169a (nothing under `web/` changed).
Seven existing assertions now expect the hour form: two in `approval-wait.test.mjs`, one
in `stuck-run-card.test.mjs` and four in `stuck-run-lows.test.mjs`. The server.mjs
source test in `approval-wait.test.mjs` matches the new wiring and the config read. Mutation testing on a
scratch copy: 30 single changes plus a baseline, all 30 caught. They cover each threshold,
the am/pm and 12 o'clock, the shape, the config reader's four refusals, each `ownerSeen`
filter, clamp and catch, the 30-minute edge, each value, the kept sixth, the log suffix
and both server.mjs lines. **Not verified:** a push on the phones, and the live start line.

**Go-live:** C&P, then a Control Room restart. No web build. The words change at once.
The night stays `hold` until a config line and a restart.

**Hand back (not this repo).** Jarvis's morning brief could lead with an open card from
`data/approval-waits.json` ("Jarvis has been stopped on an approval card since 11:04
pm"); the brief ran at 07:31 while the lead was blocked. The lead could also say in the
chat "an Allow card is coming" before a late-night step that needs one.
**Ideas (not built).** The 07:00 heads-ups went to a lead blocked on a card. Whether they
should wait like the idle wake-up is not checked. §28's hook entries are still not applied,
so a needs-you wait still closes seconds after it opens.

