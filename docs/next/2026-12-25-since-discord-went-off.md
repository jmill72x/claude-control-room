### Since Discord went off: were the alerts sent? (built 2026-12-25)

"Discord: what is left" stands for 14 days after the switch instead of one, and counts how many alerts were sent to a paired device, before and after. What it says and what it counts: [Discord: what is left](../readme/discord-what-is-left.md). The code is `server/lib/reached.mjs`.

- The count wraps the alerts from outside (`server.mjs`): `local-alerts.mjs` and `project-alerts.mjs` are unchanged. A local alert whose push lands after its answer is told by `onPushed`, which never speaks for an info alert: one of those that takes over 15 seconds stays "not sent".
- `onPushed` comes before the post's own answer, so it is not heard for a post that has not answered yet. A count that listened took one retried alert for two, or another alert of the same title for the one that failed.
- The first version decided on the switch day whether the count was whole and never looked again. Now every doubt takes that away for good (the review's two medium points and its small ones are in).
- Not done: a critical alert that came almost an hour late reads as sent, like the others; a restart while a push is on its way leaves no trace of it.
- Projects are one name, not one each: the page says nothing about which.
- Not done: the count of each project, a list of every alert, what ntfy delivered, what happened while the server was down.
- Next: once the switch day is over, the lead and the owner judge the numbers. The page gives no verdict.
