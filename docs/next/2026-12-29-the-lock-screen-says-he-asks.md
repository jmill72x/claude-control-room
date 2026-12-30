# The lock screen says when a message asks (single-pane build 102; built 2026-12-29, staged, not committed; needs a restart, and a web build for the second part)

What it does: `docs/readme/when-a-message-asks.md`.

**Where it differs from the plan**

- **The words are chosen as the push is made,** not as the message comes in. A push may wait 10 s for a device that has just looked, and by then
  he may have answered elsewhere, or a second message may have come. The line is true of the thread at that moment.
- **The row "Answer buttons in Chat" counts too.** With it off there are no buttons, so "choices wait" would send him looking for them.
- **A question's push begins its own minute,** also for a second question. Otherwise a run of questions would ring for each one.

**Found on the way, and fixed: a message that got no push.** A device looks, goes away, and a message comes within 10 s, so its push
waits. He looks again, sees it and leaves, and a second message comes while that first wait still runs. The wait kept the time of the
first message, found that he had looked since, and dropped both. It takes the time of the newest message now. This was so for plain messages too.

**The rest of the follow-up on the Doing lane (`docs/next/2026-12-29-the-page-stays.md`), in the same commit; page only**

- As the lane is settled, an open card that is wholly behind the pinned tabs is not in sight, so the page does not run after it.
- To leave it out of `openInSight` alone was not enough: `marksIn` came next, found that card's own buttons behind the tabs, and the
  page followed those. Both measure from below the tabs now. The other three users of `keepPlace` measure from the top of the window, as before.
- Two points of `docs/readme/a-shorter-doing.md` that stood in one line are two again.

**Checked:** `server/test/ask-push.test.mjs`, its last test the whole way over loopback servers: the lead's reply on his socket, the
push encrypted, a pretend push service, the payload opened as a device would. A row in the page's tests for the tabs and one for `sw.js`.
Broken versions of the code, each caught but one that changes nothing.

**Left**

- Not seen on a real iPhone or iPad, neither the notification nor the page.
- Whether it helps: about two weeks after it is live, compare the minutes from a question to the tap on its button in the server's log, before and
  after. If they did not move, turn it off.
- An ask for a C&P still says "New message". The rule knows how one is spelled, not whether a message asks for it or reports it.
