## 187. What this card is: three lines on every approval card, and its notification says the kind ("single pane" build 31; built 2026-12-23 over 47be1e3 with §184 to §186, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "What this card is". What to say to Jeff: every card now says who asks and what for, whether it only reads, and what happens if he leaves it; the notification says the last two.

**Why.** On 2026-12-23 he was out and could not tell a five-second read from an install without opening the card and reading shell. Cards held runs for 41, 41 and 37 minutes.

**The replay came first** (two weeks of Bash cards, the log's card times matched to the calls in the transcripts; 2026-12-09 to 12-23; run again after the fix round, late on 12-23, with the rules as they now are). 250 cards, 212 of them Bash, 209 matched to a call (42 with more than one call that fit; 3 with none).

| | Only reads | Changes something | Can't tell |
|---|---|---|---|
| all 209 | 5 | 128 | 76 |
| allowed within a minute (118) | 4 | 78 | 36 |
| allowed later (76) | 1 | 45 | 30 |
| answered after 5 minutes or more (43) | 0 | 27 | 16 |

Signs among the 128: commit or push 71, restart 36, a file written 28, board 20, install 5, delete 2. **81 of the 128 end in "and more it can't tell from here"; 47 are the whole story.** 22 cards had no exact text at all (14 not plain ASCII, 8 over 3,500 characters). 54 were a subagent's. All 5 "Only reads" were read by hand: none wrong. (Before the fix round, on 207 cards: 7, 128 and 72. The wider rules cost two "Only reads", both true ones, both for a wildcard among their words.)
**So the plan's hope does not hold:** 3% of the cards he allowed within a minute get "Only reads", not half. Plain reads raise no card; what reaches him is commits, restarts, board writes and compound lines. A definite mark (reads or changes) is on 69% of the quick ones and 64% of all. The first classifier, which stopped at the first `$(`, marked 30 as changes; reading on for signs made it 128.
Of the 12-23 cards that waited 5 minutes or more, the three long ones would have read "Changes something: restarts JarvisOS" (41 min), "…installs or updates software" (41 min) and "…writes a file" (37 min), and the 440-minute one overnight "…writes the to-do board, writes a file".

**Choices**
- **The kind comes from the exact command and nothing else** (`commandKind`). No exact text, no kind. A private word anywhere makes it "can't tell".
- **Fix round after Ultron's NO-GO (12-23, 0C/0H/3M/9L): the mark could be wrong in three ways, and each fix is a wider "can't tell", not a cleverer reading.** (M1) `tmux` was judged by its first word, and any tmux command can carry another (`tmux ls ';' kill-server`, a `#(…)` format): tmux is off the list altogether. (M2) each word was judged alone, so `cd ~/.config && cat gh/hosts.yml` named no private place: the folder of every `cd` and of `git -C` is now carried forward (`lineReads`), each later word and its `:`/`=`/`,` pieces are judged under every such folder, and a `cd` with no readable folder or any `..` after one is "can't tell". (M3) "Changes something: deletes something" said nothing of a `./deploy.sh --prod` beside it: the kind now carries `more` whenever anything else on the line is not known to only read, the line is not whole, or more than four signs show, and the card, the push and the event end in "and more it can't tell from here".
- **Lows fixed in the same round.** More private places (the shell's profiles, `.git/config`, everything under a `.config` folder, `~/.claude` as a whole folder, any `id_…` file), and `git remote -v` and `launchctl print` no longer read (L1). Any wildcard is "can't tell", and a word is also judged in its pieces around `:`, `=` and `,` (L2). "Writes a scratch file" only under `$TMPDIR`; `/tmp` is "writes a file" (L3). The asker's words lose every double quote (to a single one) and all but two marks on a letter, on the server and again on the page (L4). A card still open past its refusal time says "Its time ran out at …", on the card and in the push (L6). A look-only word switches a sign off only as the first word after the program (L9). **Left for the board:** L5, L7, L8.
- **`server/lib/shell-words.mjs` reads the line** into its commands. "Only reads" is said only of a line read whole in the plain way. For signs it reads on through what it can't follow, and into `$(…)`, backticks (three deep), subshells, groups and `<(…)`.
- **`xargs` is never "only reads":** the names it hands on are written nowhere on the line, so a private file could be among them. (None of the replay's 7 used it.)
- **A sign needs the thing itself, not its name:** `--help`, `--check`, `--dry-run`, `--status` and `--list` runs of the release, install, board and recover scripts show none, when that word comes first; `kill -0` and `kill -l` none; a script is an install only by its own name (`install`, `install-…`) run by a path.
- **"Writes a scratch file" would read as harmless,** so it is said only when every file written is under `$TMPDIR` as spelled and the rest of the line only reads or is a named sign. With a rest that can't be told it is "writes a file".
- **The line travels as typed fields** (`line: { v: 1, kind, what, more, lead, who, run, runKind, for, builds, reviews }`; `more` only when true, and a page from before the fix round ignores it), worded by the page with its own clock, and only while the card is open. It is not in `shownHash`.
- **Who asks is known in well under a second since 2026-12-30** ([who asked, from its first second](2026-12-30-who-asked-from-the-first-second.md)), also in the first notification. In this build the sessions pass found it, up to a minute later. Without a name the card says "Jarvis or one of the agents" and names no waiter, and is sent again when the line changes (no second push).
- **Builds and reviews** are counted only for the lead's own card, with one card open, from a whole and current sessions reading (`goingNow`, the idle wake-up's rule). None, or not sure: nothing is said.
- **The push for a new Bash card waits up to 2 s for the hook's exact text** (released by the card's redraw; a card answered meanwhile gets none). Without it every push would say "can't tell". Nothing about the card or its buttons waits. This is the one place where something comes later than before.
- **No tag in the payload:** `sw.js` knows the fixed openings. A device still on the old `sw.js` tags the new body as chat until it updates.
- **"Refuses itself at" is said once** on the card: in the third line, and the old line under the request keeps only "You can answer it here until …" when that is sooner.
- **Dead checks taken out after the mutation run:** a private-word check on a command's name, the `dim` flag in a command's name, a wildcard check inside git's reader, a second shape check in `pushWords` (the one in `payloadFor` stands).

**Limits, known**
- An alias, a repo's own git config (external diff, textconv, pager), a private file the repo itself keeps, a link to one, and a `cd` that fails are not seen. README says so. (A wide search and the folder the shell was already in: closed in §192.)
- A page from before the fix round with this server shows "Changes something: deletes something" without "and more" (it does not know the field). Server and page land together, so only a tab left open over the restart has that for a while.
- `cardWaits` can name the lead for a moment when a subagent's call line is late in its transcript; the next look corrects the card.
- The push's clock is lower case ("1:51 pm") and the page's upper ("1:51 PM"), each from its own existing helper.
- Parity's second report on one card drops the exact text; that card says "can't tell".

**To take it out:** revert the commit, restart, build. No file, no setting.

**Checked (after the fix round, on the tree with builds 32 to 35).** Server 3,899 tests, 81 failing in the sandbox, the same names as before, in the local zone and Tokyo's. Web 1,227/1,227 in both. Deliberate breakages: the fix round's own 64 (every fix taken out or weakened, one at a time) all caught by a test; of the first round's 173, 29 name code the fix round removed, and of the other 144 the card-line tests catch 142; the two left are the same two as before: a rule from before that only `chat-push.test.mjs` catches, and one that changes nothing (dropping a finished card's line from the memory early; a cap of 600 holds it anyway). Ultron's examples are in the tests as invented lines.
A real page over the real routes and store, headless, 390, 820 and 1440 px, light and dark (114 checks after the fix round): the three lines on the home card and in Chat, his words as text, the time once, the lines above the request and buttons, contrast, Allow (two taps) and Deny taken as before, the log line, and a Bash card with the hook's exact text that reads "Changes something: deletes something, and more it can't tell from here" under words whose double quotes came out single. In the first round (111 checks) also: an older page with this server, this page with an older server and this page with no lines wired all draw the card letter for letter as the old pair.
**Not checked:** the old-and-new pairs were not run again after the fix round (the agent fence refused the line that exports the older tree for it; a page that does not know `more` ignoring it is covered by the unit tests only). The past-refusal words in a real page (unit tests only). A real iPhone or iPad: the notification's words on the lock screen, its tag with the new and the old `sw.js`, and the 2 s wait as he feels it. The real `server.mjs` on a scratch port (the wiring there is pinned by a source test only). A real exact-text report from the hook into a card (the tests call `noteExact` as the hook's route does).

**Open**
- Whether cards with a mark are answered sooner: read the `card-line:` lines in the service log after a week.
- Naming who asks at the moment the card opens: done, 2026-12-30 (above).
- More signs, from what the "can't tell" cards turn out to be.

