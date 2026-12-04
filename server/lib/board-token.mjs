// The board's write token (board aa307679; README "The board's write token").
//
// The board has one writer among the agents, the lead, and one file to write through
// (PUT /api/todos). But the port is on loopback, and a sandboxed command can still reach
// loopback, so any agent's `curl` could PUT the board. The token closes that: while its
// file exists, a board write is taken only
//
//   - with the file's token in the `X-Board-Token` header (the lead's write tool reads
//     the file; the sandbox and the agent fence keep every agent's hands off it), or
//   - from the page on a paired device: the chat's own rule (a paired device's cookie,
//     with the owner's tailnet login when one is set), which the owner's taps on the
//     Board tab already carry. A request that names a token is judged on the token
//     alone; a cookie never rescues a wrong one.
//
// Dormant by default. With no file, every write is taken exactly as before, and the
// file is looked for on each write (a board write is rare), so making it switches the
// token on and removing it switches it off again, with no restart.
//
// A file that is there but can't be used (a link, a second name, another owner, readable
// by others, empty, too short) never reads as "no file": it means the token was meant to
// be on, so a write that names a token is refused (503) until the file is fixed or
// removed.
//
// The same check stands on the acknowledgement routes (routes.mjs; board 3ad5dadb): an
// ack quiets a live alert's push, so it is no more any local program's to make than a
// board write is.
//
// The token never reaches a log line, an error, an event or an answer: this module keeps
// only its SHA-256, in memory (the last one stays, so a replaced token can be told from
// the same one read again; board e5e837ed, L1), compares digests in constant time, and
// every line and answer is fixed words.
import { open, constants } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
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

const sha256 = v => createHash('sha256').update(v).digest();
const broken = why => ({ state: 'broken', why });

// The token file as it is now: { state: 'off' } when there is none, { state: 'on',
// digest } when it holds a usable token, { state: 'broken', why } otherwise. `why` is
// fixed words (an error's code at most), never anything the file held.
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
    return { state: 'on', digest: sha256(token) };
  } catch (err) {
    return broken(`it could not be read (${err?.code ?? 'error'})`);
  } finally {
    await handle.close().catch(() => {});
  }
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
export const BOARD_REFUSALS = Object.freeze({
  none: { kind: 'none', status: 403, reason: 'with no write token', error: `the board takes writes only with its write token or from a paired device (${WHERE})` },
  wrong: { kind: 'wrong', status: 403, reason: 'with a wrong write token', error: `the write token is wrong (${WHERE})` },
  broken: { kind: 'broken', status: 503, reason: "while the write token file can't be used", error: "the board's write token file can't be used, so no token can be checked; the server log says why" }
});
// An ack or un-ack with neither the token nor a paired device: the same 403, in words
// that name what was asked. A wrong token and a broken file answer as on the board.
export const ACK_NO_TOKEN_ERROR = `an acknowledgement is taken only with the board's write token or from a paired device (${WHERE})`;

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
// What `onChange` hears, each a fixed word: a replaced token, and a token that was on
// and whose file is now gone (board writes are open again).
export const BOARD_TOKEN_CHANGES = Object.freeze(['token-changed', 'token-off']);

// Two SHA-256 digests, compared in constant time; anything else is not the same.
const isDigest = v => Buffer.isBuffer(v) && v.length === 32;
const sameDigest = (a, b) => isDigest(a) && isDigest(b) && timingSafeEqual(a, b);

// `pairedDevice(req)` says whether the request is the page's on a paired device
// (server.mjs passes the chat's read rule); without one, only the token writes.
// `check(req)` resolves to { ok: true, by: 'open' | 'token' | 'device' } or
// { ok: false, kind, status, reason, error }; it never throws. Each change of mode is one
// log line, the first read's included (`status()` at the start makes that read).
// `onChange(what)` hears one of BOARD_TOKEN_CHANGES and nothing else (server.mjs makes a
// Control Room event of it); it is not waited for, and what it throws is dropped. The
// first read of a run tells nothing: this server has no earlier token to compare with,
// so a file changed or removed while it was down shows only as the start's mode line.
export function createBoardAuth({ path = defaultBoardTokenPath(), pairedDevice = () => false, log = console.log, read = readBoardToken, home = homedir(), onChange = null } = {}) {
  const shown = path.startsWith(`${home}/`) ? `~/${path.slice(home.length + 1)}` : path;
  let last = null;
  // The last usable token's SHA-256, kept while this server runs (through a spell with
  // no file, or one that can't be used), so a token that comes back different is told.
  let lastDigest = null;
  // Whether a token has been on since the last time the file was gone.
  let wasOn = false;
  // No listener, or one that throws or rejects: nothing, and the check goes on.
  const tell = what => {
    try { Promise.resolve(onChange(what)).catch(() => {}); } catch { /* a listener never fails a check */ }
  };
  async function look() {
    let now;
    try { now = await read(path); } catch { now = broken('it could not be read (error)'); }
    const key = now.state === 'broken' ? `broken ${now.why}` : now.state;
    if (key !== last) {
      log(boardTokenLine(now, shown, { first: last === null }));
      last = key;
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
  const paired = req => {
    try { return pairedDevice(req) === true; } catch { return false; }
  };
  async function check(req) {
    const token = await state();
    if (token.state === 'off') return { ok: true, by: 'open' };
    const header = req?.headers?.[BOARD_TOKEN_HEADER];
    if (header === undefined) return paired(req) ? { ok: true, by: 'device' } : { ok: false, ...BOARD_REFUSALS.none };
    if (token.state === 'broken') return { ok: false, ...BOARD_REFUSALS.broken };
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
  return { check, status, view, path, shown };
}
