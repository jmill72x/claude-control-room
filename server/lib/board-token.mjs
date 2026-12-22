// The board's write token (board aa307679; README "The board's write token").
//
// The board has one writer among the agents, the lead, and one file to write through
// (PUT /api/todos). But the port is on loopback, and a sandboxed command can still reach
// loopback, so any agent's `curl` could PUT the board. The token closes that: while its
// file exists, a board write is taken only
//
//   - on the board's socket (the ingest's Unix socket, lib/ingest-socket.mjs; routes.mjs,
//     createIngestHandler), with the file's token in the `X-Board-Token` header: the
//     lead's write tool reads the file, and the sandbox and the agent fence keep every
//     agent's hands off the file and the socket both. The socket takes the token and
//     nothing else: a device's cookie is never looked at there (`checkSocket`); or
//   - on the TCP port, from the page on a paired device: the chat's own rule (a paired
//     device's cookie, with the owner's tailnet login when one is set), which the owner's
//     taps on the Board tab already carry (`check`).
//
// The TCP port takes no token at all (board ed679e56, 2026-12-22). While the file is
// there, usable or not, a request on that port that carries the header is refused and
// the header's value is never compared, so the port a sandboxed command can reach answers
// nothing about a guess, and a token sent there by mistake is refused loudly. Which of
// the two rules judges a request is fixed by the handler that ran (routes.mjs: the TCP
// handler calls `check`, the socket's calls `checkSocket`), never by anything the request
// says.
//
// Dormant by default. With no file, every write is taken exactly as before on both, and
// the file is looked for on each write (a board write is rare), so making it switches
// the token on and removing it switches it off again, with no restart.
//
// A file that is there but can't be used (a link, a second name, another owner, readable
// by others, empty, too short) never reads as "no file": it means the token was meant to
// be on, so every write on the socket is refused (503) until the file is fixed or
// removed, and the TCP port stays as strict as with a usable one.
//
// The TCP rule also stands on the acknowledgement routes and the archive's bring-back
// (routes.mjs; board 3ad5dadb): an ack quiets a live alert's push, so it is no more any
// local program's to make than a board write is. Neither is served on the socket, so
// with the token on both are a paired device's alone.
//
// The token never reaches a log line, an error, an event or an answer: this module keeps
// only its SHA-256, in memory (the last one stays, so a replaced token can be told from
// the same one read again; board e5e837ed, L1), compares digests in constant time, and
// every line and answer is fixed words.
import { open, constants, writeFile, rename, unlink } from 'node:fs/promises';
import { createHash, timingSafeEqual, randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PROXY_HEADERS } from './proxy-headers.mjs';

// Node lower-cases header names; a caller may write it `X-Board-Token`.
export const BOARD_TOKEN_HEADER = 'x-board-token';
// One line of printable ASCII with no spaces. 32 characters at least, so a file made by
// mistake (`touch`, a word) can never be a token; 43 is what 32 random bytes come to.
export const BOARD_TOKEN_MIN = 32;
export const BOARD_TOKEN_MAX = 512;
const FILE_MAX = 4096;
const TOKEN_SHAPE = new RegExp(`^[!-~]{${BOARD_TOKEN_MIN},${BOARD_TOKEN_MAX}}$`);

// Beside the server's sockets, in the owner's 0700 state folder.
export const defaultBoardTokenPath = (home = homedir()) => join(home, '.local', 'state', 'jarvis-os', 'board-token');

