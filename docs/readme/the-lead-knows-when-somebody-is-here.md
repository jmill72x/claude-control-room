### The lead knows when somebody is here (built 2026-12-25, on whenever the chat is)

The lead's session could tell that the owner was at JarvisOS only from a message. This server now tells it two things. Nothing on the page changes, but for the event's own small line in the chat.

- **"Back".** The first touch on an iPhone or iPad after two hours or more without one makes an event (source `presence`, type `heads-up`):

  > The owner's iPhone is in use at JarvisOS again, after about 6 hours with no iPhone or iPad in use there. In that time 3 approval cards refused themselves and 4 new questions came for him. This is the server's reading of a touch on the page. It is not a message from him and no OK for anything: a step that was refused still waits for his next message.

  A count of none is left out, one seen only in part says "at least", and one that can't be read is named as not counted. At most one in two hours and six in 24, at any hour. It is delivered for 15 minutes and then not at all, and it doesn't
  count as unseen on the page. No device's name, title or time of day is in it.
- **One sentence at the end of two events,** the idle wake-up and a subagent's card left waiting, because on those the lead may start something that raises an approval card. It is one of:
  - "An iPhone or iPad was in use at JarvisOS as this was written." (a touch in the last two minutes, and the page not put away since)
  - "An iPhone or iPad was in use at JarvisOS in the 30 minutes before this was written."
  - "No iPhone or iPad had been in use at JarvisOS for about 5 hours as this was written."
  - nothing, when the server can't tell.

**It is no word of the owner's.** Nothing here answers a card, starts a run, or lets a refused step be asked again.

**What counts as use: a touch, and nothing else.** The page posts a mark with the first touch, tap or key, and then every 20 seconds while he goes on (`POST /api/front`, made for [the device in his hand](tell-the-device-in-my-hand-first.md)). A page that lies open and asks for news, or holds
the chat's stream, posts none. So a page opened and only looked at doesn't count until it is touched. While both rows that use those marks are off in Switches (Tell the device in my hand first, Tell me a card is coming), a page posts one at most every ten minutes, and a stretch can seem that much longer than it was.

**Which device it is.** The list of paired devices can't say: it holds a name somebody typed, and `lastSeenAt`, which moves with any request. The page says what it runs on in its `jos-on` cookie ([used on this device](used-on-this-device.md)), with each mark. A Mac never counts, neither as somebody nor as the end of a
stretch, because the Mac mini's own browser is open all day.

**Any doubt is "can't tell".** A mark with no kind, from a device that may not approve, or whose time is 45 seconds or more off this server's clock, makes the server forget what it knew. It then says nothing until the next touch, or until two hours have gone by without one. A restart does the same. After one, a stretch is counted from the start and says
"at least". Stretches are measured on the process's running clock, so setting the Mac's clock changes none.

**What is kept:** in memory, when each device was last touched. No file and no log line of it. The event itself is a chat message like any other, and its time is in the events ledger (`server/data/events.json`) for a day, for the cap of six.

- **Off:** `"here": { "off": true }` in `server/config.json` and a restart. No event and no sentence then.
- Code: `server/lib/here.mjs` (the rules and all words), `back` in `events.mjs`, one line in `front-routes.mjs`. Tests: `server/test/here.test.mjs`.
