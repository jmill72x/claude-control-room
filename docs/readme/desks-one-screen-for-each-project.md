### Desks: one screen for each project (single-pane build 37; built 2026-12-23, on once config's `tagOwners` names an area; page only)

A row of chips under Needs you, one for each project: "Garden · 3 for you", "Shed · nothing for you", the ones
with something first. Under a chip stands what that project says of itself ([outside-the-setup.md](outside-the-setup.md)). A tap opens that desk, at an address of its own (`#desk/<agent key>`), so Back works:

- **For you:** the cards Needs you has for that project, with the same buttons and Answer one at a time.
- **Coming up:** what is dated from overdue to 14 days on: its board items, its post drafts, its jobs' next runs.
- **Done this week:** the first sentence of each item finished in the last 7 days.
- **Its jobs:** each with its last verdict, the failed ones first. Two lines make silence a thing to see (build 42). A job that ran well while its desk's agent posted nothing
  in the Feed, from an hour before the job's log last moved to ten minutes after, says "ran OK 9:00 AM, posted nothing". For a long run the posts count from the time the job was
  due, when that is the earlier. A job that was due today, half an hour ago or more, with no run since says "no run yet today, due 9:00 AM; last ran OK Tue 9:00 AM" (the Scheduled
  lane's own verdict, `late`; a job still running with nothing in its log yet says it too). "Posted nothing" is said only when it is known: of a job on a
  calendar that is due at most twice a day (a watcher that runs every few minutes is meant to be silent), with a Feed read whole after the run, with no line skipped (the Feed
  does not say whose a skipped line was), that lists the agent and still holds a post of the agent's from before the run. The Feed keeps posts by agent, not by job, so a post of another job of the same desk in that hour hides the line. The last
  desk's jobs have no agent, so none of them says it. The desk reads the Feed when it opens and when the owner comes back to the page.
- **Open its board** (the Board with that owner picked), and **Ask about this desk**, which writes "About the
  Garden desk: " in the message box and sends nothing. A box with words of the owner's in it is left as it is.

**Whose is what.** A desk is an agent of config's `roster`, named by the areas `tagOwners` gives it; the code names
none. A card goes to its item's, repo's or draft's owner, and a failed job's to the job's. What is nobody's is on the
last desk, "Everything else" (`#desk/_rest`): an area with no owner, no area, an alert with no owner, and the open
approval card. An agent with no area has a chip only while something waits on it. With no area in `tagOwners` there is
no row.

**One count.** `lib/orbit/needs.js` works out what waits once, and Needs you, the row and a desk all draw from it, so
the chips add up to the number over Needs you. A desk says "nothing for you" only when that is known. When the drafts,
or a repo of that desk, could not be read, or its repos were last read before a check that failed, a desk with no card
shows its name alone on the row, and a dash and the reason on its page. With no list of repos at all, every desk does.

**An open approval card** is on the last desk and over Needs you. Every other desk says "An approval card is waiting."
with a **Show it** that goes there, also while the desk is loading or the board can't be read: a card refuses itself
after a while.

Which desk, the row and the lists are `lib/orbit/desks.js`; the row is `orbit/Desks.jsx`, a page `orbit/Desk.jsx`,
and its cards are `orbit/Waiting.jsx`'s own (`desk`).

