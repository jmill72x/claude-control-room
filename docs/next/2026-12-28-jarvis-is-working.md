# Jarvis is working (built 2026-12-28; server and page: a restart and a web build)

Chat's banner says when a turn of the lead's own runs, and for how long. How it works:
[The chat with the lead agent](../readme/the-chat-with-the-lead-agent.md), "Jarvis is working".

**Choices**

- **The hook events open and end a turn, not the transcripts.** They are here within a second, and the sessions pass reads once a minute.
- **A tool's end counts only from a post that carries the key `agent_id`.** The hooks in place send `hook_event_name`, `session_id`, `notification_type`
  and `at`, so a helper's step looks like the lead's own: with two helpers at work, one that hung would read as working for hours (the review's find).
- **What carries a long turn instead is the time of the newest request in his own transcript,** which the sessions pass had already
  (`threadTimes`, `main`). A helper writes to its own file; a hand-back, a tool's result and an API error line carry no used tokens, so they are no request. In a
  week of real transcripts, read for counts alone, none of the requests there was marked a helper's, and no hand-back had one. It opens no turn.
- **The session is asked by name as the answer is read, not as the event comes.** After a start the first sessions pass is later than
  the first events, so a turn is kept for every session (an hour, fifty at the most) and only the lead's is ever told.
- **`since` is null when the start is not known:** a step with no prompt before it, or a turn that goes on after ten minutes of silence, when the
  old one may have been broken off. The banner then gives no minutes and a message gets no line, rather than a guess.
- **A prompt in the middle of a turn keeps the turn's start,** because a message sent then belongs to the turn that runs.
- **Ten minutes is the real bound on a turn that posts no `Stop`** (hung, killed, broken off, perhaps an API error or a lapsed sign-in). An `idle_prompt` notice
  ends one sooner when it comes, but about one turn in seven gets one.
- **Of several sessions with his name, the one that moved last answers, at rest or not,** so a killed one is not heard over its successor.
- **The line under a message goes when that turn ends,** since the next turn is about the message.
- **`state` is unchanged.** The page alone puts working before slow, so an older page draws the new status as it did.
- **A push to open pages only as a turn opens or ends,** never for a step. Going quiet shows at the next status (20 s) or by the page's own clock.

**With it: the row of desks on a phone.** A project's words under its chip had a fixed width of 300px, so beside another chip they ran off the
screen. The column now takes what the row has left, down to 216px, and the words wrap in it (`web/src/orbit/outside.css`); chips on a phone have
12px at each side in place of 16. The row still scrolls sideways when the chips themselves are wider than the screen, and on a 320px screen the
second of two can still end past the edge.

**Not checked:** a real iPhone, a real session's hooks end to end, and which events an API error or a lapsed sign-in posts.
