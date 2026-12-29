// The board on the ingest's socket, and the write token off the TCP port (board ed679e56;
// lib/board-token.mjs, routes.mjs, server.mjs). The eight rules these tests hold:
//
//   1. the board is read and written on the socket with the port's own checks, size cap,
//      ETag rule and X-Board-Write-By; the acks and the archive's bring-back are not there
//   2. "came by the socket" is which handler ran, never a header, path or body field
//   3. token on: the socket takes the token only, the port a paired device only
//   4. token on or broken: the port refuses any request that carries a token, uncompared,
//      and the refusal is still an event
//   5. no token file: both ways work as before; a broken file: 503 on the socket
//   6. the socket refuses a proxied request; a lost socket never loosens the port
//   7. the token is in no log line, answer or error
//   8. socket and port x token off, on, broken x right token, wrong token, cookie, nothing
//
// Every test has its own temp board, its own token file in a temp folder, its own server
// on 127.0.0.1:0 and its own scratch socket in that folder: never the live board on
// :8322, the real token file or the real ingest.sock. Every token here is made up on the
// spot; every board item is invented.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { noteFiles } from './helpers/notes.mjs';
import { viaSocket } from './helpers/unix-fetch.mjs';
import { createTodoStore } from '../todos.mjs';
import { createAckStore } from '../acks.mjs';
import { createHandler, createIngestHandler, createTokenOnTcpGuard, BOARD_MAX_BODY } from '../routes.mjs';
import { PROXY_HEADERS } from '../lib/proxy-headers.mjs';
import {
  BOARD_REFUSALS, BOARD_SOCKET_NO_TOKEN, BOARD_TOKEN_ON_TCP, BOARD_SOCKET_CALLER, ACK_NO_TOKEN_ERROR,
  boardRequestRefusalFirstLine, BOARD_REQUEST_REFUSAL_WORDS, carriesBoardToken, createBoardAuth
} from '../lib/board-token.mjs';

const dirs = [];
const servers = new Set();
after(async () => {
  for (const server of servers) {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
  }
  for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'ccr-bsock-')); dirs.push(d); return d; };
const newToken = () => randomBytes(32).toString('base64url');
const MADE = '2026-11-01T12:00:00.000Z';
const A = [{ id: 1, text: 'a', lane: 'idea', createdAt: MADE }];
const B = [{ id: 1, text: 'a', lane: 'idea', createdAt: MADE }, { id: 2, text: 'b', lane: 'doing', createdAt: MADE }];
// A stand-in for the chat's device check: one cookie is the paired device's.
const PAIRED = { Cookie: 'paired' };
const isPaired = req => req?.headers?.cookie === 'paired';
const JSON_TYPE = { 'Content-Type': 'application/json' };
const writeBy = res => res.headers.get('x-board-write-by');
const settle = () => new Promise(r => setImmediate(r));

