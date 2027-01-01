### Shortcut keys: an iPhone Shortcut sends into the chat (Jarvis OS; live since 2026-11-12, off by default)

Three iPhone Shortcuts reach the chat without the page: one shares a link, text, a photo
or a file from the share sheet, one takes a dictated question through Siri, and a
location automation says the owner arrived home. Design, the auth options that were weighed, the review's
findings and what is not verified: `docs/design/2026-11-12-jarvis-os-shortcuts.md`. The
steps on the phone: `docs/jarvis-os-shortcuts-setup.md`. Code:
`server/lib/shortcut-keys.mjs`, `server/lib/shortcut-routes.mjs`, the `presence` source in
`server/lib/events.mjs`, and for shared files `server/lib/multipart.mjs` and
`server/lib/heic-convert.mjs`; tests in `server/test/shortcuts.test.mjs`,
`multipart.test.mjs` and `heic-convert.test.mjs`. **Off unless
`config.json` has `chat.shortcuts: true`** (and the chat itself is on); off, every
`/api/shortcut/*` path is a 404 and the page shows nothing of it.

- **A Shortcut key is not a paired device.** It is 32 random bytes (`jsk_…`), kept as a
  sha256 only in `server/data/chat/shortcut-keys.json` (0600), sent as `Authorization:
  Bearer` and never as a cookie. Exactly two routes take it, `send` and `event` below. It
  can't read the thread, open the stream, list or revoke devices, pair, or answer a
  permission: those take the device cookie, and the tests try each with a key sent as a
  header and as a cookie. At most 4 active keys; a revoked or expired one keeps its row
  and holds no place.
- **A key not used for 30 days stops working** (`KEY_IDLE_DAYS` in
  `server/lib/shortcut-keys.mjs`, a constant, not a config key). A use is a message the
  key made or a presence report the server took (also one the events kill switch kept
  from the lead); `send` and `event` call `keys.used(id)` then and at no other time. A
  refused request (a bad body, over a limit, switched off), a repeat answered as the
  first, and the key merely being read are not uses, so nothing keeps a key alive without
  a message, an event or a counted report. Each use starts the 30 days again (`lastUsedAt`, written at most
  once a minute; a write that fails is logged). A key with no last use on file (never
  used, or made before the rule) counts from `createdAt`; a row with neither time has
  expired. Nothing is stored for the expiry itself: `keyExpired` works it out from those
  two times on every request and listing, by this machine's clock. An expired key can't
  send and holds no place, and only a new code and a new key bring the Shortcut back.
  **It can still be revoked, and should be when the phone is gone:** expiry is worked out,
  a revoke is on file, so only a revoke holds if the clock is set back or an older build
  runs. A revoke by id takes the row whether it works or has expired; a revoke by name
  takes the working key of that name when there is one (a phone paired again keeps its
  name) and an expired one only when no working key has it; revoking a device takes
  every unrevoked key it made, expired ones too. An expired key's request gets a 401
  with a `say` of its own (below), given only to a request that carries the real key.
- **Pairing never shows the key.** A paired device makes a one-time code on the page (Chat
  settings › Shortcut keys › New key: `POST /api/shortcut/keys {name}`, the owner's login
  first, then the write guards and the device cookie), or `bin/chat-pair shortcut-code <name>` asks for one on the machine
  (made only once an approver device confirms the ask with Face ID, and refused when none has Face ID set up: "What the admin socket does alone", above; staged 2026-12-08): 6
  letters, 10 minutes, one at a time (a new one replaces the last), dead after three wrong
  tries. The Shortcut sends it once (`POST /api/shortcut/pair {code}`) and the answer
  carries the key, which the Shortcut saves to a file on the phone; the other Shortcuts
  read that file. iOS gives a Shortcut no Keychain field, so the choice was between plain
  text inside each Shortcut and a file outside them: the file is never on screen or the
  clipboard and doesn't travel with a shared Shortcut.
