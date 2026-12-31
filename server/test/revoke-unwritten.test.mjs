// A revoke whose write fails (Ultron's 12-11 low on be51bdc, board 334dbd97): one Shortcut
// key's, from the page or `chat-pair shortcut-revoke`, and a device's. Each holds for the
// run, is alerted as unwritten, answers a 507 that says so (never "internal error"), and a
// revoke of it again tries the write again instead of answering "no such ...", which read
// as done. Real stores in a short temp folder, its writes shut by its mode; real servers
// on a loopback port and a socket; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { shortTmp } from './helpers/temp.mjs';
import { fileURLToPath } from 'node:url';
import { createChatStore } from '../lib/chat-store.mjs';
import { createDeviceStore, cookieHeader, COOKIE_NAME, PAIR_COOKIE_NAME, revokeUnwrittenWords, REVOKE_AGAIN_WORDS } from '../lib/chat-devices.mjs';
import { createChatRoutes, createAdminRouter } from '../lib/chat-routes.mjs';
import { createShortcutKeys, keyUnwrittenWords, KEY_ID_SHAPED_WORDS, KEY_REVOKE_AGAIN_WORDS } from '../lib/shortcut-keys.mjs';
import { createShortcutRoutes, createShortcutAdminRouter } from '../lib/shortcut-routes.mjs';
import { chatEventLine, ALERTED_KINDS, createChatEventHandler, REPEAT_WORDS } from '../lib/chat-events.mjs';

const LOGIN = 'owner@example.com';
const AS_OWNER = { 'tailscale-user-login': LOGIN };
const T0 = Date.UTC(2026, 11, 11, 18);
const BIN = fileURLToPath(new URL('../../bin/chat-pair', import.meta.url));
const DENIED = { code: 'EACCES' };

const call = ({ socketPath, port, method = 'GET', path, headers = {}, body }) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const req = request({ ...(socketPath ? { socketPath } : { host: '127.0.0.1', port }), method, path, headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}), ...headers } }, res => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', c => { text += c; });
    res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { json = null; } resolve({ status: res.statusCode, json, text }); });
  });
  req.on('error', reject);
  if (data) req.write(data);
  req.end();
});

