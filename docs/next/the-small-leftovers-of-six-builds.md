## 179. The small leftovers of six builds (boards 54d203c3, 6530f10f, 290f358d, a912099a, efce807b, 9f7aa46c, a6054067; built 2026-12-23 on `pepper/leftovers-1223`, base 8c428ae, landed as 854cd7e; server and page, so a restart and a web build, in either order)

What Ultron's reviews of §172 to §177 had left. The features' own sections and the README say how each works now; here is what changed and why.

**Can't be reached (§172), with its medium**

- **A new worker that couldn't fetch its screen took over all the same, and the older screen went with the older worker.** On a device whose worker reaches no server, every opening after that was the browser's error, with the server up too. Now that
  install fails and the older worker stays with its screen; the browser tries again at the next opening. Only when an older version's *whole* screen is kept: with none, or a store that never answers, the new worker takes over
  as before, since holding it back would protect nothing and would keep a stuck worker in place. `SCREEN_ON = false` never waits for anything, so the way back works also with the three files gone.
- A style or a script that hangs, or a page of a shape the kept screen can't start, no longer leaves it there for good: after two minutes, with the server answering, the address is loaded afresh. The hanging script is not fetched a second time beside the
  first, which could start two JarvisOS at once. The review said 30 seconds; two minutes, because on a slow line a plain reload would throw away what had come so far, every time.
- The screen's own style and script may take 15 seconds from a slow store, not 3: no page opening waits on them.
- It knows a reminder's and the question of the day's notifications. Any change to it means new hashes in `SCREEN_FILES`.

**Remind me (§174)**

- Not now ends the reminder he saw at the tap. One moved to another time on another device meanwhile stays, and nothing is said: he put the item off, not that reminder.
- An item done and opened again before the server had looked keeps its reminder, and the card no longer says that it went. The page asks with a read begun after the tap (`look()`), not one already under way.

**Stepping out (§175)**

- One copy of the time choices, `web/src/lib/orbit/day-times.js`, for this and Remind me. With it Remind me names the zone in the hour that comes twice, and a day already begun is "Evening", never "This evening".
- A zero from Needs you while the drafts or the repos couldn't be read counts as not known, so the sheet doesn't say that nothing waits.
- After Put it back with a card up: "Tap the box to see all of it.", when the box shows only part.
- The row to Before bed counts what still waits, and when its hours end with the sheet open, what waits is listed in the sheet.
- Not changed: Refuse on a machine's Face ID card takes a tap at once. It is that card's own rule and fails safe; the sentence in §175 is put right.

**Jarvis's picks (§177):** "Nothing was sent. Read it…" goes with the next tap, no more beside "Sent". The second tap of a double tap on the line can't land on Show it or Close.

**Ask Jarvis (§173), N1 and N2 first**

- **A message that came back without its thing** says over the box what it was about, when he wrote it, and that Jarvis won't be told, until it is sent, cleared or about something again. Before, "yes, do it" stood there alone, hours later too.
- **Back to the box without it** no longer lets a second tap reach Send or an approval card's button: the hold of Stepping out's draft (a second after the box is drawn), and the box keeps its height, so the cards stay where they are. The second Enter
  of a quick pair is no new line in it either.
- A photo still being made ready, or a voice note under way, counts as something in the box; the first is the page's now, so a look at another tab doesn't lose count of it (N3, L8).
- Not changed. L1, a voice note is lost with a look at another tab: the page would have to keep the recording, a design of its own. L2's other half, a failed send is not said on other tabs: it needs a place there. L3, Before bed can stay
  closed for a second card that comes within ten seconds of the first, or for a run's card not listed yet (the card itself still shows): it needs the prompt's own id from the server. L5, a file's name reaches the lead: that is how he finds the file, and the line says that it is only a name. L7, an address made of agent, time and 64 bits
  could in theory name two posts: enough for one person's feed.

**In plain words (§176):** "On it, sir." and the like keep the wait going; the start may be a heading, in italics or after a short greeting; a closed card says "+ notes" when working notes follow.

**`check-everyday.mjs`** (in the rig, not in the repo) failed "Needs you says it once" by the hour, not by the build: from 8 PM to 2 AM Before bed's line stands above Needs you and moves it. It measures from Needs you's own top now, and
takes a zone (`ZONE`), so it was run at two hours of the day.

**To take it out:** revert the commit, build the page and restart. Nothing is stored in a new form. For the worker alone, `SCREEN_ON = false` and a page build.

**Checked.** Web 1,066 tests on this branch (13 new) and 1,098 with main as of 791b4e5, all passing, also in `TZ=Asia/Tokyo`, `America/New_York` and `UTC`. Server 3,704 tests over 791b4e5: 81 failing in the sandbox, the same names as on 791b4e5 there. Deliberate
breakages, 95: four get through, all without effect; four more did at first and are caught now. **The worker, with the real `server.mjs` and headless Chrome** on its own port (`rig.mjs`, about 155 checks): 0662af8's worker meeting this one with none, and with one of three
files missing, after which the older one still shows its screen with the server down and the next opening takes the new one; a first visit with a file missing; this worker with the server stopped, dropping out half-way, answering with errors and rebuilding;
`SCREEN_ON = false` from both workers, also with the three files gone; a style and a script that hang; a page the screen can't start; the older workers of §172; pushes; the minute at 320, 390, 820 and 1440 px in light and dark. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark:
`check-about.mjs` (220), `check-remind.mjs` (205), `check-plain.mjs` (242), `check-picks.mjs` (176), `check-out.mjs` with two new cases, `check-everyday.mjs` at two hours, and Before bed, Waiting on your word, the run, Not now, one place, the answers, the unsent message, Since you were last here and the question of the day.
The second Enter that put a new line in the box, and a sentence that was not always true ("It is gone"), showed only there.
**Compared with the live board** (GET only, `board-overlap.mjs`): no dollar figure of this change is on it, and 37 runs of four words or more are, the longest of eight, in the item for the offline screen itself: names of features and ordinary words.
**Not checked:** a real iPhone or iPad and Safari (no WebKit here): above all, that Safari keeps the older worker when an install fails, as the standard says and Chrome does; a real Tailscale Serve; the live board and cards.

