# Go through them (built 2026-12-25 on main 5e0295d, staged, not committed; needs a web build and no restart)

A button in one of Jarvis's messages opens the open questions one at a time over the Chat, and a decision with a pick of his shows that first, with Go with it. How it works is in [the README's section](../readme/go-through-them.md).

**Order:** either way round. An older page shows the four words as he wrote them; the server knows nothing of this.

**Choices**

- **The run is the one that was there,** drawn over the Chat and not on the Overview, so the thread, the draft and the place in it are under it all the time. Leaving the tab would have lost them, and the way back would have been guessed.
- **No line in `Chat.jsx`.** The button is `GoThere.jsx`, as for the settings, and finds the run by a context that `OrbitApp.jsx` gives.
- **Go with it is the picks list's own row,** made for the one card on the screen (`picksView`, `pickTap`). A rule added there holds here, and the message to Jarvis is the same.
- **A stricter list of steps than that list has.** It reads the title, the question and the words after the choices too, not only the pick, because "yes" to a question about a push is a push. The rule of the answer buttons in Chat (`choice-rule.js`) is stricter still. It would have left Go with it on almost no question: it is made for a message that anything can stand in, and refuses on many everyday words.
- **The pick first has no switch,** and is in Needs you's run too. Two screens for the same run would have been one more thing to tell apart.
- **Close reads Enough for now** until the end, from both ways in.
- **Every choice comes back under the box** while words are typed or another answer did not go: the pick's letter with his words is an answer too, and Go with it sends no words.

**Left**

- `why` is not read for a step. A question that says only there that a yes deploys something has a Go with it. The line the lead reads with each answer still says it is an OK for no such step.
- The word itself is what a notification's preview, search and a quote have, as with the other words.
- One tap for all the picks, a line that always stands in Chat, and the questions in the thread itself were left out on purpose.
- In two weeks: were there runs from the Chat, and how many answers in one? The chat's store has the answers with their times.

**If this has to come out:** `THROUGH_ON = false` in `web/src/lib/orbit/go-there.js` and a web build takes the four words. The pick first goes with `pickFirst` returning null.

**Checked.** Web suite: all 1,786 pass, 14 of them new. In New York and in Tokyo time. Server suite: the 81 known sandbox failures of the base, by name, and no other. Deliberate breakages: 58 of 58 caught by the tests, and 8 of 9 on the page (the ninth takes away one of the two holds on a new question; the other still holds). A headless Chrome over the real chat and answers routes, as an iPhone (390 px) and an iPad (820 px), light and dark, with an approval card up: the button's words and number against the run's; quick taps on opening, on a new question and on new words (the first that counted came a second after them); one answer from four taps, with the pick's letter; See it and Answer again; a pick that removes something; long words; the way back to the same place, with the draft; a tap at once on the approval card, which does nothing; Show it; a tapped notification; another tab; one question alone; size, contrast, nothing sideways.
**Found on the way:** going to another tab with the run open took the whole page down. The list was worked out once more for a run that was over, outside every net. It is worked out inside one now, and only while the run is up.
**Not checked:** a real iPhone or iPad: Safari's scrolling on the way back, the keyboard over the run in Chat, VoiceOver.
