# Ask me again, in Chat (built 2026-12-25 on main f72b5e6 with "Take me there" and "Jarvis knows when you're here", staged, not committed; needs a web build and no restart)

The line about approval cards that refused themselves, with Ask me again and Leave it, stands at the end of the Chat as well as in Needs you. How it works is in [the README's section](../readme/ask-me-again-in-chat.md).

**Order:** either way round. The page sends what Needs you sends, and a server from before refused cards lists none.

**Choices**

- **The same component as in Needs you,** with one more argument for its place in Chat. The words, the request and the first second are in one file for both.
- **In the thread, not in the block with the open cards.** That block grows upwards from the foot of the screen, so a line under a card in it would push Allow and Deny up as it comes and let them down as it goes.
  On the screen the line is therefore over the open card and scrolls, while the card stays in view. With cards that fill the screen he scrolls up to it.
- **The thread moves, Needs you hardly does.** So here a tap asks where the buttons stand at that very moment, as an approval card's do.
- **Folded for several.** The title says it all when each of them only refused itself. When one has more to say, the list is open.
- **Whose turn it is** has one more word, `refused`, after what waits for him and before the question of the day and the new thing. It holds while the line says what became of the tap, too.
- **Its colours are the chat's.** On a dark device Chat turns only its own tokens dark, and the page's stay light: the line could not be read there until its names were mapped.
- **No kind of its own in the net:** the kinds are the server's list too, and this build changes no server. A line that can't be drawn is told as "a text".

**Left**

- A closed card that refused itself stays over the message box with Dismiss for up to 50 minutes, as before, also after the line was answered. Many of them make a long list; one tap could take them all away.
- A notification about refused cards, and asking again without a tap, are left out on purpose: that he is here is not his word.

**If this has to come out:** `REFUSED_IN_CHAT = false` in `web/src/lib/orbit/refused.js` and a web build.

**Checked.** Web suite: all 1,740 pass, 4 of them new, in New York and in Tokyo time. Server suite: the 81 known sandbox failures, by name, and no other. Deliberate breakages: 29 of 29 caught in the code, the first second and "card first" among them, and 11 of 12 on the drawn page. The other is the first second alone, which on the page
the guards for a moving thread cover as well; the test of the code catches it. A headless Chrome over the real chat, cards, question and Try it once routes, as an iPhone (390 px) and an iPad (820 px), light and dark: none refused; one; one that joins; twenty; the line with an open card, whose Allow moves in no
frame as the line comes, grows, unfolds and goes; a tap on the other device, which ends the line here and in Needs you with one message sent; no channel; a device that isn't paired; words in the message box; the question of the day and the new thing on the same day.
**Not checked:** a real iPhone or iPad, VoiceOver, the older cards that are only counted on a drawn page (the code's test has them), and no side by side with a page built from the base.
