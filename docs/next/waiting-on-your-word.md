## 164. Waiting on your word (board c7492856, "single pane" build 11; built 2026-12-22 on `pepper/your-word-1222`, base 1e7ee9a, not committed; the server and the page, so a restart and a web build)

How it works, and the order of going live and back: README, "Waiting on your word". The board's writer in the lead's repo has the same
rules (`jarvis/board.py`, its own branch) and must not save a `word` ask before this server runs.

**The way back, in short:** the lead's writer stops making `word` asks. Then one board save that clears every ask of kind `word` (or
gives it another kind) and every `asked`, Done items included. Then the older server. The other way round, that server refuses every save until it
is done. It refuses a kept copy in `todos-history/` or an archived item with such an ask as well: each needs the same clearing before it is
restored (README has the steps).

**Who reads an ask's kind** (each was changed or looked at): `todos.mjs`; `answers.mjs`; `put-off.mjs`, `chat-routes.mjs` and `answers-routes.mjs`
through it; `proactive.mjs` and `proactive-text.mjs`; `morning-words.mjs`; `bin/ask-print`; on the page `waiting.js`, `answers.js`, `put-off.js`,
`question-run.js`, `headsup.js`, `Waiting.jsx`. The idle wake-up and the bundles skip any item with an ask, whatever its kind. `find.mjs`, the push
texts, the counts on the tab and the icon, the Board tab and the mod don't read it.

**Choices**

- **Left out of "Answer one at a time",** not shown there without buttons: a screen with nothing to tap but Skip would be in the way. The
  counts agree, and the end says how many wait in Chat.
- **What the line calls an ask comes from its first word** (C&P, Release, Restart), else "go-ahead". Guessing from the middle would call "Nothing to C&P" a C&P.
- **To push is not in the line.** A staged repo is not a recorded question, and it has its own tile.
- **"Nothing is waiting on you" is gone from the empty list** ("Your list is empty."): under the new line it would have claimed what
  the line is careful not to.
- **The server takes `next` off a done item without a word,** also when the save itself puts it there. The lead's writer refuses that second case on its side. Here a
  refusal could fail a Done tap from a page with an older list.
- **An answer to a question that has become a `word` ask** gets the 409 of a changed question; what he typed stays in Needs you.

**Found on the way, fixed:** the tap on the line sometimes opened the card without going to it, on a phone after a scroll. An effect from the
render before took the target. It is state now (`goTo` in `Waiting.jsx`); only the browser check sees this.

**Ultron's lows, fixed in the merge with §165** (2026-12-22, on `pepper/builds-11-13-1222`)

- **L1, "Nothing is recorded" from an old board.** A failed re-read left `loaded` and `error` as they were. `useBoard` and `useDashboard` now keep when
  the last good read began (`readAt`; a save the server took counts), and past 3 minutes the line says that time. A page just back says it is checking for
  up to 30 s, drawn in the event that shows it, so the old words don't get a frame. An answer that began before the last good read is dropped.
- **L2,** the way back, above and in the README. **L4,** Your answers says of a question that became a `word` ask that it waits for his own words in Chat. **L5,** the
  notes that no page shows `next`: §165 does.

**Left:** L3, who may write a `word` ask while the board token is off, waits for the token's switch-on. The line does not count asks put on the
board as `decide` that are really a C&P: they need their kind changed by hand. The rest of Needs you did not say that the board is old; it does since §166.

**To take it out:** the way back above, then `WordLine` in `Waiting.jsx` and `wordCard` in `waiting.js`.

**Checked.** Web 803/803 (16 new). Server 3,487 tests (14 new), with the same 81 failing in the sandbox as at 1e7ee9a, by name. 30 deliberate breakages:
29 caught, one of them after a check was added, and one was a rule with no effect, now gone. Headless Chrome over an invented board and the real routes, at
390, 820 and 1440 px, light and dark (`check-word.mjs`, new, 149 checks): none, one, several, with a restart card, with an approval
card, in the run; the message box focused and empty; contrast; long words. The page before this build over this server shows no
card for such an ask, and this page over the server before it works.
The lows: web 829/829 on the merged tree. `check-stale.mjs` (new, 50 checks, 390 px, light and dark, the page's clock moved by hand): the board and the dashboard failing after a good
load and coming back, beside a count, 8 hours asleep in view, 5 hours hidden, a minute away, back with the server gone.
**Not checked:** a real iPhone or iPad (iOS may not raise the keyboard for a cursor set by the page), and a real `word` ask from the lead's writer.

