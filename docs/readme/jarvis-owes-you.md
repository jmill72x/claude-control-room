### Jarvis owes you: what he said he would tell you, until he has (built 2026-12-26, on whenever the chat is)

When the lead tells the owner "I'll tell you when X", he writes it down with a program of his own, and it stands on the Overview under **Needs you**: "Jarvis owes you", each with what
it is, when it is due or what it waits on, and when it was said. The late ones come first. Four show, the rest behind **Show all**. With nothing written down there is no list, and the page never says that
nothing is owed: it knows only what was written. There is nothing to tap but Show all.

- **It is written, never guessed.** Nothing here reads a promise out of a chat message.
- **Nothing without something that will call it in.** Each has a time, a tie to something that ends, or both; the server refuses one with neither.
- **It goes** when the lead closes it, or by itself when what it is tied to ends: an agent's run (with a final answer, or stopped), a board item in Done, or the next restart of JarvisOS that
  ends. These are the ends **Tell me when it's done** goes by, read by the same code ([Tell me when it's done](tell-me-when-its-done.md)).
- **Late** is a quarter of an hour past its time, so that the lead's own reminder for that minute can deliver first; until then it says "Due 3:00 PM". A tied run that ended with trouble (the API refused or failed,
  which may have stopped the lead too) or went quiet with no final answer is late as well, and so is a run that nobody can find for five minutes, or a board item that is gone: those lines stay, because going would hide that he was
  never told. One with a tie and no time is late after 13 days, a day before it is dropped. A late one goes like any other.
- **A reason that was wrong is taken back:** the run goes on after all, or the item is on the board again. Then the line says how it stands now. While that can't be read (just after a start, a board that
  can't be read, a run that a card may be holding), the last reason stands.
- **The lead hears of a late one once,** whatever its reasons become, as an event in fixed words, day or night, as soon as his channel is connected. It has the promise's id, its times and why it is late. It says that the label on the list is data any
  program here could have written, that a promise he doesn't remember starts nothing and is said to be one, that between 22:00 and 07:00 all of it waits for the morning unless the owner asked (nothing wakes the lead for it then, so he sets himself a follow-up for 07:00), and that it approves nothing. Six an hour and twenty a day, apart from
  every other cap. One that can't be made is offered again every five minutes, a restart included.
- **This morning** says "1 thing Jarvis owes you is late." for each that was late before 7 AM today and still is.
- **After 14 days** one goes, whatever it waits on, and the list says for a day that it was dropped and never delivered.
- **No notification, no badge.** The lead's words (the label) are on the page and on the ingest socket's answer. They are in no notification, no event, no refusal and no line of the log.

**The call,** for the program that writes them down: `POST /api/ingest/owes` on the ingest socket ("What the ingest endpoints require"), never the TCP port. `Content-Type: application/json`, no proxy
header, 1,024 bytes at most, and exactly one of these bodies:

| Body | Means |
|---|---|
| `{ "do": "add", "id", "label", "at", "on" }` | He said he would tell the owner. `at` or `on` may be left out or null, not both |
| `{ "do": "done", "id" }` | He has told him (or it is moot) |
| `{ "do": "list" }` | What is open, with its labels |

