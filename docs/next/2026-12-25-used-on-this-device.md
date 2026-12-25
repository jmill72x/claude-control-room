# Used on this device (built 2026-12-25 on main 06ebc0f, landed over 44a3f1f with a merge by hand; needs a restart and a web build)

A row of Try it once says where its thing was used already, and Chat's one line a day passes over what is used on that device. How it works is in [the README's section](../readme/used-on-this-device.md).

**Order:** either way round. A new page on an older server says nothing new (the first `/api/proven` is a 404, and it stops). An older page on the new server sends no `jos-on`, so nothing is noted of it.

**Choices**

- **The end is judged on the server where a request shows it,** by the shape of the body it took, and not by a word the page adds to the request. A page with a fault can then not claim it, and the whole table is in one file.
- **The kind of device in a cookie,** not in a map from device to kind: it is there with the first request after a restart, needs no order between two requests, and keeps no device id even in memory. The page sets it as it loads; it lasts as long as the browser's session.
- **A tap that can be undone counts** (an answer button in Chat, a yes on the ready list): the tap and its Undo are the use.
- **What this page said since is added to what the server says at each read,** so a thing used a second ago is not named in Chat. Only at a read: a row that grew while he looks would move the buttons under it.
- **The rows still count as things to try after use.** "Used" is what the page saw, "Worked" is what he says.
- **No row in Try it once** for this: it shows by itself.

**Left on purpose: closing an item because its thing was used.** Whether that may count as tried is the owner's to decide, and it was not answered when this was built. Nothing waits, counts days or tells the lead. The place for it is
`pass` in `server/lib/tried.mjs`, which already makes the one event for Worked: it would read `view()` of `proven.mjs`, a row's `on` and `asks`, and the first day on the device that came last. A test holds that `proven.mjs` and its route know no event, board or timer.

**Left**

- The four rows with no end (`NO_END`): dictation, the page that can't be reached, a Shortcut, the ring.
- `listen` on a locked phone: the page may be asleep when the voice ends. The word then goes when he comes back to the page, if the page is still there.
- A word that could not be sent is lost with the page.
- The names of things that come from builds still on their way (a paper's name as a chip, say) are added by those builds.

**Checked:** the server suite, whose failures are the same 81 names as the base's, all of them the sandbox's; this build's server tests also in Tokyo and Auckland time; the web suite in New York and Tokyo time; 99 deliberate breakages, 97 caught, and the other two change
nothing (the kind of device is checked a second time where the note is made); the page build; 1,000 answers over a real HTTP server in about the same time with the watch as without (the watch itself took under half a millisecond in all); and a headless Chrome over the real chat, cards, choices,
Try it once and this, as an iPhone (390 px) and an iPad (820 px) in light and dark, and as a Mac: an approval card up in the Overview and in Chat while things are used here and elsewhere (Allow and Deny stay where they are), Allow and Deny noted nowhere, the ends listed here that a stand-in can show (a name, a question in its sheet, a chip, On
the desk, an answer button, a result in Find), the line in Chat, a word that did not get through, the switch off. The page checks of Try it once and of the line in Chat were run again.

**Not checked:** a real iPhone or iPad (the cookie in the app on the Home Screen, the end of Listen with the phone locked), the page's word for Listen, Out, Outside, Show them and Show me in a browser (tests on the source hold those), and the real `server.mjs` on scratch.

**If this has to come out:** `PROVEN_ON` to `false` and a restart; nothing else reads the file.
