// jos-transcribe: one voice note to text, on this Mac, with Apple's on-device speech
// engine (SpeechAnalyzer + SpeechTranscriber, macOS 26 and later). Built by
// bin/build-voice-helper; run by the Control Room (server/lib/chat-voice.mjs) under
// sandbox-exec with the profile beside this file, which gives it no network.
//
//   jos-transcribe --file <audio> --locale en-US [--word <word>]...
//       Prints {"text": "...", "seconds": 42.1} and exits 0.
//   jos-transcribe --check --locale en-US
//       Prints {"locale": "en-US", "status": "installed|supported|downloading|unsupported"}
//       and exits 0; never downloads anything.
//   jos-transcribe --download --locale en-US
//       Asks macOS to download and install the English speech model (Jeff's OK first).
//
// Exit codes: 0 done; 2 usage; 3 the model is not installed (nothing is downloaded on
// a --file run; when the files are on the Mac it reserves the locale for itself first,
// and stderr's one line says Apple's state); 4 the audio could not be read; 5 the audio is longer than the cap;
// 6 the engine failed. Nothing but the one JSON object is written to stdout, and
// stderr never holds the words.
import AudioToolbox
import AVFoundation
import Foundation
import Speech

let maxSeconds = 330.0
let maxWords = 50
let locales: Set<String> = ["en-US"]

func emit(_ object: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) {
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
    }
}

func fail(_ code: Int32, _ why: String) -> Never {
    FileHandle.standardError.write(Data("jos-transcribe: \(why)\n".utf8))
    exit(code)
}

// The arguments, by fixed names only.
var file: String?
var localeId: String?
var words: [String] = []
var mode = "file"
var args = CommandLine.arguments.dropFirst().makeIterator()
while let arg = args.next() {
    switch arg {
    case "--file": guard let v = args.next() else { fail(2, "--file needs a path") }; file = v
    case "--locale": guard let v = args.next() else { fail(2, "--locale needs a value") }; localeId = v
    case "--word":
        guard let v = args.next(), !v.isEmpty, v.count <= 40, !v.hasPrefix("-") else { fail(2, "--word needs a word") }
        words.append(v)
    case "--check": mode = "check"
    case "--download": mode = "download"
    default: fail(2, "unknown argument")
    }
}
guard let localeId, locales.contains(localeId) else { fail(2, "--locale must be en-US") }
guard words.count <= maxWords else { fail(2, "at most \(maxWords) words") }
let locale = Locale(identifier: localeId)

func statusWord(_ s: AssetInventory.Status) -> String {
    switch s {
    case .installed: return "installed"
    case .downloading: return "downloading"
    case .supported: return "supported"
    case .unsupported: return "unsupported"
    @unknown default: return "unknown"
    }
}

// Final results only: the note is a finished file, so nothing volatile is wanted.
let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [])
var status = await AssetInventory.status(forModules: [transcriber])

// Whether the English files are on this Mac (for any app), and whether this locale is
// reserved for the app macOS takes this process to be. macOS keeps one list of
// reserved locales per app (com.apple.speech.localspeechrecognition's
// AssetInventoryAllocatedLocales/<app>), and `status` says `installed` only for an app
// that holds a reservation; another app's reservation leaves it at `supported`.
func onTheMac() async -> Bool { await SpeechTranscriber.installedLocales.contains { $0.identifier(.bcp47) == localeId } }
func reservedHere() async -> Bool { await AssetInventory.reservedLocales.contains { $0.identifier(.bcp47) == localeId } }

