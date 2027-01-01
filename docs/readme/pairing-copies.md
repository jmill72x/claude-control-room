### Pairing closed over a lost file: put a copy back

If `devices.json` or `passkeys.json` is lost or damaged, the next start closes pairing
([why](approvals-as-buttons.md), "When a pairing file is lost or unreadable"), and with `devices.json` at fault no
device can open the page at all. Both files go back together, at the Mac, in a terminal, in the checkout the
service runs from:

```sh
bin/pair-copies                                          # the copies, the newest first
launchctl bootout gui/$(id -u)/<the server's label>      # stop the server
bin/pair-copies put-back <number>                        # shows what is in it, and asks
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/<the server's label>.plist
```

Take the newest one. Its line has a date, how many devices and how many with Face ID, and nothing else. The server's
start line (`pairing: … devices paired`) then says that it worked, and each phone and tablet opens as before. One
whose push address was lost with the file sends it again when its page is next opened; until then its line says "seen never".

**Shortcut keys** made by a device that is not paired in the copy (one paired since, say) end at the next start and have to be
made again. It says so before it asks. A later put-back does not bring them back.

**If it says CAREFUL,** the copy is from before a device, its mark to allow, or a Face ID passkey was taken off, and
putting it back would undo that. Each one is named, and a `yes` is not enough: it wants `bring them back` typed. Stop
there if a lost or sold device is among them, and look for a later copy. It is told from every later copy and from the
files that are there now; a later copy that is damaged counts as not knowing, so that asks as well.

**A copy with no device paired in it** (kept after the last one was revoked) wants `start with no device` typed. Every phone and
tablet then has to pair again, and the Mac approves the first pairing code by itself, as on a new install: whoever can run a
command there could pair a device. Its line in the list says so too.

**What it never does.** It puts nothing back while a server runs or may run, since that one would write its own
lists over it; nor a copy that is damaged or has only the devices in it, whatever is typed; nor one
with which pairing would still be closed (from before the first Face ID, say: the break-glass in
"When no device can confirm" is the way then). The files that were there stay beside the new ones, as
`<file>.before-<time>`.

**How the copies are made** (`server/lib/pair-copies.mjs`):

- **When:** a device paired, revoked or forgotten, an approver mark, a passkey; and at a start that finds another pair
  than the newest copy's (an edit by hand, or the first start with this). Not when only a last-seen time, a push
  address, the count mark or a passkey's counter moved.
- **What:** one file for both lists, so its halves are always of one moment; with a checksum; fsynced under another name,
  then renamed; 0600. The newest 10 stay.
- **Where:** `~/.local/state/jarvis-os/pair-copies/` (0700), outside the data folder, which a clean or a wipe takes whole.
  The agents' sandbox can't write there. It can read there, as it can't in `server/data/chat`, so a copy takes a fixed list of
  fields; one that is added to a row later stays out until it is put on the list. Of a device: its id, name, pairing date, the hash of its random
  token, when it was revoked, its mark to allow. Of a passkey: its device, its id, its public key, the site it is for, its
  counter. None of them opens anything. Not in it: the push address, the count mark, the login and the last-seen time.
- **While pairing is closed** there is no good pair to copy. A revoke made then is kept as the devices alone,
  which can't be put back but shows who was taken off.
- **If a put-back is cut short between the two files,** pairing is closed, even with the note of what was there gone: the passkeys
  go in first and the devices last, and a passkey list with no device list is never taken for a new install. Run it again. (Only with
  `passkeys.json` and the note both lost beforehand are the two files missing for a moment with nothing to say so.)
- **One that can't be written** holds nothing up. It is said in the log and by a push ("Pairing backup not written"), and
  tried again every 5 minutes. A revoke whose copy was never written, with both files lost after it, is the one case the
  CAREFUL can't know of.

Nothing else can put one back: the server never does, and there is no route, card or button for it. `put-back` also
refuses to run without a terminal. That stops a script's slip, not a program of this user's that is set on it, which could
write the two files anyway ("What this does not close").
