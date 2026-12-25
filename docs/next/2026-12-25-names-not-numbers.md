# Names, not numbers ("single pane" build 51, board b28b6e4d; built 2026-12-25 on top of the notes in parts, staged, not committed; needs a restart and a web build)

A board item's number in Chat, on a card or in a Feed post now shows as the item's title and lane, and a tap opens the item over the page. What to say to Jeff: where I write a number, you see the name; tap it for the item. How it works is in [the README's section](../readme/names-not-numbers.md).

**Choices**

- **Every message, his own too,** since he pastes numbers back. Numbers in the short lines between messages, and in a quote, have names as well.
- **Inline code is a name only when the number is all of it.** `git show c0ffee01` is a command and stays one.
- **The board wins over the archive.** A number that starts one item on the board is not asked about, so an archived item with the same start would go unnoticed. That holds for random ids, where eight characters are shared by a rare accident only; the server's own answer does look in both.
- **An id of the old shape** (13 digits, from the mod) gives no name, on the page or from the server. It is a time, so ids made within hours of each other start alike, and the first version could show the wrong item (Ultron's review, its one medium). Such an id still counts as another item with the same start, and the page asks nothing about one it has.
- **The 20 lookups a message count only numbers that are not on the board.** The others cost nothing.
- **The chip is a `span` with a button's role,** not a `button`: Safari leaves a button's words out of a selection. It is not a link either: a copied link would carry the machine's address.
- **A copy has the number alone** (Jarvis's decision after the review; it was the number and the title at first). An agent's words would else arrive among Jeff's own, or in a terminal. The number is the chip's only text, at size 0; the title and the lane are generated content. A copy with a chip in it goes out as plain text alone, because the browser's rich copy takes the size along and the number would be there and not to be seen.
- **The sheet shows the number,** since a chip always has today's title and an old message may have been written under another.
- **On an open card both guards:** the buttons keep their place, and take no tap for the card's usual moment, for a page that can't scroll. What he opens himself starts no such moment.
- **Asking from inside Chat puts the cursor in the message box.** The box did so for a draft or a file, not for a new item above it.

**Left**

- Names in the questions and picks in Needs you, in a card's own title and in Files. The same component does it (`Named`); a card's title is the owner's to read as it is, and the other two were not in this build.
- **No row in Try it once,** though Safari's copy is worth one tap to prove: the list holds eight rows at most and is full until about 2027-01-23.

**If this has to come out:** `NAMES_ON = false` and a web build. The route may stay; nothing else asks it.

**Checked.** Server suite: the same 81 known sandbox failures as the base, by name, and the new test passes. Web suite: all pass, 15 of them new. Deliberate breakages: 51 of 51 caught in the code, and 5 of 5 that only a drawn page shows. A real page at 390, 820 and 1440 px, light and dark, 222 checks: the chips, contrast of 4.5 or more, what a real copy puts on the clipboard, an open card's button that stands still in every frame while names come in above it, the sheet by finger, mouse and keyboard, the same scroll place after it, an archived item, Ask Jarvis, an item that moves to Done and to the archive while on the screen, 21 numbers in one message, a refused lookup, a device that is not paired, and the line being read held while 30 names come in above it, with and without the browser's own hold. The real `server.mjs` on scratch: each answer, who is refused, no file written, a broken archive. A thread of 50 messages with 100 chips draws in about 0.1 s, the same as without them.
**Not checked:** a real iPhone or iPad, so Safari's copy, its selection over a chip and its scrolling; what the Share sheet or a drag takes of a selection, which is not a copy; VoiceOver itself.
