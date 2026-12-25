## 159. Done, Send me the steps, and Not now, on a Needs you card (board f4d73848; with Ultron's low on §157 and the usage alert's wording; built 2026-12-22 on `pepper/done-steps-later-1222`, base 1a0aab8, merged as main e8ff790; server and page, so a restart and a web build, in either order)

How it works: README, "Done, Send me the steps, and Not now". Written from "Build 7" of the planner's sketch of 2026-12-22.

**What the sketch had otherwise**

- **What is put off is read with `GET /api/answers`,** not by a route of its own: one read, so a card's answer and its
  place on the list can't disagree. `steps` and `putOff` being there is also how the page knows the server is new.
- **The Mac says which day it is and when 07:00 comes.** The page counts from the server's "today", never the device's
  clock: a phone in another time zone would offer the wrong Tomorrow.
- **Send me the steps goes alone.** Words in the box are his answer to the question, so they stay there, and the server
  refuses them with a request (400) and does not drop them.
- **Not now is held while words are typed or a send did not go,** since it would put them out of sight with the card.
- **The proactive check's clocks start anew** while a question is away. Only leaving the hit out would have nagged at
  07:00 on the very morning it came back.
- **An entry that no longer holds is dropped from the file,** so a question reworded and then worded back does not vanish again.

**Choices**

- Taking a due date off doesn't bring a question back; a new date, a moved one or a new time does. A priority above the one
  it had when he put it off does too, and a lower one doesn't. New detail text under the title never counts.
- A due time before 07:00 leaves the due day out: at 07:00 it would be late already.
- "Next 24 hours" still lists a put-off step with a time today or tomorrow: a schedule, not a count of asks.
- A link only where the text is the address itself. No Markdown labels: `[your bank](https://…)` stays text around its link.
- In the run, Done goes on to the next question, asking for the steps does not, and Not now is counted apart from Skip.

**Ultron's four lows on it (12-22, GO), fixed**

1. A higher priority brings a put-off question back: the entry keeps the priority he saw (`raised` in `put-off.mjs`, `isAway`
   on the page).
2. No link to this Mac, the home network or a tailnet (`onTheWeb` in `links.js`). Every bare number address stays text, not
   only the private ranges: nothing he is asked to open is one, and a list of ranges is easy to get wrong for IPv6.
3. No links in a question with a hidden character (`linksFit`, the rule the card counts them by), and `dir="ltr"` with
   `unicode-bidi: isolate` on the link and its note.
4. The put-off file's leftovers are swept at start, before it is read.

**Two small ones**

- **"Not sent" on a failure's card ends when the card shows another failure** (`another` in `findings.js`, Ultron's low on
  §157): it was about the failure before, and nothing there could send it. Typed words stay. `settleAnswered` in
  `answers.js` waits until the hash of the question on the card is known.
- **The usage alert** (`NOT_READ_TEXT`) says to restart the JarvisOS server once, and if the readings still don't return,
  that the cause needs a look and not another restart.

**Left**

- **The morning brief's own list still names a put-off question:** it is made in the lead's repo from the board. What it
  would need: `server/data/put-off.json`, or a read for a script, which has no device cookie. Not decided.
- An older page shows put-off questions as if they weren't. It ends with that device's next reload.
- The lead's words for the steps are his to write; nothing checks that he sent them. The card says when they were asked for.

**Checked.** Web 722/722 (27 new), also in `TZ=Asia/Tokyo`. Server 3,377 tests, 81 failing in the sandbox,
the same names as before this change. 125 mutants: 121 caught, and four that
change nothing seen from outside. Headless Chrome over the
real send, answers and put-off routes with an invented board, at 320, 390 and 820 px, light and dark (`check-later.mjs`,
new, 124 checks: the steps and then Done, two devices, a day past the due date, a server that fails, a reworded question,
06:59 and 07:00, past midnight, an older server, the run), and again the answer cards (113), changed words (105), the run
(115), places (126), sends that did not go (63) and the failure cards (339 and 109).
**Not checked:** a real iPhone, iPad or Safari (its date picker above all), the live server or its board, a real
Done or steps request read by the lead.

