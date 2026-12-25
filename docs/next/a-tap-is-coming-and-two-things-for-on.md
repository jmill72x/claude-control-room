## 203. A tap is coming, and two things for On the desk ("single pane" build 44; built 2026-12-24, stacked on main `096a10c`, not committed; server and page, so a restart and a web build)

### First part: a tap is coming

README "A tap is coming" has the call, its answers and every rule. **Nothing calls the route yet:** the jarvis program that does is the next step (Vision's), and until then the page and the notification never show.

**Where it differs from the plan and the brief, or fills a gap in them**

- **`count` is cards in all, the rest within the hour after the first.** The call has one time, so "2 more before 5 PM" had to come from somewhere: it is that hour's end, rounded up. The caller must mean it so.
- **Any approval card ends the line, also with more to come.** The server can't tell which card was meant. A program with three cards says it again after each.
- **The answer to the call says until when he asked for an hour** (`askedUntil`), so the program can hold its card without reading the chat. Nothing here makes it: the hour is a request to the lead.
- **Not for an hour shows only while the tap is under an hour away.** Before that there is nothing to put off.
- **"In his hand" is worked out for this too, with the front row (§193) off,** which it is by default. So every paired approver's page now sends its marks while it is touched. They are two times, kept in memory; no card waits because of them.
- **The notification uses the bell's tag form,** so `web/public/sw.js` did not change. It goes in the minute from two to one before the time, never after: a device put down in that minute still gets it.
- **On the desk's night screen does not have the line.** No notification goes at night either, so a card said for 6 AM is on the Now tab alone.
- **No row in Try it once:** the list is still at its eight.

**After Ultron's read (12-24, GO with six lows), a second round,** each with a test that fails without it: ten minutes at least between two notifications, whatever the call changed; "tomorrow" only for a time still ahead; at most 30 log lines an hour from the calls; an Undo on the line after Not for an hour; the first look 25 seconds after a start; one sentence out of these notes.

- **For the program that calls:** read `askedUntil` in each answer, since an Undo sets it back to null, and keep the line up while the hour runs: Undo is on the line, so a program that clears it takes the Undo away too.
- **A line held back by the ten minutes is not used up.** It goes if they end inside its own minute, and does not count toward the six.

**Checked.** New tests: 29 on the server, 17 on the page; the first round's also in Tokyo's time zone. Whole suites, deliberate breakages and the headless figures are at the end of this section. The real `server.mjs` on a scratch port, home and sockets, 14 checks: told on the socket, refused on the TCP port, a restart keeps it, Not for an hour stored in the chat, a card from the channel ends it.
**Not checked:** a real push, Safari, a real iPhone or iPad, how the lead acts on the hour's line, and the call from a real jarvis program.

**To take out:** revert the commit, build the page, restart. `server/data/coming.json` can then go; a `coming` row saved in `switches.json` is ignored by the older build.

### Second part: On the desk

- **Keep this screen on** stands in the place of "This screen will sleep as usual." when the browser has a Wake Lock and refused it. It asks inside the tap, which is what Safari wants after a reload, and stays on the screen. A second no is said beside it. In a browser with none the plain line stays.
- An open card there has its usual buttons.

**Not checked:** a real Wake Lock on an iPad. The stand-in refuses every request that is not made in a tap, which is Safari's rule as far as known.

### Figures for both

After the second round, on main `096a10c`: server 4,295 tests, the 81 known sandbox failures and no other; web 1,410 of 1,410; its own deliberate breakages 18 of 18. Undo was not looked at in a browser: it is the first button's own class and hold, checked by the source test and a page build.

The first round, before the stacking: deliberate breakages 62, of which 60 were caught at once and the other two after a check was added. Headless at 390, 820 and 1440 px and on their sides, light, dark and night, 142 checks: the words, 44 px, contrast 4.5, nothing over the side, a tap in the button's first second that sends nothing, one message for a double tap, the other device saying so, a card that takes the line away on both.

