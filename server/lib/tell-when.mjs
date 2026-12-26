// Tell me when it's done (single-pane build 39; NEXT §199): a bell the owner taps on a running
// agent's row, a board item or the update card. When that thing ends, his devices get one
// notification, and the bell is gone. The server keeps the promise by itself: it says nothing to
// the lead, approves and starts nothing, and is no input to any other rule here.
//
// What holds:
// - Three kinds, each ended by what the server already reads:
//     run     a roster agent's live run, never the lead's: its transcript says how it stands
//             (lib/live-agents.mjs, runState). One gone from the live list has not always ended,
//             since the list drops a run that was silent 15 minutes; that is told as "went quiet",
//             and never while an approval card of the run's may be what it waits on, nor while the
//             command he allowed on one still runs (cardHolds).
//     item    a board item in Done, seen at each save and once a minute. Opened again later, it
//             was still finished: told once. One that is not on the board any more is not told.
//     update  the next restart of this server that ends (lib/heal-restart.mjs, endSince), tapped
//             or by the night's yes; or one made by hand that brought a new commit live.
// - The words are fixed, with a roster name and a length of time at most (bellWords): "ended",
//   never "succeeded", and "with trouble" only when the server knows. No title, no commit, on the
//   lock screen or in the log.
// - The end is on disk when it is seen; the push goes at once, or at 07:00 for one from 22:00 on
//   (`quiet`, the events module's isQuiet, as the re-sends ask it). "Tried" is on disk before the
//   push goes and the bell is gone right after, so a restart loses none. The one gap is a stop in
//   the moment a push is on its way: then it goes again under the same tag, and takes the first
//   one's place on the device without a sound (lib/reminders.mjs has the same).
// - At most MAX_BELLS wait at a time, each for KEEP_MS at most, then it goes without a word.
// - The file (server/data/tell-when.json, 0600, through lib/sent-store.mjs) holds each bell's kind,
//   what it is on (a run's hash, an item's id), when it was set and how it ended. One that can't be
//   read whole never stops the server: it is set aside beside itself, and what can be read is kept.
import { randomBytes } from 'node:crypto';
import { AGENT_KEY } from './roster.mjs';
import { OPAQUE_ID } from './opaque-id.mjs';

const MIN = 60e3;
const HOUR = 60 * MIN;
export const MAX_BELLS = 20;
export const MAX_STORED = 3 * MAX_BELLS; // with the ended ones that wait for the morning, and the missing items'
export const KEEP_MS = 7 * 24 * HOUR;
export const PASS_MS = 10e3;           // how often the ends are looked for
export const BOARD_EVERY_MS = MIN;     // how often the board is read, beside each save
export const AGAIN_MS = Object.freeze([1, 5, 15, 60, 60, 60].map(m => m * MIN));
export const TRIES_MAX = AGAIN_MS.length + 1;
export const BELLS_FILE_MAX_BYTES = 64 * 1024;
export const KINDS = Object.freeze(['run', 'item', 'update']);
export const UPDATE_REF = 'update';    // one bell for the update, whichever commit it is by then
const HOWS = Object.freeze({ run: ['ended', 'trouble', 'quiet'], item: ['done'], update: ['back', 'trouble'] });
const VERSION = 1;
const RUN_ID = /^[0-9a-f]{16}$/;       // lib/path-id.mjs

// Its notification tag, read again in web/public/sw.js: one for each bell.
export const BELL_TAG = /^jos-bell-([0-9a-f]{16})$/;

// ---- the words ----

