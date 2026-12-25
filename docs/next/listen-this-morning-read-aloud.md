## 154. Listen: This morning, read aloud (Jeff's yes of 2026-11-11; built 2026-12-22, with the five findings of Ultron's review, on `pepper/hear-morning2-1222`, base 14d2e88, not committed; server and page, so a restart and a web build)

One tap on the This morning card reads the short version in the Mac's voice: what waits on him, what
broke, what is due. README, "This morning", says how it works.

**Choices**

- **The server makes the words, from its own data.** The browser's own voice was the other safe way, but
  on an iPhone that is only the compact system voices. `GET /api/morning-words` gives the words and an
  id; the speech route reads only what this server holds under that id. A page has no way to send text.
- **From the board and the alerts now, not from the brief's list.** The long brief's list is mostly the
  agents' own work and is hours old by the time he listens; the board's asks are what Needs you shows.
- **P0, overdue and due today are "today".** Then up to five in all by title, then counts, then at most three
  due within a week. No priorities are spoken.
- **No all-clear over anything it left out** (Ultron, medium). The first version knew only the board, the jobs
  and the services, and said "Nothing is waiting on you" over an open approval card. Now everything Needs you
  shows is named or counted, a part that couldn't be read is named before "That's it", and the sentence is
  "Nothing on the board is waiting on you" always, so it is true by itself. What a card asks, and what a
  local alert says, stays off the speaker: a count is enough to send him to the page. A stale reading counts
  as not checked, because that is what it is.
- **A board title is the one outside text the voice reads** (Ultron, medium), with the names of jobs and
  services. So it is one phrase (no sentence end, no line break), behind words that say it is the board's.
  A comma is still a pause: the words before the list are what tells the two apart, not the comma.
- **It plays on when the screen locks,** and on a Mac it keeps playing from a background tab, which is
  the same event to a page. A phone left on the counter locks within the minute. Chat's messages still stop
  there. `useStopSpeechWhenAway({ throughLock })` is the one switch. The device's own voice never takes
  over on a page hidden since the tap (`leftAlone`): it would start on a locked phone, or on unlocking it.
- **A failed job is said by its label** where config's `jobs` has no name for it: the page's short name is the
  label's last part, and "friday" alone tells the ear nothing. To hear better words, name the job in `jobs`.
- **The cloud jobs** (the ingest's) are a gap once their last report is old, and "No job is failing" is left out
  then. With no report held, as after a restart, nothing is said of them.
- **Stop stays while it plays:** `keepWhileReading` holds the card, without a word of the brief on it.
- **A killed render's folder goes at the next start,** told by the process number in its name (`workLeft`),
  so a second server's live render on the same folder is safe from the sweep. Turning read aloud off
  (`clearSpeechCache`) still removes every folder: that is its job, and a render tries once more.
- **Nothing records a listen:** no cache file, no log line, no device named in a failure.
- **No brief is still a morning.** From 5 AM a small card with Listen shows on a day without one, weekends too.

**Either half first is safe.** The page before the restart: its read of the words answers 404, so there is no
button and the card is as it was. The server before the web build: nobody asks.

**Left**

- On the iPhone, once live: the first tap starts Evan, it goes on after the screen locks, the lock screen's
  pause leaves the button on Listen, and a call or another app's sound doesn't leave it stuck on Stop.
- A title that is jargon is still jargon ("fence escape via zsh"). The fix is the title.
- The words' day is this server's. On a device in a time zone where the date differs, there is no button until
  the dates agree.
- A new word the brief's routine uses for its jobs line makes it "I can't follow this morning's brief":
  `RAN`, `FAILED`, `PART_GONE` and `DRAFTS` in `morning-words.mjs` go with `morning.js`'s own.

**Checked.** Server 3,344 tests, 81 failing in the sandbox, the same names as at e4c11b5 there; web 666/666;
the words' tests also in `TZ=Asia/Tokyo`. Mutants: 56 of 59 on the first build (the three left were second
guards), then 55 of 55 on what the review changed, and 15 of 15 on the jobs' names and the cloud jobs. Headless Chrome over the real words, routes and speech
code with `say` and the page's Audio faked, at 320, 390 and 820 px, light and dark: 102 checks (the tap,
Stop, loading, the lock, folded, leaving the tab, the device's voice taking over in view and not on a
hidden page, words that change while it reads, no brief, the card held when the feed's read fails, nothing
on disk or in the log). On the page before the review's fixes the same script fails six of them, all of the
hidden page and the held card. **Not checked:** any sound at all, a real iPhone or Safari, the live server.

