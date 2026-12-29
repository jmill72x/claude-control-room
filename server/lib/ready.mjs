// "Always something ready" (single-pane build 46; NEXT §207): the list of builds that are ready to
// start. The lead's program keeps it on the ingest socket; the page shows it under Up next, with
// "Yes, build it" and "Not now" on the entries that wait on the owner; and the idle wake-up's event
// names the first that can start (lib/proactive-text.mjs). This server lists, checks and tells. It
// starts nothing: a start is the lead's, inside the gates he starts any run by.
//
// What holds:
// - It is told on the ingest socket alone (routes.mjs, READY_ROUTE): { do: 'add', id, repo, state,
//   worktree, design } with an optional `after`, { do: 'drop', id } or { do: 'list' }. Fixed fields
//   and no text of anyone's: a board item's id, a repo this server lists (config's `toPush.repos`),
//   a state of three, and two names of letters, digits, dots and dashes. At most READY_MAX entries.
//   The same call again changes nothing, so a caller may repeat one it got no answer to.
// - An add is taken only for an item that is open on the board as this server reads it then. A
//   board that can't be read takes none.
// - The owner's yes is his tap and nothing else. Nothing on the socket can set it, and no field of
//   a call is read as one. An entry the list calls `needs-yes` counts as ready only after his tap
//   on a paired device that may approve (lib/ready-routes.mjs). The list may still say `ready` of an
//   entry that waited on him: the entry then says so (`lifted`, and whether he had said Not now),
//   through a replace, a hold or a drop and a new add alike, and the page shows it as the list's
//   doing. His yes stays with an entry only while its repo, worktree and design file are the ones he
//   saw, and the file is the one that was listed: a SHA-256 of it is kept at the add (`sha`; a
//   capped read that follows no link) and looked at again for the page, at his tap, as the tap goes
//   and for the wake-up. A file that reads otherwise is said as `changed`, is not offered, and takes
//   no yes; a new add takes the new file and ends a yes that was for the old one.
// - His Not now stays with the item until he says yes: through any change of the entry, a hold, a
//   drop and a new add. An entry the list then calls `ready` is shown as that and is not offered.
// - A tap is for the entry he saw (`key`, new with every change). It waits UNDO_MS on this server
//   before anything goes: Undo in that time sends nothing. Then it is his own message in fixed words
//   (lib/ready-note.mjs), and a yes is noted on the entry. One that could not go within TAP_KEEP_MS
//   is dropped, and the entry waits on him as before. A yes says that a build may start. It never
//   approves a commit, a landing, a restart, a card or a release.
// - What the wake-up may name (`forEvent`): entries that count as ready, whose item is open and
//   asks nothing of him on a board read at that moment, whose design file is the one listed and
//   whose `after` item is done; never one he said Not now to; the first of each repo, EVENT_MAX at
//   most, in the list's order. A worktree's name is given only when its folder is there, and one the
//   list made ready after it waited on him says so. A board that can't be read names none.
// - An entry goes when its item is done, when its caller drops it, or KEEP_MS after it last
//   changed; the page says which for a day (`gone`).
// - The notification (fixed words by the count, its row in Switches): once when the builds that
//   could start fall under LOW_UNDER after there were that many, and stay there SETTLE_MS; never
//   from 22:00 to 07:00 (it waits for the morning), DAY_MAX a day.
// - The file (server/data/ready.json, 0600, through lib/sent-store.mjs) is small and capped. One
//   that can't be read never stops the server: it is set aside, and what read whole stands.
import { createHash, randomBytes } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { lstat as fsLstat, open as fsOpen } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { createLineCap } from './line-cap.mjs';
import { DESIGN_NAME, READY_MAX, WORKTREE_NAME, PLAN_SAY, isDesign, isItem, isRepo, isWorktree, noRef, noSay, planRef, yesRef, yesSay } from './ready-note.mjs';

const MIN = 60e3, DAY = 24 * 60 * MIN;
export { READY_MAX };
export const READY_ROUTE = '/api/ingest/ready';
export const READY_BODY_MAX = 512;
export const READY_FILE_MAX_BYTES = 24 * 1024;
export const STATES = Object.freeze(['ready', 'needs-yes', 'blocked']);
export const KEEP_MS = 14 * DAY;
export const UNDO_MS = 10e3;
export const TAP_KEEP_MS = 5 * MIN;
export const EVENT_MAX = 3;
export const LOW_UNDER = 2;
export const SETTLE_MS = 10 * MIN;
export const DAY_MAX = 3;
export const PLAN_GAP_MS = 60 * MIN;
export const GONE_MAX = 5;
export const GONE_KEEP_MS = DAY;
export const BOARD_FRESH_MS = 15e3;
export const PASS_MS = 15e3;
export const FIRST_LOOK_MS = 25e3;
export const LOG_MAX = 30;
// A design file is read whole to be told from another: up to this size. A larger one can't be
// checked, so it is not offered.
export const DESIGN_MAX_BYTES = 2 * 1024 * 1024;
// Items that left the list while they owed him a yes are remembered (`waited`): the last READY_MAX
// of them, and every one he said Not now to, which no other item can push out (NO_KEEP_MAX of
// those at most: past it a drop is refused).
export const NO_KEEP_MAX = 40;
export const heldLine = (counts, windowMs) => {
  const total = Object.values(counts).reduce((a, n) => a + n, 0);
  return `ready: ${total} more ${total === 1 ? 'call' : 'calls'} in the last ${Math.round(windowMs / MIN)} minutes, past the ${LOG_MAX} lines logged one by one (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')})`;
};
export const lowWords = n => (n === 0 ? 'No build is ready to start' : 'Only 1 build is ready to start');
const VERSION = 1;
const KEY = /^[0-9a-f]{16}$/;
const SHA = /^[0-9a-f]{64}$/;
const DAY_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const GONE_WHYS = Object.freeze(['done', 'old']);
const DEVICE_MAX = 40;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => Number.isSafeInteger(v) && v > 0 && !Number.isNaN(new Date(v).getTime());
const timeOrNull = v => v === null || time(v);
const pad = n => String(n).padStart(2, '0');
const dayOf = at => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const errorOf = err => err?.code ?? err?.name ?? 'error';
const newKey = () => randomBytes(8).toString('hex');

