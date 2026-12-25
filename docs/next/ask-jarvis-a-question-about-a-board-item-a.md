## 173. Ask Jarvis: a question about a board item, a Feed post or a file; and the four lows of §171 ("single pane" build 19, board 1910a82f for the lows; built 2026-12-22 on `pepper/ask-about-1222`, base 8c8c483, not committed; server and page, so a restart and a web build: restart first, else a message with a thing attached is not sent and says so)

How it works: README, "Ask Jarvis" and "Before bed".

**Choices**

- **The lead gets an id, never a title.** Even marked as not his, a title in the line is an agent's sentence in front of the owner's. The id is enough to look it up.
- **Changed goes, gone doesn't.** A question about an item that was edited a minute ago is still a question, and both sides are told. One about nothing would be a guess.
- **The button stays off the Needs you cards** (two boxes side by side), and is on the board's open card also when the item asks him something.
- **A post's button is one word in its header,** no line more; a card's and a file's are among the buttons they have. A file has it at its end too, since that is where he is when he has read it.
- **The draft moved out of the Chat tab,** since the tap comes from another one. It holds back the page's own reload while it holds words or photos.
- **Titles on the bubbles are read, not stored:** ten bubbles about one thing ask once, one read at a time, kept a minute.

**The lows of §171**

- L1: a later card listed under the closed prompt's time stayed hidden. The mark now keeps cards and prompts apart, each prompt with the latest time its card can have. A mark from before is read as cards.
- L2: a card closed in its first minute, listed by its prompt's time and later by its own, brought the line back once. The card on the page now gives its time to the prompt listed without one, when that is the only such prompt and no run's; else it counts as one more.
- L3: one failed read of the session limit made the line speak at once. The last answer stands until it is five minutes old, and a refusal ends it. Up next and Heads up read the same answer, so they stay too.
- L4: the lead offline is the first check and opens Restart Jarvis.
- **Left out: an alert when the job list itself can't be read for hours.** It needs a rule for how long, a place in the alerts' ledger and words for a cause that isn't known; that is a build of its own.

**Left**

- 6,000 characters is the page's rule, not the server's: a message sent past it by other means loses its last words at the channel's 8,000, as a full 8,000 with any note before it did already.
- A draft with words in it on a tab left open keeps an old page there until he sends or clears it.
- A mod-made item's id is said by its first 13 digits (its random part could spell a word), so two made in the same millisecond would read the same.
- A rewritten post counts as gone, since its id is a hash of its words.
- No button on an event line, an alert or a run.

**Ultron's review (3 medium, 8 low): what was fixed**

- M1: words whose thing was gone were sent bare, so a "yes" could answer something else. They go back to the message box instead, and he sends them.
- M2: Open Chat kept a reply begun earlier with nothing written, so his OK could be tied to another message. It goes too. With something written, both the thing and the reply stay:
  they are in sight, and dropping them would turn words about one thing into the word asked for here, which is M1 again.
- M3: to an item that changed since the tap, his words are said not to be the answer. To one that didn't, the line has the question's print and the check.
- L2, half: how a send ended is kept whatever tab he is on; before, a bubble stayed on Sending. L3: a card is paired with a prompt only when there is no doubt.
- L4: real lines come before every note on an imitated one, "Jeff has tapped" counts as an imitation, and the longest message with every note there is stays under 8,000 (the page's limit went from 6,500 to 6,000 for it).
- L6: a stored record that can't be read is said, never dropped.
- Left: L1, the other half of L2, L5 and L7 (why: §179, where L8 and the next review's N1 to N3 are fixed).
- A voice note that goes back to the box goes again as a recording with its words, no more marked as a voice note.

**To take it out: answer or close every open Ask Jarvis message first.** Going back to 1d05b53 drops the line from the stored messages, so after a restart they reach the lead as his words alone,
and a "yes" among them would read as the answer to something else. Then revert the commit, build the page and restart.

**Checked before the review.** Web 930/930 (13 new). Server 3,614 tests (18 new), 81 failing in the sandbox, the same names as at 8c8c483 there. The new and changed test files also in `TZ=Asia/Tokyo` and
`America/New_York`. Hostile titles, texts, asks, areas, file names and post texts, six kinds for each of the three things, against the line, the catch-up, the history, the stored record and the log: the
lead's line is the very one an innocent thing gets. Deliberate breakages, 49, one of which got through at first and is caught now. Channel 0.4.15's own text functions over 22 forms of the line: handed on unchanged, on the way in and in the history.
The real `server.mjs` on a scratch home, port and board: an item, a post and a file sent, a made-up file refused, a device without a cookie or with another login refused. Headless Chrome with invented data at 390, 820 and 1440 px, light and
dark (`check-about.mjs`, about 160 checks, with a waiting card, an unpaired device and an older server); `check-bed.mjs` again with the four lows; the checks of ten earlier builds on the same page.
**And after it,** on 1d05b53: web 953/953; server 3,614 tests, 81 failing in the sandbox, the same names; 20 more deliberate breakages of the fixes, all caught; hostile words in every field of a damaged record; `check-about.mjs` again
(181 checks: back in the box, the box in use, a send that ends on another tab). The channel's text functions hand the new forms on unchanged too. The real `server.mjs` and the other builds' checks were not run again.
**Not checked:** a real iPhone, iPad or Safari (whether the keyboard comes up by itself after the button, which iOS may refuse); a real message through the channel to the lead; the live board, Feed and files.

