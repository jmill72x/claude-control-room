### Approvals as buttons (Jarvis OS; live since 2026-11-11, parity since 2026-11-12, off by default)

Design and decisions: `docs/design/2026-11-11-jarvis-os-approvals.md` (with Ultron's 11-11
findings folded in; section 0.2 is his final read and the exact-command hook). Claude Code's channel permission relay sends a tool-approval prompt
of the lead's session to the terminal, the Discord DM and the Jarvis OS channel at once,
and applies whichever answer comes first. The page can show such a prompt as a card and
send Deny or Allow once. Everything here is off until three switches agree:

- **The server's mode,** config `chat.approvals`: `"off"` (the default, and any value it
  doesn't understand), `"deny"` (cards with Deny only) or `"on"` (Deny and Allow once).
  Which requests `"on"` may allow is `chat.approvalsRules`: the page's own rules (the
  default) or parity with the relay (below).
  While off, `POST /v1/permission-request` and the verdict route both answer 403, which
  the channel reads as final, so the prompt stays in the terminal and Discord. Every start
  with approvals on is alerted, and so is any start whose mode differs from the last one
  (kept in `data/chat/approvals-mode.json`). With Discord switched off, one that repeats the
  last start's word for word stays in the Feed ("One ping, not two", under The Discord switch).
  The start never waits for this notice, so a poster that hangs can't hold the sockets shut.
- **The kill file** `~/.local/state/jarvis-os/approvals-off`, checked on every request: while
  it exists the server is off, without a restart. Its creation and removal are alerted.
- **The channel's own mode,** set by `jarvis-start` on claude's exec (Jarvis's repo):
  `JARVIS_CHANNEL_PERMISSION_RELAY` is unset unless the flag file
  `~/.local/state/jarvis-os/approvals-enabled` exists (then `deny`: the channel relays
  and delivers only Deny), and it is `allow` only when the second flag `approvals-allow`
  exists too. Only the owner creates the flags; the server's mode alone can never let
  Allow through. From 0.4.4 the channel also reads the two flags itself (the variable
  alone turns nothing on, and a flag removed while it runs counts at once), and it tells
  the server its mode: `relay` (`off`, `deny` or `allow`) in `POST /v1/hello` and in every
  heartbeat. Unless the channel says `allow`, the server treats `"on"` as `"deny"`: cards
  are Deny-only ("the channel delivers Deny only"), an Allow is refused with 403, and
  `/api/chat/status` reports `approvals: { mode: "deny", relay: "deny" }`. A channel
  that names no mode (0.4.3 and older) counts as `unknown`, so Allow needs the 0.4.4
  channel. A change in what the channel reports is alerted. *Known gap (Ultron, 2026-11-11;
  fails safe):* the server hears of a removed `approvals-allow` only at the channel's next
  heartbeat (every 15 s). An Allow tapped in between is acked by the server, so the page
  says "Allow sent", but the channel reads the flag again, drops the Allow and the prompt
  stays open at the terminal and in Discord. Nothing is allowed that shouldn't be; the
  card is only wrong about the send. Closing it needs the channel to report the drop
  (Jarvis's repo, a channel release).
- **Never a channel in test mode.** The channel has a test switch for its own suites and
  for scratch sessions, and under it the approvals flags may sit in a folder the test
  names. From 0.4.6 the channel ignores the switch while its socket is the account's own
  `channel.sock`, and says `test: true` or `test: false` in `POST /v1/hello`. To a channel
  whose hello says anything but `false` there, the server offers Deny only, whatever relay
  mode it reports: `"on"` counts as `"deny"`, the card says "the channel runs in test
  mode", an Allow is refused with 403, and each such hello is alerted
  (`approvals-test-channel`). A hello with no `test` at all is a channel older than 0.4.6
  and is treated as before (Allow stays possible for it), and each such hello writes one
  log line, `chat: the channel's hello has no test field (a channel older than 0.4.6,
  version …, pid …): treated as not in test mode, so Allow is not capped for it`, whatever
  the approvals mode; it is not alerted. The version shows only when it is a plain version
  string. The line tells whether an older channel still says hello before a hello with no
  `test` is offered Deny only too. The one exception is in code, not config: a scratch harness
  that builds the gate itself may pass `testChannelOk: true` to `createApprovals`, because
  every channel it serves runs under the switch. `server/server.mjs` never passes it.

Four more config keys narrow what Allow can cover, all cautious by default (see Deny-only
below): `chat.approvalsWriteFolders` (a list of folders; none unless set),
`chat.approvalsWriteProtected` (places inside those folders that stay Deny-only; none
unless set), `chat.approvalsBash` (`"deny"`, or `"exact"`) and `chat.approvalsBashCommands`
(commands the page may allow in `"exact"` mode, each compared character for character;
none unless set). At each start the log says
`chat: approvals <mode>; Bash Deny-only; N write folders, M protected places inside them`
and, with approvals on, `chat: approvals write folders: <the accepted list>`.

**A request** (`POST /v1/permission-request {requestId, tool, description, inputPreview,
relayedAt, cut}` from the channel) keeps each field whole up to 16,100 code points (Claude
Code sends each top-level field of a preview up to 3,500; the channel keeps 16,000 and
marks its own cut, and the extra 100 leave room for that marker); a longer one is cut,
marked "⋯ N code points cut by the Control Room ⋯" and Deny-only. A request can be answered
here for as long as the channel holds it (board 94b380fd): the channel names its hold in
hello (`permHoldMs`), and expiry is that less a minute, at most 12 hours, from `relayedAt`
(when the channel got the prompt); a channel that names none (0.4.10 and older, which forget
a request after 11 minutes) gets 10 minutes. The start log says which: `chat: the page can
answer a permission request for <N> min (…)`. A request keeps the window in force when it
opened, but for a card limit switched on or off while it waits ("A card that refuses itself").
A request more than 2 minutes old on arrival is `late`, shown with no buttons and, for a
phone, where to answer it: the Claude app, or wait until it refuses itself (`notHereLine`, `web/src/lib/orbit/chat.js`). Requests are keyed by the channel session and id: a hello from a
new channel process, or the channel's bye, expires every open one (the holder's own
re-hello keeps them, and the same process meeting a restarted server gets them back, held
until a sessions pass judges them), and so does a channel that has sent nothing (no heartbeat, no
request, no hello) for 10 minutes; at most 50 are open at once (as the channel), the
oldest open one expiring past that, and at most 500 are kept in all, the oldest closed ones
dropped first. An expired request says why in `ended` (`timeout`, `channel`, `crowded`) and
the card words it. An id seen again in the same session opens a
`repeat` entry nobody can answer here (Claude Code drops channel verdicts for a repeated
id). The description is model text: one that looks like it holds a credential
(`secret-shape.mjs`) is replaced on disk by a fixed line, and the card shows it from
memory only. The preview stays in memory and is dropped after 24 hours; it is also in
`data/chat/permissions.json` while its card is open, so the card can come back after a
restart ("A card waiting across a restart of this server"). A Bash request
may also carry `exact`, the command's exact text from the exact-command hook (below):
memory only, never logged or written to disk, and dropped when the request is answered or
expires.

**The card** (Chat tab) leads with the real thing: the tool, then the preview's fields
parsed from its JSON, the command, file path or address first, each in a monospace block
that wraps, never cut by the page; then the description under "Jarvis's own summary", in a
quieter style. When the server matched the hook's report to a Bash request, the card
shows an "Exact command" block first: each line on its own row with a `↵` where it ends
and a `⇥` for a tab, so two lines can never read as one; a run of two or more spaces, and
any space at a line's start or end, is drawn as `␣` per space (`␣×N` past 8) and named
with its count for a screen reader (board 8b77e6e2, Ultron's L6). What the card hashes is
the exact text itself, never the drawing. Every field is a text node,
never Markdown or a link. When a classifier
block for the same tool came just before (see the hook below), the card says why it is
asking ("Auto mode refused this Read call (Data Exfiltration), so Claude Code is asking
you"). Deny and Allow once are one tap each (Allow took a second one, "Tap again to allow",
until 2026-12-23). In its place neither takes a tap in the first second a card is up, nor in
the second after its words change (`cardWords` in `web/src/lib/orbit/chat.js`: the request, the
"What this card is" lines, why it is asked, whether Allow is there), so a tap meant for something
else answers nothing. A verdict carries the hash of the copy it was tapped on. Enter answers no card. A
Deny-only card shows its reasons and "To allow it, answer in the terminal at the Mac mini." in
place of Allow. After a tap it reads "Deny sent from <device> at 14:02. Claude Code uses
it if the prompt was still open": the page never knows more, because there is no
"closed" signal from Claude Code.

**The verdict route** (`POST /api/chat/permission/<id> {behavior, shown}`) checks, in
order: the owner's login header (another login, or none, is the login's 403, logged
with the login refusals and never counted toward an alert, so a caller that isn't the
owner can't raise one); the write guard; the mode (off answers 403 to any caller from
the owner's login); the device cookie (a refusal with no device behind it is counted
apart and can lock nobody out, alerted past 10 in 10 minutes); the device's lockout (10 refused taps in 10 minutes lock it out of
verdicts for 10 minutes, alerted); the `Origin`
(required, `https`, one of `allowedHosts`) and `Sec-Fetch-Site` (when sent,
`same-origin`); `shown`, the sha256 of `JSON.stringify([tool, description, inputPreview])`
as delivered (with the exact command as a fourth item when the card showed one), which
must match; for Allow, mode `on` (with a channel that reports
`allow`), the device's approver mark, and no Deny-only reason at that moment; and last the device's pace (20 answers a minute, 30 an hour;
"How fast a device may answer" below). Every refusal changes nothing. The verdict line carries
`answeredAt`, the tool, the hash and whether the request was Deny-only; the channel's
inbound stream sends a verdict only when it is the owner's and names its request, and the
channel drops one older than 120 s. More than 8 allows in 5 minutes (`ALLOW_BURST`; it was
3 until 2026-12-08, which the owner's own approvals under parity passed on 8 days in four
weeks, while no real 5 minutes held more than 6), or more than 5 open requests at once
(which also makes cards Deny-only for 10 minutes), are alerted.
A verdict's log line records the card the tap was made on: for a Deny on the copy from
before a change, that copy's hash and `onPreMark: true`.

