### Did it come back (built 2026-12-26)

When this server restarts itself for an update and nobody tapped for it (by the owner's yes [for the night](self-healing-loops.md) or [for the day](updates-go-in-by-themselves-by-day.md)), nobody is at the page. Two things let the lead watch over it: he has been told before it goes down, and he can ask which version runs.

**Which version runs.** Asked on this Mac, `GET /api/health` ends with `"server":{"commit":"ab12cd3","startedAt":"2026-12-23T11:59:00.000Z"}` (`server/lib/channel-health.mjs`).

- `commit` is the commit the checkout was on when this process started, seven letters, read once (`git-read`, by loop 3). It never follows the checkout: a landing that is not live yet does not show.
- `startedAt` is when this process started.
- `null` for either means it can't say: git could not be read at the start, or `toPush.gitRead` is not set. The route still answers 200. For the first moment after a start the commit is `null` too.
- **An update is in** once `commit` is the one its line named. The old commit with the old `startedAt` means that it was called off; no answer, that the server is down. That the update is also *well* is what the line "is back … checked" says, not this.
- **Only this Mac gets it.** The route needs no login, and the repo is public, so a commit would tell anyone on the tailnet which later fix is missing here. A request with another Host, or any header a proxy adds, gets `{"ok":true}`, to the byte what it always got.

**No restart before the lead has the line.** The line "the JarvisOS server goes down now and comes back on commit X" is what his watch starts from, and nobody sends it once the server is gone. So a restart by a yes waits up to 5 seconds until his channel has taken that line (`server/lib/restart-line.mjs`), and is called off without it. The line names the time by which it should be back, and the address above for when no second line has come by then.

What each word proves:

| Word | What it proves | Enough? |
| --- | --- | --- |
| made | the line is in the chat's store | no: with no channel it lies there, and the next server never sends it |
| sent | it was written to the channel's stream | no: a channel that hangs has a stream too |
| **taken** | the channel acknowledged that very line, which it does after passing it to the lead's session | **yes, this is what counts** |
| read | the lead acts on it | can't be known here |

A line that went out folded into a summary with others is not taken, since a summary can leave its words out.

**When it can't be told:**

- The update waits, the version from before keeps running, and the card and the Overview's line say "Jarvis could not be told of it first, so nobody would have watched it come back" (or "Jarvis is not connected…"). In `GET /api/loops` that is `day.held`.
- It is tried again ten minutes on, and so on. After a line that was not taken, no new one is made until the channel acknowledges something later, or an hour has passed, so that a channel that hangs does not use up the day's lines. After a second one in a row only the hour counts, for a channel that acknowledges each line too late.
- The owner gets one push after an hour, by either yes, never between 10 PM and 7 AM. By the night's yes, a wait that was still on when the night ended is said in the morning, in place of the card's own push. Another reason that holds the update meanwhile, such as an open card, ends that wait only once the channel is there and the last line was taken. That push counts as the card's own for the commit it was about, so no second one follows, unless it reached nobody.
- **Update now does not wait for the lead.** A tapped update goes in as before, whether he hears of it or not. Only while a try by a yes is under way is a tap refused, since that try has the card: some seconds, or up to two minutes while the page still sends something. The card is back the moment a try is called off.

Tests: `server/test/restart-line.test.mjs`, `server/test/channel-health.test.mjs`, `server/test/heal-timed.test.mjs`. The choices and what was checked: [the build's notes](../next/2026-12-26-did-it-come-back.md).