// The chat's devices, the keys and both routers, wired as server.mjs wires them: a
// device's revoke takes its keys (`swept` false when the device's own write failed).
async function setup(t) {
  // Short, for the admin socket's path (104 bytes at most).
  const dir = await mkdtemp(join(shortTmp(), 'rvu-'));
  t.after(async () => { await chmod(dir, 0o700).catch(() => {}); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const env = { dir, clock: { t: T0 }, seen: [], lines: [], devicesPath: join(dir, 'devices.json'), keysPath: join(dir, 'shortcut-keys.json') };
  const now = () => env.clock.t;
  const onEvent = e => env.seen.push(e);
  env.store = createChatStore({ dir: join(dir, 'chat'), now });
  await env.store.load();
  env.makeDevices = () => createDeviceStore({ path: env.devicesPath, now, readPause: async () => {}, onEvent: e => { onEvent(e); if (e?.kind === 'revoked') env.revoking = env.keys.revokeMadeBy(e.device.id, `the revoke of the device ${e.device.name}`, { swept: e.unwritten !== true }).catch(err => err); } });
  env.devices = env.makeDevices();
  await env.devices.load();
  env.makeKeys = () => createShortcutKeys({ path: env.keysPath, now, onEvent, log: l => env.lines.push(l) });
  env.keys = env.makeKeys();
  await env.keys.load();
  const socket = { status: () => ({ channelConnected: true, lastHeartbeatAt: null, helloAt: null }) };
  env.routes = () => {
    env.chat = createChatRoutes({ store: env.store, devices: env.devices, socket, config: { chat: { login: LOGIN } }, now, onEvent, log: () => {}, shortcutKeys: true });
    env.shortcuts = createShortcutRoutes({ keys: env.keys, devices: env.devices, store: env.store, events: null, socket, login: LOGIN, now, log: () => {}, onEvent, killed: () => false });
  };
  env.routes();
  // A restart of the page's server: both stores read again from their files, the routes
  // made again on them (the socket's routers keep the old stores: not used after one).
  env.restart = async () => {
    env.devices = env.makeDevices();
    await env.devices.load();
    env.keys = env.makeKeys();
    await env.keys.load();
    env.routes();
  };
  env.srv = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    return env.shortcuts.owns(path) ? env.shortcuts.handler(req, res) : env.chat.handler(req, res);
  });
  await new Promise(r => env.srv.listen(0, '127.0.0.1', r));
  env.port = env.srv.address().port;
  const admin = createShortcutAdminRouter({ keys: env.keys, killed: () => false, onEvent });
  const devAdmin = createAdminRouter({ devices: env.devices, onEvent });
  env.sock = join(dir, 'a.sock');
  env.admin = createServer((req, res) => (admin.owns(new URL(req.url, 'http://unix').pathname) ? admin.handler(req, res) : devAdmin(req, res)));
  await new Promise(r => env.admin.listen(env.sock, r));
  t.after(() => Promise.all([env.srv, env.admin].map(s => new Promise(r => { s.closeAllConnections(); s.close(r); }))));
  env.pairDevice = async name => {
    const s = await env.devices.start(name);
    assert.equal(s.ok, true, s.error);
    await env.devices.approve(s.code);
    const got = await env.devices.status(cookieHeader(PAIR_COOKIE_NAME, s.pairToken, 600));
    env.clock.t += 1000;
    return { id: got.device.id, headers: { ...AS_OWNER, cookie: `${COOKIE_NAME}=${got.token}` } };
  };
  env.key = async (name, byId = null) => {
    const made = await env.keys.mint(name, { by: 'the test', byId });
    const c = await env.keys.claim(made.code);
    assert.equal(c.ok, true, c.error);
    return { id: c.id, secret: c.key };
  };
  env.works = key => env.keys.authenticate(`Bearer ${key.secret}`) !== null;
  // The folder takes no write (rename into it, or a new file) until opened again.
  env.shut = () => chmod(dir, 0o500);
  env.open = () => chmod(dir, 0o700);
  env.chatPair = args => new Promise(resolve => execFile(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, HOME: dir, JARVIS_OS_ADMIN_SOCKET: env.sock } }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stdout, stderr })));
  env.onFile = async (file, id) => JSON.parse(await readFile(file, 'utf8')).find(r => r.id === id);
  return env;
}

test('one key\'s revoke from the page whose write fails: a 507 with the words, alerted as unwritten, the key dead for the run; a retry writes it', async t => {
  const env = await setup(t);
  const pad = await env.pairDevice('the pad');
  const key = await env.key('Phone', pad.id);
  const del = () => call({ port: env.port, method: 'DELETE', path: `/api/shortcut/keys/${key.id}`, headers: pad.headers });
  await env.shut();
  const r = await del();
  assert.deepEqual([r.status, r.json], [507, { error: keyUnwrittenWords(DENIED) }]);
  assert.equal(keyUnwrittenWords(DENIED), 'revoked for this run only; the keys file could not be written (EACCES), so the key works again after a JarvisOS restart: revoke it again to try the write once more');
  assert.equal(env.works(key), false, 'revoked for this run');
  assert.equal((await env.onFile(env.keysPath, key.id)).revokedAt, null, 'not on file');
  const told = env.seen.filter(e => e.kind === 'shortcut-revoked');
  assert.deepEqual(told, [{ kind: 'shortcut-revoked', key: { id: key.id, name: 'Phone' }, by: 'the pad', unwritten: true, swept: false }]);
  assert.ok(ALERTED_KINDS.includes('shortcut-revoked'));
  // Its maker is active: no start's sweep would take it, so the alert says to revoke it again.
  assert.equal(chatEventLine(told[0]), 'a Shortcut key was revoked: Phone (by the pad); the keys file could not be written, so this holds for this run only, and the key works again after a JarvisOS restart unless the revoke is made again');
  // Again while the folder is still shut: the write is tried again, not a 404.
  env.seen.length = 0;
  const again = await del();
  assert.deepEqual([again.status, again.json?.error], [507, keyUnwrittenWords(DENIED)]);
  // Failed again: logged, not alerted again (`repeat`, board 55d78cd7).
  assert.deepEqual(env.seen.map(e => [e.kind, e.unwritten, e.retried, e.repeat]), [['shortcut-revoked', true, true, true]]);
  // Once the folder takes writes: written, told once more, and then it is done (404).
  await env.open();
  env.seen.length = 0;
  const done = await del();
  assert.deepEqual([done.status, done.json], [200, { ok: true }]);
  assert.deepEqual(env.seen, [{ kind: 'shortcut-revoked', key: { id: key.id, name: 'Phone' }, by: 'the pad', retried: true }]);
  assert.equal(chatEventLine(env.seen[0]), 'a Shortcut key was revoked: Phone (by the pad); written to the keys file on a second try');
  assert.ok((await env.onFile(env.keysPath, key.id)).revokedAt > 0);
  assert.ok(env.lines.includes('shortcut: the keys file was written; 1 revoke that had held for this run only is on file now'));
  assert.equal((await del()).status, 404);
  // A restart keeps it revoked.
  const keys = env.makeKeys();
  await keys.load();
  assert.equal(keys.authenticate(`Bearer ${key.secret}`), null);
});

