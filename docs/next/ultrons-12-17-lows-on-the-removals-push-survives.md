## 122. Ultron's 12-17 lows on §121: the removal's push survives a restart, the halves go at once, a failed Keychain read is retried, and a changed token is pushed too; the launchd template pins NODE_OPTIONS (boards 53607d86 and 8eade32a, Pepper's half; built 2026-12-17 on `pepper/token-lows`, off main 7fcf21e; merged as main 200d155; a restart takes it live, no web build; Ultron's 12-17 lows on it, B1-B5, are §124)

**L3 (the marker was removed before the push went).** A removal's marker now stays while
its push is owed (`holdOff` in `createBoardAuth`, asked after `token-off` is told in the
same look) and holds what each half has done: `{"v":1, <the gone file's facts>, "push":
{"ntfy": {"done", "tries"}, "devices": …, "feed": …}}`, written (`keepOff`) before each try
and after it. When the spell is over, `settled` asks for a look and that look removes the
marker. A start that finds such a marker with the file still gone hands the record to the
push (`onOffOwed` -> `resume`) and tells nothing (the last run told the removal; the log
says `board: a removal's push of the write token was still owed when the last run
stopped: …`); a record the push won't take (not the three halves, a count past five) is
told as `token-off-down` and pushed whole, as before. A token back on rewrites the marker
for the new file, with no push in it, and the old spell's end then removes nothing.
**L2 (the day cap reset at each start).** Both halves of his option: the comment and the
README now say the cap is per run, and across starts the marker's counts bound it: a
crash loop sends each owed half at most five times in all (tested: four restarts after the
first try, then the marker goes). Not covered, and said so: a state folder that can't be
written (no record, no removal: each start pushes again, and logs the marker line).
**L4.** A pass tries every due half at once (`Promise.all`), and ntfy's `publish` has an
`AbortSignal.timeout` of 20 s (`NTFY_TIMEOUT_MS`), for every ntfy caller, which ends as
`request failed`. **L5.** `lookupTopic` (notify.mjs) answers null only for `security`'s exit
44 (no item) and throws `ETOPIC` (fixed words) for anything else; the push's ntfy half
uses it, so a failed read is a failed try, retried. `getTopic` is unchanged for every other
caller (it reads both as null), since they retry or page anyway. **L6 (built).** A second
kind, `changed`, for `token-changed` and `token-written-down`: ntfy title `Board write token
changed`, devices and `#pepper` `Board write token changed: its file was replaced or
written, and whoever wrote it can write the board. Details are in JarvisOS.` Own spell, own
day cap, kept in memory only (the marker is rewritten for the new file at once, so a
restart before it settles loses it; the lead's event and log line stand).

**Choices to defend.** Persisting in the marker, not a second file: the marker is what a
start already reads, and a removal's record dies with it when a token comes back (a second
file would need its own identity check). A try counts before it is made, so a crash in the
middle of a try counts it. Resumed spells don't count toward the day's cap (same spell).
The halves of a resumed spell that were done before say `settled before a restart` in the
line (the marker keeps done and tries, not the outcome's words). The change kind pushes
every rotation, including the owner's own (he is the only one who should write the file,
the same reasoning as a removal); if that is noise, the change kind can go on its own.

**8eade32a (Pepper's half).** `deploy/control-room.plist.example` gets
`<key>NODE_OPTIONS</key><string></string>` with machine-setup dc75c34's comment; the
template test in `server/test/child-process.test.mjs` now asserts the four keys, the empty
value and that the job runs node; README "Run it as a background service" says why and how
to add it to an installed plist. Noticed, Vision's: the installed copy in machine-setup has
no `xcrun_nocache` (the server sets it on every child anyway, so nothing breaks).

**Changed:** `server/lib/board-token-push.mjs` (kinds, halves at once, `save`, `settled`,
`resume`, `carriedHalves`), `server/lib/board-token.mjs` (the marker's `push`, `holdOff`,
`keepOff`, `onOffOwed`, the write's size check), `server/notify.mjs` (`lookupTopic`,
`TOPIC_NOT_FOUND_EXIT`, `NTFY_TIMEOUT_MS`), `server/lib/chat-push.mjs` (`token-changed`,
`boardTokenChanged`), `server/lib/ntfy-note.mjs` (`NTFY.boardTokenChanged`),
`server/server.mjs` (the wiring), `deploy/control-room.plist.example`, tests in
`board-token-push.test.mjs`, `board-token.test.mjs`, `chat-push.test.mjs`,
`child-process.test.mjs`, README ("The board's write token", the ntfy titles, the launchd
template), this §, §121's header.

**Verified (in the OS sandbox, umask 077):** the full server suite 2887 tests, 72 fail;
a clean `git archive` of 7fcf21e run the same way: 2865 tests, 72 fail (3 skipped there);
the failing names are the same in local time and `TZ=Asia/Tokyo` (sandbox causes, as in
§121): no new failure, none gone. `cd web && npm test` 472/472 on both. Mutation check in
a scratch copy: 58 single changes plus no-op baselines, all caught (the halves at once,
the timeout and its value, the lookup's 44 rule and its throw, `getTopic` unchanged, the
server's `lookupTopic`, the change kind's words, title, join, day, kind passed to each
half and its Web Push words, urgency and kind; the save before and after a try, a
change never saved, `settled` and its kind, the synchronous note, resume's cap, done
halves, given-up halves, carried tries, an owed spell, every `carriedHalves` rule, the
resume line, the "settled before a restart" words; `holdOff` dropped, truthy, throwing;
`onOffOwed` ignored or always telling; the marker's push not read, kept when on, written
with no marker, unlogged, its facts dropped, its push dropped, no size check, an array or
another version read; the server's hold, resume and save; the template's pin, its value
and `xcrun_nocache`). One survivor on the first pass (a keepOff with no marker threw
inside its try and looked like nothing done); the test now also asserts no failure line.
**Not verified:** a push on a real phone; a real restart or crash loop of the service
(the restart and the crash loop are tested with real files over a temp marker and two
module instances); the full suite outside the sandbox (Jarvis); `security`'s exit status
44 for a missing item read live (Apple's documented `errSecItemNotFound` exit; not run
here, the Keychain is outside the sandbox).
**To go live:** a Control Room restart at a gap. No web build. Dormant until the token
file exists. An installed plist needs the `NODE_OPTIONS` key only through machine-setup
(dc75c34, Vision's); this repo's template is documentation.

