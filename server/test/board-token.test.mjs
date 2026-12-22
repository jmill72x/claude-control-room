// The board's write token (lib/board-token.mjs, routes.mjs; board aa307679): while the
// token's file exists, a board write needs the token, on the board's socket, or a paired
// device, on the TCP port (board ed679e56; the whole table is in board-socket.test.mjs);
// with no file the board takes writes exactly as before. Every test here runs against a
// throwaway store and a token file in a temp folder, and the HTTP tests against their
// own server on a random port and their own scratch socket in that folder, never the
// live board on :8322, the real token file or the real ingest.sock.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, constants, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { createTodoStore, ARCHIVE_QUIET_MS } from '../todos.mjs';
import { createAckStore } from '../acks.mjs';
import { createCache } from '../cache.mjs';
import { createHandler, createIngestHandler, dropBody, REFUSED_DRAIN_MS, REFUSED_DRAINS_MAX, stampWriteBy, BOARD_WRITE_BY_HEADER, BOARD_WRITE_BY } from '../routes.mjs';
import { createDeviceStore, COOKIE_NAME } from '../lib/chat-devices.mjs';
import { deviceReadGuard } from '../lib/feed-routes.mjs';
import {
  BOARD_TOKEN_HEADER, BOARD_TOKEN_MIN, BOARD_TOKEN_MAX, BOARD_REFUSALS, BOARD_REFUSAL_WORDS, ACK_NO_TOKEN_ERROR, BOARD_TOKEN_CHANGES,
  BOARD_SOCKET_NO_TOKEN, BOARD_TOKEN_ON_TCP, BOARD_SOCKET_CALLER, boardRequestRefusalFirstLine, BOARD_REQUEST_REFUSAL_WORDS,
  defaultBoardTokenPath, readBoardToken, tokenMatches, boardCaller, boardTokenLine, boardTokenChangedLine, createBoardAuth,
  defaultBoardMarkerPath, readBoardMarker, writeBoardMarker, removeBoardMarker, MARKER_VERSION, boardTokenDownLine, boardMarkerFailedLine,
  BOARD_TOKEN_ENV, BOARD_TOKEN_ENV_IGNORED_LINE, BOARD_TOKEN_ENV_STOP_LINE, BOARD_TOKEN_ENV_STOP_EXIT, boardTokenPathFor, startedByLaunchd
} from '../lib/board-token.mjs';
import { holdBoardTold, flushBoardTold } from '../lib/board-told.mjs';
import { viaSocket } from './helpers/unix-fetch.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'ccr-token-'));
const newToken = () => randomBytes(32).toString('base64url');
const sha256 = v => createHash('sha256').update(v).digest();
// A token file as a person would make it. The mode is set after the write, so the
// run's umask can't change what the test meant.
const put = (path, text, mode = 0o600) => { writeFileSync(path, text); chmodSync(path, mode); return path; };

// ---- the file ----

test('the header is x-board-token, and the file sits beside the server\'s sockets', () => {
  assert.equal(BOARD_TOKEN_HEADER, 'x-board-token');
  assert.equal(defaultBoardTokenPath('/Users/someone'), '/Users/someone/.local/state/jarvis-os/board-token');
});

test('no file: off. A file with a token: on, holding only its SHA-256 and which file it was', async () => {
  const path = join(dir(), 'board-token');
  assert.deepEqual(await readBoardToken(path), { state: 'off' });
  assert.deepEqual(await readBoardToken(join(dir(), 'no-such-folder', 'board-token')), { state: 'off' });
  const token = newToken();
  put(path, token);
  const read = await readBoardToken(path);
  assert.deepEqual(Object.keys(read).sort(), ['digest', 'file', 'state']);
  assert.equal(read.state, 'on');
  assert.ok(read.digest.equals(sha256(token)));
  // Which file, and when it was last written: what `ls -li` prints, for the marker. Not
  // its size (the token's length), and nothing it holds.
  const st = statSync(path);
  assert.deepEqual(read.file, { ino: st.ino, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs });
});

test('the line break an editor leaves is not part of the token', async () => {
  const token = newToken();
  for (const text of [`${token}\n`, `${token}\r\n`, `\n${token}\n\n`, `  ${token}  `]) {
    const read = await readBoardToken(put(join(dir(), 'board-token'), text));
    assert.equal(read.state, 'on', JSON.stringify(text.replace(token, 'T')));
    assert.ok(read.digest.equals(sha256(token)));
  }
});

test('a file anyone else can read or write is not a token file', async () => {
  const token = newToken();
  for (const mode of [0o644, 0o640, 0o604, 0o660, 0o606, 0o620, 0o602, 0o610, 0o601]) {
    const read = await readBoardToken(put(join(dir(), 'board-token'), token, mode));
    assert.equal(read.state, 'broken', mode.toString(8));
    assert.match(read.why, /mode must be 0600/);
    assert.ok(!read.why.includes(token));
  }
  // The owner's own bits don't matter (0400 is fine).
  assert.equal((await readBoardToken(put(join(dir(), 'board-token'), token, 0o400))).state, 'on');
});

test('a file of another user is not a token file', async () => {
  const path = put(join(dir(), 'board-token'), newToken());
  const read = await readBoardToken(path, { uid: process.getuid() + 1 });
  assert.deepEqual(read, { state: 'broken', why: 'it belongs to another user' });
  assert.equal((await readBoardToken(path, { uid: process.getuid() })).state, 'on');
});

test('a link is never followed, to a good token file or to nothing: broken, never off', async () => {
  const d = dir();
  const real = put(join(d, 'real'), newToken());
  symlinkSync(real, join(d, 'board-token'));
  assert.deepEqual(await readBoardToken(join(d, 'board-token')), { state: 'broken', why: 'it is a link' });
  symlinkSync(join(d, 'nothing-here'), join(d, 'dangling'));
  assert.deepEqual(await readBoardToken(join(d, 'dangling')), { state: 'broken', why: 'it is a link' });
});

test('a file with a second name (a hard link) is broken, never read: the token would be readable at a path nothing guards', async () => {
  const d = dir();
  const token = newToken();
  const path = put(join(d, 'board-token'), token);
  assert.equal((await readBoardToken(path)).state, 'on');
  linkSync(path, join(d, 'a-copy-by-another-name'));
  assert.deepEqual(await readBoardToken(path), { state: 'broken', why: 'it has more than one name (a hard link)' });
  // The other name is no token file either, and a third name changes nothing.
  assert.equal((await readBoardToken(join(d, 'a-copy-by-another-name'))).state, 'broken');
  linkSync(path, join(d, 'and-another'));
  assert.equal((await readBoardToken(path)).state, 'broken');
  // With the other names gone it is a token file again: the file is fixed, not replaced.
  rmSync(join(d, 'a-copy-by-another-name'));
  assert.equal((await readBoardToken(path)).state, 'broken', 'two names are still more than one');
  rmSync(join(d, 'and-another'));
  const read = await readBoardToken(path);
  assert.equal(read.state, 'on');
  assert.ok(read.digest.equals(sha256(token)));
  // The count is the open file's own (fstat), and it is checked before the file is read.
  let reads = 0;
  const handle = {
    stat: async () => ({ isFile: () => true, uid: process.getuid(), mode: 0o100600, nlink: 2 }),
    read: async () => { reads += 1; return { bytesRead: 0, buffer: Buffer.alloc(0) }; },
    close: async () => {}
  };
  assert.deepEqual(await readBoardToken('/nowhere/board-token', { openFile: async () => handle }), { state: 'broken', why: 'it has more than one name (a hard link)' });
  assert.equal(reads, 0);
});

