// The page's files on their way to a message (NEXT §166): a HEIC the browser could not read is
// made a JPEG or refused, and never kept as it came (board 851e7078); and a held message whose
// uploads are gone goes with its files, once, late as it is (board 3076dfea), here with the page's
// own code (web lib/orbit/send-files.js) over the real routes. Every photo and word is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { request } from 'node:http';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { HEIC_SAY, PENDING_UPLOADS_MAX } from '../lib/chat-routes.mjs';
import { CONVERSIONS_PER_WINDOW, CONVERSIONS_PER_DAY } from '../lib/heic-convert.mjs';
import { ATTACHMENT_MAX_BYTES } from '../lib/chat-store.mjs';
import { sendWithFiles } from '../../web/src/lib/orbit/send-files.js';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const PLACE = 'INVENTED-PLACE';
const seg = (marker, text) => { const b = Buffer.from(text, 'latin1'); const h = Buffer.from([0xff, marker, 0, 0]); h.writeUInt16BE(b.length + 2, 2); return Buffer.concat([h, b]); };
const jpegOf = (words, meta = '') => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, 'JFIF\0'), ...(meta ? [seg(0xe1, `Exif\0\0${meta}`)] : []), seg(0xda, 'scan'), Buffer.from(words), Buffer.from([0xff, 0xd9])]);
const JPEG = jpegOf('photo');
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x24]), Buffer.from('ftypheic'), Buffer.from(PLACE), Buffer.alloc(40, 1)]);
const PDF = Buffer.from('%PDF-1.7\n and so on');

async function setup(t, routes = {}) {
  const lines = [];
  const env = await makeChatEnv({ routes: { log: l => lines.push(l), ...routes } });
  t.after(() => env.close());
  const who = await env.pair('desk');
  const up = (body = HEIC, { type = 'image/heic', name = 'IMG_1.HEIC', as = who } = {}) => env.call({ method: 'POST', path: `/api/chat/attachments?name=${encodeURIComponent(name)}`, headers: { cookie: as.cookie, 'content-type': type }, body });
  const files = async () => (await readdir(dirname(env.store.attachmentPath('0'.repeat(32))))).length;
  return { env, who, lines, up, files };
}

test('a HEIC upload is kept as a JPEG, under a JPEG\'s name, without what the camera wrote', async t => {
  const seen = [];
  const { env, who, up } = await setup(t, { convertHeic: async data => { seen.push(data); return jpegOf('converted', PLACE); } });
  const r = await up();
  assert.deepEqual([r.status, r.json.name, r.json.type, r.json.bytes], [200, 'IMG_1.jpg', 'image/jpeg', jpegOf('converted').length]);
  assert.ok(seen.length === 1 && seen[0].equals(HEIC), 'the converter gets it whole');
  const kept = await readFile(env.store.attachmentPath(r.json.id));
  assert.ok(kept.equals(jpegOf('converted')) && !kept.includes(PLACE));
  // The bytes decide, not the type or the name; and one with no name or only an ending gets one.
  for (const [opts, name] of [[{ type: 'image/jpeg', name: 'IMG_2.jpeg' }, 'IMG_2.jpg'], [{ name: '.heic' }, 'photo.jpg'], [{ name: 'a.b.heif' }, 'a.b.jpg']]) assert.equal((await up(HEIC, opts)).json.name, name);
  assert.equal(seen.length, 4);
  // Nothing else goes near the converter.
  assert.deepEqual([(await up(JPEG, { type: 'image/jpeg', name: 'p.jpg' })).json.type, (await up(PDF, { type: 'application/pdf', name: 'p.pdf' })).json.type], ['image/jpeg', 'application/pdf']);
  assert.equal(seen.length, 4);
  // And it goes out on a message like any photo.
  const sent = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: who.cookie }, body: { clientId: 'c1', text: '', attachmentIds: [r.json.id] } });
  assert.equal(sent.status, 200, sent.text);
  assert.deepEqual(env.store.get(sent.json.id).attachments.map(a => a.type), ['image/jpeg']);
});

