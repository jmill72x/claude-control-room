## 147. What Jarvis found, on a failure's card, with Go ahead (board 72f95f18, "single pane" 5; built 2026-12-22, merged as main 53cae91; server and page, so a restart and a web build)

A failed job's or a downed service's card says when the lead was told, shows his reply, and takes Go
ahead or typed words. README, "What Jarvis found, on a failure's card", has the states and the rules.
New: `findings.mjs`, `finding-note.mjs`, `findings-routes.mjs`, `orbit/findings.js`,
`Finding.jsx`, `useFindings.js`, `findingsApi.js`. Changed: the chat's send (`finding`), `leadText`,
the socket's ack (which records when an event was told), the store (`noteTold`), `events.knownAt`
(`events.known` since §149, which also changed what a repeat failure shows).

**Where the design didn't fit the code**

- **Nothing recorded when an event was told, or in which line.** An event's own time can be up to 2
  hours before it, and a summary's reply names only its last event. The ack now writes both on the
  event. Events from before this show "after <their time>" and can't be joined to a summary's reply.
- **"What he would do" can't be told from any other text**, so Go ahead needs exactly three lines,
  the third starting "Would do:". A finding in any other shape has the box alone.
- **A job that fails again without a good run between makes no second event** (the events' dedupe), so
  its card said he was told of an earlier failure and showed no finding. Since §149 it keeps the
  finding, marked as about an earlier run (or, since §151, as maybe about one), with no Go ahead.
- **Several cards can share one reply**, so one Go ahead counts for that reply on all of them, and
  the lead's line says how many failures the reply answered.

**Ultron's 12-22 read (0 high, 2 medium, 4 low), all six in, on `pepper/found2-1222` off 5b8a81a**

1. The line's list of steps a card can't settle is the whole of safety rule 1, from one constant
   (`SAFETY_STEPS` in `answers.mjs`), on the card-answer line too, and in plain words on both cards.
2. A quick recovery and a new failure (down 10:00, told 10:06, up 10:08, down 10:10) showed the old
   finding with Go ahead. An event older than its key in the events' ledger no longer counts, and
   with no key there the card says he has not been told yet.
3. Go ahead needs "Would do:". 4. The line says to read the reply again first. 5. It says when the
   reply answered several failures; only failures are counted there, while the card's "3 things"
   counts all the line held.
6. With no known time of failure the card says so, and Go ahead ends 24 hours after he was told.

**Left:** a job that recovers and fails again between two passes of the notifier is one failure to
the events. The card tells the two apart since §149, by the failure's start, and since §151 also by
the exit code and launchd's run count.

**The lead's style line** (his own repo) has the "Would do:" shape and, for the `summary` line after a
restart, a reply to each event by its own id where the findings differ.

**Checked (with the six in).** Server: 28 new tests over the real store, events, chat routes and channel router;
whole suite 3,223, with the same 81 failing as 5b8a81a (the sandbox refuses Unix sockets). The socket
tests were also run with their sockets as loopback ports: none failed. Web 634/634 in
local time and in `TZ=Asia/Tokyo`. Mutants: 62 of 62 on the build, 34 of 34 on the six. Headless Chrome at 320, 390 and 820, light
and dark: every state, no reply at all, unpaired, two devices, an edited reply, a recovery and a
repeat failure with the card open, events off. **Not checked:** a real iPhone or iPad, the live
server, a real lead's reply and what he does with the line.

**Go-live:** C&P, one web build, one restart (either order). No config, no channel release. The style
line is a separate C&P and install; the cards are right without it.

