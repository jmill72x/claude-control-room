// The start's sweep of Shortcut keys whose maker is no active device (Ultron's 12-11 L4,
// board 0fa88ee3): a device revoked while keys were off, or whose row forget-revoked took
// out, left its keys live, since `revokeMadeBy` runs on a revoke only while keys are on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeviceStore, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createShortcutKeys, sweepAtStart, SWEEP_BY } from '../lib/shortcut-keys.mjs';
import { createPairGuard, DEVICES_FILE, PASSKEYS_FILE } from '../lib/pair-files.mjs';
import { ALERTED_KINDS, chatEventLine } from '../lib/chat-events.mjs';

const T0 = Date.UTC(2026, 11, 11, 12);
const quick = async () => {};

async function world(t) {
  const root = await mkdtemp(join(tmpdir(), 'sweep-'));
  t.after(async () => { await chmod(join(root, 'data'), 0o700).catch(() => {}); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const data = join(root, 'data');
  await mkdir(data);
  return { root, data, devices: join(data, DEVICES_FILE), keys: join(data, 'shortcut-keys.json'), note: join(root, 'pairing-files-seen.json'), clock: { t: T0 } };
}

// One start, as server.mjs runs it: the devices, the guard's judgement (no passkeys file
// in these tests), then the keys, and the sweep once both files are read.
async function boot(w, { sweep = true, passkeys = { state: 'absent', count: 0 } } = {}) {
  const b = { events: [], logs: [], errors: [] };
  const now = () => w.clock.t;
  const onEvent = e => { b.events.push(e); };
  b.guard = createPairGuard({ notePath: w.note, now, log: l => b.logs.push(l), logError: l => b.errors.push(l), page: async () => ({ sent: true }), setTimer: () => {}, pause: quick });
  b.devices = createDeviceStore({ path: w.devices, now, onEvent, closed: b.guard.closed, onSaved: () => b.guard.seen(DEVICES_FILE), readPause: quick });
  await b.devices.load();
  b.verdict = await b.guard.judge({ [DEVICES_FILE]: b.devices.fileState(), [PASSKEYS_FILE]: passkeys });
  b.keys = createShortcutKeys({ path: w.keys, now, onEvent, log: l => b.logs.push(l) });
  await b.keys.load();
  if (sweep) b.swept = await sweepAtStart({ keys: b.keys, devices: b.devices, log: l => b.logs.push(l), logError: l => b.errors.push(l) });
  // A device paired through the store's three steps (no revoke wiring: Shortcut keys
  // "off" as far as a revoke goes, which is the case the sweep is for).
  b.pair = async name => {
    const st = await b.devices.start(name);
    assert.equal(st.ok, true, st.error);
    assert.equal((await b.devices.approve(st.code)).ok, true);
    const got = await b.devices.status(`${PAIR_COOKIE_NAME}=${st.pairToken}`);
    w.clock.t += 1000;
    return got.device.id;
  };
  // A key whose code `byId` made (null: the machine's), claimed: answers its secret.
  b.key = async (name, byId) => {
    const made = await b.keys.mint(name, { by: byId ? `device ${name}` : 'chat-pair on this machine', byId });
    assert.equal(made.ok, true, made.error);
    const c = await b.keys.claim(made.code);
    assert.equal(c.ok, true, c.error);
    return c.key;
  };
  b.works = key => b.keys.authenticate(`Bearer ${key}`) !== null;
  b.flush = () => b.guard.seen(DEVICES_FILE);
  return b;
}

test('a start revokes, alerted, every key whose maker was revoked or taken out of the list; keys of active devices and the machine\'s stay', async t => {
  const w = await world(t);
  const one = await boot(w);
  assert.deepEqual(one.swept, [], 'nothing on file yet');
  const phone = await one.pair('Phone');
  const pad = await one.pair('Pad');
  const watch = await one.pair('Watch');
  const keys = {
    phone: await one.key('Phone key', phone),
    pad: await one.key('Pad key', pad),
    watch: await one.key('Watch key', watch),
    machine: await one.key('Machine key', null)
  };
  // Pad revoked and Watch revoked then taken out, while nothing revoked their keys.
  assert.equal((await one.devices.revoke(pad)).ok, true);
  assert.equal((await one.devices.revoke(watch)).ok, true);
  w.clock.t += 1000;
  const gone = await one.devices.forgetRevoked([watch]);
  assert.deepEqual(gone.forgotten.map(d => d.id), [watch]);
  // An expired key of a revoked maker goes too (a revoke holds whatever the clock says later).
  const rows = JSON.parse(await readFile(w.keys, 'utf8'));
  rows.push({ ...rows[1], id: 'e'.repeat(16), name: 'Old pad key', keySha256: '0'.repeat(64), createdAt: T0 - 90 * 864e5, lastUsedAt: null });
  await writeFile(w.keys, JSON.stringify(rows));
  await one.flush();
  for (const k of Object.values(keys)) assert.equal(one.works(k), true, 'all live before the restart');

  const two = await boot(w);
  assert.equal(two.verdict.closed, false);
  assert.deepEqual(two.swept.map(k => k.name).sort(), ['Old pad key', 'Pad key', 'Watch key']);
  assert.deepEqual([two.works(keys.phone), two.works(keys.pad), two.works(keys.watch), two.works(keys.machine)], [true, false, false, true]);
  // On file: revoked, at the start's time.
  const after = JSON.parse(await readFile(w.keys, 'utf8'));
  assert.deepEqual(after.filter(k => k.revokedAt).map(k => [k.name, k.revokedAt]).sort(), [['Old pad key', w.clock.t], ['Pad key', w.clock.t], ['Watch key', w.clock.t]]);
  // Each one alerted, like any key revoke, by the sweep.
  const revoked = two.events.filter(e => e.kind === 'shortcut-revoked');
  assert.deepEqual(revoked.map(e => [e.key.name, e.by]).sort(), [['Old pad key', SWEEP_BY], ['Pad key', SWEEP_BY], ['Watch key', SWEEP_BY]]);
  assert.ok(ALERTED_KINDS.includes('shortcut-revoked'));
  assert.equal(chatEventLine(revoked[0]).includes(SWEEP_BY), true);
  assert.equal(two.logs.filter(l => l.startsWith('shortcuts: the start\'s sweep revoked 3 keys made by a device no longer paired (')).length, 1);
  // The next start finds nothing more to do, and says so.
  const three = await boot(w);
  assert.deepEqual(three.swept, []);
  assert.equal(three.events.filter(e => e.kind === 'shortcut-revoked').length, 0);
  assert.ok(three.logs.includes('shortcuts: the start\'s sweep revoked 0 keys made by a device no longer paired'));
  assert.deepEqual([three.works(keys.phone), three.works(keys.machine)], [true, true]);
});

test('the sweep leaves a waiting code alone (it runs at the start, before any code can be made); a bad isActive', async t => {
  // Ultron's 12-11 low on 94e2b80 (board ee05add0): the line that dropped a gone device's
  // waiting code could never run at a start, so it went; a code a revoked device made is
  // dropped by that revoke (revokeMadeBy), as before.
  const w = await world(t);
  const b = await boot(w);
  await b.keys.mint('Waiting too', { by: 'a gone device', byId: 'a'.repeat(16) });
  assert.deepEqual(await b.keys.revokeMakersGone(id => b.devices.isActive(id), SWEEP_BY), []);
  assert.equal(b.keys.waiting()?.name, 'Waiting too');
  const src = await readFile(new URL('../lib/shortcut-keys.mjs', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function revokeMakersGone('), src.indexOf('// What the page and the machine may see of the keys'));
  assert.ok(body.length > 100 && !body.includes('pending'), 'revokeMakersGone touches no waiting code');
  // Not a function: nothing is swept.
  await b.key('Kept', 'b'.repeat(16));
  assert.deepEqual(await b.keys.revokeMakersGone(null, SWEEP_BY), []);
  // An answer that is not true counts as not active.
  assert.deepEqual((await b.keys.revokeMakersGone(() => 1, SWEEP_BY)).map(k => k.name), ['Kept']);
});

test('a new install (no device file, pairing open) knows no device: every key a device made goes, the machine\'s stays', async t => {
  const w = await world(t);
  // A keys file left from another install, with no devices.json and no note.
  const first = await boot(w);
  await first.key('From a device', 'c'.repeat(16));
  const machine = await first.key('From the machine', null);
  const b = await boot(w);
  assert.equal(b.devices.fileState().state, 'absent');
  assert.equal(b.verdict.closed, false);
  assert.deepEqual(b.swept.map(k => k.name), ['From a device']);
  assert.equal(b.works(machine), true);
});

test('a device list that can\'t be trusted sweeps nothing: a broken file, or one gone while pairing is closed', async t => {
  for (const how of ['broken', 'gone']) {
    const w = await world(t);
    const one = await boot(w);
    const phone = await one.pair('Phone');
    const key = await one.key('Phone key', phone);
    await one.flush();
    if (how === 'broken') await writeFile(w.devices, '{ not json');
    else await rm(w.devices);
    const two = await boot(w);
    assert.equal(two.verdict.closed, true, how);
    assert.equal(two.swept, null, how);
    assert.equal(two.works(key), true, `${how}: the key of a device that may be active stays`);
    assert.equal(two.events.filter(e => e.kind === 'shortcut-revoked').length, 0, how);
    assert.ok(two.logs.includes('shortcuts: no sweep of keys made by a device no longer paired: the device list could not be read, so no active device is known and no key was revoked'), how);
    assert.equal(JSON.parse(await readFile(w.keys, 'utf8'))[0].revokedAt, null, how);
  }
});

test('pairing closed for the passkeys file alone still sweeps: the device list was read, so who is active is known', async t => {
  const w = await world(t);
  const one = await boot(w);
  const phone = await one.pair('Phone');
  const pad = await one.pair('Pad');
  const kept = await one.key('Phone key', phone);
  const goes = await one.key('Pad key', pad);
  assert.equal((await one.devices.revoke(pad)).ok, true);
  await one.flush();
  const two = await boot(w, { passkeys: { state: 'broken', why: 'malformed' } });
  assert.equal(two.verdict.closed, true);
  assert.equal(two.devices.wasRead(), true);
  assert.deepEqual(two.swept.map(k => k.name), ['Pad key']);
  assert.deepEqual([two.works(kept), two.works(goes)], [true, false]);
});

test('a sweep whose write fails is said as an error and alerted per key; the keys are revoked for the run, and the next start sweeps them again', async t => {
  const w = await world(t);
  const one = await boot(w);
  const pad = await one.pair('Pad');
  const key = await one.key('Pad key', pad);
  assert.equal((await one.devices.revoke(pad)).ok, true);
  await one.flush();
  // The folder can't take the keys file's next write (the device list is read first).
  const two = await boot(w, { sweep: false });
  await chmod(w.data, 0o500);
  t.after(() => chmod(w.data, 0o700).catch(() => {}));
  const swept = await sweepAtStart({ keys: two.keys, devices: two.devices, log: l => two.logs.push(l), logError: l => two.errors.push(l) });
  await chmod(w.data, 0o700);
  assert.equal(swept, null);
  assert.deepEqual(two.errors, ['shortcuts: the start\'s sweep could not write the keys file (EACCES); the keys made by a device no longer paired are revoked for this run only (each one alerted), and the next start sweeps them again']);
  assert.equal(two.works(key), false, 'revoked for this run');
  // Alerted all the same (Ultron's 12-11 low on 94e2b80, board ee05add0), marked unwritten.
  const told = two.events.filter(e => e.kind === 'shortcut-revoked');
  assert.equal(told.length, 1);
  assert.deepEqual({ ...told[0], key: { name: told[0].key.name } }, { kind: 'shortcut-revoked', key: { name: 'Pad key' }, by: SWEEP_BY, unwritten: true, swept: true });
  assert.equal(chatEventLine(told[0]), `a Shortcut key was revoked: Pad key (by ${SWEEP_BY}); the keys file could not be written, so this holds for this run only, and the next start's sweep revokes it again`);
  const three = await boot(w);
  assert.deepEqual(three.swept.map(k => k.name), ['Pad key']);
  // Written this time: the alert has no unwritten mark.
  const again = three.events.filter(e => e.kind === 'shortcut-revoked');
  assert.deepEqual(again.map(e => [e.key.name, e.by, 'unwritten' in e]), [['Pad key', SWEEP_BY, false]]);
  assert.equal(chatEventLine(again[0]), `a Shortcut key was revoked: Pad key (by ${SWEEP_BY})`);
});

test('a device revoke whose keys-file write fails alerts each key too, marked unwritten, and the next start sweeps them', async t => {
  const w = await world(t);
  const one = await boot(w);
  const pad = await one.pair('Pad');
  const phone = await one.pair('Phone');
  const keys = { a: await one.key('Pad key', pad), b: await one.key('Pad two', pad), phone: await one.key('Phone key', phone) };
  assert.equal((await one.devices.revoke(pad)).ok, true);
  await one.flush();
  // The revoke's wiring (server.mjs, onDeviceRevoked) with the folder shut to writes.
  await chmod(w.data, 0o500);
  t.after(() => chmod(w.data, 0o700).catch(() => {}));
  const err = await one.keys.revokeMadeBy(pad, 'the revoke of the device Pad').then(() => null, e => e);
  await chmod(w.data, 0o700);
  assert.equal(err?.code, 'EACCES');
  const told = one.events.filter(e => e.kind === 'shortcut-revoked');
  assert.deepEqual(told.map(e => [e.key.name, e.by, e.unwritten]).sort(), [['Pad key', 'the revoke of the device Pad', true], ['Pad two', 'the revoke of the device Pad', true]]);
  assert.deepEqual([one.works(keys.a), one.works(keys.b), one.works(keys.phone)], [false, false, true]);
  const two = await boot(w);
  assert.deepEqual(two.swept.map(k => k.name).sort(), ['Pad key', 'Pad two']);
  assert.deepEqual([two.works(keys.a), two.works(keys.b), two.works(keys.phone)], [false, false, true]);
  // A revoke that writes reports with no mark, as before.
  const three = await boot(w);
  const ok = await three.keys.revokeMadeBy(phone, 'the revoke of the device Phone');
  assert.deepEqual(ok.map(k => k.name), ['Phone key']);
  assert.deepEqual(three.events.filter(e => e.kind === 'shortcut-revoked').map(e => 'unwritten' in e), [false]);
});

// server.mjs can't start in a test: the sweep's place in its start is pinned in its source.
test('server.mjs sweeps once both files are read and before any route takes a key', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const at = s => { const i = src.indexOf(s); assert.notEqual(i, -1, s); assert.equal(src.indexOf(s, i + 1), -1, `${s} once`); return i; };
  const judged = at('await pairGuard.judge(');
  const loaded = at('try { keyCount = await shortcutKeys.load(); }');
  const block = at('if (keyCount !== null) {');
  const sweep = at('await sweepAtStart({ keys: shortcutKeys, devices: chatDevices });');
  const routes = at('shortcuts = createShortcutRoutes(');
  const revokeWire = at('onDeviceRevoked = (device, { deviceUnwritten = false } = {}) => {');
  assert.ok(judged < loaded && loaded < block && block < sweep && sweep < routes && sweep < revokeWire, 'judge, load, the block, the sweep, then the routes and the revoke wiring');
  assert.match(src, /import \{ createShortcutKeys, sweepAtStart \} from '\.\/lib\/shortcut-keys\.mjs';/);
});
