# A pack for the Pi, so that the iPhone rings while the Mac is off (built 2027-01-01; a restart, no web build; off)

The first of five slices: the Mac mini is off, waits for its password or its login, or is back, and the iPhone hears it through JarvisOS, from the Pi.
This is the JarvisOS half, the pack. [How it works](../readme/a-pack-for-the-pi.md), [the words](../readme/when-jarvisos-is-down.md).

**To go live, in this order:** the fire drill; this, landed and started; the Pi's half, installed; `"piPack": { "enabled": true }` and a restart; the test message, once with Tailscale
off on the phone. The page with the kept screen has to be on the phone first, or a tap opens an older screen without the words.

**Choices**

- **Pieces of 21 hours, not 23.** The agreement allows 23, and eight of those reach past seven days. A taken pack should not ring longer than the seven days that were agreed.
- **An iPhone is known by its name,** or by having been counted from its own page. A device's row has no kind. To store one at pairing was left out: the phones that are paired already would not have it.
- **Only addresses at the one host the passes name.** The server's own sender allows every host of Apple's push service, and the Pi doesn't.
- **The whole pack is signed, not only its passes** (version 2, the only one). With the passes alone signed, a changed message or address would have been kept by the Pi.
- **The answer is plain text, not JSON:** it is two lines, and the second is the signature.
- **500 when a pack could not be made.** "Off" for a fault would hide it.
- **The public push key is in the start's log line,** so that it can be given to the Pi by hand. It is no secret: every device's page gets it.
- **"Or it has no network" is the first thing the body of the off alert says.** All the Pi knows is that nothing answers.

**Left**

- The iPad and more kinds of messages (slices two and three). The pack has room for both.
- One of the Pi's alerts has no message here yet.
- **Ending a taken pack at once was never tried.** Both ways in the page rest on the phone giving up its old address. To try: turn notifications off and on, send the
  test from the old pack, and expect Apple to refuse it.
- Whether the phone's push address lasts for weeks without use isn't known. The weekly check of a later slice is the answer.
- "It's back" rings like any other alert at night; nobody asked for it to be quiet, and a finished message can't know the hour.

**If this has to come out:** the setting off and a restart. Nothing else uses it.
