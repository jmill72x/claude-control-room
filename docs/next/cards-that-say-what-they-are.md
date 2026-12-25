## 205. Cards that say what they are: an agent start and a landing by name, and the day's cards by kind ("single pane" build 48; built 2026-12-24, on main as `fa24cb3`; its five lows staged over `3053818`; server and page, so a restart and a web build)

README "Cards that say what they are" has the names, the whole-line rule, the notification words, the count and how to turn it off. What to say to Jeff: an agent-start card now says "Starts one agent: Ultron" (or "Starts an agent"), a landing says "Lands and pushes a commit", the notification opens with the same words, and Before bed shows the day's cards by kind under its rows. Nothing about what is asked, who may answer, the buttons or the hold changed.

**The count that came first.** Before a row was written, three days of cards were counted, from the log's card lines matched to the calls that raised them; every card was matched. The figures are in the build's report, not here.

- **So the table has one row, and the gain is the agent starts.** An agent start said no kind before, and each one does now. A Bash line that is not one program by its full path, as a whole, reads as it did.
- **The landing program was the only one that reached the bar.** A landing with a `cd` in front, or its output cut short after, is not named. That is the rule working, not a gap to close by reading more: the way to a named landing is a caller that writes the line alone.
- **Full-path programs that were never a whole line** (an interpreter, the board's writer, the plain check) got no row.

**Where it differs from the plan, or fills a gap in it**

- **"Lands and pushes a commit", not "Lands a reviewed build".** The option it needs does push. No line proves a review, or that the commit is a build.
- **The agent's name comes from `subagent_type` against the roster, and from nothing else.** The preview has to be whole JSON with only the tool's known fields; any other shape says "Starts an agent". What a real card's preview looks like when the brief is long was not seen (see Not checked).
- **The landing program's other uses are not named:** a merge, a check with no commit, the board's own, a dry run, its help. They read as before ("Changes something: commits or pushes" where the line shows it).
- **The reader for the whole-line rule is its own, strict one,** not the one the three kinds use: that one reads as much as it can, this one refuses what it does not know to the letter.
- **Before bed shows the count under its rows and never by itself.** A night with nothing found shows no Before bed, so no count: the line stays what it was for.
- **No row in Try it once:** the list is still at its eight.
- **`chat.cardNames: false`** turns the names off without a new build; the count goes on by the three kinds.

**Open**

- **Who asks, at the moment the card opens** (also open in §187). The card's For row and "Only Ultron waits" name the asker once the sessions pass has found the card's thread, about a minute later; a card answered sooner never had it, and the first notification never does. Naming it at once needs the asker to come with the request, which is the channel's and the hook's side. With it, a card whose command can't be told could still say whose it is from its first second.
- **More rows** when another program is a card's whole line three times in three days. The counting script is in the kit, not in the repo (it reads transcripts).
- **Whether named cards are answered sooner:** the log's `card-line:` lines say each card's kind and minutes; the daily `card-count:` line says the mix.

**Checked.** Whole suites over main `4c11af1`: server 4,315 tests, the 81 known sandbox failures and no new one; web 1,415 of 1,415. On a trial merge with main `e57b42c` (these notes the only conflict): server 4,375 tests, the 81 known and no other; web 1,425 of 1,425. New tests: 20 on the server (`card-names.test.mjs`, `card-count.test.mjs`), 5 on the page (`orbit-card-names.test.js`), also run in Tokyo's time zone. About eighty lines that must not be named, each also held against the three kinds' reader. Deliberate breakages, 193: the whole-line rule 58 (55 caught; the other three change nothing a line can show: a space in the home folder's own path, an option with `=`, which then fails what the row needs, a note of words that is never read), the roster rule and the words 60 of 60, the count 39 of 39, the page 36 of 36; 17 of them were caught only after a check was added, and one more showed a spare condition, which went. Headless at 390 px light and dark and 820 px light, 83 checks: the Kind row on the Chat card and the home card for an agent on the roster, one off it, a call with a field the rule does not know, a landing, a landing with its output cut short (not named), the names off; contrast 4.5, nothing over the side, the brief nowhere on the lines; the count under Before bed's rows in light and dark.
**After Ultron's read (12-24, GO with five lows),** in the round staged over `3053818`: a landing says that it pushes, in the amber of "Changes something" (its own class, `o-cline-land`); the lead's event about a card left open takes the kind without the names (`plainKindOf`), so its sentence for a landing is back; a count file that names a day after today is damaged; the test's file name in a comment; the shares and habits out of these notes. Deliberate breakages of these and of §206's words: 22 of 22 caught. Headless as below, with the landing's words in amber in light and dark, and no other name in it.
**Not checked:** a real card from the channel (so: whether a long brief leaves the preview whole JSON; if not, that card says "Starts an agent" with no name), a real push, Safari, a real iPhone or iPad, the real `server.mjs` on a scratch port.

**To take out:** `chat.cardNames: false` and a restart for the names; or revert the commit, build the page, restart. `server/data/card-count.json` can then go.

