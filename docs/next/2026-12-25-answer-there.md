# Answer where the question is ("single pane" build 56, board 4214c695; built 2026-12-25 on top of build 52, staged, not committed; needs a restart and then a web build)

A question can be answered on the Board's open card and in the sheet a name opens in Chat and the Feed, with the answer box of Needs you. What to say to Jeff: a name that says "asks you" opens the question; answer it right there. How it works is in [the README's section](../readme/answer-there.md).

**Choices**

- **The question's own words are drawn above the buttons.** The plan had the box alone under the item's words, but neither the Board nor the sheet ever showed the ask, and a button answers the ask (its hash covers it).
- **Nothing in the desk changed** (`answers.js`, `AnswerBox.jsx`), and Needs you only exports the function that makes its card (`itemCard`). So there is one set of rules, not two that can drift.
- **Two guards, because the box comes up under a finger.** The desk's own second of hold on the buttons, and 0.7 s in which nothing in the card or the sheet takes a tap, whenever the box comes up or changes its height: a late box also pushes the card's other buttons down.
- **His own tap that opens the card or the sheet settles a question reworded earlier,** since its new words are what he then reads. One reworded while he looks stays off until he taps Show the new words, also when the card is drawn anew in another lane.
- **A sheet opened on an answered item shows what was sent,** with Answer again, as Needs you does.
- **A question put off** says until when and offers Bring back, and its name has its lane again: he said not now.
- **One that waits on his own words in the chat** (kind `word`) has no box and no "asks you": no button may stand for those words.
- **The answers are read on every screen now,** not on the Overview alone. It is the same small `GET` every 30 s while the page shows.
- **The count got ten names at once** ([What gets opened](../readme/what-gets-opened.md)): eight parts of the page, and two for things still planned, so that those need no restart of their own for it. They are counted beside the panel around them, so the old counts go on unbroken.

**After Ultron's review** (two mediums, five lows, all closed)

- **The box moved or uncovered.** It was held as it came up, but not when the sheet over it closed, the item's text above it grew or the keyboard moved it. It has the approval cards' guard now (`usePlace.js`). That guard looked at a row's own children only; an answer box has its buttons deeper, so it can be told where they are (`parts`): with the box's middle off the screen it would have missed a sheet that closed. It also looks again when an animation ends, or a sheet that slid in would have cost him his first tap.
- **Close still takes a tap while the rest waits,** since he reaches for it just as the keyboard has gone, and it loses no word he typed.
- **An approval card behind the sheet** has the line of Answer one at a time, with Show it. Any tapped notification closes the sheet, not only the chat's: each of them wants to show what lies under it.
- **"your word" and "Jarvis replied"** are tags of their own: with "asks you" about, a lane alone looked like nothing waits, and a reply may be a question.
- Words typed here show when another device puts the question off; the pause covers the box's label; the count's file outlives a name its server does not know.

**Left**

- **Restart first, then the web build.** An older server refuses a count with a new name in it, whole. Nothing else depends on the order; the answers need no restart.
- **An agent's question in a picks list, a closed card, several answers at once:** left out on purpose.
- **No row in Try it once** from this build.
- **In a week:** does the count show `boardanswer` or `sheetanswer` on most days, and are there fewer open questions? A tap in the box is not yet an answer; the chat store has the answers.

**If this has to come out:** `BOARD_ASKS` or `SHEET_ASKS` to `false` in `web/src/lib/orbit/ask-here.js`, and a web build. Answers already given stay given. **Before a server from before this build goes back in, copy `server/data/used.json` out of the folder, and put it away safely:** the older one does not know the new names, sets the whole file aside as `used.json.damaged` and starts the count from nothing. From this build on a server only skips a name it does not know.

**Checked.** Web suite: all pass, 14 of them new. Server suite: the 81 known sandbox failures of the base, by name; one timing test failed once more under load and passed three times alone. Deliberate breakages: 24 of 27 caught in the code (the other three change nothing that can be seen while the switches are on), and 10 of 10 that a drawn page shows, among them the hold, the pause and the keyboard; one got through at first (a tap beside the sheet as the box grows) and has its check now. A real page over the real routes at 390, 820 and 1440 px, light and dark, over 200 checks: a double tap on a card's head, on a name and on a letter; one request a tap; the same question answered on a second device, reworded, cleared and taken off the board while it is open; an archived item, an id of the old shape, a device that is not paired; put off and brought back; answers that come late; a stand-in for the iPhone's keyboard; the thread's place kept to the pixel; contrast of 4.5 or more. The older page checks of names and of answers give the same results as on the base.
**Checked after the review.** Both suites: the web's all pass; the server's known sandbox failures of the base by name, and the same timing test once more under load (three passes alone). The page check again in every size, now over 230: a double tap on Close and one beside the sheet, each over the open card's own (a); a line that comes into the item's text; the keyboard coming and going; an approval card that arrives while the sheet is open, light and dark, in Chat and in the Feed; a tapped notification with Chat open; a reworded question whose card changes lane; words typed here when another device puts it off. Without each of these fixes the page check fails.
**Not checked:** a real iPhone or iPad: Safari's own keyboard over the sheet, a double tap by a finger, dictation, VoiceOver. The real `server.mjs`: its only change is the list of names, which its test covers.
