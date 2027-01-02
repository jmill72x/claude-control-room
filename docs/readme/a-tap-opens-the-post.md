### A tap on an alert opens its post in the Feed (built 2027-01-01)

A project's alert ("Writer: Drafts are ready"), and the server's own alert that the poster kept in the Feed, open the
Feed **at that very post**: unfolded, every agent shown, its top just under the pinned tabs. An alert that the Feed has not got whole, or whose
post can't be told for sure, opens the Feed as before.

- **Which post** (`server/lib/feed-post.mjs`). The sender keeps the post first and then asks for the push, and says only whose it is. So the
  server reads the Feed's files anew (`feedReader.read({ fresh: true })`, past the 5 s that answers are shared for) and takes the one post of that agent that was kept in
  the last 30 s and that no alert was given yet. None, or two that could be it: no post, never a guess. It waits 1.5 s at the most, and a
  failure costs the alert nothing. The same alert again is a new post, and its push names the new one.
- **The address** is `/#feed/post/<id>`. The id is a hash of the post's line (`lib/feed.mjs`): no word of the post, and no log line has it.
- **On the way.** iOS 18.4 and later opens the push's own `navigate`, with no service worker. Elsewhere `web/public/sw.js` lets through that exact
  shape of address on this site (`postAt`) and reads anything else as it did before. To an open page it says `{ type: 'open-feed', at }`, so a page from before this still goes
  to the Feed, and so does the kept screen (`offline.js`) once the server is back. An older worker opens the Feed, until the new one takes over by itself.
- **On the page** (`usePostAt` in `Feed.jsx`).
  - A post that is not among the ones shown is asked for at once, then every 2.5 s while no answer comes. "Not in the Feed any more" is said only
    by a read that was *begun* after the tap.
  - Once there, the address is `#feed` again. The next tap on an alert is then always a change of address, for the same post too.
  - The strip and the banner load above the post after it, so it is brought back to its place for 4 s, or until he touches or scrolls the page (`lib/orbit/stay-at.js`).

**Tables in a post.** A Markdown table in a Feed post is drawn as the Files draw one (`postParts` in `lib/orbit/papers.js`); before, it was the text with its bars. Three or four short
columns fit on an iPhone, names wrapping to a second line; one that needs more becomes a card for each row, and the page never scrolls sideways. Figures are all
of one width, and line up where the writer sets the column to the right (`--:`). In a cell a link is its name with the host after it, and a
bare address is its host alone (less a `www.`), if it stands free: with the cell's edge or a plain space on each side. Anything stuck to it could make the host read as another one, so there the
whole address shows. Every link is isolated in its direction (`unicode-bidi: isolate`), so a hidden character before it can't turn it round. A post draws 2,000 cells
at the most; past that a table is its text. Tested by
`server/test/feed-post.test.mjs`, `web/test/orbit-post-table.test.js` and `web/test/orbit-push.test.js`.
