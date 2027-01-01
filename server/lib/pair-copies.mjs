// Dated copies of the two pairing files, and the way back from a lost or damaged one (board b623495a).
//
// Since a lost devices.json or passkeys.json closes pairing (lib/pair-files.mjs), the owner's devices are
// shut out until both are put back, and nothing but a backup of the whole Mac had them. So the running
// server keeps a copy of the pair each time it really changes (a device paired, revoked or forgotten, an
// approver mark, a passkey), and at a start that finds another pair than the newest copy's. A write that
// only moves a last-seen time, a push subscription or a passkey's counter makes none.
//
// One copy is ONE file with both lists in it, so its two halves are always of one moment and it is there
// whole or not at all: written beside its name, fsynced, renamed, 0600 in a 0700 folder. It has a checksum,
// which tells damage, not forgery. The newest KEEP stay. Numbers, not times, give the order.
//
// WHERE: `pair-copies` in the state folder (~/.local/state/jarvis-os), not beside the originals. What loses
// those (a clean or a wipe of the untracked data folder) would take copies beside them too. The agents'
// sandbox lets nothing write in either place, but it may read this one, so a copy takes a fixed list of fields
// (DEVICE_COPY_FIELDS and PASSKEY_COPY_FIELDS, beside each store's own row): what a start needs for the same
// devices with the same rights, and nothing a row may come to hold later. A put-back can do without the rest:
// the push subscriptions (a page sends its own again when it opens), the "counted" mark, the login, the
// last-seen time. What is left opens nothing: a hash of each device's random token, and passkeys' public keys.
//
// A closed run (a pairing file at fault) has no good pair to copy. What its paired pages still do is revoke,
// so its change is kept as a PART: the devices alone, never put back, there to say who was taken off.
//
// THE WAY BACK is `bin/pair-copies`, at a terminal on the Mac, with the server stopped (it holds both lists
// in memory and would write them over). The server never puts a copy back, and no route or card does.
// The trap is a copy from before a removal: it would bring back a device, an approver mark or a passkey
// that the owner took off. `takenOffSince` looks for that in every later copy and in the files that are
// there now, and `putBack` then names each and wants BRING_BACK typed, not a yes.
import { chmod, link, lstat, mkdir, open, readdir, readFile, rename, unlink } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import { join } from 'node:path';
import { cleanName, copiedDevice, isDeviceRow, isPairedApprover } from './chat-devices.mjs';
import { copiedPasskey, isPasskeyRow } from './stepup.mjs';
import { revealHiddenChars } from './hidden-chars.mjs';
import { NTFY } from './ntfy-note.mjs';
import { codeOf, judgePairFiles, problemWords, readRows, readSeen, DEVICES_FILE, PASSKEYS_FILE, README_SECTION } from './pair-files.mjs';

export const COPIES_DIR = 'pair-copies';
export const KEEP = 10;
export const RETRY_MS = 5 * 60e3;
export const BRING_BACK = 'bring them back';
export const START_OVER = 'start with no device';
const NAME = /^pair-(\d{6,12})\.json$/;
const nameOf = n => `pair-${String(n).padStart(6, '0')}.json`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const active = rows => rows.filter(d => !d.revokedAt);

// ---- what a copy holds ----

const sumOf = (at, devices, passkeys) => createHash('sha256').update(JSON.stringify([at, devices, passkeys])).digest('hex');
// What makes two pairs the same: who is paired, who may allow, and with which passkey.
const sameness = (devices, passkeys) => JSON.stringify([
  devices.map(d => [d.id, d.tokenSha256, d.name, d.revokedAt ?? null, d.approver === true]),
  passkeys === null ? null : passkeys.map(c => [c.deviceId, c.credId, c.spki, c.rpId]).sort((a, b) => (a[1] < b[1] ? -1 : 1))
]);

