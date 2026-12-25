## 200. On the desk: the counts in large type, on a screen that stays awake ("single pane" build 38; built 2026-12-24, main `5791f45`; page only, so a web build and no restart)

README "On the desk" has what it shows and its rules. The plan had it for the iPad and the Mac; Jeff wants it on every device, so the phone, held upright in one hand, was laid out first.

**Where it differs from the plan, and why**

- **The agents are a row of pictures, not the work map:** the map draws every agent's day with its counts, and across a room, or 390 px wide, it can't be read. The row has who builds, reviews or works now, six at most.
- **The session's words are Up next's,** with a range or "would be full at about" when that is what the server says. Without its reckoning only the end is said.
- **A card that refused itself does not light the night.** Its line stands until he taps it, so it would have lit the room until morning. It is one dim line.
- **No row in Try it once:** the list is still at its eight, none of them answered as far as the code can tell.
- `nav.js` and `needsCount.js` did not change: the swipe is off by the page's own mark (`data-noswipe`), and the count comes from `needs.js`, since `needsCount.js` holds a number only while Needs you is drawn.

**Choices**

- The browser's full-screen mode is not used: from the home screen there are no bars, and an iPhone has no such mode for a page. In a Mac's browser the window's own bars stay.
- An approval card shows its whole command, in a room. He can't answer what he can't read.
- The names of scheduled jobs show, as the plan has them.
- Hidden for a while (a phone locked), it goes on when the page is back, until its 12 hours are over.

**Checked.** Web 1,370 of 1,370; server 4,213 tests with the 81 known sandbox failures and no other. Deliberate breakages: all 24 caught. Headless over the real chat routes, at 390, 820 and 1440 px and 320, each upright and on its side, light, dark and night: it fills the screen with nothing behind it, nothing cut or overlapping, no scroll but on a 320 px phone or under a card, 44 px, contrast 4.5, no title and no task anywhere; each tap opens its place; a double tap on the button leaves it open; a card that comes, lights the night, takes no tap in its first second, allows on one tap, and goes; the card's colours and sizes the same as in Needs you; a stand-in Wake Lock granted, refused, missing, and lost as the page hides; the 12 hours; the server gone.
**Not checked:** Safari; a real Wake Lock on an iPhone or iPad (from the home screen it needs iOS 18.4, as far as known); how dim the night is in a dark room; a screen left on for hours.

**Open:** nothing moves on the night's screen but the minute, so a screen that keeps an image (OLED) shows the clock in one place for up to nine hours.

**To take out:** revert the commit and build the page.


