### A shorter Overview (single-pane build 93, the fold; built 2026-12-29)

A panel of the Overview that the owner has not tapped in fourteen days stands folded under one line at the end of the page:

> 3 more you haven't opened since Dec 24: New things to try, Today's schedule and Agents. Show them.

One tap shows them under the line, on that device, and it stays so until he taps the line again ("Below: 3 you haven't opened since Dec 24. Fold them."). Folded is not removed: every panel, route and way in is still there.

**What it goes by** is the count of [what gets opened](what-gets-opened.md), read by the page (`GET /api/used`) as he comes to the Overview. The server is as it was.

- **Fourteen whole days with the Overview have to be kept,** today not among them. With thirteen nothing folds. Only a day on which the Overview was opened (`overview` in the count) is one of them: a week away, or fourteen days in Chat alone, folds nothing by itself. The fourteen then reach further back, and the line names their first day.
- **`overview` counts every way there, with no tap needed:** the app opened from the Home Screen, a reload, coming back to it, its tab, a reminder's notification. A day spent only On the desk counts as well, since that screen stands over the Overview, though the panels are not on it; the count can't tell the two apart. A page that stays in sight past midnight counts nothing for the new day until it is put away and looked at again, so the fold then only comes later.
- **A tap keeps a panel out** for the next fourteen of those days, on every device. The device he tapped on also keeps the day itself, so a count that was not sent yet is not missed.
- **What folds is settled as he comes to the Overview.** An answer that arrives after he touched the page, or more than 1.5 seconds after he came (`ARRIVE_MS`), waits for his next visit, so nothing goes away under his finger or while he reads. Kept in the page's memory only: on a line so slow that every opening takes longer, nothing folds until he goes to another tab and back; a panel he taps stays where it is until he folds the line or comes back. Less than ten minutes away from the page is the same visit.
- **A way to a folded panel brings it out first:** "Show what is running" (in the Now chip's details and under "Keep building"), Show me in New things to try, a line of Since you were last here, a tap on On the desk.

**Which panels fold.** The count sees taps, not looks. So the question for each was: can he use it without a tap, and is that seen nowhere else?

| On the Overview | Folds | Why |
| --- | --- | --- |
| New things to try | yes | one folded line; opening it is the only use |
| Today's schedule | yes | read without a tap, but a missed run is an alert in Needs you, and the Now chip has the next job |
| Agents | yes | the Now chip at the top says who works, and its details have "Show what is running": to a run's Stop that is the chip, that button, then Stop. The rest takes a tap |
| Needs you, with an approval card | never | it asks him |
| Heads up | never | a warning, there only while there is one |
| Jarvis owes you | never | a promise that is still open |
| Usage | never | the rings are read at a glance, and a tap only opens Burn; "Keep building" is offered there |
| Desks | never | what each project says under its chip is read, not tapped |
| This morning | never | it is read, and folds itself once read |
| The week in a minute | never | it is read, and there for a day and a half |
| What went without you | never | one line that is read, with a Stop behind it |
| Since you were last here, Before bed, Used it all | never | lines that are read and go by themselves |
| Updates by night and by day, Keep building | never | they say what is on, with the way off |
| Discord: what is left | never | not counted |
| Loops | never | there only while a repair is open, and it has nothing to tap |
| Stepping out | never | a button for when he is leaving, not a panel |

**What brings one out by itself** (`tryNew`, `scheduleRed`, `agentsRed`), for the rest of that visit:

- New things to try: one that was added since the first of the fourteen days.
- Today's schedule: a missed run today, jobs that can't be read or were read too long ago (the server's `stale`, which has no error when the reader hangs), or a repair of the last week that did not hold.
- Agents: runs that can't be read or were read too long ago, a folder of them that can't be listed (one file that can't be read is not enough: an old broken one would keep the panel out for good), an approval card that waits, the red line why no build starts (also in quiet hours), a tap that is coming, a build that waits on his yes, and a ready list with fewer than two builds that could start (`READY_LOW`, the server's `LOW_UNDER`), since that notification opens the Overview. With the list off or never used there is no such red. A run that starts or ends is not new in this sense: that is all day long.

While the line is open they are in sight anyway, so nothing moves.

**A panel that comes out moves what is under it.** So the line itself, and the buttons of the ready list in Agents, take no tap for their first second in a new place (`usePlace`).

**As it was,** with nothing folded: a device that is not paired, a server without the count, no answer, a day in the count that is later than the device's own (a clock set back; also a device in a time zone west of the Mac mini, late in the evening).

- **To turn it off:** `UNOPENED_ON = false` in `web/src/lib/orbit/unopened.js`, and build the page. To let one panel fold no more, take its line out of `FOLDS` there. For another to fold, it needs its line in `FOLDS`, its place in `Overview.jsx` (`own`) and a word of what is red on it.
- Kept in the browser: whether the line is open, and for each of the three panels the day of the last tap.
- Code: `web/src/lib/orbit/unopened.js`, `web/src/orbit/Unopened.jsx`, `useUnopened.js`, `unopened.css`. Tests: `web/test/orbit-unopened.test.js`.
