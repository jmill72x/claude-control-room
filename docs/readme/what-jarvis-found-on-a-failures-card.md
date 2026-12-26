### What Jarvis found, on a failure's card (board 72f95f18; built 2026-12-22, on whenever the chat is)

When a scheduled job fails or a service goes down, the lead is told by an event (see "Events"
below), and what he found used to land somewhere in Chat. Now the failure's own card in Needs you
says whether he was told and when, shows his reply, and takes **Go ahead** or typed words. On a
paired device only; anywhere else the card is as it was. Failed launchd jobs and services only:
the lead's own session makes no event, and a job that reports in from elsewhere is said to be one
he is not told about.

| The card says | When |
| --- | --- |
| Told Jarvis 11:46 AM, no reply yet | His channel took the event then. "after 11:46 AM" when only the event's own time is known. |
| Jarvis answered 11:49 AM | His newest reply to that event. With no known time of failure the open card adds "this may be about an earlier run". |
| You said go ahead 11:52 AM, waiting for Jarvis | "queued until Jarvis is back" while his channel is away. |
| On its way to Jarvis / Jarvis is away and has not been told yet | Stored, not taken yet. |
| Jarvis never got this one | It waited over 2 hours, or a stream passed it over. |
| Jarvis answered 10:49 AM, about an earlier run | The job has run since, still reads as failed, and he was not told of it ("A newer failure", below). His last finding stays, marked, with the box and no Go ahead. "maybe about" when he wrote it after the newer failure began, when that time is not known, or when only the job's log says there is a newer one. |
| Jarvis was told of an earlier failure, not this one | The same, before he has replied. "Jarvis was told of a failure, maybe not this one" when only the job's log says so. |
| Asked Jarvis to look again 11:55 AM, no reply yet | Look again was tapped ("Look again", below). "waiting for Jarvis" until his channel takes it, "queued until Jarvis is back" while it is away. |
| Jarvis was not told: events are off | The kill switch `events-off` is there. |
| Jarvis was not told of this one | Held back by the hourly or daily caps, or it failed while events were off. |
| Jarvis has not been told yet | The notifier's next pass is within 5 minutes. Also after a quick recovery and a new failure, until that pass. |

**The join** (`server/lib/findings.mjs`). The server writes events and the lead writes findings;
nothing new is written by either. An event stores a hash of its alert's key, and the lead's reply
names the event (`replyTo`). An event older than when the events' ledger took the key (a minute's
slack) is from before a recovery, and is not shown. The ledger (`server/data/events.json`) also
keeps when the failure he was told of began, as `since` beside each key's `at`, and a job's `exit`
and `failedRun` (below).

**A newer failure he was not told of** (board 1af20f3c, 2026-12-22). The events tell a failure once
while it stays red, and a job that recovers and fails again between two of the notifier's passes is
red at both, so neither makes a second event. The card compares the alert with the ledger
(`compareFailure`), and any one of these is another failure, state `earlier`: another run of the job
(`failedRun`, the number of its last run that ended: job-status's `runs`, launchd's count of starts,
less one while the next run is going); another exit code; or a `since` over a minute apart (`SAME_RUN_MS`; a job's time is rounded to 36
seconds each time it is read). One not known on either side is not compared, so a job-status from
before `runs` works as before. The number is kept for every failed job, whatever it failed for (board
66075dc2): a job red for its log's age, or killed by a signal, has no exit code to tell its runs apart
by. So a finding about such a job loses its Go ahead once the job has run again, even when that run
ended well and only the log's age keeps it red; one that has not run since keeps it. 0 means that no
run has ended since the job was loaded, and -1 that it isn't loaded. Either one now, where he was told
of another number, is a job that somebody loaded or unloaded since (board d6cc41df): no new failure is
known, but what he proposed may have been just that, so the finding is `maybe`. A number or an exit
code that was known then and is missing now is one failed reading of launchd: the card says "JarvisOS
can't read which run failed right now, so this may be about an earlier run. There is no Go ahead until
it can." (`unread`), whatever the log's time says. His last finding stays, marked with when that run was:
"This is about an earlier run, from 10:00 AM. Jarvis was not told of the latest one, so there is no
Go ahead." ("an earlier outage" for a service.) If he wrote or edited the reply after the newer
failure began: "It may be about either, so there is no Go ahead." **When only a job's `since` moved,**
that is its log's time, and other jobs may write to the same log, so the finding is marked `maybe`:
"Jarvis was told of a failure from 10:00 AM. The job's log has changed since, so this may be about an
earlier run, and there is no Go ahead." ("The job was loaded or unloaded since", when that is what
changed and the log did not.) The mark is part of what is
hashed, so a Go ahead or words sent from a card that did not show it yet are refused, and typed
words stay in the box. Words from the marked card go, and the lead's line then says that the event is
(or may be) about an earlier run or outage than the one the card shows. A Go ahead he gave before
still shows.

