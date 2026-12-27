### The full line and the back line: Jarvis at 100%, and after the reset (2026-11-20)

At 100% the lead goes silent until the reset, and the 95% warning was the last anyone
heard. Two more lines close that gap (board 1e2d7926, Ultron's 11-19 M5; the code is in
`server/lib/limit-warnings.mjs` and `server/collectors/notifier.mjs`, tested in
`server/test/limit-full.test.mjs` and `server/test/notifier-limit-full.test.mjs`):

- **The full line, at 100%.** `Jarvis is at the session limit until 5:30 pm`, or `Jarvis
  is at the weekly limit until Mon Nov 23, 7:00 pm`: the reset in the server's local
  time, with the weekday and the date when it is not today, and no time at all when the
  reading has none. Only "Current session" and "Weekly · all models" have this step, at
  100% or more. A model's own weekly limit ("Weekly · Fable") stops only the runs on that
  model, and the lead runs on the default model, so at 100% it keeps its 90% line and no
  full line (change `ruleFor` if the lead moves to a model with a limit of its own).
- **Where it goes.** The same Web Push to every paired device as a warning (urgent, any
  hour, titled "JarvisOS", a tap to the Overview, the same Topic, so a phone that was
  away gets the newest line), ntfy where a topic is set, and **`#jarvis`** in place of
  `#pepper`: the poster (`discord-post --agent jarvis`) posts to the feed the lead's own
  routines post to, through that feed's webhook in the Keychain (`FEEDS` in
  `server/notify.mjs` allows `pepper` and `jarvis`; any other name posts to `#pepper`).
  With `limitWarnings.sessionPush` set to `none` the session's goes to `#jarvis` alone, and the
  back line below rings nobody for it (the section above; the lead's event still goes).
  **No event to the lead:** he is the one at the limit, and the line is not in a step
  line's shape, which is what the event check takes.
- **Once per window, like a step.** It is the 100 step of the warning keys
  (`limit-step:<label>:100:<reset>`), carrying the 80% and 95% keys, so a jump from 70%
  to 100% is the one line, and everything above holds: the key kept until the reset or a
  reading under 40%, the device debt, the 30-minute and day caps.
- **The back line, after the reset.** The notifier keeps, beside its told keys
  (`limit-step-state` in `server/data/notified.json`, as `out`), each limit it told full
  and when. A limit is back when a current reading is under 100% **and** its window has
  turned over: the told reset has passed, the reading names another window (a reading
  with no reset time, or one that does not parse, names none), or it reads under 40% (an
  early reset). A dip to 99% inside the told window is not back. Once every limit told
  full is back, and no limit with a full step reads 100% or more now (the session can
  reset while the week is still full, even when the week's own full line has not gone
  out yet: then the session stays out with it), the notifier sends `Jarvis is back under the limit` to the paired devices
  only (no ntfy, no `#pepper` or `#jarvis`), and the lead gets one event. A device it
  missed is tried again alone, as for a warning; a new full line drops that debt. A stale
  panel says nothing, either way. A limit kept out more than eight days is dropped with a
  log line and no back line. The log says `push: back under the limit; the line went to
  N of N devices, the lead's event: made`.
- **The lead's "limit reset" event.** Source `limit`, type `limit-reset`, one fixed line
  (see "Events"): that he is back, and that messages may have come in while he was out,
  as a fact with no count and no message's words; how to act on it is the lead's own
  rule. It is told at any hour (messages that waited out the
  limit should not wait for 07:00 too), and the coalesce window, the caps and the kill
  switch apply as to any event. The jarvis repo's answer watch sends an `answer-watch`
  event of its own, with the count of unanswered messages, when one of the owner's
  messages actually waited; this one goes after every reset that followed a full line,
  whether anything waited or not. A full line that landed nowhere keeps nobody out, so
  no back line or event follows it.

**One-time setup** — the topic lives in Keychain, never in this public repo:

```bash
security add-generic-password -a claude-control-room -s ntfy-topic -w 'your-topic-here' ~/Library/Keychains/login.keychain-db
```

The server reads the topic from the login Keychain's file by name (`getTopic` in
`notify.mjs`, board 01c73164), not from the first keychain in the search list, so an item
in any other keychain is not read.

Pick something long and random — it is the only thing standing between the topic and
anyone who guesses or brute-forces it — and don't reuse a topic from another service:
a leaked topic should cost you one integration, not two. Subscribe to the same topic
in the ntfy app (iOS/Android) or at `https://ntfy.sh/<your-topic>` to receive pushes.

