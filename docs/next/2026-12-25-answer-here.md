# Answer here ("single pane" build 52, board f35da066; built 2026-12-25 on top of build 51, staged, not committed; needs a restart and a web build)

When Jarvis's newest Chat message lists choices as (a), (b), (c), they are buttons under it, and one tap answers. What to say to Jeff: tap the letter instead of typing it; you have ten seconds to undo. How it works is in [the README's section](../readme/answer-here.md).

**Choices**

- **The server holds the ten seconds,** not the page. So a phone that locks after the tap still sends, both devices see the same wait, either can undo it, and one question gets one answer. It is held in memory: a restart of the server inside the ten seconds drops the tap, nothing is sent, and the page says so. A tap that outlived a restart would be a file more, for ten seconds.
- **Judged three times:** at the tap, at every message or edit that comes in while it waits, and once more in the chat store's own queue right before the line is written (`when` in `append`). So a message of Jarvis's that arrives in the same moment wins.
- **Everything he sees wait can be lost only with a line that says so,** over the message box: "Your (b) was not sent. Jarvis has written since. Read it again."
- **Jeff's own typed message ends the wait too.** He said something else, so the letter does not follow it.
- **An approval card that opens during the wait stops nothing.** There are no buttons while a card is open, but the tap was made before it and goes to the chat, never to a card.
- **Left-out words: changed on 12-28.** A question or a choice that named a step (`STEPS` in `choice-rule.mjs`) got no buttons at first. It has them now, with a line under them: [buttons under every question](2026-12-28-buttons-under-every-question.md).
- **A lone yes, no, OK or go-ahead as a choice gives none either.** It says nothing by itself on the record, and the plan has no Yes and No.
- **The letter is all the lead gets of the choice,** inside the server's line. The words are his own, in his own message. The hash of the text he saw is kept with the answer.
- **The rule is one file kept twice,** `choice-rule.mjs` and `choice-rule.js`, held equal by a test. Needs you's questions keep their own rule (`askChoices`): those are cards on the board, with other limits.
- **Any paired device may tap,** as it may type. No approver mark is asked for, since it approves nothing.

**After Ultron's review** (two mediums, six lows, all closed here)

- **The pause starts again when only the question changed.** It went by the letters and labels, so another question over the same choices could take a tap meant for the first.
- **The line has no closed list any more:** it ends with "or anything else that reaches someone outside or can't be undone". The words it shares with the other cards' lines (`SAFETY_STEPS` in `answers.mjs`) are still a list, and were left alone.
- **More left-out words,** and the sentence in front of a question counts with it, as does the last one before the choices: "I can install it now or tonight. When?"
- **A message he answered with a button can't be edited any more.** The other way was a note in the line that it was edited since, which needs the message looked up wherever the line is made. Every other message can be edited as before; the lead is told to send a new one.
- **A new build's reload waits** while a tap waits and until its line is closed, or the page would forget to say that a restart dropped it.
- **Two copies of one answer after a disk failure** leave the later one, whatever differs. **Undo** ends the timer. **Twenty taps a minute** at most, Undo not counted. **A second copy of a tap** that was undone or dropped starts nothing.

**Also here: a low from build 51's review.** The handler that makes a copy with a name in it plain text (`plain-copy.js`, moved out of `IdName.jsx` so that it has tests) now leaves a copy from an input or a text area to the browser, and one with no text in it. Without that, a copy from the message box could have been replaced by words of the page, or the clipboard emptied.

**Left**

- **The line in Jarvis's orders** waits for Jeff: that he writes choices as (a), (b), (c), each on its own line, one question to a message. Without it the buttons come up only when he happens to write so. How often he does has not been counted.
- **Build 51: the line being read can move 5 px** when 30 names come in above it. Its own page check found it in some runs of this build and of build 51 alone, with the same numbers, so it is older than this build. Found in the meantime: see [2027-01-01](2027-01-01-small-faults-before-the-drill.md).
- **No row in Try it once:** the list is full until about 2027-01-23.

**If this has to come out:** the row in Switches, at once and for every device. For good, the version before it; that one hands Jarvis an answer already stored as "About something that can't be told", which approves nothing.

**Checked.** Server suite: the same 81 known sandbox failures as the base, by name, and 32 new tests pass. Web suite: all pass, 22 of them new. Deliberate breakages: 140 of 140 caught, among them "newest", the hash, the sentences of the limits line, 30 of the left-out words and each fix after the review. A real page over the real routes at 390 px, light and dark, with a second device, and a look at 820 and 1440, 76 checks: buttons 44 px high with 8 px between, contrast of 4.5 or more, no tap taken within 700 ms of appearing, of a scroll or of being moved, a double tap that doesn't undo itself, his place in the thread kept to the pixel, offline, an approval card, a second message inside the ten seconds, an edit, one of the question alone with the buttons in the same place, the brief, the row off, the keyboard, and a copy in the message box.
**Not checked:** the held reload in a real page, and that the page check of the question-only edit fails with the old code (the copy it needed was refused by the agent fence; a test of the source does fail). The real `server.mjs` on scratch: the agent fence refused the command that starts it, so its wiring is held by tests of its source and by the real routes in the page check. A real iPhone or iPad: Safari's scrolling, a phone that locks inside the ten seconds, VoiceOver itself. What Jarvis does with the line.
