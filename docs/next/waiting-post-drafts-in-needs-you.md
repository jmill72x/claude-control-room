## 140. Waiting post drafts in Needs you (board 73fbf9a2, "single pane" 1; built 2026-12-21 off main 40b7431 on `pepper/single-pane-1221`, with §141 on top; off until config has `reviewQueue`)

Don's drafts that wait on the LinkedIn review page now show on the home screen, whole, with
one button to that page. How it works: README, "Post drafts in Needs you".

**Choices.**
- **No Approve in JarvisOS.** Publishing stays behind the review page's sign-in, nonce and
  timed buttons. The page has one GET and no write.
- **The file formats are the other project's, copied by hand** (its `lib/drafts.mjs` and
  review page, read 2026-12-21). If it renames `state: "pending"`, the `pending/` or `held/`
  folder, or moves the text out of `text`, drafts turn into "N draft files couldn't be read
  here" (or, for a renamed folder, "Couldn't check the drafts"), never into "nothing waits".
- **The date is the id,** which is a day for every scheduled draft; the "[hold until …]" note
  at the end of a title is dropped, since the card says the date.
- **Drafts sit after heal cards and before Due soon.** The board's own asks run to dozens and
  only nine cards show, so further down a dated draft would be behind "Show all".

**Checked.** Numbers for both parts are in §141. Headless Chrome over the real reader and
route, with an invented folder, at phone and iPad widths, light and dark: closed, open, held,
a dry run, markup in the text, answered on the review page, a failed read, a torn file, no
folder, off, and an unpaired browser. **Not checked:** a real iPhone, where the button opens
the review page (inside the installed app or in Safari), and whether its sign-in is asked for.

**Go-live:** C&P, the `reviewQueue` block in `server/config.json`, a web build and a restart.
Then the board's own "approve the posts" items count the same draft a second time (board
4b0d7ed0); close or reword those.

