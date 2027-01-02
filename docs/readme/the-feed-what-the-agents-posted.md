### The Feed: what the agents posted (Jarvis OS Phase 2; live since 2026-11-11, on whenever the chat is)

The Feed tab shows what each agent and job posted to its Discord feed, without Discord
(design doc §5.7). The lead's `discord-post` (its repo, branch `jos/feed-log`) keeps a copy
of every post it sends (the messages as Discord got them, after its link rewrite and
secret scan), one JSON line in
`~/.local/state/jarvis/feed/<agent>.jsonl` (folder 0700, files 0600, rolled to
`<agent>.1.jsonl` past 1 MB):

```json
{"ts": "2026-11-09T12:00:00.000Z", "agent": "<key>", "title": "…" , "text": "…", "kind": "brief", "truncated": true}
```

`title` may be null; `kind` (`brief` or `digest`, set only by the lead's morning routine,
in-process: `discord-post` has no flag for it) and `truncated` (text past 20,009
characters, ten 2,000-unit messages and the newlines between them) are optional. A dry
run keeps nothing. The lead's routines that read the web are denied the folder.

**Two-line records (Retire Discord Phase 1, spec 2026-12-15, Ultron's M8 and L1; reader
staged 2026-12-18, NEXT §133).** The Phase 1 poster keeps every post, sent or not. A post
that goes to Discord is a post line as above plus `"discord": "pending"` and a 16-hex
`"nonce"`, then, once the sending is over, an outcome line
`{"ts", "agent", "of": "<nonce>", "discord": "ok" | "failed" | "partial", "sent": n}`
(`failed`: the first message failed; `partial`: a later one did). With the Discord switch
on, a post is one line with `"discord": "skipped", "sent": 0`. Lines from before Phase 1
have no `discord` field and read as they always did.

- **The reader** (`server/lib/feed.mjs`) is read-only and trusts nothing in the folder. The
  folder must pass the program check's folder rule (`checkFolder` in
  `lib/program-check.mjs`: this user's, and neither it nor a folder above it writable by
  others); a folder that fails is logged once (`feed: the feed folder …`) and the tab says
  so. Only files named for a roster agent are read (`<key>.1.jsonl`, then `<key>.jsonl`),
  each opened with `O_NOFOLLOW | O_NONBLOCK` and read only if it is a regular file of this
  user's, with one link, that others can't write; only its last 2 MB is read, a line over 128 KB is
  skipped, and a file is parsed again only when its inode, size or mtime moved. A line must
  be a JSON object whose `agent` is the file's, with an ISO `ts` no more than 24 hours
  ahead and non-empty text, or it is skipped and counted; a line still being written (no newline yet) is skipped. Text is
  cut to 20,009 characters and titles to 200 (`truncated: true`), and lone surrogates
  become U+FFFD. The writer's worst line (every character a control escaped as `\u00XX`)
  is about 121 KB, under the 128 KB line limit; a test builds it. An outcome line (one
  with an `of` field: the file's agent, an ISO `ts`, a 16-hex `of`) is not a post and not
  counted as skipped. After both of an agent's files are joined, each pending post takes
  the worst outcome for its nonce (`ok` < `partial` < `unknown` < `failed`, so it never
  claims more reached Discord than the least any line says); an outcome for no post line
  there is ignored, and an outcome never applies to a non-pending line or across agents.
  A pending post with no outcome is `pending` for 7 minutes after its `ts` (the poster's
  longest post is about 5), then `unknown` (a poster killed mid-post); that uses the
  read's clock, so the file cache stays clock-free. A `discord` value off the fixed list,
  an outcome value other than the three, or a pending line with no well-formed nonce
  reads as `unknown`. Each post gets `discord` (`ok`, `partial`, `failed`, `skipped`,
  `pending` or `unknown`; absent on old lines), and the nonce never leaves the server.
  It keeps an agent's newest 50, and pins the newest `brief` and `digest`
  found in the lead's own files (the roster's first agent), however far back in them; a
  `kind` in any other file is dropped. Each post's id is a hash of its agent and its post
  line alone, so an outcome arriving never changes it.
  The answer holds about 1 MB of text and titles at most: the pins always, then posts
  newest first until that runs out (`dropped` counts the rest, and the tab says so). A
  read already on its way is shared, and reads within 5 s share one answer. No timer: it
  reads when the tab asks, and anew for an alert ([a tap opens its post](a-tap-opens-the-post.md)).
- **`GET /api/feed`** (`server/lib/feed-routes.mjs`) answers `{status, posts, pinned:
  {brief, digest}, agents: [{key, count, latestAt}], skipped, unreadable, dropped}`,
  `no-store`.
  `status` is `ok`, `missing` (no folder yet: nothing posted since the writer landed),
  `refused` (the folder rule) or `off`. It never holds a path. It takes exactly the chat's
  read rule (`requireDevice`), not the dashboard's: a paired device's cookie, with the
  owner's `Tailscale-User-Login` when `chat.login` is set; anything else gets 401 or 403,
  a program on this machine included (Ultron 11-11). With the chat off there are no
  devices, so nobody can read it. The feed is never part of `/api/dashboard`, which any
  tailnet device can read.
- **Config:** nothing needed. An optional `"feed": {"dir": "/absolute/folder"}` moves the
  folder and `"feed": {"off": true}` turns it off; anything else is a `config:` line and
  the tab stays empty.
- **The tab** (`web/src/orbit/Feed.jsx`, `useFeed.js`, `feedApi.js`, logic in
  `web/src/lib/orbit/feed.js`, tested by `web/test/orbit-feed.test.js`): read when it
  opens, then every minute while it stays open and in view; the last answer is kept
  across tab changes. The pins come first (newest of the two first, each with its label and
  an accent edge), then the posts newest first under day headings, each with the agent's
  avatar and name from the roster, its time and its title. The bold title `discord-post`
  repeats at the top of the text is left out of the body. Text goes through the chat's
  `Markdown` component (no HTML is ever built from it; a link shows its real host). A post
  over 700 characters or 12 lines is folded with "Show all". A post with a Discord state
  shows it in its header as a dot and a few words: "Sent to Discord" (ok), "Feed only,
  Discord off" (skipped, the tone `kept`), "Not sent to Discord" and "Partly sent to
  Discord" (in the bad colour), "Sending to Discord" (pending) and "Discord: unknown" (in
  amber; also any value the page doesn't know). Old posts show no mark. A cut post's note
  says the full text is in Discord only when Discord took it (or it predates Phase 1);
  otherwise just "Cut short in the feed log." The filter row (All, then
  each agent with posts, with counts) is kept across tab changes and scrolls sideways on a
  phone. Uses the chat's light and dark tokens. A device that isn't paired is sent to the
  Chat tab to pair. No push for feed posts.
- **Swipe order:** Overview, Board, Chat, Feed. Chat keeps its place; the Feed, for
  reading only, goes last.

Tests: `server/test/feed.test.mjs` (the reader over real temp folders, FIFOs and
symlinks included, and the route over a loopback port with the chat's device store) and
`web/test/orbit-feed.test.js`. The writer's tests are in the lead's repo
(`tests/test_discord_post.py`).

