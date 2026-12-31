### When a message asks him something, the lock screen says so (single-pane build 102; built 2026-12-29)

When the lead's message has answer buttons (see [Answer here](answer-here.md)), its notification reads "Asks you: three choices wait in
Chat" in place of "New message". The title stays "Jarvis", and a tap opens the Chat. The list of builds that are ready to land has words of
its own: [when builds wait to land](when-landings-wait.md).

- **Five fixed lines,** from two choices to six (`ASK_BODIES` in `server/lib/ask-push.mjs`). The number of choices is all that is
  taken from the message: no word of it, and no letter. `payloadFor` in `server/lib/chat-push.mjs` lets nothing else through.
- **When:** as the push is made, the newest thing said in the Chat is the lead's own, the rule for the buttons finds choices in it
  (`server/lib/choice-rule.mjs`), and "Answer buttons in Chat" is on in Switches. Anything else says "New message", as before: a
  routine's post, an answer the owner gave meanwhile, any doubt of the rule, any fault. So does a question without (a), (b), (c), and one that
  asks for a C&P.
- **To whom and when it goes** is as for any chat message: not to a device that is looking, or was in the last 10 s.
- **The minute:** a device gets one chat push a minute while it stays away. A question goes once inside a minute that a "New message"
  began, so that a report just before it does not swallow it, and begins a minute of its own. After a question nothing more goes in its minute, not even
  a second question.
- **What stays on the lock screen may be old.** An edit pushes nothing, so a message that is changed keeps its first words there. So
  does a question that a later message overtook inside its minute.
- **A push nobody opened,** when it is sent again, has its own words ("A message from Jarvis is still unread").
- **An iPhone before iOS 18.4** and other browsers show it through `sw.js`, which files it as a chat message: it takes the place of a "New
  message" still there, without a second sound.
- **To turn it off:** `ASKS_ON = false` in `server/lib/ask-push.mjs`, and restart the server. The minute is then as it was, too.
