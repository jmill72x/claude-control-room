# A voice note survives leaving Chat (built 2026-12-25 on the tree with updates by day, the last small round of the question in Chat and the safety net; on main since that day; so are Try again on a note that failed and that such a note keeps what it was about, and the review's five small points on that; three more from its last review are staged, not committed, and need a web build, no restart)

Leaving the Chat tab lost a voice note without a word: while it was recorded, uploaded or written out. Now its words are in the right box when he comes back. How it works is in [the README's section](../readme/voice-note-kept.md).

**Choices**

- **Leaving while it records keeps what there is.** It is the path that Stop and a hidden page take already, inside a page that stays open, so nothing new is asked of iOS.
- **The words are put in the box while he is away,** not when he comes back: the box is in the page's memory too, so nothing has to be remembered twice.
- **Ask Jarvis on an item while a note for the message is written out** puts the item over that message, and the note's words and recording come with it, as typed words do. The strip names the item before he sends.
- **"Open Chat" on a card that waits for his own word** leaves what the message is about in sight while a note is made for it, as it does for a file.
- **Send waits, also for another message, while a note's words are in no box.** One rule, and he can always remove the note.
- **Whether the microphone may start is decided when it is given,** not by what happened while it was asked for: iOS may call the page hidden for its own question, and then the first tap would record nothing. Out of sight at that moment, the plain button is back without a line, as when he left Chat. **On a real iPhone nothing of this was tried:** neither whether iOS hides the page for its question, nor whether the page counts as in sight again before the yes arrives. If it does not, that first tap records nothing and the second does.
- **A failure he has not seen yet still holds a new build's reload,** or the reload would take the line that tells him.
- **The strip over the question speaks of removing a recording only when it has no words at all,** also after he took its words out of the box again.
- **No row in Try it once:** there is nothing to look for.
- **A note that failed keeps its recording, and Try again takes it to the Mac once more.** In the page's memory only: a recording of his voice is not put in the device's storage for a rare failure, so a reload loses it, and the note says so. There is no time limit beside that, since he sees it by the box and can remove it.
- **The Mac's copy is asked for first.** A note that took too long may be written out by then, and a second copy would only wait behind the first.
- **A typed message does not take a failed note away, and an answer waits for it.** Before, a send dropped it without a word.
- **A failed note keeps the item and the reply it was begun with, and waits rather than mix.** "Yes, do that" in a bare box would answer whatever Jarvis asked last. Try again puts them back first, at his tap; with something else in the box it does nothing and says why. It is what stood there at the microphone's tap that counts, not what he put there after: a note that never failed still goes with what he puts over it, as above.
- **The time it was begun goes with a note that failed,** also when he typed more to it: late words marked as new are worse than new ones marked late. The box keeps that time itself until it is empty, so it holds without the note (removed with ×) and for a message back from its bubble. New words typed over all the old ones keep the old time too, since the page can't tell them from an edit: so a line over the box says from when they count and what ends it. For an answer the older of its own time and the note's counts, or a note that brought no words made a "Yes" of yesterday new.
- **The same item in other words is another item.** Its print is compared too: a "yes" to the old words must not come under the new ones, where the server would call it unchanged. The note says "What it was about has changed since."
- **A note under way counts as one of the four files,** or a fourth file added meanwhile made a message the server refuses for good.

**Left**

- An answer to the question of the day has only one time, when its words last changed. The words of a note that had failed set it to when they were spoken, with or without the note by the box; a letter he types after them makes the whole answer new, unless that note still stands there.
- "Open Chat" on a card that waits for his own word still leaves an old item over the box while a failed note about it stands there. The strip shows it, and its × takes it off.
- A reload, or iOS putting the page out of memory, still loses a note that is not written out, and a recording that was not sent.
- Trying again a note that the Mac could not write out uses one more of the eight uploads that can wait at a time.
- A recording left by the box for more than about an hour is gone from the Mac, as before.

**Checked:** the web suite in New York and Tokyo time; the server suite against the base by the names that fail in the sandbox; the page build; 40 deliberate breakages, all caught; and a headless Chrome at 390 px and iPad width, light and dark, with an invented recorder and an approval card up: left while it is written out and while it records, for the message and for the question, back meanwhile and after, Ask Jarvis from the Board on the way, every button on the Board in the same place with the sign and without, the card's buttons in the same place when the words come, and words that can't be put in the box (a page made to fail there).

**Try again, checked:** the same suites and build, deliberate breakages, and the same sizes in headless Chrome with an invented recorder and a card up: an upload that fails, a double tap, leaving Chat, hiding the page and coming online again (nothing goes by itself), a note the Mac could not write out, one removed while it goes, one for the question with another message in the box, and a reload. What it was begun for: a note about an item and one as a reply, each kept past a typed message, tried again and sent, and one whose item had left the board. The five small points: that one sent again from the box with its first time, the item in other words, the note removed after its words came, and three files with a note on its way. The last three, with the page's clock set on: the line over the box with a card up and without, typed over, cleared; and an OK in an answer beside a note that brought no words, and after its note was removed.

**Not checked:** iOS stopping an upload as another app is opened, a real iPhone or iPad with a real microphone, the real Mac's words, VoiceOver, and the real `server.mjs` (nothing in it changed).

**If this has to come out:** revert the commit; nothing is stored on the device or the server.