// Another path, for a scratch server only (Ultron's 12-15 M2 on board 1313b257). A
// variable that names a path with no file in it switches the token off, and under launchd
// a variable can come from outside the plist (`launchctl setenv` sets one for every job
// the user's launchd starts after it): so a server launchd started ignores the variable,
// says so in one line of fixed words (never its value), and reads the token's own path.
// Launchd's is a process whose parent is launchd itself (the plist's wrapper execs node,
// so the pid stays launchd's child), or one that carries a job's XPC_SERVICE_NAME (a
// shell in Terminal carries '0'), so a wrapper that someday doesn't exec is still caught.
// Tests that want another path pass it to createBoardAuth.
//
// Set aside only for this server's own job (board a56680f6, Ultron's 12-17 L1): its
// XPC_SERVICE_NAME must be `ownLabel`, the label of config's heal `self` target (the one
// heal-restart already checks). A start that looks like launchd's by the rule above but
// carries another label, or none, is not this job: a scratch server started from an app
// that sets its own XPC_SERVICE_NAME (iTerm's, a shell under some launchd job) or orphaned
// to launchd. Reading the live path there would read the live token and write or remove
// its live marker, so the server stops instead (`stop`), with one line of fixed words.
export const BOARD_TOKEN_ENV = 'JARVIS_OS_BOARD_TOKEN';
export const startedByLaunchd = ({ env = process.env, ppid = process.ppid } = {}) => ppid === 1
  || (typeof env?.XPC_SERVICE_NAME === 'string' && env.XPC_SERVICE_NAME !== '' && env.XPC_SERVICE_NAME !== '0');
export const BOARD_TOKEN_ENV_IGNORED_LINE = `board: ${BOARD_TOKEN_ENV} is set, and ignored because launchd started this server: the write token is read from its own path`;
export const BOARD_TOKEN_ENV_STOP_LINE = `board: ${BOARD_TOKEN_ENV} is set and this start looks like launchd's, but not like this server's own job (its XPC_SERVICE_NAME is not the label of config's heal self target, or there is none): the server stops rather than read the live write token file and its marker`;
// The exit status of that stop: EX_CONFIG.
export const BOARD_TOKEN_ENV_STOP_EXIT = 78;
// { path, ignored, stop }: `ignored` when the variable was set and this job's launchd
// start set it aside; `stop` (and no path) when a start that looks like launchd's is not
// this job's.
export function boardTokenPathFor({ env = process.env, ppid = process.ppid, home = homedir(), ownLabel = null } = {}) {
  const asked = env?.[BOARD_TOKEN_ENV];
  const own = defaultBoardTokenPath(home);
  if (typeof asked !== 'string' || asked === '') return { path: own, ignored: false, stop: false };
  if (!startedByLaunchd({ env, ppid })) return { path: asked, ignored: false, stop: false };
  if (typeof ownLabel === 'string' && ownLabel !== '' && env.XPC_SERVICE_NAME === ownLabel) return { path: own, ignored: true, stop: false };
  return { path: null, ignored: false, stop: true };
}

const sha256 = v => createHash('sha256').update(v).digest();
const broken = why => ({ state: 'broken', why });

