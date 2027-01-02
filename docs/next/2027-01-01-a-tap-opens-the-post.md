# A tap on an alert opens its post in the Feed (built 2027-01-01; a restart and a page build)

The owner tapped a project's alert and got the Feed, not the post. Now he gets the post: [how it works](../readme/a-tap-opens-the-post.md). The page knew such an address
already; the push and the service worker did not.

**Choices**

- **The server finds the post; the sender says nothing new.** The call keeps its five fields, so nothing waits for a release of the other repo. The price: two alerts of
  one agent within seconds, both kept before either is pushed, open the Feed only. If that ever matters, the sender can name its post in a sixth field.
- **An alert cut short in the Feed** opens the Feed, as before: its text says to ask Jarvis.
- **The server's own alerts as well,** since they say that their details are in JarvisOS. Through the service worker one without a post still opens the Chat, as it did.

**Found on the way**

- The Feed did not read again when an address named a post while it was open: the post came with the next minute's read. And "not in the Feed any more" could come from a read that began
  before the tap.
- A second tap on the same alert did nothing, because the address was the same.
- The Feed drew no tables at all.

**Not seen:** a real iPhone. Chromium without a window walked it at phone and iPad widths. Owed there: a tap with the app closed,
with it open on another tab, and with it open on the Feed.

**Left:** on a 320 px screen a four-column table scrolls a few pixels in its own box.
