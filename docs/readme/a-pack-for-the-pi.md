# A pack for the Pi (built 2027-01-01, off; no page)

When the Mac mini is off, nothing on it can send an alert. A small machine beside it (the Pi) sees that, and with this it rings JarvisOS on the
owner's iPhone by itself. **It holds no key.** While the Mac is up, the Pi is handed a pack once an hour: finished messages and passes that
run out. The words are in [When an alert says that JarvisOS or the Mac is down](when-jarvisos-is-down.md).

**Only this half is in this repo:** the server makes the pack and hands it out on a socket. Fetching it, carrying it to the Pi, and
sending from it belong to the Pi's own setup.

## What is in a pack

- **Five messages for each iPhone** that takes notifications at that moment: off, waiting for the password, waiting for the login, back, and a test.
  Each is encrypted here for that one phone, so the Pi can send it and can't read it or write another.
- **Eight passes** for Apple's push service, signed here with the server's key. Each is for 21 hours, edge to edge, so together they cover seven
  days from the moment the pack was made. A pass itself ends an hour after its piece: Apple refuses one that ends more than 24 hours after it is used, and
  this leaves at least an hour at both ends for a clock that is off.
- The phone's push address, and how long and how urgently each message goes.

An iPhone is a paired device with "iPhone" in its name, or one that was counted from its own page (Count this iPhone). One with "iPad" in its name never is. So a phone with
another name has to be counted once, or paired again under a name that says it.

**The whole pack is signed** with the server's push key. The answer is two lines: the pack as JSON (`"v": 2`), then the signature (ES256, 64 raw bytes as base64url, no padding), each with its
line break, at most 64 KiB in all. What is signed is `jarvisos-pi-pack-2`, a line break, and the exact bytes of the first line. So whoever checks it does that before reading any of the JSON. A pass is signed
with the same key, but its signed text never holds a line break, so neither signature can stand in for the other. There is no older form and no way to ask for one.

Each request gets a pack made for it, from what the server holds in memory. It is never a file, and no log line, error or page has any of it.

## Turning it on

In `server/config.json`: `"piPack": { "enabled": true }`, then a restart. Absent or anything else is off, and then there is no socket. The
start's log says `pi pack: on, socket at …` or `pi pack: off`. It needs the chat, whose paired devices it reads.

Turned off again, a socket file left from before goes at that start. The Pi still has its last pack, which runs out by itself in seven days.

## The socket

`~/.local/state/jarvis-os/pi-pack.sock`, mode 0600, in the folder only this user can enter. It is not the admin socket: whoever can open it gets a pack, and
nothing else. It is not on the TCP port in any form.

| Asked | Answer |
|---|---|
| `GET /pi-pack` | 200 and the two lines, as plain text |
| the same, with no iPhone that takes notifications, or no push key | 503 `{"error":"off"}` |
| the same, when it could not be made | 500 `{"error":"failed"}` |
| anything else | 404 |

- **After a crash or a restart** the old socket file is still there. It is removed only if it is a socket of this user's that nobody answers on. A file, a
  folder, a link or a socket in use is left alone, and then there is no pack: the log says why.
- **Later too:** the socket is made under another name and gets its own by a link, which fails if the name is taken. Node would otherwise delete whatever has
  that name when the server closes.
- **Four connections at a time,** and no more.
- The log says who it was for only as a number, and only when that changes: `pi pack: handed out, for 1 iPhone`.
- **Packs are counted.** Two within 30 minutes are one line (`pi pack: two were handed out within 30 minutes; the Pi asks once an hour`), said once a day at most, and every 24 hours there is
  one with the number. Nobody is told: it is there for whoever looks. A try by hand counts too, and a restart begins the day anew.
- **On, and for two hours no iPhone to send to, or no push key:** one line in the Feed, and the next one only after it was well again or a restart. Without it the Pi's last pack would run out with nobody knowing. It is looked at every five minutes, and that look only asks whether there is a push key and an iPhone: it makes and signs nothing.

Try it, without showing any of it:
`curl -s -o /dev/null -w '%{http_code} %{size_download}\n' --unix-socket ~/.local/state/jarvis-os/pi-pack.sock http://localhost/pi-pack`

## The public key, for the Pi

The Pi keeps only a pack that was signed with this server's key, so it is given the public half once. Every start with notifications on logs it, and this prints the newest:
`sed -n 's/.*push: notifications on, public key \([A-Za-z0-9_-]\{87\}\)$/\1/p' ~/Library/Logs/control-room.log | tail -1`

It is no secret: a paired device's page gets the same from `GET /api/push/key`. After a new push key the Pi needs the new one, or it refuses every pack.

## If somebody takes a pack

He can ring those five messages on that iPhone, as often as he likes, until the last pass ends (seven days and an hour after it was made).
He can't change a word, can't make a message for another device, can't read a notification, and gets nowhere near JarvisOS or the Mac.
He can't change a pack, or put one together from two, and have the Pi keep it: the signature no longer fits. That
protects what the Pi holds, not the phone: he can still send the five himself.
He learns the phone's push address and the contact address in `push.subject`, which every pass has to name.

Two more things, and nothing in this code can prevent them:

- **He can push a real alert aside.** How long a message is kept, how urgent it is and its Topic are not signed. Sent under a Topic this server uses, one of the five
  takes the place of a real push that still waits at Apple for a phone that is away.
- **He can spoil the address.** A flood, or junk the phone can't open, may make Apple slow or end that address, and JarvisOS's own pushes go there too. Not tried.

**To end it at once, the phone has to give up its old address.** Two ways, and **neither was tried:**

- Turn notifications off and on again on that iPhone (Chat's settings).
- A new push key (`bin/vapid-keygen --replace`, then a restart), **and then open JarvisOS on that iPhone.** The opening is what does it: Apple isn't told of a new key, and the old passes
  still fit the old address until the phone drops it. Every other device has to be opened too, and the Pi needs the new public key.

After either, send the test from the old pack: if Apple still takes it, the old address lives. What is certain is only that the last pass ends. Turning `piPack` off ends nothing at once.

Code: `server/lib/pi-pack.mjs`, `server/lib/pi-words.mjs`. Tests: `server/test/pi-pack.test.mjs`.
