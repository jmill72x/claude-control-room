# The lead knows when somebody is here (built 2026-12-25; needs a restart, no web build)

The lead hears when an iPhone or iPad uses JarvisOS again after two hours or more, and two of his events end with a sentence on when one was last touched. How it works is in [the README's section](../readme/the-lead-knows-when-somebody-is-here.md).

**Two questions the plan left open**

- **Can the devices' record tell the Mac mini's browser from an iPhone or iPad? No.** A row holds a typed name, times and marks, never a kind. The browser's own header can't either: an iPad's calls itself a Mac. What can is the page's `jos-on` cookie, which comes with each request. A Mac's, or none, never leads to the event.
- **Which use counts? A touch.** `lastSeenAt` moves when an open page polls, and an open chat stream only says that a page is in view, so neither is read. The marks of a touch were there already, and the route that takes them hears every one, whatever the switches say.

**Lines in shared files:** `events.mjs` about 40 (a maker of its own, `back`, its three constants, a life of 15 minutes, `hereNow` at the end of two texts), `server.mjs` 8 (the import, the maker, and `here` handed to the events and to the front routes).

**Choices**

- **Source `presence`,** as for the owner's report that he came home: the page's unseen badge leaves that source out, and he should not get a badge for having opened the page. In the ledger it is `proactive-back`, a name that already counts toward nobody else's caps and that no socket source can take.
- **A doubt starts it over** instead of being passed over. Passing it over would leave "nobody for five hours" standing while somebody with a wrong clock is there.
- **After a restart it says "at least",** once two whole hours are known. Asking for both ends of a stretch would lose every one with an update in it.
- **"Was touched", not "is in use".** An event may reach the lead a quarter of an hour late, and a page doesn't always say that it was put away.
- **The sentence says that a Mac is not counted.** Without that, "no iPhone or iPad for five hours" reads as nobody there, while he may sit at the Mac.
- **Not made is not kept.** The kill switch on, the day's cap reached or a store that fails: no later try, because later it would no longer be true.
- **No third event has the sentence.** The offer of a bundle was the candidate, but it is never made between 10 PM and 7 AM.
- **One pinned test changed on purpose:** the line that makes the front routes (`front.test.mjs`) has `here` at its end.

**Left**

- A report that he came home, less than a minute after this event, waits out that minute, because both share a source.
- How the lead uses it is for his own notes. If after a week it changed nothing he did, take it out.

**Checked:** the server suite, whose 81 failures are the same names as the base's, all of them the sandbox's (sockets, programs and file rights it does not allow); this build's tests also in Tokyo and Auckland time; the web suite; 51 deliberate breakages, all caught (one only after a test was added); and the real `server.mjs` on a scratch home
with its two clocks moved on: no event after a restart inside the two hours, none while every page polled and the Mac was touched for three hours, one with the first touch on the iPad, still one after more touches on both and after another restart, a second after seven hours that says "at least", none with it switched off.

**After the review** (its words, the log line and the two orders of put away and touch): this build's tests and those of the events again, in three time zones, with the breakages for each, all caught, and the rehearsal once more.

**Not checked:** a real iPhone or iPad (above all that the app on an iPad's Home Screen says `ipad` in its cookie; if it said `mac`, there would be no event for it, and "no iPhone or iPad" would be untrue), the released channel, and the count of refused cards on the real server (the rehearsal had none; tests cover the words).

**If this has to come out:** `"here": { "off": true }` in the config and a restart, or revert the commit. It leaves no file.
