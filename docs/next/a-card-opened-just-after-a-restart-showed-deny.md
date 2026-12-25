## 130. A card opened just after a restart showed Deny only: the page kept the start's "deny" status until its next ping; now the change goes to every open page at once, and every Deny-only card is logged with its reason (board 135a8fd5, card phcxd of 2026-12-18; built 2026-12-18 on `pepper/denyonly-card`, off main e9d15bb; staged, not committed; a restart takes it live, no web build)

**What happened.** The Control Room restarted at 03:42:40Z on 12-18 (a launchctl bootout
and bootstrap, allowed from Jeff's iPhone at 03:42:39). It listened at 03:42:41.571; the
channel's hello, `relay is allow`, came at 03:42:43.202. At 03:42:50.192 the lead asked
for a Bash permission: `request phcxd opened with the chat open on Jeff's Mac Mini,
Jeff's iPhone`. The page offered Deny only. The card closed at 03:43:16, answered at the
terminal. No line said why.

**The cause.** The server would have taken an Allow. Live rules are parity with hidden
characters allowed, so the server's reasons for a card are only config's Deny-only
patterns, hidden characters (allowed here), the relay (allow since 03:42:43) and a test
channel (no such event in the log). phcxd was a new card, not one put back after the
restart, and both open pages belong to approvers (the iPhone allowed hbkmw 11 s before
and xojow at 03:44:34; the Mac mini allowed four cards on 12-17). The Deny only came from
the page. The page judges a card partly by the `approvals.mode` of the last status it got
(`web/src/lib/orbit/chat.js`, `permissionView`: `mode` "deny" means Deny only, "approvals
are Deny only for now"). Status goes out when a stream opens and then once per ping, every
20 s. Between the start and the channel's hello the gate's mode is "deny", because the
channel has not yet said it delivers Allow. A page whose stream reconnected in that 1.6 s
window (both reconnect every 3 s while the server is down) kept the "deny" status until its
next ping, up to 20 s later. phcxd opened 7 s after the hello, inside that time. The hello
sent nothing to the open pages. **Inferred, not seen:** no line logs when a stream opens,
so the reconnect times are worked out from the retry interval, not read. Every other way
to Deny only is ruled out by the log. The search for others: phcxd is the only card in the
log that opened within 20 s of a hello. The test "the cause, replayed" rebuilds it from
the routes with the old wiring: the page's own `permissionView` gives Deny only with "approvals are Deny
only for now" on a card the server sent with `canAllow: true`.

**The fix.**
- `lib/approvals.mjs`: `onChange(listener)` hears each change in what a page may offer
  (the mode, the relay, the test cap) as `{ mode, relay, test }`, once per change. A
  heartbeat that repeats the relay tells nothing, and a listener that throws never stops
  the others. The reasons that come from config or the moment are now one string each in
  `MOMENT_REASONS`, with unchanged words.
- `lib/chat-routes.mjs`: on a change (coalesced to one send per tick, so a hello's relay
  and test switch go once) every open page gets the status and then the open cards again,
  in that order, and the log says `chat: the approvals changed (<mode>, relay <relay>):
  the status and N open cards went again to M open pages`. A card the store is still
  writing down is not sent again (its first send goes out as things are then, as for a
  redraw). This covers the restart, and also a relay or test-switch change while a card
  is open. Until now that change reached the page only for cards opened later, and only
  after a ping.
- `lib/deny-only-log.mjs` (new) and `lib/chat-routes.mjs`: each time a card goes out (as
  it opened, drawn again, sent again after the approvals changed, or to a page whose
  stream opened) and an open page will show it Deny only, one line names the pages and
  the reasons, grouped: `chat: request <id> goes out Deny only (as it opened) on <name>:
  <reason>; <reason> | <name>: <reason>`. With no page open, the server's own reasons go
  `on any page (none had the chat open)`. The reasons are fixed words: the relay's (not
  said, Deny only), test mode, Deny only by config or the kill file, a config pattern,
  hidden characters, the ingest socket off, the exact command lost in a restart or not
  usable, a block window, a flood, "the page's own rules for what it asks (guarded)" for
  any other guarded reason, and three that come from the page: "the page's last status
  said approvals are Deny only", "the page's last status had a Deny-only window running"
  and "the device has no approver mark". No request text reaches the line. Each stream
  keeps the approvals part of the last status it was sent, so the line describes what that
  page shows. A test runs the line's rule against the page's own `permissionView` over 192
  mixes, and the two agree on every one.
- Nothing under `web/` changed. The page already redraws a card from a status or a card
  event.

**What the new lines will show.** A device with no approver mark that has the chat open
gets a line for each card. The iPhone and the Mac mini hold the mark (both allowed cards
this week); the iPad's mark was not checked (its 12-11 ask is in the log, its outcome is
not read here). After the next restart the log should show `the approvals changed (on,
relay allow): the status went again to N open pages` about a second after `relay is allow`.

**Tests.** Server: 2940 tests in each TZ (local and Tokyo, umask 077), and the same 72
sandbox failures by name as e9d15bb's 2933. Web: 472/472, as on e9d15bb. New file
`deny-only-restart.test.mjs` (7 tests): the gate's change notes; the fixed words, with
no request text; the log rule equal to the page's rule over every mix; the 12-18 restart
through the real routes (a stream that opened before the hello gets "on" at the hello, and
a card 10 s later offers Allow on the page); the cause replayed with the old wiring; a
relay change by heartbeat sending an open card again with Allow, status first; and each
Deny-only line (no mark, a pattern without its text, drawn again, a stream that opens on
the cards, no page open). Two existing tests now expect the new behaviour: chat.test's
permission event comes twice (Deny only, then Allow at the heartbeat's relay), and
approvals.test's "which devices had the chat open" sees the Deny-only line after the
opening line. Mutation: 31 single changes plus 2 baselines, all 31 caught. They cover no
tell on relay or test, never or always telling, each part of the snapshot, a throwing
listener, unsubscribe, the routes not wired, no status, no cards, cards before status, a
card still being written sent again, the status not kept per stream, each of the four
lines and the summary dropped, every device an approver, the coalescing flag stuck, and
each of the log's rules, mappings, groups and the closed-card case.

**Go-live:** C&P this branch, then restart the Control Room (Jeff, or Vision's runbook).
No web build and no config. **Not verified:** a real restart with a page open, and the
lines in the live log.

**Left for later (ideas, not built):** a kill file put in place or taken away still
reaches the pages only at their next ping. Taking it away leaves them Deny only for up to
20 s. Putting it in place leaves Allow showing, and the server refuses that Allow. The
page could also judge by the card's own `mode`, which is newer than a status it got
earlier, instead of only by the status. That needs a web build.

