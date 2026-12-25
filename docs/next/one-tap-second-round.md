## 197. One tap, second round: what lies over a card and is closed (on §195; Ultron's read of `cf80bdc6`, a GO with 1M/3L; board fe71e614; built 2026-12-23 over ef2d639, not committed; page only, so a web build and no restart)

A tap must never approve a card he did not mean to approve. With a card waiting behind an open photo, a double tap on the photo closed it with the first tap and could land the second on Allow: the buttons had not moved, so nothing held them.

**What he gets.** When anything that lay over a card's buttons goes, they take no tap for a second, on both tabs and on the Face ID card. A tap with no answer, on a card that is still open, says "No answer came to your Allow, so this page can't say whether it was taken." and not the browser's words for a timeout.

**Choices**

- **What a tap would hit is asked of the browser** (`elementFromPoint` in `lib/orbit/place.js`, over the row's middle and each button's), not a list of overlays: a new full-screen layer is then covered with nothing to remember. Waiting for `aria-modal` to go would miss one that has no such mark.
- **Also looked at as a tap or a key begins,** before it does its work. A layer that slides in tells of itself only before it is over the buttons; the tap that closes it finds it there.
- **His own scroll still holds nothing:** a row that comes out from under the edge of its list was not laid bare. That is so only if the row moved with his scroll and what covered it is still on the page. A photo closed while his finger moves is held.
- **Low, his scroll and the page's own:** keys typed in a text field are no scroll of his, and only a scroll of what the row is in makes the 300 ms last on (the thread that follows an answer coming in did). Small drifts under his scroll now add up to a move.
- **Low, a 200 whose words were lost** counts as no answer (`tapAnswer` in `chat.js`, both tabs): the card keeps the tap, and says so.

**Left on purpose:** the note of a failed tap is still gone after a reload. The one that matters is on a card that has closed meanwhile; the server no longer sends that card, so the note could only name it by keeping its words on the device.

**Checked.** Web 1,288 of 1,288 (9 new). 68 of 68 deliberate breakages caught (29 new, and §195's 39). Headless with raw touches, 390 and 820 px wide, light and dark, 76 of 76: the photo, Settings and Search over a card in Chat, Find and Stepping out over one on the Overview; the first touch closes it, the second lands on Allow and answers nothing, the buttons are free again about a second later, and then one tap allows; a 200 with no words. On the page of `cf80bdc6` the second touch allowed the card under all five. §195's check of moves and waiting taps again on this page, 104 of 104.
**Not checked:** a real iPhone or iPad. **Not covered:** the iPhone's own layers, which a page can't see (its keyboard closing with nothing moving, a system sheet); coming back from another app is held as before.

**To take out:** revert the commit, build the page. Nothing is stored.

**A tree of its own on top (§195's low 7; server only, so a restart; no web build).** In `cat /srv/a | 2>/dev/null` and then, on the next line, `grep word`, the `grep` was taken for one that reads the pipe, and the card could say "Only reads". A redirect with no program is a command, and the pipe is its own: what stands after it reads none (`shell-words.mjs`). A mark on the card, never a gate. **Checked:** server 4,009 tests (1 new), 81 failing in the sandbox, the same names as on the tree below it; 8 of 8 deliberate breakages caught; old rules against new over 200,000 invented lines: none read less carefully. **To take out:** revert the commit, restart.

