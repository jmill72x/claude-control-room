// The dated copies of the two pairing files and the way back (lib/pair-copies.mjs, bin/pair-copies; board
// b623495a), with the real stores and the real guard over files in a temp folder, wired as server.mjs wires
// them. Every name here is invented, and nothing reaches the live server, its files or its state folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { chmod, cp, link, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { shortTmp } from './helpers/temp.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';
import { authenticator, enrol, ORIGIN } from './helpers/passkey.mjs';
import { createDeviceStore, isPairedApprover, COOKIE_NAME, DEVICE_COPY_FIELDS, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createStepUp, deviceEvent, PASSKEY_COPY_FIELDS } from '../lib/stepup.mjs';
import { createShortcutKeys, sweepAtStart } from '../lib/shortcut-keys.mjs';
import { createPairGuard, DEVICES_FILE, PASSKEYS_FILE, SEEN_FILE } from '../lib/pair-files.mjs';
import { createPairCopies, describe, listCopies, notKeptWords, putBack, readCopies, serverRunning, takenOffSince, BRING_BACK, COPIES_DIR, KEEP, START_OVER } from '../lib/pair-copies.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';

const TOOL = fileURLToPath(new URL('../../bin/pair-copies', import.meta.url));
const MIN = 60e3, DAY = 24 * 3600e3;
const quick = async () => {};
const turn = () => new Promise(r => setImmediate(r));
const mode = async p => (await stat(p)).mode & 0o777;
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const there = async p => { try { await stat(p); return true; } catch { return false; } };