// `state`: 'off' (no token file), 'on' (a usable one) or 'broken' (one others can read,
// which the server will not use). The port is served as server.mjs serves it: the token's
// guard first, then the routes. `auth: false`: handlers made with no check at all.
async function serve({ state = 'off', board = A, auth = true, clock, setTimer } = {}) {
  const d = dir();
  const boardPath = join(d, 'todos.json');
  writeFileSync(boardPath, JSON.stringify(board));
  const tokenPath = join(d, 'board-token');
  const token = newToken();
  const wrong = newToken();
  if (state !== 'off') { writeFileSync(tokenPath, `${token}\n`); chmodSync(tokenPath, state === 'on' ? 0o600 : 0o644); }
  const lines = [];
  const log = l => lines.push(l);
  const heard = [];
  const onBoardRefusal = kind => { heard.push(kind); };
  const timing = { ...(clock ? { clock } : {}), ...(setTimer ? { setTimer } : {}) };
  const todos = createTodoStore(boardPath);
  const boardAuth = auth ? createBoardAuth({ path: tokenPath, home: d, log, pairedDevice: isPaired }) : null;
  const tokenOnTcp = createTokenOnTcpGuard({ boardAuth, onBoardRefusal, log, ...timing });
  const handler = createHandler({ cache: null, todos, config: {}, log, boardAuth, onBoardRefusal, acks: createAckStore(join(d, 'acks.json')), ...timing });
  const server = createServer(async (req, res) => {
    if (await tokenOnTcp(req, res)) return;
    return handler(req, res);
  });
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const socketPath = join(d, 'b.sock');
  const socketServer = createServer(createIngestHandler({ cache: null, todos, boardAuth, onBoardRefusal, log, ...timing }));
  servers.add(socketServer);
  await new Promise(r => socketServer.listen(socketPath, r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/api/todos`;
  const put = list => ({ method: 'PUT', body: JSON.stringify(list) });
  const ways = {
    port: {
      write: (list, headers = {}) => fetch(base, { ...put(list), headers: { ...JSON_TYPE, ...headers } }),
      read: (headers = {}) => fetch(base, { headers })
    },
    socket: {
      write: (list, headers = {}) => viaSocket(socketPath, { ...put(list), headers: { ...JSON_TYPE, ...headers } }),
      read: (headers = {}) => viaSocket(socketPath, { headers })
    }
  };
  const onDisk = () => JSON.parse(readFileSync(boardPath, 'utf8'));
  return { d, origin, base, ...ways, socketPath, socketServer, server, lines, heard, onDisk, token, wrong, tokenPath, todos, boardAuth };
}
// Nothing a server said or logged holds either token.
const noTokenIn = (s, texts) => {
  for (const text of [...s.lines, ...texts]) {
    assert.ok(!text.includes(s.token), 'the token is in no line or answer');
    assert.ok(!text.includes(s.wrong), 'nor is a wrong one that was sent');
  }
};

// ---- rule 8: the whole table ----

const SENDERS = {
  'the right token': s => ({ 'X-Board-Token': s.token }),
  'a wrong token': s => ({ 'X-Board-Token': s.wrong }),
  'a cookie': () => PAIRED,
  nothing: () => ({})
};
const OPEN = [200, 'open'];
const all = cell => Object.fromEntries(Object.keys(SENDERS).map(k => [k, cell]));
const ON_TCP = [403, BOARD_TOKEN_ON_TCP.error, 'port'];
const PORT_STRICT = { 'the right token': ON_TCP, 'a wrong token': ON_TCP, 'a cookie': [200, 'device'], nothing: [403, BOARD_REFUSALS.none.error, 'none'] };
const NO_TOKEN = [403, BOARD_SOCKET_NO_TOKEN.error, 'none'];
// [status, X-Board-Write-By of a write that was taken | the refusal's words, the event's kind]
const WANT = {
  port: { off: all(OPEN), on: PORT_STRICT, broken: PORT_STRICT },
  socket: {
    off: all(OPEN),
    on: { 'the right token': [200, 'token'], 'a wrong token': [403, BOARD_REFUSALS.wrong.error, 'wrong'], 'a cookie': NO_TOKEN, nothing: NO_TOKEN },
    broken: all([503, BOARD_REFUSALS.broken.error, 'broken'])
  }
};

for (const way of ['port', 'socket']) {
  for (const state of ['off', 'on', 'broken']) {
    test(`a write on the ${way} with the token ${state}: the right token, a wrong one, a cookie, nothing`, async () => {
      for (const [who, headersOf] of Object.entries(SENDERS)) {
        const s = await serve({ state });
        const [status, word, kind] = WANT[way][state][who];
        const res = await s[way].write(B, headersOf(s));
        const text = await res.text();
        const what = `${way}, token ${state}, ${who}`;
        assert.equal(res.status, status, what);
        if (status === 200) {
          assert.equal(writeBy(res), word, what);
          assert.deepEqual(JSON.parse(text), B, what);
          assert.deepEqual(s.onDisk(), B, what);
          assert.match(res.headers.get('etag'), /^"[0-9a-f]+"$/, what);
        } else {
          assert.deepEqual(JSON.parse(text), { error: word }, what);
          assert.equal(writeBy(res), null, `${what}: a refused write says nothing of how it was taken`);
          assert.deepEqual(s.onDisk(), A, `${what}: nothing was written`);
          assert.ok(!existsSync(join(s.d, 'todos-history')), `${what}: nor a copy kept`);
          // Every refusal's words name the write token, which is what the Claude Code pane
          // looks for before it stops writing (mod-lows.test.mjs).
          assert.match(word, /write token/, what);
        }
        await settle();
        assert.deepEqual(s.heard, kind ? [kind] : [], `${what}: the event`);
        assert.equal(s.lines.filter(l => l.startsWith('board: refused')).length, kind ? 1 : 0, what);
        noTokenIn(s, [text, JSON.stringify([...res.headers?.entries?.() ?? []])]);
      }
    });
  }
}

test('the table itself: 24 cells, and the two ways differ exactly where the rules say', () => {
  const cells = Object.values(WANT).flatMap(states => Object.values(states)).flatMap(senders => Object.values(senders));
  assert.equal(cells.length, 24);
  // Off: one answer everywhere. On: `token` only on the socket, `device` only on the port.
  const words = way => Object.values(WANT[way]).flatMap(senders => Object.values(senders)).filter(c => c[0] === 200).map(c => c[1]);
  assert.deepEqual([...new Set(words('port'))].sort(), ['device', 'open']);
  assert.deepEqual([...new Set(words('socket'))].sort(), ['open', 'token']);
  // A broken file: never a 200 on the socket, and the port as strict as with the token on.
  assert.ok(Object.values(WANT.socket.broken).every(c => c[0] === 503));
  assert.deepEqual(WANT.port.broken, WANT.port.on);
  // On the port the right token and a wrong one are one answer.
  assert.deepEqual(WANT.port.on['the right token'], WANT.port.on['a wrong token']);
});

test('a read: open on the socket whatever the token\'s state and whatever was sent; on the port a read that carries a token is refused like any request that does', async () => {
  for (const state of ['off', 'on', 'broken']) {
    const s = await serve({ state });
    const strict = state !== 'off';
    for (const [who, headersOf] of Object.entries(SENDERS)) {
      const what = `token ${state}, ${who}`;
      const onSocket = await s.socket.read(headersOf(s));
      assert.equal(onSocket.status, 200, what);
      assert.deepEqual(await onSocket.json(), A, what);
      assert.match(onSocket.headers.get('etag'), /^"[0-9a-f]+"$/, what);
      assert.equal(onSocket.headers.get('cache-control'), 'no-store', what);
      assert.equal(writeBy(onSocket), null, 'a read is not a write');
      const onPort = await s.port.read(headersOf(s));
      const refused = strict && who.endsWith('token');
      assert.equal(onPort.status, refused ? 403 : 200, what);
      const body = await onPort.json();
      assert.deepEqual(body, refused ? { error: BOARD_TOKEN_ON_TCP.error } : A, what);
      assert.equal(onPort.headers.get('etag') === onSocket.headers.get('etag'), !refused, `${what}: one revision on both ways`);
    }
    await settle();
    assert.deepEqual(s.heard, strict ? ['port', 'port'] : []);
    noTokenIn(s, []);
  }
});

test('a cookie with a token: the port still takes no token, and the socket still reads only the token', async () => {
  const s = await serve({ state: 'on' });
  for (const sent of [s.token, s.wrong]) {
    const res = await s.port.write(B, { ...PAIRED, 'X-Board-Token': sent });
    assert.deepEqual([res.status, await res.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
    // A read too, which no write check stands behind: the guard ahead of the routes
    // refuses it, cookie or not.
    const read = await s.port.read({ ...PAIRED, 'X-Board-Token': sent });
    assert.deepEqual([read.status, await read.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
    const page = await fetch(`${s.origin}/api/health`, { headers: { ...PAIRED, 'X-Board-Token': sent } });
    assert.equal(page.status, 403);
  }
  const bad = await s.socket.write(B, { ...PAIRED, 'X-Board-Token': s.wrong });
  assert.deepEqual([bad.status, await bad.json()], [403, { error: BOARD_REFUSALS.wrong.error }]);
  assert.deepEqual(s.onDisk(), A);
  const good = await s.socket.write(B, { ...PAIRED, 'X-Board-Token': s.token });
  assert.deepEqual([good.status, writeBy(good)], [200, 'token'], 'never `device` on the socket');
  assert.deepEqual(s.onDisk(), B);
});

// ---- rule 1: the same route behind both ways ----

const answer = async res => ({ status: res.status, body: await res.text(), etag: res.headers.get('etag'), cache: res.headers.get('cache-control'), type: res.headers.get('content-type'), by: writeBy(res) });

test('with no token file the socket answers each write as the port does: content type, origin, If-Match, the ETag, a bad board', async () => {
  // Two servers with one board each, asked the same things in the same order. The
  // Origin of a same-origin page is the Host each request carries.
  const onPort = await serve();
  const onSocket = await serve();
  const tag = async s => (await s.socket.read()).headers.get('etag');
  const asks = [
    async w => w.write(B),
    async w => w.write(A, { 'If-Match': '"0000"' }),
    async (w, host, s) => w.write(A, { 'If-Match': await tag(s) }),
    async w => w.write(B, { 'If-Match': '*' }),
    async (w, host) => w.write(A, { Origin: `http://${host}` }),
    async (w, host, s) => w.write(A, { Origin: `http://${host}`, 'If-Match': await tag(s) }),
    async w => w.write(B, { Origin: 'http://elsewhere.example', 'If-Match': '*' }),
    async w => w.write(B, { Origin: 'null', 'If-Match': '*' }),
    async w => w.write(B, { 'Content-Type': 'text/plain' }),
    async w => w.write({ not: 'a list' }),
    async w => w.write([{ id: 1, text: 'a', lane: 'nowhere' }]),
    async w => w.write([{ id: 1, text: 'a', lane: 'idea', due: 'tomorrow' }]),
    async w => w.write([{ id: 1, text: 'a', lane: 'idea' }, { id: 1, text: 'again', lane: 'idea' }]),
    async w => w.read()
  ];
  const statuses = [];
  for (const ask of asks) {
    const was = await answer(await ask(onPort.port, new URL(onPort.origin).host, onPort));
    const is = await answer(await ask(onSocket.socket, 'localhost', onSocket));
    assert.deepEqual(is, was);
    statuses.push(is.status);
  }
  assert.deepEqual(statuses, [200, 409, 200, 200, 428, 200, 403, 403, 415, 400, 400, 400, 400, 200]);
  assert.deepEqual(onSocket.onDisk(), onPort.onDisk());
  assert.deepEqual(onSocket.heard, []);
});

