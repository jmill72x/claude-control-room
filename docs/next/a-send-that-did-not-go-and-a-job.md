## 157. A send that did not go, and a job that fails again and again (board 1e666903, Ultron's three lows on §155; built 2026-12-22 on `pepper/card-followups-1222`, base d498c59, merged as main 1a0aab8; page only, so a web build and no restart)

How it works: README, "Answer on the card" and "What Jarvis found, on a failure's card".

1. **"Not sent" on a closed failure card** (`Waiting.jsx`, `findingView`'s `unsent`). Its place needed no
   change: `waitingView` never puts an alert behind "Show all" or a picked place (§153). A test holds that now.
2. **One look when a card turns "earlier", and no more.** `findingChange` ignores `since` on such a card, as it
   did on a "maybe" one. Safe, read in `server/lib/findings.mjs`: `noGo` refuses a plain Go ahead on it;
   `take` stores the failure it reads at the tap (`was: latest`) for Look again and for Go ahead if it still
   fits, whose line has Jarvis look at the newest failure before anything; and it refuses the second one past 24
   hours or when the newest exit code differs. That exit code still asks him to look, since it takes the
   button away. The browser check taps both after one more failure and reads the run number that was stored.
   A dropped tap of those two now stays his to send when the job fails once more, for the same reason.
3. **Discard on every unsent note,** on both kinds of card. The mark and the kept place end when the card
   turns out to have its answer (`settleAnswered` in `answers.js`, `settle` in `findings.js`).

**Choices**

- **Whether it landed is told by its content** (the same button and words), not by its time: the server
  stamps a message when it gets it, and does not say whether it was this page's send.
- **Not beside "Show the new words".** Discard drops typed words too, so it comes with the note after that tap.
- Words typed with a Go ahead that another device gave first stay marked "Not sent": they did not go.

**Left**

- A job whose exit code changes from run to run still asks him to look each time, on a card with a reply to a Look
  again only.
- A send that landed with its answer lost, on a card whose question or reply was then rewritten, still says it was
  not sent: nothing the page reads tells it otherwise.
- "Your Yes was not sent." on an answered card has no Discard. It is on the open card only, and goes with a reload.

**Checked.** Web 695/695 (5 new), also in `TZ=Asia/Tokyo`; 44 of 44 mutants that change something. No server
file changed; its findings and answers tests 82/82. Headless Chrome over the real send, findings and answers
routes with an invented job and board, at 320, 390 and 820 px, light and dark (`check-unsent.mjs`, new: 63 checks:
dropped after the card was closed, refused for good, landed with the answer lost, done on a second device, five more
failures on an open card), and again the checks of the failure cards (`check-look.mjs` 339, `check-found.mjs` 109,
with its two expectations from before the "maybe" wording brought up to date), the answer cards (113), changed words
(105), the run (115) and places (126).
**Not checked:** a real iPhone or Safari, the live server, a real failing job.

