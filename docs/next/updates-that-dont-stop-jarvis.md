## 181. Updates that don't stop Jarvis ("single pane" build 27, without its timed part; built 2026-12-23 on `pepper/updates-1223`, base 0662af8, landed as 7661db8; server and page, so a restart and a web build, in either order)

How it works: README, "Self-healing loops" (loop 3, "The lead is told of a restart", "A page build is not part of the tap").

**Why.** On 2026-12-22 the server restarted 12 times, each behind an approval card that held Jarvis, about 3.5 hours in all. The Restart card in Needs you holds nobody. **It had never been tapped:** the 30 days of `server/data/heals.json` hold 34 offers and no tap.

**How a landing goes live now**

1. Jarvis merges to `main` in the main checkout and pushes. Then:
   - *Docs only:* nothing.
   - *Page only:* no card. Jarvis runs the web build at once, and the page reloads itself at a quiet moment.
   - *Server, or both:* within a minute Needs you has **Update JarvisOS** (§206; it was "An update is ready"). Jarvis goes on with other work.
2. Jeff taps Update now when he likes. Later landings join the same card.
3. Jarvis gets "JarvisOS update: … goes down now and comes back on commit X", then "… the update is in …" within a minute or two. If it says the page waits for a build, he builds. No second tap.

Between the restart and the build an open page is the old one on the new server, as after every restart so far. A page that must not be served by an old server still has to be landed in two steps.

**Choices**

- **No card for a checkout that isn't fit** (until now: a card with its button off). A landing half done, or committed and not pushed, is Jarvis at work and nothing for Jeff. An open card stays and says why.
- **"Pushed" is git's own count** in the status it reads anyway (`# branch.ab`), against `origin/main` as this Mac last saw it. No network, no second read.
- **Trouble holds every offer, not that commit's alone.** So a fix for a server that came back broken is not offered by the card: Jarvis lands it and asks for the restart the old way, with an approval card. A commit whose restart was called off (moved, a send, a card) is offered again.
- **An open approval card holds the restart.** A command's card comes back as Deny only, and the run behind it waits for an Allow nobody can give. Every kind counts, also those that would survive: a rule he can keep in his head.
- **A send is waited for, not cut.** What is on its way at the last look goes first; a message that begins after it, in the moment before launchd ends the server, can still be lost, and so can one that begins more than a second after its photo went up (the photo is kept). Reads and the page's live stream don't count, nor do the sockets of Jarvis and his programs: they hold what they send until the server is back.
- **The lead's lines are type `heads-up`,** which his channel already knows, so no channel release. They carry no commit message on purpose: the card shows those as quotes, to Jeff alone.
- **The day's 20 is shared** with the missed-run cards (16 restarts at most since §184). Card pushes stay at 1 an hour, 3 a day and none at night: the card is there without one.

**The page build: a design, not built.** One tap can't safely do both today. `npm run build` runs vite and what is in `web/node_modules`, which no commit on `main` holds, and it would run inside the server's own rights. A way that would do:

1. Jarvis builds before he lands, from the commit he lands, into `web/dist-next`, with that commit in its `build.json`.
2. After a restart that closed as healed, the new server renames `dist-next` to `dist` (and the old one to `dist-old`) if `build.json` names the commit it runs, or one with the same page files, and says the files were unchanged from it. No program runs.
3. The back line says "the page is up to date too".

Left out because nothing ties the files in `dist-next` to that commit but their own word: whatever can write there could put a page on Jeff's phone behind a tap meant for the server. Today's `dist` is as open, but nobody taps for it. It wants Ultron's look first, and would save Jarvis one command.

**Left**

- **Not built, and nothing prepared for it:** "Let updates in until 7 AM", and any restart without a tap. Jeff hasn't answered that.
- A commit that lands in the two seconds between the last look and the new server's start: it comes back on a later commit than the tap's, so it pages and tells Jarvis "needs a look". It clears itself after the first pass.
- If no server comes back, nothing here can say so. Jeff's page says it can't be reached (§172), the watch on Jarvis's side tells #jarvis after about 4 minutes, and Jarvis has the line that names the time. launchd keeps starting it, so a fix or a revert on `main` goes live without a tap.
- An approval card that opens after the last look, in the moment launchd is asked, can still lose its Allow.
- After a restart by hand the line "updated at" is missing, and Jarvis gets no event: only a tap makes them.

**To take it out:** revert the commit, restart, build. 0662af8 drops the new part of `events.json`, reads the same `heals.json`, and shows the old card. To stop the card alone: `restart-control-room` in config's `heal.off`, or the `heal-off` file for all loops.

**Checked.** Web 1,079/1,079 (1 new). Server 3,726 tests (23 new), 81 failing in the sandbox, the same names as at 0662af8 there. The changed test files also in `TZ=Asia/Tokyo` and `America/Los_Angeles`. Deliberate breakages, 64: all caught.
The real `server.mjs` on a scratch home, port and git repo, with an invented channel, an approver and a plain device, and a program in launchd's place that starts it again (`restart-e2e.mjs`, 28 checks, on the real one-minute look): docs and page landings, a commit not pushed and then pushed, both refused devices, an approval card open and answered, a message
sent half before the tap and half 12 s after it, a second tap, the restart, both lines, a commit whose message is an order to the lead, two landings in one card, a server that can't start, its fix, and the next card. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-updates.mjs`: ready, off, waiting for a send, refused, done; and `check-whats-live.mjs`).
The channel's own event-name test passes on this code. 0662af8 reads the two files this one leaves.
**Not checked:** launchd itself. In that run two answers were invented: what launchd says of the process, and the restart, which there kills the process at once as `kickstart -k` does. No tap on this card has ever restarted the live server, so the first one is the test. Nor a real iPhone, iPad or Safari, a real push, or a photo sent across the tap.