**How fast a device may answer (since 2026-12-24; NEXT §209).** One device's verdicts are taken at
most 20 times a minute and 30 an hour (`VERDICTS_PER_MINUTE`, `VERDICTS_PER_HOUR` in
`server/lib/approvals.mjs`). A tap past either is refused and logged and leaves its card open, but it is
not a wrong try: from a device that may approve it never counts toward the lockout. What it would
have been refused for anyway counts as ever, however fast it came: the pace is looked at first and
said last, after every other check, so a too-fast tap with a wrong hash, a request that is closed or
unknown, a bad `Origin` or a body that can't be read is refused for that and counted. From a device that may
not approve, a too-fast tap counts too. The answer is a 429 with `limit` (`minute`, `hour` or
`lockout`), `retryAfter` in seconds and the `Retry-After` header. The card then says "Too many answers
in a minute, so this tap was not taken. Try again in 12 seconds.", or the time of day when it is more
than 90 seconds off, and "You can answer now." once that has passed; the buttons work all along. The
hour's line adds "or answer on another device or at the Mac mini". A locked-out device reads what it
did, with the time it ends, and then "The lockout is over. Try again."

Ten of those uncounted taps within ten minutes are told (`approvals-too-fast`), once an hour at most
for a device; that is an alert and locks nothing. A verdict's body is read up to 4096 bytes (a true
one has about 100), and once it is in, the device is read again: one revoked meanwhile gets a 401,
and one whose approver mark went may not allow.

**Parity with the relay (`chat.approvalsRules`).** One request shows in three places:
Claude Code's own prompt, Discord's DM buttons and the page. With the page's own rules
(the default, `"guarded"`: everything under "Deny-only" below) the page offered Deny alone
for most requests, every Bash command among them, while the other two offered Allow for
the same request. On 2026-11-12 the owner decided against that: "I don't want to have to
check multiple spots to find the approve button. If we're approving in Discord, we can
approve in Jarvis OS." Config `"approvalsRules": "parity"` in the `chat` block makes the
page offer Allow and Deny whenever the channel's relay does:

- **Not applied in parity:** the whole Deny-only allowlist below (Bash of any shape can be
  allowed, and a write anywhere: `chat.approvalsBash`, `approvalsBashCommands`,
  `approvalsWriteFolders` and `approvalsWriteProtected` are read but decide nothing); the
  15-minute Deny-only window after a classifier block (the block is still logged, as
  `needs-you: PermissionDenied (Bash), noted; no Deny-only window (approvals follow the
  relay)`, and the next card still says "Auto mode refused this … call, so Claude Code is
  asking you"); the 10-minute window after more than 5 requests are open at once (still
  alerted, with words that say the cards keep Allow); and the ingest-socket check, which
  guards only the block window.
- **Still applied:** the mode (`"off"`, `"deny"`, `"on"`) and the kill file; the channel's
  relay mode and its test switch (the page never offers an Allow the channel would drop);
  the approver mark on the device; the second in which a new or changed card takes no tap; the
  hash of what the card showed;
  the limits on taps and the lockout; a request that came late or repeats an id; config's
  own words in `chat.approvalsDenyOnly`; and how long a card can be answered (as long as
  the channel holds the request, up to 12 hours).
- **Hidden characters** are always shown as `⟦U+XXXX⟧` on the card, in parity too. Whether
  a request that carries one can be allowed from the page is `chat.approvalsHidden`:
  `"deny"` (the default: such a card stays Deny-only, the one case where the page is
  stricter than Discord, which draws those characters as nothing at all) or `"allow"`
  (marked, and Allow offered). The marked set is the cards' wide one, so with `"deny"` an
  emoji built with a joiner or a variation selector, or a no-break space, in a Write's
  text also keeps its card Deny-only.
- **The risk this accepts** is the one Discord's buttons already carry. The relay folds
  each run of spaces in the preview to one (line breaks and tabs stay, as of Claude Code
  2.1.323), so a command's spacing, inside quotes too, can read differently on the card
  from what runs, exactly as in Discord; a field over 3,500 code points arrives
  elided, and the card (which says so) can still be allowed; and a tap on a paired
  approver device now grants what only the terminal or Discord could grant before, so a
  stolen unlocked phone, or a script that ran on this origin, is worth more. The exact
  command from the hook (`"approvalsBash": "exact"`, below) is still drawn on the card
  when it is on, line breaks and all, but in parity it no longer decides anything.
- **Any other value** of either key is a `config:` line and the cautious side
  (`"guarded"`, `"deny"`). Parity needs `"approvals": "on"`; by itself it turns nothing
  on. A start in parity logs `chat: approvals follow the channel's relay (parity): …`
  after the usual line and says so in the start's #pepper alert. Rollback: remove
  `approvalsRules` (or set `"guarded"`) and restart; the kill file works at once.

**A card answered somewhere else.** Claude Code tells a channel when a request opens and
never when it closes (CLI 2.1.322 has `permission_request` out and `permission` in, and
nothing else), so the page can't be told that a prompt was answered in Claude Code or in
Discord. The server closes the card on what it can see: each thread's transcript, read
every 2 s while a card is open (`server/lib/card-watch.mjs`, board 48308589) and each
minute by the sessions pass, and the lead's session moving on, through the needs-you hooks
(`server/lib/answered-elsewhere.mjs`).

