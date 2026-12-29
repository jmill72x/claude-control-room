// Switches ("single pane" build 32; NEXT §189): the few settings the owner changes from Chat's
// settings with a tap and Face ID, at once and with no restart (lib/switches-routes.mjs has the
// routes and who may use them).
//
// What holds:
// - The list is SWITCH_ROWS, fixed here: a few rows, each with its own short list of values. No
//   row is an approval rule, a host, a folder, a path, a user or a limit, and nothing here takes
//   a row or a value that is not on the list. There is no general editor.
// - All but the Discord row are kept in one small file, `switches.json` in the JarvisOS state folder
//   (~/.local/state/jarvis-os, 0700: the agent fence guards it whole, and it is outside the
//   agents' sandbox write roots). It is read at every use (`get`), never at start, so a change
//   counts at once. Config is the default: a row with no saved value reads as config says. The
//   `front` row (lib/front.mjs) has no setting in config: its default is off, always.
// - The file is read like any file this server shows of another's making (lib/own-file.mjs):
//   never through a link, never one that waits, only a regular file of this user's with one
//   name that nobody else can write, and small. One that is missing means config, quietly: the
//   normal state before the first tap. One that is there and can't be read as this module
//   writes it (damaged, too long, another user's, a link, a folder) means config too, and says
//   so: once in the log when it starts and when it ends, and to the page with every read. A row
//   whose saved value is not on its list reads as config, and says so for that row.
// - A file made by hand reads right: only `{ "v": 1, "set": { "<row>": { "value": "<one of its
//   values>" } } }` is needed. Such a row has no time and no device, and the page says it was
//   set at the Mac mini.
// - The `discord` row is the Discord switch, and it has no value in the file: its state is the
//   file `discord-feeds-off` (lib/discord-switch.mjs), read by that module's one rule, the same
//   the lead's poster reads. "JarvisOS only" makes that file (empty, 0600, never over anything
//   that is there); "Discord and JarvisOS" removes it, and only when it reads as the plain file
//   that counts. Something else at its path is left alone and refused in words. When and by
//   which device is noted in switches.json, and shown only while it agrees with the file.
// - The `day` row (OWN_ROWS) has no value in the file either, and none in config: its state is
//   the standing yes of lib/updates-day.mjs, asked at every read and set only through it. With
//   no such module handed in it reads off and can't be changed.
// - The `start` row (OWN_ROWS) is the same: its state is the file that the lead's start reads
//   (lib/start-switch.mjs), and it counts from his next start, not at once.
// - A write is whole: a temp file beside it, then a rename. A failed write changes nothing.
// - `set` takes the value the page showed (`from`): a row that changed since is refused, so two
//   devices tapping at once can't both win.
import { openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { writeFile, rename, unlink, open } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readDiscordSwitch, isOddSwitch, SWITCH_WHY_WORDS, DISCORD_SWITCH_PATH } from './discord-switch.mjs';
import { clockOf } from './approval-wait.mjs';
import { oneLine } from './chat-events.mjs';

export const SWITCHES_FILE = 'switches.json';
export const SWITCHES_PATH = join(homedir(), '.local', 'state', 'jarvis-os', SWITCHES_FILE);
export const SWITCHES_MAX_BYTES = 4096;
export const SWITCHES_VERSION = 1;
export const BY_MAX = 80;

// False takes "Start Jarvis without Discord" out: no page draws it and no request can name it. The file it
// made, if any, stays and counts as before.
export const START_ROW_ON = true;
export const START_ROW = 'start';

