### This morning: the brief at a glance on the Overview (board 5afa1e99; built 2026-12-21, page only)

Under Needs you (and Heads up, when it shows), only on a day the lead has posted a morning brief
or, on a Monday, the weekly digest: did everything run, up to five lines, how many more there
are, and a button to the full brief. Opening it, or **Mark read**, folds the card to one line on that
device until the next brief.

- **Where it comes from:** the post the Feed tab pins (`GET /api/feed`), so only a paired device
  sees it. The Overview reads it when it opens, then at most every 15 minutes.
- **The lines,** in this order: what the brief says needs fixing; one line for all the updates that
  wait (macOS, Homebrew, the Pi); then the board items **first listed in this brief** (the
  routine keeps the day each was first listed, over briefs and digests alike). An item listed
  yesterday was in yesterday's brief, so it isn't new. Everything else is counted. Every line
  under "Needs fixing" is a fix, whatever its words. A digest's rows come from "Week ahead" alone:
  the news, post ideas and picks below it are words from the web, so they are only counted.
- **What the post leaves on the board** is said apart: "80 more waiting on you on the board, 1 of
  them new today", from the post's own last line under "Waiting on you". "Nothing new today" shows
  only when that line, the rows and the counted lines all say so, and never when the board
  couldn't be read or the post failed its own check.
- **A run that failed** is passed on, above the rows and outside the five: "Missing: Claude's news
  and post ideas are missing today (…)", as the routine says it near the top of the post.
- **Hidden characters** are taken out before a line is read.
- **When it can't follow the text,** only the link shows, never a guess. It looks for the line that
  says how many jobs ran clean, or that nobody could tell: above the first heading in a brief, under "Week ahead" in a
  digest. Words left above that line are passed over. The wording is the routine's (the lead's
  repo, `print_report` in `jarvis/routine.py` and `board_brief` in `jarvis/status.py`), so a change
  there can turn the card into the link, or misread a line: change `morning.js` with it.
- **The button** says "Open the full brief" and opens the file in Files when a folder there lists
  `brief-<date>.md` (or `digest-<date>.md`). Else it says "Read it in the Feed", where the same
  post is pinned at the top.
- Code: `web/src/lib/orbit/morning.js`, `web/src/orbit/Morning.jsx`; `useFeed.js` (`glance`) and
  `usePapers.js` (`wanted`) do the reading. Tests: `web/test/orbit-morning.test.js`.

**Listen** (2026-12-22, NEXT §154) reads the short version aloud, in under a minute on most days; the
button is **Stop** while it plays. It is on the open card and beside the folded one.

- **The words are the server's,** made in `server/lib/morning-words.mjs` when a page asks
  (`GET /api/morning-words`, a paired device, the Feed's rule): the day and date; how many approval
  cards and sessions wait for an answer; what needs the owner today on the board (P0, overdue or due
  today, by title, at most five, then "and N more"); how many others wait there; failed jobs and
  services that are down, by name; how many other alerts are on the page, the local scripts' included,
  and how many are acknowledged; post drafts, fixes that wait for an OK and repos to push, counted;
  what is due in the next 7 days. A question the owner put off is in none of these. No model, no new source. They are what the page's own routes would answer
  **now**, not the brief's list, so an item answered since is left out and either form of the
  brief gives the same words. Of the brief only its day, its own notes that it failed or lacks a part,
  and its count of drafts (where the review queue is off) are read.
- **It never says more than it knows.** Everything Needs you shows is named or counted, and the only
  all-clears are "Nothing on the board is waiting on you" and "No job is failing". What an approval
  card asks and what a local alert says are never spoken. A part that couldn't be read, or only as an
  older check left it, is named just before "That's it": "I couldn't check the jobs and the post
  drafts." A new kind of card in Needs you must be added here; a test fails until it is.
- **A board title is the one outside text the voice reads.** Whoever words an item words that, so a title is
  always introduced as the board's ("On the board, 2 things need you today. First, …") and is one
  phrase: every sentence end and line break in it becomes a comma, so nothing in it can sound like
  Jarvis's own next sentence. Job and service names get the same; a job is said by its name in
  `jobs`, else by its label as words ("com.garden.alert.friday" is "garden alert Friday"). Numbers, times and names keep their
  dots ("0.4.15", "Node.js"); initials are said as letters ("U.S." as "U S").
- **Titles are made sayable:** ids, hashes, links, brackets and P-numbers go, a file's name becomes "a file",
  dates and times are said as a person says them, and a long title is cut at a pause.
- **The page can't choose what is spoken.** The answer carries an id (`w_` and 16 hex digits of the
  text's hash), and the page asks `GET /api/chat/speech/<that id>`; an id the server doesn't hold
  is a 404. Chat's limits, voice, kill file and fallback to the device's own voice all hold.
- **Nothing records a listen:** the audio is never in the speech cache (the last two are held in
  memory), a render that went well has no log line, and a failed one says "for This morning", no device.
- **It plays on when the page is out of sight,** in the Mac's voice: on a phone that locks, and **on a Mac
  from a background tab** too. The device's own voice stops there, as in Chat, and never takes over
  on a page that is or has been hidden since the tap: if the Mac's audio fails or is late then, it stops.
  Leaving the Overview or closing the page, or a tap, stops both. One thing speaks at a time in the whole page.
- **The card stays while it is read.** If its view goes meanwhile (no brief today and a feed read that
  fails, midnight), the card is Stop and "Reading aloud" until it ends.
- **A day with no brief** (weekends, or one that never came) has a small card from 5 AM: "No brief
  today", and Listen, whose first sentence says so.
- Without `chat.speech` the device's own voice reads the same words; with no voice at all there is no button.
- Tests: `server/test/morning-words.test.mjs`, and the Listen tests in `web/test/orbit-morning.test.js`.

