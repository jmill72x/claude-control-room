# The notes in parts ("single pane" build 55; built 2026-12-25 on top of §207 to §211, staged, not committed; no restart and no web build)

README.md (863,659 bytes) and NEXT.md (686,788) grew by about 100 KB a day, and the machine's git guard refuses a file over 1 MiB, so in about two days nothing could have landed. Every build also wrote in both, so two builds always met there. Their sections are now files of their own. What to say to Jeff: nothing changes for you.

- **Where things are.** Every numbered section of NEXT.md is a file in `docs/next/`. In README.md the sections under Architecture and Push notifications, and any other over 20,000 bytes, are files in `docs/readme/`. The rest of README.md stays. NEXT.md held no open item outside its numbered sections, so its head is all that is left; what is open in a build stands in that build's file, under "Left" or "Not checked", and on the board.
- **How a build writes now:** the top of NEXT.md. This file is the first of its kind.
- **`node tools/notes-parts.mjs`** does the move, and moves what a build staged earlier still brings into the old two. `--check <old README.md> <old NEXT.md>` proves the parts against the old files. **`node tools/notes-links.mjs`** looks at everything that points into the notes. **`tools/notes-whole.mjs`** reads either one whole; the tests do so through `server/test/helpers/notes.mjs`.

**Choices**

- **The names hold words and no section number.** Keep long numbers out of file names; the landing check may refuse them. `grep -rn '^## 207\. ' docs/` finds a number, in the closed archive too.
- **Three link targets got a path in front,** since they would have led nowhere from the new folder, and one sentence in each of the two heads, on where the open items are, was made true again. Every other byte is as it was; "above", "below" and "the next section" speak of the old order.
- **"Usage by agent from OpenTelemetry" stays in README.md** (`STAYS` in the script): two tests outside this repo read its table there, and would fail the day this lands.
- **`bin/exact-hook-check.mjs` read the hook's entry out of README.md** as it runs. It reads the README whole now, and is the one program changed. The README gives that entry twice: were two to differ, the program stops instead of taking the first.
- **The script stops before it writes** when a part is there with other bytes, or when `docs`, `docs/readme` or `docs/next` is a link.
- **The archive of §1 to §100 (808,422 bytes) is not cut.** It is closed: the size test holds it to that size, and every other notes file to 300,000 bytes.

**If this has to come out:** revert the commit. Notes written the new way since then would stay in `docs/next/`.

**Checked.** Both old files rebuilt from what is on disk, byte for byte, by the script and by a second program that shares no code with it. Run again it writes nothing; it also works on the tree of §207 to §209 alone. Server 4,538 tests, 18 of them new, with the same 81 known sandbox failures as before by name; web 1,477 of 1,477. 967 mentions of a section number and 16 Markdown links in the repo, none leads nowhere. Deliberate breakages, 48 of 48 caught, two after the tests or the link check were made stronger. The git guard and the check before a landing pass the staged tree.
**Not checked:** how GitHub shows the folders and the three links.
