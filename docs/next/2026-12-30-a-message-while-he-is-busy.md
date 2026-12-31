# A message sent while Jarvis is busy counts (built 2026-12-30, staged, not committed; needs a web build and a restart)

Claude Code hands a channel message that comes during a running turn to the session between two steps, inside a note that says it is not from its user. So an answer sent just then was rightly not acted on, and had to be sent again. Now the server keeps such a message until the turn ends, and it begins a turn of its own. How it works: [The chat](../readme/the-chat-with-the-lead-agent.md), under "A message sent while Jarvis is busy". Code: `server/lib/busy-hold.mjs`, the words that make a plain OK in `server/lib/ok-words.mjs`, the lines the lead reads in `server/lib/waited-note.mjs`, the count in `server/lib/handed-count.mjs`.

**What the lead's own session files said before the build** (rows by type, id and time, no words)

- "A turn is open", read from the file, was true for every message that had arrived in the middle of a step, and for almost none that had begun a turn.
- Three in four of the ones that arrived mid-step came in a turn that a message of the owner's had begun: he asks, and answers while the lead is at it.
- Of two messages sent close together, the first began a turn and the second nearly always landed in it. So each held OK goes as its own turn, and the next one waits for that turn's end.
- After about one end in fifty the next turn began within a second, nearly always within a tenth of one: something else was in Claude Code's queue. A row reaches the file about 0.12 s after its own time. Hence the quarter of a second that an end is waited out.

**Choices**

- **A held message is old when it is read.** The first build handed it over as if just sent, so an OK given to one question could have been read as the answer to a newer one. Now a fixed line in front says what the lead wrote after the tap, that it answers none of that, and that an OK in it covers only what was asked before (Ultron's H1).
- **In a turn his own message began, only a plain OK waits** (H2). Anything else goes at once, as it always did, so a correction reaches the lead while he works.
- **A take-back never waits while the OK it takes back is acted on.** Whatever is no plain OK takes every message in front of it along when it goes and is taken along when one goes. The first then says that more follows and that nothing may be done before it is read. That is certain: they are written to the stream in one go, and all are on file already, where `fetch_history` shows them.
- **Twenty minutes after a message of his, only plain OKs wait, in any turn.** What it sets off often goes on in a turn that a run's report begins, and there a "no, leave it" would have waited up to four minutes. (First only after something like an OK; why that was not enough, and the cost: [the take-back that never waits](2026-12-30-a-take-back-never-waits.md).)
- **A C&P waits whatever else the message says, as long as its own sentence has no limit and no question.** The second round let only messages of known words wait, and that missed most of the real ones: they have the C&P on a line of its own, with another thought above or below. A limit in another line does no harm, since the lead reads the message as one.
- **Behind another OK it is looked at more closely.** Then a line in it may take back what is being done. So what says which ("b" after "a", "C&P the ferns" after "C&P all"), speaks of a C&P, has a line that begins like a take-back, or comes with a photo goes at once.
- **The words decide only when a message goes, never whether it approves anything.**
- **The new page says that it knows of the wait** (`holds=1` on its stream). While any page without that is open, the wait is 100 seconds, since a page from before calls a message stuck after two minutes and offers to restart Jarvis. It goes by the open pages and not by the one that sent the message, because an old page on the other device shows that banner too.
- **Nothing overtakes a held message, but an Allow** (since the same evening: [an Allow leaves it waiting](2026-12-30-an-allow-leaves-the-ok-waiting.md)). The channel drops a line whose number is at or below the last one it had, so anything else that never waits lets the held ones go first, right then.
- **In doubt, it goes.** No file, a link, two files that could be his, a look that takes over a second, a clock set back: at once, as before. The log says so after five minutes of it.
- **The hooks can only end a wait sooner.** Their Stop counts when it is a second or more after the last prompt in the file, since the next turn may have begun by then.
- **What Jarvis wrote before a message reached him is no answer to it.** `readAfter` is the thread's last number when it was handed over, held or replayed. The page hears it in that moment, before the tick.

**What still arrives in the middle of a step:** in a turn of his own, all but a plain OK, so also a C&P with a limit or a question mark in its own sentence, and a yes or a letter with other words; for twenty minutes after any message of his, the same in any turn; for twenty minutes after an OK, one that may change it; an OK in a turn of more than four minutes, or 100 seconds with an older page open; one let go by a Deny, a stop or an event; the second and later of several that go together; the first minute after Jarvis or the server starts; a next turn that begins later than a quarter of a second after an end.

**Next**

- After two weeks read `node server/handed-over.mjs`. The aim is an OK that counts the first time: under one in twenty in the `mid` part of "OKs: own/mid". If "had waited its longest" leads the reasons, the limit is what to talk about; if "let go for a stop, a card or an event" does, an event may go past an OK the way an Allow does.

**Known and left**

- A take-back in the middle of a sentence, in words of no list ("the hedge can stay as it was"), beside a clean C&P and within twenty minutes of another OK, waits until the turn ends, four minutes at the most. The same words without a C&P go at once.
- A limit on a request that runs ("don't do the hedge"), written beside a clean C&P with no other OK lately, waits too.
- The count looks for a message for ten minutes. One it does not find is "not seen", not guessed.
- The time of a tap is the device's own. One whose clock is more than five seconds behind can get the line on a message that answers the newest question, and the lead asks again.

**Checked:** both suites (names of the failures compared with the commit it stands on), breakages of each guard, the real `server.mjs` on a scratch port with a pretend channel and an invented session file, the page at 390 and 820 px. **Not checked:** the released channel with a real session, a phone, Safari.
