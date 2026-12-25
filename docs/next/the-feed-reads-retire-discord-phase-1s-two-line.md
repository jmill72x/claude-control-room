## 133. The Feed reads Retire Discord Phase 1's two-line records, and each post shows whether Discord got it (board 308d6f8f, Ultron's M8, L1 and L2 on the 12-15 spec; built 2026-12-18 on `pepper/feed-parseline` off 8bf169a, then moved onto main 798ed97 as `pepper/feed-parseline-v2`; staged, not committed; a restart and a web build take it live)

**Why.** Vision's jarvis half (`vision/discord-retire-p1`, Ultron GO) changes what
`discord-post` keeps in `~/.local/state/jarvis/feed/<agent>.jsonl`. A post that goes to
Discord is now two lines: the post line with `"discord": "pending"` and a 16-hex
`"nonce"`, then an outcome line `{ts, agent, of: <nonce>, discord: ok|failed|partial,
sent}`. With the Discord switch on, a post is one `"discord": "skipped", "sent": 0` line.
A line can hold up to 20,009 characters of text. The reader before this counted every
outcome line as garbage and showed no Discord state. The Feed has to show which posts
Discord didn't get before Jeff can switch Discord off.

**What changed.**
- `server/lib/feed.mjs`: `parseLine` (now exported) returns `{post}` or `{outcome}`. A
  line with an `of` field is an outcome line: the file's agent, an ISO `ts`, a 16-hex `of`,
  and its `discord` if it is ok, failed or partial, otherwise `unknown`. An outcome line is
  not a post and not counted as skipped. A post line's `discord` goes on the post. A value
  off the fixed list (pending, skipped, ok, failed, partial), `null` included, reads as
  `unknown`. A pending line whose nonce isn't 16 lowercase hex digits is `unknown` at once,
  since nothing can close it. `foldOutcomes(posts, outcomes, at)` runs after both of an
  agent's files are joined, so a post line in `<agent>.1.jsonl` meets its outcome in
  `<agent>.jsonl`. Each pending post takes the worst outcome for its nonce, in the order
  `ok < partial < unknown < failed` (`DISCORD_WORST`), so it never claims more reached
  Discord than the least any line says. With no outcome, a post is `pending` until
  `PENDING_MAX_MS` (7 minutes) after its `ts`, then `unknown` (a poster killed
  mid-post). The poster's longest post is about 5 minutes: ten messages a second apart,
  each with a 30 s timeout. An outcome for no post line is ignored. Outcomes apply only to
  pending lines and only within an agent's own files. The nonce is dropped and never
  leaves the server. A post's id is still the hash of its post line alone. The clock is
  read at fold time, not parse time, so the file cache stays clock-free, and old posts keep
  their cached objects. `TEXT_MAX` went from 16,384 to 20,009, the writer's
  `FEED_TEXT_MAX` (Ultron's L2). `LINE_MAX` stays 128 KB. The writer's worst line, with
  every character of a full text and title a control escaped as `\u00XX`, is about
  121.4 KB (121,388 bytes against 131,072), and a test builds it.
- `web/src/lib/orbit/feed.js`: `discordMark(post)` returns the state's tone and words, or
  `null` for a post with no `discord` field (an old line). The states are: ok, "Sent to
  Discord"; skipped, tone `kept`, "Feed only, Discord off"; failed, "Not sent to Discord";
  partial, "Partly sent to Discord" (both in the `failed` tone); pending, "Sending to
  Discord"; and unknown, "Discord: unknown". Any value the page doesn't know reads as
  unknown, never as sent. `cutWords(post)` keeps "the full text is in Discord" on a cut
  post only when Discord took it, or when the post predates Phase 1. This is the spec's
  Feed.jsx:35 reword.
- `web/src/orbit/Feed.jsx` shows the mark in each card's header, between the name and the
  time. `orbit.css` (`.o-feed-discord`) draws a dot and the words. Sent and feed-only
  posts are muted, with a green dot for sent. Failed and partial posts use the bad
  colour, and unknown uses amber. All of these use the chat's light and dark tokens.
- README "The Feed" now gives both record shapes, the fold rules, the new cap and the mark.

**Tests.**
- Server, `feed.test.mjs`: 35, of which 9 are new. They cover:
  - the fold for each outcome, a skipped line, and an old line read as before
  - the worst of every disagreeing pair, in both orders
  - pending at exactly 7 minutes and unknown 1 ms later, on the same unchanged file, then
    settled by a late outcome
  - unknown values and bad nonces
  - orphan, misfiled and malformed outcome lines
  - no outcome crossing agents or landing on a skipped line that carries a nonce
  - the fold across the rolled file, onto a pin
  - an id that doesn't move when the outcome lands
  - the 121 KB line
- The feed tests need a TMPDIR without a world-writable folder above it, because the
  folder rule refuses one. With `TMPDIR=~/.local/state/jarvis/scratch-…` they pass 35/35,
  in local time and in `TZ=Asia/Tokyo`.
- Full server suite on 798ed97, under the sandbox's default TMPDIR: 3005 tests with 73
  failures on a scratch copy of main, and 3014 with 82 on the branch. The failures match by
  name, except for the 9 new feed tests, which fail there for the same reason as every
  existing feed test (the folder is refused). The README and NEXT readers fail or pass the
  same on both.
- Web on 798ed97: 485/485, also in Tokyo time. The web build to a scratch `--outDir` is
  clean, and oxlint is clean on the two changed files. On 8bf169a a server-side render of
  `FeedTab` with every state showed each mark and the right cut note.
- Mutation (on 8bf169a): 25 single changes to `feed.mjs` and 8 to `feed.js`, each with a
  baseline row. All 33 were caught.
- **Trap:** with that private TMPDIR, `chat-catchup.test.mjs` passes its 14 tests but
  never exits. It does the same on 8bf169a. Run the full suite under the default TMPDIR,
  and only `feed.test.mjs` with the private one.

**Go-live.** C&P this branch, then restart the Control Room and run a web build (Jeff,
or Vision's runbook). There is no config change. This must be live before the jarvis half
is pinned. Until then the live reader counts each outcome line as skipped, shows pending
lines with no state, and shows nothing that is wrong. The first build sat on 8bf169a; it
was moved onto 798ed97 (the NEXT split, §131, §132) by applying its staged diff, since no
code file overlapped and README's hunks applied cleanly.

**Not verified:** Safari on a real device, the header at 375 px with the longest mark
("Feed only, Discord off"; the header wraps), and real two-line files from Vision's
writer. The shapes come from reading `jarvis/discord_post.py` on his branch, not from a
run.

**Left for later (not built, per the brief):**
- the banner, the lead event and the feed-vs-switch check: built in §134
- the Feed tab's unread mark (`jos.feed.seen`)
- L9's collapse of consecutive retry duplicates