test('a revoke left unwritten is not retried forever: any later write of the keys file puts it on file, and a restart without one brings the key back', async t => {
  const env = await setup(t);
  const a = await env.key('Watch');
  const b = await env.key('Phone');
  await env.shut();
  const r = await env.keys.revoke('Watch', 'chat-pair on this machine');
  assert.deepEqual([r.ok, r.status, r.unwritten, r.key?.name], [false, 507, true, 'Watch']);
  // A restart now reads the file as it was: the key works again (what the words say).
  const before = env.makeKeys();
  await before.load();
  assert.notEqual(before.authenticate(`Bearer ${a.secret}`), null, 'holds for this run only');
  await env.open();
  // Another key's revoke writes the whole list: Watch's revoke lands with it, and is told
  // (board 70cb9658), by who made it; Phone's own revoke is told once, as itself.
  env.seen.length = 0;
  assert.equal((await env.keys.revoke('Phone', 'the pad')).ok, true);
  assert.ok((await env.onFile(env.keysPath, a.id)).revokedAt > 0);
  assert.deepEqual([env.works(a), env.works(b)], [false, false]);
  assert.deepEqual(env.seen, [
    { kind: 'shortcut-revoked', key: { id: a.id, name: 'Watch' }, by: 'chat-pair on this machine', landed: true },
    { kind: 'shortcut-revoked', key: { id: b.id, name: 'Phone' }, by: 'the pad' }
  ]);
  assert.equal(chatEventLine(env.seen[0]), 'a Shortcut key was revoked: Watch (by chat-pair on this machine); written to the keys file with a later change: the revoke that had held for this run only is on file now');
  // Nothing is held now: a revoke of it is the plain 404, and no write tells it again.
  assert.deepEqual(await env.keys.revoke('Watch', 'x'), { ok: false, status: 404, error: 'no such active Shortcut key' });
  // Two held keys of one name: the name is ambiguous, each id still tries its own write.
  // A key named like another's id (a row from before such names were refused at `mint`,
  // board 70cb9658, edited in by hand here): the id is matched first, held or working.
  const c = await env.key('Twin');
  const d = await env.key('Twin');
  const e = await env.key('Third');
  const rows = JSON.parse(await readFile(env.keysPath, 'utf8'));
  rows.find(r => r.id === e.id).name = c.id;
  await writeFile(env.keysPath, JSON.stringify(rows));
  env.keys = env.makeKeys();
  await env.keys.load();
  await env.shut();
  env.seen.length = 0;
  for (const k of [c, d, e]) assert.equal((await env.keys.revoke(k.id, 'x')).status, 507);
  assert.deepEqual(env.seen.map(ev => ev.key.id), [c.id, d.id, e.id], 'each id its own key, though e is named c\'s id');
  assert.deepEqual(await env.keys.revoke('Twin', 'x'), { ok: false, status: 409, error: 'more than one Shortcut key of that name waits for its revoke to be written; use its id' });
  env.seen.length = 0;
  assert.equal((await env.keys.revoke(c.id, 'x')).status, 507);
  assert.deepEqual(env.seen.map(ev => ev.key.id), [c.id], 'the key with that id, not the one named so');
  await env.open();
  assert.equal((await env.keys.revoke(d.id, 'x')).ok, true);
  assert.deepEqual([env.works(c), env.works(d), env.works(e)], [false, false, false]);
  for (const k of [c, e]) assert.ok((await env.onFile(env.keysPath, k.id)).revokedAt > 0, 'the one write took all three');
});

