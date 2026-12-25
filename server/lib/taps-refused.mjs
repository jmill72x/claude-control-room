// Taps that aren't taken (docs/readme/taps-that-arent-taken.md): when the server refuses several taps of
// one device for one reason, the lead hears of it at once and Heads up has a line.
//
// What holds:
// - It is told of a refusal after it was decided (lib/chat-routes.mjs, verdict; lib/stepup.mjs, refused).
//   It answers nothing to either and never throws, so it can change no refusal, no limit and no lock-out.
// - Only a paired device that may approve counts, by its id, which never leaves this file. What is said is
//   its kind, from the page's own `jos-on` cookie (lib/proven.mjs, kindOf), or "device".
// - RUN_OF of one reason from one device in WINDOW_MS make a run. It goes on until WINDOW_MS pass without
//   another one, and its count goes on with it.
// - The lead's event goes with the fifth. One an hour for a reason, whichever device it was: that is held
//   by the events' own ledger (lib/events.mjs, tapsRefused), so a restart makes no second one.
// - It is kept in memory only. A restart forgets the counts and the line; an event that could not be made
//   is tried again with the next refusal of the run, and never otherwise.
import { ON } from './page-broke-text.mjs';
import { isReason, RUN_OF } from './taps-refused-text.mjs';

// THE ONE SWITCH: false and a restart, and nothing is counted, told or shown.
export const TAPS_REFUSED_ON = true;

const MIN = 60e3, HOUR = 60 * MIN;
export const WINDOW_MS = 10 * MIN;
export const TELL_EVERY_MS = HOUR;
export const SHOW_MS = 24 * HOUR;   // how long after the last one Heads up says it
export const KEPT_MAX = 64;

// `tell(run)` hands one to the events (lib/events.mjs, tapsRefused) and answers { status }, and when an
// earlier event of the same reason holds it, `at`: when that one was made.
export function createTapsRefused({ tell = async () => ({ status: 'off' }), now = Date.now, log = line => console.error(line), enabled = TAPS_REFUSED_ON } = {}) {
  const kinds = new Map();  // device id -> its kind, as its last request said
  const kept = new Map();   // `${device id} ${reason}` -> { times, run, shown }, the last refused at the end

  // The device a request came from says what it is.
  function from(id, kind) {
    if (!enabled || !Object.hasOwn(ON, kind ?? '')) return;
    kinds.delete(id);
    kinds.set(id, kind);
    if (kinds.size > KEPT_MAX) kinds.delete(kinds.keys().next().value);
  }

  async function offer(run) {
    run.asking = true;
    try {
      const r = await tell({ kind: run.kind, why: run.why, n: run.n, first: run.first, last: run.last });
      if (r?.status === 'made') { run.told = now(); run.heard = null; } else if (r?.status === 'held' && Number.isFinite(r.at)) run.heard = r.at;
    } catch (err) { log(`taps refused: an event could not be made (${err?.code ?? err?.name ?? 'error'})`); } finally { run.asking = false; }
  }

  // One refused tap. Resolves once an event it led to is made or not; no caller waits for it.
  async function refused({ id, approver }, why) {
    try {
      if (!enabled || approver !== true || !isReason(why)) return;
      const at = now(), key = `${id} ${why}`;
      const was = kept.get(key);
      // (Either way round: the clock may have been put back.)
      const on = was !== undefined && Math.abs(at - was.run.last) < WINDOW_MS;
      const run = on ? was.run : { why, first: at, n: 0, told: null, heard: null, asking: false };
      run.kind = kinds.get(id) ?? 'other';
      run.n++;
      run.last = Math.max(at, run.first);
      const times = [...(on ? was.times : []), at].slice(-RUN_OF);
      const full = times.length === RUN_OF && Math.abs(at - times[0]) < WINDOW_MS;
      kept.delete(key);
      kept.set(key, { times, run, shown: full ? run : was?.shown ?? null });
      if (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value);
      if (full && !run.asking && (run.told === null || Math.abs(at - run.told) >= TELL_EVERY_MS)) await offer(run);
    } catch (err) { log(`taps refused: one could not be counted (${err?.code ?? err?.name ?? 'error'})`); }
  }

  // For Heads up, the run with the newest refusal first; null while there is nothing to say.
  function view() {
    const at = now();
    const runs = [...kept.values()].map(k => k.shown).filter(r => r !== null && at - r.last < SHOW_MS).reverse().sort((a, b) => b.last - a.last);
    return runs.length === 0 ? null : runs.map(({ kind, why, n, first, last, told, heard }) => ({ kind, why, n, first, last, told, heard }));
  }

  return { on: enabled, from, refused, view };
}