test('a hard-linked token file fails closed: on the socket 503 for its own token, on the port 403, and the line says why', async () => {
  const token = newToken();
  const s = await serve({ token });
  assert.equal((await s.sock(B, { 'X-Board-Token': token })).status, 200);
  linkSync(s.tokenPath, join(s.d, 'second-name'));
  const named = await s.sock(A, { 'X-Board-Token': token });
  assert.equal(named.status, 503);
  assert.deepEqual(await named.json(), { error: BOARD_REFUSALS.broken.error });
  assert.equal((await s.sock(A)).status, 503, 'with no token too: nothing can be checked');
  assert.equal((await s.send(A)).status, 403);
  const onPort = await s.send(A, { 'X-Board-Token': token });
  assert.deepEqual([onPort.status, await onPort.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
  assert.deepEqual(s.onDisk(), B);
  assert.ok(s.lines.includes("board: the write token file (~/board-token) can't be used: it has more than one name (a hard link). Until it is fixed or removed, every write on the board's socket is refused, with a token or without; only the page on a paired device can write"));
});

test('a folder or a FIFO at the path is broken, and a FIFO never holds the read', async () => {
  const d = dir();
  mkdirSync(join(d, 'board-token'));
  assert.deepEqual(await readBoardToken(join(d, 'board-token')), { state: 'broken', why: 'it is not a regular file' });
  if (!existsSync('/usr/bin/mkfifo')) return;
  const fifo = join(d, 'fifo');
  execFileSync('/usr/bin/mkfifo', ['-m', '600', fifo]);
  const t0 = Date.now();
  let read;
  try {
    read = await Promise.race([readBoardToken(fifo), new Promise(r => setTimeout(() => r('held'), 2000).unref())]);
  } finally {
    // An open that did block is let go, so a failing run still ends: a writer's open
    // ends a reader's wait (and fails at once, harmlessly, when nobody waits).
    try { closeSync(openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK)); } catch { /* no reader was waiting */ }
  }
  assert.deepEqual(read, { state: 'broken', why: 'it is not a regular file' });
  assert.ok(Date.now() - t0 < 1500);
});

test('an empty file, a short one, one with a space, two lines or other bytes: broken, and the reason never quotes the file', async () => {
  const token = newToken();
  const short = 'a'.repeat(BOARD_TOKEN_MIN - 1);
  const cases = [
    ['', /it is empty/],
    ['\n', /it is empty/],
    ['   \n', /it is empty/],
    [short, /one line of 32 to 512 printable characters/],
    [`${token} ${token}`, /printable characters with no spaces/],
    [`${token}\n${token}\n`, /one line/],
    [`${token}\tx`, /one line/],
    [token + String.fromCodePoint(0xe9), /printable/],
    [token + String.fromCodePoint(0), /printable/],
    ['b'.repeat(BOARD_TOKEN_MAX + 1), /one line of 32 to 512/],
    ['c'.repeat(4097), /it is too long/],
    [`${'d'.repeat(40)}\n`.repeat(200), /it is too long/]
  ];
  for (const [text, why] of cases) {
    const read = await readBoardToken(put(join(dir(), 'board-token'), text));
    assert.equal(read.state, 'broken', JSON.stringify(text.slice(0, 20)));
    assert.ok(why.test(read.why), `${JSON.stringify(text.slice(0, 20))}: ${read.why}`);
    const held = text.trim();
    if (held.length >= 8) assert.ok(!read.why.includes(held.slice(0, 8)), 'the reason quotes the file');
  }
  // The edges that are tokens.
  assert.equal((await readBoardToken(put(join(dir(), 'board-token'), 'a'.repeat(BOARD_TOKEN_MIN)))).state, 'on');
  assert.equal((await readBoardToken(put(join(dir(), 'board-token'), 'b'.repeat(BOARD_TOKEN_MAX)))).state, 'on');
  assert.equal((await readBoardToken(put(join(dir(), 'board-token'), `${'!~'.repeat(20)}\n`))).state, 'on');
});

test('a file that can\'t be opened is broken with the error\'s code, not off', async () => {
  if (process.getuid() === 0) return; // root opens anything
  const path = put(join(dir(), 'board-token'), newToken(), 0o000);
  try {
    assert.deepEqual(await readBoardToken(path), { state: 'broken', why: 'it could not be opened (EACCES)' });
  } finally { chmodSync(path, 0o600); }
});

test('a file of exactly the longest size is read; one byte more is too long', async () => {
  const token = 'b'.repeat(BOARD_TOKEN_MAX);
  const at = await readBoardToken(put(join(dir(), 'board-token'), token + '\n'.repeat(4096 - BOARD_TOKEN_MAX)));
  assert.equal(at.state, 'on');
  assert.ok(at.digest.equals(sha256(token)));
  const over = await readBoardToken(put(join(dir(), 'board-token'), token + '\n'.repeat(4097 - BOARD_TOKEN_MAX)));
  assert.deepEqual(over, { state: 'broken', why: 'it is too long' });
});

test('a file that opens and then can\'t be read is broken with the error\'s code, and is closed', async () => {
  const token = newToken();
  const failing = (at, code) => {
    const seen = { closed: 0 };
    const fail = () => { throw Object.assign(new Error(`a failure that quotes ${token}`), code ? { code } : {}); };
    const handle = {
      stat: async () => (at === 'stat' ? fail() : { isFile: () => true, uid: process.getuid(), mode: 0o100600, size: token.length }),
      read: async () => fail(),
      close: async () => { seen.closed += 1; }
    };
    return { seen, openFile: async () => handle };
  };
  for (const [at, code, why] of [['stat', 'EIO', 'it could not be read (EIO)'], ['read', 'EISDIR', 'it could not be read (EISDIR)'], ['read', null, 'it could not be read (error)']]) {
    const { seen, openFile } = failing(at, code);
    assert.deepEqual(await readBoardToken('/nowhere/board-token', { openFile }), { state: 'broken', why });
    assert.equal(seen.closed, 1);
  }
  // A close that fails changes nothing.
  const handle = { stat: async () => { throw new Error('x'); }, close: async () => { throw new Error('y'); } };
  assert.equal((await readBoardToken('/nowhere/board-token', { openFile: async () => handle })).state, 'broken');
});

// ---- the comparison ----

test('tokenMatches: only the exact token, and never a value that is not one header', () => {
  const token = newToken();
  const digest = sha256(token);
  assert.equal(tokenMatches(token, digest), true);
  for (const wrong of [token.slice(0, -1), `${token}x`, ` ${token}`, token.toUpperCase() === token ? token.toLowerCase() : token.toUpperCase(), '', `${token}, ${token}`, newToken()]) {
    assert.equal(tokenMatches(wrong, digest), false, wrong.length);
  }
  for (const odd of [undefined, null, 7, [token], { token }, Buffer.from(token)]) assert.equal(tokenMatches(odd, digest), false);
  // Never a comparison against something that is not a SHA-256.
  for (const odd of [undefined, null, token, Buffer.alloc(0), Buffer.from(token), digest.subarray(0, 31)]) assert.equal(tokenMatches(token, odd), false);
});

test('the module compares digests with timingSafeEqual and never the token as text', async () => {
  const src = (await readFile(new URL('../lib/board-token.mjs', import.meta.url), 'utf8'))
    .split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  // The whole comparison: a type check, then two digests in constant time.
  const body = src.slice(src.indexOf('export function tokenMatches('), src.indexOf('const WHERE'));
  assert.equal(body.replace(/\s+/g, ' ').trim(), "export function tokenMatches(header, digest) { if (typeof header !== 'string' || !Buffer.isBuffer(digest) || digest.length !== 32) return false; return timingSafeEqual(sha256(header), digest); }");
  // It is the only place the header's value is used, and the only comparison of it: no
  // other equality, search or buffer compare in the module. The file's digest is used
  // in one more place (board e5e837ed, L1): the last one read is kept, and the next is
  // compared with it, digest to digest in constant time, to tell a replaced token.
  assert.equal(src.match(/timingSafeEqual\(/g).length, 2, 'tokenMatches, and sameDigest for the replaced-token check');
  assert.match(src, /const sameDigest = \(a, b\) => isDigest\(a\) && isDigest\(b\) && timingSafeEqual\(a, b\);/);
  assert.equal(src.match(/sameDigest\(/g).length, 1, 'its one call');
  assert.match(src, /if \(lastDigest !== null && !sameDigest\(lastDigest, now\.digest\)\) \{/);
  assert.equal(src.match(/tokenMatches\(/g).length, 2, 'its definition and the socket check\'s one call');
  assert.match(src, /return tokenMatches\(header, token\.digest\) \? \{ ok: true, by: 'token' \} : \{ ok: false, \.\.\.BOARD_REFUSALS\.wrong \};/);
  // The TCP port's rule (board ed679e56) reads no header's value and compares nothing: it
  // asks whether the token's header is there at all, and then only the device check.
  const tcp = src.slice(src.indexOf('async function check(req) {'), src.indexOf('async function checkSocket(req) {'));
  assert.equal(tcp.replace(/\s+/g, ' ').trim(), "async function check(req) { const token = await state(); if (token.state === 'off') return { ok: true, by: 'open' }; if (carriesBoardToken(req)) return { ok: false, ...BOARD_TOKEN_ON_TCP }; return paired(req) ? { ok: true, by: 'device' } : { ok: false, ...BOARD_REFUSALS.none }; }");
  assert.match(src, /export const carriesBoardToken = req => req\?\.headers\?\.\[BOARD_TOKEN_HEADER\] !== undefined;/);
  // The socket's rule is the only one that reads the value, and it never asks the device check.
  const sock = src.slice(src.indexOf('async function checkSocket(req) {'), src.indexOf('const status = async'));
  assert.equal(sock.replace(/\s+/g, ' ').trim(), "async function checkSocket(req) { const token = await state(); if (token.state === 'off') return { ok: true, by: 'open' }; if (token.state === 'broken') return { ok: false, ...BOARD_REFUSALS.broken }; const header = req?.headers?.[BOARD_TOKEN_HEADER]; if (header === undefined) return { ok: false, ...BOARD_SOCKET_NO_TOKEN }; return tokenMatches(header, token.digest) ? { ok: true, by: 'token' } : { ok: false, ...BOARD_REFUSALS.wrong }; }");
  assert.equal(src.match(/\[BOARD_TOKEN_HEADER\]/g).length, 2, 'carriesBoardToken and the socket check\'s one read');
  assert.equal(src.match(/\bpaired\(/g).length, 1, 'the device check is asked in one place, the TCP port\'s rule');
  assert.equal(src.match(/\bheader\b/g).length, 6, 'the header is used somewhere new: read this test before changing the count');
  assert.equal(src.match(/\bdigest\b/g).length, 9, 'the digest is used somewhere new: read this test before changing the count');
  assert.equal(src.match(/\blastDigest\b/g).length, 4, 'the kept digest is used somewhere new: read this test before changing the count');
  assert.ok(!/\.equals\(|\.compare\(|localeCompare|indexOf\(|includes\(|startsWith\('[^`]|endsWith\(/.test(src.replace('path.startsWith(`${home}/`)', '')));
  // The log calls take lines built from the mode, the path and an error's code, nothing
  // else, and what a listener or the health strip is handed is a fixed word or the mode.
  assert.deepEqual(src.match(/\blog\([^\n]*/g), [
    "log(boardTokenDownLine('token-off-down', shown));", "log(boardTokenDownLine('token-written-down', shown));", "log(boardMarkerFailedLine(err?.code ?? 'error'));",
    'log(boardTokenLine(now, shown, { first: last === null }));', 'log(boardTokenChangedLine(shown));',
    "log(boardMarkerFailedLine(err?.code ?? 'error'));", "log(boardMarkerFailedLine(err?.code ?? 'error'));"
  ]);
  assert.deepEqual(src.match(/\btell\('[^']*'\)/g), ["tell('token-off-down')", "tell('token-written-down')", "tell('marker-failed')", "tell('token-broken')", "tell('token-changed')", "tell('token-off')"]);
  // The marker holds the file's facts and a version: the digest is nowhere near it.
  const marker = src.slice(src.indexOf('export const defaultBoardMarkerPath'), src.indexOf('export function tokenMatches('));
  assert.ok(marker.length > 0 && !/digest|sha256|token\b(?!Path)/i.test(marker.replace(/tokenPath/g, '')), 'the marker\'s code names the token or a digest');
  const mark = src.slice(src.indexOf('async function mark(now)'), src.indexOf('async function look()'));
  assert.ok(mark.length > 0 && !/digest/i.test(mark), 'the marker\'s step reads a digest');
  assert.match(src, /try \{ Promise\.resolve\(onChange\(what\)\)\.catch\(\(\) => \{\}\); \} catch \{/);
  const view = src.slice(src.indexOf('const view = async'), src.indexOf('return { check, checkSocket, status, view, keepOff, dropOff, path, shown };'));
  assert.ok(view.length > 0 && !/digest|path/i.test(view), 'the view holds more than the mode');
});

// ---- the check ----

const reqOf = (headers = {}) => ({ headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])) });
function authIn(d, opts = {}) {
  const lines = [];
  const auth = createBoardAuth({ path: join(d, 'board-token'), log: l => lines.push(l), home: d, ...opts });
  return { auth, lines, path: join(d, 'board-token') };
}

test('dormant: with no file every write is taken, whatever it carries, and the first line says so once', async () => {
  const { auth, lines } = authIn(dir());
  assert.equal(await auth.status(), 'off');
  let asked = 0;
  const counted = authIn(dir(), { pairedDevice: () => { asked += 1; return true; } }).auth;
  for (const headers of [{}, { 'X-Board-Token': 'anything' }, { 'X-Board-Token': '' }, { Origin: 'http://elsewhere.example' }, { Cookie: 'paired' }]) {
    assert.deepEqual(await auth.check(reqOf(headers)), { ok: true, by: 'open' });
    assert.deepEqual(await auth.checkSocket(reqOf(headers)), { ok: true, by: 'open' });
    assert.deepEqual(await counted.check(reqOf(headers)), { ok: true, by: 'open' });
  }
  assert.equal(asked, 0, 'with no file the device check is never asked: open is open');
  assert.deepEqual(lines, ['board: no write token file (~/board-token), so board writes are open, as before']);
});

test('on, the socket\'s rule: the token writes, a wrong or missing one does not, and a paired device counts for nothing', async () => {
  const d = dir();
  const token = newToken();
  put(join(d, 'board-token'), `${token}\n`);
  let asked = 0;
  const { auth, lines } = authIn(d, { pairedDevice: () => { asked += 1; return true; } });
  assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': token })), { ok: true, by: 'token' });
  assert.deepEqual(await auth.checkSocket(reqOf({})), { ok: false, ...BOARD_SOCKET_NO_TOKEN });
  assert.deepEqual(await auth.checkSocket(reqOf({ Cookie: 'paired' })), { ok: false, ...BOARD_SOCKET_NO_TOKEN });
  assert.deepEqual(await auth.checkSocket(undefined), { ok: false, ...BOARD_SOCKET_NO_TOKEN });
  assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': newToken() })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': '' })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': `${token}, ${token}` })), { ok: false, ...BOARD_REFUSALS.wrong });
  // A cookie never rescues a wrong token, and adds nothing to the right one.
  assert.deepEqual(await auth.checkSocket(reqOf({ Cookie: 'paired', 'X-Board-Token': newToken() })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.deepEqual(await auth.checkSocket(reqOf({ Cookie: 'paired', 'X-Board-Token': token })), { ok: true, by: 'token' });
  assert.equal(asked, 0, 'the socket never asks whether the request is a paired device\'s');
  assert.deepEqual(lines, ['board: writes need the write token (~/board-token) or a paired device']);
  assert.deepEqual([BOARD_REFUSALS.none.status, BOARD_REFUSALS.wrong.status, BOARD_REFUSALS.broken.status, BOARD_SOCKET_NO_TOKEN.status, BOARD_TOKEN_ON_TCP.status], [403, 403, 503, 403, 403]);
});

test('on, the TCP port\'s rule: a paired device writes, nothing else does, and a request that carries a token is refused unread, the right token too', async () => {
  const d = dir();
  const token = newToken();
  put(join(d, 'board-token'), `${token}\n`);
  let paired = false;
  let asked = 0;
  // A read that hands back no digest at all: the port's answer can't depend on one.
  const { auth } = authIn(d, { pairedDevice: () => { asked += 1; return paired; } });
  assert.deepEqual(await auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
  assert.deepEqual(await auth.check(undefined), { ok: false, ...BOARD_REFUSALS.none });
  paired = true;
  assert.deepEqual(await auth.check(reqOf({})), { ok: true, by: 'device' });
  assert.equal(asked, 3);
  // With the header there, whatever it holds and whoever sent it: the same refusal, and
  // the device check is not even asked.
  for (const value of [token, newToken(), '', 'x', `${token}, ${token}`]) {
    for (const more of [{}, { Cookie: 'paired' }, { Origin: 'http://127.0.0.1:1' }]) {
      assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': value, ...more })), { ok: false, ...BOARD_TOKEN_ON_TCP });
    }
  }
  assert.equal(asked, 3);
  // Not compared: an auth whose reads hold no digest answers the right token the same way.
  const blind = createBoardAuth({ path: join(d, 'board-token'), log: () => {}, home: d, pairedDevice: () => true, read: async () => ({ state: 'on', digest: null, file: null }) });
  assert.deepEqual(await blind.check(reqOf({ 'X-Board-Token': token })), { ok: false, ...BOARD_TOKEN_ON_TCP });
  assert.deepEqual(await blind.check(reqOf({})), { ok: true, by: 'device' });
  assert.deepEqual([BOARD_TOKEN_ON_TCP.kind, BOARD_SOCKET_NO_TOKEN.kind], ['port', 'none'], 'never compared, so never counted as wrong');
  assert.ok(Object.isFrozen(BOARD_TOKEN_ON_TCP) && Object.isFrozen(BOARD_SOCKET_NO_TOKEN));
});

test('a device check that throws, or answers anything but true, is not a paired device', async () => {
  const d = dir();
  put(join(d, 'board-token'), newToken());
  for (const pairedDevice of [() => { throw new Error('not paired'); }, () => 1, () => 'yes', () => ({}), () => undefined, () => Promise.resolve(true)]) {
    const { auth } = authIn(d, { pairedDevice });
    assert.deepEqual(await auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
  }
  // With no device check at all, only the token writes.
  assert.deepEqual(await authIn(d).auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
});

test('the file is read on each write: made, changed and removed with no restart, one line per change', async () => {
  const d = dir();
  const { auth, lines, path } = authIn(d);
  const first = newToken(), second = newToken();
  assert.equal((await auth.check(reqOf({}))).by, 'open');
  put(path, first);
  assert.deepEqual(await auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
  assert.equal((await auth.checkSocket(reqOf({ 'X-Board-Token': first }))).by, 'token');
  put(path, second);
  assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': first })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.equal((await auth.checkSocket(reqOf({ 'X-Board-Token': second }))).by, 'token');
  rmSync(path);
  assert.equal((await auth.check(reqOf({}))).by, 'open');
  assert.equal(await auth.status(), 'off');
  assert.deepEqual(lines, [
    'board: no write token file (~/board-token), so board writes are open, as before',
    'board: writes need the write token (~/board-token) or a paired device',
    'board: the write token changed (~/board-token): a write with the token it held before is refused from now on',
    'board: the write token file (~/board-token) is gone, so board writes are open again'
  ]);
  for (const line of lines) assert.ok(!line.includes(first) && !line.includes(second));
});

// ---- a replaced token and a removed file are told (board e5e837ed, L1) ----

// An auth whose `onChange` is recorded. `settle` lets the listener's own turn run.
function watched(d, opts = {}) {
  const told = [];
  const a = authIn(d, { onChange: (...args) => { told.push(args); }, ...opts });
  return { ...a, told, settle: () => new Promise(r => setImmediate(r)) };
}

test('a replaced token: one "changed" line and one "token-changed", told once, and only when the token differs', async () => {
  const d = dir();
  const first = newToken(), second = newToken();
  const { auth, lines, told, path, settle } = watched(d);
  put(path, first);
  assert.equal(await auth.status(), 'on');
  await settle();
  assert.deepEqual(told, [], 'the first read of a run tells nothing');
  // The same token read again, or written again (a new file with the same line): nothing.
  assert.equal(await auth.status(), 'on');
  rmSync(path);
  put(path, `${first}\n`);
  assert.equal((await auth.checkSocket(reqOf({ 'X-Board-Token': first }))).by, 'token');
  await settle();
  assert.deepEqual(told, []);
  assert.equal(lines.length, 1);
  // Replaced in place: told on the next look, whoever asks (a write, or the health strip's view).
  put(path, second);
  assert.deepEqual(await auth.view(), { state: 'on' });
  await settle();
  assert.deepEqual(told, [['token-changed']]);
  assert.deepEqual(lines.slice(1), ['board: the write token changed (~/board-token): a write with the token it held before is refused from now on']);
  // Read again: the new token is now the one it holds, and nothing more is told.
  assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': first })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.equal((await auth.checkSocket(reqOf({ 'X-Board-Token': second }))).by, 'token');
  await settle();
  assert.equal(told.length, 1);
  assert.equal(lines.length, 2);
  // And back to the first: a change again.
  put(path, first);
  await auth.status();
  await settle();
  assert.deepEqual(told, [['token-changed'], ['token-changed']]);
  for (const text of [...lines, ...told.flat()]) assert.ok(!text.includes(first) && !text.includes(second) && !/[0-9a-f]{16}/.test(text));
});

test('a token that was on and whose file is gone: "token-off", once; back with the same token says nothing, with another says changed', async () => {
  const d = dir();
  const first = newToken(), second = newToken();
  const { auth, lines, told, path, settle } = watched(d);
  put(path, first);
  await auth.status();
  rmSync(path);
  assert.equal((await auth.check(reqOf({}))).by, 'open');
  assert.equal(await auth.status(), 'off');
  await settle();
  assert.deepEqual(told, [['token-off']]);
  // The same token back (the owner switched it off and on again): on, and nothing told.
  put(path, first);
  assert.equal(await auth.status(), 'on');
  await settle();
  assert.deepEqual(told, [['token-off']]);
  // Off, then another token: off is told again, and the new token is told as changed.
  rmSync(path);
  await auth.status();
  put(path, second);
  await auth.status();
  await settle();
  assert.deepEqual(told, [['token-off'], ['token-off'], ['token-changed']]);
  assert.deepEqual(lines, [
    'board: writes need the write token (~/board-token) or a paired device',
    'board: the write token file (~/board-token) is gone, so board writes are open again',
    'board: writes need the write token (~/board-token) or a paired device',
    'board: the write token file (~/board-token) is gone, so board writes are open again',
    'board: writes need the write token (~/board-token) or a paired device',
    'board: the write token changed (~/board-token): a write with the token it held before is refused from now on'
  ]);
});

test('a file that never held a usable token tells nothing when it goes; one that did tells it, through a broken spell too', async () => {
  const d = dir();
  const token = newToken();
  // Never on: no file, then a broken one, then gone.
  const never = watched(d);
  assert.equal(await never.auth.status(), 'off');
  put(never.path, token, 0o644);
  assert.equal(await never.auth.status(), 'broken');
  rmSync(never.path);
  assert.equal(await never.auth.status(), 'off');
  await never.settle();
  // (The broken spell itself is told, board be178c63; its end, with no token ever on, is not.)
  assert.deepEqual(never.told, [['token-broken']]);
  // On, then broken (its mode), then on again with the same token: only the broken spell.
  const d2 = dir();
  const w = watched(d2);
  put(w.path, token);
  await w.auth.status();
  chmodSync(w.path, 0o644);
  assert.equal(await w.auth.status(), 'broken');
  chmodSync(w.path, 0o600);
  assert.equal(await w.auth.status(), 'on');
  await w.settle();
  assert.deepEqual(w.told, [['token-broken']]);
  // Broken, then back with another token: changed. Broken, then gone: off.
  put(w.path, 'short');
  assert.equal(await w.auth.status(), 'broken');
  put(w.path, newToken());
  assert.equal(await w.auth.status(), 'on');
  await w.settle();
  assert.deepEqual(w.told, [['token-broken'], ['token-broken'], ['token-changed']]);
  chmodSync(w.path, 0o640);
  assert.equal(await w.auth.status(), 'broken');
  rmSync(w.path);
  assert.equal(await w.auth.status(), 'off');
  assert.equal(await w.auth.status(), 'off');
  await w.settle();
  assert.deepEqual(w.told, [['token-broken'], ['token-broken'], ['token-changed'], ['token-broken'], ['token-off']]);
});

// ---- a file that can't be used is told (board be178c63, Ultron's 12-02 B-L1) ----

test('a file that can\'t be used: "token-broken" each time it turns unusable or unusable for another reason, the first read included, never again while it stays', async () => {
  const d = dir();
  const token = newToken();
  const w = watched(d);
  // Broken at the first read of a run (a hard link: the token is readable at a second path).
  put(w.path, token);
  linkSync(w.path, join(d, 'second-name'));
  assert.equal(await w.auth.status(), 'broken');
  await w.settle();
  assert.deepEqual(w.told, [['token-broken']]);
  // Read again and again while it stays so (the health strip asks each minute): once.
  for (let i = 0; i < 5; i++) await w.auth.status();
  await w.auth.checkSocket(reqOf({ 'X-Board-Token': token }));
  await w.settle();
  assert.deepEqual(w.told, [['token-broken']]);
  // Broken for another reason: told again (the log's line changed too).
  chmodSync(w.path, 0o644);
  rmSync(join(d, 'second-name'));
  assert.equal(await w.auth.status(), 'broken');
  await w.settle();
  assert.deepEqual(w.told, [['token-broken'], ['token-broken']]);
  assert.equal(w.lines.filter(l => l.includes("can't be used")).length, 2);
  // Fixed: nothing. Broken once more: told.
  chmodSync(w.path, 0o600);
  assert.equal(await w.auth.status(), 'on');
  chmodSync(w.path, 0o604);
  assert.equal(await w.auth.status(), 'broken');
  await w.settle();
  assert.deepEqual(w.told, [['token-broken'], ['token-broken'], ['token-broken']]);
  // The listener hears the one fixed word, never the reason, the path or the token.
  assert.ok(w.told.every(args => args.length === 1 && args[0] === 'token-broken'));
  // A read that throws is a file that can't be used, and is told as one.
  const thrown = [];
  const t = createBoardAuth({ path: '/nowhere/board-token', home: '/home/x', log: () => {}, read: async () => { throw new Error('boom'); }, onChange: what => { thrown.push(what); } });
  await t.status();
  await t.status();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(thrown, ['token-broken']);
});

// ---- the marker: a token removed or written while the server was down (boards 01c44f6a, be178c63 B-L4) ----

const markerOf = d => defaultBoardMarkerPath(join(d, 'board-token'));
// A run of the server over the folder: its own auth, with the marker on.
const run = d => watched(d, { marker: markerOf(d) });

test('the marker sits beside the token file and holds which file was on: no token, no hash, no size', async () => {
  const d = dir();
  assert.equal(markerOf(d), join(d, 'board-token.was-on'));
  const token = newToken();
  const a = run(d);
  assert.equal(await a.auth.status(), 'off');
  assert.equal(existsSync(markerOf(d)), false, 'no token, no marker: a dormant server writes nothing');
  put(a.path, token);
  assert.equal(await a.auth.status(), 'on');
  const st = statSync(a.path);
  const text = readFileSync(markerOf(d), 'utf8');
  assert.deepEqual(JSON.parse(text), { v: MARKER_VERSION, ino: st.ino, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs });
  assert.equal(statSync(markerOf(d)).mode & 0o777, 0o600);
  assert.ok(!text.includes(token) && !text.includes(sha256(token).toString('hex')) && !text.includes(sha256(token).toString('base64')));
  assert.deepEqual(readdirSync(d).sort(), ['board-token', 'board-token.was-on'], 'no temp file is left');
  // Read again with nothing changed: the marker is not written again.
  const before = statSync(markerOf(d)).ino;
  for (let i = 0; i < 3; i++) await a.auth.status();
  assert.equal(statSync(markerOf(d)).ino, before);
  await a.settle();
  assert.deepEqual(a.told, []);
  assert.deepEqual(await readBoardMarker(markerOf(d)), { there: true, file: { ino: st.ino, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs }, push: null });
});

test('removed while the server was down: the next start tells "token-off-down" once, and the marker goes', async () => {
  const d = dir();
  const first = run(d);
  put(first.path, newToken());
  assert.equal(await first.auth.status(), 'on');
  // The server stops; the file is removed; a new run starts.
  rmSync(first.path);
  const second = run(d);
  assert.equal(await second.auth.status(), 'off');
  await second.settle();
  assert.deepEqual(second.told, [['token-off-down']]);
  assert.deepEqual(second.lines, [
    'board: no write token file (~/board-token), so board writes are open, as before',
    'board: the write token file (~/board-token) was removed while this server was down: a token was on when the last run last looked'
  ]);
  assert.equal(existsSync(markerOf(d)), false);
  for (let i = 0; i < 3; i++) await second.auth.status();
  await second.settle();
  assert.deepEqual(second.told, [['token-off-down']], 'once');
  // And the start after that has nothing to tell.
  const third = run(d);
  assert.equal(await third.auth.status(), 'off');
  await third.settle();
  assert.deepEqual(third.told, []);
});

test('removed while the server runs is "token-off" as before, and the marker goes with it, so the next start is silent', async () => {
  const d = dir();
  const a = run(d);
  put(a.path, newToken());
  await a.auth.status();
  rmSync(a.path);
  assert.equal(await a.auth.status(), 'off');
  await a.settle();
  assert.deepEqual(a.told, [['token-off']]);
  assert.equal(existsSync(markerOf(d)), false);
  const b = run(d);
  await b.auth.status();
  await b.settle();
  assert.deepEqual(b.told, []);
});

// The removal's push (board 53607d86, Ultron's 12-17 L3; lib/board-token-push.mjs, whose
// tests run the two together).
test('holdOff keeps a gone file\'s marker only while it answers true; a hook that throws or answers anything else is a no', async () => {
  for (const [holdOff, kept] of [[() => true, true], [() => 'yes', false], [() => 1, false], [() => { throw new Error('x'); }, false], ['true', false], [null, false]]) {
    const d = dir();
    const a = run(d);
    put(a.path, newToken());
    await a.auth.status();
    const b = watched(d, { marker: markerOf(d), holdOff });
    await b.auth.status();
    rmSync(b.path);
    await b.auth.status();
    assert.equal(existsSync(markerOf(d)), kept, String(holdOff));
  }
  // Asked after `token-off` is told, in the same look: a listener that takes the push then is heard.
  const d = dir();
  let owed = false;
  const a = watched(d, { marker: markerOf(d), holdOff: () => owed, onChange: what => { if (what === 'token-off') owed = true; } });
  put(a.path, newToken());
  await a.auth.status();
  rmSync(a.path);
  await a.auth.status();
  assert.equal(existsSync(markerOf(d)), true);
  // Released: the next look removes it.
  owed = false;
  await a.auth.status();
  assert.equal(existsSync(markerOf(d)), false);
});

test('keepOff writes the push into the marker only while the file is gone and a marker is there; a failure is said once', async () => {
  const record = { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1 }, feed: { done: true, tries: 1 } };
  // No marker path: nothing.
  const bare = authIn(dir());
  assert.equal(await bare.auth.keepOff(record), false);
  // The token on: nothing.
  const d = dir();
  const a = watched(d, { marker: markerOf(d), holdOff: () => true });
  put(a.path, newToken());
  await a.auth.status();
  assert.equal(await a.auth.keepOff(record), false);
  assert.equal((await readBoardMarker(markerOf(d))).push, null);
  // Gone, marker held: written, and the facts of the gone file kept.
  const facts = (await readBoardMarker(markerOf(d))).file;
  rmSync(a.path);
  await a.auth.status();
  assert.equal(await a.auth.keepOff(record), true);
  assert.deepEqual(await readBoardMarker(markerOf(d)), { there: true, file: facts, push: record });
  assert.equal(statSync(markerOf(d)).mode & 0o777, 0o600);
  // No marker any more (removed by hand): nothing is made.
  const e = dir();
  const none = watched(e, { marker: markerOf(e), holdOff: () => true });
  await none.auth.status();
  assert.equal(await none.auth.keepOff(record), false);
  assert.equal(existsSync(markerOf(e)), false);
  assert.deepEqual(none.lines.filter(l => l.includes('could not be kept')), [], 'nothing was tried');
  // A write that fails: false, the marker's failure line once.
  const f = dir();
  let fail = false;
  const io = { read: readBoardMarker, write: async (...args) => { if (fail) throw Object.assign(new Error('x'), { code: 'EROFS' }); return writeBoardMarker(...args); }, remove: async () => {} };
  const w = watched(f, { marker: markerOf(f), markerIo: io, holdOff: () => true });
  put(w.path, newToken());
  await w.auth.status();
  rmSync(w.path);
  await w.auth.status();
  fail = true;
  assert.equal(await w.auth.keepOff(record), false);
  assert.equal(await w.auth.keepOff(record), false);
  assert.equal(w.lines.filter(l => l.includes("marker could not be kept (EROFS)")).length, 1);
  // A record too long for the marker is refused, never written cut.
  fail = false;
  await assert.rejects(writeBoardMarker(join(f, 'long'), null, { pad: 'x'.repeat(600) }), err => err.code === 'E2BIG');
  assert.equal(existsSync(join(f, 'long')), false);
});

test('dropOff (T1): the last record and the marker\'s removal in one step, only while the file is gone, a marker is there and no push is owed', async () => {
  const record = { ntfy: { done: true, tries: 1, end: 'sent' }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'maybe' } };
  // No marker path, or the token on: nothing, and the marker kept.
  assert.equal(await authIn(dir()).auth.dropOff(record), false);
  const d = dir();
  let owed = true;
  const ops = [];
  const io = {
    read: readBoardMarker,
    write: async (...args) => { ops.push(['write', args[2] ?? null]); return writeBoardMarker(...args); },
    remove: async p => { ops.push(['remove']); return removeBoardMarker(p); }
  };
  let reads = 0;
  const a = watched(d, { marker: markerOf(d), markerIo: io, holdOff: () => owed, read: p => { reads++; return readBoardToken(p); } });
  put(a.path, newToken());
  await a.auth.status();
  assert.equal(await a.auth.dropOff(record), false);
  assert.equal((await readBoardMarker(markerOf(d))).push, null, 'the token\'s own marker');
  // Gone, the push owed: nothing (a later removal's spell keeps the marker for its push).
  rmSync(a.path);
  await a.auth.status();
  ops.length = 0;
  assert.equal(await a.auth.dropOff(record), false);
  assert.deepEqual(ops, []);
  assert.equal(existsSync(markerOf(d)), true);
  // Nothing owed: the record, then the removal, with no read of the token between them.
  owed = false;
  const before = reads;
  assert.equal(await a.auth.dropOff(record), true);
  assert.deepEqual(ops, [['write', record], ['remove']]);
  assert.equal(reads, before, 'one step: no look between the record and the removal');
  assert.equal(existsSync(markerOf(d)), false);
  assert.deepEqual(readdirSync(d), [], 'no temp file is left');
  // The marker already gone: nothing.
  ops.length = 0;
  assert.equal(await a.auth.dropOff(record), false);
  assert.deepEqual(ops, []);
  // In the reads' queue: a dropOff asked while a look waits on its read comes after that
  // look, so it never lands between the look's read and its marker. Here the look finds
  // the token put back, so the marker is the new file's and the step leaves it.
  const q = dir();
  let gate = null;
  let owedQ = true;
  const b = watched(q, { marker: markerOf(q), holdOff: () => owedQ, read: p => (gate ? gate.then(() => readBoardToken(p)) : readBoardToken(p)) });
  put(b.path, newToken());
  await b.auth.status();
  rmSync(b.path);
  await b.auth.status();
  assert.equal(existsSync(markerOf(q)), true, 'held for the push');
  // The push settles just as the token is put back and a look starts reading it.
  owedQ = false;
  put(b.path, newToken());
  let open;
  gate = new Promise(ok => { open = ok; });
  let stepDone = false;
  const look = b.auth.status();
  const step = b.auth.dropOff(record).then(r => { stepDone = true; return r; });
  for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r));
  assert.equal(stepDone, false, 'the step waits for the look');
  gate = null;
  open();
  assert.equal(await look, 'on');
  assert.equal(await step, false, 'the marker is the new file\'s by then: left as it is');
  assert.deepEqual(await readBoardMarker(markerOf(q)), { there: true, file: (await readBoardMarker(markerOf(q))).file, push: null });
  assert.equal((await readBoardMarker(markerOf(q))).file.ino, statSync(b.path).ino);
  rmSync(q, { recursive: true });
  // A removal that fails: false, said once, the record left on the marker for the next
  // start, and the next look that finds the file gone removes it.
  const f = dir();
  let fail = true;
  const failing = { ...io, remove: async p => { if (fail) throw Object.assign(new Error('x'), { code: 'EPERM' }); return removeBoardMarker(p); } };
  const w = watched(f, { marker: markerOf(f), markerIo: failing, holdOff: () => false });
  put(w.path, newToken());
  await w.auth.status();
  rmSync(w.path);
  // (The look that saw it gone could not remove it either.)
  await w.auth.status();
  assert.equal(await w.auth.dropOff(record), false);
  assert.deepEqual((await readBoardMarker(markerOf(f))).push, record);
  assert.equal(w.lines.filter(l => l.includes('marker could not be kept (EPERM)')).length, 1);
  fail = false;
  await w.auth.status();
  assert.equal(existsSync(markerOf(f)), false);
  // A record that can't be written: the marker still goes.
  const g = dir();
  let owedG = true;
  const noWrite = { ...io, write: async (...args) => { if (args[2] !== undefined) throw Object.assign(new Error('x'), { code: 'EIO' }); return writeBoardMarker(...args); } };
  const n = watched(g, { marker: markerOf(g), markerIo: noWrite, holdOff: () => owedG });
  put(n.path, newToken());
  await n.auth.status();
  rmSync(n.path);
  await n.auth.status();
  assert.equal(existsSync(markerOf(g)), true);
  owedG = false;
  assert.equal(await n.auth.dropOff(record), true);
  assert.equal(existsSync(markerOf(g)), false);
  rmSync(d, { recursive: true });
  rmSync(f, { recursive: true });
  rmSync(g, { recursive: true });
});

test('onOffOwed: a start with the push in the marker and no file tells nothing when the push is taken; told as removed otherwise', async () => {
  const record = { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1 }, feed: { done: true, tries: 1 } };
  for (const [hook, told] of [[() => true, []], [() => false, [['token-off-down']]], [() => { throw new Error('x'); }, [['token-off-down']]], [() => 'yes', [['token-off-down']]], [null, [['token-off-down']]]]) {
    const d = dir();
    put(markerOf(d), JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push: record }));
    const heard = [];
    const b = watched(d, { marker: markerOf(d), onOffOwed: (...args) => { heard.push(args); return typeof hook === 'function' ? hook() : hook; } });
    assert.equal(await b.auth.status(), 'off');
    await b.settle();
    assert.deepEqual(b.told, told, String(hook));
    assert.deepEqual(heard, [[record]], 'heard once, with the record alone');
    assert.equal(b.lines.some(l => l.includes('was removed while this server was down')), told.length > 0);
  }
  // A marker with no push: the hook is never asked.
  const d = dir();
  put(markerOf(d), JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3 }));
  let asked = 0;
  const b = watched(d, { marker: markerOf(d), onOffOwed: () => { asked++; return true; } });
  await b.auth.status();
  await b.settle();
  assert.equal(asked, 0);
  assert.deepEqual(b.told, [['token-off-down']]);
  // The file back at the start: the push is dropped, and the marker is the new file's.
  const e = dir();
  put(markerOf(e), JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push: record }));
  const c = watched(e, { marker: markerOf(e), onOffOwed: () => { asked++; return true; } });
  put(c.path, newToken());
  assert.equal(await c.auth.status(), 'on');
  await c.settle();
  assert.equal(asked, 0);
  assert.deepEqual(c.told, [['token-written-down']]);
  assert.equal((await readBoardMarker(markerOf(e))).push, null);
});

test('written or replaced while the server was down: the next start tells "token-written-down" once; the same file untouched tells nothing', async () => {
  const d = dir();
  const token = newToken();
  const first = run(d);
  put(first.path, token);
  await first.auth.status();
  // A restart with the file as it was: nothing.
  const same = run(d);
  assert.equal(await same.auth.status(), 'on');
  await same.settle();
  assert.deepEqual(same.told, []);
  assert.deepEqual(same.lines, ['board: writes need the write token (~/board-token) or a paired device']);
  // Another file put in its place while down (a new token): told, in words that don't claim the token changed.
  rmSync(first.path);
  put(first.path, newToken());
  const swapped = run(d);
  assert.equal(await swapped.auth.status(), 'on');
  await swapped.settle();
  assert.deepEqual(swapped.told, [['token-written-down']]);
  assert.equal(swapped.lines[1], 'board: the write token file (~/board-token) was written, or another put in its place, while this server was down; whether the token in it changed is not known');
  for (let i = 0; i < 3; i++) await swapped.auth.status();
  await swapped.settle();
  assert.deepEqual(swapped.told, [['token-written-down']], 'once: the marker now names the new file');
  // The same file written in place while down (its times moved): told too.
  const later = new Date(Date.now() + 5000);
  utimesSync(first.path, later, later);
  const touched = run(d);
  await touched.auth.status();
  await touched.settle();
  assert.deepEqual(touched.told, [['token-written-down']]);
  // After that start the marker is current again.
  const quiet = run(d);
  await quiet.auth.status();
  await quiet.settle();
  assert.deepEqual(quiet.told, []);
  // Its mode changed and changed back while down: the same file, the same written time,
  // only its change time moved. Told too: something was done to it.
  const before = statSync(first.path);
  await new Promise(r => setTimeout(r, 15));
  chmodSync(first.path, 0o400);
  chmodSync(first.path, 0o600);
  const after = statSync(first.path);
  assert.deepEqual([after.ino, after.mtimeMs], [before.ino, before.mtimeMs]);
  assert.notEqual(after.ctimeMs, before.ctimeMs);
  const changed = run(d);
  await changed.auth.status();
  await changed.settle();
  assert.deepEqual(changed.told, [['token-written-down']]);
});

test('a replaced token while the server runs is "token-changed" alone; the marker follows the file without a word', async () => {
  const d = dir();
  const a = run(d);
  put(a.path, newToken());
  await a.auth.status();
  const before = readFileSync(markerOf(d), 'utf8');
  rmSync(a.path);
  put(a.path, newToken());
  assert.equal(await a.auth.status(), 'on');
  await a.settle();
  assert.deepEqual(a.told, [['token-changed']]);
  assert.notEqual(readFileSync(markerOf(d), 'utf8'), before);
  // So a restart now finds the marker current.
  const b = run(d);
  await b.auth.status();
  await b.settle();
  assert.deepEqual(b.told, []);
});

test('a file that can\'t be used at a start keeps the marker: told as broken, and "removed while down" still comes if it then goes with the server down', async () => {
  const d = dir();
  const a = run(d);
  put(a.path, newToken());
  await a.auth.status();
  chmodSync(a.path, 0o644);
  const b = run(d);
  assert.equal(await b.auth.status(), 'broken');
  await b.settle();
  assert.deepEqual(b.told, [['token-broken']]);
  assert.equal(existsSync(markerOf(d)), true, 'the token was meant to be on: the marker stays');
  rmSync(a.path);
  const c = run(d);
  assert.equal(await c.auth.status(), 'off');
  await c.settle();
  assert.deepEqual(c.told, [['token-off-down']]);
  // Found unusable at a start, then removed while that run watches: this run never read
  // it as on, but the marker says a token was, so its going is told as "token-off".
  const d2 = dir();
  const first = run(d2);
  put(first.path, newToken());
  await first.auth.status();
  chmodSync(first.path, 0o644);
  const second = run(d2);
  assert.equal(await second.auth.status(), 'broken');
  rmSync(first.path);
  assert.equal(await second.auth.status(), 'off');
  assert.equal(await second.auth.status(), 'off');
  await second.settle();
  assert.deepEqual(second.told, [['token-broken'], ['token-off']]);
  assert.equal(existsSync(markerOf(d2)), false);
  // With no marker (no token was on), an unusable file that goes tells only that it was unusable.
  const d3 = dir();
  const never = run(d3);
  put(never.path, newToken(), 0o644);
  assert.equal(await never.auth.status(), 'broken');
  rmSync(never.path);
  assert.equal(await never.auth.status(), 'off');
  await never.settle();
  assert.deepEqual(never.told, [['token-broken']]);
  // And a start that finds the file gone tells "removed while down" alone, never "token-off" as well.
  assert.deepEqual(c.told, [['token-off-down']]);
});

// Ultron's 12-17 L1 on board d89ab36f: a marker that held a removal's push outlived a run
// that found the token file there but unusable (mark() rewrote it only for a usable file),
// so a start after the file went again took that old push back for the new removal.
test('L1: a start that finds a file there, unusable, takes a past removal\'s push off the marker and keeps its facts; retried until written', async () => {
  const record = { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' } };
  const facts = { ino: 1, mtimeMs: 2, ctimeMs: 3 };
  const d = dir();
  put(markerOf(d), JSON.stringify({ v: MARKER_VERSION, ...facts, push: record }));
  put(join(d, 'board-token'), newToken(), 0o644);
  let asked = 0;
  const b = watched(d, { marker: markerOf(d), onOffOwed: () => { asked++; return true; } });
  assert.equal(await b.auth.status(), 'broken');
  await b.settle();
  assert.deepEqual(b.told, [['token-broken']], 'told as any unusable file, and nothing else');
  assert.equal(asked, 0);
  assert.deepEqual(await readBoardMarker(markerOf(d)), { there: true, file: facts, push: null });
  assert.equal(statSync(markerOf(d)).mode & 0o777, 0o600);
  // So the file removed while down is a removal of its own, told and pushed anew.
  rmSync(join(d, 'board-token'));
  const c = watched(d, { marker: markerOf(d), onOffOwed: () => { asked++; return true; } });
  assert.equal(await c.auth.status(), 'off');
  await c.settle();
  assert.deepEqual(c.told, [['token-off-down']]);
  assert.equal(asked, 0, 'no push on the marker to take back');
  // A marker with no push and an unusable file: nothing written, as before.
  const e = dir();
  put(markerOf(e), JSON.stringify({ v: MARKER_VERSION, ...facts }));
  put(join(e, 'board-token'), newToken(), 0o644);
  let quietWrites = 0;
  const q = watched(e, { marker: markerOf(e), markerIo: { read: readBoardMarker, write: async (...args) => { quietWrites++; return writeBoardMarker(...args); }, remove: removeBoardMarker } });
  assert.equal(await q.auth.status(), 'broken');
  assert.equal(await q.auth.status(), 'broken');
  assert.equal(quietWrites, 0);
  // A write that fails: said once, tried again at each look while the file is there, and
  // once written, not again.
  const f = dir();
  put(markerOf(f), JSON.stringify({ v: MARKER_VERSION, ...facts, push: record }));
  put(join(f, 'board-token'), newToken(), 0o644);
  let fail = true, writes = 0;
  const io = { read: readBoardMarker, write: async (...args) => { writes++; if (fail) throw Object.assign(new Error('x'), { code: 'EROFS' }); return writeBoardMarker(...args); }, remove: removeBoardMarker };
  const w = watched(f, { marker: markerOf(f), markerIo: io });
  assert.equal(await w.auth.status(), 'broken');
  assert.equal(await w.auth.status(), 'broken');
  assert.equal(writes, 2);
  assert.equal(w.lines.filter(l => l.includes('marker could not be kept (EROFS)')).length, 1);
  assert.deepEqual((await readBoardMarker(markerOf(f))).push, record);
  await w.settle();
  assert.deepEqual(w.told, [['token-broken']], 'no marker-failed: no token is on');
  fail = false;
  assert.equal(await w.auth.status(), 'broken');
  assert.deepEqual(await readBoardMarker(markerOf(f)), { there: true, file: facts, push: null });
  await w.auth.status();
  assert.equal(writes, 3);
  // Not yet written when the file goes: this run's own removal has the marker from then
  // on (its push keeps it: holdOff), and no push-less marker is written for the past one.
  const g = dir();
  put(markerOf(g), JSON.stringify({ v: MARKER_VERSION, ...facts, push: record }));
  put(join(g, 'board-token'), newToken(), 0o644);
  let gWrites = 0;
  const gIo = { read: readBoardMarker, write: async () => { gWrites++; throw Object.assign(new Error('x'), { code: 'EROFS' }); }, remove: removeBoardMarker };
  const gone = watched(g, { marker: markerOf(g), markerIo: gIo, holdOff: () => true });
  assert.equal(await gone.auth.status(), 'broken');
  assert.equal(gWrites, 1);
  rmSync(join(g, 'board-token'));
  assert.equal(await gone.auth.status(), 'off');
  assert.equal(await gone.auth.status(), 'off');
  assert.equal(gWrites, 1, 'nothing written for the past push once the file is gone');
  await gone.settle();
  assert.deepEqual(gone.told, [['token-broken'], ['token-off']]);
});

// Ultron's L1-a on §127: the first build took the push off only at a run's first look. A
// file that comes back unusable while this run's removal push is owed left the push on the
// marker, so a stop then, and the file removed while down, took the old push back.
test('L1-a: at any look, a file there (unusable) and a marker holding a push: the push comes off, the facts stay', async () => {
  const record = { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' } };
  const d = dir();
  const a = watched(d, { marker: markerOf(d), holdOff: () => true });
  put(a.path, newToken());
  assert.equal(await a.auth.status(), 'on');
  const facts = (await readBoardMarker(markerOf(d))).file;
  rmSync(a.path);
  assert.equal(await a.auth.status(), 'off');
  assert.equal(await a.auth.keepOff(record), true);
  assert.deepEqual((await readBoardMarker(markerOf(d))).push, record);
  // Put back unusable while this run watches: not this run's first look.
  put(a.path, newToken(), 0o644);
  assert.equal(await a.auth.status(), 'broken');
  assert.deepEqual(await readBoardMarker(markerOf(d)), { there: true, file: facts, push: null });
  // The push's saves wait for the file to go again.
  assert.equal(await a.auth.keepOff(record), false);
  assert.equal((await readBoardMarker(markerOf(d))).push, null);
  // A stop now, and the file removed while down: told as a removal of its own.
  rmSync(a.path);
  let asked = 0;
  const b = watched(d, { marker: markerOf(d), onOffOwed: () => { asked++; return true; } });
  assert.equal(await b.auth.status(), 'off');
  await b.settle();
  assert.deepEqual(b.told, [['token-off-down']]);
  assert.equal(asked, 0);
});

test('the marker is advice, never trusted and never followed: a link, another user\'s file, a file others can write or junk is no marker or a marker with no facts', async () => {
  const d = dir();
  const at = markerOf(d);
  // A link to a real marker: not followed.
  put(join(d, 'elsewhere'), JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3 }));
  symlinkSync(join(d, 'elsewhere'), at);
  assert.deepEqual(await readBoardMarker(at), { there: false });
  rmSync(at);
  // Group- or world-writable: anyone in the group could have written it.
  put(at, JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3 }), 0o620);
  assert.deepEqual(await readBoardMarker(at), { there: false });
  chmodSync(at, 0o602);
  assert.deepEqual(await readBoardMarker(at), { there: false });
  chmodSync(at, 0o644);
  assert.deepEqual(await readBoardMarker(at), { there: true, file: { ino: 1, mtimeMs: 2, ctimeMs: 3 }, push: null }, 'readable by others is fine: it holds no secret');
  chmodSync(at, 0o600);
  // Another user's.
  assert.deepEqual(await readBoardMarker(at, { uid: (process.getuid?.() ?? 0) + 1 }), { there: false });
  // A folder at the path.
  rmSync(at);
  mkdirSync(at);
  assert.deepEqual(await readBoardMarker(at), { there: false });
  rmSync(at, { recursive: true });
  // Junk, another version, missing or odd facts, too long: there, with no facts.
  for (const text of ['', 'not json', '[]', 'null', JSON.stringify({ v: MARKER_VERSION + 1, ino: 1, mtimeMs: 2, ctimeMs: 3 }), JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2 }), JSON.stringify({ v: MARKER_VERSION, ino: '1', mtimeMs: 2, ctimeMs: 3 }), `{"v":${MARKER_VERSION},"pad":"${'x'.repeat(600)}"}`]) {
    put(at, text);
    assert.deepEqual(await readBoardMarker(at), { there: true, file: null, push: null }, text.slice(0, 30));
  }
  // Extra fields are dropped: only the three facts come back.
  put(at, JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, digest: 'x', size: 43 }));
  assert.deepEqual(await readBoardMarker(at), { there: true, file: { ino: 1, mtimeMs: 2, ctimeMs: 3 }, push: null });
  // A removal's push (board 53607d86): an object comes back as it is, for its reader to
  // check (lib/board-token-push.mjs, carriedHalves); anything else, or another version's, is none.
  const owed = { ntfy: { done: true, tries: 1 }, devices: { done: false, tries: 2 }, feed: { done: false, tries: 0 } };
  put(at, JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push: owed }));
  assert.deepEqual(await readBoardMarker(at), { there: true, file: { ino: 1, mtimeMs: 2, ctimeMs: 3 }, push: owed });
  for (const push of [null, [], 'owed', 3, true]) {
    put(at, JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push }));
    assert.deepEqual((await readBoardMarker(at)).push, null, JSON.stringify(push));
  }
  put(at, JSON.stringify({ v: MARKER_VERSION + 1, push: owed }));
  assert.deepEqual(await readBoardMarker(at), { there: true, file: null, push: null });
  // A marker with no facts still says a token was on: a removed file is told; a present one is not called written.
  put(at, 'junk');
  const off = run(d);
  assert.equal(await off.auth.status(), 'off');
  await off.settle();
  assert.deepEqual(off.told, [['token-off-down']]);
  put(at, 'junk');
  put(off.path, newToken());
  const on = run(d);
  assert.equal(await on.auth.status(), 'on');
  await on.settle();
  assert.deepEqual(on.told, [], 'nothing to compare with: nothing claimed');
  assert.equal(JSON.parse(readFileSync(at, 'utf8')).ino, statSync(on.path).ino, 'and the marker is made whole');
  // A link left at the marker's path is replaced by the write, never written through.
  rmSync(at);
  put(join(d, 'victim'), 'keep me');
  symlinkSync(join(d, 'victim'), at);
  const linked = run(d);
  await linked.auth.status();
  assert.equal(readFileSync(join(d, 'victim'), 'utf8'), 'keep me');
  assert.equal(JSON.parse(readFileSync(at, 'utf8')).v, MARKER_VERSION);
});