// The token file as it is now: { state: 'off' } when there is none, { state: 'on',
// digest, file } when it holds a usable token, { state: 'broken', why } otherwise. `why`
// is fixed words (an error's code at most), never anything the file held. `file` is which
// file it was and when it was last written ({ ino, mtimeMs, ctimeMs }, from the same open
// the token was read through), for the marker below: nothing of its contents or size.
export async function readBoardToken(path, { uid = process.getuid?.(), openFile = open } = {}) {
  let handle;
  try {
    // NOFOLLOW: a link is never read. NONBLOCK: a FIFO put there can't hold the open.
    handle = await openFile(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (err) {
    if (err?.code === 'ENOENT') return { state: 'off' };
    if (err?.code === 'ELOOP' || err?.code === 'EMLINK') return broken('it is a link');
    return broken(`it could not be opened (${err?.code ?? 'error'})`);
  }
  try {
    const st = await handle.stat();
    if (!st.isFile()) return broken('it is not a regular file');
    // A second name (a hard link) is the same token readable at a path nothing guards
    // (board e5e837ed, L3): the one path is all the sandbox and the fence keep hands off.
    if (st.nlink > 1) return broken('it has more than one name (a hard link)');
    if (uid !== undefined && st.uid !== uid) return broken('it belongs to another user');
    if (st.mode & 0o077) return broken('others can read or write it (its mode must be 0600)');
    // One byte more than a file may hold is asked for, so a longer one is seen without
    // reading it all (and without trusting the size a moment ago).
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(FILE_MAX + 1), 0, FILE_MAX + 1, 0);
    if (bytesRead > FILE_MAX) return broken('it is too long');
    // The line break an editor or `echo` leaves is not part of the token.
    const token = buffer.subarray(0, bytesRead).toString('latin1').trim();
    if (token === '') return broken('it is empty');
    if (!TOKEN_SHAPE.test(token)) return broken(`it must hold one line of ${BOARD_TOKEN_MIN} to ${BOARD_TOKEN_MAX} printable characters with no spaces`);
    return { state: 'on', digest: sha256(token), file: { ino: st.ino, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs } };
  } catch (err) {
    return broken(`it could not be read (${err?.code ?? 'error'})`);
  } finally {
    await handle.close().catch(() => {});
  }
}

// ---- the marker: what a start can know of the last run (boards 01c44f6a, be178c63 B-L4) ----
//
// The token's digest lives in memory only, by design, so a server that starts has
// nothing to compare the file with: a token removed or replaced while it was down showed
// only as the start's mode line. The marker closes that without a hash. While a usable
// token is on, a small file beside it (`<token file>.was-on`, 0600) says so, and says
// which file it was and when it was last written (its inode number and its two times):
// facts `ls -li` prints, nothing of the token, not its length. At a start:
//
//   marker there, no token file           the file was removed while the server was down
//                                         (`token-off-down`); the marker goes once the
//                                         removal's push is over (below)
//   marker there with a removal's push    the last run saw the removal and stopped before
//   still owed, no token file             its push was over: the push goes on (`onOffOwed`),
//                                         and nothing is told again
//   marker there, a usable token whose    the file was written, or another put in its
//   file is not the one marked            place, while the server was down
//                                         (`token-written-down`). Whether the token in
//                                         it changed can't be known, and the words say so
//   marker there, the file can't be used  told as any file that can't be used
//                                         (`token-broken`); the marker stays
//   marker there with a removal's push,   that removal is over: a file came back after
//   a file there (usable or not; at a     it. The push is taken off the marker (a usable
//   start or any later look)              file's facts replace the old ones; an unusable
//                                         file keeps them), so it is never taken back for
//                                         a later removal (Ultron's 12-17 L1)
//   no marker                           nothing to tell: the token was not on when the
//                                         last run last looked (or this is the first run
//                                         with a marker at all)
//
// While running, the marker follows the file: written when a usable token is first seen
// or its file is another, removed when the file is gone (told then as `token-off`, as
// before). Since board 53607d86 (Ultron's 12-17 L3) a gone file's marker stays while its
// removal's push to the phone is owed (`holdOff`; lib/board-token-push.mjs), and holds
// what that push has done so far (`keepOff`: `{ ..., push: { ntfy, devices, feed } }`,
// each half's `end` once it is done, and `again: true` in `push` for a removal pushed
// anew: Ultron's 12-17 B1 and his lows on it),
// so a restart before the push is over goes on with it rather than losing it. The marker
// goes with the push's last record, in one step (`dropOff`; Ultron's 12-17 T1), or else at
// the first look after the push is over. It is advice for a start's one
// comparison and that push, never a rule: a write is checked
// against the token file alone. Whoever can write the folder can remove the marker with
// the token, and then nothing is told; the folder is the owner's (0700), the same trust
// the token file rests on.
export const defaultBoardMarkerPath = tokenPath => `${tokenPath}.was-on`;
export const MARKER_VERSION = 1;
const MARKER_MAX = 512;
const fileFacts = v => (v !== null && typeof v === 'object' && Number.isFinite(v.ino) && Number.isFinite(v.mtimeMs) && Number.isFinite(v.ctimeMs)
  ? { ino: v.ino, mtimeMs: v.mtimeMs, ctimeMs: v.ctimeMs } : null);
// Two readings of "which file": the same when both are known and agree, or neither is
// known (a reading with no facts can't show a change).
const sameFile = (a, b) => (a === null && b === null) || (a !== null && b !== null && a.ino === b.ino && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs);

// The marker as it is: { there: false } with none (or with something at its path that is
// not this user's own plain file: never followed, never trusted), { there: true, file,
// push } with one, `file` null when it doesn't hold the facts in the shape written here,
// `push` the removal's push it holds (a plain object, checked by its reader,
// lib/board-token-push.mjs carriedHalves), else null.
export async function readBoardMarker(path, { uid = process.getuid?.(), openFile = open } = {}) {
  let handle;
  try {
    handle = await openFile(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return { there: false };
  }
  try {
    const st = await handle.stat();
    if (!st.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o022)) return { there: false };
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(MARKER_MAX + 1), 0, MARKER_MAX + 1, 0);
    if (bytesRead > MARKER_MAX) return { there: true, file: null, push: null };
    let held = null;
    try { held = JSON.parse(buffer.subarray(0, bytesRead).toString('utf8')); } catch { held = null; }
    const ours = held?.v === MARKER_VERSION;
    const push = ours && held.push !== null && typeof held.push === 'object' && !Array.isArray(held.push) ? held.push : null;
    return { there: true, file: ours ? fileFacts(held) : null, push };
  } catch {
    return { there: false };
  } finally {
    await handle.close().catch(() => {});
  }
}

