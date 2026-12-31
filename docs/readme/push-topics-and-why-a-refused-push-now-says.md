### Push Topics, and why a refused push now says why (2026-12-15)

Each Web Push carries a `Topic`, so a newer push replaces an undelivered older one with
the same Topic: `jos-chat` (a new message, Jarvis offline), `jos-landings` (the list of
[builds that wait to land](when-landings-wait.md)), `jos-approval` (a card, its
reminder and its re-send), `jos-at-limit` (limit warnings), `jos-no-usage` (the usage
readings have stopped), `jos-chat-re-send` and
`jos-re-alert` (re-sends). A local alert has none.

**Every Topic's length is a multiple of 4.** The limit warning's Topic was `jos-limit`, 9
characters, and Apple's push service answered 400 to every push that carried it (the
service log said `push: a limit push to <device> failed (400)` for each, and that the
warning reached no device), while the 8- and 12-character Topics went through. So no
limit warning reached a device until the Topic was renamed; ntfy and the feed still got
them. The likely cause
is that Apple reads the Topic as base64, where a length of 4n+1 is not a length. That is a
reading of the pattern, not Apple's word: the log kept only the status. A test holds every
Topic to base64url letters, 32 at most, and a multiple of 4.

So that the next refusal explains itself, a push the service refuses is logged with the
service's own reason when it gives one: `push: a limit push to <device> failed (400
BadWebPushTopic)`. Only one word of letters and digits from a small JSON body is kept
(`pushReason` in `server/lib/webpush.mjs`); any other body adds nothing to the line.

