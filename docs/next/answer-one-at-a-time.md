## 155. Answer one at a time: the open questions one by one over the whole screen; and two small fixes to Look again (Jarvis's idea, 2026-12-22, not a request from Jeff; the fixes are board 09a94313; built 2026-12-22, with Ultron's five points on it, on `pepper/question-run2-1222`, merged as main d498c59; the run is page only, the fixes are server and page, so a restart and a web build, in either order)

How it works: README, "Answer one at a time". On that day 67 questions were open, most with buttons.

**Choices**

- **Steps to do are left out,** not put last. They can't be finished from a phone on the couch, so each
  would only be a skip, and a run that ends in a dozen skips feels unfinished. The end counts them.
- **The next one comes at once** after an answer, with what was sent said at the top and "See it" back.
  A pause on the answered card would cost ten taps in ten questions.
- **One second's hold on every new question,** Skip included. It is the price of moving on under a finger.
- **No list is kept,** so a new P0 comes next, never in place of the one he reads, and a question Jarvis
  rewords after he passed it comes up again in the same run.
- **The end is a screen,** not a loop back into what he skipped. One tap there goes through the rest.
- **It lives in the panel's state,** so a push that takes him to Chat brings him back to the same question.
- **A native `<dialog>`,** the page's first: what is behind it takes no tap, key or screen reader. The
  other sheets are plain boxes that Tab can leave.

**The two fixes** (Ultron's last points on §153)

- A job with no run number at all said it can't be asked to look again "yet". Now: "JarvisOS has no run
  number for this job. Type to him instead." (`noNumber`: none for the failure he was told of, and none
  now.) The refusal says the same, and the card no longer says he is told again "when you ask him to".
- "Go ahead if it still fits" compares launchd's own last exit code. The alert's `exit` drops a 0, so a
  clean run that was red for its log's age and one that a signal ended both read as "none", and the check
  was offered across the two. The alert and the stored Look again carry `lastExit` now.

**Ultron's five points** (GO with 1 medium and 4 low, all built the same day)

- *Medium: words that change while he is scrolled down could be answered unread,* here and on the
  ordinary card, which had nothing to say when he had typed nothing. The desk now marks the item
  `reworded` and sends nothing for it until `hold()` says its words were put before him. The run does that
  itself (up to the top, focus on the title). The card asks for a tap on "Show the new words", right above
  the buttons. A longer hold with a notice was the other way: it still ends by itself while he looks
  elsewhere, and how long is long enough can't be known. The page never scrolls under a finger for this.
- *The approval line's going moved the buttons:* its room stays until the next question (`lineRoom`).
- *A send that failed after Close was said nowhere:* "Not sent" on the closed card. Most of a long list is
  behind "Show all", so that card also joins the nine that show.
- *A clock set back left the buttons off for good:* each hold has a number, not an end time. The failure
  cards had the same lines (`findings.js`) and got the same fix.
- *The iPhone's keyboard over Skip:* `inSightBox`. Only tried with a pretend `visualViewport`.

**The two gaps that left, closed in the same landing**

- *The failure cards had the same weakness,* and a tap there is a Go ahead. They now wait for "Show what
  changed" (README, "What Jarvis found", has what counts). `findingChange` compares the fields a tap acts on
  with the finding he was last shown, not the texts on the card: those hold clock times. A first reply on an
  open card counts too, since Go ahead appears where Send was. "Acknowledge" stays on: it opens a form.
- *An ask cleared and asked anew on the same item* is now a change: the desk remembers a question that has
  left the list. One line, and the card that comes back open says so.

**Left**

- A card already marked "earlier" does not ask him to read it again for one more run that ended alike: by
  choice since §157.
- A question whose card says Answered can be changed from its card only, or from "See it" while it is the last one.
- Alerts other than approval cards don't show over the run. They are in Needs you when he closes it.
- "Answer again" left without an answer (from "See it", then Carry on) keeps that card asking, as it does in the panel.
- On a 320 px phone a question with a long "why" has its choices below the fold; the box scrolls.

**To take it out:** `question-run.js`, `QuestionRun.jsx`, `question-run.css` and their test; in `Waiting.jsx`
the block from `const list`, the button, `<QuestionRun>` and `!running`. `hold` in `answers.js` and `useAnswers.js`
stays: the ordinary card needs it.

**Checked.** Server 3,346 tests (2 new), the same 81 failing by name in the sandbox as before this section;
web 690/690, also in `TZ=Asia/Tokyo`. Mutants: 45 of 45 on the page and 9 of 9 on the server for the first
build, 38 of 38 for Ultron's points, 33 of 33 for the two gaps.
Headless Chrome over the real chat send, answers and approval routes with an invented board, at 320,
390 and 820 px, light and dark: 115 checks (`check-run.mjs`: order, focus, 44 px, contrast, nothing
sideways, a double tap, eight quick taps, Enter held down, a swipe, Tab, offline and Try again, reworded,
cleared, answered on a second device, an approval card, one place, ten answers in 14 seconds of the
page's own time), and the checks of the answer cards (113), places (126) and Look again (331) again.
For Ultron's points 103 more (`check-reread.mjs`): a card whose question is off the top of the screen, at
three widths, light and dark; the run scrolled down; twelve approval cards, one, none; a send that fails after
Close; a keyboard. For the two gaps, 8 more on Look again (339: his reply edited or overtaken on an open card,
on a closed one, and back from another tab) and 2 on an ask cleared and asked anew (105).
**Not checked:** a real iPhone or Safari (the keyboard over the bottom bar, dictation, VoiceOver, the
home-screen app's edges), the live server, and a real job-status with a signal.

