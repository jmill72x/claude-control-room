// A chat line that got only half way onto a full disk (Ultron's 12-22 L3 on NEXT §167): the next
// message was joined to it, and a restart could read neither, so its photo went too. The failed
// write is put in by hand: the real appendFile of a FileHandle, made to stop part way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, open, readdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore } from '../lib/chat-store.mjs';
import { sendMeta } from '../lib/chat-late.mjs';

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

// A message that failed with its whole line on file, bytes and all, and was then sent again.
const twice = async ({ store, proto, real }, again = {}, first = {}) => {
  proto.sync = async function () { proto.sync = real.sync; throw Object.assign(new Error('io'), { code: 'EIO' }); };
  proto.truncate = async () => { throw Object.assign(new Error('io'), { code: 'EIO' }); };
  await assert.rejects(store.append({ from: 'jeff', text: 'water the ferns', device: 'Phone', clientId: 'p_1', ...first }), { code: 'EIO' });
  await store.append({ from: 'jarvis', text: 'in between' });
  return store.append({ from: 'jeff', text: 'water the ferns', device: 'Phone', clientId: 'p_1', ...again });
};

test('a failed line that could not be taken back and went the second time is there once after a restart: the one that went', async () => {
  await withStore(async env => {
    const went = await twice(env);
    await env.store.append({ from: 'jarvis', text: 'done', replyTo: went.id });
    assert.equal((await env.text()).split('water the ferns').length, 3, 'on file twice');
    const again = await env.make();
    assert.deepEqual(words(again), ['in between', 'water the ferns', 'done']);
    assert.equal(again.get(went.id)?.id, went.id);
    assert.equal(again.byClientId('p_1').id, went.id);
    assert.equal(again.get(JSON.parse((await env.text()).split('\n')[0]).id) ?? null, null, 'nothing finds the first');
  });
});

test('the same with the page\'s own meta: sent again a minute later or six, it is there once; written at another time, or with other meta, twice', async () => {
  const meta = after => sendMeta(NOW - 1000, NOW + after);
  assert.equal(meta(6 * 60e3).composedAt, NOW - 1000, 'late enough to be marked');
  for (const [again, n] of [[meta(60e3), 1], [meta(6 * 60e3), 1], [sendMeta(NOW, NOW), 2], [{ ...meta(0), about: 'x' }, 2], [null, 2]]) {
    await withStore(async env => {
      const went = await twice(env, { meta: again }, { meta: meta(0) });
      const back = await env.make();
      assert.equal(words(back).filter(w => w === 'water the ferns').length, n, JSON.stringify(again));
      assert.deepEqual(back.get(went.id).meta, again, 'the one that went, as it was stored');
    });
  }
});

test('only a true copy goes: another word, another photo, or a first one that something named, and both stay', async () => {
  await withStore(async env => {
    await twice(env, { text: 'water the ferns and the moss' });
    assert.deepEqual(words(await env.make()), ['water the ferns', 'in between', 'water the ferns and the moss']);
  });
  await withStore(async env => {
    await twice(env, { attachments: [PHOTO] });
    assert.equal(words(await env.make()).length, 3);
  });
  for (const op of [id => ({ op: 'state', id, state: 'x' }), id => ({ op: 'message', seq: 9, id: 'm_reply', at: NOW, from: 'jarvis', kind: 'chat', text: 'yes', replyTo: id, clientId: null })]) {
    await withStore(async env => {
      await twice(env);
      const lines = (await env.text()).trimEnd().split('\n');
      const first = JSON.parse(lines[0]).id;
      lines.splice(1, 0, JSON.stringify(op(first)));
      await writeFile(await env.path(), `${lines.join('\n')}\n`);
      assert.equal(words(await env.make()).filter(w => w === 'water the ferns').length, 2);
    });
  }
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
