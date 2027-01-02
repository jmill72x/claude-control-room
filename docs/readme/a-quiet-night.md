### At night an alert that can wait makes no sound (built 2026-12-30)

From 23:00 to 07:00 by the Mac mini's clock, an alert that says itself that it can wait reaches the iPhone and iPad at once, but without a sound. It lies on
the lock screen and in Notification Center in the morning. Nothing is held back until 07:00, so a restart of the server can lose nothing.
These are the silent hours of everything here since 2026-12-31: one pair of numbers in `server/lib/night.mjs`, and the same pair for the page in
`web/src/lib/orbit/reminders.js`, which a test holds equal. Before, the reminders, re-sends, wake-ups and the heal cards' pushes stopped at 22:00. Only the question of the
day keeps an evening of its own: it ends at 9 PM.

| At night | |
|---|---|
| No sound | A local script's alert and a project's alert with the severity `info`; the device copy of one of the server's own alerts whose ntfy priority is `low` or `min` (since 2027-01-02 that is "N sessions are waiting on you" when all of them only sit idle) |
| Sounds as by day | Everything else: approval cards and their reminders, "New message", Jarvis offline or down, every `warning` and `critical` alert, limit warnings, the write token, a reminder he set. Also an alert with no severity or an unknown one, and any kind of push added later |

A script that sends a leak, a sign-in or a server that is down as `info` would be silent too: the severity is the sender's word, and this reads nothing else.
Where an alert is kept is unchanged: its Feed entry is written by the program that raises it, before the push.

**What iOS allows** (read 2026-12-30, not yet heard on a real iPhone or iPad)

| Question | Answer |
|---|---|
| A notification without a sound | Yes, `silent: true` in the push. The standard: "no sounds or vibrations should be made" ([Notifications](https://notifications.spec.whatwg.org/#silent-preference-flag)). WebKit's push service on iOS sets the sound of a notification only when `silent` isn't true (`platformShouldPlaySound` in [WebPushDaemon.mm](https://github.com/WebKit/WebKit/blob/safari-7621-branch/Source/WebKit/webpushd/WebPushDaemon.mm), a 2025 Safari release branch, and the same on main) |
| A push that shows nothing | No. ["No silent push messages are allowed"](https://webkit.org/blog/16535/meet-declarative-web-push/), and Safari takes the permission away from a site that does it ([Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)) |
| The `Urgency` header | Only when a push is delivered: at once, or with an eye to the battery (the same page of Apple's, and [RFC 8030, 5.3](https://www.rfc-editor.org/rfc/rfc8030#section-5.3)). The service doesn't even pass it on to the device, so it never decided about sound |
| Keeping the screen dark | No. WebKit sets no interruption level, and the ordinary one ["lights up the screen"](https://developer.apple.com/documentation/usernotifications/unnotificationinterruptionlevel). So the screen may light for a moment |
| Focus | His own setting on the device, by app: it holds back all of JarvisOS or none of it ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)). A push can't ask to get through. With JarvisOS allowed in Sleep, cards sound and these alerts don't |

**How it works.** `server/lib/quiet-night.mjs` says which alerts and when (the hours are those of `night-card.mjs`), and `send` in `server/lib/chat-push.mjs` asks it as each push goes
and adds `silent: true`. The log says `push: it is night, so the alert push to <device> went without a sound`. iOS 18.4 and later shows the push by itself. For an older one and other
browsers `web/public/sw.js` passes it on, under a tag of its own: a push that takes another's place makes no sound there, so an alert that must be heard never takes a silent one's.

- **A push is quiet or not by the time it is sent.** A phone that was off all night gets it without a sound when it comes on.
- **ntfy is another app.** A project's job sends its own ntfy as well while no phone is counted ([Project alerts](project-alerts.md)), with that program's own priority, and nothing here makes that one quieter.

**To turn it off:** `QUIET_NIGHT_ON = false` in `server/lib/quiet-night.mjs`, and restart the server; and take the sentence about it out of `web/src/lib/orbit/push.js`, where Chat's settings
say it. Tests: `server/test/quiet-night.test.mjs`, and two in `web/test/orbit-push.test.js`.
