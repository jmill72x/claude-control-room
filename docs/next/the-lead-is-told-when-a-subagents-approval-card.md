## 150. The lead is told when a subagent's approval card has waited 10 minutes (board 8057522c; built 2026-12-22, merged as main 732abbe; server only, a restart takes it live, no web build)

How it works: README, "Approval cards left waiting" ("The lead is told of a subagent's card").

**Why.** On 2026-12-22 a run of the lead's sat on one card from 02:44 to 03:37 while he told the owner
it was working. The card was a wait here all along (`approvalWaitsNow`), and the log said so at each
of his Stops. But the waits went only to the devices, the page, the answer watch's file and the idle
wake-up, which two live builds held.

**Built.** `stuckCards` (`lib/approval-wait.mjs`) picks the due cards from the merged waits in the
reminders' own minute timer; `cards` (`lib/events.mjs`) makes one event of each. Source `card`, type
`heads-up`.

**Choices**

- **Type `heads-up`, not a new name.** The released channel shows a name it doesn't know as
  `event="unknown"`, so this needs no channel release. The source tells it from the proactive check's.
- **Its own caps:** the 6 an hour every source has, and 24 a day outside the shared 30. In the 30, a
  bad night of job failures could use up its place, and the other way round.
- **One event a card, never coalesced,** so each is delivered or dropped by its own card's state.
- **Made now or offered again.** The kill switch, a cap or a store error holds and counts nothing: the
  card is still there next minute.
- **The card goes in the ledger before the event is stored.** A server killed between the two (a few
  ms) tells it never. The other order would tell it twice. It can still be told twice when the ledger
  can't be saved (a full disk: `save` logs it and goes on) and the server then restarts while the card
  waits.
- **A card that may be the lead's own makes none** (a call of the same tool of his was open beside it),
  until his call has its result.

**Left**

- **An Allow given in Discord or at the terminal still looks like a waiting card until the call ends,**
  so the event goes while the run works once the wait and the run time together pass 10 minutes (a
  card allowed at 9 minutes needs a call of only one). The words say so. The lead should
  look at the run before he stops it. An answer on the page is known at once.
- A card no sessions pass could put on a thread, or one in a session not the lead's, makes none.
- After a restart of this server, a card comes back only when `chat.channelServer` lets the hello be
  checked (§59); one that does not come back is no wait here, so it makes none either.
- What the lead does on a `card` event is his own style's rule, in his repo.
- **Going back to a build before this one:** it doesn't know the ledger's `card-waiting` entries, so it
  counts them toward the 30 a day the other sources share, for up to a day after the last one (24 at
  most). Nothing needs a fix by hand: they age out.

**Checked.** Server 3,277 tests (15 new, `test/stuck-card-event.test.mjs`), the same 81 failing by name
as §149's tree (the sandbox refuses Unix sockets, `ps` and the like); web 638/638, nothing there
changed. The new file also in `TZ=Asia/Tokyo`. Mutants: 44 of 44. The real `server.mjs` on scratch
everything, with an invented channel and transcripts: three cards, the lead's own, one answered at 8.5
minutes and one left; one event, 11 minutes in (the timer is each minute), at night, and none in the
two minutes after a restart. That restart did not bring the card back (above), so a card that does come
back and is not told twice is the test's alone. **Not checked:** the live server, the released channel,
the lead's session taking the event.

