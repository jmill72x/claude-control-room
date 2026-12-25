# What moved on the Board ("single pane" build 59, board e0f36756; built 2026-12-25 on top of builds 56 and 53, staged, not committed; needs a web build, no restart)

The top of the Board says what is different since the owner last looked, and Show them shows only those cards, each with what changed. How it works is in [the README's section](../readme/what-moved-on-the-board.md).

**Choices**

- **The count starts over at the next look, not at the end of a look.** The plan replaced the mark as a look ended. Then the line is gone after a minute in Chat, though he had not tapped a card yet. Two looks are kept instead: the one the line counts from, and the last one. The last takes the other's place at the first look that comes ten minutes or more after it.
- **His own changes are left out,** field by field, on the device he makes them on. Changes he makes on another device count as news here: the board does not say who made a change.
- **"Changed" and "gone from the board" are in the line** beside the plan's four. Without them a card with a new priority would be in no number, or an open item could leave unsaid.
- **Show them is no part of `useBoardFilters`,** as the plan had it: that one lives in the address and storage, and this filter ends as he leaves the Board.
- **Ids are kept as hashes too.** They are not words, but nobody needs them readable.
- **Ten minutes, a hundred done items and 0.7 s** are constants at the top of their files.

**After Ultron's review** (GO, two mediums and seven lows, all closed here)

- **News he had no sight of** stays unsaid to the mark: his last look is the Board from before it, with that look's own time, so "Since" stays true. His hand's time is kept beside it (`hand`), so a hop to Chat still loses nothing.
- **Edit text** (older than this build) wrote its whole old draft over notes added meanwhile. It saves field by field now, and asks him where both changed one. The forms are the tab's and not the card's, so one is not lost when its card is drawn in another lane.
- **The question's time is not in its hash.** The server takes `asked` with the kind `word` alone, and filled in later on an old question it would tell that one as new. The README names the quiet cases instead.
- **A new title over notes he has not seen** leaves those notes news, since he wrote only the title.

**After the second review** (GO, one medium and three lows, all closed here)

- **Words typed before a save has its answer:** the save after it could write over notes he had not seen. After a good save only the fields it wrote start anew (`savedDraft` in `board.js`); any other still clashes with what came.
- **Whether a save is on its way** is kept in the shared draft, not in a form: an item can be open in two cards.
- **"Not saved yet: tap Save"** stands until it is saved. A title the item got meanwhile is not written twice. Words left over from an item that is gone include an area he changed.
- **The line is on screen only below the pinned tabs,** by their height as drawn, measured again whenever it changes.

**Left**

- **Leaving the Board drops an open Edit text form,** and the New item form, as before.

- **Another build that adds words to an open card** goes through `WithNew` in `PlainWords.jsx`, or the mark for new notes is lost there.
- **`keepPlace` is exported** from `idNames.js` for the hook. It has one more caller in a build under way: one export is enough.

**If this has to come out:** `MOVED_ON = false` and a web build (Edit text keeps its fix), or the commit reverted. The entry left in a browser's storage does nothing.

**Checked.** Both suites; the server's failures are the base's by name. With 800 items and two million characters, on the Mac mini: about 14 ms to take a look, 16 ms to compare, under 1 ms to read or write the mark, which is about 120 KB. A phone may take several times that. Deliberate breakages: every one caught but one that changes nothing. A real page at 390, 820 and 1440 px, light and dark: the line, the list, the tags, the marks in folded and open notes, double taps, contrast of 4.5 or more; and at 390 or 1440 px an open card's letters that stay put as the line comes, quick looks, a page left open, two tabs, storage that refuses, a damaged mark, a clock set back, a board that can't be read, and his own changes, one refused among them. After the review, at 390 and 1440 px: news that comes while he is further down, a flick past the line, and Edit text with notes, a refused save, a lane and an item changed under it.
**Not checked:** a real iPhone or iPad, Safari (which holds no place by itself; the page check turns that help off in Chrome), VoiceOver, and the real `server.mjs`, which this does not touch.
