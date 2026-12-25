### On the desk: the counts in large type, on a screen that stays awake (built 2026-12-24; page only)

**On the desk**, in the header of the Overview on every device, fills the page with three things in large type: "2 things need you." (or "Nothing needs
you."), what runs now with the agents' pictures and names, and what comes next with where the session is heading. Its address is `#stand`. On a stand it is
for the whole day; on a phone, a quick look, laid out for one hand.

- **Nothing private on it but an open approval card.** It says counts, agents' names and the names of the scheduled jobs. An item's title, an alert's text and a
  run's task are one tap away: a tap on a part opens the page at that part, and a tap anywhere else, Escape or **Back to the page** opens it as it is. Back then does not return to it.
- **An open approval card is drawn in full, with Deny and Allow once.** It is Needs you's own (`HomeCard.jsx`), with every hold and check it has there. A tap on
  it never leaves the screen, and nothing on the screen takes a tap in the second after it opened or a card came or went. A card that refused itself has its line and buttons too.
- **From 10 PM to 7 AM,** by the device's clock, it is black, with a dim clock and the one count. A card lights it for as long as the card is up. One that refused itself is a dim line only.
- **It stays awake** by the browser's Wake Lock, asked for only while this is open, again each time the page comes back into view, and each minute after a refusal. The line at the bottom says how it is:
  "This screen stays on until 9:00 PM.", or "This screen will sleep as usual." in a browser with no such lock (an old one, or plain http). Where the browser has one and refused it (Safari after a reload, a low battery), the button **Keep this screen on**
  stands there instead and asks again inside the tap; a second no is said beside it. A tap on it stays on the screen.
- **It ends itself after 12 hours,** never under an open card. A new build reloads the page under it, and that is the same 12 hours (`jos-stand-at` in the tab's own storage).
- **Never "nothing" from an old list.** The count is Needs you's own number and has its rules: a list that is loading, old or half read says so. When the server can't be reached, that is said too.
- It reads what the Overview reads, and the line that a tap is coming, and sends nothing of its own but that line's **Not for an hour** and its Undo. Left open it does not count as the device in his hand (that takes a touch), nor as him being here for Since you were last here.
- Code: `web/src/lib/orbit/stand.js`, `wake-lock.js`, `web/src/orbit/Stand.jsx`, `useWakeLock.js`, `stand.css`. Tests: `web/test/orbit-stand.test.js`.

