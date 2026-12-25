## 188. Try it once: each new thing on his own device ("single pane" build 35; built 2026-12-23 over 47be1e3 with §184 to §186, not committed; server and page, so a restart and a web build, in either order: the line shows once both are in)

How it works, and the rule for a build that adds something new: README, "Try it once".

**Why.** Each build of 12-22 and 12-23 left a "please try this on your iPhone" behind, as a message or a board request that Jeff has to remember.

**The first rows,** all since 12-23, in groups of three: Check this iPhone, Find, Remind me; Speak an answer, Listen, When JarvisOS can't be reached; Send to Jarvis, Stepping out. The board items behind them are the `asks` in `tried-text.mjs`; Stepping out has none. The iPad has six, without the two that are about the iPhone. **Left out:** what a test here already proves (all that only moves words or cards on the page), and what has a set-up tap of its own (backup alerts).

**Choices**

- **Folded, and never filled up again.** One line until he opens it. Answered rows stay, with Undo, until he leaves; the next three come on a later visit.
- **Something's off is Ask Jarvis, not a box on the row.** His words need the draft, the photos, the retry and the line for the lead, which are all there. So the row has no text box, and a reload waits for his words as for any draft.
- **By kind of device, not by pairing.** Pairing again would otherwise bring all eight back.
- **Hide and Undo are not in the plan.** "One tap hides a row for good" needed a tap that says nothing about whether it works, and a wrong tap for good needed a way back.
- **Gathered for two minutes,** so three taps are one event, and Undo has time.
- **The ledger's name is `device-try`.** The word before the dash keeps other programs from posting under it, and it is left out of the day's 30 in `counts`. The first version was in it; a test caught that.
- **No row for the Mac:** its browser is the engine the headless checks run in. The store takes a Mac.

**Left**

- **The lead needs a rule for the event.** An event alone justifies no write, so on a Worked he may say what he would close, and Jeff's word or a standing rule closes the board item. That rule is in Jarvis's files, not here.
- A row on the page's list and not on the server's shows nowhere, and the other way round. Seen by a test, not at run time.
- A server stopped between the event and its note in the file tells the lead a second time.
- Sending the photo itself from another app leaves a line in the server's log; whether it went well for each of the three kinds is read there.

**To take it out:** revert the commit, restart, build. `data/tried.json` stays and does nothing. A message sent by Something's off then reaches the older server's lead as one "about something that can't be told", which approves nothing (tried with the base's own code).

**Checked.** Web 1,202/1,202 (10 new; also in Tokyo's time zone). Server 3,858 tests (18 new), 81 failing in the sandbox, the same names as on the base. 81 deliberate breakages, each caught by a test. Headless Chrome with an iPhone's and an iPad's user agent over the real store, route, references and send (`check-try.mjs`), at 320, 390, 820 and 1440 px, light and dark: the fold, each button, a triple tap, the next visit, Undo, Hide on the second device, his words sent and named again after a reload, a restart of the store, every Show me, a Mac, a Safari tab, an unpaired device, a server from before, and a tap that fails.
**Not checked:** a real iPhone or iPad, and the real `server.mjs` on a scratch port: the fence refused to copy the kit's stand-in for `security`, so its wiring is checked by a source test alone.

