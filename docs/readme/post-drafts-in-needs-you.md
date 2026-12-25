### Post drafts in Needs you (board 73fbf9a2; built 2026-12-21, off until config names the folder)

The post drafts that wait on the owner's review page show as cards in Needs you, to be read
in full here and answered there. Another project on the machine writes them, one JSON file a
draft; this server only reads its folder.

- **The card.** Chip "Post", the draft's title, and its date when its id is one ("Dated Wed
  12-23", "Dated today", "18 days past its date"), the oldest date first. Open, it has the
  whole text, its length as the review page counts it, how many hidden characters it has, if
  any ("has 2 hidden characters"; the text is shown as it is, and an emoji's own joiners don't
  count), when it was written or last edited,
  "has an image", "a dry run: approving it posts nothing", and one button, **Open the review
  page**, in a new tab. A **Posts** tile shows while one waits, and they count in the total.
- **No Approve here, on purpose.** The review page has its own sign-in, a nonce in its forms
  and buttons that wait before they work; a second way to publish would be a way around all
  three. There is no write route, and the page's one request is a GET.
- **What is read** (`server/lib/review-queue.mjs`): `<dir>/pending/*.json`, by the Feed's file
  rule (`server/lib/own-file.mjs`: no links, no pipes, this user's own, nobody else can
  write it; 64 KB at most, 20 files), in a folder that passes the program check's folder rule. A file whose `id` isn't
  its own name, or whose `state` isn't `pending`, is no draft.
- **What is sent.** Each draft is built from nine fields: id, title, text, the count of hidden characters, created, last
  edited, dry run, the kind of media, and held. Never the nonce, the published post's id, the
  drafter's notes, the text before an edit, a file's name or a path. `GET /api/review-queue`
  (`server/lib/review-queue-routes.mjs`) has exactly the Feed's rule: a paired device's cookie
  and the owner's tailnet login, uncached. Never in `/api/dashboard`.
- **The text is data.** Another program wrote it, so it is drawn as plain text: markup in it is
  only characters, and nothing in it becomes a link.
- **Held.** While the review page holds a draft (a publish whose outcome isn't known), the
  card says "The review page is holding this one. Open it before doing anything." A marker
  that can't be looked at counts as one, as it does there.
- **Nothing is hidden.** Files that couldn't be read, or are past the first 20, get a card of
  their own that says how many and opens the review page. When the read itself fails (no
  answer, or a folder that is missing or refused) the last drafts stay, with "Couldn't check
  the drafts just now.", and "Your list is empty" is not said. A device that isn't
  paired sees no drafts and no line.
- **When it is read:** as the Overview opens, once a minute while it shows, and when you come
  back to it, so one answered on the review page is gone when you return.
- Code on the page: `web/src/lib/orbit/review-queue.js` (the rules, no React),
  `web/src/orbit/useReviewQueue.js`, `reviewApi.js` and `PostBody` in `Waiting.jsx`. Tests:
  `server/test/review-queue.test.mjs`, `review-queue-routes.test.mjs`,
  `web/test/orbit-review-queue.test.js`.

