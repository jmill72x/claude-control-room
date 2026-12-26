### Since Discord went off: were the alerts sent? (built 2026-12-25)

"Discord: what is left" stands for 14 days after the switch instead of one, and counts how many alerts were sent to a paired device, before and after. What it says and what it counts: [Discord: what is left](../readme/discord-what-is-left.md). The code is `server/lib/reached.mjs`.

- The count wraps the alerts from outside (`server.mjs`): `local-alerts.mjs` and `project-alerts.mjs` are unchanged. A local alert whose push lands after its answer is told by `onPushed`, which never speaks for an info alert: one of those that takes over 15 seconds stays "not sent".
- `onPushed` comes before the post's own answer, so it is not heard for a post that has not answered yet. A count that listened took one retried alert for two, or another alert of the same title for the one that failed.
- The first version decided on the switch day whether the count was whole and never looked again. Now every doubt takes that away for good (the review's two medium points and its small ones are in).
- One reboot of twenty minutes ends "all" for the rest of the 14 days. So the first three stops are kept with their times and shown: a person can judge what the count can't. Many stops of under 15 minutes in a row still don't add up.
- The closed card has the numbers alone, and the rest is behind it, so that it stays short on a phone.
- A held "Jarvis is down" that repeats one he already had is counted and not hidden: hiding it in code could hide the first alert of a new outage.
- The last review's four small points are in (2026-12-26): an alert that goes just after a stop keeps its name, an open page says "can't tell" at once after a sleep, the event always says what "sent" means, and an import's line break.
- Later, maybe: an id from the caller, since the routines send one text for every alert of a channel.
- One that went over an hour late reads "more than an hour late" beside the sent ones since 2026-12-26; a critical one stays "not sent".
- Not done: a critical alert that came almost an hour late reads as sent, like the others; a restart while a push is on its way leaves no trace of it.
- Projects are one name, not one each: the page says nothing about which.
- Not done: the count of each project, a list of every alert, what ntfy delivered, what happened while the server was down.
- Next: once the switch day is over, the lead and the owner judge the numbers. The page gives no verdict.
