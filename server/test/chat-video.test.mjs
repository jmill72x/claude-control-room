// A video of Jarvis's in Chat (docs/readme/a-video-in-chat.md): taken on his reply alone, by its bytes, and served in
// byte ranges to a paired device. The "films" are a few invented header bytes. Ports: free ones on loopback.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { open, readdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { call, makeChatEnv } from './helpers/chat-env.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_TTL_MS, sniffAudio, sniffType, sniffVideo, VIDEO_TYPE } from '../lib/chat-store.mjs';
import { dispositionFor } from '../lib/chat-routes.mjs';
import { readPart } from '../lib/file-part.mjs';
import { CONTENT_SECURITY_POLICY } from '../lib/static.mjs';

// An `ftyp` box of 24 bytes with this brand, and bytes after it to `size`.
const mp4 = (brand = 'isom', size = 200) => {
  const b = Buffer.from(Array.from({ length: size }, (_, i) => i % 251));
  b.writeUInt32BE(24, 0);
  b.write(`ftyp${brand}\0\0\x02\0isomavc1`, 4, 'latin1');
  return b;
};
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);

async function world(t) {
  const env = await makeChatEnv();
  t.after(() => env.close());
  const router = createSocketRouter({ store: env.store, now: env.now, log: () => {} });
  const server = createServer((req, res) => router.handler(req, res));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); return new Promise(r => server.close(r)); });
  const { port } = server.address();
  const { token } = (await call({ port, method: 'POST', path: '/v1/hello', body: { pid: 1 } })).json;
  const w = { env, n: 0, phone: await env.pair('phone') };
  w.reply = (data, type = VIDEO_TYPE, name = 'teapot.mp4') => call({
    port, method: 'POST', path: '/v1/reply', headers: { [SESSION_HEADER]: token },
    body: { clientId: `r-${w.n += 1}`, text: 'A teapot that turns', files: [{ name, type, data: data.toString('base64') }] }
  });
  w.last = () => env.store.list({ after: 0, limit: 100 }).at(-1)?.attachments[0];
  w.get = (id, range, cookie = w.phone.cookie) => env.call({ path: `/api/chat/attachments/${id}`, headers: { ...(cookie ? { cookie } : {}), ...(range ? { range } : {}) } });
  w.files = async () => (await readdir(join(env.dir, 'chat', 'files'))).length;
  return w;
}

