# Take me there (built 2026-12-25 on main fe022aa, staged, not committed; needs a web build and no restart)

A message of Jarvis's that asks for something in Chat's settings has a button that opens them at that row or part. How it works, with the list of words he can write, is in [the README's section](../readme/take-me-there.md).

**Order:** either way round. An older page shows the word as he wrote it; a page with the build on any server opens the place, or the section it would be in.

**Choices**

- **The words come from the rows' own ids,** so a new row of Switches has one with no other change. A test then fails until the table in the README has it too, because the lead writes from that table.
- **The button stands where the word stood,** and nothing else of the message changes. Moving it under the message would have left "Tap , then Start" in a sentence. On the last line by itself it is under the words, and that is how the lead should write it.
- **Told by the words, not by the buttons:** a message with a line that starts as a choice does has none, also when its choices got no answer buttons, or lost them. He decides from that one too.
- **The rule for whose message it is** is the one Copy has (`takesCopy`): the lead's own chat messages that have arrived. A routine's message carries words from elsewhere, so it has none.
- **The handler goes with `tools`,** which only the lead's messages in Chat are given. No other text on the page can have the button.
- **No tap for 0.6 s after it** (`holdTaps`): the settings come up under the finger, and some buttons there, like Send a test, act without Face ID. The same when a row that was waited for arrives, since the sheet moves then.
- **After the review:** a message with a quoted line has no button; a swipe ends the landing also while the taps are held; a press that begins in that time does nothing when it lifts later, which holds for the two sheets that use `holdTaps` too; and the button of `open:count` reads as the part's heading does on an iPad or a Mac.
- **A late row is waited for** ten seconds, with the section's heading in sight. `useLandOn` looked for its part once, as the sheet opened, which was enough for headings and not for a row that comes with the server's answer. For the two buttons of "Discord: what is left" it does what it did.

**Left**

- The word itself is what a notification's preview, search, a quote and the voice that reads aloud have. They would need the server, or a rule of their own.
- A question with no choices listed may have the button: "Shall we turn it on?" is just where it is wanted.
- The row itself in Chat, with its own Face ID button. Only if these are used.
- **No row in Try it once,** and no count of the taps. In a week: was a row changed, or the drill started, after such a message? The server's log has both. Five sent and none tapped: take it out.

**If this has to come out:** `GO_ON = false` in `web/src/lib/orbit/go-there.js` and a web build.

**Checked.** Web suite: all 1,721 pass, 9 of them new, in New York and in Tokyo time. Server suite: the 81 known sandbox failures of the base, by name, and no other. Deliberate breakages: 28 of 29 caught in the code (the other changes nothing that can be seen), and 8 of 8 on the page. A headless Chrome over the real chat, switches and backup routes, as an iPhone (390 px) and an iPad (820 px), light and dark: the button's words, size and contrast; the landing and the ring, with fast answers and with slow ones; his touch, which ends it; the four parts; a second tap on the row's own button, which does nothing; none where none may stand; an approval card up, whose buttons move by less than half a pixel when a message with a button comes in, as they do with a plain one; a device that may not change the row; a server without it. The page check of "Discord: what is left" passes. The older one of Switches no longer starts: it was made before the newer rows.
**Not checked:** a real iPhone or iPad: Safari's scrolling in the sheet, a double tap by a finger, VoiceOver, which is not taken to the row.
