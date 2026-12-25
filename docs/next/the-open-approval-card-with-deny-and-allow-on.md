## 138. The open approval card, with Deny and Allow, on the home screen (board 4a8037e0, JarvisOS 1; built 2026-12-21 off main edb0013 with §139, one commit; a web build and a restart take it live)

**Why.** An approval card is what stops work until Jeff acts, and the home screen only
described it: its one button was "Answer in Discord". Jeff wants one place for everything.
Plan: `~/.local/state/jarvis/designs/2026-12-21-home-approval-card.md`, Part A.

**What it does.** README, "The open approval card on the Overview", has the states and
rules. In short: Needs you shows the chat's first open card between the tiles and the list,
with the Chat tab's own checks (approver mark, second tap for Allow, hash of the shown copy,
409 redraw), read by polling the status route and never by the stream.

**Where it departs from the plan, and why.**
- A card's wait is matched by the card's own time, not by counting: a card the page can only
  deny comes in `approvalWaits` as `chat: false`, so counts would show it twice. The server
  sends that time with each wait (`cardSince`), and the match leaves the list and its words
  ("Quill is waiting on an approval card (Bash, in …)") head the card.
- A card that stops being the first open one is shown closed for 3 seconds before the next
  comes up, and a new card takes no tap for 1 second (`hold` on `PermissionCard`; the Chat
  tab passes none).
- Every 5 seconds only while a card is open or a wait has `chat: true`: a prompt at a
  terminal is nothing this page can answer. A change in the waits is read at once.
- The card shows under every tile filter, and while the board is loading or can't be read.
- An answered card's wait comes back to the list after a minute if it is still there.

**Ultron's read (12-21: 1 M, 3 L), fixed here.**
- M1: the wait was matched by the nearest time within two minutes. With two prompts seconds
  apart that could put another agent's name on the card, take his prompt out of the list,
  and say "Nothing is waiting on you" for up to a minute. Now `cardSince` only, with the
  card open and after the answer. No match, or two in the same millisecond: nothing hidden,
  nobody named.
- L1: a dismissed card the server lists as open shows again (it hid the ones behind it).
- L2: the closed line says only what the page knows, and "Nothing is waiting on you" is not
  said while the server counts an open request (`stillOpen`). For those few seconds the
  list is blank, with no words of its own.
- L3: a space lost in `orbit.css`.

**Checked.** §138 and §139 together: web 534/534 in local time and in `TZ=Asia/Tokyo`
(edb0013: 501/501); server numbers in §139. Mutants: 43 of 44 on the first build (the last
one a no-op), then 31 of 31 on Ultron's fixes. oxlint clean; `vite build` to a scratch
folder. In a headless Chrome over a scratch server (the real chat routes, gate and
dashboard handler, invented data): phone and iPad widths, light and dark, Allow in two taps,
Deny, two cards, another agent's prompt beside the open card, an answer from another device, a failed check, a device with no mark, an
unpaired one, and that the Overview never asks for the stream. **Not checked:** Safari, a
real iPhone, and a live card from Claude Code.

**The headless recipe that works in the agents' sandbox:** playwright's own
`chromium_headless_shell` with `--single-process --no-zygote --in-process-gpu
--disable-gpu`; one browser per page, because closing a context ends that process.

**Go-live:** C&P, then a web build (`cd ~/Projects/claude-control-room/web && npm run
build`), then §139's restart. Between the two the server sends no `cardSince`, so an open
card counts twice and names nobody.

