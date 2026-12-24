// What the pinned release script says, read and checked ("Release from the phone", build 34;
// NEXT §198): the offer file, the one JSON line of `release --card`, and its state file.
// Nothing here starts anything, and nothing is worked out that the script did not say: whether
// a release moved (`moved`), whether it needs someone at the machine (`needs_mini`) and the
// hash Face ID is bound to (`bound`) are the script's own fields, taken as they stand or not
// at all. lib/release-run.mjs decides what follows.
import { openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { oneLine } from './chat-events.mjs';

export const RECORD_VERSION = 1;
export const OFFER_BYTES = 41;
export const STATE_MAX_BYTES = 64 * 1024;
export const CARD_MAX_BYTES = 64 * 1024;
export const TITLES_MAX = 12;
export const TITLE_MAX = 140;
export const STEPS = Object.freeze(['lock', 'checks', 'tests', 'chat', 'instructions', 'test-start', 'final', 'end']);
export const ENDINGS = Object.freeze(['ready', 'in-place-untested', 'in-place-failed', 'stopped']);
// What the script may name as not quiet. Any other word it uses is `other`: never read as quiet.
export const QUIET_NAMES = Object.freeze(['release-pin', 'jarvis-start', 'landing', 'load', 'clock']);
// Everything the card shows that decides something: the fields `bound` covers.
export const BOUND_KEYS = Object.freeze(['v', 'commit', 'tree', 'chat', 'was', 'finishing', 'verdict', 'counts', 'report', 'report_sha256', 'changes', 'titles', 'chat_changes', 'instructions_change', 'restart_needed']);

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const RUN = /^[0-9a-f]{16}$/;
const CODE = /^[a-z][a-z-]{0,31}$/;
const COUNTS = /^(\d{1,4})C\/(\d{1,4})H\/(\d{1,4})M\/(\d{1,4})L$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isBool = v => v === true || v === false;
const isCount = v => Number.isSafeInteger(v) && v >= 0;
const countOrNull = v => v === null || isCount(v);
const text = (v, max) => typeof v === 'string' && v.length <= max;
export const isCommit = v => typeof v === 'string' && HEX40.test(v);
export const isBound = v => typeof v === 'string' && HEX64.test(v);

// A small file of this user's, whole, at once: `{ raw, mtimeMs }`, or 'missing' or
// 'unreadable'. Never through a link, never one that waits, only a regular file with one name
// that nobody else can write. It is read at each question, so no answer is an old one.
export function readSmall(path, { uid = process.getuid(), max, onlyMine = false } = {}) {
  let fd;
  try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch (err) { return err?.code === 'ENOENT' ? 'missing' : 'unreadable'; }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.uid !== uid || st.nlink !== 1 || (st.mode & (onlyMine ? 0o177 : 0o022)) !== 0 || st.size > max) return 'unreadable';
    const buf = Buffer.alloc(max + 1);
    let got = 0;
    while (got < buf.length) {
      const n = readSync(fd, buf, got, buf.length - got, got);
      if (n === 0) break;
      got += n;
    }
    return got > max ? 'unreadable' : { raw: buf.toString('utf8', 0, got), mtimeMs: st.mtimeMs };
  } catch { return 'unreadable'; } finally { try { closeSync(fd); } catch { /* nothing to do */ } }
}

// The offer: `{ commit, at }`, or null for anything that is not exactly one.
export function readOffer(path, opts = {}) {
  const f = readSmall(path, { ...opts, max: OFFER_BYTES, onlyMine: true });
  if (typeof f === 'string' || f.raw.length !== OFFER_BYTES || f.raw[OFFER_BYTES - 1] !== '\n') return null;
  const commit = f.raw.slice(0, -1);
  return HEX40.test(commit) ? { commit, at: f.mtimeMs } : null;
}

// Where a stop left the release, as both records must say it: `moved` true, false, or null for
// "can't tell", and `needs_mini`. A record without them is not one this server can go by.
const saysWhere = r => (isBool(r.moved) || r.moved === null) && isBool(r.needs_mini);
const quietOf = v => (Array.isArray(v) ? [...new Set(v.map(q => (QUIET_NAMES.includes(q) ? q : 'other')))] : null);

