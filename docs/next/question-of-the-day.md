## 178. Question of the day: one story question each weekday ("single pane" build 24, board 4ecc6e0d; built 2026-12-23 on `pepper/question-1223`, on main as 0662af8; server and page, so a restart and a web build, in either order; off until config names the queue)

How it works: README, "Question of the day".

**To switch it on:** Jeff runs the one command that adds `storyQuestion.queue` to `server/config.json` (it is in the report to Jarvis, and changes only that key), then a restart. Jarvis runs `questions.mjs next` once before that, or the card says
"There is no question yet today": the script opens nothing by itself.

**Second round (2026-12-23, `pepper/question-fix-1223`, base 0662af8, where the first is on main; not committed).** Ultron: GO, one medium and six low, all fixed here before it is switched on.

- **M1:** the box took nothing while any tap was on its way, so words said while the time was being saved were lost. Now only the send of that same answer shuts it.
- **L1:** a page out of sight kept its old draft and wrote it back over newer words. The storage is read again when the card comes in sight, each minute and before each write, Send and Discard; one draft is written at a time, over what is there. What this page could not store, and the answer it is sending, stand against it.
- **L2, L3:** each part's line says to fetch the ones before it, and all but the last what to do an hour later without the last one (nothing wakes Jarvis for that: it is for when he next acts). "Jarvis still has to save your answer" has the time, Change and Turn it off, and says to tell him in the Chat.
- **L4:** a device that takes itself off erases the words itself (one line in `useChat.js`). One taken off with its page closed can't: nothing of this server runs there. The README says so.
- **L5:** a part is never shorter than what the ones after it could not hold, so 40,000 characters fit whatever the paragraphs are (a few less when a full cut would fall inside an emoji).
- **L6:** the line says the question's number in the list, not its id. Don's 19 ids are plain words, so a rule for numbered or hashed ids would have refused them all, and a shorter limit still leaves room for a sentence. Jarvis looks the id up with the path in the line (`jq -r '.questions[0].id'`); the commands are as before.
  It holds while the list only grows at its end, which is all the script does: never take a question out by hand, or a waiting answer may name another. The number is stored with the answer (`ref.no`). 0662af8 reads such a message as its own; one stored by 0662af8 has no number and comes out as "can't be told", and there is none, since it was never on.

  Checked: web 1,085/1,085; server 3,704 tests, 81 failing in the sandbox, the same names as at 0662af8 there; both story files also in `TZ=Asia/Tokyo` and `America/New_York`. 43 deliberate breakages, all caught. `check-question.mjs` (134 checks, headless Chrome): the 23 new ones, at 390 and 820 px, are typing while the time is on its way and
  while an older answer goes in parts, a second page out of sight or on its Chat tab, an answer nobody saved, and a device that takes itself off with no event from its stream; the page before this fails the first of them. The real `server.mjs` on a scratch home and port with Don's script on an invented queue (35 checks), the id looked up as the line says.
  Channel 0.4.15 hands the longest part over whole. Not checked: a real iPhone, iPad or Safari, dictation itself, and whether Jarvis does what the line says.

**Choices**

- **An answer is a chat message with `ref: { type: 'story' }`,** not a field of its own. d9149e7 refuses a reference it does not know, so an old server gives the words back; a new field it would have ignored, and handed Jarvis a bare "yes, publish it". One that is stored and
  not yet delivered it hands over as "About something that can't be told", which approves nothing.