test('chat-pair shortcut-revoke prints the 507\'s words and exits 1; run again it writes', async t => {
  const env = await setup(t);
  const key = await env.key('Watch');
  await env.shut();
  const r = await env.chatPair(['shortcut-revoke', 'Watch']);
  assert.equal(r.code, 1, r.stderr);
  assert.equal(r.stderr.trim(), keyUnwrittenWords(DENIED));
  assert.equal(env.works(key), false);
  // Held: by its name again, the write is tried again (still shut), not "no such key".
  const again = await env.chatPair(['shortcut-revoke', 'Watch']);
  assert.equal(again.stderr.trim(), keyUnwrittenWords(DENIED));
  await env.open();
  const done = await env.chatPair(['shortcut-revoke', key.id]);
  assert.equal(done.code, 0, done.stderr);
  assert.equal(done.stdout.trim(), `revoked: the Shortcut key Watch (id ${key.id})`);
  const gone = await env.chatPair(['shortcut-revoke', 'Watch']);
  assert.deepEqual([gone.code, gone.stderr.trim()], [1, 'no such active Shortcut key']);
});

test('a new key may not be named like a key id, on the page or at the Mac; chat-pair\'s revoked line names the id it took', async t => {
  // Ultron's 12-11 low on 91a71c3 (board 70cb9658): ids are matched first, so a revoke by a
  // name that is another key's id took that other key, and nothing said which.
  const env = await setup(t);
  const pad = await env.pairDevice('the pad');
  const watch = await env.key('Watch');
  assert.equal(KEY_ID_SHAPED_WORDS, 'name must not look like a key id (16 letters or digits with no space); add a word to it');
  for (const name of [watch.id, watch.id.toUpperCase(), ` ${watch.id} `, '0123456789abcdef', 'abcdefghijklmnop']) {
    assert.deepEqual(await env.keys.mint(name, { by: 'x' }), { ok: false, status: 400, error: KEY_ID_SHAPED_WORDS }, name);
  }
  assert.equal(env.keys.waiting(), null, 'no code was made');
  // The page's route says the same.
  const page = await call({ port: env.port, method: 'POST', path: '/api/shortcut/keys', headers: pad.headers, body: { name: watch.id } });
  assert.deepEqual([page.status, page.json], [400, { error: KEY_ID_SHAPED_WORDS }]);
  // At the Mac: refused before anything is asked (no ask, no refusal of the socket's).
  env.seen.length = 0;
  const mac = await env.chatPair(['shortcut-code', watch.id]);
  assert.deepEqual([mac.code, mac.stderr.trim()], [1, KEY_ID_SHAPED_WORDS]);
  assert.deepEqual(env.seen, []);
  // Near misses pass: a space, one fewer or more, punctuation.
  for (const name of [`Watch ${watch.id.slice(0, 10)}`, '0123456789abcde', '0123456789abcdef0', '01234567-89abcdef']) {
    const r = await env.keys.mint(name, { by: 'x' });
    assert.equal(r.ok, true, `${name}: ${r.error}`);
  }
  // A key on file from before, named like Watch's id: chat-pair given that text revokes
  // Watch (the id first), and its line says so by the id.
  const old = await env.key('Old');
  const rows = JSON.parse(await readFile(env.keysPath, 'utf8'));
  rows.find(r => r.id === old.id).name = watch.id;
  await writeFile(env.keysPath, JSON.stringify(rows));
  await env.keys.load();
  const out = await env.chatPair(['shortcut-revoke', watch.id]);
  assert.deepEqual([out.code, out.stdout.trim()], [0, `revoked: the Shortcut key Watch (id ${watch.id})`]);
  assert.deepEqual([env.works(watch), env.works(old)], [false, true]);
});

