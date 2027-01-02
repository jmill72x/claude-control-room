// The fire drill's dark time ("single pane" build 33; NEXT §191; lib/drill.mjs starts one).
//
// A drill is this server gone for eight minutes, as a real outage looks from outside: no
// port, no socket, no push, nothing sent. The server writes a marker and exits; launchd
// starts it again; and the new process, before it does anything else (lib/drill-first.mjs is
// server.mjs's first import), reads the marker and waits here until the time is up. The wait
// is a plain sleep with nothing else loaded to run: no timer, no listener, no store. Then it
// removes the marker and the server starts as after any restart.
//
// What must hold, whatever else goes wrong: it always comes back.
//
// - The end is in the marker (`until`), and no marker is believed for longer than
//   MAX_DARK_MS from its own start (`from`): one that says more is not a marker.
// - Two clocks, and the shorter wins. The wall clock ends it at `until`. The clock that only
//   runs forward (the time since the Mac started, the same in every process) ends it when
//   `until - from` has passed since the marker was written (`mono`). So a wall clock set back
//   can't stretch it, in this process or in one started after a kill; set ahead, it ends early.
// - This process never waits longer than what it found left at its first look, by the forward
//   clock, whatever it reads later.
// - The Mac restarted while it was dark (the forward clock reads less than the marker's): the
//   drill is over, and the server starts at once.
// - Anything that is not exactly a marker of ours is no drill: a link, a folder, a FIFO, a
//   file of another user's or one others may write, one too long, not JSON, of another
//   shape or version, from the future, already over. It is removed when it can be (never
//   through a link) and a line in the log says which; the server starts.
// - The marker gone or changed while it waits (looked at every LOOK_MS) ends the wait: the
//   way to end a drill early from the Mac is to remove the file.
// - Nothing here may stop the start: every failure in this file ends in "not dark".
//
// Only Node's own modules are imported, so nothing of this server runs before the look.
import { lstatSync, openSync, fstatSync, readSync, closeSync, unlinkSync, writeFileSync, renameSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DRILL_MARKER = 'fire-drill.json';
export const VERSION = 1;
// How long a drill is dark, and the most any marker is believed for.
export const DARK_MS = 8 * 60e3;
export const MAX_DARK_MS = 10 * 60e3;
export const MARKER_MAX_BYTES = 512;
// A marker may start this far ahead of the wall clock (it is written by this same Mac a
// moment before it is read); further ahead, the clock was set back and it is no marker.
export const SKEW_MS = 5e3;
export const LOOK_MS = 1e3;
const ID = /^[0-9a-f]{16}$/;
const KEYS = ['from', 'id', 'mono', 'until', 'v'];

export const markerPath = (home = homedir()) => join(home, '.local', 'state', 'jarvis-os', DRILL_MARKER);
// Milliseconds since the Mac started: one clock for every process, and it never goes back.
export const monoNow = () => Number(process.hrtime.bigint() / 1000000n);
const sleepFor = ms => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const whole = v => Number.isSafeInteger(v) && v >= 0;

// A marker, exactly: { v, id, from, until, mono }. Null for anything else.
export function checkMarker(m) {
  if (m === null || typeof m !== 'object' || Array.isArray(m)) return null;
  if (Object.keys(m).sort().join() !== KEYS.join()) return null;
  if (m.v !== VERSION || typeof m.id !== 'string' || !ID.test(m.id)) return null;
  if (!whole(m.from) || !whole(m.until) || !whole(m.mono)) return null;
  return { v: VERSION, id: m.id, from: m.from, until: m.until, mono: m.mono };
}

// How long a marker still holds, by both clocks: { left } in ms (over 0: dark), and `why`
// when it holds nothing.
export function darkLeft(marker, wall, mono) {
  const length = marker.until - marker.from;
  if (!(length > 0) || length > MAX_DARK_MS) return { left: 0, why: 'too-long' };
  if (wall < marker.from - SKEW_MS) return { left: 0, why: 'future' };
  if (wall >= marker.until) return { left: 0, why: 'over' };
  if (mono < marker.mono) return { left: 0, why: 'restarted' };
  const forward = length - (mono - marker.mono);
  if (!(forward > 0)) return { left: 0, why: 'over' };
  return { left: Math.min(marker.until - wall, forward, MAX_DARK_MS), why: null };
}

// What is at the marker's place: { state: 'none' }, { state: 'odd', why } or
// { state: 'ok', marker }. Never follows a link, never waits on a FIFO.
export function readMarker(path, { fs = { lstatSync, openSync, fstatSync, readSync, closeSync }, uid = process.getuid?.() ?? null } = {}) {
  let st;
  try { st = fs.lstatSync(path); } catch (err) { return err?.code === 'ENOENT' ? { state: 'none' } : { state: 'odd', why: `unreadable (${err?.code ?? 'error'})` }; }
  if (st.isSymbolicLink()) return { state: 'odd', why: 'a link' };
  if (!st.isFile()) return { state: 'odd', why: 'not a file' };
  if (uid !== null && st.uid !== uid) return { state: 'odd', why: "another user's file" };
  if ((st.mode & 0o022) !== 0) return { state: 'odd', why: 'a file others may write' };
  if (st.size > MARKER_MAX_BYTES) return { state: 'odd', why: 'too long' };
  let fd = null;
  try {
    fd = fs.openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const now = fs.fstatSync(fd);
    if (!now.isFile() || now.size > MARKER_MAX_BYTES) return { state: 'odd', why: 'not a file' };
    const buf = Buffer.alloc(MARKER_MAX_BYTES + 1);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    if (n > MARKER_MAX_BYTES) return { state: 'odd', why: 'too long' };
    let value = null;
    try { value = JSON.parse(buf.subarray(0, n).toString('utf8')); } catch { return { state: 'odd', why: 'broken' }; }
    const marker = checkMarker(value);
    return marker === null ? { state: 'odd', why: 'broken' } : { state: 'ok', marker };
  } catch (err) {
    return { state: 'odd', why: `unreadable (${err?.code ?? 'error'})` };
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch { /* nothing to do */ }
  }
}

// The marker, written whole or not at all: a temp file of this user's alone, then a rename.
// Throws when it can't be written (a full disk: no marker, so no drill).
export function writeMarker(path, marker, { fs = { writeFileSync, renameSync, unlinkSync }, pid = process.pid } = {}) {
  const m = checkMarker(marker);
  if (m === null || darkLeft(m, m.from, m.mono).why !== null) throw new Error('not a marker');
  const tmp = `${path}.tmp-${pid}`;
  try { fs.unlinkSync(tmp); } catch { /* none there */ }
  try {
    fs.writeFileSync(tmp, JSON.stringify(m), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, path);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* none there */ }
    throw err;
  }
  return m;
}

