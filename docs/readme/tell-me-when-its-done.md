### Tell me when it's done: a bell on a run, a board item or the update (built 2026-12-24, on whenever the chat is)

**Tell me when it's done** stands on a running agent's row (Overview, Now), on an open board item's card and on the update card in Needs you. One tap, "You'll be
told." and **Undo**; when that thing ends, every device that takes notifications gets one, and the bell is gone.

- **A run** (a roster agent's; never the lead's own, nor a helper's) is over when its transcript says so, a minute after its last word: `runState` in
  `server/lib/live-agents.mjs`. "Quill's run ended after 42 min." says that it ended, not that it went well, and a stopped run reads the same. "Ended with trouble" is said only
  when the last thing in it is a failed API call. One silent for 15 minutes "went quiet after 42 min, with no final answer", never while an approval card may be what it waits on, nor
  while the command allowed on one still runs. A run that a usage limit stops "ended with trouble", and that uses up its bell: if the lead resumes the same run after the reset, tap a new one.
- **A board item** ends in Done, seen at each save and once a minute. Opened again later, it is still told once. One that is deleted or archived first says nothing; its bell goes after the 7 days
  (put back from a copy of the board, the item has its bell again). A tap on the notification opens the item.
- **The update** ends with the next restart of this server: "JarvisOS is updated: the new version is running.", or "ended with trouble" when the restart's own check says so. Tapped, by the night's yes, or
  by hand when that brought a new commit live. A trouble one also gives its usual alert.
- **Once:** the end is on disk when it is seen and the bell goes right after its push, so a restart neither loses one nor tells one twice, and what ended while the server was down is told at
  its start. Only a stop in the moment a push is on its way sends it again, under the same tag, in the first one's place.
- **At night** (22:00 to 07:00, the server's quiet hours) an end is kept and told at 07:00. Until then Undo still takes it back.
- **At most 20** wait at a time, each for 7 days, then it goes without a word. The 21st tap says so. A tap is refused, with the reason, when the thing is over already or no device takes notifications.
- **The notification** has fixed words with a roster name and a length of time at most (`bellWords`; `payloadFor` sends a fixed line for anything else). No title, brief or commit, in it or in the log. The item's
  id is in its address, which the push service sees encrypted only. Its tag is `jos-bell-<16 hex>`; it sets no badge, has normal urgency and is kept 6 hours for a device that is off. "The device in your hand first"
  is for approval cards alone, so this goes to all.
- **It is told to nobody else:** not the lead, no feed, no other rule reads it, and it approves and starts nothing.
- `GET` and `POST /api/tell-when` (`server/lib/tell-when-routes.mjs`; `{ kind, ref, on }`) have Remind me's guards: a paired device with the owner's login, the page's own origin, 512 bytes, no
  Shortcut key. The file is `server/data/tell-when.json` (0600, gitignored): what each bell is on, when it was set, how it ended. One that can't be read whole is set aside as `tell-when.json.damaged`, and every whole bell is kept.
- Code: `server/lib/tell-when.mjs`, `bell` in `server/lib/chat-push.mjs`, `web/src/lib/orbit/tell-when.js`, `web/src/orbit/Bell.jsx`, `useTellWhen.js`, the push part of `web/public/sw.js`. Tests:
  `server/test/tell-when.test.mjs`, `web/test/orbit-tell-when.test.js`, `orbit-push.test.js`.