test('what the first bytes must say: a whole ftyp box with a brand of MP4 video', () => {
  for (const brand of ['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'avc1', 'mp41', 'mp42', 'M4V ']) assert.equal(sniffVideo(mp4(brand)), VIDEO_TYPE, brand);
  for (const brand of ['qt  ', 'M4A ', 'heic', 'mif1', 'ISOM']) assert.equal(sniffVideo(mp4(brand)), null, brand);
  for (const size of [0, 1, 15, 201, 0xffffffff]) { const b = mp4(); b.writeUInt32BE(size, 0); assert.equal(sniffVideo(b), null, `a box of ${size}`); }
  for (const b of [PNG, Buffer.from('<html>ftypisom</html>'), mp4().subarray(0, 15), Buffer.alloc(0), 'ftypisom', null]) assert.equal(sniffVideo(b), null);
  assert.deepEqual([sniffType(mp4()), sniffAudio(mp4('M4V '))], [null, null], 'no other way in learns of it');
});

test('a reply of Jarvis\'s carries one, and a paired device alone gets it', async t => {
  const w = await world(t), film = mp4();
  const r = await w.reply(film);
  assert.equal(r.status, 200, r.text);
  const a = w.last();
  assert.deepEqual([a.name, a.type, a.bytes], ['teapot.mp4', 'video/mp4', film.length]);
  const whole = await w.get(a.id);
  assert.equal(whole.status, 200);
  const head = { 'content-type': 'video/mp4', 'content-length': String(film.length), 'accept-ranges': 'bytes', 'content-disposition': 'attachment; filename="teapot.mp4"; filename*=UTF-8\'\'teapot.mp4', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-origin' };
  for (const [k, v] of Object.entries(head)) assert.equal(whole.headers[k], v, k);
  const other = await w.env.pair('tablet');
  assert.equal((await w.get(a.id, 'bytes=0-1', other.cookie)).status, 206, 'as a picture, on every paired device');
  for (const range of [undefined, 'bytes=0-1']) assert.equal((await w.get(a.id, range, null)).status, 401);
  assert.equal((await w.env.devices.revoke(other.id)).ok, true);
  assert.equal((await w.get(a.id, 'bytes=0-1', other.cookie)).status, 401);
});

test('byte ranges, as Safari asks for them: 206 with the part, 416 past the end, the whole for what is no range', async t => {
  const w = await world(t), film = mp4(), n = film.length;
  await w.reply(film);
  const { id } = w.last();
  for (const [range, from, to] of [['bytes=0-1', 0, 1], ['bytes=0-', 0, n - 1], ['bytes=50-99', 50, 99], [`bytes=${n - 1}-`, n - 1, n - 1], ['bytes=150-9999', 150, n - 1], ['bytes=-7', n - 7, n - 1]]) {
    // As bytes, not as text.
    const res = await fetch(`http://127.0.0.1:${w.env.port}/api/chat/attachments/${id}`, { headers: { cookie: w.phone.cookie, range } });
    assert.equal(res.status, 206, range);
    assert.equal(res.headers.get('content-range'), `bytes ${from}-${to}/${n}`, range);
    assert.equal(res.headers.get('content-length'), String(to - from + 1), range);
    assert.equal(res.headers.get('content-type'), 'video/mp4');
    assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(film.subarray(from, to + 1)), range);
  }
  for (const range of [`bytes=${n}-`, 'bytes=9999-10000', 'bytes=-0']) {
    const r = await w.get(id, range);
    assert.deepEqual([r.status, r.headers['content-range'], r.text], [416, `bytes */${n}`, ''], range);
  }
  for (const range of ['bytes=9-3', 'bytes=0-1,4-5', 'lines=0-1']) assert.equal((await w.get(id, range)).status, 200, range);
});

test('only the part asked for is read from the disk, and the file is closed on every way out', async t => {
  const w = await world(t), path = join(w.env.dir, 'film'), film = mp4();
  await writeFile(path, film);
  const seen = { read: 0, closed: 0 };
  // The real file, a few bytes at a time; `fail` breaks one step of it.
  const openFile = fail => async (...args) => {
    const f = await open(...args);
    return {
      stat: async () => { if (fail === 'stat') throw new Error('no'); const { size } = await f.stat(); return { size: fail === 'short' ? size + 10 : size }; },
      read: async (b, at, n, from) => { if (fail === 'read') throw new Error('no'); const r = await f.read(b, at, Math.min(n, 7), from); seen.read += r.bytesRead; return r; },
      close: async () => { seen.closed += 1; await f.close(); }
    };
  };
  const ask = async (header, fail) => { seen.read = 0; seen.closed = 0; return readPart(path, header, { openFile: openFile(fail) }); };
  for (const [header, from, to] of [['bytes=0-1', 0, 1], ['bytes=50-99', 50, 99], ['bytes=-7', film.length - 7, film.length - 1], [undefined, 0, film.length - 1]]) {
    const r = await ask(header);
    assert.ok(r.part.equals(film.subarray(from, to + 1)), header);
    assert.deepEqual([r.size, seen.read, seen.closed], [film.length, to - from + 1, 1], header);
  }
  assert.deepEqual([await ask('bytes=9999-'), seen.read, seen.closed], [{ size: film.length, range: 'unsatisfiable', part: null }, 0, 1]);
  for (const fail of ['stat', 'read', 'short']) { await assert.rejects(ask(undefined, fail)); assert.equal(seen.closed, 1, fail); }
  await assert.rejects(readPart(join(w.env.dir, 'none'), 'bytes=0-1'));
});

test('opened by itself it is a download under its name; a voice note is not', () => {
  assert.equal(dispositionFor({ type: VIDEO_TYPE, name: 'a tea"pot\u{1F33F}.mp4' }), 'attachment; filename="a tea_pot__.mp4"; filename*=UTF-8\'\'a%20tea%22pot%F0%9F%8C%BF.mp4');
  assert.match(dispositionFor({ type: VIDEO_TYPE }), /filename="video\.mp4"/);
  assert.equal(dispositionFor({ type: 'audio/mp4', name: 'voice-note.m4a' }), 'inline');
});

test('wrong bytes, another type\'s name and a file too large are refused, and nothing of them is kept', async t => {
  const w = await world(t);
  for (const [data, type] of [[Buffer.from('<html><script>x()</script></html>'), 'video/mp4'], [mp4('qt  '), 'video/mp4'], [mp4('M4A '), 'video/mp4'], [mp4(), 'audio/mp4'], [mp4(), 'video/quicktime'], [mp4(), null]]) {
    const r = await w.reply(data, type);
    assert.equal(r.status, 415, `${type}`);
    assert.match(r.json.error, /mp4 video/);
  }
  assert.equal((await w.reply(mp4('isom', ATTACHMENT_MAX_BYTES + 1))).status, 413);
  assert.deepEqual([await w.files(), w.last()], [0, undefined]);
  assert.equal((await w.reply(mp4('isom', ATTACHMENT_MAX_BYTES))).status, 200, '10 MB exactly');
  // The bytes decide, as for any picture.
  assert.equal((await w.reply(PNG)).status, 200);
  assert.equal(w.last().type, 'image/png');
});

test('the page sends none, and the store takes one only from the reply', async t => {
  const w = await world(t);
  for (const type of ['video/mp4', 'image/jpeg', 'audio/mp4']) {
    const up = await w.env.call({ method: 'POST', path: '/api/chat/attachments?name=teapot.mp4', headers: { cookie: w.phone.cookie, 'content-type': type }, body: mp4('avc1') });
    assert.equal(up.status, 415, type);
  }
  for (const more of [{}, { audio: true }, { video: 'yes' }]) await assert.rejects(w.env.store.putAttachment({ name: 'a.mp4', type: 'video/mp4', data: mp4('avc1'), ...more }), { status: 415 });
  assert.equal(await w.files(), 0);
});

test('it goes after 90 days like any file, and then says so', async t => {
  const w = await world(t);
  await w.reply(mp4());
  const { id } = w.last(), path = w.env.store.attachmentPath(id);
  const aged = ms => utimes(path, new Date(w.env.clock.t - ms), new Date(w.env.clock.t - ms));
  await aged(ATTACHMENT_TTL_MS - 1000);
  assert.equal(await w.env.store.pruneAttachments(), 0);
  await aged(ATTACHMENT_TTL_MS + 1000);
  assert.equal(await w.env.store.pruneAttachments(), 1);
  for (const range of ['bytes=0-1', 'bytes=9999-', undefined]) assert.equal((await w.get(id, range)).status, 410);
});

test('the page\'s policy lets it play a video of this server and no other', () => {
  assert.match(CONTENT_SECURITY_POLICY, /^default-src 'self';/);
  assert.doesNotMatch(CONTENT_SECURITY_POLICY, /media-src/);
});
