### Take me there: a button in a message that opens the settings at the right row (built 2026-12-25)

When Jarvis asks for something that is done in Chat's settings, his message has a button, **Open: Fire drill**. A tap opens the settings
at that part, ringed for a few seconds. It only opens a place: it changes nothing and asks for no Face ID. The real button is there.

The lead writes a short word where the button should stand, best on the last line by itself. The list is on the page, and so are the button's words:

| Word | The button opens |
|---|---|
| `open:night` | Remind me at night about a waiting card |
| `open:repush` | Send a notification again when I haven't opened it |
| `open:story` | Question of the day |
| `open:keep` | Keep building until the reset |
| `open:discord` | Feeds and alerts |
| `open:coming` | Tell me a card is coming |
| `open:front` | Tell the device in my hand first |
| `open:release` | Start a release from here |
| `open:waited` | Tell me when something has waited a day |
| `open:builds` | The ready list |
| `open:ready` | Tell me when few builds are ready |
| `open:choices` | Answer buttons in Chat |
| `open:day` | Updates go in by themselves, 7 AM to 11 PM |
| `open:start` | Start Jarvis without Discord |
| `open:drill` | Fire drill |
| `open:backup` | Backup alerts |
| `open:count` | Count this iPhone |
| `open:check` | Check this iPhone |
| `open:calendar` | Your dates in Calendar |
| `open:questions` | 9 questions you can answer here |
| `open:mini` | 9 things waiting at the mini |
| `open:web` | 9 things waiting on a website |
| `open:pi` | 9 things waiting at the Pi |

The last four open no settings but the open questions, one at a time, with their number as it is then: [Go through them](go-through-them.md). `open:count` and `open:check` read as the part's own heading does on the device: on an iPad or a Mac, `open:count` is "The iPhone that counts", and `open:check` names the iPad or the Mac.

- **What counts as a word.** Small letters, standing alone or at a sentence's end, in bold or a list too, or as a piece of inline code that is the word and nothing
  else. Not in a code block, a link's label, an address or a longer command. One that is not on the list stays as it was written.
- **Two in a message at the most.** A third stays as it was written.
- **Only in what the lead himself wrote in Chat:** not in the owner's messages, a routine's (the brief, the digest), an event, a notice, a file, a post, or his reply on a board card.
  Nor in a message with a line that starts as a choice does, `(a)`, whether that got [answer buttons](answer-here.md) or not: where the owner decides, nothing else stands.
- **Not in a message with a quoted line,** one that starts with `>`, in a list or indented too: those are words from elsewhere, and the page draws them like any other line. Words from elsewhere quoted inside a sentence can't be told
  from the lead's own, so they go in a code block, where no word counts.
- **The landing.** The place comes to the top of the sheet and stays there while the parts above it load, until he touches or swipes the sheet or four seconds pass. A row that comes
  with the server's answer is waited for, ten seconds at the most, with its section in sight; as it comes, no tap does anything for 0.6 s. A row this server does not have leaves him at the section.
- **A double tap:** for 0.6 s after the button no tap does anything, so the second one presses nothing in the settings. Nor does a press that begins in that time and lifts after it.
- **A device that may not change the row** opens it all the same, and the section says so, as ever.
- **Where the word itself shows:** in a notification's preview, the search results, the quote above a reply, and what is read aloud. The server knows nothing of this.
- **A new row of Switches has a word by itself,** its id. A test fails until the table here has it.
- **The switches:** `GO_ON` in `web/src/lib/orbit/go-there.js`. False, and every word stays as written. `THROUGH_ON` there does the same for the last four alone.

Code: `web/src/lib/orbit/go-there.js` (no React), `web/src/orbit/GoThere.jsx`, `useLandOn.js`, `go-there.css`. Test: `web/test/orbit-go-there.test.js`.
