## 112. Ultron's two lows on §111: the server.mjs timers check sees the whole call, a header counted once (board 435efb8e, P3; merged as main bd127b8 (seen 2026-12-15), built on `pepper/lows7-1215`; live with the next restart, the same one §111 waits on)

Server only (no page, no mod file, no channel): `lib/tunnel-alert.mjs`, its test, and the
README's tunnel paragraph.

**Low 1: the check that server.mjs passes no timers saw only the start of the call.** §111's
`/createTunnelAlert\(\{[^)]*\btimers\b/` stopped at the `)` of `(words, key)`, so a
`timers:` key added after `send` was never seen (host-guard.test's pin of the whole call
would still have caught it, but this check claimed to). **Choice: fix it, not drop it.** A
helper in the test, `tunnelAlertCall`, takes the text of server.mjs's one
`createTunnelAlert({ … })` call (comments left out) from its name to the `})` that closes
it, counting brackets, and the check looks for `\btimers\b` in that slice. A new test proves
the slice: it is the whole call (`send` through `logKey … })`), a `timers` key after `send`
or before it is in it, the old match misses the one after `send`, and text after the call
is not in it.

**Low 2: the count of other headers now counts each header once.** §111 deduplicated the
names but counted `others.length`, so one header passed 1,000 times read "1000 other proxy
headers on such requests (cf-ray and 999 more)". **Choice: every distinct value is counted
once, on the list or off it** (a step past the brief's "unique list names plus off-list
names": an off-list name passed twice is still one header; exact strings, so `CF-RAY` and
`cf-ray` are two, as before). No real caller passes duplicates (the held headers are Map
keys), so the words of a real alert do not change. The module comment, the README and the
1,000-times expectation say so. Test: 1,000 × `cf-ray` is "1 other proxy header (cf-ray)",
repeated list and off-list names count once, Funnel's header passed twice counts once.

**Checked (2026-12-15).** Server 2,651 of 2,651 under umask 077 in local time and under
`TZ=Asia/Tokyo` (2,649 on 89d5289: 2 new tests), web 464 of 464 (untouched). On 89d5289 the
low-2 test fails ("1000 other proxy headers … (cf-ray and 999 more)"); the low-1 test passes
there, since server.mjs is right, and guards it. 14 mutants in a scratch copy, 2 baseline
rows passing, all 14 caught: the count back to `others.length`, list names only, off-list
names counted raw, names not deduplicated, case folded, the number ignored, three names,
a bare count; server.mjs given `timers` after `send` (on its own line or the same line),
before `send`, and the host-guard pin for the first; the helper stopping at the first
closer or running to the end of the file. oxlint exit 0 on the touched files; no hidden
characters in the diff (only § and …).

**Go-live (after C&P).** With §111's restart (one Control Room restart, no agent runs
going). No web build. To go back: revert and restart.

**Not checked:** nothing live; no real caller passes duplicates.

