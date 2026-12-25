// "Let updates in until 7 AM" (NEXT §196): the owner's yes to restarts of this server without a
// tap on each, for one night. This file is the yes alone: what it is, where it is kept, and
// everything that ends it. What may restart, and when, is loop 3's (lib/heal-restart.mjs); who may
// give one is lib/updates-routes.mjs (an approver device, Face ID, for this purpose only).
//
// The rule for every doubt: off. Off means that updates wait for a tap, as before.
//
//   - One night. It is given between OPENS_HOUR in the evening and ENDS_HOUR in the morning, and
//     ends at the next ENDS_HOUR. That time is worked out here, twice: when it is given, and again
//     from `at` whenever the file is read. A file that says anything else is odd, so it is off.
//   - Nothing makes a second one. Only `grant` writes a yes that is on, and only the route calls it.
//   - It ends for good at the first of: that time, the first trouble, his own tap, heals switched
//     off, the device that gave it revoked or no longer an approver, a clock that went back past
//     `at` or more than CLOCK_BACK_MS from the latest time seen here, or a file that is gone,
//     changed, unreadable or not this server's. A start of this server that no restart of loop 3
//     explains is trouble too (that loop ends the yes then). What ended stays ended:
//     the end is in memory before it is on disk, and a file on disk that still says "on" for a
//     yes this process ended is not read as one.
//   - The file is beside the sockets (~/.local/state/jarvis-os), as the switches' file is, not in
//     server/data. It is read without following a link and without waiting, at the start and again
//     each time it counts, and must be this user's own regular file, closed to everyone else's
//     writes, small, and hold exactly the fields written here. The process that gave the yes, or
//     found it at its start, takes no other in its place.
//   - The witness stands beside the yes (`going`; Ultron's M2 of 12-25). Before an update takes
//     the server down, the process that has this yes writes the update's one-time ref and time
//     into this file (`mark`). The next process takes the yes only when its file names the update
//     whose line is open in the ledger, and marks it taken; once the update is checked, or called
//     off, it is null again. So what explains a start is not left to the ledger and the starts'
//     file alone, which are in server/data, where more can write. A file from before there was a
//     witness (v 1) reads as a yes with none, so the first start ends it.
//
// The file after the end holds what the morning's line needs: whose night, when it ended and why.
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { writeFile, rename, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

export const YES_FILE = 'updates-until.json';
export const YES_VERSION = 2;
export const YES_MAX_BYTES = 2048;
export const OPENS_HOUR = 17;
export const ENDS_HOUR = 7;
// A clock put right by a few minutes is every Mac's; one set back further would make the night longer.
export const CLOCK_BACK_MS = 5 * 60e3;
// Why one ended, for the log, the page and the lead (lib/restart-text.mjs has his words).
export const END_WHY = Object.freeze({
  time: 'its night was over',
  trouble: 'an update needed a look, or the server stopped and started again with no update under way',
  owner: 'it was turned off',
  'heals-off': 'updates by the card were off',
  device: 'the device that gave it may no longer approve',
  clock: "the Mac's clock went back",
  file: 'its file was gone, changed or unreadable',
  unsaved: 'an update could not be written down'
});

const ID = /^[0-9a-f]{16}$/;
const DEVICE = /^[A-Za-z0-9_-]{1,64}$/;
const FIELDS = 'at,device,ended,going,id,until,v';
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const codeOf = err => (typeof err?.code === 'string' && /^[A-Z][A-Z0-9_]{0,31}$/.test(err.code) ? err.code : 'error');

// The witness as a file holds it: null, or the update under way that the yes is to outlive,
// `{ ref, at, taken }`: its one-time ref and the time of its line in the heal ledger, and whether
// a start has taken it. Undefined for anything else.
export function goingOf(raw) {
  if (raw === null) return null;
  if (!isObject(raw) || Object.keys(raw).sort().join() !== 'at,ref,taken') return undefined;
  if (typeof raw.ref !== 'string' || !ID.test(raw.ref) || !Number.isSafeInteger(raw.at) || raw.at <= 0 || typeof raw.taken !== 'boolean') return undefined;
  return { ref: raw.ref, at: raw.at, taken: raw.taken };
}
// The fields of a file and its witness, by its version: one from before there was a witness
// (v 1, without the field) has none, which is null. Any other shape is undefined.
export function witnessOf(raw, fields, version) {
  if (!isObject(raw)) return undefined;
  const keys = Object.keys(raw).sort().join();
  if (raw.v === version - 1 && keys === fields.replace('going,', '')) return null;
  return raw.v === version && keys === fields ? goingOf(raw.going) : undefined;
}

// The next ENDS_HOUR after `at`, on this Mac's own clock (so a night with a clock change is right).
export function endOf(at) {
  const d = new Date(at);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate(), ENDS_HOUR).getTime();
  return today > at ? today : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, ENDS_HOUR).getTime();
}
// Whether one may be given now: from the evening until its night is over.
export function offeredAt(at) {
  const h = new Date(at).getHours();
  return h >= OPENS_HOUR || h < ENDS_HOUR;
}

