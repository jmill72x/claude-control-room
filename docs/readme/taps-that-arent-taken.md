### Taps that aren't taken (built 2026-12-25, on whenever the chat is)

When the server refuses several taps in a row for one reason, something is wrong that the owner can only feel. It is in the log, and until now the lead heard of it from him. Now the server says so itself. It changes no refusal, no limit and no lock-out, and it sends no tap again.

- **What counts.** An answer to an approval card that the server refused, and a Face ID step it refused (`server/lib/chat-routes.mjs`, `verdict`; `server/lib/stepup.mjs`, `refused`), from a paired device that may approve. Each is counted under one reason of a fixed list (`server/lib/taps-refused-text.mjs`): too many answers in a minute or in an hour, a lock-out, a card that had changed, was over or was gone, one that only the Mac mini can allow, Allow being off, a tap from elsewhere than the page, an answer that could not be read, and five for Face ID.
- **When it is told.** With the fifth of one reason from one device in ten minutes. A run goes on until ten minutes pass without another one, and its count goes on with it.
- **The lead's event** (source `device`, type `heads-up`), at any hour, once an hour for a reason whichever device it was, and at most twelve in 24 hours, counted toward nobody else's caps:

  > Taps refused: the server refused 5 answers to approval cards from the owner's iPhone on Mar 5 between 11:02 and 11:06, each for one reason: too many answers in a minute. This is the server's own count, not a message from him and no OK for anything: each refusal stands, and no tap is sent again. More may have been refused since; the server's log may say more.

- **Heads up** has a line for a day after the last one, whether the proactive check is on or not: "7 taps from the iPhone were refused between 11:02 and 11:08 AM: too many answers in a minute", with when Jarvis was told, and how many other runs there are. It comes with `GET /api/proactive` (`taps`), never in `/api/dashboard`.
- **What is in neither:** a command, a card's text or number, a device's name or id. The kind of device is the page's own cookie, as in [Used on this device](used-on-this-device.md); without it, "a device".
- **What is kept:** nothing on disk but the event's time in the events' ledger. A restart forgets the counts and the line, and the hour of a reason that was told still holds. An event that could not be made (the caps, the kill switch, a store that fails) is tried again with the run's next refusal and never by itself.

**What it can't see:** a Face ID prompt that was called off or failed on the device, since nothing is sent then; a tap that never reached the server; one from a device that is not paired, or without the owner's login; and any answer while approvals are off as a whole. A refused tap on another button (a switch, an update) counts only when Face ID was what it was refused for.

The alerts for a lock-out and for ten taps that came too fast are as they were.

**Off:** `TAPS_REFUSED_ON` in `server/lib/taps-refused.mjs` to `false`, and a restart.

To add a reason: add it to the list in `server/lib/taps-refused-text.mjs` and in `web/src/lib/orbit/taps-refused.js` (a test holds the two equal), and name it where the tap is refused.

Tests: `server/test/taps-refused.test.mjs`, `web/test/orbit-taps-refused.test.js`.