test('a marker that can\'t be read, written or removed never fails a check, and a failure is said once until it works', async () => {
  const d = dir();
  const token = newToken();
  put(join(d, 'board-token'), token);
  let fail = true, writes = 0, removes = 0;
  const io = {
    read: async () => { throw new Error('read boom'); },
    write: async (path, file) => { writes++; if (fail) throw Object.assign(new Error('x'), { code: 'EACCES' }); await writeBoardMarker(path, file); },
    remove: async path => { removes++; if (fail) throw Object.assign(new Error('x'), { code: 'EPERM' }); await removeBoardMarker(path); }
  };
  const a = watched(d, { marker: markerOf(d), markerIo: io });
  assert.deepEqual(await a.auth.checkSocket(reqOf({ 'X-Board-Token': token })), { ok: true, by: 'token' });
  assert.equal(await a.auth.status(), 'on');
  assert.equal(await a.auth.status(), 'on');
  assert.equal(writes, 3, 'tried again at each look');
  assert.deepEqual(a.lines.filter(l => l.includes('marker')), ["board: the write token's marker could not be kept (EACCES); a token removed or written while this server is down will not be told at the next start"]);
  // With a token on it is told too, once a spell (board d057ed73, Ultron's 12-05 L8).
  await a.settle();
  assert.deepEqual(a.told, [['marker-failed']]);
  // It works again: written, and a later failure is said afresh.
  fail = false;
  await a.auth.status();
  assert.equal(existsSync(markerOf(d)), true);
  await a.auth.status();
  assert.equal(writes, 4, 'and not written again once it is current');
  fail = true;
  rmSync(join(d, 'board-token'));
  assert.equal(await a.auth.status(), 'off');
  assert.equal(await a.auth.status(), 'off');
  assert.equal(removes, 2);
  assert.equal(a.lines.filter(l => l.includes('marker')).length, 2);
  assert.match(a.lines.at(-1), /could not be kept \(EPERM\)/);
  await a.settle();
  assert.deepEqual(a.told, [['marker-failed'], ['token-off']], 'the removal itself is still told, and a marker that can\'t be removed is no event: the token is gone');
  // The token back while the marker still can't be kept: the same spell, said no second time.
  put(join(d, 'board-token'), token);
  assert.equal(await a.auth.status(), 'on');
  await a.settle();
  assert.deepEqual(a.told, [['marker-failed'], ['token-off'], ['marker-failed']], 'the spell that began with the removal was never told, so the first failure with a token on is');
  assert.equal(await a.auth.status(), 'on');
  await a.settle();
  assert.equal(a.told.length, 3, 'once a spell');
  // Kept again, then failing again with the token on: a new spell, told again.
  fail = false;
  await a.auth.status();
  fail = true;
  rmSync(join(d, 'board-token'));
  put(join(d, 'board-token'), newToken());
  assert.equal(await a.auth.status(), 'on');
  await a.settle();
  assert.deepEqual(a.told.slice(3), [['token-changed'], ['marker-failed']]);
  // With no marker path nothing is read, written or removed, whatever the io.
  let touched = 0;
  const none = watched(dir(), { markerIo: { read: async () => { touched++; return { there: true, file: null }; }, write: async () => { touched++; }, remove: async () => { touched++; } } });
  put(none.path, newToken());
  await none.auth.status();
  rmSync(none.path);
  await none.auth.status();
  assert.equal(touched, 0);
  // A removed marker that was never there is no error.
  await removeBoardMarker(join(dir(), 'nothing.was-on'));
});

