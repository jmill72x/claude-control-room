# A card's notification goes when the card is over (staged 2026-12-25; needs a restart and a web build)

Three points in one round. How the first works, and what iOS does not allow, is in [the README's section](../readme/a-cards-notification-goes-when-it-is-over.md).

1. **An approval's notification is closed once its card is over,** by JarvisOS while it is open on that device.
2. **"What went without you" gives the reason of a day's yes that a fire drill, a start of the Mac or an unexplained start ended.** It knew the night's reasons alone and said "the Mac gave no reason". Keep building's own reasons are said after a Stop as well.
3. **Buttons that come up under a finger take no tap for a second:** Turn off, Back on and Leave off above Needs you; the three under a clash in Edit text; Reload, Dismiss, Try again, Reload the page and Close where a part can't be drawn. The first six use both helpers of the approval card (`useSettled.js`: `useHeld` and `usePlace`). The others go by time alone, since what watches a card's place may be the very thing that failed. **And the Feed's line for a yes that was turned off** says what the other one still does.

**Lines in shared files:** `server/server.mjs` 3 and a comment (import, maker, route), `web/src/orbit/main.jsx` 3, `web/src/orbit/useChat.js` one import and one call. None in `chat-routes.mjs`.

**Choices**

- **The server judges, not the page.** A page knows the cards only while its Chat is open. The server has them all, also after a restart.
- **An answer on its way is not over.** If it never reaches the prompt, the card still waits. The page looks again 4 and 12 seconds after the tap.
- **A card this server doesn't know is left alone.** The run on the real server showed the need: started again, with no word of the card that waited, it called that card over because nothing seemed to wait. The channel's own list and the hooks' normally both say so, but a wrong "over" takes away the notice of a card that needs him.
- **A hash and not the card's id,** so neither the notification nor the address of the question says anything of a card.
- **A push for two cards names both.** With the newest one's name alone it would go while the other waited.

**Left**

- **A phone that isn't opened keeps the notification** until JarvisOS is next opened there. `"mutable": true` on the "New message" push alone would let the next message clear it. It has to be tried on a real iPhone first: that the message still comes, once and at once.
- A card answered at the Mac mini just before the server started again, on a device that wasn't opened in between, keeps its notification until it is swiped away.
- Notifications sent before this went live have no tag on iOS and are never closed by it.
- The number on the app's icon is as it was.
- The page's own lines above Needs you ("Updates wait for your tap again") still speak for one yes when the other stands. So does the word Jarvis gets when one ends by itself (`restart-text.mjs`).

**Checked (2026-12-25)**

- **Both suites:** server 4,850 tests, 81 failing by the same names as the base in the sandbox (sockets and ports it does not allow); page 1,760 of 1,760, and it builds.
- **Breakages, one at a time:** 39 on the server and 35 on the page for what is new, all noticed in the end; three went unnoticed at first and got a test. Those of the rounds before that still apply (86 and 47) are noticed too.
- **The real `server.mjs`** on a scratch home with an invented channel: two cards wait and neither is over; one is denied from a phone and is over within a second, it alone; no cookie, another login and a write are refused; after a restart, and a minute later, the one that waits is still not over.
- **In headless Chrome** at 390 and 820 px, light and dark: the notifications of two cards, their reminder and one with no name, beside a chat message's; none goes while its card waits or when the server can't say; those of an answered card go within seconds, and of one answered on another device when the page comes back; the others stay. Each button named above is drawn off when it comes, a tap then does nothing, and one tap after the wait counts. No page errors, nothing over the side. The earlier checks of the line and of Edit text pass as before.

**Not checked:** a real iPhone or iPad, and Safari: that iOS lists these notifications to the page with their tags, and that closing takes them off the lock screen.
