// /api/pair/status says `revoked` to a device that was taken off the list, so that its page deletes what it
// kept (web/src/lib/orbit/taken-off.js), and to nobody else. Devices and names are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';

async function world(t) {
  const dir = await mkdtemp(join(tmpdir(), 'taken-off-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'devices.json');
  const open = async () => { const s = createDeviceStore({ path, readPause: async () => {} }); await s.load(); return s; };
  const store = await open();
  const pair = async name => {
    const s = await store.start(name);
    await store.approve(s.code);
    const got = await store.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`);
    return { id: got.device.id, cookie: `${COOKIE_NAME}=${got.token}` };
  };
  return { path, open, store, pair };
}

test('only the cookie of a device that was taken off hears `revoked`, also after a restart', async t => {
  const w = await world(t);
  const pad = await w.pair('pad'), phone = await w.pair('phone');
  assert.deepEqual(await w.store.status(pad.cookie), { ok: true, state: 'none' }, 'still paired: the route answers that before');
  assert.equal((await w.store.revoke(pad.id, 'phone')).ok, true);
  for (const s of [w.store, await w.open()]) {
    assert.deepEqual(await s.status(pad.cookie), { ok: true, state: 'revoked' }, 'the word, and nothing about the device');
    assert.equal(s.authenticate(pad.cookie), null, 'and it opens nothing');
    for (const other of [undefined, '', phone.cookie, `${COOKIE_NAME}=`, `${COOKIE_NAME}=made-up`, `${COOKIE_NAME}=${'x'.repeat(5000)}`, 'other=1']) {
      assert.deepEqual(await s.status(other), { ok: true, state: 'none' }, String(other).slice(0, 20));
    }
  }
});

test('with a pairing under way the answer is about that pairing, and pairing again ends the word', async t => {
  const w = await world(t);
  const pad = await w.pair('pad'), phone = await w.pair('phone');
  await w.store.revoke(pad.id, 'phone');
  const again = await w.store.start('pad');
  const both = `${pad.cookie}; ${PAIR_COOKIE_NAME}=${again.pairToken}`;
  assert.equal((await w.store.status(both)).state, 'pending');
  await w.store.approve(again.code);
  const got = await w.store.status(both);
  assert.equal(got.state, 'paired');
  assert.equal((await w.store.status(both)).state, 'none', 'a pairing that is over');
  assert.equal(w.store.authenticate(`${COOKIE_NAME}=${got.token}`).name, 'pad');
  assert.ok(w.store.authenticate(phone.cookie));
});

test('a list that can\'t be read takes nobody off', async t => {
  const w = await world(t);
  const pad = await w.pair('pad');
  await w.pair('phone');
  await w.store.revoke(pad.id, 'phone');
  await writeFile(w.path, 'not json');
  assert.deepEqual(await (await w.open()).status(pad.cookie), { ok: true, state: 'none' });
});
