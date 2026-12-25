## 185. Count this iPhone: Face ID, one phone at a time; and the leftovers of §183's review (board 4e1cd956; built 2026-12-23 over 47be1e3, not committed; server and page, so a restart and a web build, in either order: counting works once both are in)

How it works: README, "Backup alerts, set up from the phone", and "Counted devices" under Project alerts. (§184 is another build's.)

**Why.** Ultron's review of §183 (12-23, 0 high, 1 medium, 8 low). The counted iPhone decides whether an alert's backup by ntfy is held back, and any approver cookie could set it: the mini's own browser could count the mini by calling itself an iPhone, and an old iPhone stayed counted, unseen, beside a new one.

**What closes each**

- **M1.** Counting takes Face ID for its own purpose (`backup-alerts:count`). It ends any other page's count, which the page says before the tap and sends as `instead`; another list is a 409. Every page lists who counts. One Feed line for each change; a revoke's line says when it was the counted iPhone.
- **L1** `publish` follows no redirect. **L2** 12 tests in 24 hours, in `backup-alerts.json`, written before the post. **L3** the buttons are held from the first paint and the server takes no answer in the first 3 seconds, counted from ntfy's answer. **L6** a Keychain path that isn't one word is never handed to `security`. **L8** 30 seconds an act, from its request on; statuses asked for together share one `security`.
- **L4** Hide it and Yes blank the clipboard, only when this page's own Copy filled it. **L5** once copied, the name leaves the screen as the page is hidden.
- **L7** a Yes takes a device that has a passkey, without asking Face ID: the mini's cookie has none, and it costs Jeff no tap. A No is taken from any approver device, since it only takes a proof away.

**Choices**

- **Stopping is always open:** no Face ID, no approver mark, also while pairing is closed or the disk is full. Fewer counted only means that ntfy goes too.
- **A device that config lists is not touched:** it counts on, and the page says that a setting on the Mac mini counts it.
- **The Feed line goes by #pepper's way** (`sendFeedAlert`), not as an alert: no ntfy and no push.

**Left**

- A mark set by §183's page, without Face ID, still counts. The start line should say 0 counted before Jeff's first count; if not, the page names it, and his own count ends it.
- L7's second half: a proof written into `backup-alerts.json` by hand counts after a restart. Whoever can write there can change the server.
- A process holding the iPhone's own cookie can still send tests (12 a day), answer them, and stop the count. It can't count.
- Whether iOS takes its app-switcher picture before or after the name is off the screen is not known.

**To take it out:** revert the commit, restart, build. By its code 47be1e3 reads the same files: the mark is the same field, and it ignores the tests' times.

**Checked.** Web 1,154/1,154 (7 new). Server 3,818 tests (17 new), 81 failing in the sandbox, the same names as at 47be1e3 there. The changed test files also in three other time zones. 64 deliberate breakages, all caught. Headless Chrome over the real routes with invented data at 390, 820 and 1440 px, light and dark (`check-count.mjs`, 210 checks).
**Not checked:** the real `server.mjs` (the agent fence refused the rehearsal's line; the kit is made, `count-real.mjs`), a real Feed line, Keychain, ntfy post or Face ID, and a real iPhone.

