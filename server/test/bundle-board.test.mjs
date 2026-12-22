// Run B on the board (todos.mjs, routes.mjs; board 2f194102): the marker is `bundle: true`
// or left out (Ultron's 12-16 ruling 4), the board keeps it, and the marker going on is
// taken only from a write that carried the board's write token (his M5). Since his code
// read's M2 (board 1601ddcd, the shape Jeff picked on 12-16): without the token, a marked
// item may only be unmarked, moved to Done or given an ask, and an archived marked item
// comes back only by the token. Each test has its own temp board and its own server on
// 127.0.0.1:0; every item is invented; nothing touches :8322 or the live board.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { createTodoStore, markerRefusal, markedBackRefusal, MARKER_WRITER, MARKED_SAYS, MARKED_BACK_SAYS } from '../todos.mjs';
import { createHandler, createIngestHandler } from '../routes.mjs';
import { createBoardAuth, BOARD_TOKEN_HEADER, BOARD_TOKEN_ON_TCP } from '../lib/board-token.mjs';
import { viaSocket } from './helpers/unix-fetch.mjs';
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
// `archive`: items for the done-lane archive (each gets an archivedAt).
async function serve({ board = [], token, auth = true, archive = null } = {}) {
  const d = dir();
  const boardPath = join(d, 'todos.json');
  writeFileSync(boardPath, JSON.stringify(board));
  const archivePath = join(d, 'data', 'todos-archive.json');
  if (archive) {
    mkdirSync(join(d, 'data'), { recursive: true });
    writeFileSync(archivePath, JSON.stringify(archive.map(t => ({ ...t, archivedAt: '2026-12-10T00:00:00.000Z' }))));
  }
  const tokenPath = join(d, 'board-token');
  if (token !== undefined) { writeFileSync(tokenPath, token); chmodSync(tokenPath, 0o600); }
  const todos = createTodoStore(boardPath, { archivePath, log: () => {} });
  const boardAuth = auth ? createBoardAuth({ path: tokenPath, home: d, log: () => {}, pairedDevice: req => req?.headers?.cookie === 'paired' }) : null;
  const server = createServer(createHandler({ cache: null, todos, config: {}, log: () => {}, boardAuth }));
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/todos`;
  // The token is taken on the board's socket only (board ed679e56), so a write that
  // carries it goes there, as the lead's write tool sends it; any other goes to the port.
  const socketPath = join(d, 'b.sock');
  const socketServer = createServer(createIngestHandler({ cache: null, todos, boardAuth, log: () => {} }));
  servers.add(socketServer);
  await new Promise(r => socketServer.listen(socketPath, r));
  const send = async (list, headers = {}) => {
    const put = { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(list) };
    // (A handler made with no check serves no board on its socket at all: the port, then.)
    const res = boardAuth && Object.hasOwn(headers, BOARD_TOKEN_HEADER) ? await viaSocket(socketPath, put) : await fetch(base, put);
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const restore = async (ids, headers = {}) => {
    const res = await fetch(`${base}/archive/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ ids }) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const onDisk = () => JSON.parse(readFileSync(boardPath, 'utf8'));
  const archived = () => (existsSync(archivePath) ? JSON.parse(readFileSync(archivePath, 'utf8')).map(t => t.id) : []);
  return { send, restore, onDisk, archived, todos, socketPath, byToken: { [BOARD_TOKEN_HEADER]: TOKEN }, byDevice: { Cookie: 'paired' } };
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
  const page = s.onDisk().map(t => ({ ...t }));
  assert.equal((await s.send(page, s.byDevice)).status, 200);
  assert.equal(s.onDisk()[0].bundle, true);
});

// What markerRefusal says for a marked item changed without the token.
const said = n => `${MARKED_SAYS} (item ${JSON.stringify(ID(n))})`;
const NOT_TOKEN = ['device', 'open', null, undefined, 'Token', 'TOKEN', true, ''];
const ASK = { what: 'Pick a date', kind: 'decide' };

