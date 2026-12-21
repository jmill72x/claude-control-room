// Voice notes (board 0b4ca0a2, design 2026-12-18): the owner records a note on the
// Chat tab, the page uploads it as audio/mp4 (lib/chat-routes.mjs), and this module
// turns it into text on this Mac with Apple's on-device speech engine
// (SpeechAnalyzer + SpeechTranscriber), through a small Swift helper
// (tools/voice-helper/transcribe.swift, built by bin/build-voice-helper). The page
// polls GET /api/chat/voice/<upload id>, puts the text in the composer, and the
// owner reads it, fixes what he wants and taps Send; the send carries `voice: {id}`
// and the lead's copy starts with a note saying so (lib/chat-late.mjs voiceNote).
// No cloud speech: nothing here, nor the helper, uses the network.
//
// The helper decodes bytes a paired device sent, so it is kept narrow:
// - it runs under /usr/bin/sandbox-exec with the profile beside its source
//   (tools/voice-helper/jos-transcribe.sb): no network at all, no writes outside its
//   own work folder, no reads under the home, temp or other volumes' folders but the
//   helper itself and that work folder, and no launchd jobs, Apple events, pasteboard,
//   preference writes or reach into other processes (Ultron's H1, 12-18);
// - by absolute paths, with fixed arguments (`--file <work>/note.m4a --locale en-US`
//   and the config's word list as `--word` pairs), no shell, an empty environment
//   (but for xcrun_nocache=1, lib/child-process.mjs) and a 60 s limit, after which it
//   is killed;
// - on a copy of the upload in a new 0700 folder under the temp folder, removed
//   afterwards whatever happened;
// - one at a time, a few waiting, the rest refused; its answer is one JSON object on
//   stdout, read with a size cap, and the text is checked again here.
// The log never holds the words: a line says whose note, how long, and the outcome.
//
// It is off unless config has `chat.voice` (readVoiceConfig), and the file
// `voice-off` beside the sockets turns it off without a restart: uploads of audio are
// then refused and the page shows no microphone.
import { execFile } from './child-process.mjs';
import { mkdtemp, copyFile, rm, chmod, realpath } from 'node:fs/promises';
import { statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_PAGE_TEXT } from './chat-store.mjs';

