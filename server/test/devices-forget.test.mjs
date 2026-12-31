// Revoked device rows: left out of the lists by default, and taken out of devices.json on
// an explicit command (board f590c8c1). Every device and name here is invented, every
// file is in a temp folder, and bin/chat-pair runs only against a socket of the test's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { shortTmp } from './helpers/temp.mjs';
import { fileURLToPath } from 'node:url';
import { createDeviceStore, PAIR_COOKIE_NAME, FORGET_MAX } from '../lib/chat-devices.mjs';
import { createAdminRouter } from '../lib/chat-routes.mjs';
import { chatEventLine, ALERTED_KINDS } from '../lib/chat-events.mjs';

const BIN = fileURLToPath(new URL('../../bin/chat-pair', import.meta.url));
const T0 = 1794380000000;
const DAY = 864e5;

async function world({ closed = () => null } = {}) {
  const dir = await mkdtemp(join(shortTmp(), 'df-'));
  const w = { dir, path: join(dir, 'devices.json'), t: T0, events: [], saves: 0 };
  w.store = createDeviceStore({ path: w.path, now: () => w.t, onEvent: e => w.events.push(e), closed, onSaved: () => { w.saves++; } });
  await w.store.load();
  w.pair = async name => {
    const s = await w.store.start(name);
    assert.equal(s.ok, true, s.error);
    assert.equal((await w.store.approve(s.code)).ok, true);
    return (await w.store.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`)).device.id;
  };
  w.onFile = async () => JSON.parse(await readFile(w.path, 'utf8'));
  w.close = () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  return w;
}

test('the store takes out only the revoked rows asked for, tells each with its id and dates, and refuses the whole call over an active one', async () => {
  const w = await world();
  try {
    const a = await w.pair('iPad');
    const b = await w.pair('old phone');
    const c = await w.pair('old pad');
    w.t = T0 + DAY;
    await w.store.revoke(b, 'iPad');
    w.t = T0 + 2 * DAY;
    await w.store.revoke(c, 'iPad');
    w.events.length = 0;
    const saves = w.saves;
    // Nothing that is no list of ids.
    for (const bad of [null, undefined, 'x', {}, [], [''], [3], ['x'.repeat(65)], Array.from({ length: FORGET_MAX + 1 }, (_, i) => `id${i}`)]) {
      const r = await w.store.forgetRevoked(bad);
      assert.deepEqual([r.ok, r.status], [false, 400], JSON.stringify(bad)?.slice(0, 40));
    }
    // An active row among them: refused, nothing taken out, nothing told.
    const live = await w.store.forgetRevoked([b, a]);
    assert.deepEqual(live, { ok: false, status: 409, error: `${a} is not revoked: only revoked rows are removed (revoke it first, from a paired device's page)` });
    // Only ids that are no row: said, nothing written.
    const none = await w.store.forgetRevoked(['nobody', 'nobody']);
    assert.deepEqual(none, { ok: true, forgotten: [], kept: null, missing: ['nobody'] });
    assert.deepEqual([w.saves, w.events], [saves, []]);
    // One of the two revoked rows, and one unknown id.
    const one = await w.store.forgetRevoked([c, 'nobody']);
    assert.deepEqual(one, { ok: true, forgotten: [{ id: c, name: 'old pad', createdAt: T0, revokedAt: T0 + 2 * DAY }], kept: null, missing: ['nobody'] });
    assert.deepEqual((await w.onFile()).map(d => d.id), [a, b]);
    assert.equal(w.saves, saves + 1);
    assert.deepEqual(w.events, [
      { kind: 'device-forgotten', device: { id: c, name: 'old pad' }, createdAt: T0, revokedAt: T0 + 2 * DAY, by: 'chat-pair on this machine' },
      { kind: 'devices-forgotten', count: 1, names: ['old pad'], kept: null, by: 'chat-pair on this machine' }
    ]);
    // The active row is as it was: still paired, still listed.
    assert.equal(w.store.isActive(a), true);
    assert.deepEqual(w.store.list().map(d => [d.name, d.revokedAt]), [['iPad', null], ['old phone', T0 + DAY]]);
    // A new store reads the file as written.
    const again = createDeviceStore({ path: w.path, now: () => w.t });
    assert.equal(await again.load(), 2);
    assert.equal(again.fileState().state, 'read');
  } finally { await w.close(); }
});

test('the list is never left empty: when every row would go, the one revoked last stays; a failed write keeps every row; a closed store does nothing', async () => {
  const w = await world();
  try {
    const ids = [];
    for (const name of ['one', 'two', 'three']) ids.push(await w.pair(name));
    // Revoked in the order two, three, one: one is the last.
    for (const [i, at] of [[1, 1], [2, 2], [0, 3]]) { w.t = T0 + at * DAY; await w.store.revoke(ids[i], 'x'); }
    w.events.length = 0;
    const r = await w.store.forgetRevoked(ids);
    assert.deepEqual([r.forgotten.map(d => d.name), r.kept], [['two', 'three'], { id: ids[0], name: 'one' }]);
    assert.deepEqual((await w.onFile()).map(d => d.id), [ids[0]]);
    assert.equal(w.events.at(-1).kept, 'one');
    // The last row alone: kept, nothing written, nothing told.
    const saves = w.saves;
    w.events.length = 0;
    assert.deepEqual(await w.store.forgetRevoked([ids[0]]), { ok: true, forgotten: [], kept: { id: ids[0], name: 'one' }, missing: [] });
    assert.deepEqual([w.saves, w.events], [saves, []]);
  } finally { await w.close(); }

  // Two revoked at one moment: the later row stays. A row revoked at no time that can be
  // read (a hand edit) counts as revoked first.
  const v = await world();
  try {
    await writeFile(v.path, JSON.stringify([
      { id: 'aaaaaaaaaaaaaaaa', name: 'a', tokenSha256: 'x', revokedAt: T0 },
      { id: 'bbbbbbbbbbbbbbbb', name: 'b', tokenSha256: 'x', revokedAt: T0 },
      { id: 'cccccccccccccccc', name: 'c', tokenSha256: 'x', revokedAt: true }
    ]), { mode: 0o600 });
    await v.store.load();
    const r = await v.store.forgetRevoked(['cccccccccccccccc', 'bbbbbbbbbbbbbbbb', 'aaaaaaaaaaaaaaaa']);
    assert.deepEqual([r.forgotten.map(d => d.id), r.kept.id], [['aaaaaaaaaaaaaaaa', 'cccccccccccccccc'], 'bbbbbbbbbbbbbbbb']);
    assert.deepEqual(v.events.find(e => e.kind === 'device-forgotten' && e.device.name === 'c').revokedAt, true);
  } finally { await v.close(); }

  // A write that fails: an error, and every row still there; nothing told.
  const f = await world();
  try {
    const a = await f.pair('a');
    const b = await f.pair('b');
    await f.store.revoke(b, 'a');
    f.events.length = 0;
    await rm(f.dir, { recursive: true, force: true });
    await assert.rejects(f.store.forgetRevoked([b]), { code: 'ENOENT' });
    assert.deepEqual(f.store.list().map(d => d.id), [a, b]);
    assert.deepEqual(f.events, []);
  } finally { await f.close(); }

  // Closed (a pairing file lost or unreadable at the start): refused, as the rest is.
  let shut = 'pairing is closed: test';
  const c = await world({ closed: () => shut });
  try {
    shut = null;
    const a = await c.pair('a');
    await c.pair('b');
    await c.store.revoke(a, 'b');
    shut = 'pairing is closed: test';
    const before = await readFile(c.path, 'utf8');
    assert.deepEqual(await c.store.forgetRevoked([a]), { ok: false, status: 503, closed: true, error: 'pairing is closed: test' });
    assert.equal(await readFile(c.path, 'utf8'), before);
  } finally { await c.close(); }
});

test('the words: a log line per row with its whole id and dates, one alerted line per call, each one line whatever a name holds', () => {
  assert.ok(ALERTED_KINDS.includes('devices-forgotten'));
  assert.ok(!ALERTED_KINDS.includes('device-forgotten'), 'the rows are logged, the call is alerted');
  assert.equal(chatEventLine({ kind: 'device-forgotten', device: { id: '0123456789abcdef', name: 'old phone' }, createdAt: T0, revokedAt: T0 + DAY, by: 'chat-pair on this machine' }),
    `the revoked row of old phone (id 0123456789abcdef, paired ${new Date(T0).toISOString()}, revoked ${new Date(T0 + DAY).toISOString()}) was taken out of the device list (by chat-pair on this machine)`);
  assert.equal(chatEventLine({ kind: 'device-forgotten', device: { id: 'x', name: 'y' }, createdAt: null, revokedAt: true }), 'the revoked row of y (id x, paired ?, revoked ?) was taken out of the device list (by ?)');
  assert.equal(chatEventLine({ kind: 'devices-forgotten', count: 2, names: ['old phone', 'old pad'], kept: null, by: 'chat-pair on this machine' }),
    '2 revoked device rows (old phone, old pad) were taken out of the chat\'s device list (by chat-pair on this machine); they granted nothing any more, and the service log keeps each one\'s id and dates');
  assert.equal(chatEventLine({ kind: 'devices-forgotten', count: 1, names: ['a'], kept: 'b', by: 'x' }),
    '1 revoked device row (a) was taken out of the chat\'s device list (by x); it granted nothing any more, and the service log keeps its id and dates. The row of b stays: the list is never left empty');
  const many = Array.from({ length: 12 }, (_, i) => `d${i}`);
  assert.match(chatEventLine({ kind: 'devices-forgotten', count: 12, names: many, by: 'x' }), /^12 revoked device rows \(d0, d1, d2, d3, d4, d5, d6, d7, d8, d9, and 2 more\) were taken out/);
  const LF = String.fromCodePoint(0x0a);
  for (const kind of ['device-forgotten', 'devices-forgotten']) {
    const line = chatEventLine({ kind, device: { id: `a${LF}b`, name: `n${LF}chat: forged` }, names: [`n${LF}chat: forged`], kept: `k${LF}x`, by: `b${LF}y`, count: 1 });
    assert.ok(!line.includes(LF), kind);
  }
});

// ---- bin/chat-pair ----

async function admin(t, w) {
  const sock = join(w.dir, 'a.sock');
  const router = createAdminRouter({ devices: w.store, onEvent: e => w.events.push(e) });
  const srv = createServer((req, res) => router(req, res));
  await new Promise(r => srv.listen(sock, r));
  t.after(() => new Promise(r => { srv.closeAllConnections(); srv.close(r); }));
  return args => new Promise(resolve => {
    const child = spawn(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, HOME: w.dir, JARVIS_OS_ADMIN_SOCKET: sock }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', c => { out += c; });
    child.stderr.on('data', c => { err += c; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 10e3);
    child.on('exit', code => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

test('bin/chat-pair --devices leaves revoked rows out and counts them; --all lists them; forget-revoked takes them out, all or by age', async t => {
  const w = await world();
  try {
    const run = await admin(t, w);
    const a = await w.pair('iPad');
    const b = await w.pair('old phone');
    const c = await w.pair('old pad');
    // The tool reads the real clock for an age: revoked 40 and 5 days before now.
    const NOW = Date.now();
    const old = NOW - 40 * DAY, recent = NOW - 5 * DAY;
    w.t = old;
    await w.store.revoke(b, 'iPad');
    w.t = recent;
    await w.store.revoke(c, 'iPad');
    let r = await run(['--devices']);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.out.split('\n'), [
      `${a}  iPad  paired ${new Date(T0).toISOString()}  seen ${new Date(T0).toISOString()}`,
      '2 revoked rows not shown: --devices --all lists them, forget-revoked takes them out',
      ''
    ]);
    r = await run(['--devices', '--all']);
    assert.match(r.out, new RegExp(`^${b}  old phone  \\(revoked ${new Date(old).toISOString()}\\)  paired `, 'm'));
    assert.match(r.out, new RegExp(`^${c}  old pad  \\(revoked ${new Date(recent).toISOString()}\\)  paired `, 'm'));
    assert.ok(!r.out.includes('not shown'));
    for (const bad of [['--devices', '--al'], ['--devices', '--all', 'x'], ['forget-revoked', 'x'], ['forget-revoked', '--older-than'], ['forget-revoked', '--older-than', '-1'], ['forget-revoked', '--older-than', '1e3'], ['forget-revoked', '--older-than', '3651'], ['forget-revoked', '--older-than', '2', 'x']]) {
      const u = await run(bad);
      assert.deepEqual([u.code, u.out], [2, ''], bad.join(' '));
      assert.match(u.err, /^usage: chat-pair (--devices \[--all\]|forget-revoked \[--older-than <days>\])\n$/, bad.join(' '));
    }
    // By age: 30 days takes the row revoked 40 days ago, not the one revoked 5 days ago.
    r = await run(['forget-revoked', '--older-than', '30']);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, `1 revoked row revoked at least 30 days ago:\n  ${b}  old phone  (revoked ${new Date(old).toISOString()})  paired ${new Date(T0).toISOString()}  seen ${new Date(T0).toISOString()}\ntaken out: "old phone" (id ${b})\nThe alert went to the feed; the service log keeps each id and its dates.\n`);
    assert.deepEqual((await w.onFile()).map(d => d.id), [a, c]);
    r = await run(['forget-revoked', '--older-than', '30']);
    assert.deepEqual([r.code, r.out], [0, 'no revoked rows revoked at least 30 days ago to take out\n']);
    r = await run(['forget-revoked', '--older-than', '1']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /^1 revoked row revoked at least 1 day ago:\n/);
    assert.match(r.out, new RegExp(`taken out: "old pad" \\(id ${c}\\)\\n`));
    assert.deepEqual((await w.onFile()).map(d => d.id), [a]);
    r = await run(['--devices']);
    assert.ok(!r.out.includes('not shown'));
    assert.deepEqual(w.events.filter(e => e.kind === 'devices-forgotten').map(e => e.names), [['old phone'], ['old pad']]);
    // Every row revoked: said before, and the last one stays.
    await w.store.revoke(a, 'x');
    r = await run(['--devices']);
    assert.equal(r.out, 'no active devices\n1 revoked row not shown: --devices --all lists it, forget-revoked takes it out\n');
    r = await run(['forget-revoked']);
    assert.match(r.out, /Every row is revoked, so the one revoked last stays: the list is never left empty\.\n/);
    assert.match(r.out, new RegExp(`kept: "iPad" \\(id ${a}\\), so the list is not empty\\nnothing was taken out\\n$`));
    assert.equal((await w.onFile()).length, 1);
  } finally { await w.close(); }
});

test('bin/chat-pair forget-revoked: refused without a TTY on the live socket, and refused with the closed words on a closed server', async t => {
  const home = await mkdtemp(join(shortTmp(), 'cp-'));
  try {
    const state = join(home, '.local', 'state', 'jarvis-os');
    await mkdir(state, { recursive: true });
    const live = join(state, 'admin.sock');
    await writeFile(live, '');
    for (const sock of [undefined, live]) {
      for (const args of [['forget-revoked'], ['forget-revoked', '--older-than', '30']]) {
        const r = spawnSync(process.execPath, [BIN, ...args], { input: '', encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, ...(sock ? { JARVIS_OS_ADMIN_SOCKET: sock } : {}) } });
        assert.deepEqual([r.status, r.stderr.trim()], [2, 'chat-pair forget-revoked runs only at a terminal (an interactive TTY) on the live server: Jeff types it himself, never a script or an agent'], `${sock} ${args.join(' ')}`);
      }
    }
  } finally { await rm(home, { recursive: true, force: true }); }

  let shut = null;
  const w = await world({ closed: () => shut });
  try {
    const run = await admin(t, w);
    const a = await w.pair('a');
    await w.pair('b');
    await w.store.revoke(a, 'b');
    shut = 'pairing is closed on this server: test';
    const r = await run(['forget-revoked']);
    assert.deepEqual([r.code, r.err], [1, 'pairing is closed on this server: test\n']);
    assert.deepEqual(w.events.filter(e => e.kind === 'machine-refused').map(e => e.what), ['closed']);
    assert.equal((await w.onFile()).length, 2);
  } finally { await w.close(); }
});
