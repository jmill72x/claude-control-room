## 186. Check this iPhone: the page measures itself ("single pane" build 30, board d7c6fd63; built 2026-12-23 over 47be1e3 with §184 and §185, not committed; server and page, so a restart and a web build, in either order: the check works once both are in)

How it works: README, "Check this iPhone". What to say to Jeff: Chat's settings, **Check this iPhone**, about a minute, one letter and one notification.

**Why.** The build notes from §160 on all list a real iPhone, iPad or Safari as not checked, and each became a request to Jeff.

**Choices**

- **It looks and never taps.** A check that pressed buttons would have to know which are safe, and be right for ever. So a button is reached (`elementFromPoint` at three points of it), not pressed, and a card or a sheet that isn't open isn't seen.
- **The guard is on `fetch` itself,** not on a list of features to switch off: a new write is refused until it is in `MAY_SEND`. The tests hold the list to two, try every write the page has, and scan the source for ways round `fetch`. The chat's EventSource is the one there is; it only reads.
- **56 checks, not 42.** The spec's number was an example. Seven are the same on each of six screens.
- **The server has its own copy of the lists and words,** held equal by a test: it may load only `speech.js` and `markdown.js` of the page's files.
- **More files than the spec names:** `check-run.js` (the steps, with no page in them, so a test can break a run off anywhere), `checkPage.js`, `deviceCheck.js` and `device-check-text.mjs`.
- **An event, not a Feed post.** Type `heads-up`, which the lead's channel already knows, so no channel release.
- **"Nobody tapped" is not finished, "Nothing came" is not right.** Only he can tell the two apart, so the card has a button for each.
- **A push the server can't send is a 409, never a 502 to 504,** because the page reads those as "the Mac mini was away".
- **The newest message has 1.5 seconds to settle.** When the line that says Jarvis is offline appears, the thread is up to 0.7 seconds late in following it. The first version called that a fault.
- **24 px is the least for a button,** the accessibility minimum and not Apple's 44: the page has rows between the two on purpose.

**Left**

- A check takes no more than a paired device's cookie, so a process that holds one can send the lead a made-up result, 6 an hour. It can only be numbers and ids, and the lead treats an event as data.
- Its 20 test notifications a day are counted in memory: a restart gives them back.
- What each iOS version throws for a failed request is measured by one real one, a redirect that the page refuses to follow. A cut connection may have other words.
- A new screen has to be added by hand.
- L2 of Ultron's review, by Jarvis's word.
- A notification tapped before the send has answered counts when the open app takes it. Should iOS load the page anew in that moment, the run ends as not finished: the page never learned which notification was its own.
- An older browser with no `navigator.locks` keeps the old behaviour: a second tab there can still end a run.
- Only words are held back on a card. A tapped Yes that did not go is still lost in a reload, as before.
- Not built, by the spec: running by itself after a build, screenshots, the look of a page.

**Ultron's review (12-23: 0 critical, 0 high, 0 medium, 8 low), closed on top of tree ff51b7d9**

- **L3** a keyboard an iPhone page couldn't measure is "Not finished", with a reason of its own, `unseen`. It was "not asked", so the title stayed fine. **L4** unsent words on an answer or a finding card hold the reload and the start (`cardWords`, `useAnswers.js`, `useFindings.js`).
- **L1** one run at a time in a browser (`check-claim.js`), and the server calls a report told only when the lead has that very report from that device, not merely its run. **L6** 5 minutes at most for a step that waits, and Done at once. **L7** no tap in a new button's first 0.7 seconds, and an early tap on the notification is remembered.
- **L5** a run that goes on after a reload changes the address only if it is a check's. **L8** an error boundary around the cover, which ends the run and with it the write block.

**To take it out:** revert the commit, restart, build. The older server reads the same files (tried), and the event's line stays in the chat as plain text. `jos-check-run` and `jos-check-last` stay in the device's storage and do nothing.

**Checked.** Web 1,205/1,205 (44 new; also in Tokyo's time zone). Server 3,840 tests (17 new), 81 failing in the sandbox, the same names as on the base. 112 deliberate breakages, 35 of them in the review's fixes: all caught by a test but one (the route's own login call), which changes nothing, since the device check asks for the login too. Headless Chrome over the real routes with invented data at 390, 820 and 1440 px, light and dark (`check-device.mjs`): a right page measures as right; 14 faults put in on purpose, each found and named, the 12-22 "Load failed" among them; a check broken off by Stop, a hidden page, a reload and a lost network; the test notification tapped, not come, passed over, refused, and opened anew; and for the review two tabs, quick taps, words on a card with a new build waiting, Done while Jarvis is told, a broken cover (`check-device-round.mjs`). The iPhone's keyboard there is a stand-in. The real `server.mjs` on a scratch port, a restart of it, and the base on the state it left (`check-real.mjs`, no push key there; run before the review's fixes, which change one line of the server's route and add one word to its list).
**Seen once:** the older web test "put off on another device" failed in one full run in five and passed in 12 runs alone; this build does not touch it.
**Not checked:** a real iPhone, iPad or Safari. That is what the first tap is for. Open until then: whether iOS raises the keyboard for the check's own box, the size of it by `visualViewport`, whether a tapped notification brings the open app back or loads it anew, and how long the walk takes over Tailscale (6 seconds here). A real push, and the live board's longer pages.