test('with the token on, the token\'s write on the socket meets every later rule the port has, each answer saying token', async () => {
  const s = await serve({ state: 'on' });
  const t = { 'X-Board-Token': s.token };
  const tag = async () => (await s.socket.read()).headers.get('etag');
  const first = await s.socket.write(B, { ...t, 'If-Match': await tag() });
  assert.deepEqual([first.status, writeBy(first)], [200, 'token']);
  assert.equal(first.headers.get('etag'), await tag(), 'the answer carries the new revision');
  assert.notEqual(first.headers.get('etag'), null);
  const stale = await s.socket.write(A, { ...t, 'If-Match': '"0000"' });
  const staleBody = await stale.json();
  assert.deepEqual([stale.status, writeBy(stale), staleBody.error, `"${staleBody.revision}"`], [409, 'token', 'the board changed since this copy was read', await tag()]);
  for (const [headers, body, status] of [
    [{ ...t, 'Content-Type': 'text/plain' }, '[]', 415],
    [{ ...t, ...JSON_TYPE }, '{not json', 400],
    [{ ...t, ...JSON_TYPE, Origin: 'http://elsewhere.example' }, '[]', 403],
    [{ ...t, ...JSON_TYPE, Origin: 'http://localhost' }, '[]', 428]
  ]) {
    const res = await viaSocket(s.socketPath, { method: 'PUT', headers, body });
    assert.deepEqual([res.status, writeBy(res)], [status, 'token']);
  }
  assert.deepEqual(s.onDisk(), B);
  noTokenIn(s, []);
});

test('the size cap is the port\'s: a body one byte over 1 MiB is a 413 on the socket, and the board is as it was', async () => {
  assert.equal(BOARD_MAX_BODY, 1024 * 1024);
  for (const state of ['off', 'on']) {
    const s = await serve({ state });
    const headers = { ...JSON_TYPE, ...(state === 'on' ? { 'X-Board-Token': s.token } : {}) };
    const over = `[${' '.repeat(BOARD_MAX_BODY - 1)}]`;
    assert.equal(Buffer.byteLength(over), BOARD_MAX_BODY + 1);
    const res = await viaSocket(s.socketPath, { method: 'PUT', headers, body: over }).catch(err => ({ status: err.code }));
    // The server answers 413 and hangs up; a client still sending may see the hang-up.
    assert.ok(res.status === 413 || res.status === 'EPIPE' || res.status === 'ECONNRESET', String(res.status));
    assert.deepEqual(s.onDisk(), A);
    const atCap = `[${' '.repeat(BOARD_MAX_BODY - 2)}]`;
    const fits = await viaSocket(s.socketPath, { method: 'PUT', headers, body: atCap });
    assert.equal(fits.status, 200, 'a body of exactly the cap is read whole');
    assert.deepEqual(s.onDisk(), []);
  }
});

