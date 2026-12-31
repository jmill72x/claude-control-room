### Switches: a setting changed with a tap and Face ID (built 2026-12-23, on whenever the chat is)

**Switches** in Chat's settings, under "If JarvisOS is down", is a short list of sentences, each with its state and the other
choices as buttons. A tap and Face ID changes one at once: no command at the Mac mini, no restart. The first rows:

| Row | Choices | Before it is changed here | What asks it |
|---|---|---|---|
| Remind me at night about a waiting card | no, only if I used JarvisOS in the last 30 minutes, always | config's `approvalReminders.night` (`hold`, `awake`, `always`) | each due reminder, and the Now tab's line |
| Send a notification again when I haven't opened it | off, on | config's `repush.enabled` | each push noted and each minute's pass |
| Question of the day | on, paused | on, when config has `storyQuestion` | the card's route and its timer |
| Feeds and alerts | Discord and JarvisOS, JarvisOS only | the Discord switch's own file | the lead's poster and this server's alerts, as before |
| Tell me a card is coming | on, off | on (it has no setting in config) | the one notification before a card ("A tap is coming"), and each mark a page sends |
| Tell the device in my hand first | off, on | off (it has no setting in config) | each approval card's push, and each mark a page sends (next section) |
| Start a release from here | off, on | config's `release.enabled` | the release card, its routes and its pass ("Release from the phone") |
| Tell me when something has waited a day | on, off | on (it has no setting in config) | each look of "Nothing waits a day unseen", every 5 minutes |
| The ready list | off, on | off, whatever config says | each of the list's doors: the call that keeps it, the page's part, the names in the idle wake-up, and each look of its own (every 15 seconds) ("Always something ready") |
| Tell me when few builds are ready | on, off | on (it has no setting in config) | the one notification of "Always something ready", at each look of its list (every 15 seconds); the list itself stays. None while the list is off |
| Answer buttons in Chat | on, off | on (it has no setting in config) | the chat's status, each tap on such a button, and the tap once more as it goes ("Answer here") |
| Start Jarvis without Discord | off, on | the file his start reads; no file is off | his next start, and not at once ([its own section](start-without-discord.md)) |

- **A fixed list in code** (`SWITCH_ROWS` in `server/lib/switches.mjs`, and the page's copy in `web/src/lib/orbit/switches.js`; a test
  holds them equal). A row is never an approval rule, a host, a folder, a path, a user or a limit, and there is no general editor.
  A request names a row and one of its values and nothing else; anything off the list is refused before Face ID is asked for.
- **Only the owner.** Every change takes the owner's login, a paired approver device, the page's own https origin, no Shortcut
  key, and Face ID for a challenge made for that device and that exact change (`switch:<row>:<from>><to>`), used once
  (`lib/stepup.mjs`). A paired cookie with no passkey, such as the Mac mini's own browser, changes nothing. A device that may not
  change them sees the states and no buttons.
- **The store** is `switches.json` in the JarvisOS state folder (`~/.local/state/jarvis-os/`, 0700, which the agent fence guards
  whole, as it does the Discord switch's file). It is read at every use, never at start: that is why no restart is
  needed. Written whole (a temp file, then a rename), 0600.
- **It falls back to config.** No file is the normal state before the first tap. A file that is there and can't be read as this
  server writes it (damaged, over 4 KB, another user's, a link, a second hard link, writable by others) means config for every
  row, with one `switches: switches.json is there, but …` line in the log per spell and a line over the rows on the page. A saved
  value that is not on its row's list means config for that row, and says so. A change made with Face ID then saves the file afresh.
- **A file made by hand reads right:** `{ "v": 1, "set": { "night": { "value": "awake" } } }`. Such a row shows "Set at the Mac
  mini, not from here." To put every row back to config, remove `switches.json` at the Mac mini.
- **Feeds and alerts** is the Discord switch (next section). "JarvisOS only" makes the file `discord-feeds-off` (empty, 0600,
  never over anything that is there) and "Discord and JarvisOS" removes it, and only while it reads as the plain file that
  counts: the same file, read by the same rule, as the lead's poster. Something else at its path is left alone and refused in
  words. A file made or removed by hand shows right, with nobody's name. Before it moves the feeds off Discord the page shows
  one line of what changes ("The feeds and alerts leave Discord and stay in JarvisOS. #jarvis stays.") and what is not ready (no
  proven test of the backup alerts; no iPhone counted), and takes a second tap, **Move them anyway**. The server takes that
  tap only with the very list the page showed. What is not ready does not stop the owner. Switching back is one tap and Face ID.
- **The list is read again** after each act in "If JarvisOS is down" and "Count this iPhone" above it, when the section comes back
  on the screen, when the page does, and before an ask opens (this row's and Start Jarvis without Discord's). An ask whose list is
  new holds its button for 0.7 seconds. An ask stands open only while its row still offers the choice, and closes, with a line
  at its row, when the list could not be read again. A reading gives up after 10 seconds. What a tap was refused for is said at
  its own row (`web/src/lib/orbit/switch-ask.js`).
- **Two devices at once:** a change carries the value the page showed, and one that no longer holds is refused ("This switch
  changed since this page last looked").
- **What a change says:** one line in the Feed ("Switched with Face ID on <device>, 2:10 pm. Question of the day: paused (it
  was: on).") and one log line. A change of Feeds and alerts is also one event for the lead, the switch watch's own (next
  section), asked for at once: data, which approves nothing. The other rows make no event yet: only `lib/events.mjs` may
  store one, and it has no maker for them; their fixed words are ready (`switchEventText`), and the lead reads the Feed line.
- **Unavailable rows.** Question of the day shows "Not set up on the Mac mini yet" until config names its list of questions (a
  path, which a row may never hold); re-sends until notifications are on.

**The rule for a build.** A feature that is off at first comes with a row in Switches, never with a command for the owner to paste.

1. Add the row to `SWITCH_ROWS` (`server/lib/switches.mjs`) and `SWITCH_VIEW` (`web/src/lib/orbit/switches.js`): an id, the
   sentence, and a short list of values with the words for each. Only on and off, or a pick between a few named behaviours.
2. Give `createSwitches` its default from config in `switchDefaults` (`server.mjs`), the one place config's value is read.
3. Ask `switches.get('<id>')` where the feature acts, each time it acts. Never keep the answer.
4. If it can't work in some run (a missing list, push off), say so through `available`.
5. A setting that names a path, a host, a user, an approval rule or a limit stays in config, and is the Mac mini's alone.
6. A folder the feature reads is a default in the code under the home folder, and config may name another at the Mac mini.
   So with rule 1 a built feature never waits for a line of config.

`GET /api/switches`, `POST /api/switches/challenge` and `POST /api/switches/set` (`server/lib/switches-routes.mjs`), never in
`/api/dashboard`. Code: `server/lib/switches.mjs`, `web/src/orbit/Switches.jsx`, `switchesApi.js`.