// The whole list. `values` is each value with the words the Feed and the lead read for it;
// web/src/lib/orbit/switches.js has the page's copy, and a test holds the two equal.
export const SWITCH_ROWS = Object.freeze([
  { id: 'night', name: 'Remind me at night about a waiting card', values: { hold: 'no', awake: 'only if I used JarvisOS in the last 30 minutes', always: 'always' } },
  { id: 'repush', name: 'Send a notification again when I haven\'t opened it', values: { off: 'off', on: 'on' } },
  { id: 'story', name: 'Question of the day', values: { on: 'on', paused: 'paused' } },
  { id: 'keep', name: 'Keep building until the reset', values: { off: 'off', on: 'on' } },
  { id: 'discord', name: 'Feeds and alerts', values: { both: 'Discord and JarvisOS', jarvisos: 'JarvisOS only' } },
  { id: 'coming', name: 'Tell me a card is coming', values: { on: 'on', off: 'off' } },
  { id: 'front', name: 'Tell the device in my hand first', values: { off: 'off', on: 'on' } },
  { id: 'release', name: 'Start a release from here', values: { off: 'off', on: 'on' } },
  { id: 'waited', name: 'Tell me when something has waited a day', values: { on: 'on', off: 'off' } },
  { id: 'builds', name: 'The ready list', values: { off: 'off', on: 'on' } },
  { id: 'ready', name: 'Tell me when few builds are ready', values: { on: 'on', off: 'off' } },
  { id: 'choices', name: 'Answer buttons in Chat', values: { on: 'on', off: 'off' } },
  { id: 'day', name: 'Updates go in by themselves, 7 AM to 11 PM', values: { off: 'off', on: 'on' } },
  ...(START_ROW_ON ? [{ id: START_ROW, name: 'Start Jarvis without Discord', values: { off: 'off', on: 'on' } }] : [])
].map(r => Object.freeze({ ...r, values: Object.freeze(r.values) })));
export const DISCORD_ROW = 'discord';
// Rows whose state is another module's own, handed in as `own[id]` (`read()` and `set()`), and
// what each reads as when nobody hands one in. Nothing in switches.json or config counts for
// such a row, so a file made by hand can't turn one on. `day` is the standing yes to updates by
// day (lib/updates-day.mjs): its own file, written only after Face ID. `start` is the file that leaves
// Discord out of the lead's next start (lib/start-switch.mjs). Its `odd` says that something at that
// place does not count.
export const OWN_ROWS = Object.freeze({ day: 'off', start: 'off' });
// Rows that start off whatever config or a caller says: only a saved tap with Face ID turns one
// on. `keep` (lib/keep-building.mjs; NEXT §202) lets a usage card be left out, so no line of
// config may ship it on. `builds` (lib/ready.mjs) is the ready list itself: its folders may come from
// config, never whether it is on.
export const STARTS_OFF = Object.freeze({ keep: 'off', builds: 'off' });
// Rows with no setting in config that are on until he turns them off here, unless a caller hands
// in another default. `ready` (lib/ready.mjs; NEXT §207) is one notification, and nothing else.
// `choices` (lib/chat-choices.mjs) is the buttons under a message that lists choices.
export const STARTS_ON = Object.freeze({ ready: 'on', choices: 'on' });
export const rowOf = id => (typeof id === 'string' ? SWITCH_ROWS.find(r => r.id === id) ?? null : null);
export const isValue = (row, value) => row !== null && typeof value === 'string' && Object.hasOwn(row.values, value);

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const CODE = /^[A-Z][A-Z0-9_]{0,31}$/;
const codeOf = err => (typeof err?.code === 'string' && CODE.test(err.code) ? err.code : 'error');
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

// Why a file that is there counts for nothing, for the log (never the path).
export const STORE_WHY_WORDS = Object.freeze({
  'not-a-file': 'it is not a regular file',
  'not-mine': 'it belongs to another user',
  linked: 'it has a second name (a hard link)',
  open: 'someone else may write it',
  long: `it is over ${SWITCHES_MAX_BYTES} bytes`,
  damaged: 'it is not what this server writes there'
});

// One read of the file: `{ state, why, set }`. `state` is 'none' (no file), 'read', or
// 'unreadable' (there, and it counts for nothing; `why` is one of STORE_WHY_WORDS' names or
// an error's code). `set` is the rows it holds, each `{ value, at, by }`, only for a row of
// the list; `value` is null when what is saved is not on the row's list.
export function readSwitchStore(path, { uid = process.getuid() } = {}) {
  const bad = why => ({ state: 'unreadable', why, set: {} });
  let fd;
  try { fd = openSync(path, OPEN_FLAGS); } catch (err) { return err?.code === 'ENOENT' ? { state: 'none', why: null, set: {} } : bad(codeOf(err)); }
  let raw;
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return bad('not-a-file');
    if (st.uid !== uid) return bad('not-mine');
    if (st.nlink !== 1) return bad('linked');
    if (st.mode & 0o022) return bad('open');
    if (st.size > SWITCHES_MAX_BYTES) return bad('long');
    const buf = Buffer.alloc(SWITCHES_MAX_BYTES + 1);
    let got = 0;
    for (;;) {
      const n = readSync(fd, buf, got, buf.length - got, got);
      if (n === 0) break;
      got += n;
      if (got > SWITCHES_MAX_BYTES) return bad('long');
    }
    raw = buf.toString('utf8', 0, got);
  } catch (err) {
    return bad(codeOf(err));
  } finally {
    try { closeSync(fd); } catch { /* nothing to do */ }
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return bad('damaged'); }
  if (!isObject(parsed) || parsed.v !== SWITCHES_VERSION || !isObject(parsed.set)) return bad('damaged');
  const set = {};
  for (const row of SWITCH_ROWS) {
    if (!Object.hasOwn(parsed.set, row.id)) continue;
    const e = parsed.set[row.id];
    const value = isObject(e) && isValue(row, e.value) ? e.value : null;
    set[row.id] = { value, at: isObject(e) && Number.isFinite(e.at) ? e.at : null, by: isObject(e) && typeof e.by === 'string' && e.by !== '' && e.by.length <= BY_MAX ? e.by : null };
  }
  return { state: 'read', why: null, set };
}

