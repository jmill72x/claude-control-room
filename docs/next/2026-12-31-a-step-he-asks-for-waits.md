# A short yes, or one step asked for in plain words, waits like a C&P (built 2026-12-31; needs a restart, no page build)

A C&P sent while Jarvis is in the middle of a step waits for the step's end, so that it counts the first time ([a message sent while Jarvis is busy](2026-12-30-a-message-while-he-is-busy.md)). An answer in other words did not: "And restart the fern pump page", sent seconds behind a message with a C&P in it, went in mid-step, could not count, and had to be said again.

**Now** (`server/lib/ok-words.mjs`, `server/lib/busy-hold.mjs`)

- **More ways to say yes are a plain OK:** yep, yeah, yup, sure, ok, okay, "do it", "go for it", "please do", "sounds good", "looks good", each only by itself or with words of thanks. "Do that", "do all", "do both" and "ok both" too, but behind another OK they go at once, since they may mean another part of it. "Yes to both" only answers two questions, so it waits there too, as it did before this build.
- **One step in plain words** (`stepOf`): at most 60 characters, one verb of a landing (land, merge, commit, push, ship, deploy, publish), a sending (send, post, submit), a start (restart, reboot, relaunch, start, launch), an install (install, upgrade) or work (run, rerun, build, update), and behind it nothing, "it" and the like, or "the" with up to five words that name a thing. In front: and, also, yes, please, ok, go ahead. Behind: now, too, please, thanks. Anything else in the message, and it is none.
- **It waits only when it can't be a correction** (`mayChangeStep`). Each message of the owner's of the last while is looked at:

| What stands before it | What waits |
|---|---|
| One that names the same kind of step ("restart the fern pump"; any C&P, for a landing), other words for it ("reply to Fern"), or its opposite ("take the pump down", "uninstall it") | nothing |
| A C&P with nothing beside it | a step of another kind |
| A C&P with other words, or any other message | "and restart the pump", "restart the pump too"; "yes, restart it" |
| One that can be a yes, his answer to an approval card, a stop, one with no text | "and restart the pump", "restart the pump too" |
| Anything, but Jarvis offered this very step after it | "restart it", "restart the pump", "run it" |

**What tells a step that is added from one that changes one**

- **He says so and names the thing.** "And", "also", "plus", "too" or "as well", with "the pump". With "it" he may mean the very thing that runs, so "and restart it" is not enough.
- **It is of another kind than what runs.** "And restart the pump" can't correct a C&P. "And land the hedge" can, so it goes at once behind one.
- **It answers an offer.** When Jarvis's last question before the tap offered this step, in the same verb, what came before it is not looked at. An offer begins with "OK to", "shall I", "should I", "may I", "want me to" or "C&P for", with the verb right behind it. "Did you want me to land the ferns?" and "when did you last restart it?" offer nothing: he may ask them while he does another thing. An offer with a limit, an "or", an "instead" or a "which" does not count, nor one that he has edited since, nor what he quotes (quotation marks, a line with `>`, code), nor when the message names something that the offer does not. (With "it" or "them" right behind the offer's verb, the name may stand in the sentence before. "OK to land the moss when it is ready?" has its own name, so the sentence before it is not read; nor is it for "C&P for it?".) What the owner said after the offer is looked at as ever, since it may have been the answer already ("the fern one").

**Still at once, and why**

- **Whatever takes back, limits or corrects:** no, not, don't, only, just, instead, first, once, without, aside from, the other one, the right one, the new one; a time or a place ("tomorrow", "in the garden", "to Fern"); a question mark; a second sentence that says anything. Stop and wait, as ever.
- **"Start again",** which may mean: scrap that.
- **A step of the same kind as one of the last twenty minutes, also with "and"** (an hour without it). "And land the hedge" behind a C&P may be a second thought about what lands. So this still has to be said again when it lands mid-step; "C&P the hedge" does as well.
- **"Restart the pump" with no "and" and no yes behind a message with more than a C&P in it.** What else it says may have asked for the pump in words of no list.
- **Work behind anything he said** ("C&P", then "and run the tests"): it may be meant as a part of the landing. Only Jarvis's own offer makes it wait.
- **A name without "the"** ("restart ferns"), a longer sentence, one step and another, a photo.

**Choices**

- **Jarvis's words are read for one thing:** whether his last question offered this step. The words decide only when a message goes, never whether it approves anything, as before. What Jarvis wrote after the tap is named in front of a message that waited, as before.
- **The count says more now:** in `node server/handed-over.mjs` "OKs: own/mid" holds these too, so a step that went in mid-step shows as one that had to be said again. The days before this build have only the plain OKs.
- **Two small things from the review of the words before:** "that once" sets a limit again ("C&P that once the tests pass"); only "at once" does not. "Aside from", "besides", "ignore" and "omit" leave something out.

**Known and left**

- A correction in the shape of an addition, behind words that are on no list ("Drain the pump", then "And restart the pump" within twenty minutes), waits until the turn ends, four minutes at the most. So does one that begins with a yes ("the fern one", then "yes, send the gate list").
- In a turn of his own that runs longer than an hour, a step that corrects one from its start may wait. One that says "and" or "too" and names the thing is only held against the last twenty minutes.
- A remark dictated right behind the thing's name with no comma ("and restart the pump ferns look nice") is read as a part of the name, unless it has a word that no name has here. With a comma or a full stop it goes at once.
- An offer in other words ("Restart the pump?", "Can I restart it?", "Fine, should the pump be restarted?") is not known as one, nor the second verb of "OK to land it and restart?". Then "restart it" goes at once, unless only a C&P stands before it.
- "FP" is not known to be the fern pump, and the like: a short name that Jarvis's offer does not have goes at once, unless he says "and".
- **How far he is, and then the step** ("Watering and restart") is a step only with a word of a short list in front: done, ready, and updated, finished, fixed, mended, saved, tested, checked, cleaned, watered, each also with -ing. Any other word may be a correction ("skipping and restart"), so it goes at once. Behind the word, or behind "go ahead", an "and", "also" or "plus" does not count as coming on top, with a comma between them or not ("Updated, and restart the pump"), so it waits only as an answer to Jarvis's offer or behind a bare C&P.

**Next:** in the two weeks' look at the count, see whether "during a turn of his own" still leads the reasons.

**Checked:** each row above in the hold on a clock of its own, and the case itself over the real socket with an invented session file; pairs of invented messages against the words on main, and each kind that turned from at once to waiting read; breakages of each rule; both suites. **Not checked:** the real server running, the released channel with a real session, real messages (their words are not open to the one who built this).
