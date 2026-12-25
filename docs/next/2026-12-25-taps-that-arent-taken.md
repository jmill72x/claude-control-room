# Taps that aren't taken (built 2026-12-25; needs a restart and a web build)

When the server refuses five taps of one device for one reason within ten minutes, Jarvis gets an event and Heads up gets a line. How it works is in [the README's section](../readme/taps-that-arent-taken.md).

**Lines in shared files:** `chat-routes.mjs` about 14 (a reason's key at each refusal of a verdict, and one line where a device is known), `stepup.mjs` about 16 (a shell around the two Face ID steps), `events.mjs` 33 (a maker, `tapsRefused`, and its two constants), `proactive-routes.mjs` 3, `server.mjs` 7, `headsup.js` 8.

**Choices**

- **Told with the fifth, not when the run is over.** The point is that Jarvis hears before he is asked. The line under Heads up counts on, so it has the whole number.
- **Once an hour for a reason, whichever device.** A second device with the same trouble has the same cause. Its line under Heads up then says when Jarvis was told of the reason.
- **No file of its own.** The hour of a reason is in the events' ledger, under names that begin with `proactive-`, which count toward nobody else's caps. Only the counts and the line go with a restart.
- **A device's kind is learned where a device is known,** in `requireDevice`, because Face ID's store sees an id and never a request. Without the cookie it is "a device".
- **Told after the refusal, never before it.** Nothing here is read by the gate, and one that throws or never answers changes no answer (tested, tap for tap).
- **Events wait for the disk, taps don't.** Each event is written behind the one before it, so on a slow disk the last can come long after its tap was answered. A test waits for the events themselves (`settle` in `taps-refused.test.mjs`), never for a fixed time.
- **Reasons are keys, not the errors' words.** One of the gate's errors can quote a pattern from the config.
- **One pinned test changed on purpose:** the line that makes the Face ID store (`pair-files.test.mjs`) has `onRefused` at its end.

**In the same round**

- **An update is no repair.** "Healed 3 times in 14 days" counted each update of this server that went in by a tap or a yes. The ledger's lines for those have a class of their own (`restart-due`), which the weekly counts left out already; the check now leaves it out too. No loop today writes a repair of this server under another class, so for it the rule is quiet until one does. It holds as before for every job.
- **Six small points of a review:** a limit's count that isn't sure is never "None today."; the words after a Stop that had ended by itself, and after one whose answer was lost; a put-away mark from a clock that is far off is not taken; "not known for sure" for a count that isn't; and two notes without a state that goes stale.

**Left**

- Telling him on the card itself, if the event proves useful.
- After a month with no event, fold it into [the page says when it broke](2026-12-25-the-page-says-when-it-broke.md).

**Not checked:** a real iPhone or iPad, a real Face ID prompt, and the released channel.

**If this has to come out:** `TAPS_REFUSED_ON` to `false` and a restart, or revert the commit. It leaves no file.
