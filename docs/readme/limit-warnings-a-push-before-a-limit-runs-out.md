### Limit warnings: a push before a limit runs out (2026-11-17)

On 2026-11-17 two agent runs took the 5-hour session limit from 3% to 100% in three
hours. The alert bar's 85% line was pushed once a reading passed it, at 87%, but only to
ntfy (where a topic is set) and `#pepper`, a feed no device announces, with about 20
minutes left. So the limits now have warning steps of their own, and these reach the phone
(`server/lib/limit-warnings.mjs`, tested in `server/test/limit-warnings.test.mjs`):

- **The steps.** "Current session" at **80%** and again at **95%**; each weekly limit
  ("Weekly · all models" and the model's own, such as "Weekly · Fable") at **90%**; and
  the session and "Weekly · all models" at **100%**, the full line (its own section
  below). They are fixed in the code, apart from `warnThreshold`, which still colours the bars and
  writes the alert bar's line but no longer pushes for these limits (it would land between
  the steps and say the same thing).
- **Which of the session's lines ring a device** (since 2026-12-26). `limitWarnings.sessionPush`
  in `config.json`, read at start (`sessionPushOf` and `rings` in `server/lib/limit-warnings.mjs`,
  tested in `server/test/limit-session-push.test.mjs`):

  | Value | Each step under full, and its projection | Full | Back under the limit |
  |---|---|---|---|
  | `full`, and when nothing is set | no push | push | push |
  | `all` | push | push | push |
  | `none` | no push | no push | no push, unless the week was full too |

  - **Anything set that is none of the three is `all`,** so a slip rings too often and never too little.
  - **The push alone is left out.** The step still goes to its feed and makes the lead's event, and the alert
    bar is as it was. ntfy is left out with it, since that rings a phone as well, and so is the device copy an alert gets while
    Discord is off.
  - **The projection** is the line `Current session projected to reach 140% by reset …`. It never had a push of its own
    and makes no event, so what is left out is ntfy and the device copy.
  - **It counts as told, and is owed to no device,** so no later try sends it. What was still owed for such a step
    from before a restart is dropped.
  - **The weekly limits and their projections are not touched,** nor is "the readings have stopped".

  The rest of this section, and its examples of the session, say what holds for a line that does ring.
- **Where a warning goes.** Three places: (1) a **Web Push to every paired device**
  (`limitWarning` in `server/lib/chat-push.mjs`; see "Web Push" under the chat), urgent,
  at any hour, which is the one that reaches the phone; (2) ntfy and `#pepper`, like any
  alert; (3) an **event to the lead** (see "Events"), held in quiet hours. With the chat
  or Web Push off, a warning still goes to ntfy and `#pepper`.
- **When.** A notifier pass runs right after each `/usage` poll (the registry's `then`,
  `server/collectors/registry.mjs`), besides its own five-minute tick, so a warning is as
  late as the poll (five minutes at most) and not the poll plus the tick. When the poll
  ends while a pass is already under way (the tick began a moment earlier, on the old
  reading), one more pass follows that one; a timer's own run that meets one under way
  is skipped, as for every collector. A `then` that would loop is refused when it is
  registered (a collector naming itself, or a chain that leads back to its start: each
  run would start the next with no timer between them, `claude -p "/usage"` back to
  back): the collector keeps its own interval, the link is dropped, and the log says
  `registry: b then a would loop (b > a > b); registered without it`.
- **The devices are owed it on their own.** Landing on the devices or on either alert
  channel marks a warning told, by the same rule as for any alert, so `#pepper` never
  gets it twice. But the device push is tracked apart: `limitWarning` answers `{ tried,
  reached, missed }`, and a device the push service did not take it for (refused, failed,
  dropped from the send queue, or the call threw) is tried again **alone**, with no second
  ntfy or `#pepper` post, up to three times or until the window resets, whichever comes
  first. The tries are at least four minutes apart, counted from the telling and then
  from each try: two passes can be seconds apart (one after the poll, one on the tick),
  and a pass that comes sooner leaves the debt as it is. A device whose subscription is
  gone is not tried again, and with nothing to try (push off, no device) nothing is owed.
  The third failure is logged. When the session goes on to 95%, that telling takes over
  whatever the 80% one still owed, so no late 80% line follows it. A warning that landed
  nowhere is told again whole on the next pass, like any alert.
