## 161. One place, one step at a time (Jarvis's brief, 2026-12-22; built that day on `pepper/place-run-1222`, base dd4b1e0, not committed; page only, so a web build and no restart)

How it works: README, "Answer one at a time". For a sitting at one place (the mini, the Pi, a computer): pick the
place, then go through its steps without scrolling. §160 is another build.

**What was there already.** The run followed the picked place since §155, in that place's order, and its rules
for a list that changes held. So there is one run, not two. New: the place's name on the button, on the progress line and to a
screen reader; Next in place of Skip once the steps are asked for; an end that counts Done, answers, steps, skips
and Not now apart, says what still waits there, and offers one other place.

**Choices**

- **The next place is the next in the row, round again:** mini, Pi, website, here. The most urgent one first would
  change the button while he reads it. The panel's pick moves along, so closing shows the place he is at.
- **"Asked for the steps on 2", not "2 are waiting for them":** it stays true when they have come.
- **The end's words are the same with no place picked.** Done was counted as "answered" there before.
- **Its buttons are held a second** (`END`, a hold of the desk's under a name of its own). A second tap on the last
  Done could start another round, and now another place.
- **Due first means within 7 days,** as in the panel's list, so a P0 with no date comes after those.
- **One question at a place: no button,** as before. "Next place" does go to a place with one.
- **The steps themselves are not shown by this build.** The run draws the card's own box, so what §160 puts there
  shows in the run too. Until then its line says that they come in the Chat tab.

**Left**

- Something urgent that comes up elsewhere is not said in the run. It is above the list when he closes it (§152).
- When §160 lands: check that a card with its steps on it still reads "Next", and that `answerView`'s `asked` is still null for a
  question reworded since. `question-run.js` reads nothing else of it.
- A P0 at a place can't be put off (§159), so in the run it has Done, the steps or Skip.

**To take it out:** `runName`, `nextPlace`, `boxless` and `END` in `question-run.js`, `onPlace` in `Waiting.jsx` and
`QuestionRun.jsx`.

**Checked.** Web 748/748 (7 new), also in `TZ=Asia/Tokyo`. Server 3,411 tests, 81 failing in the sandbox, the same names as at
dd4b1e0 there; no server file changed. 43 deliberate breakages: 42 caught, one after a test was added, and one that showed a
needless condition, now gone. Headless Chrome over the real send, answers and put-off routes with an invented board, at 320, 390 and
820 px, light and dark (`check-place-run.mjs`, new, 126 checks: the order, the steps and Next, the end, the next place, a new label, a new
item and an urgent one elsewhere while he reads, put off and reworded on another device, quick taps on the last one), and again
the run (115), Done and Not now (124), changed words (105), places (126) and sends that did not go (63).
**Not checked:** a real iPhone, iPad or Safari, the live server and board, the steps shown on a card (§160), and a real
sitting.