// The two folders the names of a call are looked up in: these, under the home folder, unless config.json
// (gitignored) names others:
//
//   "ready": { "worktrees": "/absolute/path/to/worktrees", "designs": "/absolute/path/to/designs" }
//
// They are never on the page and nothing from it names one. With `"enabled": false` in the block, or
// with a folder in it that is no absolute path, the list can't be turned on. With neither, it is on
// only while its row in Switches is (ROW, asked at each use; it starts off): else its route on the
// ingest socket answers 503, the page shows nothing of it and the wake-up names nothing.
export const ROW = 'builds';
export const defaultFolders = (home = homedir()) => ({ worktrees: join(home, 'Projects', '.worktrees'), designs: join(home, '.local', 'state', 'jarvis', 'designs') });
export function readReadyConfig(config, home = homedir()) {
  const raw = config?.ready;
  const off = (state, problems = []) => ({ on: false, state, worktrees: null, designs: null, problems });
  if (raw === undefined) return { on: true, state: 'default', ...defaultFolders(home), problems: [] };
  if (!isObject(raw)) return off('bad', ['ready is not an object; the ready list is off']);
  if (raw.enabled === false) return off('off');
  const problems = ['worktrees', 'designs'].filter(k => !(typeof raw[k] === 'string' && isAbsolute(raw[k]))).map(k => `ready.${k} must be an absolute path; the ready list is off`);
  if (problems.length > 0) return off('bad', problems);
  return { on: true, state: 'on', worktrees: resolve(raw.worktrees), designs: resolve(raw.designs), problems: [] };
}

export const BODY_SHAPE ='the body must be { do: "add", id, repo, state, worktree, design } with an optional after, { do: "drop", id } or { do: "list" }';
// The call's body, checked: { ok, value } or { ok: false, error }, in words that repeat nothing of it.
export function checkReady(body) {
  const bad = error => ({ ok: false, error });
  if (!isObject(body)) return bad(BODY_SHAPE);
  const keys = Object.keys(body).sort().join();
  if (keys === 'do' && body.do === 'list') return { ok: true, value: { do: 'list' } };
  if (keys === 'do,id' && body.do === 'drop') return isItem(body.id) ? { ok: true, value: { do: 'drop', id: body.id } } : bad('id must be a board item\'s id');
  if (body.do !== 'add' || (keys !== 'design,do,id,repo,state,worktree' && keys !== 'after,design,do,id,repo,state,worktree')) return bad(BODY_SHAPE);
  if (!isItem(body.id)) return bad('id must be a board item\'s id');
  if (!isRepo(body.repo)) return bad('repo must be the name of a repo this server lists');
  if (typeof body.state !== 'string' || !STATES.includes(body.state)) return bad(`state must be one of ${STATES.join(', ')}`);
  if (!isWorktree(body.worktree)) return bad('worktree must be a folder\'s name of letters, digits, dots and dashes, 40 at most');
  if (!isDesign(body.design)) return bad('design must be a file\'s name of letters, digits, dots and dashes, 60 at most');
  const after = body.after ?? null;
  if (after !== null && (!isItem(after) || after === body.id)) return bad('after must be another board item\'s id');
  return { ok: true, value: { do: 'add', id: body.id, repo: body.repo, state: body.state, after, worktree: body.worktree, design: body.design } };
}

// ---- the file's parts, each checked; null for one that is not whole ----

