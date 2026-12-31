// Two lows from the 2026-11-11 re-read of the Chat tab: a long name cut inside an
// emoji must not break the PDF download (L1), and an upload never sent with a
// message must not stay on disk for 90 days nor pile up without limit (L2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, readdir, readFile, writeFile, mkdir, utimes } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createChatStore, ORPHAN_AFTER_MS } from '../lib/chat-store.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { dispositionFor, PENDING_UPLOADS_MAX } from '../lib/chat-routes.mjs';

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n', 'latin1'), Buffer.alloc(64, 0x20)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const exists = p => access(p).then(() => true, () => false);
const HOUR = 3600e3, MIN = 60e3;

test('a name of 119 characters and an emoji keeps the whole emoji, and the PDF downloads (no 500)', async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const name = `${'a'.repeat(119)}\u{1F600}.pdf`;
    const up = await env.call({ method: 'POST', path: `/api/chat/attachments?name=${encodeURIComponent(name)}`, headers: { cookie: phone.cookie, 'content-type': 'application/pdf' }, body: PDF });
    assert.equal(up.status, 200, up.text);
    assert.equal(up.json.name, `${'a'.repeat(119)}\u{1F600}`, 'cut at 120 code points, the emoji whole');
    assert.ok(up.json.name.isWellFormed());
    const got = await env.call({ path: `/api/chat/attachments/${up.json.id}`, headers: { cookie: phone.cookie } });
    assert.equal(got.status, 200, got.text);
    assert.match(got.headers['content-disposition'], /^attachment; filename="a{119}_"; filename\*=UTF-8''a{119}%F0%9F%98%80$/);
  } finally { await env.close(); }
});

test('dispositionFor never throws on a lone surrogate', () => {
  const d = dispositionFor({ type: 'application/pdf', name: `x\uD83D.pdf` });
  assert.equal(d, `attachment; filename="x_.pdf"; filename*=UTF-8''x%EF%BF%BD.pdf`);
});

test('a pending upload that expires after an hour loses its file; a sent one keeps it', async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const up = async () => (await env.call({ method: 'POST', path: '/api/chat/attachments?name=p.jpg', headers: { cookie: phone.cookie, 'content-type': 'image/jpeg' }, body: JPEG })).json.id;
    const unsent = await up();
    const sent = await up();
    const m = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: 'c1', text: '', attachmentIds: [sent] } });
    assert.equal(m.status, 200, m.text);
    env.clock.t += 59 * MIN;
    assert.equal(await env.routes.sweepUploads(), 0, 'not yet an hour');
    assert.ok(await exists(env.store.attachmentPath(unsent)));
    env.clock.t += 2 * MIN;
    assert.equal(await env.routes.sweepUploads(), 1);
    assert.equal(await exists(env.store.attachmentPath(unsent)), false, 'the unsent file is gone');
    assert.ok(await exists(env.store.attachmentPath(sent)), 'the sent file stays');
    const late = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: 'c2', text: 'x', attachmentIds: [unsent] } });
    assert.equal(late.status, 400, 'an expired upload can no longer be sent');
  } finally { await env.close(); }
});

// Ultron's 12-22 L1 on NEXT §166: the sweep ran between the check and the save of a held
// message, and took the file the message then listed.
test('the sweep never takes a file of a message being saved; a save that fails puts it back', async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const up = async () => (await env.call({ method: 'POST', path: '/api/chat/attachments?name=p.jpg', headers: { cookie: phone.cookie, 'content-type': 'image/jpeg' }, body: JPEG })).json.id;
    const send = (clientId, ids) => env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId, text: 'x', attachmentIds: ids } });
    const see = id => env.call({ path: `/api/chat/attachments/${id}`, headers: { cookie: phone.cookie } });
    const append = env.store.append;
    let swept = null, during = null;
    const id = await up();
    env.clock.t += HOUR + MIN;
    env.store.append = async m => { swept = await env.routes.sweepUploads(); during = (await see(id)).status; return append(m); };
    const sent = await send('c1', [id]);
    assert.equal(sent.status, 200, sent.text);
    assert.deepEqual([swept, during], [0, 200], 'the sweep left it, and its sender still sees it');
    assert.ok(await exists(env.store.attachmentPath(id)), 'the file is there');
    assert.equal(await env.routes.sweepUploads(), 0);
    assert.equal((await see(id)).status, 200);

    // A save that fails: the file waits again, and the next tap sends it.
    const other = await up();
    env.store.append = async () => { throw new Error('disk full'); };
    assert.equal((await send('c2', [other])).status, 500);
    env.store.append = append;
    assert.equal(await env.routes.sweepUploads(), 0, 'not an hour old');
    assert.equal((await send('c2', [other])).status, 200);
    // One that never goes still expires.
    const last = await up();
    env.store.append = async () => { throw new Error('disk full'); };
    await send('c3', [last]);
    env.store.append = append;
    env.clock.t += HOUR + MIN;
    assert.equal(await env.routes.sweepUploads(), 1);
    assert.equal(await exists(env.store.attachmentPath(last)), false);
  } finally { await env.close(); }
});

