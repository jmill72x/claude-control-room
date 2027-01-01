### Before bed (built 2026-12-22, on whenever the chat is)

From 8 PM to 2 AM one folded line stands at the top of the Overview when something could stop the night's
work: "Before bed: Jarvis is waiting on your OK, and 2 more things." A tap unfolds it, one row a thing, and each row
opens its place. It decides nothing, sends nothing and alerts nobody. The hours are `BED` in `web/src/lib/orbit/before-bed.js`, by the
device's clock: from three hours before the reminders' quiet hours start to three hours into them.

| Row, in this order | Shown when | Opens |
|---|---|---|
| ... is offline | the lead is down, by the same alert as the restart card at the top. Not said when that couldn't be read: the approval cards come with the same read, and say so | the restart card |
| ... is waiting on your OK | an approval card waits (the lead's own first, then the oldest). Says where to answer one that has no card here, and what the quiet hours do to its reminder (`approvalReminders.night`), or, for one that refuses itself, when it does and that nothing in it runs then | the card, or the Alerts |
| the session's stop | the session is at the percent where JarvisOS asks for no new build, or reaches it more than ten minutes before its reset **at the last hour's pace** (above). No pace to go by: nothing | Usage |
| Everything marked next waits on you | every open item with a `next` mark asks him something he hasn't answered | the first one's card |
| This iPhone gets no notifications | they are off or blocked here, the page is a browser tab where only the home-screen app can have them, or the server has none set up. Not asked on a Mac | the chat's settings |
| Yours tomorrow | an open question or task of his is due the day the night ends on; after midnight it says today | its card, or Due soon |

- **It never says that all is well.** No line means only that nothing was found. A check that couldn't be made is named, "Couldn't check the
  session limit", after half a minute with no answer; until then the line waits, so it is said once. A read that fails later keeps the last answer until that is five minutes
  old, so one lost read says nothing.
- **The cross closes it for that night on that device** (`jos.bed.closed` in the browser's storage; a night runs over midnight). An approval card that comes
  after that brings it back, and it goes again once that card is answered. Nothing else brings it back. A card is known by its own time; its prompt's
  time counts only up to that card, or to ten seconds after the tap when it had none yet.
- **What he put off with Not now** is not brought up: an item put off is neither due nor the only thing marked next.
- **Not said: that nothing is marked next.** The lead starts work that carries no mark too, so that stops nothing. Nor the weekly limit, nor that the
  wake-up is switched off: neither can be put right in the evening from here, and Up next says both.
- **Which comes first:** Stepping out's button, then Before bed (what can still be put right), then Since you were last here (what is over), each one folded
  line; then Needs you, with This device first in it, and This morning under it.
- **The day's cards** stand under the rows, once the line is unfolded: who asked and for what, how they ended and how long runs stood ([its own section](the-days-cards-by-who-and-what.md)). For a day the server has no such figures for it is the count by kind (since §205): "17 cards today: 9 landings, 5 agent starts, 3 that couldn't be told." After midnight it says "yesterday", for the day the night began on. It is a count and no row: it opens nothing, and it never brings Before bed up by itself, so a night with nothing found shows no count either. No count for that day, or a dashboard read over three minutes old, shows none (`asksLine`, `countLine`; the server's part is `cardCount` in `/api/dashboard`, under "Cards that say what they are").
- **A device that isn't paired** sees nothing of it. The server's part is `night` in `builds` (`server/lib/build-room.mjs`): the reminders' setting and the quiet hours. An
  older server has none, and the line then says that it couldn't check the session limit.
- Code: `web/src/orbit/BeforeBed.jsx`, `useBeforeBed.js`, `Strip.jsx` (the folded line, shared with Since). Tests: `web/test/orbit-before-bed.test.js`,
  `server/test/build-room.test.mjs`, `server/test/session-heading.test.mjs`.

