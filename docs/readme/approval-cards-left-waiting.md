### Approval cards left waiting (board e7427be1; live since 2026-11-26; across a restart, staged 2026-11-26)

On 2026-11-26 the lead's own prompt for a Bash call (a restart of this service) opened at
18:31 UTC and blocked his whole session until Restart Jarvis at 20:02: the card's one
push went at 18:31, the page's card ended at 18:41 (the channel held a request 10
minutes; 0.4.11, staged, holds 12 h), the five-minute needs-you alert went to ntfy and
#pepper only, which ring no phone, the wait lapsed at 19:01, and the idle wake-ups at 18:41
and 19:41 said "Idle: no agent run is live". `server/lib/approval-wait.mjs` holds the fix's
pure parts; server.mjs runs it each minute while the chat is on. An approval card here is
a `permission` wait (above) in a session named as the lead's: his own thread's, or one of
his subagents'.

- **The reminder.** Once a card has waited 10 minutes, a Web Push to every paired device
  (`lib/chat-push.mjs`, `approvalReminder`), urgent, looking or not: "Jarvis has waited 10
  min on an approval card. Answer it in Needs you in JarvisOS." (the
  subagent's roster name in place of Jarvis for one of his, and "N more cards are waiting
  too" when more do). Needs you is named only while a card there can take the answer for
  the named wait (`approval-wait.mjs`, `cardTakesWait`; board 88c1d4ec, Ultron's L4): an
  open card that offers Allow (approvals' `canAllow`, as the page draws it), that a sessions
  pass put in the wait's session (`answered-elsewhere.mjs`, `threadsOf`), and that is for
  the wait's oldest open ask by the tool's own name and thread (needs-you's
  `permissionThread`; for a wait whose hooks named no tool, its hint's label, and with no
  hint either, no card: Ultron's L2 on `jos/card-lows`). Otherwise,
  a Deny-only card, a card no pass has judged yet, or the page's card ended (its window,
  or a restart it didn't come back from), the words are "Answer it in the terminal at
  the Mac mini." (boards ee0bd552, 383b8656). Then every 30 minutes, six at most (10, 40, 70, 100, 130 and 160
  minutes), never two pushes within 10 minutes whatever the number of cards (one push
  covers every card due). Quiet hours are the events module's, 22:00-07:00 local: a
  reminder due then waits, said once in the log, and the first pass from 07:00 sends it if
  the card still waits, unless config's `approvalReminders.night` says otherwise (next
  item). A push that reached no device is tried again 5 minutes later and
  counts toward none of the six; with push off or no device, the card's time moves on.
  The body is one fixed shape (`isReminderPush`): a roster name and how long, never a
  tool's name, as no push names a tool. From an hour on it says hours and when the card
  opened: "Jarvis has waited 7 h 55 min on an approval card. Stopped since 11:04 pm.
  Answer it in ..." (board e7427be1, the 12-18 night, NEXT §132: the 07:00 reminder had
  said "475 min"). Same Topic as the approval push (`jos-approval`),
  and `sw.js` gives it the approval's tag with `renotify`, so a newer one takes an older
  one's place and still sounds. A tap opens the Chat. Each push is a line in the log
  (`approval-wait: a reminder went to 2 of 2 devices for Jarvis's approval card (Bash),
  open 10 min (reminder 1 of 6)`), and since this change so is each approval push that
  lands (`push: an approval push went to <device>`): on 11-26 nothing said whether the
  card's push went. In memory only: a restart forgets the schedule, and a card that comes
  back after it (above, "Permission waits survive a restart") is first seen past its first
  time. Then every reminder time already passed but the latest counts as sent and the
  latest goes at once ("reminder 2 of 6" for a card open 45 minutes), so a restart sends
  one and the six stay six; a card past all six (190 minutes) gets none.
