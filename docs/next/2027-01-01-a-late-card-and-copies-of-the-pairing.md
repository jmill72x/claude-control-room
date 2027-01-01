# A late missed-run card stands until morning, and the pairing files have copies (built 2027-01-01, staged, not committed; needs a restart)

**1. The card** (the first low of the review of [the silent hours](2026-12-31-silent-hours-start-at-eleven.md)). A missed-run card closes 2 hours after its push and is offered once
for each run, so one pushed at 22:30 was gone at 00:30, unseen. When its 2 hours end between 23:00 and 09:00 it stands until 09:00 (`cardUntil`,
`server/lib/heal-missed.mjs`). So a card pushed from 21:00 on is there in the morning, for two hours of the day, as one pushed at 07:00 already was.

- It is worked out from the push's time alone, which the ledger has, so a server that restarts in the night gives the same card the same end and does not
  push it again. By the wall clock, so 09:00 is 09:00 after a clock change.
- It still goes as soon as the job has run. "card open until" on it shows the new time. A card nobody tapped now reads "no tap while the card stood".
- No web build for it: the page shows the time the server says (only a comment of it changed). Re-sends of pushes are as they were.
- **Not changed:** `missed-runs` looks back to shortly before the Mac's last start, so after a second restart of the *Mac* in the night the run is no longer
  in its report and the card does not come back.

**2. The pairing files** (board b623495a). How it works and the way back: [Pairing closed over a lost file](../readme/pairing-copies.md). Choices:

- **The state folder, not `server/data/chat`.** That folder is closed to agents for reading too, but what loses the originals (a clean or a wipe of the data
  folder) would take copies beside them. The state folder is closed for writing, which is what matters for something that will be put back. For reading,
  a copy takes a fixed list of fields: `DEVICE_COPY_FIELDS` and `PASSKEY_COPY_FIELDS`, beside each store's own row. A field that a start needs for the same
  rights has to be put there by hand, and a test holds both lists. **Open:** the agents' sandbox could refuse to read `pair-copies` as well (a setting outside this repo); nothing here needs it open.
- **From the stores' memory, not from the files,** because a file deleted under a running server would be copied as "no passkeys".
- **A damaged or partial copy can't be put back at all,** not even with the words typed: it would leave pairing closed, or the devices without their Face ID.
- **Any later state that lacks a device counts,** not only the newest. After one was brought back on purpose, older copies still ask: a question too many, never one too few.
- **The passkeys file that is there now speaks only if a start would accept it.** An emptied one, the very fault, would otherwise read as "all taken off".
- **No order from the clock:** the copies are numbered.
- **Held against the disk each time,** not against memory, so a newest copy that went is made again. The one exception is a copy this run wrote that does not
  read: it is not made twice, or a failing disk would push the good older ones out. The next real change or start replaces it.
- **The devices go aside first and come back last,** so that every stop in between is a closed start by the files alone. One gap is left: with `passkeys.json`
  lost *and* the note gone, both files are missing for the moment between two renames.

**Known, not done** (two lows of the review): a server that is just starting has read the files but does not listen yet, so `put-back` can take it for not
running (it asks again right before the write and after it); and a drill in a real terminal, once it is live.

**Not tried:** the command in a real terminal (the sandbox gives none; the tests only make it believe it has one), and the two `launchctl` lines.

**After the restart:** the log says `pairing: copy 1 kept (…)`, and `bin/pair-copies` lists it. Until then there is no copy.
