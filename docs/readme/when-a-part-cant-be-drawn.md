### When a part can't be drawn

One thing that the page can't draw takes nothing else with it. Each part has a net under it (`web/src/orbit/Net.jsx`, a React error boundary; what is said is in `web/src/lib/orbit/net.js`), which catches a failure while the part is drawn and one in an effect after it.

| What fails | What stands there instead |
|---|---|
| A name in a text (an item's number, a paper) | The number or the path, as it was written |
| A message's, a brief's or a board card's words, or a text in a post | The whole text as it was written, and "Shown as it was written: this page couldn't lay it out." |
| A whole message or a whole post | The same, with who wrote it, a post's title and the names of a message's files, and what its own line said of it: "Not sent." on a message of his that did not go, "Not delivered" on an event or a stop, when a late one was written, and that a Shortcut sent it. Anything in the thread that is not a message (an event, a request, a stop) is called "JarvisOS notice" and is no bubble, so words from outside never look like Jarvis's own |
| In plain words, on a card of the Board | Jarvis's words as they were written, under the same heading, with their time and whether the item changed since. Before there are any, "This part couldn't be drawn." |
| What an approval card asks | See below |
| A Face ID request | A line that says something waits, and what to do |
| The choices under a message | The message, without them |
| The question of the day at the end of the Chat | The question as it was written and a line that it can't be answered here, with no button. Words he wrote for it stay on the device |
| The question over the message box while he answers | The question, that his words are the answer to it, why it can't go or what became of a send, and the button that puts it back. The box and Send work as ever |
| The ask whom an OK is for | "Nothing was sent.", and what to do. Send stays off until he changes the words |
| The line about a new thing in Chat | Nothing: no card and no message waits on it |
| A sheet over the page (Find, an item, a paper) | A line at the foot with Close; the next one opens |
| One alert at the top | "One alert couldn't be drawn." in its place, until it goes. The others stand beside it, with their buttons. A form to acknowledge one that can't be drawn leaves a Cancel, which brings its Acknowledge back |
| A line at the top (all the alerts, the Now chip) | "This part couldn't be drawn.", until another alert comes or one goes, or the chip has other things to say |
| A whole tab, a desk, the desk screen | Its name and "couldn't be drawn", with Try again and Reload. The tabs work, and so do its approval cards, which are drawn there by themselves (`SpareCards.jsx`) |

What is left over (the rest of the header, and what `OrbitApp.jsx` itself works out) still falls to the page's last boundary, `ErrorBoundary.jsx`.

**An approval card** falls in steps, and Allow is there only while what the card asks is on the page:

1. Its first lines (what kind of request it is) may fail alone: a line says so, and the request is laid out as ever.
2. What it asks can't be laid out: every part is shown as it was sent, the tool, the exact command, the request, Jarvis's summary, why, and the notes. `cardWritten` compares that with what a verdict is given for (`shownInput`, the text whose hash goes with the tap) and fails when a part is missing. Tabs, line breaks and extra spaces in the exact command are not marked one by one, so a line says that they are there and how many lines it has. Nothing here uses the code that lays the command out, which may be what failed. Allow and Deny are under it, with the same waits; both also wait a second after the change.
3. Even that fails: the card says that it can't show the request, and has Deny alone.
4. The card itself fails, its buttons' waits with it: it shows the request if it can, and has no button that answers. It says that the card is over only when nothing can still wait at the Mac mini, and what became of a tap that was already sent; Dismiss is not there while that tap has no answer.

A card that fell is drawn anew, without a reload, when the request changes or another comes (`cardReset`), and then holds its buttons for a second like any new card. On a failed tab each card has a net of its own for the same reason.

The words themselves tell the card that they are drawn, and take it back when they go. So a new way to fail has no Allow either, unless somebody gives it one.

**The question of the day** has a second text in the message box, so what `Chat.jsx` works out for it is tried too (`tried` in `web/src/orbit/faults.js`), each with an answer that asks for nothing. When it can't be worked out how his answer stands, his words stay in the box and more can be typed, and Send is off: they can't go to Jarvis as a message by mistake. Where the device could not store his words (its storage is full, say), nothing says that they are kept: the row says that they are on this page only and to send them before a reload (to copy them, while the question is off on the server and they can't be sent), the box tells him so too, and the row that can't be drawn has the words in it, to be copied.

**How a fault is told.** One line in the console for each kind of thing, in fixed words with the error's class ("JarvisOS couldn't draw a message in Chat (TypeError)."), never a text and never the error's own message, which may quote one. Each also counts as a script error in [Check this iPhone](check-this-iphone.md), and the page [reports it by itself](the-page-says-when-it-broke.md), which is how Jarvis hears of it. A part that is drawn anew and fails again is reported again only when the report would say something else: another class, or another message's number. A report holds no words, so two alerts that fail with the same class are one fault to it. In a development build React's own report shows as well.

To add a part: put `<Net kind="…" fallback={…}>` around a component of its own (a net does not catch what fails in the component that draws the net), and add the kind to `KINDS` and to `PARTS` in `server/lib/page-broke-text.mjs`.