test('a HEIC that is not converted is refused in words, and nothing of it is kept', async t => {
  let answer = null;
  const { up, files, lines } = await setup(t, { convertHeic: () => answer() });
  for (const [bad, why] of [[async () => { throw new Error('sips failed at /private/x'); }, 'failed'], [async () => { throw Object.assign(new Error('x'), { reason: 'timeout' }); }, 'timeout'],
    [async () => { throw Object.assign(new Error('x'), { reason: 'too large' }); }, 'too large'], [async () => { throw Object.assign(new Error('x'), { reason: 'in.heic is odd' }); }, 'failed'],
    [async () => HEIC, 'failed'], [async () => null, 'failed'], [async () => jpegOf('cut', PLACE).subarray(0, 40), 'failed']]) {
    answer = bad;
    const r = await up();
    assert.deepEqual([r.status, r.json.error, lines.at(-1)], [415, HEIC_SAY.failed, `chat: a HEIC photo from desk could not be converted (${why})`]);
  }
  answer = async () => jpegOf('x'.repeat(ATTACHMENT_MAX_BYTES));
  assert.equal((await up()).status, 413, 'the store\'s own cap holds for what came out');
  assert.equal(await files(), 0);
  // With the conversion off: refused too, where it was kept as it came.
  const off = await setup(t);
  const r = await off.up();
  assert.deepEqual([r.status, r.json.error, await off.files()], [415, HEIC_SAY.off, 0]);
});

test('conversions are counted for each device, 30 in 10 minutes and 200 a day, failed ones too', async t => {
  let ran = 0;
  const { env, up } = await setup(t, { convertHeic: async () => { ran++; throw new Error('no'); } });
  const pad = await env.pair('pad');
  for (let i = 0; i < CONVERSIONS_PER_WINDOW; i++) assert.equal((await up()).status, 415);
  const over = await up();
  assert.deepEqual([over.status, over.json.error, ran], [429, HEIC_SAY.many, CONVERSIONS_PER_WINDOW]);
  assert.equal((await up(HEIC, { as: pad })).status, 415, 'the other device has its own count');
  assert.equal((await up(JPEG, { type: 'image/jpeg' })).status, 200, 'a photo that needs none still goes');
  env.clock.t += 10 * MIN - 1;
  assert.equal((await up()).status, 429);
  const start = env.clock.t + 1 - 10 * MIN;
  env.clock.t += 1;
  for (let n = CONVERSIONS_PER_WINDOW; n < CONVERSIONS_PER_DAY; n++) { if (n % CONVERSIONS_PER_WINDOW === 0) env.clock.t += 10 * MIN; assert.equal((await up()).status, 415, String(n)); }
  env.clock.t += HOUR;
  assert.equal((await up()).status, 429, 'the day\'s');
  env.clock.t = start + DAY;
  assert.equal((await up()).status, 415);
});

test('photos being converted count among the uploads that wait, and a device revoked meanwhile keeps nothing', async t => {
  const holds = [];
  const { env, who, up, files } = await setup(t, { convertHeic: () => new Promise(ok => holds.push(ok)) });
  const all = Array.from({ length: PENDING_UPLOADS_MAX + 2 }, () => up());
  const settle = async n => { for (let i = 0; i < 400 && holds.length < n; i++) await new Promise(ok => setTimeout(ok, 5)); };
  await settle(PENDING_UPLOADS_MAX);
  assert.equal((await up(JPEG, { type: 'image/jpeg' })).status, 429);
  assert.equal(holds.length, PENDING_UPLOADS_MAX, 'no more bytes than that are held');
  holds.slice(0, -1).forEach(ok => ok(jpegOf('one')));
  for (let i = 0; i < 400 && (await files()) < PENDING_UPLOADS_MAX - 1; i++) await new Promise(ok => setTimeout(ok, 5));
  assert.equal((await env.devices.revoke(who.id)).ok, true);
  holds.at(-1)(jpegOf('late'));
  const codes = (await Promise.all(all)).map(r => r.status).sort();
  assert.deepEqual(codes, [...Array(PENDING_UPLOADS_MAX - 1).fill(200), 401, 429, 429]);
  assert.equal(await files(), PENDING_UPLOADS_MAX - 1);
});

