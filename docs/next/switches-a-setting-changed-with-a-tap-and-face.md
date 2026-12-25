## 189. Switches: a setting changed with a tap and Face ID ("single pane" build 32; built 2026-12-23 over 47be1e3 with §184 to §186 and §188, not committed; server and page, so a restart and a web build, in either order: the section shows once both are in. No Jarvis release)

How it works, and the rule for a build that adds a feature that starts off: README, "Switches".

**Why.** Every new setting was a command Jeff pastes at the mini and a restart. Four of them are now sentences in Chat's settings, each changed with a tap and Face ID, at once. One is the step that moves the feeds off Discord (his decision of 12-21), until now a `touch` in a terminal.

**What he sees,** in Chat's settings under "If JarvisOS is down": **Switches**, "A tap and Face ID changes one of these at once. Nothing restarts.", then four lines with the state in bold, where it comes from ("As the Mac mini is set up. Not changed from here yet." / "Changed with Face ID on iPhone, Wed, Dec 23, 5:02 PM." / "Set at the Mac mini, not from here."), and the other choices as buttons: "Change to: always", "Turn it on", "Pause it", "Move them off Discord…", "Send them to Discord again". After a change: "Done: Question of the day is now "paused". It counts from now."

**The file the pinned Jarvis reads** (release worktree at 1fe7b0a, `jarvis/discord_post.py`, read only). The Discord row makes and removes exactly this file, and reads it by the same rule (`readDiscordSwitch`, unchanged):

On when the path is a regular file of this user; a link, a folder, a fifo, anything else or another user's file reads as off.

So "JarvisOS only" is `open(path, 'wx', 0o600)`: an empty regular file of this user, never over something that is there. "Discord and JarvisOS" is an `unlink`, only while the path reads as that plain file. A link, a folder or another user's file there is left alone and refused in words (409). A test reads line 106 of the release when it is on the machine and holds it equal to `DISCORD_SWITCH_PATH`.

**Choices**

- **The store is the fence's folder.** `~/.local/state/jarvis-os/switches.json`, beside the Discord switch's file and under the same deny for agents (`Edit(~/.local/state/jarvis-os/**)`). The server writes it; nothing else should. It holds a row's value, when and the device's name, nothing more.
- **Face ID names the change.** The step-up purpose is `switch:<row>:<from>><to>`, plus `:<what he was shown as not ready>` for the move off Discord. An answer made for one change can't make another, and is used once (`stepup.mjs`, unchanged).
- **Not ready does not block.** Backup alerts untested or no iPhone counted are shown, and the button then reads "Move them anyway". The server refuses a tap that does not carry the very list it would show now. It is his decision of 12-21; a hard gate would be one line (`asked` in `switches-routes.mjs`) if he wants it.
- **The Discord row tells twice.** Its Feed line, and the switch watch's own alert ("Discord switched off", high priority) with the lead's event, now at once instead of within a minute. The watch's alert is left as it is: it is also what tells of a file made any other way.
- **"An iPhone is counted", not "this iPhone".** The row can be flipped from the iPad, so the check is whether any paired iPhone counts.
- **Re-sends:** the ledger is now made whenever push is on, and asks its switch at every note and pass. Switched off, it notes nothing and forgets what was waiting. With config off and the row on, all three kinds are re-sent (config's `kinds` only counts when config says on).
- **Question of the day** still needs `storyQuestion.queue` in config: a path, which a row may never hold. Until then the row says "Not set up on the Mac mini yet, so it can't be changed from here." With it, "paused" takes the card and its notification away; the queue is untouched.
- **The Feed line has no name of the owner** (the repo is public): "Switched with Face ID on iPhone, 2:10 pm. Question of the day: paused (it was: on)."
- **Try it once:** no row added. The list is at its eight, all from 12-23, and which one leaves is not this build's call.

**Differences from the plan**

- **The lead's event exists for the Discord row only** (the switch watch's `discord` event, asked for at once instead of at its next minute). For the other three rows nothing is made: only `lib/events.mjs` may store an event (`test/bundle-source.test.mjs`), and that file was build 31's during this build. The words are written and tested (`switchEventText`), and the route has the place (`event`). To finish: a `switches` maker in `events.mjs` with its own cap, handed in at `createSwitchRoutes` in `server.mjs`. Until then the lead learns of those from the Feed line.
- `stepup.mjs`, `story-question.mjs` and `discord-switch.mjs` needed no change.
- The plan's Feed words ("Jeff switched … on (iPhone, 2:10 PM)") became the line above.

**To take it out:** revert the commit, restart, build. `switches.json` then does nothing, and config counts again: so before reverting, put any row he changed into `server/config.json`, or it silently goes back. The Discord file stays as it is, and is made or removed by hand as before. **To undo one switch:** tap it back. **To undo all:** remove `switches.json` at the mini.

**Checked.** Web 1,222/1,222 (7 new; also in Tokyo's time zone). Server 3,882 tests (24 new), 81 failing in the sandbox in both time zones, none in a file this build touches (feed, pair-files, passkey-asks, revoke-unwritten, devices-forget and a few singles). 97 deliberate breakages (72 server, 25 page) over a fresh copy: 95 caught. The two that survive are each behind a second check that gives the same refusal (a failed save is also caught by the read-back after it; something odd at the Discord path by the read after the change). Headless Chrome with an iPhone's and an iPad's user agent over the real store and routes in temp folders, with a stand-in Face ID: 390, 820 and 1440 px, light and dark; every kind of row flipped and flipped back, the move off Discord with a not-ready list that changes under the page, Face ID cancelled and refused, a row another device changed, a broken store, files made by hand, a device that may not approve, an approver with no Face ID; everything fits, buttons 44 px, contrast 4.5, no script error. Lint and the secret scan clean.

**Not checked:** a real iPhone, iPad or Face ID (the page check uses a stand-in; the signature check is the server tests' software passkey). The real `server.mjs` was not started on a scratch port, so its wiring is held by source tests alone. No real switch was flipped and nothing was made or removed in `~/.local/state/jarvis-os`. That the fence refuses an agent's write to `switches.json` was not tried (it could raise a card); the folder's deny rule is what the claim rests on, as for the Discord switch's file. The 81 names were not diffed against a run of the base. The overlap check was the offline one, over the board's file and never :8322: ten shared runs of five words, all from the night row's own sentence or plain phrases. `board-overlap.mjs` is still to run before landing.

