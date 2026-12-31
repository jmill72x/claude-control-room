# When he tapped Send goes beside his words (built 2026-12-31, staged; needs a restart, no page build of its own)

A "C&P" answers the question that was in front of him when he tapped Send. Until now a program could learn that moment only from the lines the server puts in front of his text, which are written for Jarvis and may change. Each message now says it in three fields of its own: `deviceTappedAt`, `serverArrivedAt` and `serverNotes`. What each is, and what it may be used for: "When he tapped, in fields" in [the chat's section](../readme/the-chat-with-the-lead-agent.md).

**This is the server's half, and nothing reads it yet.** The channel has to put the fields in its tag, and the program that reads a C&P has to use them. Both are in the jarvis repo.

**What it must never do.** No time from a device makes a message count that would not count without it. Example: a list goes out at 10:00, another question at 10:02, and a "C&P" arrives at 10:03 whose device says 10:01. Today it is asked about, and it has to stay so, though the device's time would give it to the list: that clock can be wrong, and anyone with a paired device can send any time. The device's time is for the other way round alone, to say that he had not seen something.

**Choices**

- **Every line has a kind, not only the five that were asked for.** With some lines unnamed, an empty list would not mean "no line in front", and a program would be back at reading the text. A Shortcut has no kind: its text can hold words of the server's with an empty list, so a program has to look at `device` as well.
- **`null` when no device gave a time,** never the arrival under the device's name.
- **A message told again after a restart always has `catch-up` first,** also when no such line stands in front of it, since it is never a fresh answer.
- **The history has no fields.** It shows a message as it arrived, so an empty list there would wrongly say that nothing happened on its way.
- **Device times that are ahead are set back to the arrival,** as before. So a device time close to the arrival proves nothing, and the comment says so.

**In the same build**

- After a restart, the line about a card he denied says "that no still stands, unless he said yes to it later". The server can't tell which request a card was for.
- A photo, voice note or paste that the Mac can't store says "the Mac could not store that file. Try again in a moment" in place of "internal error".

**Checked:** 240,000 made-up comparisons of old and new code: apart from the three fields and the new words of the denied line, the stream's line, the catch-up, the history and the late rule are the same. The released channel (0.4.17) and the staged 0.4.18, each run as a program on this server's code with a home of its own: the same tags and words, and every message acked. `server/test/tapped-at.test.mjs` does this with the released channel, and skips it where there is none. Another one it runs only when `CCR_CHANNEL_SRC` names its `server.mjs`, so that an unfinished channel can't fail this repo's tests.

**Left:** a message without a file that can't be written still says "internal error".

**Not checked:** a real session of Jarvis, a real iPhone, a disk that is really full.
