// "Updates go in by themselves, by day" (docs/readme/updates-go-in-by-themselves-by-day.md): the
// owner's standing yes to restarts of this server without a tap on each, from DAY_FROM_HOUR to
// DAY_UNTIL_HOUR on this Mac's own clock. This file is that yes alone: what it is, where it is
// kept, and everything that ends it. What may restart, and when, is loop 3's
// (lib/heal-restart.mjs); who may give one is the Switches' route (lib/switches-routes.mjs: an
// approver device, Face ID, for that one change), through the row below.
//
// It is the night's yes (lib/updates-yes.mjs) with two differences: it has no end of its own, and
// it counts only in its hours. Every other rule is the night's, and so is the rule for every
// doubt: off. Off means that updates wait for a tap, as before.
//
//   - Nothing but `grant` writes one that is on, and only the row's `set` calls it. No setting in
//     config, no variable of the environment, no message on a socket and no line in
//     switches.json gives one: that file's value for this row is never read.
//   - It ends for good at the first of: the first trouble, his own tap, heals switched off, the
//     device that gave it revoked or no longer an approver, a clock that went back past `at` or
//     more than CLOCK_BACK_MS from the latest time seen here, or a file that is gone, changed,
//     unreadable or not this server's. A start of this server that no restart of loop 3 explains
//     is trouble too (that loop ends it then). What ended stays ended until he turns it on again,
//     with Face ID: nothing here does that for him.
//   - The file is beside the sockets (~/.local/state/jarvis-os), where the agents' sandbox can't
//     write, and is read as the night's is: without following a link, without waiting, this
//     user's own regular file with one name, closed to everyone else's writes, small, and exactly
//     the fields written here. The process that gave the yes, or found it at its start, takes no
//     other in its place; and one found at a start counts only when the update that explains the
//     start named it in its own ledger line (lib/heal-restart.mjs, `carries`), and when this file
//     names that update in turn (`going`, the witness: lib/updates-yes.mjs has the rule). So a
//     file that appears while the server runs is never taken, by this process or the next, and a
//     line written into the ledger from outside explains no start.
import { unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { uptime } from 'node:os';
import { readYesFile, writeWhole, witnessOf, markYes, END_WHY, CLOCK_BACK_MS } from './updates-yes.mjs';

export const DAY_FILE = 'updates-by-day.json';
export const DAY_VERSION = 2;
export const DAY_FROM_HOUR = 7;
export const DAY_UNTIL_HOUR = 23;
// Its row in Switches (lib/switches.mjs, OWN_ROWS).
export const DAY_ROW = 'day';
// Why one ended: the night's reasons and words, but its night being over; and three of its own
// for a start of this server that no update explains, which the night's yes calls trouble: a
// planned fire drill's return, the Mac itself starting, and any other (lib/heal-restart.mjs
// ends it then; `startKind` below tells them apart). `unsteady` is its own too: an update came
// back, and the server stopped and started once more before that update was checked. The update
// may then be checked clean, with no page, so the owner is told of this end by itself.
export const DAY_END_WHY = Object.freeze({
  ...Object.fromEntries(Object.entries(END_WHY).filter(([k]) => k !== 'time')),
  trouble: 'an update needed a look',
  unsteady: 'an update came back, and the server then stopped and started once more before that update was checked',
  start: 'the server stopped and started again with no update under way',
  drill: 'a planned fire drill took the server down and brought it back',
  reboot: 'the Mac mini itself started up again'
});
// The three that are no update's trouble.
export const DAY_START_WHY = Object.freeze(['start', 'drill', 'reboot']);

// What a start that no update explains was, for the day's yes that stood until it. `gate` is what
// the first line of this server found of a fire drill's marker (lib/drill-first.mjs): one it
// waited out was a drill the owner started with Face ID. `bootAt` is when this Mac started: later
// than the yes was given, this is the first such start since, for any earlier one ended the yes.
// Anything else, and anything that can't be told, is 'start'. The Mac starting is not all that
// happened when the server then failed to start a few times: lib/heal-restart.mjs keeps 'reboot'
// only for launchd's first run of this job since it was loaded, and says 'start' for a later one.
const bootTime = () => { try { return Date.now() - uptime() * 1000; } catch { return null; } };
export function startKind({ gate = null, bootAt = bootTime(), yes = null } = {}) {
  if (isObject(gate) && gate.held === true) return 'drill';
  return Number.isFinite(bootAt) && isObject(yes) && Number.isFinite(yes.at) && bootAt > yes.at ? 'reboot' : 'start';
}

const ID = /^[0-9a-f]{16}$/;
const DEVICE = /^[A-Za-z0-9_-]{1,64}$/;
const FIELDS = 'at,device,ended,going,id,v';
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const codeOf = err => (typeof err?.code === 'string' && /^[A-Z][A-Z0-9_]{0,31}$/.test(err.code) ? err.code : 'error');

// Whether `at` is in the day's hours, by this Mac's own clock (so a day the clocks change is right).
export const inDayHours = at => { const h = new Date(at).getHours(); return h >= DAY_FROM_HOUR && h < DAY_UNTIL_HOUR; };
// Where `at` stands: whether the hours are on, when that next changes (their end today, or their
// next beginning), and when this day began.
export function dayTurn(at) {
  const d = new Date(at), on = inDayHours(at);
  const hour = (plus, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus, h).getTime();
  return { on, next: on ? hour(0, DAY_UNTIL_HOUR) : d.getHours() < DAY_FROM_HOUR ? hour(0, DAY_FROM_HOUR) : hour(1, DAY_FROM_HOUR), from: hour(0, 0) };
}

// A yes as the file holds it, or null for anything that is not exactly one.
export function dayOf(raw) {
  const going = witnessOf(raw, FIELDS, DAY_VERSION);
  if (going === undefined) return null;
  if (typeof raw.id !== 'string' || !ID.test(raw.id) || typeof raw.device !== 'string' || !DEVICE.test(raw.device)) return null;
  if (!Number.isSafeInteger(raw.at) || raw.at <= 0) return null;
  const e = raw.ended;
  if (e !== null && !(isObject(e) && Object.keys(e).sort().join() === 'at,why' && Number.isSafeInteger(e.at) && e.at >= raw.at && typeof e.why === 'string' && Object.hasOwn(DAY_END_WHY, e.why))) return null;
  return { v: DAY_VERSION, id: raw.id, device: raw.device, at: raw.at, ended: e === null ? null : { at: e.at, why: e.why }, going };
}

export const DAY_WORDS = Object.freeze({
  on: 'Updates go in by themselves already.',
  trouble: 'The last update still needs a look, so this stays off for now. Turn it on once JarvisOS has come back clean.',
  unready: 'Updates by the card are off or not set up on the Mac mini, so there is nothing for this to let in.',
  going: 'An update is going in right now. Turn this on once JarvisOS is back, in a minute.',
  device: 'This device has no id that the Mac mini can note, so nothing changed.',
  unsaved: 'That could not be saved on the Mac mini, so nothing changed. Try again.',
  none: 'Updates do not go in by themselves now, so there is nothing to turn off.',
  offUnsaved: 'Off now, but the Mac mini could not save that. It tries again every minute.'
});

// `approver(id)`: whether that device is paired and may approve now; null while that isn't known
// (the device list is read later in the start), which holds everything and ends nothing.
// `mayGive()`: null when one may be given now, else 'trouble' (the last update needs a look) or
// anything else for a loop that could not act on it (lib/heal-restart.mjs, dayMay); one that
// throws gives none. `onChange(yes)` is told of each yes given and each one ended, after the fact.
export function createUpdatesDay({ path, approver = () => null, mayGive = () => 'unready', onChange = () => {}, now = () => Date.now(), uid = process.getuid(), log = console.log, newId = () => randomBytes(8).toString('hex') }) {
  let mine = null;       // the yes this process goes by, on or ended
  let unsaved = false;   // its end is not on disk yet
  let seen = -Infinity;  // the latest time a look at it found
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };
  const tell = yes => { Promise.resolve().then(() => onChange({ ...yes })).catch(() => {}); };
  const mayStill = () => { try { const v = approver(mine.device); return v === true || v === null ? v : false; } catch { return false; } };
  const read = () => readYesFile(path, { uid, parse: dayOf });
  const no = (status, code) => ({ ok: false, status, code, error: DAY_WORDS[code] });

  // The end on disk: the file rewritten as ended, or taken away; a file that can be neither is
  // tried again at each look. In this process the yes is over whatever comes of it.
  function saveEnd() {
    return serial(async () => {
      const ended = mine;
      if (ended === null || ended.ended === null) return true;
      try { await writeWhole(path, ended); unsaved = false; return true; } catch (err) {
        if (!unsaved) log(`updates: the end of the day's yes could not be written (${codeOf(err)}); its file is taken away instead`);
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
    mine = { ...mine, ended: { at: Math.max(mine.at, now()), why } };
    log(`updates: no longer go in by themselves by day: ${DAY_END_WHY[why]}`);
    tell(mine);
    return saveEnd();
  }

  // Whether the yes counts now: 'on'; 'wait' (on, but who may approve isn't known yet); 'rest'
  // (it stands, and this is not one of its hours); or 'off'. Anything that ends it ends it here,
  // in its hours or out of them, so a yes is never found over and left standing.
  function look() {
    if (mine === null || mine.ended !== null) {
      if (unsaved) saveEnd().catch(() => {});
      return 'off';
    }
    const at = now();
    const back = seen - at > CLOCK_BACK_MS;
    seen = Math.max(seen, at);
    if (at < mine.at || back) { end('clock').catch(() => {}); return 'off'; }
    const f = read();
    if (f.state !== 'read' || f.yes.id !== mine.id || f.yes.ended !== null || f.yes.at !== mine.at || f.yes.device !== mine.device) { end('file').catch(() => {}); return 'off'; }
    const may = mayStill();
    if (may !== true && may !== null) { end('device').catch(() => {}); return 'off'; }
    if (!inDayHours(at)) return 'rest';
    return may === null ? 'wait' : 'on';
  }

  // Given by a tap with Face ID on `device` (its id), at any hour: it counts from the next of its own.
  function grant({ device }) {
    return serial(async () => {
      if (look() !== 'off') return no(409, 'on');
      let may;
      try { may = mayGive(); } catch { may = 'unready'; }
      if (may !== null) return no(409, may === 'trouble' || may === 'going' ? may : 'unready');
      const at = now();
      const yes = dayOf({ v: DAY_VERSION, id: newId(), device, at, ended: null, going: null });
      if (yes === null) return no(400, 'device');
      try { await writeWhole(path, yes); } catch (err) { log(`updates: the day's yes could not be written (${codeOf(err)}), so nothing changed`); return no(507, 'unsaved'); }
      // It counts once it reads back as written.
      const back = read();
      if (back.yes?.id !== yes.id) { log(`updates: the day's yes did not read back (${back.why ?? 'another one'}), so nothing changed`); await unlink(path).catch(() => {}); return no(507, 'unsaved'); }
      mine = yes;
      unsaved = false;
      seen = at;
      log(`updates: go in by themselves from ${DAY_FROM_HOUR}:00 to ${DAY_UNTIL_HOUR}:00 from now on, by a tap with Face ID`);
      tell(yes);
      return { ok: true, yes: { ...yes } };
    });
  }

  return {
    // Once, at the start, before the loop's: what the file holds. A file that is there and counts
    // for nothing is said in the log and left where it is.
    load() {
      const f = read();
      if (f.state === 'odd') log(`updates: ${DAY_FILE} is there but counts for nothing (${f.why}), so updates wait for a tap by day too`);
      mine = f.yes;
      if (mine !== null && mine.ended === null && look() !== 'off') log(`updates: go in by themselves from ${DAY_FROM_HOUR}:00 to ${DAY_UNTIL_HOUR}:00, as the owner left it`);
      return mine;
    },
    look,
    // The yes it goes by, on or ended (the page's line, and what the ledger's lines name), or null.
    current: () => (mine === null ? null : { ...mine }),
    end,
    // The witness (lib/updates-yes.mjs, markYes): the update under way that this yes is to outlive.
    mark: going => serial(() => markYes({ get: () => mine, set: v => { mine = v; }, path, going, log, name: "the day's yes" })),
    grant,
    // His own tap on the page's line, with no Face ID. `id`: the yes the page showed. One that is
    // on is turned off; one that trouble stopped is left off, which takes its line away.
    async stop({ id }) {
      if (mine === null || mine.id !== id || mine.ended?.why === 'owner') return no(409, 'none');
      if (mine.ended === null) return (await end('owner')) ? { ok: true, was: 'on' } : { ok: true, was: 'on', note: DAY_WORDS.offUnsaved };
      mine = { ...mine, ended: { at: mine.ended.at, why: 'owner' } };
      await saveEnd();
      return { ok: true, was: 'stopped' };
    },
    // The row in Switches (lib/switches.mjs, `own`): on only while this yes stands, in its hours
    // or out of them. Turning it on there is the one way to a `grant`.
    row: Object.freeze({
      read: () => { const on = look() !== 'off'; return { value: on ? 'on' : 'off', at: on ? mine.at : null }; },
      async set(value, { device } = {}) {
        if (value === 'on') { const r = await grant({ device }); return r.ok ? { ok: true, at: r.yes.at } : r; }
        if (value !== 'off') return no(400, 'none');
        await end('owner');
        return { ok: true, at: now() };
      }
    })
  };
}
