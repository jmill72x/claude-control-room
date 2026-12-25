### The usage readings have stopped (board 4a8037e0, 2026-12-21)

On 2026-12-21 a new Claude Code changed `/usage`'s words, the reader threw on every poll,
and the page's numbers stood still for 23 minutes with only a grey line under the rings to
say so. The warnings above are silent then too: they need a current reading. So the reader
failing is an alert of its own.

- **When.** From the second failed poll in a row, so about ten minutes after the last good
  reading. One failure says nothing: the next poll is five minutes on. The cache counts
  the failures since the server started (`server/cache.mjs`; the envelope carries
  `failedRuns` from 2 on), `staleAlert` (`server/lib/usage-gate.mjs`) raises the alert, and
  the usage poll's `thenAfterFailure` (`server/collectors/registry.mjs`) runs a notifier
  pass right after a failed poll, as `then` does after a good one. A reader that hangs
  counts as a failed poll after two minutes, and so does each poll refused while it still
  runs (`server/collectors/usage.mjs`). One more is tried beside it after half an hour. It is never ended, which could cut off a renewal of
  the machine's Claude sign-in ([How often the server starts
  `claude`](../../README.md#how-often-the-server-starts-claude)).
- **What.** Fixed words, no figure and no error text: "Claude usage readings have stopped,
  so the usage numbers can't be trusted until they return. If the usage panel says a claude
  is still running, one more is tried after 30 minutes; if that hangs too, restart the
  JarvisOS server once. If the readings still don't return, the cause needs a look, not
  another restart. Never end a hung claude: that can sign every claude out" (a restart knows
  nothing of the old runs, so each one can leave two more; `NOT_READ_TEXT`,
  key `usage:not-read`, kind `usage-gate`). On the page's alert strip, as a **Usage** card in
  Needs you, and pushed once to the paired devices, ntfy ("Needs attention") and `#pepper`.
  It can't be acknowledged. No push says the readings are back: the page does.
- **Once an outage, under a cap.** The key is kept while the panel can't be read, across a
  restart too, and forgotten at the next good reading. Over a reader that fails and
  recovers again and again, at most one push in two hours and four in 24
  (`mayTellNotRead`, `server/lib/limit-warnings.mjs`; the times are kept as `notRead` in
  `limit-step-state`). One over the cap is put off: it goes when there is room, if the
  readings are still stopped then. A device it missed is tried again as for a limit
  warning, until the readings return.
- **On the Usage panel,** from the first failed poll: "Not updating. Last reading 5:10 PM,
  25 min ago. These numbers may be out of date." in amber above the rings, the reader's
  reason under it, and the rings dimmed. A limit whose reset has passed since shows "—" and
  "reset since the last reading". With no reading since the server started: "No usage
  reading yet. The last check failed." (`usageNote` in `web/src/lib/orbit/overview.js`).
- Tests: `server/test/usage-not-read.test.mjs`, `web/test/orbit-overview.test.js`, and for a
  hung reader `server/test/collectors.test.mjs`.