// Written through a new file of its own name and a rename, so a link left at the
// marker's path is replaced, never written through. `push`, when given, is a removal's
// push still owed (above).
export async function writeBoardMarker(path, file, push = null) {
  const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
  const body = `${JSON.stringify({ v: MARKER_VERSION, ...fileFacts(file), ...(push !== null && typeof push === 'object' ? { push } : {}) })}\n`;
  if (Buffer.byteLength(body) > MARKER_MAX) throw Object.assign(new Error('the marker would be too long'), { code: 'E2BIG' });
  try {
    await writeFile(tmp, body, { mode: 0o600, flag: 'wx' });
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}
export async function removeBoardMarker(path) {
  try { await unlink(path); } catch (err) { if (err?.code !== 'ENOENT') throw err; }
}

// Whether a header's value is the token: both sides hashed, then compared in constant
// time, so neither the token's length nor how much of a guess was right shows in the
// timing. A header sent twice arrives joined, and is simply wrong.
export function tokenMatches(header, digest) {
  if (typeof header !== 'string' || !Buffer.isBuffer(digest) || digest.length !== 32) return false;
  return timingSafeEqual(sha256(header), digest);
}

const WHERE = 'README, "The board\'s write token"';
// `kind` names the refusal for a count (lib/events.mjs, BOARD_REASONS): a fixed word.
// `none` is the TCP port's answer to a write that is not a paired device's; `wrong` and
// `broken` are the socket's.
export const BOARD_REFUSALS = Object.freeze({
  none: { kind: 'none', status: 403, reason: 'with no write token', error: `while the board's write token is on, this port takes a board write only from a paired device; the write token itself is taken on the board's socket (${WHERE})` },
  wrong: { kind: 'wrong', status: 403, reason: 'with a wrong write token', error: `the write token is wrong (${WHERE})` },
  broken: { kind: 'broken', status: 503, reason: "while the write token file can't be used", error: "the board's write token file can't be used, so no token can be checked; the server log says why" }
});
// The two refusals that come of where a write arrived (board ed679e56). Each `kind` is
// one of the three above, because that is the word the lead's event counts under
// (lib/events.mjs, BOARD_REASONS); the log's reason and the answer say which it was.
//   - on the socket, with the token on and no header: the socket takes the token only.
//   - on the TCP port, with the header there: never taken, never compared. Counted for
//     the event with the wrong tokens: a token where none is taken is either a guess or
//     a writer sending its token to the wrong place, and both want the same look.
export const BOARD_SOCKET_NO_TOKEN = Object.freeze({ kind: 'none', status: 403, reason: 'with no write token', error: `while the board's write token is on, the board's socket takes a write only with the write token (${WHERE})` });
export const BOARD_TOKEN_ON_TCP = Object.freeze({ kind: 'wrong', status: 403, reason: 'that carried a write token on the TCP port, where none is taken (it was not compared)', error: `this port takes no write token, and the one sent was not compared: the write token is taken on the board's socket only (${WHERE})` });
// Whether a request carries the token's header at all, whatever it holds.
export const carriesBoardToken = req => req?.headers?.[BOARD_TOKEN_HEADER] !== undefined;
// An ack or un-ack that is not a paired device's: the same 403, in words that name what
// was asked. (The acks are not served on the socket, so no token ever makes one.)
export const ACK_NO_TOKEN_ERROR = `while the board's write token is on, an acknowledgement is taken only from a paired device (${WHERE})`;

// What a refused write looked like, for its log line: fixed words that say which
// headers it carried, never what they held. Any caller can send any header, so this
// is a hint for the reader of the log, not a finding.
export function boardCaller(req) {
  const headers = req?.headers ?? {};
  if (headers.origin !== undefined) return "it carried a page's Origin";
  if (PROXY_HEADERS.some(name => headers[name] !== undefined)) return "it carried a proxy's headers";
  return 'from this machine, with no page or proxy headers';
}

// A refused write's log lines (lib/refusal-counts.mjs): the first of a route and
// reason at once, later ones counted, one line an hour at most.
const writes = n => `${n} ${n === 1 ? 'write' : 'writes'}`;
export const boardRefusalFirstLine = (path, reason) => `board: refused a write to ${path} ${reason}`;
export const BOARD_REFUSAL_WORDS = Object.freeze({
  count: (path, reason, count, total) => `board: refused ${count} more ${count === 1 ? 'write' : 'writes'} to ${path} ${reason} since the last such line (${total} since the start)`,
  other: (count, total, first, maxKeys) => `board: refused ${writes(count)} on other routes and reasons ${first ? 'past the first' : 'since the last such line'} (${total} since the start; the log names ${maxKeys} routes and reasons at most)`
});
// The same for a refusal that need not be a write, so the lines say "request": one the
// TCP port refused for the token's header alone, before any route (routes.mjs,
// createTokenOnTcpGuard; `path` there is one of a few fixed names, never the request's own
// path), and a read or write the socket refused for a proxy's header (createSocketBoard).
const requests = n => `${n} ${n === 1 ? 'request' : 'requests'}`;
export const boardRequestRefusalFirstLine = (path, reason) => `board: refused a request to ${path} ${reason}`;
export const BOARD_REQUEST_REFUSAL_WORDS = Object.freeze({
  count: (path, reason, count, total) => `board: refused ${count} more ${count === 1 ? 'request' : 'requests'} to ${path} ${reason} since the last such line (${total} since the start)`,
  other: (count, total, first, maxKeys) => `board: refused ${requests(count)} on other routes and reasons ${first ? 'past the first' : 'since the last such line'} (${total} since the start; the log names ${maxKeys} routes and reasons at most)`
});
// What a refused write on the socket looked like, for its log line: it came by the
// socket, which only the handler that ran can say (routes.mjs).
export const BOARD_SOCKET_CALLER = "on the board's socket";

// The board's modes, as log lines. `shown` is the file's path as a person writes it.
export function boardTokenLine(read, shown, { first = false } = {}) {
  if (read.state === 'on') return `board: writes need the write token (${shown}) or a paired device`;
  if (read.state === 'broken') return `board: the write token file (${shown}) can't be used: ${read.why}. A write that names a token is refused until the file is fixed or removed; a paired device's still goes through`;
  return first
    ? `board: no write token file (${shown}), so board writes are open, as before`
    : `board: the write token file (${shown}) is gone, so board writes are open again`;
}

// A token other than the last one this server read (board e5e837ed, L1): whoever put it
// there can write the board, and a writer still sending the old one is refused.
export const boardTokenChangedLine = shown => `board: the write token changed (${shown}): a write with the token it held before is refused from now on`;
// What `onChange` hears, each a fixed word: a replaced token; a token that was on and
// whose file is now gone (board writes are open again); a file that can't be used (board
// be178c63, Ultron's B-L1: each time it turns unusable, or unusable for another reason,
// the first read of a run included, since "the token was meant to be on and isn't" is
// true whenever it is seen); the marker's two findings at a start (above); and a marker
// that could not be written while a token is on (`marker-failed`; board d057ed73, Ultron's
// 12-05 L8: a folder put at the marker's path, or a state folder that can't be written,
// turned the marker off with one log line, and the next start would then say nothing of a
// token removed or written while the server was down).
//
// What the marker can't close (all three need a write inside the 0700 state folder, the
// trust the token file itself rests on, and each costs one false event, never a wrong
// answer to a write): a marker planted while the token is off reads at the next start as
// "removed while down"; one edited while the server runs reads at the next start as
// "written while down" (this run compares the file with what it wrote, held in memory);
// and one removed together with the token tells nothing.
export const BOARD_TOKEN_CHANGES = Object.freeze(['token-changed', 'token-off', 'token-broken', 'token-off-down', 'token-written-down', 'marker-failed']);
// The marker's findings at a start, as log lines.
export const boardTokenDownLine = (what, shown) => (what === 'token-off-down'
  ? `board: the write token file (${shown}) was removed while this server was down: a token was on when the last run last looked`
  : `board: the write token file (${shown}) was written, or another put in its place, while this server was down; whether the token in it changed is not known`);
export const boardMarkerFailedLine = code => `board: the write token's marker could not be kept (${code}); a token removed or written while this server is down will not be told at the next start`;

// Two SHA-256 digests, compared in constant time; anything else is not the same.
const isDigest = v => Buffer.isBuffer(v) && v.length === 32;
const sameDigest = (a, b) => isDigest(a) && isDigest(b) && timingSafeEqual(a, b);

// `pairedDevice(req)` says whether the request is the page's on a paired device
// (server.mjs passes the chat's read rule); without one, only the token writes.
// `check(req)` (the TCP port's) resolves to { ok: true, by: 'open' | 'device' } and
// `checkSocket(req)` (the socket's) to { ok: true, by: 'open' | 'token' }, or either to
// { ok: false, kind, status, reason, error }; neither ever throws. Each change of mode is one
// log line, the first read's included (`status()` at the start makes that read).
// `onChange(what)` hears one of BOARD_TOKEN_CHANGES and nothing else (server.mjs makes a
// Control Room event of it); it is not waited for, and what it throws is dropped. The
// first read of a run has no earlier token to compare with: what happened to the file
// while this server was down is told from the marker (above), when `marker` names its
// path (server.mjs passes defaultBoardMarkerPath; with none, as in most tests, nothing
// is kept and a start tells only a file that can't be used). `markerIo` is the marker's
// three file calls, for a test.
// The removal's push (lib/board-token-push.mjs; board 53607d86, Ultron's 12-17 L3):
// `holdOff()` answers true while a removal's push is owed, and the marker of a gone file
// stays until it answers false (a look after that removes it; it is asked during the look
// that tells `token-off`, after the telling). `keepOff(record)` writes what that push has
// done into the marker, while the file is gone and a marker is there; it resolves to
// whether it did. `dropOff(record)` writes the last record of a push that is over and
// removes the marker in the same step (Ultron's 12-17 T1), unless a removal's push is
// owed again by then; it resolves to whether the marker went. `onOffOwed(record)` hears, at a start, a marker that holds such a push
// with the file still gone, and answers true when it takes the push back; then the start
// tells no `token-off-down` (the last run told the removal), else it does (as for a push
// with nothing left to try in it).
export function createBoardAuth({ path = defaultBoardTokenPath(), pairedDevice = () => false, log = console.log, read = readBoardToken, home = homedir(), onChange = null, marker = null, markerIo = { read: readBoardMarker, write: writeBoardMarker, remove: removeBoardMarker }, holdOff = null, onOffOwed = null } = {}) {
  const shown = path.startsWith(`${home}/`) ? `~/${path.slice(home.length + 1)}` : path;
  let last = null;
  // The last usable token's SHA-256, kept while this server runs (through a spell with
  // no file, or one that can't be used), so a token that comes back different is told.
  let lastDigest = null;
  // Whether a token has been on since the last time the file was gone.
  let wasOn = false;
  // The marker as this run knows it: undefined before its one read, null for none,
  // else { file, push } (the token file's facts it holds, or null; a removal's push it
  // holds, or null).
  let marked;
  let markerFailed = false;
  // Whether this spell of the marker failing was told as an event (only while a token is on).
  let markerTold = false;
  // No listener, or one that throws or rejects: nothing, and the check goes on.
  const tell = what => {
    try { Promise.resolve(onChange(what)).catch(() => {}); } catch { /* a listener never fails a check */ }
  };
  // A hook that throws, or answers anything but true, is a no.
  const asks = (fn, ...args) => {
    try { return typeof fn === 'function' && fn(...args) === true; } catch { return false; }
  };
  // The marker's part of a look. It can't fail a check: a marker that can't be read is
  // none, and one that can't be written or removed is said once until it can.
  async function mark(now) {
    const seen = now.state === 'on' ? fileFacts(now.file) : null;
    if (marked === undefined) {
      let was = { there: false };
      try { was = await markerIo.read(marker); } catch { was = { there: false }; }
      marked = was?.there === true ? { file: fileFacts(was.file), push: was.push ?? null } : null;
      // A token was on when the last run last looked, and its file is still there (usable
      // or not): if it goes while this run watches, that is a token gone, told as
      // `token-off`, though this run never read it as on (a file found unusable at the
      // start and then removed would otherwise go without a word).
      if (marked !== null && now.state !== 'off') wasOn = true;
      if (marked !== null && now.state === 'off') {
        // The last run told this removal and stopped before its push was over: the push
        // goes on, and nothing is told twice (a push that was over, with how each half
        // ended kept, is taken too, and nothing is sent). A push its reader won't take (not
        // one of its records, or one with nothing left to try and some half's end not
        // known: Ultron's 12-17 B1) is told anew.
        if (marked.push === null || !asks(onOffOwed, marked.push)) {
          log(boardTokenDownLine('token-off-down', shown));
          tell('token-off-down');
        }
      } else if (marked !== null && now.state === 'on' && marked.file !== null && seen !== null && !sameFile(marked.file, seen)) {
        log(boardTokenDownLine('token-written-down', shown));
        tell('token-written-down');
      }
    }
    try {
      // (A marker that holds a push is always another file's: a removed file can't come
      // back with its inode number and both times the same.)
      if (now.state === 'on' && (marked === null || !sameFile(marked.file, seen))) {
        await markerIo.write(marker, seen);
        marked = { file: seen, push: null };
      } else if (now.state === 'off' && marked !== null && !asks(holdOff)) {
        await markerIo.remove(marker);
        marked = null;
      } else if (now.state !== 'off' && marked !== null && marked.push !== null) {
        // A removal's push on the marker with a file there now, at any look (a start's, or
        // one in this run after the file came back unusable while the push was owed): the
        // file came back after that removal, so the push it holds is a past removal's.
        // Left there, a start after the file goes again (while the server is down) would
        // take that old push back for the new removal: resume its halves, or find it over
        // and push nothing (Ultron's 12-17 L1 on board d89ab36f, and his L1-a on §127: at
        // every look, not only the first). The marker is rewritten with the same file's
        // facts and no push (a usable file is another, so the branch above gives it its
        // own facts, with no push). A write that fails is tried again at the next look. A
        // push still owed in this run goes on; its saves wait for the file to go again
        // (keepOff writes only then).
        await markerIo.write(marker, marked.file);
        marked = { file: marked.file, push: null };
      }
      markerFailed = false;
      markerTold = false;
    } catch (err) {
      if (!markerFailed) log(boardMarkerFailedLine(err?.code ?? 'error'));
      markerFailed = true;
      // With a token on, the marker is what a start would have compared with: say so once
      // a spell. (With the token gone it is the removal that failed, and the token's own
      // `token-off` has been told.)
      if (now.state === 'on' && !markerTold) { markerTold = true; tell('marker-failed'); }
    }
  }
  async function look() {
    let now;
    try { now = await read(path); } catch { now = broken('it could not be read (error)'); }
    const key = now.state === 'broken' ? `broken ${now.why}` : now.state;
    if (key !== last) {
      log(boardTokenLine(now, shown, { first: last === null }));
      last = key;
      if (now.state === 'broken') tell('token-broken');
    }
    if (now.state === 'on') {
      if (lastDigest !== null && !sameDigest(lastDigest, now.digest)) {
        log(boardTokenChangedLine(shown));
        tell('token-changed');
      }
      lastDigest = now.digest;
      wasOn = true;
    } else if (now.state === 'off' && wasOn) {
      wasOn = false;
      tell('token-off');
    }
    if (typeof marker === 'string') await mark(now);
    return now;
  }
  // One read at a time, in the order asked: two reads that overlapped could come back
  // out of order, and a change would then be told twice, or told backwards.
  let queue = Promise.resolve();
  const state = () => {
    const next = queue.then(look);
    queue = next.catch(() => {});
    return next;
  };
  // A removal's push, written into the marker of the gone file (in the same queue as the
  // reads, so it never lands between a look's read and its marker). Only while the last
  // look found no file and a marker is there: with the token back, the marker is the new
  // file's. A write that fails is said as any marker that can't be kept. The record is the
  // one handed over, as it was when handed: one that waited here behind a look can be
  // older than the push's state by then, and the push's next save (it saves at once when
  // a later removal joins its spell) is queued after it, so the marker ends current.
  const keepOff = record => {
    const next = queue.then(async () => {
      if (typeof marker !== 'string' || last !== 'off' || !marked) return false;
      try {
        await markerIo.write(marker, marked.file, record);
        marked = { file: marked.file, push: record };
        return true;
      } catch (err) {
        if (!markerFailed) log(boardMarkerFailedLine(err?.code ?? 'error'));
        markerFailed = true;
        return false;
      }
    });
    queue = next.catch(() => {});
    return next;
  };
  // A removal's push that is over: its last record written into the marker and the marker
  // removed, in one step of the same queue (Ultron's 12-17 T1 on board 419102e4). Before
  // board d89ab36f the record was one step and the removal came with the look after it, so a stop
  // between the two left a marker that told the next start the push was over, whatever
  // happened to the file in between. Now no look, and no other step, can come between
  // them; only a stop between the two file calls leaves that marker. The record goes first
  // so a removal that fails (said as any marker that can't be kept, and tried again by the
  // next look that finds the file gone) still leaves how the push ended for the next
  // start. Only while the last look found no file, a marker is there, and no removal's
  // push is owed: a later removal's spell, taken before this step ran, keeps the marker
  // for its own push. Resolves to whether the marker went.
  const dropOff = record => {
    const next = queue.then(async () => {
      if (typeof marker !== 'string' || last !== 'off' || !marked || asks(holdOff)) return false;
      try {
        await markerIo.write(marker, marked.file, record);
        marked = { file: marked.file, push: record };
      } catch { /* the removal below is what counts */ }
      try {
        await markerIo.remove(marker);
        marked = null;
        markerFailed = false;
        markerTold = false;
        return true;
      } catch (err) {
        if (!markerFailed) log(boardMarkerFailedLine(err?.code ?? 'error'));
        markerFailed = true;
        return false;
      }
    });
    queue = next.catch(() => {});
    return next;
  };
  const paired = req => {
    try { return pairedDevice(req) === true; } catch { return false; }
  };
  // The TCP port's rule. With a file there (usable or not) a request that carries the
  // token's header is refused before anything else, its value never read: this port
  // compares no token. Then a paired device's write is taken and any other is not.
  async function check(req) {
    const token = await state();
    if (token.state === 'off') return { ok: true, by: 'open' };
    if (carriesBoardToken(req)) return { ok: false, ...BOARD_TOKEN_ON_TCP };
    return paired(req) ? { ok: true, by: 'device' } : { ok: false, ...BOARD_REFUSALS.none };
  }
  // The socket's rule: the token and nothing else. The device check is never asked, so a
  // cookie counts for nothing here; a file that can't be used refuses every write.
  async function checkSocket(req) {
    const token = await state();
    if (token.state === 'off') return { ok: true, by: 'open' };
    if (token.state === 'broken') return { ok: false, ...BOARD_REFUSALS.broken };
    const header = req?.headers?.[BOARD_TOKEN_HEADER];
    if (header === undefined) return { ok: false, ...BOARD_SOCKET_NO_TOKEN };
    return tokenMatches(header, token.digest) ? { ok: true, by: 'token' } : { ok: false, ...BOARD_REFUSALS.wrong };
  }
  // The mode now ('off', 'on' or 'broken'), logging it when it changed.
  const status = async () => (await state()).state;
  // The mode for the health strip (board e5e837ed, L4): the state, and for a file that
  // can't be used the fixed words that say why. Never the token, its hash or the path.
  const view = async () => {
    const now = await state();
    if (now.state === 'on' || now.state === 'off') return { state: now.state };
    return { state: 'broken', why: String(now.why) };
  };
  return { check, checkSocket, status, view, keepOff, dropOff, path, shown };
}
