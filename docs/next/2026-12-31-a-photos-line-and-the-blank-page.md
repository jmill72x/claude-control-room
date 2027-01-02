# A photo's line that outlives a reload, and the screen after a minute of nothing (built 2026-12-31; page only, so a web build and no restart)

**A. "Couldn't read…" stays.** A photo that could not be read leaves only a line under the message box, and nothing held a new build back for it, so the page's own reload took both. The line is now kept in the tab's
storage (`web/src/lib/orbit/left-out.js`) until he closes it (a new ×), picks a file again, sends, or the device is no longer paired.

- **Kept, not held.** Holding the build back until he has seen the line would leave an old page open for as long as he stays out of Chat.
- **The tab's storage, not the device's.** The line holds a file's name, and it goes with the tab. So if iOS ends the app, the line is gone as before.
- With several files that fail, each is named since [2027-01-01](2027-01-01-small-faults-before-the-drill.md).

**B. The blank page.** (The minute became eight seconds on 2027-01-01: [the kept screen comes sooner](2027-01-01-the-kept-screen-comes-sooner.md).) How it works: README, "When JarvisOS can't be reached", "A server that never answers".

- **Why there is a limit now, when there was none on purpose.** The reason against one was that slow would be called "isn't answering". So time alone never decides: the server must also leave a small file without an answer, asked for at 45 s
  and given 15 s of its own. That also covers a phone that slept half-way, whose timers are all due at once when it wakes.
- **Why 60 s and not less.** WebKit's 70 s begin before the worker has started, and up to 3 s go to the kept copy. Earlier would be nicer to look at, but the screen gives each of its own tries 10 s, so on a line slower than that it would never leave by itself. After a minute with neither answer there is no working line to
  take away.
- **The page's request itself is not touched:** a signal on it would make another request of a page opening. One that comes after the screen is let go.
- **With no whole screen kept, nothing changes:** the page is waited for as before.

**Checked:** the worker's own code under a clock turned by hand, and the web and server suites. **Only a real iPhone can show** that the screen comes before Safari's error. By hand: with the Mac asleep, open JarvisOS and wait a minute. (With Tailscale off the request may fail at once, which is the old case.)
