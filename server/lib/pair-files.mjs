// The two files pairing rests on, and what a start may conclude from them (board
// 087549a9, Ultron's third 12-08 medium on pairing).
//
//   devices.json    the paired devices (lib/chat-devices.mjs)
//   passkeys.json   the approver devices' Face ID passkeys (lib/stepup.mjs)
//
// Both are read once, at the start. "No device is paired" lets the admin socket approve
// the first pairing code, and "no approver holds a passkey" lets it set the approver
// mark and confirm the first passkey: the new install, where there is nobody yet to ask.
// Each store used to take a file it could not read, could not parse or did not find for
// an empty one, so losing a file (a delete, a wiped data folder, a bad restore) and a
// restart led straight back to the new install's reach. Now a start tells three things
// apart, for each file:
//
//   read      a list of rows as this server writes them
//   broken    the file is there and is not that: it can't be read, is no JSON, is no
//             list, holds an entry that is no row, or (devices.json) is an empty list,
//             which this server never writes: a device's row stays when it is revoked
//   absent    no such file. A new install if nothing says the file was ever there, else
//             the file is gone
//
// "Was ever there" is kept in a small note outside the data folder, SEEN_FILE in the
// state folder beside the admin socket: each file's name, written the first time a start
// reads the file or the server first writes it. So a data folder that is wiped, cleaned
// (it is untracked: `git clean` takes it) or restored empty does not read as a new
// install. One more thing says it without the note: passkeys.json there with no
// devices.json, since a passkey is only ever made for a paired device. And a note that
// is there and can't be read proves nothing was never there: an absent file then counts
// as gone.
//
// A broken or gone file closes pairing for the run (`closed()`, words or null; null only
// once `judge` has found nothing wrong): the stores refuse the machine's approval of a
// code, any change to an approver mark and the confirm of a passkey, and a closed store
// writes nothing over a file it could not read. Each such file is paged at once (`page`),
// tried again until a page goes. The way back is bin/pair-copies (lib/pair-copies.mjs).
//
// The note says one thing more (Ultron's 12-10 low, board 66782e2b): HELD_MARK, that a
// passkey counts. It is set when a start, or a write of this server's, counts one, and
// taken off only when this running server writes a list in which none counts (the last
// holder's off or revoke, which waits for Face ID). So a start that finds the mark and no
// passkey that counts (passkeys.json emptied to `[]`, its rows swapped for ones that
// count for nothing, the holder's row in devices.json marked revoked or unmarked by
// hand) closes pairing too, instead of handing the socket "no approver has Face ID".
// What the note owes is worked out in the guard's queue, from the last count told, and
// a note that can't be written is tried three times over about a second, then paged
// once a spell (ntfy's "Pairing note not written") and tried again every 5 minutes
// until it is (Ultron's second round of 12-10 lows).
//
// A file that can't be read is tried again a few times over about a second before it is
// called broken (READ_RETRY_WAITS_MS; his low on one read deciding a whole run). One
// that is not there, or that was read and is not what this server writes, is not.
//
// What this can't tell: a file this user's own process wrote well. Whoever can write the
// two files can write rows of its own, and whoever can remove the files and the note
// (both files, or passkeys.json alone) has made a new install, or a paired one with no
// Face ID yet. The README says so ("What this does not close").
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import { NTFY } from './ntfy-note.mjs';

export const DEVICES_FILE = 'devices.json';
export const PASSKEYS_FILE = 'passkeys.json';
export const PAIR_FILES = Object.freeze([DEVICES_FILE, PASSKEYS_FILE]);
export const SEEN_FILE = 'pair-files-seen.json';
// The note's key for "a passkey counts" (beside the two files' names).
export const HELD_MARK = 'passkey-held';
const NOTE_KEYS = Object.freeze([...PAIR_FILES, HELD_MARK]);
// The waits between tries of a file that can't be read: three tries over a second.
export const READ_RETRY_WAITS_MS = Object.freeze([300, 700]);
export const PAGE_RETRY_MS = 5 * 60e3;
export const README_SECTION = 'When a pairing file is lost or unreadable';
// Said by a guard nobody has asked to judge yet: nothing is granted before the files are read.
// The code of the error a store throws for a write it refuses: its file was there and
// could not be read, or is gone, so nothing is written in its place.
export const NOT_WRITTEN = 'EPAIRCLOSED';
const UNREAD = 'this server has not read its pairing files yet';
export const NOT_JUDGED = `pairing is closed: ${UNREAD}`;