test('the acks and the archive\'s bring-back are not on the socket, whatever the token\'s state or what was sent', async () => {
  for (const state of ['off', 'on', 'broken']) {
    const s = await serve({ state });
    for (const headers of [{}, { 'X-Board-Token': s.token }, PAIRED]) {
      for (const [method, path, body] of [
        ['POST', '/api/acks', JSON.stringify({ key: 'local:disk:0123456789ab', note: 'known' })],
        ['GET', '/api/acks', undefined],
        ['DELETE', '/api/acks/local%3Adisk%3A0123456789ab', undefined],
        ['POST', '/api/todos/archive/restore', JSON.stringify({ ids: [1] })],
        ['GET', '/api/todos/archive', undefined],
        ['POST', '/api/todos', JSON.stringify(B)],
        ['DELETE', '/api/todos', undefined],
        ['PUT', '/api/todos/', JSON.stringify(B)],
        ['PUT', '/api/todos/1', JSON.stringify(B)],
        ['GET', '/api/dashboard', undefined],
        ['GET', '/', undefined]
      ]) {
        const res = await viaSocket(s.socketPath, { method, path, headers: { ...JSON_TYPE, ...headers }, body });
        assert.deepEqual([res.status, await res.json(), writeBy(res)], [404, { error: 'not found' }, null], `${state} ${method} ${path}`);
      }
    }
    assert.deepEqual(s.onDisk(), A);
    assert.deepEqual(s.heard, []);
  }
});

test('on the port, with the token on, an ack and a bring-back are a paired device\'s alone: no token makes one', async () => {
  for (const state of ['on', 'broken']) {
    const s = await serve({ state });
    const post = (path, headers, body) => fetch(`${s.origin}${path}`, { method: 'POST', headers: { ...JSON_TYPE, ...headers }, body: JSON.stringify(body) });
    for (const path of ['/api/acks', '/api/todos/archive/restore']) {
      const body = path === '/api/acks' ? { key: 'local:disk:0123456789ab' } : { ids: [1] };
      for (const sent of [s.token, s.wrong]) {
        const res = await post(path, { 'X-Board-Token': sent }, body);
        assert.deepEqual([res.status, await res.json()], [403, { error: BOARD_TOKEN_ON_TCP.error }], `${state} ${path}`);
      }
      const none = await post(path, {}, body);
      assert.equal(none.status, 403, `${state} ${path}`);
      assert.deepEqual(await none.json(), { error: path === '/api/acks' ? ACK_NO_TOKEN_ERROR : BOARD_REFUSALS.none.error });
      // A paired device gets past the token's check, to the route's own answer.
      const mine = await post(path, PAIRED, body);
      assert.notEqual(mine.status, 403, `${state} ${path}`);
      assert.equal(writeBy(mine), 'device');
    }
  }
});

// ---- rule 2: which handler ran, and nothing a request says ----

test('nothing a request says moves it to the other rule: headers, the path, the query and the body are not asked', async () => {
  const s = await serve({ state: 'on' });
  // On the port, dressed as the socket in every way a request can be.
  const dressed = [
    { Host: 'localhost' }, { Host: 'unix' }, { 'X-Board-Socket': '1' }, { 'X-Board-Write-By': 'token' }, { 'X-Came-By': 'socket' },
    { 'X-Forwarded-For': '127.0.0.1' }, { Via: 'ingest.sock' }, { 'X-Socket-Path': s.socketPath }
  ];
  for (const headers of dressed) {
    const res = await s.port.write(B, headers);
    assert.equal(res.status, 403, JSON.stringify(headers));
    const withToken = await s.port.write(B, { ...headers, 'X-Board-Token': s.token });
    assert.deepEqual([withToken.status, (await withToken.json()).error], [403, BOARD_TOKEN_ON_TCP.error], JSON.stringify(headers));
  }
  for (const query of ['?socket=1', '?by=token', '?via=ingest.sock', `?token=${s.token}`]) {
    const res = await fetch(`${s.base}${query}`, { method: 'PUT', headers: JSON_TYPE, body: JSON.stringify(B) });
    assert.equal(res.status, 403, query);
  }
  const inBody = await fetch(s.base, { method: 'PUT', headers: JSON_TYPE, body: JSON.stringify({ socket: true, by: 'token', token: s.token, todos: B }) });
  assert.equal(inBody.status, 403);
  assert.deepEqual(s.onDisk(), A);
  // On the socket, dressed as the page on a paired device at the port's address.
  for (const headers of [{ Host: '127.0.0.1:8322', ...PAIRED }, { Host: new URL(s.origin).host, Origin: s.origin, ...PAIRED, 'If-Match': '*' }, { 'X-Board-Write-By': 'device', ...PAIRED }]) {
    const res = await s.socket.write(B, headers);
    assert.deepEqual([res.status, (await res.json()).error], [403, BOARD_SOCKET_NO_TOKEN.error], JSON.stringify(headers));
  }
  assert.deepEqual(s.onDisk(), A);
  // The token in the query or the body is no token: only the header is read.
  const inQuery = await viaSocket(s.socketPath, { method: 'PUT', path: `/api/todos?token=${s.token}`, headers: JSON_TYPE, body: JSON.stringify(B) });
  assert.equal(inQuery.status, 403);
  assert.deepEqual(s.onDisk(), A);
});

const read = name => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8');
// One top-level function's text, from its first line to the first line that is `}` alone.
const functionText = (src, head) => {
  const start = src.indexOf(head);
  assert.notEqual(start, -1, head);
  const end = src.indexOf('\n}\n', start);
  assert.notEqual(end, -1, head);
  return src.slice(start, end + 3);
};
const count = (text, part) => text.split(part).length - 1;

