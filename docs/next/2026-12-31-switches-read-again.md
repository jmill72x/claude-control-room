# Switches read again without closing the settings (built 2026-12-31, staged; needs a page build)

Setting up backup alerts, counting the iPhone and then moving the feeds off Discord, all in one visit to Chat's settings, ended in a tap that seemed to do nothing. Switches still showed what was not ready when the settings opened, offered **Move them anyway** over that old list, and the server refused it. The refusal stood at the end of the section, off the screen.

**Now**

- **Switches reads again** after every act in the part above it (a proven test, a count, its undo, a new private name), also one whose answer was lost, and each time the section comes back on the screen.
- **The ask reads first.** A tap on "Move them off Discord…" or on "Turn it on…" of Start Jarvis without Discord opens its ask only over an answer just read. With no answer it doesn't open, and the row says so.
- **A list that is new holds the button under it** for 0.7 seconds, because it can now change while the ask is open.
- **A refusal is said at the row he tapped,** and is scrolled onto the screen once the row has settled. That goes for every row, and for a Face ID he puts away.
- **An ask stands open only while its row offers the choice.** If Jarvis drops off as he taps, the row says why, the ask is forgotten and doesn't open by itself later.
- **A list that could not be read again closes the ask over it,** and the row says so. Unless a change is under way: that one ends the ask itself, and the server checks its list. An older reading that fails after a newer one arrived closes nothing.
- **Every reading gives up after 10 seconds,** also the first one, which then says so and offers **Look again**. At a row the words are "Tap it again.", since the button there is the row's own. An answer cut off on its way is a failure, not an empty list. If he has scrolled away from the row by then, the page stays where he is.
- **"Waiting for Face ID…"** stands only on the button whose own change waits for it.

The server is unchanged: who may switch, Face ID, and that it takes a tap only over the very list the page showed.

**Left**

- Another device can still change the list between the reading and the tap. The server refuses that as before, now at the row; the next tap reads again.
- "Done: …" still stands at the end of the section. The row itself shows the new state.

- On an iPad held upright the section may never fully leave the screen, so scrolling reads nothing again there. An act above it, the way back to the page and an ask still do.
- When the list grows or shrinks under an open ask, its buttons move by those lines (28 to 48 px). The main one is held for the 0.7 seconds.

**Walked** on 2026-12-31 in headless Chromium on a scratch server, at 393 px and at iPad width both ways round: the whole path from backup alerts to JarvisOS only and back without closing the settings, refusals with the row whole and cut off, a cut connection, a reading that hangs, a double tap, Face ID put away, and Jarvis dropping off as he taps. Nothing had to change.

**Not checked:** a real iPhone or iPad, Safari, and Face ID itself. When an ask may stand, what closes it, the time limit and the words are tested as plain functions (`web/src/lib/orbit/switch-ask.js`); how `Switches.jsx` uses them is only matched in its source, so a later change there needs a walk again.