test('a send that comes while the sweep is on the file before leaves with its own', async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const up = async () => (await env.call({ method: 'POST', path: '/api/chat/attachments?name=p.jpg', headers: { cookie: phone.cookie, 'content-type': 'image/jpeg' }, body: JPEG })).json.id;
    const first = await up(), second = await up();
    env.clock.t += HOUR + MIN;
    const remove = env.store.removeAttachment, append = env.store.append;
    let sent = null, removed = [];
    env.store.removeAttachment = async id => {
      removed.push(id);
      if (id === first) {
        // The send is saving, its message not yet there, when the sweep comes to its file.
        let saving; const began = new Promise(ok => { saving = ok; });
        env.store.append = async m => { saving(); await new Promise(ok => setTimeout(ok, 50)); return append(m); };
        sent = env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: 'c1', text: 'x', attachmentIds: [second] } });
        await began;
      }
      return remove(id);
    };
    await env.routes.sweepUploads();
    assert.equal((await sent).status, 200);
    assert.deepEqual(removed, [first]);
    assert.ok(await exists(env.store.attachmentPath(second)));
  } finally { await env.close(); }
});

test('two sends of one file at once: the one that fails does not put a sent file back', async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const id = (await env.call({ method: 'POST', path: '/api/chat/attachments?name=p.jpg', headers: { cookie: phone.cookie, 'content-type': 'image/jpeg' }, body: JPEG })).json.id;
    const append = env.store.append;
    const send = clientId => env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId, text: 'x', attachmentIds: [id] } });
    let fail, second;
    env.store.append = async m => {
      if (m.clientId === 'c1') { second = send('c2'); await new Promise((_, no) => { fail = no; }); }
      const done = await append(m); setTimeout(() => fail(new Error('disk full')), 20); return done;
    };
    assert.equal((await send('c1')).status, 500);
    assert.equal((await second).status, 200, 'the file was still known to the other send');
    env.store.append = append;
    const again = await send('c3');
    assert.deepEqual([again.status, again.json.gone], [400, [id]], 'no longer an upload that waits');
  } finally { await env.close(); }
});

test('two sends of one file at once: one fails while the other still saves, and the sweep leaves the file for good', async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const id = (await env.call({ method: 'POST', path: '/api/chat/attachments?name=p.jpg', headers: { cookie: phone.cookie, 'content-type': 'image/jpeg' }, body: JPEG })).json.id;
    const append = env.store.append;
    const send = clientId => env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId, text: 'x', attachmentIds: [id] } });
    let fail, second, go;
    const held = new Promise(ok => { go = ok; });
    env.store.append = async m => {
      if (m.clientId === 'c1') { second = send('c2'); await new Promise((_, no) => { fail = no; }); }
      fail(new Error('disk full')); await held; return append(m);
    };
    assert.equal((await send('c1')).status, 500);
    env.clock.t += HOUR + MIN;
    assert.equal(await env.routes.sweepUploads(), 0, 'the other send is still saving it');
    go();
    assert.equal((await second).status, 200);
    env.clock.t += HOUR + MIN;
    assert.equal(await env.routes.sweepUploads(), 0, 'and it is a message\'s now');
    assert.ok(await exists(env.store.attachmentPath(id)));
  } finally { await env.close(); }
});

test('an upload sweeps the expired ones first', async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const body = { headers: { cookie: phone.cookie, 'content-type': 'image/jpeg' }, body: JPEG };
    const first = (await env.call({ method: 'POST', path: '/api/chat/attachments', ...body })).json.id;
    env.clock.t += HOUR + 1;
    assert.equal((await env.call({ method: 'POST', path: '/api/chat/attachments', ...body })).status, 200);
    assert.equal(await exists(env.store.attachmentPath(first)), false);
  } finally { await env.close(); }
});

test(`at most ${PENDING_UPLOADS_MAX} uploads wait per device (429 past it, nothing written); another device and an expiry free room`, async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const pad = await env.pair('pad');
    const up = who => env.call({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: who.cookie, 'content-type': 'image/jpeg' }, body: JPEG });
    for (let i = 0; i < PENDING_UPLOADS_MAX; i++) assert.equal((await up(phone)).status, 200, `upload ${i + 1}`);
    const files = async () => (await readdir(dirname(env.store.attachmentPath('0'.repeat(32))))).length;
    const before = await files();
    const refused = await up(phone);
    assert.equal(refused.status, 429);
    assert.equal(await files(), before, 'nothing written');
    assert.match(refused.json.error, /at most 8 files/);
    assert.equal((await up(pad)).status, 200, 'the cap is per device');
    env.clock.t += HOUR + 1;
    assert.equal((await up(phone)).status, 200, 'room again once the old ones expire');
  } finally { await env.close(); }
});

test('a pending upload sent with a message frees its place under the cap', async () => {
  const env = await makeChatEnv();
  try {
    const phone = await env.pair('phone');
    const up = () => env.call({ method: 'POST', path: '/api/chat/attachments', headers: { cookie: phone.cookie, 'content-type': 'image/jpeg' }, body: JPEG });
    const ids = [];
    for (let i = 0; i < PENDING_UPLOADS_MAX; i++) ids.push((await up()).json.id);
    assert.equal((await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: 'c1', text: '', attachmentIds: ids.slice(0, 4) } })).status, 200);
    assert.equal((await up()).status, 200);
  } finally { await env.close(); }
});