test('in the source: each handler is made with its own rule, and only the socket\'s handler can ask the socket\'s', () => {
  const routes = read('routes.mjs');
  // The socket's rule is asked in one place, by the board the ingest's handler makes.
  assert.equal(count(routes, '.checkSocket('), 1);
  const socketBoard = functionText(routes, 'function createSocketBoard(');
  assert.ok(socketBoard.includes('createBoardWriteGuard({ check: req => boardAuth.checkSocket(req), caller: () => BOARD_SOCKET_CALLER, onBoardRefusal, log, clock, setTimer });'));
  assert.ok(socketBoard.includes('if (!todos || !boardAuth) return null;'), 'no store or no check: no board route on the socket, never an unchecked one');
  assert.equal(count(socketBoard, 'boardAuth.check('), 0);
  // And that board is made in one place: the ingest's handler.
  assert.equal(count(routes, 'createSocketBoard('), 2, 'its definition and one call');
  const ingest = functionText(routes, 'export function createIngestHandler(');
  assert.ok(ingest.includes('const socketBoard = createSocketBoard(deps);'));
  assert.ok(ingest.includes('if (socketBoard && await socketBoard(req, res, path)) return;'));
  // The port's handler and the port's guard ask the port's rule, and never the socket's.
  const handler = routes.slice(routes.indexOf('export function createHandler('));
  assert.ok(handler.includes('createBoardWriteGuard({ check: boardAuth ? req => boardAuth.check(req) : null, caller: boardCaller, onBoardRefusal, log, clock, setTimer });'));
  assert.equal(count(handler, 'checkSocket'), 0);
  assert.equal(count(handler, 'createSocketBoard'), 0);
  const tcpGuard = functionText(routes, 'export function createTokenOnTcpGuard(');
  assert.ok(tcpGuard.includes('const verdict = await boardAuth.check(req);'));
  assert.equal(count(tcpGuard, 'checkSocket'), 0);
  assert.equal(count(routes, 'boardAuth.check('), 2, 'the port\'s handler and the port\'s guard');
  // The guard reads its rule from what it was made with, and the rule gets the request
  // only to look for the token and the device: nothing picks the rule per request.
  const guard = functionText(routes, 'function createBoardWriteGuard(');
  assert.ok(guard.includes('const verdict = await check(req);'));
  assert.equal(count(guard, 'check('), 1);
  // One route behind both: the checks, the cap, If-Match and the ETag are written once.
  assert.equal(count(routes, 'createBoardRoute('), 3, 'its definition, the port\'s and the socket\'s');
  assert.equal(count(routes, 'const body = await readBody(req, BOARD_MAX_BODY);'), 1);
  assert.equal(count(routes, "throw new HttpError(428, 'this page is out of date: reload it before editing the board');"), 1);
  assert.equal(count(routes, 'const saved = await todos.save(body, { ifMatch: Array.isArray(ifMatch) ? ifMatch : null, by });'), 1);
});

// ---- rules 3 and 4: the port takes no token ----

test('the port\'s guard: nothing to do without a check, a header or a token file; with a file, every request that carries the header is refused, whatever it asked for', async () => {
  const calls = [];
  const fake = verdict => ({ check: async req => { calls.push(req.url); return verdict; }, checkSocket: async () => { throw new Error('the port never asks the socket\'s rule'); } });
  const reqOf = (headers = {}, url = '/api/todos', method = 'PUT') => {
    const req = { method, url, headers: { host: '127.0.0.1:1', ...headers }, on() { return req; }, once() { return req; }, off() { return req; }, removeListener() { return req; }, resume() { return req; }, complete: true, readableEnded: true, destroyed: false };
    return req;
  };
  const resOf = () => ({ status: null, headers: null, body: null, writeHead(code, h) { this.status = code; this.headers = h; return this; }, end(b) { this.body = b ?? ''; } });
  // No check at all (a server with no board check): never anything.
  assert.equal(await createTokenOnTcpGuard({})(reqOf({ 'x-board-token': 'x' }), resOf()), false);
  assert.equal(await createTokenOnTcpGuard()(reqOf({ 'x-board-token': 'x' }), resOf()), false);
  // No header: the rule is not even asked (no read of the token's file per request).
  const strict = createTokenOnTcpGuard({ boardAuth: fake({ ok: false, ...BOARD_TOKEN_ON_TCP }), log: () => {} });
  assert.equal(await strict(reqOf(), resOf()), false);
  assert.equal(await strict(reqOf({ cookie: 'paired', origin: 'http://127.0.0.1:1' }), resOf()), false);
  assert.deepEqual(calls, []);
  // The rule says open (no token file): the request goes on to its route.
  const open = createTokenOnTcpGuard({ boardAuth: fake({ ok: true, by: 'open' }), log: () => {} });
  const passed = resOf();
  assert.equal(await open(reqOf({ 'x-board-token': 'x' }), passed), false);
  assert.equal(passed.status, null, 'nothing was answered');
  assert.equal(carriesBoardToken(reqOf({ 'x-board-token': '' })), true, 'an empty header is still a header');
  assert.equal(carriesBoardToken(reqOf({ 'x-board-token': ['a', 'b'] })), true);
  assert.equal(carriesBoardToken(reqOf()), false);
  assert.equal(carriesBoardToken(null), false);
});

