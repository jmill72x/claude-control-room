# Which of the session's lines ring a device (built 2026-12-26; server only: needs a restart, no web build)

A session at 80% or 95% rings no device any more; a full one does, and so does its return. One key says which:
`limitWarnings.sessionPush`, `full` when nothing is set. The table is in
[Limit warnings](../readme/limit-warnings-a-push-before-a-limit-runs-out.md).

**Choices**

- **Left out before the send, not at it.** An entry that is to ring nobody is `quiet` in place of `devices`, so nothing after it takes
  a push that was never meant for one that failed: no later try, and no alert "that reached no device" in the count.
- **Three ways to a phone, all three shut:** the limit's own push, ntfy, and the device copy that goes while Discord is off.
- **Still told.** The step's key is kept as before, so the feed has it once a window. Going back to `all` in the middle of a window
  does not ring for a step already told.
- **A debt from before the restart is dropped,** or the first start with this would ring for the old rule.
- **`none` also stops the session's back line,** since nothing rang that it could answer. The lead's event for it goes.
- **The projection follows the key too** ("Current session projected to reach …% by reset"), and rings only with `all`. It is another kind of
  alert: without this, ntfy and the device copy would have rung with room left in the session.
- **No line in the log for an odd value:** it rings as `all`, which is noticed.

**Checked:** server 5,130 tests, twelve of them new: 5,049 pass and 81 fail in the agents' sandbox, the same by name as on the commit this is
built on. Web 1,895 of 1,895. The twelve also in two other time zones. 30 deliberate breakages, 29 caught; the last (the look at the
alert's kind) changes nothing, since no other kind's key ends that way. **Not checked:** a real session passing its steps, the real
`server.mjs` with this, and a real phone.
