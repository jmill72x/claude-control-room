// The page's one voice note (docs/readme/voice-note-kept.md): its recording, its upload and the wait for
// the Mac's words, kept in the page's memory and not in the Chat tab, so leaving Chat loses none of it.
// Checked by web/test/orbit-voice-desk.test.js; orbit/voiceDesk.js gives it the browser and the box.
//
// `note.phase`: idle, asking (the microphone prompt), recording ({ms}), uploading, transcribing ({id}),
// ready ({id, text, seconds}) or failed ({problem}, {blob} the recording, for Try again, and {id} when it
// reached the Mac, so it can still go alone). `note.for`: the question of the day it was begun for, null
// for the message.
// `note.merged`: only with words, false until they are where they belong.
// `note.about`: what stood over the message box then (note-about.js), `note.begun` when, `note.again` once
// it was tried again.
//
// What holds:
// - The words go once, and only into what the note was begun for. Not taken there, they stay with the
//   note and are tried again with the next change; until then nothing is sent from the box (noteWaits).
// - A recording goes with nothing else (`strayed`), and nothing here sends.
// - Leaving Chat or the page ends a recording, as Stop does: no microphone runs, or starts, out of his sight.
// - A recording that failed is in this state and nowhere else: not stored, not logged, not in a report. It
//   goes to the Mac again only by his tap (`again`), and is gone once its words or the recording itself
//   went, once he removes it, with the pairing, and with the page.
// - Cancel, a new note and the end of the pairing end an older one's upload and its wait (`gen`).
import { noteApart, overSame, withoutReply } from './note-about.js';
import { sameBox } from './story-row.js';
import { AUDIO_BITS, AUDIO_TYPE, micProblem, noteAgain, noteEmpty, notePending, pickMime, POLL_MAX_MS, POLL_MS, VOICE_MAX_MS, VOICE_NAME } from './voice.js';

const IDLE = Object.freeze({ phase: 'idle', for: null });

