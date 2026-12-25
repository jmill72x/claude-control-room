### New, where you are: one new thing a day, at the top of Chat (board 9acd3270; built 2026-12-25)

A new thing that is only listed on another tab is easy to miss. So Chat has one line, on the iPhone and the iPad: "**New: Desks.** Tap a chip
in the row under Needs you, …" with **Show me**, **Not for me**, a cross, and under the cross **Stop showing new things here**.

- **The things are [Try it once](try-it-once.md)'s own rows,** the newest first: only those for this device, that this server names, that have a place to open, are not a month old, and of which he has said nothing on any
  device. One he has [used on this device](used-on-this-device.md) already is passed over. Listen is not among them: whether it can be played is known on the Overview alone.
- **One thing a day on each device,** by the device's own calendar. The same line stands there each time Chat opens that day, until he taps something on it. A thing comes on two days at most, the ones not shown yet first.
- **The taps.** Show me opens the place, and the thing is not said there again on that device; it comes up on the Overview too, three at a time, for Worked. Not for me is Try it once's Hide: gone on every device, with Undo for ten seconds, and the
  lead hears of it as of any Hide. The cross ends it for today and sends nothing. The stop is for this device, with Undo, and if the browser can't keep either, the line stays as it was and says so; the way back is then in Chat's settings, "New things in Chat".
- **It never comes up under his finger or his eyes.** It comes only in the first four seconds after Chat opened or came back into view, with the thread at its end, and not later in that visit. It hangs over the thread from a strip with no
  height, so nothing moves as it comes or goes. It shows only where the first message since the last one he wrote in Chat (an answer from a card, a Shortcut's message or one that arrived over five minutes late doesn't count; what the lead wrote while his was on its way is still to read) and the message box are clear of it by 16 px; scrolling up or a new message that needs the room sends it away. No button takes a tap for 700 ms after it came or
  moved, or after a scroll.
- **Not at all** while an approval card or another ask is up, the [line about cards that refused themselves](ask-me-again-in-chat.md) stands, the answer buttons stand under a message or a tap on one waits, a voice note runs, anything is written and not sent, the cursor is in the box, a message is being looked
  for, the chat's menu, search, settings, a picture, an item's sheet or Find is open, or Jarvis is offline or not answering.
- **Kept in the browser only** (`jos-new-here`): the day, the thing, how often each was shown, the stop. A browser that keeps nothing shows no line. If the answers can't be read, there is none either.
- **Off for all:** `NEW_HERE_ON` in `web/src/lib/orbit/new-here.js`, then a build of the page. No restart.
- Code: `web/src/lib/orbit/new-here.js` (rules and words), `web/src/orbit/NewHere.jsx`, `new-here.css`. Tests: `web/test/orbit-new-here.test.js`.
