# Still open (built 2026-12-25; it needs a web build to go live, and no restart)

A question of Jarvis's in Chat went out of sight as soon as he wrote one more message, and could wait there for hours. Now a row above the composer leads back to it. How it works is in [the README's section](../readme/still-open.md).

**Choices**

- **No words of the message.** The first two versions quoted the question, the second with many rules for when it could not be told. A short row can't quote safely: an abbreviation looks like the end of a sentence, a second question or the one who asked gets lost, and a phone cuts the end off. What the owner types
  in Chat counts as his answer. So the row says when, and Show goes there.
- **One rule for what asks,** `asks` in `chat-turn.js`, for the last message and for the row; the row adds choices with answer buttons, which have a turn of their own while they are the last message. A narrower one, the last paragraph alone and nothing in quotation marks, took nearly the same messages out of real replies, and with two rules the row could point to an older question than the newest one.
- **Two hours, then side by side.** The question of the day has no other place, so an unanswered question could cost it the day. The line does not go then: the question is still open. The two stand in different places, one at the end of the thread and one over the message box.
- **After the refused cards, before the rest.** The line about refused cards ends with one tap; a question may stay open for the day. So that one first, and this one the moment it is answered.
- **A tap elsewhere is no answer.** Ask me again, In plain words on a board item, an answer on a card and an answer to the question of the day come into the thread as the owner's messages. If those closed the question, a tap on something else would hide it.
- **"On the board" instead of "more".** The question in Chat may be one of the board's asks as well, and the page can't tell, so the second row says where its count comes from.
- **The second row only under a question.** Alone it would stand for as long as the asks do, and hold back all that waits behind it.
- **The end of a long message.** The jump that Find uses puts the middle of a message in the middle of the screen. The lead ends a message with his question, so of one taller than its place the end is shown.

**With it, from the review of the closed cards**

- A refused card whose call turns out to be open moves down among the others. The waiting card's place and the buttons' first second now follow that change too.
- The thread does not say that a card refused itself, and the README says so now. The page knows it only while the line about it stands; to have it on the row for good, the server would have to write it on the message.

**If this has to come out:** `STILL_OPEN_ON = false` in `web/src/lib/orbit/still-open.js` and a web build.

**Checked.** The web suite, in New York and in Tokyo time; the build does not touch the server. Every deliberate breakage, in the code and on the drawn page, is caught. A headless Chrome over the real chat, cards,
question and board routes at 390 and 820 px, light and dark: a long and a short question, one with more under it, the first second, Show, a card that comes and takes its tap, a refused card and Ask me again, the second Show, the cross with a reload and a second device, a new question, a photo from a Shortcut,
the line two hours old beside the question of the day and beside the new thing, an answer to the question of the day, and one to Jarvis.
**Not checked:** a real iPhone or iPad, Safari's engine, VoiceOver, the line with the keyboard open, a drawn page on which a refused card turns out open beside a waiting one, the moment at which the two hours end on an open page, and a question high up in a message taller than the screen: Show goes to the end of that one.