// The one line of `--card COMMIT`, with its exit code. Three answers:
//   { kind: 'card', card }                       exit 0, and every field is as the contract says
//   { kind: 'no', code, detail, moved, mini, quiet }  exit 1: no card, and why
//   { kind: 'none' }                             anything else: the script said nothing usable
// `quiet` is what the script finds not quiet, the same names at both exits: only an empty list is
// quiet, and `unknown`, or any word not on the list here, is `other`. At exit 1 it is null when
// the record has none (a script from before it had one); one that is no list is no record.
// The titles are kept as they came (the page gets
// them with a hidden character made visible: shownTitles).
export function parseCard(stdout, exit, commit) {
  const lines = String(stdout ?? '').split('\n').filter(l => l.trim() !== '');
  if (lines.length !== 1 || (exit !== 0 && exit !== 1)) return { kind: 'none' };
  let r;
  try { r = JSON.parse(lines[0]); } catch { return { kind: 'none' }; }
  if (!isObject(r) || r.v !== RECORD_VERSION || r.commit !== commit) return { kind: 'none' };
  if (exit === 1) {
    if (typeof r.stopped !== 'string' || !CODE.test(r.stopped) || !saysWhere(r) || (r.quiet !== undefined && !Array.isArray(r.quiet))) return { kind: 'none' };
    return { kind: 'no', code: r.stopped, detail: text(r.detail, 4000) ? r.detail : '', moved: r.moved, mini: r.needs_mini, quiet: quietOf(r.quiet) };
  }
  const counts = typeof r.counts === 'string' ? COUNTS.exec(r.counts) : null;
  const whole = isCommit(r.commit) && isCommit(r.tree) && isCommit(r.was) && isBound(r.chat) && isBound(r.bound) && isBound(r.report_sha256)
    && r.was !== r.commit && isBool(r.finishing) && r.verdict === 'GO' && counts !== null && Number(counts[1]) === 0 && Number(counts[2]) === 0
    && text(r.report, 400) && r.report !== '' && isCount(r.changes) && r.changes > 0
    && Array.isArray(r.titles) && r.titles.length > 0 && r.titles.length <= Math.min(TITLES_MAX, r.changes) && r.titles.every(t => text(t, TITLE_MAX * 2) && [...t].length <= TITLE_MAX)
    && isBool(r.chat_changes) && isBool(r.instructions_change) && isBool(r.restart_needed)
    && (r.running === '' || isCommit(r.running)) && countOrNull(r.tests_seconds) && countOrNull(r.last_pin_hours) && Array.isArray(r.quiet)
    && r.moved === r.finishing && r.needs_mini === false && isBool(r.complete);
  if (!whole) return { kind: 'none' };
  const card = Object.fromEntries([...BOUND_KEYS, 'bound', 'tests_seconds', 'last_pin_hours'].map(k => [k, r[k]]));
  return { kind: 'card', card: { ...card, quiet: quietOf(r.quiet), complete: r.complete } };
}

export const shownTitles = card => card.titles.map(t => oneLine(t, 600));

// Whether two cards say the same in every field the tap is for. Beside `bound`, never in its place.
export const sameCard = (a, b) => a !== null && b !== null && a.bound === b.bound && BOUND_KEYS.every(k => JSON.stringify(a[k]) === JSON.stringify(b[k]));

// The state file: `{ kind: 'none' }` (no file), `{ kind: 'unreadable' }` (there, and it says
// nothing usable: never read as "nothing runs"), or `{ kind: 'state', state }`. Times are ms.
export function readState(path, opts = {}) {
  const f = readSmall(path, { ...opts, max: STATE_MAX_BYTES });
  if (f === 'missing') return { kind: 'none' };
  if (f === 'unreadable') return { kind: 'unreadable' };
  let s;
  try { s = JSON.parse(f.raw); } catch { return { kind: 'unreadable' }; }
  const whole = isObject(s) && s.v === RECORD_VERSION && typeof s.run === 'string' && RUN.test(s.run) && Number.isSafeInteger(s.pid) && s.pid > 1
    && Number.isFinite(s.started) && Number.isFinite(s.updated) && isCommit(s.commit) && STEPS.includes(s.step)
    && (s.ending === null || ENDINGS.includes(s.ending)) && Number.isFinite(s.step_at) && saysWhere(s)
    && (s.child === null || (isObject(s.child) && Number.isSafeInteger(s.child.pid) && s.child.pid > 1 && Number.isFinite(s.child.started)));
  if (!whole) return { kind: 'unreadable' };
  return {
    kind: 'state',
    state: {
      run: s.run, pid: s.pid, started: s.started * 1000, updated: s.updated * 1000, commit: s.commit, step: s.step, stepAt: s.step_at * 1000, ending: s.ending,
      // The program the script waits for now: it may outlive the script.
      child: s.child === null ? null : { pid: s.child.pid, started: s.child.started * 1000 },
      code: typeof s.code === 'string' && CODE.test(s.code) ? s.code : '',
      finishing: s.finishing === true, restartNeeded: isBool(s.restart_needed) ? s.restart_needed : null,
      moved: s.moved, mini: s.needs_mini
    }
  };
}

// The commit the release folder stands on now, from its own HEAD, or null when that can't be
// read. Only ever used to take back a "ready", never to say that something moved.
export function pinnedCommit(folder, opts = {}) {
  const link = readSmall(join(folder, '.git'), { ...opts, max: 4096 });
  if (typeof link === 'string') return null;
  const m = /^gitdir: ([^\n]+)\n?$/.exec(link.raw);
  if (!m) return null;
  const head = readSmall(join(resolve(dirname(join(folder, '.git')), m[1]), 'HEAD'), { ...opts, max: 4096 });
  if (typeof head === 'string') return null;
  const commit = head.raw.trim();
  return HEX40.test(commit) ? commit : null;
}
