### The week in a minute: how the week went, from Sunday evening to Monday night (built 2026-12-26, on whenever the chat is)

From Sunday at 6 PM until Monday is over, a card on the Overview, under **Needs you**, says how the seven days up to that Sunday, 6 PM, went. **Listen** reads it aloud in the Mac's voice, and is Stop
while it does. With an invented week:

> JarvisOS restarted with something new 12 times.
> You answered 9 questions on their cards, with a button in Chat or as the question of the day, and tapped Allow or Deny on 14 approval cards in JarvisOS.
> The sessions ended 40% full on average, up from 30% the week before.
> New, among others: Tell me when it's done, On the desk and Desks.

**Where each part comes from** (`server/lib/week.mjs`; all of it has a time of its own, and only what lies in the week counts):

| Part | Source, and what counts |
|---|---|
| Restarts with something new | The server's own starts (`starts.json`, `server/lib/starts.mjs`): each start onto a version that never ran here before, if `git diff` between it and the version before it names a file the server runs or the page is made of. One restart is one, however many commits it brought. Tests, notes and `bin/` alone are nothing new, and neither is the same version again or an older one. A page put in place without a restart is not counted, which is why the words name the restart. A start that could not be saved (the log says so) is missing from the count once the server has started again, and nothing shows the hole |
| Questions | The chat's messages (`server/lib/chat-store.mjs`): answers from a card, buttons tapped under a message in Chat, and answers to [the question of the day](question-of-the-day.md), by when they were sent. A question answered twice, or in several messages, is one. "Send me the steps", "Drop it" and Swap are no answers. Any other answer typed in Chat can't be told from any other message, so none is counted, and the words say so |
| Approval cards | The chat's messages: each Allow and each Deny, by when it was tapped in JarvisOS. One answered anywhere else is not counted, and the words say where |
| Sessions | The usage readings (`server/history.mjs`), by the rules of [Used it all?](used-it-all-how-full-each-session-was-and.md): the plain average of how full each session that ended in the week was, and the same of the week before |
| New | The names in [Try it once](try-it-once.md) whose day (`since`) lies in the week, the newest first, three at most; none that was hidden there, and none that is switched off |

- **A number that can't be read whole is left out,** never guessed and never 0: the starts began to be kept inside the week, or one has no commit; git can't answer, or its answer was cut; the chat is off, began inside the week, or a line of
  those days is lost; the usage readings began later, miss more than a day in all, or miss the end of more than one session in five. The week before is only named when it passes the same test.
- **With fewer than three of the four numbers there is no card.** The names count for nothing.
- **The same words from the first minute to the last.** What happens after 6 PM is the next week's. Nothing is stored for the card: it is made again from the same sources, so a restart on Sunday evening changes nothing. It can still change in two cases:
  something that could not be read is read later, and its line appears; and the names, which go by the day: one added to Try it once on that Sunday after 6 PM joins the line, and one hidden there leaves it.
- **By the clock on the wall.** A week with a clock change in it has an hour more or less, and none is counted twice or missed.
- **No number twice.** While the card counts the answers, the folded line under Needs you says "Your answers this week" without one ([What came of your answers](what-came-of-your-answers.md)); how many he dropped stays there, since the card counts none. If the card can't be drawn, the line has its number again. What waits now is not on the card: Needs you says it, and a
  figure from Sunday would be wrong by Monday.
- **It tells nobody:** no notification, no badge, no event. Its words hold numbers and the names above; no board title, no message and no commit's words.
- **Reading aloud.** `GET /api/week` gives the words an id (`k_` and 16 digits), and the page asks `/api/chat/speech/<id>`, as for This morning: the audio is held in memory and never on disk, and nothing is logged of it.

`GET /api/week` answers a paired device alone, by the Feed's rule, with `{ "week": null | { id, from, to, until, answers, lines, text }, "speech" }`. **To turn the card off,** set `WEEK_ON` in `server/lib/week.mjs` to `false` and restart.
