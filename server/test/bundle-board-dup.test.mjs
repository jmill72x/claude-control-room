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
import { createTodoStore, markerRefusal, markerLeaves, markedIntoDone, markerNote, MARKED_SAYS, MARKED_BACK_SAYS } from '../todos.mjs';
import { createHandler } from '../routes.mjs';
import { createBoardAuth, BOARD_TOKEN_HEADER } from '../lib/board-token.mjs';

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
  // `raw`: a body sent as this text, not as JSON of a list (a key JSON.stringify can't make).
  const send = async (list, headers = {}, raw = null) => {
    const res = await fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: raw ?? JSON.stringify(list) });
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

test('the archive cannot make a second copy: an id on the board as 7 refuses "7", one at a time or all of them, and nothing moves', async () => {
  const doneAt = '2026-11-01T00:00:00.000Z';
  const s = await serve({ board: [{ id: '7', text: 'on the board', lane: 'idea' }], archive: [{ id: 7, text: 'archived', lane: 'done', doneAt }, plain(5, { lane: 'done', doneAt })] });
  const before = s.fileText();
  for (const ids of [[7], [7, ID(5)]]) {
    const r = await s.restore(ids, s.byToken);
    assert.equal(r.status, 400, JSON.stringify(ids));
    assert.match(r.body.error, /^item 7: this id is on more than one item \(places 1 and 2 in the list\)/);
    assert.equal(s.fileText(), before);
    assert.deepEqual(s.archived(), [7, ID(5)]);
  }
  await assert.rejects(() => s.todos.unarchiveAll(), /this id is on more than one item/);
  assert.equal(s.fileText(), before);
  assert.deepEqual(s.archived(), [7, ID(5)], 'unarchive-all left the archive whole');
  // The same id asked twice is one item, as before; on the board already is its own 409.
  assert.equal((await s.restore([ID(5), ID(5)], s.byToken)).status, 200);
  assert.deepEqual(s.onDisk().map(t => t.id), ['7', ID(5)]);
  assert.deepEqual(s.archived(), [7]);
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
  // Other items that would recase the marked item's tag change it: refused.
  const r = await s.send([marked(1), plain(2, { tag: 'INFRA' }), plain(3, { tag: 'INFRA' })], s.byDevice);
  assert.equal(r.status, 400);
  assert.equal(r.body.error, said(1));
  assert.deepEqual(s.onDisk().map(t => t.tag), ['Infra']);
  assert.equal(markerRefusal([marked(1), plain(2, { tag: 'INFRA' }), plain(3, { tag: 'INFRA' })], [marked(1)], 'device'), null, 'markerRefusal alone reads what it is given');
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

guardLivePort(test, assert);