if mode == "check" {
    let installed = await onTheMac()
    let reserved = await reservedHere()
    let supported = await SpeechTranscriber.supportedLocale(equivalentTo: locale) != nil
    // `ready` is the one answer that matters: a --file run goes ahead only when the
    // engine says this transcriber's assets are `installed`. `installedLocale` can be
    // true while `status` is still `supported` (Jeff's mini, 12-18): the locale is on
    // the Mac, but not installed for this transcriber, so --file would exit 3.
    let ready = status == .installed
    let next = ready ? "none" : status == .unsupported ? "unsupported on this Mac" : status == .downloading ? "wait, then --check again" : "--download (with Jeff's OK)"
    emit(["locale": localeId, "status": statusWord(status), "ready": ready, "next": next, "available": SpeechTranscriber.isAvailable, "supportedLocale": supported, "installedLocale": installed, "reserved": reserved])
    exit(0)
}
if mode == "download" {
    do {
        // A locale's model is kept only while some app holds it reserved.
        _ = try? await AssetInventory.reserve(locale: locale)
        if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            try await request.downloadAndInstall()
        }
    } catch {
        fail(6, "the download failed")
    }
    emit(["locale": localeId, "status": statusWord(await AssetInventory.status(forModules: [transcriber]))])
    exit(0)
}

guard let file else { fail(2, "--file is required") }
guard checkFormat(file) else { fail(4, "the audio is not AAC-LC, mono or stereo, at most 48 kHz") }
// The English files on the Mac but not reserved for this app (Jeff's first note,
// 2026-12-21: `--check` in Terminal said installed, the Control Room's run said no
// model): reserve the locale and ask again. A reservation downloads nothing; with the
// files not on the Mac, `status` stays `supported` and this still exits 3.
var reservedNow = "no"
if status == .supported, await onTheMac() {
    let got = (try? await AssetInventory.reserve(locale: locale)) ?? false
    reservedNow = got ? "yes" : "refused"
    status = await AssetInventory.status(forModules: [transcriber])
}
// One fixed line the Control Room logs (server/lib/chat-voice.mjs, modelLine): which of
// Apple's states it was, whether the files are on the Mac, whether it is reserved for
// this app, and what a reservation just now did. Never a path, never the words.
guard status == .installed else {
    let onMac = await onTheMac(), reserved = await reservedHere()
    fail(3, "no model: status=\(statusWord(status)) onMac=\(onMac) reserved=\(reserved) reserveNow=\(reservedNow)")
}

// The container's own description of the audio, read before any decoder sees it
// (Ultron's M1, 12-18): only AAC-LC (what Safari's recorder writes), at most two
// channels, at most 48 kHz. Anything else is refused as unreadable.
func checkFormat(_ path: String) -> Bool {
    var fileID: AudioFileID?
    guard AudioFileOpenURL(URL(fileURLWithPath: path) as CFURL, .readPermission, 0, &fileID) == noErr, let fileID else { return false }
    defer { AudioFileClose(fileID) }
    var format = AudioStreamBasicDescription()
    var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
    guard AudioFileGetProperty(fileID, kAudioFilePropertyDataFormat, &size, &format) == noErr else { return false }
    return format.mFormatID == kAudioFormatMPEG4AAC
        && (1...2).contains(format.mChannelsPerFrame)
        && format.mSampleRate > 0 && format.mSampleRate <= 48000
}

let audio: AVAudioFile
do {
    audio = try AVAudioFile(forReading: URL(fileURLWithPath: file))
} catch {
    fail(4, "the audio could not be read")
}
let rate = audio.processingFormat.sampleRate
guard rate > 0, audio.length > 0 else { fail(4, "the audio is empty") }
let seconds = Double(audio.length) / rate
guard seconds <= maxSeconds else { fail(5, "the audio is longer than \(Int(maxSeconds)) s") }

do {
    let analyzer = SpeechAnalyzer(modules: [transcriber])
    if !words.isEmpty {
        let context = AnalysisContext()
        context.contextualStrings[.general] = words
        try await analyzer.setContext(context)
    }
    // The results are read while the file is analysed, and end when the analyser finishes.
    let collect = Task { () throws -> [String] in
        var parts: [String] = []
        for try await result in transcriber.results where result.isFinal {
            let part = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
            if !part.isEmpty { parts.append(part) }
        }
        return parts
    }
    if let end = try await analyzer.analyzeSequence(from: audio) {
        try await analyzer.finalizeAndFinish(through: end)
    } else {
        await analyzer.cancelAndFinishNow()
    }
    let text = try await collect.value.joined(separator: " ")
    emit(["text": text, "seconds": (seconds * 10).rounded() / 10])
    exit(0)
} catch {
    fail(6, "the engine failed")
}
