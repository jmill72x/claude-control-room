### Outside the setup: each project in its own words (single-pane build 53, board e06aac0a; built 2026-12-25)

Under a project's chip in the row of desks stands what that project says of itself: "Twelve beds are dug." The first line
shows there; under it, in grey, "2 more on its desk", or "as of Tue 9:00 AM" once it is older than its project said it would
hold. The desk has all of the lines, under the cards, as **In its own words**.

**For a project that wants a line: the file.** A job of the project leaves one small JSON file in
`~/.local/state/jarvis-os/outside/`, under any name of its own that ends in `.json` (letters, digits, `_`, `.` and `-`):

```json
{ "v": 1, "area": "Garden", "at": 1780000000000, "goodForHours": 48,
  "lines": [{ "text": "Twelve beds are dug.", "to": "chat" }] }
```

| Field | What it holds |
|---|---|
| `v` | The number 1. |
| `area` | An area of config's `tagOwners`, letter for letter. The line stands under the chip of that area's owner. |
| `at` | When it was written, in milliseconds. Not in the future. |
| `goodForHours` | How long it holds, in hours: more than 0, at most a year. |
| `lines` | One to three, each `text` of 1 to 100 plain characters: no line break, nothing that shows as nothing, no space but the plain one, no three accent marks in a row. |
| `to` | Left out, or `"posts"`: a button to the review page of the post drafts, or `"chat"`: a button "Tell Fern" that writes "For Fern, about Garden: " in the message box and sends nothing. |

- **Always the same name, one file per area.** Eight files at most are read, the first by name, and a broken one takes a place too: a new name each time would shut the others out.
- **Write it whole:** to a name that starts with a dot, in the same folder, then rename it. Such a name is not read. Mode 0600, 4 KB at most,
  a plain file with one name, never a link.
- **Never make the folder.** The server makes it at its start. No folder means a server from before this: write nothing, and don't fail.
- **Two files for one area** by mistake: the newer `at` speaks.
- **Any field wrong, and the whole file is left out.** The server's log says why, once, in fixed words that quote nothing. A field not named here is passed over.

**What the page adds.** With no words from the project that owns the post drafts, its chip says what the page knows itself: "2 posts wait on your
review, through Wed, Jun 3." After 14 days without a new file the words go, and "No word from Garden since May 3." stands there. Words that still hold always show.
Past that, a project with no scheduled job left on this Mac says nothing at all, not that either. A job is gone when its plist is removed from
`~/Library/LaunchAgents`; one only unloaded still counts. The jobs are those config's `jobs` gives the area's owner, so they count for all of that owner's areas,
and any other of the same family of labels (the first two parts) that config does not list. After a read that failed, what is on the page stays, with "as of".

**What holds** (`server/lib/outside.mjs`, `outside-routes.mjs`; the page's half is `lib/orbit/outside.js`, `orbit/Outside.jsx`)

- **The folder** is made 0700. One that is a link, another user's or open to others is refused at each read and never put right, and so is one that can't be listed; the log says so once.
- **The words are another program's.** They are drawn as text: no link, no Markdown, no HTML, and the page tells Safari to make no call link of a number (`format-detection` in `web/index.html`, for the whole page). They go to a paired device only, by `GET /api/outside`, with the Feed's
  rule; never into `/api/dashboard`, a notification, or anything the lead is told. The two buttons are the page's own words and addresses.
- **Off:** empty the folder, and every project's words are gone within a minute. `OUTSIDE_AT` in `lib/orbit/outside.js` takes them off the Overview and leaves them on the desks.
