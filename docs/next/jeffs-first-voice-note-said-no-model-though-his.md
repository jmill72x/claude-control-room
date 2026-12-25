## 136. Jeff's first voice note said "no model" though his Terminal's check said ready: a note's run now reserves the English model for itself, and the log says Apple's state (board 0b4ca0a2; built 2026-12-21 off main 36a32c0 as a patch, branch `pepper/voice-nomodel-1221` to be made by Jarvis; a helper rebuild takes the fix live, a restart the log lines, no web build)

**What happened.** 2026-12-21 21:01:39Z the log said `voice: a note from Jeff's iPhone could
not be transcribed (no model)`: the helper's exit 3, `status` not `installed`. The page then
sent the raw `.m4a`. On 12-18 Jeff's `--download` and `--check` in Terminal had said ready;
no note had run through the server before today.

**What I found (read on the mini, no engine run: the agent sandbox can't run sandbox-exec
or the speech service).**
- The model was not purged: the English ASR asset is still in
  `/System/Library/AssetsV2/com_apple_MobileAsset_UAF_Speech_AutomaticSpeechRecognition/`.
- macOS keeps reservations per app:
  `~/Library/Preferences/com.apple.speech.localspeechrecognition.plist` holds
  `AssetInventoryAllocatedLocales/<app>` lists, one for `com.apple.AppStore` and one for
  `local.jarvisos.jos-transcribe` (written 12-18 15:28, by Jeff's `--download`). That is why
  12-18's first `--check` said `supported` with the locale on the Mac: installed for
  another app, not reserved for this one.
- The app name is the Info.plist's bundle id, not the code signature's (the linker's
  ad-hoc identifier is the build's temp name, `.jos-transcribe.<pid>`). So how the
  speech service names its caller decides whether it sees that reservation.
- **Most likely cause:** run as the server runs it (sandbox-exec, the profile, an empty
  environment, under launchd), the service does not name the helper
  `local.jarvisos.jos-transcribe`, so it finds no reservation and answers `supported`.
  The profile denies the Launch Services lookup (`com.apple.coreservices.launchservicesd`),
  one way a framework learns the app's bundle id. **Not proven:** the status word was not
  logged, and I could not run the helper the server's way.

**The fix (server + helper, no page change).**
- `transcribe.swift`: a `--file` run that finds `supported` with the English files on the
  Mac reserves the locale (`AssetInventory.reserve`, which downloads nothing) and asks
  again, so the reservation is made under whatever name this launch has. Exit 3 now writes
  one fixed stderr line: `no model: status=… onMac=… reserved=… reserveNow=no|yes|refused`.
  `--check` also prints `reserved`.
- `chat-voice.mjs`: a failure keeps the helper's stderr; on `no model` the log line adds
  that line in words (`modelWords`, which reads only the exact fixed line). New `check()`
  runs `--check` exactly as a note runs; `parseCheck`, `checkLine`.
- `server.mjs`: at each start with voice notes on, one line says whether the model is
  ready for the helper under its sandbox.
- `bin/voice-probe.mjs --check`: the bare check beside the server-style check.

**Checked.** `chat-voice.test.mjs` 23/23 (2 new tests, 3 widened); server suite 3063
tests, 82 failing, the same sandbox-only classes as 12-18's base (sips, say, passkey and
pairing files, feed owner checks, real ps), none in voice. The helper compiles with the
Tools' `swiftc` to a scratch folder (so `AssetInventory.reservedLocales` exists); its
`--check` in the agent sandbox says `unsupported`, as expected there. **Not checked:** a
real note, and whether a reservation from inside the profile is allowed. If it is
refused, the log now says `reserving them was refused`, and the next step is to allow the
Launch Services lookup in the profile (Ultron reads that first).

**Go-live (after C&P).** The reservation is in the helper, which the server starts fresh
for each note, so the rebuild alone puts it live; the log words and the start's line wait
for the next restart.
1. Jeff, at the mini: `cd ~/Projects/claude-control-room && bin/build-voice-helper`
2. Optional, reads only: `node bin/voice-probe.mjs --check` (both checks side by side).
3. One voice note from the phone. The log should say `transcribed`; until a restart a
   failure still reads only `(no model)`.
4. At the next restart: read the start's `voice: the speech model …` line.

