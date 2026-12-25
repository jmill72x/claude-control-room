### Waiting on your word (board c7492856; built 2026-12-22, on once the server and the page have it)

Some things go ahead only on the owner's own words in the chat: a commit and push, a restart, a
release. Put on the board as `decide`, such an ask got a Yes and a No, and neither counts as
that OK. It has a kind of its own now, `word`, and one line at the top of Needs you says whether
anything waits on him.

- **The line.** "Waiting on your word: 1 C&P, asked 10:28 AM". It counts the approval cards, the
  update card (not once it is tapped) and the `word` asks. A tap opens the first one it names, in
  that order; among the asks the longest asked is first. It answers nothing.
- **It never says that nothing waits.** With nothing on it: "Nothing is recorded as waiting on your
  word." The page knows only what was put on the board. While the board or the dashboard's answer is
  not there yet it says that it is checking, and when the board can't be read, that. For the same reason the
  empty list says "Your list is empty." where it said that nothing is waiting.
- **An old read is said as one.** Once the board, or the dashboard's answer with the approval cards, was last
  read more than 3 minutes ago, the line gives that time in place of "Nothing is recorded", and beside a count.
  A failed read is tried again every 5 s while the page shows, and the next good one ends it. A page back in view or
  from a sleep reads both again and says "Checking what waits on your word…" for up to 30 s first
  (`web/src/lib/orbit/awake.js`).
- **The rest of Needs you follows the same times** (`web/src/lib/orbit/list-age.js`), so an old board never reads as an
  empty list. A zero that comes from an old read is a dash, in the big count and on its tile. An empty list says
  "Your list isn't known: the board was last read 2:42 PM.", with no tick, or "Checking your list…". Cards stay, under
  "This list is as of 2:42 PM, when the board was last read." A picked tile answers for its own read: Alerts and To push
  come with the dashboard, the rest from the board. The end of "Answer one at a time" says the same.
- **What it calls an ask** is the word that its `what`, or else its title, begins with: "C&P",
  "Release" or "Restart". Anything else is a "go-ahead". Write `what` that way.
- **The card.** "Your word": what he would be approving (`what`), what happens next (`why`) and when he
  was asked (`asked`). Its one button is **Open Chat**, which puts the cursor in the message box,
  empty: no words are made ready for him.
- **It takes no answer anywhere.** No Yes, No, Done, Send, steps or Not now on the card. The server
  refuses each of them for a `word` ask on the same routes, with the 409 for a question that
  changed. `bin/ask-print` exits 1 for one. "Answer one at a
  time" leaves them out of its list and count, and its end says how many wait in Chat.
- **Never out of sight.** It is in the first nine whatever its priority, after a P0, and under "Urgent
  elsewhere" when another place is picked. A question he had put off comes back when it becomes one.
- **Read aloud:** "1 thing is waiting for your word in the chat: …", after the approval cards.

Code: `web/src/lib/orbit/your-word.js` (the line's words), `web/src/orbit/YourWord.jsx`,
`chatBox.js`, `wordCard` in `waiting.js`; `needsWord` in `server/lib/answers.mjs`, `tidyNext` in
`server/todos.mjs`. Tests: `web/test/orbit-your-word.test.js`, `server/test/ask-word.test.mjs`.

**Order of going live, and back.** As for `where`, above: this server first (a restart), with the page's
build, then the other writers, then the first `word` ask or `next` number. A server from before
refuses every list that holds a `word` ask or an `asked`. So to go back:

1. The other writers stop making `word` asks, or the next save brings one back.
2. Save the board with each of those asks removed or made another kind without `asked`, Done items included.
3. Only then start the older server.

It also refuses a kept copy in `server/todos-history/`, and an archived item, that still holds one. Restore such a copy, or bring
such an item back, while this server runs, and clear it (step 2) before going back. After that, the copy's or the
item's own ask has to be cleared by hand first. `next` needs nothing: an older server keeps it as a field it doesn't know. An old page over
this server shows no card for a `word` ask, so no Yes or No.

