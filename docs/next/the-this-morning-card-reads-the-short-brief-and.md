## 146. The This morning card reads the short brief and digest, and nine follow-ups on it and the Files reader (board bdc6d26d; built 2026-12-22 on `pepper/morning-lows-1222`, off main ad3f6a9; page only but for one comment, a web build takes it live. To land before the jarvis release with the short brief)

Since jarvis a3f98ca the routine's code prints every line of the brief and the digest, shows at
most a set number of board items and counts the rest on one line: "- 80 more waiting on you, on the
board: 22 P1, 58 lower; 1 new today". README, "This morning", has the rules.

- **The count line:** the old card called it one more line and said "Nothing new" on a day when the
  only new item was in it. Its items are now said apart, with how many are new. "Nothing new today"
  needs all three places to say so, and is left out when the board couldn't be read, the post failed
  its own check, or the line says "new" in words the card can't read.
- **New is "today", in both kinds.** The routine keeps the day an item was first listed in one
  file for briefs and digests, so "since last week's digest" was wrong.
- **First line:** "Couldn't tell how the jobs ran." is one now, so the fixes still show; it had
  left the link alone. "All quiet, 23 of 25 jobs ran clean" gets the marked edge.
- **Rows:** all of "Needs fixing" is a fix; an update is one only in the routine's own words; a
  digest's rows are from "Week ahead" alone; "Couldn't work out …" is a fix wherever it stands.
- **Missing parts:** both one-run lines ("Claude's news and post ideas are missing today (…)",
  "Claude's short sentences on what to do are missing today (…)"), the line for both, and "This
  failed its own check (…)" show above the five rows. The two one-run lines are from the jarvis
  branch that splits the digest in two runs, not merged when this was built.
- **The button** promises the full post only when it opens it; else "Read it in the Feed".
- **Files (Ultron's medium):** a table's header words times its rows now count over the whole
  file, quotes included, with the same 200,000. Per table, a file of many wide tables passed.
- **Comment:** `PROJECT_STALL_MS` in `project-alerts.mjs` said the same alert isn't pushed twice
  until the first answers. The ten-minute dedupe is what holds it, answered or not.

**Known, and left.** A long new item is cut at 160 characters, which can lose its due date; the
ellipsis says so. The lead's own open approval card, which can open the post, isn't repeated: Needs
you has it, live. "All 25 jobs ran clean. The lead isn't running." has no marked edge.

**Checked.** Web 588/588 in local time and in `TZ=Asia/Tokyo` (ad3f6a9: 582). The 28 briefs and
digests in the feed log (11-12 to 12-21) read the same as before, and one real brief and digest in
the new shape read right. Mutants: 28 of 28 caught. Headless Chrome: 117 checks for the card and 137
for Files. **Not checked:** a real iPhone or iPad.