test('over HTTP with the token on or broken: any request on the port that carries a token is a 403 before its route, the same answer for the right token and a wrong one', async () => {
  for (const state of ['on', 'broken']) {
    const s = await serve({ state });
    const asks = [
      ['GET', '/'], ['GET', '/api/todos'], ['GET', '/api/dashboard'], ['GET', '/api/health'], ['GET', '/no/such/page'], ['HEAD', '/api/todos'],
      ['PUT', '/api/todos'], ['POST', '/api/acks'], ['DELETE', '/api/acks/some%20key'], ['POST', '/api/todos/archive/restore'],
      ['POST', '/api/ingest/needs-you'], ['POST', '/api/chat/send'], ['OPTIONS', '/api/todos']
    ];
    for (const [method, path] of asks) {
      const answers = [];
      for (const sent of [s.token, s.wrong, '', 'x']) {
        const res = await fetch(`${s.origin}${path}`, { method, headers: { 'X-Board-Token': sent, ...(method === 'GET' || method === 'HEAD' ? {} : JSON_TYPE) }, ...(method === 'PUT' || method === 'POST' ? { body: '[]' } : {}) });
        answers.push({ status: res.status, body: await res.text(), by: writeBy(res), type: res.headers.get('content-type'), length: res.headers.get('content-length') });
      }
      assert.equal(answers[0].status, 403, `${state} ${method} ${path}`);
      if (method !== 'HEAD') assert.deepEqual(JSON.parse(answers[0].body), { error: BOARD_TOKEN_ON_TCP.error });
      for (const other of answers.slice(1)) assert.deepEqual(other, answers[0], `${state} ${method} ${path}: one answer whatever the header held`);
    }
    assert.deepEqual(s.onDisk(), A);
    await settle();
    // The refusal still alerts: each one is handed on, under a reason of its own.
    assert.deepEqual(s.heard, Array(asks.length * 4).fill('port'));
    // The same requests without the header go to their routes.
    assert.equal((await fetch(`${s.origin}/api/todos`)).status, 200);
    assert.equal((await fetch(`${s.origin}/api/health`)).status, 200);
    noTokenIn(s, []);
  }
  // With no token file the header means nothing, as before.
  const off = await serve();
  for (const [method, path, status] of [['GET', '/api/todos', 200], ['GET', '/api/health', 200], ['PUT', '/api/todos', 200]]) {
    const res = await fetch(`${off.origin}${path}`, { method, headers: { 'X-Board-Token': off.token, ...JSON_TYPE }, ...(method === 'PUT' ? { body: '[]' } : {}) });
    assert.equal(res.status, status, `${method} ${path}`);
  }
  assert.deepEqual(off.heard, []);
});

test('the port never compares a token: its rule has no digest to compare with, and still refuses', async () => {
  // The file is read through a reader that hands over the state and no digest at all. A
  // rule that compared anything would throw or pass; this one refuses the same.
  const d = dir();
  const lines = [];
  const auth = createBoardAuth({ path: join(d, 'board-token'), home: d, log: l => lines.push(l), pairedDevice: isPaired, read: async () => ({ state: 'on', file: { dev: 1, ino: 1, mtimeMs: 1, ctimeMs: 1 } }) });
  for (const sent of [newToken(), '', 'x'.repeat(5000)]) {
    assert.deepEqual(await auth.check({ headers: { 'x-board-token': sent } }), { ok: false, ...BOARD_TOKEN_ON_TCP });
    assert.deepEqual(await auth.check({ headers: { 'x-board-token': sent, cookie: 'paired' } }), { ok: false, ...BOARD_TOKEN_ON_TCP });
  }
  assert.deepEqual(await auth.check({ headers: { cookie: 'paired' } }), { ok: true, by: 'device' });
  assert.deepEqual(await auth.check({ headers: {} }), { ok: false, ...BOARD_REFUSALS.none });
  // In the source: the one comparison in the file is in the socket's rule.
  const src = read('lib/board-token.mjs');
  const make = src.slice(src.indexOf('export function createBoardAuth('));
  assert.equal(count(make, 'tokenMatches('), 1);
  const tcp = make.slice(make.indexOf('async function check(req) {'), make.indexOf('async function checkSocket(req) {'));
  assert.ok(tcp.length > 100);
  assert.equal(count(tcp, 'tokenMatches'), 0);
  assert.equal(count(tcp, 'digest'), 0);
  assert.equal(count(tcp, 'BOARD_TOKEN_HEADER'), 0, 'the port\'s rule reads the header only through carriesBoardToken');
  assert.equal(count(tcp, 'carriesBoardToken(req)'), 1);
  assert.equal(count(src, 'export const carriesBoardToken = req => req?.headers?.[BOARD_TOKEN_HEADER] !== undefined;'), 1);
});

test('the port\'s refusal in the log: fixed words, the route by a fixed name, never the path, the query or what the header held', async () => {
  const s = await serve({ state: 'on' });
  const secret = 'do-not-log-this-path';
  const asks = [
    ['PUT', '/api/todos'], ['POST', '/api/acks'], ['DELETE', `/api/acks/${secret}`], ['POST', '/api/todos/archive/restore'],
    ['GET', `/${secret}?q=${secret}`], ['GET', `/api/todos?${secret}=1`], ['POST', `/api/chat/${secret}`]
  ];
  for (const [method, path] of asks) {
    const res = await fetch(`${s.origin}${path}`, { method, headers: { 'X-Board-Token': s.wrong, ...JSON_TYPE }, ...(method === 'GET' || method === 'DELETE' ? {} : { body: '[]' }) });
    assert.equal(res.status, 403, `${method} ${path}`);
  }
  const why = `${BOARD_TOKEN_ON_TCP.reason} (from this machine, with no page or proxy headers)`;
  assert.equal(why, 'that carried a write token on the TCP port, where none is taken (it was not compared) (from this machine, with no page or proxy headers)');
  assert.deepEqual(s.lines.filter(l => l.startsWith('board: refused')), [
    `board: refused a request to /api/todos ${why}`,
    `board: refused a request to /api/acks ${why}`,
    `board: refused a request to /api/acks/<key> ${why}`,
    `board: refused a request to /api/todos/archive/restore ${why}`,
    `board: refused a request to another route ${why}`
  ], 'the first of each route at once; the two later ones on a route already said are counted, not printed');
  for (const line of s.lines) assert.ok(!line.includes(secret));
  noTokenIn(s, []);
  assert.equal(boardRequestRefusalFirstLine('/api/todos', 'why'), 'board: refused a request to /api/todos why');
  assert.equal(BOARD_REQUEST_REFUSAL_WORDS.count('/api/todos', 'why', 1, 3), 'board: refused 1 more request to /api/todos why since the last such line (3 since the start)');
  assert.equal(BOARD_REQUEST_REFUSAL_WORDS.count('/api/todos', 'why', 2, 3), 'board: refused 2 more requests to /api/todos why since the last such line (3 since the start)');
});