// One copy's file as `{ n, state, at, devices, passkeys }`: 'whole', 'part' (no passkeys in it) or
// 'damaged' (not readable, cut short, changed, or nothing this writes), which says nothing else.
async function readCopy(dir, n) {
  try {
    const c = JSON.parse(await readFile(join(dir, nameOf(n)), 'utf8'));
    const good = c.v === 1 && Number.isSafeInteger(c.at) && Array.isArray(c.devices) && c.devices.length > 0 && c.devices.every(isDeviceRow)
      && (c.passkeys === null || (Array.isArray(c.passkeys) && c.passkeys.every(isPasskeyRow))) && c.sum === sumOf(c.at, c.devices, c.passkeys);
    if (good) return { n, state: c.passkeys === null ? 'part' : 'whole', at: c.at, devices: c.devices, passkeys: c.passkeys };
  } catch { /* damaged */ }
  return { n, state: 'damaged', at: null, devices: null, passkeys: null };
}
// Every copy, the newest first. No folder is no copy; a folder that can't be read throws.
export async function readCopies(dir) {
  let names;
  try { names = await readdir(dir); } catch (err) { if (err?.code === 'ENOENT') return []; throw err; }
  const ns = names.map(name => Number(NAME.exec(name)?.[1] ?? NaN)).filter(Number.isSafeInteger).sort((a, b) => b - a);
  return Promise.all(ns.map(n => readCopy(dir, n)));
}

const syncDir = async dir => { const h = await open(dir, 'r'); try { await h.sync(); } finally { await h.close(); } };
// A file written beside its name and on disk before anything points at it. Answers its path.
async function writeBeside(path, text) {
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  const h = await open(tmp, 'wx', 0o600);
  try { await h.writeFile(text); await h.sync(); } catch (err) { await unlink(tmp).catch(() => {}); throw err; } finally { await h.close(); }
  return tmp;
}

// ---- keeping them: the running server ----

// `pair()` gives `{ devices, passkeys }`, the stores' rows as they are in memory (their own `rows`): not the
// files, since one deleted under a running server would read as "no passkeys". `problems()` is the guard's:
// null before the start has judged the files (nothing is kept then), a list with something in it while closed.
// `changed()` is told of every write of either file and once after the start's judgement; it never throws.
// A copy that can't be kept is one log line and one page a spell, and is tried again every `retryMs`.
//
// Each time the pair is held against the newest copy as it is on disk. Only when that one doesn't read, and
// is the one this run wrote, is what was written taken for it: on a failing disk every later write would
// add the same pair again, and push the older copies out.
export function createPairCopies({
  dir, pair, problems, now = () => Date.now(), log = console.log, logError = console.error, page = async () => {},
  retryMs = RETRY_MS, setTimer = (fn, ms) => { setTimeout(fn, ms).unref?.(); }, sync = syncDir
}) {
  let written = null;    // the newest copy this run wrote: its number, and sameness of its devices and of the whole
  let unsynced = false;  // it has its name, and the folder that holds the name is not known to be on disk
  let asked = false;    // a run is queued and has not looked yet
  let failing = false, retry = false;
  let queue = Promise.resolve();

  async function keep() {
    // A store tells a write from inside it: a new passkey is in its memory a moment later.
    await new Promise(resolve => { setImmediate(resolve); });
    asked = false;
    const wrong = problems();
    if (wrong === null) return;
    const part = wrong.length > 0;
    const { devices: all, passkeys: keys } = pair();
    if (all.length === 0) return; // nobody was ever paired, or the list could not be read
    const devices = all.map(copiedDevice);
    // A passkey counts for a paired approver alone. Between the two writes of a revoke the other list
    // still has the device's passkey, which is no state to come back to.
    const passkeys = part ? null : keys.filter(c => isPairedApprover(devices, c.deviceId)).map(copiedPasskey);
    const same = { devices: sameness(devices, null), whole: part ? null : sameness(devices, passkeys) };
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (!(await lstat(dir)).isDirectory()) throw Object.assign(new Error('no folder'), { code: 'ENOTDIR' });
    await chmod(dir, 0o700);
    const copies = await readCopies(dir);
    const top = copies[0];
    const there = top && top.state !== 'damaged' ? { devices: sameness(top.devices, null), whole: top.state === 'whole' ? sameness(top.devices, top.passkeys) : null }
      : top && written?.n === top.n ? written : null;
    if (there !== null && (part ? there.devices === same.devices : there.whole === same.whole)) {
      if (unsynced) { await sync(dir); unsynced = false; }
      return;
    }
    const n = (top?.n ?? 0) + 1, at = now();
    const path = join(dir, nameOf(n));
    const tmp = await writeBeside(path, JSON.stringify({ v: 1, at, devices, passkeys, sum: sumOf(at, devices, passkeys) }));
    try { await rename(tmp, path); } catch (err) { await unlink(tmp).catch(() => {}); throw err; }
    written = { n, ...same };
    unsynced = true;
    await sync(dir);
    unsynced = false;
    log(`pairing: copy ${n} kept (${describe({ state: part ? 'part' : 'whole', devices, passkeys })})`);
    // The oldest go, but never the newest that can be put back, and what a stopped write left.
    const whole = part ? copies.find(c => c.state === 'whole')?.n : n;
    const gone = copies.slice(KEEP - 1).filter(c => c.n !== whole).map(c => nameOf(c.n));
    const left = (await readdir(dir)).filter(name => /^pair-\d+\.json\.tmp-/.test(name));
    for (const name of [...gone, ...left]) await unlink(join(dir, name)).catch(() => {});
  }

  async function attempt() {
    try {
      await keep();
      if (failing) log('pairing: the copies are kept again');
      failing = false;
    } catch (err) {
      asked = false;
      const code = codeOf(err);
      if (!failing) {
        failing = true;
        logError(`pairing: the pair could not be copied (${code}); tried again every ${Math.round(retryMs / 60e3)} minutes`);
        // Not waited for: a store's write waits for none of this.
        Promise.resolve().then(() => page(notKeptWords(code), NTFY.pairCopies)).catch(() => {});
      }
      if (!retry) { retry = true; setTimer(() => { retry = false; changed(); }, retryMs); }
    }
  }
  function changed() {
    if (!asked) { asked = true; queue = queue.then(attempt); }
    return queue;
  }
  return { changed };
}
export const notKeptWords = code => `JarvisOS could not copy its pairing files (${code}). Pairing works as it did, but if the files are lost now, the newest copy lacks the last change. It is tried again every ${RETRY_MS / 60e3} minutes. README: "${README_SECTION}".`;

