# A tap in Needs you lands where he aimed (built 2026-12-30, staged, not committed; needs a web build, and a restart for the C&P points)

How it works now: [Needs you opens on three](../readme/needs-you-opens-on-three.md) and [the chat](../readme/the-chat-with-the-lead-agent.md).

**Needs you**

1. **A card that comes in under "Urgent elsewhere" pushed the list down, and a tap on its way opened or answered another question.** Now the list takes no tap for 0.7 s, as after its other moves. The same when a card there goes or changes places.
2. **The page's rests reached into Answer one at a time and Jarvis's picks,** which lie over the page and don't move, so a tap there was lost. Now none does.

**Choices**

- **The other cards under "Urgent elsewhere" rest too,** since the new one stands over them and they move as the list does. An approval's card there does not: it is never held longer than before.
- **No rest when he picks a place himself.** He sees that list come, and a second tap soon after is meant.
- **Both rests of the page skip the dialogs,** the new one (`data-over-still`) and the older one that an approval card brings (`data-still`). The line about that card keeps its second: it comes in over the end of what he reads, and a tap meant for an answer would else land on Show it.

**A C&P that waits behind an Allow** (`setsLimit` and `allowedNote`, from the re-read of [an Allow leaves the OK waiting](2026-12-30-an-allow-leaves-the-ok-waiting.md))

- More words let it go with the Allow, so that a limit is read before the step goes on: tomorrow, tonight, first, once, pause, delay, remove, "keep … back", "hang on", six words without their apostrophe (doesnt, isnt, arent, didnt, wouldnt, havent) and five signs (no entry, two kinds; pause; two crosses). A photo or a file with it does the same.
- The line about the allowed card stays true when the card ended by itself, and says that a no, a stop or a limit still counts. Its first sentence and its closing bracket are as they were, because a program in the jarvis repo finds it by them.

**Known and left**

- "C&P the first" goes with the Allow as well now, since "ask me first" can't be told from it. It arrives in the middle of the step, as it did before the hold.
- Not caught: a time alone ("the ferns at 9"), "when I say so", "apart from", "other than", typing errors.
- When the last card to answer here goes while urgent ones of other places stand there, the panel still changes to the whole list with no rest; a list drawn whole has none for one that comes in first; buttons over the panel that a scroll moves have none; a second change can end the rest over the list early.

**Checked:** the whole web suite; the server's tests of the hold, the notes, pasted text and the late line; the real page on a scratch server with invented asks, 390 and 820 px: what a tap would hit in every frame drawn after a card came or went, and every button of the two dialogs as an approval card came in. The page from before this fails the same check. Broken versions of each rule fail a test.

**Not checked:** a real iPhone or iPad, Safari, the real `server.mjs` running, the released channel with a real session.
