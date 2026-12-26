# Words that say what a card did, and what it does not approve (built 2026-12-25; needs the server's start and a web build)

Three places said something that was not quite true. No rule changes: what a card, a button or a yes may do is as it was.

**What changed**

- **The line the lead gets with an answer** no longer ends in a closed list. After the steps it names it now says "or anything else that reaches someone outside or can't be undone", the words the line for a button in Chat already had. Both take them from one place (`ANYTHING_ELSE` in `server/lib/answers.mjs`), and so does every other line made from a tap. The button's own line said it itself; there it is said once.
- **A request's row in the Chat thread** says "Refused itself at 2:13 AM. Nothing in it ran." for as long as the thread has it. How: [the README's section](../readme/a-card-that-refuses-itself.md).
- **"Updates wait for your tap again"** is said only while they do. When the other of the two yeses still lets them in, the line on the Overview, the lead's line and the push say until when, or by day: [the README's section](../readme/updates-go-in-by-themselves-by-day.md).

**Choices**

- **The end is kept with the message, not in the records of refused cards.** Those go after a day, and the thread doesn't. It is a line of its own in the log, so an older server steps over it, and a row without one is drawn as it always was.
- **The row is as sure as the card's own line:** "unless you had already answered it at the Mac mini" until the transcripts bear the refusal out, and nothing of a refusal once the call turned out open.
- **The row is matched by the card's own message or, with no card held, by its id and its time.** A later request under the same id is never marked, nor a card closed as answered elsewhere, nor one the channel could not vouch for after its own restart.
- **A page that slept** reads only the newest page of the thread again. So the rows of the last day are sent once more as its stream opens, and it draws those it holds.
- **It comes as an `edit`,** which every page knows, so an older page is not harmed. It shows the words after its own build.
- **5,900 characters, not 6,000, fit beside a thing attached** (`REF_TEXT_MAX`): the line grew by 67, and with every note there can be the end of his words would have been cut.
- **The words on the cards themselves** ("He still asks you before he commits, …") are as they were.

**After its review** (2026-12-25; a web build and a server restart)

- **"Nothing in it ran", with no "unless", needs the refusal itself:** the call's own result is the Deny from the channel. Before, a call found over within 15 seconds counted as refused, also one allowed at the Mac mini at the last moment that ran to its end. The words are Claude Code's own, in one form for a session and one for an agent's run, as transcripts of 2.1.322 to 2.1.354 have them.
- **The row in the thread** says "unless it was answered at the Mac mini": it stands for good, so "already" had no moment to count from. The card and the line keep their words.
- **The three texts on updates by day** name the night's exception too.
- **The boxes on a card take 5,900 characters** like the message box with a thing attached. A longer answer from before is still shown whole.
- **What a yes for updates is, or that it is over, is told to the lead only once the start has ended what it ends,** and then at once. Between the two, the night's line could have said that updates still go in by day.
- **`heal-timed.test.mjs` waits for its files, not for 15 ms.** It counts the calls to its stores that are still open. With every file call made up to 12 ms slower the old one failed 6 of 6 runs and the new one passed 12 of 12; `helpers/day-world.mjs` still waits a fixed 60 ms.

**If this has to come out:** revert the commit, build the page and start the server. The `refused` lines stay in the messages log and are read by nothing.