async function writeWhole(path, value) {
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

// What a refusal says to the page (fixed words; lib/switches-routes.mjs sends them).
export const SET_WORDS = Object.freeze({
  row: 'That is not one of the switches.',
  value: 'That is not one of this switch\'s choices.',
  stale: 'This switch changed since this page last looked, so nothing was done. Read it again, then choose.',
  notSaved: 'That could not be saved on the Mac mini, so nothing changed. Try again.',
  odd: 'There is something at the Discord switch\'s place on the Mac mini that is not its file, so nothing was changed. It has to be looked at there.',
  unavailable: 'This switch is not set up on the Mac mini yet, so it can\'t be changed from here.'
});

// `defaults`: config's value for each of the kept rows (server.mjs reads config once, at
// start, and hands them over). `available[id]()`: whether the thing the row switches exists in
// this run at all (the question of the day has no list of questions without config; re-sends
// need notifications on). `discordPath` is the Discord switch's file, the one constant of
// lib/discord-switch.mjs unless a test says otherwise.
export function createSwitches({ path = SWITCHES_PATH, discordPath = DISCORD_SWITCH_PATH, defaults: given = {}, available = {}, own = {}, now = () => Date.now(), log = console.error, uid = process.getuid() } = {}) {
  const defaults = { ...STARTS_ON, ...given, ...STARTS_OFF };
  const isOwn = id => Object.hasOwn(OWN_ROWS, id);
  for (const row of SWITCH_ROWS) {
    if (row.id === DISCORD_ROW || isOwn(row.id)) continue;
    if (!isValue(row, defaults[row.id])) throw new Error(`switches: no default from config for ${row.id}`);
  }
  let spell = null;
  let rowSpell = '';
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };

  const can = id => { try { return typeof available[id] !== 'function' || available[id]() === true; } catch { return false; } };

  // Everything, from one look at the two files: `{ store, why, rows }`, rows by id, each
  // `{ value, from, at, by, odd, can }`. `from` is 'store' (saved here), 'config' (the default)
  // or 'file' (the Discord switch's own file). `odd` says a saved value, or the thing at the
  // Discord switch's path, counts for nothing.
  function read() {
    const store = readSwitchStore(path, { uid });
    if (store.state === 'unreadable') {
      if (spell !== store.why) {
        spell = store.why;
        log(`switches: ${SWITCHES_FILE} is there, but ${STORE_WHY_WORDS[store.why] ?? `it could not be read (${store.why})`}, so every switch reads as config says until it is put right or a switch is set again with Face ID`);
      }
    } else if (spell !== null) {
      spell = null;
      log(`switches: ${SWITCHES_FILE} reads plainly again (${store.state === 'read' ? 'saved values count' : 'it is not there: config counts'})`);
    }
    const rows = {};
    const oddRows = [];
    for (const row of SWITCH_ROWS) {
      const kept = store.set[row.id] ?? null;
      if (row.id === DISCORD_ROW) {
        const sw = readDiscordSwitch(discordPath, { uid });
        const value = sw.on ? 'jarvisos' : 'both';
        const noted = kept !== null && kept.value === value;
        rows[row.id] = { value, from: 'file', at: noted ? kept.at : null, by: noted ? kept.by : null, odd: isOddSwitch(sw) ? sw.why : null, can: can(row.id) };
        continue;
      }
      if (isOwn(row.id)) {
        // Its own module says, and nothing else: what switches.json holds for it is not looked at.
        let o = null;
        try { o = typeof own[row.id]?.read === 'function' ? own[row.id].read() : null; } catch { o = null; }
        const there = o !== null && typeof o === 'object' && isValue(row, o.value);
        rows[row.id] = { value: there ? o.value : OWN_ROWS[row.id], from: 'own', at: there && Number.isFinite(o.at) ? o.at : null, by: null, odd: there && typeof o.odd === 'string' ? o.odd : null, can: there && can(row.id) };
        continue;
      }
      if (kept !== null && kept.value !== null) rows[row.id] = { value: kept.value, from: 'store', at: kept.at, by: kept.by, odd: null, can: can(row.id) };
      else {
        if (kept !== null) oddRows.push(row.id);
        rows[row.id] = { value: defaults[row.id], from: 'config', at: null, by: null, odd: kept !== null ? 'value' : null, can: can(row.id) };
      }
    }
    const said = oddRows.join(',');
    if (said !== rowSpell) {
      rowSpell = said;
      if (said !== '') log(`switches: the saved value of ${oddRows.join(' and ')} is not one of its choices, so config counts for ${oddRows.length === 1 ? 'it' : 'them'}`);
    }
    return { store: store.state, why: store.why, rows };
  }

  // One row's value now. Never throws: a read that fails some other way is config.
  function get(id) {
    const row = rowOf(id);
    if (row === null) throw new Error(`switches: ${String(id)} is not a switch`);
    try { return read().rows[id].value; } catch (err) {
      if (row.id === DISCORD_ROW) return 'both';
      if (isOwn(row.id)) return OWN_ROWS[row.id];
      log(`switches: ${id} could not be read (${codeOf(err)}); config counts`);
      return defaults[id];
    }
  }

  const fail = (status, code, error) => ({ ok: false, status, code, error });

  // The rows a new file holds: what the old one had that still counts, with one changed.
  async function save(store, id, entry) {
    const set = {};
    for (const row of SWITCH_ROWS) {
      const kept = store.set[row.id];
      if (isOwn(row.id)) continue;
      if (kept && kept.value !== null) set[row.id] = { value: kept.value, ...(kept.at === null ? {} : { at: kept.at }), ...(kept.by === null ? {} : { by: kept.by }) };
    }
    set[id] = entry;
    await writeWhole(path, { v: SWITCHES_VERSION, set });
  }

  async function setDiscord(value) {
    const sw = readDiscordSwitch(discordPath, { uid });
    if (isOddSwitch(sw)) return fail(409, `odd: ${SWITCH_WHY_WORDS[sw.why] ? sw.why : 'unreadable'}`, SET_WORDS.odd);
    try {
      if (value === 'jarvisos') {
        // Never over anything: O_EXCL. One made in between by hand is the state asked for.
        let fh = null;
        try { fh = await open(discordPath, 'wx', 0o600); } catch (err) { if (err?.code !== 'EEXIST') throw err; }
        await fh?.close();
      } else if (sw.on) {
        try { await unlink(discordPath); } catch (err) { if (err?.code !== 'ENOENT') throw err; }
      }
    } catch (err) {
      return fail(507, codeOf(err), SET_WORDS.notSaved);
    }
    const after = readDiscordSwitch(discordPath, { uid });
    if (isOddSwitch(after)) return fail(409, `odd: ${SWITCH_WHY_WORDS[after.why] ? after.why : 'unreadable'}`, SET_WORDS.odd);
    if ((after.on ? 'jarvisos' : 'both') !== value) return fail(507, 'not as asked', SET_WORDS.notSaved);
    return null;
  }

  // Set one row. `from`: the value the page showed. `by`: the device's name, for the page's
  // "by" line; `device`: its id, for a row whose own module notes who gave it. Answers
  // `{ ok, changed, was, value, at }` or `{ ok: false, status, code, error }`.
  function set(id, value, { from, by = null, device = null } = {}) {
    return serial(async () => {
      const row = rowOf(id);
      if (row === null) return fail(400, 'no such row', SET_WORDS.row);
      if (!isValue(row, value)) return fail(400, 'no such value', SET_WORDS.value);
      const before = read();
      const was = before.rows[id].value;
      if (!before.rows[id].can) return fail(409, 'not set up', SET_WORDS.unavailable);
      if (from !== was) return fail(409, 'changed', SET_WORDS.stale);
      if (was === value) return { ok: true, changed: false, was, value, at: before.rows[id].at };
      if (isOwn(id)) {
        // Its own module does it, or says in its own words why not; nothing is written here.
        let r = null;
        try { r = await own[id].set(value, { device }); } catch (err) { return fail(507, codeOf(err), SET_WORDS.notSaved); }
        if (r?.ok !== true) return fail(Number.isInteger(r?.status) ? r.status : 507, typeof r?.code === 'string' ? r.code : 'refused', typeof r?.error === 'string' ? r.error : SET_WORDS.notSaved);
        if (read().rows[id].value !== value) return fail(507, 'not as asked', SET_WORDS.notSaved);
        return { ok: true, changed: true, was, value, at: Number.isFinite(r.at) ? r.at : now(), noted: true };
      }
      const at = now();
      const name = typeof by === 'string' && by !== '' ? oneLine(by, BY_MAX) : null;
      const entry = { value, at, ...(name === null || name.length > BY_MAX ? {} : { by: name }) };
      const store = readSwitchStore(path, { uid });
      if (id === DISCORD_ROW) {
        const no = await setDiscord(value);
        if (no) return no;
        // Who and when, for the page. The switch itself is the file above: a note that can't
        // be written costs only the "by" line.
        let noted = true;
        try { await save(store, id, entry); } catch (err) { noted = false; log(`switches: the Discord switch was set, but who and when could not be noted (${codeOf(err)})`); }
        return { ok: true, changed: true, was, value, at, noted };
      }
      try { await save(store, id, entry); } catch (err) { return fail(507, codeOf(err), SET_WORDS.notSaved); }
      // Proof it reads back as asked, before anyone is told.
      if (read().rows[id].value !== value) return fail(507, 'not as asked', SET_WORDS.notSaved);
      return { ok: true, changed: true, was, value, at, noted: true };
    });
  }

  return { read, get, set };
}

