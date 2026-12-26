# That Jarvis is down gets through (built 2026-12-25; needs the server's start, no web build)

A local script's "Jarvis is down" shared the push limit of all local alerts, with one push an hour that only it could use. Two alerts about something else and a first failed start used the hour, and the next failed start was shown on the page and not pushed. Another time one long outage met the limit for one title, and a reminder didn't go. How it works now is in [the README's section](../readme/a-local-scripts-alert.md).

**Choices**

- **Apart, not a bigger reserve.** Down alerts count against caps only they use, and the others against theirs, so neither can use up the other's pushes (the intake of ten an hour is shared, as before). The others keep the 2 an hour and 9 a day they had.
- **The first of an outage goes ahead.** Repeats stop one short of the hour's limit and four short of the day's. So the reminders of a long outage can't take the place of the next one's first alert. There is one exception: one more goes to the phone alone when it missed the earlier ones, and that can fill the hour. A new outage's first alert then waits until there is room; the caller's own ntfy still goes.
- **Only the lead's own message in the chat begins a new outage.** The server sees that itself. A clear and "jarvis-back" come from whoever posts alerts: if they counted, posting and clearing in turn would make each alert a first.
- **"Always" means within the hour.** A first over the hour's limit waits until there is room. With no limit at all, false alerts between the lead's messages could ring without end.
- **One push for all that were held:** the one raised last, with the time it was raised. It asks nothing of the callers, and the answer they get still says it was not delivered.
- **One that reached no device is kept too.** That is not a matter of the limit, but a script that posts once and never again lost its alert when the network was away for a minute.
- **Told means the counted phone,** as for a project's alert. If only the iPad took it, the phone alone is tried again every ten minutes. Those tries ring nothing until the phone takes one, so a phone that is gone costs no noise. A phone not yet told of an outage does not wait behind the repeats that rang elsewhere. The limits still count what any device took.
- **With no phone counted, any device will do,** or it would be tried all day for want of one. When the phone stops being counted while an alert is held that no device has had, that one goes to any device too. The page says already that no iPhone is counted, so nothing new is said there.
- **The answer keeps its shape.** `devices` counts every device as before, and `held` is what says that he has not been told. A caller that leaves out its own fallback should read both.
- **The newest alert is never the one dropped.** With twenty held, the oldest gives way: one push speaks for all of them.
- **The lead's message is placed by its age,** not by the clock's time, so a clock set back can't keep an outage open.
- **In memory, like the limits.** A restart of the server forgets one that is held, as it forgets what the page's strip shows.

**Left open**

- A lead who is back but writes only elsewhere has not ended the outage for this count. The next failure is then a repeat: two an hour, eight a day, and held after that.
- An all-clear sent as another kind, without a clear, leaves its alert raised. A held one can then ring after he is back. That is for the callers to put right.
- A false "jarvis-back" or clear takes a true alert away, a held one too, as before.

**If this has to come out:** revert the commit and start the server. Nothing is on file.
