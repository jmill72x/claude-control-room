## 195. An approval card takes one tap, not three (built 2026-12-23 over 91c8901 with §192 and its addition; merged as main ef2d639, live since 22:04 ET 12-23 per Jarvis's brief; page only, so a web build and no restart; Ultron's second read is §197)

Jeff: "It's already 3 clicks to approve. Approve, are you really sure, and dismiss." Three trees, each on the one before, to land one by one: **A** `fb94f1cb4d855dfc44c163127c50f0a47d714e43` (§192's addition, server), **B** `e0becfaef0934db8c616dfd80829fc343d909af3` no more Dismiss, **C** `3f52f078a2859e2dd2c27c8bce7dfaefdc5e3c20` one tap for Allow; then **D**, the fixes after Ultron's read, at the end of this section (this tree).

**B, what he gets.** README "A card that is over goes by itself" has the table. An answered card says its line and goes: 2 seconds for an answer from this device or another, 4 for one Jarvis moved on from (`SENT_SHOWN_MS`, `MOVED_SHOWN_MS`).

**Choices**

- **Dismiss is left on the cards that ended with no answer** (refused itself, out of time, terminal only): their line says that nothing ran or where to answer, and stays until he has read it. On the Overview a refused one stands in its own line until tapped, as before.
- **A tap that failed is kept on the card** (`failed`: which button, and whether it may have been taken all the same). While the request is open he can tap again. When it closes some other way, or the server lists it no more (`unsure`), the card says both and stays. Before this it could vanish with the stream, or say "Nothing was sent from here" over an Allow that may have gone. When only the word back was lost and the Allow was taken, it goes like any answered card. On the Overview, which has room for one, the next card carries the words.
- **What has gone is in this device's storage** (`jos.cards.gone`: ids and times, two hours), since the page's memory ended with a reload.
- **"Refused itself" gets past that list by a mark of its own:** "Allow sent" can be shown and gone before the word comes that the card had refused itself first.
- **An answered card's wait** (the dashboard's list is a poll behind) stays out of Needs you for its minute, though the card has gone (`answered`); it would have come up again as an alert.
- **On the Overview all of the page is still for a second** as the card comes, ends or goes: what is under it moves by a whole card.

**Checked (B).** Web 1,248 of 1,248 (14 new; the changed pins fail on the old page). 49 of 49 deliberate breakages caught. Headless, over the real routes and store, 390 and 820 px, light and dark: open, answered, answered on another device, failed, answered otherwise after a failure, the word back lost, refused itself, two in a row, no longer listed, a reload, the focus.
**Not checked:** a real iPhone or iPad; VoiceOver reading the line aloud.

**C, what he gets.** Allow once answers on the first tap (Jeff's yes, 2026-12-23). "Tap again to allow" and its code are gone (`ALLOW_ARM_MS`, `allowArmed`, `armedCopy`). In its place neither button takes a tap in the first second a card is up, nor in the second after its words change (`cardWords`: the request, "What this card is", why it is asked, whether Allow is there). The hold starts in the very draw that shows the new words. The verdict carries the hash of the copy drawn at the tap, the server checks it as before, and Enter still answers nothing.

- **The price:** a stray tap on Allow after that second now allows. The second tap was the only thing that caught one.
- **The lines that only follow the clock** ("Refuses itself at …") are not in `cardWords`; the counts of what keeps going are, so a card can be held for a second when a build ends.

**Checked (C).** Web 1,250 of 1,250; server 3,950 tests, 81 failing in the sandbox, the same names as on the base. 19 of 19 deliberate breakages caught. Headless with raw touches, 390 and 820 px, light and dark, Chat tab and Overview: a tap in the first moment, changed words (this one fails on B's page), the same words again, Enter, one tap, four more taps on the same spot with a second card behind it (none reached it). B's whole browser check again on this page, with one tap.
**Not checked:** a real iPhone or iPad.

**D, Ultron's read of the merged tree `9af810e2` (a GO with 2M/5L): both mediums and lows 3, 4 and 6 closed.** Page only.

- **M1, a card that moves under a finger.** The holds watched the card's words, never its place, so a line above it ("Couldn't check this card just now", a reminder) could bring Allow under a tap meant for something else. Now the row of buttons is measured (`lib/orbit/place.js`), and any move on the screen but his own scroll holds it for a second. **Not in a layout effect, as proposed:** that runs only when the card itself is drawn, and Stepping out or Before bed draw without it. A watch on the whole page (its changes, its sizes, its scrolls) looks before each paint, and the tap itself looks once more, so it needs no drawing in between.
- **M2, a card that left while his own tap waited.** The tap is on the card from the moment it is sent (`pendingTap`), as one with no answer so far, so every rule that keeps a failed one keeps it. On the Overview the next card waits for it too, and a visit to another tab and back does not lose it. For that wait to end, the request is given 20 seconds (it had no limit).
- **Low 3:** a second request under an id that has gone, and a late one, are shown (`stillWaits`). **Low 4:** the hold starts anew when the page comes back into view. **Low 6:** Refuse and Confirm on the Face ID card wait as the others do.

**Left on purpose (lows 5 and 7; what became of them is in §197):**
- **5:** the note of a failed tap lives in the page's memory; a reload clears it, and so does leaving the Overview once its answer has failed. He has seen the error once on the card.
- **7:** in `cat /srv/a | 2>/dev/null; grep word` the `grep` counts as reading a pipe (`shell-words.mjs`: the flag should be cleared at `;`, `&&`, `||` and a line break). It names no file, and the old rules were no stricter.

**Checked (D).** Web 1,279 of 1,279 (15 new: the watcher runs over a stand-in page with its own clock, the Overview's controller over answers that come late); server 4,008 tests, 81 failing in the sandbox, the same names as on the base. 39 of 39 deliberate breakages caught. Headless with raw touches, 390 and 820 px, light and dark, both tabs: a line comes above the card and the touch lands on Allow (in Chat one under the cards, since that block grows upwards), the page's own "Couldn't check" line, another card that grows, his scroll, a scroll by the page, back on the tab, an Allow with no answer while another device denies, one whose answer is slow, a second request under a used id. On the page of `9af810e2` that first touch allowed the card on both tabs, and the failed Allow was never said. The two older browser checks again, 140 and 72 checks.
**Not checked (D):** a real iPhone or iPad (its own scrolling, its keyboard, coming back from the lock screen); the Face ID card in a browser (its hold is read in the source and in the watcher's own tests).

**To take out:** D, C, or C and B: revert the commit, build the page. The storage entry is then unused and harmless.

