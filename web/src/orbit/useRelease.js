import { useEffect, useSyncExternalStore } from 'react';
import { askRelease, faceFor, releaseStatus, startRelease } from './releaseApi.js';
import { FACE_MS, TAP_WORDS, idleTap, paceOf, tapNow } from '../lib/orbit/release.js';
import { faceIdError } from '../lib/orbit/stop.js';

// A release as this page knows it (src/lib/orbit/release.js has the words and the rules): one
// store for the card in Needs you and the line in the band. `status` is the server's last
// answer, `readAt` when it came, `fresh` whether the last request was answered at all, and
// `tap` how far a start on this page is.
let state = { status: null, readAt: null, fresh: false, tap: idleTap };
const subs = new Set();
const set = patch => { state = { ...state, ...patch }; for (const fn of subs) fn(); };
const subscribe = fn => { subs.add(fn); return () => subs.delete(fn); };

const shownBound = () => state.status?.card?.bound ?? null;
const took = status => { set({ status, readAt: Date.now(), fresh: true }); set({ tap: tapNow(state.tap, shownBound(), Date.now()) }); };

let loading = null;
export function loadRelease() {
  loading ??= releaseStatus().then(took, () => set({ fresh: false })).finally(() => { loading = null; });
  return loading;
}

// Right after its switch changed: a request already on its way may have been answered from before
// that, so its answer is waited for and another one follows. The pace does the rest.
export const askReleaseAgain = () => (loading ?? Promise.resolve()).then(loadRelease);

const wordsOf = err => (err?.status ? String(err.message) : null);

// The first tap: the Mac looks once more, and the challenge comes back.
export async function askNow(bound) {
  if (state.tap.step !== 'idle' || bound !== shownBound()) return;
  set({ tap: { ...idleTap, step: 'asking', bound } });
  try {
    const r = await askRelease(bound);
    // The server gives back the card it looked at: another one than was tapped starts nothing.
    if (r.bound !== bound || shownBound() !== bound) { set({ tap: { ...idleTap, error: TAP_WORDS.gone } }); await loadRelease(); return; }
    const tap = { step: 'face', bound, key: r.publicKey, at: Date.now(), error: null };
    set({ tap });
    setTimeout(() => { if (state.tap === tap) set({ tap: tapNow(tap, shownBound(), Date.now()) }); }, FACE_MS + 50);
  } catch (err) {
    set({ tap: { ...idleTap, error: wordsOf(err) ?? "JarvisOS didn't answer, so nothing was started. Try again." } });
    await loadRelease();
  }
}

// The second tap: Face ID at once, then the start for that one card.
export async function startNow(bound) {
  const tap = tapNow(state.tap, shownBound(), Date.now());
  if (tap.step !== 'face' || tap.bound !== bound) { set({ tap: tap.step === 'face' ? { ...idleTap, error: TAP_WORDS.gone } : tap }); return; }
  set({ tap: { ...tap, step: 'starting' } });
  let sent = false;
  try {
    const cred = await faceFor(tap.key);
    sent = true;
    const status = await startRelease(bound, cred);
    set({ tap: idleTap });
    took(status);
  } catch (err) {
    // Sent and not answered: it may have started, and the next look says so.
    set({ tap: { ...idleTap, error: wordsOf(err) ?? (sent ? TAP_WORDS.lost : faceIdError(err)) } });
    await loadRelease();
  }
}
export const leaveTap = () => { if (state.tap.step === 'face' || state.tap.step === 'idle') set({ tap: idleTap }); };

export const useRelease = () => useSyncExternalStore(subscribe, () => state);

// Once, in the app's shell: at the start, whenever the page comes back into view, every few
// seconds while one runs or is being checked, and seldom while the feature is off. The switch that
// turns it on asks by itself (Switches.jsx, askReleaseAgain).
export function useReleaseWatch() {
  const s = useRelease();
  useEffect(() => {
    loadRelease();
    const onSee = () => { if (document.visibilityState === 'visible') loadRelease(); };
    document.addEventListener('visibilitychange', onSee);
    return () => document.removeEventListener('visibilitychange', onSee);
  }, []);
  const pace = paceOf(s.status, s.tap.step !== 'idle' || s.status?.checking === true);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') loadRelease(); }, pace);
    return () => clearInterval(id);
  }, [pace]);
}
