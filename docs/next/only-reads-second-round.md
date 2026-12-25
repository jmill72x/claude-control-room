## 192. "Only reads", second round: searches, path spellings, the unknown folder (on §187; Ultron's re-read of 2026-12-23, a GO with 1M/8L; built 2026-12-23 over 47be1e3 with §184 to §190, not committed; server only, so a restart)

What the mark says now: README, "What this card is". Only `server/lib/card-line.mjs` and `server/lib/shell-words.mjs` changed: Allow, Deny, the shown text and its hash, the hook's report and all timing are untouched files.

**The gaps, each run first against the old rules (every one was real)**

1. **A search through a folder's files** (`grep -r`, `-R`, `-d`; `rg`; `diff`; `git grep` or `git diff` with `--no-index`; `--untracked`; a `git diff` of places written in full; the Grep tool): can't tell. `rg`, `diff` and Grep are off the list altogether, since no word says whether it is a folder.
2. **Spellings of a path:** spare slashes and dots are taken out before the private test. A `~` with anything but a slash after it (`~name`, `~-`) and a `..` anywhere: can't tell.
3. **The carried folder** goes through `timeout` and through several `-C` (each inside the one before), and a value glued to short options (`-f.env`, `-nf.env`) is judged as a place.
4. **A command with a sign that carries more:** `find -delete` with any action or option not on find's own list, `tmux` with a `;` or a `#(…)`, `git -c`, `--config-env` and `--exec-path` end in "and more it can't tell from here".
5. **A written file's name** keeps the rest of the line whole only for a plain `$NAME` or `${NAME}`.
6. **The folder the shell was already in** is not known, so until the line names one with `cd` or `git -C`, every place on it has to be written in full.
7. **Slow lines** (found on this round's own first tree, which never landed; the rules of §187 had it too). Every piece of a word was judged under every folder named so far, each time from the whole path, and every `-C` adds a folder one longer than the last. `cd ~/a && git `, 400 times `-C a `, `log` (2,017 characters) took 1.9 s, and with four `cd`s before it 16 s, all on the page's server, again at every look at an open card. Now the work is bounded by the line's shape:
   - **At most 8 folders** (every `cd` and `-C`, counted once for each folder it may start from) and **400 pieces of words** a line (`JUDGED_MAX`). Past either, or with a folder whose last three names are over 300 characters, the reading is not known to be safe: "can't tell", or "and more" beside a sign. The signs of a change are still looked for.
   - **A folder is carried by its last three names.** All of it is judged once, when it is named; no private place on the list is spread over more, so nothing is read again for every word. **A new private place of more than three folder names before its last needs that number raised.**
   - **At most 50 `$(`, `${` and quotes one inside the other** (`NESTED_MAX` in `shell-words.mjs`). That reader was quick on every shape, but it calls itself once for each level, and a full line of `$(` used half of the program's stack.
   - **How long a text can be:** 4,000 characters (`EXACT_MAX_CHARS`, the hook's report is refused past it), in practice 3,500, where Claude Code shortens its preview and no exact text is taken. `commandKind` now holds the 4,000 itself. A Read or Glob card's preview is cut at 16,100 (`FIELD_MAX`).

**Choices**

- **The hook's folder is not read, though the review asked for it.** Claude Code gives the hook a `cwd`, but the installed entry (and README's copy) posts four fields and drops it, so no report has one. Reading it was built and measured on the replay with each call's own folder from the transcripts: not one more card reads "Only reads", because every such card starts with a `cd` or writes its places in full. A known folder can only turn "can't tell" into "Only reads", never make a mark safer. So it was taken out again: no unused field in the approvals gate, and no change to a settings entry that the security sweep compares letter for letter. If it is ever wanted: `cwd` after `tool_name` in the `jq` list, in README's entry and the owner's settings on the same day, then `lineReads` starts from it.
- **The unknown-folder rule is about places, not commands.** `echo`, `date`, `ps`, `launchctl list` and the like need no folder; a plain number and a word of signs are no places; the first word of `grep`, `sed`, `awk` and `jq` is their pattern (not with `-e` or `-f`). What it can't sort (`grep -e word /full/path`) is "can't tell".
- **`sort --files0-from`** went off the list on the way: it prints files whose names stand in another file.

**The replay** (two weeks to 12-23, 213 Bash cards matched to a call), old rules and new rules alike, the bounds included: 5 only read, 131 change something (83 with "and more"), 77 can't be told. The same 5 cards, each read by hand again: three begin with `cd ~/…` or `cd /…`, two write every place in full; none searches a folder, none is wrong.

**Left, on purpose:** what a repo itself keeps (`git diff` prints a committed private file unnamed), a link, an alias, a repo's own git settings, a `git diff a b` of two folders outside any repo, and a `cd` that fails or stands after a `||` or in a pipe (the reader does not keep what joins two commands). README names the ones he could meet.

**To take it out:** revert the commit, restart. The page and the files on disk are as before.

**Checked.** Server 3,947 tests (8 new), 81 failing in the sandbox, the same names as on the base; web 1,234 of 1,234. The new and changed tests fail on the old rules (8 of them), and the one for slow lines on this round's first tree too (21 s for its first line, 0.4 s allowed). 113 shapes of line at full length: 14 ms at most (a Read card of 16,000 colons), a Bash line 7 ms; the same with a fifth of the usual stack. 60,000 short random lines read the same with the bounds as without. 111 deliberate breakages, 109 caught; the two left take out a guard that another one covers (`whole` and the count of commands on `commandKind`'s last line). Of the lists from §187 those that still find their code are caught, but for the two known ones. The headless page check (114, three widths, light and dark) passed before the bounds went in and was not run again.
**Not checked:** a real card on the running server, a real iPhone, the old and new pairs of page and server (the page did not change).

**Added before landing (Ultron's read of this tree, a GO with 1H/1M/4L; same two files).** Where this and the text above differ, this holds.

- **The high: a plain `grep` of a folder still read "Only reads".** In Claude Code's shell `grep` is a function running ugrep, and that searches a folder it is given with no `-r`. Now a grep only reads when it stands right after a single `|` (`piped`, from `shell-words.mjs`), with one pattern and options from a written-out list. `-e`, `-f`, a bare number, `--from` and every option not on the list are "can't tell", and so is `grep word file`: that is the price. **Judge a command here by what Claude Code's shell makes of its name, not by the system's own program** (`find` there is bfs).
- **The medium: dated copies.** `server/config.json`, `.git/config`, the shell's profile files and `.netrc` and its kind are private with anything after the name. `config.example.json` is not.
- **The lows, all four:** a `NAME=value` in front of a signed command is "and more"; `ls 5`, `du -d 1` and a Glob with no path name no place in full; `ARGV` in awk, `import` and `include` in jq; README names the `cd` after `||` and the `git diff a b`. That last one is said and not closed: `git diff main topic` reads the same, and is common.

**Checked.** Only stricter: 300,000 random lines, old rules beside new, not one moved to "Only reads", lost its "and more" or lost a sign. Replay of 216 cards: "Only reads" 5 before, 4 now (a grep of a file by its name), "changes" 131 and "and more" 83 as before. 31 of 31 new deliberate breakages caught. In the older list (`-e`), three now survive: the guard for `-e` and `-f` in `takesFolder`, which the grep rule covers.

