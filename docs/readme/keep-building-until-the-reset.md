### Keep building until the reset: no usage card for agent starts, by a tap with Face ID (board 226ff963; built 2026-12-24, off until its row in Switches says on)

From 90% of a weekly limit the lead's usage gate (in the lead's own repo, `jarvis/usage_gate.py`) raises a card before each
agent start. With this on, one tap with Face ID by the usage line says "keep building", and those cards stop until the week
resets, 98%, or 24 hours, whichever is first. It silences that one card and nothing else: every other card comes as before,
and the gate never allows anything by it. This server's part is the yes: one small file that the gate reads.

**It ships off.** The row **Keep building until the reset** in Chat's settings (Switches) starts off whatever config says
(`STARTS_OFF` in `server/lib/switches.mjs`), and turning it on takes Face ID there. While it is off there is no button, no
Face ID challenge and no yes is ever written. The file is still read, and what should not stand there is still ended.

**What the owner sees.** In the Usage panel, from 90% of a weekly limit and under 98%, only on a device that may approve and
holds a passkey: which limit is at what percent, what it does, when it ends ("after 24 hours" when the reset is further off,
and then the button reads **Keep building for 24 hours**), and the cost in one sentence: if the week reaches 100%, Jarvis and
every agent stop until the reset, with that day and time. One tap and Face ID. While it is on, every paired device shows one
line above the sections with the end, the percent now, how many agents started since, and **Turn off** (one tap, any paired
device, no Face ID). At 98% the line says that the card is back and how many agents still run, with **Show what is running**
(the Agents card's Now tab, where each run has its Stop), and one notification says the same. One that ended stays as a line
with its reason until somebody taps **OK**; one he turned off himself leaves no line.

**The file.** `~/.local/state/jarvis-os/keep-building.json`, mode 0600 in a 0700 folder:
`{"v":1,"id":"<16 hex>","device":"<id>","at":<ms>,"until":<ms>,"ceiling":98,"limits":[{"label":"Weekly · all models","from":93}],"ended":null}`
and, once over, the same with `"ended":{"at":<ms>,"why":"<key>"}`. Every field is this server's own at the allow: the labels
and percents from its newest usage reading (at most 6 minutes old), the time from its clock, the device from the pairing
cookie. `until` is fixed when the Face ID challenge is made, named in the challenge's purpose, handed back by the page and
checked again. The purpose starts `keep-building:` and is one JSON list of a fixed shape (`purposeOf` in
`server/lib/keep-building-routes.mjs`): the end, 98, the cost shown, and each limit with its percent and reset. So a Face ID
answer for anything else gives no yes, and one for a yes gives nothing else. The three picks of 2026-12-24 are one constant
each in `server/lib/keep-building.mjs`: `KEEP_LABEL_PREFIX` (weekly limits only), `KEEP_CEILING` (98) and `KEEP_MAX_MS`
(24 hours). The gate holds the same three and takes no file that says otherwise, so changing one means changing both, the
gate first. `server/test/fixtures/keep-building-cases.json` is the shared list of good and bad files, byte for byte the
gate's copy; its sha256 is pinned once, in `server/test/keep-building.test.mjs`.

**What ends it,** each with a line in the Feed and one record for the lead: the reset as read at the tap; 24 hours; a refill
(a covered limit back under its percent at the tap); Turn off; its row switched off; the device that gave it revoked or no
longer an approver; the Mac's clock set back more than 5 minutes; its file gone or changed. The row switched off is looked
at at once. The device, the clock and the file are looked at every 30 seconds and at every look of a page, so those ends
can take up to 30 seconds.

**An end that can't be saved.** If the file can be neither rewritten as ended nor removed and it still reads as a yes
that is on, the owner is paged by `sendAlert` at once and again each hour while it lasts (ntfy title "Keep-building file
still on"), and every paired device shows a line saying that agent starts may still raise no usage card, with the file to
remove at the Mac mini. The same goes for a file nobody gave that can't be ended or removed. It stops once the file is
gone, reads ended, or no longer counts by its own time; this server tries again every 30 seconds. However often such a
file comes and goes, that alert goes out once in 10 minutes at most; one that reached nothing is tried again after 30
seconds, then at doubling waits up to 10 minutes, and one with no answer in 10 minutes counts as one that reached nothing.
The alert of a file nobody gave (below) is tried again the same way.

**The Feed and the lead hear of an end once each,** as soon as the file no longer reads as a yes that is on: ended, gone,
something else in its place, or past its own time although it could not be changed. The ledger keeps what is still to be said (`unsaid`:
the end, and which of the two has not heard). So a server that stopped before it said it, or while the file was stuck, says
it at its next start. There it first looks for the line in the Feed, and the lead's event goes by the yes's id, so neither
has it twice. A new yes ends what is left to say of an older one.

To end it by hand at the Mac mini, remove the file. What this server could not remove, a plain `rm` may not either: then
unlock its folder and the file first (each of the first five lines undoes one thing that stops `rm`; tried on a scratch
folder 2026-12-24, one lock at a time and all at once).

```sh
chflags nouchg ~/.local/state/jarvis-os
chmod -N ~/.local/state/jarvis-os
chmod 700 ~/.local/state/jarvis-os
chflags nouchg ~/.local/state/jarvis-os/keep-building.json
chmod -N ~/.local/state/jarvis-os/keep-building.json
rm ~/.local/state/jarvis-os/keep-building.json
```

**A file nobody gave.** The file is read every 30 seconds and at every look, with the row off and with no yes held too.
This server leaves two things at that place: the yes it gave, and an ended one. Any other regular file there is rewritten as
ended (`foreign`) or taken away, the owner is paged at high priority by `sendAlert` (ntfy under the fixed title
"Keep-building file ended", the feed, and the devices while Discord is off; once in 10 minutes, the log has each), and the
page says so until it is read. A link, a folder or a file over 2048 bytes there is logged once and left: the gate reads
none of them. A yes found at a start counts only if the ledger in `server/data/keep-building.json` names it, with
its id, times, device and limits, so one rewritten in place with wider limits is nobody's. The ledger learns of an end
before the file does and forgets the yes once the file has it, and a start forgets an entry whose file is not that yes
and on. So a saved copy put back is ended too, and an end that had reached only the ledger when the server stopped is
finished at the next start as the server's own.

**What the lead is told.** One event when it goes on, one when it ends and one for a file nobody gave, in fixed words from
typed fields (`keepText`), counted on their own (6 an hour, 20 a day). Each says that it is a record and approves nothing.

**Known limits.** The count is agent starts while it was on, not cards saved: from 95% the gate still asks for some starts,
and this server can't see which. Agents can read the state folder, so the device's id in the file is readable by them; the
id alone gives nothing. The reader here is wider than the gate's on purpose: it calls "on" every file the gate would honour.

**The way back.** Turn it off first: **Turn off** on its line, or its row in Switches. Before reverting the commit, check that nothing is on: `cat ~/.local/state/jarvis-os/keep-building.json` shows no
file or an `"ended"` that is not `null`; otherwise `rm ~/.local/state/jarvis-os/keep-building.json`. A server without this
code never ends that file. Removing the file is always safe: with no file the card comes.

`GET /api/keep-building`, `POST /api/keep-building/challenge`, `/allow`, `/stop` and `/seen`, never in `/api/dashboard`: a
paired device reads, turns off and marks read; an approver with Face ID turns on; no Shortcut key and no event can. Code:
`server/lib/keep-building.mjs` (the yes, the file, the ends, every word for the Feed and the lead),
`keep-building-routes.mjs` (who may); `web/src/lib/orbit/keep-building.js` (every word on the page, `KEEP_COST` the cost
sentence), `web/src/orbit/KeepBuilding.jsx`, `useKeep.js`, `keepApi.js`, `keep-building.css`.