const LENGTH = "(?:under a minute|\\d{1,2} min|\\d{1,3} h(?: \\d{1,2} min)?)";
export function lengthOf(ms) {
  const m = Math.floor(ms / MIN);
  if (!(m >= 1)) return 'under a minute';
  if (m < 60) return `${m} min`;
  const h = Math.min(999, Math.floor(m / 60));
  return m % 60 === 0 ? `${h} h` : `${h} h ${m % 60} min`;
}
export const ITEM_WORDS = 'An item you were watching moved to Done.';
export const BACK_WORDS = 'JarvisOS is updated: the new version is running.';
export const UPDATE_TROUBLE_WORDS = 'The update of JarvisOS ended with trouble. Open JarvisOS for what to look at.';
export const FALLBACK_WORDS = 'Something you were watching has ended.';
const RUN_WORDS = new RegExp(`^[^\\p{C}]{1,60}'s run (?:ended(?: with trouble)? after ${LENGTH}|went quiet after ${LENGTH}, with no final answer)\\.$`, 'u');
// The whole of what a push of a bell may say; any other body goes as FALLBACK_WORDS.
export const isBellPush = body => typeof body === 'string' && ([ITEM_WORDS, BACK_WORDS, UPDATE_TROUBLE_WORDS, FALLBACK_WORDS].includes(body) || RUN_WORDS.test(body));
export function bellWords({ kind, end, name = null }) {
  if (kind === 'item') return ITEM_WORDS;
  if (kind === 'update') return end.how === 'back' ? BACK_WORDS : UPDATE_TROUBLE_WORDS;
  const who = `${name ?? 'An agent'}'s run`, after = lengthOf(end.ms);
  return end.how === 'quiet' ? `${who} went quiet after ${after}, with no final answer.` : `${who} ended${end.how === 'trouble' ? ' with trouble' : ''} after ${after}.`;
}

// ---- the file ----

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export const refOk = (kind, ref) => typeof ref === 'string' && (kind === 'run' ? RUN_ID.test(ref) : kind === 'item' ? OPAQUE_ID.test(ref) : kind === 'update' && ref === UPDATE_REF);
const keyOf = (kind, ref) => `${kind}:${ref}`;
// One bell as it is kept, or null for one that is not whole. `end` is how it ended, once seen, and
// `tries` how often its push was tried.
function bellOf(b) {
  if (!isObject(b) || !KINDS.includes(b.kind) || !refOk(b.kind, b.ref) || !RUN_ID.test(b.id) || !Number.isFinite(b.at)) return null;
  if (!Number.isSafeInteger(b.tries) || b.tries < 0) return null;
  if (b.kind === 'run' && !(typeof b.agent === 'string' && AGENT_KEY.test(b.agent))) return null;
  let end = null;
  if (b.end !== null) {
    if (!isObject(b.end) || !HOWS[b.kind].includes(b.end.how) || !Number.isFinite(b.end.at)) return null;
    if (b.kind === 'run' && !(Number.isFinite(b.end.ms) && b.end.ms >= 0)) return null;
    end = { how: b.end.how, at: b.end.at, ...(b.kind === 'run' ? { ms: b.end.ms } : {}) };
  }
  return { id: b.id, kind: b.kind, ref: b.ref, ...(b.kind === 'run' ? { agent: b.agent } : {}), at: b.at, end, tries: b.tries };
}
// Whether one of these cards (open, or allowed with its command still running) may be why run `id`
// is silent. A card whose run can't be told may be this one's.
export const cardHolds = (id, cards) => cards.some(c => c.row === id || c.row === null);
const errorOf = err => err?.code ?? err?.name ?? 'error';
const WHAT = Object.freeze({ run: 'a run', item: 'a board item', update: 'the update' });

