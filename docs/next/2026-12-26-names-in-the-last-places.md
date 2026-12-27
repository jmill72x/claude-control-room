# Names in the last places, and three small ones (built 2026-12-26; needs a restart and a web build)

**What changed**

- **An item's name stands for its number** in Needs you as well (the questions, why they matter, the choices' buttons, one at a time, Jarvis's picks), in card titles, and in Files. How: [Names, not numbers](../readme/names-not-numbers.md).
- **Two items that would read the same** in one question, or in one title, keep their numbers.
- **The weekly card counts the question of the day.** A week of such answers alone read as "You answered no question". The chat's record marks each one (`storyOf`), so nothing is guessed.
- **A weekly event for the lead:** where the approval cards came from. [The day's cards, by who and what](../readme/the-days-cards-by-who-and-what.md).
- **Update restarts were asked for too, and needed nothing.** They are no repairs since 2026-12-25 (`UNCOUNTED` in `server/lib/heal.mjs`).

**Learned**

- **A place held through many small changes drifts.** A page scrolls by whole or half pixels, so each name left a rest: twenty names moved the line by 6 px. `keepPlace` now remembers where the line was meant to be.
- **`hold()` on the answers' desk also ends "read it again".** So nothing that is not his own tap may call it while a question's new words are unread; `useNamesHold` takes that as `on`.
- **The numbers are found before the links.** The other way round, what stands behind a cut link could pass for a number of its own.

**Next**

- Heads up, the search results and a few one-line lists still show a number.
- A name inside a name stays a number.

**Checked:** the suites by name against the tree below; the new places in headless Chrome at five widths, light and dark, with names that come in late; the week's and the cards' tests in a second time zone. **Not checked:** a real iPhone or iPad, and the weekly event in a running server.
