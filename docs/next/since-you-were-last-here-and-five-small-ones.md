## 169. Since you were last here, and five small ones (board f2de89a1, and lows of Ultron's 2026-12-22 reviews of §167 and §168; built 2026-12-22 on `pepper/since-1222`, merged as main f802500; server and page, so a restart and a web build, in either order)

How it works: README, "Since you were last here".

**The small ones**

- The drafts' note is there in the opening view of a phone or a pad too, and "8 wait at the mini, 2 drafts." counts them.
- A jump from Find to a message stops the chat following its end, so the next message doesn't pull it away.
- A start keeps one of two stored lines with the same `clientId` when they are alike in all but number, id and time, and no reply names the first: the
  one trace of a failed write that could not be taken back. Anything else keeps both. The chat file has one writer, which a comment there now says.
- A transcript line dated more than five minutes ahead no longer blanks the model's name in What is live.
- A chat message that never reached the server says "Not sent: you're offline" or "Not sent: can't reach Jarvis", not Safari's "Load failed" (from the iPhone check above).

**Choices**

- **The starts have a ledger of their own.** The heal ledger was to be the source, but it holds only the cards the server offered; a restart the lead makes isn't in it.
- **"Went live" is a start on another commit than the start before.** A crash or a restart on the same code is not an update, and two merges taken in one restart are one.
- **The questions need a ledger too:** the board says what is asked, not since when. A reworded question keeps its time.
- **Nothing found is no line,** and neither is the session's peak alone, so he can't take a quiet page for a check that passed.
- **A part that is short is said to be:** "at least", or by name. A read that fails later in the visit takes nothing back that was shown.
- **Jobs open Needs you's Alerts,** where a failed job's card is. The Schedule shows today only.
- **By the server's clock,** so a phone set to a wrong time counts right, and a mark ahead of the clock starts over.

**Left**

- What isn't counted (README's list). The one that may be missed most: a new page build with no restart.
- `since.mjs` waits for the notifier's file to know when an alert with no time of its own began; one not told yet counts as new.
- Nothing says on the card itself which question is new.

**To take it out:** revert the commit, build the page and restart. `starts.json`, `asks-seen.json` and the browser's `jos.since.here` are then read by nothing and may stay. Nothing else stored changes shape.

**Checked.** Web 887/887 (18 new). Server 3,573 tests (36 new), 81 failing in the sandbox, the same names as at 9bf9100 there. The changed test files, and the whole web suite,
also in `TZ=Asia/Tokyo` and `America/New_York`. 114 deliberate breakages: five got through at first, closed by a stronger test or by taking the needless line out; all caught now. The real
`server.mjs` started three times on a scratch home, port and board with a stand-in for `git-read`: a first start, a new commit, the same commit again, a run that finished and a question put on
an old item, the refusals, and nothing of it in the log or `/api/dashboard`. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-since.mjs`, new, 164 checks); this-device,
places, up-next, whats-live and unsent pass on this build. The Find jump fails there on 9bf9100, with the page's scroll events held back. The usage history and transcripts of the mini, read only: no hole over half an hour in a week's readings.
**Not checked:** a real iPhone or iPad, and Safari (above all what "here" is there after a night in the background); the live server's own first count; a real land seen through the real `git-read`.

