// Run B's ledger (board 2f194102; lib/bundle-due.mjs): data/bundles.json, 0600, written
// to a temp file and renamed into place, keeping 30 days. Modelled on the heal ledger
// (lib/heal-ledger.mjs).
//
// A list of lines. An offer's line:
//   { offer, item, due, owner, state, at, event?, why?, nextAt?, claimedAt?, redo?,
//     redoAsks?, closedAt? }
// `offer` is the offer's id, minted before its event is stored; `event` the stored
// event's message id, added after. States:
//   would-offer  soak: what `on` would have offered (no offer id, no event)
//   offered      an event went out and waits for its claim (30 minutes)
//   claimed      the lead claimed it; `redo: true` once its one redo was taken
//   held         not started: `why` says what held it, `nextAt` when it is offered again
//                (null: never). An offer nobody claimed in its 30 minutes is held with
//                why `unclaimed` (Ultron's L6).
//   stuck        four offers of one item and due date with no claim: never offered again
//   closed       the line's item is no longer a due bundle (done, gone, or changed):
//                nothing more happens with it. `why` is `done` or `changed`.
// And a refused ask the breaker counts: { state: 'refused', why: 'unknown', at }.
//
// A file that is there but can't be read as a list of such lines is never written over:
// `load` throws, and the caller trips the breaker (a ledger that can't count can't
// enforce the caps or the once-only claim).
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { OFFER_ID, bundleItem, bundleOwner, dayText, HOLD_WHYS } from './bundle-text.mjs';
import { isMessageId } from './chat-store.mjs';

export const LEDGER_KEEP_MS = 30 * 24 * 3600e3;
export const LEDGER_MAX = 5000;
export const LINE_STATES = Object.freeze(['would-offer', 'offered', 'claimed', 'held', 'stuck', 'closed', 'refused']);
// Why a line is held: the channel tool's reasons, and this server's own.
export const HELD_WHYS = Object.freeze([...HOLD_WHYS, 'unclaimed', 'not-sent', 'changed']);
export const CLOSED_WHYS = Object.freeze(['done', 'changed']);

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
const optional = (v, ok) => v === undefined || v === null || ok(v);

// One line as it may be kept, or null. Every field is checked: the file is same-user
// writable, so nothing in it is trusted beyond its shape.
export function cleanLine(l) {
  if (!isObject(l) || !LINE_STATES.includes(l.state) || !time(l.at)) return null;
  if (l.state === 'refused') return l.why === 'unknown' ? { state: 'refused', why: 'unknown', at: l.at } : null;
  const item = bundleItem(l.item);
  const owner = bundleOwner(l.owner);
  const due = dayText(l.due);
  if (item === null || owner === null || due === null) return null;
  const out = { item, due, owner, state: l.state, at: l.at };
  if (l.state === 'would-offer') return out;
  if (l.state === 'stuck') return out;
  if (typeof l.offer !== 'string' || !OFFER_ID.test(l.offer)) return null;
  out.offer = l.offer;
  if (!optional(l.event, isMessageId)) return null;
  if (typeof l.event === 'string') out.event = l.event;
  if (l.state === 'held') {
    if (!HELD_WHYS.includes(l.why) || !optional(l.nextAt, time)) return null;
    out.why = l.why;
    out.nextAt = time(l.nextAt) ? l.nextAt : null;
  }
  if (l.state === 'closed') {
    if (!CLOSED_WHYS.includes(l.why) || !time(l.closedAt)) return null;
    out.why = l.why;
    out.closedAt = l.closedAt;
  }
  if (l.state === 'claimed' || l.state === 'closed') {
    if (l.state === 'claimed' && !time(l.claimedAt)) return null;
    if (!optional(l.claimedAt, time)) return null;
    if (time(l.claimedAt)) out.claimedAt = l.claimedAt;
    if (l.redo === true) out.redo = true;
    if (Number.isInteger(l.redoAsks) && l.redoAsks > 0 && l.redoAsks <= 1000) out.redoAsks = l.redoAsks;
  }
  return out;
}

// The lines kept: each cleaned, the last 30 days, oldest first. Throws on a line that is
// not one (load's caller trips the breaker; nothing is written over).
export function keptLines(list, now) {
  if (!Array.isArray(list)) throw new Error('the bundle ledger is not a list');
  const out = [];
  for (const raw of list) {
    const l = cleanLine(raw);
    if (l === null) throw new Error('the bundle ledger holds a line that is not a ledger line');
    if (now - l.at <= LEDGER_KEEP_MS) out.push(l);
  }
  return out.sort((a, b) => a.at - b.at).slice(-LEDGER_MAX);
}

export function createBundleLedger({ path, now = () => Date.now(), io = { readFile, writeFile, rename, mkdir, unlink } }) {
  let lines = [];
  let queue = Promise.resolve();
  const serial = fn => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  async function save(list) {
    await io.mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.tmp-${randomBytes(4).toString('hex')}`;
    // The temp file is made 0600, and the rename keeps its mode.
    try {
      await io.writeFile(tmp, JSON.stringify(list, null, 1), { mode: 0o600, flag: 'wx' });
      await io.rename(tmp, path);
    } catch (err) {
      await io.unlink(tmp).catch(() => {});
      throw err;
    }
  }

  return {
    // How many lines are on file; 0 when there is no file yet. Throws when the file is
    // there but is not a list of ledger lines.
    async load() {
      let raw;
      try {
        raw = await io.readFile(path, 'utf8');
      } catch (err) {
        if (err?.code === 'ENOENT') { lines = []; return 0; }
        throw err;
      }
      lines = keptLines(JSON.parse(raw), now());
      return lines.length;
    },
    lines: () => lines,
    // One change to the list: `change(draft)` gets a copy of the lines (each a copy too)
    // and may add to it or edit its lines. The change is kept in memory only once it is
    // on disk; a write that fails leaves the lines as they were and throws.
    commit(change) {
      return serial(async () => {
        const draft = lines.map(l => ({ ...l }));
        change(draft);
        const next = keptLines(draft, now());
        await save(next);
        lines = next;
        return lines;
      });
    }
  };
}