test('a folder at the marker\'s path: the marker can\'t be kept, said in the log and told once while the token is on; the check goes on', async () => {
  const d = dir();
  const token = newToken();
  put(join(d, 'board-token'), token);
  mkdirSync(markerOf(d));
  writeFileSync(join(markerOf(d), 'x'), 'x');
  const a = watched(d, { marker: markerOf(d) });
  assert.deepEqual(await a.auth.checkSocket(reqOf({ 'X-Board-Token': token })), { ok: true, by: 'token' });
  assert.equal(await a.auth.status(), 'on');
  await a.settle();
  assert.equal(a.lines.filter(l => /marker could not be kept \([A-Z]+\)/.test(l)).length, 1);
  assert.deepEqual(a.told, [['marker-failed']]);
  assert.equal(statSync(markerOf(d)).isDirectory(), true, 'what is there is left alone');
  assert.deepEqual(readdirSync(d).filter(n => n.includes('.tmp-')), [], 'no temp file left beside it');
  // With no token it is nothing to tell: no marker is wanted.
  const e = dir();
  mkdirSync(markerOf(e));
  const off = watched(e, { marker: markerOf(e) });
  assert.equal(await off.auth.status(), 'off');
  await off.settle();
  assert.deepEqual([off.told, off.lines.filter(l => l.includes('marker'))], [[], []]);
});

test('a listener that throws, rejects or is not a function never fails or holds a check', async () => {
  const token = newToken(), next = newToken();
  let rejected = 0;
  const listeners = [
    () => { throw new Error('boom'); },
    () => { rejected += 1; return Promise.reject(new Error('later')); },
    () => new Promise(() => {}),
    'not a function', 7, {}, null, undefined
  ];
  for (const onChange of listeners) {
    const d = dir();
    const { auth, path } = authIn(d, { onChange });
    put(path, token);
    assert.equal(await auth.status(), 'on');
    put(path, next);
    // A check that waited on its listener would never answer for the one that never settles.
    const held = new Promise(r => setTimeout(() => r('held'), 2000).unref());
    const changed = await Promise.race([auth.checkSocket(reqOf({ 'X-Board-Token': next })), held]);
    assert.notEqual(changed, 'held', `the check waited on its listener (${String(onChange)})`);
    assert.equal(changed.by, 'token', String(onChange));
    rmSync(path);
    assert.deepEqual(await Promise.race([auth.check(reqOf({})), held]), { ok: true, by: 'open' });
  }
  await new Promise(r => setImmediate(r));
  assert.equal(rejected, 2, 'the rejecting listener was told of the change and of the removal');
});

test('reads never overlap: a second look waits for the first, so a change is told once and in order', async () => {
  const first = sha256(newToken()), second = sha256(newToken());
  const waiting = [];
  const read = () => new Promise(resolve => waiting.push(resolve));
  const told = [], lines = [];
  const auth = createBoardAuth({ path: '/nowhere/board-token', home: '/home/x', log: l => lines.push(l), read, onChange: what => told.push(what) });
  const turn = () => new Promise(r => setImmediate(r));
  const a = auth.status(), b = auth.status(), c = auth.view();
  await turn();
  assert.equal(waiting.length, 1, 'three looks were asked for; only the first has read');
  waiting[0]({ state: 'on', digest: first });
  assert.equal(await a, 'on');
  await turn();
  assert.equal(waiting.length, 2);
  waiting[1]({ state: 'on', digest: second });
  assert.equal(await b, 'on');
  await turn();
  assert.equal(waiting.length, 3);
  waiting[2]({ state: 'on', digest: second });
  assert.deepEqual(await c, { state: 'on' });
  await turn();
  assert.deepEqual(told, ['token-changed']);
  assert.equal(lines.length, 2);
  // A look that fails (a log that throws) does not stop the queue: the next one still reads.
  let reads = 0;
  let logs = 0;
  const failing = createBoardAuth({
    path: '/nowhere/board-token', home: '/home/x',
    log: () => { logs += 1; if (logs === 1) throw new Error('the log failed'); },
    read: async () => { reads += 1; return reads === 1 ? { state: 'off' } : { state: 'broken', why: 'x' }; }
  });
  await assert.rejects(failing.status(), /the log failed/);
  assert.equal(await failing.status(), 'broken', 'the second look ran on its own read');
  assert.equal(reads, 2);
});

test('a read that answers something odd never throws out of a check, and never reads as the same token', async () => {
  for (const digest of [undefined, null, 'text', Buffer.alloc(31), Buffer.alloc(33), 7]) {
    const told = [];
    let n = 0;
    const read = async () => ({ state: 'on', digest: n++ === 0 ? sha256('a real one, first') : digest });
    const auth = createBoardAuth({ path: '/nowhere/board-token', home: '/home/x', log: () => {}, read, onChange: what => told.push(what) });
    assert.equal(await auth.status(), 'on');
    assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': newToken() })), { ok: false, ...BOARD_REFUSALS.wrong });
    await new Promise(r => setImmediate(r));
    assert.deepEqual(told, ['token-changed'], String(digest));
  }
});

// ---- the mode for the health strip (L4) ----

test('view: the mode, and for a file that can\'t be used the reason; never the token, its hash or the path', async () => {
  const d = dir();
  const token = newToken();
  const { auth, path } = authIn(d);
  assert.deepEqual(await auth.view(), { state: 'off' });
  put(path, token);
  assert.deepEqual(await auth.view(), { state: 'on' });
  chmodSync(path, 0o644);
  assert.deepEqual(await auth.view(), { state: 'broken', why: 'others can read or write it (its mode must be 0600)' });
  rmSync(path);
  assert.deepEqual(await auth.view(), { state: 'off' });
  // A state it doesn't know is never shown as off or on.
  const odd = createBoardAuth({ path: '/nowhere/board-token', home: '/home/x', log: () => {}, read: async () => ({ state: 'other', why: 'x' }) });
  assert.deepEqual(await odd.view(), { state: 'broken', why: 'x' });
  const thrown = createBoardAuth({ path: '/nowhere/board-token', home: '/home/x', log: () => {}, read: async () => { throw new Error(`a failure that quotes ${token}`); } });
  assert.deepEqual(await thrown.view(), { state: 'broken', why: 'it could not be read (error)' });
});

test('a broken file is never "no file": the socket refuses every write (503), the port stays a paired device\'s alone, and each reason is said once', async () => {
  const d = dir();
  const token = newToken();
  const { auth, lines, path } = authIn(d, { pairedDevice: req => req?.headers?.cookie === 'paired' });
  put(path, token, 0o644);
  assert.equal(await auth.status(), 'broken');
  // The socket: nothing can be checked, so nothing is taken, token or no token or cookie.
  for (const headers of [{ 'X-Board-Token': token }, { 'X-Board-Token': newToken() }, {}, { Cookie: 'paired' }, { Cookie: 'paired', 'X-Board-Token': token }]) {
    assert.deepEqual(await auth.checkSocket(reqOf(headers)), { ok: false, ...BOARD_REFUSALS.broken });
  }
  // The port: exactly as strict as with a usable file, never looser.
  assert.deepEqual(await auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
  assert.deepEqual(await auth.check(reqOf({ Cookie: 'paired' })), { ok: true, by: 'device' });
  assert.deepEqual(await auth.check(reqOf({ Cookie: 'paired', 'X-Board-Token': token })), { ok: false, ...BOARD_TOKEN_ON_TCP });
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': token })), { ok: false, ...BOARD_TOKEN_ON_TCP });
  put(path, 'short');
  assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': 'short' })), { ok: false, ...BOARD_REFUSALS.broken });
  put(path, token);
  assert.equal((await auth.checkSocket(reqOf({ 'X-Board-Token': token }))).by, 'token');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^board: the write token file \(~\/board-token\) can't be used: others can read or write it \(its mode must be 0600\)\. Until it is fixed or removed, every write on the board's socket is refused, with a token or without; only the page on a paired device can write$/);
  assert.match(lines[1], /can't be used: it must hold one line of 32 to 512 printable characters with no spaces\./);
  assert.equal(lines[2], 'board: writes need the write token (~/board-token) or a paired device');
  for (const line of lines) assert.ok(!line.includes(token) && !line.includes('short'));
});

test('a read that throws is a broken file, and the check still answers', async () => {
  const lines = [];
  const auth = createBoardAuth({ path: '/nowhere/board-token', home: '/home/x', log: l => lines.push(l), read: async () => { throw new Error('boom'); } });
  assert.deepEqual(await auth.checkSocket(reqOf({ 'X-Board-Token': newToken() })), { ok: false, ...BOARD_REFUSALS.broken });
  assert.deepEqual(await auth.checkSocket(reqOf({})), { ok: false, ...BOARD_REFUSALS.broken });
  assert.deepEqual(await auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': newToken() })), { ok: false, ...BOARD_TOKEN_ON_TCP });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^board: the write token file \(\/nowhere\/board-token\) can't be used: it could not be read \(error\)\./);
});

test('the mode lines and the answers are fixed words', () => {
  assert.equal(boardTokenLine({ state: 'off' }, '~/x', { first: true }), 'board: no write token file (~/x), so board writes are open, as before');
  assert.equal(boardTokenLine({ state: 'off' }, '~/x'), 'board: the write token file (~/x) is gone, so board writes are open again');
  assert.equal(boardTokenLine({ state: 'on', digest: Buffer.alloc(32, 7) }, '~/x'), 'board: writes need the write token (~/x) or a paired device');
  assert.equal(BOARD_REFUSALS.none.error, 'while the board\'s write token is on, this port takes a board write only from a paired device; the write token itself is taken on the board\'s socket (README, "The board\'s write token")');
  assert.equal(BOARD_REFUSALS.wrong.error, 'the write token is wrong (README, "The board\'s write token")');
  assert.equal(BOARD_REFUSALS.broken.error, "the board's write token file can't be used, so no token can be checked; the server log says why");
  assert.deepEqual(BOARD_SOCKET_NO_TOKEN, { kind: 'none', status: 403, reason: 'with no write token', error: 'while the board\'s write token is on, the board\'s socket takes a write only with the write token (README, "The board\'s write token")' });
  assert.deepEqual(BOARD_TOKEN_ON_TCP, { kind: 'port', status: 403, reason: 'that carried a write token on the TCP port, where none is taken (it was not compared)', error: 'this port takes no write token, and the one sent was not compared: the write token is taken on the board\'s socket only (README, "The board\'s write token")' });
  assert.equal(BOARD_SOCKET_CALLER, "on the board's socket");
  assert.equal(boardRequestRefusalFirstLine('another route', 'x (y)'), 'board: refused a request to another route x (y)');
  assert.equal(BOARD_REQUEST_REFUSAL_WORDS.count('/api/todos', 'x (y)', 1, 2), 'board: refused 1 more request to /api/todos x (y) since the last such line (2 since the start)');
  assert.equal(BOARD_REQUEST_REFUSAL_WORDS.count('/api/todos', 'x (y)', 3, 9), 'board: refused 3 more requests to /api/todos x (y) since the last such line (9 since the start)');
  assert.equal(BOARD_REQUEST_REFUSAL_WORDS.other(1, 1, true, 20), 'board: refused 1 request on other routes and reasons past the first (1 since the start; the log names 20 routes and reasons at most)');
  assert.equal(BOARD_REQUEST_REFUSAL_WORDS.other(2, 5, false, 20), 'board: refused 2 requests on other routes and reasons since the last such line (5 since the start; the log names 20 routes and reasons at most)');
  assert.equal(BOARD_REFUSAL_WORDS.count('/api/todos', 'with no write token (x)', 1, 2), 'board: refused 1 more write to /api/todos with no write token (x) since the last such line (2 since the start)');
  assert.equal(BOARD_REFUSAL_WORDS.count('/api/todos', 'with no write token (x)', 3, 9), 'board: refused 3 more writes to /api/todos with no write token (x) since the last such line (9 since the start)');
  assert.equal(BOARD_REFUSAL_WORDS.other(1, 1, true, 20), 'board: refused 1 write on other routes and reasons past the first (1 since the start; the log names 20 routes and reasons at most)');
  assert.equal(BOARD_REFUSAL_WORDS.other(2, 5, false, 20), 'board: refused 2 writes on other routes and reasons since the last such line (5 since the start; the log names 20 routes and reasons at most)');
});

test('boardCaller names the kind of header a refused write carried, never a value', () => {
  assert.equal(boardCaller(reqOf({})), 'from this machine, with no page or proxy headers');
  assert.equal(boardCaller(undefined), 'from this machine, with no page or proxy headers');
  assert.equal(boardCaller(reqOf({ Origin: 'https://secret-host.example' })), "it carried a page's Origin");
  assert.equal(boardCaller(reqOf({ Origin: '' })), "it carried a page's Origin");
  assert.equal(boardCaller(reqOf({ 'X-Forwarded-For': '100.64.0.9' })), "it carried a proxy's headers");
  assert.equal(boardCaller(reqOf({ 'Tailscale-User-Login': 'someone@example.com' })), "it carried a proxy's headers");
  assert.equal(boardCaller(reqOf({ Origin: 'https://x.example', 'X-Forwarded-For': '100.64.0.9' })), "it carried a page's Origin");
});

// ---- over HTTP, on a server of its own ----

const MADE = '2026-11-01T12:00:00.000Z';
const A = [{ id: 1, text: 'a', lane: 'idea', createdAt: MADE }];
const B = [{ id: 1, text: 'a', lane: 'idea', createdAt: MADE }, { id: 2, text: 'b', lane: 'doing', createdAt: MADE }];

const servers = new Set();
after(async () => {
  for (const server of servers) {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
  }
});

// `auth: false` serves with no check at all, as every server did before this.
// Two ways in, as the real server has: the TCP port's handler (`send`, `base`) and the
// ingest socket's (`sock`, `sockGet`), each on a listener of its own in the temp folder,
// over one store and one token check.
async function serve({ token, mode = 0o600, pairedDevice, auth = true, clock, setTimer, board = A, onBoardRefusal } = {}) {
  const d = dir();
  const boardPath = join(d, 'todos.json');
  writeFileSync(boardPath, JSON.stringify(board));
  const tokenPath = join(d, 'board-token');
  if (token !== undefined) put(tokenPath, token, mode);
  const lines = [];
  const log = l => lines.push(l);
  const todos = createTodoStore(boardPath);
  const boardAuth = auth ? createBoardAuth({ path: tokenPath, home: d, log, ...(pairedDevice ? { pairedDevice } : {}) }) : null;
  const timing = { ...(clock ? { clock } : {}), ...(setTimer ? { setTimer } : {}) };
  const handler = createHandler({ cache: null, todos, config: {}, log, boardAuth, ...(onBoardRefusal ? { onBoardRefusal } : {}), ...timing });
  const server = createServer(handler);
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const socketPath = join(d, 'b.sock');
  const socketServer = createServer(createIngestHandler({ cache: null, todos, boardAuth, log, ...(onBoardRefusal ? { onBoardRefusal } : {}), ...timing }));
  servers.add(socketServer);
  await new Promise(r => socketServer.listen(socketPath, r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/api/todos`;
  const send = (list, headers = {}) => fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(list) });
  const sock = (list, headers = {}) => viaSocket(socketPath, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(list) });
  const sockGet = (headers = {}) => viaSocket(socketPath, { headers });
  const onDisk = () => JSON.parse(readFileSync(boardPath, 'utf8'));
  const copies = () => (existsSync(join(d, 'todos-history')) ? readdirSync(join(d, 'todos-history')).length : 0);
  return { d, base, origin, send, sock, sockGet, socketPath, lines, onDisk, copies, todos, boardPath, tokenPath, port: server.address().port };
}
const answer = async res => ({ status: res.status, body: await res.text(), etag: res.headers.get('etag'), cache: res.headers.get('cache-control'), type: res.headers.get('content-type') });

test('dormant over HTTP: with no token file each answer is the one a server with no check gives', async () => {
  const plain = await serve({ auth: false });
  const dormant = await serve();
  const asks = [
    s => s.send(B),
    s => s.send(B, { 'X-Board-Token': 'not-a-token' }),
    s => s.send(A, { 'If-Match': '"0000"', Origin: s.origin }),
    s => s.send(A, { Origin: s.origin }),
    s => s.send(A, { Origin: 'http://elsewhere.example' }),
    s => fetch(s.base, { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: '[]' }),
    s => fetch(s.base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{not json' }),
    s => s.send([{ id: 1, text: 'a', lane: 'nowhere' }]),
    s => fetch(`${s.base}/archive/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [] }) }),
    s => fetch(s.base)
  ];
  const statuses = [];
  for (const ask of asks) {
    const [was, is] = [await answer(await ask(plain)), await answer(await ask(dormant))];
    assert.deepEqual(is, was);
    statuses.push(is.status);
  }
  assert.deepEqual(statuses, [200, 200, 409, 428, 403, 415, 400, 400, 400, 200]);
  assert.deepEqual(dormant.onDisk(), plain.onDisk());
  assert.deepEqual(dormant.lines, ['board: no write token file (~/board-token), so board writes are open, as before']);
  assert.deepEqual(plain.lines, []);
});

