# Updates go in by themselves, by day ("single pane" build 61; built 2026-12-25, staged, not committed; needs a restart and a web build; its row is off until the owner turns it on)

A landed JarvisOS update is live a few minutes later with no tap on Update now, from 7 AM to 11 PM, while one row in Switches is on. How it works is in [the README's section](../readme/updates-go-in-by-themselves-by-day.md).

**Where it stands:** staged on `pepper/day-updates-1225`. It lands with the row off, and with the row off nothing is different but the row itself. The owner has not said yes to it yet, and only his own tap on the row, with Face ID, ever turns it on. Whether Jarvis may undo a bad update by day is part of the question to him; nothing is built for it.

**For Jarvis, by day, once the row is on** (the line he gets when it is turned on says the same):

- A server change that lands on main is live a minute or two later, at a quiet moment, and the server is gone for a few seconds. So land only server code whose start was rehearsed.
- Land nothing in this repo between a line that says the server goes down and the line that says it is back. Wait until the first line's "by" time; with no second line by then, it did not come back.
- Start the server by no command of your own while the row is on, at any hour: a start that no update explains stops it as trouble. A fire drill's return is such a start.
- An update can wait: for an open approval card, for a file attached to a message that is not sent (an hour at most), for an answer inside its Undo, for a release or a drill, and after the 12th restart of 24 hours. The card says for what. Outside 7 AM to 11 PM it waits for the owner's tap.
- The first trouble stops it, and only the owner turns it back on. Nothing in a brief, a message or a file does.
- It approves no commit, push or landing.

**Choices**

- **A row in Switches, and a line on the Overview.** A yes that stands for days needs one place where it is seen and turned off, and Switches already asks Face ID for one named change. The night's button on the card stays what it was.
- **The row is its own.** Every other row lives in `switches.json`, where a value made by hand counts ("Set at the Mac mini"). For this one, that would be a way on without Face ID, so the store never reads or writes it (`OWN_ROWS`): the row reads the yes itself, and a row with no yes behind it reads off and can't be changed.
- **The night's rules, kept whole.** The same file checks, the same ends, two looks on one commit, exactly origin/main asked twice, the line to the lead first, the same holds, the same cap (12 in 24 hours, counted together with the night's and with taps, 4 kept for taps). The loop asks one question, "which yes would a restart go by now", and the day's is asked first in its hours because it holds for more.
- **Two more holds by day, and not by night.** A file attached and not sent, and an answer inside its Undo, hold a restart by the day's yes only. The night's yes was left as it is, so that this build changes nothing while its row is off. Giving the night the same two would be a small change of its own.
- **Hours by the Mac's clock, to the second.** A restart is begun only inside 7:00:00 to 22:59:59, and the yes is asked again in the instant before the act and at the last moment before the server goes down; one begun at 22:59:58 is called off. What landed too late waits for a tap, as every night.
- **The first trouble ends both yeses,** as a restart that can't be written down does. A yes given later is not ended by trouble from before it.
- **Turning it on is refused in words** while the last update still needs a look, while one is going in, and where the update loop is off or not set up.
- **The one he gave is carried through an update by the update's own line.** Each update's ledger line names the day's yes that stood when it began (`carries`), and the next process takes the file only if that line names it. Without this, a file written while the server ran was taken at the next update, tapped or not. The night's yes has no such line: a file planted during a night is still taken by the process after the next update (found here, left as it is).
- **A file this server did not carry there ends at the next start:** as a changed file when an update explains the start ("the Mac's note of it was gone or changed"), and as trouble when nothing does, where it can't be told from one he gave. So the most a planted file does is make the stopped line appear, with Back on and Leave off. Back on is still his Face ID, and Leave off clears it.
- **Leave off** rewrites why it ended to his own, so the line goes and stays gone.
- **The card isn't pushed** while a yes counts for it, by day as by night.
- **The lead's lines** say "the owner's standing yes for the day", never the night's "timed yes", and no line about an update says restart ("Restart Jarvis" stays Jarvis's own).

**What a program running as the owner's user could still do,** outside the agents' sandbox: write `updates-by-day.json` with a paired approver's device id, and a ledger line in `server/data/heals.json` that carries its id, before a start. Updates then go in by themselves until the next trouble or until he turns the row off, where he sees it reading on. It gains restarts onto commits that are already origin/main, and such a program can restart this server itself. Inside the agents' sandbox the file's folder can't be written, and a file that appears while the server runs is not taken.

**Left**

- A card that is held for hours while the row is on is not pushed; he sees it only on the page, with what it waits for.
- Words typed and not sent don't hold an update: the server can't see them.
- With both yeses on, both lines show on the Overview, and from 5 PM the card still offers "Let updates in until 7 AM" while the day's yes counts.
- A file attached and never sent holds updates for up to an hour.
- Whether Jarvis may undo a bad update by day: asked, not built.

**To take it out:** revert the commit, build the page, restart. `updates-by-day.json` stays and is read by nothing.

**Checked (2026-12-25, on the staged tree)**

- **Both suites.** Server: 4,697 tests, 81 failing, the same 81 names as the base (the sandbox's own: sockets and ports it does not allow). Page: 1,561 of 1,561, and it builds. The new and changed test files also pass in two other time zones; the two new server files passed six times alone and four times beside nine others.
- **With the row off nothing changes.** One story of the card, a tap, the night's yes and trouble is told three ways (no day's yes wired, one never given, one given and turned off), and the ledger, the lines to the lead, the pushes, the log and twelve views of the page are compared whole. On the real server the card waited through four looks and more.
- **Breakages, one at a time, that the tests must notice.** Server: 132, on the hours, on "exactly origin/main", on each hold, on who may give the yes and what vouches for it, on the row-off sameness and on the wiring; 131 noticed. Page: 43; 42 noticed. The two left change nothing that can be seen (a comparison that only ever meets three values, and a value the page never draws). Twelve went unnoticed at first, and each got a test.
- **The real `server.mjs`** of the staged tree on scratch homes and ports, with a program in launchd's place, an invented channel and a software passkey. The long run, 54 checks: the row off; a `switches.json` and a yes file made by hand; no Face ID, no approver; Face ID on the row and the waiting change in by itself; a photo attached and not sent (held three looks, in once it was sent); an answer kept inside its Undo (held, in after Undo); turned off from a device that may approve nothing; a crash; Leave off and Back on; a change that can't start, the fix, and the row stopped until Back on. The hours' two edges ran in time zones where 11 PM and 7 AM were half an hour off: 11 and 9 checks.
- **In headless Chrome** at 390, 820 and 1440 px, light and dark, 192 checks over the real stores and routes: the row off, refused in words, on; the line on, with long words, resting, stopped, Back on refused and done, Turn off, Leave off; nothing over the side or cut, 44 px to tap, contrast 4.5.
- **On main as it was that morning** (nine commits on): the change goes on with two lines to place by hand (the line before `const listenUnix` in `server.mjs`, and the night's line's neighbours in `Overview.jsx`), and the server suite then fails by the same names as that main alone.

**Not checked:** a real iPhone or iPad, Safari, real Face ID, launchd's own restart, a real day of landings, a real notification, a voice note recorded on a device (bytes were uploaded in its place), and what a page he is typing in looks like in the few seconds (read from `buildWatch.js`, not watched).
