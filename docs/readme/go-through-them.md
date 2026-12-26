### Go through them: the open questions one at a time, over the Chat (built 2026-12-25; page only)

A message of Jarvis's can have a button, **Open: 9 questions you can answer here**. A tap opens them over the Chat, one filling the screen, as
[Answer one at a time](answer-one-at-a-time.md) does from Needs you. **Enough for now**, or **Back to Chat** at the end, and he is back at the message he left.

Jarvis writes a word where the button should stand, by the rules of [Take me there](take-me-there.md): only in what he himself wrote, two at the most, and never in a message that lists choices.

| Word | What it goes through |
|---|---|
| `open:questions` | What this device can answer ("Answer here" in Needs you) |
| `open:mini` | What waits at the mini |
| `open:web` | What waits on a website |
| `open:pi` | What waits at the Pi |

- **The number** is what is open now, not what it was when he wrote. It and the run's own count come from one function, `throughList`. Until the board is read the button has no number. With fewer than
  two there is nothing to go through: it reads "Open: Needs you" and goes there, at that place when its one question waits.
- **Jarvis's pick first.** A decision that marks one choice as his pick shows the question and why it matters, then the pick with **Go with it**, then the other choices in full, then the card's own box with their buttons. The same from Needs you.
- **Go with it** sends what the button in [Jarvis's picks](jarviss-picks.md) sends: the letter of that one choice, for that one question, by the card's own way out, with the same refusals. "See it" and Answer again take it back.
- **It takes no tap** in a question's first second, for a second after it moved on the screen, or while he has words typed below or another answer that did not go; the last two are said under it, and every choice has its button below then, the pick's as the last one, so that no other has moved. The buttons wait a second when that one comes or goes. A
  question whose words changed while it was up goes back to the top with the new words, and starts that second again.
- **There is none, and the card is as it always was,** when no choice or more than one is marked, when the pick's letter is not among the choices, on a step to take, with hidden characters in the question, with a reminder still to come, and when he answers again.
- **Never for a commit, a push, a release, a post or an email, an install, a setting, access, a restart, a deletion or spending.** Where the title, the question, why it matters, the pick or the last choice names one, or what comes after it does, there is no Go with it, only the
  question's own buttons (`namesAStep`). It goes by a list of words, the picks list's own (`names` in `picks.js`), so it errs to no button ("remove nothing" has none either). What it rests on is the line Jarvis reads with every answer: it is an OK for none of those.
- **The Chat stays as it is under it,** with its draft. His answers are chat messages too, so the thread grows meanwhile: on the way back the button he tapped stands where it stood. No tap counts for 0.6 s after it closes, because an approval card may lie there.
- **It closes** when another tab, a link or a tapped notification takes him elsewhere. An approval card that waits is said at the bottom, with Show it, and so is, in one quiet line, a new message of Jarvis's.
- **The switch:** `THROUGH_ON` in `web/src/lib/orbit/go-there.js`. False, and the four words stay as written. The pick first stays: it has no switch of its own.

Code: `web/src/lib/orbit/go-through.js` (no React), `web/src/orbit/useGoThrough.js`, `GoThrough.jsx`, `go-through.css`, `QuestionRun.jsx`. Test: `web/test/orbit-go-through.test.js`.
