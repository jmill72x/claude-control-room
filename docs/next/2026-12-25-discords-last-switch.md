# Discord's last switch (built 2026-12-25; on main as 6046cf6, its review round staged on that; needs a restart and a web build, in either order)

A row in Switches, "Start Jarvis without Discord", off: a tap and Face ID make or take away the file that Jarvis's start reads. How it works is in [the README's section](../readme/start-without-discord.md).

**Until a Jarvis release knows the switch,** the row says "Not set up on the Mac mini yet" and has no button. It opens by itself once a start of his has written `"discord": true` or `false` in `launch.json`.

**Choices**

- **On has gates, off has none.** Backup alerts, the iPhone, the feeds and the drill are shown and are his call, as on the row that moves the feeds. What would leave him with no way to Jarvis at all refuses.
- **The row restarts nothing,** and leads to the sheet that does. Two Face IDs for two things.
- **The state is worked out by the row itself,** not by the Discord card's `switchOf`: that says "none" as soon as the file is gone, also while he still runs without Discord.
- **No reload by the clock:** the row is read when Chat's settings open, after a change and when a restart from the page ends.

**The review's round** (Ultron: GO, 2 medium and 4 low; the mediums before the row is first turned on)

- The row says what his last start did, not that he runs, and speaks up while he is not connected or after a restart that did not go through, with the way back.
- On is refused while the server would not take an Allow. That is the server's own answer (`approvals.status().mode`), not another reading of flags. The two flag files are still looked at, since his next start reads them.
- The terminal line has `rm -f` and stands under the row while it is on. A failure reads "the last restart". The Discord card says "made again" when the switch went off and on over a start that had left Discord out. The two readings behind `GET /api/switches` run side by side.
- Its word in "Take me there" is in: `open:start`.

**Left**

- `approvals-allow` taken away since his last start is not seen: the server goes by what his channel said when it connected.
- After a rollback to an older release `launch.json` can still say what the newer one wrote. On is then offered, and the older start does not read the file: Discord stays on, and the Discord card says so after that start.
- Escape on a Mac's keyboard closes the restart's sheet and the settings under it together.

**If this has to come out:** `START_ROW_ON = false` in `server/lib/switches.mjs` and a restart. Look first whether the file is there: it counts without the row too.

**Checked,** both rounds. Web suite: all 1,833 pass, in New York and in Tokyo time. Server suite: the known sandbox failures of the base, by name, and no other. Deliberate breakages: 56 of 57 caught, then 27 of 27 (the one left takes away the first of two looks for something odd in the file's place; the second gives the same refusal). A headless Chrome over the real store, module and routes in temp folders, with a stand-in Face ID and a stand-in restart status, at 390 and 820 px, light and dark: off, the ask, refused with Jarvis away and with no Allow, on, the restart's sheet over the settings, NOT OK, started without Discord and gone, as set, the button of `open:start`, off again with nothing readable, not set up, something odd in the file's place, a device that may not approve; size, contrast, nothing sideways.

**Not checked:** a real iPhone, iPad or Face ID; the real `server.mjs` on a scratch port (its wiring is held by source tests); a start of Jarvis that reads the file; a real restart from the sheet. Nothing was made or touched in the real state folder.
