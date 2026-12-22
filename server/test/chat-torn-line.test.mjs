// A chat line that got only half way onto a full disk (Ultron's 12-22 L3 on NEXT §167): the next
// message was joined to it, and a restart could read neither, so its photo went too. The failed
// write is put in by hand: the real appendFile of a FileHandle, made to stop part way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, open, readdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore } from '../lib/chat-store.mjs';

const NOW = Date.UTC(2026, 11, 22, 20, 0);
const PHOTO = { id: 'a'.repeat(32), name: 'leaf.jpg', type: 'image/jpeg', bytes: 12, sha256: 'b'.repeat(64) };
const full = () => Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });

async function withStore(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'torn-'));
  const make = async () => { const s = createChatStore({ dir, now: () => NOW }); await s.load(); return s; };
  const probe = await open(join(dir, 'probe'), 'a');
  const proto = Object.getPrototypeOf(probe);
  await probe.close();
  const real = { appendFile: proto.appendFile, sync: proto.sync, truncate: proto.truncate };
  try {
    const store = await make();
    const path = async () => join(dir, (await readdir(dir)).find(n => n.startsWith('messages-')));
    await fn({ store, make, proto, real, text: async () => readFile(await path(), 'utf8'), path });
  } finally {
    Object.assign(proto, real);
    await rm(dir, { recursive: true, force: true });
  }
}
// The next append writes only its first `share` of bytes, then the disk is full.
const tear = ({ proto, real }, share = 0.5) => {
  proto.appendFile = async function (data) {
    proto.appendFile = real.appendFile;
    const bytes = Buffer.from(data);
    await real.appendFile.call(this, bytes.subarray(0, Math.max(1, Math.floor(bytes.length * share))));
    throw full();
  };
};
const words = s => s.newest(100).map(m => m.text);

test('a half-written message takes nothing with it: the ones before and the next one, photo and all, are there after a restart', async () => {
  await withStore(async env => {
    const { store, make, text } = env;
    await store.append({ from: 'jeff', text: 'before' });
    const was = await text();
    tear(env);
    await assert.rejects(store.append({ from: 'jeff', text: 'the one that fails', clientId: 'p_1' }), { code: 'ENOSPC' });
    assert.equal(await text(), was, 'the half line is taken back off, and nothing else');
    env.proto.appendFile = async () => { env.proto.appendFile = env.real.appendFile; throw full(); };
    await assert.rejects(store.append({ from: 'jeff', text: 'not a byte of it' }), { code: 'ENOSPC' });
    assert.equal(await text(), was);
    const next = await store.append({ from: 'jeff', text: 'after', attachments: [PHOTO] });
    const again = await make();
    assert.deepEqual(words(again), ['before', 'after']);
    assert.deepEqual(again.newest(1)[0].attachments.map(a => a.id), [PHOTO.id]);
    assert.equal(again.newest(1)[0].seq, next.seq);
  });
});

test('one that was all written but not synced is taken back too: told as failed, it does not come back at a restart', async () => {
  await withStore(async ({ store, make, proto, real }) => {
    await store.append({ from: 'jeff', text: 'before' });
    proto.sync = async function () { proto.sync = real.sync; throw Object.assign(new Error('io'), { code: 'EIO' }); };
    await assert.rejects(store.append({ from: 'jeff', text: 'sent twice', clientId: 'p_1' }), { code: 'EIO' });
    await store.append({ from: 'jeff', text: 'sent twice', clientId: 'p_1' });
    const again = await make();
    assert.deepEqual(words(again), ['before', 'sent twice']);
    assert.deepEqual(again.newest(100).map(m => m.seq), [1, 2]);
  });
});

test('when the half line can\'t be taken back, the next message starts on a line of its own', async () => {
  await withStore(async env => {
    const { store, make, proto, text } = env;
    await store.append({ from: 'jeff', text: 'before' });
    proto.truncate = async () => { throw Object.assign(new Error('io'), { code: 'EIO' }); };
    tear(env);
    await assert.rejects(store.append({ from: 'jeff', text: 'fails' }), { code: 'ENOSPC' }, 'the first error is the one told');
    await store.append({ from: 'jeff', text: 'after', attachments: [PHOTO] });
    await store.append({ from: 'jeff', text: 'and on' });
    assert.deepEqual(words(await make()), ['before', 'after', 'and on']);
    assert.deepEqual((await text()).split('\n').map(l => l !== ''), [true, true, true, true, false], 'one line break where it was missing, and no other');
  });
});

test('a half line found at start is left as it is and stepped over; a whole one that only lacks its line break is read', async () => {
  await withStore(async ({ store, make, text, path }) => {
    await store.append({ from: 'jeff', text: 'before' });
    const half = '{"op":"message","seq":2,"id":"m_half","text":"cut in the mid';
    await appendFile(await path(), half);
    const second = await make();
    assert.deepEqual(words(second), ['before']);
    await second.append({ from: 'jeff', text: 'after' });
    assert.ok((await text()).includes(`${half}\n{`), 'never cut, never joined');
    const third = await make();
    assert.deepEqual(words(third), ['before', 'after']);
    await writeFile(await path(), (await text()).trimEnd());
    const fourth = await make();
    await fourth.append({ from: 'jeff', text: 'last' });
    assert.deepEqual(words(await make()), ['before', 'after', 'last']);
  });
});

test('only this write\'s own bytes are ever cut: with anything else after them, the file is left alone', async () => {
  await withStore(async ({ store, make, proto, real, text, path }) => {
    await store.append({ from: 'jeff', text: 'before' });
    const file = await path();
    proto.appendFile = async function (data) {
      proto.appendFile = real.appendFile;
      await real.appendFile.call(this, Buffer.from(data).subarray(0, 20));
      await appendFile(file, 'someone else');
      throw full();
    };
    await assert.rejects(store.append({ from: 'jeff', text: 'fails' }), { code: 'ENOSPC' });
    assert.ok((await text()).endsWith('someone else'));
    await store.append({ from: 'jeff', text: 'after' });
    assert.deepEqual(words(await make()), ['before', 'after']);
  });
});
