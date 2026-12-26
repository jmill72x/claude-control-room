### Discord: what is left (built 2026-12-25, on whenever the chat is, until Discord is off)

One card on the Overview, above Usage, for as long as Discord is on: "Switching Discord off: 4 of 7 done. Next: the fire drill, 15 minutes on your phone." A tap opens the rows. Each says Done, Not yet or Can't tell, why, and where that was read. **It only reads.** Nothing on it turns Discord off, makes a switch's file or starts a drill.

| Row | Done when | Read from |
|---|---|---|
| Backup alerts | the topic is in the Keychain and a test was answered as arrived | the Keychain, `backup-alerts.json` |
| Your iPhone counts for notifications | a device that counts has notifications on | the list of paired devices |
| Feeds and alerts in JarvisOS only | the feeds' switch is on | `discord-feeds-off` ("The Discord switch", above) |
| Fire drill | the last finished one that passed or failed did pass, at most 14 days ago | the drill's own record |
| Jarvis connected through JarvisOS | he hears over the socket now; the row gives the channel's version | the same reading as `GET /api/health` |
| Every agent's posts arrive in JarvisOS | each agent in `roster.agents` has posted in the Feed, at any time, and one of them in the last 7 days | the Feed, and `retire.json` |
| one for each step in config | every item it names is in the board's Done lane, or in the Done archive | the board |

- **Can't tell is never a tick.** A reading that fails, takes over six seconds, is damaged or is dated in the future is "Can't tell": not in the count, and named in the line when nothing else is left. An item that is on neither the board nor the archive is the same.
- **The fire drill's row is its record:** the day, the result, and whether the backup alert arrived when the answers say so. A practice run is not a pass. Whether a pass is enough is the owner's to say, and the page does not say it. With every row done the line ends "When to switch is yours to say.", but not when config lists no steps or the start's switch is odd or can't be read: then it says that instead.
- **The agents' row shows that posts arrive,** not that each agent was busy. Not yet is an agent who has never posted ("Moss has not posted in JarvisOS yet."), or a Feed that got nothing from any of them for 7 days. One who posts seldom is no reason against it; the row says who has been quiet longest, and since when. A post is an agent's when the Feed's own reader says so (his file, and a line that agrees).
- **Who has posted is kept,** since the Feed leaves old posts out for room: `server/data/retire.json` holds when this server first saw each agent there, 60 agents and 4 KB at most, 0600. It is noted when the card is read, and written only when an agent is new to it. No file is a clean start. One that can't be read as written (cut short, too large, a link, a time or a key that is not one) is said once in the log and begun again, marked `"part": true`: until every agent is in it, one who is missing reads "Can't tell" and never "has not posted". The same goes while a file of the Feed can't be read or old posts are left out.
- **Two buttons,** each only while its row is not done: "Set up backup alerts" and "Start the drill" ("Answer the drill" while the last one waits for answers). Both open Chat's settings at that part, where the real button is.
- **Steps that no program can see** (work of the lead's or of the machine's) come from the board. In `server/config.json`, up to six steps with up to twelve items each, by their full ids:

  ```json
  "retire": { "steps": [{ "name": "The greenhouse runs without the old hose", "items": ["11111111-2222-4333-8444-555555555555"] }] }
  ```

  Without the key the card has the six rows the server reads itself, and says that no steps are listed. A step written wrong is one row that can't be told, and a line in the log. The name is shown as written; no item's title or text is.
- **When Discord is off.** The lead's start has a switch of its own, the file `~/.local/state/jarvis-os/discord-plugin-off`, under the same rule as the feeds' (a plain file of the owner's; a link or a folder does not count). It is made and taken away with Face ID in Switches ([Start Jarvis without Discord](start-without-discord.md)), or by hand. Discord is off once that file is there, a start of his since then says that it left Discord out (`launch.json` is newer and has `"discord": false`), and the feeds' switch is on. The card then says "Discord is off. Jarvis started without it, and the feeds and alerts stay in JarvisOS." for a day, and goes. The time is kept in `retire.json` too, so a restart does not say it again; a switch file made after that time is a new switch day. With the file there and no start since, the card says it waits for his next start, or, when his last start had left Discord out already (the switch turned off and on again), that it was made again. After a start that doesn't say (one from before the field) it says "Discord's switch is made and Jarvis has started since. Check that the bot shows offline.", and after one with `true` that Discord was kept on; the rows stay in both. `launch.json` is read only as a plain file of the owner's that nobody else can write, 1 KB at most. Take the switch file away and the rows are back; a file that can't be read changes nothing.
- **Reading it:** `GET /api/retire`, for a paired device with the owner's login, the Feed's rule. Not in `/api/dashboard`. An answer is shared for ten seconds; the page says "As of 2:05 PM." when its own is over five minutes old.
- **The banner** in the Feed's section says "Discord is off for the feeds since ..." since this build, so that it can't be read as the whole of Discord.
- **To take it out:** `"retire": { "off": true }` and a restart, and the card and the route are gone. In the code it is the `<Retire>` line in `Overview.jsx` and the retire block in `server.mjs`.
- Code: `server/lib/retire.mjs`, `server/lib/retire-routes.mjs`, `results` in `server/lib/drill.mjs`, `web/src/lib/orbit/retire.js`, `web/src/orbit/Retire.jsx`, `retire.css`, `useLandOn.js`. Tests: `server/test/retire.test.mjs`, `web/test/orbit-retire.test.js`.

