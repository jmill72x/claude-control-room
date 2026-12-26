# The week in a minute (build 50, built 2026-12-26; needs a restart and a web build)

From Sunday at 6 PM until Monday is over, one card under Needs you says how the week went, and Listen reads it. How it works, and the source of each number in one line, are in [the README's section](../readme/the-week-in-a-minute.md).

**What was chosen, and why**

- **Only sources whose entries have a time.** The week is cut at Sunday, 6 PM. The day counts of cards and taps (`card-count.json`) can't be cut there, so the answers and the approval cards come from the chat's own messages.
- **Nothing is stored.** The words are made again from those sources, so a restart can't lose or change them, and there is no new file to guard.
- **The words name what is counted, a restart with something new.** "Updates went live" would be false in a week whose builds were all put in place without a restart; and the approval cards are the ones tapped "in JarvisOS", because one answered elsewhere leaves no tap here.
- **What counts is a start onto a version that never ran here,** and one restart is one, however many builds it brought: that is what the owner sees happen. Whether it changed more than tests is asked of git once for each version, four at a time.
  A page put in place without a restart is not counted: nothing keeps when that was done. A start that changed nothing but a comment in a server file still counts.
- **The questions are the ones answered on a card or by a button.** One typed in Chat looks like any other message, so the words name the two ways instead of claiming all of them.
- **How many still wait is left out,** though the plan had it. Needs you, right above the card, says it live, and Sunday's figure would be wrong on Monday.
- **The answers are counted in one place.** The card takes the week's figure over from the folded line under Needs you, whose seven days are nearly the same ones and whose number would differ by a few.
- **The sessions' average is of all the week's sessions,** with a rule for when it can't stand for them. The evening line and the morning line speak of a day, so they stay.
- **"New" comes from the rows of Try it once,** which needed their day on the server too. A test holds the two lists equal, the day included. A build that adds no row there is not named.
- **Its own shape of an id for the voice,** so that Listen on This morning's card does not turn to Stop while the week is read, and the other way round. For the same reason, a card that goes from the page stops only its own voice.
- **A card that can't be drawn lets go of the week,** or the line under Needs you would stay without its number and nothing would say it.
- **No notification, no Switches row, no Try it once row.** The notification is a question still open with the owner. A row for one would be: a setting that is off, one push by a timer on Sunday at 6 PM with fixed words and no number,
  a file with the week it was last sent for, and the row itself.

**Next**

- The first card can leave the restarts out: the starts must have been kept since before its week began.
- The answer on the notification.

**Checked**

- Server: 5,107 tests, 24 more than on the tree below this one, with the 81 known sandbox failures and no other, compared by name. Web: 1,882 of 1,882. The touched files' tests also in `TZ=Asia/Tokyo` and `America/Los_Angeles`.
- Deliberate breakages on a scratch copy: 42 on the server and 16 on the page. Four on the server and one on the page got through at first: one showed a line that did nothing, which is gone, and the rest have a test now. Nine more on the page after the review, all caught.
- The page in headless Chrome over the real rules and route with an invented week, at 390, 320, 820 and 1440 pixels, light and dark: the words, contrast, nothing wider than the page, under Needs you, the answers counted once, Listen and Stop with a stand-in voice, gone on Tuesday by the page's own clock,
  This morning reading on as the week's card goes, the number back on the folded line when the card throws, and no card before six, with two numbers, or on a device that is not paired.
- The real `server.mjs` on a scratch home and port with its clock moved: before and after six, a restart on Sunday evening, Monday night and Tuesday. Its restarts were not counted there; the question to git was tried apart, through the real `git-read` on the last fifteen merges.

**Not checked:** the Mac's voice reading it (the sandbox has none; the route is tested with a stand-in), a real iPhone or iPad, and the owner's own chat messages, which the sandbox can't read.