- **A key's name is plain ASCII**: letters, digits, spaces and `. _ ' -`, 22 at most,
  refused otherwise and never cut to fit (a phone keyboard's curly apostrophe is made a
  plain one first). A message's `device` is the name plus the mark below, and the store
  cuts `device` at 40 UTF-16 units, so a 22-unit name can never push the mark out; no
  brackets or commas, so a name can't imitate it. A name read back from a file edited by
  hand that is not plain is sent as `unnamed key`. A new key's name may not look like a
  key id either (16 letters or digits with no space; board 70cb9658): a revoke takes an
  id first, so a key named like another's id would make a revoke by that name take the
  other key. `chat-pair shortcut-revoke` prints the id of the key it revoked.
- **A key remembers the device whose code made it** (`madeBy`, shown on the page; the
  device's id stays on the server). Revoking that device revokes every key it made that
  is not revoked yet (expired ones too) and drops a code of its that is still waiting,
  each reported like any key revoke. That revoke runs only while Shortcut keys are on,
  so **every start with keys on sweeps too** (board 0fa88ee3, L4): once the device list
  and the keys file are both read, each key not revoked yet whose `madeById` names no
  active device (one revoked while keys were off, one whose row `forget-revoked` took
  out, one whose revoke could not be written) is revoked and reported like any key
  revoke, by "the start's sweep", and a `shortcuts:` line counts them. A key with no
  `madeById` (made by `chat-pair shortcut-code` on the machine; every key a device made
  has one) has no device to go with and stays. When the keys file can't be written, by
  the sweep or by a device's revoke, each key is still alerted, with "the keys file could
  not be written, so this holds for this run only", and the next start's sweep revokes
  it again (board ee05add0). One key's revoke (the page's Revoke, `chat-pair
  shortcut-revoke`) whose write fails is alerted the same way, saying the key works again
  after a restart unless the revoke is made again (its maker may be active, so no sweep
  takes it), and answers 507 "revoked for this run only; the keys file could not be
  written …", which the page and `chat-pair` show. Until a write of the keys file lands
  (any write: it is the whole list), a revoke of that key by its id or name tries the
  write again instead of answering "no such active Shortcut key" (board 334dbd97). A
  device's revoke whose own write failed says the same of its keys. Meanwhile the key's
  row is marked `unwritten`: the page lists it with Revoke again, `chat-pair shortcuts`
  says it on its line, and a later write of the file that carries it is alerted, "written
  to the keys file with a later change", naming who made the revoke (board 70cb9658). The
  page's Revoke again sends `DELETE /api/shortcut/keys/<id>?again=1`, which only tries a
  held revoke's write: none held (a restart brought the key back, or it is on file), it
  answers 409 with why and revokes nothing. A try again that fails as well is logged, not
  alerted again (board 55d78cd7). When the device list can't be trusted
  (its file broken, or gone with pairing closed), no active device is known, so the
  sweep revokes nothing and the line says so: it never takes a key whose maker may be
  active.
- **The Shortcut's side refuses a browser.** `pair`, `send` and `event` answer 403 to any
  request with an `Origin` or `Sec-Fetch-Site` header (a Shortcut sends neither, a page
  always sends one), want JSON (`send` also takes a form, below), and want the owner's
  tailnet login from the proxy like every chat route. So a key is useless off the tailnet,
  and to a web page.
- **`POST /api/shortcut/send`** takes `{text?, shared?, via?, clientId?}` and nothing else
  (no reply target; any other field is a 400; files come as a form, the next entry). It appends with the same store
  call as the page's route (`from: jeff`, `kind: chat`, `state: queued`), so the channel's
  line for it has the page's fields. Its `device` is the key's name and how it came,
  `<name> (Shortcut, Siri)`, `(Shortcut, share)` or `(Shortcut)` (`via`: `siri`, `share` or
  absent); the thread shows "via Siri Shortcut" or "via share sheet" under the bubble.
  **`text` is the owner's words; `shared` is outside content.** When `shared` is exactly
  one `http(s)` link of at most 300 characters to a public host name (a DNS name with a
  dot and a lettered last label: no IP literal in any spelling, no `localhost`, no bare or
  private-network name, no tailnet name under `ts.net`; no white space, no credentials), it goes into the text as `URL`
  rebuilt it, under the fixed line `Shared link, outside content:`. Any other shared text
  (a longer link included, up to 100,000 characters) becomes a `text/plain` attachment,
  `shared-text.txt`, which the channel already marks as data; the text is then the note or
  the fixed line "Shared from the share sheet: the text is attached." That attachment's
  bytes are not sniffed (`putAttachment`'s `textOnly`), so words that begin like a PDF or
  a picture are still stored and served as text. The page shows a PDF or a text file as a
  chip ([a file in Chat](a-file-in-chat.md); the server sends both with `Content-Disposition: attachment`), and only image types as
  pictures.
- **A shared photo or file comes as a form** (2026-11-12). `send` also takes
  `multipart/form-data`, which is what a Shortcut's "Get Contents of URL" sends for a Form
  body with a File field: the same four fields as text parts, and up to 4 parts named
  `file`. No other route takes a form, and no route takes
  `application/x-www-form-urlencoded`: a Shortcut never sends it, and Node's reader for
  it (`URLSearchParams`) takes seconds for a megabyte of `a&`, with the whole server
  waiting, so it is refused by its type like any other body (a 415). A form needs no
  preflight from a page, so the JSON rule is not what keeps
  a page out here; the two rules beside it are: any `Origin` or `Sec-Fetch-Site` header is
  a 403, and the key travels in `Authorization`, which no page's form can set. The key is
  checked before a byte of the body is read. The body is held whole, 25 MB at most; one
  over that is still read to its end and dropped, up to 64 MB, so the refusal reaches the
  Shortcut as a line it can show, and past 64 MB (by `Content-Length`, or as it arrives)
  the connection is cut. The body has 120 s to arrive, by a timer of the read's own (a
  408, and the connection goes with it), and a request that closes or fails before its
  end is over at once, so nothing holds a place for good. A text field with more bytes
  than four times its limit in characters is refused before it is decoded.
  `server/lib/multipart.mjs` is the reader: no dependency, strict
  (the body begins with its boundary, 16 parts, 4 KB of headers a part, no encoded parts,
  `filename*` not read), and a part's bytes are a view into the body, never a copy.
  **The kill switch and the key are looked at again** as soon as a form's body is in,
  before each conversion, and just before the message is made (that last look for a
  JSON body too): a switch thrown, or a key revoked or run out, while a share was on
  its way makes no message, and the share's counts and files go back.
  - **The bytes decide what a file is** (`classifyFile`). The chat store's `sniffType`
    reads the first bytes (PNG, JPEG, WebP, HEIC, PDF). The part's declared type and its
    name's ending are only what the file claims to be: a declared type outside the list
    is refused whatever the bytes are, and a claim of another family (photo, PDF, text)
    than the bytes is refused as dressed up (a PDF named `.png`, words typed
    `image/jpeg`). Text has no first bytes to go by, so a file is text only when it
    claims to be (`text/plain`, `text/markdown`, or a `.txt` or `.md` name with no type),
    is valid UTF-8 and holds no NUL. A file is 10 MB at most, the store's own cap, and the
    store sniffs it again when it keeps it. One refused file refuses the whole share.
  - **A HEIC photo is refused unless config says to convert it.** The lead can't open
    one. By default (`chat.shortcutHeic` absent or `"refuse"`) the Shortcut is told
    "Jarvis OS does not take HEIC photos. In the share sheet tap Options, choose Most
    Compatible, and share again.", whatever the file is named or typed, and the phone
    is where a photo becomes a JPEG (a Convert Image step in the Shortcut, which also
    takes out its place and time; `docs/jarvis-os-shortcuts-setup.md`). With
    `chat.shortcutHeic: "convert"` the server converts it instead
    (`server/lib/heic-convert.mjs`): macOS's own `/usr/bin/sips`, run with a list of arguments
    (no shell), an environment empty but for `xcrun_nocache=1` and a 20 s limit ended by SIGKILL, in a new 0700
    folder under the temp folder that is removed whatever happened. The photo's size is
    read first (`sips -g`, which parses the file's container but decodes no pixels), and
    one over 120 megapixels is refused before its pixels are decoded;
    a JPEG over 10 MB is made again with its long side at 4096 px when the photo is
    larger than that, and refused otherwise or if still too large; what comes back must
    begin like a JPEG. At most 2 conversions run at once, across every key and the page; the rest wait
    their turn. A key has 30 conversions in 10 minutes and 200 a day, counted when its
    share is taken and never given back, so photos that fail to convert can't be sent
    without end. A conversion that fails is one log line of fixed words,
    `shortcut: <name> (Shortcut, share): a HEIC photo could not be converted (<why>)`,
    where `<why>` is `timeout`, `unreadable`, `too large` or `failed`, never a path or the
    tool's output. **Converting runs the system's image
    decoder on bytes from outside, as the owner's user and with no sandbox, which is why
    it is off by default**; turn it on only as a risk taken knowingly (the review asks
    for a `sandbox-exec` wrap first, which is not built). A machine with no `sips`
    refuses as well. A photo that is not HEIC is kept as it arrives, metadata included.
    **From the page** (board 851e7078, since 2026-12-22) the same setting and the same converter
    apply. Safari reads HEIC itself and sends a JPEG, so this is for a browser that can't, like
    Chrome on a computer. Such a photo was kept as a HEIC, which the lead can't open. Now it is made a
    JPEG, or refused with a 415 whose words say to send a JPEG or PNG, or to send it from the iPhone; the
    bubble keeps the text and has **Choose another photo**. A paired device has the same 30 in 10
    minutes and 200 a day, and a photo being converted counts among its 8 waiting uploads.
    The JPEG's metadata (place, time, camera) is taken out by
    `server/lib/jpeg-clean.mjs`, all but which way up it goes, as the page's own resize does for
    the photos it can read. A failure's log line is `chat: a HEIC photo from <device> could not be
    converted (<why>)`. Tests: `server/test/chat-page-files.test.mjs` and `jpeg-clean.test.mjs`.
    While a share waits (for its body, or for the photo before it), the kill switch and
    the key are looked at again before each conversion.
  - **A file's name is outside text** that the lead and the page both see. A text file
    is kept as `shared.txt` or `shared.md`, never under its own name. For a photo or a
    PDF only the last path part is used; hidden code points are dropped first
    (`server/lib/hidden-chars.mjs`: controls, direction and zero-width characters, and
    what draws as nothing, the Hangul fillers among them, which Unicode calls letters);
    then letters, digits, spaces and `. _ ( ) -` stay and anything else
    becomes `_`; 60 characters at most; and the ending is the one for what the file is
    (`IMG_1.HEIC`, converted, is `IMG_1.jpg`). The message's text is the note, or the
    fixed line "Shared from the share sheet: a file is attached." (or "N files are
    attached."); the log says how many files, never a name. Each file is an attachment on
    the owner's message, so the channel marks it as data (`attachments_are_data`) and
    nothing in it is the owner's words.
- **`POST /api/shortcut/event`** takes `{"event": "arrived-home"}` and nothing else. No
  text travels: the line is the events module's template, `Presence: arrived home at HH:MM
  (from the Shortcut key <name>)`, stored `from: system`, `kind: event`, source
  `presence`. The event caps, the 2-hour staleness rule and the events kill switch apply;
  quiet hours do not hold it (an arrival told the next morning is wrong); `presence` can't
  be claimed as an event-socket source.
- **Limits, per key, in memory:** 20 messages in 10 minutes and 100 a day; the same
  message again within 15 s is answered as the first (a retry never doubles it, also while
  the first is still being written), and a `clientId` dedupes for good inside the key's
  own namespace; the same presence report within 10 minutes is a duplicate; 6 reports a
  day, so presence can't use up the 30 a day all events share. **Each is counted in the
  same step as its check, before anything awaits**, so requests in flight together can't
  all pass the check first (150 sends at once pass 20; 40 reports at once make one event);
  a send or report that then fails gives its count, its retry mark and its file back.
  **Files:** 4 a share, 10 MB each, 25 MB a share, and 200 MB a day per key, counted in
  the same step as the message; each file counts as the larger of what was uploaded and
  what is kept (a JPEG can be several times its HEIC). A key has at most 2 forms in
  flight at once, from before the body is read until the message is made or refused,
  which bounds what a key can hold in memory (2 bodies of 25 MB); a
  third is told to try again in a moment. HEIC conversions have a count of their own
  (30 in 10 minutes, 200 a day), which is never given back. A share that is refused or fails gives its
  bytes back, and its place is free before its answer is written. "The same message
  again" covers the files, each by the hash of its bytes.
- **Every answer has a `say` line** the Shortcut shows or speaks as it is ("Sent to
  Jarvis. His answer comes to JarvisOS.", "This Shortcut is not paired…", and for an
  expired key "This Shortcut is not paired with JarvisOS any more: its key expired after
  30 days without use. Make a new code in JarvisOS and run the Jarvis Setup Shortcut.").
  It says whether the lead is online, and nothing from the chat. No log line or error body carries a
  message's text, a code or a key.
- **Every request is one line in the service log, and a refusal waits for the body**
  (2026-11-13). One kind is held (board 903c5147): **the login's 403s**, from a caller
  that is not the owner. The first is its request line with `(more refused at the login
  in the next 10 minutes are counted, not logged)` at its end; at the end of those 10
  minutes one line gives the count, `shortcut: refused 37 more requests that did not
  come as the owner through the tailnet in 10 minutes (12 with a key's shape)`, and a
  flood that goes on writes one such line every 10 minutes; after a quiet 10 minutes the
  next is logged in full again. Lines only, never a push or an event. `shortcut: request POST send 200 (ok) type=multipart/form-data
  length=482113 chunked=no expect=no form=yes read=482113 parts=1 file, 2 text
  files=jpg:481723`: the route, the status, a refusal's own fixed reason, the
  Content-Type looked up in a fixed list (else `other`), the Content-Length, whether the
  body came in chunks or after `Expect`, whether it was taken as a form, the bytes read,
  and for a form its file parts and text fields by count, each file part by what its
  first bytes are (`png`, `jpg`, `webp`, `heic`, `pdf`, `unknown`) and its size. Never a
  name, a text, a key or a byte of the body: what the request says of itself is looked
  up or reduced to digits, never printed. A share that ended early (400) or ran out of
  time (408) is a line too, with the bytes read so far. A refusal decided before the
  body is read (a wrong key, a body that is no form, the off switch, a third share in
  flight) is answered only when the body is in, up to 64 MB and two minutes from the
  request's start: an answer written while a phone is still uploading reaches it as
  "The network connection was lost", never as its `say` line. Only the Shortcut's own
  routes (pair, send, event) wait so, only for a caller with no `Origin` and no
  `Sec-Fetch-Site` whose login header has passed (the owner's; checked before the JSON
  rule), and at most 4 at a time. A caller that is not the owner gets the login's 403 at
  once with `Connection: close` and never holds one of the 4 places; any other refusal whose body is not in is
  answered at once with `Connection: close`, and one turned away because 4 already wait
  ends its line with ` drain=full`. The HTTP server's own limit on receiving a request is
  set in server.mjs (`server.requestTimeout`, 5 minutes, Node's default made explicit).
  A form with no file in it (a blank `file` field, or none) is refused in words that say
  so; words alone go as JSON.
- **The sign of a login that doesn't match** (from main b534aa2 on): every photo or file send
  says "The network connection was lost" on the iPhone, and the service log's request
  lines read `shortcut: request POST send 403 (the request did not come as the owner
  through the tailnet) …`, its `read=` short of its `length=` (the first in 10 minutes;
  the rest are a count line, above). The login's 403 is
  answered before the body is read and closes the connection, so a phone still uploading never sees its `say` line (a
  short text send may show it: "Jarvis OS refused this: it did not come through the
  tailnet as the owner."). Check `chat.login` in `server/config.json` against the
  tailnet login the phone is signed in as (`tailscale whois <the phone's tailnet IP>`
  on the Mac, where the CLI is `/Applications/Tailscale.app/Contents/MacOS/Tailscale` if
  `tailscale` is not on the PATH, or the admin console's Machines page): another
  account, a tagged device or a login renamed in Tailscale each give this. When `chat.login` itself is wrong the
  chat page is refused too, and its routes' own log lines say so (`chat: refused a
  request to … that did not come as the owner through the tailnet`). Fix the config or
  the phone's sign-in; a config change takes a Control Room restart.
- **Reported like the other chat events** (`server/lib/chat-events.mjs`; #pepper the words,
  ntfy its fixed title): a code made, a key made, a key revoked, three wrong codes, five
  wrong keys in 10 minutes, five refused pairing tries in 10 minutes (a wrong code, or no
  code waiting; the first is logged, the rest only counted), a key over a limit (once per
  key and limit in 10 minutes, however often it is refused; the limits are messages,
  presence reports, a day's file bytes, shares in flight and HEIC conversions), and a key used from an
  address it had not used before. Each key remembers up to 4 addresses (what the proxy
  put in `X-Forwarded-For`, when that is one IP); the address itself goes to the service
  log only. It is a tripwire, not a lock: a phone reaches the proxy over either of its
  tailnet addresses, so pinning one would break it. The last four kinds push at most once
  per 10 minutes. An expired key that is tried is reported too (`shortcut-expired`), once
  per key per day however often it is tried, and is not counted with the wrong keys: an
  automation shows nothing on the phone, so the report is how its owner hears. All of
  these are counted and reported only after the owner's login header has passed: a caller
  that isn't the owner gets the login's 403 and leaves only its request line, held to one
  in 10 minutes with a count (board 903c5147; a wrong key it carries is counted there as
  "with a key's shape", never toward `shortcut-refused`).
- **The keys file is never written over when it can't be read.** One that is not a list
  of keys (cut short, or not JSON) is renamed `shortcut-keys.json.corrupt-<time>` and
  logged, and no key is known; one with some unreadable entries is copied aside under that
  name and the good entries live on. That copy is made once per content (board 3d38337f):
  the file stays as it is until the next write, so a restart finds the same bytes and
  names the copy already kept instead of making another, and past 10 copies beside the
  file (`shortcut-keys.json.corrupt-*`, whole files set aside included) no new one is made
  and the line says so. One that can't be read or set aside keeps Shortcut keys off for
  the run, with a `shortcuts:` line saying so.
- **Off switches.** Revoke a key on the page (two taps) or with `bin/chat-pair
  shortcut-revoke <name or id>`; `bin/chat-pair shortcuts` lists them. The kill file
  `~/.local/state/jarvis-os/shortcuts-off` refuses every Shortcut request and every new
  code, from the page and from `bin/chat-pair` alike, at once and with no restart; listing
  and revoking still work.
- **The page** (`ShortcutKeys` in `web/src/orbit/Chat.jsx`, logic in
  `web/src/lib/orbit/chat.js`): the section shows only when `/api/chat/status` says
  `shortcutKeys: true`. It lists the keys (name, made and from which device, last used,
  uses, and "expires … if unused" from the list's `expiresAt`), makes a code and shows it
  until the list gains that key (it looks every 3 s meanwhile), and revokes. An expired
  key (`expired: true` in the list) is greyed like a revoked one, with the words "expired
  … after 30 days without use · make a new key and run Jarvis Setup again", and keeps its
  Revoke. `bin/chat-pair shortcuts` prints `(expired)` or `expires <time> if unused`.