test('a key the sweep or a device revoke left unwritten can be revoked again by hand, which writes it', async t => {
  const env = await setup(t);
  const key = await env.key('Pad key', 'a'.repeat(16));
  await env.shut();
  await assert.rejects(env.keys.revokeMakersGone(() => false, 'the sweep'), DENIED);
  assert.equal(env.works(key), false);
  await env.open();
  const r = await env.keys.revoke(key.id, 'chat-pair on this machine');
  assert.deepEqual([r.ok, r.key?.name], [true, 'Pad key']);
  assert.ok((await env.onFile(env.keysPath, key.id)).revokedAt > 0);
});

test('a device revoke whose write fails: a 507 with the words, alerted as unwritten, its streams and keys gone for the run; a retry writes it', async t => {
  const env = await setup(t);
  const phone = await env.pairDevice('the phone');
  const pad = await env.pairDevice('the pad');
  const padKey = await env.key('Pad key', pad.id);
  const del = () => call({ port: env.port, method: 'DELETE', path: `/api/devices/${pad.id}`, headers: phone.headers });
  await env.shut();
  env.seen.length = 0;
  const r = await del();
  assert.deepEqual([r.status, r.json], [507, { error: revokeUnwrittenWords(DENIED) }]);
  assert.equal(revokeUnwrittenWords(DENIED), 'revoked for this run only; the device list could not be written (EACCES), so the device is paired again after a JarvisOS restart: revoke it again to try the write once more');
  assert.equal(env.devices.isActive(pad.id), false, 'revoked for this run');
  assert.equal(env.devices.authenticate(pad.headers.cookie), null);
  assert.equal((await env.onFile(env.devicesPath, pad.id)).revokedAt, null, 'not on file');
  // Told (alerted), and the revoke's wiring ran: its keys go for the run, and since the
  // device is on file as active, their alert says no sweep will take them.
  await env.revoking;
  assert.deepEqual(env.seen.map(e => [e.kind, e.device?.name ?? e.key?.name, e.unwritten, e.swept]), [['revoked', 'the pad', true, undefined], ['shortcut-revoked', 'Pad key', true, false]]);
  assert.ok(ALERTED_KINDS.includes('revoked'));
  assert.equal(chatEventLine(env.seen[0]), 'a chat device was revoked: the pad; the device list could not be written, so this holds for this run only, and the device is paired again after a JarvisOS restart unless the revoke is made again');
  assert.equal(env.works(padKey), false);
  // A restart now: the pad is paired again (what the words say).
  const restarted = env.makeDevices();
  await restarted.load();
  assert.equal(restarted.isActive(pad.id), true);
  // Again while shut: tried again, not "no such device".
  env.seen.length = 0;
  const again = await del();
  assert.deepEqual([again.status, again.json?.error], [507, revokeUnwrittenWords(DENIED)]);
  assert.deepEqual(env.seen.filter(e => e.kind === 'revoked').map(e => [e.unwritten, e.repeat]), [[true, true]]);
  await env.open();
  env.seen.length = 0;
  const done = await del();
  assert.equal(done.status, 200, done.text);
  const told = env.seen.filter(e => e.kind === 'revoked');
  assert.deepEqual(told, [{ kind: 'revoked', device: { id: pad.id, name: 'the pad' }, by: 'the phone', retried: true }]);
  assert.equal(chatEventLine(told[0]), 'a chat device was revoked: the pad (written to the device list on a second try)');
  assert.ok((await env.onFile(env.devicesPath, pad.id)).revokedAt > 0);
  assert.equal((await del()).status, 404);
  const later = env.makeDevices();
  await later.load();
  assert.equal(later.isActive(pad.id), false);
});