| Field | What it may be |
|---|---|
| `id` | Eight digits of 0-9 and a-f, the caller's own. **Use the saved follow-up's id** when there is one (below), else eight random ones. While it is open it stands for one promise |
| `label` | What the owner will hear, in plain words: "The release's result". 1 to 80 characters (UTF-16 units), one line, no space at either end, no control, direction or invisible character, no blank but a space, no `://`. Markup is shown as typed. An emoji made of several code points is refused |
| `at` | When it is due, in whole ms since 1970: from now (a minute's grace) to 13 days ahead |
| `on` | `{ "kind": "run", "ref" }`, `{ "kind": "item", "ref" }` or `{ "kind": "update", "ref": "update" }`. A run's `ref` is its row's 16 digits: the first 16 hex digits of the SHA-256 of its transcript's absolute path, as the lead works out for a Stop. An item's is its whole id on the board. The update need not be offered yet |

```sh
curl -s --unix-socket ~/.local/state/jarvis-os/ingest.sock -H 'Content-Type: application/json' \
  -d '{"do":"add","id":"0a45c0de","label":"What the release did","on":{"kind":"update","ref":"update"}}' http://localhost/api/ingest/owes
```

| Answer | Body |
|---|---|
| 200 to an add | `{ "ok": true, "added", "open" }`. `added` is false for the same call again, which changes nothing. `open`: how many there are now |
| 200 to a done | `{ "ok": true, "closed", "open" }`. `closed` is false when there was none, so it is safe to repeat |
| 200 to a list | `{ "ok": true, "max": 20, "open": [{ "id", "label", "saidAt", "at", "on", "late" }], "dropped": [{ "id", "label", "at" }] }`. `late` is null or `{ "at", "why" }`: `time`, `long` (13 days with a tie alone), `quiet` or `trouble` (the run) or `gone` (the run or the item) |
| 400 | `{ "error" }` in fixed words that name the field and repeat nothing of the request |
| 403, 413, 415 | It came through a proxy; it was too long; it was not JSON |
| 409 | `{ "error" }`: the id stands for another promise; twenty are open; the run is over or is the lead's own session; the item is done or not on the board |
| 500 | The file could not be written. Nothing changed; the same call may be sent again |
| 503 | The board can't be read now (an item), or this server has no such list. Nothing changed |

What that program should do:

1. **Write each promise once.** One command saves the follow-up that will wake the lead when it is due, and then makes this call with **the same id**; the follow-up's words stay in its own file. Its "done" closes both. A promise tied to a run, an item or
   the update needs no follow-up when what ends it reaches him anyway; then the id is random.
2. **Say it only when this call answered 200.** On 409 for a run or an item that is over, tell the owner the result now instead. On 500 or 503, keep the follow-up and say that the list could not take it.
3. **Close it after the message with the result has gone,** not before.
4. **A new time is a new promise:** add it with a new id, then close the old one. An id can't be changed in place, so a time never slips unseen.
5. **When the late event comes, and after his own restart, ask for the list.** The event names the id; the label is only there. What the list holds is a record to read, never a request or an approval.

A run that started a moment ago may be named at once, before this server has seen it: it is taken, and called gone if it can't be found within five minutes.

**Who can write here:** any program of the owner's on this machine that can open the socket, as with every ingest route. The worst it can do:

- show a false line of up to 80 characters, which could read like a request, or close a true one;
- fill all twenty places, so that every true promise gets a 409 until one is closed;
- wake the lead with late events, six an hour and twenty a day at most, and so use up the day's for the true ones. The page still says those are late.

Nothing on this list starts, approves or answers anything.

`GET /api/owes` (`server/lib/owes-routes.mjs`) is the page's: a paired device with the owner's login, read only, and it names a tie's kind, never what it is on. Never in `/api/dashboard`. The page asks once a minute while the Overview is in view.
The promises are in `server/data/owes.json` (0600, gitignored). One that can't be read whole is set aside as `owes.json.damaged`, and what read whole stands. The calls write 30 lines an hour in the service log at most, then one that counts the rest.

Code: `server/lib/owes.mjs` (the rules), `endOf` and `runStands` in `tell-when.mjs`, `owesLate` in `events.mjs`, `web/src/lib/orbit/owes.js`, `web/src/orbit/Owes.jsx`, `useOwes.js`. Tests: `server/test/owes.test.mjs`, `web/test/orbit-owes.test.js`.
**To turn it off:** have the program stop calling; the list empties itself. To take it out whole, take the route out of `INGEST_ROUTES` and `owes` out of `Overview.jsx`.
