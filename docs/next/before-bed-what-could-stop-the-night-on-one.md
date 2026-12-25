## 171. Before bed: what could stop the night, on one folded line from 8 PM to 2 AM; and two lows of §170 ("single pane" build 18; built 2026-12-22 on `pepper/before-bed-1222`, base 1ff3060, not committed; server and page, so a restart and a web build: restart first, else the line says for that while that it couldn't check the session limit)

How it works: README, "Before bed".

**Choices**

- **"Nothing is marked next" was dropped.** The lead also starts work with no `next` mark, so it stops nothing, and the row
  would soon be read past. "Everything marked next waits on you" stayed: it is true as it stands, and the row adds that other work can still start.
- **A card brings it back by its time, not by a count.** The mark holds the times of the cards that waited when he closed it. Each has two (the prompt's and
  its card's), and either is enough, since a card is listed under the one before it has the other.
- **The rows in the order of what they stop,** so the line names the worst. The lead's own card comes before an older one of a run's: it stops all he does.
- **It waits for every check, up to half a minute,** and then speaks once, rather than growing row by row.
- **The session's row is about the wake-up's stop, not about full:** at that percent no new build is asked for. It gives the reset beside it.
- **The notifications' row leaves Macs out.** Nobody takes one to bed, and it would be the same line every night.
- **Its own words for a night's reminders come from the server** (`night`), as `approvalReminders.night` is in `server/config.json`, which the page doesn't see.
- **`Strip.jsx`** is the folded line taken out of `Since.jsx`, whose look and words are as they were.

**The lows**

- N1: a minute in which a service reads as unknown no longer lets go of what was told, at any uptime. So one unreadable minute in an outage doesn't
  push it again, and neither the events' ledger, which is cleared by the same set. Down is not held in that way: it needs nothing, and an ack's expiry is told as before.
- N2: "full between" and "as early as" never give a time after the session's end (`nearFive` in `web/src/lib/orbit/up-next.js`).

**Left**

- A service that is unknown for over ten minutes right after a restart and then turns out to be down may be told once more, as before.
- A post draft that waits for his review is not in it; it stops no build.
- The card's row is as old as the page's last read, 30 seconds at most while the page is open.

**To take it out:** revert the commit, build the page and restart. `jos.bed.closed` in the browsers does no harm.

**Checked.** Web 917/917 (23 new). Server 3,596 tests (4 new), 81 failing in the sandbox, the same names as at 1ff3060 there. The web suite and the changed server test files
also in `TZ=Asia/Tokyo` and `America/New_York`; the hours at 7:59 PM, 8 PM, midnight, 1:59 and 2 AM, and both changes of the clocks. Deliberate breakages, 91: twelve got through at first, closed by stronger tests or by
taking the needless code out; all caught now. The real `server.mjs` started twice on a scratch home, port and board, for `night` with and without the setting. Headless Chrome with invented
data at 390, 820 and 1440 px, light and dark (`check-bed.mjs`, about 180 checks: every row opens its place, the edges of the hours with a shifted clock, eight states of the notifications, closing, a later card, reads that fail);
`check-since.mjs` and `check-up-next.mjs` again on the same build.
**Not checked:** a real iPhone, iPad or Safari, so the notifications' row against real ones; the line on the live server's data; a service really down.