test('a device revoke left unwritten lands with the next write of the device list', async t => {
  const env = await setup(t);
  const phone = await env.pairDevice('the phone');
  const pad = await env.pairDevice('the pad');
  await env.shut();
  const r = await env.devices.revoke(pad.id, 'the phone');
  assert.deepEqual([r.ok, r.status, r.unwritten, r.device], [false, 507, true, { id: pad.id, name: 'the pad' }]);
  await env.open();
  // Another write (the phone's approver mark) writes the whole list, and the revoke it
  // carried is told (board 70cb9658): its alert had said it held for this run only.
  env.seen.length = 0;
  assert.equal((await env.devices.setApprover(phone.id, true)).ok, true);
  assert.ok((await env.onFile(env.devicesPath, pad.id)).revokedAt > 0);
  const told = env.seen.filter(e => e.kind === 'revoked');
  assert.deepEqual(told, [{ kind: 'revoked', device: { id: pad.id, name: 'the pad' }, by: 'the phone', landed: true }]);
  assert.equal(chatEventLine(told[0]), 'a chat device was revoked: the pad (written to the device list with a later change: the revoke that had held for this run only is on file now)');
  assert.deepEqual(await env.devices.revoke(pad.id, 'the phone'), { ok: false, status: 404, error: 'no such device' });
  // Told once: the next write has nothing held.
  env.seen.length = 0;
  assert.equal((await env.devices.setApprover(phone.id, false)).ok, true);
  assert.deepEqual(env.seen.filter(e => e.kind === 'revoked'), []);
  // A held row that forget-revoked takes out is told by that call's own events, not as landed.
  const spare = await env.pairDevice('the spare');
  await env.shut();
  assert.equal((await env.devices.revoke(spare.id, 'the phone')).status, 507);
  await env.open();
  env.seen.length = 0;
  const gone = await env.devices.forgetRevoked([spare.id]);
  assert.deepEqual(gone.forgotten.map(d => d.id), [spare.id]);
  assert.deepEqual(env.seen.map(e => e.kind), ['device-forgotten', 'devices-forgotten']);
  assert.equal(env.devices.list().some(d => d.id === spare.id), false);
});

test('a held revoke is marked in the lists, and chat-pair says so (--devices without --all, shortcuts)', async t => {
  // Ultron's 12-11 low on 91a71c3 (board 70cb9658): after a reload the page had no way to
  // know a revoke held for this run only, so it could not offer to try the write again.
  const env = await setup(t);
  const phone = await env.pairDevice('the phone');
  const pad = await env.pairDevice('the pad');
  const watch = await env.key('Watch');
  const phoneKey = await env.key('Phone');
  assert.deepEqual(env.devices.list().map(d => d.unwritten), [false, false]);
  assert.deepEqual(env.keys.list().map(k => k.unwritten), [false, false]);
  await env.shut();
  assert.equal((await env.devices.revoke(pad.id, 'the phone')).status, 507);
  assert.equal((await env.keys.revoke(watch.id, 'chat-pair on this machine')).status, 507);
  assert.deepEqual(env.devices.list().map(d => [d.id, Boolean(d.revokedAt), d.unwritten]), [[phone.id, false, false], [pad.id, true, true]]);
  assert.deepEqual(env.keys.list().map(k => [k.id, Boolean(k.revokedAt), k.unwritten]), [[watch.id, true, true], [phoneKey.id, false, false]]);
  // The page's list (GET /api/devices) carries the mark too.
  const listed = await call({ port: env.port, path: '/api/devices', headers: phone.headers });
  assert.deepEqual(listed.json.devices.map(d => d.unwritten), [false, true]);
  const keys = await call({ port: env.port, path: '/api/shortcut/keys', headers: phone.headers });
  assert.deepEqual(keys.json.keys.map(k => k.unwritten), [true, false]);
  // chat-pair shortcuts says it on the key's line.
  const out = await env.chatPair(['shortcuts']);
  assert.equal(out.code, 0, out.stderr);
  const line = out.stdout.split('\n').find(l => l.startsWith(watch.id)) ?? '';
  assert.ok(line.includes('  (revoked for this run only: the keys file could not be written, so a JarvisOS restart brings the key back; chat-pair shortcut-revoke <its id> tries the write once more)  made '), line);
  // chat-pair --devices lists the held row without --all, and says it; a settled revoked
  // row stays out of it and is counted.
  const devs = await env.chatPair(['--devices']);
  assert.equal(devs.code, 0, devs.stderr);
  const held = devs.stdout.split('\n').find(l => l.startsWith(pad.id)) ?? '';
  assert.ok(held.includes(', for this run only: the device list could not be written, so a JarvisOS restart pairs it again; Revoke again on a paired device\'s page tries the write once more)'), devs.stdout);
  assert.ok(!devs.stdout.includes('not shown'), devs.stdout);
  // The write lands: the marks go.
  await env.open();
  assert.equal((await env.devices.setApprover(phone.id, true)).ok, true);
  assert.equal((await env.keys.revoke(phoneKey.id, 'x')).ok, true);
  assert.deepEqual(env.devices.list().map(d => d.unwritten), [false, false]);
  assert.deepEqual(env.keys.list().map(k => k.unwritten), [false, false]);
  const settled = await env.chatPair(['--devices']);
  assert.ok(!settled.stdout.includes(pad.id) && settled.stdout.includes('1 revoked row not shown'), settled.stdout);
  assert.match((await env.chatPair(['shortcuts'])).stdout, /Watch {2}\(revoked\) {2}made /);
});

