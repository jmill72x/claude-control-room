## 183. Backup alerts, set up from the iPhone ("single pane" build 29, boards a935510c and 5637db6d; built 2026-12-23 on `pepper/backup-alerts-1223`, base 854cd7e, not committed; server and page, so a restart and a web build)

How it works: README, "Backup alerts, set up from the phone", and "Counted devices" under Project alerts.

**Why.** ntfy is the way an alert reaches Jeff when JarvisOS can't deliver it, and Jarvis's topic was never made: it waited since 10-17 for a sitting at the mini. The counted device waited for a terminal and a config edit too, so every count was 0.

**May the server write to the Keychain?** Yes, by how it works; not yet seen in this service. It runs in Jeff's login session and already reads its push key at each start through `/usr/bin/security`. Adding an item to the unlocked login Keychain asks nobody, and an item that `security` made is one `security` may read and change, which is what Jarvis's code uses. The push key itself was written from a terminal (`bin/vapid-keygen`). If a prompt did open at the mini, `security` is killed after 20 s, the page says the Keychain didn't answer, and nothing is claimed.

**Choices**

- **Proof is his Yes, for that version of the item.** A version is a hash of the item's attributes, so no hash of the secret is kept. A name made or replaced also clears the old proof, in case two versions ever read the same.
- **Yes and No wait** after a test goes out (3.3 seconds since §185): they come where Send a test was, and a double tap would have proven it.
- **Replace reads first.** A locked Keychain still answers whether the item is there, so without that read a replace went as far as the write before anyone noticed.
- **Face ID for the name, not for a test or an answer.** Those show nothing. The count had none here; §185 gave it one.
- **An iPhone is known by the page's User-Agent.** Good enough against a mistake, which is what the rule is for; against a device that lies about itself there is Face ID (§185).
- **The count is on the device's row,** so a revoke ends it and a phone paired again starts uncounted. Config's list still adds to it.

**Left**

- After it is set up, Jarvis sends one alert with his own code. Only that proves his Python reads the item.
- A device counted in config can't be uncounted on the page.
- A name changed at the Mac twice in the same second could keep its proof.

**To take it out:** revert the commit, restart, build. The name stays in the Keychain and Jarvis's alerts keep using it. 854cd7e ignores the mark on the device's row; without config's list nothing is counted again, and ntfy always goes.

**Checked.** Web 1,108/1,108 (9 new). Server 3,754 tests (27 new), 81 failing in the sandbox, the same names as at 854cd7e there. The changed test files also in `TZ=Asia/Tokyo` and `America/Los_Angeles`. Deliberate breakages, 71: 69 caught; the other two sit behind a second guard and change nothing.
The real `server.mjs` on a scratch home and port, with a stand-in `security` and ntfy and a software authenticator (`backup-real.mjs`, 21 checks): set up, test, Yes, restart, a locked and a silent Keychain, ntfy down and refusing, replace, back to 854cd7e over the same files and forward again, and neither name in the log, the files or `security`'s arguments. Headless Chrome over the real routes with invented data at 390, 820 and 1440 px, light and dark (`check-backup.mjs`, 137 checks), and two neighbours (`check-about.mjs`, `check-copy.mjs`).
**Not checked:** a real Keychain write by the service, a real ntfy post, a real iPhone, iPad or Safari, real Face ID. In the real-server run push was off, so its start line about counted devices wasn't seen there.

