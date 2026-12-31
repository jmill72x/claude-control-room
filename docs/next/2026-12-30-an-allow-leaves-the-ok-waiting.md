# An Allow leaves the OK that waits waiting (built 2026-12-30; needs a restart, and a web build for one line)

It finishes [a message sent while Jarvis is busy](2026-12-30-a-message-while-he-is-busy.md). How it works now: [The chat](../readme/the-chat-with-the-lead-agent.md), "How an Allow goes past".

**What happened, 12-30 in the evening.** A C&P sent five seconds after the message that had begun the step waited as it should, for 164 seconds. Then the step raised an approval card, and the Allow was tapped. The C&P reached Jarvis's session 3 ms after the Allow, in the middle of the step, where it does not count. The turn ended 29 seconds later, well inside the four minutes. It was no error in the reading of the turn, in the time or in how close the two messages came: whatever may not wait took the held ones along in front of it, because the channel drops a line with a lower number than the last. A card is open only in the middle of a step, so every card answered while a C&P waited cost that C&P. The count said so too: "1 let go for a stop, a card or an event", and that one was the day's only OK that arrived mid-step.

**Choices**

- **The line numbers are handed round, not the thread's.** The Allow's line takes the number of the OK that waits, and that one takes the Allow's. A new number for the message itself would have moved it in the thread, drawn it twice on an open page and left a gap that the week card reads as a lost line.
- **Only an Allow.** A Deny is a no. Were it to go first and the C&P later, the C&P would be the newer word. So it still takes the C&P along, mid-step, where it does not count. The same for a stop.
- **Only plain OKs with no limit in them stay.** Whatever else waits goes in front of the Allow with all before it, as the rule on take-backs has it. "C&P. Don't publish the ferns" is a plain OK, since only the C&P's own sentence is asked; left behind an Allow, its "don't" would have come after the step had gone on. So here every line is asked for a limit or a take-back (`setsLimit`), widely: a "no way" or a "don't" about something else also lets it go, mid-step, as it did before. "C&P 2" only says which, and stays.
- **The line in front says that he allowed a card.** An OK that comes right behind a landing by card would else read as a fresh one. It is a line of its own; the others are word for word as they were. A program does read them: `cp_answer.py` in the jarvis repo takes the server's lines off before it reads his words, and finds this one by its first sentence and its closing bracket. So whoever changes a line here changes it there too.
- **On file with the Allow, in one line.** Had the numbers been written on their own, a crash between the two could have had the Allow's ack stand for a C&P that never went.
- **An event still takes the OK along.** It would work the same way, but an event tells Jarvis something new, and an OK that comes after it reads as if it were given knowing that. The count has not shown one yet.

**Known and left**

- Going back to a server from before this while an OK waits that an Allow has passed (four minutes at most): that one can count as delivered without having gone. The readme has the four steps that avoid it, with the off switch first.
- Should the disk fail or the server stop in the moment an OK goes while an Allow is being written, the next start can hand the OK over twice, and the Allow not at all: its card then ends by its own time. The second copy has the same message id. The log says when the line could not be written, but nothing of a server that stopped.
- With no Allow, "C&P. Don't publish the ferns" still waits for the turn's end, as [the first note](2026-12-30-a-message-while-he-is-busy.md) says.

**Also here, two words about a long paste:** under the chip "Kept on this device until it is sent." (or, as before, that there is no room to keep it), and on [its page](../readme/a-long-paste.md) that Jarvis asks again about a C&P typed beside a paste.

**Next:** in `node server/handed-over.mjs`, "let go for a stop, a card or an event" should now be a Deny, a stop or an event only. If it still shows OKs, look at events.

**Checked:** the evening's order of messages, over the real socket code with a pretend channel that drops old numbers as the real one does, failed before and passes now; a stream that opens again, a server and a channel that start again with one waiting; both suites; breakages of each rule. **Not checked:** the released channel with a real session, `server.mjs` running, the new line on a phone.
