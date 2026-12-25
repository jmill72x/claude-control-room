## 211. After the looser pace, the ready list and the ring: small points of three reviews (built 2026-12-25 over the tree of §207 to §209, staged, not committed; server and page, so a restart and a web build, in either order)

What to say to Jeff: how you answer cards has not changed. Past the hour's limit the card now also says that you can answer on another device or at the Mac mini, and you are told if a device sends answers far faster than they are taken. Who may approve, and every limit, are as they were.

**Approval cards (§209)**

- **The device is read again once the body is in** (`deviceNow` in `verdict`, `server/lib/chat-routes.mjs`). One revoked meanwhile gets the 401 of a device that is not paired, counted with those; one whose approver mark went may not allow. A new wait added to that route belongs before this look.
- **An alert, never a lockout:** ten taps in ten minutes that were refused for the pace and counted toward nothing raise `approvals-too-fast`, once an hour at most for a device (`noteTooFast`, `server/lib/approvals.mjs`). `check` never reads what it keeps. From a device that may not approve such taps still count, so it gets the lockout's alert and not this one.
- **A verdict's body is read up to 4096 bytes** (`VERDICT_BODY_MAX`). The page sends `behavior` and a 64-character hash, about 100 bytes; no passkey answer travels with a verdict. If one ever does, look at this limit first.
- **Words:** after a lockout "The lockout is over. Try again.", since the hour's limit may still hold; the hour's line adds "or answer on another device or at the Mac mini", in the server's own sentence too; the log no longer says "only too fast" of a tap on a card that had changed.

**Always something ready (§207)**

- The line a yes sends names the `sha` in `ready-build list --json`, since the plain list shows no hash.
- A tap, or a plan, that a clock set back leaves dated ahead is dropped at the next look, as one found so at a start already was. Nothing is sent, and he is asked again.

**Used it all? (§208)**

- A single figure that, to the nearest 5, is not above what is used reads "staying at about 61%" in the ring and "stays at about 61%" in the sentence on the Now tab, and neither adds that it may end lower.

**Checked.** Server 4,490 tests, the 81 known sandbox failures and no other in local time. In Tokyo's time zone the same, and a few of `heal-timed.test.mjs` and `outcomes.test.mjs` when several shares ran at once; this change touches neither, and each then passed 12 of 12 runs by itself in both zones. Web 1,466 of 1,466. Deliberate breakages, 35 of 35 caught, one after a test was made stronger. The real `server.mjs` on scratch sockets and store: the alert once and in its words, the hour's sentence, a body over the limit, two taps on their way when their device was revoked, a restart. The approver mark taken away meanwhile is in the tests only.
**Not checked:** the new words in a browser (the page was not built for this round; look at the hour's line first, on a phone, since it is now the longest), Safari, a real iPhone or iPad, a real push of the new alert, a real clock set back.

**To take out:** revert the commit, build the page, restart. Nothing is written to disk.
