# Chat opens at the newest message (built 2027-01-02, staged, not committed; needs a web build and then a restart)

The owner opened Chat on his iPhone and stood several messages above the newest, again and again. How it works now: [Chat opens at the newest message](../readme/chat-opens-at-the-newest.md).

**The cause**

- The thread followed new messages only if its end was less than 160 px away, and measured that after they were in the page. So one ordinary message, or several at once, came in below the screen
  and the thread stayed where it was. The new tests show it with the old rule, for a return from the background and for a change of tab, where Chat opens on the copy it still has.
- A chat alert named no message. It opened `#chat`, so nothing moved in a Chat that was already open. The list of ready builds was the one that named its message, and opened there although newer ones had come.

**Choices**

- **Back within five minutes to where he had gone up, he keeps his place.** A tapped alert overrides that.
- **The first move on return comes at once,** before the new messages are there, so that it is over before his finger comes down.
- **Only his own hand counts as leaving the end while the thread arrives.** A brief that opens at its top moves the page up too.

**The order of going live:** the page first, then the server. A page from before this reads `#chat/new` as the Overview.

**An alert delivered before this:** plain `#chat` opens the Chat, and the rules for coming back apply. A list of builds still names its message and opens there where iOS shows the alert by
itself; the address is dropped once it was followed, as before.

**Not checked:** a phone, or any browser. The tests run the real hook over a page that is only heights. That iOS changes the address of an open app on a tap, as it does for the other alerts, is
taken from how those are built.

**Left:** if iOS has to load the whole app again, it may put back the old scroll position by itself. While the thread arrives that no longer counts as him going up, but nobody has seen it happen.
