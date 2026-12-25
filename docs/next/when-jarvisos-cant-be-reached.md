## 172. When JarvisOS can't be reached: one fixed screen in place of a blank page or the browser's error ("single pane" build 20; built 2026-12-22 on `pepper/unreachable-1222`, merged as main 1d05b53 and live that evening; Ultron's five findings fixed the same night on `pepper/reload-fix-1222`, not committed; page only, so a web build and no restart)

How it works, and the way back: README, "When JarvisOS can't be reached".

**A decision this changes.** `sw.js` had no fetch handler on purpose, because a cached page once saved an old board over a newer one. It now has one that keeps a
single fixed screen with no board code, checked by its bytes, and never the app, its assets or an API answer.

**Choices**

- **Tailscale Serve's bare 502 counts as "no server".** The brief said "only when the network itself fails". But with this server stopped, Serve still answers, with
  Go's stock 502: no body and none of our headers. So the network never fails in a restart, the case Jeff meets several times a day. A 502 that carries the server's policy header is the server's own and passes.
- **The three files are checked by hash, when kept and when shown.** The server answers a missing file with the app's page, so a plain "cache /offline.html" against an
  older build would have kept the app itself: the very thing the old rule was there to prevent.
- **Three files, not one,** because the page's policy allows no inline script or style. The worker answers the two extra ones only by their exact paths.
- **No navigation preload:** WebKit bug 236483 had it opening home-screen apps on an empty page. A test holds it out.
- **No time limit in the worker on a page opening.** One would turn a slow connection into "isn't answering". A hung connection stays blank until the browser gives up, as before.
  Its reads of the kept screen do have one (3 s, and 15 s to fetch it), so a browser store that hangs can't hold up a page or a new worker.
- **The screen sets no next try once it starts to load the page,** or a slow load would be started over every 5 seconds, for good.
- **One reload, then JarvisOS starts inside the screen** (Ultron's medium, 2026-12-22). If the worker's requests failed while the page's worked, the screen reloaded
  every 5 seconds for good, and the help's minute began again each time. He proposed a marked address (`/?direct=1`) that the worker leaves to the browser. Not taken: a server
  that drops out just then would leave the browser's error or Serve's blank 502, with nobody there to try again; and the mark would have to be cleaned out of the address, the history and a bookmark.
  Started in place, the screen goes only when the app's style and script are in, and the address is never touched. The first try is still the plain reload, the way seen working on the iPad.
- **The kept screen's headers come from the worker's own code,** not from the copy, because the hash covers only the body.
- **A tapped notification with the screen open** moves its address to that tab, so the chat is what opens.

**The iPhone, from WebKit's own code and bug list (read 2026-12-22, not tried on a device).** For a page opening, WebKit gives a worker 70 s and then goes to the network
without it, and the same when the worker is stopped before it has answered. So a stuck worker can't hold a page *opening* shut for longer than that. This is true of openings only: every other request of a page under
a worker (its script, its style, `/api`) goes to the worker first with no such limit, so a stuck worker can hold those up; the way out is a new worker (README, "The way back").
The old bugs with home-screen apps and workers (225083, 211018, 256219) are closed. Bug 319985, files sent empty from pages under a worker, is closed as fixed: in WebKit's main line on 2026-10-10 and
on a Safari release branch on 2026-10-17. The bug doesn't say which iOS has it, and reports go up to iOS 27, so the page keeps sending a copy from memory.

**Seen on Jeff's iPad on 2026-12-22, at 1d05b53:** reopening, the chat, a photo, the screen with Tailscale off, and JarvisOS opening by itself when it came back.

**Still owed on a device**

- After a minute with Tailscale off, Bring Jarvis Back opens, and coming back to JarvisOS works.
- JarvisOS starting inside the screen, in Safari. By hand: open JarvisOS in a Safari tab, turn Tailscale off, reload the tab (the screen), turn Tailscale on. The reload that he made himself counts as the one reload, so it starts in place.
- A push arrives and its tap opens the chat; VoiceOver reads the two lines that come after a minute.
- The same on the iPhone.

**Left:** no offline board or chat, and no queued sends, as planned. Build 21 also touches `sw.js`, so it goes on top of this. With the Mac asleep, an iPhone may get the browser's error rather than the screen
(README, "Known limit"); a limit in the worker a little under WebKit's 70 s would bring the screen instead. Not built: it changes the choice above.

**The five findings, checked (2026-12-22).** Web 946/946, also in `TZ=Asia/Tokyo` and `America/New_York`; the four server files that read these ones, 72/72. 111 deliberate breakages, all caught. The real `server.mjs` with headless
Chrome: 1d05b53's screen going round with the server up, and out of it by itself once the new worker is served; a worker that never reaches the server, ending in JarvisOS after one reload, the page the same as in a plain opening; the
page never coming, ending in the help; a server that drops again before the page, its style and its script; tonight's worker to this one; the way back from both; and every earlier case again.

**Checked.** Web 914/914 (20 new), also in `TZ=Asia/Tokyo` and `America/New_York`. Server 3,592 tests, 81 failing in the sandbox, the same names as at 1ff3060 there. 62 deliberate breakages, all caught; five got through at first, closed by
stronger tests or by taking the needless line out. The real `server.mjs` on a scratch home, port and board behind a stand-in for Tailscale Serve, with headless Chrome: stopped and started, no network, its own 404, 500 and refusal, a new build
while up and while down, a device with the old worker, a broken screen, real pushes with the server up and down, both ways back, a worker that answers every page wrongly, and the
minute at 320, 390, 820 and 1440 px, light and dark.
**Not checked:** a real iPhone or iPad, Safari, VoiceOver itself, and the live Tailscale Serve's 502 (read in its source and seen in a report by someone else, not tried here).