// An error's code as a log line and a push may say it: an errno-style name, else 'error'.
const CODE = /^[A-Z][A-Z0-9_]{0,31}$/;
export const codeOf = err => (typeof err?.code === 'string' && CODE.test(err.code) ? err.code : 'error');
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); });
// A file's text: `{ text }`, `{ absent: true }` for no such file, or `{ code }` for one
// that could not be read. Only that last is tried again, after each of `waits` (`pause`
// is the wait itself): a read can fail for a moment (a disk that is busy, a file being
// put back), and one failed read would close pairing for a whole run. "No such file" is
// an answer, at the first try or a later one. A read that came good after a failure is
// said once, by the file's name and the error's code.
async function readText(path, { read = readFile, pause = sleep, waits = READ_RETRY_WAITS_MS, log = console.error } = {}) {
  let first = null;
  for (let tries = 0; ; tries++) {
    try {
      const text = await read(path, 'utf8');
      if (first !== null) log(`pairing: ${basename(String(path))} could not be read at first (${first}); it was read on try ${tries + 1}`);
      return { text };
    } catch (err) {
      if (err?.code === 'ENOENT') return { absent: true };
      first ??= codeOf(err);
      if (tries >= waits.length) return { code: codeOf(err) };
      await pause(waits[tries]);
    }
  }
}

// One of the two lists as a start finds it: `{ state, rows }`, with `why` ('unreadable',
// with the error's `code`, or 'malformed') when it is broken. `isRow` says what a row is;
// `empty: false` makes an empty list broken too. A file that can't be read is tried
// again first (`readText`; `pause`, `waits` and `log` are its own).
export async function readRows(path, isRow, { empty = true, read, pause, waits, log } = {}) {
  const got = await readText(path, { read, pause, waits, log });
  if (got.absent) return { state: 'absent', rows: [] };
  if (typeof got.text !== 'string') return { state: 'broken', why: 'unreadable', code: got.code, rows: [] };
  let raw;
  try { raw = JSON.parse(got.text); } catch { return { state: 'broken', why: 'malformed', code: null, rows: [] }; }
  if (!Array.isArray(raw) || !raw.every(isRow) || (empty !== true && raw.length === 0)) return { state: 'broken', why: 'malformed', code: null, rows: [] };
  return { state: 'read', rows: raw };
}