async function world(t) {
  const root = await mkdtemp(join(shortTmp(), 'pc-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const w = { root, data: join(root, 'data'), state: join(root, 'state'), clock: { t: new Date(2026, 10, 2, 12).getTime() } };
  Object.assign(w, { dir: join(w.state, COPIES_DIR), note: join(w.state, SEEN_FILE), devices: join(w.data, DEVICES_FILE), keys: join(w.data, PASSKEYS_FILE) });
  await mkdir(w.data); await mkdir(w.state);
  w.where = { dir: w.dir, dataDir: w.data, notePath: w.note };
  w.copies = () => readCopies(w.dir);
  // `bin/pair-copies put-back n` with what is typed: what it said, and whether it did it.
  w.back = async (n, typed, running = async () => 'no', files = undefined) => {
    const said = [], asked = [];
    const done = await putBack({ ...w.where, n, running, say: l => said.push(l), ask: async q => { asked.push(q); return typeof typed === 'function' ? typed() : typed; }, now: () => w.clock.t, files });
    return { done, asked, text: said.join('\n') };
  };
  return w;
}
// One run of the server over those files.
async function boot(w, opts = {}) {
  const now = () => w.clock.t;
  const b = { logs: [], errors: [], pages: [], timers: [] };
  const guard = createPairGuard({ notePath: w.note, now, log: () => {}, logError: () => {}, page: async () => ({ sent: true }), setTimer: () => {}, pause: quick });
  const copies = createPairCopies({
    dir: w.dir, pair: () => ({ devices: devices.rows(), passkeys: stepUp.rows() }), problems: guard.problems, now,
    log: l => b.logs.push(l), logError: l => b.errors.push(l), page: async (words, title) => { b.pages.push([title, words]); }, setTimer: fn => b.timers.push(fn), ...opts
  });
  const stepUp = createStepUp({ path: w.keys, now, closed: guard.closed, onSaved: count => { guard.seen(PASSKEYS_FILE, count); copies.changed(); }, readPause: quick });
  const devices = createDeviceStore({ path: w.devices, now, closed: guard.closed, onSaved: () => { guard.seen(DEVICES_FILE); copies.changed(); }, readPause: quick,
    onEvent: e => { if (e.kind === 'revoked') copies.changed(); b.forgetting = deviceEvent(stepUp, e) ?? b.forgetting; } });
  await devices.load();
  const passkeys = await stepUp.load({ isApprover: id => isPairedApprover(devices.list(), id), devicesRead: devices.wasRead(), held: guard.held });
  b.verdict = await guard.judge({ [DEVICES_FILE]: devices.fileState(), [PASSKEYS_FILE]: { ...stepUp.fileState(), count: passkeys.count } });
  copies.changed();
  // Every write the stores queued, the note's and the copies' included.
  b.settle = async () => { await turn(); await b.forgetting; await stepUp.forget('nobody'); await devices.revoke('nobody'); await guard.seen(DEVICES_FILE); await copies.changed(); await copies.changed(); };
  b.pair = async (name, approver = false) => {
    w.clock.t += MIN;
    const s = await devices.start(name);
    assert.equal(s.ok, true, s.error);
    assert.equal((await devices.approve(s.code, { login: 'owner@example.test' })).ok, true);
    const r = await devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`);
    if (approver) await devices.setApprover(r.device.id, true);
    await b.settle();
    return { id: r.device.id, name, cookie: `${COOKIE_NAME}=${r.token}` };
  };
  b.faceId = async dev => { const a = await enrol(stepUp, devices, dev); await b.settle(); return a; };
  b.revoke = async dev => { w.clock.t += MIN; const r = await devices.revoke(dev.id, 'a test'); await b.settle(); return r; };
  Object.assign(b, { guard, stepUp, devices, copies });
  await b.settle();
  return b;
}
// Two devices, both approvers with Face ID: copy 1 the phone, 2 its passkey, 3 the tablet, 4 its passkey.
async function two(t) {
  const w = await world(t);
  const b = await boot(w);
  const phone = await b.pair('Ada phone', true);
  const key = await b.faceId(phone);
  const pad = await b.pair('Ada tablet', true);
  await b.faceId(pad);
  return { w, b, phone, pad, key };
}

// ---- keeping them ----

test('each real change of the pair makes one copy, both files in one; what only moves a time makes none', async t => {
  const w = await world(t);
  const b = await boot(w);
  assert.equal(await there(w.dir), false, 'nobody was ever paired: nothing to copy');
  const phone = await b.pair('Ada phone');
  assert.deepEqual((await w.copies()).map(describe), ['1 device, 0 with Face ID']);
  await b.devices.setApprover(phone.id, true); await b.settle();
  const auth = await b.faceId(phone);
  assert.deepEqual((await w.copies()).map(c => [c.n, c.state, c.passkeys.length]), [[3, 'whole', 1], [2, 'whole', 0], [1, 'whole', 0]]);

  // A last-seen time, a push subscription, the count mark and a passkey's counter: written to the files, no copy.
  w.clock.t += 2 * MIN;
  b.devices.authenticate(phone.cookie);
  await b.devices.setPush(phone.id, { endpoint: 'https://push.example.test/abc', keys: { p256dh: 'k', auth: 'a' } });
  await b.devices.setCounted(phone.id, true);
  const ch = b.stepUp.challenge(phone.id, 'x', ORIGIN);
  assert.equal((await b.stepUp.verifyAssertion(phone.id, 'x', auth.get({ challenge: ch.publicKey.challenge }), ORIGIN)).ok, true);
  await b.settle();
  const [row] = await json(w.devices);
  assert.deepEqual([row.lastSeenAt, row.push.endpoint, row.counted], [w.clock.t, 'https://push.example.test/abc', true], 'they are in the file');
  assert.equal((await json(w.keys))[0].signCount, 1);
  assert.equal((await w.copies()).length, 3);

  // A second device, then its revoke, which writes both files: one copy each, never one between the two writes.
  const pad = await b.pair('Ada tablet', true);
  await b.faceId(pad);
  const before = (await w.copies())[0].n;
  await b.revoke(pad);
  const [top] = await w.copies();
  assert.equal(top.n, before + 1);
  assert.deepEqual([describe(top), top.devices.map(d => Boolean(d.revokedAt)), top.passkeys.map(c => c.deviceId)], ['1 device, 1 with Face ID', [false, true], [phone.id]]);
  // And taking its row out.
  await b.devices.forgetRevoked([pad.id]); await b.settle();
  assert.deepEqual((await w.copies())[0].devices.map(d => d.id), [phone.id]);

  // A device that was never an approver, revoked: that alone is a change.
  const plain = await b.pair('Ada laptop');
  const paired = (await w.copies())[0].n;
  await b.revoke(plain);
  assert.deepEqual((({ n, devices }) => [n, devices.map(d => Boolean(d.revokedAt))])((await w.copies())[0]), [paired + 1, [false, true]]);

  // What a copy leaves out, and how it is kept.
  assert.ok((await json(w.devices))[0].push);
  for (const name of await readdir(w.dir)) {
    assert.ok(!/push|counted|login|lastSeen|confirmedBy/.test(await readFile(join(w.dir, name), 'utf8')), name);
    assert.equal(await mode(join(w.dir, name)), 0o600);
  }
  assert.equal(await mode(w.dir), 0o700);
  assert.ok((await readdir(w.dir)).every(name => /^pair-\d{6}\.json$/.test(name)), 'nothing half-written is left');
  assert.ok(b.logs.every(l => !/Ada/.test(l)) && b.logs.includes('pairing: copy 1 kept (1 device, 0 with Face ID)'));
});

test('a copy takes a fixed list of fields, and a field nobody put on the list stays out', async t => {
  assert.deepEqual(DEVICE_COPY_FIELDS, ['id', 'name', 'createdAt', 'tokenSha256', 'revokedAt', 'approver']);
  assert.deepEqual(PASSKEY_COPY_FIELDS, ['deviceId', 'credId', 'spki', 'rpId', 'signCount']);
  const { w } = await two(t);
  // Rows as a later build might write them, in the files and so in the stores' memory.
  const more = { secret: 'zq-secret', nested: { deep: 'zq-deep' } };
  for (const path of [w.devices, w.keys]) await writeFile(path, JSON.stringify((await json(path)).map(r => ({ ...r, ...more }))));
  await rm(w.dir, { recursive: true });
  const b = await boot(w);
  assert.equal((await json(w.devices))[0].secret, 'zq-secret', 'the stores keep what they do not know');
  const [top] = await w.copies();
  assert.deepEqual([top.state, top.devices.length, top.passkeys.length], ['whole', 2, 2]);
  const fields = [[DEVICE_COPY_FIELDS, top.devices, b.devices.rows()], [PASSKEY_COPY_FIELDS, top.passkeys, b.stepUp.rows()]];
  for (const [list, ...sets] of fields) for (const row of sets.flat()) assert.deepEqual(Object.keys(row), [...list]);
  // The same whatever the rows come from: the list holds where a copy is written.
  const c = createPairCopies({ dir: w.dir, pair: () => ({ devices: [{ id: 'a', tokenSha256: 'h', approver: true, ...more }], passkeys: [{ deviceId: 'a', credId: 'c', spki: 'k', rpId: 'x', ...more }] }), problems: () => [], log: () => {} });
  await c.changed();
  assert.equal((await w.copies()).length, 2);
  for (const name of await readdir(w.dir)) assert.ok(!/zq-|secret|nested/.test(await readFile(join(w.dir, name), 'utf8')), name);
});

test('a folder that will not sync: the copy that has its name is not added again, and no older one goes', async t => {
  const w = await world(t);
  let broken = false, syncs = 0;
  const b = await boot(w, { sync: async () => { syncs++; if (broken) throw Object.assign(new Error('no'), { code: 'EIO' }); } });
  const phone = await b.pair('Ada phone', true);
  await b.faceId(phone);
  assert.deepEqual((await w.copies()).map(c => c.n), [2, 1]);
  broken = true;
  await b.pair('Ada tablet');
  assert.deepEqual((await w.copies()).map(c => c.n), [3, 2, 1]);
  assert.deepEqual(b.errors, ['pairing: the pair could not be copied (EIO); tried again every 5 minutes']);
  // Many later writes, and the later tries; the disk does not read it back either.
  const third = join(w.dir, 'pair-000003.json'), text = await readFile(third, 'utf8');
  await writeFile(third, 'x');
  for (let i = 0; i < KEEP + 2; i++) { w.clock.t += 2 * MIN; b.devices.authenticate(phone.cookie); await b.settle(); }
  assert.deepEqual((await w.copies()).map(c => c.n), [3, 2, 1]);
  await writeFile(third, text);
  const before = syncs;
  b.timers.shift()(); await b.settle();
  assert.ok(syncs > before, 'tried again');
  assert.equal(b.logs.includes('pairing: the copies are kept again'), false, 'not called kept before it is');
  assert.deepEqual((await w.copies()).map(c => c.n), [3, 2, 1]);
  broken = false;
  b.timers.shift()(); await b.settle();
  assert.ok(b.logs.includes('pairing: the copies are kept again'));
  const done = syncs;
  w.clock.t += 2 * MIN; b.devices.authenticate(phone.cookie); await b.settle();
  assert.deepEqual([syncs, (await w.copies()).length], [done, 3], 'on disk now: nothing more to do');
});

test('the newest copy on disk is what counts: one that went is made again, and one this run wrote that does not read is not made twice', async t => {
  const { w, b, phone } = await two(t);
  const path = n => join(w.dir, `pair-${String(n).padStart(6, '0')}.json`);
  const seen = async () => { w.clock.t += 2 * MIN; b.devices.authenticate(phone.cookie); await b.settle(); return (await w.copies()).map(c => [c.n, c.state]); };
  const all = [[4, 'whole'], [3, 'whole'], [2, 'whole'], [1, 'whole']];
  assert.deepEqual(await seen(), all);
  await rm(path(4));
  assert.deepEqual(await seen(), all);
  await rm(w.dir, { recursive: true });
  assert.deepEqual(await seen(), [[1, 'whole']]);
  await writeFile(path(1), 'x');
  assert.deepEqual(await seen(), [[1, 'damaged']]);
  // The next real change makes one that reads.
  await b.devices.setApprover(phone.id, false); await b.settle();
  assert.deepEqual((await w.copies()).map(c => [c.n, c.state])[0], [2, 'whole']);
  // A newest one that does not read and is not this run's says nothing about the pair.
  await writeFile(path(7), 'x');
  assert.deepEqual((await seen()).slice(0, 2), [[8, 'whole'], [7, 'damaged']]);
});

test('a start keeps the pair it found if the newest copy is of another one, and only then', async t => {
  const { w } = await two(t);
  const n = (await w.copies())[0].n;
  await boot(w);
  assert.equal((await w.copies())[0].n, n, 'the same pair: no copy');
  const rows = await json(w.devices);
  await writeFile(w.devices, JSON.stringify(rows.map((d, i) => (i === 1 ? { ...d, revokedAt: w.clock.t, approver: false } : d))));
  await boot(w);
  const [top] = await w.copies();
  assert.deepEqual([top.n, describe(top)], [n + 1, '1 device, 1 with Face ID'], 'an edit by hand with the server stopped');
  // The first start with this, over files that were there before it.
  await rm(w.dir, { recursive: true });
  await boot(w);
  assert.deepEqual((await w.copies()).map(c => c.n), [1]);
});

test(`the newest ${KEEP} stay, numbered on, and a folder left open is closed`, async t => {
  const w = await world(t);
  const b = await boot(w);
  const dev = await b.pair('Ada phone');
  await chmod(w.dir, 0o755);
  await writeFile(join(w.dir, 'pair-000001.json.tmp-1-ab'), 'x');
  await writeFile(join(w.dir, 'notes.txt'), 'mine');
  for (let i = 0; i < KEEP + 3; i++) { await b.devices.setApprover(dev.id, i % 2 === 0); await b.settle(); }
  const ns = (await w.copies()).map(c => c.n);
  assert.deepEqual(ns, Array.from({ length: KEEP }, (_, i) => KEEP + 4 - i));
  assert.equal(await mode(w.dir), 0o700);
  assert.deepEqual((await readdir(w.dir)).filter(name => !/^pair-\d{6}\.json$/.test(name)), ['notes.txt'], 'only its own files are ever taken away');
});

test('a closed run keeps who was revoked, as a part that is never put back, and no number of them pushes out the newest whole copy', async t => {
  const { w, phone, pad } = await two(t);
  const whole = (await w.copies())[0].n;
  await rm(w.keys);
  let b = await boot(w);
  assert.equal(b.verdict.closed, true);
  assert.equal((await w.copies())[0].n, whole, 'closed, with the same devices: nothing to add');
  await b.revoke(pad);
  const [top] = await w.copies();
  assert.deepEqual([top.n, top.state, top.passkeys], [whole + 1, 'part', null]);
  assert.match(describe(top), /^1 device; kept while pairing was closed, without passkeys: it can't be put back$/);
  const r = await w.back(top.n, 'yes');
  assert.deepEqual([r.done, r.asked], [false, []]);
  // More of them than are kept, by hand.
  for (let i = 0; i < KEEP + 2; i++) {
    await b.devices.revoke('nobody');
    const rows = await json(w.devices);
    await writeFile(w.devices, JSON.stringify([...rows, { id: `x${i}`, tokenSha256: 'h', revokedAt: 1 }]));
    b = await boot(w);
  }
  const all = await w.copies();
  assert.deepEqual([all.length, all.filter(c => c.state === 'whole').map(c => c.n)], [KEEP + 1, [whole]]);
  // The stolen tablet was taken off in the closed run: the newest whole copy still has it, and says so.
  const asks = await w.back(whole, 'yes');
  assert.equal(asks.done, false);
  assert.match(asks.text, /this device would be paired again and could allow again: Ada tablet/);
  assert.doesNotMatch(asks.text, /paired again.*Ada phone/);
  assert.ok(phone.id);
});

test('nothing is kept before the start has judged the files, nor of a list that could not be read', async t => {
  const { w } = await two(t);
  const n = (await w.copies()).length;
  let problems = null;
  let devices = [{ id: 'a', tokenSha256: 'h' }];
  // A passkey of a device that is no paired approver (the moment between the two writes of a revoke) is never in a copy.
  const passkeys = [{ deviceId: 'a', credId: 'c', spki: 'k', rpId: 'x' }];
  const errors = [];
  const c = createPairCopies({ dir: w.dir, pair: () => ({ devices, passkeys }), problems: () => problems, log: () => {}, logError: l => errors.push(l) });
  await c.changed();
  assert.equal((await w.copies()).length, n);
  problems = [{ file: DEVICES_FILE }]; devices = [];
  await c.changed();
  assert.equal((await w.copies()).length, n);
  problems = []; devices = [{ id: 'a', tokenSha256: 'h' }];
  await c.changed();
  const all = await w.copies();
  assert.deepEqual([all.length, all[0].state, all[0].passkeys, errors], [n + 1, 'whole', [], []]);
});

test('a copy that can\'t be kept: pairing goes on, it is said and paged once, tried again, and the next one holds the last state', async t => {
  const w = await world(t);
  await writeFile(w.dir, 'a file where the folder belongs');
  const b = await boot(w);
  const phone = await b.pair('Ada phone', true);
  assert.equal(b.devices.isActive(phone.id), true);
  assert.deepEqual(b.errors, ['pairing: the pair could not be copied (EEXIST); tried again every 5 minutes']);
  assert.deepEqual(b.pages, [[NTFY.pairCopies, notKeptWords('EEXIST')]]);
  assert.equal(b.timers.length, 1, 'one try ahead, however many changes failed');
  b.timers.shift()(); await b.settle();
  assert.deepEqual([b.errors.length, b.pages.length, b.timers.length], [1, 1, 1]);
  await rm(w.dir);
  b.timers.shift()(); await b.settle();
  assert.deepEqual((await w.copies()).map(c => [c.n, c.devices[0].approver]), [[1, true]]);
  assert.ok(b.logs.includes('pairing: the copies are kept again'));
  // A link in the folder's place is not followed.
  const v = await world(t);
  await mkdir(join(v.root, 'elsewhere'));
  await symlink(join(v.root, 'elsewhere'), v.dir);
  const c = await boot(v);
  await c.pair('Ada phone');
  assert.deepEqual(await readdir(join(v.root, 'elsewhere')), []);
  assert.match(c.errors[0], /ENOTDIR|EEXIST/);
  // A page that fails takes nothing with it.
  const d = await boot(v, { page: async () => { throw new Error('no net'); } });
  assert.equal((await d.pair('Ada tablet')).name, 'Ada tablet');
});

// ---- the way back ----

const lost = { 'devices.json gone': w => rm(w.devices), 'passkeys.json gone': w => rm(w.keys), 'both gone': w => rm(w.data, { recursive: true }),
  'devices.json damaged': w => writeFile(w.devices, '[{"id":'), 'passkeys.json emptied': w => writeFile(w.keys, '[]') };
for (const [what, lose] of Object.entries(lost)) {
  test(`${what}: the start is closed, the newest copy goes back on a yes, and the next start is as before`, async t => {
    const { w, b, phone, pad, key } = await two(t);
    await b.devices.setPush(phone.id, { endpoint: 'https://push.example.test/abc', keys: { p256dh: 'k', auth: 'a' } });
    const row = (await json(w.devices))[0];
    await lose(w);
    assert.equal((await boot(w)).verdict.closed, true);
    const n = (await w.copies())[0].n;
    const r = await w.back(n, 'yes');
    assert.equal(r.done, true, r.text);
    assert.deepEqual(r.asked, ['Type "yes" to put it back (anything else stops): ']);
    assert.match(r.text, /2 devices, 2 with Face ID/);
    assert.match(r.text, /Nothing was taken off since/);
    assert.doesNotMatch(r.text, /Ada|CAREFUL/, 'no name unless there is something to decide');
    assert.deepEqual([await mode(w.devices), await mode(w.keys)], [0o600, 0o600]);
    // What a copy leaves out comes from the row that is there, when one is.
    const now = (await json(w.devices))[0];
    assert.deepEqual([now.login, now.lastSeenAt], what.startsWith('passkeys') ? ['owner@example.test', row.lastSeenAt] : [undefined, undefined]);
    const after = await boot(w);
    assert.equal(after.verdict.closed, false);
    assert.deepEqual([phone, pad].map(d => after.devices.authenticate(d.cookie)?.approver), [true, true]);
    const ch = after.stepUp.challenge(phone.id, 'x', ORIGIN);
    assert.equal((await after.stepUp.verifyAssertion(phone.id, 'x', key.get({ challenge: ch.publicKey.challenge }), ORIGIN)).ok, true, 'Face ID works');
    assert.equal(after.devices.hasPush(phone.id), what.startsWith('passkeys'));
    assert.equal((await w.copies())[0].n, n, 'the same pair: no new copy');
    const aside = what === 'both gone' ? 0 : what.endsWith('gone') ? 1 : 2;
    assert.equal((await readdir(w.data)).filter(f => /\.before-\d{4}-/.test(f)).length, aside, 'what was there is kept');
    assert.equal(/What was there is beside it/.test(r.text), aside > 0);
  });
}

test('a copy from before a revoke never brings the device back on a yes: it names it, and wants the words', async t => {
  const { w, b, phone, pad } = await two(t);
  const old = (await w.copies())[0].n;
  await b.revoke(pad);
  const files = async () => [await readFile(w.devices, 'utf8'), await readFile(w.keys, 'utf8')];
  const was = await files();
  for (const typed of ['yes', 'YES', '', 'bring', 'y']) {
    const r = await w.back(old, typed);
    assert.equal(r.done, false, typed);
    assert.deepEqual(r.asked, [`Type "${BRING_BACK}" to put it back (anything else stops): `]);
    assert.match(r.text, /CAREFUL[^]*this device would be paired again and could allow again: Ada tablet, paired /);
    assert.doesNotMatch(r.text, /Ada phone/);
  }
  assert.deepEqual(await files(), was);
  assert.deepEqual(await readdir(w.data), [DEVICES_FILE, PASSKEYS_FILE].sort());
  // The same with the files that say so lost, by the later copy; with its row forgotten; and with no later
  // copy, by the files alone.
  await rm(w.devices);
  assert.match((await w.back(old, 'yes')).text, /paired again and could allow again: Ada tablet/);
  await writeFile(w.devices, was[0]);
  await b.devices.forgetRevoked([pad.id]); await b.settle();
  assert.match((await w.back(old, 'yes')).text, /paired again and could allow again: Ada tablet/);
  for (const c of (await w.copies()).filter(x => x.n > old)) await rm(join(w.dir, `pair-${String(c.n).padStart(6, '0')}.json`));
  assert.match((await w.back(old, 'yes')).text, /paired again and could allow again: Ada tablet/);
  // With the words typed it is his to do, and the next start has the device.
  const r = await w.back(old, ` ${BRING_BACK.toUpperCase()} `);
  assert.equal(r.done, true, r.text);
  const after = await boot(w);
  assert.ok(after.devices.authenticate(pad.cookie) && after.devices.authenticate(phone.cookie));
});

test('a stop anywhere between the two files leaves pairing closed, with the note gone too', async t => {
  // The moves in their order; the stop comes at the k-th.
  const moves = ['the old devices aside', 'the old passkeys kept', 'the new passkeys in', 'the new devices in'];
  for (const [k, what] of moves.entries()) {
    const { w, phone } = await two(t);
    const n = (await w.copies())[0].n;
    const was = await readFile(w.devices, 'utf8');
    let calls = 0;
    const at = fn => async (...a) => { if (calls++ >= k) throw Object.assign(new Error('stopped'), { code: 'ESTOP' }); return fn(...a); };
    const r = await w.back(n, 'yes', undefined, { rename: at(rename), link: at(link) });
    assert.deepEqual([r.done, /could not be put back \(ESTOP\)/.test(r.text)], [false, true], what);
    assert.ok((await readdir(w.data)).every(f => !/\.tmp-/.test(f)), what);
    await rm(w.note);
    if (k === 0) { assert.equal(await readFile(w.devices, 'utf8'), was); continue; }
    assert.deepEqual([await there(w.devices), await there(w.keys)], [false, true], what);
    const b = await boot(w);
    assert.deepEqual([b.verdict.closed, b.verdict.problems.map(p => p.how)], [true, ['other-file']], what);
    assert.equal((await json(w.keys)).length, 2, 'and the start took no passkey out');
    // Run again, it is as it was.
    w.clock.t += MIN;
    assert.equal((await w.back(n, 'yes')).done, true);
    const after = await boot(w);
    assert.deepEqual([after.verdict.closed, after.devices.authenticate(phone.cookie)?.approver, after.stepUp.has(phone.id)], [false, true, true], what);
  }
});

test('before the question it says that Shortcut keys made by a device that is not in the copy end, and they do', async t => {
  const { w, b, pad } = await two(t);
  const keys = createShortcutKeys({ path: join(w.data, 'shortcut-keys.json'), now: () => w.clock.t, log: () => {} });
  await keys.load();
  for (const d of [pad, b.devices.list()[0]]) await keys.claim((await keys.mint(`key ${d.name.slice(4)}`, { by: d.name, byId: d.id })).code);
  let asked = false;
  const said = [];
  await putBack({ ...w.where, n: 2, running: async () => 'no', say: l => said.push([asked, l]), ask: async () => { asked = true; return 'yes'; } });
  assert.ok(said.some(([after, l]) => !after && l === 'Shortcut keys made by a device that is not paired in it end at the next start, and have to be made again.'));
  const after = await boot(w);
  const gone = await sweepAtStart({ keys, devices: after.devices, log: () => {} });
  assert.deepEqual(gone.map(k => k.name), ['key tablet']);
});

test('a copy with no device paired in it is not put back on a yes: it says what the Mac could then do', async t => {
  const w = await world(t);
  const b = await boot(w);
  await b.revoke(await b.pair('Ada phone'));
  assert.equal((await w.copies())[0].n, 2);
  assert.match((await listCopies(w.where))[0], /0 devices, 0 with Face ID; no device is paired in it: it asks first$/);
  assert.doesNotMatch((await listCopies(w.where))[1], /no device is paired/);
  await rm(w.devices);
  for (const typed of ['yes', BRING_BACK, '']) {
    const r = await w.back(2, typed);
    assert.deepEqual([r.done, r.asked], [false, [`Type "${START_OVER}" to put it back (anything else stops): `]]);
    assert.match(r.text, /CAREFUL: no device is paired in this copy\.[^]*this Mac would approve the first pairing code by itself/);
  }
  assert.equal(await there(w.devices), false);
  assert.equal((await w.back(2, START_OVER)).done, true);
  const after = await boot(w);
  assert.equal(after.verdict.closed, false);
  const s = await after.devices.start('Ada laptop');
  assert.equal((await after.devices.approve(s.code, { machine: true })).ok, true, 'as it said');
});

test('an approver mark taken off, and a passkey that was replaced, do not come back on a yes either', async t => {
  const { w, b, phone, pad } = await two(t);
  const old = (await w.copies())[0].n;
  await b.faceId(phone); // a new passkey in place of the old one
  const replaced = (await w.copies())[0].n;
  await b.devices.setApprover(pad.id, false); await b.settle();
  const r = await w.back(old, 'yes');
  assert.equal(r.done, false);
  assert.match(r.text, /\n {2}this device could allow again: Ada tablet/);
  assert.match(r.text, /\n {2}an old Face ID passkey would count again: Ada phone/);
  const r2 = await w.back(replaced, 'yes');
  assert.equal(r2.done, false);
  assert.match(r2.text, /could allow again: Ada tablet/);
  assert.doesNotMatch(r2.text, /Ada phone/);
  assert.equal((await w.back((await w.copies())[0].n, 'yes')).done, true, 'the newest is as it is now');
});

test('takenOffSince: one later state that lacks it is enough; what was added since is not taken off', () => {
  const d = (id, more = {}) => ({ id, tokenSha256: id, approver: true, ...more });
  const k = (deviceId, credId = deviceId) => ({ deviceId, credId });
  const copy = { devices: [d('a'), d('b'), d('gone', { revokedAt: 5 })], passkeys: [k('a')] };
  const ids = r => [r.devices, r.marks, r.passkeys].map(l => l.map(x => x.id));
  const same = { devices: copy.devices, passkeys: copy.passkeys };
  assert.deepEqual(takenOffSince(copy, []), { devices: [], marks: [], passkeys: [], any: false });
  assert.equal(takenOffSince(copy, [same, { devices: [...copy.devices, d('c')], passkeys: [k('a'), k('b')] }]).any, false);
  assert.deepEqual(ids(takenOffSince(copy, [same, { devices: [d('a')], passkeys: null }, same])), [['b'], [], []]);
  assert.deepEqual(ids(takenOffSince(copy, [{ devices: [d('a', { approver: false }), d('b', { revokedAt: 9 })], passkeys: [] }])), [['b'], ['a'], []]);
  assert.deepEqual(ids(takenOffSince(copy, [{ devices: null, passkeys: [k('a', 'new')] }])), [[], [], ['a']]);
  assert.equal(takenOffSince(copy, [{ devices: null, passkeys: null }]).any, false);
});

test('a damaged copy is not put back, whatever is typed, and makes an older one ask first', async t => {
  const { w, b, pad } = await two(t);
  const old = (await w.copies())[0].n;
  await b.revoke(pad);
  const last = old + 1;
  const path = join(w.dir, `pair-${String(last).padStart(6, '0')}.json`);
  const good = await readFile(path, 'utf8');
  await rm(w.devices); await rm(w.keys);
  for (const bad of ['', good.slice(0, -20), good.replace('"revokedAt":null', '"revokedAt":1234'), good.replace('"v":1', '"v":2'), '[]', 'null']) {
    assert.notEqual(bad, good);
    await writeFile(path, bad);
    assert.equal((await w.copies())[0].state, 'damaged', bad.slice(0, 30));
    for (const typed of ['yes', BRING_BACK]) assert.deepEqual((({ done, asked }) => [done, asked])(await w.back(last, typed)), [false, []]);
    const r = await w.back(old, 'yes');
    assert.equal(r.done, false);
    assert.match(r.text, new RegExp(`copy ${last}, a later one, is damaged, so more may have been taken off than can be told`));
  }
  assert.equal(await there(w.devices), false);
  // The running server replaces a damaged newest copy by itself.
  await writeFile(w.devices, JSON.stringify(b.devices.rows())); await writeFile(w.keys, JSON.stringify(b.stepUp.rows()));
  await boot(w);
  assert.deepEqual((await w.copies()).slice(0, 2).map(c => [c.n, c.state]), [[last + 1, 'whole'], [last, 'damaged']]);
});

test('nothing is put back while the server runs or may run, at the start of it and right before the write', async t => {
  const { w } = await two(t);
  const n = (await w.copies())[0].n;
  await rm(w.devices);
  for (const [answer, says] of [['yes', /server is running[^]*stop it first/], ['unknown', /can't be told from here/]]) {
    const r = await w.back(n, 'yes', async () => answer);
    assert.deepEqual([r.done, r.asked], [false, []]);
    assert.match(r.text, says);
  }
  let asked = false;
  const r = await w.back(n, () => { asked = true; return 'yes'; }, async () => (asked ? 'yes' : 'no'));
  assert.equal(r.done, false);
  assert.deepEqual(await readdir(w.data), [PASSKEYS_FILE]);
  // It came up during the write: done, and said.
  let calls = 0;
  const late = await w.back(n, 'yes', async () => (++calls > 2 ? 'yes' : 'no'));
  assert.equal(late.done, true);
  assert.match(late.text, /came up meanwhile/);
});

test('a copy that would leave pairing closed is refused, and one from before later devices says so', async t => {
  const { w } = await two(t);
  const r = await w.back(1, BRING_BACK); // no Face ID in it, and the note says a passkey counted
  assert.deepEqual([r.done, r.asked], [false, []]);
  assert.match(r.text, /With copy 1 pairing would still be closed: passkeys\.json holds no passkey that counts/);
  const first = await w.back(2, 'no');
  assert.match(first.text, /1 device paired since is not in it and would have to pair again/);
  assert.match(first.text, /two files that are there now are in order/);
  assert.match(first.text, /Stopped\. Nothing was changed\./);
  assert.equal((await w.back(99, 'yes')).text, 'There is no copy 99.');
});

test('a name is shown with its hidden characters made visible, and cleaned', async t => {
  const { w, b, pad } = await two(t);
  await b.revoke(pad);
  const old = (await w.copies())[1];
  const rows = old.devices.map(d => (d.id === pad.id ? { ...d, name: `Ada\u001b[2Jtab${String.fromCodePoint(0x200b)}let` } : d));
  const fresh = createPairCopies({ dir: w.dir, pair: () => ({ devices: rows, passkeys: old.passkeys }), problems: () => [], log: () => {} });
  await fresh.changed();
  const r = await w.back((await w.copies())[0].n, 'yes');
  assert.equal(r.done, false);
  assert.match(r.text, /Ada \[2Jtab.+let/);
  assert.ok(!r.text.includes('\u001b') && !r.text.includes(String.fromCodePoint(0x200b)));
});

test('whether a server runs: a listening socket or port is yes, neither is no, anything else can\'t be told', async t => {
  const w = await world(t);
  const socketPath = join(w.root, 'a.sock');
  const listen = where => new Promise(r => { const s = createServer(c => c.end()); s.listen(where, () => r(s)); });
  const shut = s => new Promise(r => s.close(r));
  const tcp = await listen({ port: 0, host: '127.0.0.1' });
  const port = tcp.address().port;
  assert.equal(await serverRunning({ socketPath, port }), 'yes');
  await shut(tcp);
  assert.equal(await serverRunning({ socketPath, port }), 'no');
  const unix = await listen(socketPath);
  assert.equal(await serverRunning({ socketPath, port }), 'yes');
  await shut(unix);
  await writeFile(socketPath, 'no socket');
  assert.equal(await serverRunning({ socketPath, port }), 'unknown');
});

test('bin/pair-copies lists dates and counts and nothing else, and puts back only at a terminal', async t => {
  const { w, b, phone, pad } = await two(t);
  w.clock.t += DAY;
  await b.revoke(pad);
  const args = ['--data', w.data, '--state', w.state, '--port', '1'];
  const env = { PATH: process.env.PATH, HOME: w.root, ...(process.env.TZ ? { TZ: process.env.TZ } : {}) };
  const run = (...a) => spawnSync(process.execPath, [TOOL, ...a], { encoding: 'utf8', env });
  const r = run(...args);
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepEqual([r.status, lines.length], [0, 5]);
  assert.match(lines[0], /^ {3}5 {2}\w{3}, Nov 3, 2026, .* {2}1 device, 1 with Face ID$/);
  assert.match(lines[1], /^ {3}4 {2}\w{3}, Nov 2, 2026, .* {2}2 devices, 2 with Face ID; from before something was taken off: it asks first$/);
  for (const secret of ['Ada', phone.id, pad.id, ...b.devices.rows().map(d => d.tokenSha256), ...b.stepUp.rows().flatMap(c => [c.credId, c.spki])]) assert.ok(!r.stdout.includes(secret) && !r.stderr.includes(secret));
  assert.deepEqual(lines, await listCopies(w.where));
  await rm(w.devices);
  const no = run('put-back', '5', ...args);
  assert.equal(no.status, 2);
  assert.match(no.stderr, /only at a terminal/);
  assert.equal(await there(w.devices), false);
  // As if at a terminal (a sandbox gives a test no real one): no answer, a wrong one, then the right one.
  const typing = (input, ...a) => spawnSync(process.execPath, ['--import', 'data:text/javascript,process.stdin.isTTY=process.stdout.isTTY=true', TOOL, 'put-back', ...a], { input, encoding: 'utf8', timeout: 20e3, env });
  for (const input of ['', 'no\n']) {
    const stopped = typing(input, '5', ...args);
    assert.deepEqual([stopped.status, await there(w.devices)], [1, false], stopped.stderr);
    assert.match(stopped.stdout, /Stopped\. Nothing was changed\./);
  }
  assert.equal(typing('yes\n', '4', ...args).status, 1, 'the one from before the revoke');
  const put = typing('yes\n', '5', ...args);
  assert.deepEqual([put.status, await there(w.devices)], [0, true], put.stdout + put.stderr);
  // With no --data: only the checkout the service runs from, whose .git is a folder. A copy of the tool elsewhere is not it.
  const copied = join(w.root, 'elsewhere');
  await mkdir(copied);
  await cp(fileURLToPath(new URL('../lib', import.meta.url)), join(copied, 'server', 'lib'), { recursive: true });
  await cp(TOOL, join(copied, 'bin', 'pair-copies'));
  await writeFile(join(copied, '.git'), 'gitdir: somewhere');
  const wrong = spawnSync(process.execPath, ['--import', 'data:text/javascript,process.stdin.isTTY=process.stdout.isTTY=true', join(copied, 'bin', 'pair-copies'), 'put-back', '5', '--state', w.state, '--port', '1'], { input: 'yes\n', encoding: 'utf8', env });
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /is not the checkout the service runs from/);
  for (const bad of [['put-back'], ['put-back', 'x'], ['7'], ['--data'], ['--other', 'x'], ['--port', '0']]) assert.match(run(...bad).stderr, /^usage:/, bad.join(' '));
  const none = run('--state', join(w.root, 'nowhere'), '--data', w.data);
  assert.deepEqual([none.status, none.stdout], [0, '']);
  assert.match(none.stderr, /^no copies in /);
});

test('server.mjs keeps the copies in the state folder, tells them of every write and of the start, and no route or card can put one back', async () => {
  const read = async f => (await readFile(new URL(f, import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  const src = await read('../server.mjs');
  assert.ok(src.includes("import { createPairCopies, COPIES_DIR } from './lib/pair-copies.mjs';"), 'the keeping alone');
  assert.match(src, /const pairCopies = createPairCopies\(\{\n\s*dir: join\(stateDir, COPIES_DIR\),\n\s*pair: \(\) => \(\{ devices: chatDevices\.rows\(\), passkeys: stepUp\.rows\(\) \}\),\n\s*problems: pairGuard\.problems,/);
  assert.equal(src.split('pairCopies.changed();').length, 5, 'each store\'s write, a revoke, the start');
  assert.match(src, /count: passkeys\.count \} \}\);\n\s*pairCopies\.changed\(\);/);
  assert.match(src, /if \(event\?\.kind === 'revoked'\) pairCopies\.changed\(\);/);
  const at = what => { const i = src.indexOf(what); assert.ok(i > 0, what); return i; };
  assert.ok(at('const pairGuard = ') < at('const pairCopies = ') && at('const pairCopies = ') < at('const stepUp = '));
  // The rows with their token hashes go to the copies and nowhere else.
  assert.equal(src.split(/(?:chatDevices|stepUp)\.rows\(\)/).length, 3);
  for (const name of await readdir(new URL('../lib/', import.meta.url))) {
    if (!name.endsWith('.mjs') || name === 'pair-copies.mjs') continue;
    const text = await read(`../lib/${name}`);
    assert.ok(!/pair-copies\.mjs|putBack|(?:devices|stepUp)\.rows\(/.test(text), name);
  }
});

guardLivePort(test, assert);
