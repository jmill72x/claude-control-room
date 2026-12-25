### Voice notes: talk, read, send (board 0b4ca0a2; built 2026-12-18, off by default)

Jeff taps the microphone beside the paperclip on the Chat tab, talks, and taps Stop. The
Mac turns the note into text with Apple's on-device speech engine, the text fills the
composer, and he reads it, fixes a misheard word if he wants, and taps Send. Nothing goes
to a cloud speech service. NEXT §135 has the go-live steps and what is still unverified.

- **The page** (`web/src/lib/orbit/voice-desk.js`, `web/src/orbit/voiceDesk.js`,
  `web/src/lib/orbit/voice.js`, the composer in `Chat.jsx`). The note stays when he leaves
  the Chat tab ([its own section](voice-note-kept.md)). The microphone shows only where the chat status says `voice: true` and
  the browser records MP4 audio (`MediaRecorder`, AAC asked for, 32 kbit/s, as Safari
  does on iPhone and iPad). Tap to start (a red dot, the time, Cancel and Stop), tap Stop
  to stop. A note stops by itself at 5:00 (with a countdown from 4:30) and when the page
  is hidden (another app, the lock screen, a call), keeping what it has; the recorder
  hands over its data each second. The note uploads at once, then the page asks for its
  transcript each second for up to 90 s. The text joins the box (after what is typed
  there). The chip plays the server's pending copy, since the page's policy allows no
  `blob:` URL. A note that failed can be tried again with one
  tap while the page is open, and one that wasn't transcribed can still go as the audio alone. One note
  per message, counted among the four files.
- **The upload** (`POST /api/chat/attachments`, `audio/mp4`): the photos' route, device
  check, 10 MB cap, one-hour expiry and 8-per-device limit. Audio is taken only while
  voice notes can run (else 503 with the module there, 415 without), and only from the
  page: `sniffAudio` (an MP4 `ftyp` box, brands `M4A `, `mp41`, `mp42`, `isom`, `iso5`,
  `iso6`) is asked by this route alone, so a Shortcut or the lead can't send audio, and
  `sniffType` is unchanged. The declared type and the bytes must agree. The real check is
  the decode on the Mac.
- **Playback**: `GET /api/chat/attachments/<id>` serves audio with byte ranges (206,
  `Accept-Ranges`, 416 past the end; `server/lib/byte-range.mjs`, shared with read aloud),
  `inline`, `nosniff`, no-store and same-origin only. Photos and PDFs are served as before.
