# Next

How a fresh session picks this dashboard up cold: the README covers setup and architecture,
and what is still open is in each build's notes in `docs/next/`, and on the board.

§1–§100 are in [docs/NEXT-archive-1.md](docs/NEXT-archive-1.md), with their text and numbers unchanged, so a "NEXT §n" or "NEXT.md §n" with n up to 100, anywhere in the repo, means that file's §n.

**§101 and later are in [docs/next/](docs/next/)**, a file a section, with their text and
numbers unchanged. To find a section by its number, any number:
`grep -rn '^## 207\. ' docs/`. **A new build writes its notes in one new file there,
named by its date and a few words** (`docs/next/2026-12-26-garden-gate.md`), and adds no
number, no list and no line here, so two builds never meet in one file; name it by that file
name. The old numbers stay, because the code and the tests name them. Keep long numbers out of
file names, the date aside: the landing check may refuse them. A section that still arrives
here with a number, from a build staged earlier, moves with `node tools/notes-parts.mjs`.

