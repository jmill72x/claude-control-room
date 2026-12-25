### Remind me: a time picked on a board item (board 54b42be4; built 2026-12-22, on whenever the chat is)

A due date sends nothing. **Remind me…**, on an open item's card on the Board and on its card in Needs you, does: at the time
picked, the paired devices get "A reminder you set", and Needs you shows the item with **Clear reminder** and **Remind me in 1 hour**.

- **The times:** In 1 hour, This evening (7 PM), Tomorrow morning (8 AM), or a day and time picked, 30 days ahead at most. From 6 PM
  the evening is Tomorrow evening; from midnight to 5 AM the morning is This morning. Each says its day and time, by the device's own
  clock, and that is what is saved. One an item, 30 on the board in all. Set, it shows there with Change and Remove, on every device.
- **Where it goes** stands above the times: the devices with notifications on. With none, or with the kill file there, it says that only
  Needs you would show it. For a time from 10 PM to 7 AM it says that a Sleep Focus can hide it. No quiet hours hold it: he chose the time.
- **In Needs you** a reminded item leads the list, after the approval cards, whatever tile or place is picked, also when it was put off with
  Not now and when it asks nothing of him (that card has no answer box and is in no place and no run). Clear reminder ends
  it; Remind me in 1 hour moves it, and the item goes back to where it was until then. Both name the reminder, since a plain OK on a card that waits for his word
  could be read as that. Not now ends the reminder too, on the card and in Answer one at a time: the one he saw at the tap, never one moved to a new time meanwhile. After a tap on one reminder's button all of them wait 0.7 s, so a
  double tap does not reach the next card's. Before bed has no row for it.
- **What it never does:** change the board, count as an answer or an OK, or tell the lead. Only a paired device with the owner's login may read or set
  one (`GET` and `POST /api/reminders`, `server/lib/reminders-routes.mjs`: Not now's guards, and no Shortcut key).
- **The item:** finished, its reminder is dropped within a minute, and not sent in that minute either. Marked done on the Board tab, the page asks for that at once and the
  card says "Its reminder went with it when it was marked done.", also when it is opened again. Opened again before the server had looked, the reminder is still set, and the card says
  that instead. Deleted or archived, nothing shows or goes; the entry
  is kept until a day past its time, so a board write that lost items and is put back has not lost their reminders. The file holds 60 with those at most: a new one then
  takes the place of the missing item's that was set first, never of one on the board.

**Once, across restarts** (`server/lib/reminders.mjs`). What is due is looked for once at the start and then every 10 seconds. The
file has "tried" before the push goes and "sent" after it:

| The server restarts | What happens |
|---|---|
| before the time | nothing is lost, nothing goes early |
| and was down at the time | it goes at the start; from two minutes late on it says "(was due 3:00 PM)", with the day when that is another one |
| after it was sent | nothing goes again |
| in the moment between "tried" and "sent" | it goes a second time under the same tag, which takes the first one's place without a sound. Losing it would be the other choice |

A push that no device took is tried again after 1, 5 and 15 minutes and then three times an hour apart (seven tries in all, counted in the file); after that the card says that no device
took it. A device that missed one another device took is tried alone, until a restart. A board that can't be read holds what is due until it can.

- **The clocks:** a reminder is kept as a moment and the zone of the device it was set on, so a change of the clocks in between leaves the
  time on the wall. A picked time that the change skips becomes the one an hour on, and the page says that one before it is saved; of one that comes twice it is the first, with its zone beside it.
- **Two devices:** a tap carries the time the page showed. If another device changed it meanwhile nothing happens, and the page says so and shows the new time.
- **The notification** has fixed words and, for a late one, when it was due: never the item. Its tag and its address (`#reminder/<16 hex>`) are a hash of the
  item's id and the time. A tap opens Needs you at the item, or says that the reminder is done with. No `Topic` and a tag of its own, so it replaces no other alert, and
  none replaces it.
- **The re-sends of unopened pushes** (`repush`, below) leave it out on purpose: it is not one of their kinds and tells them nothing, so it goes once also when nobody
  opens it, starts no re-send, and moves none that is waiting. The item stays in Needs you instead.
- **The file** is `server/data/reminders.json` (0600, gitignored): for each item its id, the time, the zone, the device's name, the tries and when it was
  sent. No words of the item, in it or in the log. One that can't be read whole never stops the server: it is set aside as `reminders.json.damaged`, every entry that is whole is kept, and Needs you says so
  until that line is tapped away.
- **The kill file:** `touch ~/.local/state/jarvis-os/reminders-off` holds every reminder's push, no restart. Needs you still shows what is due; removed, what was held goes with "was due".
- Code: `web/src/lib/orbit/reminders.js`, `web/src/orbit/RemindMe.jsx`, `useReminders.js`, `remind` in `server/lib/chat-push.mjs`, the push part of `web/public/sw.js`. Tests:
  `server/test/reminders.test.mjs`, `web/test/orbit-reminders.test.js`, `orbit-push.test.js`.