// ---- the way back: bin/pair-copies ----

// "3 devices, 2 with Face ID": counts, never a name.
export function describe(c) {
  if (c.state === 'damaged') return 'damaged: it can\'t be put back';
  const devices = plural(active(c.devices).length, 'device');
  return c.state === 'part' ? `${devices}; kept while pairing was closed, without passkeys: it can't be put back`
    : `${devices}, ${c.passkeys.length} with Face ID`;
}

// What putting `copy` back would undo. `views` are the later states it is held against, each `{ devices,
// passkeys }` with null for "not known": a device, mark or passkey that any of them lacks was taken off since.
// A device that comes back is named once, not again for its mark and passkey.
export function takenOffSince(copy, views) {
  const devices = [], marks = [], passkeys = [];
  for (const d of active(copy.devices)) {
    const then = views.filter(v => v.devices !== null).map(v => active(v.devices).find(x => x.id === d.id));
    const key = copy.passkeys.find(c => c.deviceId === d.id);
    if (then.some(x => x === undefined)) devices.push(d);
    else if (d.approver === true && then.some(x => x.approver !== true)) marks.push(d);
    else if (key && views.some(v => v.passkeys !== null && !v.passkeys.some(c => c.credId === key.credId))) passkeys.push(d);
  }
  return { devices, marks, passkeys, any: devices.length + marks.length + passkeys.length > 0 };
}

// The pair as it is on file now. The passkeys speak only when a start would find nothing wrong: a list that
// was emptied by the very fault must not read as "all taken off".
async function pairNow(dataDir, note) {
  const quiet = { log: () => {}, waits: [] };
  const d = await readRows(join(dataDir, DEVICES_FILE), isDeviceRow, { empty: false, ...quiet });
  const p = await readRows(join(dataDir, PASSKEYS_FILE), isPasskeyRow, quiet);
  const counting = p.rows.filter(c => isPairedApprover(d.rows, c.deviceId));
  const verdict = judgePairFiles({ [DEVICES_FILE]: d, [PASSKEYS_FILE]: { ...p, count: counting.length } }, note);
  return { devices: d.state === 'read' ? d.rows : null, passkeys: d.state === 'read' && p.state === 'read' && !verdict.closed ? counting : null, verdict };
}
const viewsAfter = (copies, n, now) => [...copies.filter(c => c.n > n && c.state !== 'damaged'), now];
const damagedAfter = (copies, n) => copies.filter(c => c.n > n && c.state === 'damaged').map(c => c.n);

