## 135. Voice notes: Jeff talks, the Mac transcribes on the device, he reads the text in the composer and taps Send (board 0b4ca0a2, JarvisOS; built 2026-12-18 on `pepper/voice-notes`, off main 0ce8631; staged, not committed; off until config has `chat.voice` and the helper is built; a restart and a web build take it live)

**Why.** Jeff picked voice notes as the one feature to build with the week's usage left
(12-18). The design is `~/.local/state/jarvis/designs/2026-12-18-jarvisos-voice-notes.md`
(not in the repo), and his picks were all mine: Apple's on-device engine through a Swift
helper under `sandbox-exec`, review before send, tap to start and stop, a 5-minute cap,
audio kept 90 days, English only. README "Voice notes: talk, read, send" has the full rules.

**What changed.**
- **Server.** `server/lib/chat-voice.mjs` is new: the config rule, the job list (one at a
  time, 4 waiting, a 60 s limit, fixed arguments, an empty environment, a temp work folder
  removed afterwards), the helper's answer checked again, and logs without the words.
  `chat-routes.mjs` takes `audio/mp4` uploads from the page while voice can run, starts
  the job, adds `GET /api/chat/voice/<id>` (uploader only) and byte ranges on audio
  GETs, takes `voice: {id}` on a send and stores `meta.voice`, and puts `voice` in the
  status. `chat-store.mjs` gains `sniffAudio`, which only the page's upload asks;
  `sniffType` is unchanged. In `chat-late.mjs`, `voiceNote` puts the lead's line after
  any late note. `parseRange` moved to `lib/byte-range.mjs`, and `chat-speech.mjs`
  re-exports it. In `server.mjs`, `chat.voice` and the `voice-off` kill switch are passed
  to the chat routes.
- **Helper.** `tools/voice-helper/transcribe.swift` (`--file`, `--check`, `--download`),
  `jos-transcribe.sb` (the profile), `Info.plist`, `bin/build-voice-helper` and
  `bin/voice-probe.mjs`. The build output `tools/voice-helper/build/` is gitignored.
- **Page.** `web/src/lib/orbit/voice.js` (pure rules), `web/src/orbit/useVoiceNote.js` (the
  recorder, upload and polls), and in the composer the microphone, the recording strip and
  the note's chip. The bubble has a play control and a "voice note" mark. `sendBody` sends
  `voice` only when it is set, and `useChat.send` takes an uploaded note as its first file.

**Choices I'd defend.**
- **The kill file also turns off when the helper isn't built** (`available()` reads both
  on every call), so a restart before the build shows no microphone instead of failing
  every note.
