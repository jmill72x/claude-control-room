# Did it come back (built 2026-12-26; server only: needs a restart, no web build)

An update that nobody taps for restarts this server by the owner's yes, for the night or by day. Until now the lead could see that the server answered, not which version answered, and the restart went ahead once the line that tells him was *stored*, also when it never reached him. How it works now is in [the README's section](../readme/did-it-come-back.md).

**What changed**

- **`GET /api/health` names the running commit and when it started,** for a caller on this Mac alone. Everybody else gets the same bytes as before. The commit is the one loop 3 already read at its start: no new read, no new setting.
- **No line taken, no restart.** For a restart by a yes, "goes down now" counts only once the lead's channel has acknowledged that line itself. Before, stored was enough. A tapped update is unchanged.
- **The line says how to check:** by the yes, it ends with the address above and `server.commit`, for when no second line has come by its time. Before it said "with none by then, it did not come back", which is not true of a server that came back and could not say so.
- **The owner hears of it once** when an update waits because the lead can't be told: after an hour, by the night's yes too, and in the morning when the hour fell in the quiet hours. That push does not say "Jarvis is told as well", since he is not.

**Choices**

- **Loopback only for the commit.** The repo is public: a commit says which version runs here and so which later fix is missing. The page's own data shows a short commit on an update's card already, but behind its own checks; this route has no login.
- **Taken, not sent and not the cursor.** Sent proves a stream, which a hung channel has too. The delivery cursor also moves past lines that were passed over. The mark on the stored event is set by the acknowledgement alone.
- **In a summary is not taken.** A channel that comes back inside the 5 seconds gets what waited as one line, which lists the first ten and may leave this one out. Then it is called off and tried again.
- **Five seconds.** The channel is on this Mac and answers in milliseconds.
- **After a line that was not taken, no other for an hour** unless the channel acknowledges something later. Each try costs two of the lead's lines (it goes, it was called off), and a night of tries would use up the day's. After a second in a row the hour holds whatever he acknowledges ([the small points of its review](2026-12-26-small-points-of-two-reviews.md)).
- **Still ten minutes between tries,** as for every other reason. The page and `day.held` say why in the meantime.
- **The morning's push takes the place of the card's own** and is outside its caps: one a morning at most, only for the commit that waited, and not when he turned the yes off himself.

**The finding this came from (the night review's third medium: if a night build doesn't start, nothing wakes anyone who can fix it).** On this server's side nothing is left open that it could do: the line is taken before it goes down, it names the time and the check, and the check names the version. A server that is down can't report itself. What remains is on the lead's side: his check at the line's time, and an alert that wakes him.

**Left**

- **Taken is not read.** The channel passes the line on before it acknowledges; whether the lead acts on it is his own.
- The commit is the checkout's HEAD a moment after the process started. Files of a later commit written in that very second would run under the earlier commit's name, as before. So land nothing between "goes down now" and "is back".
- `commit` says which version runs, not that it runs well. "Is back and checked" says that.
- After the hour, a channel that still takes nothing costs two lines an hour.
- A crash or a kill of the server tells nobody first. This is about the restarts it makes itself.

**Checked (on the staged tree)**

- **Suites.** Server 5,033 tests: 4,952 pass, 81 fail in the agents' sandbox, the same 81 by name as on the commit this is built on. Web 1,865 of 1,865. The seven touched server test files also in `TZ=Asia/Tokyo` and `America/Los_Angeles`, 223 of 223 each.
- **Deliberate breakages.** 41 in what is new. Eight got through at first; six have a test now. The last two change nothing seen from outside: for a tap, no yes is noted as untold either way, and a night's yes can't run out inside the quiet hours.
- **The real `server.mjs`** on a scratch home and port, a stand-in for launchd, 15 checks of 15. A channel that is connected and acknowledges nothing: a landed change did not go in, the page and the card said why, health named the old commit; ten minutes on it was tried again with no second line; **Update now** put it in at once, and health named the new commit with a later start. With a channel that acknowledges, the next change went in by itself after its line. Asked through the proxy's headers, health said `{"ok":true}` all along.

**Not checked:** the lead's real channel under a real restart by a yes, launchd's own restart, a real push, and a real night. The channel's code (0.4.17) was read: it acknowledges a line right after passing it to the session. The 81 were not run outside the sandbox.

**To take it out:** revert the commit and restart. Nothing is written that an older server would trip over.
