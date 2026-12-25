## 143. Files in the Feed tab: the agents' plans, reports and notes, read from a phone or an iPad (board 7584596d, "single pane" 2; built 2026-12-21, now on `pepper/papers-1221b` off main f2b5be4; off until config has `papers`; a restart and a web build take it live)

How it works: README, "Files in the Feed tab". The plan was "Build 2" of the 12-21 single-pane
design.

**Choices, and where it departs from the plan.**
- **256 KB a file, not 64.** A long report is the kind most worth reading away from the desk, and
  the page draws one that size without trouble.
- **One list, newest first over all folders,** with buttons to pick one, as the Posts have for the
  agents. By folder first, the newest report could sit under a hundred plans.
- **Each file has an address** (`#feed/files/<id>`), so the system's Back works, and a link to a
  plan can be sent in the chat.
- **The file rule is one module now** (`own-file.mjs`). The Feed and the review queue use it too;
  their tests pass unchanged.
- **Headings, rules and quotes are drawn too, not only tables.** The chat's parser shows a heading
  as a bold line and a quote as its marks, which is hard to follow in a long report. The parser
  itself is untouched.
- **The age is when the file last changed,** so a plan that is touched again comes back to the top.

**Ultron's read (GO, 0H/1M/2L), fixed the same day.**
- **M1:** a table's short rows were padded to the header's width with no limit, so 5 KB could ask
  for a million cells. Past 40 columns or 5,000 cells a table is now its own text. Two more limits
  he didn't ask for close the same hole: 20,000 cells over a whole file (460 tables just under
  the limit fit in 256 KB), and the header's words times the rows (a phone's cards say the header
  again in every row).
- **L1:** files are checked for every shape `jarvis/secrets.py` knows. Only files: in the chat a
  false alarm would refuse a reply. A Discord bot token must start with M, N or O, which every
  real one does, so a dotted file name isn't taken for one.
- **L2:** an opened file with hidden characters says how many under its title, counted as a post
  draft's are (`hiddenIn`, now in `hidden-chars.mjs`).

**Known, and left.** A password in plain words would be shown, and a file that quotes an ntfy
address with a made-up topic is withheld. A swipe or a tap on the Feed tab goes back to Posts, not to the open file. There
is no unread mark, no search, and nothing under a folder's top level.

**Checked.** Server 3140 tests, 81 failing, the same 81 by name as main 7c22d6f (3125 tests; the
sandbox-only failures). With the temp folder at one that passes the folder rule, the Feed's, the
review queue's and the Files' own 72 all pass. Web 562/562 in local time and in
`TZ=Asia/Tokyo` (7c22d6f: 548). Mutants: 72 of 75 caught; the three left only remove a second check
of the same thing. Headless Chrome over the real reader and route with invented folders, at 320,
390 and 820 px, light and dark, with a long report and a wide table: 137 checks. **Not checked:** a
real iPhone or iPad (Safari's own Back swipe most of all), the real folders, and `server.mjs`
itself, whose wiring is held by a test that reads its source.

**Go-live:** C&P, the `papers` block in config, a web build and one restart.

