### The lead knows when somebody is here (built 2026-12-25, on whenever the chat is)

The lead's session could tell that the owner was at JarvisOS only from a message. This server now tells it two things. Nothing on the page changes, but for the event's own small line in the chat.

- **"Back".** The first touch on an iPhone or iPad after two hours or more without one makes an event (source `presence`, type `heads-up`):

  > The owner's iPhone was touched at JarvisOS again, after about 6 hours without a touch there on an iPhone or iPad. This is the server's reading, not a message from him and no OK for anything: a step that was refused still waits for his next message. In that time 3 approval cards refused themselves, as far as the server knows. 4 new questions are open for him.

  What it is not comes second, since several events told in one line may be cut at the end. "As far as the server knows": one he may have answered is not counted, and makes it "at least". The questions are those of that time that are still open and not put off. A count of none is left out, one seen only in part says "at least", and one that isn't known is named as not counted. At most one in two hours and six in 24, at any hour. It is delivered for 15 minutes and then not at all, and it doesn't
  count as unseen on the page. No device's name, title or time of day is in it.
- **One sentence at the end of two events,** the idle wake-up and a subagent's card left waiting, because on those the lead may start something that raises an approval card. It is one of:
  - "An iPhone or iPad was touched at JarvisOS in the two minutes before this was written." Not when that page is known to have been put away since; then it is the next one.
  - "An iPhone or iPad was touched at JarvisOS in the 30 minutes before this was written."
  - "No iPhone or iPad had been touched at JarvisOS for about 5 hours as this was written (a Mac is not counted, so he may be there)."
  - nothing, when the server can't tell.

**It is no word of the owner's.** Nothing here answers a card, starts a run, or lets a refused step be asked again.

**What counts as use: a touch, and nothing else.** The page posts a mark with the first touch, tap or key, and then every 20 seconds while he goes on (`POST /api/front`, made for [the device in his hand](tell-the-device-in-my-hand-first.md)). A page that lies open and asks for news, or holds
the chat's stream, posts none. So a page opened and only looked at doesn't count until it is touched. While both rows that use those marks are off in Switches (Tell the device in my hand first, Tell me a card is coming), a page posts one at most every ten minutes, and a stretch can seem that much longer than it was. It then doesn't say either that it was put away.

**Which device it is.** The list of paired devices can't say: it holds a name somebody typed, and `lastSeenAt`, which moves with any request. The page says what it runs on in its `jos-on` cookie ([used on this device](used-on-this-device.md)), with each mark. A Mac never counts, neither as somebody nor as the end of a
stretch, because the Mac mini's own browser is open all day.

**Any doubt is "can't tell".** A mark with no kind, from a device that may not approve, or whose time is 45 seconds or more off this server's clock, makes the server forget what it knew. It then says nothing until the next touch, or until two hours have gone by without one. A restart does the same. After one, a stretch is counted from the start and says
"at least". Stretches are measured on the process's running clock, so setting the Mac's clock changes none.

**What is kept of it, all of it:**

- in memory, when each device was last touched and put away;
- the event, as a message in the chat's own store, kept as long as any other;
- the sentence, in the same store, inside each idle wake-up and each event of a card left waiting;
- the event's time in the events ledger (`server/data/events.json`), for a day, for the cap of six.

There is no file of its own, and the log has no line of it, but for an event that could not be made (with an error's code alone).

- **Off:** `"here": { "off": true }` in `server/config.json` and a restart. No event and no sentence then.
- Code: `server/lib/here.mjs` (the rules and all words), `back` in `events.mjs`, one line in `front-routes.mjs`. Tests: `server/test/here.test.mjs`.
