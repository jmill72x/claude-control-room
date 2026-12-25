# New, where you are ("single pane" build 54, board 9acd3270; built 2026-12-25 on top of build 52, staged, not committed; needs Jeff's yes, a restart and a web build)

One line a day at the top of Chat about one new thing, with Show me, Not for me, a cross and Stop showing new things here. How it works is in [the README's section](../readme/new-where-you-are.md). **It lands only after Jeff's yes to a daily line in Chat.** Off for all: `NEW_HERE_ON` in `web/src/lib/orbit/new-here.js`, false, and a page build.

**Choices**

- **Over the thread, not in it.** A line that takes room at the top moves the thread, and Safari may not hold the scroll for it. So it hangs from a strip with no height, and shows only where nothing he has still to read is under it. After a long answer of Jarvis's there is no line at that opening. The next one has another chance.
- **"Still to read" is everything after the last message he wrote in Chat itself.** Stricter than the newest message alone, since several can come one after another. An answer from a card or a Shortcut shows nothing of what he read in the thread; a tap on a choice does, as it is made under that message.
- **Only as Chat opens.** A card or the answer buttons send it away, and it does not come back when they go: that is when he would be tapping there.
- **The same line all day, until a tap.** "Once a day" is one thing a day, not one look: the line may come up at a moment that doesn't suit, and it is gone from that visit at the first card or draft. Two days at most for a thing.
- **Show me is no answer.** The thing comes up on the Overview too, three at a time, for Worked, and is not said in Chat again on that device.
- **Not for me has Undo,** since it counts on every device.
- **The server says what it has on** (`live` in `lib/tried.mjs`), so a row for the ready list or the desks shows nowhere, on the Overview either, while config has them off.
- **The rows stay in one list a side.** A file for each was asked for, so that two builds never meet. The page can't read a folder at run time: it would need an index of the files, where two builds meet again, or a step in the page build that the tests don't run. Not worth it for one line a build.

**The rows.** Six new ones, so 14, and the limit is 16 (it was 8): the bell, On the desk, Desks, Names, the session's ring, Ready to start. None was a month old, so none came out; the first eight go about 2027-01-23, these six about 2027-01-25.

**Left out of the plan's list, by its own rule that a row is something he can try himself:** A tap is coming (it comes with an approval card), the day's cards by kind (a count of approval cards, seen only on an evening when Before bed has something else to say) and Answer here (its buttons come when Jarvis lists choices). In Chat's line, not on the Overview's list, also: Listen, and the two with no place to open.

**Left**

- An iPhone SE's height (568) rarely has room for the line; it then shows when the newest messages are short.
- `what-gets-opened.md` counts no tap on it. What he said of a thing is in `tried.json`; how often the line was shown is in his browsers alone.
- On the Overview the first group of three stays Check this iPhone, Find and Remind me: Try it once keeps its own order.

**Also here:** Show me on Check this iPhone opened nothing when Chat was already open (its settings opened only with the tab); they open now.

**Checked:** both suites (the server's fails on the same 81 names as the base, all of them the sandbox's), the web suite in New York and Tokyo time, 97 deliberate breakages, all caught, the page build, and a headless Chrome at 320, 390, 820 and 1440 px in light and dark: the thread's place read in every frame while the line comes, changes and goes; an approval card and the answer buttons up, before and after the line; a long answer; a draft; search; offline; a failed save; each Show me.

**Not checked:** a real iPhone or iPad (Safari's own scrolling, the sizes of a hand, VoiceOver), and the real `server.mjs` on scratch (the wiring of `live` is held by a test on its source).
