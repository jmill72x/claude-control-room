import { useEffect, useSyncExternalStore } from 'react';
import { answerDrill, cancelDrill, drillStatus, startDrill, tailDrill } from './fireDrillApi.js';
import { DRILL_KEY, NO_ANSWER, OPEN_POLL_MS, POLL_MS, localOf, localText, planOf } from '../lib/orbit/fire-drill.js';
import { faceIdError } from '../lib/orbit/stop.js';

// The fire drill as this page knows it (src/lib/orbit/fire-drill.js has the words and the
// rules): one store for the band on every tab and the section in Chat's settings, so both
// say the same. `status` is the server's last answer, `fresh` whether the last request was
// answered at all, and `local` the plan kept on the device for the time the server is dark
// (two times and an id, under DRILL_KEY; public/offline.js reads the same key).

const readKept = () => { try { return localOf(window.localStorage.getItem(DRILL_KEY), Date.now()); } catch { return null; } };
function keep(local) {
  try {
    if (local) window.localStorage.setItem(DRILL_KEY, localText(local));
    else window.localStorage.removeItem(DRILL_KEY);
  } catch { /* storage off: the open page still has it */ }
}

let state = { status: null, fresh: false, asked: false, local: readKept(), busy: null, error: null };
const subs = new Set();
const set = patch => { state = { ...state, ...patch }; for (const fn of subs) fn(); };
const subscribe = fn => { subs.add(fn); return () => subs.delete(fn); };

// A server answer decides: its plan is kept, or nothing is.
function took(status) {
  const local = planOf(status);
  keep(local);
  set({ status, fresh: true, asked: true, local });
}
// No answer: JarvisOS is dark, or away. The kept plan stays while it is still one.
function missed() {
  const local = state.local ? localOf(localText(state.local), Date.now()) : null;
  if (state.local && !local) keep(null);
  set({ fresh: false, asked: true, local });
}

let loading = null;
export function loadDrill() {
  loading ??= drillStatus().then(took, missed).finally(() => { loading = null; });
  return loading;
}

const wordsOf = err => (err?.status ? String(err.message) : err?.name !== 'TypeError' ? faceIdError(err) : NO_ANSWER);
async function act(name, work) {
  if (state.busy !== null) return;
  set({ busy: name, error: null });
  try {
    took(await work());
  } catch (err) {
    set({ error: wordsOf(err) });
    await loadDrill();
  } finally {
    set({ busy: null });
  }
}
export const startNow = knowing => act('start', () => startDrill({ knowing }));
export const callOff = id => act('cancel', () => cancelDrill(id));
export const sayAnswer = (id, q, a) => act(`answer:${q}`, () => answerDrill(id, q, a));
export const askTail = id => act('tail', () => tailDrill(id));
export const clearError = () => set({ error: null });

export const useFireDrill = () => useSyncExternalStore(subscribe, () => state);

// Once, in the app's shell: asks at the start and whenever the page comes back into view,
// every few seconds while a drill is planned or dark, and now and then while its questions
// are open (the result closes on the server's clock).
export function useFireDrillWatch() {
  const s = useFireDrill();
  useEffect(() => {
    loadDrill();
    const onSee = () => { if (document.visibilityState === 'visible') loadDrill(); };
    document.addEventListener('visibilitychange', onSee);
    return () => document.removeEventListener('visibilitychange', onSee);
  }, []);
  const pace = s.local !== null ? POLL_MS : s.fresh && s.status?.last?.open === true ? OPEN_POLL_MS : null;
  useEffect(() => {
    if (pace === null) return undefined;
    const id = setInterval(() => { if (document.visibilityState === 'visible') loadDrill(); }, pace);
    return () => clearInterval(id);
  }, [pace]);
}
