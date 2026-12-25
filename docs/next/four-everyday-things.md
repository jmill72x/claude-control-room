## 166. Four everyday things: photos of a held message, HEIC from the page, an archived item's button, an old board in Needs you (boards 3076dfea, 851e7078, 4c71e349 and §164's "Left"; built 2026-12-22 on `pepper/everyday-1222`, base a92f196, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "A held message's photos" (under Late sends), "From the page" (under "Shortcut keys", A HEIC photo), "What came of
your answers" and "Waiting on your word". All four were still true at a92f196.

**Choices**

- **The server names the uploads it does not have (`gone`), and the page asks nothing first.** A question before every send would be one more
  request, and its answer could be old by the time of the send. A server from before this says it in words only; the page knows those too, and
  uploads all the message's files again.
- **Once by itself in a try.** An upload that is gone again right after ends the try with words; the next tap starts anew.
- **No "Send without the photo".** The brief says never without its photos. Discard is there, and the words can be copied.
- **Added photos don't send by themselves.** Picking is not a send; Send now is one more tap.
- **The page keeps a copy of a PDF's or a HEIC's bytes from the start.** Before, it held the picked file, which a phone can take back. Photos it can
  read were its own JPEGs already.
- **HEIC from the page follows `chat.shortcutHeic`.** That is absent in the live config, which means refuse, and it is off because `sips`
  decodes outside bytes with no sandbox (the review of the Shortcut route asked for a `sandbox-exec` wrap first). Turning it on for the page alone would
  have gone around that. So as things stand such a photo is refused in plain words, where it was taken and could not be opened.
- **The metadata is taken out in our own code,** since whether `sips` keeps it was not measured (it can't write in the sandbox). Shortcut shares are left as they were.
- **"Open in the archive" goes to the archive's copy and says "From the archive" there,** scrolled into view like an item from Find.
- **A dash, not a grey number.** A zero is the one number that reads as "nothing to do". A count of cards that are there stays, under the time it is from.
- **To push and Alerts have the dashboard's age, the rest the board's.** The two reads fail apart. Post drafts have a read and words of their own.

**Left**

- A `sandbox-exec` wrap for `sips`, as voice notes have; then `chat.shortcutHeic: "convert"` in `server/config.json` and a restart.
- A held message lives in the page's memory. If iOS ends the page, the words and the photos are gone, as before.
- The buttons of a message that fails at the end of the thread came up under the message box: fixed in §168.

**To take it out:** revert the commit, build the page and restart. Nothing stored changes shape: no new field, file or setting.

**Checked.** Web 852/852 (23 new), the new files also in `TZ=Asia/Tokyo`. Server 3,512 tests (12 new), 81 failing in the sandbox, the same names as at
a92f196 there. 63 deliberate breakages: 61 caught, two that change nothing seen from outside. Headless Chrome over the real routes with an invented board and chat, at 390,
820 and 1440 px, light and dark (`check-everyday.mjs`, new, 138 checks): an hour passing on both clocks, an upload that fails halfway, two taps on
Send now in one go, a photo the page can't read any more and the one picked for it, a HEIC with an invented converter that works and one that fails, the archive's button
and Back, an old board with and without cards. `check-stale`, `check-word` and `check-outcomes` (its words brought up to date) pass on this build. The new page over the
server from before it sends held photos again as well, and keeps a HEIC as before; the old page over the new server reads as it did.
**Not checked:** a real iPhone or iPad, and Safari; a HEIC through the real `sips` on the mini (the suite's own test of it can't run in the
sandbox); desktop Chrome with a real HEIC; the live board.

