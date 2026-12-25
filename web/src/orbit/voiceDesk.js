import { useEffect, useSyncExternalStore } from 'react';
import { uploadAttachment, voiceStatus } from './chatApi.js';
import { holdReload } from './buildWatch.js';
import { draft } from './chatDraft.js';
import { outBox } from './outBox.js';
import { story } from './storyDesk.js';
import { keepNote } from './storyBox.js';
import { hasDraft } from '../lib/orbit/chat-draft.js';
import { createVoiceDesk } from '../lib/orbit/voice-desk.js';
import { notePending } from '../lib/orbit/voice.js';

// The page's one voice note (lib/orbit/voice-desk.js), over the browser's recorder and the message box.
// Nothing makes a blob: or data: URL (the page's policy allows neither): the chip plays the server's copy.
const hidden = () => document.visibilityState !== 'visible';
export const voice = createVoiceDesk({
  media: () => navigator.mediaDevices, Recorder: () => window.MediaRecorder, hidden,
  upload: uploadAttachment, status: voiceStatus,
  over: draft.get, used: () => draft.get().ref !== null || hasDraft(draft.get()),
  bring: outBox.over, keep: keepNote
});

// On every tab: the box is in use while a note is made for it, a new build's reload waits for it, and
// words that were not taken are tried again with the next change.
const noting = () => outBox.noting(voice.noting());
voice.subscribe(() => { noting(); holdReload('chat-voice', voice.get().note.phase !== 'idle'); });
draft.subscribe(() => { voice.settle(); noting(); });
story.subscribe(() => voice.settle());

// The page hidden (another app, the lock screen, a call): iOS stops the microphone then anyway, so the
// recording ends and what there is is kept. One that is still asked for
// starts only if the page is in sight when the microphone is given.
document.addEventListener('visibilitychange', () => { if (hidden()) voice.stop('hidden'); });
window.addEventListener('pagehide', () => voice.stop('hidden'));

// The composer's: the recording ends as it goes, the note stays.
export function useVoiceNote() {
  useEffect(() => () => voice.leave(), []);
  return useSyncExternalStore(voice.subscribe, voice.get, voice.get);
}
// Whether a note is being written out: for the Chat tab's sign, on the other tabs.
const writing = () => notePending(voice.get().note);
export const useWriting = () => useSyncExternalStore(voice.subscribe, writing, writing);