test('the store never removes a file a message carries', async () => {
  const env = await makeChatEnv();
  try {
    const a = await env.store.putAttachment({ name: 'p.jpg', type: 'image/jpeg', data: JPEG });
    const b = await env.store.putAttachment({ name: 'q.jpg', type: 'image/jpeg', data: JPEG });
    await env.store.append({ from: 'jeff', kind: 'chat', text: '', clientId: 'c1', attachments: [a] });
    assert.equal(await env.store.removeAttachment(a.id), false);
    assert.ok(await exists(env.store.attachmentPath(a.id)));
    assert.equal(await env.store.removeAttachment(b.id), true);
    assert.equal(await exists(env.store.attachmentPath(b.id)), false);
    assert.equal(await env.store.removeAttachment('../x'), false);
  } finally { await env.close(); }
});

test('an upload the Mac can\'t store is a 507 that says so in fixed words, with nothing of the path in it, and is logged', async () => {
  const env = await makeChatEnv(), error = console.error, logged = [];
  console.error = (...a) => { logged.push(a); };
  try {
    const phone = await env.pair('phone'), put = env.store.putAttachment;
    const up = (type, body, more = {}) => env.call({ method: 'POST', path: '/api/chat/attachments?name=p', headers: { cookie: phone.cookie, 'content-type': type, ...more }, body });
    env.store.putAttachment = async () => { throw Object.assign(new Error('ENOSPC: write /private/somewhere'), { code: 'ENOSPC' }); };
    for (const r of [await up('image/jpeg', JPEG), await up('text/plain', Buffer.from('The far bed'), { 'x-jos-paste': '1' })]) assert.deepEqual([r.status, r.json], [507, { error: 'the Mac could not store that file. Try again in a moment' }]);
    assert.deepEqual(logged.map(a => [a[0], a[1].code]), Array(2).fill(['chat: an upload could not be stored', 'ENOSPC']));
    env.store.putAttachment = async () => { throw Object.assign(new Error('the file is over 10 MB'), { status: 413 }); };
    const big = await up('image/jpeg', JPEG);
    assert.deepEqual([big.status, big.json, logged.length], [413, { error: 'the file is over 10 MB' }, 2], 'the store\'s own no keeps its words');
    env.store.putAttachment = put;
    assert.equal((await up('image/jpeg', JPEG)).status, 200);
  } finally { console.error = error; await env.close(); }
});

// Ultron's 2026-11-11 review of jos/push, low 6: the pending list lives in memory,
// so an upload never sent before a stop stays on disk for 90 days unless the next
// start removes it.
test('at start, a file no message carries and older than an hour is removed; a carried, young or foreign one stays', async () => {
  const env = await makeChatEnv();
  try {
    const put = name => env.store.putAttachment({ name, type: 'image/jpeg', data: JPEG });
    const carried = await put('a.jpg');
    const orphan = await put('b.jpg');
    const young = await put('c.jpg');
    await env.store.append({ from: 'jeff', kind: 'chat', text: '', clientId: 'c1', attachments: [carried] });
    const files = dirname(env.store.attachmentPath(carried.id));
    const old = new Date(env.clock.t - HOUR - MIN);
    const recent = new Date(env.clock.t - HOUR + MIN);
    const notAnId = join(files, 'notes.txt');
    const dirLikeId = join(files, 'f'.repeat(32));
    await writeFile(notAnId, 'x');
    await mkdir(dirLikeId);
    for (const p of [env.store.attachmentPath(carried.id), env.store.attachmentPath(orphan.id), notAnId, dirLikeId]) await utimes(p, old, old);
    await utimes(env.store.attachmentPath(young.id), recent, recent);
    // A new run over the same folder: the pending list is gone with the old one.
    const again = createChatStore({ dir: dirname(files), now: env.now });
    await again.load();
    assert.equal(await again.pruneOrphans(), 1);
    assert.equal(await exists(env.store.attachmentPath(orphan.id)), false, 'the unsent upload went');
    assert.ok(await exists(env.store.attachmentPath(carried.id)), 'a message carries this one');
    assert.ok(await exists(env.store.attachmentPath(young.id)), 'under an hour old');
    assert.ok(await exists(notAnId) && await exists(dirLikeId), 'only attachment files are touched');
    env.clock.t += 2 * MIN;
    assert.equal(await again.pruneOrphans(), 1, 'the young one goes once it is past the hour');
    assert.equal(ORPHAN_AFTER_MS, HOUR);
  } finally { await env.close(); }
});

test('server.mjs removes orphaned uploads at start, after the store has loaded and before the routes take uploads', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const load = src.indexOf('await chatStore.load()');
  const prune = src.indexOf('await chatStore.pruneOrphans()');
  const routes = src.indexOf('createChatRoutes({');
  assert.ok(load > 0 && prune > load && routes > prune, 'load, then pruneOrphans, then the routes');
});