- **The server decides `edited` and the length**, from its own job, never the page. A
  `voice` send needs text (otherwise the line would claim words that aren't there). A note
  with no words heard, or one that failed, goes as the audio alone.
- **The profile allows by default and then denies** the network, writes, file contents
  under `/Users` and other programs. Apple doesn't document what the speech engine reaches
  (its daemon, its model under `/System`), so a deny-by-default profile would be guesswork
  I can't test here. Ultron's one read (tree 4f972127) gave C&P a GO but held switch-on
  on H1; H1, M1 and L1 are folded in below.
- **Ultron's H1 (12-18): what "allow default" left open is now denied.** That covers
  launchd job submission (which would run unsandboxed), Launch Services opens, Apple
  events, signals to and process-info on other processes, and preference writes. The mach
  names for the pasteboard, launchservicesd and nsurlsessiond are denied too. File
  contents are denied under `/Users`, `/private/tmp`, `/private/var/folders` and
  `/Volumes`, and under each of the first three's `/System/Volumes/Data` mirror, with only
  the helper and the work folder allowed back. **One narrowing, which Ultron should know
  about:** Ultron asked for a deny on all of `/System/Volumes/Data`, but I deny only its
  mirrors of the denied folders. The rest of the data volume holds `/Library`,
  `/private/var/db` and the downloaded model assets (firmlinked from `/System/Library`),
  and denying it would most likely stop the engine. The probe still reads a home file
  through `/System/Volumes/Data` and must be refused. The profile was syntax-checked
  here: `sandbox-exec` compiles it and then fails only at the apply step (an unknown rule
  fails at parse, exit 65), but nothing in it has been seen to work.
- **L1: WORK is the folder's real path** (`realpath` after `mkdtemp`), so the allow
  matches `/private/var/folders/...` and not the `/var` link.
- **M1: the helper reads the container's format first.** It uses `AudioFileOpenURL` and
  `kAudioFilePropertyDataFormat`, before any decoder and before the model check, and
  refuses anything but AAC (`kAudioFormatMPEG4AAC`, the AAC-LC id), with 1 or 2 channels
  and at most 48 kHz (exit 4).
- **`node bin/voice-probe.mjs --profile-check`** runs system tools in the helper's place
  under the real profile, with one PASS or FAIL line each. Two controls must work: a
  `cat` of a file in the work folder, and the helper's own `--check`. Without them, a
  sandbox that never ran would pass every refusal. Then each of these must be refused: a
  home file read through `/System/Volumes/Data`, the same file by its plain path,
  `kill -0` on the probe's own process, `pbpaste`, and
  `launchctl submit -l local.voice.test -- /usr/bin/true`. Whatever exit code launchctl
  gives, the job must not exist afterwards, and one that does is removed at once and
  counted as FAIL. `pbpaste` passes if it can't print the pasteboard. When the pasteboard
  is empty, the probe puts a marker there and empties it again afterwards.
- **`chat-voice.mjs` is imported statically**, unlike read aloud. It loads no page code,
  so the reason for read aloud's lazy import doesn't apply. It is inert without the config
  key.
- **`Jeff` is in the word list and `Control Room` isn't**: the rename test refuses the old
  name in shown strings.

**Verified (in the agent sandbox).**
- **Suites against base 0ce8631.** I compared the failing tests by name. Server: base 3040
  tests with 82 failing, branch 3059 with 84 failing, and the 2 extra failures were mine:
  my word list said "Control Room", and the order of the `createChatRoutes` arguments broke
  the restart's wiring test. After fixing both, the files involved pass, except the 2
  known sandbox failures (the real `say`, the real recover script), which fail at base
  too. In the final full run, 3059 tests ran and the same 82 failed, name for name, as at
  base. The base copy skipped 3 git-ignore tests because it is not a checkout; they run
  and pass in the worktree. Web: base 488 and branch 495 (7 new), none failing. Under
  `TZ=Asia/Tokyo`, the voice, late and upload files pass (53 tests).
- **New tests.** `server/test/chat-voice.test.mjs` has 21 tests (after H1, M1 and L1)
  and `web/test/orbit-voice.test.js` has 7.
- **H1, M1, L1 pass.** 22 more single changes plus a baseline, all 22 caught. They cover
  each new profile rule, the read deny's order and places, the format check's limits and
  its place before the decoder, the probe list, the job's removal, the probe's profile
  and WORK's real path. The suites were run again after the fold (below).
- **M1 on real files.** System `.m4a` files that hold AAC at 22 and 48 kHz pass the format
  check (and then stop at exit 3, no model). An `.m4a` that holds LPCM, and `/etc/hosts`,
  exit 4. Not tried: Safari's fragmented MP4, HE-AAC, more than 2 channels or over
  48 kHz, since the sandbox's `afconvert` and `say` can't encode.
- **Mutation.** 49 single changes plus 2 no-op baselines, all 49 caught. They cover every
  route rule, the job rules, the lead's line, the profile's two denies, the helper's
  no-download rule, the server.mjs wiring, and the page's cap, hidden-stop, merge, send
  and wiring rules. Two checks that were masked by others were removed after the
  pass: `sniffAudio`'s photo check and the store's `audio` type check.
- **Build and lint.** `oxlint` exits 0, and `vite build` to a scratch `--outDir` passes;
  the live `web/dist/index.html` mtime didn't move.
- **Helper.** It compiles (Swift 6, macOS 26 target) into the scratchpad with
  `bin/build-voice-helper --out`. `--check` printed `available: true` and
  `status: unsupported`, with no supported or installed locale, which matches the design's
  probe (the sandbox hides the speech service). Bad arguments exit 2, and a `--file` run
  exits 3 without downloading.

**Not verified.**
- **A real transcription.** Whether the English model is installed, whether `AVAudioFile`
  reads Safari's MediaRecorder MP4, whether the profile lets the engine work, and whether a
  helper started by the LaunchAgent needs a Speech permission it can't be asked for.
  `sandbox-exec` can't nest, so none of this can run inside the agent sandbox.
- **The page in a browser.** There was no headless check (Chrome is refused in the
  sandbox), so the recorder, the strip at 390 px and playback are unseen. The wiring is
  pinned by source tests.
- **Jeff's devices.** The microphone prompt on a home-screen app, the stop when the screen
  locks, and `<audio>` playback through Serve.

**Go-live** (after C&P; Ultron's read is done, with no second read under Jeff's rule, so
step 3's profile check is the proof; each step is Jeff's, in a terminal on the mini):
1. **Build the helper:** `cd ~/Projects/claude-control-room && bin/build-voice-helper`.
2. **Check the model:**
   `tools/voice-helper/build/jos-transcribe --check --locale en-US`. Go by `ready`: only
   `true` means a voice note can be transcribed. `next` says what to do otherwise. If it
   says `--download (with Jeff's OK)`, run
   `tools/voice-helper/build/jos-transcribe --download --locale en-US`
   (Apple's English model, through macOS), then `--check` again until `ready` is `true`.
   **On Jeff's mini (12-18 14:01, before `ready` existed):** `status: supported` with
   `installedLocale: true`. That is **not** ready. A `--file` run goes ahead only on
   `status: installed`, so it would have exited 3 (no model), and step 2's download is
   needed. My best reading is that the English files are on the Mac (installed for
   something else, such as dictation), but not installed or reserved for this
   transcriber. The download then probably finishes quickly, though that is unverified.
3. **Probe the profile, then one real note.** First run
   `node bin/voice-probe.mjs --profile-check`. Every line must be PASS, including both
   controls. This is the proof Ultron's H1 asked for, and a FAIL holds switch-on. Then
   record a short note on the iPhone (Voice Memos, shared as .m4a, is close; a page
   recording is the true test after step 5) and run
   `node bin/voice-probe.mjs <file.m4a>`. It must print `state: done` and the words. If
   it says `no model`, go back to step 2. For `failed` or `unreadable`, run the helper
   without the sandbox
   (`tools/voice-helper/build/jos-transcribe --file <file.m4a> --locale en-US`) to tell
   the profile from the engine, and bring the result back to Pepper.
4. **Config:** add `"voice": true` inside `chat` in `server/config.json`.
5. **Restart the Control Room** (Vision's LaunchAgent), then **build the page**:
   `cd ~/Projects/claude-control-room/web && npm run build`. The log should say
   `voice: notes are on, 8 expected words`.
6. **Jeff's device checks:** the microphone prompt, a 20-second note (its text fills the
   box, the chip plays), Send (the bubble plays and has its mark, and Jarvis's copy
   starts with the voice line), the 5:00 stop, and locking the screen while recording.

**Rollback:** create `~/.local/state/jarvis-os/voice-off` (no restart needed), or remove
`chat.voice` and restart.

**Left for later:** a channel release (Jarvis's repo) to save audio as `.m4a`, not `.bin`,
if Jarvis should ever open the audio; transcribing again from the chip; a 10-note
accuracy check of our names against whisper.cpp (the design's fallback), if Apple misses
them.

**Jeff's 12-18 go-live run: a signal hole, and `--check`'s wording** (built 2026-12-18 on
`pepper/voice-signal`, off main 2749da4, where voice notes landed; staged, not committed;
no restart or web build needed, since only the helper's profile, its `--check` output and
the probe change):
- **What he saw.** The helper built. `--check` printed `status: supported` with
  `installedLocale: true`. `--profile-check` passed every line except
  `signal another process (kill -0): it got through`.
- **The profile.** `(deny signal (target others))` is replaced by `(deny signal)` and
  `(allow signal (target self))`, the forms Apple's own profiles use (I grepped
  `/System/Library/Sandbox/Profiles`). It compiles here (exit 71 at the apply step). I
  don't know why `(target others)` let `kill -0` through. Signal 0 sends nothing, and an
  Apple profile allows `(signal (signal-number 0))` separately "for kill(pid, 0) liveness
  checks", which suggests it is mediated. The probe below settles what matters.
- **The probe.** It now starts a throwaway `/bin/sleep 30` outside the sandbox, sends it
  SIGTERM from inside, waits 0.5 s, and passes only if the sleep is still alive. The
  sleep is killed in `finally`. `kill -0` on the probe's own process stays as an `INFO`
  line (got through or refused), which is never counted.
- **`--check`** now prints `ready` (true only on `installed`) and `next` (`none`,
  `--download (with Jeff's OK)`, `wait, then --check again` or
  `unsupported on this Mac`). Step 2 above goes by `ready`.
- **Verified.** 9 single changes plus a baseline, all 9 caught: the signal rules, the
  probe's SIGTERM, its wait and its cleanup, the info line, and `ready` on `supported`.
  Suites against base 2749da4: server 3061 tests with the same 82 failures, name for name; web 495, none failing. Not verified: the profile on the mini. Jeff reruns step 1's
  build (the helper changed), step 2, then step 3's `--profile-check`, which must show
  the SIGTERM line PASS.