// A yes as the file holds it, or null for anything that is not exactly one.
export function yesOf(raw) {
  const going = witnessOf(raw, FIELDS, YES_VERSION);
  if (going === undefined) return null;
  if (typeof raw.id !== 'string' || !ID.test(raw.id) || typeof raw.device !== 'string' || !DEVICE.test(raw.device)) return null;
  if (!Number.isSafeInteger(raw.at) || raw.at <= 0 || !offeredAt(raw.at) || raw.until !== endOf(raw.at)) return null;
  const e = raw.ended;
  if (e !== null && !(isObject(e) && Object.keys(e).sort().join() === 'at,why' && Number.isSafeInteger(e.at) && e.at >= raw.at && typeof e.why === 'string' && Object.hasOwn(END_WHY, e.why))) return null;
  return { v: YES_VERSION, id: raw.id, device: raw.device, at: raw.at, until: raw.until, ended: e === null ? null : { at: e.at, why: e.why }, going };
}

// One look at the file: `{ state: 'none' | 'read' | 'odd', why, yes }`. `parse` is what makes a
// yes of what it holds: this file's own, unless the day's yes asks (lib/updates-day.mjs).
// A file that was replaced between the open and the look at it (no name left: this server's own
// write of the witness, whose rename runs beside this read) is read again, a few times at most.
export function readYesFile(path, opts = {}) {
  for (let i = 0; ; i++) {
    const r = readOnce(path, opts);
    if (r.state !== 'odd' || r.why !== REPLACED || i === 3) return r;
  }
}
const REPLACED = 'replaced while it was read';
function readOnce(path, { uid = process.getuid(), parse = yesOf, afterOpen = null } = {}) {
  const odd = why => ({ state: 'odd', why, yes: null });
  let fd;
  try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch (err) { return err?.code === 'ENOENT' ? { state: 'none', why: null, yes: null } : odd(codeOf(err)); }
  let raw;
  try {
    afterOpen?.(); // a test's hook, to replace the file at exactly this point
    const st = fstatSync(fd);
    if (!st.isFile()) return odd('not a regular file');
    if (st.uid !== uid) return odd("another user's");
    if (st.nlink === 0) return odd(REPLACED);
    if (st.nlink !== 1) return odd('it has a second name');
    if (st.mode & 0o022) return odd('someone else may write it');
    if (st.size > YES_MAX_BYTES) return odd('too long');
    const buf = Buffer.alloc(YES_MAX_BYTES + 1);
    let got = 0;
    for (;;) {
      const n = readSync(fd, buf, got, buf.length - got, got);
      if (n === 0) break;
      got += n;
      if (got > YES_MAX_BYTES) return odd('too long');
    }
    raw = buf.toString('utf8', 0, got);
  } catch (err) {
    return odd(codeOf(err));
  } finally {
    try { closeSync(fd); } catch { /* nothing to do */ }
  }
  let yes = null;
  try { yes = parse(JSON.parse(raw)); } catch { yes = null; }
  return yes === null ? odd('not what this server writes there') : { state: 'read', why: null, yes };
}

