### Nothing waits a day unseen: one notification for a post or a question left a day (single-pane build 42; built 2026-12-24, on whenever the chat is, until its row in Switches says off)

Needs you shows a waiting post draft and an open question, but only to someone who looks. When one has waited a full day, the owner's devices get one notification:
"A post has waited a day for your review.", "2 questions have waited a day for your answer.", or "A post and 2 questions have waited a day for you." A tap opens the
Overview, where each of those cards says **Waited a day** under its title. It is the net under whatever the project's own job says, and it tells nobody else.

- **A post draft** (the review queue) counts from when it was filed, or from the start of its own day when its id is a date and that is later. A draft filed early for
  next week has not waited until its day has come and gone; one that is past its date is the case this is for. A draft the review page holds, and a dry run, never count.
- **A question** is an open board item that asks the owner to decide, or one that waits on a word from the owner. Its clock is the ask log's (`server/lib/ask-log.mjs`, the one
  "Since you were last here" keeps): when this server first saw the item ask. A thing to do is not counted: it waits for a sitting. One put off with Not now, or answered on its
  card, is not counted while that holds; put off, it counts again on the morning it comes back.
- **From before.** Every question that had already waited its day when this first looked is set aside: never told, and its card carries no mark. So the first day brings no pile,
  and the mark is only on what a notification spoke of. Asked anew (a new first-seen time), it is a question like any other.
- **One notification a day at most,** from 8 AM to 9 PM; outside that it waits for 8. Each thing is told once. What passes its day after the day's notification joins the next day's.
- **The words are fixed,** with a count and nothing else (`waitedWords`; `payloadFor` sends "Something has waited a day for you." for any other body): no title, no id, on the lock screen or
  in the log ("waited: told of 1 post and 2 questions"). Its tag is `jos-waited`, so a later one takes the earlier one's place; it sets no badge, has normal urgency and is kept 6 hours for a
  device that is off. It goes to every device that takes notifications.
- **Its row in Switches,** "Tell me when something has waited a day", is on until it is turned off there. What passes its day while it is off is marked told, so turning it on again
  brings nothing old.
- **Told means one device took it.** With none taking it, it is tried again at the next looks, six times a day at most; the count is in the file before each send, so a restart gives no
  more. With no device that takes notifications, one line a day in the log.
- **Nothing is forgotten at one look.** A question or a draft that is not there keeps what is known of it (told, or from before) for 24 hours from the first look that missed it:
  a board written without its questions and put back, or a folder empty for a minute, makes none of them new. A question keeps it for as long as its item asks anything at all, so one
  changed to a thing to do and back is told once. A question whose first-seen time comes back the same or earlier (the ask log started over and took the item's own age) is the same
  asking; a later time is a new one. With a file in the drafts folder that can't be read, or more files than are read, every draft's entry is kept. A draft filed again after it went is a new draft.
- **It looks** every 5 minutes, and only while the chat is on. A board or a drafts folder that can't be read changes nothing until it can.
- **The mark** is read by the page once when it opens and when the owner comes back to it, never on a timer: a line that appeared while a card was being read would move its buttons.
  `GET /api/waited` (`server/lib/waited-routes.mjs`) gives a paired device the ids, and nothing to anyone else; it is not in `/api/dashboard`.
- **The file** is `server/data/waited.json` (0600, gitignored): which were told and which are from before, by id, when each draft was first seen, when a look first
  missed one, the day of the last notification and the day's tries. One that can't be read is set aside as `waited.json.damaged`, and then the safe side is silence: every question
  that has waited by then counts as from before again, the drafts that wait at the next look that reads the folder count as told, and nothing more is told that day.
- Code: `server/lib/waited.mjs`, `waited` in `server/lib/chat-push.mjs`, `open` in `server/lib/ask-log.mjs`, `web/src/lib/orbit/waited.js`, `web/src/orbit/useWaited.js`, the mark in
  `web/src/orbit/Waiting.jsx`, the tag in `web/public/sw.js`. Tests: `server/test/waited.test.mjs`, `web/test/orbit-waited.test.js`.