- **What it says.** `Claude session at 80%, resets 5:30 pm`; `Claude week (all models) at
  90%, resets Mon 7:00 pm`; `Claude week (Fable) at 91%, resets Mon 7:00 pm`. The percent
  is the reading's own; the reset is the server's local time, with the weekday when it is
  not today. A model's name is said only when it is plain and short, else "one model". A
  jump past both session steps between two readings is one message.
- **Once per window.** A warning's key holds its step and its window's reset time
  (`limit-step:<label>:<step>:<reset in ms>`), and a told key is kept until that time has
  passed, even when the reading dips under the step and comes back (the history holds a
  dozen such dips). A new window is a new key. `/usage` prints one window's reset a minute apart from poll to poll (5:29pm, then
  5:30pm; every reset in three months of history sat within a minute of a 10-minute
  mark), so the window is named by its reset rounded to 10 minutes of local time; keyed
  on the printed minute, one window would warn again at every flip. A reading with no
  reset has no time in its words, and its key is kept for five hours once told.
- **Unless the limit has been reset.** Any told key, with a reset time in it or without,
  is forgotten as soon as its limit is read under 40% (`RESET_BELOW_PCT`, half the
  lowest step): that is a new window, whatever the printed reset says, and the old key
  would hide its warning. With no reset time every window has the same key. With one, a
  limit can be reset before its printed time (once in 85,254 readings: on 2026-10-19 a
  weekly limit went from 93% to 0% eight and a half hours early; until 2026-11-18 its
  key would have been kept those hours). Only the reading of this pass counts: the
  usage panel while it is current, never a figure from the history of readings, so an
  old low reading forgets nothing. A key that is live is never forgotten, and a dip
  that stays at 40% or over is still one telling. What the forgotten key still owed a
  device goes with it, and the log says so once for the limit, naming it and nothing
  else (`push: Current session read under 40%; its told warnings are forgotten`). The
  caps below still hold after such a reset.
- **A backstop under the keys.** Whatever the keys miss (a reset that starts to move off
  its 10-minute mark, a reading whose reset comes and goes) is held by two caps: a limit
  is told at most once in 30 minutes unless its step rises, and at most six times a
  step in any 24 hours, for the steps it has (`dailyMax`): 18 for the session (80%, 95%
  and the full line), 12 for "Weekly · all models" (90% and the full line), 6 for a
  model's own week (90%). Six because 24 hours touch at most six session windows, so the
  session's 18 is exactly what an honest day can need. (It was 12 for every limit before
  the full line.) A warning over a cap is put off, not dropped: it goes on
  the first pass with room. The tellings of the last 24 hours and what the devices are
  owed live in `server/data/notified.json` beside the told keys, under the one name
  `limit-step-state`, read strictly (anything not in shape is dropped). The file is
  written whole each pass through a temp file and a rename, mode 0600
  (`server/lib/sent-store.mjs`): a crash mid-write leaves the old file, never half a new
  one, which would read as empty and tell every live alert again. What such a crash does
  leave is its temp file (`notified.json.tmp-<pid>-<random>`, 0600, holding what the
  file holds); the server removes those at start, before its first write, and logs how
  many (`sweep`: names of exactly that shape, a process id and 8 lower-case hex digits,
  in that folder, left alone if changed in the last minute by their own `lstat` time,
  since that may be a write still under way; a link removed and never followed, the file
  itself untouched).
- **Never from an old reading.** Like every push, only from a usage panel that is current
  (`ok`); and a reading whose window has already ended warns of nothing. No ack applies:
  only `cron` and `service` alerts can be acked.
- **Not done here.** No quiet hours on the device push (no other alert push has them;
  the phone's own Focus decides at night). The steps and the caps are not in config.

