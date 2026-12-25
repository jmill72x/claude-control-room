## 193. The device in your hand first ("single pane" build 36, board 2128ccc6; built 2026-12-23 over tree 6e73af45, main ef2d639 with §196, not committed; server and page, so a restart and a web build, in either order: it does nothing until both are in and its row is on)

**What it is.** With a fifth row in Switches on, an approval card's push goes at once to the device in use, and to the others only if the card is still open a minute later. Off by default. Everything else goes to every device at once, as today. README, "Tell the device in my hand first", says how it works.

**When nobody is known to be holding a device: every device buzzes at once, as today.** The same for anything that can't be told, read or saved. A test plays 60 invented days (touches, devices put down, cards that come and go, the switch and the night on and off, a device whose pushes fail) and asks after every step that each open card has reached every device whose pushes work, 81 seconds after it opened at the latest: the minute, one look (5 s), the 15 s cap.

**Added in the second half**
- **The page:** `web/src/lib/orbit/front.js` (when a mark goes, and the words), `orbit/inHand.js` (his touches, started from `main.jsx`, not `OrbitApp.jsx`: nothing is drawn by it), the row and its two lines in `Switches.jsx`.
- **At night the row says that nothing waits** (`said`, `night`): "Your iPhone waits one minute" would have been wrong from 22:00 to 07:00.
- **An iPad in the Switches' event** (board 1ca8156f) was "a Mac", since its browser says so. The change now carries `touch`, and `kindOf` reads it. A page from before says neither: "an approver device". No event is made of these rows yet (§189), so nobody has read the wrong word.
- **`switches.test.mjs` no longer hangs** when its set-up fails, and takes its temp folders away.

**Left out:** the plan's rider (the stuck-card event says when and where he was last seen); a row in Try it once (its lists hold the eight they may, and this starts off).

**Known and left**
- **A program that drives a page on a paired approver device counts as a hand:** its taps are the browser's own. That costs the other devices a minute at most, a card.
- **Two tabs on one device:** putting one away says that the device was put away. Every device is told then; the other tab's next mark is at most 20 seconds off.

**After it is on, for a week:** `grep ' first; ' ~/Library/Logs/control-room.log`: how many waits, and how many ended "was not needed".

**The two questions the plan left open**
- **The backup ping (§183, `pushed` in `data/approval-waits.json`): the hold can't set it off by itself.** `pushed` is a no while the counted phone waits, but the ping's reader first looks when a card is three minutes old at the least, and a wait is over well before that (a test does the sum). If the held push fails, `pushed` stays a no and the ping goes, as today.
- **The alert's device copy (`approvalReached`) would have fired because of it**, when a session already waiting five minutes got a second card whose push was held. A device whose push for that card is still waiting now counts as reached. Once that push has failed it doesn't.
- **The re-sends (§113): a held push is not a miss.** Only re-sends count as those. But an older card's re-send could have come due during the wait, so a hold tells the ledger at its start what a reminder does: an entry already there moves, and none is made.

**Choices.** A device counts only if it may approve, and takes pushes or has its Chat in view. The wait ends early when the device in use is put down, stops sending marks (45 s), or its push fails; when the switch goes off; and nothing waits in quiet hours. Whatever can't be read or saved means every device at once. Ages run on the process's own clock.

**Traps**
- A wall clock set forward past a card's own time closes the card, and a closed card tells nobody. That is the chat store's rule, as today.
- With the clock set back, the 15 s cap (`considerApproval`) holds pushes for as long as it was set back. That fault is older than this build. The held push gets round it; the first push does not. Not fixed, so that off stays as it was.
- Close every test rig after a failure too (`afterEach`), or the file hangs.
- After a restart in that minute the waiting device is told at once and again when the card comes back: twice, never not at all.

**Checked**
- The server suite: 4,097 tests, the 81 known sandbox failures by name and no other. The web suite: 1,298 tests, one failed under load (the speed test of the morning brief's folds) and passes alone, 14 of 14.
- 75 deliberate breakages (52 server, 23 page). Nine got through at first, and each has a test now.
- Headless Chromium over the real push and switch code, with a stand-in push service: iPhone (390) and iPad (820), light and dark, the Overview, the night, and silence while "Check this iPhone" runs.
- The real `server.mjs` on scratch state: off, on, in hand, put away, the night, refusals, and a stopped server's owed file taken up at the start.

**Not checked:** Safari, a real iPhone or iPad, a real push.

