### Since you were last here (board f2de89a1; built 2026-12-22, on whenever the chat is)

After two hours or more away, one folded line stands at the top of the Overview: "Since 11:40 PM: 4 builds
and 2 reviews finished, 2 JarvisOS updates went live, 1 job failed, 3 new questions, session peaked at 71%."
A tap unfolds it, one row a part, and each row opens the place that already shows it. The cross puts it
away, and it doesn't come back for that stretch. Nothing in it acts.

- **When he was last here is the browser's to know,** one mark per device (`jos.since.here` in its
  storage). The page sends the one time to count from, in a header, and the server keeps none of it.
  "Here" is a load, coming back to the page, or a touch, a wheel or a key on it, so a page left open all
  night counts as away. The times are the server's clock, so a device whose own clock is wrong counts
  right. A device with no mark shows nothing and sets one, and so does one whose mark lies ahead (the
  clock was set back). A stretch he didn't close stays until a new one of two hours replaces it.
- **Where each count comes from,** all of it what the server already holds:

  | Part | Counted | Opens |
  |---|---|---|
  | builds, reviews | runs of the roster's agents that ended on a final answer (`finishedRuns`, the sessions pass) | the runs |
  | went live | commits this server first started on since, up to the one it runs now (`data/starts.json`). A rollback is none: "JarvisOS went back to an earlier version" | What is live |
  | jobs failed | jobs whose last run, after that time, failed or was missed, and that haven't run clean since | Needs you's Alerts |
  | new alerts | other alerts raised since and still up (not the limits: the peak says those) | Needs you's Alerts |
  | new questions | open items that ask him or wait on his word, first seen since (`data/asks-seen.json`), less those he put off | Needs you |
  | session | the highest reading of the session limit (the usage history) | Usage |

- **What can't be checked is named,** never counted as none: "couldn't check the jobs". A part seen only in
  part says "at least 3", and a peak with a hole of over half an hour in its readings "71% or more". The page
  asks again each minute while something is unchecked. Nothing found and all of it checked is no line at
  all: it never says that all was quiet. A session's peak alone is no line either.
- **Two small files,** both in `server/data/`, 0600. `starts.json` has the time and commit of each start, for
  30 days; the commit is read by `toPush.gitRead`, and without that setting the part is left out.
  `asks-seen.json` has the id and the time of each open question, looked for every five minutes and at each
  count. One that went keeps its time for a day, so a board written without its questions and put back makes none of them new;
  another question on the same item is new, unless this server restarted in between: the words are never kept. The first start and the first look have nothing before them, so on the day this goes live
  the line may say that it couldn't check what went live, or "at least" for the questions.
- **The route** (`server/lib/since-routes.mjs`): `GET /api/since`, the time in the `X-Since` header (ms), not
  in the address, where a proxy could log it. A paired device only, like the Feed. The answer holds counts, roster
  keys and times: no title, task, path, commit or job name. It goes back 7 days at most ("In the last 7 days").
- **Not counted:** a run that was stopped or cut off; a run taken up again counts once, at its last end; a job
  that failed and then ran clean; an alert or a question that came and went; a new page build with no restart;
  a hand-made alert from before a restart (those are in memory only, so after one the alerts are "at least").
  A service that was already down before a restart is not new after it: the time it was first told counts
  (but for the lead's session and an acknowledged outage, which are told again and so count as new).
- Code: `server/lib/since.mjs` (the counts), `starts.mjs`, `ask-log.mjs`; on the page `web/src/orbit/Since.jsx`,
  `Strip.jsx`, `useSince.js`, `sinceApi.js`, and the rules in `web/src/lib/orbit/since.js`. Tests: `server/test/since.test.mjs` and
  `web/test/orbit-since.test.js`.

