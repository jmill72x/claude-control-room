# The lines Jarvis reads have a file of their own (built 2026-12-30; a move, so it can wait for any restart)

`server/lib/chat-late.mjs` held two things: the rule for when a message is too old to count, and `leadText`, which puts the server's lines in front of the owner's words. Nearly every new kind of message changed the second and never the first, but a change to the file is a change to the rule as far as a landing goes. Now they are apart.

- **`chat-late.mjs` is a message's age and nothing else:** the five minutes, when it was written and tapped, the late note, and what an old message can't approve. New there is `startNotes`, a few lines cut out of `leadText`: the late note, or the lines about what came after the tap (`waited-note.mjs`), always first.
- **`lead-text.mjs` is `leadText` and `voiceNote`:** the order of the other lines, each from a file of its own. A new kind of line is added here.

**Where a new rule goes.** If it depends on how old a message is, or on what came between its tap and its reading, it goes in `chat-late.mjs`. A test in `lead-text.test.mjs` fails when `lead-text.mjs` names the parts of that rule, when `chat-late.mjs` imports any note but the waited ones, or when any kind of message no longer starts with the lines about its age. It also holds the opening words of each kind's line, and the note on each kind of copied line: `jarvis/cp_answer.py` goes by the order and the openings when it reads a C&P for the list of builds.

**What `lead-text.mjs` can still get wrong about an OK.** It works nothing out about one, but it places the lines that say "this is no OK": on a tap, a choice, an answer on a card, a Go ahead, a story, a question about an item, a paste, and on text that copies such a line. It also has to call `startNotes`. A change that drops or reorders one of them needs the same care as before the move.

**Checked:** old and new code on 250,000 made-up messages in two time zones, byte for byte the same: late, waited, with an Allow since, voice notes, pastes, choices, every tap, answers and Go aheads, copied lines, damaged records; through `leadText`, the stream's line, the catch-up and the history. Both suites: the same tests fail in the sandbox as before, less one.

**That one,** "eight hundred items, long texts" in `orbit-board-moved.test.js`, timed the best of eight runs and failed when the whole suite kept the machine busy. The limit is the same 60 ms; when eight are not enough it now takes up to sixty, a tenth of a second apart. Work that really takes longer still fails: made some 48 ms slower, it did after all sixty.

**Not checked:** `server.mjs` running, a real session.
