# A turn begun by the channel's word of an unsent reply is not his (built 2026-12-31; needs a restart, no page build)

The next chat channel tells Jarvis what became of a reply that waited in its queue (refused, still waiting, late), in a tag with `chat_id="jos-unsent"` and `user="system"`. When Jarvis is at rest, that tag begins a turn. The rule that lets a message wait for the turn's end ([a message sent while Jarvis is busy](2026-12-30-a-message-while-he-is-busy.md)) asks who began the turn, and took any `chat_id` it did not know for one of the owner's. So in such a turn everything but a plain OK would have gone at once, into the middle of the step, where it doesn't count.

**Now:** `NOT_HIS` in `server/lib/busy-hold.mjs` holds `jos-unsent` beside `jos-events` and `jos-cards`. With the channel of before nothing changes, since it never sends the tag, so this can go live first, and should.

**One list, not shared:** `NOT_HIS` is the only place in the server, the page, the mod or the tools that reads a tag's `chat_id` from a session file. All else goes by the chat store's own `from` and `kind`, or by a hook's event, and the notice is in neither: the channel gives it straight to the session. A new tag of the channel's own that is not the owner's needs its name here. `jos-stop` stays out on purpose: that is his.

**Known and left:** a notice reaches the session file a moment after the channel hands it over (about a tenth of a second). A message sent in that moment goes at once, as beside a card's notice.

**Checked:** the reading of such a turn, on a first look and while reading on, with the tag's fields as the channel's code writes them; his own message that quotes the tag stays his. **Not checked:** the new channel with a real session.
