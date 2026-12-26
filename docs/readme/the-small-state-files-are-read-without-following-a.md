### The small state files are read without following a link or waiting (2026-12-15)

`server/lib/sent-store.mjs` reads `notified.json`, `needs-you.json`, `proactive.json`,
`put-off.json`, `next-order.json`, `reminders.json`, `tell-when.json`, `waited.json`, `used.json`, `card-count.json`, `tried.json`, `story.json`, `filled.json`, `retire.json`, `reached.json` and `repush.json`, some of them before the server listens (it also writes
`approval-waits.json`, which the server never reads back). A read opens the file
without following a link at the file's own name (a link in a folder above it is followed
as before) and without blocking, and takes only a regular
file within its cap (1 MB; 256 KB for `waited.json`, 128 KB for `used.json` and `reached.json`, 64 KB for `repush.json`, `reminders.json`, `tell-when.json` and `tried.json`, 512 KB for `card-count.json`, 16 KB for `story.json` and `filled.json`, 4 KB for `retire.json`). A link, a FIFO, a folder or an
oversized file reads as empty, like a file that can't be parsed: a FIFO planted under one
of those names used to stop the server from ever coming up. Its own writes replace the
name by rename, so the file it wrote is always a regular one.

