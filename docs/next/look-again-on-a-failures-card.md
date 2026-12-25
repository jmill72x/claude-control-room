## 153. Look again on a failure's card; alerts never behind "Show all"; and truer run numbers (boards d6cc41df and 3af6ddec, Ultron's reviews of §152 and §151; built 2026-12-22 on `pepper/look-again-1222`, base e4c11b5, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "Needs you by place" and "What Jarvis found, on a failure's card" ("Look again").

**1. Always in sight** (his medium on §152). One test, `inSight` in `waiting.js`, now decides both what
joins the first nine and what goes under "Urgent elsewhere": a P0, anything dated today or earlier,
heal cards, alerts, sessions waiting, a second approval wait. A post draft dated today or earlier counts
as well. So twelve alerts are twelve cards, and the Alerts tile is never cut. With nothing picked, and
in "Urgent elsewhere", sessions waiting on an approval lead, then the P0 asks, then the order as it was
(his low on this section): thirty alerts can't push a P0 down. A question that waits is not moved up.

**2. Look again.** On an `earlier` or `maybe` card. The tap is a chat message with no words; the page
can't add any (400). The server writes the line, with the failure it reads at that moment (run number,
exit code, log time), and keeps that failure on the message (`meta.finding.was`).

- **A message, not a new event.** The lead replies to it as he does to any message of Jeff's, it counts
  against no event cap, and it waits, goes late and comes back after a restart by the chat's own rules.
- **Tied to the run it names,** not to the one that is newest when he replies. If he looks later and
  reads a newer run, the card still says "earlier": it can take a Go ahead away, never give one.
- **Since §155 its buttons wait for "Show what changed"** when his reply or the run it is about changes
  on an open card. At first they were only off for a second.
- **Limits.** One waits at a time, 5 minutes between, an hour while the newest failure is still the one
  he was asked about (he may be at it, and typed words go any time).
- **For a job that fails every 5 minutes: "Go ahead if it still fits".** Even the new reply may be one run
  old by the tap. The server can't tell whether run 9 failed for run 8's reason, and the same exit code
  is no proof. So the tap says what it is: a Go ahead with a condition that the lead checks by looking
  at the newest failure first, and does nothing if the cause or the proposal differs. Offered only on a
  reply to a Look again, so never on an old finding Jeff has not asked about anew. One a reply. Since his
  medium on it, the server also refuses it (and the card says why) when that Look again is over 24 hours
  old, or the newest run ended with another exit code or none. "Or none" goes one step past what he
  asked: the alert drops a 0, so a clean run that is red for its log's age would have counted as not known. It is
  one flag, one line of words and one button (`check`); to drop it, take out `canCheck` in `findings.js`
  and the `check` lines in `findings.mjs` and `finding-note.mjs`.

**3. Run numbers** (his lows on §151)

- **L1.** Another number now that is 0 (loaded, none ended since) or -1 (not loaded, `NOT_LOADED`; it
  was 0 as well) is `maybe`: an unload or a reload no longer brings an old Go ahead back, and "not
  loaded" that becomes "loaded, still overdue" is told apart. The card says "The job was loaded or
  unloaded since".
- **Known then, missing now is `unread`** (his low): a count or an exit code gone from one reading no
  longer turns an `earlier` card back into this failure's own. No Go ahead of any kind, whatever the log
  says, and the card says why. A Go ahead handed over then says "can't tell".
- **No Look again without a run number** (his low): refused rather than tied to a failure that no later
  silent one could be told from. The card says he can't be asked yet.
- **Services say "may have gone down again"** (his low), in both new lines: a service that stayed down
  gets a new start when this server restarts. The card itself still says "an earlier outage".
- **L2.** "That failure is over" needs a last exit of 0 from another run than the failure's own:
  `endedRun`, on the crons row of a job that is OK, against the kept `failedRun`. Lower counts too (a
  fresh load, then a good run). Either one unknown: "can't tell".
- **L3.** Said in §151.

**Left**

- After the restart, a job that is red for "not loaded" at that moment has 0 in the ledger and -1 now, so
  its finding is `maybe` until it recovers. Look again clears that.
- Without `runs` from job-status, "over" is never said of a job, only "can't tell", and there is no Look
  again for one. An event made during a failed reading has no number either, so its own finding still goes
  by exit code and log time until the job recovers, as in §151's "Left".
- A Look again that waited hours goes to the lead with how things stand, but its reply is still about the
  run at the tap. Jeff can ask anew as soon as it has been handed over.
- A reply to typed words is not on the card, as before; only one to the event or to a Look again is.
- `FINDING_OVER` at the tap ("This failure is over, so nothing was sent") still rests on the alert being
  gone, so an overdue job whose next run has just started reads so. Nothing is sent, and the card goes.
- Going back to a server from before this: a Look again already stored reads as "Words typed" with no
  words, and a Go ahead if it still fits as an empty message, if either is still to be handed over.
  Let those be handed over first. The older page shows neither button.

**Checked.** Server 3,317 tests (14 new), the same 81 failing by name in the sandbox as at e4c11b5
(3,303); web 659/659 (10 new). The findings, health and page tests also in `TZ=Asia/Tokyo`. Mutants: 71 of 73
on the build (48 server, 25 web); one of the two is caught by the other side's test, the other keeps replies
nothing reads. 25 of 25 on the round after Ultron's GO. Headless Chrome over the real chat send, events, findings and routes with one invented job, at 320,
390 and 820 px, light and dark: 331 checks (each state's buttons and words, 44 px, contrast, nothing
sideways, a tap that keeps the typed words, his reply, the next run, the two bubbles in Chat, nothing in
the dashboard payload), and `check-places.mjs` again. **Not checked:** a real iPhone or Safari, the live
server and job-status, and the lead's session answering a Look again.

