// Run B of the self-healing work (board 2f194102): the due-date check for bundles.
// Spec ~/.local/state/jarvis/designs/2026-12-16-run-b-spec.md, as changed by Ultron's
// 12-16 rulings (claim by a channel tool, the fifth kill file `autonomy-off`, the mode a
// code constant, the marker `bundle: true`, his M1-M6 and L1-L9). NEXT.md §114 has the
// whole account; README "Bundles (Run B)" the contract.
//
// A bundle is a board item marked `bundle: true` with an owner and a due date. When one
// comes due, this module offers it to the lead as one event (`bundle-due`: the item's id,
// its owner's key and a count, in fixed words). The lead may start a run for it only
// after claiming the event here, over the channel's socket (lib/chat-socket.mjs,
// POST /v1/bundle), and only on a yes. Nothing in this module starts anything: it makes
// an event, keeps a ledger (lib/bundle-ledger.mjs) and answers yes or no.
//
// The mode is BUNDLE_MODE (lib/bundle-text.mjs), shipped as `soak`:
//   off   a pass does nothing.
//   soak  a pass works out what `on` would offer and writes it as `would-offer` lines
//         and log lines. No event is made. Every claim, hold and redo answers `stopped`
//         (Ultron's M4), before anything is looked up, counted or written. The plain
//         past-due heads-up is never skipped (his M1).
//   on    offers are made, and a claim can be answered yes.
//
// An eligible item: lane `idea` or `doing`, `bundle` exactly true, an id of an opaque
// shape, `due` on or before today (past due included), no ask, and an owner on
// BUNDLE_OWNERS.
//
// The gates, in order; any that fails means no offer, and no yes to a claim:
//   1. the all-stop: any of events-off, proactive-off, idle-off, heal-off or
//      autonomy-off reads as on (an unreadable file counts as on);
//   2. the breaker is not tripped (the file `bundle-tripped`, read by lstat every time;
//      unreadable counts as tripped);
//   3. the board's write token is `on` (off and broken both hold);
//   4. the hour is 07:00-22:00 local;
//   5. the usage panel was read, the session limit is under 75% and the all-models weekly
//      limit under 90% (the idle wake-up's numbers, no near-reset lift);
//   6. the caps: 6 offers a local day (re-offers included), 3 items first offered a day
//      (oldest due first, then createdAt, then id), 4 offers of one item and due date.
//
// An offer (mode on): its id is minted and its `offered` line written first; then the
// event is stored with that id in its meta (Ultron's M3), and the stored message's id is
// added to the line. Offers and claims run through one queue. A claim finds the line by
// the offer id in the event's own meta, so an event stored a moment before its line
// knows the message id still claims; an event with no line at all trips the breaker.
//
// A line's life: `offered` for 30 minutes; then `held` (why `unclaimed`) and offered
// again 60 minutes later. The lead may hold it sooner: `gate` (again in 60 minutes),
// `model` and `staged-branch` (again the next day at 07:00), `owner-mismatch` (never
// again, and a heads-up). Four offers of one item and due date with no claim make it
// `stuck`: never again, one heads-up. `claimed` is final for that item and due date: it
// is never offered again (Ultron's M6). A claimed line still due on a later day gets one
// heads-up, and the plain past-due heads-up comes back. A claimed or held line whose
// item is no longer a due bundle with that owner and date becomes `closed` (why `done`
// when the item is in Done or gone, else `changed`).
//
// The breaker trips on:
//   ledger               the ledger can't be read or written;
//   event-without-offer  a stored bundle-due event whose offer id is on no line;
//   unknown-claims       two asks in a local day that name no bundle event this channel
//                        was sent (`expired` and `claimed` are ordinary and never count);
//   token                the write token was removed, replaced or broken while the mode
//                        is on (the owner's own rotation trips it too: remove the file
//                        after);
//   redo                 a third redo asked for one item (the second just gets a no).
// Tripped: no offers, every ask answers `tripped`, one heads-up. It stays tripped across
// restarts until the owner removes `bundle-tripped`. The file stops the bundle path
// only. Reaching the day's cap two days running is a heads-up, not a trip.
//
// The trust gap (spec section 6): the board file, the ledger and `bundle-tripped` are
// files any same-user process can write. In soak that can cause noise and nothing else;
// `on` waits on the sandbox's denies for those folders.
import { randomBytes } from 'node:crypto';
import { writeFile as fsWriteFile } from 'node:fs/promises';
import { lstatSync } from 'node:fs';
import { isQuiet, BUNDLE_EVENT_TTL_MS, QUIET_END_HOUR } from './events.mjs';
import { readGate } from './usage-gate.mjs';
import { IDLE } from './proactive-text.mjs';
import { saidId } from './opaque-id.mjs';
import { readKillFile } from './kill-file.mjs';
import { isMessageId } from './chat-store.mjs';
import { isDueDate, idText } from '../todos.mjs';
import {
  BUNDLE_MODE, BUNDLE_MODES, BUNDLE_SOURCE, BUNDLE_EVENT, BUNDLE_ACTIONS, HOLD_WHYS, TRIP_WHYS, OFFER_ID,
  bundleItem, bundleOwner
} from './bundle-text.mjs';