// `store` is createReminderFile's (lib/reminders.mjs); `board()` reads the board ({ todos }) and
// throws when it can't. `runs()` is what the last sessions pass read ({ at, stateOf(id) }, runState's
// answer or null), null before the first; `liveRuns()` the page's live rows; `waits(id)` whether an
// approval card may be what that run waits on. `update` is { offered(), going(), endSince(at),
// newSince(at) }. `agents` is the roster's, the lead first. `push(body, { only })` is the push
// service's ({ tried, reached, missed }) and `targets()` the devices it would go to now.
export function createTellWhen({ store, board, runs = () => null, liveRuns = () => [], waits = () => true, update, agents = [], push = async () => ({ tried: 0, reached: 0, missed: [] }), targets = () => [], quiet = () => false, now = Date.now, log = console.log }) {
  let bells = new Map();     // key -> its bell, in the order they were set
  let missing = new Set();   // the keys of the items the last look did not find on the board
  let dirty = false;         // the file is behind `bells`
  let failSaid = false, boardSaid = false;
  let boardAt = -Infinity;
  let passing = false;
  const again = new Map();   // bell id -> when its next try is due, in memory: a restart tries at once
  const late = new Map();    // bell id -> { body, n, at, only }: the devices that missed one another took,
                             // in memory: he was told, so a restart ends it
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };
  const lead = agents[0]?.key ?? null;
  const nameOf = key => agents.find(a => a.key === key)?.name ?? null;
  const view = list => ({ v: VERSION, bells: [...list.values()] });

  // A tap of his: on disk first, or it is refused.
  async function keep(next) {
    await store.write(view(next));
    bells = next;
    dirty = false;
  }
  // What the server itself sees counts at once; a file that can't be written is tried again at each look.
  async function note(next) {
    bells = next;
    dirty = true;
    try {
      await store.write(view(bells));
      dirty = false;
      failSaid = false;
    } catch (err) {
      if (!failSaid) log(`tell-when: the file could not be written (${errorOf(err)}); a restart now could tell one again`);
      failSaid = true;
    }
  }
  const without = key => { const next = new Map(bells); next.delete(key); return next; };
  const withBell = b => new Map(bells).set(keyOf(b.kind, b.ref), b);

  // Once, before the server listens.
  const load = () => serial(async () => {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    const whole = raw.v === VERSION && Array.isArray(raw.bells);
    const all = whole ? raw.bells : [];
    const good = all.map(bellOf).filter(b => b !== null).slice(0, MAX_STORED);
    bells = new Map(good.map(b => [keyOf(b.kind, b.ref), b]));
    if (whole && good.length === all.length) return;
    log(`tell-when: the file could not be read ${whole ? `whole (${all.length - good.length} of ${all.length} bells)` : 'at all'}; the old one is kept as tell-when.json.damaged`);
    try { await store.setAside(); } catch (err) { log(`tell-when: the damaged file could not be set aside (${errorOf(err)})`); }
    await note(bells);
  });

  // ---- how each kind ends ----

  // Every item bell against one list of the board. An end seen once stands.
  async function lookAtBoard(todos) {
    const lane = new Map(todos.filter(isObject).map(t => [t.id, t.lane]));
    boardAt = now();
    const next = new Map(bells);
    const gone = new Set();
    let ended = 0;
    for (const [key, b] of bells) {
      if (b.kind !== 'item') continue;
      if (!lane.has(b.ref)) gone.add(key);
      if (b.end === null && lane.get(b.ref) === 'done') { next.set(key, { ...b, end: { how: 'done', at: now() } }); ended += 1; }
    }
    missing = gone;
    if (ended > 0) await note(next);
  }
  // The list a save just put on disk (todos.mjs, onSaved).
  const boardSaved = todos => { if (Array.isArray(todos) && [...bells.values()].some(b => b.kind === 'item')) serial(() => lookAtBoard(todos)).catch(() => {}); };
  async function readBoard() {
    const { todos } = await board();
    if (!Array.isArray(todos)) throw new Error('the board could not be read');
    return todos;
  }

  const cardWaits = id => { try { return waits(id) !== false; } catch { return true; } };
  function runEnd(b) {
    const s = runs()?.stateOf(b.ref) ?? null;
    if (s === null || s.how === null || (s.how === 'quiet' && cardWaits(b.ref))) return null;
    return { how: s.how, at: s.at, ms: Math.max(0, s.at - s.start) };
  }
  // A restart of the loop's own says how it ended. One it knows nothing of has landed once this
  // process runs a commit that first ran after the tap, and nothing is being checked.
  function updateEnd(b) {
    const how = update.endSince(b.at);
    if (how !== null) return { how: how === 'healed' ? 'back' : 'trouble', at: now() };
    return !update.going() && update.newSince(b.at) ? { how: 'back', at: now() } : null;
  }
  const endOf = b => { try { return b.kind === 'run' ? runEnd(b) : b.kind === 'update' ? updateEnd(b) : null; } catch { return null; } };

  // How a run stands, for a promise that waits on one (lib/owes.mjs): 'lead' is the lead's own session,
  // 'over' one with an end a bell would tell, 'unseen' one the passes don't find, 'unknown' when it
  // can't be told (before the first pass, or silent while a card may be what it waits on), else 'going'.
  function runStands(ref) {
    const row = liveRuns().find(r => r?.id === ref) ?? null, s = runs()?.stateOf(ref) ?? null;
    if (lead !== null && (row?.agent === lead || s?.agent === lead)) return 'lead';
    if (endOf({ kind: 'run', ref }) !== null) return 'over';
    if (runs() === null || s?.how === 'quiet') return 'unknown';
    return row === null && s === null ? 'unseen' : 'going';
  }

  // ---- the page's half ----

  const open = () => [...bells].filter(([key, b]) => b.end === null && !missing.has(key)).length;
  const publicList = () => ({
    max: MAX_BELLS, to: targets().length,
    bells: [...bells].filter(([key]) => !missing.has(key)).map(([, b]) => ({ kind: b.kind, ref: b.ref, ended: b.end !== null }))
  });
  const list = () => serial(async () => publicList());

  // A tap: { kind, ref, on }. Answers { ok, status, did, body }, `body.tellWhen` the list as it is then.
  const set = body => serial(async () => {
    const reply = () => ({ tellWhen: publicList() });
    const bad = (status, error) => ({ ok: false, status, did: null, body: { error, ...(status === 409 ? reply() : {}) } });
    const done = did => ({ ok: true, status: 200, did, body: { ok: true, ...reply() } });
    if (!isObject(body) || Object.keys(body).length !== 3 || !KINDS.includes(body.kind) || !refOk(body.kind, body.ref) || typeof body.on !== 'boolean') return bad(400, 'the body must be { kind, ref, on }');
    const { kind, ref, on } = body;
    const key = keyOf(kind, ref);
    const had = bells.get(key) ?? null;
    if (!on) {
      if (had === null) return done('same');
      await keep(without(key));
      again.delete(had.id);
      return done(`taken off ${WHAT[kind]}`);
    }
    if (had !== null && !missing.has(key)) return done('same');
    let agent = null;
    if (kind === 'run') {
      const row = liveRuns().find(r => r?.id === ref);
      if (!row || (runs()?.stateOf(ref)?.how ?? null) !== null) return bad(409, 'That run is not going any more, so there is nothing to wait for.');
      if (typeof row.agent !== 'string' || !AGENT_KEY.test(row.agent) || row.agent === lead) return bad(409, "Only an agent's own run can have one.");
      agent = row.agent;
    } else if (kind === 'item') {
      const todos = await readBoard();
      await lookAtBoard(todos);
      const item = todos.find(t => t?.id === ref);
      if (!item || item.lane === 'done') return bad(409, 'This item is done or no longer on the board, so there is nothing to wait for.');
    } else if (!update.offered()) return bad(409, 'No update waits now, so there is nothing to wait for.');
    if (targets().length === 0) return bad(409, "None of your devices gets notifications now, so nobody could be told. Turn them on in the chat's settings.");
    if (open() >= MAX_BELLS) return bad(409, `You already wait for ${MAX_BELLS} things, and that is the most there can be. Undo one first.`);
    const next = new Map(bells);
    next.delete(key);
    for (const k of missing) if (next.size >= MAX_STORED) next.delete(k);
    if (next.size >= MAX_STORED) return bad(409, 'Too many notifications wait for the morning already. Try again after 7 AM.');
    next.set(key, { id: randomBytes(8).toString('hex'), kind, ref, ...(kind === 'run' ? { agent } : {}), at: now(), end: null, tries: 0 });
    await keep(next);
    missing.delete(key);
    return done(`set on ${WHAT[kind]}`);
  });

  // ---- sending ----

  const isQuietNow = () => { try { return quiet(now()) === true; } catch { return false; } };
  const wants = b => b.end !== null && now() >= (again.get(b.id) ?? -Infinity);

  async function send(id) {
    const find = () => [...bells].find(([, b]) => b.id === id) ?? null;
    const job = await serial(async () => {
      const b = find()?.[1];
      if (!b || !wants(b)) return null;
      const e = { ...b, tries: b.tries + 1 };
      await note(withBell(e));
      return { tries: e.tries, body: { tag: `jos-bell-${id}`, body: bellWords({ kind: b.kind, end: b.end, name: nameOf(b.agent) }), item: b.kind === 'item' ? b.ref : null } };
    });
    if (job === null) return;
    let r;
    try { r = await push(job.body, { only: null }); } catch { r = null; }
    const reached = Number.isInteger(r?.reached) ? r.reached : 0;
    const missed = Array.isArray(r?.missed) ? r.missed : [];
    await serial(async () => {
      const key = find()?.[0];
      if (key === undefined) return; // undone while it was on its way
      if (reached > 0 || job.tries >= TRIES_MAX) {
        // Told: gone from the file at once, whatever is still tried for a device that missed it.
        again.delete(id);
        await note(without(key));
        if (reached === 0) log(`tell-when: no device took one in ${job.tries} tries, so nobody was told`);
        else if (missed.length > 0) late.set(id, { body: job.body, n: 1, at: now() + AGAIN_MS[0], only: missed });
      } else again.set(id, now() + AGAIN_MS[job.tries - 1]);
    });
  }
  async function sendLate(id) {
    const l = late.get(id);
    late.delete(id);
    let r;
    try { r = await push(l.body, { only: l.only }); } catch { r = { missed: l.only }; }
    const missed = Array.isArray(r?.missed) ? r.missed : [];
    if (missed.length === 0) return;
    const wait = AGAIN_MS[l.n];
    if (wait === undefined) log(`tell-when: ${missed.length} device${missed.length === 1 ? '' : 's'} did not take one in ${l.n + 1} tries`);
    else late.set(id, { ...l, n: l.n + 1, at: now() + wait, only: missed });
  }

  // One look, every PASS_MS and once at the start.
  async function pass() {
    if (passing || (bells.size === 0 && late.size === 0 && !dirty)) return;
    passing = true;
    try {
      const at = now();
      if ([...bells.values()].some(b => b.kind === 'item' && b.end === null) && Math.abs(at - boardAt) >= BOARD_EVERY_MS) {
        try { const todos = await readBoard(); await serial(() => lookAtBoard(todos)); boardSaid = false; } catch (err) {
          if (!boardSaid) log(`tell-when: the board could not be read (${errorOf(err)}); its bells wait for it`);
          boardSaid = true;
        }
      }
      await serial(async () => {
        const next = new Map(bells);
        let old = 0, ended = 0;
        for (const [key, b] of bells) {
          if (b.end !== null) continue;
          const end = endOf(b);
          if (end !== null) { next.set(key, { ...b, end }); ended += 1; } else if (Math.abs(at - b.at) >= KEEP_MS) { next.delete(key); old += 1; }
        }
        if (old > 0) log(`tell-when: ${old} bell${old === 1 ? '' : 's'} ended without a word after 7 days`);
        if (old > 0 || ended > 0 || dirty) await note(next);
      });
      if (isQuietNow()) return;
      // One after another: the push queue would drop part of a morning's pile.
      for (const b of [...bells.values()]) if (wants(b)) await send(b.id);
      for (const [id, l] of [...late]) if (now() >= l.at) await sendLate(id);
    } finally { passing = false; }
  }

  return { load, list, set, pass, boardSaved, endOf, runStands };
}