export async function writeWhole(path, value) {
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(tmp, `${JSON.stringify(value)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

// The witness into a yes's file (`going`: what goingOf takes), for this yes and the day's
// (lib/updates-day.mjs), inside the yes's own queue of writes. True once the file has it, and
// when there is no yes on to write it for; false when it could not be written, and then whoever
// asked ends the yes (lib/heal-restart.mjs). An end that came in during the write stays: only
// the witness is put into what the yes is by then.
export async function markYes({ get, set, path, going, log, name }) {
  const was = get();
  if (was === null || was.ended !== null) return true;
  const g = goingOf(going);
  if (g === undefined) return false;
  try { await writeWhole(path, { ...was, going: g }); } catch (err) {
    log(`updates: the update under way could not be noted beside ${name} (${codeOf(err)})`);
    return false;
  }
  if (get() !== null) set({ ...get(), going: g });
  return true;
}

export const YES_WORDS = Object.freeze({
  hours: 'Updates can be let in from 5 PM on, for that night.',
  on: 'Updates are let in already.',
  stale: 'This page is from another night, so nothing was changed. Reload it, look again, then tap.',
  unsaved: 'That could not be saved on the Mac mini, so nothing changed. Try again.',
  none: 'Updates are not being let in now, so there is nothing to turn off.',
  offUnsaved: 'Off now, but the Mac mini could not save that. It tries again every minute.'
});

// `approver(id)`: whether that device is paired and may approve now; null while that isn't known
// (the device list is read later in the start), which holds everything and ends nothing.
// `onChange(yes)` is told of each yes given and each one ended (`ended` set), after the fact.
export function createUpdatesYes({ path, approver = () => null, onChange = () => {}, now = () => Date.now(), uid = process.getuid(), log = console.log, newId = () => randomBytes(8).toString('hex') }) {
  let mine = null;       // the yes this process goes by, on or ended
  let unsaved = false;   // its end is not on disk yet
  let seen = -Infinity;  // the latest time a look at it found
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };
  const tell = yes => { Promise.resolve().then(() => onChange({ ...yes })).catch(() => {}); };
  const mayStill = () => { try { const v = approver(mine.device); return v === true || v === null ? v : false; } catch { return false; } };

  // The end on disk: the file rewritten as ended, or taken away; a file that can be neither is
  // tried again at each look. In this process the yes is over whatever comes of it.
  function saveEnd() {
    return serial(async () => {
      const ended = mine;
      if (ended === null || ended.ended === null) return true;
      try { await writeWhole(path, ended); unsaved = false; return true; } catch (err) {
        if (!unsaved) log(`updates: the end of the yes could not be written (${codeOf(err)}); its file is taken away instead`);
        try { await unlink(path); unsaved = false; return true; } catch (e) {
          if (e?.code === 'ENOENT') { unsaved = false; return true; }
          unsaved = true;
          return false;
        }
      }
    });
  }
  function end(why) {
    // Ended already: when what is being written is, and whether it was.
    if (mine === null || mine.ended !== null) return serial(async () => !unsaved);
    const at = now();
    // The night's own end is its time, however late the look that finds it.
    mine = { ...mine, ended: { at: Math.max(mine.at, why === 'time' ? mine.until : at), why } };
    log(`updates: no longer let in without a tap: ${END_WHY[why]}`);
    tell(mine);
    return saveEnd();
  }

  // Whether the yes counts now: 'on', 'wait' (on, but who may approve isn't known yet), or 'off'.
  // Anything that ends it ends it here, so a yes is never found over and left standing.
  function look() {
    if (mine === null || mine.ended !== null) {
      if (unsaved) saveEnd().catch(() => {});
      return 'off';
    }
    const at = now();
    const back = seen - at > CLOCK_BACK_MS;
    seen = Math.max(seen, at);
    const over = at < mine.at || back ? 'clock' : !(at < mine.until) ? 'time' : null;
    if (over !== null) { end(over).catch(() => {}); return 'off'; }
    const f = readYesFile(path, { uid });
    if (f.state !== 'read' || f.yes.id !== mine.id || f.yes.ended !== null || f.yes.at !== mine.at || f.yes.device !== mine.device) { end('file').catch(() => {}); return 'off'; }
    const may = mayStill();
    if (may === null) return 'wait';
    if (may !== true) { end('device').catch(() => {}); return 'off'; }
    return 'on';
  }

  return {
    // Once, at the start, before the loop's: what the file holds. A file that is there and counts
    // for nothing is said in the log and left where it is.
    load() {
      const f = readYesFile(path, { uid });
      if (f.state === 'odd') log(`updates: ${YES_FILE} is there but counts for nothing (${f.why}), so updates wait for a tap`);
      mine = f.yes;
      if (mine !== null && mine.ended === null && look() !== 'off') log(`updates: let in without a tap until ${new Date(mine.until).toISOString()}`);
      return mine;
    },
    look,
    // The yes it goes by, on or ended (the page's line, and what the ledger's lines name), or null.
    current: () => (mine === null ? null : { ...mine }),
    end,
    mark: going => serial(() => markYes({ get: () => mine, set: v => { mine = v; }, path, going, log, name: 'the yes' })),
    // Given by a tap with Face ID on `device` (its id). `until`: the end the page showed.
    grant({ device, until }) {
      return serial(async () => {
        const no = (status, code) => ({ ok: false, status, code, error: YES_WORDS[code] });
        const at = now();
        if (!offeredAt(at)) return no(409, 'hours');
        if (until !== endOf(at)) return no(409, 'stale');
        if (look() !== 'off') return no(409, 'on');
        const yes = yesOf({ v: YES_VERSION, id: newId(), device, at, until, ended: null, going: null });
        if (yes === null) return no(409, 'stale');
        try { await writeWhole(path, yes); } catch (err) { log(`updates: a yes could not be written (${codeOf(err)}), so nothing changed`); return no(507, 'unsaved'); }
        // It counts once it reads back as written.
        const back = readYesFile(path, { uid });
        if (back.yes?.id !== yes.id) { log(`updates: a yes did not read back (${back.why ?? 'another one'}), so nothing changed`); await unlink(path).catch(() => {}); return no(507, 'unsaved'); }
        mine = yes;
        unsaved = false;
        seen = at;
        log(`updates: let in without a tap until ${new Date(until).toISOString()}, by a tap with Face ID`);
        tell(yes);
        return { ok: true, yes: { ...yes } };
      });
    },
    // His own tap, with no Face ID. `id`: the yes the page showed.
    async stop({ id }) {
      if (mine === null || mine.id !== id || mine.ended !== null) return { ok: false, status: 409, code: 'none', error: YES_WORDS.none };
      return (await end('owner')) ? { ok: true } : { ok: true, note: YES_WORDS.offUnsaved };
    }
  };
}