const when = at => new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
// The list, a line a copy. No name, id or key is in it.
export async function listCopies({ dir, dataDir, notePath }) {
  const copies = await readCopies(dir);
  const now = await pairNow(dataDir, await readSeen(notePath, undefined, { log: () => {}, waits: [] }));
  return copies.map(c => {
    const asks = c.state !== 'whole' ? '' : active(c.devices).length === 0 ? '; no device is paired in it: it asks first'
      : takenOffSince(c, viewsAfter(copies, c.n, now)).any || damagedAfter(copies, c.n).length > 0 ? '; from before something was taken off: it asks first' : '';
    return `${String(c.n).padStart(4)}  ${c.at === null ? 'no date' : when(c.at)}  ${describe(c)}${asks}`;
  });
}

// Whether a server may be running: 'no' only when nothing listens on its admin socket and its port.
// Anything else that goes wrong is 'unknown', which puts nothing back.
export async function serverRunning({ socketPath, port }) {
  const one = where => new Promise(resolve => {
    const s = connect(where);
    const end = answer => { s.destroy(); resolve(answer); };
    s.setTimeout(3000, () => end('unknown'));
    s.on('connect', () => end('yes'));
    s.on('error', err => end(err?.code === 'ENOENT' || err?.code === 'ECONNREFUSED' ? 'no' : 'unknown'));
  });
  const all = [await one({ path: socketPath }), await one({ host: '127.0.0.1', port })];
  return all.includes('yes') ? 'yes' : all.every(a => a === 'no') ? 'no' : 'unknown';
}

