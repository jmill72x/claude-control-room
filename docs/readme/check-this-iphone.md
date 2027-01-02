### Check this iPhone: the page measures itself (board d7c6fd63; built 2026-12-23)

**Check this iPhone** (or iPad, or Mac: it names the device it is on) is a row in Chat's settings,
under the backup alerts. One tap, and the page goes through its own screens in about six seconds,
then asks for two things only a person can do: **type one letter** and **tap one test
notification**. It ends with "56 of 56 fine", or names what is not, or says "Not finished". The
lead gets the same as one Control Room event.

What it measures, 56 checks:

- **On each of six screens** (Chat's settings, Overview, Board, Feed, Files, Chat): it comes up;
  nothing is wider than the screen; a finger can reach every button, with nothing over it; none is
  under 24 px; no line in the browser's own error words ("Load failed"); no script error; none of
  its requests refused or broken.
- **Once:** script errors before the check, the newest page, the worker that shows notifications,
  the kept screen for when JarvisOS can't be reached, the words a message that fails would show,
  nothing sent, Reduce Motion, the newest message above the message box, the letter, the box over
  the keyboard, no zoom, the page back in place after the keyboard, notifications on, the test one.

**It is harmless.** While it runs the page's `fetch` lets through reads and two writes of its own
(`MAY_SEND` in `device-check.js`); any other is refused before it leaves and is itself a finding.
It taps nothing: a button is only looked up at its place. The letter goes into a box of the check's
own, never the draft. It does not start while something is unsent, words on a Needs you card
included (they hold a new build's reload back too). The one trace it leaves is the
event's line in the chat, plus the day's counts of its own.

**It is honest.** Four results: fine, not right, not finished (with why: too slow, no answer, page
hidden, stopped, closed, passed over) and not asked (this device has no such thing). One check not
finished and the title is "Not finished", never a count that is "fine". Leaving the page ends the
check, except while the notification is on its way: Notification Center hides the page too. That
wait, 2 minutes, outlives a reload, because iOS may open the notification's address anew. On an
iPhone, a keyboard the page couldn't see (what can be seen shrank by less than 40 px) is "not
finished"; on an iPad or a Mac, which may have keys of their own, it is "not asked".

**It gives way.** The two steps that wait for a tap end as "not finished" after 5 minutes, and Done
works while Jarvis is still being told, so no card stays under the cover. A new button takes no tap
for its first 0.7 seconds. One run at a time in a browser, held by the browser's own lock
(`check-claim.js`): another tab can't start one, or end this one, and a notification that opens
there is passed on to the tab that waits, also when that other tab was open before the check began.
A cover that can't be drawn takes the check with it, and the page can send again. After its third
failure no check starts on that page until it is loaded again, and the section says so.

**What leaves the page:** the ids of the checks, whole numbers, keys from fixed lists, the kind of
device, whether it is the Home Screen app, and its size. The server takes that shape and nothing
more (`device-check-text.mjs`), writes the lead's sentence itself, and adds the iOS and browser
versions from the request's header as numbers.

| Request | What it does | Limits |
| --- | --- | --- |
| `GET /api/device-check/redirect` | a redirect, asked for so that the browser throws its own error for a failed request | |
| `POST /api/device-check/push` | one test notification to the device that asks | 15 s apart, 6 an hour, 20 a day |
| `POST /api/device-check/report` | the event for the lead | 4 KB, the same report once, 6 an hour and 20 a day in all |

Each needs the owner's login and a paired device's cookie, and the two writes the page's own origin
and no Shortcut key. No approver mark. The test notification has fixed words, a tag and an address
of its own (`/#check/<ref>`, which is how the page knows that this one was tapped). It moves no
badge and counts as no alert that landed.

**It can't see** how a page looks, reads or sounds, a card or a sheet that wasn't open, Face ID, the
lock screen, the microphone or photos. The page says so under every result.

Code: `device-check.js` (the lists, the words and the rules), `check-run.js` (one run, step by
step), `orbit/checkPage.js` (what measures), `orbit/deviceCheck.js`, `DeviceCheck.jsx`, and on the
server `device-checks.mjs` and `device-check-text.mjs`. The server keeps its own copy of the lists
and words, since it may load only two of the page's files; a test holds the two equal. A new screen
goes into `SCREENS` in both, and into `UP` and `HASH` in `checkPage.js`.

