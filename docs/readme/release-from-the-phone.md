### Release from the phone: a release of the lead's programs, started with Face ID (built 2026-12-24, off by default)

The lead's own programs run from a pinned folder (`~/Projects/.worktrees/jarvis-release`). Moving that folder on to a newer
reviewed commit is a release. With this on, a release that is ready shows as a card in Needs you, and two taps start it: **Start
it**, which has the Mac look at it once more, then **Start with Face ID**. Nothing restarts: Restart Jarvis stays a tap of its own.

**Who does what.** The pinned folder's own script, `bin/release`, does the work and all the judging: `--card <commit>` checks
the review, the commit and the folder and prints one JSON record; `--start` with four ids moves it. This server never works out
a verdict, whether something moved, or an id. It shows what the script said, holds what must wait, and starts that one program.

**When there is a card.** Only with the row **Start a release from here** on (Chat's settings, Switches; default from config's
`release.enabled`), the script there in the pinned folder, and an offer file (`~/.local/state/jarvis-os/release/offer`, one
commit id) that the script answers with a card. No offer, no switch: no card and no start. Two things go on with the switch off,
both with `--card` alone, which moves nothing: a run that was cut off is asked about, and so is a release that still holds
Restart Jarvis (below). A script that others can write is never run.

As the switch goes on, the server asks the script at once and the page asks the server at once, then every few seconds until there
is an answer. Until then the row in Switches and Needs you say **Checking the release** (and not while the server only works out how a release that was cut off ended, which can take over an hour). On a page that is open on another
device it takes up to five minutes, or until that page comes back into view.

**What the card says of the time.** How long the *last* release's tests took, by the tool's own log, and that this one's may take longer: a release
can add tests. The script ends tests that are not done after 60 minutes, and then nothing moves; the card says that too, and again while they run, until
the run counts as stuck (75 minutes): it did not stop then. A release that is only finished runs no tests, and no time is named for it: its test start alone may take half an hour.

**What a tap starts is what the card showed.**

1. A request names a card by its `bound` and nothing else: the script's own SHA-256 over the commit, the tree, the chat's
   code, the release in place, the review with its counts and its file, the titles, and what else changes. This server never
   rebuilds it.
2. The Face ID challenge is made for that `bound` (`release:start:<bound>`), for that device, for two minutes and one use.
3. After Face ID the script is asked for the card **again**. Another `bound`, or a field under it that differs from the card
   this server showed, starts nothing ("The release changed. Look again.").
4. The start carries the four ids of that second card, and the script checks them once more itself.

The program is `/Library/Developer/CommandLineTools/usr/bin/python3 -I <pinned folder>/bin/release`, with no shell, in its own session and process
group, its output to a file under `server/data/release/`, and only `HOME`, `USER`, `LOGNAME`, `TMPDIR` and `xcrun_nocache` in
its environment. This server never ends it, and it goes on when this server restarts.

**What waits for what.**

| Before a start | While one runs, or was cut off and is not judged yet |
|---|---|
| no agent run going, and every one of them could be seen; no approval card or prompt open; no fire drill; no restart of this server under way, tapped or let in until 7 AM, from the moment one is taken up until the new process has checked it, and none of the lead; nothing on the script's own `quiet` list (its own tool, a start of the lead, a change landing, the Mac's load, 1:30 to 7:45 at night) | Restart Jarvis, a fire drill, a tap on this server's own restart and a second release are refused and say why. An update let in until 7 AM waits, says so on its card, and goes in once the release has ended |
| two starts of one commit that reached the tests, three starts of any kind in a day; a try that only finishes a release is not counted | |

A state file that can't be read may be a release this server can't follow: a fire drill, a second release and this server's own
restart wait then too, until it can be read or the kill file is there. Restart Jarvis does not.

A check that fails or can't tell counts as not quiet. All reasons show on the card.

**Running, cut off, ended.** The script writes `~/.local/state/jarvis-os/release/state.json` whole at each step. A release runs
while its state has no ending and the script, or the program the script waits for (`child`), is alive since the Mac's last start.
A process with that pid which began two minutes or more after the saved time is another program, and doesn't count.
If neither is, it was cut off, which is not "nothing moved": the script is asked with `--card`, and what it says decides.
While its `quiet` names `release-pin`, or says it can't tell (`unknown`, or any word this server does not know), at exit 0 or 1,
that program may still be at work: every hold stays and it is asked again each minute. Only an exit 1 with no `quiet` at all (a script from
before 2026-12-24), or no usable answer, leaves a fixed wait: 75 minutes, and only when the state says that `release-pin` had begun and names no program.
No usable answer sends nobody to the Mac at once: only after three looks, a minute apart.

