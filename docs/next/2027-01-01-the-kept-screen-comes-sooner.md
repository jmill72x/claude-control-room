# The kept screen comes after eight seconds, and an alert can say what is wrong (built 2027-01-01; page only, so a web build and no restart)

With the Mac off, opening JarvisOS stayed blank for a minute. Now "JarvisOS isn't answering" comes after eight seconds, and says what may still work. An alert
that the Mac or JarvisOS is down has an address of its own, which opens the same screen at once with fixed words for what is wrong. Nothing sends such alerts yet.
How it works: README, "When JarvisOS can't be reached"; the contract for the sender: `docs/readme/when-jarvisos-is-down.md`.

**What the long wait protected, and what does it now**

- **A phone whose Tailscale takes a few seconds to wake, and a slow line.** The minute was there because the screen gave each of its questions ten seconds and ended it before the
  next, so on a slower line it would never have left by itself. Its questions now overlap and last 30 s each.
- **No going back and forth.** With only the wait shortened, a line of eight seconds an answer would go screen, blank, screen. So the page says "the server has
  answered" to the worker before it loads again, and that one opening has the old minute. WebKit has no way for a worker to see that an opening is a reload
  (`isReloadNavigation` is missing there), hence a message. The page waits for the worker's receipt, a second at most: without it the load overtook the
  message in one browser run of two. A message that can't be given at all never holds up the load.
- **A restart of ten seconds** never needed the wait: the proxy refuses at once, and the screen came at once.
- **Typed text:** an opening has none. A new build still waits for whatever is unsent, as before.

**Why eight seconds.** Three for the page alone, then five for the page with a small file beside it. A phone that is waking may lose its first word to the Mac, and Tailscale's
WireGuard says it again only after 5 to 5.33 s, so a screen after five would come up on a phone that is merely waking. Eight leaves room for that and for the page after it. A wrong
guess costs a glance at the screen, and on a line that is slower than that also time. Measured with a pretend server:

| Every answer takes | Screen | JarvisOS opens | With the minute of before |
|---|---|---|---|
| for ever | 8.2 s | | 60 s |
| 8 s | never (the page is just in time, four of four) | 16 s | 16 s |
| 10 s | 8.2 s | 38 s | about 20 s (reckoned) |

Everything held up for 5.4 or 7 s and then let through: JarvisOS at once, and no screen before it.

**Choices**

- **`/#down/off`, not `/down/off`.** With JarvisOS open, a tap takes the address to the page that is there, as every other notification's does. Another path would load it anew and throw away what is being written; another `#`
  does not. WebKit gives the worker the part after the `#` (its own list of passed tests says so).
- **A page that starts at an alert's address asks nothing.** It has just come from the server. Asking there could go round: no answer to the small file, load again, the page, no answer.
- **The open page looks before it leaves.** It asks the server for three seconds and loads itself again only with no answer, a whole kept screen, and nothing unsent.
- **The words are in `offline.html`, and the address only picks one.** An unknown word gets general words, so a newer sender meets an older page safely.
- **"That is what the alert said"** stands under off, password and login, because the screen can't tell an old alert from a new one, and the phone's own Tailscale may be what is off.
- **"Nothing reaches Jarvis" for off, password and login,** because the Claude app talks to Jarvis on that same Mac, and he and Tailscale start with the login.

**Left**

- On a line slower than eight seconds an answer: the worker could hand the page it has already asked for to the next opening. Not done, because then an opening could show a page that is some seconds old.
- An old alert, tapped when all is well, shows its words for a blink before JarvisOS opens (about 60 ms here).
- With JarvisOS open and something unsent, a tapped alert shows only the header's "Can't reach the server".

**Checked:** the worker and the screen under a clock turned by hand; the built page in headless Chromium against a server that hangs, refuses or is slow; light and dark at 390 px, and at 320 px with the
text at 1.6 times; deliberate breakages. **Only a real iPhone can show:** the eight seconds themselves, a tap on a push with such an address, closed and open, and that the message reaches the worker before the load. By hand:
with Tailscale on and the Mac asleep, open JarvisOS and count.
