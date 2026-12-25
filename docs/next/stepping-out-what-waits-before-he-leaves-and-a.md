## 175. Stepping out: what waits before he leaves, and a drafted message he sends himself ("single pane" build 23; built 2026-12-22, the review's two mediums and six lows on 2026-12-23, on `pepper/stepping-out-1222b`, base 801db77)

**Why.** Approval cards that waited while Jeff was away are the biggest stall: 28 of 232 cards made up 95% of the waiting, and half of those began in the daytime (the plan, `designs/2026-12-23-single-pane-builds-22-25.md`).
Before bed looks only at the night. **How it works:** README, "Stepping out". Page only: the server and the channel are untouched.

**Choices.**
- **"Use last time's words" was built and taken out before it went live.** It kept what he had added, for the next time, unless a list of words said it could be an OK. In review about 100 of 125 ways to give an OK or an exception ("Except the
  Pi.") passed the list, and no list can hold that. Don't build it again.
- **A message already in the box is never mixed or lost.** Words, a file, a file still being made ready, an Ask Jarvis thing and a reply all count. He opens it, or sets it aside whole. It comes back only by his tap: by itself, it could land
  under a second tap on Send.
- **Send, Enter and the approval cards' buttons take no tap from the one that fills the box until a second after the box is drawn,** because the button that filled it can stand where one of them is, and the first visit to Chat can take longer than
  a second to open. The cards use the hold the Overview's card has (`PermissionCard`'s `hold`); their own rules are as they were. A machine's Face ID ask, over the same box, isn't held: Face ID is the second step of its Confirm. Its Refuse has none and takes a tap at once,
  as that card's own rule wants; a stray tap there fails safe, and he asks again after 30 seconds.
- **The all-clear is about the work, not about him:** "nothing found that would stop the work". The rest is one row with Needs you's own number. `Waiting.jsx` tells it (`needsCount.js`), so there is one count. The row says "4 things wait", not "4 more":
  that number counts some of the sheet's own rows too.
- **Departures from the plan.** The words always name the day too ("until 6:00 PM on Tue, Dec 22"), so they read right the next day. Each card, and each ask for his word, is a row of its own. A session that waits on an answer in its
  terminal and a restart card that waits for a tap are listed as well. From 8 PM the sheet gives the count of what Before bed's line holds and a row that opens it, not the things again.
- **The lead's own waiting card** says that he reads nothing sent to him until it is answered, since the drafted message would wait behind it.

**Left.**
- Times are by the device's own clock: on a trip, "6:00 PM" is the time where he is, and the lead reads it as the Mac mini's.
- A message set aside lives in the page's memory, like any draft in Chat: closing the app loses it.
- On a phone, Back while the sheet is open leaves the Overview.
- It helps only when he taps it. Whether the waits get shorter will show in the approvals' log after a week or two.

**To take it out:** revert the commit and rebuild the page. It leaves nothing in the browser's storage.

**Checked:** web 1,012/1,012, also with the clock in Tokyo and in New York. Every draft at every choice of every half hour of 2027 against the one fixed sentence; both clock changes, midnight and the year's end. Deliberate breakages, 89, one of which got
through at first and is caught now. The 19 server test files that read the page: 487 tests, four failing in the sandbox, the same four as on ddba0c4. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-out.mjs`,
about 250 checks): the sheet and its rows, a card that comes while it is open, the box in use, set aside and put back, a slow first visit to Chat with a tap on Send as it comes up, a card in Chat through the hold, Needs you's number, the evening
beside Before bed and 2 AM passing with the sheet open, each source that can't be read, both clock changes. The checks of five earlier builds on the same page pass too (`check-copy.mjs`, `check-about.mjs`, `check-bed.mjs`, `check-unsent.mjs`, `check-word.mjs`).
**Not checked:** a real iPhone, iPad or Safari (whether the keyboard comes up by itself in Chat, and iOS's own day-and-time picker); a real message to the lead; the live board and cards.

