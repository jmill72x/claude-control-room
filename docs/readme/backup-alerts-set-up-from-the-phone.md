### Backup alerts, set up from the phone (boards a935510c, 5637db6d; 2026-12-23)

The lead's own alert code sends through ntfy when JarvisOS can't deliver. It reads its topic from
the login Keychain, item `ntfy-topic`, account `jarvis`. That is another topic than this server's
own (account `claude-control-room`, below), which nothing here reads or changes. **If JarvisOS is
down**, in Chat's settings under Notifications, makes that topic and proves it:

1. **Set up backup alerts**, Face ID: the server makes a random name (`jarvis-` and 26 characters,
   130 bits), stores it and shows it once, with **Copy the name** and the steps for the ntfy app.
2. **Send a test**: one ntfy post in fixed words, `Backup alert test: details are in JarvisOS.`
3. "Did it arrive in the ntfy app?" **Yes, it arrived** makes the row say "Set up", with the day.
   Until then it says that it isn't proven; that ntfy took the test proves nothing.

**Show the name** and **Replace it** take Face ID again. The code is `server/lib/backup-topic.mjs`
and `backup-routes.mjs`, and on the page `BackupAlerts.jsx` and `lib/orbit/backup-alerts.js`.

- **The name is the only lock on that topic:** whoever has it can send alerts there and read them.
  It is in the body of the three answers behind Face ID (`make`, `show`, `replace`), sent
  `no-store`, and nowhere else: no log line, file, event, push, address or error. `security` gets it
  on stdin, never in its arguments, and is not started at all for a Keychain path that isn't one
  plain word. On the page it lives in memory alone and goes after five minutes, with **Hide it**,
  when the settings close, or, once copied, as the page is left for another app. **Hide it** and
  **Yes, it arrived** also write a blank over the copy on the clipboard; the page says to copy
  something else when neither was tapped.
- **Nothing is overwritten unsaid.** Set up is refused when there is a name, and `security` runs
  without `-U` there, so a race can't overwrite one either. Replace works only on the very version
  the page showed. Every write is read back before it is said to have worked.
- **Proof belongs to one version of the item,** known by a hash of its attributes (its dates),
  never of the name. A name changed at the Mac, or replaced, is unproven again. The proof and the
  test that waits for an answer (an hour at most) are in `server/data/backup-alerts.json` (0600,
  gitignored). A Yes takes a device where Face ID is set up, though no Face ID sheet. Yes and No are
  held for 3.3 seconds after a test, and the server refuses an answer in the first 3.
- **Tests:** at most 5 in 10 minutes and 12 in any 24 hours, whatever became of them. The times are
  in the same file, so a restart gives none back. ntfy.sh's daily allowance is shared with the
  real alerts.
- **What went wrong is said:** ntfy refused (with its number; a redirect is one, and is never
  followed), no answer from ntfy, the Keychain is locked, or it didn't answer. A `security` that
  hangs is killed after 20 s, and one act ends within about 30 s in all, the wait behind another act
  included. Nothing is written or sent when too little of that is left to see what came of it. A
  locked Keychain is never read as "not set up".
- **Count this iPhone** decides whether the ntfy backup is held back ("Counted devices" under
  Project alerts), so only the owner can do it: Face ID for that act alone, on an iPhone's page (by
  its User-Agent), with notifications on. A cookie with no passkey, such as the Mac mini's own
  browser's, can't count itself. **One iPhone counts at a time.** The page names the one a tap would
  end, and the server refuses a page whose list is out of date. The mark is on the device's row in
  `devices.json`; a revoke ends it, and says so.
- **Who counts is on every page's row,** by name, with the day it was paired beside a name that
  comes twice and a note beside one that config counts. Each change is one line in the Feed, by
  #pepper's way and never by ntfy.
- **Stop counting it** takes only the counted iPhone's own page: no Face ID, no approver mark. It
  holds even when the disk is full, which it says, until a restart.
- **Who may:** every other write needs the owner's login, a paired device that may approve, and the
  page's own origin; a Shortcut key is refused. Any paired device can read the state, never the
  name.

The routes are in the head of `backup-routes.mjs`.