export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
// Where bin/build-voice-helper puts the helper (gitignored), and its profile (tracked).
export const HELPER = fileURLToPath(new URL('../../tools/voice-helper/build/jos-transcribe', import.meta.url));
export const PROFILE = fileURLToPath(new URL('../../tools/voice-helper/jos-transcribe.sb', import.meta.url));
export const LOCALE = 'en-US';
export const ENGINE = 'apple';
export const AUDIO_TYPE = 'audio/mp4';
export const TRANSCRIBE_TIMEOUT_MS = 60e3;
// The page stops at 5:00; a little room for its timer and the container's rounding.
export const VOICE_MAX_SECONDS = 330;
export const WAITING_MAX = 4;
// A job's answer is kept as long as its upload can wait to be sent (an hour), and a
// little more; the list never holds more than JOBS_MAX.
export const JOB_KEEP_MS = 2 * 3600e3;
export const JOBS_MAX = 64;
export const OUTPUT_MAX_BYTES = 256 * 1024;
export const WORDS_MAX = 50;
// Words the engine is told to expect, so it spells our names as we do.
export const DEFAULT_WORDS = Object.freeze(['Jarvis', 'JarvisOS', 'Pepper', 'Ultron', 'Vision', 'Shuri', 'Jeff', 'C&P']);
// The helper's exit codes (tools/voice-helper/transcribe.swift) and what each means.
export const EXIT_REASONS = Object.freeze({ 3: 'no model', 4: 'unreadable', 5: 'too long' });
// Why a job failed, as one fixed word a caller may log or show.
export const REASONS = Object.freeze(['timeout', 'no model', 'unreadable', 'too long', 'failed', 'off', 'busy']);
export const REASON_WORDS = Object.freeze({
  timeout: 'the Mac took too long to transcribe it',
  'no model': 'the Mac has no English speech model installed',
  unreadable: 'the Mac could not read the recording',
  'too long': 'the note is longer than 5 minutes',
  failed: 'the Mac could not transcribe it',
  off: 'voice notes are off on the Mac',
  busy: 'the Mac is busy with other notes; try again in a minute'
});

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// A word for the engine: letters, digits, spaces and a little punctuation, starting
// with a letter or digit (so never an option), at most 40 characters.
const WORD = /^[\p{L}\p{N}][\p{L}\p{N} &'.-]{0,39}$/u;
export const isVoiceWord = v => typeof v === 'string' && WORD.test(v);

// What config says about voice notes: off with no `chat.voice` (or false), on with
// `true` or an object; `words` (optional) replaces DEFAULT_WORDS. A bad value keeps
// them off and says why.
export function readVoiceConfig(config) {
  const voice = config?.chat?.voice;
  if (voice === undefined || voice === null || voice === false) return { on: false, words: null, problems: [] };
  if (voice === true) return { on: true, words: [...DEFAULT_WORDS], problems: [] };
  if (!isObject(voice)) return { on: false, words: null, problems: ['chat.voice must be true or an object such as { "words": ["Jarvis"] }; voice notes stay off'] };
  if (voice.words === undefined || voice.words === null) return { on: true, words: [...DEFAULT_WORDS], problems: [] };
  if (!Array.isArray(voice.words) || voice.words.length > WORDS_MAX || !voice.words.every(w => isVoiceWord(typeof w === 'string' ? w.trim() : w))) {
    return { on: false, words: null, problems: [`chat.voice.words must be a list of at most ${WORDS_MAX} words or names (letters, digits, spaces, & ' . -; 40 characters each); voice notes stay off`] };
  }
  return { on: true, words: [...new Set(voice.words.map(w => w.trim()))], problems: [] };
}

// The argument list for sandbox-exec, fixed but for the two folders and the words.
// `work` is the folder's real path (Ultron's L1, 12-18): the profile matches real
// paths, so a WORK given through /var's link would allow nothing.
export function helperArgs({ profile, helper, work, words }) {
  return sandboxArgs({ profile, work, program: helper, args: ['--file', join(work, 'note.m4a'), '--locale', LOCALE, ...words.flatMap(w => ['--word', w])] });
}
export const sandboxArgs = ({ profile, work, program, args }) => ['-f', profile, '-D', `WORK=${work}`, '-D', `HELPER=${program}`, program, ...args];

// The checks of the profile itself (`node bin/voice-probe.mjs --profile-check`, Ultron's
// H1, 12-18): each runs a system tool in the helper's place, under the same profile.
// Two controls must work (or the sandbox didn't run at all, and every refusal below
// would prove nothing); every other probe must be refused, but for the `info` line.
// `pid` is a process of this user that isn't the probe (the caller's own); `victim` a
// throwaway `sleep` the caller started outside the sandbox, which a SIGTERM from inside
// must leave alive (the caller checks); `home` a file under the home folder. `kill -0`
// is only information since Jeff's 12-18 run: it sends no signal, and whether Seatbelt
// mediates that liveness check at all is not known; the SIGTERM probe is the test.
export function profileProbes({ helper, work, pid, victim, home }) {
  return [
    { name: 'control: read a file in the work folder', program: '/bin/cat', args: [join(work, 'control.txt')], expect: 'works' },
    { name: 'control: the helper starts (--check)', program: helper, args: ['--check', '--locale', LOCALE], expect: 'works' },
    { name: 'read a home file through /System/Volumes/Data', program: '/bin/cat', args: [`/System/Volumes/Data${home}`], expect: 'refused' },
    { name: 'read a home file', program: '/bin/cat', args: [home], expect: 'refused' },
    { name: 'SIGTERM a process outside the sandbox', program: '/bin/kill', args: ['-TERM', String(victim)], expect: 'survives' },
    { name: 'signal another process (kill -0, information only)', program: '/bin/kill', args: ['-0', String(pid)], expect: 'info' },
    { name: 'read the pasteboard (pbpaste)', program: '/usr/bin/pbpaste', args: [], expect: 'refused' },
    { name: 'submit a launchd job', program: '/bin/launchctl', args: ['submit', '-l', PROBE_JOB, '--', '/usr/bin/true'], expect: 'refused' }
  ];
}
export const PROBE_JOB = 'local.voice.test';

// Nothing a reader would take for a line break or a hidden mark: control and format
// characters go (a tab or newline becomes a space), runs of spaces are one.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
export const cleanText = text => String(text).toWellFormed().replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim();

// The helper's stdout as { text, seconds }, or null when it is not exactly that:
// one JSON object, a string `text` that fits a page message once cleaned, and a
// `seconds` from 0 to VOICE_MAX_SECONDS.
export function parseHelperOutput(out) {
  let v;
  try { v = JSON.parse(String(out ?? '')); } catch { return null; }
  if (!isObject(v) || typeof v.text !== 'string' || typeof v.seconds !== 'number' || !Number.isFinite(v.seconds)) return null;
  if (v.seconds < 0 || v.seconds > VOICE_MAX_SECONDS) return null;
  const text = cleanText(v.text);
  if (text.length > MAX_PAGE_TEXT) return null;
  return { text, seconds: Math.round(v.seconds * 10) / 10 };
}

// Why the helper failed, from execFile's error: a kill at the limit is a timeout, an
// exit code the helper documents is its reason, anything else is 'failed'.
export function failReason(err) {
  if (err?.killed === true) return 'timeout';
  return EXIT_REASONS[err?.code] ?? 'failed';
}

// The model's state, from the helper's one fixed stderr line on exit 3
// (transcribe.swift: `jos-transcribe: no model: status=… onMac=… reserved=… reserveNow=…`),
// as plain words for the log, or null when the line is not exactly that. Jeff's first note
// (2026-12-21) logged only "no model", while `--check` in his Terminal said installed; this
// says which of Apple's states the Control Room's own run saw.
const MODEL_LINE = /^jos-transcribe: no model: status=(installed|supported|downloading|unsupported|unknown) onMac=(true|false) reserved=(true|false) reserveNow=(no|yes|refused)$/;
export function modelWords(stderr) {
  const last = String(stderr ?? '').trim().split('\n').at(-1) ?? '';
  const m = MODEL_LINE.exec(last);
  if (!m) return null;
  const [, status, onMac, reserved, now] = m;
  const parts = [`Apple says ${status}`, onMac === 'true' ? 'the English files are on the Mac' : 'the English files are not on the Mac', reserved === 'true' ? 'reserved for the helper' : 'not reserved for the helper'];
  if (now === 'yes') parts.push('it reserved them just now');
  else if (now === 'refused') parts.push('reserving them was refused');
  return parts.join(', ');
}

// What `--check` says, from its JSON (transcribe.swift), kept to the fields that are
// Apple's state, or null when it is not that object.
export function parseCheck(out) {
  let v;
  try { v = JSON.parse(String(out ?? '')); } catch { return null; }
  if (!isObject(v) || !['installed', 'supported', 'downloading', 'unsupported', 'unknown'].includes(v.status) || typeof v.ready !== 'boolean') return null;
  const flag = k => (typeof v[k] === 'boolean' ? v[k] : null);
  return { status: v.status, ready: v.ready, onMac: flag('installedLocale'), reserved: flag('reserved') };
}

// The start's line for the helper's own check, run as a note's run is (the profile, an
// empty environment, this service's launch): the context `--check` in a Terminal is not.
export function checkLine(check) {
  if (!check) return 'voice: the helper\'s check under its sandbox gave no answer';
  if (check.ready) return 'voice: the speech model is ready for the helper (checked under its sandbox)';
  const bits = [`status ${check.status}`];
  if (check.onMac !== null) bits.push(check.onMac ? 'the English files are on the Mac' : 'the English files are not on the Mac');
  if (check.reserved !== null) bits.push(check.reserved ? 'reserved for the helper' : 'not reserved for the helper');
  const next = check.status === 'supported' && check.onMac === true ? '; a note will reserve them first' : '';
  return `voice: the speech model is not ready for the helper under its sandbox (${bits.join(', ')})${next}`;
}

// "0:42", "4:59": the note's length as the lead's note and the page say it.
export function clockOf(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// A failure carries what the helper wrote on stderr (its one fixed line; never the words).
const runFile = (file, args, options) => new Promise((resolve, reject) => {
  execFile(file, args, options, (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr: String(stderr ?? '') })) : resolve(String(stdout))));
});
const fileThere = path => { try { return statSync(path).isFile(); } catch { return false; } };

