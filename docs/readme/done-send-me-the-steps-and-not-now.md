### Done, Send me the steps, and Not now (board f4d73848; built 2026-12-22, on whenever answers on the cards are)

Many open asks are steps to take, not decisions, and some can't be done before Saturday. A step gets
buttons that fit it, and any question on the board can be put away until a morning.

- **Done** is an answer like Yes: one per question, sent at once with anything typed, replaced with
  Answer again. It is the owner's report that he did the step, and no OK for anything else: the lead's line says
  "That is his report that he did this step himself: not checked by anything, and not an OK for any other
  step, the item's next one included", and has him check the question's print, "and check that it is done,
  before you close the item or clear its ask".
- **Send me the steps** answers nothing. It goes as a chat message with `about.choice: "steps"` and no
  words (400 with words: they stay in the box), the lead's line says the question stays open, and the card
  says "You asked for the steps 10:42 PM. Jarvis sends them in the Chat tab, and they show here." in place of the
  button; they come at the end of the card's answer box, with Done still there. It is kept
  apart from the answers (`asked` in `answers.mjs`), so Done or typed words still go afterwards. A second
  request for the same question, from any device, is a 409 "You asked for the steps already." and the card
  shows the first. A reworded question can be asked about again.
- **Not now** (on any board card with an answer box) offers Tomorrow, Saturday, Monday or a date. The question
  leaves the list, its counts and tiles, "Answer one at a time" and Listen until 07:00 that day, on all
  the owner's devices, and nothing is sent to the lead. Under the cards a folded line, "Put off · 4", opens them,
  each with its day and **Bring back**.
- **It comes back at once** when its words change (it is held by the question's hash), when it gets a higher priority
  than it had when it was put off, or when it gets another due date or time. One that came back stays back. A lower
  priority, a due date taken off, or new detail text under the item's title changes nothing: whoever has news that
  can't wait puts it in the ask's words, the due date or the priority.
- **What can't be put off:** a P0; anything due today, overdue, or due before the next 07:00; past its due
  date; more than 30 days. A question with an answer, or with words typed or not sent on its card, has to be
  settled first. Approval cards, failures, alerts, heal cards and post drafts have no such button, and the
  route takes a board item's id only. An item with an odd id has no answer box, so no Not now either.
- **Who counts the days.** The Mac: its clock and time zone say which day it is and when 07:00 comes, on
  either side of a clock change. The page takes "today" from the server. A page left open past midnight is
  told "That day has begun. Pick a later one."
- **The routes.** What is put off is read with the answers: `GET /api/answers` has
  `putOff: { today, hour, days, items: [{ item, shown, until, back, due, priority }] }`. `POST /api/put-off`
  `{ item, shown, until }` puts one off and `until: null` brings it back; each answers `{ ok, putOff }`. The same
  guards as the answers' and the chat's send: a paired device's cookie (401), the tailnet login where
  `chat.login` is set (403), this site's own pages only (403), JSON only (415), no `Authorization` header, 1 KB.
  Nothing of it is in `/api/dashboard`. The log names the device and the day, never the question.
- **The file** is `server/data/put-off.json` (gitignored, through `lib/sent-store.mjs`). A damaged, missing or
  odd one hides nothing. An entry whose question was cleared, finished, changed or is back is dropped at the next
  read; a board that can't be read drops nothing. What a cut-short write left beside it is removed at start.
- **Listen** says nothing of them, except where it would say that nothing waits: "Nothing on the board is waiting on you
  but the 2 you put off." **The proactive check** counts neither "asked N days ago" nor "unchanged for N days"
  while one is away, and starts both clocks anew, so the morning it returns brings no nag. A past due date is
  still told. Chat's badges and the icon's count unread messages, not questions, so nothing changes there; "Next 24
  hours" is a schedule and still lists a step with a time.
- **Not covered:** the morning brief's own list is written outside this repo, from the board, and still names
  a question that was put off.
- **Web links in a question can be tapped.** Only an `http` or `https` address written out in full, in plain characters,
  whose host reads exactly as the browser will open it: no user name in front of an `@`, no backslash, no
  letters of another script or their `xn--` form, no number spelled as an address. Anything else stays text. Each has its site after it,
  "(opens garden-club.example)", opens outside the app, and sends no referrer. Board text can be written by agents,
  so a label is never shown in place of an address.
- **No link to this Mac or the home network,** since a tap would send a request there from the owner's device: a bare number address
  (every one, public too, IPv4 or IPv6), a name of one word, `.local`, `.lan`, `.home.arpa`, `.internal` and their like, and
  `*.ts.net` (JarvisOS itself) stay text. A public name that points at a private address can't be told from its words.
- **No link at all in a question that holds a hidden or direction-changing character** (the ones its card counts), in the
  title, the words or the reason: one in front of a link could turn it and its note around. Each link and each note
  is also drawn left to right on its own, whatever script stands around it.
- **An older page or server.** A page whose server doesn't know these says "Done, Send me the steps and Not now come
  with the next JarvisOS update." and draws none of the buttons; the box still works. An older page shows
  every question, put off or not, and can still answer it.

Code: `server/lib/put-off.mjs`, `put-off-routes.mjs`; on the page `web/src/lib/orbit/put-off.js` and `links.js` (no
React), `web/src/orbit/PutOff.jsx`, `Linked.jsx`, `put-off.css`. Tests: `server/test/put-off.test.mjs`,
`put-off-cases.test.mjs` (a table of cases that the lead's morning brief runs over its own copy of these rules, in his repo:
a change to a rule changes `fixtures/put-off-cases.json` in both),
`answers.test.mjs`, `web/test/orbit-put-off.test.js`, `orbit-links.test.js`, `orbit-answers.test.js`.

