// A device is found by its id first, and by its name only when no active device has
// that id; a new pairing can't be named like an id (Ultron's 12-11 L3, board 0fa88ee3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeviceStore, PAIR_COOKIE_NAME, ID_SHAPED, ID_SHAPED_WORDS } from '../lib/chat-devices.mjs';

async function store(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dev-ids-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const path = join(dir, 'devices.json');
  const clock = { t: Date.UTC(2026, 11, 11, 12) };
  const events = [];
  const make = () => createDeviceStore({ path, now: () => clock.t, onEvent: e => events.push(e), readPause: async () => {} });
  const s = { path, clock, events, devices: make(), make };
  await s.devices.load();
  // Paired through the store's own three steps; answers the new device's id.
  s.pair = async name => {
    const st = await s.devices.start(name);
    assert.equal(st.ok, true, st.error);
    assert.equal((await s.devices.approve(st.code)).ok, true);
    const got = await s.devices.status(`${PAIR_COOKIE_NAME}=${st.pairToken}`);
    assert.equal(got.state, 'paired');
    clock.t += 1000;
    return got.device.id;
  };
  return s;
}

test('a pairing named like a device id is refused at its start, in either case and with spaces around; near misses pass', async t => {
  const s = await store(t);
  for (const name of ['0123456789abcdef', '0123456789ABCDEF', '  a1b2c3d4e5f60718  ', 'ffffffffffffffff']) {
    const r = await s.devices.start(name);
    assert.deepEqual([r.ok, r.status, r.error], [false, 400, ID_SHAPED_WORDS], name);
  }
  // Nothing is pending after a refusal: the next good name starts at once.
  for (const name of ['0123456789abcde', '0123456789abcdef0', '0123456789abcdeg', 'iPad abcdef0123456789', 'iPhone']) {
    assert.equal(ID_SHAPED.test(name.trim()), false, name);
  }
  const ok = await s.devices.start('0123456789abcdef0');
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.name, '0123456789abcdef0');
});

test('find and the approver mark take the id first: a row on file named like another device\'s id never stands in for it', async t => {
  const s = await store(t);
  const a = await s.pair('Mac');
  const b = await s.pair('iPhone');
  const c = await s.pair('iPad');
  // A row from before the start's rule, named by hand like b's id.
  const rows = JSON.parse(await readFile(s.path, 'utf8'));
  rows.find(d => d.id === a).name = b;
  await writeFile(s.path, JSON.stringify(rows));
  s.devices = s.make();
  await s.devices.load();
  // b's id finds b, not a (whose name it is).
  assert.deepEqual(s.devices.find(b), { ok: true, device: { id: b, name: 'iPhone', approver: false } });
  const on = await s.devices.setApprover(b, true);
  assert.equal(on.ok, true, on.error);
  const marked = s.devices.list().filter(d => d.approver).map(d => d.id);
  assert.deepEqual(marked, [b]);
  // A name that is no id still finds its device; an id still finds its own.
  assert.deepEqual(s.devices.find('iPad').device?.id, c);
  assert.deepEqual(s.devices.find(a).device?.id, a);
  // Once b is revoked, its id is no active device's: the name then finds a, as a name.
  assert.equal((await s.devices.revoke(b)).ok, true);
  assert.equal(s.devices.find(b).device?.id, a);
  // Not a string, or nothing: no device.
  for (const which of [undefined, null, 7, '']) assert.equal(s.devices.find(which).ok, false);
});

test('two active devices with one name: the name is ambiguous, and each id still finds its own', async t => {
  const s = await store(t);
  const a = await s.pair('Phone');
  const b = await s.pair('Phone');
  assert.deepEqual([s.devices.find('Phone').ok, s.devices.find('Phone').status], [false, 409]);
  assert.equal(s.devices.find(a).device.id, a);
  assert.equal(s.devices.find(b).device.id, b);
});
