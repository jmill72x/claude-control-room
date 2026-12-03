// The board's write token (lib/board-token.mjs, routes.mjs; board aa307679): while the
// token's file exists, a board write needs the token or a paired device; with no file
// the board takes writes exactly as before. Every test here runs against a throwaway
// store and a token file in a temp folder, and the HTTP tests against their own server
// on a random port, never the live board on :8322 or the real token file.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, constants, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createTodoStore, ARCHIVE_QUIET_MS } from '../todos.mjs';
import { createAckStore } from '../acks.mjs';
import { createCache } from '../cache.mjs';
import { createHandler } from '../routes.mjs';
import { createDeviceStore, COOKIE_NAME } from '../lib/chat-devices.mjs';
import { deviceReadGuard } from '../lib/feed-routes.mjs';
import {
  BOARD_TOKEN_HEADER, BOARD_TOKEN_MIN, BOARD_TOKEN_MAX, BOARD_REFUSALS, BOARD_REFUSAL_WORDS, ACK_NO_TOKEN_ERROR, BOARD_TOKEN_CHANGES,
  defaultBoardTokenPath, readBoardToken, tokenMatches, boardCaller, boardTokenLine, boardTokenChangedLine, createBoardAuth
} from '../lib/board-token.mjs';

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

test('no file: off. A file with a token: on, holding only its SHA-256', async () => {
  const path = join(dir(), 'board-token');
  assert.deepEqual(await readBoardToken(path), { state: 'off' });
  assert.deepEqual(await readBoardToken(join(dir(), 'no-such-folder', 'board-token')), { state: 'off' });
  const token = newToken();
  put(path, token);
  const read = await readBoardToken(path);
  assert.deepEqual(Object.keys(read).sort(), ['digest', 'state']);
  assert.equal(read.state, 'on');
  assert.ok(read.digest.equals(sha256(token)));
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

test('over HTTP a hard-linked token file fails closed: 503 for its own token, and the line says why', async () => {
  const token = newToken();
  const s = await serve({ token });
  assert.equal((await s.send(B, { 'X-Board-Token': token })).status, 200);
  linkSync(s.tokenPath, join(s.d, 'second-name'));
  const named = await s.send(A, { 'X-Board-Token': token });
  assert.equal(named.status, 503);
  assert.deepEqual(await named.json(), { error: BOARD_REFUSALS.broken.error });
  assert.equal((await s.send(A)).status, 403);
  assert.deepEqual(s.onDisk(), B);
  assert.ok(s.lines.includes("board: the write token file (~/board-token) can't be used: it has more than one name (a hard link). A write that names a token is refused until the file is fixed or removed; a paired device's still goes through"));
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
  assert.equal(src.match(/tokenMatches\(/g).length, 2, 'its definition and the check\'s one call');
  assert.match(src, /return tokenMatches\(header, token\.digest\) \? \{ ok: true, by: 'token' \} : \{ ok: false, \.\.\.BOARD_REFUSALS\.wrong \};/);
  assert.equal(src.match(/\bheader\b/g).length, 6, 'the header is used somewhere new: read this test before changing the count');
  assert.equal(src.match(/\bdigest\b/g).length, 9, 'the digest is used somewhere new: read this test before changing the count');
  assert.equal(src.match(/\blastDigest\b/g).length, 4, 'the kept digest is used somewhere new: read this test before changing the count');
  assert.ok(!/\.equals\(|\.compare\(|localeCompare|indexOf\(|includes\(|startsWith\('[^`]|endsWith\(/.test(src.replace('path.startsWith(`${home}/`)', '')));
  // The two log calls take lines built from the mode and the path, nothing else, and
  // what a listener or the health strip is handed is a fixed word or the mode.
  assert.deepEqual(src.match(/\blog\([^\n]*/g), ['log(boardTokenLine(now, shown, { first: last === null }));', 'log(boardTokenChangedLine(shown));']);
  assert.deepEqual(src.match(/\btell\('[^']*'\)/g), ["tell('token-changed')", "tell('token-off')"]);
  assert.match(src, /try \{ Promise\.resolve\(onChange\(what\)\)\.catch\(\(\) => \{\}\); \} catch \{/);
  const view = src.slice(src.indexOf('const view = async'), src.indexOf('return { check, status, view, path, shown };'));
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
  for (const headers of [{}, { 'X-Board-Token': 'anything' }, { 'X-Board-Token': '' }, { Origin: 'http://elsewhere.example' }]) {
    assert.deepEqual(await auth.check(reqOf(headers)), { ok: true, by: 'open' });
  }
  assert.deepEqual(lines, ['board: no write token file (~/board-token), so board writes are open, as before']);
});

test('on: the token writes, a wrong or missing one does not, and a paired device writes with none', async () => {
  const d = dir();
  const token = newToken();
  put(join(d, 'board-token'), `${token}\n`);
  let paired = false;
  const { auth, lines } = authIn(d, { pairedDevice: () => paired });
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': token })), { ok: true, by: 'token' });
  assert.deepEqual(await auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': newToken() })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': '' })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': `${token}, ${token}` })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.deepEqual(await auth.check(undefined), { ok: false, ...BOARD_REFUSALS.none });
  paired = true;
  assert.deepEqual(await auth.check(reqOf({})), { ok: true, by: 'device' });
  // A request that names a token is judged on it alone: the cookie never rescues it.
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': newToken() })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': token })), { ok: true, by: 'token' });
  assert.deepEqual(lines, ['board: writes need the write token (~/board-token) or a paired device']);
  assert.deepEqual([BOARD_REFUSALS.none.status, BOARD_REFUSALS.wrong.status, BOARD_REFUSALS.broken.status], [403, 403, 503]);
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
  assert.equal((await auth.check(reqOf({ 'X-Board-Token': first }))).by, 'token');
  put(path, second);
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': first })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.equal((await auth.check(reqOf({ 'X-Board-Token': second }))).by, 'token');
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
  assert.equal((await auth.check(reqOf({ 'X-Board-Token': first }))).by, 'token');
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
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': first })), { ok: false, ...BOARD_REFUSALS.wrong });
  assert.equal((await auth.check(reqOf({ 'X-Board-Token': second }))).by, 'token');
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
  assert.deepEqual(never.told, []);
  // On, then broken (its mode), then on again with the same token: nothing told.
  const d2 = dir();
  const w = watched(d2);
  put(w.path, token);
  await w.auth.status();
  chmodSync(w.path, 0o644);
  assert.equal(await w.auth.status(), 'broken');
  chmodSync(w.path, 0o600);
  assert.equal(await w.auth.status(), 'on');
  await w.settle();
  assert.deepEqual(w.told, []);
  // Broken, then back with another token: changed. Broken, then gone: off.
  put(w.path, 'short');
  assert.equal(await w.auth.status(), 'broken');
  put(w.path, newToken());
  assert.equal(await w.auth.status(), 'on');
  await w.settle();
  assert.deepEqual(w.told, [['token-changed']]);
  chmodSync(w.path, 0o640);
  assert.equal(await w.auth.status(), 'broken');
  rmSync(w.path);
  assert.equal(await w.auth.status(), 'off');
  assert.equal(await w.auth.status(), 'off');
  await w.settle();
  assert.deepEqual(w.told, [['token-changed'], ['token-off']]);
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
    const changed = await Promise.race([auth.check(reqOf({ 'X-Board-Token': next })), held]);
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
    assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': newToken() })), { ok: false, ...BOARD_REFUSALS.wrong });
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

test('a broken file is never "no file": a named token gets 503, a paired device still writes, and each reason is said once', async () => {
  const d = dir();
  const token = newToken();
  const { auth, lines, path } = authIn(d, { pairedDevice: req => req?.headers?.cookie === 'paired' });
  put(path, token, 0o644);
  assert.equal(await auth.status(), 'broken');
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': token })), { ok: false, ...BOARD_REFUSALS.broken });
  assert.deepEqual(await auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
  assert.deepEqual(await auth.check(reqOf({ Cookie: 'paired' })), { ok: true, by: 'device' });
  assert.deepEqual(await auth.check(reqOf({ Cookie: 'paired', 'X-Board-Token': token })), { ok: false, ...BOARD_REFUSALS.broken });
  put(path, 'short');
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': 'short' })), { ok: false, ...BOARD_REFUSALS.broken });
  put(path, token);
  assert.equal((await auth.check(reqOf({ 'X-Board-Token': token }))).by, 'token');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^board: the write token file \(~\/board-token\) can't be used: others can read or write it \(its mode must be 0600\)\. A write that names a token is refused until the file is fixed or removed; a paired device's still goes through$/);
  assert.match(lines[1], /can't be used: it must hold one line of 32 to 512 printable characters with no spaces\./);
  assert.equal(lines[2], 'board: writes need the write token (~/board-token) or a paired device');
  for (const line of lines) assert.ok(!line.includes(token) && !line.includes('short'));
});

test('a read that throws is a broken file, and the check still answers', async () => {
  const lines = [];
  const auth = createBoardAuth({ path: '/nowhere/board-token', home: '/home/x', log: l => lines.push(l), read: async () => { throw new Error('boom'); } });
  assert.deepEqual(await auth.check(reqOf({ 'X-Board-Token': newToken() })), { ok: false, ...BOARD_REFUSALS.broken });
  assert.deepEqual(await auth.check(reqOf({})), { ok: false, ...BOARD_REFUSALS.none });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^board: the write token file \(\/nowhere\/board-token\) can't be used: it could not be read \(error\)\./);
});

test('the mode lines and the answers are fixed words', () => {
  assert.equal(boardTokenLine({ state: 'off' }, '~/x', { first: true }), 'board: no write token file (~/x), so board writes are open, as before');
  assert.equal(boardTokenLine({ state: 'off' }, '~/x'), 'board: the write token file (~/x) is gone, so board writes are open again');
  assert.equal(boardTokenLine({ state: 'on', digest: Buffer.alloc(32, 7) }, '~/x'), 'board: writes need the write token (~/x) or a paired device');
  assert.equal(BOARD_REFUSALS.none.error, 'the board takes writes only with its write token or from a paired device (README, "The board\'s write token")');
  assert.equal(BOARD_REFUSALS.wrong.error, 'the write token is wrong (README, "The board\'s write token")');
  assert.equal(BOARD_REFUSALS.broken.error, "the board's write token file can't be used, so no token can be checked; the server log says why");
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
async function serve({ token, mode = 0o600, pairedDevice, auth = true, clock, setTimer, board = A } = {}) {
  const d = dir();
  const boardPath = join(d, 'todos.json');
  writeFileSync(boardPath, JSON.stringify(board));
  const tokenPath = join(d, 'board-token');
  if (token !== undefined) put(tokenPath, token, mode);
  const lines = [];
  const log = l => lines.push(l);
  const todos = createTodoStore(boardPath);
  const boardAuth = auth ? createBoardAuth({ path: tokenPath, home: d, log, ...(pairedDevice ? { pairedDevice } : {}) }) : null;
  const handler = createHandler({ cache: null, todos, config: {}, log, boardAuth, ...(clock ? { clock } : {}), ...(setTimer ? { setTimer } : {}) });
  const server = createServer(handler);
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/api/todos`;
  const send = (list, headers = {}) => fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(list) });
  const onDisk = () => JSON.parse(readFileSync(boardPath, 'utf8'));
  const copies = () => (existsSync(join(d, 'todos-history')) ? readdirSync(join(d, 'todos-history')).length : 0);
  return { d, base, origin, send, lines, onDisk, copies, todos, boardPath, tokenPath, port: server.address().port };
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

test('on over HTTP: a PUT with no token or a wrong one gets 403 and writes nothing; the right one lands; a GET stays open', async () => {
  const token = newToken();
  const s = await serve({ token: `${token}\n` });
  const wrong = newToken();
  const none = await s.send(B);
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: BOARD_REFUSALS.none.error });
  const bad = await s.send(B, { 'X-Board-Token': wrong });
  assert.equal(bad.status, 403);
  assert.deepEqual(await bad.json(), { error: BOARD_REFUSALS.wrong.error });
  assert.deepEqual(s.onDisk(), A);
  assert.equal(s.copies(), 0, 'a refused write keeps no history copy');
  // Reads carry no token and stay open.
  const read = await fetch(s.base);
  assert.equal(read.status, 200);
  assert.deepEqual(await read.json(), A);
  assert.equal((await fetch(`${s.base}/archive`)).status, 200);
  // The lead's write: GET, then PUT with If-Match and the token, no Origin.
  const good = await s.send(B, { 'If-Match': read.headers.get('etag'), 'X-Board-Token': token });
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), B);
  assert.deepEqual(s.onDisk(), B);
  // And the header's name in any case.
  assert.equal((await s.send(A, { 'x-board-token': token })).status, 200);
  assert.equal((await s.send(B, { 'X-BOARD-TOKEN': token })).status, 200);
  // No line and no answer ever held either token.
  assert.deepEqual(s.lines, [
    'board: writes need the write token (~/board-token) or a paired device',
    'board: refused a write to /api/todos with no write token (from this machine, with no page or proxy headers)',
    'board: refused a write to /api/todos with a wrong write token (from this machine, with no page or proxy headers)'
  ]);
  for (const text of [...s.lines, BOARD_REFUSALS.none.error, BOARD_REFUSALS.wrong.error]) assert.ok(!text.includes(token) && !text.includes(wrong));
});

test('the token comes first: a refused write is the token\'s 403 whatever else is wrong with it, and with the token the other rules still hold', async () => {
  const token = newToken();
  const s = await serve({ token });
  const refused = [
    await fetch(s.base, { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: '[]' }),
    await s.send(B, { Origin: 'http://elsewhere.example' }),
    await s.send(B, { Origin: s.origin }),
    await fetch(s.base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{not json' })
  ];
  for (const res of refused) {
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: BOARD_REFUSALS.none.error });
  }
  const t = { 'X-Board-Token': token };
  assert.equal((await fetch(s.base, { method: 'PUT', headers: { 'Content-Type': 'text/plain', ...t }, body: '[]' })).status, 415);
  const cross = await s.send(B, { Origin: 'http://elsewhere.example', ...t });
  assert.equal(cross.status, 403);
  assert.deepEqual(await cross.json(), { error: 'cross-origin write refused' });
  assert.equal((await s.send(B, { Origin: s.origin, ...t })).status, 428);
  assert.equal((await s.send(B, { 'If-Match': '"0000"', ...t })).status, 409);
  assert.equal((await fetch(s.base, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...t }, body: '{not json' })).status, 400);
  assert.deepEqual(s.onDisk(), A);
});

test('the archive\'s bring-back is a board write: 403 without the token, taken with it', async () => {
  const token = newToken();
  const now = Date.now() + ARCHIVE_QUIET_MS + 60_000;
  const old = { id: 'old', text: 'finished long ago', lane: 'done', tag: 'Ops', doneAt: new Date(now - 20 * 86400e3).toISOString(), createdAt: MADE };
  const s = await serve({ token, board: [...A, old] });
  assert.deepEqual((await s.todos.archiveDone({ days: 14, now })).ids, ['old']);
  const restore = headers => fetch(`${s.base}/archive/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ ids: ['old'] }) });
  const none = await restore({});
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: BOARD_REFUSALS.none.error });
  assert.equal((await restore({ 'X-Board-Token': newToken() })).status, 403);
  assert.deepEqual(s.onDisk().map(t => t.id), [1]);
  const good = await restore({ 'X-Board-Token': token });
  assert.equal(good.status, 200);
  assert.deepEqual(s.onDisk().map(t => t.id), [1, 'old']);
  assert.deepEqual(s.lines.filter(l => l.startsWith('board: refused')), [
    'board: refused a write to /api/todos/archive/restore with no write token (from this machine, with no page or proxy headers)',
    'board: refused a write to /api/todos/archive/restore with a wrong write token (from this machine, with no page or proxy headers)'
  ]);
});

test('a broken token file over HTTP: 503 for a named token, 403 for none, one line saying why', async () => {
  const token = newToken();
  const s = await serve({ token, mode: 0o644 });
  const named = await s.send(B, { 'X-Board-Token': token });
  assert.equal(named.status, 503);
  assert.deepEqual(await named.json(), { error: BOARD_REFUSALS.broken.error });
  assert.equal((await s.send(B)).status, 403);
  assert.equal((await fetch(s.base)).status, 200);
  assert.deepEqual(s.onDisk(), A);
  assert.equal(s.lines.length, 3);
  assert.match(s.lines[0], /can't be used: others can read or write it/);
  assert.equal(s.lines[1], "board: refused a write to /api/todos while the write token file can't be used (from this machine, with no page or proxy headers)");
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
    assert.deepEqual(JSON.parse(res.text), { error: BOARD_REFUSALS.wrong.error });
  }
  assert.deepEqual(s.onDisk(), A);
  const good = await rawPut(s.port, big, { 'X-Board-Token': token });
  assert.equal(good.status, 200);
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
  for (const [headers, error] of [[{}, BOARD_REFUSALS.none.error], [{ 'x-board-token': newToken() }, BOARD_REFUSALS.wrong.error]]) {
    const { sent, read } = await ask(headers);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].status, 403);
    assert.deepEqual(sent[0].body, { error });
    assert.deepEqual(Object.keys(sent[0].headers).sort(), ['Content-Type', 'X-Content-Type-Options']);
    assert.equal(read, false, 'the body of a refused write is never read into memory');
  }
});

// ---- each refused write is handed on, kind only (board e5e837ed, L2) ----

test('onBoardRefusal hears each refused write\'s kind and nothing of the request; a write that is taken tells nothing', async () => {
  const token = newToken();
  const wrong = newToken();
  const d = dir();
  writeFileSync(join(d, 'todos.json'), JSON.stringify(A));
  put(join(d, 'board-token'), token);
  const heard = [];
  const lines = [];
  const handler = createHandler({
    cache: null, todos: createTodoStore(join(d, 'todos.json')), config: {}, log: l => lines.push(l),
    boardAuth: createBoardAuth({ path: join(d, 'board-token'), home: d, log: () => {} }),
    // One argument, a word: anything more (the request, say) is recorded as such.
    onBoardRefusal: (...args) => { heard.push(args.length === 1 && typeof args[0] === 'string' ? args : ['more than the kind']); }
  });
  const server = createServer(handler);
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/todos`;
  const send = headers => fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(B) });
  assert.equal((await send({})).status, 403);
  assert.equal((await send({ 'X-Board-Token': wrong, Cookie: 'a=b', Origin: 'http://elsewhere.example' })).status, 403);
  assert.equal((await fetch(`${base}/archive/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"ids":["x"]}' })).status, 403);
  chmodSync(join(d, 'board-token'), 0o644);
  assert.equal((await send({ 'X-Board-Token': token })).status, 503);
  chmodSync(join(d, 'board-token'), 0o600);
  assert.equal((await send({ 'X-Board-Token': token })).status, 200);
  assert.equal((await fetch(base)).status, 200);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(heard, [['none'], ['wrong'], ['none'], ['broken']]);
  assert.ok(!JSON.stringify(heard).includes(wrong));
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

test('on: an ack with no token or a wrong one gets 403 and acknowledges nothing; the token acks; the list stays readable', async () => {
  const token = newToken(), wrong = newToken();
  const s = await serveAcks({ token });
  const none = await s.ack();
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: ACK_NO_TOKEN_ERROR });
  assert.equal(ACK_NO_TOKEN_ERROR, 'an acknowledgement is taken only with the board\'s write token or from a paired device (README, "The board\'s write token")');
  const bad = await s.ack({ 'X-Board-Token': wrong });
  assert.equal(bad.status, 403);
  assert.deepEqual(await bad.json(), { error: BOARD_REFUSALS.wrong.error });
  // The page's own shape from a browser that is not a paired device: refused the same.
  assert.equal((await s.ack({ Origin: s.origin })).status, 403);
  assert.deepEqual(await s.list(), []);
  assert.deepEqual(s.notices, [], 'a refused ack announces nothing');
  const good = await s.ack({ 'X-Board-Token': token });
  assert.equal(good.status, 200);
  assert.deepEqual((await good.json()).map(a => a.key), [ALERT_KEY]);
  assert.deepEqual(await s.list(), [ALERT_KEY]);
  assert.deepEqual(s.notices, [ALERT_KEY]);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(s.refusals, ['none', 'wrong', 'none']);
  assert.deepEqual(s.lines.filter(l => l.startsWith('board: refused')), [
    'board: refused a write to /api/acks with no write token (from this machine, with no page or proxy headers)',
    'board: refused a write to /api/acks with a wrong write token (from this machine, with no page or proxy headers)',
    "board: refused a write to /api/acks with no write token (it carried a page's Origin)"
  ]);
  assert.ok(!s.lines.some(l => l.startsWith('ack: refused')), 'the token\'s refusal has one line, the board\'s');
  for (const text of s.lines) assert.ok(!text.includes(token) && !text.includes(wrong));
});

test('on: an un-ack needs the token too, and its refusal never names the key', async () => {
  const token = newToken();
  const s = await serveAcks({ token });
  assert.equal((await s.ack({ 'X-Board-Token': token })).status, 200);
  const none = await s.unack();
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: ACK_NO_TOKEN_ERROR });
  const bad = await s.unack({ 'X-Board-Token': newToken() });
  assert.equal(bad.status, 403);
  assert.deepEqual(await bad.json(), { error: BOARD_REFUSALS.wrong.error });
  assert.equal((await s.unack({}, '/api/acks/another%20key%20entirely')).status, 403);
  assert.deepEqual(await s.list(), [ALERT_KEY], 'still acknowledged');
  const refusedLines = s.lines.filter(l => l.startsWith('board: refused'));
  assert.deepEqual(refusedLines, [
    'board: refused a write to /api/acks/<key> with no write token (from this machine, with no page or proxy headers)',
    'board: refused a write to /api/acks/<key> with a wrong write token (from this machine, with no page or proxy headers)'
  ]);
  assert.ok(!s.lines.some(l => l.startsWith('un-ack:')));
  for (const line of refusedLines) assert.ok(!line.includes('disk') && !line.includes('another'));
  const good = await s.unack({ 'X-Board-Token': token });
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), []);
  assert.deepEqual(await s.list(), []);
});

