### Once a card is answered here (board 383b8656, 2026-12-22, NEXT §162)

The chat's card ends at the tap, but the hooks' wait ends only when the call does, so a long
command that had been allowed went on being "waiting on your OK" everywhere. **One fact now
decides it, in the needs-you store:** a prompt whose answer from JarvisOS the channel took is
marked answered (`ans`), and everything that leaves the store leaves it out. The Agents box, a
run's row, Needs you, counts and alerts, reminders and pushes, the idle wake-up's hold,
`approval-waits.json`, This morning and Restart Jarvis all read it from there.

- **An answered card is in one of three states** (`requestStates` in `chat-store.mjs`):
  - `taken`: the channel process the answer was sent to acknowledged it within two minutes of
    the tap, the time for which it uses an answer, while its relay let that answer through by its
    last report (`setRelayMode`: Allow in mode `allow`, Deny in `allow` or `deny`; the channel
    acknowledges an answer it drops, too). A mode not known is a no. No wait any more.
  - `sent`: on its way, two minutes at most. It rings nothing and counts nowhere. The Agents box
    says "You allowed Jarvis's call (Bash) at 11:42 AM. The answer is on its way."
  - `unsure`: not known to have arrived (the channel was down, it came too late, or another
    process took it). A wait again, in every count and reminder: "You allowed it at 11:42 AM, but
    it is not known that the answer reached Jarvis. If the prompt is still there, answer it in the
    Claude app or at the Mac mini."
- **Across a restart:** taking an answer adds a line to the message log (`{ op: 'verdict', id, at,
  taken, relayedAt }`; a server from before this skips it), and a prompt's mark is in
  `data/needs-you.json`. A mark read back from there counts only when the message log says the
  same of that card (`markOk`); one that was right is made again from the log.
- **Which prompt a card is** (`lib/wait-answers.mjs`, pure): the hooks never say, so it goes by
  time. A prompt counts as answered only when every card it can be was taken, one of them is not
  already another prompt's and was relayed at most 15 s before the Notification (`CLOSE_MS`), and
  the Notification came before the answer. In any doubt it waits until its call ends, as before; so
  does a card that was queued behind another.
- **With hooks that name the tool and the thread** (`deploy/add-needs-you-matching.py`) each prompt is an ask, and an agent is
  only ever matched to its own card (`judgeAsks`, same file). A card can be an ask's when it has its tool, was relayed from 5 s
  before to 2 s after it, and its known threads include the ask's. When another thread asked for the same tool within 7 s
  (`vied`), only a card found by its own command in that thread alone is its. Nothing is marked while a prompt of the session is
  known to have no card. When it can't be told whose card is left, nobody is named: the run is "a subagent", or none when the
  session's own thread may be the one. An ask that surely waits is shown before one that may be answered.
- **A prompt with no card here.** Some prompts are never relayed. A Bash one shows itself: the
  exact-command hook reports it, and no Bash card was relayed within a second or two of that
  report (`bareAt`; one card goes with one report). The Notification in the 15 s after it is then
  never marked, whatever card is answered nearby. Only the reports' times are kept, for 2 minutes
  (`noteReport`), never the command. Such a wait of the lead's, or one with no card near it and none
  open, has `noCard` in `approvalWaits`: `discord`, or `terminal` once Discord is switched off. The
  page then says "It has no card here. Answer it in Discord, in the Claude app or at the Mac mini.",
  or leaves Discord out, and a reminder does the same.
- **Restart Jarvis** counts a run whose card was allowed as a live run, and for the lead's own call
  (the status's `ownCall` `{ tool, at }`) says "Jarvis's own command (Bash), allowed at 11:42 AM, is
  still running."
- **What the page says of the call:** `/api/dashboard` sends `approvalsAnswered`, the prompts
  answered here whose call has not ended: `[{ who, run, tool, since, at, how, row }]`, names, labels
  and times only. "You allowed Jarvis's call (Bash) at 11:42 AM. It is running.", or "you allowed
  it at 11:42 AM" on the run's row. A wait in `approvalWaits` carries `answer` `{ at, how, state }`
  when it is `sent` or `unsure`. `lib/answered-here.mjs` keeps an answered card's threads, so that
  the row is known.
- **The page reads the dashboard again** as the Overview comes into view, and 3 seconds after each
  read while an answer is on its way, not only every 30 seconds.
- **The Loops line** says "its card is in Needs you", not that it waits on him: a loop knows only of
  a tap on its own card, never that an allowed command is the restart it asks for.
- Display, counts and reminders only: who may answer, the relay and an approval's own path read
  none of it. Tests: `server/test/after-allow.test.mjs`, `web/test/orbit-after-allow.test.js`.

