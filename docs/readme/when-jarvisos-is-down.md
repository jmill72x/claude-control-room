# When an alert says that JarvisOS or the Mac is down (built 2027-01-01)

A machine beside the Mac mini can see that the mini or JarvisOS is down and send a push by itself. **The Pi sends them,** from a pack of finished
messages that this server makes for it: [A pack for the Pi](a-pack-for-the-pi.md). It is built and off until `piPack` is turned on and the Pi has its own half.
`page` has no sender yet. This page has the words, the addresses, and what each opens. The screen itself,
and what it does when JarvisOS can't be reached without an alert, is in the README, "When JarvisOS can't be reached".

## The addresses

A down alert's `navigate` is JarvisOS's own address, a `#down/` and one word:

| Address | Send it when | The screen says |
|---|---|---|
| `/#down/off` | Nothing answers, on the home network or the tailnet | **The Mac mini is off or has no network.** Check its power and the Wi-Fi. Until it is back, nothing reaches Jarvis: not the Claude app, not Termius. That is what the alert said. If the Mac looks fine, check that Tailscale is on. |
| `/#down/unlock` | It restarted and waits for the disk's password | **The Mac mini is waiting for your password.** It has restarted. Type the password at its keyboard. Until then, nothing reaches Jarvis: not the Claude app, not Termius. That is what the alert said. If the Mac looks fine, check that Tailscale is on. |
| `/#down/login` | The disk is unlocked, nobody is logged in | **The Mac mini is waiting for you to log in.** Log in at its keyboard. Jarvis starts after that. Until then, nothing reaches Jarvis: not the Claude app, not Termius. That is what the alert said. If the Mac looks fine, check that Tailscale is on. |
| `/#down/page` | JarvisOS doesn't answer, and the mini does **over the tailnet** | **JarvisOS isn't answering, but the Mac mini is on.** Open the Claude app and tell Jarvis. Jarvis should still answer there. Termius works too, if Tailscale is on. |
| any other word | Never on purpose: a kind that is newer than the phone's page | **Something is wrong with the Mac mini or JarvisOS.** Check that the Mac mini is on and logged in. If it is, Jarvis should still answer in the Claude app. Termius works too, if Tailscale is on. |

Under each stands "JarvisOS opens by itself when it's back."

- **The word is 1 to 12 small letters, `a` to `z`.** No slash after it, no query, nothing that differs from one alert to the next. The screen
  looks it up in a fixed list and never shows any of the address.
- **`page` needs the mini's tailnet address to answer.** With only the home network answering, Termius would not get through from
  outside, and the screen would promise what isn't so.
- **Why nothing works in the first three.** The Mac's Tailscale, Jarvis and the JarvisOS server all start with the login, not before it.
  An SSH login on the home network may get further, but there is no Jarvis to talk to until somebody has logged in.

## The five messages

| Message | Title | Text | A tap opens |
|---|---|---|---|
| `off` | **The Mac mini is off** | Or it has no network. Check its power and the Wi-Fi. Until it is back, nothing reaches Jarvis: not the Claude app, not Termius. | `/#down/off` |
| `unlock` | **The Mac mini needs your password** | It has restarted. Type the password at its keyboard. Until then, nothing reaches Jarvis: not the Claude app, not Termius. | `/#down/unlock` |
| `login` | **The Mac mini needs you to log in** | Log in at its keyboard. Jarvis starts after that. Until then, nothing reaches Jarvis: not the Claude app, not Termius. | `/#down/login` |
| `back` | **The Mac mini is back** | It answers again. Jarvis can take a few minutes to start. | `/#overview` |
| `test` | **A test from the Pi** | Nothing is wrong. The Pi sent this by itself, without the Mac mini. | `/#overview` |

They are in `server/lib/pi-words.mjs`, and a test holds this table to it. The Pi never sees them: each reaches it encrypted for the phone. A change of
words reaches the Pi with the next hourly pack.

## The rest of the push

```json
{"web_push": 8030, "notification": {"title": "The Mac mini is off", "body": "Or it has no network. …", "navigate": "https://<jarvisos>/#down/off", "tag": "jos-down"}}
```

- **`tag` is `jos-down`, for every kind and for "it's back".** The worker (`web/public/sw.js`) takes only that tag for these
  addresses; under another one a tap opens the Chat.
- **"It's back" opens `/#overview`,** under the same tag.
- **No `app_badge`:** it is no unread message.
- **Title and body must say it all by themselves,** because the phone may show the push and then open nothing.
- **Don't count on "it's back" taking the down alert's place on an iPhone.** iOS 18.4 and later shows these pushes without our worker, and as read in
  WebKit's source the same `tag` doesn't replace there. An old alert may stay on the lock screen, and a tap on it is harmless: the
  screen asks the server at once and opens JarvisOS.

## What a tap does

- **JarvisOS is closed:** the worker answers `/#down/…` from the kept screen at once, without asking the server. The screen asks the server
  by itself, at once and then every five seconds, and opens JarvisOS at `/` when it answers.
- **JarvisOS is open** (the same address with another `#`, so nothing loads): the page asks the server for a small file, three seconds at most. An
  answer means all is well, and the page stays as it is. No answer, and it loads itself again, which brings the screen. **It never does that
  while something is unsent or being typed,** or where no whole screen is kept: then the page stays, on the tab it had, and its header says "Can't reach
  the server". (`web/src/lib/orbit/down.js`, `web/src/orbit/downWatch.js`)
- **The kept screen is open already:** its words change to the alert's.
- **No screen is kept, and the server answers:** the page comes at that address. It puts its own address back and asks nothing, since the server has just sent it.
- **A phone that has not opened this build yet** gets its older screen, without the kind's words.

To add a kind: a `<template id="down-…">` in `web/public/offline.html`, its word in `KINDS` in `offline.js`, a row in both tables above, the new hashes in `sw.js`, and its
message in `server/lib/pi-words.mjs`. The phone has it after its next opening with the server up, so the page goes first and the sender after it.

Tests: `web/test/orbit-unreachable.test.js`, `web/test/orbit-down.test.js`, `web/test/orbit-push.test.js`.
