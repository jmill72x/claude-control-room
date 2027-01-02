### The chat with the lead agent (Jarvis OS; live since 2026-11-11, off by default)

The chat (`~/Projects/jarvis/docs/jarvis-os-chat-spec.md`, its C2 part) is on only when
`config.json` has a `chat` block with `"login"` set (the owner's tailnet login, checked on
every chat request as below) **and** `hostCheck` is `"enforce"`; anything less is a
`config:` line at start and the chat stays off while the rest of the dashboard runs. It is
three pieces, each with its own router:

- **The store** (`server/lib/chat-store.mjs`): `server/data/chat/messages-YYYY-MM.jsonl`,
  append-only and fsynced, loaded at start, with one writer, this server. A write that fails
  (a full disk) takes its own bytes back off the end, and only those, so a message told as "not
  sent" is normally not there after a restart either. A whole line that can't be taken back is there
  after the next restart, as sent; if he sent it again meanwhile, however much later, a start keeps only the one that
  went. Half a line found at the end of a file (the Mac stopped during a write, or
  the bytes could not be taken back) is never cut or mended: a start steps over it, and the
  next message begins on a line of its own. Every message has a `seq` that is never reused
  (the highest on file plus one), and `cursor.json` holds `epoch`, a random id made when the
  store is first created, so a client can tell a store that was emptied and restarted. A
  message is `{ seq, id, at, from: jeff|jarvis|system, kind: chat|permission|verdict|notice|event,
  text, replyTo, device, attachments, editedAt, state, meta }` (only `system` makes an
  `event`; see "Events" below); the page and the channel
  never see its `clientId`. Permission requests and verdicts are messages too (so a replay
  carries them) and the open requests live in memory, expiring when the channel would
  forget them (up to 12 hours; 10 minutes for a channel that doesn't say) and losing
  their input preview after 24 hours. Attachments are files under `data/chat/files/<random
  id>` (0600), sniffed by their first bytes (png, jpeg, webp, heic, pdf, and on the lead's reply
  [mp4](a-video-in-chat.md); txt and md by declared type), at most 10 MB, pruned after 90 days. The channel sends again only a
  request it has not yet sent (`resendPendingPerms`, within 10 minutes), so the open
  permission cards are written to `server/data/chat/permissions.json` and come back after a
  restart when the same channel process says hello (below, "A card waiting across a restart
  of this server"). One that doesn't come back is answered in the terminal or Discord; its
  needs-you wait comes back (see "Permission waits survive a restart"), so Needs you and the
  reminder still say it, and the reminder then leaves the chat out of its words.

**A card waiting across a restart of this server** (board ee0bd552, 2026-11-27). The channel
holds a relayed request, and takes a verdict for it, as long as its process lives (0.4.11:
12 hours and 3 minutes; 0.4.10: 11 minutes), but the page's cards were memory only. The L7
rule (a hello from a new channel process ends every card) can't tell a new process from the
same one meeting a restarted server, since both say hello without this server's token, so
the store keeps the channel's identity with the cards. `permissions.json` (0600, temp file
and rename) is `{ version: 1, at, channel: { pid, startedAt, sessionAt }, seen: [ids],
cards: [{ requestId, tool, description, inputPreview, cut, relayedAt, openedAt, windowMs,
messageId, why }] }`: the pid and the process's own start time from its hello (both checked by
`chat-verify.mjs`, which runs on such a hello when `chat.channelServer` is set: the pid is the
released channel under the lead's launch, and the hello's start falls within 2 s after, or
1 s before, ps's `lstart` for that pid, whole seconds cut down, `startMatches`; board
88c1d4ec, Ultron's L5. A hello no ps check ran on, or whose start doesn't match, brings no
card back and has nothing of its session kept), when its session began here, the ids it
relayed, and each open card as relayed. It is written on each change once a hello has come,
never before (a start that gets no hello keeps the last one's file), and not at all while
there is no card to keep. Never the exact command (memory only), never a card whose
description or preview looks like it holds a credential (`secret-shape.mjs`), and a card
leaves it when it closes: the preview is on disk only while its card is open, at most its
window (the transcripts hold the same input). `why` is the card's "why it is asking" line,
kept as it was and checked for its fixed shape (`isWhyLine`), never worked out again from a
block the new process saw. The file is any of the owner's processes' to write, so the
chat log is its check: each card's permission message (written when it opened) carries
`relayed`, the hash of its tool, description and preview as relayed (`shownHash` without
the exact command, the same kind of hash a verdict carries as `shown`), and a card comes back
only if its message is the lead's, names the same tool, holds the same description (never
the secret stand-in) and carries that hash for the file's fields; a card opened before the
seal existed has none and never comes back. The chat log sits beside the file in
`server/data/`, so this holds against a rewrite of the file alone, not of both. At the next
start the file is read with the chat log (temp files an interrupted write left are swept,
and a file that brings back no card is removed), and at the channel's first hello:
- **another process** (pid or start differ, or the hello doesn't give both): nothing comes
  back (log: `chat: 1 permission card from before the restart not put back (a different
  channel process said hello)`; for a start ps doesn't confirm, `(the start time in the
  channel's hello is not its process's (ps); the hello's start minus ps's: +3.250 s)`, the
  measured gap in seconds, or `; ps gave no start`), and with no ps check, `(the channel's start
  could not be checked (chat.channelServer is not set))`);
- **the same process:** its session goes on (its start time and the ids it relayed, so an id
  seen again is still a `repeat`), and each card still inside its window, sealed as above,
  and which no verdict in the chat log answers (a verdict replying to its message: the write
  after a tap may not have landed before the stop), is held back:
  not drawn, not answerable (log: `… held for the sessions pass (the same channel process
  said hello, pid N)`). If the last server took a relay, wrote the file and stopped before
  it answered, the channel posts that request again after its hello (its `sent` was never
  set): the same body under a held id is that held card, not a `repeat` (board 88c1d4ec,
  Ultron's L7). It stays held, nothing new is written to the log and no event goes, so
  one card shows once the pass judges it (log: `chat: the channel posted again a permission
  request held from before the restart (id); it waits for the sessions pass`). A repost of
  that card after the pass has shown it again is the same card too (no entry, no message,
  no event; log `… its card is already shown again`; Ultron's L1 on `jos/card-lows`), so a
  repeat never takes its id. Another body under that id is a `repeat`, as before.
The first sessions pass that began reading after that hello judges each held card by the
lead's transcripts (`answered-elsewhere.mjs`, `settleHeld`): drawn again on every page (the
same message, relay time and window, the smaller of its own and the channel's current one,
its own why line, the gate's Deny-only reasons worked out again, no exact command) when a thread of the lead's still has
the card's call open (`cardThreads`, as for any card) and is not past it; let go when no
thread has it (answered in the terminal or Discord while the server was down, or nothing of
the thread could be read) or every one is past it. One no pass judges within 3 minutes goes,
and so does a held card at a bye, a new process, a silent channel, its window's end or the
lead's SessionEnd. A card drawn again then closes as any card does. It is served with
`restored: true` and the page marks it "Came back after a Control Room restart: check the
terminal." (a mark only: what Allow needs and the hash a verdict carries are as for any
card; board 88c1d4ec, Ultron's L6); a Bash card's Deny-only reason then says "the exact
copy of this command from the hook was lost when the Control Room restarted", since the
hook's copy was in memory. Being drawn again sends the approval push a new card sends
(`chat-push.mjs` hears the same `permission` event). What it can't tell, as
for any open card: a prompt allowed in the terminal whose tool is still running looks like
one still waiting, so its card can come back, and a tap on it goes to Claude Code, which
drops a verdict for a request that is no longer open.
- **The channel's socket** (`server/lib/chat-socket.mjs`): socket API v1 on
  `~/.local/state/jarvis-os/channel.sock` (`JARVIS_OS_SOCKET`), 0600 in a 0700 folder,
  as the spec's §1.5 lists it: `hello` (takes `{pid, version, startedAt, capabilities?}`, `startedAt` in
  epoch milliseconds; answers `{cursor, epoch, seq, token}`), `inbound` (an ndjson stream of
  the owner's messages, verdicts and events (see "Events") after a seq, a ping every 15 s; it replays the whole
  backlog after `after`, a page of 100 at a time until the store has no more, listening for
  live messages before the replay starts and holding them until it ends, so each seq is sent
  once and none falls in between; it waits for `drain` whenever the buffer fills, and a
  holder that stops reading is cut once 4 MB sits unsent, logged, to reconnect from its
  cursor; a message line's `at`, the channel's `ts`, is when the message reached the server,
  except on a line sent more than 5 minutes after that, which is marked late: see "Late
  sends"), `ack` (`{seq, epoch}`; the epoch is required, 400 without
  it, and one that isn't current is refused with 409; the cursor moves only as far as this
  session's streams have sent, or as far as the `after` the channel asked from, never to a
  seq that was never written to it), `bye` (a clean exit: the place is free at once, the
  inbound stream ends with `{"type":"bye"}`, logged, never pushed; a fresh `hello` after
  a bye logs the gap, "quick" under 5 s, and records a quiet `notice` from `system`,
  "Jarvis's channel restarted HH:MM" in local time, shown in the chat and never pushed; that
  hello must pass the restart check below, and a bye with no hello for 2 minutes is alerted
  once as `channel-silent`), `unanswered` (the restart catch-up, `{messages, omitted}`:
  the owner's chat messages after the lead's last chat reply to him (an approval card is no reply, so a request
  that only raised a card is listed) up to the delivery cursor, newest first into at
  most 10 and the channel's 8,000-character room, oldest first in the answer; never
  empty when any are open, the newest cut down if it alone is too big, and a note on
  the oldest listed when older ones were left out: `lib/chat-catchup.mjs`, NEXT.md §42;
  one handed over more than 5 minutes after its Send tap starts with the late note, and
  the left-out note goes after that note, never in front of it, NEXT.md §103-§104),
  `reply` (deduped on `clientId`; answers `{id, seq}`; one that is too long is refused, as is
  an edit: see "A message from Jarvis fits one phone screen"; a 4xx is final, and a 5xx, also for a file the
  disk had no room for, means say it again, with nothing of it left on disk),
  `edit` (the lead's own chat messages, 24 hours; never a routine's brief or digest,
  which is `jarvis`'s too: 403, board c73778aa), `history` (`before` is a message id),
  `attachment/:id` (the bytes with their type), `permission-request`, `heartbeat` and
  `status`. **One client at a time, held by a session token:** `hello` answers a random
  32-byte `token`, and every other route but `status` takes it in the `X-Session-Token`
  header; a call without the current token gets 409 (`not the current channel: say hello
  again`), whatever pid it claims. A `hello` from another process while the current
  heartbeat is under 45 s old gets 409 and is reported; the holder may say `hello` again
  with its token (a reconnect) and gets a new one, the old one dead. Once the heartbeat is
  stale a `hello` without the token takes over: that is logged and pushed like an alert
  (`client-replaced`), the old inbound stream gets one last line `{"type":"replaced"}`
  before its socket closes, and the old token is dead. The holder's own re-hello, or a
  second inbound stream it opens, ends its old stream with `{"type":"superseded"}` instead.
  A holder whose inbound stream has closed from its end and that has then gone 20 s without
  a heartbeat (one missed, with slack) counts as stale too, so a crashed channel's restart
  waits 20 s, not 45; with a stream open the 45 s rule alone applies. `status` carries the connection's
  state and version, never the client's pid. The socket can't make a message from the
  owner and can't answer a permission. A reply or edit whose text looks like a credential
  is refused with the pattern's name, never the text; no error body ever echoes a message.
  **The restart check** (`server/lib/chat-verify.mjs`, Ultron's channel-fixes review,
  finding 1): the channel says bye on SIGINT, SIGTERM and SIGHUP, which any process running
  as the owner can send, so the hello after a bye must come from the pid it declares, and
  that pid must (a) be alive, (b) run exactly `node <chat.channelServer>` (config's absolute
  path to the released channel's `server.mjs`, nothing after it), and (c) descend within 8
  parent hops from the pid in `~/.local/state/jarvis-os/launch.json` (`{"pid": N}`, written
  by the lead's launcher; opened without following a symlink and without blocking, a regular
  file of this user's with no group or world bits). After a bye two more rules hold, since
  the pid is only declared and the dying channel's own pid (stopped with SIGSTOP) passes
  (a)-(c): the pid that said bye is refused outright, and (d) the process must have started
  no earlier than 2 s before the bye. One `/bin/ps -axww -o pid=,ppid=,lstart=,command=`
  (no shell, the C locale and the server's TZ, 2 s timeout) answers all four; lstart is read
  in local time, and a line whose date isn't a real one (a wrong weekday included) is left
  out. If any check fails, ps fails, or `chat.channelServer` is unset, the hello is
  **refused** (409) and alerted as a takeover (`client-replaced`, with the reason), and the
  place stays free for the real channel, whose hello is checked the same way. Refusing
  rather than letting it in with an alert was chosen because a wrong process holding the
  token can read every message, and a real channel that is refused just retries. Hellos
  are taken one at a time, so a check in flight can't be raced. **Once `chat.channelServer`
  is set, every hello without the current session token is checked** with (a)-(c), the
  first one after a dashboard start and a stale-heartbeat takeover included (a refused
  takeover is not logged as one); only the holder's own re-hello with its token is not.
  Without the setting, only hellos after a bye are checked, and they all fail.
- **The page's routes** (`server/lib/chat-routes.mjs`), over TCP behind the Host check:
  pairing (`POST /api/pair/start {name}` from the device, which gets a 6-letter code and a
  10-minute pairing cookie; the name is made one line, control and direction characters
  turned to spaces, and cut to 40 UTF-16 units between whole characters as a reader sees
  them, so a cut never leaves half an emoji, half a flag or a letter without its accent; `POST /api/pair/approve {code}` from a device already paired,
  or, for the first device only, `bin/chat-pair <CODE>` on the machine over the admin socket
  `~/.local/state/jarvis-os/admin.sock` (only at a terminal, as `passkey` is, unless
  `JARVIS_OS_ADMIN_SOCKET` names another socket than that one: a harness's; board
  b8853fae). The machine approves only while no device is paired; once one is,
  `/admin/approve` answers 409 and says to approve from a paired device ("What the admin
  socket does alone", below; staged 2026-12-08, board 14c24c04). The start's answer says
  which it is (`first`), and the pairing screen words itself by it. Then `GET /api/pair/status` hands the device its
  cookie, once; a device that is paired already hears `{state: "paired", device, already:
  true}` there with no device cookie set and any pairing cookie it holds cleared, which is
  how the page learns whether to show the pairing screen without taking a 401, and
  `pair/start` refuses it (409); the pairing answers carry `Cache-Control: no-store`), the devices (`GET
  /api/devices`, `DELETE /api/devices/<id>`, at most 4 active; a revoked device keeps its
  row, which the Settings sheet leaves out until "Show revoked" asks for it, and which
  `bin/chat-pair forget-revoked` takes out at the Mac: "Revoked rows", below; a revoke ends every open
  stream of that device at once with a last `revoked` event, and each stream's ping
  re-checks its device, so a revoke by any path ends it within 20 s; a revoke also drops a
  pairing that was approved but not yet collected, and a device revoking itself gets its
  `__Host-jos` cookie cleared; a revoke whose write of `devices.json` fails still holds
  for the run, streams, keys and passkey included, is alerted with "the device list could
  not be written, so this holds for this run only", answers 507 "revoked for this run
  only …", and a revoke of it again tries the write again until any write of the list
  lands; board 334dbd97; until then the list marks the row `unwritten`, the Settings sheet
  lists it whatever "Show revoked" says, with Revoke again, and `chat-pair --devices`
  says it; a later write that carries it is alerted too, "written to the device list with
  a later change", naming who made the revoke; and the last holder's revoke confirmed with
  Face ID answers that same 507, "Face ID passed: revoked for this run only …"; board
  70cb9658; Revoke again sends `DELETE /api/devices/<id>?again=1`, which only tries a held
  revoke's write and never opens a Face ID ask: when none holds (a restart since the list
  was loaded made the device active again, or the revoke is on file) it answers 409 with
  why, revokes nothing, and the sheet loads its list again; a try again that fails as
  well is logged, not alerted again; board 55d78cd7), the messages
  (`GET`/`POST /api/chat/messages`, 8,000 characters, `clientId` dedup first, then the
  late-send rule below), uploads (`POST
  /api/chat/attachments` with the raw bytes of a png, jpeg, webp or heic photo (a HEIC is made
  a JPEG or refused; see "A HEIC photo" under "Shortcut keys") or a PDF,
  sniffed before anything is written, a PDF by `%PDF-`, and refused when the declared type
  and the bytes disagree; text only as a paste too long for a message, by rules of its own
  ([a long paste](a-long-paste.md)); 10 MB; four files a message across
  photos and PDFs; `GET /api/chat/attachments/<id>` served with nosniff, a sandboxing
  policy and `Cache-Control: private, no-store`, like the rest of the chat: a photo
  `inline`, a PDF always as `attachment` with its name, so no PDF is ever rendered at the
  page's origin (a text file, the lead's or one shared through a Shortcut, downloads the
  same way); an upload not yet on a message can be attached, and read back,
  only by the device that sent it), the stream (`GET /api/chat/stream`, SSE: a `status`
  event first, then a replay after `Last-Event-ID` or `?after=` with the seq as each
  event's id, then live `message`, `edit`, `state`, `permission` and `permission-closed`
  events, a `: ping` and a `status` every 20 s), the verdict (`POST
  /api/chat/permission/<id> {behavior, shown}`, single use, first answer wins, logged with the
  device's name; its rules are under "Approvals as buttons" below) and `GET /api/chat/status` (§2.6: online, waiting on you, slow after 10
  minutes unanswered, offline after 45 s without a heartbeat, or 20 s once the channel's
  inbound stream has closed from its end; it also names the asking device, `device: {id,
  name}`, for the settings sheet's "this device" mark). A program on the machine asks the channel's
  socket instead: `GET /v1/status` there, with no token, also gives `lastAnswerAt`, when the lead
  last wrote to the owner, or null. An approval card, a brief, a digest and a reply to an event don't count. The
  jarvis repo's watch for "Jarvis isn't answering" reads it by that name. Search is `GET
  /api/chat/search?q=<words>&limit=<n>` (`server/lib/chat-search.mjs`, tested by
  `server/test/chat-search.test.mjs`): read-only, a paired device with the owner's login,
  the same read rule as `/api/feed`. It looks only at the text of chat messages (both
  sides) and event lines, never at attachments, approval requests, verdicts, notices or
  stops. Every word must appear, in any case, with curly quotes read as straight ones.
  The query is 2 to 100 characters and at most 8 words. It returns at most 50 results (20
  unless asked), newest first, with `more`, and reads only the newest 20,000 messages
  (`truncated` says so when there were more). Each result has a snippet of about 180
  characters of the raw text with `marks` (the matched words' offsets). The query is never
  logged. There is no rate limit, the same as `/api/feed`; the scan is over memory.
- **The Chat tab** (`web/src/orbit/Chat.jsx`, `useChat.js`, `chatApi.js`, `photo.js`, and
  the pure logic in `web/src/lib/orbit/chat.js`, tested by `web/test/orbit-chat.test.js`):
  the third tab, at `#chat`. Off the tab, a badge on it counts the lead's messages and
  event lines this device hasn't shown yet (its own messages, verdicts and notices don't
  count), and the link's name says it ("Chat, 3 unread messages"); opening the tab clears
  it. The mark is the highest seq shown, with the store's epoch, in this browser's
  `localStorage` (`jos.chat.seen`, per device; a new epoch or a lower seq starts it again
  from the store's seq), and the page polls `/api/pair/status`, then on a paired device
  `/api/chat/messages?after=<mark>`, every 30 s while visible and every minute while
  hidden (`useUnseen.js`, logic in `web/src/lib/orbit/unseen.js`, tested by
  `web/test/orbit-unseen.test.js`). The same count goes on the app's icon
  (`navigator.setAppBadge`: the Dock icon of an installed Chrome app on a Mac, the home
  screen icon on iOS 16.4 and later, where it needs notification permission) whenever the
  Chat tab isn't being looked at: another tab, or the page hidden on any tab. The Chat tab
  in view clears both. Each poll sets the icon again, never skipping an unchanged
  count, because a push may have set it in between. When the page isn't running (iOS
  freezes a hidden one), only a Web Push sets the icon (`app_badge: 1`, `public/sw.js`). An unpaired device (`/api/pair/status` says so) gets the
  pairing screen: a name, the 6-letter code, a 2-second poll of `/api/pair/status`, and who
  approves it (`src/lib/orbit/machine-ask.js`, `pairHow`): `bin/chat-pair <CODE>` on the
  machine for the first device, a paired device's settings sheet for every later one, and
  both said when the page no longer knows which (after a reload); a pairing started before a reload resumes from its cookie. The thread puts the
  owner on the right and the lead on the left with his avatar, day lines, times, reply
  quotes, an "edited" mark, and notices (a channel restart, a permission asked, a verdict)
  as quiet centred lines. A chat message's text, the lead's and the owner's alike, is shown
  as a small Markdown subset (since 2026-11-11; `web/src/lib/orbit/markdown.js`, rendered
  by `web/src/orbit/Markdown.jsx`, tested by `web/test/orbit-markdown.test.js`): bold and
  italic (`*`, `_`; an underscore inside a word stays literal), inline code, fenced code
  blocks (the lead's own wrap and have Copy: "Copy a command, paste its result" below; any other scrolls sideways inside the bubble), bulleted and numbered lists (nested by
  indent, at most 6 deep; numbers are shown as written, in any order, and
  the same one on every line, "1." each time, counts on from it), headings shown as bold lines, `[text](url)` links, and bare or
  `<…>`-wrapped `http(s)` URLs. A link's target must be `http`, `https` or `mailto`, is
  rebuilt by `URL`, and opens in a new tab (`target="_blank"`, `rel="noopener
  noreferrer"`); any other target leaves the whole `[text](url)` as text. A link can't
  pass for somewhere else (Ultron's 11-11 M2): a bare or `<…>` URL is shown as `URL`
  rebuilt it, not as typed (a look-alike host in punycode, `。` as a dot, a backslash as
  a slash, a bidi override in the path percent-encoded); a written label is followed by
  the real host, muted ("the board (evil.example)", with its port if any), unless the
  label is the href itself; the shared hidden characters (the one-line guard's set,
  `HIDDEN_CHAR` in `markdown.js`: controls, bidi and zero-width characters, the soft
  hyphen, tag characters, variation selectors, separators; boards 32769ce5 and e6178bb9)
  are dropped from a label; and a `mailto` keeps only
  its address (no `?subject=…&body=…`), which is also its suffix. Raw HTML is shown
  as the text it is, and images (`![alt](url)`) stay text. The parser returns plain objects
  and the component builds React elements from them, so every character reaches the page
  as a text node (no `dangerouslySetInnerHTML`). It runs in linear time (no backtracking
  regex; the tests time pathological shapes), caps emphasis nesting at 8, and shows a text
  over 64,000 characters as one plain paragraph. A paragraph keeps its line breaks. Event
  lines, notices, permission lines and push bodies stay plain text; a reply quote shows a
  chat message's words without its markers. Ticks on the owner's chat messages: none while queued, one once
  the channel acked it (`state: delivered`), two once a later chat message from the lead
  exists; a bubble the server hasn't answered shows "…", a failed send shows Retry and
  Discard. Those come up over the message box, not under it, while the thread is at its end
  (`followsEnd` in `lib/orbit/chat.js`); scrolled up to read, the page stays where it is. The latest 50 load first and older pages (`?before=<id>`) load as the top comes
  into view, the scroll position held. Live events come from `EventSource('/api/chat/
  stream')`: the browser's own reconnects carry `Last-Event-ID`; when the page becomes
  visible again (iOS suspends a background tab's connections without an error), comes back
  online or is restored from the back-forward cache, the stream is closed and opened anew
  from the highest seq the page holds (`?after=`); once the browser gives up on a stream
  (an HTTP error) the page asks `/api/chat/status` and opens again in 3 s, or stops: the
  pairing screen on a 401 (the thread, cards and status cleared), the owner-only note on a
  403, the chat-off note on a 404; a `revoked` event returns to pairing at once. Each new
  stream starts with no cards (the server replays the open requests), and a `status` that
  counts no open request drops any card still showing as open. The composer is a growing
  box (Enter sends with a keyboard, a new line on a touch screen, where the Send button
  sends; Shift+Enter is a new line everywhere), a reply-to line, and a paperclip that picks
  photos or PDFs (`accept="image/*,application/pdf"`); pasting a file into the box (a
  screenshot, a copied photo or PDF) or dropping one anywhere on the thread attaches it the
  same way, a text paste or a dragged text stays text, and a note names what was left out
  (not a photo or PDF, a PDF over 10 MB, past four files). A PDF goes up as it is and shows
  as a chip (name, size) that downloads or is shared ([a file in Chat](a-file-in-chat.md)). Each photo is decoded with `createImageBitmap`, drawn on a canvas at
  a 1568 px long edge, encoded as JPEG at 0.85 and uploaded raw to `/api/chat/attachments`
  before the message is sent with the ids; no `blob:` or `data:` URL is ever made (the policy
  allows neither), so the composer shows the file's name, size and new dimensions, and the
  bubble shows the server's copy once sent (tap for full size). Every send carries a fresh
  `clientId`, the bubble appears at once, and a retry resends the same id, so a lost answer
  never doubles a message. The page never sends again by itself: a second attempt is a tap.
  **Late sends** (`server/lib/chat-late.mjs`, since 2026-11-20): each send also says when it
  was written (`composedAt`, the device's clock at the Send tap) and whether it is a tap
  (`confirmed`, true on Retry and Send now). A first attempt that reaches the server more
  than 5 minutes after it was written is not stored: 409 `{stale: true, composedAt}`, a log
  line without the text, and the bubble reads "Written 12:10 PM, not sent: it reached the
  server only now" with Send now and Discard (any failed bubble older than 5 minutes asks
  Send now the same way). A send that got no answer at all says why in plain words, "Not sent: you're
  offline" when the browser knows that, else "Not sent: can't reach Jarvis", never the browser's own
  error (`sendFailure`); a refusal keeps the server's words.
  **A held message's photos** (`web/src/lib/orbit/send-files.js`, board 3076dfea, since
  2026-12-22): the server keeps an upload that no message carries for an hour, and only until
  it restarts. A send that names one it no longer has gets a 400 with `gone`, the list of those
  ids; the page uploads those files again and sends once more, under the same `clientId` and
  `composedAt`, so the message is stored once and is still late. Every missing file is read
  before the first goes up, and one try runs at a time, so two quick taps are one. When the
  page can't read a file any more, nothing is uploaded or sent: the bubble says "this page no
  longer has its photo. Your words are kept." and has **Add the photo again** in place of Send
  now. The photo picked then takes its place, and the next tap on Send now sends it. A file the
  server refuses (413, 415) is asked for the same way, in the server's words. A voice note
  uploaded again is transcribed again; if that fails it goes as the audio and the words.
  A message stored late keeps `meta.composedAt`, shows "written
  12:10 PM" under it, and every copy the lead reads starts with `[Written 12:10 PM EST,
  delivered 3:38 PM EST: 3 h 28 min late. Read it as of when it was written.]` (the
  server's local time on the page's 12-hour clock, each time with its own zone, so it
  can't be read as the channel's UTC `ts`, when the message reached the server, and
  reads right across a clock change; GMT+9
  style where a zone has no short name): the inbound stream's line
  (which also carries `composedAt`), the restart catch-up (`/v1/unanswered`) and the
  history call (`/v1/history`), all from one function, `leadText` in `lead-text.mjs`, with
  the lines about a message's age from `startNotes` in `chat-late.mjs` (the stored text, and
  the page's copy, stay as typed). A page built before this sends no
  `composedAt`; the time in its `clientId` (`p_<ms in base 36>_…`) is used instead. A
  `composedAt` that is not whole milliseconds from 2020 on is refused with a 400 (board
  f8e1ea1b): before that rule one before 2020 read as no time and skipped the stale check.
  **Late on the stream** (board dacb4f5d, Ultron's M1 on channel 0.4.12, since 2026-12-15):
  a message stored on time but sent down the inbound stream more than 5 minutes after it
  reached the server (the replay after the lead's session or its channel was down) is
  late too. Its line carries `composedAt` (the late send's own, else the Send tap kept in
  `meta.tappedAt`, else when it reached the server) and `at` set to when the line was
  sent, and starts with the same note, delivered at that time; the channel (0.4.12 on)
  turns that into `written=` and `late="1"` with no change of its own, so a "C&P" that
  waited out an outage is never read as a fresh go. Before, the line carried only the
  time the message reached the server, and nothing marked it. So the line's `at` (the
  tag's `ts`) is when the message reached the server, or, on a line sent more than 5
  minutes after that, when the line went: within 5 minutes of when it reached the lead
  either way. The store, the page and the history call keep the arrival time
  (`leadTimes` in `chat-late.mjs`). A clock set back since a message was stored hides its
  wait, so the stream logs it, once per stream (`chat: the inbound stream (logged once per
  stream): the server's clock reads up to N s before the arrival of …`).
  **Late in the restart catch-up** (board a5824874, Ultron's 12-15 M1, since 2026-12-15):
  `/v1/unanswered` lists owner messages a previous channel was handed and acked but the
  lead never answered, which is how a session that stayed alive but stalled (a login
  lapse, a usage stop, a hang) while its channel kept acking meets them again at its
  restart. Each is now the lead's copy as of the catch-up's time (`leadMessage(m, now)` in
  `chat-socket.mjs`): one that waited more than 5 minutes since it reached the server starts
  with the same note, delivered at the catch-up, so an old "C&P" reads as old. Its `at`
  (the time on the channel's catch-up line) stays when it reached the server, and the
  room counts the note (`lib/chat-catchup.mjs`). The history call is a record and keeps
  the arrival time. The channel's catch-up tag has no `late="1"` of its own yet; the note
  in the text is the mark, so it stays first: when older messages are left out, their
  note goes after the late note on the oldest listed (`withLeftOut`). A clock set back is
  logged here too, once per catch-up.
  **Measured from the tap** (board 52301e7b, Ultron's L2, since 2026-12-15): every message
  sent from the page keeps its Send tap in `meta.tappedAt` (the body's `composedAt`, else
  the `clientId`'s time; `sendMeta`), and the stream and the catch-up call a message late
  when it is handed over more than 5 minutes after that tap, with `written=` and the note's
  "Written" time the tap itself. Before, both counted from the arrival, so 4 minutes on the
  way and 4 in the store reached the lead 8 minutes after the tap unmarked. A message with
  no tap time (a Shortcut, one stored before this) is measured from its arrival, as
  before. `meta.composedAt` still means "stored late" and is what the page's "written"
  line reads, so the page is unchanged.
  **When he tapped, in fields** (since 2026-12-31): the stream's line and the catch-up's message
  say how a message came in three fields beside the text, so that no program has to read it out
  of the lines in front of his words (`wayOf` in `chat-socket.mjs`). The history has none: a
  message there reads as it arrived.

  | Field | What it is | What it may be used for |
  | --- | --- | --- |
  | `serverArrivedAt` | when this server stored the message, by its own clock, in ms | He tapped before it, so nothing the lead wrote after it was in front of him. The lead's session file goes by the same clock. It does not say how long before. |
  | `deviceTappedAt` | when he tapped Send the first time, also after a Retry, by the clock of his device, in ms; `null` when no device said (a Shortcut) | **Only to take away:** he had not seen what the lead wrote after it. That clock can be wrong or made up, and one that is ahead is set back to the arrival. So it never makes a message count, be on time, or belong to an older question. |
  | `serverNotes` | the kind of each of the server's lines in front of his words, in order; `[]` when there is none | Go by this and not by the words. Text of his that copies a line never gets that line's kind. **A Shortcut has no kind:** the server's words for what it shares are in its text, so it can be `[]` too. It is told by `device`, never by this. |

  The kinds (`NOTE_KINDS` in `lead-text.mjs`): `late`, `waited`, `allowed-since`, `denied-since`,
  `more-follow`, `card-answer`, `go-ahead`, `about`, `story`, `button`, `choice`, `voice`, `paste`,
  `copied` and, first on every message of a catch-up, `catch-up`. A reader that meets a kind it
  doesn't know takes it as a line in front. The text, `at` and `composedAt` are what they were, and
  what is late is still decided by those two. A channel that doesn't know the fields (0.4.17 and
  older) leaves them out.

  For a late mark the device's clock is trusted: one ahead of the server's counts as now, and one more than 5
  minutes slow would need a tap on every send. Why: on 2026-11-20 two iPad messages written
  at 12:10, during an outage, arrived at 15:38 as the page woke, with no tap, and were read
  as new. The banner over the thread follows `/api/chat/status` and the
  stream's `status` events: online (a dot), "Jarvis is working, 6 min so far" (the next bullet), "Jarvis is offline since HH:MM. Messages wait
  here and reach him when he's back.", "Delivered N m ago, no answer yet", or "waiting on
  you", which the open cards decide on the page between pings (offline wins over it), or
  stuck (a message the channel hasn't taken in two minutes; "Bring Jarvis Back" below). An open permission request
  is a card pinned over the composer (see "Approvals as buttons" below for its layout and
  rules). The settings sheet (the dots button in the banner) lists the
  paired devices with "this device" marked, a two-tap Revoke (the last device with Face
  ID is revoked only once its own Face ID confirms the card), and a field to approve
  another device's code. The tab keeps the Orbit page's strict policy (no inline script or
  style attributes; the composer's height is set through the CSSOM), 44 px targets, Reduce
  Motion (the only animation is a 180 ms fade-in, off under it), its own light and dark
  tokens under `prefers-color-scheme` (the dark ones are the whole page's: "Dark mode"
  under the Orbit page), sizes in em
  off `-apple-system-body` so iOS Dynamic Type scales them, and a 760 px reading width on a
  wide screen. Looking away (another app, the lock screen, another tab: `visibilitychange`
  to hidden, or `pagehide`) closes the stream at once, so the server knows the device isn't
  looking; looking again opens it from `?after=` and clears the home-screen badge. An
  upload not sent with a message expires after an hour and its file is deleted then (swept
  on each upload and every 10 minutes); at most 8 wait per device (429 past that). The
  pending list lives in memory, so at start any file in `data/chat/files` that no message
  carries and that is over an hour old is deleted too (an upload left unsent at the last
  stop), with a `chat: removed N unsent uploads` line. An upload the Mac can't write (a full
  disk, say) is a 507, "the Mac could not store that file. Try again in a moment"; the error
  itself goes to the log alone.
- **"Jarvis is working"** (2026-12-28). While a turn of the lead's own runs, the banner says so and for how long, and a message
  of the owner's that came during it and has no answer says "Delivered while Jarvis was in the middle of something" under it.
  `lib/lead-turn.mjs` reads it from the hook events that `POST /api/ingest/needs-you` already gets, and from one time the sessions pass
  already reads. Only the lead's own session counts (by its name, once a sessions pass has read it), and of several the one that moved last. Every
  status carries it as `turn: { running, since, lastStepAt, steps }`, numbers and a flag alone, and an open page gets one as a turn opens or ends.

  | What | What it does |
  |---|---|
  | `UserPromptSubmit` | opens a turn; one that runs goes on |
  | `Stop`, `SessionEnd` | end it. An `idle_prompt` notice does too, when one comes, but few turns get one |
  | A tool's end, from a post with the key `agent_id` as null | a step of the session's own thread |
  | A tool's end with no `agent_id` key | nothing: a subagent posts under its session's id, so it may be a helper's |
  | A new request to the model in the session's own transcript (read each minute, a time only) | keeps an open turn alive, and opens none. A subagent writes to a file of its own, and a background run's hand-back is no request |

  **The hooks in place when this was built (2026-12-28) send no `agent_id` key,** only `hook_event_name`, `session_id`, `notification_type` and `at`. With
  them no step counts, `steps` stays 0, and the transcript's time alone carries a turn past its first ten minutes. `deploy/add-needs-you-matching.py` adds the key.

  | When | What the banner says |
  |---|---|
  | Offline, an open card, a stuck message | what it says without a turn: each of them comes first |
  | A turn with a sign of its own in the last ten minutes, also after ten minutes with no answer | working, and no "Silent too long?" link |
  | No sign for ten minutes | "Delivered N m ago, no answer yet" or online, as without a turn |
  | A turn that went on after such a silence | "Jarvis is working", with no minutes |

  **Ten minutes is the real bound.** A turn that never posts its `Stop` can read as working that long after its last sign: a lead that hangs or
  was killed, a turn broken off in the terminal, and it may be the same with an API error or a sign-in that lapsed. The other way round, one step of more than ten
  minutes reads as not working until the next request. After this server starts, nothing shows until the next prompt with
  today's hooks, or until the turn's next step with hooks that send `agent_id`. To turn it off,
  set `TURN_ON` in `lib/lead-turn.mjs` to false: the field goes, and the page is as before.
- **A message sent while Jarvis is busy** (2026-12-30). A chat message of the owner's that comes while a turn of the lead's own runs
  can wait on the server until the turn ends, so that it begins a turn and counts as his word. Under it the page says "Jarvis is in the middle of
  a step. He reads this when it ends. To reach him now, start a message with stop.", gone with the tick. `lib/busy-hold.mjs`; the chat's status
  names what waits in `held`, by id, and has no such key when nothing does.

  | What | When it goes |
  |---|---|
  | A chat message, no turn open | at once |
  | One that is plainly an OK, or asks for one step that can't be a correction (both below), a turn open | about a third of a second after the turn's last line, or four minutes after his tap, whichever is first |
  | Any other, in a turn that his own message began, or in any turn for twenty minutes after a message of his, whatever it said ("publish it", a stop), his answer to an approval card (allow or deny) or a stop by Face ID | at once, in the middle of the step, with what waits in front of it |
  | Any other, in a turn that something else began (a run's report, an event), after twenty minutes without any of these | the same as an OK |
  | A second OK behind one that waits | when the turn that the first one began has ended, or at its own four minutes |
  | Any other behind one that waits | together with it, the first one first |
  | One whose first word is "stop" or "wait" (any case) | at once, after any that wait in front of it |
  | A Deny on an approval card, a stop by Face ID, an event | the same |
  | An Allow on an approval card | at once. The plain OKs that wait stay waiting. Anything else that waits goes in front of it, with all before that; so does a plain OK with a photo or a file, or with a limit or a take-back in any line ("C&P. Don't publish the ferns", "the ferns tomorrow", "keep the ferns back", a no-entry sign). In doubt it goes. "C&P 2" and "C&P, thanks" stay |
  | Anything the channel's stream catches up on, as after a restart | at once |

  **Plainly an OK** (`lib/ok-words.mjs`):
  - **With a C&P** (also "c and p", CNP): the line or sentence that holds it has no limiting word (no, not, don't, never, stop, wait, hold, cancel,
    except, but, only, just, skip, leave, later, until, after, if, unless, without, instead) and no question mark. Its other lines, its length and a
    photo are nothing against it: the message is read as one, so a limit in it is read together with its C&P.
  - **Without one:** a yes (also yep, yeah, sure, ok), a go ahead, "do it", "go for it", "please do", "sounds good", an approved or one letter alone, in at
    most 60 characters with no photo and nothing beside it but "and", "all", "both", "to", "please", "thanks", "great", "Jarvis" and numbers.
  - **One step in plain words** ("and restart the pump", "yes, install it"; `stepOf`): one verb of a landing, a sending, a start, an install or work like
    running the tests, then nothing, "it", or "the" and a few words that name a thing. A limit, a time, a place, a choice, a question or any other word, and it is
    none. It waits only when it can't correct what an earlier message of his let start: never within twenty minutes of one that names the same kind of step (an hour without an "and"). Behind any
    other it waits when it says that it comes on top and names the thing, when it begins as a yes and nothing before it can be one, when only a bare C&P stands
    before it, or when the lead's last question offered this very step ("OK to restart the pump?"). The table: `docs/next/2026-12-31-a-step-he-asks-for-waits.md`.
  - **Within twenty minutes of another OK** it must not be able to change that one, so it is none when it says which (a letter, numbers, "ok both" but not "yes to both", "the first", a
    name right behind the C&P), when it only speaks of a C&P ("why did you C&P that"), when any line or sentence begins as a take-back does ("just…",
    "actually…", "please don't…"), gives such an order behind a comma, undoes something or says that something should not land, or when it comes with a photo.
    Words for all of it right behind the C&P ("whatever is ready", "what you have", "the lot", "every one of them") pick nothing out; a count ("all eight") may.
    A limit in the C&P's own sentence counts in any words ("C&P all, excluding the ferns", "C&P the lot, keep the ferns back").
  - **A tap that approves nothing is no other OK**, whatever its fixed text says: Ask me again, Not for an hour and its Undo, Not now, Plan the next five,
    In plain words, Swap. The server knows it by the record it stored with the tap (`tapThatApprovesNothing` in `lib/busy-hold.mjs`). Behind one, an OK that says
    which waits; one with a take-back or a limit beside it goes at once.

  **These words decide only when a message goes. They never decide whether it approves anything:** that stays the lead's to read, by his own rules.
  Whatever is unsure goes at once.

  **How an Allow goes past.** The channel drops a line whose number is not above the last one it had. So as the Allow is stored, the store hands the
  line numbers round: the Allow's line gets the lowest of the OKs' that wait, and each of those the next one up (`lineOf` in `lib/chat-store.mjs`). The
  acks, the cursor, a replay and the catch-up go by these numbers. The thread, the page and the history go by `seq`, where nothing moves. Both stand in
  the Allow's own line on file (`lines`), so a restart finds both or neither. An OK that goes while the Allow is being written keeps its number, a line
  `op: lines` says so, and the Allow comes after it. A server from before this skips both, and an OK that waits then can count as delivered without
  having gone.

  **Before you go back to a server from before this:**
  1. `touch ~/.local/state/jarvis-os/busy-hold-off`. What waits goes at once, and nothing new waits.
  2. Wait a few seconds, until no message on the page says that Jarvis is in the middle of a step, and your last message shows as delivered.
  3. Go back.
  4. Delete the file.

  **What the lead reads in front of it** (`lib/waited-note.mjs`; on the stream and in the catch-up after a restart, never on the page or in the history).
  When he wrote or edited a message after the tap: "[Sent 1:05 PM EST, before 1 of your messages to Jeff (its id) was written or last edited. He had not
  seen it, and this answers nothing in it. If it approves anything, that covers only what you had asked him before that time, as it stood then. For
  anything in it, ask him again. A no, a stop or a limit in this message still counts.]" When he wrote nothing since and it was on its way for 30 seconds
  or more, the time alone: "[Sent 1:05 PM EST, 48 s before it reached you.]" When he allowed an approval card after the tap, behind either of these: "[Jeff allowed 1
  approval card after he sent this. You have that answer, or the card ended by itself; either way this is no second OK for it. If it approves
  anything, that covers only what you had asked him before he sent it. A no, a stop or a limit in this message still counts.]" When he denied one, in the
  catch-up alone, since the session that heard the no may be gone: "[Jeff denied 1 approval card after he sent this. If it was for what this message asks, that no
  still stands, unless he said yes to it later: do not ask for it again and do not do it another way. Tell him what was left undone.]" When more of the owner's messages go right behind it: "[1 more message of
  Jeff's follows this one. Read it first: fetch_history shows it now. Until then do nothing that needs his OK, also if this message gives one. …]" They
  stand in front of his words, and words of his that copy one, also with look-alike letters of another alphabet, get a line that says so.

  Whether a turn is open, and what began it, is read from the lead's own session file (its last rows, never a word kept), found by the sessions pass, so
  for up to a minute after Jarvis or the server starts nothing is held. The hooks' `Stop` can end a wait sooner and nothing else can lengthen one. A file
  that is missing, a link, too long to read, or one of two: not known, and the message goes at once; the log says so after five minutes, as it says when
  the hold is on or off. The late rule still has a minute to spare. The page says `holds=1` on its stream. While one that doesn't is open on any device,
  a message waits 100 seconds at the most: that page would call it stuck after two minutes.

  **Does it work:** `node server/handed-over.mjs` prints a line a day: how many of his messages began a turn of their own, how many arrived in the
  middle of a step and why, how many waited and how many of those were no plain OK, and of the plain OKs how many counted the first time. Kept in `server/data/handed-over.json`, sixty days of
  numbers, no id and no word. When five of his messages in a row are not found in the session file, the log says so: what began a turn is read from the
  same kinds of row, so after an update of Claude Code it may not be readable either.

  **To turn it off:** `touch ~/.local/state/jarvis-os/busy-hold-off` (at once, for one that waits too; delete the file to turn it on again), or `HOLD_ON` in `lib/busy-hold.mjs` set to false and a restart.
- **A message from Jarvis fits one phone screen** (2026-12-30; `server/lib/one-screen.mjs`). The channel's `reply` and `edit` refuse a message of
  the lead's that is over its number, in fixed words, and store nothing of it, its files included. The channel hands the words to him as the tool's
  answer: "reply failed: not sent: 1300 characters, the most is 600. Keep what he must read or answer, send the rest as a file with it."

  | The message | The most |
  |---|---|
  | The owner wrote nothing in the ten minutes before it, and it asks nothing | 600 characters (`UNASKED_MAX`) |
  | Any other: he wrote in those ten minutes, its `replyTo` names a chat message of his, however old, or it has choices that get buttons (`lib/choice-rule.mjs`) | 1,200 (`ASKED_MAX`) |
  | The list of builds that are ready to land, word for word as the program writes it, up to 850 ([when builds wait to land](when-landings-wait.md)) | 1,200 as well, since it asks him something |

  - **Not counted:** a block of code with both its fences, and the files that go with the message.
  - **An edit** has the room its message had when it was sent, or the longer number if he wrote in the last ten minutes. One that makes a message no
    longer than it is always goes.
  - **A reply that the channel kept while this server was down** goes whole. Jarvis was told "queued" then, and the channel drops a kept reply that is
    refused, so nobody would hear of it. It is known by its id in the channel's own file, `~/.local/state/jarvis/jos-spool.jsonl`, which the server
    reads only for a message that is too long.
  - **Any fault in the rule**, and the message goes as it is, with a line in the log.
  - **Never measured:** a routine's post, an event, a card, an alert, the catch-up after a restart. None of them comes this way.
  - **The channel cuts an error at 120 characters,** so the words of a refusal must stay under that (a test holds it).

  **Does it work:** `server/data/one-screen.json` holds, for each local day, his `messages`, their `characters` (code included) and how many were
  `refused`. Sixty days of numbers, no word and no id.

  **To turn it off:** `touch ~/.local/state/jarvis-os/one-screen-off` (read at every message; delete the file to turn it on again), or `ONE_SCREEN_ON`
  in `lib/one-screen.mjs` set to false and a restart.
- **"Bring Jarvis Back", the run sheet, from the page** (board 52ee3f17, 2026-11-19). The
  run sheet for a Jarvis outage is a private claude.ai page; its address is
  `RUNBOOK_URL` in `web/src/lib/orbit/runbook.js` and nowhere else (a test walks
  `web/src` to hold that). Every link to it is `RunbookLink` (`web/src/orbit/Runbook.jsx`),
  which opens it in a new tab (`noopener noreferrer`). It shows in six places, and only
  the chat's banner and the alert strip are loud. **Always there, quiet:** a "Jarvis down?
  Bring Jarvis Back" line at the foot of the Overview, a "Bring Jarvis Back" item in the
  Chat's ⋮ menu, and a "Not answering?" line in the lead's health-chip details (the
  `session` service named like the roster's lead, else the only one). **When he is down,
  from state the page already has, with no new probe:** (1) the alert strip's "<lead> is
  not running", which the server raises after the lead's session has been gone five minutes
  (`lib/alerts.mjs`), gets a white "Bring Jarvis Back" button beside Acknowledge, on every
  tab, and the same alert's Needs you card gets one too; (2) the Chat banner adds an orange
  "Bring Jarvis Back" button under "Jarvis is offline since HH:MM…" (the channel's
  heartbeat is gone: `chatState` in `lib/chat-routes.mjs`) and under a new **stuck** line,
  "Your message from HH:MM hasn't reached Jarvis: his channel isn't taking messages.", shown
  when one of the owner's messages has sat `queued` (not acked by the channel) for two
  minutes of this page watching it with the stream open and the channel connected
  (`noteQueued` keeps when it first saw each one, on the device's own clock, never the
  server's `at`; `stuckSince`, `STUCK_AFTER_MS`). A queued message is never stuck when the
  thread holds a later message of the owner's that is `delivered` (the channel's acks are
  cumulative) or a later one from the lead that isn't a routine's. Because a resumed
  stream replays only newer messages and no state changes, every stream open (the
  browser's own reconnects too) fetches the latest page again and merges it with
  `mergeFresh` (`web/src/lib/orbit/chat.js`), which never moves a state back to `queued`
  or undoes a newer live edit. Stuck outranks slow but not offline, and not "waiting on
  you", since an open permission request proves the channel relays; (3) "Delivered N m ago, no answer yet" (ten minutes, the run sheet's
  "running but silent") ends with a quiet "Silent too long? Bring Jarvis Back" link. The
  page itself is gone when the Control Room is down; the screen in "When JarvisOS can't be
  reached" then carries the link after a minute (a test holds its copy of the address equal). Logic tested by
  `web/test/orbit-runbook.test.js`.
- **Read aloud and search in the Chat tab** (2026-11-15). Each of the lead's chat bubbles
  has a speaker button at the start of its time line. A tap reads the message in the
  Mac's own voice where the server offers it (the next bullet), and otherwise with the
  browser's `speechSynthesis` (page only, no server call), in an on-device voice only
  (`localService === true`, set on every utterance; since 2026-11-16), so the text never
  goes to a network voice such as Chrome's "Google US English". A numbered item is read with
  its number ("2: ..."), as the bubble shows it. Which on-device voice is
  the device's own choice (2026-11-16): Chat settings has a "Read-aloud voice" list of the
  browser's on-device voices (name and language, the page's and the browser's language
  first, "Automatic" on top) and a "Play a sample" button that speaks one sentence from
  its tap. The pick is saved in that browser's `localStorage` under `jos.chat.voice`, by
  the voice's `voiceURI`, so each device, and on iOS the installed app apart from Safari,
  has its own. A page is never offered Siri voices, and the system's default-voice setting
  doesn't reach it, which is why the page has a list. With nothing saved, storage blocked,
  or the saved voice no longer listed, it is Automatic: the default on-device
  voice first, then one in the page's or the browser's language, then any (a saved voice
  that is gone is kept, and used again when it returns). The voice
  list is read again on `voiceschanged`, on subscribe and on each tap (it can be empty at
  first load; on iPhone and iPad a downloaded voice never appears, because WebKit lists
  only built-in voices), and
  losing the last on-device voice stops the speech. Markdown markers are dropped,
  a link is read by its label, a bare address as "a link to <host>", and a code block as
  "Code block skipped." (`web/src/lib/orbit/speech.js`, tested by
  `web/test/orbit-speech.test.js`; `web/src/orbit/useSpeaker.js`). All of a message's
  pieces (220 characters at most each) are queued inside the tap, because mobile Safari
  speaks only from a gesture. A second tap stops it, a tap on another message replaces it,
  and leaving the tab or hiding the page stops it. The button isn't drawn where the
  browser has no `speechSynthesis` or lists no on-device voice, unless the Mac's voice is
  on offer. The banner's ⋮ is now a menu with Search messages and
  Chat settings. The search sheet (`web/src/orbit/ChatSearch.jsx`, logic in
  `web/src/lib/orbit/chat-search.js`, tested by `web/test/orbit-chat-search.test.js`)
  searches 300 ms after typing stops and keeps the last query. It shows each snippet as
  plain text with `<mark>` around the matches, never as Markdown, since a snippet is cut
  anywhere. A tap on a result loads older history 100 at a time, at most 20 pages
  (`useChat`'s `reach`), scrolls the message to the middle and outlines it for 2.6 s. One
  jump runs at a time (`singleFlight` in `chat-search.js`): a second pick while one loads
  is refused and the first one's outcome lands, and the scroll-up loader (`loadOlder`)
  skips its turn while a jump loads. A
  message further back says so in a note under the banner, as does one no longer in the
  store.
- **Read aloud in the Mac's own voice** (2026-11-17; off unless config has `chat.speech`).
  A web page on iPhone, iPad or Safari is offered only the voices that ship with the
  system, never a downloaded Enhanced or Premium one, so the better voices are out of a
  page's reach. With `"chat": { "speech": { "voice": "Evan (Enhanced)" } }` the words are
  spoken on this machine by macOS's `/usr/bin/say` and the page plays the audio: `GET
  /api/chat/speech/<message id>` (and `/api/chat/speech/sample`, one fixed sentence) answers
  `audio/mp4` (AAC, mono, about 4 KB a second of speech) to a paired device. No cloud voice
  and no network speech service is involved; the audio goes only from this machine to the
  device, over the same origin as the chat. `server/lib/chat-speech.mjs`, tested by
  `server/test/chat-speech.test.mjs`. **Two page files are server code because of this:**
  `web/src/lib/orbit/speech.js` and the `web/src/lib/orbit/markdown.js` it imports run
  inside the server once read aloud is on, so a change to either gets the review a
  change under `server/` gets, and takes effect here only after a restart (the Restart
  card watches `server/` alone and will not show for them). They may import each other
  and nothing else; a test holds the import graph to exactly those two files.
  `server.mjs` loads the module with `await import()` only when config has
  `chat.speech`, inside a try/catch that logs one line (`speech: could not be loaded or
  started (…)`), so a broken page file can cost read aloud but never the server's
  start; with the key absent neither the module nor the two files are loaded at all.
  What every start needs (the config rule, the cache's clean-up) is in
  `server/lib/chat-speech-config.mjs`, which imports no page code. What the route holds
  to:
  - **The request names a message, nothing else.** No text, voice, format or path comes
    from the client; the query string is ignored. Only one of the lead's own chat messages
    is read (403 for the owner's, events, notices and verdicts; 404 for an unknown id).
    The same device cookie and login header as every chat route, `GET` only (405), and a
    browser's `Sec-Fetch-Site`, when sent, must be `same-origin` (403), so another site's
    `<audio>` or link starts nothing (the cookie is `SameSite=Strict` besides). The
    device is checked a second time just before the audio is sent: a render can wait
    most of a minute behind others, and a device revoked meanwhile gets a 401.
  - **The words** are the message without its Markdown, by the page's own function (the
    server imports `speechText` from `web/src/lib/orbit/speech.js`, so both sides say the
    same thing: a code block is "Code block skipped.", a link is its label). Then
    `speakable()` takes the text apart into its compatibility form (NFKD), drops every
    square and angle bracket, puts it together again (NFC), and drops control, invisible
    and direction characters, because `say`
    obeys commands written in its input: `[[slnc 60000]]` is a minute of silence,
    `[[rate 60]]` slows the voice, and a tag does the same (`<break time="60s"/>`,
    measured 2026-11-17 on both Evan and Samantha). Taken apart first means a bracket in
    another spelling is the plain one by the time it is looked for: the fullwidth, small
    and vertical forms, and the two signs that are a bracket with a stroke through it
    (U+226E, U+226F), which the composed form would have made out of `<` and U+0338. A message with no letter, digit or emoji is a 422; one over 12,000
    characters of speech (about eleven minutes) a 413.
  - **One process, narrowly.** `say` by its absolute path through `execFile` (no shell), an
    environment empty but for `xcrun_nocache=1`, a 45 s limit ending in SIGKILL. The words go in through a 0600 file
    (`-f`), never the argument list. The arguments are fixed: `--voice=<name>`, `-o <file>`,
    `--file-format=m4af`, `--data-format=aac`, `-f <file>`.
  - **The voice comes from config and from the Mac's own list.** `say` does not fail on a
    voice that isn't installed: it quietly reads in the system voice. So `say -v ?` is read
    first (at start and again every 10 minutes, when asked), and only a name that list
    printed is ever passed on. With the wanted voice missing, a stand-in is used:
    `chat.speech.fallback` if set, then the wanted voice's plain name (Evan for "Evan
    (Enhanced)"), then Samantha, then Daniel; with none of them installed the feature is
    off. The chat status carries `speech: { voice, wanted, exact }` (or `null`), so the
    picker names the voice in use and says when it is a stand-in, and a voice downloaded
    later is picked up without a restart. One failed read of the list keeps the voice
    that was known; two in a row and the voice counts as unknown (it may have been
    removed), so the route answers 503 and the status says `null` until a read works
    again. Two things `say` never tells: which voice it
    really used, and that the Eloquence voices (Eddy, Flo and the like) can't write a file
    and are replaced by their language's default. Check a new voice by ear, with Play a
    sample.
  - **One render at a time**, three more waiting, the rest answered 503 with `Retry-After`.
    Each device may start 12 renders in 5 minutes, and all devices together 300 in a
    local day (429 with `Retry-After`; the day's limit is logged once when first met). A
    message already rendered, and a second ask for one being rendered, cost none of
    these. A render that `say` failed (timeout, failure, too large) is remembered for 10
    minutes, in memory, for at most 100 wordings: the same ask gets the same answer with
    no process started. A failure of the server's own (the cache folder gone for good) is
    not remembered and costs the device nothing, so the log's `failed` line is held to
    one a minute; the next one ends `; N more failed since the last such line`.
  - **The cache** is `~/.local/state/jarvis-os/speech-cache/` (0700, files 0600), one
    `.m4a` per voice and wording, named by a SHA-256 of both, so an edited message is made
    again and the same words in two messages are made once. A file goes 7 days after it
    was last played, and the oldest go first past 400 files or 200 MB; the sweep runs
    after every render and once an hour while read aloud is on. The work folder for
    a render (`work-<the server's process number>-<random>`, 0700) is removed whatever
    happened. One a killed server left goes at the next start, however young: its process
    is gone. One whose process still runs (a second server, or a test, on the same folder)
    is kept, and any goes after 10 minutes. The cache folder is
    checked before every render as at start (a real folder, 0700, never a link) and made
    again when it is gone, with a log line; one that goes missing under a render is
    made again and the render tried once more. A folder that can't be made (a file or a
    link in its place) is a 502 with no process started, not counted against the device
    or the day and not remembered as a failed render. At a start with read
    aloud off (the key removed, the chat off, or a problem loading it) the cache's own
    files are removed and the folder with them, so turning the feature off leaves none of
    the lead's replies behind as speech; the log says how many went. The audio is served
    with `no-store`, `nosniff`, a sandboxing policy, `Cross-Origin-Resource-Policy:
    same-origin` and byte ranges (Safari asks for `bytes=0-1` first and plays only what
    answers 206).
  - **The kill file** `~/.local/state/jarvis-os/speech-off`, checked on every request and
    every status: while it exists the route answers 503, the status says `speech: null`,
    and pages go back to the device's own voice within one status (20 s). No restart.
  - **Logged:** one line per render (`speech: read 1840 characters in Evan (Enhanced) for
    <device> (1650 ms, 430112 bytes)`) or failure (`timeout`, `failed`, `too large`), and
    one per change of voice. Never the words. This morning's Listen (the same route, with an
    id from `GET /api/morning-words`) has no line for a render that went well and no file in
    the cache; see "This morning".
  - **Measured 2026-11-17 on the Mac mini, Evan (Enhanced):** 300 characters in 0.8 s,
    1,000 in 1.2 s, 2,000 in 1.8 s, 4,000 in 2.9 s, 8,000 in 5.1 s, 12,000 (the limit) in
    7.4 s; the built-in Samantha takes the same. So a whole message is rendered at the
    first tap, with no splitting.

  **On the page** (`web/src/lib/orbit/speech.js`, `web/src/orbit/useSpeaker.js`): where the
  status offers it, the Mac's voice is the default, "Mac mini voice (<name>)" on top of
  the Read-aloud voice list, with the device's own voices under it. A tap sets one
  `<audio>` element's `src` to the message's address and calls `play()` inside the tap
  (mobile Safari plays only from a gesture); the button pulses until the audio starts,
  and a tap then stops it like any other. If the audio doesn't start (no answer, any
  refusal, a format the browser can't play, 20 s gone by), the device's own voice reads
  the same message, and for the next 30 s taps go straight to it, so they speak inside
  the tap. Audio that breaks off after it started just stops. A device that picks one of
  its own voices while the Mac's is on offer keeps to it (`jos.chat.voice.engine` =
  `device` in that browser's `localStorage`); the on-device voice picked before stays
  what reads when the Mac can't. A browser with no on-device voice still gets the button.
- **Notifications** (Web Push, the spec's §3; `server/lib/webpush.mjs`,
  `server/lib/chat-push.mjs`, `web/public/sw.js`, `web/src/orbit/pushApi.js`,
  `web/src/lib/orbit/push.js`): on only when `config.json` has `push.subject` (a `mailto:`
  address; Apple refuses a localhost one) and the VAPID private key is in the login
  Keychain (service `claude-control-room`, account `vapid-private-key`, read at start with
  `security find-generic-password -s claude-control-room -a vapid-private-key -w
  ~/Library/Keychains/login.keychain-db` into memory); otherwise a `push:` line at start
  says which is missing and the chat runs without them. Only `security`'s exit 44 (no such
  item) reads as "no key", and only while the login Keychain's file is a regular file the
  server can open, since `security` also exits 44 for a keychain that is missing
  (Ultron's 12-17 B2); any other failure is logged as "the Keychain could not be read".
  Every `security` call names the login Keychain's file, since given none it searches the
  user's list, and given a path that doesn't exist it has been seen to write to the login
  Keychain anyway. `bin/vapid-keygen` makes the key (P-256) and stores it, the private half
  sent to `security -i` on stdin so it is never on a command line, printed or written to a
  file; it refuses to replace a key unless given `--replace`, since a new key strands every
  subscription until each device turns notifications on again, and it stops (nothing made
  or stored) when the lookup fails with anything but exit 44, or with exit 44 and no
  keychain file it can read. After storing it reads the
  item back into memory, derives its public key and compares it with the new one; a
  mismatch, or a failed read, is an error that starts `MISMATCH` or says the read failed,
  exit 1. The public key is derived
  from the private one; config holds no key. `webpush.mjs` has no dependencies: RFC 8291
  aes128gcm in one record (it reproduces the RFC's Appendix A byte for byte) and an RFC
  8292 VAPID JWT (ES256, `aud` the endpoint's origin, `exp` 12 hours, `sub` from config),
  sent with `Urgency` high for approvals and normal otherwise, and `Topic` `jos-approval` or
  `jos-chat`. **How long the push service keeps one for a device that is away** (`ttlFor` in
  `chat-push.mjs`): a chat message or "Jarvis is offline" 1 hour; every alert 6 hours, and so,
  since 2026-12-21, an approval, its reminder and re-send, and a limit warning, since with
  Discord switched off an alert is left out when one of those reached the devices ("One ping,
  not two"), and it must not lapse before the alert would have. **Egress:** an endpoint must be `https` on the default port
  to a host ending in `.push.apple.com`, checked when it is stored and again before each
  send, no redirects followed; anything else is refused at subscribe time, which also keeps
  this server from being made to call an address of someone's choosing (the one exception,
  a loopback `http` push service, exists only when a test passes it in; `server.mjs` never
  does). Routes, with the device cookie and the write guards: `GET /api/push/key`
  (`{key, subscribed}`, 503 while push is off), `POST /api/push/subscription` (the
  browser's `PushSubscription` JSON; where a tap goes is the page's `Origin`, kept, as
  `new URL(origin).origin`, only when it is `https` and its host is in `allowedHosts`,
  else null and the push says the relative `/#chat`; the payload checks it again: https,
  a DNS name whose last label starts with a letter, so no IP literal, and an optional port) and
  `DELETE /api/push/subscription`. One subscription per device, in `devices.json`; an
  endpoint another device holds moves to the new one; a revoke drops it; the device list
  says which devices have one. **What pushes, in generic words only, never a message's text
  or a tool's name:** "New message" for each chat message from the lead, to a device that
  has no stream open and has had none in the last 10 s (one that closed under 10 s ago is
  checked again when the 10 s are up and skipped if it opened a stream after the message),
  at most once a minute per device while it stays away (when that message has answer buttons it
  says so instead, see [when a message asks him something](when-a-message-asks.md), and so does the list of
  builds, see [when builds wait to land](when-landings-wait.md)); "Jarvis needs an approval" for a
  permission request, to every device, urgent, at most once per device each 15 s (a
  request inside that window is held and pushed at its end only if a request is still
  open then, so a burst is one push; a push the send queue drops starts no window and
  is tried again every 15 s while a request is open; with "Tell the device in my hand first"
  on in Switches, the devices not in use get it up to a minute later); "Jarvis is offline" once after 5
  minutes without the channel's heartbeat (counted from the server's start when there was
  none), and again only after it has come back. **One push carries numbers: a limit
  warning** (2026-11-17, see "Limit warnings" under "Push notifications"), such as "Claude
  week (all models) at 90%, resets Mon 7:00 pm" (the session's own, below its full line, only when
  `limitWarnings.sessionPush` is `all`), sent by the notifier to every device at once, urgent
  (`Urgency: high`, `Topic: jos-at-limit`; it was `jos-limit` until 2026-12-15, and Apple
  refused every one with 400, see "Push Topics" under "Push notifications"), whether or
  not it is looking and at any hour; a
  device it missed is tried again alone up to three times, four minutes apart at least. Its
  body is the usage panel's own figures in one fixed shape (`WARNING_BODY` in
  `server/lib/limit-warnings.mjs`); a body in any other shape is not sent, so no message
  text or tool name can travel this way. It is titled "JarvisOS", a tap opens the
  Overview (`/#overview`), and it sets no badge, which counts unseen chat messages. The
  service worker, which shows a push on iOS before 18.4, files it with the chat's
  notifications and opens the Chat tab on a tap. `notice`s,
  verdicts, edits and the owner's
  own messages never push. At most 4 sends are in flight at once; the rest wait in a queue
  of at most 16, past which a push is dropped with a log line (a dropped "New message"
  starts no minute, so the next message pushes). The payload is Declarative Web Push (`{"web_push": 8030,
  "notification": {"title": "Jarvis", "body", "navigate": "<origin>/#chat" or "/#chat" (a message's: [`#chat/new`](chat-opens-at-the-newest.md)), "app_badge":
  1}}`). A 404 or 410 from the push service deletes that subscription (logged with the
  device's name, never the endpoint); a 403 (the key or JWT refused) is logged and alerted
  like a refused channel, at most once per 10 minutes. For pushes, `sw.js` has a `push`
  handler that always calls `showNotification` inside `waitUntil` (for iOS before 18.4,
  which ignores the declarative form; an unreadable payload still shows "Jarvis") and sets
  the badge, and a `notificationclick` that brings an open page forward and switches it to
  `#chat`, or opens `/#chat` (`#feed` for a project's alert, known by the exact shape of its tag, or
  [the alert's post there](a-tap-opens-the-post.md); addresses in a payload are followed only in the few exact shapes `sw.js` lists). It keeps no page, asset or API answer, so no stale
  page can ever be served (the old board-tab bug); the one thing it does keep is the fixed screen of "When
  JarvisOS can't be reached". The page registers it on every load
  (`/sw.js`, scope `/`; `default-src 'self'` covers a same-origin worker, so the policy is
  unchanged). The settings sheet's Notifications part fetches the key first, then a tap on
  "Turn on notifications" asks `Notification.requestPermission()` and calls
  `pushManager.subscribe({userVisibleOnly: true, applicationServerKey})`; it shows on, off,
  blocked, "not set up on the server yet", or, on an iPhone or iPad outside the home-screen
  app, that notifications work only from the home-screen icon. Each launch with permission
  already given sends the subscription again (made anew when the key changed). The
  manifest has `id`, `start_url` and `scope` all `/` and `display: standalone`.

The cookie is `__Host-jos` (32 random bytes, only its sha256 on file; HttpOnly, Secure,
SameSite=Strict, 400 days). A browser accepts a `__Host-` cookie over HTTPS only, so until
Serve runs on HTTPS (the spec's P2) a browser can't pair; curl can, which is how the
tests and the scratch pass drive it, and Chromium treats `http://localhost` as a secure
context, which is how the headless checks of the Chat tab pair against a scratch server
(the Serve proxy's login header is added by that scratch server alone). Every chat request, `/api/pair/start` and
`/api/pair/status` included, must carry `Tailscale-User-Login` equal to `chat.login`: a
second factor the Serve proxy adds, never the credential, since a local process can forge
it. A request that fails it gets a 403 and is never counted toward any alert; it is
logged like the ingest's refusals (`lib/refusal-counts.mjs`): a route's first at once
(`chat: refused a request to POST /api/chat/permission/:id that did not come as the owner
through the tailnet …`), later ones counted, at most one line an hour per route (`chat:
refused 4 more requests to … since the last such line (5 since the start)`). A route is
named by its fixed shape (an id is `:id`), never by the path as it came; no login,
cookie, address or body reaches a line; past 20 routes the rest share one "other" line;
never a push. The login is the first check on every write from the page (the chat's,
and the Shortcut keys' make and revoke) and on the stop, restart and heal routes, before the write guard's 415 or cross-origin 403, the approvals-off 403 and
a Shortcut key's 403 (Ultron's N1, 2026-11-23), so a caller that is not the owner always
gets the login's 403 and its line; the owner's own requests meet the same rules in the
same order as before. Writes keep the board's write guards (JSON only, same origin or none); a pairing (logged and
pushed with the cleaned device name, never the raw text), a revoke, a refused second
channel, a takeover after a stale heartbeat and every verdict are written to the service
log and pushed like an alert: the details to #pepper, and to ntfy (which shows on a lock
screen) only "Chat security event: details are in JarvisOS." A verdict's ntfy half goes
through a day budget of its own (board a0c129c9; `VERDICT_NTFY_DAY_MAX` in
`server/lib/chat-events.mjs`): the first of an hour at once, one more at the hour's end if
others came, at most 12 a day, the last titled "Verdict pushes paused until tomorrow";
#pepper still gets every verdict. Under parity a busy day held 38 verdicts, and ntfy.sh
allows 250 pushes a day per home IP, shared with the Pi. A refused channel and a takeover push at
most once per kind per 10 minutes (`server/lib/chat-alert-limit.mjs`), since a channel
stuck in a restart loop would otherwise push on every try: the rest are held back and
counted, the count riding on the kind's next push ("… (and 3 more held back in the last 10
minutes)") or, if none comes, going out alone when the window ends; the log still gets
every event, plus a `chat: alert held back` line. The words, the list of pushed kinds and
the handler live in `server/lib/chat-events.mjs` (tested in `chat-events.test.mjs`, end
to end over the real routes). A verdict reads "a permission was denied|allowed from
<device> (<tool>)". Each event is exactly one line: the whole line, and every log line of
the chat's page routes, goes through `oneLine`, which shows a line break, a control or a
direction character as `⟦U+XXXX⟧`, and cuts at 600 code points of what it shows, markers
included (8 or 9 each), never inside a marker. That matters for names pairing never cleaned (one read
back from `devices.json`) and for the channel's tool name, which keeps its line breaks.
At start the chat folder and its files
folder are set to 0700 whether or not they existed, and each socket path is checked
(`server/lib/chat-listen.mjs`): its folder must be this user's and 0700 (the default folder
is made so; an override from `JARVIS_OS_SOCKET` or `JARVIS_OS_ADMIN_SOCKET` is checked as
found), and a socket file is unlinked only when nothing answers on it, so a second server
started by mistake never pulls the live one's socket away; a problem there keeps the chat
off. Tests: `server/test/chat.test.mjs`, `chat-listen.test.mjs` and `chat-alert-limit.test.mjs`, over real temp Unix
sockets and a loopback port. macOS caps a Unix socket path at 104 bytes; the default paths
are well under it.

