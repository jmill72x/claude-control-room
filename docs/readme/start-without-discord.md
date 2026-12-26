### Start Jarvis without Discord (built 2026-12-25, off)

The last row of Switches, for the day the owner leaves Discord: a tap and Face ID make the file that Jarvis's start reads, `~/.local/state/jarvis-os/discord-plugin-off`, which had to be made by hand at the Mac mini. **It restarts nothing.** It counts from his next start, so after the tap the row leads to the Restart Jarvis sheet, which has its own Face ID.

- **The file is the row's whole state.** Not `switches.json`, not config. On is a plain file of the owner's; a link, a folder, a pipe or another user's file is not, and then Jarvis starts with Discord, the row says so, and nothing there is touched. The Discord card reads the same path.
- **Off is never refused while the file is a plain one:** also with Jarvis away, his last start unreadable, or an older release running.
- **On is refused,** before Face ID, again with its answer and once more at the write, when: he is not connected to JarvisOS; `channel-enabled` or `approvals-enabled` in the same folder is not a plain file of the owner's; `launch.json` can't be read; or it has no `"discord": true` or `false`. The last means that he has not started on a release that knows the switch: "Not set up on the Mac mini yet".
- **What is only not ready is shown and does not stop it:** backup alerts, the iPhone, the feeds and the fire drill, in the Discord card's words. What can't be read is "can't tell". What he saw goes back with the tap and into what Face ID signs; if it changed since, he is asked again.
- **Before Face ID it says what he can lose:** one of his ways to reach Jarvis when the page is down. The Claude app and a terminal are left. The line that takes the file away and restarts Jarvis stands there with Copy, since the page may be what is down.
- **How it stands** is the file against `launch.json`:

  | File | His last start | The row says |
  |---|---|---|
  | there | without Discord | Jarvis runs without Discord. |
  | there | with it, before the file was made | Not in effect until he restarts. |
  | there | with it, after | He has started since, and kept Discord on all the same. |
  | gone | without Discord | Jarvis still runs without Discord until he restarts. |
  | gone | with it | what the switch does |
  | there | not known | can't be read right now |

  When a restart from the page ends NOT OK, the row says what that leaves: turn it off again, or the next start takes it; and the other way round.
- **A file that is there is never written again.** Its time is what "has he started since" is told by.
- **To hide it:** `START_ROW_ON = false` in `server/lib/switches.mjs` and a restart. No page draws it then and no request can name it. A file that was made stays, and counts.
- It has no word in "Take me there" yet.
- Code: `server/lib/start-switch.mjs`, the `start` row in `switches.mjs`, `asked` in `switches-routes.mjs`; `web/src/lib/orbit/start-switch.js`, `StartAsk.jsx`, `Switches.jsx`. Tests: `server/test/start-switch.test.mjs`, `web/test/orbit-start-switch.test.js`.