- **The transcript** (`server/lib/chat-voice.mjs`): each audio upload queues one job. One
  runs at a time, 4 may wait, and past that a note fails as `busy`. A job copies the
  upload into a new 0700 folder under the temp folder, runs
  `/usr/bin/sandbox-exec -f tools/voice-helper/jos-transcribe.sb -D WORK=… -D HELPER=…
  tools/voice-helper/build/jos-transcribe --file <work>/note.m4a --locale en-US --word …`
  with no shell, an empty environment (but `xcrun_nocache=1`) and a 60 s limit, then
  removes the folder. `WORK` is the folder's real path. The profile starts from
  "allow default" (the engine's needs are undocumented) and denies the rest. That means no
  network; no writes but the work folder, preferences included; no other program, launchd
  job, Launch Services open or Apple event; no signal but to itself (`(deny signal)` then
  `(allow signal (target self))`; `(target others)` let `kill -0` through on 12-18) and no
  process-info on other processes;
  no pasteboard, launchservicesd or nsurlsessiond lookup; and no file contents under
  `/Users`, `/private/tmp`, `/private/var/folders` or `/Volumes` (and the first three's
  `/System/Volumes/Data` mirrors), but the helper and the work folder. Ultron's H1
  (12-18) added most of these.
  The answer is one JSON object (`text`, `seconds`), cleaned of control and format
  characters and refused past 8,000 characters or 330 s. `GET /api/chat/voice/<upload id>`
  answers its uploader only: `{state: transcribing|done|failed, text, seconds, reason,
  problem}`. A failure's reason is one of `timeout`, `no model`, `unreadable`,
  `too long`, `failed`, `off`, `busy`. A log line names the device, the length and the
  outcome, never the words. Answers are kept 2 hours, at most 64, and go when the upload
  is sent or expires.
- **The helper** (`tools/voice-helper/transcribe.swift`, ~130 lines): `SpeechTranscriber`
  (en-US, final results only) in a `SpeechAnalyzer` over the file (`AVAudioFile`), with
  config's words as `AnalysisContext.contextualStrings`. It first reads the container's
  format (`AudioFileOpenURL`) and refuses anything but AAC-LC with 1 or 2 channels at up
  to 48 kHz, before any decoder (exit 4; Ultron's M1). It also refuses a model that isn't
  installed (exit 3; a `--file` run never downloads), audio it can't read (4) and audio
  over 330 s (5). `--check` prints the model's state and downloads nothing; `--download`
  asks macOS for the English model and is run by hand, with Jeff's OK. `bin/build-voice-helper`
  builds it with the Command Line Tools' own `swiftc` (by path, never the `/usr/bin` shim)
  into `tools/voice-helper/build/` (gitignored), with its module cache beside the build,
  and embeds `Info.plist` (the speech usage line). `--out DIR` builds elsewhere.
  `node bin/voice-probe.mjs <file.m4a>` runs one file exactly as the server does, and
  `node bin/voice-probe.mjs --profile-check` checks the profile itself. It runs two
  controls that must work, then five probes that must each be refused (a home file by
  both paths, a SIGTERM to a throwaway `sleep` outside the sandbox that must survive,
  `pbpaste`, `launchctl submit`), with a PASS or FAIL line each. `kill -0` is printed as
  an INFO line only. The helper's `--check` prints `ready` (true only when the status is
  `installed`), `next` and `reserved`.
- **Reservations (2026-12-21).** macOS answers `installed` only to an app that holds a
  reservation for the locale; it keeps one list per app, under the helper's bundle id
  `local.jarvisos.jos-transcribe`, in `com.apple.speech.localspeechrecognition`'s
  preferences. So a `--file` run that finds the English files on the Mac but the status
  at `supported` reserves the locale and asks again (a reservation downloads nothing).
  Exit 3 writes one fixed stderr line (`status=`, `onMac=`, `reserved=`, `reserveNow=`),
  and the log's "no model" line carries it in words. At each start, with voice notes on,
  the server runs `--check` the way a note runs (the profile, an empty environment) and
  logs whether the model is ready for the helper. `node bin/voice-probe.mjs --check`
  prints that check beside the bare one in a terminal.
- **The send** (`POST /api/chat/messages` with `attachmentIds: [id]` and `voice: {id}`): the
  id must be one of the message's own files, this device's, with its transcript done, and
  the text must not be empty. The server stores `meta.voice = {seconds, engine: "apple",
  edited}`, `edited` meaning the text differs from the transcript, and forgets the job.
  The audio alone goes without `voice`.
- **What the lead reads** (`server/lib/chat-late.mjs` `voiceNote`, through `leadText` on
  the stream, the restart catch-up and the history call): `[Voice note from Jeff, 0:42,
  transcribed on the mini, read and sent by Jeff.]` (`read, edited and sent` when he
  changed it), after the late note when there is one, then his text. The `.m4a` is an
  attachment (the released channel saves it as `.bin`, since its inbox knows no audio).
  The bubble shows a play control and a "voice note" mark.
- **Off and on**: config's `chat.voice` (see Configuration). The file
  `~/.local/state/jarvis-os/voice-off` turns it off without a restart, and so does a
  helper that isn't built: the page then shows no microphone and audio uploads get 503.
  Sent audio is kept 90 days like every attachment.
- Tests: `server/test/chat-voice.test.mjs` (a fake helper; the real one needs the model
  and `sandbox-exec`, which can't run inside the agents' sandbox) and
  `web/test/orbit-voice.test.js`.

