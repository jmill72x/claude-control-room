## 194. Desks: one screen for each project ("single pane" build 37, board 28e6f7ed; built 2026-12-23, moved onto main 9727752, not committed; page only, so a web build and no restart; the second round is at the end)

A row of chips under Needs you, one for each project ("Garden · 3 for you", "Shed · nothing for you"), the ones with something first. A tap opens that desk (`#desk/<key>`): **For you**, the same cards as in Needs you; **Coming up**, 14 days; **Done this week**, first sentences only; **Its jobs**; **Open its board** and **Ask about this desk**. A desk is an agent of config's roster, named by the areas `tagOwners` gives it. What is nobody's is on the last desk, "Everything else" (`#desk/_rest`). README, "Desks", has the rules.

**How it is built.** `lib/orbit/needs.js` works out what waits, once; it was the top of `Waiting.jsx`. `lib/orbit/desks.js` says which desk a card is on, and makes the row and the page's lists. `Waiting.jsx` takes `needs`, and `desk` on a desk's page: the same cards and buttons, without the tiles, the places and the whole list's own lines. `useDesk.js` keeps what is open on a desk, and the way back to its chip. The owners were in the page's data already, so the server is untouched. §195's rules stand on a desk too: one tap allows, and nothing under the card takes a tap for a second after it moves (`data-still`, on the page's `main`).

**What the first look found, now fixed.** With the drafts or the repos not read, a chip gave its name alone but the desk said "0 for you", and only the last desk said why. Now a desk's number is its chip's (a dash there), and every desk that could have one of the unread things gives the reason.

**Traps:**
- The number is `deskCount`, over `waitingView`'s. A second count anywhere breaks the rule this build is for.
- `keptDrafts` and `lostFindings` are asked with ALL cards and then narrowed to the desk. With the desk's cards alone, words typed on another desk's card read as lost.
- `useDesk` closes the open card once he is back on the Overview, not when he goes to the board.
- "Ask about this desk" may fill the box again over its own words while they are untouched (`out-box.js`, `isMade`); it never does over his.
- "Try it once" is at its cap of eight rows, so this adds none (as §189).

**Left:**
- Most of what nobody owns has an area with no line in config's `tagOwners`, so the last desk is the fullest until config gets those lines. Config only, with a restart.
- Not built here: the count of opened screens that build 40 wants (day counts per fixed name, no device, no text). It came with build 42 (§201, "The count of what gets opened").

**To take it out:** the row is one line in `Overview.jsx` (`desks`); all of it goes by reverting the commit.

**Checked.**
- **Suites.** Web 1,309 of 1,309 (the desks' 23 tests also in `TZ=Asia/Tokyo`). Server 4,060 tests, 81 failing in the sandbox, the same names as the base's list.
- **Deliberate breakages.** 55, 54 caught. The one left takes out `Object.hasOwn` in `ownerOfJob`, which changes no answer.
- **Headless Chrome** with an invented board, roster, jobs, repo and drafts, at 320, 390, 820 and 1440 px, light and dark: the row, a full desk, a desk with the longest name an area can have, an empty one. The chips add up to Needs you, 44 px, contrast 4.5, nothing sideways. At 390 px: an unknown desk, the ways back, the board's filter, the message box empty and with words, a run on one desk and "Show it" for an approval card, one tap for that card on the last desk, sources not read. Two devices: an answer shows on both, and an item dealt with is one less on the desk, its chip and the total.

**Not checked:** a real iPhone or iPad (Safari), Jeff's own board and config, a live server.

**Second round (Ultron's read of `d1bd124d`, a GO with 2M/5L; built 2026-12-24 over tree `87baf967`, not committed; page only).** On `d1bd124d` the server suite had 4,009 tests, not the 4,060 above. Where this and the text above differ, this holds.

- **M1: a waiting approval card is said on every desk.** One that does not hold it shows "An approval card is waiting. Show it" over its list (`elsewhere` in `Waiting.jsx`), and so does a desk that is loading, one whose board can't be read, and an address of no desk (`Desk.jsx`), there under the short text so that nothing moves. The rule asks for the cards, not for the desk: the last desk says it too when the chat holds a card that no page shows.
- **M2: a desk speaks for its own repos.** `pushGaps` gives what was not read of them: a repo that failed, or a list from before a check that failed. With one, the chip is a name alone, the page has a dash, and the line names it. `cards.pushKnown` never said this: it is true with one repo of five unread.
- **L1:** the way back finds the chip only after the Back link or the browser's Back. An address that is opened anew (a notification, the tab) starts at the top. `useDesk` tells them apart by a mark in the history entry's state, put there while the Overview is drawn.
- **L2:** a run or the picks look a question up in the whole list, so one that went to another desk is not "no longer waiting"; the end says "Nothing is open on this desk now."; and leaving a desk closes both (`leftDesk`).
- **L3:** Show it lets go of the Overview's tile, run and picks (`clear`).
- **L4:** drafts of nobody's are dated on the last desk.
- **L5:** the checks that a desk's line could meet now ask for the Overview's own.
- **The fold's timing test** (board 2f211d79) had 300 ms by the clock and failed beside another suite. It now weighs ten times the text against the text, as Markdown's test does (`web/test/growth.js`, shared). It found two slow patterns the old one let through, both fixed: "token" again and again (`ENDED`, now two steps), and a long run of spaces (`SINCE` in `morning.js`).

**Checked.** Web 1,334 of 1,334 (the desks' 27 also in `TZ=Asia/Tokyo`). Server 4,108 tests, 81 failing in the sandbox, the same names as before. The two timing tests six times beside the server suite: none failed. 36 of 36 new deliberate breakages caught, and 47 of the 48 of the first round that still apply. Headless: all of the first round again, and at 390 and 320 px the findings above, with the board failing and never answering; not L2's words, L4 and L5, which only the tests check.
**Not checked:** a real iPhone or iPad; there, whether Safari keeps the mark in the history over a restart of the app (without it, Back starts at the top).

