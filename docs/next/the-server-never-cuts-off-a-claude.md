## 156. The server never cuts off a `claude` (board 20d5f287; built 2026-12-22 on `vision/claude-timeouts-1222`, base 2b9aa11, merged as main 51c8d29; server only, a restart takes it live, no web build)

Every `claude` on a machine shares one sign-in. One that is ended while it renews that sign-in can leave
the old one spent and the new one unsaved, and then every `claude` is signed out until its owner signs in
at a terminal (claude-code issue 102265). The server had two that it could cut off: the plan panel's
`claude auth status` (SIGTERM after 30 s, daily and at each start) and the usage poll's `claude -p /usage`
(SIGTERM after two minutes and SIGKILL a minute later, every five minutes). A restart of the server also
ended a poll in flight, because launchd kills what is left of the job's process group.

- **The plan panel starts no `claude`.** `collectors/plan.mjs` reads `oauthAccount.organizationType` from
  Claude Code's own `~/.claude.json`, which the credits already read. The sign-in is not kept there. Only the
  plan's word leaves the function, and its errors are fixed words. It is read hourly now.
- **The usage poll is waited for, never ended** (`lib/let-finish.mjs`). Past two minutes the poll fails as
  before, and the run finishes by itself. It has its own process group and writes to a nameless file, so a
  restart neither ends it nor waits for it.
- **One that hangs doesn't stop the readings for good** (review, medium). No other poll starts for half an
  hour; then one does, beside it, and if that one answers the readings go on. Two at most are left behind.
  Past that every poll is refused until one ends or the server is restarted, and the panel's reason says so
  with both pids. The alert's fixed words (`NOT_READ_TEXT`) now say this too, and never to end a hung run.
- **A run that prints without end can't fill the disk unseen** (review, low). Its file is checked every five
  seconds and emptied over the poll's 4 MB, and the poll fails. It is opened for appending, so what the run
  writes next starts at the beginning again and leaves no hole.
- **The credits' error no longer quotes `~/.claude.json`** (review, low, older than this change):
  `collectors/account-credits.mjs` says the plan panel's fixed words when the file is not JSON.
- **SIGTERM first was not enough.** By the issue's reports, `claude`'s own exit waits about 2 s for a renewal
  whose request may take 30.
- **`test/no-autoupdate.test.mjs` holds the rule:** a server file that starts `claude` must go through
  `let-finish.mjs`, with no `execFile`, `spawn` or `.kill` of its own.

**The cost.** A poll that hangs used to be killed after three minutes, and the next came two minutes later.
Now one that hangs stops the readings for up to half an hour, and two that hang stop them until one ends or
the server is restarted. A restarted server doesn't know of the old runs: it starts its own beside them, so
each restart can leave two more, and nothing empties an old run's file any more.

The account file's `organizationType` was seen on the live machine in the form `plan.mjs` expects. If a new
Claude Code drops it, the plan panel says it is unavailable, and nothing else changes.

**Checked.** Server 3,352 tests, 81 failing in the sandbox, the same names as at 2b9aa11 there; web 666/666.
Mutants all caught: 14 on the first build (among them the old SIGTERM, a run in the server's group, a pipe and
no guard against a second run), then 11 on what the review changed (among them three left behind and a file
never emptied). **Not checked:** any real `claude`, `/usage` writing to a file and not a pipe, and launchd's own
kill of the group (the test kills a group itself).

**Left.** The alert goes once an outage, at the second failed poll, about five minutes after the one that hung
began. That a second one hangs too is only said on the panel, not pushed again.

