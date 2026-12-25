// Voice notes on the Chat tab (board 0b4ca0a2; server/lib/chat-voice.mjs): the pure
// parts the recorder and the composer share. Tap the microphone to start, tap Stop to
// stop (or it stops at 5:00); the note uploads as audio/mp4, the Mac transcribes it,
// and the text fills the composer for the owner to read, fix and send.

// The cap: a warning in the last 30 seconds, a stop at 5:00. Five minutes of speech is
// about 4,500 characters, inside a page message's 8,000.
export const VOICE_MAX_MS = 5 * 60e3;
export const VOICE_WARN_MS = 4.5 * 60e3;
// The transcript is asked for each second, for at most 90 s (the Mac's limit is 60 s,
// and one note may wait behind another).
export const POLL_MS = 1000;
export const POLL_MAX_MS = 90e3;
export const VOICE_NAME = 'voice-note.m4a';
export const AUDIO_TYPE = 'audio/mp4';
// Asked of the recorder; Safari may ignore it. Speech needs little.
export const AUDIO_BITS = 32000;

// The recorder's type: AAC in MP4 where the browser says it can (Safari on iPhone and
// iPad does), else plain MP4 audio, else null (no microphone button: the Mac reads
// MP4 audio only).
export function pickMime(isTypeSupported) {
  if (typeof isTypeSupported !== 'function') return null;
  for (const type of ['audio/mp4;codecs=mp4a.40.2', AUDIO_TYPE]) {
    try { if (isTypeSupported(type)) return type; } catch { /* a browser that throws: not supported */ }
  }
  return null;
}

// Whether this browser can record a note the Mac can read.
export function canRecord(win) {
  return typeof win?.navigator?.mediaDevices?.getUserMedia === 'function'
    && typeof win?.MediaRecorder === 'function'
    && pickMime(win.MediaRecorder.isTypeSupported?.bind(win.MediaRecorder)) !== null;
}

// "0:42", "5:00".
export function clockText(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// The recording strip's second line: how long is left once the warning starts, else null.
export function warnLine(ms) {
  if (!(ms >= VOICE_WARN_MS)) return null;
  const left = Math.max(0, Math.ceil((VOICE_MAX_MS - ms) / 1000));
  return `${left} s left`;
}

// Why a recording stopped by itself, in words, or null for the owner's own Stop.
export function stopWords(why, ms) {
  if (why === 'cap') return 'Stopped at the 5-minute limit.';
  if (why === 'hidden') return `Recording stopped when JarvisOS left the screen; ${clockText(ms)} kept.`;
  if (why === 'left') return `Recording stopped when you left Chat; ${clockText(ms)} kept.`;
  return null;
}

// What a microphone refusal says, by the error's name.
export function micProblem(err) {
  const name = err?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'JarvisOS may not use the microphone. Allow it for this site (Settings, Apps, Safari, Microphone), then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found.';
  if (name === 'NotReadableError') return 'The microphone is in use by something else.';
  return `The microphone could not start${err?.message ? `: ${err.message}` : ''}.`;
}

// The transcript put into the composer: in place of an empty box, or after what is
// there with a space.
export function mergeTranscript(have, text) {
  const add = typeof text === 'string' ? text.trim() : '';
  if (!add) return have ?? '';
  const now = typeof have === 'string' ? have.trimEnd() : '';
  return now ? `${now} ${add}` : add;
}

// The composer chip's words for a note, by its phase.
export function noteLine(note) {
  switch (note?.phase) {
    case 'asking': return 'Asking for the microphone…';
    case 'uploading': return `Voice note · ${clockText(note.ms)} · uploading…`;
    case 'transcribing': return `Voice note · ${clockText(note.ms)} · transcribing on the Mac…`;
    case 'ready': return noteStuck(note) ? `Voice note · ${clockText(note.ms)} · its words are not in the box` : note.text ? `Voice note · ${clockText(note.ms)} · transcribed below` : `Voice note · ${clockText(note.ms)} · no words heard`;
    case 'failed': return note.id ? `Voice note · ${clockText(note.ms)} · not transcribed` : note.blob ? `Voice note · ${clockText(note.ms)} · not on the Mac` : 'Voice note not recorded';
    default: return null;
  }
}

// A phase in which the composer can't send yet.
export const notePending = note => ['asking', 'recording', 'uploading', 'transcribing'].includes(note?.phase);

// The Mac's words are here and could not be put where they belong (voice-desk.js; `merged` is false).
// A send would then drop them, or send the recording as if what he typed were its transcript.
export const noteStuck = note => note?.phase === 'ready' && note.merged === false;
export const noteWaits = note => notePending(note) || noteStuck(note);
export const NOTE_STUCK = 'Its words are not in the box yet, so Send waits. Copy them from here, or remove the note to send without them:';
// One that failed with its recording still in the page: Try again takes it to the Mac once more.
export const noteAgain = note => note?.phase === 'failed' && Boolean(note.blob);
export const AGAIN = 'Try again';
// What the note says then: what he can do, and how long there is something to do it with. `answer`: it was
// begun for the question of the day, where a recording can't go alone.
export function againLine(note, answer) {
  if (!noteAgain(note)) return null;
  return `${note.id && !answer ? 'Try again, send the recording alone, or remove it to record a new one.' : 'Try again, or remove it to record a new one.'} The recording lasts only while this page is open: a reload, or closing JarvisOS, loses it.`;
}
// The whole of it, after its first line: what went wrong, in a sentence, then that.
export function failedLine(note, answer) {
  const said = String(note.problem ?? '').trim();
  return [/[.!?]$/.test(said) || said === '' ? said : `${said}.`, againLine(note, answer)].filter(Boolean).join(' ');
}
// One that failed with nothing recorded: only what went wrong.
export const noteEmpty = note => note?.phase === 'failed' && !note.id && !note.blob;
// A recording on the Mac with no words to it: nothing heard in it, or it could not be written out.
export const noteWordless = note => Boolean(note?.id) && (note.phase === 'failed' || (note.phase === 'ready' && !note.text));
// The Chat tab's name while a note is written out and he is on another tab.
export const NOTE_WRITING = 'a voice note is being written out';

// What the send carries for a note: the uploaded audio, flagged as a voice note only
// when the Mac heard words and the box holds text (the server refuses `voice` with
// no text, and the lead's note says the text is the transcript). A note that failed
// still goes as the audio alone. `written`: when one that failed was begun, for by now it may be long ago.
export function noteForSend(note, text) {
  if (!note?.id || noteStuck(note) || !(note.phase === 'ready' || note.phase === 'failed')) return null;
  return { id: note.id, name: VOICE_NAME, blob: note.blob, transcribed: note.phase === 'ready' && Boolean(note.text) && typeof text === 'string' && text.trim() !== '', ...((note.phase === 'failed' || note.again === true) && Number.isSafeInteger(note.begun) ? { written: note.begun } : {}) };
}

export const isAudioType = type => typeof type === 'string' && type.toLowerCase().split(';')[0].trim() === AUDIO_TYPE;
