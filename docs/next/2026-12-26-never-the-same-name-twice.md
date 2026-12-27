# Never the same name twice, and a stop by the clock (built 2026-12-26; needs a restart and a web build)

**What changed**

- **Two items that read the same are compared across more than one text.** A question's title with its words and choices, and all rows of a list with each other: Jarvis's picks, the cards of Needs you, what is put off, the things for today. How: [Names, not numbers](../readme/names-not-numbers.md).
- **A name's own sheet holds its place.** A late name leaves the answer's buttons in it where they are, as on the Board and in the picks (`BOXES` in `web/src/orbit/idNames.js`).
- **A release stopped by its hour alone can say so.** The page and the lead's event know `tests-slow` for it. [Release from the phone](../readme/release-from-the-phone.md).

**Learned**

- **What is compared and what the buttons wait for must be the same list.** A name outside the question can turn one inside it back into its number, so `AskHere`, `PlainWords` and a card of Needs you add the numbers around them (`useNear`) to what they watch.
- **Comparing whole lists costs the square of the count,** so an item's shown name is worked out once for each copy of it: about four times faster with 200 numbers.

**Next**

- The release script has to send `tests-slow`. Until it does, such a stop shows the four causes, as before.
- A closed card compares only what the page knows then. An archived item its question names is asked about when the card opens, so the title can go back to its number at that moment.