test('a flood of tokens at the port is one line and then a count, never a line each', async () => {
  let now = 9_000_000;
  const timers = [];
  const s = await serve({ state: 'on', clock: () => now, setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } });
  for (let i = 0; i < 40; i++) assert.equal((await s.port.write(B, { 'X-Board-Token': newToken() })).status, 403);
  const refused = () => s.lines.filter(l => l.startsWith('board: refused'));
  assert.equal(refused().length, 1);
  now += 3600e3 + 1;
  for (const t of timers.splice(0)) t.fn();
  assert.equal(refused().length, 2);
  assert.match(refused()[1], /^board: refused 39 more requests to \/api\/todos that carried a write token on the TCP port, where none is taken \(it was not compared\) \(from this machine, with no page or proxy headers\) since the last such line \(40 since the start\)$/);
  await settle();
  assert.equal(s.heard.length, 40, 'every one is still handed on for the event\'s own counting');
});

// ---- rule 5: a broken file ----

test('a broken token file: every write on the socket is a 503, the right token\'s too; the port stays a paired device\'s; a read stays open; mended, the socket takes the token again', async () => {
  const s = await serve({ state: 'broken' });
  for (const headers of [{ 'X-Board-Token': s.token }, { 'X-Board-Token': s.wrong }, PAIRED, {}, { ...PAIRED, 'X-Board-Token': s.token }]) {
    const res = await s.socket.write(B, headers);
    assert.deepEqual([res.status, await res.json(), writeBy(res)], [503, { error: BOARD_REFUSALS.broken.error }, null]);
  }
  assert.deepEqual(s.onDisk(), A);
  assert.equal((await s.socket.read()).status, 200);
  assert.equal((await s.port.write(B)).status, 403, 'a broken file never opens the port');
  assert.equal((await s.port.write(B, { 'X-Board-Token': s.token })).status, 403);
  assert.deepEqual(s.onDisk(), A);
  const mine = await s.port.write(B, PAIRED);
  assert.deepEqual([mine.status, writeBy(mine)], [200, 'device']);
  await settle();
  assert.deepEqual(s.heard, ['broken', 'broken', 'broken', 'broken', 'broken', 'none', 'port']);
  // Mended (the mode put right): the next write on the socket is by the token.
  chmodSync(s.tokenPath, 0o600);
  const back = await s.socket.write(A, { 'X-Board-Token': s.token });
  assert.deepEqual([back.status, writeBy(back)], [200, 'token']);
  // And removed: both ways are open again, as before the token.
  rmSync(s.tokenPath);
  assert.equal(writeBy(await s.socket.write(B)), 'open');
  assert.equal(writeBy(await s.port.write(A)), 'open');
  assert.equal(writeBy(await s.port.write(B, { 'X-Board-Token': s.token })), 'open', 'with no file the header means nothing on the port, as before');
  noTokenIn(s, []);
});

// ---- rule 6: proxies, and a lost socket ----

test('the socket refuses a request that carries a proxy\'s header, read or write, before the token is looked at: 403, the connection closed, nothing written, no event', async () => {
  assert.ok(PROXY_HEADERS.length >= 20);
  for (const state of ['off', 'on', 'broken']) {
    const s = await serve({ state });
    for (const name of PROXY_HEADERS) {
      // A read, a write, and a method the board has no route for: one answer.
      for (const method of ['PUT', 'GET', 'POST']) {
        const res = await viaSocket(s.socketPath, { method, headers: { ...JSON_TYPE, 'X-Board-Token': s.token, [name]: 'secret-value.example' }, ...(method === 'GET' ? {} : { body: JSON.stringify(B) }) });
        assert.deepEqual([res.status, await res.json(), writeBy(res)], [403, { error: "the board's socket never takes a request that came through a proxy" }, null], `${state} ${method} ${name}`);
      }
    }
    // The server hangs up on it: `Connection: close` is the refusal's own, said to a
    // client that asked to keep the connection (the helper above asks for a close, so
    // the handler is called bare here).
    const kept = { status: null, headers: null, writeHead(code, h) { this.status = code; this.headers = h; return this; }, end() {} };
    await createIngestHandler({ cache: null, todos: s.todos, boardAuth: s.boardAuth, log: () => {} })({ method: 'GET', url: '/api/todos', headers: { host: 'localhost', connection: 'keep-alive', via: '1.1 somewhere' } }, kept);
    assert.deepEqual([kept.status, kept.headers.Connection], [403, 'close'], state);
    const plain = { status: null, headers: null, writeHead(code, h) { this.status = code; this.headers = h; return this; }, end() {} };
    await createIngestHandler({ cache: null, todos: s.todos, boardAuth: s.boardAuth, log: () => {} })({ method: 'GET', url: '/api/todos', headers: { host: 'localhost', connection: 'keep-alive' } }, plain);
    assert.deepEqual([plain.status, plain.headers.Connection], [200, undefined], `${state}: a read with no proxy header keeps its connection`);
    assert.deepEqual(s.onDisk(), A);
    await settle();
    assert.deepEqual(s.heard, [], 'a proxied request is logged, not an event');
    const refused = s.lines.filter(l => l.startsWith('board: refused'));
    assert.equal(refused[0], `board: refused a request to /api/todos through a proxy (it carried ${PROXY_HEADERS[0]}; ${BOARD_SOCKET_CALLER})`);
    for (const line of s.lines) assert.ok(!line.includes('secret-value'), 'the header is named, never what it held');
    noTokenIn(s, []);
    // The same request with no proxy header is answered by the token's rule.
    assert.equal((await s.socket.read()).status, 200);
  }
});

