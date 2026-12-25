// Voice notes on the Chat tab (board 0b4ca0a2, NEXT §135): the recorder's choices, the
// cap, the words, how the transcript joins the box, what a send carries, and the
// wiring in the composer and the bubble (read from the source: the components have no
// unit tests, and a headless browser can't record here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  pickMime, canRecord, clockText, warnLine, stopWords, micProblem, mergeTranscript, noteLine, notePending, noteForSend, isAudioType,
  VOICE_MAX_MS, VOICE_WARN_MS, POLL_MS, POLL_MAX_MS, AUDIO_TYPE, VOICE_NAME
} from '../src/lib/orbit/voice.js';
import { sendBody } from '../src/lib/orbit/chat.js';

test('the recorder asks for AAC in MP4, then plain MP4 audio, and nothing else', () => {
  assert.equal(pickMime(t => t === 'audio/mp4;codecs=mp4a.40.2' || t === 'audio/mp4'), 'audio/mp4;codecs=mp4a.40.2');
  assert.equal(pickMime(t => t === 'audio/mp4'), 'audio/mp4');
  assert.equal(pickMime(t => t === 'audio/webm'), null, 'WebM: the Mac reads MP4 only');
  assert.equal(pickMime(() => { throw new Error('x'); }), null);
  assert.equal(pickMime(undefined), null);
  const win = ok => ({ navigator: { mediaDevices: { getUserMedia() {} } }, MediaRecorder: Object.assign(function MediaRecorder() {}, { isTypeSupported: t => ok && t === 'audio/mp4' }) });
  assert.equal(canRecord(win(true)), true);
  assert.equal(canRecord(win(false)), false);
  assert.equal(canRecord({ navigator: {}, MediaRecorder: win(true).MediaRecorder }), false, 'no microphone API');
  assert.equal(canRecord(null), false);
});

test('a 5-minute cap with a warning in the last 30 s; polls each second for at most 90 s', () => {
  assert.equal(VOICE_MAX_MS, 300e3);
  assert.equal(VOICE_WARN_MS, 270e3);
  assert.equal(POLL_MS, 1000);
  assert.equal(POLL_MAX_MS, 90e3);
  assert.equal(clockText(0), '0:00');
  assert.equal(clockText(42_900), '0:42');
  assert.equal(clockText(300e3), '5:00');
  assert.equal(warnLine(269_999), null);
  assert.equal(warnLine(270e3), '30 s left');
  assert.equal(warnLine(299_100), '1 s left');
  assert.equal(stopWords('stop', 1000), null);
  assert.equal(stopWords('cap', 300e3), 'Stopped at the 5-minute limit.');
  assert.equal(stopWords('hidden', 42e3), 'Recording stopped when JarvisOS left the screen; 0:42 kept.');
});

test('a refused microphone says how to allow it', () => {
  assert.match(micProblem({ name: 'NotAllowedError' }), /Allow it for this site/);
  assert.equal(micProblem({ name: 'NotFoundError' }), 'No microphone was found.');
  assert.equal(micProblem({ name: 'NotReadableError' }), 'The microphone is in use by something else.');
  assert.equal(micProblem({ name: 'Other', message: 'boom' }), 'The microphone could not start: boom.');
});

test('the transcript fills an empty box, or follows what is there with a space', () => {
  assert.equal(mergeTranscript('', ' hello Jarvis '), 'hello Jarvis');
  assert.equal(mergeTranscript('Also:  ', 'hello'), 'Also: hello');
  assert.equal(mergeTranscript('kept', ''), 'kept', 'nothing heard: the box stays');
  assert.equal(mergeTranscript(undefined, 'hi'), 'hi');
});

test('the chip says where the note is; the box waits while it records, uploads or transcribes', () => {
  assert.equal(noteLine({ phase: 'idle' }), null);
  assert.equal(noteLine({ phase: 'uploading', ms: 42e3 }), 'Voice note · 0:42 · uploading…');
  assert.equal(noteLine({ phase: 'transcribing', ms: 42e3 }), 'Voice note · 0:42 · transcribing on the Mac…');
  assert.equal(noteLine({ phase: 'ready', ms: 42e3, text: 'hi' }), 'Voice note · 0:42 · transcribed below');
  assert.equal(noteLine({ phase: 'ready', ms: 42e3, text: '' }), 'Voice note · 0:42 · no words heard');
  assert.equal(noteLine({ phase: 'failed', ms: 42e3, id: 'x' }), 'Voice note · 0:42 · not transcribed');
  assert.equal(noteLine({ phase: 'failed' }), 'Voice note not recorded');
  for (const p of ['asking', 'recording', 'uploading', 'transcribing']) assert.equal(notePending({ phase: p }), true, p);
  for (const p of ['idle', 'ready', 'failed']) assert.equal(notePending({ phase: p }), false, p);
});

