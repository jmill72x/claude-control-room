# Closed cards go with their line (built 2026-12-25 on "Ask me again, in Chat" and two builds then in review, staged, not committed; needs a web build and no restart)

A card that refused itself stayed over Chat's message box for up to 50 minutes with its own Dismiss, also after Ask me again. Now it goes as the line about it is answered, on every device, and one tap clears several before that. How it works is in [the README's section](../readme/ask-me-again-in-chat.md).

**Choices**

- **The status already tells it.** The server lists the refusals nobody answered yet, and counts those before the newest 50. A closed card that is in neither was answered. So there is no new store, and no server change.
- **Only a status takes a card away,** since the word that a card refused itself comes just before the status that lists it. As a stream opens the status comes first, and an answered card is not drawn even for a moment.
- **Dismiss all is this device's own,** as each Dismiss is. It is not Leave it: the line stays for him to answer.
- **Closed ones above, waiting ones below.** The block stands on the message box, so what goes above a waiting card does not move it. The list scrolls by itself when it is long, and Safari keeps no place in it, so the page does that by measure on every device.
- **A press under a closing sheet** (`after-close.js`): a second sheet that closes knows of it, a right click is none, and a mouse's is over as it lifts.
- **A line that can't be drawn** no longer holds back the question of the day or the line about a new thing.
- **A quoted line in a list, or far in,** counts as quoted too: no buttons that take him to a page.

**If this has to come out:** revert the commit and build the web page. Nothing on file changes.

**Checked.** Web suite: all 1,764 pass, in New York and in Tokyo time. Server suite, which this build does not touch: the 81 known sandbox failures and one more in the timed restart's tests, which passes alone three times of three. Deliberate breakages: 68 of 68 caught in the code, 8 of 9 on the drawn page.
The other lets a later word bring an answered card back; on the page it goes again before it is drawn, and the test of the code catches it. A headless Chrome over the real chat and card routes at 390 and 820 px, light and dark: a waiting card under four closed ones, the line answered on the other device, a
reload, closed cards that came after the waiting one, Dismiss all, a call that is still open after all, and an Allow that came too late. Allow moves by less than one pixel, and is there in every frame.
**Not checked:** a real iPhone or iPad, Safari's engine, VoiceOver, two waiting cards at once on a drawn page (the code's test has them), and a line that can't be drawn on a drawn page.
