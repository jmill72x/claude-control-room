// "Try it once" on the Overview (single-pane build 35, NEXT §188): what the owner said of each new
// thing, on each kind of device. The list is lib/tried-text.mjs's, the page's half
// web/src/lib/orbit/try-once.js.
//
// What holds:
// - An answer is kept by the kind of device (iPhone, iPad, Mac), not by the pairing: a phone that
//   is paired again is asked nothing twice. The first answer there stands. Hide counts everywhere.
// - Worked and Hide reach the lead as one event for all the taps of a sitting, GATHER_MS after the
//   last one, in fixed words (tried-text.mjs, triedText). Until then the tap can be undone. One
//   that could not be made (the kill switch, its caps, a full disk) is offered again at each look.
//   A server stopped between the event and its note here tells the lead a second time.
// - Something's off is a chat message of his own (lib/refs.mjs, type `try`); this only notes that
//   he sent it, and how many he may send.
// - Nothing here sends a notification, and nothing is asked again: a row leaves this file KEEP_MS
//   after its last answer, long after the page stopped showing it (README, "Try it once").
// - The file is data/tried.json. One that can't be read is kept beside it and the rows show again.
import { TRY_ID, TRY_ROWS, isDevice, rowOf } from './tried-text.mjs';

export const VERSION = 1;
export const FILE_MAX_BYTES = 64 * 1024;
export const GATHER_MS = 2 * 60e3;
export const PASS_MS = 30e3;
export const TAPS_HOURLY = 60;
export const WORDS_HOURLY = 12;
export const KEEP_MS = 120 * 24 * 3600e3;
const HOUR = 3600e3;
const DID = new Set(['worked', 'off', 'hide']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const errorOf = err => err?.code ?? err?.name ?? 'error';

export const TRIED_WORDS = Object.freeze({
  gone: 'That is not on the list any more.',
  told: 'Jarvis has this already. Tell him in Chat if it is not right.',
  often: 'That is a lot of taps for one hour. Try again later.',
  unsaved: 'The Mac could not save that, so nothing changed. Try again.'
});

// One answer as it is kept, { did, on, at, told }, or null for one that is not whole. Under a
// device's own key it is that device's; under `hidden` the tap on Hide, wherever it was made.
function answerOf(key, a) {
  if (!isObject(a) || !DID.has(a.did) || !isDevice(a.on) || !Number.isFinite(a.at) || typeof a.told !== 'boolean') return null;
  if (key === 'hidden' ? a.did !== 'hide' : key !== a.on || a.did === 'hide') return null;
  return { did: a.did, on: a.on, at: a.at, told: a.told };
}

// `store` is createReminderFile's (lib/reminders.mjs), which tells a damaged file from a missing
// one; `tell({ taps, open })` makes the event and answers { status } (lib/events.mjs, tried). `live`
// has a function for each part a row `needs`: anything but true from it, or none, and the row is left out.
export function createTried({ store, live = {}, tell = async () => ({ status: 'off' }), now = Date.now, log = console.log }) {
  let kept = {}; // row id -> { iphone?, ipad?, mac?, hidden? }
  let dirty = false, failSaid = false;
  let taps = [], sends = [];
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  const write = next => store.write({ v: VERSION, rows: next });
  // What the server itself notes counts at once; a file that can't be written is tried again.
  async function note(next) {
    kept = next;
    dirty = true;
    try { await write(kept); dirty = false; failSaid = false; } catch (err) {
      if (!failSaid) log(`try it once: the file could not be written (${errorOf(err)}); it is tried again`);
      failSaid = true;
    }
  }
  const withAnswer = (id, key, a) => ({ ...kept, [id]: { ...kept[id], [key]: a } });
  function without(id, key) {
    const { [key]: _, ...rest } = kept[id];
    const next = { ...kept, [id]: rest };
    if (Object.keys(rest).length === 0) delete next[id];
    return next;
  }

  // Once, before the server listens.
  const load = () => serial(async () => {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    const whole = raw.v === VERSION && isObject(raw.rows);
    let lost = whole ? 0 : 1;
    const at = now();
    for (const [id, answers] of Object.entries(whole ? raw.rows : {})) {
      if (!TRY_ID.test(id) || !isObject(answers)) { lost++; continue; }
      const all = Object.entries(answers).map(([key, a]) => [key, answerOf(key, a)]);
      const good = all.filter(([, a]) => a !== null);
      lost += all.length - good.length;
      if (good.some(([, a]) => at - a.at < KEEP_MS)) kept[id] = Object.fromEntries(good);
    }
    if (lost === 0) return;
    log('try it once: the file could not be read whole, so some things may be asked again; the old file is kept as tried.json.damaged');
    try { await store.setAside(); } catch (err) { log(`try it once: the damaged file could not be set aside (${errorOf(err)})`); }
    await note(kept);
  });

  // For the page: every row this server knows and has on, with what was said where. A page newer
  // than the server so shows only what both know, and nothing that is switched off here.
  const isLive = row => row.needs === undefined || (Object.hasOwn(live, row.needs) && live[row.needs]() === true);
  const view = () => Object.fromEntries(TRY_ROWS.filter(isLive).map(({ id }) => {
    const { hidden, ...on } = kept[id] ?? {};
    return [id, { ...Object.fromEntries(Object.entries(on).map(([k, a]) => [k, a.did])), ...(hidden ? { hidden: true } : {}) }];
  }));
  const answer = (ok, status, error = null) => ({ ok, status, body: { ...(error === null ? {} : { error }), rows: view() } });

  // A tap on Worked, Hide or Undo.
  const set = body => serial(async () => {
    if (!isObject(body) || Object.keys(body).length !== 3 || !['worked', 'hide', 'undo'].includes(body.did) || !isDevice(body.on) || typeof body.row !== 'string') return answer(false, 400, 'the body must be { row, on, did }');
    const { row: id, on, did } = body;
    const row = rowOf(id);
    if (row === null) return answer(false, 409, TRIED_WORDS.gone);
    if (!row.on.includes(on)) return answer(false, 400, 'that is not for this device');
    const at = now();
    taps = taps.filter(t => Math.abs(at - t) < HOUR);
    if (taps.length >= TAPS_HOURLY) return answer(false, 429, TRIED_WORDS.often);
    taps.push(at);
    const has = kept[id] ?? {};
    let next;
    if (did === 'undo') {
      const key = has.hidden?.on === on ? 'hidden' : has[on]?.did === 'worked' ? on : null;
      if (key === null) return answer(true, 200);
      if (has[key].told) return answer(false, 409, TRIED_WORDS.told);
      next = without(id, key);
    } else {
      const key = did === 'hide' ? 'hidden' : on;
      if (has[key]) return answer(true, 200);
      next = withAnswer(id, key, { did, on, at, told: false });
    }
    try { await write(next); } catch (err) {
      log(`try it once: a tap could not be saved (${errorOf(err)})`);
      return answer(false, 507, TRIED_WORDS.unsaved);
    }
    kept = next;
    dirty = false;
    return { ...answer(true, 200), did };
  });

  // Whether a message about a row may go: 'ok', 'gone' or 'often'.
  function send(id, on) {
    const row = rowOf(id);
    if (row === null || !isDevice(on) || !row.on.includes(on)) return 'gone';
    const at = now();
    sends = sends.filter(t => Math.abs(at - t) < HOUR);
    if (sends.length >= WORDS_HOURLY) return 'often';
    sends.push(at);
    return 'ok';
  }
  // Its message is stored: his words say more than an earlier Worked, and the lead has them.
  const off = (id, on) => serial(() => note(withAnswer(id, on, { did: 'off', on, at: now(), told: true })));

  // The taps the lead has not heard of, once none came for GATHER_MS.
  const pass = () => serial(async () => {
    const news = Object.entries(kept).flatMap(([id, answers]) => (rowOf(id) === null ? [] : Object.entries(answers).filter(([, a]) => !a.told).map(([key, a]) => ({ id, key, a }))));
    if (news.length === 0) { if (dirty) await note(kept); return null; }
    const age = now() - Math.max(...news.map(n => n.a.at));
    if (age >= 0 && age < GATHER_MS) return null;
    const open = news.filter(n => n.a.did === 'worked').flatMap(({ id }) => (kept[id].hidden ? [] : rowOf(id).on.filter(on => !kept[id][on]).map(on => ({ id, on }))));
    const seen = new Set();
    const { status } = await tell({ taps: news.map(({ id, a }) => ({ id, on: a.on, did: a.did })), open: open.filter(o => { const k = `${o.id} ${o.on}`; return !seen.has(k) && seen.add(k); }) });
    if (status !== 'made') return status;
    let next = kept;
    for (const { id, key, a } of news) next = { ...next, [id]: { ...next[id], [key]: { ...a, told: true } } };
    await note(next);
    return status;
  });

  return { load, list: () => serial(async () => ({ rows: view() })), set, send, off, pass };
}