// The browser: `media()` navigator.mediaDevices, `Recorder()` MediaRecorder, `upload(blob, name, signal)`,
// `status(id)`, `hidden()` whether the page is out of sight, and the clock. The box: `over()` what stands
// over it, { ref, replyTo }, `used()` whether anything is in it, `bring(about)` that over an empty one, and
// `keep(q, text, was, written)` the words into the answer to `q`, or into the message for null; false when
// not taken. `written`: when they were spoken, for a note that had failed.
export function createVoiceDesk({ media, Recorder, upload, status, hidden, over, used, bring, keep, now = () => Date.now(), sleep = ms => new Promise(ok => setTimeout(ok, ms)), every = (fn, ms) => setInterval(fn, ms), stopEvery = t => clearInterval(t) }) {
  // kept: a note's words went to the question, out of his sight.
  let state = { note: IDLE, kept: false };
  let rec = null;
  let gen = 0;
  let going = null; // the upload under way
  let placing = false;
  const listeners = new Set();
  const set = patch => { state = { ...state, ...patch }; for (const fn of [...listeners]) fn(); };
  const put = note => { const { for: q, about, begun, again: tried } = state.note; set({ note: { for: q, about, begun, again: tried, ...note } }); settle(); };
  const strayed = () => state.note.phase !== 'idle' && (!sameBox(state.note.for, over().ref) || noteApart(state.note, over()));

  const told = () => { if (state.kept) set({ kept: false }); };

  // The words to where they belong, once. Called again with each change of the box and of the answers.
  function settle() {
    if (placing || state.note.phase !== 'ready') return;
    placing = true;
    try {
      const { note } = state;
      if (noteApart(note, over()) && !bring(note.about)) return;
      if (note.merged === false) {
        if (!keep(note.for, note.text, note.about?.was ?? null, note.again ? note.begun : null)) return;
        set({ note: { ...note, merged: true } });
      }
      if (!note.text || !strayed()) return;
      // With an empty box the question's own row shows them.
      set({ note: IDLE, kept: note.for !== null && used() });
    } finally { placing = false; }
  }

  const release = r => {
    stopEvery(r.timer);
    for (const track of r.stream.getTracks()) { try { track.stop(); } catch { /* already stopped */ } }
    if (rec === r) rec = null;
  };
  async function finish(r) {
    if (r.done) return;
    r.done = true;
    release(r);
    const mine = () => gen === r.gen;
    if (!mine()) return;
    const ms = Math.min(r.ms ?? now() - r.startedAt, VOICE_MAX_MS);
    const blob = new Blob(r.chunks, { type: AUDIO_TYPE });
    if (blob.size === 0) { put({ phase: 'failed', problem: 'Nothing was recorded.', ms }); return; }
    carry({ ms, why: r.why, blob });
  }

  // Try again: his tap, and nothing else, for a note that failed with its recording still here. The second
  // of two taps finds it under way. `gone`: the message it replied to is not in the thread any more.
  function again(gone = false) {
    const { note } = state;
    if (!noteAgain(note)) return;
    const { ms, why, blob, id = null, bytes } = note;
    // What it was begun with stands over the box again first; with something else there it waits.
    const lost = gone && Boolean(note.about?.replyTo);
    const about = lost ? withoutReply(note.about, note.begun) : note.about;
    if (about && (lost || !overSame(about, over())) && !bring(about)) return;
    set({ note: { ...note, about, again: true } });
    gen += 1;
    carry({ ms, why, blob }, id === null ? null : { id, bytes });
  }

  // The recording to the Mac, and its words back. `had`: the copy the Mac was given before. It is asked for
  // first, for its words may be there by now, and only one that has none is followed by another copy.
  async function carry(have, had = null) {
    const my = gen, mine = () => gen === my;
    put({ phase: 'uploading', ...have });
    let v = null;
    if (had !== null) {
      try { v = await status(had.id); } catch (err) {
        if (!mine()) return;
        if (err?.status !== 404) { put({ phase: 'failed', ...have, ...had, problem: 'The Mac could not be reached.' }); return; }
        had = null; // it is not there any more
      }
      if (!mine()) return;
      if (v?.state === 'done') { heard({ ...have, ...had }, v); return; }
    }
    let up = v !== null && v.state !== 'failed' ? had : null;
    if (up === null) {
      going = new AbortController();
      try { up = await upload(have.blob, VOICE_NAME, going.signal); } catch (err) {
        if (mine()) put({ phase: 'failed', ...have, ...had, problem: `The note could not be uploaded: ${err?.status ? err.message : 'the Mac did not answer.'}` });
        return;
      }
      if (!mine()) return;
    }
    await wait({ ...have, id: up.id, bytes: up.bytes }, mine);
  }
  const heard = (base, v) => put({ phase: 'ready', ...base, text: v.text ?? '', seconds: v.seconds, merged: !v.text });
  async function wait(base, mine) {
    put({ phase: 'transcribing', ...base });
    const started = now();
    while (now() - started < POLL_MAX_MS) {
      await sleep(POLL_MS);
      if (!mine()) return;
      let v;
      try { v = await status(base.id); } catch (err) {
        if (!mine()) return;
        if (err?.status === 404) { put({ phase: 'failed', ...base, id: null, problem: 'The note expired on the Mac.' }); return; }
        continue; // a dropped request: ask again next second
      }
      if (!mine()) return;
      if (v?.state === 'done') { heard(base, v); return; }
      if (v?.state === 'failed') { put({ phase: 'failed', ...base, problem: v.problem ?? 'The Mac could not transcribe it.' }); return; }
    }
    put({ phase: 'failed', ...base, problem: 'The Mac took too long to transcribe it.' });
  }

  function stop(why = 'stop') {
    const r = rec;
    if (!r || r.recorder.state === 'inactive') return;
    r.why = why;
    r.ms = now() - r.startedAt;
    try { r.recorder.stop(); } catch { finish(r); }
  }

  // `q`: the question over the box, or null for the message; `quote`: the line of the message he replies to,
  // if one is drawn. Not over a note that is there: it would be lost.
  async function start(q, quote = null) {
    if (rec || !(state.note.phase === 'idle' || noteEmpty(state.note))) return;
    gen += 1;
    const my = gen;
    const { ref, replyTo } = over();
    set({ note: { phase: 'asking', for: q, about: q === null ? { ref, replyTo: quote === null ? null : replyTo, quote } : null, begun: now(), again: false }, kept: false });
    let stream;
    try { stream = await media().getUserMedia({ audio: true }); } catch (err) {
      if (gen === my) put({ phase: 'failed', problem: micProblem(err) });
      return;
    }
    const drop = () => { for (const t of stream.getTracks()) t.stop(); };
    if (gen !== my) { drop(); return; }
    // Decided now, as the microphone is given: the browser's own question may have hidden the page
    // meanwhile. In sight, it starts; hidden after that, it is stopped (orbit/voiceDesk.js).
    if (hidden()) { drop(); cancel(); return; }
    const MediaRecorder = Recorder();
    const r = { recorder: null, stream, chunks: [], startedAt: now(), why: 'stop', ms: null, timer: null, done: false, gen: my };
    try {
      r.recorder = new MediaRecorder(stream, { mimeType: pickMime(MediaRecorder.isTypeSupported?.bind(MediaRecorder)), audioBitsPerSecond: AUDIO_BITS });
      r.recorder.ondataavailable = e => { if (e.data && e.data.size > 0) r.chunks.push(e.data); };
      r.recorder.onstop = () => { finish(r); };
      r.recorder.onerror = () => { r.why = 'error'; r.ms = now() - r.startedAt; finish(r); };
      r.recorder.start(1000); // data each second, so an interruption loses at most that
    } catch (err) {
      drop();
      put({ phase: 'failed', problem: micProblem(err) });
      return;
    }
    rec = r;
    r.timer = every(() => {
      const ms = now() - r.startedAt;
      if (ms >= VOICE_MAX_MS) { stop('cap'); return; }
      if (state.note.phase === 'recording') put({ ...state.note, ms });
    }, 250);
    put({ phase: 'recording', ms: 0 });
  }

  // Whatever is under way ends, and nothing is kept on this page (an upload already made expires on
  // the server within the hour).
  function cancel() {
    gen += 1;
    going?.abort(); // one he threw away does not go on to the Mac
    going = null;
    const r = rec;
    if (r) {
      r.done = true;
      release(r);
      if (r.recorder.state !== 'inactive') { try { r.recorder.stop(); } catch { /* gone */ } }
    }
    set({ note: IDLE });
  }

  return {
    get: () => state,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    start, stop, cancel, settle, again,
    // He left Chat, and has seen what it said: a recording ends there and what it has is written out.
    // Before the microphone was given there is nothing to keep, nor in one that failed with nothing in it.
    leave() { told(); if (state.note.phase === 'asking' || noteEmpty(state.note)) cancel(); else stop('left'); },
    told,
    // Whether the message box counts as in use for it: not for one that only stays by the box, nor for
    // one that failed with nothing in it. Else what it is for: 'message' or 'answer'.
    noting: () => state.note.phase !== 'idle' && !noteEmpty(state.note) && (!strayed() || notePending(state.note)) && (state.note.for === null ? 'message' : 'answer'),
    // The device is no longer paired.
    forget: () => { cancel(); set({ kept: false }); }
  };
}