test('the token comes first on the acks: a refused one is the token\'s 403 whatever else is wrong, and with the token the other rules hold', async () => {
  const token = newToken();
  const s = await serveAcks({ token });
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
  const t = { 'X-Board-Token': token };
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
  // Past the token, a refusal is the ack's own and is logged as one.
  assert.ok(s.lines.some(l => l.startsWith('ack: refused (415:')));
});

test('refused acks never use up the minute\'s ten: after a flood of them the token still acks', async () => {
  const token = newToken();
  let now = 5_000_000;
  const s = await serveAcks({ token, clock: () => now, setTimer: () => 0 });
  for (let i = 0; i < 25; i++) assert.equal((await s.ack()).status, 403);
  for (let i = 0; i < 5; i++) assert.equal((await s.ack({ 'X-Board-Token': newToken() })).status, 403);
  assert.equal((await s.ack({ 'X-Board-Token': token })).status, 200);
  // The limit itself still stands for acks that pass the token.
  const statuses = [];
  for (let i = 0; i < 10; i++) statuses.push((await s.ack({ 'X-Board-Token': token })).status);
  assert.deepEqual(statuses, [...Array(9).fill(200), 429]);
  // And the flood is two lines, not thirty.
  assert.equal(s.lines.filter(l => l.startsWith('board: refused')).length, 2);
});

