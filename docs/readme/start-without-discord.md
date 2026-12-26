### Start Jarvis without Discord (built 2026-12-25, off)

The last row of Switches, for the day the owner leaves Discord: a tap and Face ID make the file that Jarvis's start reads, `~/.local/state/jarvis-os/discord-plugin-off`, which had to be made by hand at the Mac mini. **It restarts nothing.** It counts from his next start, so after the tap the row leads to the Restart Jarvis sheet, which has its own Face ID.

- **The file is the row's whole state.** Not `switches.json`, not config. On is a plain file of the owner's; a link, a folder, a pipe or another user's file is not, and then Jarvis starts with Discord, the row says so, and nothing there is touched. The Discord card reads the same path.
- **Off is never refused while the file is a plain one:** also with Jarvis away, his last start unreadable, or an older release running.
- **On is refused,** before Face ID, again with its answer and once more at the write, when: he is not connected to JarvisOS; `channel-enabled` or `approvals-enabled` in the same folder is not a plain file of the owner's; the server would not take an Allow on a card now (its own answer, the one the chat's cards go by: config's mode, `approvals-off`, and what Jarvis's channel says it delivers); `launch.json` can't be read; or it has no `"discord": true` or `false`. The last means that he has not started on a release that knows the switch: "Not set up on the Mac mini yet".
- **What is only not ready is shown and does not stop it:** backup alerts, the iPhone, the feeds, the fire drill, and [the seven days with every alert sent](discord-what-is-left.md), in the Discord card's words. The row says "Not ready yet: Seven days with every alert sent (day 3 of 7)."; the ask before Face ID says how each stands and "You can turn it on all the same. It is your call.", and calls them ready only when all five are. What can't be read is "can't tell", and so is one that an older server does not send. What he saw goes back with the tap and into what Face ID signs; if it changed since, he is asked again.
- **Before Face ID it says what he can lose:** one of his ways to reach Jarvis when the page is down. The Claude app and a terminal are left. The line that takes the file away and restarts Jarvis stands there with Copy, to be copied somewhere he can reach without the page, since the page may be what is down. It also works when the file is gone already.
- **How it stands** is the file against `launch.json`:

  | File | His last start | The row says |
  |---|---|---|
  | there | without Discord | His last start left Discord out. |
  | there | with it, before the file was made | Not in effect until he restarts. |
  | there | with it, after | His last start kept Discord on all the same. |
  | gone | without Discord | His last start left Discord out. His next one brings it back. |
  | gone | with it | what the switch does |
  | there | not known | can't be read right now |

  It says what his last start did, never that he runs: `launch.json` is written before he is up. While it is on and he is not connected, or no card in JarvisOS can take an Allow, or a restart from the page since then ended without an OK (for half an hour), the row says that and the way back: "Jarvis is not connected to JarvisOS now. To go back, turn this off and restart him." It looks again every 30 seconds while the settings are open. While a restart from the page is going it says none of that and does not look: he is always away then. After a restart without an OK the other way it says to restart him once more. The line for a terminal stands under the row all the time it is on.
- **A file that is there is never written again.** Its time is what "has he started since" is told by.
- **To hide it:** `START_ROW_ON = false` in `server/lib/switches.mjs` and a restart. No page draws it then and no request can name it. A file that was made stays, and counts.
- **Before the Discord plugin is removed** (after the 14 days) the row is hidden that way, and that is live first: turning it off would then start him with a plugin that is gone. Both switch files, `discord-plugin-off` and `discord-feeds-off`, stay where they are through the removal: without the first his next start looks for the plugin, and without the second every post goes to Discord again. They go only once a release that no longer reads them is pinned and he runs on it.
- Its word in [Take me there](take-me-there.md) is `open:start`.
- Code: `server/lib/start-switch.mjs`, the `start` row in `switches.mjs`, `asked` in `switches-routes.mjs`; `web/src/lib/orbit/start-switch.js`, `StartAsk.jsx`, `Switches.jsx`. Tests: `server/test/start-switch.test.mjs`, `web/test/orbit-start-switch.test.js`.