// ---- what a flip says ----

// What the Discord row changes, in one line each way (the page says the same before the tap).
export const DISCORD_CHANGES = Object.freeze({
  jarvisos: 'The feeds and alerts leave Discord and stay in JarvisOS. #jarvis stays.',
  both: 'The feeds and alerts go to Discord again, as well as JarvisOS.'
});

// The same for the `start` row, which changes nothing until the lead starts again.
export const START_CHANGES = Object.freeze({
  on: 'It counts from Jarvis\'s next start: he starts without Discord, and #jarvis goes quiet.',
  off: 'It counts from Jarvis\'s next start: he starts with Discord again.'
});

// The Feed's line for one flip: the device by its paired name, and the time on this server's clock.
export function switchLine({ id, was, value, device, at }) {
  const row = rowOf(id);
  if (row === null || !isValue(row, was) || !isValue(row, value)) return null;
  return `Switched with Face ID on ${device}, ${clockOf(at)}. ${row.name}: ${row.values[value]} (it was: ${row.values[was]}).${row.id === DISCORD_ROW ? ` ${DISCORD_CHANGES[value]}` : row.id === START_ROW ? ` ${START_CHANGES[value]}` : ''}`;
}

// The lead's line, for the maker of events to store (lib/events.mjs is the one module that
// stores an event; test/bundle-source.test.mjs). No word of the device's name (a label he
// typed): the kind of device and the first letters of its id. It says what it is not, as every
// in-process event does.
export function switchEventText({ id, was, value, kind, deviceId, at }) {
  const row = rowOf(id);
  if (row === null || !isValue(row, was) || !isValue(row, value)) return null;
  const which = kind === 'iPhone' || kind === 'iPad' || kind === 'Mac' ? `an approver ${kind}` : 'an approver device';
  const short = typeof deviceId === 'string' && /^[A-Za-z0-9_-]{6,}$/.test(deviceId) ? ` (id ${deviceId.slice(0, 6)})` : '';
  return `Switches: with Face ID on ${which}${short}, at ${clockOf(at)}, the owner set "${row.name}" to "${row.values[value]}" (row ${row.id}: ${was} to ${value}). ${row.id === START_ROW ? 'It counts from the lead\'s next start, and restarts nothing.' : 'It counts at once, with no restart.'} This is a record of a tap on a fixed list, no message of his: it approves nothing, answers nothing else and asks for nothing.`;
}
