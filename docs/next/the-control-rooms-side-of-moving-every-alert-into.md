## 142. The Control Room's side of moving every alert into JarvisOS: a push route for other projects' alerts, `pushed` on the approval waits, approval and limit pushes kept 6 hours, and Ultron's four lows on §141 (boards 9d5a7f83, d7138927, 6e5e7858, 30c7d80c; built 2026-12-21 on `pepper/alert-route-1221`, off main 7c22d6f; merged as main f2b5be4, live since 22:20 ET on 2026-12-21; the counting waits for the iPhone's id in config, `push.countedDevices`)

The contract is the jarvis repo's `docs/job-alerts.md`, "The Control Room's side". How it works:
README, "Project alerts", and `pushed` under the answer watch.

**What changed.**
- **M1.** An approval, its reminder and re-send, and a limit warning are now kept 6 hours for a
  device that is away, as the alert they can stand in for is. They were kept 1. This has to be
  live before Discord is switched off.
- **`POST /api/ingest/project-alert`,** on the ingest socket only, with its own limits.
- **`pushed`** in `approval-waits.json`: a counted device took a push that was queued while that
  card was open. The file stays version 1.
- **L1.** Approvals switched off, with a notice that reached nobody, are told again at each start.
  **L2.** The start no longer waits for that notice. **L3.** Under the guarded rules a changed
  allowlist is a change, and the notice says so. **L4.** A draft's card says how many hidden
  characters its text has.

**Where it departs from the contract, and why.**
- **Limits and duplicates count a push that any device took,** not only a counted one. Otherwise,
  with no list in config, nothing would ever be a duplicate or use a slot, and one alert retried
  in a loop would ring the phone every time. `reached` still counts only the listed devices, so
  the caller's ntfy goes just the same.
- **The tag is `jos-project-` and a hash of the source and the ref,** not the ref itself, which is
  a hash of the words alone: two agents with the same words would have replaced each other. It has
  the shape the contract gives.

**The device id: the iPhone's only, never the iPad's** (once, and again after the iPhone is paired
again). One counted device is enough to say he was reached, so with the iPad listed too, an iPad
at home would hold back ntfy while the phone in his pocket got nothing (Ultron's 12-21 M1; this
section first said both). Since §183 the owner taps **Count this iPhone** in Chat's settings, and
no terminal is needed. The other way still works: `bin/chat-pair --devices`, and the iPhone's id in
`server/config.json`: `"push": { "subject": "…", "countedDevices": ["<id>"] }`, then a restart.
After the restart the log says `push: 1 of 2 devices with notifications on are counted`, which is
right. Until then it says 0 of 2, every count is 0 and ntfy always goes, which is the safe side.

**Ultron's read (GO, 0H/1M/3L), fixed with §143.** M1 is above. **L1:** a push that hangs held its
slot for a day; after 2 minutes without an answer it stops counting against the limits, and counts
again if a device took it after all. **L3:** a note on file from before `lists` read as if nobody
had ever been told anything, so approvals switched off with a notice that reached nobody were not
told again; now only `lists` is unknown, which is a change.

**Expect once:** the first start with this code sends the approvals notice as a change, since the
last one told has no `lists` field.

**Checked.** Server 3152 tests, 81 failing, all of them among the 82 that
fail on main 7c22d6f (3125 tests; the sandbox-only failures, and one known flake that passed). Web 550/550 in local time and in `TZ=Asia/Tokyo` (7c22d6f: 548). A scratch
web build, and the headless check of the draft cards. Mutants all caught: 73 in the server, 7 in
the page. **Not checked:** a real push to a phone or iPad (the tag, the tap to the Feed, six hours
away), the live socket, the real `bin/job-alert` and `prompt-wait` against it, and `server.mjs`
itself, whose wiring is held by tests that read its source.

**Left to do:** the iPhone's id in config and a restart. Then the jarvis half, then Discord's
switch. **Next:** retire ntfy after its two weeks alongside.

