import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadAttachment, voiceStatus } from './chatApi.js';
import { pickMime, micProblem, AUDIO_TYPE, AUDIO_BITS, VOICE_MAX_MS, VOICE_NAME, POLL_MS, POLL_MAX_MS } from '../lib/orbit/voice.js';

// One voice note in the composer (board 0b4ca0a2; the rules are in lib/orbit/voice.js).
// `note.phase`: idle, asking (the microphone prompt), recording ({ms}), uploading,
// transcribing ({id}), ready ({id, text, seconds}) or failed ({problem}, and {id} when
// the audio reached the Mac, so it can still go alone). Nothing makes a blob: or data:
// URL (the page's policy allows neither): the chip plays the server's pending copy.
//
// Recording stops by itself at 5:00 and when the page is hidden (iOS stops the
// microphone then anyway), keeping what it has; the recorder hands its data over each
// second, so an interruption loses at most that.
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function useVoiceNote() {
  const [note, setNote] = useState({ phase: 'idle' });
  const rec = useRef(null);
  const alive = useRef(true);
  // Each recording's number: a cancel or a new note ends an older one's upload and polls.
  const gen = useRef(0);

  const release = r => {
    clearInterval(r.timer);
    for (const track of r.stream.getTracks()) { try { track.stop(); } catch { /* already stopped */ } }
    if (rec.current === r) rec.current = null;
  };

  const finish = useCallback(async r => {
    release(r);
    if (r.cancelled || !alive.current) return;
    const my = r.gen;
    const ms = Math.min(r.ms ?? Date.now() - r.startedAt, VOICE_MAX_MS);
    const blob = new Blob(r.chunks, { type: AUDIO_TYPE });
    if (blob.size === 0) { setNote({ phase: 'failed', problem: 'Nothing was recorded.', ms }); return; }
    setNote({ phase: 'uploading', ms, why: r.why, blob });
    let up;
    try { up = await uploadAttachment(blob, VOICE_NAME); } catch (err) {
      if (gen.current === my && alive.current) setNote({ phase: 'failed', ms, why: r.why, problem: `The note could not be uploaded: ${err?.message ?? err}` });
      return;
    }
    if (gen.current !== my || !alive.current) return;
    const base = { ms, why: r.why, blob, id: up.id, bytes: up.bytes };
    setNote({ phase: 'transcribing', ...base });
    const started = Date.now();
    while (Date.now() - started < POLL_MAX_MS) {
      await sleep(POLL_MS);
      if (gen.current !== my || !alive.current) return;
      let v;
      try { v = await voiceStatus(up.id); } catch (err) {
        if (gen.current !== my || !alive.current) return;
        if (err?.status === 404) { setNote({ phase: 'failed', ...base, id: null, problem: 'The note expired on the Mac; record it again.' }); return; }
        continue; // a dropped request: ask again next second
      }
      if (gen.current !== my || !alive.current) return;
      if (v?.state === 'done') { setNote({ phase: 'ready', ...base, text: v.text ?? '', seconds: v.seconds }); return; }
      if (v?.state === 'failed') { setNote({ phase: 'failed', ...base, problem: v.problem ?? 'The Mac could not transcribe it.' }); return; }
    }
    if (gen.current === my && alive.current) setNote({ phase: 'failed', ...base, problem: 'The Mac took too long to transcribe it.' });
  }, []);

  const stop = useCallback((why = 'stop') => {
    const r = rec.current;
    if (!r || r.recorder.state === 'inactive') return;
    r.why = why;
    r.ms = Date.now() - r.startedAt;
    try { r.recorder.stop(); } catch { finish(r); }
  }, [finish]);

  const start = useCallback(async () => {
    if (rec.current) return;
    const my = ++gen.current;
    const mimeType = pickMime(window.MediaRecorder?.isTypeSupported?.bind(window.MediaRecorder));
    setNote({ phase: 'asking' });
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) {
      if (gen.current === my && alive.current) setNote({ phase: 'failed', problem: micProblem(err) });
      return;
    }
    if (gen.current !== my || !alive.current) { for (const t of stream.getTracks()) t.stop(); return; }
    let recorder;
    try { recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: AUDIO_BITS }); } catch (err) {
      for (const t of stream.getTracks()) t.stop();
      setNote({ phase: 'failed', problem: micProblem(err) });
      return;
    }
    const r = { recorder, stream, chunks: [], startedAt: Date.now(), why: 'stop', ms: null, timer: null, cancelled: false, gen: my };
    rec.current = r;
    recorder.ondataavailable = e => { if (e.data && e.data.size > 0) r.chunks.push(e.data); };
    recorder.onstop = () => { finish(r); };
    recorder.onerror = () => { r.why = 'error'; r.ms = Date.now() - r.startedAt; finish(r); };
    recorder.start(1000);
    r.timer = setInterval(() => {
      const ms = Date.now() - r.startedAt;
      if (ms >= VOICE_MAX_MS) { stop('cap'); return; }
      setNote(n => (n.phase === 'recording' ? { ...n, ms } : n));
    }, 250);
    setNote({ phase: 'recording', ms: 0 });
  }, [finish, stop]);

  // Cancel: whatever is under way ends, and nothing is kept on this page (an upload
  // already made expires on the server within the hour).
  const cancel = useCallback(() => {
    gen.current++;
    const r = rec.current;
    if (r) {
      r.cancelled = true;
      if (r.recorder.state !== 'inactive') { try { r.recorder.stop(); } catch { release(r); } } else release(r);
    }
    setNote({ phase: 'idle' });
  }, []);

  // The page hidden (another app, the lock screen, a call): stop and keep what there is.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState !== 'visible') stop('hidden'); };
    const onPageHide = () => stop('hidden');
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [stop]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const r = rec.current;
      if (r) { r.cancelled = true; try { r.recorder.stop(); } catch { /* gone */ } release(r); }
    };
  }, []);

  return { note, start, stop, cancel };
}
