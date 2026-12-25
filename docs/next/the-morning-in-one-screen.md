## 182. The morning in one screen: the brief folded in Chat, and "Answer these 3" ("single pane" build 28; built 2026-12-23 on `pepper/morning-1223`, base 791b4e5, landed as fa8cb8c; page only, so a web build and no restart)

The brief is about 80 lines on a full day. In Chat it is now one card: what stopped or broke, in the brief's own words, then "3 things for today" with **Answer these 3**, then **Read the whole brief**. The same three and the same button are on This morning. README: "The morning in one screen".

**How it is made.** `lib/orbit/brief-fold.js` makes the short text, `today-three.js` picks the things, `useToday.js` hands them to both places, `TodayThree.jsx` and `BriefBubble.jsx` draw them, and `question-run.js` has a run of a few questions alone (`only`). Chat.jsx has one line for it.
- **The fold leaves out, it never picks.** A line goes only when it is one of the routine's harmless kinds: a board line, a date, an update, a count, the digest's news. A line it does not know stays, wherever it stands. No line on how the jobs ran, a heading it does not know, a table or a block of code: the brief shows whole.
- **The three are the board's, as it is when he looks,** never the brief's. P0, then what waits on his own words (since §184), then overdue or due within 7 days, then P1. Not offered: answered on any device, put off with Not now, a reminder of his still to come, steps asked for and not here yet. Nothing is offered before the board, his answers and his reminders are read. One that needs his own words is named and opens Chat.
- **Nothing there answers.** The button opens Answer one at a time on the Overview with the ones he saw. Under the title it says "The routine's words, shortened", and over the things "From the board now, not from the brief."
- **Only today's newest brief or digest has the things under it.** An older one is folded, with its day and time.
- A brief taller than the screen opens at its top, not at its end, until he touches the page.

**Also changed.** Chat now reads his answers and reminders as the Overview does (every 30 s in view), and both are read again at every change of tab.

**To take it out.** `FOLD_ON = false` in `brief-fold.js` and a web build show every brief whole again, with the three things and the button under it. For all of it, revert the commit and build. Nothing is stored.

**Left open.**
- The patterns follow what `jarvis/routine.py` and `jarvis/status.py` print. New wording there shows on the fold until a pattern here knows it: too much shown rather than too little. A new heading shows the brief whole.
- A trouble written on the board as an item is a board line, so it is behind the fold unless it is one of the three. What the routine finds broken itself is under Needs fixing and stays.
- The "Heads-up" line stays on the fold, though it is news and not trouble.
- The things for today are not in Listen or in the push.

**Merging with §179 (main 854cd7e).** Three conflicts. NEXT.md: keep both. Chat.jsx: the import line with `WasStrip`, then the `BriefBubble` import. useReminders.js: `[desk, active, visible, at]` from here, and the `useMemo` line with `look` from there. So merged in a scratch folder: web 1,120/1,120, and the checks of this page (206) and of the reminders (205) pass.

**Checked.** Web 1,106/1,106 (21 new). Deliberate breakages, 53: 51 caught, and the two that get through change nothing (another test on the same path refuses the same case). All 30 real briefs and digests since 2026-11-12 folded on the mini and only counted here: the longest fold is 8 lines. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark, both forms of the brief (`check-brief.mjs`, 206 checks):
the fold, the whole text, the run of three, one answered on another device, one that needs his words, none left, a slow read, no brief, the digest, a brief it can't follow, a search. The checks of the run by place, the answers and Not now on the same page pass too; `check-morning.mjs` fails "right under Needs you" at each size, for it counts the Stepping out row of §175 as a panel.
**Not checked:** a real iPhone, iPad or Safari; the page over the live board; how it reads with tomorrow's brief; an item put off with Not now, and one with a reminder, in the browser (both by unit test only). The server's tests were not run: no file of the server changed.

