## 131. Retiring Discord, Phase 1, the Control Room's half: alerts reach the devices when Discord is switched off, the poster is the pinned release, its exit 0 fails closed, and the switch is read and watched (board e5157761; built 2026-12-18 on `pepper/discord-retire-push`, off main 8bf169a; staged, not committed; inert until the switch file exists; a restart takes it live, no web build)

Jeff, 12-17: "Discord is about to get deprecated". The spec is
`~/.local/state/jarvis/designs/2026-12-15-retire-discord-phase1-spec.md` on the mini, with
Ultron's 12-15 rulings (GO once they are in). This run is Ultron's M5 and M9, plus the
parts of M1, M6 and M7 that are the Control Room's. README: "The Discord switch".

**What changed.**
- **M9, the pinned poster** (`notify.mjs`): `DISCORD_POSTER` is
  `~/Projects/.worktrees/jarvis-release/bin/discord-post`, not the development checkout's.
  `notify.test.mjs` reads the poster's wording from the release's
  `jarvis/discord_post.py`, checks that `DISCORD_POSTER` is that release's wrapper and that
  the wrapper loads the package beside it, and pins the `[discord] posted N message(s) to
  #<feed>` line. Today the release's and the development copy's `discord_post.py` are the
  same file.
- **M1, exit 0 fails closed** (`publishDiscord`): the runner now hands stdout to `report`
  as well as stderr. Exit 0 counts as sent only with the posted line on stdout. With the
  switched-off line on stderr (`[discord] kept in the feed; Discord is switched off`, the
  spec's words) the answer is `{ sent: false, skipped: true, kept: true }`, and that line
  wins over a posted line beside it. Exit 0 with neither is not sent, with one log line.
  The switched-off line's test is skipped until the pinned poster has the switch; it then
  checks the line is in its source as a double-quoted literal, beside the `jarvis-os` path.
- **M5, the device leg** (`sendAlert`, `lib/alert-devices.mjs`, `alertCopy` in
  `lib/chat-push.mjs`): when the switch reads on at an alert, or the poster says it kept
  the post, the alert also goes to every paired device, after the Discord half. The words
  are ntfy's fixed words for its title, titled `JarvisOS`, urgent unless the priority is
  low or min, with no Topic, a 6 h TTL and a tap to `#feed`. It counts as delivered only
  when a push service took it for at least one device. A 429 or other refusal, a push
  still going after 15 s, push off, no device and a throw are not delivered, and a kept
  post never counts as sent. `sent` is now ntfy, or a real Discord post, or a delivered
  leg. This covers every `sendAlert` and `sendAlertOrThrow` caller: the brief's five sites
  (the two heal notifies, the ingest-off alert, the chat's alert, the heal page), the
  switch pages, the tunnel, card-watch and ingest-refusal alerts, and the notifier's
  entries. With the switch off and a real post, there is no leg and every answer is as
  before.
- **M6, the read rule** (`lib/discord-switch.mjs`): the switch is
  `~/.local/state/jarvis-os/discord-feeds-off`, on only for a regular file of this user's
  read by `lstat`. A link, folder, FIFO, socket, another user's file or an lstat error is
  off, with one `discord switch …` line a spell. Its absence is off and quiet. The table
  `server/test/fixtures/discord-switch-cases.json` (12 cases) is meant for the lead's
  Python test to run too.
- **M7, the watch, server half** (`lib/discord-switch-watch.mjs`, `server.mjs`): it reads
  the switch at start (after the chat's push is set up) and every minute, and keeps
  `{ on, since }` in `server/data/discord-switch.json`, where `since` is this server's
  first-seen time, never the file's mtime. A change, or a start that finds it on with no
  record, is told once through `sendAlertOrThrow` at high priority, with fixed words and
  the new ntfy titles `Discord switched off` and `Discord switched back on`. One not told
  is tried again at most every 15 minutes. The start line says `discord: the switch
  (discord-feeds-off) reads off: alerts post to Discord`.

**Choices to defend.**
- The leg is fixed words, not the alert's text. An alert's text could go through Web
  Push, which is encrypted to the device, but the fixed words match ntfy's rule
  (704e981b), and the poster keeps the whole text in the Feed tab, where the tap goes.
- The leg goes through its own push kind, not the local-alert store. These are the
  server's own alerts, already shown on the page. The store would show them twice in the
  strip and use up the local alerts' shared push caps (3 an hour), which Jarvis's own
  "Jarvis down" alerts need. The leg has no cap of its own. Alerts reach it at most as
  often as they reached Discord before: the notifier repeats only what was not sent, and
  the push queue (4 in flight, 16 waiting) bounds a burst.
- The leg runs on the poster's skipped answer **or** the server's own read, so an older
  poster that knows no switch still gets the devices (Discord gets it too then). It does
  not run when Discord merely fails with the switch off. That is today's behaviour, and
  the brief's scope. See the idea below.
- The switch's read rule deliberately does not reuse `killSwitch`, which reads an error
  as on (Ultron's M6).

**Verified.** Server, in this sandbox: before, 8bf169a gave 2940 tests, 2868 passed, 72
failed. After, local TZ and `TZ=Asia/Tokyo`, both under umask 077, each gave 2993 tests:
2920 passed, 1 skipped (the switched-off line's pin, above), and the same 72 failed, by
name. The 72 are the sandbox's own (a world-writable temp folder, real ps, sips, sockets and chat-pair).
Web: 482/482, the same before and after (nothing under `web/` changed). New test files:
`discord-switch.test.mjs` (20 tests, every case of the table built on disk, the EACCES one
included), `alert-devices.test.mjs` (13), `discord-switch-watch.test.mjs` (13). There are
new cases in `notify.test.mjs` (M1, the M9 pins, the real runner's stdout, the ack's
skipped words) and `chat-push.test.mjs` (`alertCopy` through the real routes and push
encryption: two devices, a 429, push off). Mutation: 73 single changes plus 5 no-op
baselines, all 73 caught. They cover each line of the poster reading, each part of the
leg's "delivered", the pending wait (unref, clear), each push header, each read-rule
branch, the spell lines, each watch rule (record, retry wait, one at a time, a newer
change) and the server.mjs wiring. **Not verified:** a real push to a real phone, a real
restart, and the real switch file. None was made, and none should be made before the
lead's half and the pin are live.

**Go-live.** Order, per Ultron's M1: this branch first (C&P, then one Control Room
restart; no web build, no config), then the lead's half (Vision/Jarvis: `discord_post.py`'s
switch and outcome lines, `routine.py`'s `alert()`, `chat_post.py`), then the release pin.
After the pin moves, the skipped M1 test in `notify.test.mjs` runs and must pass. Only
then may Jeff make the file by hand. Until the file exists this branch changes three
things: the poster's path, a post with exit 0 and no posted line now counting as not sent,
and one start line.

**Left for later (the rest of Phase 1's Control Room side, not built):**
- Built since: `parseLine` (M8, L1, L2) and the `Feed.jsx`:35 reword are §133; the event
  to the lead, `/api/dashboard`'s `discordSwitch` with the banner, and the "feed lines
  disagree" check are §134. Still open from this list: L9's collapse of consecutive retry
  duplicates.
- `feed.js`'s unread mark (`jos.feed.seen`, `unreadAfter`).
- The board token's #pepper half (`lib/board-token-push.mjs`): with the switch on, a kept
  post is not `sent`, so that half is tried until its tries are used up, and each try
  leaves a kept line in the feed. Its devices half already reaches the phone. It needs
  its own end word, `kept`, in the marker. Ultron should look first.
- `sw.js` tags any `JarvisOS`-titled push as `jos-chat`. On a device where the service
  worker shows the push (before iOS 18.4), an alert copy can take a "New message"
  notification's place, as the limit and token pushes already can.
- An idea, not in the spec: the device leg could also run when Discord fails with the
  switch off and ntfy failed too. Today such an alert waits for the notifier's next pass.
