# Buttons under every question with choices (boards 256d17f9 and 654a980f; built 2026-12-28, staged, not committed; needs a restart, then a web build)

What to say to Jeff: whenever Jarvis asks with (a), (b), (c), the buttons come up, also about an account, an install, a landing or a setting. How it works is in [the README's section](../readme/answer-here.md).

**Why some had none.** A word from a list (`STEPS`) was enough to leave them out, wherever it stood in what asks or in the choices. The list is wide, so everyday questions lost theirs too. Jeff decided on 12-27 that they come up all the same.

**What keeps a tap from passing for his OK**

- **What Jarvis is handed for a tap** (`choice-note.mjs`): one line of the server's that says what it is not, as before. It never went by the list of words. It now also says that a tap is no C&P.
- **A bare yes, no or go-ahead among the choices, or a C&P anywhere in one,** leaves the whole message without buttons. The list used to catch the C&P, so it has a rule of its own now (`CNP_SAID`): with dots, dashes or a slash, dictated, and "commit and push" in full. "Allow it", "Deny", "Proceed" and a yes with a mark in front of it count as a go-ahead as well.
- **A line under the buttons** when `STEPS` finds a word: "A tap picks. It is not your go-ahead." One line at 390 px. A longer one that also said Jarvis asks again took two.
- **A C&P in the question alone** still has buttons, with that line: the choices are then something else, such as which one goes first.

**Who else uses the rule**

- `chat-choices.mjs` judges a tap by the same file, so the server takes what the page draws. An older server refuses such a tap ("That message has no such button"), so the restart comes before the page.
- `still-open.js`: a message with choices about a step now counts as a question that is still open, also without a question mark.
- `isGoAhead` (his story, asked again before it is sent) is unchanged. Answers on cards (`askChoices`) and "Go with it" (`namesAStep`) have rules of their own, unchanged. No place in the app is offered in a message with choices (`go-there.js`), as before.

**The three lows of 654a980f**

- **The line that a tap did not go,** left open, delays a new build's reload by an hour at most, where it had no end. It is no unsent message, so "Check this iPhone" starts beside it (`holdReload` with `unsent: false`). A tap that waits still counts as unsent.
- **Twenty taps a minute** are each device's own now, and a tap that came too late is one of them.
- **Ids that start with `choice:`** are refused from every sender (`isClientId`). A message stored under one first would have taken the tap's place.

**Left**

- `refused:`, `hour:`, `hour-undo:`, `build-yes:`, `build-no:` and `plan-five:` are ids the server makes for its own messages too, and are not reserved. Not looked into.
- The lists miss words, in both directions. A miss in `STEPS` costs only the line under the buttons. A go-ahead that `BARE` misses gets a button, and what then holds is the line in front of the tap.

**Checked.** Server suite: the same 81 failures in the sandbox as main, by name. Web suite: all 1,911 pass. Deliberate breakages: 21 of 21 caught. A real page over the real routes at 390 px, light and dark: buttons and the line under an account, an install, a landing and a setting, none under a yes, a go-ahead or a C&P, and a tap that went. The real `server.mjs` on scratch: a tap on an install question reached a stand-in for the channel with the whole line in front.
**Not checked:** the hour's end of the held reload and the device check beside the line in a real page (tests of the rules and the source hold them), and a real iPhone or iPad.

**If this has to come out:** the row "Answer buttons in Chat" in Switches, at once. For good, the version before it.
