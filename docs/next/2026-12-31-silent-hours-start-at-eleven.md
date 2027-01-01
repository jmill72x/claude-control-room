# The silent hours start at 11 PM everywhere (built 2026-12-31, staged, not committed; needs a restart and a web build)

There were two nights. An approval card's shorter limit and the soundless alerts began at 23:00; everything else that holds something back began at 22:00. The owner
asked for one, from 11. It still ends at 7 AM.

- **One pair of numbers:** `server/lib/night.mjs`. `events.mjs` (`isQuiet`), `heal-missed.mjs` (`inQuietHours`, which `heal-restart.mjs` asks too) and `night-card.mjs`
  (`isCardNight`, which `quiet-night.mjs` asks) take it from there. It imports nothing, so any module can. `heal.mjs` no longer has hours of its own.
- **The page has the pair once more,** in `web/src/lib/orbit/reminders.js`: it imports nothing from the server. `web/test/orbit-reminders.test.js` compares the two for every
  minute of a day, and `server/test/night.test.mjs` does the same for the server's rules. The Desk's dim screen and the line about Sleep Focus go by it.
- **What now goes between 10 and 11 PM** as by day: reminders about a waiting approval card, second sends of a push nobody opened, the pushes of a missed run, of an
  update that waits and of one that no longer goes in by itself, the bell, "a tap is coming", the ready list's notification, an offer of a bundle, and events that are no failure (a heads-up of the proactive
  check, a limit warning), which wake the lead then and not at 07:00. A card also goes first to the device in the hand until 11, where that is on.
- **Left alone:** the question of the day (until 9 PM), what has waited a day (8 AM to 9 PM), updates by day (7 AM to 11 PM already) and when Before bed shows (8 PM to 2 AM; it
  never was the night's start, and its comment says now how far it lies from it).
- **Older notes and the archive** still say 22:00 for the time they were written in. Three design papers have the new hour beside the old.

**Open:** programs outside this repo have the old hour written out: the channel's notice about a card that refused itself (`cardQuietHours`), the lead's own instructions, and the
limit on how late a board question is asked in Chat. Until they follow, the server's line about a late promise says 23:00 and the lead's instructions 22:00.
