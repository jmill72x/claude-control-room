### A night card doesn't wait (single-pane build 57; built 2026-12-25, off until a channel says a second limit)

A card that nobody answers refuses itself after the channel's limit ([A card that refuses itself](a-card-that-refuses-itself.md)). At night,
with nobody using JarvisOS, waiting that long helps nobody and the work stands still. So the channel may have a second, shorter limit
for such a card. This server says whether nobody is here; the channel does the refusing. **It can only refuse sooner. Nothing here answers a card, lengthens a wait or takes silence for a yes.**

- **Off by default.** With a channel that says no second limit, the answers, the cards, the pushes, the page and the log are what they were (but for a line of more than 50 cards, below).
  The contract between the two halves is in [the build's notes](../next/2026-12-25-a-night-card-does-not-wait.md).
- **"Nobody is here"** (`server/lib/night-card.mjs`, `nobodyHere`) means all of this, and any doubt means no:
  - it is from 11 PM to 7 AM by this server's local time;
  - at least one paired device takes notifications, and none that does had a Chat tab open or made a signed-in request in the last 30 minutes. A device's last use is
    written down at most once a minute, so 31 are asked for;
  - the phone he counts (Count this iPhone) has its notifications: one that lost them may be in his hand;
  - this server has been up for those 31 minutes, and its clock was not set in that time.
- **What doesn't count as somebody:** a page on a device that takes no notifications, such as one left open on the Mac mini. A phone with its notifications off isn't seen either, unless it is the one he counts.
- **A short card** says "Nobody was using JarvisOS when this came. Refuses itself at 2:40 AM. You can answer it here until 2:39 AM." The last minute is the channel's, as for any card, so with two minutes there is one to answer in.
  It keeps its time when somebody comes back; the next card has the ordinary limit.
- **After the night,** the line in Needs you: "3 cards refused themselves between 2:40 AM and 5:18 AM, because nobody was using JarvisOS. Nothing in them ran.", with Ask me again and Leave it. With any other card among them it reads as before.
- **More than 50** are not listed but counted: "And 12 before those, the first at 1:40 AM. They are counted here, not listed." The count and the times in the title are those of all of them, and one tap answers for all. Ask me again
  names the 10 newest to Jarvis, and says so when there are more.
- **Pushes:** a short card rings each device at most once an hour, however many come, and in the server's first hour not at all. An ordinary card rings as ever, also right after a short one.
- **Before bed** says it once, under its rows, and **Stepping out** beside the ordinary limit. Neither line comes up for it alone.
- **The page has the numbers from the chat status:** `nightCard: { limitMs, from, until }`, there only while the channel has the second limit, and `away: true` on a short card.

**To switch it off:** the channel's own setting; the cards follow at its next hello, with no restart here. **To take this half out:** tap the line about refused cards first (the older server keeps only the newest 50 of them, and reads a very long file as empty, without saying so), then revert the commit, restart and build: the channel then gets no
`away` and keeps its ordinary limit. Tests: `server/test/night-card.test.mjs`, `web/test/orbit-night-card.test.js`.
