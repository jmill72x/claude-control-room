# At night an alert that can wait makes no sound (board 6587f2c9; built 2026-12-30, staged, not committed; needs a restart, and a web build for the sentence in Chat's settings)

What it does, and what iOS allows with the sources: `docs/readme/a-quiet-night.md`.

**Choices**

- **Silent at once, not held until 07:00.** Holding was the way out if iOS had no silent notification. It has one, so there is no queue, no file and nothing to send again after a restart.
- **The night of `night-card.mjs` (23:00 to 07:00),** not the quiet hours of `events.mjs`, which begin at 22:00: at 22:30 he may still be up.
- **The sender's word alone decides.** Nothing reads an alert's title, and any doubt sounds.
- **A constant, no Switches row and no config key.** One line to turn it back, as for the list of landings.

**Left**

- Not heard on a real iPhone or iPad: no sound, no buzz, also on a paired Apple Watch. If it does sound, set the constant to false and build the queue until 07:00.
- The screen may light for a moment. A web app can't prevent that.
- While no phone is counted, a project's alert also goes by ntfy, which rings by its own rules.