// Put copy `n` back. `ask(question)` gives what was typed at the terminal; `say(line)` shows a line.
// Answers whether it was put back. What was there stays beside it, as `<file>.before-<time>`.
// `files` are the two calls that move the pair, for a test that stops between them.
export async function putBack({ dir, dataDir, notePath, n, running, ask, say, now = () => Date.now(), files = { rename, link } }) {
  const up = async () => {
    const r = await running();
    if (r !== 'no') say(r === 'yes' ? 'The JarvisOS server is running. It holds the pairing in memory and would write over what is put back: stop it first.' : 'Whether the JarvisOS server is running can\'t be told from here, so nothing is put back.');
    return r !== 'no';
  };
  if (await up()) return false;
  const copies = await readCopies(dir);
  const copy = copies.find(c => c.n === n);
  if (!copy) { say(`There is no copy ${n}.`); return false; }
  if (copy.state !== 'whole') { say(`Copy ${n}: ${describe(copy)}. Nothing was changed.`); return false; }
  const note = await readSeen(notePath, undefined, { log: () => {}, waits: [] });
  const verdict = judgePairFiles({ [DEVICES_FILE]: { state: 'read' }, [PASSKEYS_FILE]: { state: 'read', count: copy.passkeys.length } }, note);
  if (verdict.closed) { say(`With copy ${n} pairing would still be closed: ${verdict.problems.map(problemWords).join('; ')}. Nothing was changed.`); return false; }

  const there = await pairNow(dataDir, note);
  const back = takenOffSince(copy, viewsAfter(copies, n, there));
  const damaged = damagedAfter(copies, n);
  say(`Copy ${n}, ${when(copy.at)}: ${describe(copy)}.`);
  say(`It goes to ${dataDir}.`);
  const latest = viewsAfter(copies, n, there).filter(v => v.devices !== null).at(there.devices === null ? 0 : -1);
  const newer = latest ? active(latest.devices).filter(d => !active(copy.devices).some(x => x.id === d.id)).length : 0;
  if (newer > 0) say(`${plural(newer, 'device')} paired since ${newer === 1 ? 'is' : 'are'} not in it and would have to pair again.`);
  // The start's sweep (lib/shortcut-keys.mjs) takes them for good: a later put-back does not bring them back.
  say('Shortcut keys made by a device that is not paired in it end at the next start, and have to be made again.');
  if (!there.verdict.closed && there.devices !== null) say('The two files that are there now are in order: pairing is not closed over them.');
  // Names only here: whoever decides has to know which device it is.
  const named = d => `${revealHiddenChars(cleanName(d.name) || 'a device with no name')}${Number.isFinite(d.createdAt) ? `, paired ${when(d.createdAt)}` : ''}`;
  let wanted = 'yes';
  if (active(copy.devices).length === 0) {
    // It has nothing to bring back, so the other question does not come up.
    wanted = START_OVER;
    say('');
    say('CAREFUL: no device is paired in this copy. After the next start every phone and tablet has to pair again, and this Mac would approve the first pairing code by itself: whoever can run a command here could pair a device.');
  } else if (back.any || damaged.length > 0) {
    wanted = BRING_BACK;
    say('');
    say('CAREFUL: this copy is from before something was taken off. Putting it back undoes that:');
    for (const d of back.devices) say(`  this device would be paired again${d.approver === true ? ' and could allow again' : ''}: ${named(d)}`);
    for (const d of back.marks) say(`  this device could allow again: ${named(d)}`);
    for (const d of back.passkeys) say(`  an old Face ID passkey would count again: ${named(d)}`);
    if (damaged.length > 0) say(`  ${damaged.length === 1 ? `copy ${damaged[0]}, a later one, is` : `copies ${damaged.join(', ')}, later ones, are`} damaged, so more may have been taken off than can be told`);
    say('A lost or sold device must not come back. A later copy in the list may not ask this.');
  } else say('Nothing was taken off since it was kept, as far as the later copies and the files that are there can tell.');
  say('');
  if ((await ask(`Type "${wanted}" to put it back (anything else stops): `)).trim().toLowerCase() !== wanted) { say('Stopped. Nothing was changed.'); return false; }
  if (await up()) return false;

  // What the copy leaves out is taken from the row that is there, if it is the same device's.
  const devices = copy.devices.map(d => {
    const x = (there.devices ?? []).find(r => r.id === d.id && r.tokenSha256 === d.tokenSha256 && !r.revokedAt && !d.revokedAt);
    return x ? { ...d, login: x.login ?? null, lastSeenAt: x.lastSeenAt ?? null, push: x.push ?? null, counted: x.counted === true } : d;
  });
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const [devicesAt, passkeysAt] = [DEVICES_FILE, PASSKEYS_FILE].map(file => join(dataDir, file));
  const tmps = [], aside = [];
  const stamp = new Date(now()).toISOString().replace(/[:.]/g, '');
  const keepOld = async (move, path) => { try { await move(path, `${path}.before-${stamp}`); aside.push(path); } catch (err) { if (err?.code !== 'ENOENT') throw err; } };
  try {
    for (const [path, rows] of [[devicesAt, devices], [passkeysAt, copy.passkeys]]) tmps.push(await writeBeside(path, JSON.stringify(rows, null, 2)));
    // The devices go first and come last. A stop in between then leaves passkeys with no device list, which
    // closes pairing by itself, without the note (judgePairFiles); two files missing would read as a new
    // install without it. So the old passkeys get a second name and stay until the new ones take their
    // place. And no list of devices ever stands beside the other pair's passkeys, from which a start would
    // take passkeys out for good.
    await keepOld(files.rename, devicesAt);
    await keepOld(files.link, passkeysAt);
    await files.rename(tmps[1], passkeysAt);
    await files.rename(tmps[0], devicesAt);
    await syncDir(dataDir);
  } catch (err) {
    for (const tmp of tmps) await unlink(tmp).catch(() => {});
    say(`It could not be put back (${codeOf(err)}). ${aside.length > 0 ? `The files that were there are in ${dataDir}, named .before-${stamp}. ` : ''}Run this again before the server starts.`);
    return false;
  }
  const after = await pairNow(dataDir, note);
  if (after.verdict.closed) { say(`It was written, but pairing would still be closed: ${after.verdict.problems.map(problemWords).join('; ')}.`); return false; }
  say(`Copy ${n} is back.${aside.length > 0 ? ` What was there is beside it, named .before-${stamp}.` : ''}`);
  say(await running() === 'no' ? 'Start the JarvisOS server now: its pairing line in the log says how many devices are paired.' : 'The JarvisOS server came up meanwhile and may not have read it: stop it and run this again.');
  return true;
}