test('a broken token file on the acks: 503 for a named token, 403 for none, nothing acknowledged', async () => {
  const token = newToken();
  const s = await serveAcks({ token, mode: 0o644 });
  const named = await s.ack({ 'X-Board-Token': token });
  assert.equal(named.status, 503);
  assert.deepEqual(await named.json(), { error: BOARD_REFUSALS.broken.error });
  const none = await s.ack();
  assert.equal(none.status, 403);
  assert.deepEqual(await none.json(), { error: ACK_NO_TOKEN_ERROR });
  assert.equal((await s.unack({ 'X-Board-Token': token })).status, 503);
  assert.deepEqual(await s.list(), []);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(s.refusals, ['broken', 'none', 'broken']);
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
  // The cookie never rescues a wrong token.
  assert.equal((await s.send(A, { 'If-Match': '*', Origin: s.origin, Cookie: cookie, 'X-Board-Token': newToken() })).status, 403);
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
  // The cookie never rescues a wrong token, nor a page somewhere else.
  assert.equal((await s.unack({ ...page, Cookie: cookie, 'X-Board-Token': newToken() })).status, 403);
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

test('with the chat off there is no device to pair, so only the token writes', async () => {
  const token = newToken();
  const s = await serve({ token, pairedDevice: pageRule(deviceReadGuard({ devices: null, login: null })) });
  assert.equal((await s.send(B, { Origin: s.origin, 'If-Match': '*', Cookie: `${COOKIE_NAME}=${newToken()}` })).status, 403);
  assert.equal((await s.send(B, { 'X-Board-Token': token })).status, 200);
});

// ---- the wiring and the notes ----

// server.mjs starts collectors and `claude -p` and can't run in a test.
const code = src => src.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');

test('server.mjs: the handler gets boardAuth, made on the default path, with the chat\'s read rule for the page', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  assert.match(src, /import \{ createBoardAuth, defaultBoardTokenPath \} from '\.\/lib\/board-token\.mjs';/);
  assert.match(src, /const boardAuth = createBoardAuth\(\{\s*path: process\.env\.JARVIS_OS_BOARD_TOKEN \|\| defaultBoardTokenPath\(\),\s*pairedDevice: req => \{\s*if \(!boardPageWriter\) return false;\s*boardPageWriter\(req\);[^\n]*\s*return true;\s*\},\s*onChange: what => events\?\.board\(what\)\s*\}\);/);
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
  assert.equal(src.match(/await guardBoardWrite\(req, path\);/g).length, 2);
  assert.match(src, /if \(req\.method === 'PUT'\) \{\s*await guardBoardWrite\(req, path\);\s*guardWrite\(req\);/);
  assert.match(src, /if \(path === '\/api\/todos\/archive\/restore' && req\.method === 'POST'\) \{\s*await guardBoardWrite\(req, path\);\s*guardWrite\(req\);/);
  // Every board write the store offers a route is behind it.
  assert.equal(src.match(/todos\.(save|unarchive|write|unarchiveAll)\(/g).length, 2);
  // The acks: the check is the POST's first statement, ahead of its refusal log, the
  // origin rule and the limit; and the DELETE's, under a route name that is not the key.
  assert.equal(src.match(/await guardBoardWrite\(/g).length, 4);
  assert.match(src, /if \(req\.method === 'GET'\) return json\(res, 200, await acks\.read\(Date\.now\(\)\)\);\s*if \(req\.method === 'POST'\) await guardBoardWrite\(req, path, \{ error: ACK_NO_TOKEN_ERROR \}\);\s*if \(req\.method === 'POST'\) return await withAckRefusalLog\(async \(\) => \{\s*guardWrite\(req\);/);
  assert.match(src, /if \(unack && req\.method === 'DELETE'\) \{\s*await guardBoardWrite\(req, UNACK_ROUTE, \{ error: ACK_NO_TOKEN_ERROR \}\);\s*guardDelete\(req\);/);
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
  assert.deepEqual([...BOARD_TOKEN_CHANGES], ['token-changed', 'token-off']);
  assert.deepEqual(Object.values(BOARD_REFUSALS).map(r => r.kind), ['none', 'wrong', 'broken']);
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