const ON_PORT = 'from this machine, with no page or proxy headers';
const ON_SOCKET = "on the board's socket";

test('on over HTTP: the port refuses a PUT with no token and one with any token, the right one too; on the socket the right one lands; a GET stays open on both', async () => {
  const token = newToken();
  const s = await serve({ token: `${token}\n` });
  const wrong = newToken();
  const none = await s.send(B);
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: BOARD_REFUSALS.none.error });
  // The port compares no token: a wrong one and the right one get the same answer.
  for (const sent of [wrong, token]) {
    const res = await s.send(B, { 'X-Board-Token': sent });
    assert.deepEqual([res.status, await res.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
  }
  // The socket: nothing without the token, nothing with a wrong one.
  const bare = await s.sock(B);
  assert.deepEqual([bare.status, await bare.json()], [403, { error: BOARD_SOCKET_NO_TOKEN.error }]);
  const bad = await s.sock(B, { 'X-Board-Token': wrong });
  assert.deepEqual([bad.status, await bad.json()], [403, { error: BOARD_REFUSALS.wrong.error }]);
  assert.deepEqual(s.onDisk(), A);
  assert.equal(s.copies(), 0, 'a refused write keeps no history copy');
  // Reads carry no token and stay open, on the port and on the socket.
  const read = await fetch(s.base);
  assert.equal(read.status, 200);
  assert.deepEqual(await read.json(), A);
  assert.equal((await fetch(`${s.base}/archive`)).status, 200);
  const sockRead = await s.sockGet();
  assert.deepEqual([sockRead.status, await sockRead.json(), sockRead.headers.get('etag'), sockRead.headers.get('cache-control')], [200, A, read.headers.get('etag'), 'no-store']);
  // The lead's write: GET, then PUT with If-Match and the token, no Origin, on the socket.
  const good = await s.sock(B, { 'If-Match': sockRead.headers.get('etag'), 'X-Board-Token': token });
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), B);
  assert.deepEqual(s.onDisk(), B);
  assert.equal(good.headers.get('etag'), (await fetch(s.base)).headers.get('etag'), 'one board, one revision, whichever way it is read');
  // And the header's name in any case.
  assert.equal((await s.sock(A, { 'x-board-token': token })).status, 200);
  assert.equal((await s.sock(B, { 'X-BOARD-TOKEN': token })).status, 200);
  // No line and no answer ever held either token.
  assert.deepEqual(s.lines, [
    'board: writes need the write token (~/board-token) or a paired device',
    `board: refused a write to /api/todos with no write token (${ON_PORT})`,
    `board: refused a write to /api/todos that carried a write token on the TCP port, where none is taken (it was not compared) (${ON_PORT})`,
    `board: refused a write to /api/todos with no write token (${ON_SOCKET})`,
    `board: refused a write to /api/todos with a wrong write token (${ON_SOCKET})`
  ]);
  for (const text of [...s.lines, BOARD_REFUSALS.none.error, BOARD_REFUSALS.wrong.error, BOARD_TOKEN_ON_TCP.error, BOARD_SOCKET_NO_TOKEN.error]) assert.ok(!text.includes(token) && !text.includes(wrong));
});

test('the token comes first: a refused write is the token\'s 403 whatever else is wrong with it, and with the token the other rules still hold', async () => {
  const token = newToken();
  const s = await serve({ token });
  const raw = (how, type, body, headers = {}) => (how === 'port'
    ? fetch(s.base, { method: 'PUT', headers: { 'Content-Type': type, ...headers }, body })
    : viaSocket(s.socketPath, { method: 'PUT', headers: { 'Content-Type': type, ...headers }, body }));
  for (const [how, put, error] of [['port', s.send, BOARD_REFUSALS.none.error], ['socket', s.sock, BOARD_SOCKET_NO_TOKEN.error]]) {
    const refused = [
      await raw(how, 'text/plain', '[]'),
      await put(B, { Origin: 'http://elsewhere.example' }),
      await put(B, { Origin: s.origin }),
      await raw(how, 'application/json', '{not json')
    ];
    for (const res of refused) {
      assert.equal(res.status, 403);
      assert.deepEqual(await res.json(), { error });
    }
  }
  // With the token, on the socket, the route's own rules answer: the same ones as the port's.
  const t = { 'X-Board-Token': token };
  assert.equal((await raw('socket', 'text/plain', '[]', t)).status, 415);
  const cross = await s.sock(B, { Origin: 'http://elsewhere.example', ...t });
  assert.equal(cross.status, 403);
  assert.deepEqual(await cross.json(), { error: 'cross-origin write refused' });
  assert.equal((await s.sock(B, { Origin: 'http://localhost', ...t })).status, 428);
  assert.equal((await s.sock(B, { 'If-Match': '"0000"', ...t })).status, 409);
  assert.equal((await raw('socket', 'application/json', '{not json', t)).status, 400);
  assert.equal((await s.sock([{ id: 1, text: 'a', lane: 'nowhere' }], t)).status, 400);
  // On the port the token is refused before any of them, whatever else the write is.
  for (const res of [await raw('port', 'text/plain', '[]', t), await s.send(B, { Origin: 'http://elsewhere.example', ...t }), await s.send(B, { Origin: s.origin, ...t }), await s.send(B, { 'If-Match': '"0000"', ...t }), await raw('port', 'application/json', '{not json', t)]) {
    assert.deepEqual([res.status, await res.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
  }
  assert.deepEqual(s.onDisk(), A);
});

test('the archive\'s bring-back is a board write for a paired device alone: 403 on the port with no token or any token, and not served on the socket', async () => {
  const token = newToken();
  const now = Date.now() + ARCHIVE_QUIET_MS + 60_000;
  const old = { id: 'old', text: 'finished long ago', lane: 'done', tag: 'Ops', doneAt: new Date(now - 20 * 86400e3).toISOString(), createdAt: MADE };
  let paired = false;
  const s = await serve({ token, board: [...A, old], pairedDevice: () => paired });
  assert.deepEqual((await s.todos.archiveDone({ days: 14, now })).ids, ['old']);
  const restore = headers => fetch(`${s.base}/archive/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ ids: ['old'] }) });
  const none = await restore({});
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: BOARD_REFUSALS.none.error });
  for (const sent of [newToken(), token]) {
    const res = await restore({ 'X-Board-Token': sent });
    assert.deepEqual([res.status, await res.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
  }
  // The socket serves the board's read and write and nothing else of the board.
  for (const [method, path] of [['POST', '/api/todos/archive/restore'], ['GET', '/api/todos/archive'], ['POST', '/api/acks'], ['GET', '/api/acks'], ['DELETE', '/api/acks/x'], ['POST', '/api/todos'], ['DELETE', '/api/todos'], ['GET', '/api/todos/'], ['GET', '/api/dashboard'], ['GET', '/api/health']]) {
    const res = await viaSocket(s.socketPath, { method, path, headers: { 'Content-Type': 'application/json', 'X-Board-Token': token }, ...(method === 'POST' ? { body: JSON.stringify({ ids: ['old'] }) } : {}) });
    assert.deepEqual([res.status, await res.json()], [404, { error: 'not found' }], `${method} ${path}`);
  }
  assert.deepEqual(s.onDisk().map(t => t.id), [1]);
  paired = true;
  const good = await restore({});
  assert.equal(good.status, 200);
  assert.deepEqual(s.onDisk().map(t => t.id), [1, 'old']);
  assert.deepEqual(s.lines.filter(l => l.startsWith('board: refused')), [
    `board: refused a write to /api/todos/archive/restore with no write token (${ON_PORT})`,
    `board: refused a write to /api/todos/archive/restore that carried a write token on the TCP port, where none is taken (it was not compared) (${ON_PORT})`
  ]);
});

test('a broken token file over HTTP: the socket answers 503 to every write, the port 403, a read stays open, one line saying why', async () => {
  const token = newToken();
  const s = await serve({ token, mode: 0o644, pairedDevice: req => req?.headers?.cookie === 'paired' });
  for (const headers of [{ 'X-Board-Token': token }, { 'X-Board-Token': newToken() }, {}, { Cookie: 'paired' }]) {
    const named = await s.sock(B, headers);
    assert.equal(named.status, 503);
    assert.deepEqual(await named.json(), { error: BOARD_REFUSALS.broken.error });
    assert.equal(named.headers.get('x-board-write-by'), null);
  }
  // The port is never looser for it: no token there, and no write but a paired device's.
  assert.equal((await s.send(B)).status, 403);
  const onPort = await s.send(B, { 'X-Board-Token': token });
  assert.deepEqual([onPort.status, await onPort.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
  assert.equal((await fetch(s.base)).status, 200);
  assert.equal((await s.sockGet()).status, 200);
  assert.deepEqual(s.onDisk(), A);
  assert.equal((await s.send(B, { Cookie: 'paired' })).status, 200, 'a paired device\'s still goes through');
  assert.equal(s.lines.length, 4);
  assert.match(s.lines[0], /can't be used: others can read or write it/);
  assert.deepEqual(s.lines.slice(1), [
    `board: refused a write to /api/todos while the write token file can't be used (${ON_SOCKET})`,
    `board: refused a write to /api/todos with no write token (${ON_PORT})`,
    `board: refused a write to /api/todos that carried a write token on the TCP port, where none is taken (it was not compared) (${ON_PORT})`
  ]);
  for (const line of s.lines) assert.ok(!line.includes(token));
});

test('refusals are counted, not logged each time: the first of a kind at once, the rest in one line an hour', async () => {
  let now = 1_000_000;
  const timers = [];
  const s = await serve({ token: newToken(), clock: () => now, setTimer: (fn, ms) => timers.push({ fn, at: now + ms }) });
  for (let i = 0; i < 4; i++) assert.equal((await s.send(B)).status, 403);
  assert.equal((await s.send(B, { Origin: s.origin, 'If-Match': '*' })).status, 403);
  assert.equal((await s.send(B, { 'X-Forwarded-For': '100.64.0.9' })).status, 403);
  assert.equal((await s.send(B, { 'X-Forwarded-For': '100.64.0.10' })).status, 403);
  const refusals = () => s.lines.filter(l => l.startsWith('board: refused'));
  assert.deepEqual(refusals(), [
    'board: refused a write to /api/todos with no write token (from this machine, with no page or proxy headers)',
    "board: refused a write to /api/todos with no write token (it carried a page's Origin)",
    "board: refused a write to /api/todos with no write token (it carried a proxy's headers)"
  ]);
  now += 60 * 60 * 1000;
  for (const timer of timers.splice(0)) timer.fn();
  assert.deepEqual(refusals().slice(3).sort(), [
    'board: refused 1 more write to /api/todos with no write token (it carried a proxy\'s headers) since the last such line (2 since the start)',
    'board: refused 3 more writes to /api/todos with no write token (from this machine, with no page or proxy headers) since the last such line (4 since the start)'
  ]);
  for (const line of s.lines) assert.ok(!line.includes('100.64'), 'a header value reached the log');
});

// A request sent the way a script's HTTP client sends it: the whole body written before
// the answer is read.
const rawPut = (port, body, headers = {}) => new Promise((resolve, reject) => {
  const data = Buffer.from(body);
  const req = request({ host: '127.0.0.1', port, method: 'PUT', path: '/api/todos', agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, ...headers } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, connection: res.headers.connection, text: Buffer.concat(chunks).toString() }));
  });
  req.on('error', reject);
  req.end(data);
});

test('a large board refused for its token is answered, not cut off: the writer reads the 403', async () => {
  const token = newToken();
  const s = await serve({ token });
  const big = JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ id: `i${i}`, text: 'x'.repeat(250), lane: 'idea', tag: 'Ops', createdAt: MADE })));
  assert.ok(big.length > 800_000 && big.length < 1024 * 1024);
  for (let i = 0; i < 3; i++) {
    const res = await rawPut(s.port, big, { 'X-Board-Token': newToken() });
    assert.equal(res.status, 403);
    assert.deepEqual(JSON.parse(res.text), { error: BOARD_TOKEN_ON_TCP.error });
    const onSocket = await viaSocket(s.socketPath, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Board-Token': newToken() }, body: big });
    assert.deepEqual([onSocket.status, await onSocket.json()], [403, { error: BOARD_REFUSALS.wrong.error }]);
  }
  assert.deepEqual(s.onDisk(), A);
  // The same board with the token, on the socket: the size cap is the route's own, 1 MiB.
  const good = await viaSocket(s.socketPath, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Board-Token': token }, body: big });
  assert.equal(good.status, 200);
  assert.equal(s.onDisk().length, 3000);
  const over = await viaSocket(s.socketPath, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Board-Token': token }, body: `[${' '.repeat(1024 * 1024)}]` }).catch(err => ({ status: err.code }));
  assert.ok(over.status === 413 || over.status === 'EPIPE' || over.status === 'ECONNRESET', `a body over the cap is refused on the socket too (${over.status})`);
  assert.equal(s.onDisk().length, 3000);
});

// Over a real socket the test's own client asks for the connection to close, so whether
// the route did is read from the handler's own answer.
test('a refused write is answered like any other refusal on the route: no Connection: close, so the rest of the body is drained, not reset', async () => {
  const d = dir();
  writeFileSync(join(d, 'todos.json'), JSON.stringify(A));
  put(join(d, 'board-token'), newToken());
  const handler = createHandler({ cache: null, todos: createTodoStore(join(d, 'todos.json')), config: {}, log: () => {}, boardAuth: createBoardAuth({ path: join(d, 'board-token'), home: d, log: () => {} }) });
  const ask = async headers => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(B))]), { method: 'PUT', url: '/api/todos', headers: { host: '127.0.0.1:1', 'content-type': 'application/json', ...headers } });
    const sent = [];
    const res = {
      headersSent: false,
      writeHead(status, headers) { if (this.headersSent) throw new Error('writeHead twice'); this.headersSent = true; sent.push({ status, headers }); },
      end(text) { sent[0].body = JSON.parse(text); }
    };
    await handler(req, res);
    return { sent, read: req.readableDidRead };
  };
  for (const [headers, error] of [[{}, BOARD_REFUSALS.none.error], [{ 'x-board-token': newToken() }, BOARD_TOKEN_ON_TCP.error]]) {
    const { sent, read } = await ask(headers);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].status, 403);
    assert.deepEqual(sent[0].body, { error });
    assert.deepEqual(Object.keys(sent[0].headers).sort(), ['Content-Type', 'X-Content-Type-Options']);
    assert.equal(read, false, 'the body of a refused write is never read into memory');
  }
});

// ---- a refused write is answered once its body has arrived (board be178c63, Ultron's B-L3) ----
// The test above failed now and then with EPIPE: its writer asks for `Connection: close`,
// so the server closed the socket right behind an early 403 while the 800 KB body was
// still on its way. Over a real socket that is a race no test can force, so the rule is
// checked on the handler: no answer before the declared body has ended.

