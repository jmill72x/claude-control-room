### A card's notification goes when the card is over (built 2026-12-25)

An approval's notification stayed on the lock screen after the card was answered, and went on saying that it needed an answer. Now JarvisOS closes it once the card is over: answered on any device or at the Mac mini, refused by itself, or gone with its session. One whose card still waits is never closed. The words of a notification are as they were. The notification of a list of builds goes the same way: [when builds wait to land](when-landings-wait.md).

**What an iPhone or iPad really does.** This is read from WebKit's source and bug reports in December 2026 and is not yet tried on a real one:

| | |
|---|---|
| Works | JarvisOS, while it is open on that device, can list its own notifications and close them. That takes the lock screen's and Notification Center's away. By one report `close()` works since about iOS 18 and did nothing in 17.5 |
| Does not work | **Clearing it on a phone where JarvisOS isn't open.** A push must show a notification, so none can only take one away. A card answered on the iPad stays on the iPhone's lock screen until JarvisOS is next opened there |
| Does not work | Clearing it as part of the next push. iOS 18.4 and later shows these pushes by itself and runs no code of ours. It would with `"mutable": true` in the push, but then each such push waits on the service worker first. That is not built: it needs a try on a real phone |
| Does not work | One notification taking another's place. iOS reads the `tag` and does not replace by it ([WebKit 258922](https://bugs.webkit.org/show_bug.cgi?id=258922), [319860](https://bugs.webkit.org/show_bug.cgi?id=319860)), so a card and its reminder stand there as two. Both go together |

**How it works**

- **The tag** (`cardTag` in `server/lib/card-notices.mjs`) is `jos-approval` and a 16-digit hash for each card the notification tells of. The approval, its reminder and its re-send for one card have the same tag, and two cards never share one, so in a browser that replaces by tag no card hides another. A push for two cards names both, and stays until both are over; until then it may give a count that is too high. A push that tells of a prompt with no card in the chat, or of more than eight cards, has the plain `jos-approval`.
- **The question:** `GET /api/card-notices?of=<hash>,…` answers which of those cards are over. It needs a paired device's cookie and the owner's login, as the Feed does. It only reads.
- **Over** means that the channel took the answer, that the refusal is known to have ended the call, or that the card's thread moved on. A card that is open, that timed out on the page, or whose answer is on its way or may not have arrived, still waits. For a card of a session that ended, and for the plain tag, there is no proof: they are over only once the channel has been connected for a minute and no approval waits anywhere. A named card that this server knows nothing of is never over, since it may still wait. So one answered at the Mac mini shortly before this server started again can keep its notification until he swipes it away.
- **The page** (`web/src/orbit/cardNotices.js`) looks when it opens, when it comes into view and as it leaves, every 20 seconds while it is in view, and 1, 4 and 12 seconds after a card ended in its Chat. With no approval notification on the device it asks nothing. No answer, or one it can't read, closes nothing.

**To take it out:** revert the commit, build the page, restart. Nothing is kept on file. Tests: `server/test/card-notices.test.mjs`, `web/test/orbit-card-notices.test.js`.