// The note of which files were ever there: `{ state: 'read', seen }` (`seen` maps a file's
// name to when it was first noted, and HELD_MARK to when a passkey was last found to
// count with the mark not set), `{ state: 'absent', seen: {} }` with no note, or
// `{ state: 'broken', code }` for one that can't be read or is no such map. One that
// can't be read is tried again first, as the two files are (`opts`: readText's).
export async function readSeen(path, read = readFile, opts = {}) {
  const got = await readText(path, { ...opts, read });
  if (got.absent) return { state: 'absent', seen: {} };
  if (typeof got.text !== 'string') return { state: 'broken', code: got.code, seen: {} };
  let raw;
  try { raw = JSON.parse(got.text); } catch { return { state: 'broken', code: 'error', seen: {} }; }
  if (!isObject(raw)) return { state: 'broken', code: 'error', seen: {} };
  const seen = {};
  for (const key of NOTE_KEYS) if (typeof raw[key] === 'string' && raw[key]) seen[key] = raw[key];
  return { state: 'read', seen };
}
async function writeSeen(path, seen) {
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  try {
    await writeFile(tmp, JSON.stringify(seen, null, 2), { mode: 0o600, flag: 'wx' });
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

// What a start concludes: `{ closed, problems }`, one problem for each file that is broken
// (`why` 'unreadable' or 'malformed') or gone (`why` 'missing', and `how` it is known to
// have been there: 'noted', 'other-file' or 'note-unreadable'). `files` maps each file's
// name to what its store read (`readRows`' state); `note` is `readSeen`'s answer. A state
// this does not know counts as unreadable.
//
// passkeys.json's entry also carries `count`, how many of its passkeys count (a row
// counts only for a paired approver: lib/stepup.mjs, load). When both files were read
// and none counts (anything but a whole number above 0 is none), "no approver has Face
// ID" is believed only of an install whose note does not say one counted before: with
// HELD_MARK set the passkeys were emptied or orphaned by something else than this
// server (`why` 'none-count', `how` 'noted'), and with a note that can't be read nothing
// says they never counted ('note-unreadable'). The mark also says the file was there.
export function judgePairFiles(files, note) {
  const stateOf = file => (isObject(files) && isObject(files[file]) ? files[file] : { state: 'unknown' });
  const noted = key => isObject(note) && note.state === 'read' && isObject(note.seen) && Boolean(note.seen[key]);
  const noteKnown = isObject(note) && (note.state === 'read' || note.state === 'absent');
  const problems = [];
  for (const file of PAIR_FILES) {
    const f = stateOf(file);
    if (f.state === 'read') {
      if (file !== PASSKEYS_FILE || stateOf(DEVICES_FILE).state !== 'read' || (Number.isInteger(f.count) && f.count > 0)) continue;
      const how = noted(HELD_MARK) ? 'noted' : noteKnown ? null : 'note-unreadable';
      if (how) problems.push({ file, why: 'none-count', how, code: how === 'note-unreadable' ? codeOf(note) : null });
      continue;
    }
    if (f.state === 'absent') {
      const how = noted(file) || (file === PASSKEYS_FILE && noted(HELD_MARK)) ? 'noted'
        : file === DEVICES_FILE && stateOf(PASSKEYS_FILE).state !== 'absent' ? 'other-file'
          : noteKnown ? null : 'note-unreadable';
      if (how) problems.push({ file, why: 'missing', how, code: how === 'note-unreadable' ? codeOf(note) : null });
      continue;
    }
    problems.push({ file, why: f.state === 'broken' && f.why === 'malformed' ? 'malformed' : 'unreadable', code: f.state === 'broken' && f.why === 'unreadable' ? codeOf(f) : null });
  }
  return { closed: problems.length > 0, problems };
}

// One problem in words: for the log, a refusal and the #pepper half of the page. A file's
// name and an error's code, never a path.
export function problemWords(p) {
  if (p.why === 'unreadable') return `${p.file} could not be read${p.code ? ` (${p.code})` : ''}`;
  if (p.why === 'malformed') return `${p.file} is not the list this server writes`;
  if (p.why === 'none-count') {
    return p.how === 'note-unreadable'
      ? `${p.file} holds no passkey that counts, and the note of whether one counted before (${SEEN_FILE}) could not be read (${p.code})`
      : `${p.file} holds no passkey that counts, though the note says one counted before: either the files were changed outside this server (${p.file} emptied or its rows swapped, the holder unmarked or revoked in ${DEVICES_FILE} by hand, an older copy put back), or this server took the last one away and a write of that failed or was cut short`;
  }
  if (p.how === 'other-file') return `${p.file} is gone, though ${PASSKEYS_FILE} is there`;
  if (p.how === 'note-unreadable') return `${p.file} is not there, and the note of which files were there before (${SEEN_FILE}) could not be read (${p.code})`;
  return `${p.file} is gone, though it was there at an earlier start`;
}
const WHAT_STOPS = 'this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey';
const UNTIL = `Until that is put right and the JarvisOS server restarted, ${WHAT_STOPS} (README: "${README_SECTION}")`;
const faults = problems => problems.map(problemWords).join('; ');
// What every refusal of a closed run says.
export const closedWords = problems => `pairing is closed on this server: ${faults(problems)}. ${UNTIL}`;
// The page for one file. With devices.json at fault no paired device is known at all.
export const pageWords = p => `JarvisOS pairing is closed: ${problemWords(p)}. Until that is put right at the Mac and the JarvisOS server restarted, ${WHAT_STOPS}${p.file === DEVICES_FILE ? ', and no paired device is known: every page asks to pair, and none can' : ''}. Nothing was changed on file. README: "${README_SECTION}".`;

// The page for a note the guard could not write after its tries (Ultron's 12-10 low,
// board 66782e2b): what is owed (`files` to add, `mark` true to set or false to take off),
// the write's error `code`, and every how many `minutes` it is tried again.
// With files owed, the mark's words follow theirs when it is owed too (`markTail`).
const markTail = mark => (mark === true
  ? `; nor does it say that a passkey counts, so a start that finds ${PASSKEYS_FILE} emptied would take it for an install with no Face ID yet`
  : mark === false
    ? `; and it still says a passkey counts, though this server took the last one away, so the next start would close pairing over ${PASSKEYS_FILE} until the note is removed`
    : '');
export const noteWords = ({ files = [], mark = null, code = null, minutes = PAGE_RETRY_MS / 60e3 }) => `JarvisOS: the pairing note (${SEEN_FILE}, in the state folder) could not be written${code ? ` (${code})` : ''} after three tries; it is tried again every ${minutes} minutes. ${files.length > 0
  ? `Until it is, a start that finds ${files.join(' or ')} gone would take this for a new install${markTail(mark)}.`
  : mark === true
    ? `Until it is, a start that finds ${PASSKEYS_FILE} emptied would take it for an install with no Face ID yet.`
    : `It still says a passkey counts, though this server took the last one away: if it is not written before the next start, that start closes pairing over ${PASSKEYS_FILE} until the note is removed.`} README: "${README_SECTION}".`;

// ntfy's fixed title for a file's page (lib/ntfy-note.mjs): the phone names the file too.
export const pairNtfyTitle = file => (file === DEVICES_FILE ? NTFY.pairDevices : NTFY.pairPasskeys);

// The start's `pairing:` line. `problems` is the guard's: a list, empty when nothing is
// wrong; anything else is a guard that never judged, which is closed too.
export function pairStartLine({ paired, holders, problems = null }) {
  if (!Array.isArray(problems)) return `pairing: CLOSED: ${UNREAD}`;
  if (problems.length > 0) return `pairing: CLOSED: ${faults(problems)}. ${UNTIL}`;
  return `pairing: ${paired} device${paired === 1 ? '' : 's'} paired, so the admin socket ${paired === 0 ? 'approves the first pairing code' : 'approves no pairing code (a paired device\'s page does)'}; ${holders === 0
    ? 'no approver has Face ID, so the approver mark is set from the admin socket and a Shortcut code is refused there'
    : `the approver mark and a Shortcut code asked there wait for Face ID on an approver device (${holders} can confirm)`}`;
}

// The guard one server holds. `notePath` is SEEN_FILE's path. `page(words, ntfyTitle)`
// sends one alert (the words to #pepper, the fixed title to ntfy) and answers
// `{ sent: true }` or `true` when it went (sendAlert's answer); anything else, a throw
// included, is a page not sent, tried again every `retryMs`. `setTimer(fn, ms)`
// schedules that try (unref'd, so it never keeps the process up).
// `pause` is the wait between tries of a note that can't be read (readText's), and of
// one that can't be written (`settle`).
export function createPairGuard({ notePath, now = () => Date.now(), log = console.log, logError = console.error, page = null, retryMs = PAGE_RETRY_MS, read = readFile, write = writeSeen, pause, setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; } }) {
  let verdict = null;                       // null until `judge`: closed until then
  let note = { state: 'absent', seen: {} };  // the note as this run knows it
  let early = null;                         // the note as `held` read it before `judge`, which then judges by that same read
  // A spell of the note not being written is said once, and paged once (Ultron's 12-10
  // low: it was only logged), for each kind of change it owes (`kindOf`): a spell that
  // starts owing one change and comes to owe another (the mark that could not go on now
  // owed off, a file added) is said and paged again, since the words, and what a start
  // would get wrong, are another's (Ultron's 12-11 low). A spell ends when the note is
  // written, or when it owes nothing any more.
  let saidKind = null;                      // the kind of change the spell's line said, or null: no spell
  let pagedKind = null;                     // the kind its page said, or null
  let noteTimer = false;                    // a later try of a note that could not be written is set
  let noteCode = null;                      // the last write's error code, for the page
  const known = new Set();                  // the files this run read or wrote: each belongs in the note
  let lastCount = null;                     // how many passkeys counted at the judgement or the passkey store's last write
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };
  const readNote = () => readSeen(notePath, read, { pause, log: logError });
  const wait = pause ?? sleep;

  // Change the note: `files` are added (its callers pass only files it lacks), and
  // `mark` sets HELD_MARK (true), takes it off (false) or leaves it (null). Answers
  // whether it was written; never throws. A note that can't be written is one log line
  // a spell, and the line says what a start would get wrong while that lasts.
  async function keep(files, mark = null) {
    const next = { ...note.seen };
    for (const file of files) next[file] = new Date(now()).toISOString();
    if (mark === true) next[HELD_MARK] = new Date(now()).toISOString();
    if (mark === false) delete next[HELD_MARK];
    try {
      await write(notePath, next);
      note = { state: 'read', seen: next };
      if (saidKind !== null) log(`pairing: the note (${SEEN_FILE}) was written on a later try`);
      saidKind = null;
      pagedKind = null;
      return true;
    } catch (err) {
      noteCode = codeOf(err);
      const kind = kindOf(files, mark);
      if (saidKind !== kind) logError(noteTrouble(files, mark, noteCode));
      saidKind = kind;
      return false;
    }
  }
  // Which change a note write owes, as one word: the files it adds and the mark. While a
  // spell lasts the files owed only grow (`known` only gains, and a write is all or
  // nothing), in the order `known` met them, so no sort is needed.
  const kindOf = (files, mark) => `${files.join('+')}|${mark}`;
  // Files and a mark both owed: the files' words, then the mark's (Ultron's 12-11 low: the
  // mark's half went unsaid).
  const noteTrouble = (files, mark, code) => (files.length > 0
    ? `pairing: the note that ${files.join(' and ')} ${files.length === 1 ? 'is' : 'are'} there could not be kept (${code}); a start that finds ${files.length === 1 ? 'it' : 'one'} gone while that lasts would take this for a new install${markTail(mark)}`
    : mark === true
      ? `pairing: the note that a passkey counts could not be kept (${code}); a start that finds ${PASSKEYS_FILE} emptied while that lasts would take it for an install with no Face ID yet`
      : `pairing: the note still says a passkey counts, and could not be changed (${code}), though this server took the last one away; if that lasts, the next start closes pairing over ${PASSKEYS_FILE} until the note is removed (README: "${README_SECTION}")`);
  // What HELD_MARK should become after a judgement or a write that counted `count`
  // passkeys: true or false, or null to leave it. It moves only in an open run (a closed
  // one knows nothing of who holds what) and only on a whole number.
  const markFor = count => (verdict === null || verdict.closed || !Number.isInteger(count) || (count > 0) === Boolean(note.seen[HELD_MARK]) ? null : count > 0);
  // What the note lacks now, as `{ files, mark }` for `keep`, or null: the files this run
  // knows are there, and the mark as the last count says. Asked only inside the queue, so
  // it reads the note as every write before it left it. (Ultron's 12-10 low: `seen` used
  // to decide before the queue, so a write that counted one, made while the write of
  // none was still taking the mark off, was skipped as "already marked", and the mark
  // ended off with a passkey counting.)
  function owed() {
    if (note.state === 'broken') return null;
    const files = [...known].filter(file => !note.seen[file]);
    const mark = markFor(lastCount);
    return files.length > 0 || mark !== null ? { files, mark } : null;
  }
  // Bring the note up to what this run knows, inside the queue: tried three times over
  // about a second (READ_RETRY_WAITS_MS, as a read is), then paged once a spell and tried
  // again every `retryMs` until it is written, or nothing is owed any more. A mark that
  // could not come off would close the next start; one that could not go on would let a
  // start take an emptied passkeys.json for "no Face ID yet". Both are worth a page.
  async function settle() {
    let o = null;
    for (let tries = 0; ; tries++) {
      o = owed();
      if (o === null) {
        // Nothing owed any more (a mark that could not go on, and then none counted): the
        // spell is over without a write, and the next failure is a new one.
        if (saidKind !== null) log(`pairing: the note (${SEEN_FILE}) owes no change any more: what it could not take no longer applies`);
        saidKind = null;
        pagedKind = null;
        return true;
      }
      if (await keep(o.files, o.mark)) return true;
      if (tries >= READ_RETRY_WAITS_MS.length) break;
      await wait(READ_RETRY_WAITS_MS[tries]);
    }
    const kind = kindOf(o.files, o.mark);
    if (pagedKind !== kind && typeof page === 'function') {
      pagedKind = kind;
      tellNote(noteWords({ ...o, code: noteCode, minutes: Math.round(retryMs / 60e3) }));
    }
    if (!noteTimer) {
      noteTimer = true;
      setTimer(() => { noteTimer = false; serial(settle); }, retryMs);
    }
    return false;
  }

  // The note's page, not awaited (a start is not held for it); one that did not go is said.
  async function tellNote(words) {
    let sent = false;
    try { const r = await page(words, NTFY.pairNote); sent = r === true || r?.sent === true; } catch { sent = false; }
    if (!sent) logError('pairing: the alert about the note was not sent');
  }

  // Asked by the passkey store as it reads its file, before `judge`: does the note say a
  // passkey counted before? A note that can't be read says nothing was never there, so
  // yes. The store then leaves on file the rows it would have taken out if that would
  // leave none counting (lib/stepup.mjs, load), and `judge` closes by the same read.
  function held() {
    return serial(async () => {
      early ??= await readNote();
      return early.state === 'broken' || Boolean(early.seen[HELD_MARK]);
    });
  }

  async function tell(problem, tries) {
    let sent = false;
    try { const r = await page(pageWords(problem), pairNtfyTitle(problem.file)); sent = r === true || r?.sent === true; } catch { sent = false; }
    if (sent) { if (tries > 0) log(`pairing: the alert about ${problem.file} went on a later try`); return; }
    if (tries === 0) logError(`pairing: the alert about ${problem.file} was not sent; it is tried again every ${Math.round(retryMs / 60e3)} minutes until it goes`);
    setTimer(() => { tell(problem, tries + 1); }, retryMs);
  }

  // Once a start, after both stores read their files: `files` as judgePairFiles takes them.
  // Answers the verdict. A file that was read is added to the note; a note that could not
  // be read is written anew only when both files were read and the start is open (with
  // no passkey counting it is closed: above), so it never comes to say less than it may
  // have said. An open start that counts a passkey sets HELD_MARK if the note lacks it.
  function judge(files) {
    return serial(async () => {
      note = early ?? await readNote();
      early = null;
      const found = judgePairFiles(files, note);
      verdict = { ...found, words: found.closed ? closedWords(found.problems) : null };
      const there = PAIR_FILES.filter(file => files?.[file]?.state === 'read');
      for (const file of there) known.add(file);
      lastCount = files?.[PASSKEYS_FILE]?.count ?? null;
      // A note that can't be read is left as it is, unless the start is open. With no note
      // to go by, open means both files were read and a passkey counts (a file not there,
      // or none counting, is closed then: judgePairFiles), so it is written anew, names
      // and mark.
      if (note.state === 'broken' && !found.closed) note = { state: 'absent', seen: {} };
      if (typeof page === 'function') for (const p of found.problems) tell(p, 0);
      await settle();
      return verdict;
    });
  }

  // A store wrote its file: note it, the first time. Nothing before `judge` (the note is
  // not read yet, and a file read at this start is noted there), and nothing while the
  // note can't be read (it is put right by hand, or by a start that reads both files).
  // The passkey store says how many passkeys count in what it wrote (`count`): HELD_MARK
  // follows that, so the mark comes off only by this server's own write of a list in
  // which none counts, and a start that finds none without that write is closed.
  // What is owed is worked out inside the queue (`settle`), from the latest count: the
  // store's writes are told in the order they reached the file, so the last told is what
  // is on file. A write the note can't take is tried again (above).
  function seen(file, count) {
    if (verdict === null || !PAIR_FILES.includes(file)) return queue;
    known.add(file);
    if (file === PASSKEYS_FILE && Number.isInteger(count)) lastCount = count;
    return serial(settle);
  }

  const closed = () => (verdict === null ? NOT_JUDGED : verdict.words);
  return { judge, held, seen, closed, problems: () => (verdict === null ? null : verdict.problems) };
}