const noteOf = (v, more = () => true) => (v === null ? null : isObject(v) && time(v.at) && more(v) ? v : undefined);
function entryOf(e) {
  if (!isObject(e) || !isItem(e.id) || !isRepo(e.repo) || !STATES.includes(e.state) || !isWorktree(e.worktree) || !isDesign(e.design)) return null;
  if (!(e.after === null || (isItem(e.after) && e.after !== e.id)) || typeof e.key !== 'string' || !KEY.test(e.key) || !time(e.addedAt) || !time(e.setAt)) return null;
  if (!(e.sha === null || (typeof e.sha === 'string' && SHA.test(e.sha)))) return null;
  const yes = noteOf(e.yes), no = noteOf(e.no), lifted = noteOf(e.lifted, v => timeOrNull(v.no)), owed = e.owed === null ? null : isObject(e.owed) && timeOrNull(e.owed.no) ? e.owed : undefined;
  const tap = e.tap === null ? null : isObject(e.tap) && (e.tap.what === 'yes' || e.tap.what === 'no') && time(e.tap.at) && e.tap.goesAt === e.tap.at + UNDO_MS && time(e.tap.tappedAt) && typeof e.tap.device === 'string' && e.tap.device.length <= DEVICE_MAX ? e.tap : undefined;
  if ([yes, no, lifted, owed, tap].includes(undefined)) return null;
  // His yes only ever stands on an entry that asked for it.
  if (yes !== null && e.state === 'blocked') return null;
  return {
    id: e.id, repo: e.repo, state: e.state, after: e.after, worktree: e.worktree, design: e.design, sha: e.sha, key: e.key, addedAt: e.addedAt, setAt: e.setAt,
    yes: yes && { at: yes.at }, no: no && { at: no.at }, lifted: lifted && { at: lifted.at, no: lifted.no }, owed: owed && { no: owed.no },
    tap: tap && { what: tap.what, at: tap.at, goesAt: tap.goesAt, tappedAt: tap.tappedAt, device: tap.device }
  };
}
const waitedOf = w => (isObject(w) && isItem(w.id) && time(w.at) && timeOrNull(w.no) ? { id: w.id, at: w.at, no: w.no } : null);
const goneOf = g => (isObject(g) && isItem(g.id) && GONE_WHYS.includes(g.why) && time(g.at) ? { id: g.id, why: g.why, at: g.at } : null);
function planOf(p) {
  if (!isObject(p) || !timeOrNull(p.sentAt)) return null;
  const t = p.tap;
  const tap = t === null ? null : isObject(t) && time(t.at) && t.goesAt === t.at + UNDO_MS && time(t.tappedAt) && typeof t.device === 'string' && t.device.length <= DEVICE_MAX ? { at: t.at, goesAt: t.goesAt, tappedAt: t.tappedAt, device: t.device } : undefined;
  return tap === undefined ? null : { tap, sentAt: p.sentAt };
}
function lowOf(l) {
  if (!isObject(l) || typeof l.armed !== 'boolean' || !timeOrNull(l.since)) return null;
  const s = l.sent;
  const sent = s === null ? null : isObject(s) && typeof s.day === 'string' && DAY_TEXT.test(s.day) && Number.isSafeInteger(s.n) && s.n >= 0 && time(s.at) ? { day: s.day, n: s.n, at: s.at } : undefined;
  return sent === undefined ? null : { armed: l.armed, since: l.since, sent };
}
// `usedAt` is when the list last took an add: a list that was never fed shows nothing on the page.
const NOTHING = Object.freeze({ entries: Object.freeze([]), waited: Object.freeze([]), gone: Object.freeze([]), plan: Object.freeze({ tap: null, sentAt: null }), low: Object.freeze({ armed: false, since: null, sent: null }), usedAt: null });

// Whether an entry counts as ready: the list says so, or the list asked for his yes and he gave it.
export const counts = e => e.state === 'ready' || (e.state === 'needs-yes' && e.yes !== null);
// Whether it still waits on his yes.
const waits = e => e.state === 'needs-yes' && e.yes === null;
// What the list still owes him on an entry that is said anew: his yes (and whether he had said Not
// now), or nothing. One the list itself made ready while it owed him (`lifted`) owes it still, so
// the mark stays with the item through any further change, until he says yes.
const owes = e => (waits(e) ? { no: e.no?.at ?? null } : e.lifted !== null ? { no: e.lifted.no } : e.owed);
// And on one that leaves the list: a yes he gave leaves with it, so the item owes him one again.
const owesLeaving = e => owes(e) ?? (e.yes !== null ? { no: null } : null);
// The remembered items, cut to what is kept: the last READY_MAX that hold no Not now, and every one
// that does.
const keptWaited = list => { const plain = list.filter(w => w.no === null).slice(-READY_MAX); return list.filter(w => w.no !== null || plain.includes(w)); };
// A tap on file counts only inside the time one can wait: none dated ahead, none older than that.
const tapInTime = (t, at) => t === null || (t.at <= at && at - t.at <= TAP_KEEP_MS);

export const CHANGED = 'That changed since this page last looked, so nothing was sent.';
export const CHAT_OFF = 'The chat is off on this server, so nothing was sent.';
export const NO_BOARD = 'The board can\'t be read now, so nothing was sent. Try again in a moment.';
export const NOT_OPEN = 'That item is no longer open on the board, so nothing was sent.';
export const WENT = 'That went to Jarvis already, so it can\'t be undone here. Tell him in the chat.';
export const UNDONE = 'That was undone already, and nothing was sent.';
export const DESIGN_CHANGED = 'Its design file changed since it was listed, so nothing was sent. Jarvis has to list it again.';
export const DESIGN_MISSING = 'Its design file is not there, so nothing was sent. Jarvis has to list it again.';
export const DESIGN_UNSURE = 'Its design file can\'t be checked now, so nothing was sent. Try again in a moment.';
export const PLAN_ASKED = 'You asked for a plan less than an hour ago, so nothing was sent.';

