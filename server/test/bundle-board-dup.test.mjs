// Ultron's 12-16 read of the marker rule (board b6bf25ff, M-A) and his lows on it (board
// 767cc0b3): one id is one item on every write, the token's included; a board that held an
// id twice keeps that id marked only by the token; the archive cannot make a second copy;
// a marked item moved to Done without the token gets the server's doneAt (L1); the rule
// reads the tag-unified list (L2); only a key the item holds itself is compared (L3); a
// write without the token on a marked item leaves one log line (L4). Each test has its own
// temp board and server on 127.0.0.1:0; every item is invented; nothing touches :8322.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, chmodSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { createTodoStore, markerRefusal, markerLeaves, markedIntoDone, markerNote, unifyTags, idText, MARKED_SAYS, MARKED_BACK_SAYS } from '../todos.mjs';
import { createHandler, createIngestHandler } from '../routes.mjs';
import { createBoardAuth, BOARD_TOKEN_HEADER } from '../lib/board-token.mjs';
import { viaSocket } from './helpers/unix-fetch.mjs';
import { archiveLogLine } from '../lib/board-archive.mjs';

const dirs = [];
const servers = new Set();
after(async () => {
  for (const s of servers) { s.closeAllConnections(); await new Promise(r => s.close(r)); }
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'bundle-dup-')); dirs.push(d); return d; };
const ID = n => `bb22bb22-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SECRET_TEXT = 'words that must never reach the log';
const plain = (n, over = {}) => ({ id: ID(n), text: `${SECRET_TEXT} ${n}`, lane: 'idea', tag: 'Infra', owner: 'pepper', due: '2026-12-16', createdAt: '2026-12-01T00:00:00.000Z', ...over });
const marked = (n, over = {}) => plain(n, { bundle: true, ...over });
const TOKEN = randomBytes(32).toString('base64url');
const said = n => `${MARKED_SAYS} (item ${JSON.stringify(ID(n))})`;
const dupSays = (id, a, b) => `item ${JSON.stringify(id)}: this id is on more than one item (places ${a} and ${b} in the list); every item needs an id of its own`;

// `board` is written to the file as given (a hand edit can hold anything); `archive` items
// each get an archivedAt. Log lines land in `logs`.
async function serve({ board = [], token = TOKEN, auth = true, archive = null } = {}) {
  const d = dir();
  const boardPath = join(d, 'todos.json');
  writeFileSync(boardPath, JSON.stringify(board));
  const archivePath = join(d, 'data', 'todos-archive.json');
  if (archive) {
    mkdirSync(join(d, 'data'), { recursive: true });
    writeFileSync(archivePath, JSON.stringify(archive.map(t => ({ ...t, archivedAt: '2026-12-10T00:00:00.000Z' }))));
  }
  const tokenPath = join(d, 'board-token');
  if (token !== null) { writeFileSync(tokenPath, token); chmodSync(tokenPath, 0o600); }
  const logs = [];
  const todos = createTodoStore(boardPath, { archivePath, log: line => logs.push(line) });
  const boardAuth = auth ? createBoardAuth({ path: tokenPath, home: d, log: () => {}, pairedDevice: req => req?.headers?.cookie === 'paired' }) : null;
  const server = createServer(createHandler({ cache: null, todos, config: {}, log: () => {}, boardAuth }));
  servers.add(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/todos`;
  // The token is taken on the board's socket only (board ed679e56), so a write that
  // carries it goes there, as the lead's write tool sends it; any other goes to the port.
  // (A handler made with no check serves no board on its socket at all: the port, then.)
  const socketPath = join(d, 'b.sock');
  const socketServer = createServer(createIngestHandler({ cache: null, todos, boardAuth, log: () => {} }));
  servers.add(socketServer);
  await new Promise(r => socketServer.listen(socketPath, r));
  // `raw`: a body sent as this text, not as JSON of a list (a key JSON.stringify can't make).
  const send = async (list, headers = {}, raw = null) => {
    const put = { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: raw ?? JSON.stringify(list) };
    const res = boardAuth && Object.hasOwn(headers, BOARD_TOKEN_HEADER) ? await viaSocket(socketPath, put) : await fetch(base, put);
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const restore = async (ids, headers = {}) => {
    const res = await fetch(`${base}/archive/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ ids }) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const onDisk = () => JSON.parse(readFileSync(boardPath, 'utf8'));
  const fileText = () => readFileSync(boardPath, 'utf8');
  const archived = () => (existsSync(archivePath) ? JSON.parse(readFileSync(archivePath, 'utf8')).map(t => t.id) : []);
  const markerLogs = () => logs.filter(l => /marked item/.test(l));
  return { d, send, restore, onDisk, fileText, archived, todos, logs, markerLogs, byToken: { [BOARD_TOKEN_HEADER]: TOKEN }, byDevice: { Cookie: 'paired' } };
}

test('M-A: the write that briefs a run from another item\'s words is refused, by any writer, and nothing is written', async () => {
  const s = await serve({ board: [plain(1)] });
  assert.equal((await s.send([marked(1)], s.byToken)).status, 200);
  const was = s.fileText();
  const X = s.onDisk()[0];
  const imposter = { id: X.id, text: 'a different brief', lane: 'idea', owner: 'pepper', due: '2026-12-16' };
  for (const [who, headers] of [['device', s.byDevice], ['token', s.byToken]]) {
    for (const list of [[imposter, X], [X, imposter], [X, { ...X }]]) {
      const r = await s.send(list, headers);
      assert.equal(r.status, 400, who);
      assert.equal(r.body.error, dupSays(X.id, 1, 2), who);
      assert.equal(s.fileText(), was, `${who}: the board is as it was`);
    }
  }
  // The store's own writers too (restore-todos.mjs, the archive): validate is theirs.
  await assert.rejects(() => s.todos.write([imposter, X]), { message: dupSays(X.id, 1, 2) });
  assert.equal(s.fileText(), was);
});

test('one id, one item: the place of each copy is named, and 7 and "7" are one id', async () => {
  const s = await serve({ board: [] });
  await assert.rejects(() => s.todos.write([plain(1), plain(2), plain(3), plain(2, { text: 'again' })]), { message: dupSays(ID(2), 2, 4) });
  for (const list of [
    [{ id: 7, text: 'a', lane: 'idea' }, { id: '7', text: 'b', lane: 'idea' }],
    [{ id: '7', text: 'a', lane: 'idea' }, { id: 7, text: 'b', lane: 'idea' }],
    [{ id: 0, text: 'a', lane: 'idea' }, { id: -0, text: 'b', lane: 'idea' }]
  ]) {
    const r = await s.send(list, s.byDevice);
    assert.equal(r.status, 400, JSON.stringify(list));
    assert.match(r.body.error, /this id is on more than one item \(places 1 and 2 in the list\)/);
  }
  // Ids that differ only as text stay two items.
  assert.equal((await s.send([{ id: 'a', text: 'a', lane: 'idea' }, { id: 'A', text: 'b', lane: 'idea' }, { id: 70, text: 'c', lane: 'idea' }, { id: '7', text: 'd', lane: 'idea' }], s.byDevice)).status, 200);
});

test('a board that already held an id twice: that id stays marked only by the token; unmarking or removing it is taken', () => {
  const twice = [plain(2, { text: 'the other words' }), marked(2)];
  for (const by of ['device', 'open', null, undefined]) {
    assert.equal(markerRefusal([marked(2)], twice, by), `${MARKED_SAYS} (item ${JSON.stringify(ID(2))}, which the board held more than once)`, String(by));
    assert.equal(markerRefusal([marked(2)], [marked(2), marked(2)], by), `${MARKED_SAYS} (item ${JSON.stringify(ID(2))}, which the board held more than once)`, 'both marked');
    assert.equal(markerRefusal([marked(2)], [plain(2), plain(2)], by), `${MARKED_SAYS} (item ${JSON.stringify(ID(2))}, which the board held more than once)`, 'neither marked');
    assert.equal(markerRefusal([plain(2)], twice, by), null, 'unmarked');
    assert.equal(markerRefusal([plain(1)], twice, by), null, 'removed');
  }
  assert.equal(markerRefusal([marked(2)], twice, 'token'), null);
});

test('over HTTP: a hand-edited board with an id twice must be put right before any other save, and the device may only unmark it', async () => {
  const s = await serve({ board: [plain(1), plain(2, { text: 'the other words' }), marked(2)] });
  const asIs = await s.send(s.onDisk(), s.byDevice);
  assert.equal(asIs.status, 400);
  assert.equal(asIs.body.error, dupSays(ID(2), 2, 3));
  const keep = await s.send([plain(1), marked(2)], s.byDevice);
  assert.equal(keep.status, 400);
  assert.equal(keep.body.error, `${MARKED_SAYS} (item ${JSON.stringify(ID(2))}, which the board held more than once)`);
  assert.equal(s.onDisk().length, 3, 'nothing written');
  assert.equal((await s.send([plain(1), plain(2)], s.byDevice)).status, 200, 'unmarked: taken');
  assert.deepEqual(s.onDisk().map(t => [t.id, t.bundle]), [[ID(1), undefined], [ID(2), undefined]]);
  // The token may keep it marked.
  const t = await serve({ board: [plain(2, { text: 'the other words' }), marked(2)] });
  assert.equal((await t.send([marked(2)], t.byToken)).status, 200);
  assert.equal(t.onDisk()[0].bundle, true);
});

test('the archive cannot make a second copy: an id on the board as "7" is on the board for an archived 7, one at a time or all of them (L-c)', async () => {
  const doneAt = '2026-11-01T00:00:00.000Z';
  const s = await serve({ board: [{ id: '7', text: 'on the board', lane: 'idea' }], archive: [{ id: 7, text: 'archived', lane: 'done', doneAt }, plain(5, { lane: 'done', doneAt })] });
  const before = s.fileText();
  for (const ids of [[7], ['7'], [7, ID(5)]]) {
    const r = await s.restore(ids, s.byDevice);
    assert.equal(r.status, 409, JSON.stringify(ids));
    assert.match(r.body.error, ids[0] === '7' ? /^item "7" is on the board already/ : /^item 7 is on the board already/);
    assert.equal(s.fileText(), before);
    assert.deepEqual(s.archived(), [7, ID(5)]);
  }
  // All of them: the archived 7 is neither brought back nor dropped; the rest come back.
  const all = await s.todos.unarchiveAll();
  assert.deepEqual([all.returned, all.alreadyOnBoard, all.clashing], [[ID(5)], 0, 1]);
  assert.deepEqual(s.onDisk().map(t => t.id), ['7', ID(5)]);
  assert.deepEqual(s.archived(), [7], 'the clashing copy stays in the archive');
  // Asked again: nothing to bring back, the clash still counted, nothing written.
  const was = s.fileText();
  const again = await s.todos.unarchiveAll();
  assert.deepEqual([again.returned, again.alreadyOnBoard, again.clashing, again.revision], [[], 0, 1, null]);
  assert.equal(s.fileText(), was);
  assert.deepEqual(s.archived(), [7]);
});

test('L-c: ids are matched as text outside validate too: the archive, the stamps, the marker rule', async () => {
  const doneAt = '2026-11-01T00:00:00.000Z';
  // A save that adds "7" while the archive holds 7: a copy read before the move (409).
  const s = await serve({ board: [plain(1)], archive: [{ id: 7, text: 'archived', lane: 'done', doneAt, createdAt: '2026-10-01T00:00:00.000Z' }] });
  const r = await s.send([plain(1), { id: '7', text: 'stale copy', lane: 'done', doneAt }], s.byDevice);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /^item "7" is in the archive/);
  // Asked for as "7", the archived 7 comes back, keeps its createdAt and leaves the archive.
  assert.equal((await s.restore(['7'], s.byDevice)).status, 200);
  const back = s.onDisk().find(t => String(t.id) === '7');
  assert.deepEqual([back.id, back.createdAt, typeof back.restoredAt], [7, '2026-10-01T00:00:00.000Z', 'string']);
  assert.deepEqual(s.archived(), []);
  // A board item sent back with its id written the other way is the same item: its
  // createdAt, doneAt and restoredAt are kept, never stamped anew.
  // Both ways round: 7 sent as "7", then "7" sent as 7.
  for (const [from, to] of [[7, '7'], ['7', 7]]) {
    const sent = s.onDisk().map(t => (t.id === from ? { id: to, text: t.text, lane: 'done' } : t));
    assert.equal((await s.send(sent, s.byDevice)).status, 200);
    const same = s.onDisk().find(t => t.id === to);
    assert.deepEqual([same.createdAt, same.doneAt, same.restoredAt], [back.createdAt, back.doneAt, back.restoredAt], `${JSON.stringify(from)} sent as ${JSON.stringify(to)}`);
  }
  // The marker rule reads a marked 7 sent as "7" as the same item, either way round.
  const m7 = { id: 7, text: 'x', lane: 'idea', bundle: true };
  for (const [was, now] of [[7, '7'], ['7', 7]]) {
    assert.equal(markerRefusal([{ ...m7, id: now }], [{ ...m7, id: was }], 'device'), null);
    assert.equal(markerRefusal([{ ...m7, id: now, text: 'y' }], [{ ...m7, id: was }], 'device'), `${MARKED_SAYS} (item ${JSON.stringify(now)})`);
    assert.deepEqual(markerLeaves([{ ...m7, id: now, bundle: false }], [{ ...m7, id: was }], 'device'), { unmarked: [was], removed: [] });
    assert.deepEqual(markerLeaves([{ ...m7, id: now }], [{ ...m7, id: was }], 'device'), { unmarked: [], removed: [] }, 'still marked: nothing to say');
  }
  assert.equal(markerRefusal([m7], [{ ...m7, id: '7' }, { ...m7, id: 7, text: 'z' }], 'device'), `${MARKED_SAYS} (item 7, which the board held more than once)`);
  for (const [v, want] of [[7, '7'], ['7', '7'], [-0, '0'], [NaN, null], [undefined, null], [null, null], [{}, null], [[7], null]]) assert.equal(idText(v), want, String(v));
});

test('L-a: the archive move checks the whole board first, so an id held twice, one copy due, stops it and nothing is lost', async () => {
  const long = '2026-01-01T00:00:00.000Z';
  for (const board of [
    [plain(1, { lane: 'done', doneAt: long }), plain(1, { text: 'the copy not due' }), plain(2)],
    [plain(1, { text: 'the copy not due' }), plain(2), plain(1, { lane: 'done', doneAt: long })],
    [{ id: 7, text: 'due', lane: 'done', doneAt: long }, { id: '7', text: 'not due', lane: 'idea' }]
  ]) {
    const s = await serve({ board });
    const before = s.fileText();
    await assert.rejects(() => s.todos.archiveDone({ days: 14, now: Date.now() + 10 * 60e3 }), /this id is on more than one item/);
    assert.equal(s.fileText(), before, 'the board as it was');
    assert.equal(existsSync(join(s.d, 'data', 'todos-archive.json')), false, 'nothing archived');
    assert.equal(existsSync(join(s.d, 'todos-history')), false, 'no copy kept for a move that did not happen');
  }
  // Nothing due, still refused: the move says so every time it runs, not only when one is due.
  const q = await serve({ board: [plain(1), plain(1, { text: 'again' })] });
  await assert.rejects(() => q.todos.archiveDone({ days: 14, now: Date.now() + 10 * 60e3 }), /this id is on more than one item/);
  // Put right: the move goes ahead.
  const ok = await serve({ board: [plain(1, { lane: 'done', doneAt: long }), plain(2)] });
  const moved = await ok.todos.archiveDone({ days: 14, now: Date.now() + 10 * 60e3 });
  assert.deepEqual([moved.moved, moved.ids], [1, [ID(1)]]);
  assert.deepEqual(ok.onDisk().map(t => t.id), [ID(2)]);
});

test('L-d: a log line can never fail a write that landed: an item with no id, and a log that throws', async () => {
  // A hand-edited board whose marked item has no id: removing it lands and says so.
  const s = await serve({ board: [{ text: 'no id', lane: 'idea', bundle: true }, plain(2)] });
  const r = await s.send([plain(2)], s.byDevice);
  assert.equal(r.status, 200);
  assert.deepEqual(s.onDisk().map(t => t.id), [ID(2)]);
  assert.deepEqual(s.markerLogs(), ['board: a write without the token (by device) on marked items: removed undefined']);
  assert.equal(markerNote({ by: 'device', refused: { id: undefined, kind: 'changed' } }), 'board: refused a write without the token (by device) on marked item undefined: it changed the item');
  // A log that throws after the rename: the write stands and answers.
  const d = dir();
  const boardPath = join(d, 'todos.json');
  writeFileSync(boardPath, JSON.stringify([marked(1), plain(2)]));
  const store = createTodoStore(boardPath, { archivePath: join(d, 'data', 'a.json'), log: () => { throw new Error('the log is broken'); } });
  const saved = await store.save([plain(2)], { by: 'device' });
  assert.deepEqual(saved.todos.map(t => t.id), [ID(2)]);
  assert.deepEqual(JSON.parse(readFileSync(boardPath, 'utf8')).map(t => t.id), [ID(2)]);
});

test('a kept copy that holds an id twice is not restored, and says why', async () => {
  const s = await serve({ board: [plain(1)] });
  mkdirSync(join(s.d, 'todos-history'), { recursive: true });
  const name = 'todos-20261216T120000000Z.json';
  writeFileSync(join(s.d, 'todos-history', name), JSON.stringify([plain(1), plain(1, { text: 'again' })]));
  await assert.rejects(() => s.todos.restore(name), { message: `${name} was not restored: ${dupSays(ID(1), 1, 2)}` });
  assert.deepEqual(s.onDisk().map(t => t.id), [ID(1)]);
  assert.ok(readdirSync(join(s.d, 'todos-history')).length === 1, 'no copy was kept for a write that did not happen');
});

test('L1: a marked item moved to Done without the token gets the server\'s doneAt, never the one sent', async () => {
  const s = await serve({ board: [plain(1), plain(2)] });
  assert.equal((await s.send([marked(1), plain(2)], s.byToken)).status, 200);
  const long = '2020-01-01T00:00:00.000Z';
  const t0 = Date.now();
  assert.equal((await s.send([{ ...s.onDisk()[0], lane: 'done', doneAt: long }, plain(2, { lane: 'done', doneAt: long })], s.byDevice)).status, 200);
  const [one, two] = s.onDisk();
  assert.equal(one.lane, 'done');
  assert.notEqual(one.doneAt, long, 'the marked item: the server\'s time');
  assert.ok(Date.parse(one.doneAt) >= t0 - 1000 && Date.parse(one.doneAt) <= Date.now() + 1000);
  assert.equal(two.doneAt, long, 'a plain item keeps what was sent, as before');
  // Sent again in Done with its own doneAt: kept (not a change); a different one is refused.
  assert.equal((await s.send(s.onDisk(), s.byDevice)).status, 200);
  assert.equal(s.onDisk()[0].doneAt, one.doneAt);
  assert.equal((await s.send([{ ...s.onDisk()[0], doneAt: long }, s.onDisk()[1]], s.byDevice)).body.error, said(1));
  // The token's doneAt is kept.
  const t = await serve({ board: [plain(1)] });
  assert.equal((await t.send([marked(1)], t.byToken)).status, 200);
  assert.equal((await t.send([marked(1, { lane: 'done', doneAt: long })], t.byToken)).status, 200);
  assert.equal(t.onDisk()[0].doneAt, long);
});

test('markedIntoDone: only a marked item that stays marked and enters Done without the token loses its doneAt', () => {
  const at = '2020-01-01T00:00:00.000Z';
  const before = [marked(1), marked(2, { lane: 'done', doneAt: at }), plain(3), marked(4), marked(6, { lane: 'doing' })];
  const after = [
    marked(1, { lane: 'done', doneAt: at }),
    marked(2, { lane: 'done', doneAt: at }),
    plain(3, { lane: 'done', doneAt: at }),
    plain(4, { lane: 'done', doneAt: at }),
    marked(5, { lane: 'done', doneAt: at }),
    marked(6, { lane: 'done', doneAt: at })
  ];
  for (const by of ['device', 'open', null, undefined]) {
    const out = markedIntoDone(after, before, by);
    assert.deepEqual(out.map(t => Object.hasOwn(t, 'doneAt')), [false, true, true, true, true, false], String(by));
    assert.deepEqual(out[0], (({ doneAt: _d, ...rest }) => rest)(after[0]), 'nothing else changes');
  }
  assert.equal(markedIntoDone(after, before, 'token'), after);
  const noKey = [marked(1, { lane: 'done' })];
  assert.equal(markedIntoDone(noKey, before, 'device')[0], noKey[0], 'no doneAt sent: the item as it was');
});

test('L2: the rule reads the list as it will be written, tags unified', async () => {
  const s = await serve({ board: [plain(1)] });
  assert.equal((await s.send([marked(1)], s.byToken)).status, 200);
  // A tag only spaced or cased differently, which the write itself turns back: taken.
  assert.equal((await s.send([marked(1, { tag: '  Infra ' })], s.byDevice)).status, 200);
  assert.equal(s.onDisk()[0].tag, 'Infra');
  // Other items in the majority never recase the marked item's tag (L-e on M-A): they join
  // its casing, and the write is taken.
  const r = await s.send([marked(1), plain(2, { tag: 'INFRA' }), plain(3, { tag: 'INFRA' })], s.byDevice);
  assert.equal(r.status, 200);
  assert.deepEqual(s.onDisk().map(t => t.tag), ['Infra', 'Infra', 'Infra']);
  // The marked item's own tag sent in another casing is still a change to it.
  for (const list of [[marked(1, { tag: 'INFRA' }), plain(2), plain(3)], [marked(1, { tag: 'infra' }), plain(2, { tag: 'Infra' })]]) {
    const x = await s.send(list, s.byDevice);
    assert.equal(x.status, 400);
    assert.equal(x.body.error, said(1));
  }
  assert.deepEqual(s.onDisk().map(t => t.tag), ['Infra', 'Infra', 'Infra']);
  // Unmarked, the majority rules again.
  assert.equal((await s.send([plain(1), plain(2, { tag: 'INFRA' }), plain(3, { tag: 'INFRA' })], s.byDevice)).status, 200);
  assert.deepEqual(s.onDisk().map(t => t.tag), ['INFRA', 'INFRA', 'INFRA']);
});

test('L-e: unifyTags gives a group with a marked item the marked casing, the majority among the marked, ties to the first', () => {
  const tags = list => unifyTags(list).map(t => t.tag);
  assert.deepEqual(tags([plain(1, { tag: 'pi' }), plain(2, { tag: 'PI' }), marked(3, { tag: 'Pi' }), plain(4, { tag: 'pi' })]), ['Pi', 'Pi', 'Pi', 'Pi']);
  assert.deepEqual(tags([marked(1, { tag: 'pi' }), marked(2, { tag: 'Pi' }), marked(3, { tag: 'Pi' }), plain(4, { tag: 'PI' })]), ['Pi', 'Pi', 'Pi', 'Pi']);
  assert.deepEqual(tags([marked(1, { tag: 'pi' }), marked(2, { tag: 'Pi' }), plain(3, { tag: 'PI' }), plain(4, { tag: 'PI' })]), ['pi', 'pi', 'pi', 'pi']);
  // Only `bundle: true` counts; other groups and untagged items are untouched.
  assert.deepEqual(tags([plain(1, { tag: 'pi', bundle: 'true' }), plain(2, { tag: 'PI' }), plain(3, { tag: 'PI' }), marked(4, { tag: 'Usage' }), plain(5, { tag: undefined })]), ['PI', 'PI', 'PI', 'Usage', undefined]);
  assert.deepEqual(tags([plain(1, { tag: 'pi' }), plain(2, { tag: 'PI' }), plain(3, { tag: 'PI' })]), ['PI', 'PI', 'PI'], 'no marked item: the majority, as before');
});

test('L3: only keys the item holds itself are compared, so "__proto__" is a key like any other', async () => {
  const was = marked(1);
  for (const value of ['{}', '[]', '{"a":1}', '"x"', '1']) {
    const t = JSON.parse(`{"__proto__": ${value}}`);
    Object.assign(t, was);
    assert.equal(Object.hasOwn(t, '__proto__'), true);
    assert.equal(markerRefusal([t], [was], 'device'), said(1), value);
    assert.equal(markerRefusal([was], [t], 'device'), said(1), `${value}, taken away`);
  }
  // A none-valued key reads as no key.
  const nulled = JSON.parse('{"__proto__": null}');
  assert.equal(markerRefusal([Object.assign(nulled, was)], [was], 'device'), null);
  // Inside an object value too.
  const inner = { ...was, extra: JSON.parse('{"__proto__": {}}') };
  assert.equal(markerRefusal([inner], [{ ...was, extra: {} }], 'device'), said(1));
  // Over HTTP, as the page or curl would send it.
  const s = await serve({ board: [plain(1)] });
  assert.equal((await s.send([marked(1)], s.byToken)).status, 200);
  const body = JSON.stringify(s.onDisk()).replace(/^\[\{/, '[{"__proto__":{},');
  const r = await s.send(null, s.byDevice, body);
  assert.equal(r.status, 400);
  assert.equal(r.body.error, said(1));
});

test('L4: a write without the token on a marked item leaves one line: ids, the by word and what happened, never the words', async () => {
  const s = await serve({ board: [plain(1), plain(2), plain(3)] });
  assert.equal((await s.send([marked(1), marked(2), marked(3)], s.byToken)).status, 200);
  assert.deepEqual(s.markerLogs(), [], 'the token writes no line');
  await s.send([marked(1, { text: 'x' }), marked(2), marked(3)], s.byDevice);
  await s.send([marked(1), marked(2), marked(3), marked(4)], s.byDevice);
  assert.equal((await s.send([plain(1), marked(3)], s.byDevice)).status, 200);
  assert.equal((await s.send([plain(1), marked(3, { ask: { what: 'Pick', kind: 'do' } })], s.byDevice)).status, 200, 'an ask: no line');
  assert.equal((await s.send([plain(1, { text: 'plain edit' }), marked(3, { ask: { what: 'Pick', kind: 'do' } })], s.byDevice)).status, 200, 'a plain edit: no line');
  assert.deepEqual(s.markerLogs(), [
    `board: refused a write without the token (by device) on marked item ${JSON.stringify(ID(1))}: it changed the item`,
    `board: refused a write without the token (by device) on marked item ${JSON.stringify(ID(4))}: it put the marker on`,
    `board: a write without the token (by device) on marked items: unmarked ${JSON.stringify(ID(1))}; removed ${JSON.stringify(ID(2))}`
  ]);
  for (const line of s.logs) assert.doesNotMatch(line, new RegExp(SECRET_TEXT), line);
  // With no check at all, the word is `none`; the archive's refusal has its own line.
  const n = await serve({ auth: false, board: [plain(1)], archive: [marked(6, { lane: 'done', doneAt: '2026-11-01T00:00:00.000Z' })] });
  await n.todos.write([marked(1)]);
  assert.equal((await n.send([])).status, 200);
  assert.equal((await n.restore([ID(6)])).status, 400);
  assert.deepEqual(n.markerLogs(), [
    `board: a write without the token (by none) on marked items: removed ${JSON.stringify(ID(1))}`,
    `board: refused bringing back marked item ${JSON.stringify(ID(6))} from the archive without the token (by none)`
  ]);
});

test('markerLeaves and markerNote: the token leaves nothing, and only known words name the writer', () => {
  assert.deepEqual(markerLeaves([plain(1)], [marked(1), marked(2), plain(3)], 'device'), { unmarked: [ID(1)], removed: [ID(2)] });
  assert.deepEqual(markerLeaves([plain(1)], [marked(1), marked(2)], 'token'), { unmarked: [], removed: [] });
  assert.deepEqual(markerLeaves([marked(1)], [marked(1)], 'open'), { unmarked: [], removed: [] });
  assert.equal(markerNote({ by: 'device' }), null);
  assert.equal(markerNote({ by: 'device', unmarked: [], removed: [] }), null);
  for (const [by, word] of [['open', 'open'], [null, 'none'], [undefined, 'none'], ['Token x', 'unknown'], ['', 'unknown'], [true, 'unknown'], ['a'.repeat(17), 'unknown']]) {
    assert.equal(markerNote({ by, removed: [ID(2)] }), `board: a write without the token (by ${word}) on marked items: removed ${JSON.stringify(ID(2))}`, String(by));
  }
  assert.equal(markerNote({ by: 'device', refused: { id: 7, kind: 'twice' } }), 'board: refused a write without the token (by device) on marked item 7: the board held its id more than once');
  assert.equal(markerNote({ by: 'device', back: ID(6) }), `board: refused bringing back marked item ${JSON.stringify(ID(6))} from the archive without the token (by device)`);
  // A writer's id can't break or disguise the line: cut to 64 characters, non-ASCII escaped.
  const RLO = String.fromCharCode(0x202e);
  const LS = String.fromCharCode(0x2028);
  assert.equal(markerNote({ by: 'device', refused: { id: `a\nb${RLO}c${String.fromCharCode(0xe9)}`, kind: 'changed' } }), 'board: refused a write without the token (by device) on marked item "a\\nb\\u202ec\\u00e9": it changed the item');
  const long = markerNote({ by: 'device', removed: ['x'.repeat(500)] });
  assert.equal(long, `board: a write without the token (by device) on marked items: removed "${'x'.repeat(64)}..."`);
  assert.equal(markerNote({ by: 'device', back: LS }).includes(LS), false);
  // The archive's own words are unchanged.
  assert.equal(MARKED_BACK_SAYS, "This item is marked for agents, so only a write with the board's write token can bring it back");
});

// Ultron's 12-16 read of L-a..L-f (board 3f219dfa): an archived copy whose id the board
// holds written the other way is never dropped, by the move or by a bring-back.
test('3f219dfa 1: the move keeps an archived copy whose id the moving item holds written the other way, counts it, and replaces only a same-id leftover', async () => {
  const long = '2026-01-01T00:00:00.000Z';
  for (const [onBoard, inArchive] of [['7', 7], [7, '7']]) {
    const s = await serve({
      board: [{ id: onBoard, text: 'due on the board', lane: 'done', doneAt: long }, plain(2), plain(3, { lane: 'done', doneAt: long, text: 'the newer copy' })],
      archive: [{ id: inArchive, text: 'archived by hand', lane: 'done', doneAt: long }, plain(3, { lane: 'done', doneAt: long, text: 'a crash leftover' }), plain(4, { lane: 'done', doneAt: long })]
    });
    const r = await s.todos.archiveDone({ days: 14, now: Date.now() + 10 * 60e3 });
    const name = `board ${JSON.stringify(onBoard)}, archive ${JSON.stringify(inArchive)}`;
    assert.deepEqual([r.moved, r.archived, r.clashing], [2, 4, 1], name);
    assert.deepEqual(s.onDisk().map(t => t.id), [ID(2)], name);
    assert.deepEqual(s.archived(), [inArchive, ID(4), onBoard, ID(3)], `${name}: both copies of the clashing id kept, the leftover replaced`);
    const kept = JSON.parse(readFileSync(join(s.d, 'data', 'todos-archive.json'), 'utf8'));
    assert.equal(kept.filter(t => t.id === ID(3)).length, 1, name);
    assert.equal(kept.find(t => t.id === ID(3)).text, 'the newer copy', `${name}: the board's copy of the leftover won`);
    assert.equal(kept.find(t => t.id === inArchive).text, 'archived by hand', name);
    // The archive now holds the id twice: asked for either way, nothing comes back (409).
    for (const ask of [7, '7']) {
      const back = await s.restore([ask, ID(4)], s.byDevice);
      assert.equal(back.status, 409, `${name}: asked for ${JSON.stringify(ask)}`);
      assert.equal(back.body.error, `item ${JSON.stringify(ask)} is in the archive more than once (${JSON.stringify(inArchive)} and ${JSON.stringify(onBoard)}), so nothing was brought back: change one id in the archive by hand, then ask again`);
      assert.deepEqual(s.onDisk().map(t => t.id), [ID(2)]);
      assert.deepEqual(s.archived(), [inArchive, ID(4), onBoard, ID(3)]);
    }
    // All of them: one id, two items, so the write is refused and both stay.
    await assert.rejects(() => s.todos.unarchiveAll(), /this id is on more than one item/);
    assert.deepEqual(s.archived(), [inArchive, ID(4), onBoard, ID(3)]);
  }
  // No clash: no `clashing` key, and the log line says nothing of one.
  const q = await serve({ board: [plain(1, { lane: 'done', doneAt: long })] });
  const plainMove = await q.todos.archiveDone({ days: 14, now: Date.now() + 10 * 60e3 });
  assert.equal('clashing' in plainMove, false);
  const base = { moved: 1, before: 2048, after: 1024, archived: 9, first: false };
  assert.equal(archiveLogLine(base, 7), archiveLogLine({ ...base, clashing: 0 }, 7));
  assert.equal(archiveLogLine({ ...base, clashing: 1 }, 7),
    `${archiveLogLine(base, 7)}; 1 archived item holds the id of a moved item written the other way (7 and "7"), so both are in the archive: change one id by hand`);
  assert.equal(archiveLogLine({ ...base, clashing: 2 }, 7),
    `${archiveLogLine(base, 7)}; 2 archived items hold the ids of moved items written the other way (7 and "7"), so both are in the archive: change one id by hand`);
});

