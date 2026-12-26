# The small points of two reviews: Jarvis owes you, and Did it come back (built 2026-12-26; needs a restart, and a web build for one line's words)

Both builds landed the same day, and each review left five low findings; one more was about the night's stop. How things work now is in the README's sections, [Jarvis owes you](../readme/jarvis-owes-you.md) and [Did it come back](../readme/did-it-come-back.md).

**Jarvis owes you**

- **A run that ended with trouble no longer closes its promise.** Trouble means that the API refused or failed, and then the lead may be down too, so the line went and nobody was told. Now it is late ("the run it waits on ended with trouble"), and the lead gets the late event. An update that ends with trouble still closes one: that restart has lines of its own.
- **One with a tie and no time is late after 13 days,** a day before it is dropped, so none goes without the lead having heard of it. Its reason on the wire is `long`.
- **A reason that was wrong is taken back.** The run goes on, or the item is on the board again: then the line says how it stands now. What can't be checked takes nothing back: a board that can't be read, the first moments after a start, a silent run that a card may be holding, a run no longer found.
- **Still one event for a promise,** whatever its reasons become. So one that was late by mistake, was told, and is late again for a true reason shows on the page alone. If a reason was taken back before the lead could be reached, he has heard nothing yet, and the next one is told.
- **The event's words** say that the label is data any program here could have written, that a promise he doesn't remember is said to be one and starts nothing, and that between 22:00 and 07:00 all of it waits for the morning unless the owner asked: the look at the list too, since that may raise a card. Nothing wakes the lead in the morning for it, so the event tells him to set himself a follow-up for 07:00.
- The page no longer reads an unknown reason as a word of JavaScript's own (`constructor`). The server never sent one.

**Did it come back**

- **Update now is back the moment a try by a yes is called off.** The card used to go and come again with the next look, up to a minute on, and a tap in between was refused. Now the same card stays, and says why the try was called off. It comes back only after the witness beside each yes is off the disk, so that a tap's own is written after it.
- **One push for a wait, not two.** The push that an update has waited because the lead can't be told names the card's button. So it counts as the card's own push for that commit, and none follows at 7 AM. The other push of a wait, by day ("Jarvis is told as well"), does not name the button and still counts for nothing else. It counts only when it was sent somewhere: one that reached nobody is not tried again that day. By the night's yes it leaves the push at 7 AM to go; while the day's yes counts there is none of those, so it is tried again itself at the first look of the next day, once a day until one is sent. No look runs while a push is under way, so one that hangs can't have a second beside it. One that timed out may have arrived all the same, so a second in the morning is possible then.
- **The morning's push is not lost to another reason.** Only the first of what holds an update is named, and an open card comes before the channel. So such a reason ends the wait only if the lead's channel is connected and the last line was taken.
- **After two lines in a row that were not taken, the hour holds** whatever the channel acknowledges. One that acknowledges each line too late cost two of the lead's lines every ten minutes, and would have used up the day's in about five hours.
- One older note said two things about when a line counts, and says one now.

**The night's stop:** its note names the lead's jobs at dawn, which spend from the same session.

**Checked**

- **Suites.** Server 5,067 tests, ten more than on the commit this is built on: 4,983 pass, 81 fail in the agents' sandbox, the same 81 by name as before, and 3 are skipped in a copy without git. Web 1,874 of 1,874. The touched server test files also in `TZ=Asia/Tokyo` and `America/Los_Angeles`.
- **Deliberate breakages** on a scratch copy: 51. Six got through at first. Three have a test now, and one led to a line that was not needed, now gone. Two lines in `heal-restart.mjs` have no test. The early `timedAfter` in `callOff` keeps a look that is under way in that very moment from starting a second try too soon; that try would pass every check all the same. `await unnamed` in `closeRestart` waits for the writes beside each yes, which are queued in order anyway.
- **The real `server.mjs`** on scratch homes and ports. An invented run ended with trouble: late, over a restart too, late no more once it went on, and gone with its answer; the late event reached a connected channel once, in the new words. A channel that acknowledges nothing: no update went in by the day's yes, the card kept Update now, ten minutes on no second line was made, Update now put it in at once, and with a channel that acknowledges the next one went in by itself (15 checks of 15).

**Not checked:** a real night, a real push, the lead's own program for the list (there is none yet), the page's two new lines in a browser (their words are tested, the drawing is unchanged), and a real iPhone or iPad.

**To take out:** revert the commit, build the page and restart. If a promise is late for `trouble` or `long` at that moment, the older server finds that entry damaged: it sets the file aside as `owes.json.damaged` and drops that line. So look at the list first.