const MIN = 60e3;
export const OFFER_TTL_MS = BUNDLE_EVENT_TTL_MS;
export const REOFFER_MS = 60 * MIN;
export const FIRST_PER_DAY = 3;
export const OFFERS_PER_DAY = 6;
export const OFFERS_PER_ITEM = 4;
export const UNKNOWN_TRIP = 2;
export const REDO_TRIP = 3;
export const TRIPPED_FILE = 'bundle-tripped';
// The board token's tellings (lib/board-token.mjs) that trip the breaker in mode on.
export const TOKEN_TRIPS = Object.freeze(['token-changed', 'token-off', 'token-broken', 'token-off-down', 'token-written-down']);

const OPEN_LANES = new Set(['idea', 'doing']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = v => typeof v === 'number' && Number.isFinite(v);

// "2026-12-16", the local day of `at`; and the day after it.
export function localDay(at) {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function dayAfter(at) {
  const d = new Date(at);
  d.setDate(d.getDate() + 1);
  return localDay(d.getTime());
}
// 07:00 local on the day after `at`: when a `model` or `staged-branch` hold is offered again.
export function nextMorning(at) {
  const d = new Date(at);
  d.setDate(d.getDate() + 1);
  d.setHours(QUIET_END_HOUR, 0, 0, 0);
  return d.getTime();
}

// A board item that is a bundle with everything an offer needs but the date: the marker
// exactly true (Ultron's ruling 4), an open lane, no ask, an owner on the list, an opaque
// id and a real date.
export function isBundle(t) {
  return isObject(t) && OPEN_LANES.has(t.lane) && t.bundle === true && (t.ask === undefined || t.ask === null)
    && bundleOwner(t.owner) !== null && bundleItem(t.id) !== null && isDueDate(t.due);
}
const brief = t => ({ id: t.id, due: t.due, owner: t.owner, createdAt: typeof t.createdAt === 'string' ? t.createdAt : '' });
const byAge = (a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// The ids the board holds more than once, as text (7 and "7" are one id, as the board's
// own check reads them, todos.mjs idText), counting every item, marked or not.
export function twiceIds(todos) {
  const seen = new Set();
  const twice = new Set();
  for (const t of Array.isArray(todos) ? todos : []) {
    const k = isObject(t) ? idText(t.id) : null;
    if (k === null) continue;
    if (seen.has(k)) twice.add(k);
    seen.add(k);
  }
  return twice;
}
// A bundle whose id is on the board more than once is never picked (Ultron's L-b on M-A,
// board 8c1485b0): which copy a run would be briefed from can't be told. The board refuses
// such a list on every save, so only a hand edit makes one; each such bundle id is added
// to `skipped` (an array, when given) for the pass's log line.
function pickItems(todos, want, skipped = null) {
  const twice = twiceIds(todos);
  const out = [];
  for (const t of Array.isArray(todos) ? todos : []) {
    if (!isBundle(t)) continue;
    if (twice.has(idText(t.id))) {
      if (skipped && !skipped.includes(t.id)) skipped.push(t.id);
      continue;
    }
    if (want(t)) out.push(brief(t));
  }
  return out.sort(byAge);
}
// The eligible items on `today` (a local day), oldest due first, then createdAt, then id.
export const eligibleItems = (todos, today, skipped = null) => pickItems(todos, t => t.due <= today, skipped);
// The bundles due on `tomorrow`, for the day-before heads-up.
export const dueSoonItems = (todos, tomorrow) => pickItems(todos, t => t.due === tomorrow);

// The session percent from which no bundle is offered: the wake-up's stop as it was
// before it went to 97 (IDLE.sessionPct, NEXT §204). A bundle's run starts with nobody
// asking for it and the path is still in soak, so it keeps the old room for now.
export const BUNDLE_SESSION_PCT = 75;

// The first gate that fails, or 'ok'. `stops` is the list of kill files that read as on,
// `token` the board token's state, `usage` the usage panel ({ status, data }).
export function gateState({ stops = [], tripped = false, token = 'off', now, usage }) {
  if (!Array.isArray(stops) || stops.length > 0) return 'stopped';
  if (tripped !== false) return 'tripped';
  if (token !== 'on') return token === 'broken' ? 'token-broken' : 'token-off';
  if (isQuiet(now)) return 'quiet';
  const gate = readGate(usage);
  if (gate.state !== 'ok') return 'usage-not-current';
  if (!(gate.session.pct < BUNDLE_SESSION_PCT)) return 'session-high';
  if (!(gate.all.pct < IDLE.weekPct)) return 'week-high';
  return 'ok';
}

// A stored message that is a bundle offer's event, as the claim reads it: its offer id,
// or null for anything else.
export function offerOf(m) {
  const ev = m?.meta?.event;
  if (m?.kind !== 'event' || m.from !== 'system' || !isObject(ev) || ev.source !== BUNDLE_SOURCE || ev.type !== BUNDLE_EVENT) return null;
  return typeof ev.offer === 'string' && OFFER_ID.test(ev.offer) ? ev.offer : null;
}

const hasOffer = l => typeof l.offer === 'string';
const wasClaimed = l => l.state === 'claimed' || (l.state === 'closed' && finite(l.claimedAt));

// `ledger` is lib/bundle-ledger.mjs's; `makeEvent(fields)` the events module's bundle
// maker (takeBundleDue), null with the chat off; `findEvent(id)` a stored message by id
// (the chat store's `get`); `recentEvents()` the newest stored messages, for the check
// at load; `readBoard()` the board file's list, or null when it can't be read (a claim
// reads it afresh); `usage()` the usage panel now; `stops()` the names of the kill files
// that read as on; `tokenState()` the board token's state; `trippedPath` the breaker's
// file. `mode` is BUNDLE_MODE: only a test passes another (server.mjs passes none, pinned
// by test/bundle-source.test.mjs).
export function createBundleDue({
  mode = BUNDLE_MODE,
  ledger,
  makeEvent = null,
  findEvent = () => null,
  recentEvents = () => [],
  readBoard = async () => null,
  usage = () => null,
  stops = () => [],
  tokenState = async () => 'off',
  trippedPath,
  clock = () => Date.now(),
  log = console.log,
  lstat = lstatSync,
  writeFile = fsWriteFile
}) {
  if (!BUNDLE_MODES.includes(mode)) throw new Error('the bundle mode must be off, soak or on');
  let ledgerOk = false;
  // A trip whose file could not be written holds in memory until a restart.
  let memTrip = null;
  // This run's last trip, for the heads-up's words.
  let lastTrip = null;
  let last = { state: mode === 'off' ? 'off' : 'not checked yet', at: null, eligible: 0 };
  let saidState = null;
  // The bundle ids last said to be on the board more than once, so the line comes once
  // per change, not every pass.
  let saidTwice = '';
  let queue = Promise.resolve();
  const serial = fn => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };

  // The breaker, read each pass and each ask (Ultron's L7): the file there, or unreadable.
  const tripped = () => memTrip !== null || readKillFile(trippedPath, lstat).there;

  async function trip(why) {
    const at = clock();
    const first = !tripped();
    lastTrip = { why, at };
    try {
      await writeFile(trippedPath, `${JSON.stringify({ why, at: new Date(at).toISOString() })}\n`, { mode: 0o600, flag: 'wx' });
    } catch (err) {
      // Already there: tripped before, and the earlier file stands.
      if (err?.code !== 'EEXIST') {
        memTrip = { why, at };
        log(`bundle: the breaker's file could not be written (${err?.code ?? err?.name ?? 'error'}); it stays tripped in memory until a restart`);
      }
    }
    if (first) log(`bundle: the breaker tripped (${why}): no bundle is offered and every claim answers tripped until the file ${TRIPPED_FILE} is removed`);
  }

  class LedgerFailed extends Error {}
  // Every write of the ledger: one that fails trips the breaker.
  async function write(change) {
    try {
      return await ledger.commit(change);
    } catch (err) {
      ledgerOk = false;
      log(`bundle: the ledger could not be written (${err?.code ?? err?.name ?? 'error'})`);
      await trip('ledger');
      throw new LedgerFailed('the bundle ledger could not be written');
    }
  }
  const byOffer = offer => ledger.lines().find(l => l.offer === offer) ?? null;

  // Read the ledger; a file that is there but can't be read trips the breaker. Then the
  // check a restart owes (Ultron's M3): a stored bundle event whose offer is on no line.
  async function loadNow() {
    if (mode === 'off') return false;
    try {
      await ledger.load();
      ledgerOk = true;
    } catch (err) {
      ledgerOk = false;
      log(`bundle: the ledger could not be read (${err?.code ?? err?.name ?? 'error'}); it is never written over`);
      await trip('ledger');
      return false;
    }
    let stored = [];
    try { stored = recentEvents() ?? []; } catch { stored = []; }
    for (const m of Array.isArray(stored) ? stored : []) {
      const offer = offerOf(m);
      if (offer !== null && byOffer(offer) === null) {
        log('bundle: a stored bundle event matches no line of the ledger');
        await trip('event-without-offer');
        break;
      }
    }
    return true;
  }

  const note = found => {
    last = { state: found.state, at: clock(), eligible: found.eligible ?? 0 };
    // Said when it changes, and only while something is due or the breaker is the reason.
    const key = `${found.state}:${last.eligible > 0}`;
    if (key !== saidState && (last.eligible > 0 || found.state === 'tripped')) {
      log(`bundle (${mode}): ${last.eligible} due, ${found.state === 'ok' ? 'the gates pass' : `held (${found.state})`}`);
    }
    saidState = key;
    return { ...found, mode };
  };

  // Mode on, each pass: an offer past its 30 minutes is held (why `unclaimed`, again in
  // 60 minutes); a claimed or held line whose item is no longer a due bundle with that
  // owner and date is closed.
  async function tidy(todos, now) {
    const today = localDay(now);
    const board = Array.isArray(todos) ? new Map(todos.filter(isObject).map(t => [t.id, t])) : null;
    const twice = twiceIds(todos);
    const still = l => { const t = board.get(l.item); return isBundle(t) && !twice.has(idText(t.id)) && t.due === l.due && t.due <= today && t.owner === l.owner; };
    const gone = l => { const t = board.get(l.item); return !isObject(t) || t.lane === 'done'; };
    const stale = l => l.state === 'offered' && now - l.at >= OFFER_TTL_MS;
    const shut = l => board !== null && hasOffer(l) && (l.state === 'claimed' || l.state === 'held') && !still(l);
    if (!ledger.lines().some(l => stale(l) || shut(l))) return;
    await write(draft => {
      for (const l of draft) {
        if (stale(l)) Object.assign(l, { state: 'held', why: 'unclaimed', nextAt: l.at + OFFER_TTL_MS + REOFFER_MS });
        if (shut(l)) {
          const why = gone(l) ? 'done' : 'changed';
          delete l.nextAt;
          Object.assign(l, { state: 'closed', why, closedAt: now });
        }
      }
    });
  }

  async function stepNow({ todos, usage: panel, now }) {
    if (mode === 'off') return { state: 'off', mode };
    if (!ledgerOk && !(await loadNow())) return note({ state: 'tripped' });
    const isTripped = tripped();
    if (!Array.isArray(todos)) return note({ state: 'board-unreadable' });
    const today = localDay(now);
    const skipped = [];
    const due = eligibleItems(todos, today, skipped);
    // Said whatever the gates say, once per change: a hand-edited board is put right by hand.
    const twiceKey = skipped.map(String).sort().join(' ');
    if (twiceKey !== saidTwice && skipped.length > 0) {
      log(`bundle: ${skipped.length === 1 ? 'item' : 'items'} ${skipped.map(id => saidId(id)).join(', ')} ${skipped.length === 1 ? 'is' : 'are each'} on the board more than once, so not offered: which copy a run would be briefed from can't be told (one id, one item)`);
    }
    saidTwice = twiceKey;
    let token = 'off';
    try { token = await tokenState(); } catch { token = 'broken'; }
    let off = ['unreadable'];
    try { off = stops(); } catch { off = ['unreadable']; }
    const gate = gateState({ stops: off, tripped: isTripped, token, now, usage: panel });
    if (gate !== 'ok') return note({ state: gate, eligible: due.length });
    // The ledger is tidied only once every gate passes (Ultron's 12-16 L3): a stopped,
    // tripped or held pass writes nothing. An ask still holds a stale offer itself.
    if (mode === 'on') await tidy(todos, now);
    if (due.length === 0) return note({ state: 'none-due', eligible: 0 });

    // What counts as an offer in this mode: soak's own lines, or lines with an offer id.
    const offerLine = mode === 'on' ? hasOffer : l => l.state === 'would-offer';
    const lines = ledger.lines();
    const sameDay = l => localDay(l.at) === today;
    let offersToday = lines.filter(l => offerLine(l) && sameDay(l)).length;
    // Today's first offers: an offer line with none earlier for its item and due date.
    let firstToday = lines.filter((l, i) => offerLine(l) && sameDay(l) && !lines.slice(0, i).some(e => offerLine(e) && e.item === l.item && e.due === l.due)).length;
    const picks = [];
    const stuck = [];
    for (const it of due) {
      if (offersToday >= OFFERS_PER_DAY) break;
      const mine = lines.filter(l => l.item === it.id && l.due === it.due);
      const offers = mine.filter(offerLine);
      if (mode === 'soak') {
        // Once per item and due date: soak never re-offers, holds or marks an item stuck.
        if (offers.length > 0) continue;
      } else {
        if (mine.some(l => wasClaimed(l) || l.state === 'stuck' || l.state === 'offered')) continue;
        // The latest offer held: not before its time, and never when it has none (an
        // owner mismatch: no later offer follows one, so it stays the latest until the
        // board's owner changes and the line is closed).
        const latest = offers[offers.length - 1];
        if (latest?.state === 'held' && (!finite(latest.nextAt) || latest.nextAt > now)) continue;
        if (offers.length >= OFFERS_PER_ITEM) { stuck.push(it); continue; }
      }
      const first = offers.length === 0;
      if (first && firstToday >= FIRST_PER_DAY) continue;
      picks.push(it);
      offersToday += 1;
      if (first) firstToday += 1;
    }
    if (stuck.length > 0) {
      await write(draft => { for (const it of stuck) draft.push({ item: it.id, due: it.due, owner: it.owner, state: 'stuck', at: now }); });
      log(`bundle: ${stuck.length} item${stuck.length === 1 ? '' : 's'} offered ${OFFERS_PER_ITEM} times with no claim; not offered again (a heads-up says so)`);
    }
    if (picks.length === 0) return note({ state: 'ok', eligible: due.length, offered: 0 });

    if (mode === 'soak') {
      await write(draft => { for (const it of picks) draft.push({ item: it.id, due: it.due, owner: it.owner, state: 'would-offer', at: now }); });
      for (const it of picks) log(`bundle (soak): would offer item ${saidId(it.id)}, owner ${it.owner}, due ${it.due} (${due.length} due); no event is made in soak`);
      return note({ state: 'ok', eligible: due.length, offered: 0, wouldOffer: picks.length });
    }

    let offered = 0;
    for (const it of picks) {
      // The id first, then the line, then the event (Ultron's M3).
      const offer = randomBytes(16).toString('hex');
      await write(draft => { draft.push({ offer, item: it.id, due: it.due, owner: it.owner, state: 'offered', at: now }); });
      let made = { status: 'no-events' };
      if (typeof makeEvent === 'function') {
        try { made = await makeEvent({ offer, item: it.id, owner: it.owner, n: due.length }); } catch (err) { made = { status: `error, ${err?.code ?? err?.name ?? 'error'}` }; }
      }
      if (made?.status === 'made') {
        offered += 1;
        if (isMessageId(made.id)) await write(draft => { const l = draft.find(x => x.offer === offer); if (l) l.event = made.id; });
        log(`bundle: offered item ${saidId(it.id)} to the lead's event, owner ${it.owner}, due ${it.due}`);
        continue;
      }
      // No event: nothing to claim. Held, and offered again in 60 minutes.
      await write(draft => { const l = draft.find(x => x.offer === offer); if (l) Object.assign(l, { state: 'held', why: 'not-sent', nextAt: now + REOFFER_MS }); });
      log(`bundle: an offer was not sent (${typeof made?.status === 'string' ? made.status : 'unknown'}); held, offered again in ${REOFFER_MS / MIN} min`);
      break;
    }
    return note({ state: 'ok', eligible: due.length, offered });
  }

  // One pass, from the proactive check's (lib/proactive.mjs). Never throws.
  function step(input) {
    return serial(() => stepNow(input)).catch(err => {
      if (!(err instanceof LedgerFailed)) log(`bundle: the pass failed (${err?.code ?? err?.name ?? 'error'})`);
      return note({ state: err instanceof LedgerFailed ? 'tripped' : 'error' });
    });
  }

  // ---- the channel tool's asks (lib/chat-socket.mjs, POST /v1/bundle) ----

  const no = why => ({ ok: false, why });
  // A run may start only on `yes`, the answer to a claim or a redo.
  const yes = (line, redo) => ({ ok: true, item: line.item, owner: line.owner, redo });
  const held = () => ({ ok: true, held: true });

  // The gates and the board, read afresh for a yes (Ultron's M4: an event made at 21:58
  // can be claimed at 22:10). `null` when all hold; else the no.
  async function refusal(line, now) {
    let token = 'off';
    try { token = await tokenState(); } catch { token = 'broken'; }
    let off = ['unreadable'];
    try { off = stops(); } catch { off = ['unreadable']; }
    let panel = null;
    try { panel = usage(); } catch { panel = null; }
    const gate = gateState({ stops: off, tripped: tripped(), token, now, usage: panel });
    if (gate === 'stopped') return no('stopped');
    if (gate === 'tripped') return no('tripped');
    if (gate !== 'ok') return no('gates');
    let todos = null;
    try { todos = await readBoard(); } catch { todos = null; }
    if (!Array.isArray(todos)) return no('gates');
    // The item must still be the due bundle the offer named, with the offer's owner.
    const it = eligibleItems(todos, localDay(now)).find(x => x.id === line.item);
    if (!it || it.due !== line.due || it.owner !== line.owner) return no('changed');
    return null;
  }

  // `sent`: true only when this channel session's inbound stream wrote this very event's
  // line (lib/chat-socket.mjs keeps the ids; Ultron's 12-16 L1). A seq at or below the
  // session's sentSeq is not enough: that also covers lines a stream passed over unsent.
  async function actNow({ action, event, why = null, sent = false }) {
    // Outside `on`, nothing is looked up, counted or written (Ultron's M4).
    if (mode !== 'on') return no('stopped');
    if (!BUNDLE_ACTIONS.includes(action) || (action === 'hold') !== HOLD_WHYS.includes(why)) return no('unknown');
    const now = clock();
    let off = ['unreadable'];
    try { off = stops(); } catch { off = ['unreadable']; }
    if (!Array.isArray(off) || off.length > 0) return no('stopped');
    if (tripped() || !ledgerOk) return no('tripped');
    // Only an event whose line this channel session's stream wrote (Ultron's ruling 1,
    // and his 12-16 L1). Anything else is `unknown`, and two in a day trip the breaker.
    let m = null;
    try { m = isMessageId(event) ? findEvent(event) : null; } catch { m = null; }
    const offer = offerOf(m);
    if (offer === null || sent !== true) {
      const today = localDay(now);
      const lines = await write(draft => { draft.push({ state: 'refused', why: 'unknown', at: now }); });
      if (lines.filter(l => l.state === 'refused' && localDay(l.at) === today).length >= UNKNOWN_TRIP) await trip('unknown-claims');
      return no('unknown');
    }
    const line = byOffer(offer);
    if (line === null) {
      await trip('event-without-offer');
      return no('tripped');
    }
    const edit = change => write(draft => { const l = draft.find(x => x.offer === offer); if (l) change(l); });
    const live = line.state === 'offered' && now - line.at < OFFER_TTL_MS;

    if (action === 'redo') {
      // Once per item and due date; the ledger keeps the count so the lead need not.
      if (line.state !== 'claimed') return no('expired');
      const asks = (line.redoAsks ?? 0) + 1;
      if (asks === 1) {
        const refused = await refusal(line, now);
        if (refused) return refused;
        await edit(l => { l.redo = true; l.redoAsks = 1; });
        return yes(line, true);
      }
      await edit(l => { l.redoAsks = asks; });
      if (asks >= REDO_TRIP) {
        await trip('redo');
        return no('tripped');
      }
      return no('claimed');
    }

    if (wasClaimed(line)) return no('claimed');
    if (!live) {
      if (line.state === 'offered') await edit(l => Object.assign(l, { state: 'held', why: 'unclaimed', nextAt: l.at + OFFER_TTL_MS + REOFFER_MS }));
      return no('expired');
    }

    if (action === 'hold') {
      const nextAt = why === 'owner-mismatch' ? null : why === 'gate' ? now + REOFFER_MS : nextMorning(now);
      await edit(l => Object.assign(l, { state: 'held', why, nextAt }));
      log(`bundle: the lead held item ${saidId(line.item)} (${why}); ${nextAt === null ? 'never offered again' : `offered again no sooner than ${new Date(nextAt).toISOString()}`}`);
      // A hold's answer names no item and no owner, so it can never be read as a
      // claim's yes (Ultron's 12-16 M1).
      return held();
    }

    const refused = await refusal(line, now);
    if (refused) {
      // Changed since the offer: this offer is over; a later pass offers the item anew
      // if it is still a due bundle.
      if (refused.why === 'changed') await edit(l => Object.assign(l, { state: 'held', why: 'changed', nextAt: now }));
      return refused;
    }
    await edit(l => Object.assign(l, { state: 'claimed', claimedAt: now }));
    log(`bundle: the lead claimed item ${saidId(line.item)}, owner ${line.owner}`);
    return yes(line, false);
  }

  // One ask. Never throws: a ledger that could not be written answers `tripped`.
  function act(ask) {
    return serial(() => actNow(isObject(ask) ? ask : {})).catch(err => {
      if (!(err instanceof LedgerFailed)) log(`bundle: an ask failed (${err?.code ?? err?.name ?? 'error'})`);
      return no(err instanceof LedgerFailed ? 'tripped' : 'stopped');
    });
  }

  // ---- what the proactive check reads ----

  // Whether the plain past-due heads-up is skipped for an item (Ultron's M1): only in
  // mode on, and only while a live line stands for that item and due date: an offer
  // inside its 30 minutes (one still `offered` past that, until the next pass tidies it,
  // hides nothing), or a claim made on this local day (his M6:
  // the next day the heads-up is back). Both are well inside his 24 hours.
  function skipDue(item, due, now) {
    if (mode !== 'on' || !ledgerOk) return false;
    const today = localDay(now);
    return ledger.lines().some(l => l.item === item && l.due === due && now >= l.at
      && ((l.state === 'offered' && now - l.at < OFFER_TTL_MS) || (l.state === 'claimed' && localDay(l.claimedAt) === today)));
  }

  // The heads-ups (lib/proactive-text.mjs, rules `bundle-soon` and `bundle`): typed
  // fields only. `bundle-soon` in soak and on; the rest come from lines only mode on makes.
  function hits({ todos, now }) {
    if (mode === 'off') return [];
    const out = [];
    if (tripped()) out.push({ key: 'bundle:tripped', fp: '1', rule: 'bundle', what: 'tripped', why: lastTrip?.why ?? null });
    if (!Array.isArray(todos)) return out;
    for (const it of dueSoonItems(todos, dayAfter(now))) out.push({ key: `bundle-soon:${it.id}`, fp: it.due, rule: 'bundle-soon', item: it.id, owner: it.owner, due: it.due });
    if (mode !== 'on' || !ledgerOk) return out;
    const today = localDay(now);
    const due = new Map(eligibleItems(todos, today).map(it => [it.id, it]));
    // At most one line of each kind stands for an item and due date, so no key repeats.
    const add = (what, l) => out.push({ key: `bundle:${what}:${l.item}`, fp: l.due, rule: 'bundle', what, item: l.item, owner: l.owner, due: l.due });
    const lines = ledger.lines();
    for (const l of lines) {
      const it = due.get(l.item);
      if (!it || it.due !== l.due || it.owner !== l.owner) continue;
      if (l.state === 'held' && l.why === 'owner-mismatch') add('owner-mismatch', l);
      if (l.state === 'stuck') add('stuck', l);
      if (l.state === 'claimed' && localDay(l.claimedAt) < today) add('claimed-not-run', l);
    }
    const count = day => lines.filter(l => hasOffer(l) && localDay(l.at) === day).length;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (count(today) >= OFFERS_PER_DAY && count(localDay(yesterday.getTime())) >= OFFERS_PER_DAY) out.push({ key: 'bundle:cap', fp: today, rule: 'bundle', what: 'cap-two-days' });
    return out;
  }

  // The board token told something (server.mjs passes lib/board-token.mjs's word): in
  // mode on, a token removed, replaced or broken trips the breaker.
  function noteToken(what) {
    if (mode !== 'on' || !TOKEN_TRIPS.includes(what)) return Promise.resolve(false);
    return serial(async () => { await trip('token'); return true; });
  }

  // For the page and the start line: the mode, what the last pass found, and counts.
  function view() {
    const today = localDay(clock());
    const lines = ledgerOk ? ledger.lines() : [];
    let off = ['unreadable'];
    try { off = stops(); } catch { off = ['unreadable']; }
    return {
      mode,
      state: last.state,
      checkedAt: last.at,
      eligible: last.eligible,
      tripped: mode === 'off' ? false : tripped(),
      trip: TRIP_WHYS.includes(lastTrip?.why) ? lastTrip.why : null,
      stops: Array.isArray(off) ? off.filter(n => typeof n === 'string') : ['unreadable'],
      offersToday: lines.filter(l => hasOffer(l) && localDay(l.at) === today).length,
      wouldOfferToday: lines.filter(l => l.state === 'would-offer' && localDay(l.at) === today).length,
      caps: { day: OFFERS_PER_DAY, first: FIRST_PER_DAY, item: OFFERS_PER_ITEM }
    };
  }

  return { mode, load: () => serial(loadNow), step, act, skipDue, hits, noteToken, view, tripped };
}

// The start line (Ultron's ruling 3: the start log shows the mode). `stops` is the list
// of kill files that read as on.
export function bundleStartLine({ mode = BUNDLE_MODE, stops = [], tripped = false, proactive = false, events = false } = {}) {
  const what = mode === 'off' ? 'off: no pass looks for due bundles'
    : mode === 'soak' ? 'soak: a pass logs and records what it would offer, makes no event, and every claim answers stopped'
    : 'on: due bundles are offered to the lead, who must claim each before a run';
  const notes = [
    mode !== 'off' && !proactive ? 'the proactive check is not running, so no pass runs' : null,
    mode === 'on' && !events ? 'the chat is off, so no event can be made' : null,
    tripped && mode !== 'off' ? `the breaker is tripped (the file ${TRIPPED_FILE} is there)` : null,
    stops.length > 0 ? `stopped by ${stops.join(', ')}` : null
  ].filter(Boolean);
  return `bundle: ${what}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}
