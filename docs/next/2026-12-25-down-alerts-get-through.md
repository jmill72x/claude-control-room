# That Jarvis is down gets through (built 2026-12-25; needs the server's start, no web build)

A local script's "Jarvis is down" shared the push limit of all local alerts, with one push an hour that only it could use. Two alerts about something else and a first failed start used the hour, and the next failed start was shown on the page and not pushed. Another time one long outage met the limit for one title, and a reminder didn't go. How it works now is in [the README's section](../readme/a-local-scripts-alert.md).

**Choices**

- **Apart, not a bigger reserve.** Down alerts count against caps only they use, and the others against theirs, so neither can use up the other's. The others keep the 2 an hour and 9 a day they had.
- **The first of an outage goes ahead.** Repeats stop one short of the hour's limit and four short of the day's. So the reminders of a long outage can't take the place of the next one's first alert.
- **Only the lead's own message in the chat begins a new outage.** The server sees that itself. A clear and "jarvis-back" come from whoever posts alerts: if they counted, posting and clearing in turn would make each alert a first.
- **"Always" means within the hour.** A first over the hour's limit waits until there is room. With no limit at all, false alerts between the lead's messages could ring without end.
- **One push for all that were held:** the one raised last, with the time it was raised. It asks nothing of the callers, and the answer they get still says it was not delivered.
- **One that reached no device is kept too.** That is not a matter of the limit, but a script that posts once and never again lost its alert when the network was away for a minute.
- **In memory, like the limits.** A restart of the server forgets one that is held, as it forgets what the page's strip shows.

**Left open**

- A lead who is back but writes only elsewhere has not ended the outage for this count. The next failure is then a repeat: two an hour, eight a day, and held after that.
- A false "jarvis-back" or clear takes a true alert away, a held one too, as before.

**If this has to come out:** revert the commit and start the server. Nothing is on file.
