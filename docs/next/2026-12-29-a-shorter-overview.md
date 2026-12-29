# A shorter Overview: the fold (single-pane build 93, first half; built 2026-12-29, staged, not committed; needs a web build, no restart)

What it does, and which panel folds and why: `docs/readme/a-shorter-overview.md`.

**Choices**

- **Three panels may fold, not all ten the count names.** The other seven are read without a tap, ask something, or are there only while there is something to say. Usage was the close one: the count sees only the tap on Burn, while the rings are what the panel is for.
- **The line names the panels.** A bare number would hide which one he may be missing.
- **They open under the line, not in their old places.** Nothing above the line moves by the tap that opens it.
- **Today is not one of the fourteen days,** so the first day it can fold is the fifteenth of the count.
- **What is red is watched only while a panel is folded** (`Unopened.jsx`, three watches that draw nothing). The Agents card reads two things of its own (the ready list, a tap that is coming); its watch reads them in its place.
- **A panel that was never read yet is not red.** The page is drawn before its first answer, and the first try brought every panel out on each load, because `envelopeOf` has an error's words for a missing panel. The page check found it, the tests by then had not.

**After the first review (Ultron, 2026-12-29: two mediums, five lows), closed in the same commit**

- An old reading with no error is red now, and a ready list that ran low. A folder of runs that can't be listed too.
- The Now chip's details have a way to the Agents panel.
- The fold line and the ready list's buttons wait a second after they were moved. Before, a panel that came out above them 60 ms before a tap let "Yes, build it" go.
- An answer later than 1.5 seconds waits for the next visit, and only days with the Overview count.
- **"Yes, build it" and the line measure their own place, so a page check that lets the browser scroll to a button and taps at once gets no tap:** such a scroll is not his. Scroll, wait a second, tap.

**Checked:** the real page on a scratch server with invented days, 13 and 14 of them, at 320, 390, 820 and 1440 px, light and dark: the line, its tap, a reload, another device, a missed run, jobs and runs that can't be read, a build that waits on his yes, a new thing to try, On the desk's way in, 401, 404 and 502, a clock set back, a late answer; and each point of the review, against the page from before it as well. The other kinds of red (an approval card, a repair that did not hold, the line why no build starts, a tap that is coming) are in the unit tests alone. The page from before looks the same with 13 and 14 days.

**Left**

- "Not for an hour" and its Undo (a tap that is coming, in Agents) hold when their own line changes, not when something above moves them. A tap there only delays an update.
- The take-out of the Shortcuts way in, the build's second half, is not here and is a commit of its own.
- After something red is over, a panel folds on the visit after the page has read it so.
- Safari sends no tap for a touch on plain text, so only a touch on something that can be tapped counts. That is how the count has always been.
- Not seen on a real iPhone or iPad.
