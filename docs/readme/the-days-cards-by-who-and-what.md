### The day's cards, by who and what (built 2026-12-25, on whenever approvals are)

Under Before bed's rows, once the line is unfolded:

> 19 cards today. Reviewer asked for 8 (reading git), Builder for 6 (reading files) and Chief for 5 (3 landings, 2 restarts). You allowed 15 and denied 1. 3 ran out. Runs stood 1 h 5 min in all.

It says which approval cards are left, so that somebody can see to them. **It allows nothing:** no card is asked, answered or held differently because of it. A pair of who and what that is always allowed is something to tell the owner, never a rule made here.

- **Who asked** is the lead, an agent by its roster name, "agents not on the list", or not known. A sessions pass finds it in the transcripts within about a minute ("What this card is", For). **A card that ends before that has no asker here,** though it showed the name Jarvis's prompt hook gave: that name is confirmed by nothing, and once the call has run no later pass can tell it from another thread's. The line then says "Who asked for 4 more isn't known", with what they were for. It is never guessed from what the card asks, not even for the start of an agent.
- **What for** is one of ten kinds of step (`FAMILIES`, `server/lib/card-family.mjs`), read off the first words of the line's commands:

| Kept as | On the page | What it is |
|---|---|---|
| `land` | landings | the landing program with `--commit`, `--land` or `--merge` |
| `restart` | restarts | `launchctl` with a word that changes a service, or the lead restarted |
| `agent` | agent starts | the Agent tool |
| `git-change` | changes to git | a git subcommand that is not on the reading list |
| `tests` | test runs | a test runner, `--test`, `npm test` |
| `write` | file writes | an editing tool, a copy, a delete, a text sent into a file |
| `git-read` | git reads | a git subcommand that only looks |
| `read` | file reads | a tool or a command that looks at files |
| `script` | script runs | an interpreter, or any program run by its path |
| `other` | other steps | everything else, and what can't be read |

  A line with several commands counts once: as a landing, a restart or a change to git if any of them is one, else as its first command, a `cd` and the like passed over.
- **This is not the card's Kind row,** and must never stand on a card. The Kind row ("Cards that say what they are") is read by somebody about to answer, so it says "Can't tell from here" at every doubt, and most real lines hold one: a variable, a here-document, a program it does not know. The count by kind takes its word, so it says "couldn't be told" for all of those. Here a wrong answer puts one card in the wrong pile, so the line is read loosely. "Reading git" may do more than read.
- **How it ended:** allowed or denied by a tap here; ran out; answered elsewhere; closed unanswered (its channel went away, or too many were open).
- **How long runs stood** is the sum over the cards, in whole minutes each: to the tap, or to the time the channel refuses one nobody answered. Two runs that stand at once count twice. A card answered elsewhere adds none: it closes here only once its call has run, so when it was answered is not known.
- **Used it all?** says the same time in the days a tap shows: "Runs stood 1 h 5 min on 19 cards." Its own "on a card" is another thing: how long too few builds ran while the lead waited on a card of his.
- **A weekly event for the lead:** from Sunday at 6 PM, the three rows with the most cards, over the seven whole days up to that Saturday, with how many ran out and how long they stood, all cards of those days, and for how many nobody can say who asked. When the count's first day with rows (`rowsSince`) lies in that week, the line gives that day and does not say "in all". In fixed words (`server/lib/card-week.mjs`), as data: the line itself says it is no OK for anything. Once for a week, over a restart too (`told`, the Sunday, in the same file); offered again until Monday is over when it was not made (the events' kill file, a full disk); none for a week with no card. Like every event it goes stale after two hours, so a lead who is not running then does not get it. It is under none of the other events' limits, and the owner gets no notification of it.
- **When there is no such line.** The count by kind stands there, as before, for a day that has fewer of these figures than cards (the day they began) and with an older server. Like that count, the line is no row, and never brings Before bed up by itself.
- **What is kept** is in `server/data/card-count.json` (0600, gitignored, 60 days, 512 KB at most), beside the count by kind: for each day, `asks`, a row for each pair of who and what, `"run:Builder|git-read": [allowed, denied, ran out, elsewhere, closed, minutes]`. Fixed words, a roster name and numbers. **No word of a command, a description or a file's name can reach the file, the log or the page:** what is on no list counts as `other`, `unknown` or a subagent with no name, and a test holds that. The log says none of it. At most 60 pairs a day; what is past that counts as not known, other.
- **A restart** in the middle of a card costs nothing: the card comes back with its preview and its time, and counts once, as it ends. One answered at the terminal while this server was down is not counted.
- **To turn it off:** `ASKS_ON = false` in `server/lib/card-count.mjs` and a restart. The count by kind goes on. **To take it out:** revert the commit, build the page, restart. A server from before it reads the file and drops the rows; one grown past 32 KB it sets aside, and its count starts again.
- Code: `server/lib/card-family.mjs`, `askOf` in `server/lib/card-line.mjs`, `server/lib/card-count.mjs`, `web/src/lib/orbit/card-asks.js`; `server/lib/card-week.mjs`, `cardWeek` in `server/lib/events.mjs`. Tests: `server/test/card-asks.test.mjs`, `server/test/card-week.test.mjs`, `web/test/orbit-card-asks.test.js`.
