## 177. Jarvis's picks: one list, one tap for each ("single pane" build 25, board a72807fe; built 2026-12-23, on `pepper/picks-1223b` over d9149e7, not committed; page only, so a web build)

How it works: README, "Jarvis's picks".

**Choices**

- **A pick that is itself a step he is always asked about shows without the button** (`isStep`), with the reason and "Open its card". Left out, it would be missing from a count that says how many picks there are. With the
  button, a list made for quick taps is the wrong place to agree to a delete. On the board of 12-23 it stops 5 of 21. It reads words, so it also stops a pick like "erase nothing": a nudge and no guard. The guard is the
  lead's line, which says on every answer that it is no OK for such a step. A pick that only says yes ("Yes", "Approve …") is judged by the question's words before (a).
- **The line stands under the tiles and the approval card, not over them.** The plan said the top of Needs you. It comes and goes with the picks, and over the approval card it would move Allow and Deny.
- **The rows are kept in the page's state,** the one place in Needs you that keeps a list. Answer one at a time keeps none, because it shows one question; here a row that moved would be another question under his finger.
- **The hold is one for the whole list and follows the shape of the rows** (`view.shape`), not the tap: another device's answer above moves a button too, and Safari does not hold the page still when something above grows.
- **Words typed on the card block the button here.** A button on a card sends what is typed with it; from this list he would send words he does not see.
- **An answer from the card that did not go blocks it as well,** since Try again there may hold another choice.
- **A link's or a mark's place in the words is never guessed.** The pick's text is the choice's own words; the mark goes only when it ends them, and a mark right before the next marker makes no pick.
- **The question's own words stand in every row** (review, M1; the plan had the title alone). They count for "was it on the screen", not for `isStep`: that would take the button from rows whose pick is harmless.
- **The second tap always answers** (`wasRead`). The first one, when the page has not seen the words on the screen, goes to the row's top and says that nothing was sent. If the watch never reports, as
  could be in a browser nobody has tried, the button still works, at the price of one more tap a row.
- **Made-up test data is never taken from the board.** The first version of the test file had a real amount in it, and this repo is public. It was not committed.
- **"Open its card" shows the card in the whole list,** as Before bed's rows do, and the tile or place he had picked is let go.

**Left**

- An answer does not end a reminder that has come (as on the card, §174).
- A new build's reload waits while the list is open, not while he is at a card or in the chat from it: his place is lost then, and no answer is.
- The list does not say that the board was read minutes ago; the panel behind it does (`asOf`). A tap is checked by the server all the same.
- Yes or No questions with a pick in words ("My pick: yes") are not in it; that is for the lead to write as choices.

**To take it out:** revert the commit and build the page. Nothing is stored, and the answers sent from it are the cards' own.

**Checked, on the second version (over d9149e7, with §174 to §176 in it).** Web 1,053/1,053 (28 for this, those also in `TZ=Asia/Tokyo` and `America/New_York`). The 23 server test files that read the page: 560 tests, four failing in the
sandbox, the same four as on d9149e7. The whole server suite was not run: no server file changed. Deliberate breakages: 73, all caught. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-picks.mjs`, 172 checks): 0,
1 and 25 picks, one of over 400 characters with a word that never breaks, double taps and a held Enter, a row above that changes in the very moment of a tap, two devices, a question reworded mid-tap, a send that fails, the way to a card and to
the chat and back, an approval card, a turned phone, words not yet on the screen, and a page whose IntersectionObserver never reports or is missing. The browser found what the tests had missed: a reworded row that never got its button back, and
a double tap on the line that opened the list and closed it again. The checks of the card answers, Answer one at a time, Not now and the run through one place pass on this build; those of seven more passed on the first version alone.
**Compared with the live board** (GET only, `board-overlap.mjs`): no dollar figure of this change is on it, and 16 runs of four words or more are, the longest of five: names of features and ordinary words.
**Not checked:** a real iPhone, iPad or Safari; the live page (the board's asks were only read, to see which marks count: 21 picks, 5 without the button); a real message to the lead.