const flush = () => new Promise(r => setImmediate(r));
// `onSocket`: through the ingest socket's handler in place of the TCP port's.
const refusedPut = (d, headers, onSocket = false) => {
  const deps = { cache: null, todos: createTodoStore(join(d, 'todos.json')), config: {}, log: () => {}, boardAuth: createBoardAuth({ path: join(d, 'board-token'), home: d, log: () => {} }) };
  const handler = onSocket ? createIngestHandler(deps) : createHandler(deps);
  const req = Object.assign(new PassThrough(), { method: 'PUT', url: '/api/todos', headers: { host: '127.0.0.1:1', 'content-type': 'application/json', ...headers } });
  const sent = [];
  const res = {
    headersSent: false,
    writeHead(status, hdrs) { if (this.headersSent) throw new Error('writeHead twice'); this.headersSent = true; sent.push({ status, headers: hdrs }); },
    end(text) { sent[0].body = JSON.parse(text); }
  };
  return { req, sent, done: handler(req, res) };
};

test('a refused write whose length is declared is answered only once the whole body has arrived, and none of it is kept', async () => {
  const d = dir();
  writeFileSync(join(d, 'todos.json'), JSON.stringify(A));
  put(join(d, 'board-token'), newToken());
  const body = Buffer.from(JSON.stringify(B));
  for (const [headers, status, error, onSocket = false] of [
    [{ 'x-board-token': newToken() }, 403, BOARD_TOKEN_ON_TCP.error],
    [{}, 403, BOARD_REFUSALS.none.error],
    [{ 'x-board-token': newToken() }, 403, BOARD_REFUSALS.wrong.error, true],
    [{}, 403, BOARD_SOCKET_NO_TOKEN.error, true]
  ]) {
    const { req, sent, done } = refusedPut(d, { ...headers, 'content-length': String(body.length) }, onSocket);
    req.write(body.subarray(0, 10));
    await flush(); await flush();
    assert.equal(sent.length, 0, 'no answer while the writer is still sending');
    req.write(body.subarray(10));
    await flush(); await flush();
    assert.equal(sent.length, 0, 'the body is all there but not ended: still waiting for its end');
    req.end();
    await done;
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0].status, sent[0].body], [status, { error }]);
    assert.deepEqual(Object.keys(sent[0].headers).sort(), ['Content-Type', 'X-Content-Type-Options'], 'no Connection: close: nothing is left to cut off');
    assert.equal(req.readableLength, 0, 'nothing of the body is held');
  }
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'todos.json'), 'utf8')), A, 'and nothing was written');
  // A broken token file's 503, the socket's, waits for the body the same way.
  chmodSync(join(d, 'board-token'), 0o644);
  const broken = refusedPut(d, { 'x-board-token': newToken(), 'content-length': String(body.length) }, true);
  broken.req.write(body);
  await flush(); await flush();
  assert.equal(broken.sent.length, 0);
  broken.req.end();
  await broken.done;
  assert.equal(broken.sent[0].status, 503);
});

test('at most four refused writes wait on their bodies at once in one handler; one past that is answered at once, and a place freed is used again', async () => {
  const d = dir();
  writeFileSync(join(d, 'todos.json'), JSON.stringify(A));
  put(join(d, 'board-token'), newToken());
  const handler = createHandler({ cache: null, todos: createTodoStore(join(d, 'todos.json')), config: {}, log: () => {}, boardAuth: createBoardAuth({ path: join(d, 'board-token'), home: d, log: () => {} }) });
  const body = Buffer.from(JSON.stringify(B));
  const send = (url = '/api/todos', method = 'PUT') => {
    const req = Object.assign(new PassThrough(), { method, url, headers: { host: '127.0.0.1:1', 'content-type': 'application/json', 'content-length': String(body.length), 'x-board-token': newToken() } });
    const sent = [];
    const res = {
      headersSent: false,
      writeHead(status) { if (this.headersSent) throw new Error('writeHead twice'); this.headersSent = true; sent.push(status); },
      end() {}
    };
    return { req, sent, done: handler(req, res) };
  };
  const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
  assert.equal(REFUSED_DRAINS_MAX, 4);
  // Four writers that have sent nothing yet: each waits.
  const waiting = [];
  for (let i = 0; i < REFUSED_DRAINS_MAX; i++) waiting.push(send());
  await settle();
  assert.deepEqual(waiting.map(w => w.sent), [[], [], [], []]);
  // A fifth and a sixth, the acks' routes too: answered at once, their bodies never read here.
  const over = [send(), send('/api/acks', 'POST'), send('/api/acks/cron%3Ax', 'DELETE')];
  for (const o of over) await o.done;
  assert.deepEqual(over.map(o => o.sent), [[403], [403], [403]]);
  assert.deepEqual(waiting.map(w => w.sent), [[], [], [], []], 'the four still wait');
  // One of the four ends its body: answered, and its place is free for the next.
  waiting[0].req.end(body);
  await waiting[0].done;
  assert.deepEqual(waiting[0].sent, [403]);
  const next = send();
  await settle();
  assert.deepEqual(next.sent, [], 'it waits, in the place freed');
  const again = send();
  await again.done;
  assert.deepEqual(again.sent, [403], 'and the cap holds again');
  // A writer that hangs up frees its place too.
  waiting[1].req.destroy();
  await waiting[1].done;
  const third = send();
  await settle();
  assert.deepEqual(third.sent, []);
  for (const w of [waiting[2], waiting[3], next, third]) { w.req.end(body); await w.done; assert.deepEqual(w.sent, [403]); }
  // All free again: four more wait.
  const more = [];
  for (let i = 0; i < REFUSED_DRAINS_MAX; i++) more.push(send());
  await settle();
  assert.deepEqual(more.map(w => w.sent), [[], [], [], []]);
  for (const w of more) { w.req.end(body); await w.done; }
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'todos.json'), 'utf8')), A, 'and nothing was written by any of them');
});

test('routes.mjs: the comment on the guard says what the refusal does now', async () => {
  const src = await readFile(new URL('../routes.mjs', import.meta.url), 'utf8');
  assert.equal(src.includes('The body is left to Node to drain, not cut off'), false, 'the line from before the drain');
  assert.match(src, /if \(draining < REFUSED_DRAINS_MAX\) \{\n\s+draining \+= 1;\n\s+try \{ await dropBody\(req, BOARD_MAX_BODY\); \} finally \{ draining -= 1; \}\n\s+\}/);
  assert.equal(src.match(/dropBody\(req, /g).length, 1, 'the one drain, inside the cap');
});

test('dropBody: nothing is read when the length is not declared, zero, not a number or over the cap; the answer then goes at once, as before', async () => {
  for (const length of [undefined, '0', '', 'abc', '-5', String(1024 * 1024 + 1), '1e9', 'Infinity']) {
    const req = Object.assign(new PassThrough(), { headers: length === undefined ? {} : { 'content-length': length } });
    req.write(Buffer.alloc(64));
    assert.equal(await dropBody(req, 1024 * 1024), false, String(length));
    assert.equal(req.readableFlowing, null, `${length}: never resumed`);
    assert.equal(req.readableLength, 64, `${length}: the bytes are where they were`);
    assert.equal(req.listenerCount('end') + req.listenerCount('close') + req.listenerCount('error'), 0, `${length}: no listener left`);
  }
  // The cap itself is read; one byte more is not.
  const at = Object.assign(new PassThrough(), { headers: { 'content-length': '1000' } });
  at.end(Buffer.alloc(1000));
  assert.equal(await dropBody(at, 1000), true);
  const over = Object.assign(new PassThrough(), { headers: { 'content-length': '1001' } });
  assert.equal(await dropBody(over, 1000), false);
  // Something that is no stream is no body.
  assert.equal(await dropBody({ headers: { 'content-length': '5' } }, 1000), false);
  assert.equal(await dropBody(null, 1000), false);
});

test('dropBody: a writer that stalls is waited for five seconds and no longer; one that hangs up or fails ends the wait', async () => {
  assert.equal(REFUSED_DRAIN_MS, 5e3);
  const timers = [];
  const cleared = [];
  const setTimer = (fn, ms) => { const t = { fn, ms, unref() { t.unrefd = true; } }; timers.push(t); return t; };
  const clearTimer = t => cleared.push(t);
  const stalled = Object.assign(new PassThrough(), { headers: { 'content-length': '100' } });
  stalled.write(Buffer.alloc(10));
  let answered = null;
  const wait = dropBody(stalled, 1000, { setTimer, clearTimer }).then(v => { answered = v; });
  await flush(); await flush();
  assert.equal(answered, null, 'still waiting');
  assert.deepEqual([timers.length, timers[0].ms, timers[0].unrefd], [1, REFUSED_DRAIN_MS, true], 'one timer, the wait, never holding the process');
  timers[0].fn();
  await wait;
  assert.equal(answered, false);
  // A body that ends clears its timer and answers true.
  const whole = Object.assign(new PassThrough(), { headers: { 'content-length': '10' } });
  const ended = dropBody(whole, 1000, { setTimer, clearTimer });
  whole.end(Buffer.alloc(10));
  assert.equal(await ended, true);
  assert.equal(timers.length, 2);
  assert.ok(cleared.length === 2 && cleared[1] === timers[1], 'the ended body\'s own timer is cleared');
  // The writer hangs up, or its stream fails: the wait ends, false.
  const gone = Object.assign(new PassThrough(), { headers: { 'content-length': '10' } });
  const left = dropBody(gone, 1000, { setTimer, clearTimer });
  gone.destroy();
  assert.equal(await left, false);
  const failed = Object.assign(new PassThrough(), { headers: { 'content-length': '10' } });
  const broke = dropBody(failed, 1000, { setTimer, clearTimer });
  failed.destroy(new Error('reset'));
  assert.equal(await broke, false);
  // The timer firing after the end changes nothing.
  timers[1].fn();
});

// ---- each refused write is handed on, kind only (board e5e837ed, L2) ----

test('onBoardRefusal hears each refused write\'s kind and nothing of the request; a write that is taken tells nothing', async () => {
  const token = newToken();
  const wrong = newToken();
  const heard = [];
  // One argument, a word: anything more (the request, say) is recorded as such.
  const s = await serve({ token, onBoardRefusal: (...args) => { heard.push(args.length === 1 && typeof args[0] === 'string' ? args : ['more than the kind']); } });
  const heardNow = async () => { await new Promise(r => setImmediate(r)); return heard.splice(0); };
  // The port: no token is 'none'; a token there, right or wrong, is 'port'.
  assert.equal((await s.send(B)).status, 403);
  assert.equal((await s.send(B, { 'X-Board-Token': wrong, Cookie: 'a=b', Origin: 'http://elsewhere.example' })).status, 403);
  assert.equal((await s.send(B, { 'X-Board-Token': token })).status, 403);
  assert.equal((await fetch(`${s.base}/archive/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"ids":["x"]}' })).status, 403);
  assert.deepEqual(await heardNow(), [['none'], ['port'], ['port'], ['none']]);
  // The socket: none, wrong and broken, each its own.
  assert.equal((await s.sock(B)).status, 403);
  assert.equal((await s.sock(B, { 'X-Board-Token': wrong, Cookie: 'a=b' })).status, 403);
  chmodSync(s.tokenPath, 0o644);
  assert.equal((await s.sock(B, { 'X-Board-Token': token })).status, 503);
  assert.equal((await s.sock(B)).status, 503);
  assert.deepEqual(await heardNow(), [['none'], ['wrong'], ['broken'], ['broken']]);
  // A write that is taken, and a read, tell nothing.
  chmodSync(s.tokenPath, 0o600);
  assert.equal((await s.sock(B, { 'X-Board-Token': token })).status, 200);
  assert.equal((await fetch(s.base)).status, 200);
  assert.equal((await s.sockGet()).status, 200);
  assert.deepEqual(await heardNow(), []);
  assert.ok(!JSON.stringify(s.lines).includes(wrong) && !JSON.stringify(s.lines).includes(token));
});

test('a refusal\'s listener that fails never changes the answer, and says so once until it works again', async () => {
  const d = dir();
  writeFileSync(join(d, 'todos.json'), JSON.stringify(A));
  put(join(d, 'board-token'), newToken());
  const lines = [];
  let mode = 'throw';
  const handler = createHandler({
    cache: null, todos: createTodoStore(join(d, 'todos.json')), config: {}, log: l => lines.push(l),
    boardAuth: createBoardAuth({ path: join(d, 'board-token'), home: d, log: () => {} }),
    onBoardRefusal: () => {
      if (mode === 'throw') throw Object.assign(new Error('a failure that names /a/path'), { code: 'EFAKE' });
      if (mode === 'reject') return Promise.reject(new TypeError('later'));
      return { status: 'made' };
    }
  });
  const server = createServer(handler);
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const send = async () => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/todos`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '[]' });
    await new Promise(r => setImmediate(r));
    return [res.status, (await res.json()).error];
  };
  const failed = () => lines.filter(l => l.includes("event failed"));
  for (let i = 0; i < 3; i++) assert.deepEqual(await send(), [403, BOARD_REFUSALS.none.error]);
  assert.deepEqual(failed(), ["board: a refused write's event failed (EFAKE); the refusals are still logged"]);
  mode = 'ok';
  assert.deepEqual(await send(), [403, BOARD_REFUSALS.none.error]);
  mode = 'reject';
  assert.deepEqual(await send(), [403, BOARD_REFUSALS.none.error]);
  assert.deepEqual(await send(), [403, BOARD_REFUSALS.none.error]);
  assert.deepEqual(failed().slice(1), ["board: a refused write's event failed (TypeError); the refusals are still logged"]);
  assert.ok(!lines.some(l => l.includes('/a/path')));
});

// ---- acknowledgements stand behind the same check (board 3ad5dadb) ----

const ALERT_KEY = 'local:disk nearly full';
const UNACK = `/api/acks/${encodeURIComponent(ALERT_KEY)}`;
// A server with a real ack store in a temp folder and one alert raised.
async function serveAcks({ token, mode = 0o600, pairedDevice, auth = true, clock, setTimer, raised = true } = {}) {
  const d = dir();
  writeFileSync(join(d, 'todos.json'), JSON.stringify(A));
  const tokenPath = join(d, 'board-token');
  if (token !== undefined) put(tokenPath, token, mode);
  const lines = [];
  const log = l => lines.push(l);
  const acks = createAckStore(join(d, 'acks.json'));
  const notices = [];
  const refusals = [];
  const boardAuth = auth ? createBoardAuth({ path: tokenPath, home: d, log, ...(pairedDevice ? { pairedDevice } : {}) }) : null;
  const handler = createHandler({
    cache: createCache(), todos: createTodoStore(join(d, 'todos.json')), config: { showAlertBanner: true }, log, boardAuth, acks,
    localAlerts: { view: now => (raised ? [{ kind: 'local', key: ALERT_KEY, text: 'the disk is nearly full', since: now - 60e3 }] : []) },
    onAckNotice: (notice, key) => { notices.push(key); },
    onBoardRefusal: kind => { refusals.push(kind); },
    ...(clock ? { clock } : {}), ...(setTimer ? { setTimer } : {})
  });
  const server = createServer(handler);
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const ack = (headers = {}, body = { key: ALERT_KEY, note: 'known' }) =>
    fetch(`${origin}/api/acks`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const unack = (headers = {}, path = UNACK) => fetch(`${origin}${path}`, { method: 'DELETE', headers });
  const list = async () => (await (await fetch(`${origin}/api/acks`)).json()).map(a => a.key);
  return { d, origin, ack, unack, list, lines, notices, refusals, tokenPath, handler };
}
const said = async res => ({ status: res.status, body: await res.text(), type: res.headers.get('content-type'), retry: res.headers.get('retry-after') });

test('dormant: with no token file an ack and an un-ack are answered as a server with no check answers them', async () => {
  const plain = await serveAcks({ auth: false });
  const dormant = await serveAcks();
  const asks = [
    s => s.ack(),
    s => s.ack({ 'X-Board-Token': 'not-a-token' }),
    s => s.ack({ Origin: s.origin }),
    s => s.ack({ Origin: 'http://elsewhere.example' }),
    s => s.ack({ 'Content-Type': 'text/plain' }),
    s => s.ack({}, '{not json'),
    s => s.ack({}, { key: 'local:nothing raised' }),
    s => fetch(`${s.origin}/api/acks`),
    s => s.unack(),
    s => s.unack({ Origin: 'http://elsewhere.example' }),
    s => s.unack({ 'X-Board-Token': 'not-a-token' }),
    s => s.unack({}, '/api/acks/%E0%A4%A')
  ];
  const statuses = [];
  for (const ask of asks) {
    const [was, is] = [await said(await ask(plain)), await said(await ask(dormant))];
    // An ack's `at` and `until` are the moment it was made: compared without them.
    const plainly = text => text.replace(/"(at|until|since)":\d+/g, '"$1":0');
    assert.deepEqual({ ...is, body: plainly(is.body) }, { ...was, body: plainly(was.body) });
    statuses.push(is.status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 403, 415, 400, 404, 200, 200, 403, 200, 400]);
  assert.deepEqual(dormant.notices, plain.notices);
  assert.equal(dormant.notices.length, 3);
  assert.deepEqual(dormant.refusals, []);
  assert.deepEqual(dormant.lines.filter(l => l.startsWith('board:')), ['board: no write token file (~/board-token), so board writes are open, as before']);
  const strip = l => l.replace(/until \S+/, 'until T');
  assert.deepEqual(dormant.lines.filter(l => !l.startsWith('board:')).map(strip), plain.lines.map(strip));
});

// With the token on an ack is a paired device's alone (board ed679e56): the acks are not
// served on the socket, and the port takes no token. A stand-in device check: one cookie.
const isPaired = req => req?.headers?.cookie === 'paired';
const P = { Cookie: 'paired' };

test('on: an ack with no token, or with any token, gets 403 and acknowledges nothing; a paired device acks; the list stays readable', async () => {
  const token = newToken(), wrong = newToken();
  const s = await serveAcks({ token, pairedDevice: isPaired });
  const none = await s.ack();
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: ACK_NO_TOKEN_ERROR });
  assert.equal(ACK_NO_TOKEN_ERROR, 'while the board\'s write token is on, an acknowledgement is taken only from a paired device (README, "The board\'s write token")');
  // The right token and a wrong one, with a paired device's cookie or without: one answer.
  for (const headers of [{ 'X-Board-Token': wrong }, { 'X-Board-Token': token }, { 'X-Board-Token': token, ...P }]) {
    const bad = await s.ack(headers);
    assert.equal(bad.status, 403);
    assert.deepEqual(await bad.json(), { error: BOARD_TOKEN_ON_TCP.error });
  }
  // The page's own shape from a browser that is not a paired device: refused the same.
  assert.equal((await s.ack({ Origin: s.origin })).status, 403);
  assert.deepEqual(await s.list(), []);
  assert.deepEqual(s.notices, [], 'a refused ack announces nothing');
  const good = await s.ack(P);
  assert.equal(good.status, 200);
  assert.deepEqual((await good.json()).map(a => a.key), [ALERT_KEY]);
  assert.deepEqual(await s.list(), [ALERT_KEY]);
  assert.deepEqual(s.notices, [ALERT_KEY]);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(s.refusals, ['none', 'port', 'port', 'port', 'none']);
  assert.deepEqual(s.lines.filter(l => l.startsWith('board: refused')), [
    'board: refused a write to /api/acks with no write token (from this machine, with no page or proxy headers)',
    'board: refused a write to /api/acks that carried a write token on the TCP port, where none is taken (it was not compared) (from this machine, with no page or proxy headers)',
    "board: refused a write to /api/acks with no write token (it carried a page's Origin)"
  ]);
  assert.ok(!s.lines.some(l => l.startsWith('ack: refused')), 'the token\'s refusal has one line, the board\'s');
  for (const text of s.lines) assert.ok(!text.includes(token) && !text.includes(wrong));
});