test('uploads that all begin before the first is read are held to the same number', async t => {
  const holds = [];
  const { env, who } = await setup(t, { convertHeic: () => new Promise(ok => holds.push(ok)) });
  const open = Array.from({ length: PENDING_UPLOADS_MAX + 3 }, () => {
    const req = request({ host: '127.0.0.1', port: env.port, method: 'POST', path: '/api/chat/attachments?name=a.heic', headers: { cookie: who.cookie, 'content-type': 'image/heic', 'content-length': HEIC.length } });
    req.flushHeaders();
    return { req, done: new Promise((ok, no) => { req.on('response', res => { res.resume(); ok(res.statusCode); }); req.on('error', no); }) };
  });
  await new Promise(ok => setTimeout(ok, 150));
  for (const { req } of open) req.end(HEIC);
  await new Promise(ok => setTimeout(ok, 150));
  assert.equal(holds.length, PENDING_UPLOADS_MAX);
  holds.forEach(ok => ok(jpegOf('one')));
  assert.deepEqual((await Promise.all(open.map(o => o.done))).sort(), [...Array(PENDING_UPLOADS_MAX).fill(200), 429, 429, 429]);
});

// ---- a held message ----

const thrown = async r => { if (r.status !== 200) throw Object.assign(new Error(r.json?.error), { status: r.status, body: r.json }); return r.json; };
function page(env, who) {
  const p = { uploads: 0 };
  p.upload = async (blob, name) => { p.uploads++; return thrown(await env.call({ method: 'POST', path: `/api/chat/attachments?name=${name}`, headers: { cookie: who.cookie, 'content-type': blob.type }, body: Buffer.from(await blob.arrayBuffer()) })); };
  p.send = async body => thrown(await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: who.cookie }, body }));
  p.go = (m, over = {}) => sendWithFiles(m, { confirmed: true, upload: p.upload, send: p.send, patch: x => Object.assign(m, x), ...over });
  return p;
}
const held = env => ({ clientId: 'p_held', text: 'Two photos of the shelf', at: env.clock.t, files: ['a', 'b'].map(n => ({ name: `${n}.jpg`, blob: new Blob([jpegOf(n)], { type: 'image/jpeg' }) })), attachmentIds: [], voice: null });

test('a message held past the hour: Send now brings its photos again, and it is stored once, late', async t => {
  const { env, who, files } = await setup(t);
  const p = page(env, who), m = held(env), written = m.at;
  // Its uploads went through and its own request did not.
  await assert.rejects(p.go(m, { confirmed: false, send: async () => { throw new TypeError('Load failed'); } }));
  assert.deepEqual([p.uploads, await files()], [2, 2]);
  const first = [...m.attachmentIds];
  env.clock.t += HOUR + MIN;
  await env.routes.sweepUploads();
  assert.equal(await files(), 0);
  // What the server says of them.
  const no = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: who.cookie }, body: { clientId: 'p_held', text: 'x', attachmentIds: first, confirmed: true } });
  assert.deepEqual([no.status, no.json], [400, { error: 'an attachment id is unknown or belongs to another device', gone: first }]);
  // Two taps at once, even with the page's own guard gone: one message, with its photos.
  const [a, b] = await Promise.all([p.go({ ...m }), p.go({ ...m })]);
  assert.equal(a.id, b.id);
  const mine = env.store.list({ after: 0 }).filter(x => x.from === 'jeff');
  assert.equal(mine.length, 1);
  assert.deepEqual(await Promise.all(mine[0].attachments.map(async x => (await readFile(env.store.attachmentPath(x.id))).equals(jpegOf(x.name[0])))), [true, true]);
  assert.deepEqual([mine[0].text, mine[0].meta.composedAt], ['Two photos of the shelf', written], 'and it says when it was written');
});

test('only the uploads that are gone are named, another device\'s too; a first try that is late still waits for the tap', async t => {
  const { env, who } = await setup(t);
  const pad = await env.pair('pad');
  const mine = await page(env, who).upload(new Blob([JPEG], { type: 'image/jpeg' }), 'a.jpg');
  const theirs = await page(env, pad).upload(new Blob([JPEG], { type: 'image/jpeg' }), 'b.jpg');
  const r = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: who.cookie }, body: { clientId: 'c9', text: 'x', attachmentIds: [mine.id, theirs.id] } });
  assert.deepEqual([r.status, r.json.gone], [400, [theirs.id]]);
  const p = page(env, who), m = { ...held(env), attachmentIds: ['0'.repeat(32), '1'.repeat(32)] };
  env.clock.t += 6 * MIN;
  await assert.rejects(p.go(m, { confirmed: false }), err => err.status === 409 && err.body.stale === true);
  assert.equal(env.store.list({ after: 0 }).filter(x => x.from === 'jeff').length, 0);
  await p.go(m);
  assert.deepEqual([p.uploads, env.store.list({ after: 0 }).filter(x => x.from === 'jeff').length], [2, 1]);
});
