### A card that refuses itself (single-pane build 26; built 2026-12-23, on once a channel that refuses cards says so)

An approval card that nobody answers holds the session that asked. Channel 0.4.16 can end that: with its rule on
(a flag file of its own, 5 to 240 minutes; the channel's docs), it gives Claude Code a Deny once a card has waited that long. This is
the page's half. **This server and the page never refuse a card, never work it out from a clock, and change nothing with a
channel that has no such rule.**

- **Whether the rule is on** comes from the channel's hello: version 0.4.16 or later, and a `permHoldMs` of 5 to 240 whole minutes (`cardLimit`,
  `server/lib/refused-cards.mjs`). It says hello again when that changes, so no restart is needed here. The log says
  `chat: the channel refuses a card that nobody answers within N min`, and when it no longer does.
- **While a card waits** it says "Refuses itself at 2:13 AM. You can answer it here until 2:12 AM." The page's window is the channel's limit less one
  minute, so an answer taken here always has time to arrive. In that last minute the buttons are gone: "Too late to answer here. It refuses itself at 2:13 AM."
- **A card that came too late to be answered here** (over 2 minutes old as it arrived) says: "Answer it in the Claude app, or wait: it refuses itself at 2:13 AM, and Ask me again then brings a new card if the step is still needed." With the rule off nothing refuses it,
  so it says "Answer it in the Claude app." and no more. It is sent once, without a push: a page that was closed then never shows it, but does get the line below. A rule changed while such a card is up doesn't change the time it shows.
- **`POST /v1/permission-refused`** on the channel's socket, with the session token: `{ requestId, reason: "unanswered", refusedAt, relayedAt,
  limitMs, restored }`. 200 for a card taken, unknown, closed or said again; 400 for a body it can't read; 409 when the channel must say hello first; 503 when it could not be stored.
  The channel says it again after each hello on no connection, 409 or 5xx, for up to 12 hours.
- **The card's state is then `refused`,** at once and for good: a tap on it is a 409, "this card has refused itself, and this tap allowed nothing", also from a device that slept through it, after a restart of this server, and for a tap that was being written as the word came (the channel gets its 200). If an Allow
  had been taken but did not arrive in time, the thread and the line say that it came too late.
- **The line in Needs you:** "A card refused itself at 2:13 AM. Nothing in it ran.", one line for all of them, on every paired device until one of them taps it. It is not in the count of what needs him. [The same line stands in Chat](ask-me-again-in-chat.md), at the end of the thread.
- **The request's own row in the Chat thread** says it too, for as long as the thread has it: "Refused itself at 2:13 AM. Nothing in it ran.", with "unless it was answered in the Claude app or at the Mac mini" while that is not borne out: the row stands for good, so it doesn't say before or after what. The row of one whose call was still open says nothing of a refusal, and neither does one
  that was answered, or one from before 2026-12-25. It is a `refused` line in the messages log beside the request (`{ op, id, at, as }`, the last one counting; `markRefused` in `server/lib/chat-store.mjs`), so it outlives the records below, Leave it, Dismiss and a restart, and an older server skips it. An open page hears it as an `edit` of that row; one that connects again gets the rows of the last
  day again, 100 at most. The words are `rowRefused` in `web/src/lib/orbit/refused.js`.
- **How sure the line is.** The channel can't see an answer given in the Claude app or at the terminal and reports that card too. So a card this server had already closed as answered elsewhere gets no line,
  and any other says "unless you had already answered it in the Claude app or at the Mac mini" until the transcripts bear the refusal out, which takes about a quarter of a minute: also one he had tapped too late. Bearing it out takes two things: no pass from 15 seconds after the refusal on
  saw the call open, and the call's own result in the transcript is the Deny that came through a channel (`isChannelDeny`, `server/lib/parse-transcript.mjs`, by Claude Code's own words for it). One seen open then, or ended any other way, keeps the "unless" for good (`judgeRefused`, `server/lib/answered-elsewhere.mjs`). Should a later Claude Code word it differently, every card keeps its "unless". Two rare ways are left to say it of a call that ran, both only after an Allow at the Mac mini in the last seconds: a second call of the same tool in the same answer, with no command to tell them apart, that he denied; and a tool of an MCP server that failed with an error in exactly those words. One the channel held over its own restart says that it may have been gone before.
- **The prompt's wait ends only with that proof,** not with the channel's word: the Deny may never have reached it. For up to two minutes it is on its way, and nothing asks him. If the call is still open 90 seconds after the refusal (two minutes where the
  transcripts can't tie the card to one command), the wait is back in Needs you, with its reminders: "Its card refused itself at 2:13 AM, but the call still looks open: it is running, or still waiting for your answer in the Claude app or at the Mac mini." For a command the line goes then. The wait ends when the call does.
- **Ask me again** (`POST /api/chat/refused`, `{ act: "ask" | "leave", cards: [{ id, relayedAt }], composedAt }`, a paired device) sends one chat message in the server's own words: "I'm here now. If that step is still needed, ask me
  again with a new card. This is not an OK for it." The lead reads it under a line that approves nothing and says that only the answer on a new card is the OK, and that a call of his that came back with a result ran and is not to be made again (`server/lib/refused-note.mjs`). **Leave it** sends nothing. The first tap on any device ends the line everywhere; the second gets a 409.
- **Reminders** say it: "It refuses itself at 2:13 am." They and the re-sends stop with the card, unless its wait comes back. There is no push at the refusal.
- **At night with nobody here** a card may refuse itself sooner, once a channel says a second, shorter limit: [A night card doesn't wait](a-night-card-does-not-wait.md).
- **Before bed** and **Stepping out** say what a missed card costs: while the rule is on, that nothing in it runs then and the work goes on without it; while it is off, what they said before.
- **On file:** `server/data/chat/refused-cards.json` (0600): ids, times, the tool's name, who asked and how the line ended, never a command. A finished record stays 24 hours, so that a repeat makes no second line. An open one stays until it is tapped; the line lists the newest 50 and counts the rest (`refusedOlder` in the status, `older` in the tap).

**To switch it off:** the channel's own off switch; the page follows within seconds. A line that stands stays until it is tapped. **To take this half out:** revert the commit, restart and build. The channel then gets a 404 once per refusal and stops
saying it, and the card on the page ends as expired. Tests: `server/test/refused-cards.test.mjs`, `web/test/orbit-refused.test.js`.

