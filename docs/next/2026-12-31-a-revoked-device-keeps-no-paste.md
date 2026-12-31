# A revoked device keeps no paste (built 2026-12-31, staged, not committed; needs a web build and a restart)

It finishes one point of [a long paste](2026-12-30-a-long-paste.md). How it works now: [A long paste](../readme/a-long-paste.md), "It is not lost".

**What was wrong.** A page closes its stream when it goes out of view, so the word that its device was revoked only reached a page in view. Any other page found itself unpaired later, which a damaged list looks like too, and kept the text in the browser's storage.

**Choices**

- **The server says `revoked`, on a route that was there.** `GET /api/pair/status` knows a revoked row by the hash of its cookie. The answer is that one word, behind the same login as before, and it grants nothing.
- **Not while a pairing is under way.** With a pairing cookie the answer is about that pairing, as before. The pairing screen has words for `none` and `expired` only, so the page reads a `revoked` there as `none`.
- **Two places ask.** The chat asks each time it finds itself unpaired. The count of new messages asks on every other tab, so opening JarvisOS anywhere is enough.
- **The question of the day goes with it.** Its unsent words had the same gap, and a revoke in view always deleted both.

**Known and left**

- A revoked device that never opens JarvisOS again keeps the text in its browser. Nothing can reach it from the server.
- After `chat-pair forget-revoked` the server no longer knows the cookie, so a device that had not been opened since its revoke keeps the text too.
- A text past its seven days is deleted when a paired page next opens there. On a device that is not paired it stays stored, and is never shown.
- There is no sign-out in JarvisOS: a device is paired, revoked or not known.

**Next:** a tap on the chip copies the text, built the same night: [its note](2026-12-31-a-tap-copies-the-paste.md).

**Checked:** the web suite; the store over a real file, with a restart, a damaged list and a pairing under way; the real page on a scratch server at 390 px with invented text: revoked while closed and opened again on Chat and on the Overview, revoked in the background and brought back, and a device the list doesn't know, which keeps it.

**Not checked:** Safari, a real iPhone or iPad, the real `server.mjs` running.