What is left: launchd's count begins again when a job is loaded again, so one that is loaded again
between two polls and fails at the same count and code, without writing to its log, reads as the old
failure, Go ahead included. So does a newer one until the next poll, a minute away. Without `runs`, two
failures with the same code within about a minute read as one (a service's alert takes 5 minutes, so
its failures always differ). A job that runs often and stays red keeps a Go ahead only until its next
run ends, which is what "Look again" is for. In a log that several jobs share, another job's line still takes a Go
ahead away. And where no start was known when he was told, a newer failure shows by its time only if
it began over a minute after the event. With no start known now, but one known then, the card says so and offers no Go
ahead until it can be read again. A service that was down across a restart of this server gets a new
start, so its finding can be marked as about an earlier outage when it is the same one: that costs a
Go ahead, never gives one.

**When he was told** is the channel's ack. The chat store keeps it on the event as one more line in
its file (`op: "told"`, with the time, the id the line went under and how many events it told of);
a server from before this skips such a line. After a restart several events go as one line under
the last one's id, and a reply names only that one, so the others show the reply to that line, and
their cards say "Jarvis was told of 3 things at once, so this may be about another one." A reply
to one of them by its own id is about that one alone.

**Go ahead** shows only for a reply of exactly three lines (blank ones don't count): what broke,
what he checked, and what he would do, which must start with "Would do:". When the time of the
failure isn't known, it ends 24 hours after he was told. Any other reply is shown whole, with the box alone, since nobody
could say what a Go ahead would cover. It is a chat message (`POST /api/chat/messages` with
`finding: {key, shown, go}`; `check` and `again` are for the two buttons of "Look again", below), stored with `meta.finding`; `shown` is the sha256 of the reply's id
and text as the card showed them, and of the earlier-run mark when it had one. The server makes it again at that moment and answers 409 when the
reply was edited or replaced, the failure is over, or Go ahead was given for that reply already.
The late rule applies as to any message. The lead reads one line, all of it the server's:

```text
[Go ahead, tapped on the failure card for event m_… (Nightly backup), on your reply m_…, finding print <64 characters>. Jeff tapped Go ahead. It covers only the proposal in that reply as the card showed it to him. That reply answered 3 failures at once. Read that reply again before you act; if you can't find it, ask him. It counts as a chat message, never as a tool approval or an OK for any safety-rule-1 step (commit, push, deploy, publish, post, email, write to CBS, change an account or setting, delete, restart, spend), or anything else that reaches someone outside or can't be undone. If the proposal needs any of those, ask him for that step separately.]
```

The sentence with the number is there only when his reply answered more than one failure. A Go ahead
can wait for his channel, so the failure it was for goes with it (`meta.finding.was`: as the ledger has it, and what the ledger lacks as the alert had it at the tap)
and is compared again as he is handed it, live or in the restart catch-up (`standing`). Before "Read
that reply again" the line then adds one of these, or nothing when it still is that failure: "The job
has run again since and still reads as failed, so that proposal is about an earlier run."; "The job
may have run again, or been loaded again, since, so that proposal may be about an earlier run." (a service: "may have gone
down again … an earlier outage"); "That failure is over: JarvisOS now reads the job as OK."; or
"JarvisOS can't tell right now whether that failure is over or has happened again." A job is "over"
only when its last run ended with exit code 0. job-status also gives OK for a job with no exit code,
which was only loaded again, or whose newest run a signal ended: that is "can't tell" (board
66075dc2). And that run has to be another than the failure's own, by launchd's count (`endedRun`
against the kept `failedRun`): an overdue job reads as OK the moment its next run writes to the log,
with the exit code still the old run's. Either number not known: "can't tell" (board d6cc41df). The history call gives the line as it was sent.

Typed words go the same way without the flag, any number of times, under "[Words typed on the
failure card for event …"; from a marked card the line adds "That event is about an earlier run or
outage than the one the card now shows, and the card said so to Jeff. A reply to that event still
shows on the card, but gets no Go ahead there." (marked `maybe`: "That event may be about an earlier run than the
one the card now shows, and the card said so to Jeff.") A message that only imitates either line is marked for the lead. A
finding may quote a log, so `GET /api/findings` has the Feed's rule (a paired device), it is never
in `/api/dashboard`, and the page draws it as text with every character that shows as nothing as its
marker (`⟦U+202E⟧`). Words typed, or a Go ahead not sent, for a failure that has since recovered stay
above the list until discarded.

A send that did not go is said on the closed card too, "Not sent", above its usual line, and the open
card has Discard for it, with or without something to try again. A failure's card is never behind "Show
all" or a picked place, so it needs no place of its own. The mark ends when it goes, when it is discarded,
or when the card turns out to have it: a Go ahead or a Look again from another device, or that very send,
which landed while the server's word on it was lost. Words typed with a Go ahead that lost to another one
are kept: "Go ahead was already given, so these words were not sent." (`settle` in `findings.js`.) It also ends when the card comes to show
another failure than the send was for, a new one after a recovery: typed words stay in the box.

**What changed is shown before it can be answered,** as on an answer card. When something a tap would act
on changes while the card is open, a framed line stands right above its buttons, and Go ahead, Go ahead
if it still fits, Look again and Send are off until **Show what changed** is tapped. That tap brings the
card's title to the top, with the focus on the finding, and frees them a second later (`FINDING_HOLD_MS`).
Typed words stay. Opening a closed card needs no extra tap. The line says one of:

- "What Jarvis found changed. Read it again.": another reply, or other words in it. A tap that was held for
  a retry is dropped and named ("Your Go ahead was not sent.").
- "Jarvis has answered. Read it first.": his first reply came while the card was open.
- "This failure changed. Read it again.": the finding is now (or may be) about an earlier run or outage,
  another event, a run that can no longer be read, another exit code, or a reply that turns out to answer
  several failures.

Compared with what he was last shown (`findingChange` in the page's `findings.js`), so small steps add up
and a change that is taken back leaves nothing to read. Not a change: time passing, a time that moves by
under a minute, or, once a finding is (or may be) about an earlier run, one more failure that ended alike
(board 1e666903). A job that fails every minute would otherwise keep the buttons off for good. No tap on such a
card acts on when the newest failure was: there is no plain Go ahead, Look again is sent for the failure the
server reads as the newest at the tap, and Go ahead if it still fits has the lead look at that one first; the server
refuses it when that one has another exit code.
"Acknowledge" is not held: it answers nothing the card says, and opens a form first.

**Look again** (board d6cc41df, 2026-12-22). A job that fails every few minutes would never keep a
Go ahead, since every finding is soon about an earlier run. So a marked card (`earlier` or `maybe`)
has a button that asks the lead for a new finding. It sends no words: the server refuses any that
come with it and writes the whole line itself, with the failure it reads at that moment, which is
stored with the message (`meta.finding.again` and `.was`):

```text
[Look again, tapped on the failure card for event m_… (Photo sync). Your reply m_… there is about an earlier run, so Jeff asks you to look at the newest failure and reply again. At his tap that was run 8 by launchd's count since the job was loaded, exit code 1, its log last written at 11:52 AM EST. Look without changing anything, then reply to this message, m_…, in three lines: what broke, what you checked, and what you would do, the last starting with "Would do:". The card ties that reply to the failure named here, and offers Go ahead on it only while no newer one is known. If it has failed again by the time you look, say so in the reply. This tap approves nothing, and is no go ahead on an earlier reply. It counts as a chat message, never as a tool approval or an OK for any safety-rule-1 step (…), or anything else that reaches someone outside or can't be undone.]
```

- **His reply to that message is tied to that failure,** compared as an event's own is
  (`compareFailure`), so the card offers Go ahead on it until a newer one is known, and marks it from
  then on. The exit code alone keeps nothing alive. The card shows his newest reply, whether it is
  to the event or to a Look again of the same red spell. One to typed words is not on the card.
- **At most one waits for him.** The next can go 5 minutes after the last (`AGAIN_GAP_MS`), or an
  hour (`AGAIN_SAME_MS`) while the newest failure is still the one he was asked about. The server
  holds to this for every device (409); the card says when the next can go.
- **Never without a run number.** While a job's count can't be read there is no Look again, and the card
  says so: tied to a failure with no number, his reply would pass for every later silent one too. When
  the failure he was told of had none either, it says "JarvisOS has no run number for this job. Type to
  him instead." (`noNumber`), since waiting won't bring one.
- **If it waited,** its line says how that failure stands as he is handed it, as for a Go ahead.
- **Overtaken once more.** A job that fails every 5 minutes can do so before his new reply is read.
  For a reply to a Look again only, the card then offers **Go ahead if it still fits**
  (`go` with `check`), beside Look again when that may go. It is a Go ahead with a condition that the
  lead checks, since nothing here can: "So check first, without changing anything: look at the
  newest failure. Only if it has the same cause as your reply gives, and the proposal in that reply
  still fits as it stands, do that proposal and nothing more. If the cause or the proposal differs,
  if the failure is over, or if you can't tell, do nothing and tell him what you saw." A reply has
  one Go ahead, of either kind, and each safety step keeps its own ask. The server refuses it, and the
  card has no such button and says why, when that Look again is more than 24 hours old
  (`CHECK_MAX_MS`: "He was asked to look over 24 hours ago, so his answer is too old to go ahead on."),
  or when the newest run's exit code is another one, or none ("The newest failure has another exit code,
  or none, so there is no Go ahead on this finding."). Compared by launchd's own last exit code
  (`lastExit` on the alert), which keeps a 0, so a clean run and one that a signal ended are not the same
  ending. Look again stays.

The lead's side is one line in his output style, in the lead's own repo: answer every failure event
with a reply to it, in those three lines. Without it the cards show whatever he replies, and only
a reply in that shape gets a Go ahead.