test('a lost socket never loosens the port: with the socket gone the port refuses what it refused, and takes what it took', async () => {
  for (const state of ['on', 'broken']) {
    const s = await serve({ state });
    const ask = async () => [
      (await s.port.write(B)).status,
      (await s.port.write(B, { 'X-Board-Token': s.token })).status,
      (await s.port.write(B, { 'X-Board-Token': s.wrong })).status,
      (await s.port.read({ 'X-Board-Token': s.token })).status,
      (await s.port.read()).status
    ];
    const before = await ask();
    assert.deepEqual(before, [403, 403, 403, 403, 200]);
    s.socketServer.closeAllConnections?.();
    await new Promise(r => s.socketServer.close(r));
    servers.delete(s.socketServer);
    rmSync(s.socketPath, { force: true });
    await assert.rejects(() => s.socket.read(), err => ['ENOENT', 'ECONNREFUSED'].includes(err.code));
    assert.deepEqual(await ask(), before);
    assert.deepEqual(s.onDisk(), A);
    const mine = await s.port.write(B, PAIRED);
    assert.deepEqual([mine.status, writeBy(mine)], [200, 'device']);
  }
});

test('a server with no check at all, or an ingest handler made for the ingest alone, has no board on its socket', async () => {
  const s = await serve({ auth: false });
  for (const res of [await s.socket.write(B), await s.socket.read(), await s.socket.write(B, { 'X-Board-Token': s.token })]) {
    assert.deepEqual([res.status, await res.json()], [404, { error: 'not found' }]);
  }
  assert.deepEqual(s.onDisk(), A);
  // A check with no store, and a store with no check: neither is a board route.
  const d = dir();
  writeFileSync(join(d, 'todos.json'), JSON.stringify(A));
  const todos = createTodoStore(join(d, 'todos.json'));
  const boardAuth = createBoardAuth({ path: join(d, 'board-token'), home: d, log: () => {} });
  for (const [name, deps] of [['no store', { boardAuth }], ['no check', { todos }], ['neither', {}]]) {
    const path = join(d, `${name.replace(' ', '-')}.sock`);
    const server = createServer(createIngestHandler({ cache: null, log: () => {}, ...deps }));
    servers.add(server);
    await new Promise(r => server.listen(path, r));
    for (const method of ['GET', 'PUT']) {
      const res = await viaSocket(path, { method, headers: JSON_TYPE, ...(method === 'PUT' ? { body: JSON.stringify(B) } : {}) });
      assert.equal(res.status, 404, `${name} ${method}`);
    }
  }
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'todos.json'), 'utf8')), A);
});

// ---- server.mjs: how the two are wired ----

test('in server.mjs: the token\'s guard is the first thing on the port after the Host check, the socket\'s handler gets the board and the check, and nothing on the port reads the socket\'s state', () => {
  const src = read('server.mjs');
  const refusal = "onBoardRefusal: kind => events?.board('write-refused', { reason: kind })";
  assert.ok(src.includes(`const tokenOnTcp = createTokenOnTcpGuard({ boardAuth, ${refusal} });`));
  assert.equal(count(src, 'createTokenOnTcpGuard('), 1);
  // First in the dispatcher: before the Shortcuts', the chat's, the Feed's and every route.
  const routes = src.indexOf('const routes = withHostGuard(async (req, res) => {\n  if (await tokenOnTcp(req, res)) return;\n');
  assert.notEqual(routes, -1);
  assert.equal(count(src, 'tokenOnTcp(req, res)'), 1);
  assert.equal(count(src, 'withHostGuard(async (req, res) => {'), 1);
  // The guard is made before the socket is started and from the check alone.
  assert.ok(src.indexOf('const tokenOnTcp = ') < src.indexOf('const ingestSocket = startIngestSocket({'));
  // The socket's handler: the store, the check and the refusal's event, then the ingest's.
  assert.ok(src.includes(`const boardOnSocket = { todos, boardAuth, ${refusal} };`));
  assert.ok(src.includes('handler: createIngestHandler({ ...boardOnSocket, cache, needsYou, onBlock, onExact, onMoved, onRoutine, onComing: value => coming.post(value), onReady: readyList === null ? null : value => readyList.post(value), readyOn: () => readyList?.isOn() === true, onOwes: value => owes.post(value), onLocalAlert, onLocalAlertClear, onProjectAlert, projectAgents: roster.agents }),'));
  assert.equal(count(src, 'createIngestHandler('), 1, 'one handler for the socket: the port never serves it');
  // The port's handler gets the one check, and never anything of the socket.
  const api = src.slice(src.indexOf('const api = createHandler({'), src.indexOf('});', src.indexOf('const api = createHandler({')));
  assert.ok(api.includes('boardAuth'));
  assert.ok(!/ingestSocket|ingestOk|boardOnSocket|checkSocket/.test(api));
  // server.mjs asks neither rule itself.
  assert.equal(count(src, 'boardAuth.check('), 0);
  assert.equal(count(src, 'boardAuth.checkSocket('), 0);
  // The check is made once, with the chat's device rule, before either handler.
  assert.equal(count(src, 'const boardAuth = createBoardAuth('), 1);
  // And the check itself knows nothing of the socket: not its path, not whether it is up.
  // (Its code, that is: the comments say where the socket's rule is asked.)
  const token = read('lib/board-token.mjs').split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.ok(token.includes('async function checkSocket(req) {'));
  assert.ok(!/ingest-socket|ingestSocket|startIngestSocket|JARVIS_OS_INGEST_SOCKET|ingest\.sock/.test(token));
});

// ---- rule 7: the token in the docs ----

test('the notes carry no command that sends the token: none reads the token\'s file into a request', () => {
  const files = noteFiles();
  assert.ok(files.length > 100, 'the parts are read too');
  for (const { path: name, text } of files) {
    for (const [n, line] of text.split('\n').entries()) {
      const sends = /X-Board-Token/i.test(line) && /(cat|<|\$\()\s*\S*board-token/.test(line);
      assert.ok(!sends, `${name}:${n + 1} reads the token's file into a header`);
      assert.ok(!/printf\s+'X-Board-Token/.test(line), `${name}:${n + 1} builds the token's header in a shell`);
    }
  }
});

guardLivePort(test, assert);