test('on: an un-ack is a paired device\'s too, and its refusal never names the key', async () => {
  const token = newToken();
  const s = await serveAcks({ token, pairedDevice: isPaired });
  assert.equal((await s.ack(P)).status, 200);
  const none = await s.unack();
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: ACK_NO_TOKEN_ERROR });
  for (const sent of [newToken(), token]) {
    const bad = await s.unack({ 'X-Board-Token': sent });
    assert.equal(bad.status, 403);
    assert.deepEqual(await bad.json(), { error: BOARD_TOKEN_ON_TCP.error });
  }
  assert.equal((await s.unack({}, '/api/acks/another%20key%20entirely')).status, 403);
  assert.deepEqual(await s.list(), [ALERT_KEY], 'still acknowledged');
  const refusedLines = s.lines.filter(l => l.startsWith('board: refused'));
  assert.deepEqual(refusedLines, [
    'board: refused a write to /api/acks/<key> with no write token (from this machine, with no page or proxy headers)',
    'board: refused a write to /api/acks/<key> that carried a write token on the TCP port, where none is taken (it was not compared) (from this machine, with no page or proxy headers)'
  ]);
  assert.ok(!s.lines.some(l => l.startsWith('un-ack:')));
  for (const line of refusedLines) assert.ok(!line.includes('disk') && !line.includes('another'));
  const good = await s.unack(P);
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), []);
  assert.deepEqual(await s.list(), []);
});

test('the token\'s check comes first on the acks: a refused one is its 403 whatever else is wrong, and from a paired device the other rules hold', async () => {
  const token = newToken();
  const s = await serveAcks({ token, pairedDevice: isPaired });
  const refused = [
    await s.ack({ 'Content-Type': 'text/plain' }),
    await s.ack({ Origin: 'http://elsewhere.example' }),
    await s.ack({}, '{not json'),
    await s.ack({}, { key: 'local:nothing raised' }),
    await s.unack({ Origin: 'http://elsewhere.example' }),
    await s.unack({}, '/api/acks/%E0%A4%A')
  ];
  for (const res of refused) {
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: ACK_NO_TOKEN_ERROR });
  }
  const t = P;
  assert.equal((await s.ack({ 'Content-Type': 'text/plain', ...t })).status, 415);
  const cross = await s.ack({ Origin: 'http://elsewhere.example', ...t });
  assert.equal(cross.status, 403);
  assert.deepEqual(await cross.json(), { error: 'cross-origin write refused' });
  assert.equal((await s.ack(t, '{not json')).status, 400);
  assert.equal((await s.ack(t, { key: 'local:nothing raised' })).status, 404);
  const crossDelete = await s.unack({ Origin: 'http://elsewhere.example', ...t });
  assert.equal(crossDelete.status, 403);
  assert.deepEqual(await crossDelete.json(), { error: 'cross-origin write refused' });
  assert.equal((await s.unack(t, '/api/acks/%E0%A4%A')).status, 400);
  assert.deepEqual(await s.list(), []);
  // Past the token's check, a refusal is the ack's own and is logged as one.
  assert.ok(s.lines.some(l => l.startsWith('ack: refused (415:')));
});

test('refused acks never use up the minute\'s ten: after a flood of them a paired device still acks', async () => {
  const token = newToken();
  let now = 5_000_000;
  const s = await serveAcks({ token, pairedDevice: isPaired, clock: () => now, setTimer: () => 0 });
  for (let i = 0; i < 25; i++) assert.equal((await s.ack()).status, 403);
  for (let i = 0; i < 5; i++) assert.equal((await s.ack({ 'X-Board-Token': newToken() })).status, 403);
  assert.equal((await s.ack(P)).status, 200);
  // The limit itself still stands for acks that pass the check.
  const statuses = [];
  for (let i = 0; i < 10; i++) statuses.push((await s.ack(P)).status);
  assert.deepEqual(statuses, [...Array(9).fill(200), 429]);
  // And the flood is two lines, not thirty.
  assert.equal(s.lines.filter(l => l.startsWith('board: refused')).length, 2);
});

test('a broken token file on the acks: 403 for a named token and for none, a paired device still acks, nothing else acknowledged', async () => {
  const token = newToken();
  const s = await serveAcks({ token, mode: 0o644, pairedDevice: isPaired });
  const named = await s.ack({ 'X-Board-Token': token });
  assert.equal(named.status, 403);
  assert.deepEqual(await named.json(), { error: BOARD_TOKEN_ON_TCP.error });
  const none = await s.ack();
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: ACK_NO_TOKEN_ERROR });
  assert.equal((await s.unack({ 'X-Board-Token': token })).status, 403);
  assert.deepEqual(await s.list(), []);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(s.refusals, ['port', 'none', 'port']);
  assert.equal((await s.ack(P)).status, 200);
  assert.deepEqual(await s.list(), [ALERT_KEY]);
});

test('a refused ack\'s body is never read, and the answer is the route\'s own: no Connection: close', async () => {
  const s = await serveAcks({ token: newToken() });
  for (const [method, url] of [['POST', '/api/acks'], ['DELETE', UNACK]]) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ key: ALERT_KEY }))]), { method, url, headers: { host: '127.0.0.1:1', 'content-type': 'application/json' } });
    const sent = [];
    const res = {
      headersSent: false,
      writeHead(status, headers) { if (this.headersSent) throw new Error('writeHead twice'); this.headersSent = true; sent.push({ status, headers }); },
      end(text) { sent[0].body = JSON.parse(text); }
    };
    await s.handler(req, res);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].status, 403);
    assert.deepEqual(sent[0].body, { error: ACK_NO_TOKEN_ERROR });
    assert.deepEqual(Object.keys(sent[0].headers).sort(), ['Content-Type', 'X-Content-Type-Options']);
    assert.equal(req.readableDidRead, false, method);
  }
});

// ---- the page on a paired device, with the chat's own store and rule ----

async function pairedStore(d) {
  const devices = createDeviceStore({ path: join(d, 'devices.json') });
  await devices.load();
  const started = await devices.start('a phone');
  assert.equal((await devices.approve(started.code, { by: 'the test' })).ok, true);
  const collected = await devices.status(`__Host-jos-pair=${started.pairToken}`);
  assert.equal(collected.state, 'paired');
  return { devices, cookie: `${COOKIE_NAME}=${collected.token}`, id: collected.device.id };
}
// What server.mjs hands createBoardAuth: the chat's read rule, true when it passes.
const pageRule = guard => req => { guard(req); return true; };

