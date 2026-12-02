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
import { chmodSync, closeSync, constants, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createTodoStore, ARCHIVE_QUIET_MS } from '../todos.mjs';
import { createHandler } from '../routes.mjs';
import { createDeviceStore, COOKIE_NAME } from '../lib/chat-devices.mjs';
import { deviceReadGuard } from '../lib/feed-routes.mjs';
import {
  BOARD_TOKEN_HEADER, BOARD_TOKEN_MIN, BOARD_TOKEN_MAX, BOARD_REFUSALS, BOARD_REFUSAL_WORDS,
  defaultBoardTokenPath, readBoardToken, tokenMatches, boardCaller, boardTokenLine, createBoardAuth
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
  // It is the only place the header's value or the file's digest is used, and the only
  // comparison of either: no other equality, search or buffer compare in the module.
  assert.equal(src.match(/timingSafeEqual\(/g).length, 1);
  assert.equal(src.match(/tokenMatches\(/g).length, 2, 'its definition and the check\'s one call');
  assert.match(src, /return tokenMatches\(header, token\.digest\) \? \{ ok: true, by: 'token' \} : \{ ok: false, \.\.\.BOARD_REFUSALS\.wrong \};/);
  assert.equal(src.match(/\bheader\b/g).length, 6, 'the header is used somewhere new: read this test before changing the count');
  assert.equal(src.match(/\bdigest\b/g).length, 7,'the digest is used somewhere new: read this test before changing the count');
  assert.ok(!/\.equals\(|\.compare\(|localeCompare|indexOf\(|includes\(|startsWith\('[^`]|endsWith\(/.test(src.replace('path.startsWith(`${home}/`)', '')));
  // The one log call takes a line built from the mode and the path, nothing else.
  assert.deepEqual(src.match(/\blog\([^\n]*/g), ['log(boardTokenLine(now, shown, { first: last === null }));']);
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
    'board: the write token file (~/board-token) is gone, so board writes are open again'
  ]);
  for (const line of lines) assert.ok(!line.includes(first) && !line.includes(second));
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
  assert.match(src, /const boardAuth = createBoardAuth\(\{\s*path: process\.env\.JARVIS_OS_BOARD_TOKEN \|\| defaultBoardTokenPath\(\),\s*pairedDevice: req => \{\s*if \(!boardPageWriter\) return false;\s*boardPageWriter\(req\);[^\n]*\s*return true;\s*\}\s*\}\);/);
  assert.match(src, /boardPageWriter = deviceReadGuard\(\{ devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\);/);
  const made = src.indexOf('const boardAuth = createBoardAuth(');
  const handler = src.indexOf('const api = createHandler({');
  assert.ok(made > 0 && made < handler);
  const call = src.slice(handler, src.indexOf('});', handler));
  assert.match(call, /[\s,]boardAuth[\s,]/);
  assert.ok(src.slice(made, handler).includes('await boardAuth.status();'), 'the start line');
});

test('routes.mjs: both board write routes ask the token\'s check before any other rule or the body', async () => {
  const src = code(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8'));
  assert.equal(src.match(/await guardBoardWrite\(req, path\);/g).length, 2);
  assert.match(src, /if \(req\.method === 'PUT'\) \{\s*await guardBoardWrite\(req, path\);\s*guardWrite\(req\);/);
  assert.match(src, /if \(path === '\/api\/todos\/archive\/restore' && req\.method === 'POST'\) \{\s*await guardBoardWrite\(req, path\);\s*guardWrite\(req\);/);
  // Every board write the store offers a route is behind it.
  assert.equal(src.match(/todos\.(save|unarchive|write|unarchiveAll)\(/g).length, 2);
});

test('README: the token\'s section names the header, the file, its mode and the 403, and holds no token', async () => {
  const readme = await readFile(new URL('../../README.md', import.meta.url), 'utf8');
  const at = readme.indexOf("\n### The board's write token");
  assert.ok(at > 0, 'the section');
  const section = readme.slice(at, readme.indexOf('\n### ', at + 5));
  for (const word of ['X-Board-Token', '~/.local/state/jarvis-os/board-token', '0600', '403', '503', 'paired device', 'JARVIS_OS_BOARD_TOKEN']) {
    assert.ok(section.includes(word), word);
  }
  // Nothing in it that could be read as a real token: no run of 32 or more token characters.
  assert.ok(!/[A-Za-z0-9_\-+/=]{32,}/.test(section.replace(/~\/[\w./-]+/g, '')), 'something token-shaped is in the README');
});
