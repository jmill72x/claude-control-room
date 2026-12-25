### A voice note survives leaving the Chat tab (built 2026-12-25)

A [voice note](voice-notes-talk-read-send.md) is the page's, as the message being written is, and not the Chat tab's. From Stop until its words are written he can go anywhere in JarvisOS, and they are in the right box when he comes back.

- **The note** is one per page: `web/src/lib/orbit/voice-desk.js` (the recording, the upload, the wait for the Mac, and where the words go), given the browser and the box by `web/src/orbit/voiceDesk.js`. It is in memory only: **a reload, or a page that iOS puts out of memory, still loses it.** A new build's own reload waits for it.
- **Leaving Chat while it records** ends the recording, as Stop does. What was recorded by then is written out, and the note says "Recording stopped when you left Chat; 0:42 kept." The microphone never runs while he can't see that it does. Before the microphone was allowed there is nothing to keep, and a late yes opens none.
- **The words go once, and only to what the note was begun for:** the message, or his answer to [the question of the day](question-in-chat.md). A recording goes with nothing else, and nothing is ever sent by itself.
- **While a note is made for the message box the box is in use, on every tab:** no draft from Stepping out is put there, a message with a note is not set aside, and the question of the day waits.
- **When its words can't be put in the box,** Send waits. The note says why and shows the words, to be copied, beside the button that removes it. They are tried again with the next change.
- **The sign:** a small microphone on the Chat tab's edge while a note is written out and he is on another tab, and "a voice note is being written out" in the link's name. It takes no room, so no button moves for it. With an approval card up, the message box keeps its height when the words come.
- **When the pairing ends** a note ends with it, and its words go nowhere.
