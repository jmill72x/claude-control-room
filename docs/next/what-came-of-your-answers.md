## 160. What came of your answers: the lead's reply on the card, and the week's answers in one folded list (board 0e9c1b7d, "single pane" build 8; built 2026-12-22 on `pepper/outcomes-1222`, on top of §159, not committed; server and page, so a restart and a web build, in either order)

How it works: README, "What came of your answers". Written from "Build 8" of the planner's sketch of 2026-12-22.

**What the sketch had otherwise**

- **A fifth status, "Jarvis replied".** With a reply and the question still standing, "Waiting for Jarvis" would be false:
  his reply may be a question to Jeff. The answered card drops the words for the same reason.
- **A row opens in place** and holds both ways on, to the message in Chat and to the item. Jumping at the first tap would
  need two taps and a Back to read ten replies.

**Choices**

- The join is made at each read from what the chat store holds, so a restart finds every reply again and nothing can go stale.
- A reply to a replaced answer is not shown for the new one, and the steps are not shown as the answer to Done: each was
  about something else.
- The archive has no time a question was cleared either, so an archived item reads "Done" with no time.
- "Open it in Chat" uses Find's address (§158), so the two lines for it in `parseRoute` are the same as Find's.

**Left**

- An archived item had words only here. It has a button to `#board/archived/<id>` since §166.
- The lead has to answer with `reply_to` for a reply to show. The line asks for it; nothing checks that he does.
- Replies to every answer can mean more pushes, and reading one on a card doesn't clear the Chat badge.

**Checked.** Web 737/737 (15 new), also in `TZ=Asia/Tokyo`. Server 3,391 tests, 81 failing in the sandbox, the same names as
before this change. 75 deliberate breakages: 73 caught, two that change nothing seen from outside. Headless Chrome with an
invented board at 320, 390 and 820 px, light and dark (`check-outcomes.mjs`, new, 135 checks). Then the same on a scratch copy
of main dd4b1e0 with this change merged in (no conflict): web 756/756, a reply 420 messages back reached from its card
(`check-reach.mjs`, new), and the card checks of before: answers (113), steps and Not now (124), the run (115), changed
words (105), places (126), sends that did not go (63), failure cards (109 and 339). Today's live page (dd4b1e0) against the
new server: the 124 of §159 pass.
**Not checked:** a real iPhone, iPad or Safari, the live server or its board, a real reply by the lead to a real answer.

**Merged with Ultron's low on §158** (board d6bbb9ae): a jump to a message that is given up no longer keeps the gate, so the next one
starts at once, also after Back, and its loading note goes with it; and an old jump that ends late leaves the new one's address alone (`singleFlight`'s `givenUp`,
`watchJump`'s `off`).

