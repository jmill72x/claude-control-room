### Project alerts (board 9d5a7f83; built 2026-12-21)

The push for a job in another project on this machine, once its alert is in the Feed
(`server/lib/project-alerts.mjs`; tested by `server/test/project-alerts.test.mjs`). The only
caller is the Jarvis repo's `bin/job-alert`, whose `docs/job-alerts.md` is the contract. It
sends its own ntfy unless `devices.reached` is 1 or more, so every doubt here answers 0.

- **The call:** `POST /api/ingest/project-alert` on the ingest socket, with a local alert's
  guards (JSON only, no proxy header), at most 1 KB, and exactly these five fields:

  | Field | Must be |
  |---|---|
  | `source` | A `key` in config's `roster.agents`, as loaded at start. The first, the lead, is refused: his alerts are local alerts |
  | `title` | 1 to 80 letters, spaces and `',()`, starting with a letter |
  | `severity` | `info`, `warning` or `critical` |
  | `ref` | 16 lower-case hex digits, a hash of the alert's exact words |
  | `feed` | `true` when the Feed has the whole text |

  Anything else is a 400 that names the field and never what was in it.
- **The answer** is 200 for every well-formed request, within 15 s: `{ "ok": true, "push",
  "devices": { "tried", "reached" } }`. `push` is `on` (it went; `reached` may be 0),
  `pending` (still going), `capped`, `killed`, `off` or `failed`; all but `on` count 0.
- **Counted devices.** The push goes to every paired device, but `tried` and `reached` count
  only the ones that are counted: the one iPhone whose owner tapped **Count this iPhone** in Chat's
  settings, with Face ID ("Backup alerts, set up from the phone"), and any id listed in config's
  `push.countedDevices`. **Count the owner's phone and nothing else, never his iPad:** one
  counted device is enough for `reached`, so an iPad at home would hold back the ntfy while the
  phone got nothing. **With none counted the count is always 0** and the caller's ntfy always
  goes too. A device paired again has a new id, so it must be counted again. The page's count
  works at once; the list is read at start (`bin/chat-pair --devices` shows the ids, which open
  nothing), and an id in it stays counted whatever is tapped: the page says that it comes from a
  setting on the Mac mini. The start line says how many
  match, and with the phone alone counted it reads `push: 1 of 2 devices with notifications on
  are counted (Count this iPhone, or push.countedDevices)`.
- **Duplicates,** by source and ref, for 10 minutes from the push: `"duplicate": true` with
  that push's own answer and no second push; `pending` while it is still going. A push no
  device took is no duplicate and is tried again. Nor is a `warning` or `critical` one after an `info` one with the
  same words, since that one may have made no sound: it is pushed, and takes the first one's place on the lock screen.
- **Limits** of its own, in memory, in rolling windows: 6 an hour and 15 a day for a source, 10
  and 30 for all of them. The last 2, 4, 3 and 6 of those are kept for `critical`, which may
  use every slot. Only a push still going, or one a device took, uses a slot; one with
  no answer after 2 minutes has hung and uses none, unless a device took it after all. The checks run
  in this order: the kill file, a duplicate, the limits.
- **The push:** `<agent's name>: <title>`, then `Details are in the Feed tab in JarvisOS.` or
  `Its details are not all in the Feed. Ask Jarvis for the rest.` Urgent unless `info`, which at
  night makes [no sound](a-quiet-night.md); at any hour, kept 6 hours for a phone that is away. No Topic and a tag of its own, so no alert takes
  another's place; a tap opens the Feed, at [that very post](a-tap-opens-the-post.md) when `feed` is true.
- **The kill file** is the local alerts': `local-alerts-off` stops both, checked on every post.
- **Not kept or shown:** no strip, Needs you, ack, re-send or event, and nothing on disk. The
  log has the source, the severity, the word and the counts, never the title or the ref; what
  sent nothing is logged at most once a minute for each source, severity and word.