test('Revoke again from a list loaded before a restart revokes nothing: a 409 that says why; it only tries a held revoke\'s write (board 55d78cd7)', async t => {
  // Ultron's 12-14 low on d2ed112: the restart read the files, where neither revoke ever
  // was, so the device and the key are active again; the page's stale Revoke again sent
  // the plain DELETE and revoked them in one tap, with no Confirm.
  const env = await setup(t);
  const phone = await env.pairDevice('the phone');
  const pad = await env.pairDevice('the pad');
  const key = await env.key('Watch', phone.id);
  const delDevice = (again, id = pad.id) => call({ port: env.port, method: 'DELETE', path: `/api/devices/${id}${again ? '?again=1' : ''}`, headers: phone.headers });
  const delKey = (again, id = key.id) => call({ port: env.port, method: 'DELETE', path: `/api/shortcut/keys/${id}${again ? '?again=1' : ''}`, headers: phone.headers });
  await env.shut();
  assert.equal((await delDevice(false)).status, 507);
  assert.equal((await delKey(false)).status, 507);
  await env.restart();
  assert.deepEqual([env.devices.isActive(pad.id), env.works(key)], [true, true], 'the restart brought both back');
  env.seen.length = 0;
  const d = await delDevice(true);
  assert.deepEqual([d.status, d.json], [409, { error: REVOKE_AGAIN_WORDS.paired }]);
  const k = await delKey(true);
  assert.deepEqual([k.status, k.json], [409, { error: KEY_REVOKE_AGAIN_WORDS.works }]);
  assert.deepEqual([env.devices.isActive(pad.id), env.works(key)], [true, true], 'nothing revoked');
  assert.notEqual(env.devices.authenticate(pad.headers.cookie), null);
  assert.deepEqual(env.seen.filter(e => e.kind === 'revoked' || e.kind === 'shortcut-revoked'), []);
  // A plain revoke (the list's Revoke, then Confirm) holds again; Revoke again then
  // tries the write: the 507 while the folder is shut, written once it opens.
  assert.equal((await delDevice(false)).status, 507);
  assert.equal((await delKey(false)).status, 507);
  assert.deepEqual([(await delDevice(true)).status, (await delKey(true)).status], [507, 507]);
  await env.open();
  env.seen.length = 0;
  assert.deepEqual([(await delDevice(true)).status, (await delKey(true)).status], [200, 200]);
  assert.deepEqual(env.seen.map(e => [e.kind, e.retried]), [['revoked', true], ['shortcut-revoked', true]]);
  assert.ok((await env.onFile(env.devicesPath, pad.id)).revokedAt > 0);
  assert.ok((await env.onFile(env.keysPath, key.id)).revokedAt > 0);
  // On file now: nothing to try again. An id that is no row: 404.
  const done = [await delDevice(true), await delKey(true)];
  assert.deepEqual(done.map(r => [r.status, r.json]), [[409, { error: REVOKE_AGAIN_WORDS.written }], [409, { error: KEY_REVOKE_AGAIN_WORDS.written }]]);
  assert.deepEqual([(await delDevice(true, '0'.repeat(16))).status, (await delKey(true, '0'.repeat(16))).status], [404, 404]);
  // A plain revoke of an active device is as it was (no mark, no 409).
  assert.deepEqual([(await delKey(false, (await env.key('Other', phone.id)).id)).status], [200]);
});

