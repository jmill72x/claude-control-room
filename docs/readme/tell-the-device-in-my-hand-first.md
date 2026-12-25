### Tell the device in my hand first (built 2026-12-23, off until its row in Switches says on)

With it on, an approval card buzzes the device the owner is using. The others get the same push a minute later, and only if the
card is still open. **When nobody is known to be holding a device, or anything about it is unknown, every device buzzes at once,
as with it off.**

- **What counts as in his hand.** The page says so itself (`POST /api/front`): with the first touch, then every 20 seconds at most,
  while it is on screen and was touched (a tap, a key, a word dictated) in the last two minutes. The server believes it for 45
  seconds. A page that is only open says nothing. The device must be a paired approver, and be able to show the card: it takes
  notifications, or its Chat is open. A mark is two times; it is kept in memory only, the newest of each device, and never logged. **The wait is:** the service
  log names the device in use when a card goes to it first, and says after how long it was put down ("a card went to <device> first; no longer in use after 12 s").
  Whoever can read that log, agents included, can read that.
- **What waits.** An approval card's push, and its reminder when that card has not waited before: one wait a card, 60 seconds at
  most. Alerts, chat messages, limits, a person's own reminders and re-sends go to every device at once. So does a card that a
  restart brought back.
- **The wait ends early**, and the others are told at once, when the device in use is put away (its page says so as it goes), when
  its marks stop, when the push to it fails or finds no room, when it is revoked, and when the switch goes off. A waiting device
  that is picked up is told then. An answered card tells nobody more.
- **Nothing waits in quiet hours** (22:00 to 07:00), and nothing waits that can't be noted in `server/data/owed-pushes.json` first
  (0600, gitignored; ids of devices and one time). A server that stops in that minute sends what it owed as it starts.
- **Under the row** the page says who is in hand now and who would wait. With this switch off the
  marks still go while **Tell me a card is coming** is on, and count for that alone; with both off the page asks once in ten minutes.
- **One log line a wait:** `push: a card went to <device> first; <device> was not needed (it was over within 20 s)`, or why the
  others were told: `it was still open 60 s later`, `no longer in use after 12 s`, `the push there failed`, `the switch went off`.
- **The backup ping and the longer alerts** read a waiting push rightly: `pushed` (above, "Approval cards left waiting") stays false
  until a counted device took it, and the wait is over before the backup ping first looks; a device about to be told is no reason
  for the alert's copy.

**To turn it off:** the same row. Code: `server/lib/front.mjs` (who is in hand, the wait, the file), `front-routes.mjs`, the hold in
`chat-push.mjs`; `web/src/lib/orbit/front.js` and `orbit/inHand.js`.

