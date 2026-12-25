## 176. In plain words: a short explanation that stays on the item ("single pane" build 22, board 76738d41; built 2026-12-22 and 23 on `pepper/plain-words-1222`, base 801db77, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "In plain words".

**Choices**

- **It is an Ask Jarvis message with four words of its own.** So nothing in Chat had to change, the bubble names the item, and an older server or page still reads it, under a line that approves nothing.
- **A reply counts by two things:** it names the request, and it starts with "In plain words:". `reply_to` alone would have put any answer on the item, also "the gate build landed". The mark alone would not say which item.
- **Only its first paragraph,** so whatever Jarvis adds after a blank line stays in Chat.
- **The board item is not written.** The explanation is worked out from the chat at each read: rule 7 holds, the board does not grow, and a fixed or edited reply shows at once.
- **`createdAt` tells two items under one id apart.** The board stamps it and keeps it, whatever a writer sends. An item put back by an undo has its own again, and so its explanation.
- **The fold and the button are two things.** "Working notes:" in a text folds with no request, for every item Jarvis closes that way. The button is on every card all the same: one rule, and the plain opening may be old or not enough.
- **A text he is reading does not fold under his eyes,** and the card's other buttons take no tap for 0.7 s after the words above them came or changed.
- **At most three wait at once.** Each is a turn of Jarvis's.
- **Not right? Ask again names the words it is about.** So a double tap, or a second device that still shows the old ones, never asks twice. Jarvis gets the same line; that it is the second time he sees in the chat.
- **An open item with an ask folds nothing,** "Working notes:" or not: 51 of the 66 on the board on 12-23 are long enough to have folded once explained.

**Left**

- Two requests that reach Jarvis together: if he answers one in the reply to the other, the wrong item gets it. Each line has its own `reply_to` and its own id, and he is told to leave everything else out; the server can't check that.
- The page asks while a card is open: every 30 s, every 10 s while an answer is awaited. No push when it comes beyond the chat's own.
- An item with no text at all has the button too.
- The cards in Needs you have neither the button nor the fold: they show the ask, and open the item on the Board.
- An explanation goes with the chat message: the chat keeps everything today, so it is never lost by age.
- Whoever writes an item can fold part of it with "Working notes:" (the review's L5; not on an open item with an ask). The closed card says "+ notes" since §179.
- An explanation after any other words than the few greetings the server knows (`HELLO`) is not taken as one.

**The review's lows, fixed (12-23).** L1 Not right? Ask again. L2 the line tells Jarvis to follow nothing in the item. L3 The full text, and no fold on an open item with an ask. L4 the page keeps the copy an answer was about. L6 the test for a file uses
a real photo: no breakage of the file check had been tried before, so the first round's list had missed it. Of L7 a bare "On it." and stray "**".

**To take it out:** revert the commit, build the page and restart. Nothing to clear first: 801db77 reads a request that is still open as an Ask Jarvis message saying "In plain words, please.", which approves nothing.

**Checked.** Web 998/998 (13 new). Server 3,667 tests (17 new), 81 failing in the sandbox, the same names as at 801db77 there. The new test files also in `TZ=Asia/Tokyo` and
`America/New_York`. Deliberate breakages, 110: two of the server's get through, both without effect (a voice note is always one of the message's files, which are refused already; a reply to another message is only kept in memory for nothing). Channel 0.4.15's own text functions over 12 forms of the line, prompt and late, hand it on unchanged, and 801db77's
own code over the same messages. The real `server.mjs` on a scratch home, port and board (23 checks): four taps at once, a reply, asked again, an edit, finished, archived, deleted, the id on another item, back to 801db77 and here again. Headless Chrome with invented data at 390, 820 and 1440 px,
light and dark (`check-plain.mjs`, 224 checks: a double tap, two devices, words that are not right, a changed text while every read fails, a reply about something else, hostile words in the item and in the reply, no answer, a card that holds him, the archive, an older server, an unpaired device; what was opened on one linked item had stayed open on the next, and no longer does); the checks of Remind me, Ask Jarvis, Not now, the answers, the everyday things and the run on the same page before the review's lows, and Remind me and Ask Jarvis again after them. `check-everyday.mjs` fails "Needs you says it once" at every size, and does on the page before this one too: the script is at fault, not the page (§179).
**Not checked:** a real iPhone, iPad or Safari; a real request through the channel, and so whether Jarvis starts his reply as the line asks; the live board and its longest texts.

