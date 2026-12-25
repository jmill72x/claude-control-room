## 139. "Claude usage readings have stopped": an alert, one push and an amber line (board 4a8037e0; built 2026-12-21 with §138, one commit; server and page, so a restart and a web build)

**Why.** Claude Code 2.1.354 changed `/usage`'s words on 12-21. The reader threw on every
poll, the page's numbers froze from 17:10 to 17:33, and nobody was told. The reader is fixed
(b8111bc, edb0013); this is so the next freeze says so. Plan, Part B:
`~/.local/state/jarvis/designs/2026-12-21-home-approval-card.md`.

**What it does.** README, "The usage readings have stopped". In short: the second failed
poll in a row raises `usage:not-read` on the strip and in Needs you and pushes one fixed
line to the devices, ntfy and #pepper; the Usage panel says "Not updating. Last reading …"
in amber and dims the rings. On 12-21 it would have told Jeff at about 17:20.

**Where it departs from the plan, and why.**
- A cap: one push in two hours, four in 24, put off and not dropped. The plan pushed once
  an outage with no other limit, so a reader that fails twice and recovers all day could
  have pushed 96 times.
- Its own push Topic, `jos-no-usage`: under the limit warnings' it could have replaced an
  undelivered "session at 95%" on a phone that was off.
- A session whose reset has passed shows no countdown either ("no current reading").

**A bug found on the way, fixed here.** `server.mjs` passed the notifier's device push only
the words (`limitPush = body => …`), so a later try "for the devices it missed" (README,
Limit warnings) went to every device: a limit warning that missed one phone could ring the
others up to three more times. It passes the device list now; a source test holds it.

**Ultron's read (12-21: 2 L), fixed here.**
- L4: a reader that hangs raised no alert. The 120 s limit sent SIGTERM only, and one that
  ignored it kept the poll "running", so no later poll started and nothing counted as
  failed. SIGKILL now follows, 60 s after the SIGTERM. Not SIGKILL first (round 2 had that;
  his M1b): the run shares the machine's Claude sign-in, and a kill during a renewal can
  sign every `claude` out (claude-code issue 102265).
- L5: the log line for a push that missed a device says "a usage push", since it is no
  longer only limit warnings.

**Checked.** Server 3081 tests, 81 failing, the same 81 by name as edb0013 (3065 tests; the
sandbox-only failures). A test in neither count, discord-switch-watch's "a change while its
alert is still going", fails on some runs on edb0013 too: it waits a fixed 100 turns for a
file write. Web: §138's count. 52 of 52 mutants caught on the first build. oxlint clean, scratch `vite build`. Headless Chrome over a scratch server at phone
and iPad widths, light and dark: the strip, the card, the amber line, a passed reset, no
reading since a start, and all of it gone at the next good reading. **Not checked:** a real
push to a phone (the encryption, words and Topic are tested against a fake push service),
and a real failing `/usage`.

**Go-live:** C&P with §138, a web build, and one restart of the server. The page's amber
line needs only the build; the alert and the push need the restart.

**Open:** the lead gets no event for this alert, and nothing is pushed when the readings
come back.

