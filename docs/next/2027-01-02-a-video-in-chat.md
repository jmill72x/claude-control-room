# A video of Jarvis's plays in Chat (built 2027-01-02, staged, not committed; needs a restart and a web build)

How it works: [A video in Chat](../readme/a-video-in-chat.md). The other half, the channel's reply tool taking an .mp4, is in another repo and comes after this is live.

**Choices**

- **The page finds out the length, so nothing new is sent or stored.** No width, height or length on the file's record. The cost is the square box. If the bands bother him, the channel
  or the server can read the shape from the file, and the box can have it from the start.
- **The type must be said as well as proven.** By the bytes alone, a sound file with a plain MP4 brand, refused until now, would have come in as a video.
- **The file's chip under the video,** not a Share button of its own: the same words, the same rules for the Home Screen app.

- **A failed one waits for a tap.** A browser that can't play the file and a lost connection look the same to the page, so the words fit both and no try is made by itself.
- **The width is judged at the first picture,** not when the length is known: a good video can still be 0 wide then.

**Checked:** both test files, the web suite, the server tests of Chat, its files, voice notes and Shortcuts, and a page build to a scratch folder. The films in the tests are a few header bytes; a real
MP4 of 2.1 MB went through the reply and came back byte for byte in ranges, from a scratch server.

**Not checked:** any real video in any browser.

**Try once on the iPhone and the iPad** (close and reopen JarvisOS first)

1. A loop of a few seconds plays by itself without sound, in the message, and repeats. Scroll it away and back.
2. Turn on Reduce Motion: the loop stands still, with a first picture, and plays on a tap.
3. A longer one with sound: it waits for a tap. Turn the sound on. Full screen and back again: Chat is where it was.
4. The chip under it: the share sheet, then Save Video.
5. Open a message with a video while the server restarts: the box says it did not play, and a tap once the server is back plays it.
6. Leave JarvisOS while a loop plays and come back. If it stands still, say so: a scroll or a tap starts it.
