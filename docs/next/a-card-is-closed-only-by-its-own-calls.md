## 123. A card is closed only by its own call's answer: Bash cards matched by command, and the asking thread must show its call (board 71bdc8ad, from card uhwpj on 2026-12-17, board e7427be1; built 2026-12-17 on `pepper/card-match`, off main 200d155; merged as main f358166; a restart takes it live, no web build)

**What happened (12-17 18:30Z, read-only diagnosis the same day):** Jarvis's
`commit-check-card` call for fantasy-football was relayed as card uhwpj at 18:30:12.528,
pushed to the iPhone and iPad, and shown on the mini's open Chat page; at 18:30:19.588 the
card watch closed it (`its thread's transcript shows the call answered`). The prompt
still waited, and Jeff allowed it in the Claude app at 18:59:34; with the card closed,
no reminder went and the idle wake-up's hold let go at 18:46:55 while the lead was
blocked. Cause: the lead's call line (timestamped 18:30:12.352) reached his transcript only
at about 18:30:40. The timeless `data-flow-records` lines put it after the record of a
response that began at 18:30:40.508. Meanwhile his review subagent's Bash of another
command was written at 18:30:13.41 and answered at 18:30:14.13, inside the card's
window. To the watch that was an answered call of the card's tool with none open, so it
closed the card. The late write is Claude Code's. Calls asked by a settings ask rule
(`permissionDecision.reasonCode "rule:flagSettings"`, the commit-check-card rule) were
written 3-5 s late (soyhb 12-16), 13+ s (zcbpr 12-17) and 25+ s (uhwpj); calls asked any
other way were written at once. Over the 50 lead cards relayed since 12-14, uhwpj is the
only one where a late line met another thread's same-tool answer in the window (soyhb's
line landed 2 s before its judging). Not the 11-26 failure (a card left unanswered past
the page's 10 minutes); a new false close in §56's fast path.

**Built:**
- `server/lib/call-match.mjs` (new): `commandKey` (a 32-hex sha256 of the command under
  `foldWhitespace`, the relay's fold, the exact-command match's own), `callKey(name,
  input)` (Bash calls only) and `callIsCards(match, key)`.
- The parser keeps `key` on a Bash call in `openTools`, so the watch's seeds and the pass
  have it. The watch keeps it on each call it follows.
- `closablePermissions` gives a Bash card's `match`. That is the exact report's text when
  the card has one, else the preview's `command`. It is null for a card cut here, a
  preview that is no object or has no command, or a command elided, masked or cut, and
  also once the preview is dropped at 24 h.
- The watch counts an answered call only when `callIsCards` says it can be the card's.
  Any open call of the tool still holds the card, as before. When only other commands
  were answered, it logs once a card: `card-watch: a Bash call answered near card <id> is
  not its own call (another command); it stays open for the sessions pass`.
- The asking thread (the brief's second half): `createCardWatch({ asking })`, wired in
  server.mjs to the new `needsYou.asksBetween(tool, from, to)` over `askWindow(card)`,
  which runs from 2 s before the relay to 5 s after. When asks name threads of the lead's
  sessions, each must show a call that can be the card's: open, or written in the window.
  The watch knows each file's thread: `agentKey` of the id in `agent-<id>.jsonl`, null
  for his own file. Otherwise it holds, saying `card-watch: card <id> stays open: the thread that
  asked shows no <tool> call of its own yet` (or `the session that asked is not read here`
  for a lead session that is not current). Asks from other sessions are ignored.
- `cardThreads` takes the card's `match` too, so the minute pass never takes an open call of
  another command for the card's thread (without it, a subagent's long Bash open at a pass
  while the lead's line was still unwritten would have become the card's thread, and the
  card would have closed when it finished). Calls with no key, and cards whose command is
  not known, count as before.

**Choices to defend (mine):**
- Matching by input for Bash only. The command is the one field whose preview-vs-input
  equality is proven: the exact-command match rests on it, and the 11-13 scratch test
  checked it against the relay. Other tools' previews were never checked against
  transcript input, and a rule that silently matched nothing would end their fast close
  (and, in the pass, send a subagent's card back to the pre-48308589 close at the lead's
  turn). So a Write or Agent card keeps the name-and-time rule, plus the asking-thread
  check once the hooks feed it.
- A Bash card whose command is not known never closes in seconds. The minute pass and the
  lead's turn still close it. The safe side, as in §56.
- Open calls still hold whatever their command. Only the answering side narrowed, so no
  card closes sooner than before.
- The asking-thread check is inert today: the live hooks are still the 2026-11-12 entries,
  and no `PermissionRequest` reaches needs-you until `deploy/add-needs-you-matching.py
  --apply` (§28) runs. I did not add `agent_id` to the exact-command hook instead: that is a
  settings.json change (Jeff's), and the Bash half is already closed by the command match.
- Only a hash of the folded command is kept, never the command (the server never logged or
  kept commands outside the exact store).
- The existing card-watch tests' Bash calls and cards now share one command (`CMD`), so
  they mean what they meant. Previously they used `{}` previews and inputs; a Bash
  preview with no command is now "not known".

**Changed:** `server/lib/call-match.mjs` (new), `server/lib/card-watch.mjs`,
`server/lib/parse-transcript.mjs`, `server/lib/chat-store.mjs`, `server/lib/approval-wait.mjs`,
`server/lib/answered-elsewhere.mjs`, `server/lib/needs-you.mjs`, `server/server.mjs`; tests
`server/test/card-match.test.mjs` (new, 14), `server/test/fixtures/card-match-1217.mjs`
(the 12-17 order as offsets from the relay, times only), `card-watch.test.mjs` (fixtures,
the wiring's source test), `answered-elsewhere-thread.test.mjs` (`match` in the copies);
README "A card answered somewhere else"; this §.

**Verified (in the OS sandbox):**
- The server suite (after Ultron's fixes below): 2903 tests, 72 fail. A clean `git
  archive` of 200d155 run the same way: 2887 tests, 72 fail. The failing names are the same, in local time and in
  `TZ=Asia/Tokyo` (sandbox causes, as in §121-§122).
- `cd web && npm test`: 472/472 on both.
- The 12-17 test fails on the old judging rule with `still open at +7000 ms`, the
  incident's moment.
- Mutation check in a scratch copy: 26 single changes and a no-op baseline. All caught
  after two more tests: an asker's call of another command, and an asker's call answered
  before the window, both of which had survived the first pass.

**Not verified:**
- A real late-written call under the live server. The fixture replays the order with
  invented lines.
- That a relayed preview's `command` always equals the transcript's `input.command` under
  the fold for rule-asked calls. It held for every live exact match since 11-13, which
  rests on the hook's `tool_input.command`, not the transcript.
- The asking-thread check against real hook posts (none until §28's script runs).

**To go live:** a Control Room restart at a gap, with no card open if possible (open
cards are judged by the new rule at once). No web build.

**Ultron's 12-17 read (GO with conditions: 0 critical, 0 high, 2 medium, 2 low), folded in
the same day on the same branch:**
- **M1, key drift:** if a preview's command never equalled the transcript's, the keyed
  pass search found no thread and stored "no thread". A subagent's card then closed at
  the lead's turn, and the lead's own card dropped out of `cardWaits` and its reminders.
  Fix: when the keyed search finds nothing and the card is at least `LATE_WRITE_GRACE_MS`
  (90 s) old, the pass searches by tool and time as before. When that finds a thread it
  is used, with one line: `chat: card <id>: no call in the lead's threads has its command
  90 s on, so its thread is taken by tool and time (the preview's command may differ from
  the transcript's)`. It is said once because a found thread is kept, so the card is never
  searched again. I first kept a "said" set, but a mutant showed it was dead, so it went.
- **L1:** under the grace, a Bash card whose keyed search finds nothing is not judged at
  that pass (no "no thread" stored). A lead's turn meanwhile defers it on the existing
  path. Cost: a Bash card answered elsewhere whose watch close didn't fire can close up to
  90 s plus a pass later than before.
- **L2:** a card whose command is not known has its own watch line: `card-watch: card
  <id>'s command is not known in full (its preview is elided, masked or cut), so no call
  can be shown to be its own; it stays open for the sessions pass`. "Another command" is
  kept for a real mismatch.
- **M2 (a same-command call in the late-line gap), left alone on purpose:** it waits on
  the §28 hooks (Jeff's call).
- **Residual risk of the M1 fallback:** a call line later than 90 s, with a subagent's
  Bash of another command open in the card's window at that pass, gets the old
  (pre-fix) tie again.
- **Tests:**
  - New: a subagent's drifted card (not judged at +30 s or at grace minus 1 ms, deferred at
    the lead's Stop, found by name at the grace, kept at his turns, in the waits, line
    said once, closed when its call is answered); the lead's own drifted card stays in
    the waits; no call at all past the grace gives no thread and no line; the L2 line.
  - Updated: four clock steps in `answered-elsewhere-thread.test.mjs` move past the grace,
    since those tests need a Bash card judged "no thread". Two `threadsOf` assertions in
    `card-match.test.mjs` now read "not judged yet".
  - Mutation: 10 more single changes plus a baseline, all caught; the earlier 26 rerun,
    all caught.

**Still open:** a non-Bash card asked by a rule and written late keeps the 12-17 hole until
the needs-you matching hooks are on (every rule-asked card in the 12-14 to 12-17 lead
transcripts was a Bash call). Why Claude Code writes rule-asked call lines late is not
known; I did not look past the transcripts.

