// Tell me when it's done (single-pane build 39; NEXT §199): a bell on a running agent's row, on a
// board item's card and on the update card. The server keeps each and sends the one notification
// (server/lib/tell-when.mjs has the rules); this file words the bell and holds what the page knows
// (createBellDesk). Checked by web/test/orbit-tell-when.test.js.
import { OPAQUE_ID } from './answers.js';

export const BELLS_POLL_MS = 30_000;
export const BELLS_TIMEOUT_MS = 15_000;
// After a tap every bell of the page waits this long: Undo stands where the tap was.
export const HOLD_MS = 700;
export const UPDATE_REF = 'update';
const RUN_ID = /^[0-9a-f]{16}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export const refOk = (kind, ref) => typeof ref === 'string' && (kind === 'run' ? RUN_ID.test(ref) : kind === 'item' ? OPAQUE_ID.test(ref) : kind === 'update' && ref === UPDATE_REF);
export const bellKey = (kind, ref) => `${kind}:${ref}`;

// GET /api/tell-when's `tellWhen` as the keys that have a bell; null for anything else.
export function cleanBells(raw) {
  if (!isObject(raw) || !Array.isArray(raw.bells)) return null;
  return raw.bells.filter(b => isObject(b) && refOk(b.kind, b.ref)).map(b => bellKey(b.kind, b.ref));
}

// The state before a word from the server. `can`: null until then, false on a device that can have
// none (not paired, not him, a server from before this).
export const NO_BELLS = Object.freeze({ can: null, on: [], held: false, notes: {} });

export const WORDS = Object.freeze({ ask: "Tell me when it's done", set: "You'll be told.", undo: 'Undo' });
// What one bell shows: null for nothing at all, 'wait' for its empty place until the server has
// spoken (so nothing below moves when it does), 'ask' or 'set'. `offer` false is a thing that is
// over: no new bell, but one that waits for the morning can still be undone.
export function bellView(state, kind, ref, offer = true) {
  if (!refOk(kind, ref) || state.can === false) return null;
  if (state.can === true && state.on.includes(bellKey(kind, ref))) return 'set';
  return !offer ? null : state.can === null ? 'wait' : 'ask';
}

// What useTellWhen.js wires to the page: `api` is { list, send }, both answering with the server's
// body; errors carry `status` and `body`.
export function createBellDesk({ api, onState = () => {}, setTimer = (fn, ms) => setTimeout(fn, ms) }) {
  let state = NO_BELLS;
  let saves = 0; // taps sent or answered: a read begun before one doesn't put the old list back
  let reading = null;
  const set = patch => { state = { ...state, ...patch }; onState(state); };
  const drop = (o, k) => { const { [k]: gone, ...rest } = o; void gone; return rest; };
  const take = body => { const on = cleanBells(body?.tellWhen); if (on !== null) set({ on, can: true }); return on !== null; };

  async function read() {
    const from = saves;
    try {
      const body = await api.list();
      if (from === saves && !take(body)) set({ can: false });
    } catch (err) {
      if ([401, 403, 404].includes(err?.status)) set({ can: false, on: [] });
    }
  }
  // One read at a time; who asks while one runs waits for that one.
  const load = () => (reading ??= read().finally(() => { reading = null; }));

  async function tap(kind, ref, on) {
    if (state.held) return;
    const key = bellKey(kind, ref);
    saves += 1;
    set({ held: true, notes: drop(state.notes, key) });
    try {
      take(await api.send({ kind, ref, on }));
    } catch (err) {
      take(err?.body);
      const said = typeof err?.body?.error === 'string' ? err.body.error.trim() : '';
      const words = said ? `${said[0].toUpperCase()}${said.slice(1).replace(/\.$/, '')}.` : 'JarvisOS did not answer. Look again in a moment.';
      set({ notes: { ...state.notes, [key]: words } });
    }
    saves += 1;
    setTimer(() => { set({ held: false }); load(); }, HOLD_MS);
  }

  return { load, tap, state: () => state };
}