test('the page on a paired device writes with no token; any other page, or a revoked device, does not', async () => {
  const d = dir();
  const { devices, cookie, id } = await pairedStore(d);
  const token = newToken();
  const s = await serve({ token, pairedDevice: pageRule(deviceReadGuard({ devices, login: null })) });
  const tag = (await fetch(s.base)).headers.get('etag');
  const page = { Origin: s.origin, 'If-Match': tag };
  const stranger = await s.send(B, page);
  assert.equal(stranger.status, 403);
  assert.deepEqual(await stranger.json(), { error: BOARD_REFUSALS.none.error });
  assert.equal((await s.send(B, { ...page, Cookie: `${COOKIE_NAME}=${newToken()}` })).status, 403);
  assert.deepEqual(s.onDisk(), A);
  const mine = await s.send(B, { ...page, Cookie: cookie });
  assert.equal(mine.status, 200);
  assert.deepEqual(s.onDisk(), B);
  // The page's other rules still hold for it: a stale copy is a 409, no revision a 428.
  assert.equal((await s.send(A, { ...page, Cookie: cookie })).status, 409);
  assert.equal((await s.send(A, { Origin: s.origin, Cookie: cookie })).status, 428);
  // Nor does the cookie pass the same-origin rule for a page somewhere else.
  const cross = await s.send(A, { 'If-Match': '*', Origin: 'http://elsewhere.example', Cookie: cookie });
  assert.equal(cross.status, 403);
  assert.deepEqual(await cross.json(), { error: 'cross-origin write refused' });
  // The cookie never rescues a request that carries a token, the right one included: the
  // port takes none. And on the socket the same cookie counts for nothing.
  for (const sent of [newToken(), token]) {
    const both = await s.send(A, { 'If-Match': '*', Origin: s.origin, Cookie: cookie, 'X-Board-Token': sent });
    assert.deepEqual([both.status, await both.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
  }
  const onSocket = await s.sock(A, { 'If-Match': '*', Cookie: cookie });
  assert.deepEqual([onSocket.status, await onSocket.json()], [403, { error: BOARD_SOCKET_NO_TOKEN.error }]);
  assert.deepEqual(s.onDisk(), B);
  await devices.revoke(id, 'the test');
  assert.equal((await s.send(A, { 'If-Match': '*', Origin: s.origin, Cookie: cookie })).status, 403);
  assert.deepEqual(s.onDisk(), B);
  rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

test('with the owner\'s login set, a paired device writes only as the owner through the tailnet', async () => {
  const d = dir();
  const { devices, cookie } = await pairedStore(d);
  const s = await serve({ token: newToken(), pairedDevice: pageRule(deviceReadGuard({ devices, login: 'Owner@Example.com' })) });
  const page = { Origin: s.origin, 'If-Match': '*', Cookie: cookie };
  assert.equal((await s.send(B, page)).status, 403);
  assert.equal((await s.send(B, { ...page, 'Tailscale-User-Login': 'other@example.com' })).status, 403);
  assert.deepEqual(s.onDisk(), A);
  assert.equal((await s.send(B, { ...page, 'Tailscale-User-Login': 'owner@example.com' })).status, 200);
  assert.deepEqual(s.onDisk(), B);
  rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

test('the page on a paired device acks and un-acks with no token; a stranger\'s page, or a revoked device, does not', async () => {
  const d = dir();
  const { devices, cookie, id } = await pairedStore(d);
  const token = newToken();
  const s = await serveAcks({ token, pairedDevice: pageRule(deviceReadGuard({ devices, login: null })) });
  const page = { Origin: s.origin };
  assert.equal((await s.ack(page)).status, 403);
  assert.equal((await s.ack({ ...page, Cookie: `${COOKIE_NAME}=${newToken()}` })).status, 403);
  assert.deepEqual(await s.list(), []);
  const mine = await s.ack({ ...page, Cookie: cookie });
  assert.equal(mine.status, 200);
  assert.deepEqual((await mine.json()).map(a => [a.key, a.by]), [[ALERT_KEY, 'jeff']]);
  // The cookie never rescues a request that carries a token (the right one too), nor a page somewhere else.
  assert.equal((await s.unack({ ...page, Cookie: cookie, 'X-Board-Token': newToken() })).status, 403);
  assert.equal((await s.unack({ ...page, Cookie: cookie, 'X-Board-Token': token })).status, 403);
  const cross = await s.unack({ Origin: 'http://elsewhere.example', Cookie: cookie });
  assert.equal(cross.status, 403);
  assert.deepEqual(await cross.json(), { error: 'cross-origin write refused' });
  assert.equal((await s.unack(page)).status, 403);
  assert.deepEqual(await s.list(), [ALERT_KEY]);
  assert.equal((await s.unack({ ...page, Cookie: cookie })).status, 200);
  assert.deepEqual(await s.list(), []);
  await devices.revoke(id, 'the test');
  assert.equal((await s.ack({ ...page, Cookie: cookie })).status, 403);
  assert.deepEqual(await s.list(), []);
  rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

test('with the chat off there is no device to pair, so only the token writes, on the socket', async () => {
  const token = newToken();
  const s = await serve({ token, pairedDevice: pageRule(deviceReadGuard({ devices: null, login: null })) });
  assert.equal((await s.send(B, { Origin: s.origin, 'If-Match': '*', Cookie: `${COOKIE_NAME}=${newToken()}` })).status, 403);
  assert.equal((await s.send(B, { 'X-Board-Token': token })).status, 403);
  assert.deepEqual(s.onDisk(), A);
  assert.equal((await s.sock(B, { 'X-Board-Token': token })).status, 200);
  assert.deepEqual(s.onDisk(), B);
});

// ---- X-Board-Write-By: how a write was taken (Ultron's 12-15 pre-review of board 1313b257) ----

const writeBy = res => res.headers.get('x-board-write-by');

test('stampWriteBy adds the one header to whatever writeHead is given, and only for the three words', () => {
  assert.equal(BOARD_WRITE_BY_HEADER, 'X-Board-Write-By');
  assert.deepEqual([...BOARD_WRITE_BY], ['token', 'device', 'open']);
  const bare = () => {
    const res = { calls: [] };
    res.writeHead = function (...args) { this.calls.push(args); return this; };
    return res;
  };
  let res = bare();
  stampWriteBy(res, 'token');
  assert.equal(res.writeHead(200, { ETag: '"r"' }), res, 'writeHead still answers the response, as Node\'s does');
  assert.deepEqual(res.calls, [[200, { ETag: '"r"', 'X-Board-Write-By': 'token' }]]);
  res = bare();
  stampWriteBy(res, 'device');
  res.writeHead(409, 'Conflict', { A: '1' });
  res.writeHead(200);
  res.writeHead(200, 'OK');
  res.writeHead(200, ['A', '1']);
  assert.deepEqual(res.calls, [
    [409, 'Conflict', { A: '1', 'X-Board-Write-By': 'device' }],
    [200, { 'X-Board-Write-By': 'device' }],
    [200, 'OK', { 'X-Board-Write-By': 'device' }],
    [200, ['A', '1', 'X-Board-Write-By', 'device']]
  ]);
  // Anything else, a server with no check (null) included, leaves the response as it was.
  for (const by of [null, undefined, '', 'Token', 'tokens', 'constructor', 0, ['token'], { by: 'token' }]) {
    const plain = bare();
    const was = plain.writeHead;
    stampWriteBy(plain, by);
    assert.equal(plain.writeHead, was, String(by));
  }
  // A response with no writeHead is left alone rather than thrown at.
  assert.doesNotThrow(() => stampWriteBy({}, 'open'));
  assert.doesNotThrow(() => stampWriteBy(null, 'open'));
});

test('dormant: every answer to a write the check took says open; a server with no check says nothing', async () => {
  const plain = await serve({ auth: false });
  const dormant = await serve();
  for (const s of [plain, dormant]) {
    const want = s === dormant ? 'open' : null;
    assert.equal(writeBy(await s.send(B)), want);
    assert.equal(writeBy(await s.send(A, { 'If-Match': '"0000"' })), want, 'a 409');
    assert.equal(writeBy(await s.send(A, { Origin: 'http://elsewhere.example' })), want, 'a later rule\'s 403');
    assert.equal(writeBy(await fetch(s.base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{not json' })), want, 'a 400');
    assert.equal(writeBy(await fetch(s.base)), null, 'a read is not a write');
  }
  // What a request says of itself is never echoed: the value is the check's.
  assert.equal(writeBy(await dormant.send(B, { 'X-Board-Write-By': 'token' })), 'open');
  assert.equal(writeBy(await dormant.send(B, { 'X-Board-Token': newToken() })), 'open', 'a token sent to a dormant server is taken as open, which is what the writer must hear');
  // The socket of a dormant server says open too, token sent or not; a read says nothing.
  assert.equal(writeBy(await dormant.sock(A)), 'open');
  assert.equal(writeBy(await dormant.sock(B, { 'X-Board-Token': newToken() })), 'open', 'the writer that sent a token hears it was not what took the write');
  assert.equal(writeBy(await dormant.sock(B, { 'X-Board-Write-By': 'token' })), 'open');
  assert.equal(writeBy(await dormant.sock(A, { 'If-Match': '"0000"' })), 'open', 'a 409');
  assert.equal(writeBy(await dormant.sockGet()), null, 'a read is not a write');
  // A socket handler made with no check has no board route at all, never an unchecked one.
  for (const res of [await plain.sock(B), await plain.sockGet()]) assert.deepEqual([res.status, writeBy(res)], [404, null]);
});

test('on: the token\'s write, on the socket, says token; the page\'s, on the port, says device; and a refused one says nothing', async () => {
  const d = dir();
  const { devices, cookie } = await pairedStore(d);
  const token = newToken();
  const s = await serve({ token, pairedDevice: pageRule(deviceReadGuard({ devices, login: null })) });
  const t = { 'X-Board-Token': token };
  assert.equal(writeBy(await s.sock(B, t)), 'token');
  assert.equal(writeBy(await s.sock(A, { 'If-Match': '"0000"', ...t })), 'token', 'a 409');
  assert.equal(writeBy(await viaSocket(s.socketPath, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...t }, body: '{not json' })), 'token', 'a 400');
  assert.equal(writeBy(await viaSocket(s.socketPath, { method: 'PUT', headers: { 'Content-Type': 'text/plain', ...t }, body: 'x' })), 'token', 'a 415');
  const tag = (await fetch(s.base)).headers.get('etag');
  const mine = await s.send(A, { Origin: s.origin, 'If-Match': tag, Cookie: cookie });
  assert.equal(mine.status, 200);
  assert.equal(writeBy(mine), 'device');
  for (const res of [
    await s.send(B), await s.send(B, { 'X-Board-Token': newToken() }), await s.send(B, t), await s.send(B, { Origin: s.origin, 'If-Match': '*' }), await s.send(B, { 'X-Board-Write-By': 'token' }),
    await s.sock(B), await s.sock(B, { 'X-Board-Token': newToken() }), await s.sock(B, { Cookie: cookie }), await s.sock(B, { 'X-Board-Write-By': 'token' })
  ]) {
    assert.equal(res.status, 403);
    assert.equal(writeBy(res), null);
  }
  // Never `device` on the socket, and never `token` on the port.
  assert.equal(writeBy(await s.sock(B, { ...t, Cookie: cookie })), 'token');
  rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

test('a body over the cap, answered with Connection: close (answerError\'s other way out), says token too', async () => {
  // A bare response and a request stream, so the 413 is read whole however the
  // connection would have ended.
  const d = dir();
  writeFileSync(join(d, 'todos.json'), JSON.stringify(A));
  const token = newToken();
  put(join(d, 'board-token'), token);
  const handler = createIngestHandler({ cache: null, todos: createTodoStore(join(d, 'todos.json')), log: () => {}, boardAuth: createBoardAuth({ path: join(d, 'board-token'), home: d, log: () => {} }) });
  const req = Readable.from([Buffer.from('['), Buffer.alloc(1024 * 1024 + 16, 0x30)]);
  Object.assign(req, { method: 'PUT', url: '/api/todos', headers: { host: '127.0.0.1', 'content-type': 'application/json', 'x-board-token': token } });
  const res = { status: null, headers: null, body: '', writeHead(code, h) { this.status = code; this.headers = h; return this; }, end(b) { this.body = b ?? ''; } };
  await handler(req, res);
  assert.equal(res.status, 413);
  assert.equal(res.headers.Connection, 'close');
  assert.equal(res.headers['X-Board-Write-By'], 'token');
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'todos.json'), 'utf8')), A);
  rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

test('a broken token file: the refused write says nothing, a paired device\'s says device', async () => {
  const token = newToken();
  const s = await serve({ token, mode: 0o644, pairedDevice: () => true });
  const named = await s.sock(B, { 'X-Board-Token': token });
  assert.equal(named.status, 503);
  assert.equal(writeBy(named), null);
  const onPort = await s.send(B, { 'X-Board-Token': token });
  assert.deepEqual([onPort.status, writeBy(onPort)], [403, null]);
  const page = await s.send(B);
  assert.equal(page.status, 200);
  assert.equal(writeBy(page), 'device');
});

test('the archive\'s bring-back and the acks say how they were taken too', async () => {
  const token = newToken();
  const now = Date.now() + ARCHIVE_QUIET_MS + 60_000;
  const old = { id: 'old', text: 'finished long ago', lane: 'done', tag: 'Ops', doneAt: new Date(now - 20 * 86400e3).toISOString(), createdAt: MADE };
  const s = await serve({ token, board: [...A, old], pairedDevice: isPaired });
  await s.todos.archiveDone({ days: 14, now });
  const restore = headers => fetch(`${s.base}/archive/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ ids: ['old'] }) });
  assert.equal(writeBy(await restore({})), null);
  assert.equal(writeBy(await restore({ 'X-Board-Token': token })), null);
  const back = await restore(P);
  assert.equal(back.status, 200);
  assert.equal(writeBy(back), 'device');
  const acks = await serveAcks({ token, pairedDevice: isPaired });
  for (const refused of [await acks.ack(), await acks.ack({ 'X-Board-Token': token })]) {
    assert.equal(refused.status, 403);
    assert.equal(writeBy(refused), null);
  }
  const acked = await acks.ack(P);
  assert.equal(acked.status, 200);
  assert.equal(writeBy(acked), 'device');
  const unacked = await acks.unack(P);
  assert.equal(unacked.status, 200);
  assert.equal(writeBy(unacked), 'device');
  assert.equal(writeBy(await acks.unack()), null);
  const open = await serveAcks();
  assert.equal(writeBy(await open.ack()), 'open');
  assert.equal(writeBy(await open.unack()), 'open');
  assert.equal(writeBy(await fetch(`${open.origin}/api/acks`)), null, 'the list is a read');
});

// ---- JARVIS_OS_BOARD_TOKEN under launchd (Ultron's 12-15 M2) ----

test('JARVIS_OS_BOARD_TOKEN: a scratch server\'s other path; this server\'s own launchd job ignores it and reads the token\'s own path', () => {
  assert.equal(BOARD_TOKEN_ENV, 'JARVIS_OS_BOARD_TOKEN');
  const home = '/Users/someone';
  const own = defaultBoardTokenPath(home);
  const label = 'net.example.control-room';
  const at = (env, ppid, ownLabel = label) => boardTokenPathFor({ env, ppid, home, ownLabel });
  const taken = path => ({ path, ignored: false, stop: false });
  // Not set (or empty, as `||` read it before): the own path, nothing set aside, whatever
  // the start looks like and whether or not a label is known.
  for (const ppid of [1, 4242]) {
    for (const ownLabel of [label, null]) {
      assert.deepEqual(at({}, ppid, ownLabel), taken(own));
      assert.deepEqual(at({ JARVIS_OS_BOARD_TOKEN: '' }, ppid, ownLabel), taken(own));
      assert.deepEqual(at({ JARVIS_OS_BOARD_TOKEN: undefined, XPC_SERVICE_NAME: 'net.example.job' }, ppid, ownLabel), taken(own));
    }
  }
  // A shell's start (Terminal carries XPC_SERVICE_NAME=0, many carry none): taken.
  for (const ownLabel of [label, null]) {
    assert.deepEqual(at({ JARVIS_OS_BOARD_TOKEN: '/tmp/scratch/board-token' }, 4242, ownLabel), taken('/tmp/scratch/board-token'));
    assert.deepEqual(at({ JARVIS_OS_BOARD_TOKEN: '/tmp/scratch/board-token', XPC_SERVICE_NAME: '0' }, 4242, ownLabel), taken('/tmp/scratch/board-token'));
    assert.deepEqual(at({ JARVIS_OS_BOARD_TOKEN: '/tmp/scratch/board-token', XPC_SERVICE_NAME: '' }, 4242, ownLabel), taken('/tmp/scratch/board-token'));
  }
  // This server's own job (Ultron's 12-17 L1): its label in XPC_SERVICE_NAME, with launchd
  // as the parent (the plist's wrapper execs node) or not (a wrapper that doesn't exec).
  for (const ppid of [1, 4242]) {
    assert.deepEqual(at({ JARVIS_OS_BOARD_TOKEN: '/nowhere/board-token', XPC_SERVICE_NAME: label }, ppid), { path: own, ignored: true, stop: false }, String(ppid));
  }
  // Looks like launchd's, but not this job's: launchd the parent with no label or another
  // (an orphaned scratch server), another job's label (iTerm's, a shell under some launchd
  // job), a label that only starts like it, or no own label known at all. It stops: no path.
  for (const [env, ppid, ownLabel] of [
    [{ JARVIS_OS_BOARD_TOKEN: '/nowhere/board-token' }, 1, label],
    [{ JARVIS_OS_BOARD_TOKEN: '/nowhere/board-token', XPC_SERVICE_NAME: '0' }, 1, label],
    [{ JARVIS_OS_BOARD_TOKEN: '/nowhere/board-token', XPC_SERVICE_NAME: 'application.com.example.term.1' }, 4242, label],
    [{ JARVIS_OS_BOARD_TOKEN: '/nowhere/board-token', XPC_SERVICE_NAME: `${label}.scratch` }, 1, label],
    [{ JARVIS_OS_BOARD_TOKEN: '/nowhere/board-token', XPC_SERVICE_NAME: label }, 1, null],
    [{ JARVIS_OS_BOARD_TOKEN: '/nowhere/board-token', XPC_SERVICE_NAME: label }, 4242, ''],
    [{ JARVIS_OS_BOARD_TOKEN: '/nowhere/board-token', XPC_SERVICE_NAME: '' }, 1, '']
  ]) {
    assert.deepEqual(at(env, ppid, ownLabel), { path: null, ignored: false, stop: true }, JSON.stringify([env, ppid, ownLabel]));
  }
  assert.equal(startedByLaunchd({ env: {}, ppid: 1 }), true);
  assert.equal(startedByLaunchd({ env: { XPC_SERVICE_NAME: 'net.example.job' }, ppid: 4242 }), true);
  for (const env of [{}, { XPC_SERVICE_NAME: '0' }, { XPC_SERVICE_NAME: '' }, null]) assert.equal(startedByLaunchd({ env, ppid: 4242 }), false, JSON.stringify(env));
  // Fixed words: never the variable's value, nor the label, which whoever set them chose.
  assert.equal(BOARD_TOKEN_ENV_IGNORED_LINE, 'board: JARVIS_OS_BOARD_TOKEN is set, and ignored because launchd started this server: the write token is read from its own path');
  assert.equal(BOARD_TOKEN_ENV_STOP_LINE, "board: JARVIS_OS_BOARD_TOKEN is set and this start looks like launchd's, but not like this server's own job (its XPC_SERVICE_NAME is not the label of config's heal self target, or there is none): the server stops rather than read the live write token file and its marker");
  assert.equal(BOARD_TOKEN_ENV_STOP_EXIT, 78);
});

test('boardTokenPathFor reads the process\'s own environment and parent by default, with no own label', () => {
  const d = dir();
  const mod = new URL('../lib/board-token.mjs', import.meta.url).href;
  const script = `const m = await import(${JSON.stringify(mod)}); process.stdout.write(JSON.stringify([m.boardTokenPathFor(), m.boardTokenPathFor({ ownLabel: 'net.example.control-room' })]));`;
  // A child of this test, so its parent is never launchd; HOME is the temp folder, so
  // the own path it falls back to is never the real one.
  const run = env => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { HOME: d, ...env }, encoding: 'utf8', timeout: 20_000 }));
  const scratch = join(d, 'scratch-token');
  const own = join(d, '.local', 'state', 'jarvis-os', 'board-token');
  const taken = { path: scratch, ignored: false, stop: false };
  assert.deepEqual(run({ JARVIS_OS_BOARD_TOKEN: scratch, XPC_SERVICE_NAME: '0' }), [taken, taken]);
  // The job's label with no own label given is not known to be this job: it stops.
  assert.deepEqual(run({ JARVIS_OS_BOARD_TOKEN: scratch, XPC_SERVICE_NAME: 'net.example.control-room' }), [{ path: null, ignored: false, stop: true }, { path: own, ignored: true, stop: false }]);
  assert.deepEqual(run({ XPC_SERVICE_NAME: '0' }), [{ path: own, ignored: false, stop: false }, { path: own, ignored: false, stop: false }]);
  rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

// ---- the wiring and the notes ----

// server.mjs starts collectors and `claude -p` and can't run in a test.
const code = src => src.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');

test('server.mjs: the handler gets boardAuth, made on the default path, with the chat\'s read rule for the page', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  assert.match(src, /import \{ createBoardAuth, boardTokenPathFor, BOARD_TOKEN_ENV_IGNORED_LINE, BOARD_TOKEN_ENV_STOP_LINE, BOARD_TOKEN_ENV_STOP_EXIT, defaultBoardMarkerPath \} from '\.\/lib\/board-token\.mjs';/);
  // The path is boardTokenPathFor's alone (Ultron's 12-15 M2): under this server's own
  // launchd job the variable is set aside with one line, and nothing else in server.mjs
  // reads the variable. The job is known by the label of config's heal self target, and a
  // start that looks like launchd's but is not that job stops (his 12-17 L1).
  assert.match(src, /const boardTokenWhere = boardTokenPathFor\(\{ ownLabel: \[\.\.\.healSettings\.targets\.values\(\)\]\.find\(t => t\.kind === 'self'\)\?\.label \?\? null \}\);\s*if \(boardTokenWhere\.stop\) \{\s*console\.error\(BOARD_TOKEN_ENV_STOP_LINE\);\s*process\.exit\(BOARD_TOKEN_ENV_STOP_EXIT\);\s*\}\s*if \(boardTokenWhere\.ignored\) console\.error\(BOARD_TOKEN_ENV_IGNORED_LINE\);\s*const boardTokenPath = boardTokenWhere\.path;/);
  assert.ok(!src.includes('JARVIS_OS_BOARD_TOKEN'), 'server.mjs reads the variable only through boardTokenPathFor');
  assert.equal(src.match(/boardTokenPathFor\(/g).length, 1);
  // Decided right after the heal settings it reads, before anything listens or the heal
  // ledger, the OpenTelemetry receiver or the sockets are touched.
  const decided = src.indexOf('const boardTokenWhere = boardTokenPathFor(');
  assert.ok(decided > src.indexOf('const healSettings = readHealConfig(config);'));
  for (const later of ['await heal.load();', 'otelServer.listen(', 'const stateDir = ', 'server.listen(PORT', 'registry.startAll()']) {
    assert.ok(src.indexOf(later) > decided, later);
  }
  // The marker beside the token file; and a change told before the events exist waits
  // for them (boards be178c63, 01c44f6a), handed on right after they load. A removal also
  // goes to the owner's phone (board a56680f6), whether or not the events exist; its
  // marker stays while that push is owed, and a start takes an owed one back (53607d86).
  assert.match(src, /const boardAuth = createBoardAuth\(\{\s*path: boardTokenPath,\s*marker: defaultBoardMarkerPath\(boardTokenPath\),\s*pairedDevice: req => \{\s*if \(!boardPageWriter\) return false;\s*boardPageWriter\(req\);[^\n]*\s*return true;\s*\},\s*onChange: what => \{\s*try \{ boardOffPush\.note\(what\)\.catch\(\(\) => \{\}\); \} catch \{[^}]*\}\s*try \{ bundles\?\.noteToken\(what\)\.catch\(\(\) => \{\}\); \} catch \{[^}]*\}\s*return events \? events\.board\(what\) : holdBoardTold\(boardTold, what\);\s*\},\s*holdOff: \(\) => boardOffPush\.owed\('off'\),\s*onOffOwed: record => boardOffPush\.resume\(record\)\s*\}\);/);
  assert.match(src, /await events\.load\(\);\s*bundleMaker = events\.takeBundleDue\(\);\s*bundleStore = chatStore;\s*flushBoardTold\(boardTold, what => events\.board\(what\)\);/);
  assert.ok(src.indexOf('const boardTold = [];') > 0 && src.indexOf('const boardTold = [];') < src.indexOf('const boardAuth = createBoardAuth('));
  assert.match(src, /boardPageWriter = deviceReadGuard\(\{ devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\);/);
  const made = src.indexOf('const boardAuth = createBoardAuth(');
  const handler = src.indexOf('const api = createHandler({');
  assert.ok(made > 0 && made < handler);
  const call = src.slice(handler, src.indexOf('});', handler));
  assert.match(call, /[\s,]boardAuth[\s,]/);
  assert.ok(src.slice(made, handler).includes('await boardAuth.status();'), 'the start line');
  // The token's events (boards 3ad5dadb, e5e837ed): a refused write's kind goes to the
  // events' `board`, as a change does above; `events` is declared before either can run.
  assert.match(call, /onBoardRefusal: kind => events\?\.board\('write-refused', \{ reason: kind \}\),/);
  const declared = src.indexOf('let events = null;');
  assert.ok(declared > 0 && declared < made, '`events` must be declared before boardAuth is made: its first read runs at once');
  // The health strip's mode, asked by the collector on every pass.
  assert.match(src, /const health = createHealth\(\{[^\n]*boardToken: \(\) => boardAuth\.view\(\) \}\);/);
  assert.ok(src.indexOf('registry.startAll()') > made, 'the collectors start after boardAuth is made');
});

test('routes.mjs: both board write routes and both ack write routes ask the token\'s check before any other rule or the body', async () => {
  const src = code(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8'));
  assert.equal(src.match(/const by = await guardBoardWrite\(req, res, path\);/g).length, 2);
  // The PUT keeps who the write is by, for the bundle marker's rule (todos.mjs, markerRefusal).
  assert.match(src, /if \(req\.method === 'PUT'\) \{\s*const by = await guardBoardWrite\(req, res, path\);\s*guardWrite\(req\);/);
  // So does the archive's way back (board 1601ddcd, M2): a marked item comes back only by the token.
  assert.match(src, /if \(path === '\/api\/todos\/archive\/restore' && req\.method === 'POST'\) \{\s*const by = await guardBoardWrite\(req, res, path\);\s*guardWrite\(req\);/);
  // A write the check took says how on its answer (X-Board-Write-By): stamped once, in
  // the guard, right where the verdict is ok, and nowhere else.
  assert.match(src, /if \(verdict\.ok\) \{\s*const by = typeof verdict\.by === 'string' \? verdict\.by : null;\s*stampWriteBy\(res, by\);\s*return by;\s*\}/);
  assert.equal(src.match(/stampWriteBy\(res, /g).length, 1);
  assert.match(src, /const saved = await todos\.unarchive\(ids, \{ by \}\);/);
  assert.match(src, /todos\.save\(body, \{ ifMatch: [^\n]*, by \}\)/);
  // Every board write the store offers a route is behind it.
  assert.equal(src.match(/todos\.(save|unarchive|write|unarchiveAll)\(/g).length, 2);
  // The acks: the check is the POST's first statement, ahead of its refusal log, the
  // origin rule and the limit; and the DELETE's, under a route name that is not the key.
  assert.equal(src.match(/await guardBoardWrite\(/g).length, 4);
  assert.match(src, /if \(req\.method === 'GET'\) return json\(res, 200, await acks\.read\(Date\.now\(\)\)\);\s*if \(req\.method === 'POST'\) await guardBoardWrite\(req, res, path, \{ error: ACK_NO_TOKEN_ERROR \}\);\s*if \(req\.method === 'POST'\) return await withAckRefusalLog\(async \(\) => \{\s*guardWrite\(req\);/);
  assert.match(src, /if \(unack && req\.method === 'DELETE'\) \{\s*await guardBoardWrite\(req, res, UNACK_ROUTE, \{ error: ACK_NO_TOKEN_ERROR \}\);\s*guardDelete\(req\);/);
  assert.match(src, /const UNACK_ROUTE = '\/api\/acks\/<key>';/);
  // Every ack write the store offers a route is behind it too.
  assert.equal(src.match(/acks\.(add|remove)\(/g).length, 2);
  // What a refusal hands on is its kind, and nothing of the request.
  assert.equal(src.match(/onBoardRefusal\(/g).length, 1);
  assert.match(src, /Promise\.resolve\(\)\.then\(\(\) => onBoardRefusal\(kind\)\)/);
  assert.equal(src.match(/noteBoardRefusal\(/g).length, 1, 'its one call, in the guard');
  assert.match(src, /noteBoardRefusal\(verdict\.kind\);/);
});

test('the changed line and the listener\'s words are fixed', () => {
  assert.equal(boardTokenChangedLine('~/x'), 'board: the write token changed (~/x): a write with the token it held before is refused from now on');
  assert.deepEqual([...BOARD_TOKEN_CHANGES], ['token-changed', 'token-off', 'token-broken', 'token-off-down', 'token-written-down', 'marker-failed']);
  assert.deepEqual(Object.values(BOARD_REFUSALS).map(r => r.kind), ['none', 'wrong', 'broken']);
  assert.equal(boardTokenDownLine('token-off-down', '~/x'), 'board: the write token file (~/x) was removed while this server was down: a token was on when the last run last looked');
  assert.equal(boardTokenDownLine('token-written-down', '~/x'), 'board: the write token file (~/x) was written, or another put in its place, while this server was down; whether the token in it changed is not known');
  assert.equal(boardMarkerFailedLine('EACCES'), "board: the write token's marker could not be kept (EACCES); a token removed or written while this server is down will not be told at the next start");
});

// ---- what the start's read tells waits for the events (lib/board-told.mjs) ----

test('what the token told before the events exist is held, each word once and in order, and handed on once', async () => {
  const list = [];
  for (const what of ['token-broken', 'token-off-down', 'token-broken', 'other', undefined, null, 7, 'constructor', 'token-written-down']) holdBoardTold(list, what);
  assert.deepEqual(list, ['token-broken', 'token-off-down', 'token-written-down']);
  const sent = [];
  flushBoardTold(list, what => { sent.push(what); if (what === 'token-broken') throw new Error('boom'); return what === 'token-off-down' ? Promise.reject(new Error('later')) : undefined; });
  assert.deepEqual(sent, ['token-broken', 'token-off-down', 'token-written-down'], 'one that throws or rejects never holds the others');
  assert.deepEqual(list, [], 'handed on once');
  flushBoardTold(list, what => sent.push(what));
  assert.equal(sent.length, 3);
  await new Promise(r => setImmediate(r));
  // Every word the token tells is one the list takes.
  const all = [];
  for (const what of BOARD_TOKEN_CHANGES) holdBoardTold(all, what);
  assert.deepEqual(all, [...BOARD_TOKEN_CHANGES]);
});

test('README: the token\'s section names the header, the file, its mode and the 403, and holds no token', async () => {
  const readme = await readFile(new URL('../../README.md', import.meta.url), 'utf8');
  const at = readme.indexOf("\n### The board's write token");
  assert.ok(at > 0, 'the section');
  const section = readme.slice(at, readme.indexOf('\n### ', at + 5));
  for (const word of ['X-Board-Token', '~/.local/state/jarvis-os/board-token', '0600', '403', '503', 'paired device', 'JARVIS_OS_BOARD_TOKEN']) {
    assert.ok(section.includes(word), word);
  }
  // The follow-ups (boards 3ad5dadb, e5e837ed): the acks' routes, the hard link, the
  // changed line, the three events by name and the strip's chip.
  for (const word of ['`POST /api/acks`', '`DELETE /api/acks/<key>`', 'no hard link', 'the write token changed', 'board-token-changed', 'board-token-off', 'board-write-refused', '`Board token` chip', 'event="unknown"']) {
    assert.ok(section.includes(word), word);
  }
  assert.ok(!section.includes('are not board writes and are not covered'), 'the README still says acks are not covered');
  // Nothing in it that could be read as a real token: no run of 32 or more token characters.
  assert.ok(!/[A-Za-z0-9_\-+/=]{32,}/.test(section.replace(/~\/[\w./-]+/g, '')), 'something token-shaped is in the README');
});