- **At night** (the Switches' "Remind me at night about a waiting card" row, asked at each
  due reminder; `approvalReminders.night` in `server/config.json` is its default; the start
  line says both: `approval-wait: reminders in quiet hours: held to 07:00 (its switch: hold;
  config's default: hold)`). `"hold"`, the default, is the rule above. `"awake"`
  sends a reminder due in quiet hours while a device that takes pushes was using JarvisOS
  in the last 30 minutes (its Chat tab open, or a signed-in request; `ownerSeen`), and
  holds it otherwise. `"always"` sends each at its time, as the answer watch's "Jarvis is
  not answering" alerts already do. Under every setting the sixth reminder waits for
  07:00, so a card left all night still gets its morning line, and a reminder sent in
  quiet hours says why at the end of its log line (`, in quiet hours (night: awake,
  JarvisOS seen 10 min ago)`). A page left open on a device that takes pushes reads as
  "seen", so with `"awake"` such a device makes the night `"always"`. Any other value is
  a `config:` line at start and holds.
- **The idle wake-up** (below, "The idle wake-up"): a card on the lead's own thread holds
  it, as `approval-wait`, one log line a spell (`proactive: the idle wake-up is held
  (approval-wait): Jarvis's approval card (Bash), open 15 min waits on the owner, and a
  wake-up can't reach the lead until it is answered`): an event can't reach a session
  blocked on a prompt, and would say something stale once it did. Two live builds still
  come first (no wake-up then anyway). A subagent's card alone lets the wake-up go, and
  after the build count it says "Waiting on an approval card: Vision's card (Edit) in
  Jarvis's session has waited 40 minutes unanswered." (before board 1defcada, 12-17, that
  sentence replaced "Idle: no agent run is live.")
