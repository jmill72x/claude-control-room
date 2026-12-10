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
// tried again until a page goes.
//
// What this can't tell: a file this user's own process wrote well. Whoever can write the
// two files can write rows of its own, and whoever can remove both files and the note
// has made a new install. The README says so ("What this does not close").
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { NTFY } from './ntfy-note.mjs';

export const DEVICES_FILE = 'devices.json';
export const PASSKEYS_FILE = 'passkeys.json';
export const PAIR_FILES = Object.freeze([DEVICES_FILE, PASSKEYS_FILE]);
export const SEEN_FILE = 'pair-files-seen.json';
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

// One of the two lists as a start finds it: `{ state, rows }`, with `why` ('unreadable',
// with the error's `code`, or 'malformed') when it is broken. `isRow` says what a row is;
// `empty: false` makes an empty list broken too.
export async function readRows(path, isRow, { empty = true, read = readFile } = {}) {
  let text;
  try { text = await read(path, 'utf8'); } catch (err) {
    return err?.code === 'ENOENT' ? { state: 'absent', rows: [] } : { state: 'broken', why: 'unreadable', code: codeOf(err), rows: [] };
  }
  let raw;
  try { raw = JSON.parse(text); } catch { return { state: 'broken', why: 'malformed', code: null, rows: [] }; }
  if (!Array.isArray(raw) || !raw.every(isRow) || (empty !== true && raw.length === 0)) return { state: 'broken', why: 'malformed', code: null, rows: [] };
  return { state: 'read', rows: raw };
}

// The note of which files were ever there: `{ state: 'read', seen }` (`seen` maps a file's
// name to when it was first noted), `{ state: 'absent', seen: {} }` with no note, or
// `{ state: 'broken', code }` for one that can't be read or is no such map.
export async function readSeen(path, read = readFile) {
  let text;
  try { text = await read(path, 'utf8'); } catch (err) {
    return err?.code === 'ENOENT' ? { state: 'absent', seen: {} } : { state: 'broken', code: codeOf(err), seen: {} };
  }
  let raw;
  try { raw = JSON.parse(text); } catch { return { state: 'broken', code: 'error', seen: {} }; }
  if (!isObject(raw)) return { state: 'broken', code: 'error', seen: {} };
  const seen = {};
  for (const file of PAIR_FILES) if (typeof raw[file] === 'string' && raw[file]) seen[file] = raw[file];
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
export function judgePairFiles(files, note) {
  const stateOf = file => (isObject(files) && isObject(files[file]) ? files[file] : { state: 'unknown' });
  const noted = file => isObject(note) && note.state === 'read' && isObject(note.seen) && Boolean(note.seen[file]);
  const problems = [];
  for (const file of PAIR_FILES) {
    const f = stateOf(file);
    if (f.state === 'read') continue;
    if (f.state === 'absent') {
      const how = noted(file) ? 'noted'
        : file === DEVICES_FILE && stateOf(PASSKEYS_FILE).state !== 'absent' ? 'other-file'
          : isObject(note) && (note.state === 'read' || note.state === 'absent') ? null : 'note-unreadable';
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
  if (p.how === 'other-file') return `${p.file} is gone, though ${PASSKEYS_FILE} is there`;
  if (p.how === 'note-unreadable') return `${p.file} is not there, and the note of which files were there before (${SEEN_FILE}) could not be read (${p.code})`;
  return `${p.file} is gone, though it was there at an earlier start`;
}
const WHAT_STOPS = 'this Mac approves no pairing code, sets no approver mark and confirms no Face ID passkey';
const UNTIL = `Until that is put right and the server restarted, ${WHAT_STOPS} (README: "${README_SECTION}")`;
const faults = problems => problems.map(problemWords).join('; ');
// What every refusal of a closed run says.
export const closedWords = problems => `pairing is closed on this server: ${faults(problems)}. ${UNTIL}`;
// The page for one file. With devices.json at fault no paired device is known at all.
export const pageWords = p => `JarvisOS pairing is closed: ${problemWords(p)}. Until that is put right at the Mac and the server restarted, ${WHAT_STOPS}${p.file === DEVICES_FILE ? ', and no paired device is known: every page asks to pair, and none can' : ''}. Nothing was changed on file. README: "${README_SECTION}".`;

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
export function createPairGuard({ notePath, now = () => Date.now(), log = console.log, logError = console.error, page = null, retryMs = PAGE_RETRY_MS, read = readFile, write = writeSeen, setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; } }) {
  let verdict = null;                       // null until `judge`: closed until then
  let note = { state: 'absent', seen: {} };  // the note as this run knows it
  let noteFailed = false;                   // a spell of the note not being written, said once
  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };

  // Add files to the note (its callers pass only files it lacks). Never throws: a note that can't be written is one log line a spell.
  async function keep(files) {
    const next = { ...note.seen };
    for (const file of files) next[file] = new Date(now()).toISOString();
    try {
      await write(notePath, next);
      note = { state: 'read', seen: next };
      noteFailed = false;
    } catch (err) {
      if (!noteFailed) logError(`pairing: the note that ${files.join(' and ')} ${files.length === 1 ? 'is' : 'are'} there could not be kept (${codeOf(err)}); a start that finds ${files.length === 1 ? 'it' : 'one'} gone while that lasts would take this for a new install`);
      noteFailed = true;
    }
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
  // be read is written anew only when both files were read, so it never comes to say less
  // than it may have said.
  function judge(files) {
    return serial(async () => {
      note = await readSeen(notePath, read);
      const found = judgePairFiles(files, note);
      verdict = { ...found, words: found.closed ? closedWords(found.problems) : null };
      const there = PAIR_FILES.filter(file => files?.[file]?.state === 'read');
      const missing = there.filter(file => !note.seen[file]);
      if (note.state === 'broken' ? there.length === PAIR_FILES.length : missing.length > 0) {
        if (note.state === 'broken') note = { state: 'absent', seen: {} };
        await keep(there.filter(file => !note.seen[file]));
      }
      if (typeof page === 'function') for (const p of found.problems) tell(p, 0);
      return verdict;
    });
  }

  // A store wrote its file: note it, the first time. Nothing before `judge` (the note is
  // not read yet, and a file read at this start is noted there), and nothing while the
  // note can't be read (it is put right by hand, or by a start that reads both files).
  function seen(file) {
    if (verdict === null || !PAIR_FILES.includes(file) || note.state === 'broken' || note.seen[file]) return queue;
    return serial(async () => { if (!note.seen[file]) await keep([file]); });
  }

  const closed = () => (verdict === null ? NOT_JUDGED : verdict.words);
  return { judge, seen, closed, problems: () => (verdict === null ? null : verdict.problems) };
}
