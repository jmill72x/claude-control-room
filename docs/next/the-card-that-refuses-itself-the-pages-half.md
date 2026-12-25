## 180. The card that refuses itself, the page's half ("single pane" build 26; built 2026-12-23 on `pepper/card-refused-1223`, base 0662af8, not committed; server and page, so a restart and a web build, in either order; does nothing until channel 0.4.16 runs with its rule on)

How it works: README, "A card that refuses itself". The refusal itself is the channel's (jarvis repo, 0.4.16).

**Order.** This may land first. Then the channel's release, a restart of the lead's session, and the owner's yes to the minutes. A channel with the rule on over a server from before this works too, but the page says nothing of it: the card ends as expired.

**Choices**

- **"Refused itself" is said only on the channel's word for that card,** its id and its time. A card past its time with no word is "too late to answer here".
- **"Nothing in it ran" waits for the transcripts.** The channel reports cards answered at the terminal as well, so until they bear it out the line ends "unless you had already answered it at the Mac mini", also for a card he tapped too late. A call seen open 15 seconds or more after the refusal is never borne out (Ultron's M1).
- **The channel's word ends the card, not the prompt's wait.** That ends with the call. A Deny that Claude Code didn't take would else leave a prompt waiting with nothing on the page (Ultron's M2). What an open call is, running or waiting, the transcripts can't tell, so the words name both.
- **Where the next card stands in for one that could still be answered on that device,** it waits three seconds, as after any card that closes (L3).
- **The page's window ends one minute before the limit,** so no tap can be taken here and lose the race to the refusal. A tap that is being written as the word arrives is refused with a 409; the channel gets its 200.
- **No push at the refusal.** The reminder at 10 minutes has said when; a second ring would come when nothing is left to do.
- **Not in the Needs you count,** but "nothing waits on you" is not said while the line stands.
- **Ask me again is a chat message with `ref: { type: 'refused' }`.** A server from before this hands it over as "about something that can't be told", which approves nothing.
- **The buttons take no tap for a second** when the line comes or changes: it can land where Allow stood.

**Left**

- A card allowed at the terminal whose call ends by itself after the refusal, and before the first pass that looks (15 seconds or more after it), can be called "Nothing in it ran" although it did. The end of it: read the call's result for the channel's Deny words.
- A call allowed at the terminal that runs on past the refusal brings its wait back, with its reminders, though nothing waits: as for any card answered there. The words say that it may be running.
- Ultron's L2, L4, L5 and L7 (tree 722215f5) are open: a page from before this build draws a refused card with buttons that all answer 409; a card past its window stays unanswerable here when the limit is lengthened; device clocks that are minutes off; a failed write of a tapped line.
- When the rule is switched on, cards answered at the terminal before a restart of this server, which it no longer knows, can each get an "unless" line.
- A card wrongly taken for answered elsewhere, and then refused, gets no line. The channel tells the lead all the same.
- With the rule switched off while this server is down, a card opened before keeps the shorter window here. The terminal still takes the answer.
- The offline page and This morning do not say it.
- Found on the way, in the channel (0.4.15 too, not this build's): a request that comes in the milliseconds around its hello is relayed twice, and the card then says it can only be answered at the terminal.

**Checked.** Server 3,745 tests (42 new), 81 failing in the sandbox, the same names as on 0662af8 there (3,703). Web 1,094/1,094 (16 new), in `America/New_York` and `Asia/Tokyo`; the new server tests in both too. Deliberate breakages: server 52, 51 caught, the last without effect (another check stands before it); web 26, all caught.
The real `server.mjs` on a scratch home, port and sockets with a pretend channel (`real.mjs`): with 0.4.15 the same answers, field for field, as 0662af8; with 0.4.16 a tap 1.5 s before the end, taps after it from two devices, two cards, the rule off and on with a card open, the server down at the refusal, a repeated call, Ask me again from two devices at once.
The same server with **the real channel 0.4.16** as staged, its limit at 5 minutes: an Allow in time reaches the prompt; one in the last minute is not taken; with the server down the prompt gets Deny at 5 minutes and nothing else; back up, the server is told and has the one line; Ask me again reaches the session; the off file takes the words off an open card with no restart (`pair-refused.mjs`).
Channel 0.4.15 and 0.4.16's own end-to-end suite over this server and over 0662af8: 25 of 26 on each, the same one failing (18).
Headless Chrome with invented data at 390, 820 and 1440 px, light and dark (`check-refused.mjs` 78 checks, `check-refused-views-bed.mjs` and `-out.mjs` 108): the card with no rule is the same, letter for letter and as tall, on the old and the new page over the old and the new server; the line, a reload, two devices, a phone asleep through the end, Chat, Before bed and Stepping out with the rule on and off. The checks of Before bed and of After Allow pass whole; those of Stepping out (`check-out.mjs`, by then changed for §179's page) give the same as on 0662af8, line for line: ten fail in `hold`, `count` and `gone`, and it stops in `count` and again in `late`, so its cases after that did not run.
**The fix round** (`pepper/refused-fix-1223`, base a89d9c7, for Ultron's M1, M2, L1, L3 and L6): server 3,774 tests (5 new), 81 failing in the sandbox, the same names as on a89d9c7 there (3,769); web 1,138/1,138 (2 new). Run over a89d9c7's own code, 9 of the new and changed server tests and 4 of the page's fail, some for each fix. Headless Chrome, 390, 820 and 1440 px, light and dark, the lead's own call and an agent's, over the real store and waits (`check-refused-wait.mjs`): the refusal on its way, the wait back after 90 seconds, Chat, and the call's end. Not run for this round: breakages one by one, a second time zone, the real channel.
**Not checked:** all of it on top of 791b4e5 or beside §179 and §181 (the changed lines don't meet; the suites were not run together); a real iPhone, iPad or Safari; Claude Code closing its own prompt on the channel's Deny (the channel's half); a real answer of the lead's to Ask me again; a night with it on.

