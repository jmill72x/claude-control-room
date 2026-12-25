## 158. Find: one search box for the board, the files and the chat (board 565d5fb5, "single pane" build 9; built 2026-12-22 on `pepper/find-1222`, base 51c8d29, not committed; server and page, so a restart and a web build, in either order)

A magnifier beside the tabs, on every page. Two letters list what matches under Board, Files and Chat; a tap
opens it, and Back returns to the list. The README's "Find" has how it matches, its limits and the route.
Until the restart the page says "This server doesn't have Find yet"; until the web build nothing shows.

**What differs from the planner's sketch, and why**
- **The words go in an `X-Find` header, not in `?q=`.** Addresses are kept in histories and logs.
- **One search at a time for a device,** with the older one's work really stopped. The sketch only
  waited between letters.
- **Whole words first.** With plain matching, "ups" put "groups" and "backups" above the UPS.
- **No cache of file texts.** Measured on several times a real size it was not needed (236 to 400 ms), and
  every search judges each file again, so one that turned secret-shaped a second ago is out.
- **An archived item opens.** Its address used to say "not on the board any more". Now any `#board/<id>` whose
  item moved to the archive shows it from there, with Bring back to Done.
- **The chat's own search is left as it was.** It shares the piece-cutting (`snippetFor`), and its tests are
  unchanged.

**Fixed on the way:** a jump to an old chat message started from the thread's oldest message, so a thread kept
open while more than a page of messages came could miss one in the gap. It starts from the nearest message
after the target now (`reachFrom`).

**After Ultron's review (GO: 0 high, 1 medium, 3 low; all fixed on `pepper/find2-1222`, on tree b4cdb842)**
- **Find's classes are `o-seek-…`.** They were `o-find-…`, which the failure cards (`Finding.jsx`) already had, so
  each restyled the other. A test now refuses a class of Find's anywhere else.
- **The server is let in every 12 ms,** counted once for all sources, and also inside a long text and between two
  results drawn. The README has the measurements. Parsing the archive on each search is 1 to 2 ms, so it stays.
- **A waiting jump is given up** on a tap, a scroll or a key, or after ten seconds. That note, and "Loading earlier
  messages", moved from the top of the thread, where nobody at the newest message saw them, to over the message box.
- **An archive that can't be read is said** above the board's own item with the same id.
- **Close is a word:** two crosses stood side by side (Jarvis).

**Checked.** Server 3,387 tests, 81 failing in the sandbox, the same names as at 51c8d29 there; web 713/713, in
a second time zone too. 169 checks in a headless Chromium at 320, 390, 820 and 1180 wide, light and dark, the
tabs at 15 widths; 115 on the failure cards, whose new style check fails on the page as it was; and the older
sets for Files, by place, This morning and unsent notes. Every fix has a mutant that its test catches. Before the review, the real `server.mjs`
from a scratch copy, with its own home, port, sockets and board, answered Find rightly and refused what it should;
that was not run again.

**Not checked:** Safari, a real iPhone or iPad (whether its keyboard comes up with the sheet, and its swipe
back), VoiceOver, and the live board, files and chat. The keyboard was only faked. The gap in a chat thread
is tested in the function, not in a page.

**Left, on purpose**
- The Feed's posts are not searched.
- A chat message more than 2,000 back is found, but the jump says it is too far: the Chat's own limit.
- A word that is only a link's address, or a Markdown mark, is found and may look odd in its piece.

