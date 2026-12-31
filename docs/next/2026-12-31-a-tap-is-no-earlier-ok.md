# A tap that approves nothing is no earlier OK, and "whatever is ready" is all of it (built 2026-12-31; needs a restart, no page build)

A C&P sent while Jarvis is in the middle of a step waits for the step's end, so that it counts ([a message sent while Jarvis is busy](2026-12-30-a-message-while-he-is-busy.md)). One that may change an OK of the last twenty minutes goes at once instead. Two mistakes in that rule met on one message, twenty seconds after a tap on Ask me again, and it arrived mid-step:

- The tap's own text, "This is not an OK for it", has "OK" in it, so the tap was taken for an earlier OK.
- "Whatever is ready" behind a C&P was taken for words that pick some builds and not others.

**Now** (`server/lib/busy-hold.mjs`, `server/lib/ok-words.mjs`)

- **A tap that approves nothing is no earlier OK:** Ask me again, Not for an hour and its Undo, Not now and Plan the next five under Up next, In plain words, and Swap. It is known by the record the server stored with it (`meta.ref`, each kind's own reader), never by its words. The same words typed by the owner, or beside a record that is not whole, count as before.
- **Left out, since the tap can be a yes:** Yes, build it, a choice's letter, and all that comes from a Needs you card or a failure's card.
- **Behind such a tap an OK with a take-back or a limit still goes at once,** beside the C&P ("C&P. Don't publish the ferns") or in its own sentence ("C&P 2, keep the hedge back"), as it did. Only which one it names ("C&P 2", "C&P the first") is no reason any more: there is no earlier OK it could change.
- **All of it:** "whatever is ready", "what you have", "anything that's ready", "the lot", "the whole batch", "every one of them", "all the ready ones" and the like, right behind the C&P. "Everything that's ready" and "all of them" were known already. Only where the phrase ends there: "whatever is ready for the ferns", "whatever is ready now in the garden" and "whatever is ready and tested" name some.
- **A limit in the C&P's own sentence goes at once behind an earlier OK, in any words** (the review's M1): "C&P whatever is ready, the ferns can't go yet", "C&P the lot, keep the ferns back". The first round took the words for all of it and never looked at what came behind them, so these waited while the lead acted on the "all" before. "C&P all, excluding the ferns" had waited since the first build. "Minus", "apart from", "other than" and "I mean" count now too, also as the first words of a line of their own.
- **Beside the new words a limit in any other line counts as well** ("C&P whatever is ready", and below it "The ferns can't go yet"), since such a message went at once before this build.

**Choices**

- **A "can't" about something else in another line does not count beside a plain "C&P" or "C&P all".** Many real messages have a second thought there, and each would lose its C&P. In the C&P's own sentence it does count, so "C&P all, it isn't urgent" goes at once behind an OK. In doubt it goes.
- **"All eight" is not taken for all.** A count is the whole of the list he looks at, but it may be fewer than an earlier "all" let go: "C&P all", and then "C&P all three" for three of the five. Held, that correction would wait while the lead acts on the five. So behind a real OK it goes at once, as before. With no OK in front, or only such a tap, it waits.
- **A new kind of tap must be added to `NO_YES` by hand.** One that is missing counts as before, so its C&P may go too early, never too late.

**Known and left**

- "Yes drop it", and a C&P on the next line, goes at once behind an OK or a tap. "Drop it" at the start of a line is a take-back by its shape, and whether it answers a question or takes the OK back can't be told from the words.
- "C&P all for the ferns" waits behind an OK, and so does "C&P all" with "The ferns can't go yet" on a line below, both as before this build.
- "C&P whatever is ready and in the meantime water the gate" goes at once behind an OK: "in" behind an "and" reads as naming a part.
- Ways to leave a part out that no word list catches without taking much else for one: "C&P whatever is ready, save the ferns for Monday", "ferns on Friday", "the ferns still need work". Behind an OK these wait. ("Aside from", "besides", "ignore" and "omit" are on the list [since the same day](2026-12-31-a-step-he-asks-for-waits.md).)
- An answer tapped on a Needs you card has no text on file, so a Yes there is not seen as an earlier OK. A "C&P 2" behind it waits, as it did before this.

**Checked:** each kind of tap as the server stores it, with the words above, in the hold on a clock of its own; breakages of each rule; both suites. **Not checked:** the real server running, the released channel with a real session.
