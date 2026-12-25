# Updates by day, the last lows (built 2026-12-25, staged, not committed; needs a restart and a web build; the row stays off)

A second review, of the tree with [the round after the first review](2026-12-25-updates-by-day-after-the-review.md) and "Taps that aren't taken" on it, gave a go with six lows. This closes them, and one left open in that round's own notes (the trouble line and the hour's cap). How it works now is in [the README's section](../readme/updates-go-in-by-themselves-by-day.md).

**Where it stands:** staged on `pepper/day-updates-1225`, on top of main. The row is off and nothing here turns it on: no new switch, no config key, no file an agent can write. With no yes given, the only change anyone can meet is the cap of the lead's update lines (the last point below), which also holds for a tapped update.

**What changed, by finding**

- **An update that came back, stopped during its check and started again has its own end, with a push (low 1, the one asked for before the row goes on).** The day's yes ended as `trouble` there, which has no push, and the update itself was then checked clean, which pages nobody: he would have found updates waiting for his tap with no word of it. It now ends as **`unsteady`**, a new reason of the day's yes only. The start that finds the update's witness already taken says it, and so does a start whose predecessor on file ran another commit than the one the update came from. The push waits until that update's check is over. If the check closes clean, the push goes (outside the quiet hours, once, from that process). If the update needs a look after all, its own page goes and this push is left out. The night's yes keeps `trouble` for the same start.
- **A start after failed starts is not called a calm reboot (low 2).** "The Mac mini started up again" was said when the Mac's boot time was later than the yes. That is also so when the Mac starts, the server fails to start a few times, and a later start works. `reboot` is now kept only when launchd says this is its first run of the job (`runs = 1` in `launchctl print`, for the pid of this process). A later run, no count, no answer, or another pid is the plain `start`, in the alarm colour. A fire drill's return is as before. The look at launchd is one read at such a start, and nothing goes in by a yes before it has answered.
- **A wait that lasts the night keeps its real "since" (low 3).** The wait's time was dropped outside the yes's hours and began again at 7 AM, so the push at 8 said "since 7:00 AM" of an update that had waited since the evening. It is kept now while a yes stands. The line and the push name the day when it is not today's ("since 9:10 PM yesterday", "on Monday", "on December 16" from a week back), and a wait he was not yet told of is pushed at the first look after 7 AM, not an hour later. A wait still begins only while a yes counts.
- **A checkout that git can't read, while an update is known to be due, is a wait and is told (low 4).** The pass returned before anything was noted, so hours of an unreadable checkout said nothing. With an update already known to be due (one waits already, or its card is open), an unreadable checkout, and a read of what changed that fails for a commit on top, are now noted like any other wait: on the day's line at once ("the Mac mini's copy could not be read"), to the lead after 15 minutes (`held`, why `git-unreadable`, words that were there already), to the owner after an hour by the day's yes. With nothing known to be due it says nothing, as before: nothing tells an update from none then. A commit he parked with Not now is no wait either.
- **The two texts (low 5).** The note of the round before said "staged, not committed" after it had landed. The comment on the witness reader in `server/lib/updates-yes.mjs` said "null for any other shape" where the code answers undefined; the code was right.
- **A refusal with no text is still counted (low 6, "Taps that aren't taken").** `storeWhy` read `r.error.startsWith` unguarded, before the refusal was thrown and counted. A refusal of the store without a text would have been a fault of the server and no step toward the lock-out. It reads as `over` now; the tap gets the store's own status and counts.
- **Past 20 update lines an hour, a line about trouble still reaches the lead.** His events take 20 update lines an hour and 60 a day. Past that, the line that an update needs a look waited like any other. A line about trouble (kind `trouble`, or a yes ended by anything but the owner's tap or its hours) now goes up to **25 an hour and 70 a day**, counted in the same ledger, so a loop of trouble is held too. Every other line is held at 20 and 60 as before.

**The new words**

- The day's end reason `unsteady` (`DAY_END_WHY` in `server/lib/updates-day.mjs`), to the lead: "an update came back, and the server then stopped and started once more before that update was checked", followed by "Once that update is checked, the owner is sent one push that says so, outside the quiet hours; if the update then needs a look, the page for that is the word he gets."
- The same reason on the page (`DAY_STOPPED.unsteady` in `web/src/lib/orbit/let-in.js`) and in the push (`DAY_STOPPED` in `server/lib/heal-restart.mjs`): "an update went in, and JarvisOS then stopped and started once more before the update was checked". The Overview's line draws it in the alarm colour.
- The owner's words for an unreadable checkout (`TIMED_WAITS['git-unreadable']`): "the Mac mini's copy could not be read".
- The day of a wait that began before today: " yesterday", " on Monday", " on December 16", after the time in the line and in the push.

**Fields and limits**

- `ended.why` of the day's yes may be `unsteady`. Anything that lists the day's end reasons in words needs the key; "What went without you" reads the page's list.
- `held.since` in the day's view is no longer reset at 11 PM.
- `RESTART_TROUBLE_HOURLY` 25 and `RESTART_TROUBLE_DAILY` 70 in `server/lib/events.mjs`.

**Checked**

- Both suites; the server's against a run of main in a copy, by failing name: no new failing name (what fails on both is what the agents' sandbox refuses). The page build to a scratch folder, and the lint. The changed tests in two other time zones.
- A breakage for each rule, 53 on the server and 9 on the page, each run alone on a copy. Each is caught by a test but two that change no outcome (a refusal's missing text read as the word "undefined", and a card's state that the pass has already ruled out).
- A story with no yes ever given (taps, a refusal, a call-off, Not now, trouble, a day later), told on main's copy and on this tree: the same output, byte for byte. It does not reach the lead's cap, which has its own test.
- The first point on the real `server.mjs`, on a scratch home with its own port and a stand-in for launchd: an update by the day's yes goes in, the server that came back is killed once it has taken the witness and before its check is over, and it starts again. The yes ends `unsteady` on disk and on the page, the update closes healed, the lead gets both lines, the push comes once after the check in the words above, the next change waits for a tap and its card is pushed, and Back on brings it back. 23 checks, none failed.

**Not checked, and what is left**

- No real device, Face ID or push. In the rehearsal the push is printed by a stand-in and sent nowhere.
- launchd's real `runs` line on this Mac, a real reboot, and real failed starts. The count is read with the parser the health strip uses; the rehearsal's stand-in prints no count, so a reboot there would read as the plain start.
- A real wait across a night.
- A start during a check that can't be told from the starts on file (none on file, or one with no commit) still ends the day's yes as `trouble`, with no push when the update then closes clean. The witness tells a second start in every case met so far; this is what is left when the starts file is lost at that moment.
- The push that the day's yes stopped is still sent only by the process that ended it. For `unsteady` in the quiet hours that means: a further start before morning, and the push is not sent. The Overview's line and the lead's line say it.
- launchd counts runs since the job was loaded, so after a login or a load by hand the first start is "first" too. That errs toward the calm word only when the boot time is also later than the yes.
