# What went without you (built 2026-12-25; needs a restart and a web build)

One folded line on the Overview says what was done today under the standing words the owner gave, and lets him stop each one this server holds. How it works is in [the README's section](../readme/what-went-without-you.md).

**Where it stands:** on main, and a second round after its review is staged on `pepper/without-1225`: the words after a Stop, a wait on a Stop that was just drawn, "at least" for a card that isn't sure, and a new read when the line is unfolded.

**Lines in shared files:** `server/server.mjs` 8 (two imports, a comment, the maker, the route), `web/src/orbit/Overview.jsx` 3 and one changed, `web/src/orbit/OrbitApp.jsx` none.

**Choices**

- **Under Needs you, not above it.** The lines above the sections come and go and move what is below them. This one may come at any minute, so it stands where nothing it does can move an approval card.
- **Standing words alone bring no line.** Switches and each word's own line say that one is on; this line is for what was done.
- **Landings apart from the rest.** A commit on main says nothing of whose word it landed on, so it is never "without you", and a day with only landings begins "Today:".
- **"Went back" is what the server ran,** not what main holds: a start on an older commit. A revert that lands as a new commit is a landing, so the line never says that nothing was undone.
- **An unread source is told from an empty one** at each source, which took a small change in three of them: the heal ledger says whether its file was read (`readable`), the record of refused cards remembers that a file was there and could not be read (`lost`), and the starts are counted by a function of their own (`wentBack`).
- **The day is the server's.** The page works out the server's time from the answer, so a device in another zone, or with a wrong clock, shows the Mac's day.
- **No new way to stop anything.** The page calls the two routes that were there.
- **A card that isn't sure is not counted,** where "at least" with it counted would claim too much: he may have answered it at the Mac mini. So a card counts a few minutes after it refused itself, once the transcripts bear it out, and one they never do stays out.
- **A Stop on a yes that trouble had already ended** still puts away that yes's own line with its Back on, as Turn off there does. The route now says so (`was`, `why` in the answer of `POST /api/updates/stop`), and the page passes it on with where to turn it on again.
- **One pinned test changed on purpose:** the list of uses of the day's yes in `server.mjs` (`updates-day.test.mjs`) has one more, which only reads; and the desks' place on the Overview (`orbit-desks.test.js`) has this line after it.

**Left**

- What Jarvis holds as a standing word is not shown: this server doesn't know it, and telling it would be a post of its own.
- The two card limits have no Stop on the page.
- Only today: no yesterday.
- "Landed" is as this Mac last fetched main, by the commit's own time.
- Asking for the line looks at each yes first, and a look ends one whose time or device is over, as the update loop's own look does every minute.
- Opening the line is not counted as used on a device.
- The Feed's own line for a stopped yes ("Updates wait for a tap again", `updates-routes.mjs`) says more than is so while the other yes stands. It was there before this and is left as it is.
- Buttons elsewhere that take a tap in the moment they are drawn: the two lines above Needs you (Turn off, Leave off and Back on, `LetIn.jsx`), the three under a clash in Edit text (`EditText.jsx`), and Reload, Dismiss and Try again where a card or a tab can't be drawn (`Net.jsx`).

**Checked in the second round (2026-12-25)**

- **Both suites:** server 4,771 tests, 81 failing by the same names as main in the sandbox; page 1,701 of 1,701. The server file passes in three other time zones.
- **Breakages:** 86 on the server and 49 on the page, all noticed; three went unnoticed at first, and their tests were made stricter.
- **In headless Chrome,** beside the first round's checks: a Stop with the other updates word still on says only what was stopped; the sentence goes when the word is given again elsewhere and when the line is folded; unfolding reads anew; a click in the first draw of a new Stop does nothing, and one after the wait counts; a yes that trouble had ended meanwhile is said to have ended by itself.

**Checked in the first round (2026-12-25)**

- **Both suites.** Server: 4,771 tests, 81 failing, the same 81 names as the base (the sandbox's own: sockets and ports it does not allow). Page: 1,698 of 1,698, and it builds. The new server file also passes in three other time zones.
- **Breakages, one at a time, that the tests must notice:** 82 on the server and 34 on the page, all noticed. Five went unnoticed at first, and each got a test.
- **The real `server.mjs`** on a scratch home, with a program in launchd's place, an invented channel and a software passkey: an empty day; no cookie, another login and a write refused; the day's yes given in Switches; a change that went in by itself, counted once under that yes, beside two landings; Stop from a device that may approve nothing; no commit, title, device or path in the answer.
- **In headless Chrome** at 390, 820 and 1440 px, light and dark, over the real answer, yeses and routes, with an approval card up: the card's buttons stood where they stood while the line came, changed and unfolded and while both update words were stopped; each Stop by its own route; an unread figure left out; a refusal, a server without the route and the constant off take the line away; a Stop that reached nothing says so; nothing over the side, 44 px to tap, contrast 4.5.

**Not checked:** a real iPhone or iPad, Safari, the live server's own files, a page left open over a real midnight, and the count of cards on the real channel.