// `store` is createReminderFile's (lib/reminders.mjs). `repos()` gives the repo names this server
// lists; `board()` resolves to the board's items and throws when it can't be read; `worktrees` and
// `designs` are the two folders the names are looked up in (absolute paths). `listOn()` is the list's own
// row in Switches: while it isn't true the list names nothing for the wake-up, sends nothing and drops a
// tap that waits, and its two routes ask it too (`isOn`). What was listed stays on file. `on()` is the
// notification's row and `quiet` the events module's isQuiet. The rest comes
// with `begin`, once the chat is set up: `say({ clientId, text, device, meta })` stores a message of
// his, `push({ tag, n })` is the push service's ready, `targets()` the devices it would go to and
// `online()` whether the lead's channel is connected. `maxBytes` is the file's cap: twenty entries
// of the longest names are well under it, so only a test meets it.
export function createReady({ store, repos = () => [], board, worktrees, designs, listOn = () => false, on = () => true, quiet = () => false, maxBytes = READY_FILE_MAX_BYTES, designMax = DESIGN_MAX_BYTES, now = Date.now, log = console.log, lstat = fsLstat, open = fsOpen, setTimer = (fn, ms) => { setTimeout(fn, ms).unref?.(); } }) {
  const callLine = createLineCap({ log, max: LOG_MAX, clock: () => now(), summary: heldLine });
  let state = NOTHING;
  const undone = new Map(); // an entry's key → when a tap on it was last undone (this process only)
  let failSaid = false;
  let parts = null;
  let passing = false;
  let boardKept = null; // { at, todos }
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };
  const fileOf = s => ({ v: VERSION, ...s });
  const fits = s => Buffer.byteLength(JSON.stringify(fileOf(s))) <= maxBytes;
  // The caller's word, or his: on disk first, or the call fails and says so.
  async function keep(next) {
    if (!fits(next)) throw Object.assign(new Error('the file would be past its cap'), { code: 'READY_FULL' });
    await store.write(fileOf(next));
    state = next;
  }
  // What the server itself sees counts at once; the next change writes the file again.
  async function note(next) {
    state = next;
    try { await store.write(fileOf(next)); failSaid = false; } catch (err) {
      if (!failSaid) log(`ready: the file could not be written (${errorOf(err)}); a restart now could show an older list`);
      failSaid = true;
    }
  }

  // The board's items by id; null when it can't be read. `fresh` reads it now.
  async function boardNow(fresh = false) {
    if (!fresh && boardKept !== null && Math.abs(now() - boardKept.at) < BOARD_FRESH_MS) return boardKept.items;
    let todos;
    try { todos = await board(); } catch { todos = null; }
    if (!Array.isArray(todos)) { boardKept = null; return null; }
    const items = new Map();
    // An open item that asks something of him is kept apart: it is open, and no build of it starts.
    for (const t of todos) if (isObject(t) && typeof t.id === 'string') items.set(t.id, t.lane === 'done' ? 'done' : t.ask !== undefined && t.ask !== null ? 'asks' : 'open');
    boardKept = { at: now(), items };
    return items;
  }
  const itemIn = (items, id) => { const v = items === null ? 'unknown' : items.get(id) ?? 'gone'; return v === 'asks' ? 'open' : v; };
  const asksIn = (items, id) => items !== null && items.get(id) === 'asks';
  // Whether a name is there in its folder, as the kind of thing it should be. Never through a link.
  async function thereIn(dir, name, kind) {
    try {
      const st = await lstat(join(dir, name));
      return (kind === 'dir' ? st.isDirectory() : st.isFile()) ? 'there' : 'missing';
    } catch (err) { return err?.code === 'ENOENT' ? 'missing' : 'unknown'; }
  }
  // A design file as it is now: { state: 'there', sha } with the SHA-256 of what it holds, or
  // 'missing' or 'unknown' with none. A regular file only, opened without following a link and
  // without waiting on one that is no file, and read up to `designMax`: a larger one is 'unknown'.
  async function designNow(name) {
    const state = await thereIn(designs, name, 'file');
    if (state !== 'there') return { state, sha: null };
    let fh = null;
    try {
      fh = await open(join(designs, name), fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
      const st = await fh.stat();
      if (!st.isFile() || st.size > designMax) return { state: 'unknown', sha: null };
      const hash = createHash('sha256');
      const buf = Buffer.alloc(64 * 1024);
      let total = 0;
      for (;;) {
        const { bytesRead } = await fh.read(buf, 0, buf.length, null);
        if (bytesRead === 0) break;
        total += bytesRead;
        if (total > designMax) return { state: 'unknown', sha: null };
        hash.update(buf.subarray(0, bytesRead));
      }
      return { state: 'there', sha: hash.digest('hex') };
    } catch (err) { return { state: err?.code === 'ENOENT' ? 'missing' : 'unknown', sha: null };
    } finally { try { await fh?.close(); } catch { /* nothing to do */ } }
  }
  // An entry's design file against the one that was listed: 'there' only for the same bytes.
  async function designOf(e) {
    const d = await designNow(e.design);
    return d.state !== 'there' ? d.state : d.sha === e.sha ? 'there' : 'changed';
  }
  // What this server could check of an entry, and where that leaves it:
  //   'start'  it could start now          'yes'   it waits on his yes
  //   'held'   the list calls it blocked   'not-yet' it counts as ready, and a check is in the way
  // In the way: an item that is not open or asks something of him, a design file that is not the
  // one listed, an `after` item that is not done, and his own Not now (`lifted.no`).
  async function checked(e, items) {
    const after = e.after === null ? null : itemIn(items, e.after);
    const checks = {
      item: itemIn(items, e.id),
      ask: asksIn(items, e.id),
      worktree: await thereIn(worktrees, e.worktree, 'dir'),
      design: await designOf(e),
      after: after === null ? null : after === 'open' ? 'waits' : after
    };
    const clear = checks.item === 'open' && !checks.ask && checks.design === 'there' && (checks.after === null || checks.after === 'done') && (e.lifted?.no ?? null) === null;
    return { checks, stands: e.state === 'blocked' ? 'held' : waits(e) ? 'yes' : clear ? 'start' : 'not-yet' };
  }
  const shown = (e, c) => ({
    id: e.id, repo: e.repo, state: e.state, after: e.after, worktree: e.worktree, design: e.design, sha: e.sha, key: e.key, addedAt: e.addedAt, setAt: e.setAt,
    yes: e.yes, no: e.no, lifted: e.lifted, checks: c.checks, stands: c.stands
  });
  async function listed(fresh = false) {
    // With nothing listed there is nothing to hold against the board, so it is not read.
    const items = state.entries.length === 0 ? null : await boardNow(fresh);
    const out = [];
    for (const e of state.entries) out.push({ e, c: await checked(e, items) });
    return out;
  }
  const tally = rows => ({ start: rows.filter(r => r.c.stands === 'start').length, yes: rows.filter(r => r.c.stands === 'yes').length });

  // Once, before the server listens.
  const load = () => serial(async () => {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    const list = v => (Array.isArray(v) ? v : []);
    const entries = [];
    for (const e of list(raw.entries).map(entryOf)) if (e !== null && entries.length < READY_MAX && !entries.some(o => o.id === e.id)) entries.push(e);
    const waited = keptWaited(list(raw.waited).map(waitedOf).filter(Boolean));
    const read = {
      entries,
      waited: waited.filter(w => w.no === null || waited.filter(x => x.no !== null).slice(-NO_KEEP_MAX).includes(w)),
      gone: list(raw.gone).map(goneOf).filter(Boolean).slice(-GONE_MAX),
      plan: planOf(raw.plan) ?? NOTHING.plan,
      low: lowOf(raw.low) ?? NOTHING.low,
      usedAt: time(raw.usedAt) ? raw.usedAt : null
    };
    const whole = raw.v === VERSION && timeOrNull(raw.usedAt) && Array.isArray(raw.entries) && entries.length === raw.entries.length && Array.isArray(raw.waited) && read.waited.length === raw.waited.length
      && Array.isArray(raw.gone) && read.gone.length === raw.gone.length && planOf(raw.plan) !== null && lowOf(raw.low) !== null;
    state = raw.v === VERSION ? read : NOTHING;
    // A tap that waited across the stop goes only if it is still inside the time a tap may wait: one
    // dated ahead of this clock, or older than that, is dropped here and nothing is sent for it.
    const at = now();
    const stale = state.entries.filter(e => !tapInTime(e.tap, at)).length + (tapInTime(state.plan.tap, at) ? 0 : 1);
    if (stale > 0) {
      state = { ...state, entries: state.entries.map(e => (tapInTime(e.tap, at) ? e : { ...e, tap: null })), plan: tapInTime(state.plan.tap, at) ? state.plan : { ...state.plan, tap: null } };
      log(`ready: ${stale} ${stale === 1 ? 'tap' : 'taps'} on file at the start ${stale === 1 ? 'was' : 'were'} dated ahead or over ${TAP_KEEP_MS / MIN} minutes old, so ${stale === 1 ? 'it is' : 'they are'} dropped; nothing was sent`);
      if (whole) await note(state);
    }
    if (whole) return;
    log('ready: the file could not be read whole; the old one is kept as ready.json.damaged');
    try { await store.setAside(); } catch (err) { log(`ready: the damaged file could not be set aside (${errorOf(err)})`); }
    await note(state);
  });

  const answer = (status, body) => ({ status, body });
  const no = (status, error) => answer(status, { error });
  // An entry that leaves the list while it owes him a yes is remembered, so that a new add of the
  // same item can't shed that. Null when it can't be: NO_KEEP_MAX items he said Not now to are
  // remembered already, and none of those is ever pushed out for another.
  const remembered = (waited, e, at) => {
    const o = owesLeaving(e);
    const rest = waited.filter(w => w.id !== e.id);
    if (o === null) return rest;
    const next = keptWaited([...rest, { id: e.id, at, no: o.no }]);
    return next.filter(w => w.no !== null).length > NO_KEEP_MAX ? null : next;
  };

  // The call on the ingest socket: `value` is checkReady's. Resolves to { status, body }.
  const post = value => serial(async () => {
    if (value.do === 'list') {
      const rows = await listed();
      return answer(200, { ok: true, max: READY_MAX, ...tally(rows), entries: rows.map(r => shown(r.e, r.c)) });
    }
    const at = now();
    const had = state.entries.find(e => e.id === value.id) ?? null;
    if (value.do === 'drop') {
      if (had === null) return answer(200, { ok: true, dropped: false, entries: state.entries.length });
      const waited = remembered(state.waited, had, at);
      if (waited === null) return no(409, `the list remembers ${NO_KEEP_MAX} items he said Not now to, and this would be one more, so nothing was dropped`);
      try {
        await keep({ ...state, entries: state.entries.filter(e => e !== had), waited });
      } catch (err) {
        if (err?.code === 'READY_FULL') return no(409, 'the list\'s file is at its cap, so nothing was dropped');
        throw err;
      }
      undone.delete(had.key);
      callLine(`ready: ${had.id} was dropped by its caller`, 'dropped');
      return answer(200, { ok: true, dropped: true, entries: state.entries.length });
    }
    const { id, repo, state: said, after, worktree, design } = value;
    let listedRepos = [];
    try { listedRepos = repos(); } catch { listedRepos = []; }
    if (!Array.isArray(listedRepos) || !listedRepos.includes(repo)) return no(400, 'repo must be the name of a repo this server lists');
    // The design file as it is at this call. One that can't be read now keeps what was known of it.
    const file = await designNow(design);
    const sha = file.state === 'there' ? file.sha : file.state === 'unknown' && had?.design === design ? had.sha : null;
    const same = had !== null && had.repo === repo && had.state === said && had.after === after && had.worktree === worktree && had.design === design && had.sha === sha;
    const items = await boardNow(true);
    if (same) {
      const c = await checked(had, items);
      return answer(200, { ok: true, same: true, replaced: false, entry: shown(had, c) });
    }
    if (items === null) return no(503, 'the board can\'t be read now, so nothing was added');
    if (itemIn(items, id) === 'gone') return no(409, 'that item is not on the board');
    if (itemIn(items, id) === 'done') return no(409, 'that item is done');
    if (after !== null && itemIn(items, after) === 'gone') return no(409, 'the item named by after is not on the board');
    if (had === null && state.entries.length >= READY_MAX) return no(409, `the list is full: ${READY_MAX} entries at most`);
    // What his yes was given for, and what the list still owes him. The same build is the same
    // repo, worktree and design file, with the file as it was listed.
    const sameBuild = had !== null && had.repo === repo && had.worktree === worktree && had.design === design && had.sha === sha;
    const yes = sameBuild && said !== 'blocked' ? had.yes : null;
    // A yes of his that ends here (another build of this item, or a hold) leaves the item owing him
    // one again, so `ready` said by the list after it is marked as the list's.
    const owed = had !== null ? (had.yes !== null && yes === null ? { no: null } : owes(had)) : (() => { const w = state.waited.find(x => x.id === id); return w ? { no: w.no } : null; })();
    const next = {
      id, repo, state: said, after, worktree, design, sha, key: newKey(), addedAt: had?.addedAt ?? at, setAt: at,
      yes,
      // His Not now stays with the item while it waits on him, whatever else of the entry changes.
      no: said === 'needs-yes' && yes === null && owed !== null && owed.no !== null ? { at: owed.no } : null,
      // Said ready by the list while it owed him a yes: the list's doing, and shown as that.
      lifted: said === 'ready' && yes === null && owed !== null ? { at, no: owed.no } : null,
      owed: said === 'blocked' ? owed : null,
      tap: null
    };
    const entries = had === null ? [...state.entries, next] : state.entries.map(e => (e === had ? next : e));
    try {
      await keep({ ...state, entries, waited: state.waited.filter(w => w.id !== id), usedAt: at });
    } catch (err) {
      if (err?.code === 'READY_FULL') return no(409, 'the list\'s file is at its cap, so nothing was added');
      throw err;
    }
    if (had !== null) undone.delete(had.key);
    if (had?.tap) log('ready: an entry changed while a tap on it waited, so that tap is dropped');
    callLine(`ready: ${id} was ${had === null ? 'added' : 'said anew'} as ${said} (${repo})${next.lifted !== null ? ', after it had waited on his yes' : ''}`, had === null ? 'added' : 'changed');
    return answer(200, { ok: true, same: false, replaced: had !== null, entry: shown(next, await checked(next, items)) });
  });

  // For a paired device's page. `left` is what remains of a tap's wait, by this server's clock.
  async function view() {
    const rows = await listed();
    const at = now();
    const tapOf = t => (t === null ? null : { what: t.what ?? 'plan', left: Math.max(0, t.goesAt - at) });
    return {
      max: READY_MAX, ...tally(rows),
      used: state.usedAt !== null && Math.abs(at - state.usedAt) < KEEP_MS,
      entries: rows.map(r => ({ ...shown(r.e, r.c), tap: tapOf(r.e.tap) })),
      gone: state.gone.filter(g => at - g.at < GONE_KEEP_MS),
      plan: { tap: tapOf(state.plan.tap), sentAt: state.plan.sentAt, again: state.plan.sentAt === null ? null : state.plan.sentAt + PLAN_GAP_MS },
      online: parts?.online() === true
    };
  }
  const refused = async (status, error) => ({ ok: false, status, changed: false, body: { error, ready: await view() } });
  const taken = async () => ({ ok: true, status: 200, changed: true, body: { ok: true, ready: await view() } });
  const soon = () => { try { setTimer(() => { pass().catch(() => {}); }, UNDO_MS + 50); } catch { /* the next look sends it */ } };

  // Yes, build it or Not now, tapped on the entry with `key`. Nothing goes for UNDO_MS.
  const tap = ({ what, key, device, tappedAt }) => serial(async () => {
    const e = state.entries.find(x => x.key === key) ?? null;
    if (e === null || !waits(e) || (what === 'no' && e.no !== null)) return refused(409, CHANGED);
    // The same tap again, on this device or another: said, and nothing new.
    if (e.tap !== null) return e.tap.what === what ? { ...await taken(), changed: false } : refused(409, CHANGED);
    if (parts === null) return refused(503, CHAT_OFF);
    if (what === 'yes') {
      const items = await boardNow(true);
      if (items === null) return refused(503, NO_BOARD);
      if (itemIn(items, e.id) !== 'open') return refused(409, NOT_OPEN);
      // A yes is for the design file that was listed, read now: not for one that reads otherwise,
      // and not for none. Anything but 'there' takes no yes.
      const design = await designOf(e);
      if (design === 'changed') return refused(409, DESIGN_CHANGED);
      if (design === 'missing') return refused(409, DESIGN_MISSING);
      if (design !== 'there') return refused(503, DESIGN_UNSURE);
    }
    const at = now();
    await keep({ ...state, entries: state.entries.map(x => (x === e ? { ...e, tap: { what, at, goesAt: at + UNDO_MS, tappedAt: time(tappedAt) ? Math.min(tappedAt, at) : at, device: String(device ?? '').slice(0, DEVICE_MAX) } } : x)) });
    soon();
    return taken();
  });

  // Undo, within the wait: the tap is gone, and nothing was sent.
  const undo = ({ key }) => serial(async () => {
    const e = state.entries.find(x => x.key === key) ?? null;
    if (e === null) return refused(409, CHANGED);
    if (e.tap === null) {
      // Nothing waits. Undone a moment ago and nothing sent since: said as that. Else his last tap went.
      if ((undone.get(key) ?? 0) > Math.max(e.yes?.at ?? 0, e.no?.at ?? 0)) return refused(409, UNDONE);
      return refused(409, waits(e) && e.no === null ? CHANGED : WENT);
    }
    await keep({ ...state, entries: state.entries.map(x => (x === e ? { ...e, tap: null } : x)) });
    undone.set(key, now());
    return taken();
  });

  // Plan the next five, and its Undo.
  const plan = ({ device, tappedAt }) => serial(async () => {
    if (state.plan.tap !== null) return { ...await taken(), changed: false };
    const at = now();
    if (state.plan.sentAt !== null && Math.abs(at - state.plan.sentAt) < PLAN_GAP_MS) return refused(409, PLAN_ASKED);
    if (parts === null) return refused(503, CHAT_OFF);
    await keep({ ...state, plan: { ...state.plan, tap: { at, goesAt: at + UNDO_MS, tappedAt: time(tappedAt) ? Math.min(tappedAt, at) : at, device: String(device ?? '').slice(0, DEVICE_MAX) } } });
    soon();
    return taken();
  });
  const undoPlan = () => serial(async () => {
    if (state.plan.tap === null) return refused(409, state.plan.sentAt === null ? CHANGED : WENT);
    await keep({ ...state, plan: { ...state.plan, tap: null } });
    return taken();
  });

  // What the idle wake-up may name now: [{ id, repo, worktree, design, tree, waited }]. `tree` is
  // whether the worktree's folder is there, and its name is given only then: a name with no folder
  // behind it is only a caller's word. `waited` is true for one the list made ready after it had
  // waited on his yes. Read for each wake-up, with the board and each design file read at that moment.
  const forEvent = () => serial(async () => {
    if (!isOn()) return [];
    const rows = await listed(true);
    const out = [];
    for (const { e, c } of rows) {
      if (c.stands !== 'start' || out.some(o => o.repo === e.repo)) continue;
      const tree = c.checks.worktree === 'there';
      out.push({ id: e.id, repo: e.repo, worktree: tree ? e.worktree : null, design: e.design, tree, waited: e.lifted !== null });
      if (out.length === EVENT_MAX) break;
    }
    return out;
  });

  const isQuietNow = () => { try { return quiet(now()) !== false; } catch { return true; } };
  const isOn = () => { try { return listOn() === true; } catch { return false; } };
  const switchedOn = () => { try { return on() === true; } catch { return false; } };

  // A tap whose wait is over: his message, then the note on the entry. Returns the state after it.
  // One dated ahead of this clock (it was set back since) is dropped too, rather than held until
  // the clock gets there: he may see Yes offered again long before that.
  const isDue = (t, at) => t !== null && (at >= t.goesAt || t.at > at);
  const lateWords = (t, at) => (t.at > at ? 'is dated ahead of this clock' : `could not go within ${TAP_KEEP_MS / MIN} minutes`);
  async function sendTaps(at) {
    for (const e of state.entries.filter(x => isDue(x.tap, at))) {
      const t = e.tap;
      const without = () => ({ ...state, entries: state.entries.map(x => (x === e ? { ...e, tap: null } : x)) });
      if (!tapInTime(t, at) || parts === null) { await note(without()); log(`ready: a tap (${t.what === 'yes' ? 'Yes, build it' : 'Not now'}) ${lateWords(t, at)}, so it is dropped; nothing was sent`); continue; }
      if (t.what === 'yes') {
        // Looked at again as it goes: a yes for an item that was closed meanwhile says nothing.
        const items = await boardNow(true);
        if (items === null) continue;
        if (itemIn(items, e.id) !== 'open') { await note(without()); log('ready: Yes, build it was dropped: the item is no longer open on the board'); continue; }
        // And the design file: a yes goes only for the one that was listed, there as it goes. One
        // that changed or went inside the wait drops it; one that can't be read waits for the next look.
        const design = await designOf(e);
        if (design === 'changed' || design === 'missing') { await note(without()); log(`ready: Yes, build it was dropped: the design file ${design === 'changed' ? 'changed since it was listed' : 'is not there'}`); continue; }
        if (design !== 'there') continue;
      }
      try {
        await parts.say({ clientId: `build-${t.what}:${e.key}:${t.at}`, text: (t.what === 'yes' ? yesSay : noSay)(e.id), device: t.device, meta: { tappedAt: t.tappedAt, ref: (t.what === 'yes' ? yesRef : noRef)(e) } });
      } catch (err) { log(`ready: a tap could not be sent (${errorOf(err)}); tried again at the next look`); continue; }
      await note({ ...state, entries: state.entries.map(x => (x === e ? { ...e, tap: null, ...(t.what === 'yes' ? { yes: { at: t.at }, no: null } : { no: { at: t.at } }) } : x)) });
      log(`ready: ${t.what === 'yes' ? 'Yes, build it' : 'Not now'} went to the lead for ${e.id}`);
    }
    const p = state.plan.tap;
    if (!isDue(p, at)) return;
    if (!tapInTime(p, at) || parts === null) { await note({ ...state, plan: { ...state.plan, tap: null } }); log(`ready: Plan the next five ${lateWords(p, at)}, so it is dropped; nothing was sent`); return; }
    const n = tally(await listed());
    try {
      await parts.say({ clientId: `plan-five:${p.at}`, text: PLAN_SAY, device: p.device, meta: { tappedAt: p.tappedAt, ref: planRef(n.start, n.yes) } });
    } catch (err) { log(`ready: Plan the next five could not be sent (${errorOf(err)}); tried again at the next look`); return; }
    await note({ ...state, plan: { tap: null, sentAt: p.at } });
    log('ready: Plan the next five went to the lead');
  }

  // Entries whose item is done, and ones nothing changed for KEEP_MS, leave; the page says so for a day.
  async function sweep(at) {
    const items = state.entries.length === 0 ? null : await boardNow();
    const leaving = state.entries.map(e => (itemIn(items, e.id) === 'done' ? { e, why: 'done' } : at - Math.max(e.setAt, e.yes?.at ?? 0) > KEEP_MS ? { e, why: 'old' } : null)).filter(Boolean);
    const gone = state.gone.filter(g => at - g.at < GONE_KEEP_MS);
    const waited = state.waited.filter(w => at - w.at < KEEP_MS);
    // The file is written only when something of it changed: an old entry that has to stay (below)
    // is found at every look, and is no change.
    let changed = gone.length !== state.gone.length || waited.length !== state.waited.length;
    let next = { ...state, gone, waited };
    for (const { e, why } of leaving) {
      // What it owed him is remembered either way: an item that is opened again owes it still. When
      // no more can be remembered, an old entry stays listed, and a done one leaves all the same.
      const kept = remembered(next.waited, e, at);
      if (kept === null && why === 'old') continue;
      changed = true;
      next = { ...next, entries: next.entries.filter(x => x !== e), waited: kept ?? next.waited.filter(w => w.id !== e.id), gone: [...next.gone, { id: e.id, why, at }].slice(-GONE_MAX) };
      undone.delete(e.key);
      log(`ready: ${e.id} left the list (${why === 'done' ? 'its item is done' : `nothing changed for ${KEEP_MS / DAY} days`})`);
    }
    if (changed) await note(next);
  }

  // The notification's own look. Returns its body when one goes now.
  async function lowNow(at) {
    const n = tally(await listed()).start;
    const l = state.low;
    if (n >= LOW_UNDER) { if (!l.armed || l.since !== null) await note({ ...state, low: { ...l, armed: true, since: null } }); return null; }
    if (!l.armed) return null;
    // Switched off: nothing waits for it to come back on.
    if (!switchedOn()) { await note({ ...state, low: { ...l, armed: false, since: null } }); return null; }
    if (l.since === null) { await note({ ...state, low: { ...l, since: at } }); return null; }
    if (at - l.since < SETTLE_MS || parts === null || isQuietNow() || parts.targets().length === 0) return null;
    const day = dayOf(at);
    const sentToday = l.sent?.day === day ? l.sent.n : 0;
    const over = sentToday >= DAY_MAX;
    // Said before it goes, so a restart can't send it twice; it is not tried again.
    await note({ ...state, low: { armed: false, since: null, sent: over ? l.sent : { day, n: sentToday + 1, at } } });
    if (over) { log(`ready: ${DAY_MAX} notifications went today, so none for this one`); return null; }
    return { tag: `jos-bell-${newKey()}`, n };
  }

  // Switched off: a tap inside its wait is dropped, since no Undo of it is on the page any more, and the
  // ten minutes before a notification begin again. Nothing else changes, and nothing is sent.
  async function rest() {
    const taps = state.entries.filter(e => e.tap !== null).length + (state.plan.tap === null ? 0 : 1);
    if (taps === 0 && state.low.since === null) return;
    await note({ ...state, entries: state.entries.map(e => (e.tap === null ? e : { ...e, tap: null })), plan: { ...state.plan, tap: null }, low: { ...state.low, since: null } });
    if (taps > 0) log(`ready: the list was switched off while ${taps} ${taps === 1 ? 'tap' : 'taps'} waited, so ${taps === 1 ? 'it is' : 'they are'} dropped; nothing was sent`);
  }

  // One look, every PASS_MS from FIRST_LOOK_MS after the start, and just after a tap's wait.
  async function pass() {
    if (passing) return;
    passing = true;
    try {
      const body = await serial(async () => {
        if (!isOn()) { await rest(); return null; }
        const at = now();
        await sendTaps(at);
        await sweep(at);
        return lowNow(at);
      });
      if (body !== null) { log(`ready: ${lowWords(body.n).toLowerCase()}, so a notification goes`); await parts.push(body); }
    } finally { passing = false; }
  }

  // Whether a tap here is inside its wait, where Undo still takes it back (lib/heal-restart.mjs, dayHoldOf).
  const undoRuns = () => { const at = now(); return [state.plan.tap, ...state.entries.map(e => e.tap)].some(t => t !== null && at < t.goesAt); };
  return { load, isOn, post, view, tap, undo, plan, undoPlan, undoRuns, forEvent, pass, begin: p => { parts = p; }, idle: () => queue };
}

export { DESIGN_NAME, WORKTREE_NAME };
