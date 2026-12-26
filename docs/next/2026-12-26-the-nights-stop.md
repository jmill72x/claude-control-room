# The night's stop is the day's (built 2026-12-26; server only: needs a restart, no web build)

From 23:00 to 07:00 the idle wake-up stopped at 75% of the session, by day at 97%. The lower stop was there for one reason: the lead's own usage gate asked the owner before each agent start from 75% of the session, and a card at night may wait unanswered. That gate asks for the weekly limits only since its release of 2026-12-26, so the reason is gone and the lower stop with it. How the wake-up works is in [the README's section](../readme/the-proactive-check.md).

**What changed**

- **One stop, 97%, at every hour** (`IDLE.sessionPct`). `NIGHT_SESSION` and `sessionBarAt` are gone, and so is `stopOfNow`, which kept Before bed from giving a time beside the wrong percent.
- **What the page says follows by itself:** Up next and Before bed say the server's `sessionBar`, which is 97 now in the evening and at night too. Before bed can name a time after 11 PM at which the session reaches its stop.
- **"Used it all?" gets no new minutes "on the session's lower stop at night".** The word stays in the two lists for the days already counted. It can go from 2027-01-04 on, in `REASONS`, `REASON_WORDS` and the README's table.

**Left as they are, on purpose**

- **The bundle path still stops at 75%** (`BUNDLE_SESSION_PCT`). It starts runs nobody asked for and is in soak; one of its two reasons, the card, is gone. Whether it follows is the owner's to say.
- **The heads-up at 75%** (`RULES.sessionPct`) and the pushes at 80% and 95% of the session.
- **The lead's own scheduled jobs at dawn spend from the same session.** The lower stop also happened to leave them room. Now a night of wake-ups can leave the session nearly full, and a job that starts before it resets is cut off: it is held back and alerted, never silent, but it is lost until somebody runs it again. So on a morning with an important one, look whether it ran.

**Checked.** The tests that named the lower stop now go through all 24 hours at 75, 82, 96.9 and 97%, and one goes through the whole check from 19:00 to 08:55. Server: 5,033 tests, the 81 known sandbox failures and no other, compared by name; the changed files in a second time zone too. Web: 1,865 of 1,865, though no page file changed. Deliberate breakages on a scratch copy: 8 of 8 caught (the stop at 96 and 98, a lower stop back before or after midnight, the heading left out or by the old percent, the word). **Not checked:** a real night.

**Before it goes live:** the lead must run the release without the session card. With an older one, a wake-up at night over 75% would have him start a run whose card waits until morning.

**To take out:** revert the commit and restart.
