### Re-sends of pushes nobody opened (board a75fa56b; built 2026-12-15, off by default)

A Web Push to the paired devices goes once, and one that lands on a phone in a pocket
sits there. With the Switches' "Send a notification again when I haven't opened it" row on
(its default is config's `"repush": { "enabled": true }`; push must be on), the server keeps
a short ledger of the pushes that reached a device and that nothing has acknowledged
(`lib/repush.mjs`), and sends each again every 10 minutes, at most 3 times. Off, nothing
is noted or sent and every push is as before; what was waiting when it went off is forgotten.

- **What:** the approval card's push, the "New message" push and a local alert's push
  (never an info alert or a `jarvis-back` one). `"kinds": ["approval", "alert"]` narrows
  it. Limit warnings, "Jarvis is offline" and the owner's own reminders ("Remind me", above) are not re-sent.
- **Acknowledged**, from what the server already records: a device that takes pushes had
  the Chat tab's stream open at or after the item's last push; for a local alert, also a
  signed-in request from such a device since (`lastSeenAt`, which moves at most once a
  minute), an ack on the page, its caller's clear, or the kill file `local-alerts-off`;
  for a card, no card left open on the page. A paired device with no push subscription
  never counts: it was not told, and a desktop browser that takes no pushes, left on the
  Chat tab (or a hidden page asking for new messages each minute), would end every
  re-send unsent. A push that ends
  before any re-send writes no line; the log has one line a day with their count by kind
  and reason (`repush: in the last day 14 pushes needed no re-send: approval answered 9,
  chat opened 5`), so a day where everything "was opened" can be questioned.
- **What it says:** one of three fixed lines ("An approval card is still waiting", "A
  message from Jarvis is still unread", "A local alert is still not acknowledged"), never
  a message's text, a tool's name or an alert's own words.
- **Quiet hours (22:00 to 07:00):** a re-send due then waits for 07:00 and goes if still
  unacknowledged. An approval card, a `critical` alert and a `jarvis-down` alert do not wait.
- **Limits:** one re-send a minute's pass, never two within 2 minutes, 6 an hour and 20 a
  day over all (2 an hour and 6 a day kept for the urgent ones), 6 a day for one alert key.
- **A restart:** the ledger is `server/data/repush.json` (0600; kinds, alert keys, counts
  and times, no text). Nothing restored is re-sent in the first 5 minutes, then one at a
  time, and the counts go on from the file. It is read only as a regular file of at most
  64 KB, never through a link and never waiting on a FIFO (below).
- **At the cap** the log says so and nothing further is sent: there is no Pushover (or
  other) tier in this code. The approval reminders and the alert strip carry on as before.
- **The kill file:** `touch ~/.local/state/jarvis-os/repush-off` stops every re-send at
  once, no restart (read each minute; a file that can't be read counts as there). Pushes
  are still noted and acknowledged meanwhile, so removing it sends only what is still
  unopened. The first pushes are never affected.

The log lines start `repush:`. To switch it off for good, remove the key and restart.