test('a held revoke tried again and failing again is logged, not alerted again; the revoke keeps who made it (board 55d78cd7)', async t => {
  // Ultron's 12-14 lows on d2ed112: each failed try again pushed an alert (uncapped), and
  // the `landed` alert named the last one who tried again, not who made the revoke.
  const env = await setup(t);
  const phone = await env.pairDevice('the phone');
  const spare = await env.pairDevice('the spare');
  const key = await env.key('Watch');
  await env.shut();
  env.seen.length = 0;
  assert.equal((await env.devices.revoke(spare.id, 'the phone')).status, 507);
  assert.equal((await env.keys.revoke(key.id, 'the phone')).status, 507);
  for (const by of ['the pad', 'the pad', 'chat-pair on this machine']) {
    assert.equal((await env.devices.revoke(spare.id, by, { again: true })).status, 507);
    assert.equal((await env.keys.revoke(key.id, by, { again: true })).status, 507);
  }
  // By name at the Mac (chat-pair shortcut-revoke Watch): the same.
  assert.equal((await env.keys.revoke('Watch', 'chat-pair on this machine')).status, 507);
  const told = env.seen.filter(e => e.kind === 'revoked' || e.kind === 'shortcut-revoked');
  assert.deepEqual(told.map(e => [e.kind, e.by, e.repeat === true]), [
    ['revoked', 'the phone', false], ['shortcut-revoked', 'the phone', false],
    ['revoked', 'the pad', true], ['shortcut-revoked', 'the pad', true],
    ['revoked', 'the pad', true], ['shortcut-revoked', 'the pad', true],
    ['revoked', 'chat-pair on this machine', true], ['shortcut-revoked', 'chat-pair on this machine', true],
    ['shortcut-revoked', 'chat-pair on this machine', true]
  ]);
  assert.equal(chatEventLine(told[2]), `a chat device was revoked: the spare; the device list could not be written, so this holds for this run only, and the device is paired again after a JarvisOS restart unless the revoke is made again; ${REPEAT_WORDS} by the pad`);
  assert.equal(chatEventLine(told[3]), `a Shortcut key was revoked: Watch (by the pad); the keys file could not be written, so this holds for this run only, and the key works again after a JarvisOS restart unless the revoke is made again; ${REPEAT_WORDS}`);
  assert.equal(REPEAT_WORDS, 'tried again and still not written (alerted at the first failure only)');
  // Through the handler server.mjs hands the stores: every one logged, the first of each pushed.
  const pushed = [];
  const logged = [];
  const handle = createChatEventHandler({ send: async m => { pushed.push(m); }, log: l => logged.push(l), logError: l => logged.push(`error ${l}`) });
  for (const e of told) await handle(e);
  assert.deepEqual(pushed, [chatEventLine(told[0]), chatEventLine(told[1])]);
  assert.deepEqual(logged, told.map(e => `chat: ${chatEventLine(e)}`));
  // Another write of each file lands both: told once each, by who made the revoke.
  await env.open();
  env.seen.length = 0;
  assert.equal((await env.devices.setApprover(phone.id, true)).ok, true);
  await env.key('Other');
  assert.deepEqual(env.seen.filter(e => e.landed === true).map(e => [e.kind, e.by]), [['revoked', 'the phone'], ['shortcut-revoked', 'the phone']]);
});

// server.mjs can't start in a test: the wiring is pinned in its source.
test('server.mjs tells the keys\' revoke whether the device\'s own revoke was written', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes("if (event?.kind === 'revoked') onDeviceRevoked?.(event.device, { deviceUnwritten: event.unwritten === true });"));
  assert.ok(src.includes("shortcutKeys.revokeMadeBy(device?.id, `the revoke of the device ${device?.name ?? '?'}`, { swept: !deviceUnwritten })"));
  const routes = await readFile(new URL('../lib/chat-routes.mjs', import.meta.url), 'utf8');
  assert.ok(routes.includes("if (done.ok || done.unwritten === true) closeStreams(dev[1], 'revoked');"));
});