- **The answer watch** (the lead's repo, `jarvis/answer_watch.py`) reads
  `server/data/approval-waits.json` (0600, written each minute: `{ version: 1, at, waits:
  [{ who, run, tool, since, own, card, pushed }] }`, labels, roster names and times only; `card`,
  since 2026-12-05, is whether the Chat tab can take the answer for that wait now, the
  reminder push's own test, so the watch can name the chat only while that is true: board
  e4ff133c, its reading side is the lead's repo's and not yet written; `pushed` is below) and, while it
  was written in the last 3 minutes and names a card on the lead's own thread, gives that
  as the cause of a silence ("waiting on an approval card (Bash), open since 13:31 EST (30
  minutes)") with where to answer it, in place of "a Jarvis OS approval card may be
  waiting". That half is the lead's repo's, staged on its own branch.
- **`pushed`** (board d7138927, 2026-12-21) is whether a counted device (`push.countedDevices`,
  under Project alerts) took an approval push that was queued while that very card was open, or
  a reminder that was due for it. It stays true until the card ends. False for anything else: a
  push queued before the card was relayed, still going, held or that reached nobody; push off;
  no list in config; a server restarted since; and a wait with no card in the chat. The lead's repo's `prompt-wait` leaves out its first "waiting on you" ping only for a
  wait with `card` and `pushed` both true (`pushedFor`, `cardId` in `lib/approval-wait.mjs`;
  `cardLanded` in `lib/chat-push.mjs`; `server/test/pushed-cards.test.mjs`).
- **Home screen.** Needs you's card names it and its tool ("Jarvis is waiting on an approval
  card (Bash)"; "Vision is waiting on an approval card (Edit, in Jarvis's session)") and
  says where to answer. The Agents card's Now tab reads the merged waits ("The Now tab
  sees the same waits", below), and since 2026-12-05 so does Needs you's Alerts tile
  (board 3e5ab5f8): with the server's `approvalWaits` in the payload its approval cards
  come from that list, one card a prompt, oldest first, so a run stuck on a card has a
  card there though the hooks' wait closed seconds in; `needsYou` then gives only the
  other kinds of wait (a question, an idle prompt). The card says where to answer from
  the wait's `chat`: "Answer it on the Chat tab." while the chat can take it, "It can't be
  allowed on this page, so answer it in the Claude app or at the Mac mini." when it can't (the app shows a card only of a session with Remote Control; the lead's is started with it, unless that is turned off by hand,
  and for no session does anything tell this server, so both places are named), and for a prompt that
  never had a card (`noCard`) that it has none, and where. A server from before `approvalWaits` sends none, and
  the tile reads `needsYou` as before.
- **A subagent's card the chat keeps open is a wait too** (board 3af59c93, 2026-12-01;
  main dda495d, with Ultron's L1 and L2 in 6a9c544; live since the 10:26 ET restart, 2026-12-01; NEXT §67 and §67b). The waits above come from the needs-you hooks, and the live
  ones are still the 11-12 entries, which name no thread: on 11-30 Ultron's Bash prompt at
  23:06 ET opened a wait that another thread's PostToolUse closed 12 seconds later. The
  card itself stayed open all night (answered-elsewhere keeps a subagent's card open until
  its own thread is past it), but no reminder went and every wake-up said "no agent run is
  live". Now each card a sessions pass put on threads of the lead's (`approval-wait.mjs`,
  `cardWaits`, from the chat store's `closablePermissions()`: open, or timed out on the
  page while Claude Code may still wait) is a wait from its relay time, unless it was
  relayed before the current channel session began (the store's `permissionSessionAt`;
  board fab14fd3): a new channel process's hello, or the old one's bye, means the process
  that held the prompt is gone. The store ends open cards then, but a timed-out one stays
  closable for its 7 days and its old transcript still looks held. A restart of this server
  with the same channel process keeps that session's start, so its cards stay. Its threads are
  answered-elsewhere's `refsOf`, less any the latest pass shows past it (`threadPast`): the
  refs are kept as first found, so a lead's call that ran beside the prompt and has since ended drops
  out. Only subagent threads left: the subagent's, named by the roster ("Ultron"). Any
  thread of the lead's own left: his (`own`, no run), so the wake-up is held and the answer
  watch reads his card rather than a subagent being named for his prompt (Ultron's M1).
  `mergeCardWaits` joins these with the hooks' waits so each prompt counts once. With
  `threadOf` (needs-you's `permissionThread`), `approvalWaits` says whether the hooks named
  the thread (`thread` 'own', 'sub' or null). Named hooks waits pair first and keep their
  place (a 'sub' one with a card that may be that run, an 'own' one with a card that may be
  his). A hooks wait that names no thread gives way to a subagent's card within 2 minutes
  of it unless a card that may be the lead's is that near too, which then pairs with it;
  it pairs by time alone, since its tool is only the newest card's hint, which may be
  another prompt's (board 068c7504). A card left unpaired is a wait of its own. The wait
  kept for a pair names the other (`twin`), and the reminders keep one schedule under both
  ids, so the count goes on whichever of the two is kept later (a mixed card that becomes
  a subagent's, a hooks wait that ends beside its card): never a 7th push for one prompt.
  So the reminder, the answer watch's file and
  the wake-up's "Waiting on an approval card" all see a stuck subagent whatever the hooks
  did, and the lead's own prompt is never relabeled. The reminder names Needs you while that
  card is still open there and offers Allow (`hasCardFor`).
- **The Now tab sees the same waits** (board c096fc21, 2026-12-01, NEXT §70). Until then
  the page read only the hooks' waits (`needsYou`), so on 11-30 Ultron's row read "quiet",
  left the list after 15 minutes, and the tab said "No agents running." all night.
  `/api/dashboard` now also sends `approvalWaits` (`approval-wait.mjs`, `pageWaits`, over
  server.mjs's `approvalWaitsNow`, plus the other sessions' permission waits from the
  needs-you view so none the tab showed before is lost): `[{ who, run, tool, since,
  cardSince, row, chat }]`, oldest first. `who` and `run` are roster names (or "a subagent")
  and `tool` a fixed label, each null unless it passes the same checks as above; `cardSince`
  is when the prompt's own card in the chat was relayed, null with no card (`since` may be
  the hooks' time, seconds later), and the Overview finds its open card's wait by it; `chat` is the
  reminders' `hasCardFor` (the Chat tab can take the answer now). `row` is the live list's
  row id (the transcript path's hash the page already has) of the one subagent run the
  prompt is: a card's threads less those past it, when exactly one subagent thread is
  left, or a 'sub' hooks wait's oldest ask; never for the lead's own or a card that may be
  his. The server finds it by thread (`live-agents.mjs`, `runIds`, kept from each sessions
  pass and never sent). No key, request id, session id or agent id goes out. The page
  (`web/src/lib/orbit/live.js`: `okWaits`, `liveRows`, `approvalNote`) marks that row
  "waiting on your OK N min" in the alert card's colours (`.o-live-ok`), and names every
  other card in a line: in place of "No agents running." when no run is live, else under
  the list. A server without `approvalWaits` (before the restart) leaves the page reading
  `needsYou`'s permission waits, with no row and "Needs you has it." as where to answer.
  The Alerts tile (Needs you) still reads `needsYou` only.
- **The lead is told of a subagent's card** (board 8057522c, 2026-12-22, NEXT §150). Everything
  above reaches the owner, the page or the answer watch; the lead himself heard of a stuck run
  only in an idle wake-up, which two live builds hold. On 12-22 a run sat on one card for 53
  minutes while he went on saying it was working. Now, each minute, a card of the merged waits
  that is a subagent's (`own` false) and has waited 10 minutes by its own time
  (`approval-wait.mjs`, `stuckCards`) is one event to him (`events.mjs`, `cards`; source
  `card`): "Waiting run: Vision's approval card abcde (Bash) has gone unanswered for 10 min,
  since 02:44, as of 02:54. The transcripts show one run it can be, row 0123456789abcdef. An answer
  on the page since then isn't in this line, and one in Discord or the terminal shows only once the
  call ends, so the call may be running by now. This line is a status, not an answer to the card."
  The run's roster name (or "a subagent"), a fixed tool label, Claude Code's own five-letter id (any
  other id is left out), the times, and which run it is, and nothing else of the request. Never for a card that is, or may be, the lead's own: it blocks him, so he
  could not read it. At any hour, and no push: the owner's devices had the card's own.
  - **Which run it is** (board 0f77afb8, NEXT §151): two live runs can share a name. With one run it
    can be, the words name its live row id (the hash the page and a stop tag carry; the channel's
    `stop-match.mjs <row> <agent>` finds the run by it). With more: "The waiting run is one of 2 runs
    it may be; the server can't say which." When that isn't known: "The server can't say which run
    it is." A call's line can be written after the pass that found the card's threads, so they are
    searched for once more before the event is made (`answered-elsewhere.mjs`, `searchAgain`; board
    66075dc2), in what the last pass already read: no transcript is read for it.
  - **Once a card, across a restart.** The events' ledger (`server/data/events.json`, `cards`) has
    the hash of the card's id and relay time before the event is stored, so a server stopped
    between the two tells it never rather than twice (twice only if the ledger could not be saved
    before a restart). Entries go after 8 days, past the 7 the chat
    store keeps a card.
  - **Delivered only while that card still waits** (`deliverable`: the chat store has it open,
    timed out on the page, or held since a restart), under the events' 2 hours and kill switch.
  - **Not made is not lost.** With `events-off` there, a cap reached or a store that refused it,
    nothing is held or counted: the next minute offers the card again while it waits.
  - One log line each: `events: one made for the lead: a subagent's card left waiting (abcde,
    Vision, 10 min)`. Tests: `server/test/stuck-card-event.test.mjs`.
- **Not covered:** a card opened while this service was down, or one whose wait's file was
  more than 3 minutes old at the start (above); the hooks before board 9fb32c4d's entries
  name no tool or thread, so with them a wait's tool comes only from the chat's card and
  any tool call in the lead's session ends his wait (a subagent's card still counts, from
  the card itself, since 3af59c93). A prompt answered in Discord or the terminal whose call
  then runs a long time reads as still waiting until the call ends; one answered in JarvisOS
  does not (next).