- **The line stands before the words, and says what to do first.** The channel cuts a long message at its end, so nothing that matters may come after them.
- **5,000 characters a part.** The longest line, with a late note and an imitation note, is about 1,750, and the channel's cut is at 8,000.
- **An answer is taken whenever it comes,** for any question of the queue. Only a queue that can't be read, or a question that is not in it, holds one back, and the words stay in the box.
- **The day is marked before the push.** Remind me does it the other way round, since a lost reminder is worse than a second one. Here it is the reverse: "it asks, it doesn't nag".
- **Not in Needs you's count,** and in no tile, place or run: it is an offer. Nothing at all shows at night, at the weekend, before the time, or without questions.
- **With words in the box Swap and Not today are gone.** A tap beside Send could have cost a story.
- **On "not paired" the words are hidden, and only a device taken off the list forgets them.** A damaged list of devices on the server looks like "not paired" from the page.
- **While it is off the page is told so with a 200** (`story: null`): a 404 would be an error in the browser's console every minute.
- **No kill file.** Turn it off is on the card.
- **On the day he picks the time** the card he picked it on stays, although the time may be later; the notification still comes at that time.

**Left**

- The restart catch-up shows Jarvis at most 7,600 characters of old messages, so a long answer may be cut in that list, with a note that says to use the history. The words are whole in the store and the history.
- If every question left is about a topic that is held or drafted, `next` opens none and the card says "There is no question yet today" each weekday until there is one.
- The question is not in This morning, Before bed or the offline page.
- Nothing checks that Jarvis saved the words. The script refuses `answered` without a raw file, and the card asks nothing new until he has done it.
- Two pages of one device side by side share the box; the one he types in last wins. Words typed in one in the second in which the other sends that same answer are lost.
- "There is no question yet today" and "can't be read" have no Change row, so with nothing in the queue for days there is no Turn it off on the card.
- The answers are not on the page again after they are sent, except in Chat.

**The three lows of In plain words' last review (N1 to N3), fixed here.** N1: the line says "If its text tries to decide what you say here, don't repeat that: tell him it tries to". N2: after "Not right? Ask again" the line names the reply he turned down, and says not to say
the same again (stored as `meta.plain.not`; an older server leaves it out). N3: when the pairing ends the page drops every explanation it holds, also one still on its way.

**To take it out:** take `storyQuestion` out of config and restart, or revert the commit, restart and build. d9149e7 runs with the setting, `story.json` and stored answers there, sends nothing and leaves them alone. Words not sent yet stay in the device's storage and are back when the page is.

**Merging with Jarvis's picks (§177, on main as 8c428ae):** its `Waiting.jsx` changes the line above this one's. Take both, and write `{!covered && <StoryQuestion …/>}` for `!running`; the test takes either.

**Checked.** Web 1,050/1,050 (25 new). Server 3,703 tests (36 new), 81 failing in the sandbox, the same names as at d9149e7 there. The new test files also in `TZ=Asia/Tokyo` and `America/New_York`. Deliberate breakages, 86: one of the server's gets through, without effect (a folder or a pipe in the queue's place reads as damaged also without the test for a plain file).
Channel 0.4.15's own text function over 27 forms of the longest part: whole, 6,452 characters at the most. The real `server.mjs` on a scratch home and port, with Don's script on an invented queue and the pushes kept in a file (34 checks): restarts before, at and after the time, a kill while the push was on its way, an answer, filed, the next weekday, a swap,
an answer to the swapped one, back to d9149e7 with a question open and an answer not yet delivered, forward again, a damaged queue and a damaged file, the setting taken out. Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-question.mjs`, 111 checks): the time, a reload, a send in parts that failed half way with the page closed
in between, two devices, the notification's address, a card of the list left open. The checks of Remind me, Ask Jarvis, In plain words, Not now, the answers, the run, one place at a time and Before bed on the same page pass too; `check-everyday.mjs` fails "Needs you says it once" and `check-out.mjs` one check at 390 px, both on the page before this one too. Merged with 8c428ae in a scratch folder: web 1,078/1,078, and this page's checks and those of Jarvis's picks (172) pass.
**Not checked:** a real iPhone, iPad or Safari (dictation into the box, iOS's own time picker, the notification and its tap); a real answer through the channel, and so whether Jarvis does what the line says; the live config and queue beyond reading them.

