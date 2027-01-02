### The Discord switch: alerts to the devices when Discord is off (board e5157761; built 2026-12-18, inert until the file exists)

Retiring Discord, Phase 1 (spec `~/.local/state/jarvis/designs/2026-12-15-retire-discord-phase1-spec.md`
on the mini, with the reviewer's rulings). One file switches the Discord leg off for
everything that posts through `discord-post`: `discord-feeds-off` in the JarvisOS state
folder (`~/.local/state/jarvis-os/`, which the agent fence guards whole; the owner makes or
removes it, never an agent: with Face ID from the Switches' "Feeds and alerts" row, above,
or by hand at the Mac mini). While it is on, the poster keeps each post in the
feed log (the Feed tab) and sends nothing to Discord.

- **The read rule** (`server/lib/discord-switch.mjs`), the same in the lead's Python: the
  switch is on only when `lstat` works and the path is a regular file owned by this
  user. Nothing there is off, quietly. A link (even to a good file), a folder, a FIFO, a
  socket, another user's file or an `lstat` error is off too, with one loud
  `discord switch …` line a spell: anything in doubt keeps Discord posting. This is the
  opposite of the kill switches (`lib/kill-file.mjs`), where a file that can't be read
  reads as on. Both sides run one table of cases,
  `server/test/fixtures/discord-switch-cases.json`.
- **The device leg** (`notify.mjs` `sendAlert`, `lib/alert-devices.mjs`, the push
  service's `alertCopy`): when the switch reads on at an alert, or the poster says it
  kept the post (`[discord] kept in the feed; Discord is switched off` on stderr), every
  alert that goes through `sendAlert` also goes to the paired devices, after the Discord
  half: ntfy's fixed words for its title (`Job failure: details are in JarvisOS.`),
  titled `JarvisOS`, urgent unless its ntfy priority is low or min, no Topic, kept 6 h for
  a phone that is away, a tap opening the Feed tab [at its post](a-tap-opens-the-post.md). Never the alert's own text. It counts
  as delivered only when a push service took it for at least one device; a 429 or other
  refusal, a push still going after 15 s, push off or no device paired are not, and a
  kept post is never a sent one. So with ntfy down and the leg not delivered, the
  notifier and the retried alerts try again as they do for a Discord failure.
- **One ping, not two** (board 30c7d80c, 2026-12-21; `sendAlert`'s `covered`). The device leg
  is left out when the devices already have the thing from a push of its own; the alert then
  counts as sent, or the notifier would send it again every five minutes. The Feed and ntfy
  still get it, and one log line says it (`push: an alert's device copy was left out …`).
  Asked only while the leg would run, so with Discord on nothing changes. **Any doubt sends
  the ping:** a missing answer, a throw, or anything but a plain `true`. Three alerts can be
  covered:
  - **"N sessions are waiting on you"** (`lib/alert-covered.mjs`): every session in it waits on
    a permission prompt, every open ask has a chat card of its own that offers Allow, and the
    push for that card reached every push-taking device (`approvalReached`, kept in memory, so
    nothing pushed before a restart counts). A question, an idle session, a session outside
    the chat, a Deny-only card, a failed push or a device paired since: the ping goes. The live
    hooks name no tool, so such a wait is matched by the label of the card it opened with, and
    only by a card relayed in the two minutes before it.
  - **A limit warning, or "the readings have stopped"**: its own push reached a device and
    missed none.
  - **The approvals notice at each start**: it says exactly what the last one said (mode, kill
    file, rules, hidden characters and, under the page's own rules, a hash of its allowlist, whose
    change the notice names; `told` in `data/chat/approvals-mode.json`,
    `lib/approvals-mode-note.mjs`) and the Feed has it. Any change pushes, and so does the first
    start with this code. `told` moves on only once a notice was sent, and approvals switched off are
    told at each start until one is.
- **The watch** (`lib/discord-switch-watch.mjs`): the switch is read at start and every
  minute, and its state is kept with the time this server first saw it in
  `server/data/discord-switch.json` (never the file's mtime, which whoever made it can
  set). A change is told through `sendAlertOrThrow` at high priority, in fixed words
  (ntfy titles `Discord switched off`, `Discord switched back on`); so is a start that
  finds the switch on with no record. One not told is tried again at most every 15
  minutes until it goes. The start line says `discord: the switch (discord-feeds-off)
  reads off: …` or `… on: …`.
- **The lead's event** (board bd50bcd2; `lib/events.mjs`, `discord`): each change the
  watch tells (either way, a change while the server was down, a start with it on and no
  record) is also one event to the lead, source `discord`, type `discord-switch`, data
  only, in fixed words with the time this server first saw it (`Discord switch: Discord
  is switched off (…), first seen by the JarvisOS server at 14:05. …`). Told at any
  hour, at most six an hour and 24 a day, counted toward nobody else's caps; past that
  the newest is held and told at a later pass, saying how many changes it stands for.
  The events kill switch holds it like any event. With the chat off there are no events,
  and the log says so once. No socket source may be named `discord` or `discord-…`.
- **The feed check** (Ultron's 12-15 M7; `feedDisagrees` in the watch): each minute's
  pass with no change reads the Feed (the Feed tab's own reader, `lib/feed.mjs`, so the
  same cache) and counts the posts stamped more than 2 minutes after the switch's
  first-seen time that went the other way: sent toward Discord (`pending`, `ok`,
  `partial` or `failed`) while it reads on, or `skipped` while it reads off. `unknown`
  and a post with no state say nothing. A disagreement is one log line a switch spell
  (`discord switch: it reads on (Discord switched off) since …, but N feed posts since
  then went to Discord all the same; …`) and one event, type `discord-feed-disagrees`,
  with the count, for posts newer than the last told, at most one in 6 hours. The newest
  told post's time is kept in the record as `feedToldUpTo`, so a restart does not tell
  the same posts again; a change of the switch starts afresh.
- **The banner** (`web/src/orbit/DiscordBanner.jsx`, `discordBanner` in
  `web/src/lib/orbit/feed.js`): `/api/dashboard` carries the watch's view as
  `discordSwitch: { on, since }` (only those two; left out before the watch's first read).
  While it reads on, a band under the alert strip on the Overview and the Feed tab says
  `Discord is off for the feeds since 2:05 PM; they go to the Feed tab.` ("yesterday 2:05 PM", or
  "Tue 12-15, 2:05 PM" further back), with the link off the Feed tab. Paper tokens only,
  dark with `.o-recover`'s values. An older server sends no key, and the page shows no
  band.
- **Not built yet:** the Feed tab's unread mark, L9's collapse of retry duplicates, and
  the brief's line (the lead's routine). The released channel names only the event types
  it lists, so until a channel release adds `discord-switch` and
  `discord-feed-disagrees`, the lead sees these as `event="unknown"` with the words
  intact. The lead's poster, routines and pin land after this; the switch is not to be
  made before all three are live.