| How it ended | The page says | Button | Restart Jarvis |
|---|---|---|---|
| ready | In place, and its test start passed. Until the restart the lead himself is still on the last release; the checks on what he does, his timed jobs and the agents' instructions are new already | Restart Jarvis, or "No restart needed" | free |
| its test start could not tell | In place, but its test start could not tell | Try the test start again | free |
| its test start failed | In place, but its test start failed. Don't restart | Try the test start again | held |
| stopped, nothing moved | Stopped at the checks (or the tests). Nothing moved | Try again | free |
| stopped after the move | Stopped after the move. Don't restart | Finish it | held |
| the script says it needs the Mac, or can't tell whether it moved; or it moved and the review doesn't allow it now (`verdict`) | This one needs you at the mini | none | held |
| no state file from this start | It didn't start. Nothing was changed | the card's | free |
| the parts disagree (say "ready", but the folder stands on another commit) | JarvisOS can't tell whether it is in place. Don't restart | none | free (the words only advise: the way back must stay open) |

**Stopped at the tests** has four causes and one code from the script: a test failed, they ran past the 60 minutes, they could not be run, or a file or the
release folder changed around them, whether they passed or not. Its record does not tell them apart (only the release tool's own log does), so the page and
the lead's event name all four and never say that a test failed.

One of the four has a code of its own, `tests-slow`: its tests were not done after 60 minutes, so it stopped by itself. The page and the event know it; a script
that does not send it yet goes on saying `tests`. A code the page does not know shows no reason, only where it stopped and that nothing moved.

**A command to look with.** Where the card says that it needs the owner at the mini, or that the test start failed, it has one command under the
words, with [the chat's own Copy](copy-a-command-paste-its-result.md): `release-pin --status`. It changes nothing, and prints the repair line itself
when one applies. There is no other command on the card; a way back is the lead's to send. When a release from before and the
newest both ask for it, it stands once.

**What holds Restart Jarvis is what is there now, not the last run.** A release that ended in one of the three "held" rows is
remembered in the ledger, apart from the state file, which the next start replaces. A later release that stops before its own
move lifts nothing: the card then says both, "Stopped at the tests. Nothing moved." and "Release abc1234 is still half in place".
The script is asked about each one with `--card`, every ten minutes and, while somebody looks at Restart Jarvis, each minute:

- it has not moved and nobody is needed at the Mac (rolled back, say): the hold ends, and the page has nothing more to say of it;
- it moved: the hold stays, until that release is finished or tests well;
- the Mac is needed, or it can't tell: the hold stays, and the page says so;
- no usable answer, or `release-pin` may be at work: nothing changes, and it is asked again after a minute.

While the pinned folder stands on a later release that ended well, the older ones hold nothing. Rolled back from it, they count again. When the card to finish one is
not there (switched off, or no longer offered), the words say to ask the lead to offer it again. A pinned folder rolled back to
before the script existed can't be asked: the kill file is the way out.

"In place" is said only of an ending the script wrote itself, in the state file of the start this server made, with the exit
code that goes with it, while the pinned folder's `HEAD` is that commit. Every ending is one notification and one line in the Feed; so
is a step that takes too long (75 minutes in the tests, 40 in the test start, 30 in any other), which stops nothing. The lead gets
the events `release-started` (offered again each minute while it runs, until he has it), `release-done` and `release-stuck`: ids and a code, data only. The script's own words go to this
server's log at most.

**To stop it without the page:** `touch ~/.local/state/jarvis-os/release-off`. No card, no start, and Restart Jarvis is no longer
held by a release that ended badly; that lasts while the file is there. One that runs goes on, and still holds.

`GET /api/release`, `POST /api/release/challenge` and `POST /api/release/start` (`server/lib/release-routes.mjs`), never in
`/api/dashboard`: a paired device reads, an approver with Face ID starts, and no Shortcut key or event can. The ledger is
`server/data/release.json`. Code: `server/lib/release-card.mjs` (reads the script's records, the offer and the state),
`release-run.mjs` (the rules), `release-text.mjs` (every word); `web/src/lib/orbit/release.js`, `web/src/orbit/Release.jsx`,
`useRelease.js`, `releaseApi.js`.

