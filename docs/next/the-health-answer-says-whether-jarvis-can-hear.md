## 190. The health answer says whether Jarvis can hear (build 0 of retiring Discord; built 2026-12-23 over 47be1e3 with §184 to §186 and §188, not committed; server only, so a restart)

What it answers, to whom, and when it turns false: README, "It also says whether Jarvis can hear".

**Why.** Jarvis's own checks ask the Discord plugin whether he hears. With Discord gone they ask this. The reader is `LINE_PROBE` in jarvis's `bin/jarvis-start`, held to its `tests/fixtures/hears-cases.json`; the four cases this server can give are copied in `test/channel-health.test.mjs`, which also compares them with jarvis's table where `~/Projects/jarvis` has it.

**Choices**

- **Not the page's `channelConnected`.** That one stays true for a channel that beats with no stream open, and such a channel hears nothing. The page's own word is unchanged.
- **No grace for a short gap.** A stream that is reconnecting reads false. The brief asked for "open now", and `since` says how long.
- **"Can't say" is `null`, not false,** when the chat is off or did not start: false means deaf to the reader, and restarting Jarvis would not mend the server.
- **Local is a loopback Host and no proxy header.** Serve's requests come from 127.0.0.1 too, so the address says nothing.
- **A heartbeat running out is no event,** so `since` is dated back to the 45 seconds, however late somebody asks.

**Left**

- After a restart of this server it reads false until the channel's next try (1 to 38 seconds). A reader that acts on one false would call a working Jarvis deaf then. The watch's two misses in a row cover it; `jarvis-start`'s restart gate and `jarvis-recover` ask once. Theirs to settle, with a second look or `since`.
- A program on this machine that adds no proxy header and writes a loopback Host for an outsider is answered as local. It would learn this one line.

**To take it out:** revert the commit, restart. The reader then says "does not say", which it never counts as deaf.

**Checked.** Server 3,874 tests (16 new), 81 failing in the sandbox, the same names as on the base. 27 deliberate breakages, each caught by a test, one of them only after a test was made stricter. A real process killed with its stream open reads false at once. The copied cases match jarvis's table as staged in its worktree. The web is untouched.
**Not checked:** the real `server.mjs` on a scratch port (its three lines are held by a source test), the real channel, and `LINE_PROBE` itself against this server.

