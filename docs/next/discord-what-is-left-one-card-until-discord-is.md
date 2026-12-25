## 210. Discord: what is left, one card until Discord is off ("single pane" build 49; built 2026-12-25 on top of §207, §208 and §209, staged, not committed; server and page, so a restart and a web build)

Retiring Discord is a long job in many hands, and no place said how far it is. README "Discord: what is left" has the rows, their rules and the config block.

**What changed**

- **A folded card on the Overview,** above Usage: how many of the rows are done, and the first that is not. A tap opens the rows, each with where it was read.
- **`GET /api/retire`,** paired devices only. One small file is written (`server/data/retire.json`): when Discord was first seen off, and when each agent was first seen in the Feed.
- **The two buttons open Chat's settings at the right part** (`useLandOn.js`). It follows the page while the parts above it load, for four seconds at most, and stops at his first touch.
- **The feeds' banner says "off for the feeds".** It said "Discord is off", which would have stood beside a card that says it is not.

**Choices**

- **Every doubt is "Can't tell".** The count holds only what was read as done.
- **The feeds' switch is not the end.** Discord counts as off only with the start's own switch, a start since that says in `launch.json` that it left Discord out (`"discord": false`), and the feeds' switch. A newer `launch.json` alone shows only that he started: a start that doesn't know the switch would write one too, so the card then asks the owner to look at the bot.
- **The all-clear takes a whole list:** no unread row, steps in config, and nothing odd or unread about the switch.
- **The drill's row says what its record says.** Whether one pass is enough is the owner's to answer. Until he has, no page, test or doc may say that it is.
- **An unanswered drill or a practice run takes no earlier pass away;** a drill that did not pass does.
- **The agents' row asks whether posts arrive, not who was busy.** Each agent once, at any time, and anybody in the last 7 days. It first asked each for a post in 7 days, and one who posts seldom could have held the list short for ever.
- **Who has posted is kept,** because the Feed leaves old posts out. A record that can't be read names nobody as missing until every agent is in it again.
- **No row in "Try it once",** whose list is at its cap of eight, and nothing in Switches: the card changes nothing.

**Open**

- **The owner's answer about the drill.** If he wants more than one, or the backup alert to have arrived, that goes in `drillRow` and in the row's words.
- **Config's steps** are the lead's to name; without them the card shows the six rows.
- **The start has to write the field** (the lead's repo, next). Until then a switch day ends at "Check that the bot shows offline", and the card stays.
- **After the switch day:** the card goes by itself. Take the code out then (the `<Retire>` line, the retire block in `server.mjs`, the files in README's list); `useLandOn.js` can stay.

**Checked.** Server, in two time zones: 4,520 tests, the 81 known sandbox failures and no other. Web 1,477 of 1,477. Deliberate breakages: 93 of 94 caught in the first round, five of them after checks were added; the last changes nothing (it only matters for a map that nothing makes). For the agents' new rule and its record, 52 of 52, two after checks were added; for the start's own word and the all-clear (third round), 29 of 29. The real `server.mjs` on scratch, 36 checks, with a `launch.json` from before the field and after it: every row read, not read and changing while it runs, an agent's proof kept across a restart with his posts gone, a record that can't be read, the route refusing an unpaired device, another login and a write, nothing in `/api/dashboard`, the switch day with its restart, and the way back. Headless at 320, 390 and 1180 px, light and dark, 108 checks: the line, the rows, contrast, 44 px buttons, both buttons landing on their part, off, gone and taken out.

**Not checked:** a real iPhone or iPad, Safari, the live server, a Keychain with a topic in it, and a real switch day.

**To take out:** config's `"retire": { "off": true }` and a restart, or revert the commit, build the page and restart. `server/data/retire.json` can then go.

