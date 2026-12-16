// Run B on the board (todos.mjs, routes.mjs; board 2f194102): the marker is `bundle: true`
// or left out (Ultron's 12-16 ruling 4), the board keeps it, and the marker going on, or
// the owner of a marked item changing, is taken only from a write that carried the
// board's write token (his M5). Each test has its own temp board and its own server on
// 127.0.0.1:0; every item is invented; nothing touches :8322 or the live board.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { createTodoStore, markerRefusal, MARKER_WRITER } from '../todos.mjs';
import { createHandler } from '../routes.mjs';
import { createBoardAuth, BOARD_TOKEN_HEADER } from '../lib/board-token.mjs';
import { isBundle } from '../lib/bundle-due.mjs';

const dirs = [];
const servers = new Set();
after(async () => {
  for (const s of servers) { s.closeAllConnections(); await new Promise(r => s.close(r)); }
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'bundle-board-')); dirs.push(d); return d; };
const ID = n => `aa11aa11-0000-4000-8000-${String(n).padStart(12, '0')}`;
const plain = (n, over = {}) => ({ id: ID(n), text: `item ${n}`, lane: 'idea', tag: 'Infra', owner: 'pepper', due: '2026-12-16', createdAt: '2026-12-01T00:00:00.000Z', ...over });
const marked = (n, over = {}) => plain(n, { bundle: true, ...over });
const TOKEN = randomBytes(32).toString('base64url');

// `token`: a token file with this text (none: the check is dormant); `auth: false`: a
// handler with no check at all. A request with the cookie `paired` is a paired device's.
async function serve({ board = [], token, auth = true } = {}) {
  const d = dir();
  const boardPath = join(d, 'todos.json');
  writeFileSync(boardPath, JSON.stringify(board));
  const tokenPath = join(d, 'board-token');
  if (token !== undefined) { writeFileSync(tokenPath, token); chmodSync(tokenPath, 0o600); }
  const todos = createTodoStore(boardPath);
  const boardAuth = auth ? createBoardAuth({ path: tokenPath, home: d, log: () => {}, pairedDevice: req => req?.headers?.cookie === 'paired' }) : null;
  const server = createServer(createHandler({ cache: null, todos, config: {}, log: () => {}, boardAuth }));
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/todos`;
  const send = async (list, headers = {}) => {
    const res = await fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(list) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const onDisk = () => JSON.parse(readFileSync(boardPath, 'utf8'));
  return { send, onDisk, todos, byToken: { [BOARD_TOKEN_HEADER]: TOKEN }, byDevice: { Cookie: 'paired' } };
}

test('the marker is exactly true or left out: anything else is refused, by the store and over HTTP', async () => {
  const s = await serve({ token: TOKEN, board: [plain(1)] });
  for (const bundle of [false, null, 'true', 1, 0, 'yes', {}, [], 'bundle']) {
    await assert.rejects(() => s.todos.write([plain(1, { bundle })]), { message: `item ${JSON.stringify(ID(1))}: bundle must be true, or left out` }, JSON.stringify(bundle));
    const r = await s.send([plain(1, { bundle })], s.byToken);
    assert.equal(r.status, 400, JSON.stringify(bundle));
    assert.match(r.body.error, /bundle must be true, or left out/);
  }
  assert.deepEqual(s.onDisk(), [plain(1)], 'nothing was written');
  assert.equal((await s.send([marked(1)], s.byToken)).status, 200);
  assert.equal(s.onDisk()[0].bundle, true);
});

test('the board keeps the marker and the owner through its own stamping, and the item reads as a bundle', async () => {
  const s = await serve({ token: TOKEN, board: [plain(1)] });
  const r = await s.send([marked(1, { tag: ' Infra ' }), plain(2, { lane: 'done' })], s.byToken);
  assert.equal(r.status, 200);
  const [one] = s.onDisk();
  assert.deepEqual({ bundle: one.bundle, owner: one.owner, due: one.due, tag: one.tag }, { bundle: true, owner: 'pepper', due: '2026-12-16', tag: 'Infra' });
  assert.equal(isBundle(one), true);
  // A page write sends whole items back: the marker rides along and is not a change.
  const page = s.onDisk().map(t => (t.id === ID(1) ? { ...t, text: 'edited on the page', priority: 'P1' } : t));
  assert.equal((await s.send(page, s.byDevice)).status, 200);
  assert.deepEqual({ bundle: s.onDisk()[0].bundle, text: s.onDisk()[0].text }, { bundle: true, text: 'edited on the page' });
});

test('markerRefusal: the marker going on, and the owner of a marked item changing, need the token; all else does not', () => {
  assert.equal(MARKER_WRITER, 'token');
  const before = [plain(1), marked(2), marked(3, { owner: 'vision' })];
  const setOn = [marked(1), marked(2), marked(3, { owner: 'vision' })];
  const newMarked = [...before, marked(4)];
  const ownerMoved = [plain(1), marked(2, { owner: 'vision' }), marked(3, { owner: 'vision' })];
  const ownerCleared = [plain(1), marked(2, { owner: undefined }), marked(3, { owner: 'vision' })];
  for (const by of ['device', 'open', null, undefined, 'Token', 'TOKEN', true, '']) {
    assert.match(markerRefusal(setOn, before, by), /^item "aa11aa11-0000-4000-8000-000000000001": bundle can be set only by a write that carries the board's write token$/, String(by));
    assert.match(markerRefusal(newMarked, before, by), /000000000004": bundle can be set only/, String(by));
    assert.match(markerRefusal(ownerMoved, before, by), /000000000002": the owner of a bundle item can be changed only/, String(by));
    assert.match(markerRefusal(ownerCleared, before, by), /000000000002": the owner of a bundle item can be changed only/, String(by));
    assert.match(markerRefusal([marked(1)], [], by), /bundle can be set only/, 'onto an empty board');
    assert.match(markerRefusal([marked(1)], null, by), /bundle can be set only/);
    // Not marker changes: unchanged, the marker off, an unmarked item's owner, a marked item's other fields, a marked item removed.
    for (const ok of [before, [plain(1), plain(2), plain(3)], [plain(1, { owner: 'vision' }), marked(2), marked(3, { owner: 'vision' })], [plain(1), marked(2, { text: 'x', lane: 'doing', due: '2026-12-20', priority: 'P0' }), marked(3, { owner: 'vision' })], [plain(1)], []]) {
      assert.equal(markerRefusal(ok, before, by), null, `${String(by)} ${JSON.stringify(ok).slice(0, 60)}`);
    }
    // An owner that reads as none either way is no change.
    assert.equal(markerRefusal([marked(1, { owner: '' })], [marked(1, { owner: undefined })], by), null);
  }
  for (const change of [setOn, newMarked, ownerMoved, ownerCleared]) assert.equal(markerRefusal(change, before, 'token'), null);
});

test('over HTTP with the token on: a paired device cannot mark a bundle or move its owner; the token can', async () => {
  const s = await serve({ token: TOKEN, board: [plain(1), plain(2)] });
  // The device tries to make an item eligible.
  const set = await s.send([marked(1), plain(2)], s.byDevice);
  assert.equal(set.status, 400);
  assert.equal(set.body.error, `item ${JSON.stringify(ID(1))}: bundle can be set only by a write that carries the board's write token`);
  assert.equal((await s.send([plain(1), plain(2), marked(3)], s.byDevice)).status, 400, 'a new marked item too');
  assert.deepEqual(s.onDisk(), [plain(1), plain(2)], 'the board is as it was');
  // The token sets it.
  assert.equal((await s.send([marked(1), plain(2)], s.byToken)).status, 200);
  // The device may not move its owner, but may edit it, move it and take the marker off.
  const moved = await s.send([marked(1, { owner: 'vision' }), plain(2)], s.byDevice);
  assert.equal(moved.status, 400);
  assert.match(moved.body.error, /the owner of a bundle item can be changed only by a write that carries the board's write token/);
  assert.equal(s.onDisk()[0].owner, 'pepper');
  assert.equal((await s.send([marked(1, { text: 'edited', lane: 'doing', due: '2026-12-20' }), plain(2, { owner: 'vision' })], s.byDevice)).status, 200, "other fields, and an unmarked item's owner");
  assert.equal((await s.send([marked(1, { owner: 'vision' }), plain(2)], s.byToken)).status, 200, 'the token moves the owner');
  assert.equal(s.onDisk()[0].owner, 'vision');
  assert.equal((await s.send([plain(1, { owner: 'vision' }), plain(2)], s.byDevice)).status, 200, 'taking the marker off only stops things');
  assert.equal('bundle' in s.onDisk()[0], false);
  // Off, it cannot be put back by the device.
  assert.equal((await s.send([marked(1, { owner: 'vision' }), plain(2)], s.byDevice)).status, 400);
  // A wrong token is refused before any of this (the token's own rule).
  assert.equal((await s.send([marked(1), plain(2)], { [BOARD_TOKEN_HEADER]: 'x'.repeat(43) })).status, 403);
});

