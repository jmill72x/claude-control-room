# Discord's last switch (built 2026-12-25; on main as 6046cf6 and, its review round, eeeb7ed, which need a restart and a web build, in either order; so are three small points on that, page only; two more are staged, page only)

A row in Switches, "Start Jarvis without Discord", off: a tap and Face ID make or take away the file that Jarvis's start reads. How it works is in [the README's section](../readme/start-without-discord.md).

**Until a Jarvis release knows the switch,** the row says "Not set up on the Mac mini yet" and has no button. It opens by itself once a start of his has written `"discord": true` or `false` in `launch.json`.

**Choices**

- **On has gates, off has none.** Backup alerts, the iPhone, the feeds and the drill are shown and are his call, as on the row that moves the feeds. What would leave him with no way to Jarvis at all refuses.
- **The row restarts nothing,** and leads to the sheet that does. Two Face IDs for two things.
- **The state is worked out by the row itself,** not by the Discord card's `switchOf`: that says "none" as soon as the file is gone, also while he still runs without Discord.
- **It is read again by the clock only while it is on:** every 30 seconds with the settings open and in sight, or "not connected now" would stand there after he is back. Not during a change, an ask or a restart from the page. A read that fails says nothing, and of several on their way only the newest counts (`latestReads`), none from before a change. Off, it is read when the settings open, after a change and when a restart from the page ends.
- **While a restart from the page is going the row calls nothing wrong:** he is away for a minute or two in every one, and "turn this off" at that moment would undo what the restart is for. Only that restart is known to the page; during one from a terminal the line can still stand there for a moment.

**The review's round** (Ultron: GO, 2 medium and 4 low; the mediums before the row is first turned on)

- The row says what his last start did, not that he runs, and speaks up while he is not connected or after a restart that did not end OK, with the way back. Since the next round also while no Allow can be given.
- "Did not end OK", not "did not go through": a restart with no verdict may have worked. And "his last start kept Discord on", not "he has started since": what he wrote is written before he is up.
- On is refused while the server would not take an Allow. That is the server's own answer (`approvals.status().mode`), not another reading of flags. The two flag files are still looked at, since his next start reads them.
- The terminal line has `rm -f` and stands under the row while it is on. A failure reads "the last restart". The Discord card says "made again" when the switch went off and on over a start that had left Discord out. The two readings behind `GET /api/switches` run side by side.
- Its word in "Take me there" is in: `open:start`.

**The seven days (2026-12-26, on main as 803fff6, its review's points as fb611ca; a last round is staged, all to be live before the feeds leave Discord)**

- The row and the Discord card go by five things now, not four: the fifth is seven days, from the one the feeds left Discord, with every alert sent. It is shown and does not stop the switch, like the other four; "ready" is said only with all five.
- A day that can't be told is not counted, where the written order of the days lets one pass: stricter, by one day at most each time. An alert that was not sent begins the days anew, critical or not, since the page can't see a script's own ntfy.
- The restart's title says "OK, but not in full" or "OK, but only in the Claude app" for `OK, degraded`.
- Before the plugin is removed: `START_ROW_ON = false`, live, and both switch files stay.
- The review's round: the feeds' switch's own alert was the one critical alert, so that check could not fail. Critical is now only something wrong (`WRONG` in `server/lib/reached.mjs`). One that is held back and goes over an hour late is "sent late" and no miss, unless it is critical. Day 1's numbers begin when the feeds left, a day's own numbers count beside the full list of misses, and the finished row says how many days there are, which did not count and what went by ntfy alone.
- The two rounds after it: the server's own "Jarvis is down" is critical though it is sent at default priority, and so is "Ingest socket off". A script's clear ends its alert for the count too, and so does "Jarvis is back". While the ingest socket is off the count leaves no sign, so those days don't count. The row says when critical ones went by ntfy alone.
- Not done: a release from the page that is stuck has the same fixed title as its end, so it is news to the count. A restart of the server forgets which alert was held, so that one stays a miss though it goes later. The server does not send a held alert again by itself unless it is "Jarvis is down".
- Not done: the page does not know the rest of what must be true on the day (a login that lasts, no run going, his own word that the Claude app will do).

**Left**

- `approvals-allow` taken away since his last start: the server goes by what his channel says in its hello and, by its source, with each heartbeat, so the row should say it within a minute or so. That was read in the code, not tried.
- After a rollback to an older release `launch.json` can still say what the newer one wrote. On is then offered, and the older start does not read the file: Discord stays on, and the Discord card says so after that start.
- Escape on a Mac's keyboard closes the restart's sheet and the settings under it together.

**If this has to come out:** `START_ROW_ON = false` in `server/lib/switches.mjs` and a restart. Look first whether the file is there: it counts without the row too.

**Checked,** both rounds. Web suite: all 1,833 pass, in New York and in Tokyo time. Server suite: the known sandbox failures of the base, by name, and no other. Deliberate breakages: 56 of 57 caught, then 27 of 27 (the one left takes away the first of two looks for something odd in the file's place; the second gives the same refusal). A headless Chrome over the real store, module and routes in temp folders, with a stand-in Face ID and a stand-in restart status, at 390 and 820 px, light and dark: off, the ask, refused with Jarvis away and with no Allow, on, the restart's sheet over the settings, NOT OK, started without Discord and gone, as set, the button of `open:start`, off again with nothing readable, not set up, something odd in the file's place, a device that may not approve; size, contrast, nothing sideways. The last two points in the same page: a restart going with Jarvis away, and an older reading that comes last.

**Not checked:** a real iPhone, iPad or Face ID; the real `server.mjs` on a scratch port (its wiring is held by source tests); a start of Jarvis that reads the file; a real restart from the sheet. Nothing was made or touched in the real state folder.
