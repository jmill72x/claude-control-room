# Small faults Jeff could run into, closed before the fire drill (built 2027-01-01; a restart and a web build)

Five things from older reviews and notes. A fire drill that was hardly dark no longer reads Passed; "Check this iPhone" no longer says "Not finished" because another tab
was open; an edit on the Board no longer loses a sentence or hangs on a save that is never answered; and Jarvis hears at once when an update Jeff tapped is stopped by a changed file.

**The fire drill** ([how it works](../readme/fire-drill-jarvisos-goes-dark-by-itself-comes-back.md))

- **Cut short is its own result.** Less than 7 of the 8 minutes dark, and it neither passes nor fails, whatever he answers. The band says so before he answers. Counted by the clock that only runs forward. A time
  that is not known counts as short. The step "Turn off the old way in" says it as well.
- **The day's drill is used up by a short one too.** Left so: one a day is a limit on how often the server goes away, not on results. He can run it the next day.
- **Answers need Face ID set up on the device,** as the start does. Stricter than before, looser nowhere.
- **A notification on its way out is waited for** before the server goes dark. A Restart Jarvis in flight is not: the drill is held anyway while Jarvis's channel is down.
- **A landing while it is dark** runs at the next restart only, but the server would name it as running. Only said, in the line Jarvis gets before it begins: the server can't stop a landing.

**Check this iPhone** ([how it works](../readme/check-this-iphone.md))

- A tab that was already open passes the tapped notification on to the tab that waits. Before, only a tab opened by the tap did.
- A cover that failed three times starts no check on that page again, and a check that was refused no longer forgets that the last result is still on its way.
- **Left:** words hidden in a card can hold a new build back while the check runs. He would hardly meet it.

**Things that vanished**

- **The line on a photo that could not be read** was kept over the page's own reload since 2026-12-31 already. New: two photos of one pick that fail are both named.
- **Edit text, an item that got a title meanwhile.** With a title of his own, its first sentence, which had become the other title, was dropped. It stays now.
- **Edit text, closed with Cancel and opened anew before a save has failed:** the words were taken for the board's, and Save closed the form with nothing saved. They are his again, and Save sends them.
- **A save that is never answered** ends after 90 s, the board is read again, and the next save goes. It may have been saved after all, so the page and the open form say that it isn't known, and his own words on the board are not offered to
  him as someone else's. (90 s because the whole board goes out and comes back, which a weak mobile line does slowly. A read has 30 s for its answer to begin, and 90 more to be whole.)
- "Not saved yet: tap Save" no longer shows while the save is on its way.

**The line that moved 5 px when names came in above it** was mended on 2026-12-26, a day after it was seen. The cause: a page scrolls by whole or half pixels, so every name left a rest, and twenty to
thirty of them added up. `keepPlace` (`idNames.js`) remembers where the line was meant to be since then. Two notes still called it open. This is from reading the code and its history; the page check
with thirty names was not run again.

**An update he said yes to, stopped by the checkout.** By a yes for the night or the day Jarvis was told already. By a tap he was not: only Jeff saw it. Now he gets one line at once, for changed files, a checkout that is not on main or one that does not
follow, once for a commit and a cause. Not for another landing in between: the card simply comes back.

**Left from the same reviews, each with its reason**

- The first photo of a pick still has 30 s before the next begins. Side by side, four big photos would fill an iPhone's memory.
- The small points on the morning's three, the reload's advice, the words after "it moved" and the brief's folds: wording, or something he would not meet.

**If this has to come out:** the version before it. The drill's ledger keeps one more field (`darkFor`), which the version before drops when it reads it.

**Checked:** each fix has a test that fails without it, tried one by one. **Not checked:** no drill was run, and no page was looked at in a browser. On the iPhone, the first real drill shows the rest.