test('with no token set, or no check at all, nobody can mark a bundle; every other write goes on as before', async () => {
  for (const [what, opts] of [['no token file', {}], ['no check', { auth: false }]]) {
    const s = await serve({ ...opts, board: [plain(1)] });
    const r = await s.send([marked(1)]);
    assert.equal(r.status, 400, what);
    assert.match(r.body.error, /bundle can be set only by a write that carries the board's write token/);
    assert.equal((await s.send([marked(1)], { [BOARD_TOKEN_HEADER]: TOKEN })).status, 400, `${what}: a token header means nothing with no token set`);
    assert.equal((await s.send([plain(1, { text: 'edited', owner: 'vision' }), plain(2)])).status, 200, what);
    assert.equal(s.onDisk().length, 2);
  }
});

test("the store's other writers (a restore from a kept copy) are not asked: they put back what a checked write made", async () => {
  const s = await serve({ token: TOKEN, board: [plain(1)] });
  const written = await s.todos.write([marked(1), marked(2, { owner: 'vision' })]);
  assert.deepEqual(written.map(t => t.bundle), [true, true]);
  // save() with no word on who it is by is the strict side.
  await assert.rejects(() => s.todos.save([marked(1), marked(2, { owner: 'vision' }), marked(3)]), /bundle can be set only/);
  await assert.rejects(() => s.todos.save([marked(1), marked(2, { owner: 'vision' }), marked(3)], { by: 'device' }), /bundle can be set only/);
  assert.equal((await s.todos.save([marked(1), marked(2, { owner: 'vision' }), marked(3)], { by: 'token' })).todos.length, 3);
});

guardLivePort(test, assert);