const WHY = Object.freeze({
  'too-long': 'it asks for more than the 10 minutes a drill may take',
  future: 'it starts in the future, so the clock was set back',
  over: 'its time is over',
  restarted: 'the Mac restarted since it was written'
});
const clock = ms => new Date(ms).toISOString();

// The look, and the wait when there is one. Answers what it did, for lib/drill.mjs:
//   { held: false, found: 'none' }                      no marker
//   { held: false, found: 'odd' | 'spent', why, removed, id? }   one that is no drill now
//   { held: true, id, from, until, heldFrom, wokeAt, waited, dark, ended }  it was dark until now
// `dark` (also of a spent one): how long since the marker was written, by the clock that only runs
// forward, so over every process that waited. Below 0 when the Mac restarted since.
// `ended`: 'time', 'gone' (the marker went or changed) or 'clock' (the wall clock passed its end).
export function holdDark({ path, wall = Date.now, mono = monoNow, sleep = sleepFor, fs = undefined, uid = undefined, remove = unlinkSync, log = line => console.log(`${clock(Date.now())} ${line}`) } = {}) {
  const read = () => readMarker(path, { ...(fs ? { fs } : {}), ...(uid === undefined ? {} : { uid }) });
  // Unlink never follows a link and can't remove a folder; one that stays is said, and is
  // judged again, as no drill, at every later start.
  const drop = () => { try { remove(path); return true; } catch (err) { return err?.code === 'ENOENT'; } };
  try {
    const first = read();
    if (first.state === 'none') return { held: false, found: 'none' };
    if (first.state === 'odd') {
      const removed = drop();
      log(`drill: what is at the marker's place is no drill (${first.why}); ${removed ? 'removed' : 'it could not be removed and is ignored at every start'}. Starting now.`);
      return { held: false, found: 'odd', why: first.why, removed };
    }
    const { marker } = first;
    const start = darkLeft(marker, wall(), mono());
    if (start.why !== null) {
      const removed = drop();
      log(`drill: the marker of drill ${marker.id} holds nothing (${WHY[start.why]}); ${removed ? 'removed' : 'it could not be removed and is ignored at every start'}. Starting now.`);
      return { held: false, found: 'spent', why: start.why, removed, id: marker.id, from: marker.from, until: marker.until, dark: mono() - marker.mono };
    }
    const heldFrom = wall();
    const began = mono();
    // The most this process waits, fixed now, by the clock that only runs forward.
    const deadline = began + start.left;
    // "until" is this wait's own end, which a clock that was set makes earlier than the marker's.
    log(`drill: dark for ${Math.ceil(start.left / 1000)} s more (fire drill ${marker.id}, until ${clock(heldFrom + start.left)}): no port, no socket and nothing sent until then. Removing ${path} ends it early.`);
    let ended = 'time';
    for (;;) {
      const left = deadline - mono();
      if (!(left > 0)) break;
      sleep(Math.min(LOOK_MS, left));
      if (!(deadline - mono() > 0)) break;
      const again = read();
      if (again.state !== 'ok' || again.marker.id !== marker.id) { ended = 'gone'; break; }
      if (darkLeft(marker, wall(), mono()).why !== null) { ended = 'clock'; break; }
    }
    const removed = drop();
    const wokeAt = wall();
    log(`drill: the dark time of drill ${marker.id} is over (${ended === 'time' ? 'its time is up' : ended === 'gone' ? 'the marker was removed' : 'the clock passed its end'}); ${removed ? 'marker removed' : 'the marker could not be removed, and is ignored from now on'}. Starting now.`);
    return { held: true, id: marker.id, from: marker.from, until: marker.until, heldFrom, wokeAt, waited: mono() - began, dark: mono() - marker.mono, ended, removed };
  } catch (err) {
    // A look or a wait that failed is no drill: the marker goes, so it holds nothing later either.
    let removed = false;
    try { removed = drop(); } catch { removed = false; }
    try { log(`drill: the look at the marker failed (${err?.code ?? err?.name ?? 'error'}); not dark. Starting now.`); } catch { /* the start matters more */ }
    return { held: false, found: 'odd', why: 'failed', removed };
  }
}
