## 204. The session is there to be used up: the wake-up's stop at 97%, and a build count that follows the pace (Jeff 2026-12-24; built 12-24, second round after Ultron's read the same day, stacked on main `aeeac2a`, staged, not committed; server only, so a restart and no web build)

Jeff asked on 12-24 that a session with builds going should end as near full as it can; a session limit is no reason to hold work. The 75% stop had kept the wake-up silent while there was still room. README "The session is there to be used up" (under "The idle wake-up") has the rules.

**What changed**

- **The session's stop is 97%, not 75** (`IDLE.sessionPct`): above 97 the session is about one reading from full.
- **From 23:00 to 07:00 the stop stays 75** (`NIGHT_SESSION`, one constant, with the reason and "delete me" beside it). The lead's own usage gate still asks Jeff before each agent start from 75% of the session, and a card at night may wait unanswered. **When the jarvis release without that gate is live: delete `NIGHT_SESSION`, make `sessionBarAt` return `IDLE.sessionPct`, and take out the three tests that name it** (`proactive-idle`, `build-room`, `session-heading`).
- **The build count follows the pace.** With the session heading for under 85% by its reset the wake-up goes below 3 builds, under 60% below 4, never more. It reads the usage panel's `heading` (§170), its top figure. With no heading, or a limit in the way, the count is 2 as before.
- **The wake-up says it:** "At the last hour's pace the session is heading for 58% by its reset, so the build count is 4, not 2." One whole percent; the count is worked out from it wherever it is needed and is never a field.
- **The page needed nothing:** Up next and Before bed already say the server's `floor` and `sessionBar`, which are now the moment's.

**Where the numbers come from.** The steps were set from a replay of past sessions; the figures are kept out of this public repo. From 85% up a session often fills by itself, so nothing is added there.

**Choices**

- **The proactive check's "session" heads-up keeps 75** (`RULES.sessionPct`); the two numbers were one and are now apart. It only tells the lead, and whether it should still exist is Jeff's.
- **The bundle path keeps 75**, as its own `BUNDLE_SESSION_PCT`: it starts runs nobody asked for and is still in soak, and each such start from 75% meets the same card.
- **The night is 23:00 to 07:00, the brief's and the card rule's, not the reminders' quiet hours from 22:00.** So from 22:00 to 23:00 a wake-up can still go over 75%.
- **The count rises only where a wake-up can go.** At a held limit two builds still read as "enough", so no log line or page text changes there.
- **A source test was changed on purpose:** "no alert, wake-up or push reads the heading" now lets the wake-up read it in one place (`paceNow`), and pins that place. The heading can only raise the count; it holds, warns and pushes nothing.

**Not done, or open**

- **The lead's own rules still say 75** (his style file and the gate in his repo). This change wakes him; what he does then is his.
- **By day each agent start from 75% still raises the gate's card** until that release. Jeff is asked more often between 75% and 97% than before.
- **Before bed before 23:00 says nothing of the night's 75.** A time the session would reach its stop is left out when the stop is another by then (`stopOfNow`), so no line is wrong, but the night's lower stop is not announced. It ends with the constant.
- **"Keep building until the reset" (§202) and the night's 75 don't know each other.** With that switch on, the gate asks for no card, so the night's 75 holds more than it must. One line once both are on main, if the constant is still there.
- **The pushes at 80% and 95% of the session are as they were.**

**After Ultron's read (12-24, the code fit, two mediums and three lows), a second round:**

- **The usage figures left this repo.** The comments, the README and this section said how past sessions had gone. They now say only that the steps come from a replay; the tests use invented percents.
- **A wake-up that asked for more than two builds no longer spends an idle room's back-off.** With two builds live and the session running slow, each unanswered wake-up doubled the wait, up to four hours. When those two then finished, an empty room waited out that back-off. Now the wake-up remembers that it went with two or more live (`busy`, in `proactive.json`'s `idle`), and when the live builds next fall under two the back-off starts again, once: the settle from that pass, and the quarter hour since the last wake-up as ever. It uses the reset a message or a merge makes (§45), with no words of either.
- **README "Where the session is heading" said no wake-up reads the heading.** It now says which one does, and for what.
- **Accepted as they are:** his other two lows. The first goes when `NIGHT_SESSION` does.

**Checked,** after the second round, stacked on main `aeeac2a`. Server, in two time zones: 4,355 tests, the 81 known sandbox failures and no other (a copy of that main beside it had the same 81). Web 1,420 of 1,420, and the page builds, though no page file changed. Eleven new tests, one of them through the whole check from 19:00 to 07:10, one through the back-off with two and three builds live and across a restart. Deliberate breakages on a scratch copy, 67 of 67 caught in both zones: the stop at 75, 98 and 100, the night's percent and each of its hours, each pace step and its count, the count as a claim of the caller's, the heading's checks, the page's floor and stop, the bundle path's 75, and 13 on the back-off (the mark, when it is set and dropped, the settle, the state file, which runs count). The board-overlap check: no sentence from the board, no figure. **Not checked:** the real server, a real wake-up reaching the lead, and what he does with one over 75%.

**To take out:** revert the commit and restart. The one thing written is the `busy` mark in `proactive.json`, which an older build drops on its first read.