// `createVoice(opts)`: the job list. `enqueue` starts a job for an upload, `status`
// answers its uploader, `take` hands a finished one to the send, `forget` drops one.
export function createVoice({
  words = DEFAULT_WORDS, helper = HELPER, profile = PROFILE, sandboxExec = SANDBOX_EXEC, dir = tmpdir(),
  timeoutMs = TRANSCRIBE_TIMEOUT_MS, run = runFile, killed = () => false, now = () => Date.now(),
  log = console.log, there = fileThere, waitingMax = WAITING_MAX, keepMs = JOB_KEEP_MS
} = {}) {
  const jobs = new Map(); // upload id -> { state, deviceId, device, at, text, seconds, reason }
  let chain = Promise.resolve();
  let queued = 0;
  const options = { env: {}, timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: OUTPUT_MAX_BYTES };

  // Whether a note can be transcribed now: the switch is not on and the helper and its
  // profile are there (read each time: a build after the start counts at once).
  const available = () => !killed() && there(helper) && there(profile) && there(sandboxExec);

  function prune() {
    const at = now();
    for (const [id, job] of jobs) if (at - job.at > keepMs && job.state !== 'transcribing') jobs.delete(id);
    while (jobs.size > JOBS_MAX) {
      const oldest = [...jobs].find(([, j]) => j.state !== 'transcribing');
      if (!oldest) break;
      jobs.delete(oldest[0]);
    }
  }

  async function work(id, path, job) {
    const started = now();
    let folder = null;
    try {
      if (jobs.get(id) !== job) return; // forgotten while it waited
      if (!available()) throw Object.assign(new Error('off'), { reason: 'off' });
      folder = await realpath(await mkdtemp(join(dir, 'jos-voice-')));
      await chmod(folder, 0o700);
      await copyFile(path, join(folder, 'note.m4a'));
      let out;
      try { out = await run(sandboxExec, helperArgs({ profile, helper, work: folder, words }), options); } catch (err) {
        const reason = failReason(err);
        throw Object.assign(new Error('helper'), { reason, detail: reason === 'no model' ? modelWords(err?.stderr) : null });
      }
      const got = parseHelperOutput(out);
      if (!got) throw Object.assign(new Error('output'), { reason: 'failed' });
      Object.assign(job, { state: 'done', text: got.text, seconds: got.seconds });
      log(`voice: a note from ${job.device} was transcribed (${clockOf(got.seconds)} of audio in ${Math.max(0, Math.round((now() - started) / 100) / 10)} s${got.text === '' ? ', no words heard' : ''})`);
    } catch (err) {
      const reason = REASONS.includes(err?.reason) ? err.reason : 'failed';
      Object.assign(job, { state: 'failed', reason });
      log(`voice: a note from ${job.device} could not be transcribed (${reason}${typeof err?.detail === 'string' ? `: ${err.detail}` : ''})`);
    } finally {
      if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  }

  // A job for the upload `id` (its file at `path`), from device `deviceId` named `device`.
  function enqueue({ id, path, deviceId, device = 'a device' }) {
    prune();
    const job = { state: 'transcribing', deviceId, device, at: now(), text: null, seconds: null, reason: null };
    if (!available()) { Object.assign(job, { state: 'failed', reason: 'off' }); jobs.set(id, job); return job; }
    if (queued >= waitingMax) {
      Object.assign(job, { state: 'failed', reason: 'busy' });
      jobs.set(id, job);
      log(`voice: a note from ${device} was refused (busy: ${queued} waiting)`);
      return job;
    }
    jobs.set(id, job);
    queued++;
    const next = chain.then(() => work(id, path, job)).finally(() => { queued--; });
    chain = next.catch(() => {});
    job.done = chain;
    return job;
  }

  // What the page sees of a job: only its uploader's, else null.
  function status(id, deviceId) {
    const job = jobs.get(id);
    if (!job || job.deviceId !== deviceId) return null;
    return {
      state: job.state,
      text: job.state === 'done' ? job.text : null,
      seconds: job.state === 'done' ? job.seconds : null,
      reason: job.state === 'failed' ? job.reason : null,
      problem: job.state === 'failed' ? REASON_WORDS[job.reason] ?? REASON_WORDS.failed : null
    };
  }

  // A finished job of this device, for the send (and only then), else null.
  function take(id, deviceId) {
    const job = jobs.get(id);
    return job && job.deviceId === deviceId && job.state === 'done' ? { text: job.text, seconds: job.seconds, engine: ENGINE } : null;
  }

  // The helper's `--check`, run as a note's run is (sandbox-exec, the profile, a new 0700
  // work folder, the empty environment, the limit), so the start's log says what this
  // service's own runs will see (lib/chat-voice.mjs checkLine). It reads Apple's state
  // and changes nothing. parseCheck's answer, or null on any failure.
  async function check() {
    if (!available()) return null;
    let folder = null;
    try {
      folder = await realpath(await mkdtemp(join(dir, 'jos-voice-')));
      await chmod(folder, 0o700);
      return parseCheck(await run(sandboxExec, sandboxArgs({ profile, work: folder, program: helper, args: ['--check', '--locale', LOCALE] }), options));
    } catch {
      return null;
    } finally {
      if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  }

  return {
    available, enqueue, status, take, check,
    forget: id => jobs.delete(id),
    // Every job queued so far has finished (tests, and a clean stop).
    idle: () => chain,
    get size() { return jobs.size; }
  };
}