Which threads a card may be: every thread of the lead's (his own transcript, or a
subagent's `agent-<id>.jsonl`) with an open call of the card's tool written up to 5 s
after the card was relayed (`cardThreads` in `lib/approval-wait.mjs`; the parser's
`openTools`). In a session written since the channel's current process said hello (the
chat store's `permissionSessionAt`), such a call counts however old it is: a prompt opens
when the call before it in the same response has run, not when its own call was written,
so two Bash calls in one response, the first running 5 minutes, relay the second's card 5
minutes after its call (board 48308589's H1 and board 7d284b3a). In an older process's
session only a call written from 2 minutes before the card counts, since the calls it left
open when it ended stay open in its files for good. All of them, not the nearest: two
threads can each call one tool around one card (the lead's own Bash running while a
subagent's Bash waits at its prompt), and a card matched to the wrong one would close when
that one finished. A card is answered once every one of those calls is: its result is in
(allowed and run, or denied), the thread wrote a new response after it, or an interruption
mark (Esc at the prompt, or the run stopped).

A call can be a Bash card's only when it runs the card's own command (board 71bdc8ad,
`server/lib/call-match.mjs`). Each Bash call carries a key: a hash of its command under the
relay's whitespace fold (`foldWhitespace`, the one the exact-command match uses); the
card's key is that of the exact-command report's text when the card has one, else of the
preview's `command`, and is "not known" for a card cut here, a preview with no command, or
one whose command is elided, masked or cut (`closablePermissions` gives it as `match`).
The watch counts only a call with the card's key as its answer (any open call of the tool
still holds it, as before; a card whose command is not known never closes in seconds, and
says so once: `card-watch: card <id>'s command is not known in full …`), and the sessions
pass never takes an open call of another command for the card's thread. A Bash card no
call of its own command is found for is not judged by a pass for its first 90 s
(`LATE_WRITE_GRACE_MS`, the late line's grace; a turn of the lead's defers it, as for a
card no pass has judged); after that, if a call of its tool by name and time would be
found, the pass takes that one instead and says so once (`chat: card <id>: no call in the
lead's threads has its command 90 s on, so its thread is taken by tool and time …`), so a
preview whose command differs from the transcript's falls back to the old rule rather than
closing a subagent's card at the lead's turn or dropping the lead's card from the waits
(Ultron's 12-17 M1 and L1).
Other tools keep the name-and-time rule: their previews were never checked against the
transcript's input. Why: on 2026-12-17 Claude Code wrote the lead's call line (a call asked
by a settings ask rule) to his transcript about 25 s after the prompt opened, and a
subagent's Bash of another command, answered in that gap, closed the card in 7 s while the
prompt still waited (card uhwpj, board e7427be1; NEXT.md §123). The watch says so once a
card (`card-watch: a Bash call answered near card <id> is not its own call (another
command); it stays open for the sessions pass`). And when the needs-you hooks name the
thread that asked (a `PermissionRequest` ask of the card's tool from 2 s before to 5 s after
the relay, of one of the lead's sessions), the watch also waits until that thread shows a
call of its own (open, or written in the card's window): `card-watch: card <id> stays
open: the thread that asked shows no <tool> call of its own yet`, or `the session that asked
is not read here`. That needs the needs-you matching hooks (NEXT.md §28's script); with the
2026-11-12 entries no ask is ever known and this check passes.

- **Within seconds (the card watch).** While any card is open, every 2 s the watch reads
  only the bytes the lead's transcripts gained: each file from where the last sessions
  pass's read of it ended (that read's `endOffset` and the calls open there), or from its
  start for a small file the pass hasn't read (a new subagent); a line still being written
  is kept and read whole next time; only assistant lines, tool results and interruption
  marks are parsed; every file of a current session is visited each time, a quiet one with
  one `lstat`. A card is judged once the transcripts were read from 2 s past the end of its
  window (relay + 5 s), and closes at the first read that shows no call of its tool open in
  any of the lead's threads (written up to 5 s after the relay, however old) and at least
  one call of it written from 2 minutes before the relay answered after the relay (`chat: 1
  permission card closed, answered somewhere else or no longer asked (its thread's
  transcript shows the call answered): <id>`). A call answered before the card came can't
  be its answer, so it doesn't count. It would rather say nothing: only the lead's
  sessions written since the channel's current process said hello count (his own file now,
  or any of the session's files at the last pass); a top-level transcript in his project
  folder that the pass hasn't read and that was written since then (a new process of his)
  holds every card; so does any of his files that can't be read on as it should (not read
  by the pass and over 8 MiB, a line over 64 MiB, not a regular file, more than 500
  subagent files, a folder that can't be listed, a parse that cut its open calls, more new
  bytes than the 32 MiB one read takes over all files), since such a file could hold an
  open call of any age; and one read before and gone, replaced or cut short since holds
  every card for as long as cards are open. A session's folder or its `subagents` folder
  that is a link or a file (looked at, never followed, before it is listed) holds every
  card as well, and so does a transcript in his project folder that the pass has not read
  and that is no plain file, whatever its age (board 237a2e15, Ultron's 11-27 L3: a
  linked folder was listed from wherever it pointed, and such a transcript was passed
  over without a word). That kind of hold stands for as long as the link is there, where
  the others end at the next sessions pass, and so does a session or `subagents` folder
  that can't be looked at or listed for a reason that lasts (EACCES, EPERM, ELOOP or
  ENOTDIR; since 2026-12-15, Ultron's 12-06 low 4 and his 12-15 low 5: a passing EMFILE,
  ENFILE or EIO holds that look's cards only), so it is told (board
  d057ed73, 2026-12-06):
  seen at two looks five minutes or more apart with no look between that found it gone,
  it is one alert, at most one a day (#pepper the fixed words, `JarvisOS's fast
  close of approval cards is off, first seen N min ago: a link, a special file or a folder
  it may not read sits where one of the lead's session folders or transcripts should be …`;
  ntfy `Approval cards closing slowly`, low priority). A passing error that keeps coming
  back stands too (board 12141eef, Ultron's 12-15 L3 on §106: EMFILE from a leak of open
  files, ENAMETOOLONG or EIO held the cards at every look and was never told): when every
  look of one spell of open cards has hit the same code for five minutes, on a session or
  `subagents` folder, the project folder (any code but ENOENT) or a transcript's read, it
  is the same alert with the code in it (`… every look of the watch … has hit the same
  error (EMFILE) since then …`; a code not shaped like a system error's name reads `an
  error with no code`). Another code, a clean look, a spell with no card open or a tick with
  no channel hello starts it over. The project folder's error has its own `card-watch:`
  line, once a spell, by code (no path); ENOENT there has none. The two kinds keep a day
  each (board 8481d564, Ultron's 12-15 low 2 on §107: an EMFILE told kept a link the same
  day from being told), and a hold that turns from one kind to the other is asked about
  again. An alert that reached neither ntfy
  nor #pepper leaves the hold untold, so a later look asks again, and the send is tried
  again 15 minutes on (since 2026-12-15, Ultron's 12-06 low 2), at most four times in a
  row, then a day on (Ultron's 12-15 low 3). A look happens only while a card is open, so "first
  seen" is the first look that saw it. Cards still close at the minute pass meanwhile.
  With no answered call of the card's tool seen
  in its window, it says nothing; that is the case for a card relayed long after its call
  (unless another call of its tool in its window was answered after it), which the minute
  pass then closes. With no card open it reads nothing and forgets every file. On five
  and a half hours of the 2026-11-26 lead session replayed line by line, with a card for
  each call placed when its prompt could open, none closed before its own call's answer;
  of the 192 cards answered a second or more after their relay, 167 closed (half within
  1.1 s of being judgeable, nine in ten within 4.6 s) and 24 stayed open to the end of the
  replay because an older call of the same tool stayed open in another thread; the minute
  pass holds such a card too (the cost of holding on an open call of any age; NEXT.md
  section 56). On a 2026-11-17 session, 14
  prompts that opened 169 to 342 s after their call all stayed open until answered.
- **Each minute (the sessions pass).** A card whose threads are all past it closes
  (`(its own thread moved past it)` in the line above); a thread the pass did not read
  keeps it. A card a pass found no thread for is asked again at every pass while it stays
  so (board d5aaa1cf, Ultron's 11-27 L1; the first answer used to be kept): a session
  that had written nothing since the channel's hello, its lead waiting at the very prompt
  the card is for, is not current at the card's first pass, and becomes current once it
  writes again, when its open call can be the card's. Threads once found are kept, but
  before a card closes because all of them are past it they are searched for once more, in what
  that pass read (board 66075dc2): with two runs asking for the same command, the second's call
  line may have been written after the first pass. One still at it keeps the card (`chat: card
  <id> stays open: the threads found for it are past it, and 1 more that may be its own is still
  at it`).
- **At the lead's turn (the hooks).** A `SessionEnd` from the lead's session closes every
  request the channel relayed before that hook ran. A `UserPromptSubmit` or `Stop` is his
  own thread moving on, so it closes the cards whose threads are all his own (board
  28644093: on 2026-11-26 a subagent's 17:30Z card was closed at the lead's next prompt
  while the run still waited) and the ones a pass found no thread for; a card one of whose
  threads is a subagent's stays (`chat: 1 permission card kept open at the lead's Stop: a
  subagent's, and its thread has not moved past it: <id>`); a card no pass has looked at
  yet (relayed since the transcripts were last read) has its close held to the next pass;
  with no sessions pass for 3 minutes, every card closes at his turn as before (`chat: 1
  permission card closed, answered somewhere else or no longer asked (the lead's session
  moved on: Stop): <id>`). This reads only the hooks' event and session, so it works the
  same with the 2026-11-12 hook entries and with section 28's. `PostToolUse` is not used:
  the session's other tool calls and its helpers post it while a prompt still waits.

The card turns into "Answered elsewhere" and goes by itself after 4 seconds ("A card that is
over goes by itself", below); no verdict is written and
nothing is sent to the channel; a tap on it answers 409. What this can't do: close a card
the moment the prompt is answered. A denial's result is written at once, but an allowed
call's only when the tool finishes, so a card for a long command stays until it ends (or
the thread moves on); and a card one of whose window's calls is another thread's waits for
that one too. A tap in that gap is written as a verdict and delivered, and Claude Code drops
a verdict for a request that is no longer open (seen 2026-11-12: a Deny tapped 21 s after
the same prompt was allowed in Claude Code changed nothing); the card's own line says
"Claude Code uses it if the prompt was still open". Discord's buttons can't be closed from
here at all: they stay live until tapped.

A request the page could no longer answer (its window over) used to vanish from a page
that connected later; a page that was hidden, or on another tab, for the whole window
showed nothing. Now a new stream is also sent the requests that timed out here in the last
50 minutes and were not closed since, as a card that says "Too late to answer here" and
where to answer; Dismiss keeps it gone. One ended with its channel, or crowded out, is not
sent again. Each request also logs which paired devices
had the chat open when it opened: `chat: request <id> opened with the chat open on
<names>`, or `… with no page open on the chat (a push goes to each device that takes
one)`. A card the gate draws again (its exact text came after it opened, or a mark) is
sent to the open pages with no second approval push, and logs `chat: request <id> changed
(its card drawn again) with …` (Ultron's N3). Each time a card goes out (it opens, is
drawn again, is sent again, or a page's stream opens on it) and some open page will show
it Deny only, the log says on which page and why, in fixed words from
`server/lib/deny-only-log.mjs` (never the request's text), worked out the way the page
does it: the gate's reasons, the approvals part of the last status that page got, and the
device's approver mark. For example `chat: request <id> goes out Deny only (as it opened)
on <name>: the device has no approver mark`, or `… on any page (none had the chat open):
the channel delivers Deny only` (board 135a8fd5). When the channel's word changes what a
page may offer (its first hello after a start, a relay change in a heartbeat, its test
switch), every open page gets the status and then the open cards again at once, not at
its next ping 20 s later, and the log says `chat: the approvals changed (<mode>, relay
<relay>): the status and N open cards went again to M open pages`. Before this, a page
whose stream reconnected between a restart and the channel's hello kept the start's
"deny" status for up to 20 s, and a card that opened then showed Deny only. A page that gets a `changed` 409 draws the
card it carries only while its own copy is still open, so a close that came meanwhile
stays (N1). An open card asked 30 minutes ago or more says "Asked N min ago: check it
still applies." above its buttons (a label, never a gate; A-L2).

**Deny-only (`server/lib/approvals.mjs`, `denyOnlyReasons`)** is an allowlist, not a
security boundary: it makes the riskiest requests need the terminal or Discord. The page
can Deny anything. Allow may be offered only when none of these holds:

- **Anything hidden or unreadable.** A field carries an elision, `[REDACTED]`,
  `(value unserializable)` or a cut; the preview isn't a JSON object; a parsed field (its
  name, or any text nested in it) carries an invisible or direction character, also when
  the preview's text held it only as a JSON escape; config's `chat.approvalsDenyOnly`
  patterns match. "Invisible or direction" is one set for the whole server
  (`server/lib/hidden-chars.mjs`, Ultron's A3, 2026-11-12): Unicode's controls (Cc, C1
  included), format characters (Cf: direction marks and overrides, zero-width
  characters, tag characters), the line and paragraph separators (Zl, Zp), lone
  surrogates and the default-ignorables (variation selectors, Hangul fillers, the
  combining grapheme joiner), from the engine's own tables. The cards add more (Ultron,
  11-12): every space but the ASCII one (no-break, figure, narrow no-break, ideographic
  and the rest of Zs), the braille blank U+2800, private-use characters and unassigned
  code points (noncharacters included), which look like a space, like nothing or like
  whatever a font draws; the log and alert guard leaves those alone. A card keeps tab and
  newline and shows every other one as `⟦U+XXXX⟧`, which is what makes it Deny-only, so
  a Write whose text holds a no-break space is Deny-only too.
- **An input the tool isn't known to take.** Each tool has a short list (`TOOL_KEYS`:
  Bash takes `command`, `description`, `timeout`; Write takes `file_path`, `content`; and
  so on); any other key is Deny-only.
- **Anything outside printable ASCII** in a Bash command, a path, a Glob pattern or a Grep
  glob. The disk folds letters JavaScript doesn't (APFS reads the long s, U+017F, as "s"),
  so such a name can't be judged here. File content and search text are not paths and stay
  free.
- **Bash,** by default (config `chat.approvalsBash`, `"deny"` unless set). Claude Code folds
  runs of whitespace in a relayed preview (the scratch test of 2026-11-13, on 2.1.323,
  found runs of spaces only: line breaks and tabs stay), so the preview alone is not the
  exact command, and a relay that folded line breaks again would make a two-line command
  look like one. With `"exact"` the page may allow a Bash request only
  when the exact-command hook (below) reported its real text and the server matched the
  two; with no report, or two reports that differ, the card is Deny-only. Then two tiers:
  - *Tier 1, one plain line.* The exact text has no line break and no tab and passes the
    grammar in `bashGrammar`: no shell syntax (`` ; | & $ ` > < ( ) ``, quotes,
    backslashes, globs, braces); a command on the list (`pwd date ls cat head tail wc stat
    file du df diff touch mkdir`, and `git [-C <path>] status|diff|log|show|rev-parse`);
    only that command's own options, exactly spelled (so no `--output=…`, no `-f/path`);
    every other word an absolute path that passes the path rules below and is not a file
    that can be run; for git, only `HEAD`, `HEAD~N` or a commit id beside the options.
    Commands that take a free word (grep, rg, echo, which) are not on the list. What it
    leaves open: a file made runnable between the check and the run, and git reading a
    repo's own config.
  - *Tier 2, a listed command.* The exact text equals an entry of
    `chat.approvalsBashCommands`, character for character, line breaks and tabs included.
    Each entry is plain ASCII (line breaks and tabs allowed), at most 2,000 characters, at
    most 50; a list that can't be read is ignored whole. The default is none.
  - Everything else is Deny-only on the page.
- **A write outside the write folders.** Write, Edit, MultiEdit and NotebookEdit (and
  `touch`/`mkdir` in tier 1) need an absolute path inside one of config's
  `chat.approvalsWriteFolders`, by the path as written and by its real path (symlinks).
  The default is no folders: no page Allow for any write. An entry must be absolute (or
  `~/…`), plain ASCII, without `..` or wildcards, and narrower than the home folder; it may
  not be `~/Projects` itself, nor hold or sit inside `~/Projects/jarvis`, `machine-setup`
  or this repo's `server/`, `web/`, `bin/` and `mod/` (so the repo's root is refused and
  its `docs/` is fine), by the path as written and by its real path. A bad one is dropped
  with a `config:` line. At most 40.
- **A protected place, even inside a write folder** (the second layer): `.claude/`,
  `.mcp.json`, `.git/`, `.worktrees/`, `machine-setup`,
  `~/Projects/jarvis/`, this repo's `server/`, `web/`, `bin/` and `mod/`,
  `server/config.json`, `bin/chat-pair`, a shell startup file (`~/.zshenv` and the rest),
  the flag names `approvals-*`, `channel-enabled` and `*-off` in any folder,
  `~/Library/LaunchAgents` or a system folder. In tier 1, a Bash command that only
  names one of these is Deny-only too.
- **Code inside a write folder** (the second layer, continued; a write there would be run
  later by a scheduled job, the next git command, an install, a deploy or the next Claude
  Code session). Generic, in any folder: an existing file with an execute bit; anything
  under `.venv/`, `node_modules/`, `.husky/`, `.github/` or `.vscode/`; any Python module
  or compiled code (`*.py`, `*.pyc`, `*.pyw`, `*.so`: one beside a job's entry point is
  imported ahead of the standard library's); and the names `CLAUDE.md`, `CLAUDE.local.md`,
  `AGENTS.md`, `skill.md`, `.gitignore`, `.gitattributes`, `.gitmodules`, `package.json`,
  `package-lock.json`, `pyproject.toml`, `requirements*.txt`, `setup.py`, `setup.cfg`,
  `conftest.py`, `sitecustomize.py`, `usercustomize.py`, `*.pth`, `Makefile`,
  `GNUmakefile`, `wrangler.jsonc`, `wrangler.json`, `wrangler.toml`, `*.plist`, `.envrc`,
  `_headers`, `_redirects`, `pytest.ini`, `tox.ini` and `.python-version` (compared
  without regard to case). Per folder: config's
  `chat.approvalsWriteProtected`, a list of absolute paths (or `~/…`), each protecting
  that file or everything under that folder, by the path as written and by its real
  path: a repo's `scripts/`, `src/`, `ops/`, a job's `launchd/` folder, a drafts folder
  a job posts from. At most 200 entries; if the list can't be read (not a list, or an
  entry that isn't an absolute plain path) the page allows no writes at all until it is
  fixed, with a `config:` line, since dropping one entry would quietly unprotect a place.
- **A private place, for reads as well as writes:** `~/.claude/channels/`, `~/.ssh`,
  `~/.local/state/jarvis-os/`, `.env` and `.dev.vars` files, keys and credential files, `~/.claude.json`,
  `~/.gitconfig`, `~/.config/git`, `~/.config/gh`, `~/.cloudflared`, `~/.aws`, `~/.docker`,
  `~/.local/bin`, `/opt/homebrew`, `~/.tmux.conf`, `~/Library` (all of it),
  `~/.claude/projects` (transcripts), `~/.gnupg`, `~/.config/gcloud`, any `*_history`
  file, any `browser-profile` or `.wrangler` folder, and this repo's `server/config.json`
  and `server/data/`; and any folder that holds one of them
  (`~`, `~/.config`, `~/.claude`, this repo's root, `/`), since a search rooted there
  would reach it. Also any path through another name for the disk (`/System`, `/Volumes`,
  `/.vol`, `/.file`, `/.nofollow`, `/.resolve`): `/System/Volumes/Data/Users/…` is the
  home folder again, and the real path does not fold it back.
- **A path that can't be pinned down:** relative (Read, the write tools and a channel
  tool's `files` need an absolute path), with a `..` part anywhere, whose last part is a
  symbolic link (`lstat`), or, for a write, with a space in it (the relay folds
  whitespace, so the real name can't be known). Paths are compared
  lower-cased, with `~` resolved and the real path of the deepest existing parent
  (`realpathSync.native`, which answers each name as the disk stores it).
- **A channel reply's `files` outside the outbox.** A reply tool of either channel
  (Discord's or the Jarvis OS one) can attach any file the session can read, so the page
  may allow `files` only inside `~/.local/state/jarvis/outbox/`, by the path as written
  and by its real path; the private-place rules still apply inside it.
- **Glob and Grep** without an absolute, literal folder in `path` (the session's working
  folder isn't known here); with a wildcard in that folder; rooted at `~/Projects` itself
  (every repo at once); or with a pattern (Glob) or
  glob (Grep) that is absolute, has a wildcard in a folder name (a whole `**` is fine), or
  names a private place. Grep reads what its glob picks, so there the last part must be a
  literal name or `*.ext`, and not one that picks key files. A Grep rooted in a project
  folder can still read an `.env` inside it: the page can't see the folder's contents.
- **WebFetch** of anything but a plain `https` address with no query string on a short
  list of documentation sites; **any tool not named here.**

After a classifier block in the lead's session, every card is Deny-only for 15 minutes.

**Approvers.** Every paired device sees cards and may Deny; only a device with the
approver mark may Allow. The mark is set only on the Serve host, over the admin socket:
`bin/chat-pair approver <device id or "name"> on|off` (`--devices` shows both); each change
is alerted, and a revoke clears it. An id is matched first, and a name only when no active
device has that id; a pairing whose name looks like an id (16 hex characters; and, once
NFKC folds it and its combining marks are taken out, exactly 16 letters, digits or
symbols of any script with no space or punctuation, which catches full-width digits, a
Cyrillic letter in place of a Latin one, a mark after an id, and a symbol that reads as
a letter, such as the music flat for a b; boards 334dbd97, 70cb9658) is refused at its start, and so is
one that holds a character that shows as nothing or as something else (a zero-width
space, a word joiner, the braille blank: the cards' set, `lib/hidden-chars.mjs`; an
emoji written with its hidden joiner or variation selector too), so a name can never
stand in for another device's id (board 0fa88ee3, L3; board ee05add0). `chat-pair`
prints every name with such a character shown as its code (`⟦U+200B⟧`). **To name a
device, copy the first column of `bin/chat-pair --devices` (its id), never the name.** Once an approver device has Face ID set up, `on` is
only asked there and done after Face ID on that device (next paragraph), and so is `off`
for the last device that has it. A device paired anew (a home-screen app removed and
added again, cleared site data) starts with no mark, so its cards are Deny-only: each
says why ("this device has no approver mark yet") and folds the way to it under "How to
allow from this device", with the command for that device by its id (`bin/chat-pair
approver <id> on`; by the id, since a name typed on a phone can hold a character a Mac
keyboard types otherwise, such as a curly apostrophe, and then names no device). Once the
mark's card is confirmed, the page reads its own record again and Allow shows without a
reload (it does so whenever an ask ends, and whenever its stream opens: back from the
background; board 880d0333; an answer applies when no newer one has applied and no reset
came since, so a newer read that fails leaves an older good answer in force). The same mark lets a device stop a live agent
(Live agents, "Stop"), after Face ID is set up: the first passkey is confirmed with
`bin/chat-pair passkey <CODE>`, every later one on a device that already has Face ID.

**What the admin socket does alone, and what it only asks (live since 2026-12-09, board
14c24c04; Ultron's 12-08 M1; the passkey and last-holder rows live since 2026-12-09, boards
0a4fdfbb and 5cf02159; the wait after a refusal, the card's tap delay and each opener's
share merged 2026-12-09, Ultron's 12-09 M1; the wait after a cancel and after a start,
the timeout's note and the late answer's line live since 2026-12-10 01:52Z, board d047203e;
the two pairing files failing closed, and the last refusal kept apart, staged 2026-12-09 on
`jos/files-closed-1210`, board 087549a9).** The admin socket is 0600, which keeps other users out and
nobody else: any process running as this user can reach it, and can also start a pairing
on loopback with a made-up `Tailscale-User-Login`. `bin/chat-pair`'s terminal check is in
the tool, not the socket. So the server itself no longer grants from the socket's word
what a person should grant:

| On the socket | What the server does |
| --- | --- |
| `chat-pair <CODE>` (`POST /admin/approve`) | Approves only while **no device is paired**: the first device, or the way back after every device was revoked. With one paired: 409, an alert (`machine-refused`, at most one per 10 minutes), no try counted against the code. A later device is approved from a paired device's page (Chat, the menu, Settings, Approve another device), which takes that device's cookie. |
| `chat-pair approver <device> on` | While **no approver holds a Face ID passkey**: set at once, as before (the first approver). Once one does: an *ask* (below). |
| `chat-pair approver <device> off` | Set at once, and a passkey goes with it. Except for the **last device that holds a Face ID passkey**: with it gone the socket alone would make approvers and confirm passkeys again, so that off is an *ask*, confirmed with that device's own Face ID. |
| `chat-pair shortcut-code <name>` | Always an *ask*. With no approver holding a passkey: refused (409, alerted). A paired device's page still makes a code by itself (its cookie is its right to send). |
| `chat-pair passkey <CODE>` | Confirms only the **first** passkey, while no approver device holds one (the code is shown only on the device that made it, and the name is typed back). Once one does: 409, an alert (`machine-refused`), no try counted. |
| `--devices`, `shortcuts`, `shortcut-revoke` | As before (`--devices` leaves revoked rows out and counts them; `--devices --all` lists them). |
| `chat-pair forget-revoked [--older-than <days>]` (`POST /admin/devices/forget`) | Takes the revoked rows it lists out of `devices.json`, at once, with no ask: a revoked row grants nothing ("Revoked rows", below). The route answers any caller on the socket: `bin/chat-pair` runs it only at a terminal on the live socket and waits for a typed `yes` first, but those checks are the tool's alone, so the alert and the log lines are the record of what went. Refused while pairing is closed. |

Every row above that grants something rests on the server knowing who is paired and who
has Face ID. A start that could not read `devices.json` or `passkeys.json`, or found one
gone, knows neither, and grants none of it: each of the first five answers 503 and says
which file ("When a pairing file is lost or unreadable", below), and so does
`forget-revoked`, which would write `devices.json`.

**Revoked rows (board f590c8c1).** A revoked device keeps its row in `devices.json`
(`revokedAt`, the mark off, no push subscription; its passkey went at the revoke), so
the file is never an empty list while a device has ever been paired. The lists leave
those rows out by default: `bin/chat-pair --devices` prints `N revoked rows not shown`,
`--devices --all` lists them, and the Settings sheet has "Show revoked (N)".
`bin/chat-pair forget-revoked` (or `--older-than <days>`, those revoked at least that long
ago) lists them, waits for `yes` at the terminal, and takes them out. The terminal and the
`yes` are the tool's checks, not the server's: `POST /admin/devices/forget` takes the
revoked ids it is sent from any caller on the socket, with no prompt (board 0fa88ee3, L1),
which is why the alert and the log lines below matter. It names the ids it
listed, so it takes out no row it did not show; an active id among them refuses the
whole call. No Face ID is asked: nobody can use a revoked row (no cookie of it
authenticates, it holds no mark, no passkey counts for it), so who is paired, who may
allow and who holds Face ID read the same at the next start, and so do the pairing
note and the start's `pairing:` line (a test boots the server over the files before and
after). The list is never left empty: when every row would go, the one revoked last
stays, because a start reads an empty `devices.json` as broken and closes pairing. Each
call that takes rows out is one alert (`devices-forgotten`, its names) and one log line
per row (`device-forgotten`: the whole id, when it was paired and revoked), which is the
audit trail that is left. A `passkeys.json` row still on file for a device that is gone
counts for nothing, exactly as for one that is revoked. So does a Shortcut key whose code
such a device made: a revoke takes those keys at once while Shortcut keys are on, and every
start with keys on revokes, alerted, each key whose maker is no active device ("Shortcut
keys", the start's sweep), which covers a device revoked while keys were off and one whose
row was since taken out.

Two things a paired device's page does are asks too, for the same reason (they lead to, or
go around, the state where nobody has Face ID):

| On a paired page | What the server does |
| --- | --- |
| Set up Face ID (the Stop or Restart Jarvis sheet) | The first passkey: a code for `chat-pair passkey`, as above. Once any device holds one: an *ask*, for a new passkey and for a device's replacement of its own. A device that holds a passkey confirms it; a replacement can be confirmed by the device's own old passkey, which counts until the new one does. No code is sent. |
| Revoke (Chat settings) | At once, from any paired page, so a lost device can always be revoked while another device has Face ID. The **last device that holds a passkey** is revoked only with its own Face ID: 202, and an *ask*. |

An *ask* (`server/lib/machine-asks.mjs`): the socket's call answers 202 with the ask's id, a
4-letter check word, and a ticket only that caller gets (a page's ask answers the check
word to the page that asked, and no ticket). Every paired device's Chat tab
shows a card ("The Mac mini asks", or "<device> asks" for a page's, with what is asked,
the device it is about with the first 6 characters of its id, and the check word; the
status carries it as `machineAsk`, with the devices that can confirm, pushed to open
streams at once). Confirm is offered only on a device that holds a passkey; an approver
device without one gets Refuse alone. An approver device that holds
a passkey confirms it: `POST /api/machine-ask/<id>/challenge`, the browser's Face ID sheet,
`POST /api/machine-ask/<id>/confirm`; the challenge is issued for that device and the
purpose `machine-ask:<id>` (`lib/stepup.mjs`, the step-up a Stop and a Jarvis restart use),
so an answer made for a stop, another ask or another device confirms nothing. Any approver
device may refuse (`…/refuse`, no Face ID). The three routes take the owner's login, the
write guard, no `Authorization` header, a paired device, the page's own https Origin and
an approver device. Only after Face ID does the server set the mark or make the code;
`chat-pair` waits, reading the outcome with its ticket (`POST /admin/ask`), prints the
check word so the card can be matched to the terminal, and prints the result (a Shortcut
code goes to the ticket's holder once, never into a status, an event or the log). One ask
waits at a time, for 5 minutes, and a second is refused rather than put in its place
(its refusal says: if you did not start the one that waits, refuse it);
at most 6 open in 10 minutes, and of those at most 3 from one opener (the socket is one
opener, each paired device's page another; a page whose device is no approver gets 1, so
it can't hold the slot or use up the others' room); Ctrl-C, Ctrl-\, a closed terminal or
a kill cancels (`POST /admin/ask/cancel` on SIGINT, SIGQUIT, SIGHUP and SIGTERM, caught
from before the call that opens the ask, so a signal that beats the server's answer
cancels the card the moment it opens). An ask is
alerted (`machine-ask`: the first in 10 minutes pushes, later ones are logged and counted
into one push, `lib/chat-alert-limit.mjs`); its end is a log line (`machine-ask-ended`), since what was done
alerts itself. The start logs one line: `pairing: N devices paired, so the admin socket …`,
or `pairing: CLOSED: <file> …` when a pairing file could not be read or is gone.

A card is answered by a thumb, and Refuse takes no Face ID, so a card must not change
under one: a process holding an approver device's cookie could refuse the real card and
ask for something of its own (a passkey for that device, say), and the second tap would
land on it (Ultron's 12-09 M1). Three things stand in the way, until the check word is
typed rather than shown (an open choice):

- **Nothing new is asked for 30 s after a refusal** (`ASK_REFUSED_WAIT_MS`), nor after an
  ask was taken back because its device went (below), nor after a cancel, nor in the first
  30 s of a start of the service. A cancel counts because `bin/chat-pair` cancels its own
  ask on a signal and any process of this user may send it one: without the wait such a
  process ends the real card and opens its own in the same moment, with no cookie at all
  (Ultron's 12-09 medium, board d047203e). A start counts because the wait is kept in
  memory and whoever can restart the service runs as this user; no file is kept for it.
  So your own Ctrl-C costs 30 s too: `chat-pair` says so as it leaves ("cancelled: nothing
  was done (a new ask can open in 30 s)"). It says "cancelled" only when the server said
  so: when the cancel never reached it, "could not reach the server to cancel; a card may
  still be waiting — refuse it on a device", and when the server refused the cancel (the
  card had just been answered), "not cancelled: …". The try answers 429 with how the last card
  ended and how long is left; a Face ID set-up hears it before the device makes a
  passkey. What needs no ask is done as ever, in a start's first 30 s too (a revoke of a
  device that is not the last holder; the first device, the first approver and the first
  passkey while nobody has Face ID).
- **The next card says how the last one ended**, on every device, for as long as it shows:
  "The last card was refused on <device> 40 s ago. If you did not refuse it, something
  else did …" (`machineAsk.after`: `{ outcome, by, ago }`, for an ask opened within 10
  minutes of that end). The outcomes are `refused`, `withdrawn` (taken back), `cancelled`
  ("cancelled at the Mac mini"), `restarted` ("JarvisOS restarted on the Mac mini … so it
  no longer knows how the last card ended") and `expired` ("timed out unanswered": said
  with no wait before it, since nothing can make a card time out in under 5 minutes). A
  card that Face ID answered leaves no note. `bin/chat-pair` prints the same as a `Note:`
  line before it waits. That note is of the last end, so a later end takes its place. A
  refusal on a device, and a taking back, are the ends that name who made them, and must
  not be re-worded by a cancel or a restart after them, or cleared by a card that was
  confirmed. So the last of those is kept apart (`machineAsk.named`, the same fields) and
  said beside the first note, for an ask opened within 10 minutes of it, whatever ended in
  between: "An earlier card was refused on <device> 3 minutes ago. If you did not refuse
  it, something else did …". It is kept in `server/data/chat/last-named-end.json` (0600:
  the time, `refused` or `withdrawn`, the device's name), so a restart inside those 10
  minutes still says it, beside "JarvisOS restarted …"; what a start reads from that file
  is checked (one of the two ends, a time no later than now, the name cleaned), and a file
  that can't be read is no note. The 404 of a late answer still speaks of the last end.
- **A new ask is a new card**: the page keys the card by the ask's id, so nothing of the
  last card stays (no error left showing, no button mid-tap), and Confirm can't be tapped
  for 2.5 s after a card appears (`ASK_ARM_MS`). Refuse is live after a second, and both wait a second whenever they move.

An ask ends with what it was about: when a device with a Face ID set-up waiting is revoked,
or loses its approver mark, its card goes at once (`machine-ask-ended`, "was taken back"),
not when someone refuses it or its 5 minutes run out.

An answer can reach the server after its card ended: Face ID takes a moment, and another
device may refuse the card meanwhile. The 404 then says how that card ended ("that card
was refused on <device>", "was cancelled at the Mac", "timed out", "was already confirmed
on <device>"; only for the last card that ended, to an approver device that names its
id). The card is off the page by then, so the Chat tab says it in the card's place, until
dismissed: "Your Confirm came too late: that card was refused on <device>." The same line
carries "Face ID passed, but it could not be done: …" when the card went with that.

A passkey counts once its row is on disk (the file is written first, the list in memory
changed after), and only for a device that is a paired approver when the file is read at
start. A row left behind for any other device (a stop between the two files' writes, a
removal that could not be written) is taken out of the file at start, so it can't count
again if the mark comes back; the start's `stop: N Face ID passkeys on file …` line says
how many. When `devices.json` itself could not be read (missing, not JSON, no list, an
empty list, an entry that is no device's row), every device looks unpaired: no row counts,
none is taken out of the file, and pairing is closed for that run ("When a pairing file
is lost or unreadable", below). That taking out
goes one way: a row removed at a start does not come back when `devices.json` is put
right afterwards, and the device sets Face ID up again. So the two files are one backup
(below).

A new install, in order: pair the first device and approve its code at the Mac
(`bin/chat-pair <CODE>`, a terminal); mark it approver (`bin/chat-pair approver <id> on`,
direct while nobody has Face ID); set up Face ID on it (the page's Stop or Restart Jarvis
sheet, then `bin/chat-pair passkey <CODE>`); from then on later devices are approved on its
page, and later approvers, later devices' Face ID and Shortcut codes asked at the Mac are
confirmed on it with Face ID. Set up Face ID on a second device soon: one holder is one
device to lose.

**When a pairing file is lost or unreadable (board 087549a9, merged 2026-12-10; the
passkey mark, the retries and the check's new-install answer merged 2026-12-10 as
02706ff, board 66782e2b; the note's queue, retries and page and the check's two new
lines staged 2026-12-11 on `jos/lows2-1211`, the same board).** "No
device is paired" and "no approver has Face ID" are the two states in which the Mac's
socket grants things by itself, and the server reads both from two files at its start:
`server/data/chat/devices.json` and `passkeys.json`. It used to take a file it could not
read, could not parse or did not find for an empty one, so a deleted file and a restart
led straight back to a new install's reach. Now each file is one of three things at a
start (`server/lib/pair-files.mjs`):

- **read**: a list of rows as the server writes them.
- **broken**: the file is there and is not that. It can't be read, is not JSON, is not a
  list, holds an entry that is no row, or (`devices.json` only) is an empty list. The
  server never writes an empty device list, because a revoked device keeps its row (and
  `forget-revoked` always leaves one: "Revoked rows", above); an
  empty `passkeys.json` is what it writes when the last passkey went, and reads (but see
  "no passkey counts", below). A file that can't be read is tried three times over about
  a second before it is called broken, so one failed read does not close a whole run; a
  file that is not there, or was read and is not the list, is not tried again.
- **absent**: no such file. That is a new install only if nothing says the file was ever
  there. What says so is a note outside the data folder,
  `~/.local/state/jarvis-os/pair-files-seen.json` (0600, each file's name and when it was
  first seen; written when a start first reads a file or the server first writes it), so
  a data folder that was wiped, cleaned (`server/data/` is untracked: `git clean` takes
  it) or restored empty does not read as a new install. Two more things say it:
  `passkeys.json` there with no `devices.json`, since a passkey is only made for a paired
  device; and a note that is there and can't be read, which proves nothing was never
  there. Otherwise an absent file is a new install's, and everything works as it did.

One more thing is read at a start: **whether any passkey counts** (a row counts only for
a device that is paired and marked approver in `devices.json`). The note keeps a mark for
it, `"passkey-held"`: set when a start or a write of the server's counts a passkey, and
taken off only when the running server itself writes a list in which none counts (the
last holder's approver mark taken off, or its revoke, each of which waits for that
device's Face ID). So a start that finds the mark and no passkey that counts did not get
there through the server: `passkeys.json` was emptied to `[]`, its rows were swapped for
rows that count for nothing, or the holder's row in `devices.json` was marked revoked or
unmarked by hand, or came from an older backup. That start is closed too ("passkeys.json
holds no passkey that counts, though the note says one counted before: either the files
were changed outside this server (…), or this server took the last one away and a write
of that failed or was cut short"), and the rows that count for nothing are **not** taken
out of the file as they otherwise are, so putting the right `devices.json` back brings
the passkeys back. The words name both causes, because the server's own taking away can
end there too, losing nothing: a stop between its write of the list and the note's, a
note it could not write, or a removal whose write of `passkeys.json` failed (the row is
still on file at the next start, and was the last). The way out of each is the
break-glass's last step, removing the note.

The note itself is written in the server's own order: what it owes (a file's name, the
mark on or off) is worked out from the last count the passkey store told it, inside one
queue, so two quick writes of `passkeys.json` can't leave the mark off with a passkey
counting. A note that can't be written is tried three times over about a second, then
paged (ntfy "Pairing note not written", #pepper with the code and what a start would
get wrong) and tried again every 5 minutes until it is; `pairing: the note
(pair-files-seen.json) was written on a later try` says when. It is said and paged once
for each change it owes in one spell: a spell that comes to owe another change (a file
added, the mark owed the other way) is paged again in that change's words, and a spell
that ends with nothing owed (`… owes no change any more`) makes the next failure a new
one.
Without the mark (an install that never set up Face ID, or whose last passkey the server
took away), no passkey counting is "no approver has Face ID", as before. A note that
can't be read closes this case as well: nothing says a passkey never counted.

A broken file, an absent one that was there before, or passkeys of which none counts
though one did, **closes pairing for that run**.
The start logs `pairing: CLOSED: devices.json is gone, though it was there at an earlier
start. …` and pages at once, at high priority, through ntfy and #pepper (the way that
needs no paired device): ntfy says "Paired-device list lost or unreadable" or "Face ID
passkeys lost or unreadable", #pepper the file and the reason (an error's code, never a
path); a page that did not go is tried again every 5 minutes until one does. While
closed:

- the admin socket approves no pairing code, sets no approver mark, takes none off,
  confirms no passkey and asks for no Shortcut code: each answers 503 with the file and
  the reason, and is reported (`machine-refused`);
- no page can start a pairing, and no device can start a Face ID set-up: the Stop or
  Restart Jarvis sheet's Set up Face ID answers with the file and the reason, before the
  device makes a passkey nothing could confirm (and a Face ID challenge asked with no
  passkey read answers the same, not "set up Face ID on this device first");
- nothing is written over the file as it was found, and nothing in the place of one that
  is gone; passkey rows are never pruned against a device list that was not read;
- what was read still serves: with `passkeys.json` at fault the paired devices open the
  page, chat and answer permission cards as before, and a paired page can still revoke a
  device (at once: no Face ID can be asked; a closed run never takes the note's mark off,
  so if that was the last device with Face ID the next start is still closed, and the
  way on is the break-glass below). With `devices.json` at fault no device is known, so
  every page shows the pairing screen, and its try says why.

To put it right, at the Mac: stop the service and put both files back from one of the server's
own copies ([Pairing closed over a lost file](pairing-copies.md): `bin/pair-copies`, which checks
them itself) or from the same backup (below), or fix what made the file unreadable (if no passkey counts because the last
holder is truly gone, the break-glass below is the way), then check before starting:

```sh
node server/pair-files-check.mjs
```

It reads the two files and the note with the server's own checks (the same count of
which passkeys count, the same three tries of a file it can't read), writes nothing, and
prints the two folders it read, each file's state and what the next start would conclude
(never a device, a name or a number). For paired devices with Face ID it ends `the next
start: pairing open`, exit 0; closed is exit 1, with the start's own words. `--data
<folder>` and `--state <folder>` point it at other folders. Run it before any restart
that follows an edit by hand, too.

A folder with neither file and nothing noted is a new install, where the socket approves
the first pairing code. That is also what the **wrong folder** looks like (the check run
in a worktree, whose `server/data/chat` is empty, or a mistyped `--data`), so the check
says `NEW INSTALL:` with the folder it read and exits 3, never "pairing open". Run it
with `--new-install` when a new install is what is expected: it then exits 0 and still
says so. The flag allows a new install; it changes nothing else.

Two more lines, neither of which changes the exit code: `NO DEVICE PAIRED:` when
`devices.json` holds no active row (the socket would then approve the first pairing code, as on
a new install; the last line ends `pairing open, with no device paired`), and
`pair-files-seen.json: does not say that a passkey counts, though one does` when the note
lacks the mark (a note the server could not write, or an install from before the mark;
the next start that counts one writes it).

To begin again as a new install on purpose (every device pairs anew): with the service
stopped, move `devices.json` and `passkeys.json` out of `server/data/chat/` and remove
`~/.local/state/jarvis-os/pair-files-seen.json`; `node server/pair-files-check.mjs
--new-install` then passes, and the next start says `0 devices paired`.

**When no device can confirm (break-glass).** Two states have no way out through a page
or the socket: every paired device has lost its cookie (cleared site data, a wiped
device), so no page can revoke or approve and the Mac still refuses a pairing code; or the
only device with Face ID is lost, so nothing can confirm an ask, its own revoke included.
The way out is at the Mac, in the files, with the server stopped (it keeps both files in
memory and writes them back, so an edit under a running server is lost): stop the
service ("Run it as a background service"); in `server/data/chat/devices.json` give each
lost device's row `"revokedAt": <now in ms>`, `"approver": false` and `"push": null`; in
`server/data/chat/passkeys.json` remove the rows whose `deviceId` is one of those ids
(the start takes out any you leave: a row counts only for a paired approver); if that
leaves no device with Face ID, also remove the note,
`~/.local/state/jarvis-os/pair-files-seen.json`: it says a passkey counted, and a start
that then finds none closes pairing instead of handing the Mac its reach back (the start
writes the note anew from the two files it reads); run
`node server/pair-files-check.mjs` (a slip that leaves a file unreadable, a device
list emptied instead of marked, or the note left in place closes pairing for the run:
above; it must end `pairing open`); start the service. Its start line then says what the socket does again: with no device
left, `bin/chat-pair <CODE>` approves the next first device; with no passkey left, the
approver mark and the first passkey are the Mac's, as on a new install. Both files are
0600 and read at start, and nothing but this user can write them.

Back up and restore `devices.json` and `passkeys.json` together, from the same moment,
with the server stopped (the server's own copies are kept so: [Pairing closed over a lost
file](pairing-copies.md)). The start reads the passkeys against the devices and takes out
every row whose device is not a paired approver in that `devices.json`, for good: an
older `devices.json` beside a newer `passkeys.json` loses the passkeys of every device it
lacks, shows revoked or shows unmarked (unless that would leave none counting where one
counted before: then nothing is taken out and the start is closed, above); an older `passkeys.json` beside a newer `devices.json`
brings back a passkey that was replaced since. Copy both before any edit by hand, and
run `node server/pair-files-check.mjs` before the start (below): a file the start can't
read closes pairing for the whole run.

What this does not close, since all of it is this user's own: the two states with nobody
to ask stay the machine's alone (no device paired; no approver with a passkey: a new
install, or after the break-glass above; no off, revoke or passkey leads back there
without Face ID on the last device that holds one); a paired device's page may revoke
any device but that last holder; one ask holds the one slot for up to 5 minutes, so a
process that keeps asking can hold it for its share (3 asks in 10 minutes from the
socket or an approver's page; each ask is alerted, and Refuse frees the slot after 30 s),
and two openers together (the socket and a paired device's cookie, or two cookies) can
use all 6, so the slot can be kept busy for as long as they go on. A cookie's part ends
with a revoke of the device it belongs to, from another paired page (Chat settings,
Revoke): that is done at once and needs no ask and no free slot, for any device but the
last one with Face ID; the alert and the card name the device whose page asked. The
socket's part is a process running as this user, which only finding it ends;
a process holding an approver device's cookie can still refuse every ask; the check word
is shown on the card, so a card opened by something else right after the wait is told
from the expected one only by reading it; a restart of the service forgets the counts of
who asked how often (not the wait: a start begins with it); and
`server/data/chat/devices.json` and `passkeys.json` are files this user can write (read
at start). A start tells a file that is gone or damaged from one that was never there,
and passkeys of which none counts any more from an install that never had one (above),
and nothing more: a file written well by something else is taken as written (a row of
its own in `devices.json`, with a passkey row of its own for it in `passkeys.json`), and
whoever can write both the data folder and the note in the state folder is past all of
it: both files removed together with the note is a new install, and `passkeys.json`
emptied or removed together with the note is a paired install with no Face ID yet, where
the Mac sets the approver mark and confirms the first passkey. Only a separate user
account for the server would close that. A stop of the server in the instant between its
own write of the emptied passkey list and the note's (or a note that could not be
written then, which the log says) leaves the mark behind, and the next start closed
until the note is removed. While pairing is closed a
paired page's revoke is done at once, the last holder's too, since no Face ID can be
asked (the next start is then closed, not the Mac's: above); and a Shortcut key made
before the loss still sends.

**Who can answer.** The relay reaches only the session that loaded the channel, the lead's.
Its prompts can be answered at the terminal, in the Discord DM, through Remote Control
(`--remote-control`), and on the page; the first answer wins. In auto mode most prompts
are the classifier's fallbacks, so any surface can approve what auto mode refused: the
owner accepted that risk (2026-11-11), and the Deny-only window below narrows it.

**The classifier-block hook.** A `PermissionDenied` hook (auto mode's refusals only) posts
to the needs-you ingest on the ingest socket. It decides nothing: it runs `async`, its
output is ignored, and the server only logs it and, for the lead's session (or one the
sessions panel can't name; another agent's own `--agent` run doesn't count), makes page
cards Deny-only for 15 minutes. Only the tool's name and the classifier's reason are read
(the reason only as a bracketed rule name or one of two fixed phrases); the tool's input
never leaves the session. The entry, for `~/.claude/settings.json` (the owner adds it):

```json
{
  "hooks": {
    "PermissionDenied": [{ "hooks": [{ "type": "command", "async": true, "command": "/usr/bin/jq -c '{hook_event_name,session_id,tool_name,reason,at:(now*1000|floor)}' | /usr/bin/curl -q -s -m 3 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/needs-you -H 'Content-Type: application/json' -d @- >/dev/null || true" }] }]
  }
}
```

**The exact-command hook.** The relay's preview can't say whether a Bash command has one
line or two, so a second hook reports the command's real text. It is a `PermissionRequest`
hook, which Claude Code runs just before it asks for permission, with the tool's whole
input (`tool_name`, `tool_input`, `session_id`; hooks reference, checked 2026-11-11 for
CLI 2.1.322). That event's hooks *can* decide a request, so this one is built so that it
never does:

- it prints nothing (jq's output goes into curl, curl's and every error go to
  `/dev/null`), and "exit code 0 with no output means the hook has no decision to
  report, so the tool call continues through the normal permission flow" (hooks
  reference);
- it always exits 0 (`|| true`), whether jq, curl or the server fails, and it sets no
  `onFailure`, so even a failure or a timeout "renders no decision";
- its matcher is `Bash` only, it is not `async` (the report must land before the prompt
  is relayed), and it is limited to 3 seconds (curl to 2), after which Claude Code goes
  on without it;
- it sends four fields to the ingest socket: the event, the session id, the tool name
  and the command. The description, the working folder, the transcript
  path and the permission suggestions stay in the session.

`POST /api/ingest/exact-command` (on the ingest socket only, like every ingest) takes a report
only when `hook_event_name` is `PermissionRequest`, `tool_name` is `Bash` (a `Bash`
matcher also fires for Monitor commands; those are refused) and the command is at most
4,000 characters. The server keeps it only in `"exact"` mode with approvals on, only when
the session is the lead's by name (the sessions panel; any other session's report is
dropped unread), in memory only, for 2 minutes, at most 40 reports. The log line says
what became of it (`exact-command: a Bash report, from the lead's session, kept for 2
minutes`), never the command or the session; at most 30 such lines an hour
(`EXACT_LOG_MAX`, board ddb2abf7), and when more came, one line at the hour's end counts
them by outcome (`exact-command: 3 more Bash reports in the last 60 minutes, past the 30
lines logged one by one (2 kept, 1 not the lead's, dropped)`).

When a Bash request then arrives over the relay, the server matches by content, not by
any id (the relay carries none): among the reports received from 1 second before the
channel got the prompt to 2 seconds after, it takes those whose text, with each run of
spaces folded to one by the server's own rule (`foldWhitespace`, the relay's: line breaks
and tabs untouched), equals the preview's command character for character (or equals it
outright, for a relay that did not fold). Exactly one distinct text is the match: the
card shows it and the `shown` hash covers it. A report in the window that matches only when
every run of any whitespace is folded (the channels reference's rule, and this server's
before the 2026-11-13 test) says the relay has changed: nothing is matched by it, and it
raises `approvals-fold-drift`, at most once a day (board f9e44a19). A listed command
(`chat.approvalsBashCommands`) with quotes or backslashes is kept, with a `config:` line at
each start saying its spacing must match exactly. The hook reports about 20-25 ms after the
relay (measured 2026-11-13), so the card usually opens first, with no exact text; the
report, when it comes inside the window and is the card's one candidate, gives the card
its text, and the card is sent to every page again. A tap made before that is judged on
the card it was made on: in guarded mode that card is Deny-only (no exact text yet); in
parity it can be allowed as relayed, and an Allow made on it after the text arrived gets
the `changed` 409 below, a Deny counts. Two that differ are Deny-only with an alert (`approvals-exact-conflict`): the
rival counts while it is kept (2 minutes), inside the window or outside it, and also when
it arrives after the card opened: each kept report rechecks every open Bash card that
shows an exact text at once, so the mark outlives the report (cards live up to 12 hours),
and a marked card is sent to every page again; so a forged report (any local process can post to the
ingest socket) can only tie with the real one, never replace it. When the 40-report cap
pushes a report out, every match is a conflict until that report would have been
forgotten (alerted with `evicted: true`), so a flood can't push the real text out and
leave a forged copy alone. None is Deny-only. In parity (`chat.approvalsRules`), a conflict
is a mark, never a gate: the card loses its exact text, shows the relayed preview with a
note to check the terminal (`exactNote`, covered by the shown hash), and keeps Allow; an
Allow tapped on any earlier copy of the card (folded, or with a text it gained late) gets a 409 with `changed: true` and the card as it is now, which the page
draws (not counted toward the device lockout), while a Deny tapped on it counts. A text with anything but printable ASCII, line breaks and tabs is never shown
as exact (a carriage return included), and a preview with an elision or a `[REDACTED]`
mask gets none. What the design leans on, and the scratch test (NEXT.md §10, exact Bash
step 10, with the kit `bin/exact-hook-check.mjs`) checks before `"exact"` is turned on: that the hook's post lands within the window of the
relayed request (in auto mode's fallback prompts too), and that Claude Code's fold and the
server's agree. If either fails, nothing matches and Bash stays Deny-only: the hook's
absence is never an Allow.

The entry, for `~/.claude/settings.json` (the owner adds it, after the security review
has re-read it; the dashboard never writes that file):

```json
{
  "hooks": {
    "PermissionRequest": [{ "matcher": "Bash", "hooks": [{ "type": "command", "timeout": 3, "command": "/usr/bin/jq -c '{hook_event_name,session_id,tool_name,command:.tool_input.command}' 2>/dev/null | /usr/bin/curl -q -s -m 2 --noproxy '*' --unix-socket \"$HOME/.local/state/jarvis-os/ingest.sock\" -X POST http://localhost/api/ingest/exact-command -H 'Content-Type: application/json' --data-binary @- >/dev/null 2>&1 || true" }] }]
  }
}
```

No other hook on the machine may return `updatedInput` for a permission request (a hook
that rewrites the command after the card was shown would make the exact text a lie): the
security sweep checks that, and that this entry is present and unchanged. The test suite
runs this very command against a scratch server: the body is the command character for
character (line breaks, tabs, CRLF, leading and trailing spaces), nothing is printed, and
it exits 0 with the server down. The needs-you and PermissionDenied entries are run the
same way over a scratch socket (`server/test/ingest-socket.test.mjs`).

The switch-on runbook (who does what, in which order) is in NEXT.md §10. Tests:
`server/test/approvals.test.mjs`, `server/test/exact-commands.test.mjs`, plus the
PermissionDenied ingest in `server/test/needs-you.test.mjs`.