test('a send carries the note as a voice note only with the Mac\'s words and text in the box; else the audio alone', () => {
  const blob = { type: AUDIO_TYPE, size: 10 };
  const ready = { phase: 'ready', id: 'a'.repeat(32), text: 'hello', blob };
  assert.deepEqual(noteForSend(ready, 'hello'), { id: 'a'.repeat(32), name: VOICE_NAME, blob, transcribed: true });
  assert.equal(noteForSend(ready, '  ').transcribed, false, 'the box emptied: the audio alone');
  assert.equal(noteForSend({ ...ready, text: '' }, 'typed').transcribed, false, 'no words heard: the audio alone');
  assert.equal(noteForSend({ phase: 'failed', id: 'b'.repeat(32), blob }, 'typed').transcribed, false);
  assert.equal(noteForSend({ phase: 'transcribing', id: 'c'.repeat(32) }, 'x'), null, 'not while it transcribes');
  assert.equal(noteForSend({ phase: 'failed' }, 'x'), null, 'nothing uploaded');
  assert.equal(noteForSend(null, 'x'), null);
  // The body: `voice` only when flagged.
  const base = { clientId: 'p_1_abcdef', text: 'hello', at: 1794380000000, attachmentIds: ['a'.repeat(32)] };
  assert.deepEqual(sendBody({ ...base, voice: { id: 'a'.repeat(32) } }).voice, { id: 'a'.repeat(32) });
  assert.equal('voice' in sendBody(base), false);
  assert.equal('voice' in sendBody({ ...base, voice: null }), false);
  assert.equal(isAudioType('audio/mp4'), true);
  assert.equal(isAudioType('audio/mp4;codecs=mp4a.40.2'), true);
  assert.equal(isAudioType('image/png'), false);
});

test('the composer shows the microphone only where the server and the browser can, and sends the note', async () => {
  const src = await readFile(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8');
  assert.match(src, /const voiceOn = chat\.status\?\.voice === true && recordable;/);
  assert.match(src, /\{voiceOn && \(note\.phase === 'idle' \|\| \(note\.phase === 'failed' && !note\.id\)\) && \(\s*<button type="button" className="o-chat-iconbtn o-chat-mic" aria-label="Record a voice note"/);
  assert.match(src, /chat\.send\(\{ text: text\.trim\(\), replyTo: replyTo\?\.id \?\? null, files, voice: noteSend, ref \}\);/);
  assert.match(src, /!notePending\(note\)/, 'no send while it records or transcribes');
  assert.match(src, /if \(note\.text && !keepNote\(noteFor, note\.text\)\) return;\n\s*mergedRef\.current = note\.id;/, 'the transcript fills the words it was begun for, for review, and once it is taken');
  assert.match(src, /<audio key=\{a\.id\} className="o-chat-audio" controls preload="none" src=\{attachmentUrl\(a\.id\)\}/, 'a sent note plays in the bubble');
  assert.match(src, /\{note\.id && <audio className="o-chat-audio" controls preload="none" src=\{attachmentUrl\(note\.id\)\}/, 'the chip plays the server\'s copy, never a blob: URL');
  assert.doesNotMatch(src, /createObjectURL/);
  const chat = await readFile(new URL('../src/orbit/useChat.js', import.meta.url), 'utf8');
  assert.match(chat, /attachmentIds: voice \? \[voice\.id\] : \[\],\s*voice: voice\?\.transcribed \? \{ id: voice\.id \} : null/, 'the uploaded note is not uploaded again');
  const hook = await readFile(new URL('../src/orbit/useVoiceNote.js', import.meta.url), 'utf8');
  assert.match(hook, /if \(ms >= VOICE_MAX_MS\) \{ stop\('cap'\); return; \}/);
  assert.match(hook, /if \(document\.visibilityState !== 'visible'\) stop\('hidden'\);/);
  assert.match(hook, /recorder\.start\(1000\);/, 'data each second, so an interruption loses at most that');
  assert.doesNotMatch(hook, /createObjectURL/);
});
