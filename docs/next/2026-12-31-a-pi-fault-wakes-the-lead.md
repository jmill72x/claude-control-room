# The Pi watch reaches the lead (built 2026-12-31; a restart, and a web build for one chip)

The server already read the Pi watch's state word for the service list, and `buildAlerts` left it out on purpose, because the
watch pages by itself. So the fault reached the page's list and never the lead. Now it is an alert like any service's, marked
`ownPush` so that no push is made of it here. How it works: `docs/readme/events-a-failed-job-wakes-the-lead.md`.

**Why so**
- **All five faults the watch's state word can hold,** a late backup and blind monitoring too: the watch pages for each, and the lead can look into each.
- **The fault is in the key.** The watch writes one word, the worst first. With one key for the Pi, an outage that followed a late
  backup would have been the same red spell, and nobody would have told the lead.
- **The five minutes stay,** on top of the watch's own second reading. So the event comes about 5 to 10 minutes after the watch's
  page: the notifier looks every 5 minutes.
- **No event when it is over,** because a service has none. The card leaves Needs you, and a Go ahead that waits says so.
- **At any hour,** as for any service.

**What it doesn't cover.** The watch has more checks that page and never change the state word. The server sees some of them only as
sentences in the "outside" file, and a program's sentence is no source for an event. Four of them have words of their own since the
next build, which also gave the faults a start that outlives a restart and a cap of their own: `2026-12-31-more-pi-faults.md`.

**Left**
- Until the page is built, the card's chip says "Service down" for a late backup too.

**Checked:** `server/test/pi-events.test.mjs` runs the real collector, alerts, notifier, events and findings on a turned clock; both suites; 20 of 21
mutants caught, the last changes nothing. Not seen: a real fault on the live server.
