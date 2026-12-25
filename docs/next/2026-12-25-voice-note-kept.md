# A voice note survives leaving Chat (built 2026-12-25 on the tree with updates by day, the last small round of the question in Chat and the safety net; on main since that day; the last three small points of its review are staged, not committed, and need a web build, no restart)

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

**Left**

- A reload, or iOS putting the page out of memory, still loses a note that is not written out, and a recording that was not sent.
- An upload that fails (no network, or iOS stopping it as another app is opened) is said and not tried again: the note has to be recorded again, as before.
- A recording left by the box for more than about an hour is gone from the Mac, as before.

**Checked:** the web suite in New York and Tokyo time; the server suite against the base by the names that fail in the sandbox; the page build; 40 deliberate breakages, all caught; and a headless Chrome at 390 px and iPad width, light and dark, with an invented recorder and an approval card up: left while it is written out and while it records, for the message and for the question, back meanwhile and after, Ask Jarvis from the Board on the way, every button on the Board in the same place with the sign and without, the card's buttons in the same place when the words come, and words that can't be put in the box (a page made to fail there).

**Not checked:** a real iPhone or iPad with a real microphone, the real Mac's words, VoiceOver, and the real `server.mjs` (nothing in it changed).

**If this has to come out:** revert the commit; nothing is stored on the device or the server.
