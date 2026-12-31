# A message from Jarvis fits one phone screen (built 2026-12-30, staged, not committed; needs a restart, no web build)

How it works now: `docs/readme/the-chat-with-the-lead-agent.md`, "A message from Jarvis fits one phone screen". Before, a message could have 32,000 characters.

**Choices**

- **A refusal, not a cut.** What is left out is his to choose. A cut would drop the question at the end.
- **A reply kept while the server was down is never refused.** The channel sends it later by itself and drops it on a refusal, after it told Jarvis "queued". The request looks like any other, so the server looks for its id in the channel's file. The channel takes it out of there only after the answer.
- **The list of builds counts as a question.** A program writes it and its rows can't be shortened. (The older sign-off sheet passed at any length; that went on 12-30, since nothing writes it any more.) A message with choices has the longer number: the question must fit on the screen it is answered on.
- **Any closed block of code is left out of the count,** not only a command: the two can't be told apart for certain. Prose in a block would get past the rule. The day's characters count code too, so that would show.
- **An edit is judged by the time of its message as well.** Else a word put right in an answer an hour old would be refused.
- **No release of the channel.** It passes on the server's words, the first 120 characters of them. Its description of the tool does not name the numbers, so Jarvis learns them from his own notes or from the first refusal.

**In two weeks** (about 2027-01-13): `server/data/one-screen.json`. The aim is under 20,000 characters on a busy day, with no more messages than before. Three short messages in place of one long one would show there; a limit on the characters of ten minutes would be next.

**Left out:** a limit on how many messages, folding a long one on the page, and anything about cards, events, routines, alerts or the catch-up.
