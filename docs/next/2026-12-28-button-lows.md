# Leftovers of three reviews: answer buttons, "Jarvis is working", the weekly card count (boards c5db094f, 63bff46c and 4707fed8; built 2026-12-28, staged, not committed; needs a restart, then a web build)

**Answer buttons** ([README](../readme/answer-here.md))

- **"Do it" with a day after it is a choice like any other.** "Do it", "Approve", "Go ahead" and the like bar them only as the whole choice, with small words after it ("Do it now", "Approve them all"), or in front of a comma or a full stop. "Go ahead" is treated like "Do it", because "Go ahead Tuesday" has the same fault. "Sure-footed" is no yes. A yes still bars them whatever follows it.
- **More spellings of a C&P bar them:** a long dash in it, "C&Ps", "commit/push", "commit, push", "commit-and-push", "push and commit". "Plan C, P2" and "Vitamin C, P and K" no longer do. "Commit then push the button" still does: it can't be told from a C&P.
- **"Go-ahead", "Goahead", "Yup" and a lone check mark bar them** as well. Softer words ("Go now", "Sounds good", "Do both", "You have my OK") have their button, with the line that a tap is no go-ahead.
- `isGoAhead` shares the words, so "Yup" and "Goahead" as a whole story now ask before they are sent.
- **The comment and the README** say "the usual spellings" and that the lists miss some.
- **A late copy of the tap that waits** is answered as that tap, not as "too late" while the first one goes.
- **Every id prefix the server gives a message for a tap** is refused from other senders (`SERVER_ID_PREFIXES`). A test reads them from the source of `coming.mjs`, `ready.mjs` and `chat-store.mjs`, so a new one there that is not on the list fails it.

**"Jarvis is working"**

- The README and the comment over `TURN_QUIET_MS` say what holds with today's hooks and with hooks that send `agent_id`.
- `isSubagentFile` takes an `agent-*.jsonl` with a `subagents` folder anywhere above it. None lay deeper on this Mac on 12-28.

**The weekly card count.** Rows by who and what that begin inside the week are no longer called "in all": the line says "The count of who and what has no day before 2031-06-13, so cards from earlier may be missing." The first day counts as such a day, since the rows began at some time during it. The live count began on 12-25 and its next week is whole, so the sentence comes back only if the count starts again (a damaged file, a server from before the rows).

**Left**

- Rows that stop and go on inside a week (`ASKS_ON` off for a while) are not told of.
- Not tried: a real page (nothing changed in how it looks), a real iPhone or iPad.
- The events' own ids in `events.mjs` (`discord-counted:`, `keep-ended-`, `owes-late-`) are not reserved. They are no taps, and nobody asked for them.
