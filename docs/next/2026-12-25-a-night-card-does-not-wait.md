# A night card doesn't wait ("single pane" build 57, this server's and the page's half; built 2026-12-25, staged, not committed; needs a restart and a web build, and changes nothing until the channel's half is there and switched on)

At night, with nobody using JarvisOS, an approval card may refuse itself after two minutes, not fifteen. How it works is in [the README's section](../readme/a-night-card-does-not-wait.md).

## The contract with the channel

All times are whole milliseconds. "The ordinary limit" is the one the channel has now, 5 to 240 minutes, said at hello as `permHoldMs`.

**1. `POST /v1/hello`, the channel's body: one more field, optional.**

| Field | Type and range | Sent when | This server, when it is missing or bad |
|---|---|---|---|
| `awayHoldMs` | integer, whole minutes, 120000 to 900000 | only while the ordinary rule is on and the channel's second setting reads as one whole number from 2 to 15. Otherwise the field is left out | there is no short limit. The same for a value that is not under the ordinary limit, for `permHoldMs` that is no limit, and for a channel before 0.4.16 |

A setting that is missing, out of range, a link, another user's or not to be read is no setting. The hello's answer is unchanged.

**2. `POST /v1/permission-request`, this server's answer: one more field.**

| Field | Type | There when | The channel, when it is missing or not a boolean |
|---|---|---|---|
| `away` | `true` or `false` | the last hello gave a usable `awayHoldMs`; else the answer is `requestId`, `state`, `openedAt`, as today | reads it as `false` |

`true` means: it is night and nobody is here, and this server and the page now give this card the short limit, counted from its `relayedAt`. The request's body is unchanged, and nothing in it bears on `away`.

**3. A card's limit in the channel.** It is the smaller of the ordinary limit and the `awayHoldMs` **that the last answered hello carried**, and only when all of these hold; in every other case it is the ordinary limit:

- the 200 answer to this card's request said `away: true`;
- no hello was begun between sending that request and reading its answer;
- no answer for this card said anything else. A request can be posted twice around a hello; the second answer is `false`, and one is enough, in either order;
- no hello was begun since.

**So the moment the channel begins a hello, for any reason, every waiting card goes back to the ordinary limit, from its own first time.** This server does the same as it answers. That is what covers a restart of either side, a lost connection and a changed setting with one rule, and it is why the page's time stays the real one.

**4. When the setting changes,** the channel says hello again, as it does for the ordinary limit, with or without the field. The channel keeps both numbers its last answered hello carried and compares each with its setting by itself, under the one 30-second limit it has now: a change of the second alone is a reason for a hello, also when it goes away. Until then the number of the last hello holds, since that is the time the page shows. The one exception is the channel's off switch for all refusing: that ends the short limit at once, as it does the ordinary one.

**5. Restarts of the channel.** A card that is only held over one, from the file, has the ordinary limit. One that is relayed again after it, because Claude Code asks again, is a request like any other, also with its first time: rule 3 decides, by the answer to that request. The file of held cards needs no new field.

**6. The sweep, the verdict and the notice** use the card's own limit: a verdict for a short card past its two minutes becomes the Deny, as now for the ordinary one. The two clocks are used as now. The notice to the session should give the card's own minutes.

**7. `POST /v1/permission-refused`** is unchanged. `limitMs` is the limit the card really had (120000, say). The line says "because nobody was using JarvisOS" only when it is the short limit this server gave that card.

**An older half on either side:** a channel that sends no `awayHoldMs` gets today's answer. A server before this build ignores `awayHoldMs` and sends no `away`: the ordinary limit.

## Choices

- **Every hello ends the short time,** not only one after a restart. Keeping it over a hello would need both sides to agree on what the other still knows. It costs a card the ordinary wait when a hello falls inside its two minutes.
- **The last minute stays.** With two minutes there is one to answer in, since an answer has to arrive before the refusal does. The words give both times.
- **One question a card, as it opens.** Somebody who comes back finds the time that was said; nothing moves under his finger.
- **A card this server got more than ten seconds after the channel had it is never short:** part of its two minutes is gone, maybe all.
- **An answer that didn't get out** (the connection closed first) puts the card back to the ordinary limit here.
- **Stricter than the night's reminders** (`ownerSeen`), which take a failed look for "not seen". Here that would shorten a card.
- **31 minutes up and a steady clock.** When a Chat tab closed isn't on file, so a server that has just started can't know. The times on file mean nothing across a clock that was set: `look` compares the wall clock with one that nobody sets, each minute.
- **On file a waiting card has the ordinary window** (`permissions.json`), so a restart brings it back with that.
- **"Nobody was using JarvisOS when this came",** not "nobody has it open": whoever reads it has it open.
- **None is dropped unsaid.** At two minutes a card, a night can hold more than the 50 the line lists. The newest 50 are listed and the rest counted, with the first time of all; all of them stay on file (`refused-cards.json`, `older` in `server/lib/refused-cards.mjs`). A tap ends the counted ones only while they are exactly those the page counted, by a hash of their ids and times; else they are listed next. Past 5,000 the server takes no more: the log names the first one it did not take, and the page says nothing of it. The channel then keeps the words it could not deliver, 50 of them for 12 hours, and drops any more without a line; those cards are refused all the same, but not told of here. That is about a week of short cards without a break and without a tap. The bound of 50 dropped the oldest silently before, with an ordinary limit too: that is the one thing that is different with a channel that has no second number.
- **Ask me again names ten.** With more than that, and short cards among them or more than 50, the page and the message to the lead say that the older ones are only counted.
- **A short card rings a device once an hour at most,** however many come (`SHORT_REPEAT_MS` in `server/lib/chat-push.mjs`). Any other card rings as if there were none. When one last rang is not on file, so in a server's first hour none of them rings. One that didn't ring and goes back to the ordinary limit rings then, unless it is in its last minute here: that one can't be answered on the page any more, and rings only with its reminders. One that did ring and goes back gets no re-send, since that ended while it was short, but does get its reminders. A short card gets no reminder and no re-send, and its wait raises no "session waiting" alert on the devices.
- **A card counts as short for all that until two minutes after the time it refuses itself** (`SHORT_OVER_MS`), by the wall clock or by one that nobody sets, whichever says so first. A channel that died with the prompt still standing never says what became of it, and that wait needs its reminders like any other.
- **The phone he counts, with its notifications gone, is a doubt** (Count this iPhone, or `push.countedDevices`): a subscription can end by itself. No card is short until it has them again or is no longer counted.
- **A clock that was set is logged only while the channel offers the second number.** It counts either way.
- **No switch in Switches and no row in Try it once.** The channel's setting is the switch, and there is nothing to try by hand.

## Known limits

- **A phone or an iPad with its notifications off isn't seen,** unless it is the one he counts. It can't be told from a page on the Mac mini. With another device that does take them, unused, a card may then be short while he is there. It is refused sooner, never answered, and Ask me again is there.
- **An open Chat tab on a device that takes notifications counts as somebody for as long as its connection is up,** a Mac's too: the ordinary limit then.
- **Words he typed in the terminal, in Discord or through a Shortcut** don't count as being here.
- **A hello in the last minute of a short card:** the card has the ordinary limit again and the page says that time, but it stays "Too late to answer here", as any card past its window does. The terminal still takes the answer.
- **A restart of this server in the last minute of a short card:** the card is past its window, so it isn't on file and the page has no card for it afterwards, though the channel then holds it for the ordinary time, up to 13 minutes more. The terminal still takes the answer, and its line comes if it refuses itself. The same is true of any card today, for its one last minute.
- **The hour is made for two minutes.** With a second limit of more than three, the backup ping of another program, which looks at a card that is three minutes old, knows nothing of the hour. With one of six or more, the "session waiting" alert can come in the card's last minute.
- **Between the channel's hello and this server's answer to it** the two can differ, for as long as that takes.

## Left

- The channel's half, and a run of both together. Checked here with an invented channel only.
- The setting, which the owner makes himself after his yes.