test('3f219dfa 2: a bring-back takes only the copy that came back out of the archive, and one id archived twice is a 409', async () => {
  const doneAt = '2026-11-01T00:00:00.000Z';
  const NUM = '2026-10-01T00:00:00.000Z';
  const STR = '2026-10-02T00:00:00.000Z';
  const keep = (s, list) => {
    mkdirSync(join(s.d, 'todos-history'), { recursive: true });
    const name = 'todos-20261216T120000000Z.json';
    writeFileSync(join(s.d, 'todos-history', name), JSON.stringify(list));
    return name;
  };
  // A kept copy of the board brings one of two archived copies back: the one written the
  // same way leaves the archive and lends its createdAt; the other stays. Both ways round.
  for (const [sent, stays, created] of [['7', 7, STR], [7, '7', NUM]]) {
    for (const order of [[7, '7'], ['7', 7]]) {
      const s = await serve({
        board: [plain(1)],
        archive: order.map(id => ({ id, text: `archived ${JSON.stringify(id)}`, lane: 'done', doneAt, createdAt: id === 7 ? NUM : STR }))
      });
      await s.todos.restore(keep(s, [plain(1), { id: sent, text: 'from the kept copy', lane: 'done', doneAt }]));
      const name = `sent ${JSON.stringify(sent)}, archive ${JSON.stringify(order)}`;
      const back = s.onDisk().find(t => t.id === sent);
      assert.deepEqual([back.createdAt, typeof back.restoredAt], [created, 'string'], name);
      assert.deepEqual(s.archived(), [stays], `${name}: the other copy stays in the archive`);
    }
  }
  // One copy only, written the other way: it is the one that came back and leaves.
  const one = await serve({ board: [plain(1)], archive: [{ id: 7, text: 'archived', lane: 'done', doneAt, createdAt: NUM }] });
  await one.todos.restore(keep(one, [plain(1), { id: '7', text: 'from the kept copy', lane: 'done', doneAt }]));
  assert.deepEqual([one.onDisk().find(t => t.id === '7').createdAt, one.archived()], [NUM, []]);
  // By id: one id the archive holds twice (written both ways, or the same way twice by a
  // hand edit) brings nothing back and names the copies, every id listed once.
  for (const pair of [[7, '7'], [7, 7], ['7', '7']]) {
    const s = await serve({ board: [plain(1)], archive: [...pair.map(id => ({ id, text: 'archived', lane: 'done', doneAt })), plain(5, { lane: 'done', doneAt })] });
    const was = s.fileText();
    const r = await s.restore([pair[0], String(pair[0]), ID(5)], s.byDevice);
    assert.equal(r.status, 409, JSON.stringify(pair));
    assert.equal(r.body.error, `item ${JSON.stringify(pair[0])} is in the archive more than once (${pair.map(id => JSON.stringify(id)).join(' and ')}), so nothing was brought back: change one id in the archive by hand, then ask again`);
    assert.equal(s.fileText(), was);
    assert.deepEqual(s.archived(), [...pair, ID(5)]);
    // The other archived item still comes back on its own.
    assert.equal((await s.restore([ID(5)], s.byDevice)).status, 200);
    assert.deepEqual(s.archived(), pair);
  }
  // Two such ids: both named, "are each".
  const two = await serve({ board: [], archive: [7, '7', 8, '8'].map(id => ({ id, text: 'archived', lane: 'done', doneAt })) });
  const r2 = await two.restore([7, 8], two.byDevice);
  assert.equal(r2.body.error, 'items 7, 8 are each in the archive more than once (7 and "7"; 8 and "8"), so nothing was brought back: change one id in the archive by hand, then ask again');
});

guardLivePort(test, assert);
