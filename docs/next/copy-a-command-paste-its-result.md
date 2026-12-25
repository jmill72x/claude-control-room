## 163. Copy a command, paste its result (board 5f602302, "single pane" build 12; built 2026-12-22 on `pepper/copy-commands-1222`, base 132b6cd, not committed; page only, so a web build and no restart)

How it works: README, "Copy a command, paste its result". Written from "Build 12" of the planner's sketch of 2026-12-22. §162 is another
build, made the same day.

**Found on the way, fixed**

- **A code block did not keep its tabs.** The parser turned the tabs at the start of every line into spaces, code too, so a
  copied Makefile or `<<-` heredoc would have been another text. Now a block keeps them (`raws` in `markdown.js`), also in a list.
- **A long paste into the message box was cut to 8,000 characters without a word:** the browser does that by itself. A
  paste by hand that does not fit is now refused with words.
- **A reply on a card can end in half a command** (it holds the first 4,000 characters). That block has no Copy.

**Choices**

- **Copy is under the block, not in its corner:** he passes the last line on the way to it. Left, away from the reply arrow and Send.
- **Every code block has both buttons,** a log or a table too: the page can't tell a command from other code.
- **The other spaces count as hidden** (a no-break space above all), as on an approval card. The brief named the page's
  check alone, which lets them through; in a command they look right and are not.
- **"3 lines. Pasted into a terminal, each may run on its own."** Terminals with bracketed paste wait for Enter; not all do.
- **Take it out,** since the clipboard may hold something else by then, a password for one.
- **Tapping Paste the result with the command still on the clipboard** says so, and puts nothing in.
- **With an approval card up, the box stays one line tall** after a paste, showing the result's last line, until he touches
  it, and the reply line goes above the card (for the reply arrow as well). Otherwise the tap would have moved Allow and Deny.
- **What he pastes by hand after a refusal goes in as plain text,** not in a code block.

**Left**

- A message with several commands: the reply names the message, not which command.
- A result over 8,000 characters has to be shortened by hand. A button for "only its last lines", with a line that says
  so, would be a small step if it comes up.
- A command edited by the lead between the reading and the tap is copied as it is now. "Copied" ends with the edit; nothing else says so.
- Look-alike letters (a Cyrillic a) are not marked.

**To take it out:** `tools` in `Chat.jsx` and `Outcomes.jsx`. Every block is then drawn as before.

**The put-off table** (board db7ece05): `server/test/fixtures/put-off-cases.json` and `put-off-cases.test.mjs` came with this build, as the
lead's repo has them. The brief there runs the same cases over its copy of the Not now rules.

**Checked.** Web 777/777 (14 new), also in `TZ=Asia/Tokyo`. Server 3,427 tests, 81 failing in the sandbox, the same names as at 132b6cd
there; the only change is the table's 2 tests, which pass. 69 deliberate breakages, all caught, two of them after a test was
added. Headless Chrome with a stand-in for the clipboard (the real one is never touched) and invented messages, over the real send, store,
approvals and answers, at 390, 820 and 1440 px, light and dark (`check-copy.mjs`, new, 202 checks: the exact text, the room each
button takes, a refused, missing, empty or slow clipboard, a draft kept, too long, a held Enter, an approval card up, a reply
on a card, contrast, names). It found two faults that the unit tests had passed: the block did not wrap, and the card didn't know that a
reply was cut. Then the cards' checks of before: those that fail there fail by the same names on 132b6cd.
**Not checked:** a real iPhone, iPad or Safari, so its Paste prompt, its keyboard after a paste, and the way to Termius and back.