test('markerRefusal: the marker going on needs the token, onto any board', () => {
  assert.equal(MARKER_WRITER, 'token');
  const before = [plain(1), marked(2)];
  for (const by of NOT_TOKEN) {
    assert.equal(markerRefusal([marked(1), marked(2)], before, by), `item ${JSON.stringify(ID(1))}: bundle can be set only by a write that carries the board's write token`, String(by));
    assert.match(markerRefusal([...before, marked(4)], before, by), /000000000004": bundle can be set only/, String(by));
    assert.match(markerRefusal([marked(1)], [], by), /bundle can be set only/, 'onto an empty board');
    assert.match(markerRefusal([marked(1)], null, by), /bundle can be set only/);
  }
  assert.equal(markerRefusal([marked(1), marked(2)], before, 'token'), null);
});

test('markerRefusal: without the token, a marked item may only be unmarked, moved to Done or given an ask', () => {
  const was = marked(2, { title: 'A title', priority: 'P2', ask: undefined });
  const doneWas = marked(2, { lane: 'done', doneAt: '2026-12-15T10:00:00.000Z' });
  const askWas = marked(2, { ask: ASK });
  // [what, the board before, the board after]: each refused as a whole.
  const refused = [
    ['text', [was], [{ ...was, text: 'a new brief' }]],
    ['title', [was], [{ ...was, title: 'Another title' }]],
    ['title cleared', [was], [{ ...was, title: '' }]],
    ['tag', [was], [{ ...was, tag: 'Web' }]],
    ['priority', [was], [{ ...was, priority: 'P0' }]],
    ['priority cleared', [was], [{ ...was, priority: null }]],
    ['due moved', [was], [{ ...was, due: '2026-12-20' }]],
    ['due cleared', [was], [{ ...was, due: '' }]],
    ['owner moved', [was], [{ ...was, owner: 'vision' }]],
    ['owner cleared', [was], [{ ...was, owner: undefined }]],
    ['a key added', [was], [{ ...was, brief: 'run this instead' }]],
    ['a key taken away', [{ ...was, note: 'kept' }], [was]],
    ['idea to doing', [was], [{ ...was, lane: 'doing' }]],
    ['doing to idea', [{ ...was, lane: 'doing' }], [was]],
    ['out of Done', [doneWas], [{ ...doneWas, lane: 'idea', doneAt: undefined }]],
    ['out of Done to doing', [doneWas], [{ ...doneWas, lane: 'doing' }]],
    ['ask cleared', [askWas], [{ ...askWas, ask: null }]],
    ['ask left out', [askWas], [{ ...askWas, ask: undefined }]],
    ['doneAt moved in Done', [doneWas], [{ ...doneWas, doneAt: '2026-12-01T10:00:00.000Z' }]],
    ['to Done and an edit', [was], [{ ...was, lane: 'done', text: 'a new brief' }]],
    ['an ask and an edit', [was], [{ ...was, ask: ASK, due: '2026-12-30' }]],
    ['an ask, Done and an edit', [was], [{ ...was, ask: ASK, lane: 'done', priority: 'P0' }]],
    ['one item fine, the other not', [plain(1), was], [plain(1, { text: 'fine' }), { ...was, text: 'not' }]],
    ['a value inside a key changed', [{ ...was, extra: { a: 1, b: [1, 2] } }], [{ ...was, extra: { a: 1, b: [1, 3] } }]],
    ['a value inside a key added', [{ ...was, extra: { a: 1 } }], [{ ...was, extra: { a: 1, b: 2 } }]],
    ['a value inside a key taken away', [{ ...was, extra: { a: 1, b: 2 } }], [{ ...was, extra: { a: 1 } }]],
    ['a list for an object', [{ ...was, extra: { 0: 'x' } }], [{ ...was, extra: ['x'] }]]
  ];
  // Taken without the token.
  const taken = [
    ['unchanged', [plain(1), was], [plain(1), was]],
    ['order changed', [plain(1), was], [was, plain(1)]],
    ['unmarked', [was], [{ ...was, bundle: undefined }]],
    ['unmarked and edited in one write', [was], [plain(2, { text: 'rewritten', due: '', owner: 'vision', lane: 'doing', bundle: undefined })]],
    ['removed', [plain(1), was], [plain(1)]],
    ['idea to Done', [was], [{ ...was, lane: 'done' }]],
    ['doing to Done', [{ ...was, lane: 'doing' }], [{ ...was, lane: 'done' }]],
    ['to Done with its doneAt', [was], [{ ...was, lane: 'done', doneAt: '2026-12-16T09:00:00.000Z' }]],
    ['Done, sent back without its doneAt', [doneWas], [{ ...doneWas, doneAt: undefined }]],
    ['an ask put on', [was], [{ ...was, ask: ASK }]],
    ['an ask changed', [askWas], [{ ...askWas, ask: { what: 'Pick a day', kind: 'do', time: '09:00' } }]],
    ['an ask, its keys in another order', [askWas], [{ ...askWas, ask: { kind: 'decide', what: 'Pick a date' } }]],
    ['an ask and Done', [was], [{ ...was, ask: ASK, lane: 'done' }]],
    ['none read as none', [was], [{ ...was, priority: was.priority, title: was.title, tag: was.tag, ask: null, missing: '' }]],
    ['the server\'s own stamps', [{ ...was, restoredAt: '2026-12-02T00:00:00.000Z' }], [{ ...was, createdAt: undefined, restoredAt: undefined }]],
    ['a plain item edited beside it', [plain(1), was], [plain(1, { text: 'x', owner: 'vision', lane: 'done' }), was]],
    ['a key holding an object, sent back as it was', [{ ...was, extra: { a: 1, b: [1, 2] } }], [{ ...was, extra: { b: [1, 2], a: 1 } }]]
  ];
  for (const by of NOT_TOKEN) {
    for (const [what, before, after] of refused) assert.equal(markerRefusal(after, before, by), said(2), `${what} (${String(by)})`);
    for (const [what, before, after] of taken) assert.equal(markerRefusal(after.map(t => JSON.parse(JSON.stringify(t))), before, by), null, `${what} (${String(by)})`);
  }
  for (const [what, before, after] of refused) assert.equal(markerRefusal(after, before, 'token'), null, `${what} with the token`);
  // The page shows the words after "Not saved:", so they start with what to do.
  assert.equal(MARKED_SAYS, 'This item is marked for agents: unmark it first to edit it');
});

test('over HTTP with the token on: a paired device cannot mark a bundle or change a marked one beyond the three; the token can', async () => {
  const s = await serve({ token: TOKEN, board: [plain(1), plain(2)] });
  // The device tries to make an item eligible.
  const set = await s.send([marked(1), plain(2)], s.byDevice);
  assert.equal(set.status, 400);
  assert.equal(set.body.error, `item ${JSON.stringify(ID(1))}: bundle can be set only by a write that carries the board's write token`);
  assert.equal((await s.send([plain(1), plain(2), marked(3)], s.byDevice)).status, 400, 'a new marked item too');
  assert.deepEqual(s.onDisk(), [plain(1), plain(2)], 'the board is as it was');
  // The token sets it.
  assert.equal((await s.send([marked(1), plain(2)], s.byToken)).status, 200);
  const was = s.onDisk();
  // The device may change nothing else about it, alone or with a plain item's change.
  for (const [what, item] of [
    ['owner', { owner: 'vision' }], ['text', { text: 'run something else' }], ['due', { due: '2026-12-20' }],
    ['due cleared', { due: null }], ['lane', { lane: 'doing' }], ['priority', { priority: 'P0' }], ['a key', { brief: 'x' }]
  ]) {
    const r = await s.send([{ ...was[0], ...item }, plain(2, { text: 'fine alone' })], s.byDevice);
    assert.equal(r.status, 400, what);
    assert.equal(r.body.error, said(1), what);
    assert.deepEqual(s.onDisk(), was, `${what}: nothing was written`);
  }
  // It may set an ask, and move it to Done (stamped), and an unmarked item is its own.
  assert.equal((await s.send([{ ...was[0], ask: ASK }, plain(2, { owner: 'vision' })], s.byDevice)).status, 200, 'an ask');
  assert.deepEqual(s.onDisk()[0].ask, ASK);
  const cleared = await s.send([{ ...s.onDisk()[0], ask: null }, s.onDisk()[1]], s.byDevice);
  assert.equal(cleared.status, 400, 'clearing the ask would make it offerable again');
  assert.equal(cleared.body.error, said(1));
  assert.equal((await s.send([{ ...s.onDisk()[0], lane: 'done' }, s.onDisk()[1]], s.byDevice)).status, 200, 'to Done');
  assert.equal(s.onDisk()[0].lane, 'done');
  assert.ok(typeof s.onDisk()[0].doneAt === 'string', 'stamped');
  const back = await s.send([{ ...s.onDisk()[0], lane: 'idea', doneAt: undefined }, s.onDisk()[1]], s.byDevice);
  assert.equal(back.status, 400, 'out of Done');
  assert.equal(back.body.error, said(1));
  // The token changes anything, the ask's clearing and the lane included.
  assert.equal((await s.send([{ ...s.onDisk()[0], lane: 'idea', ask: null, owner: 'vision', text: 'rewritten' }, s.onDisk()[1]], s.byToken)).status, 200, 'the token');
  assert.deepEqual({ owner: s.onDisk()[0].owner, text: s.onDisk()[0].text, lane: s.onDisk()[0].lane, ask: s.onDisk()[0].ask }, { owner: 'vision', text: 'rewritten', lane: 'idea', ask: null });
  // Unmark plus an edit in one write is the device's: the item is no longer marked after it.
  const { bundle: _b, ...unmarked } = s.onDisk()[0];
  assert.equal((await s.send([{ ...unmarked, text: 'edited after unmarking', due: '2026-12-31' }, s.onDisk()[1]], s.byDevice)).status, 200, 'unmark and edit');
  assert.equal('bundle' in s.onDisk()[0], false);
  assert.equal(s.onDisk()[0].text, 'edited after unmarking');
  // Off, it cannot be put back by the device.
  assert.equal((await s.send([{ ...s.onDisk()[0], bundle: true }, s.onDisk()[1]], s.byDevice)).status, 400);
  // Re-marked by the token, the device may remove it.
  assert.equal((await s.send([{ ...s.onDisk()[0], bundle: true }, s.onDisk()[1]], s.byToken)).status, 200);
  assert.equal((await s.send([s.onDisk()[1]], s.byDevice)).status, 200, 'removed');
  assert.deepEqual(s.onDisk().map(t => t.id), [ID(2)]);
  // A wrong token is refused before any of this (the token's own rule).
  assert.equal((await s.send([marked(1), plain(2)], { [BOARD_TOKEN_HEADER]: 'x'.repeat(43) })).status, 403);
});

test('with no token set, or no check at all, nobody can mark a bundle or change a marked one; every other write goes on as before', async () => {
  for (const [what, opts] of [['no token file', {}], ['no check', { auth: false }]]) {
    const s = await serve({ ...opts, board: [plain(1)] });
    const r = await s.send([marked(1)]);
    assert.equal(r.status, 400, what);
    assert.match(r.body.error, /bundle can be set only by a write that carries the board's write token/);
    assert.equal((await s.send([marked(1)], { [BOARD_TOKEN_HEADER]: TOKEN })).status, 400, `${what}: a token header means nothing with no token set`);
    assert.equal((await s.send([plain(1, { text: 'edited', owner: 'vision' }), plain(2)])).status, 200, what);
    assert.equal(s.onDisk().length, 2);
    // A marked item already there (put by the store's own writer): only the three.
    await s.todos.write([marked(1), plain(2)]);
    const edit = await s.send([marked(1, { text: 'edited' }), plain(2)]);
    assert.equal(edit.status, 400, what);
    assert.equal(edit.body.error, said(1));
    assert.equal((await s.send([marked(1, { ask: ASK }), plain(2)])).status, 200, `${what}: an ask`);
    assert.equal((await s.send([plain(1, { text: 'edited' }), plain(2)])).status, 200, `${what}: unmarked and edited`);
  }
});

test('the archive brings a marked item back only by the token, alone or with others; a plain one as before', async () => {
  const doneAt = '2026-11-01T00:00:00.000Z';
  const archive = [plain(5, { lane: 'done', doneAt }), marked(6, { lane: 'done', doneAt })];
  for (const [what, opts, by] of [['device', { token: TOKEN }, { Cookie: 'paired' }], ['no token file', {}, {}], ['no check', { auth: false }, {}]]) {
    const s = await serve({ ...opts, board: [plain(1)], archive });
    for (const ids of [[ID(6)], [ID(5), ID(6)], [ID(6), ID(5)]]) {
      const r = await s.restore(ids, by);
      assert.equal(r.status, 400, `${what} ${ids.length}`);
      assert.equal(r.body.error, `${MARKED_BACK_SAYS} (item ${JSON.stringify(ID(6))})`, what);
      assert.deepEqual(s.onDisk().map(t => t.id), [ID(1)], `${what}: the board is as it was`);
      assert.deepEqual(s.archived(), [ID(5), ID(6)], `${what}: the archive too`);
    }
    const plainBack = await s.restore([ID(5)], by);
    assert.equal(plainBack.status, 200, what);
    assert.deepEqual(s.onDisk().map(t => t.id), [ID(1), ID(5)]);
    assert.deepEqual(s.archived(), [ID(6)]);
  }
  // The bring-back route is a paired device's alone since board ed679e56: the port takes
  // no token (403, the token never compared) and the socket does not serve the route. So
  // over HTTP a marked item stays in the archive; the store's own rule still brings it
  // back for a write by the token, which no route makes today.
  const s = await serve({ token: TOKEN, board: [plain(1)], archive });
  const onPort = await s.restore([ID(6), ID(5)], s.byToken);
  assert.deepEqual([onPort.status, onPort.body], [403, { error: BOARD_TOKEN_ON_TCP.error }]);
  const onSocket = await viaSocket(s.socketPath, { method: 'POST', path: '/api/todos/archive/restore', headers: { 'Content-Type': 'application/json', ...s.byToken }, body: JSON.stringify({ ids: [ID(6), ID(5)] }) });
  assert.equal(onSocket.status, 404);
  assert.deepEqual(s.archived(), [ID(5), ID(6)]);
  const r = await s.todos.unarchive([ID(6), ID(5)], { by: MARKER_WRITER });
  assert.deepEqual(r.returned, [ID(6), ID(5)]);
  assert.deepEqual(s.onDisk().map(t => [t.id, t.bundle]), [[ID(1), undefined], [ID(6), true], [ID(5), undefined]]);
  assert.deepEqual(s.archived(), []);
  assert.equal(MARKED_BACK_SAYS, "This item is marked for agents, so only a write with the board's write token can bring it back");
});

test('markedBackRefusal and the store: no word on who it is by is the strict side', async () => {
  for (const by of NOT_TOKEN) {
    assert.equal(markedBackRefusal([plain(5), marked(6)], by), `${MARKED_BACK_SAYS} (item ${JSON.stringify(ID(6))})`, String(by));
    assert.equal(markedBackRefusal([plain(5), plain(6, { bundle: 'true' })], by), null, 'only literal true is the marker');
  }
  assert.equal(markedBackRefusal([marked(6)], 'token'), null);
  assert.equal(markedBackRefusal(null, 'device'), null);
  const s = await serve({ token: TOKEN, board: [plain(1)], archive: [marked(6, { lane: 'done', doneAt: '2026-11-01T00:00:00.000Z' })] });
  await assert.rejects(() => s.todos.unarchive([ID(6)]), { message: `${MARKED_BACK_SAYS} (item ${JSON.stringify(ID(6))})` });
  await assert.rejects(() => s.todos.unarchive([ID(6)], { by: 'device' }), /only a write with the board's write token/);
  assert.equal((await s.todos.unarchive([ID(6)], { by: 'token' })).todos.length, 2);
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
