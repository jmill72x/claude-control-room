// The pack for the Pi (lib/pi-pack.mjs, lib/pi-words.mjs; docs/readme/a-pack-for-the-pi.md). Every key, device,
// address and name here is made up, each socket is in a temp folder, and nothing is sent anywhere.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto';
import { connect, createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createDeviceStore } from '../lib/chat-devices.mjs';
import { payloadFor } from '../lib/chat-push.mjs';
import { b64u, decrypt, newVapidKeys, vapidKeys, verifyVapidJwt } from '../lib/webpush.mjs';
import { PI_MESSAGES, PI_TAG } from '../lib/pi-words.mjs';
import { createPiPackHandler, isPhone, makePack, openPackSocket as openSocket, readPiPackConfig, signedPack, startPiPack, createPackWatch, NOBODY_WORDS, PASSES, PASS_MS, PI_PACK_MAX, PI_PACK_SOCKET } from '../lib/pi-pack.mjs';
import { readRecoverConfig } from '../lib/jarvis-recover.mjs';
import { shortTmp } from './helpers/temp.mjs';
import { viaSocket } from './helpers/unix-fetch.mjs';
import * as noLivePort from './helpers/no-live-port.mjs';

const SITE = 'https://example-host.example-tailnet.ts.net';
const NOW = Date.UTC(2031, 4, 6, 7, 8, 9, 250);
const WEEK_S = 7 * 24 * 3600;
const HOUR_S = 3600;
const SUBJECT = 'mailto:owner@example.com';
const newVapid = () => ({ ...vapidKeys(newVapidKeys().privateKey), subject: SUBJECT });

const folders = [], opened = [];
after(async () => {
  for (const o of opened) await o.close();
  for (const dir of folders) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});
// Each one that opened is closed at the end, so that a failed check never leaves the run hanging on it.
const openPackSocket = async opts => { const r = await openSocket(opts); if (r.server) opened.push(r); return r; };
// A 0700 folder with the devices' file in it and room for a socket (104 bytes at most, its first name too).
async function folder() {
  const dir = await mkdtemp(join(shortTmp(), 'pp-'));
  folders.push(dir);
  await chmod(dir, 0o700);
  return dir;
}
// A device as the store keeps it, and the key that only it has.
function device(name, more = {}) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const id = randomBytes(8).toString('hex');
  const push = { endpoint: `https://web.push.apple.com/${randomBytes(24).toString('base64url')}`, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) }, origin: SITE, at: 1 };
  return { row: { id, name, tokenSha256: 'a'.repeat(64), createdAt: 1, push, ...more }, open: body => JSON.parse(decrypt({ body: Buffer.from(body, 'base64'), uaPrivate: ecdh.getPrivateKey(), authSecret: auth }).toString('utf8')) };
}
async function storeOf(...devices) {
  const dir = await folder();
  const path = join(dir, 'devices.json');
  await writeFile(path, JSON.stringify(devices.map(d => d.row)), { mode: 0o600 });
  const store = createDeviceStore({ path });
  await store.load();
  return store;
}

// Whether `signature` (base64url) is the key's own over exactly these bytes. Written out here, so that it isn't the
// server's own code that says so.
function signedBy(publicKey, bytes, signature) {
  const pub = Buffer.from(publicKey, 'base64url');
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33, 65).toString('base64url') }, format: 'jwk' });
  return verify('sha256', Buffer.from(bytes), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
}
const BEFORE = 'jarvisos-pi-pack-2\n';
// What the Pi checks before it keeps a pack, and that nothing beside the agreed fields is in it. `key`: the public
// key it was given at its start.
function asThePiReadsIt(text, { now, key }) {
  assert.ok(Buffer.byteLength(text) <= 64 * 1024);
  const [line, signature, ...rest] = text.split('\n');
  assert.deepEqual(rest, [''], 'two lines, each with its line break');
  assert.ok(/^[A-Za-z0-9_-]{86}$/.test(signature) && signedBy(key, BEFORE + line, signature), 'the whole pack is signed');
  const pack = JSON.parse(line);
  assert.deepEqual(Object.keys(pack).sort(), ['devices', 'made', 'passes', 'v']);
  assert.equal(pack.v, 2);
  assert.ok(Number.isSafeInteger(pack.made) && Math.abs(pack.made - now / 1000) < 600);
  assert.ok(pack.passes.length <= 8 && pack.devices.length >= 1 && pack.devices.length <= 4);
  for (const p of pack.passes) {
    assert.deepEqual(Object.keys(p).sort(), ['authorization', 'from', 'to']);
    assert.ok(Number.isSafeInteger(p.from) && Number.isSafeInteger(p.to) && p.to > p.from && p.to - p.from <= 23 * HOUR_S && p.to <= pack.made + 8 * 24 * HOUR_S);
    assert.ok(/^vapid t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+, k=[A-Za-z0-9_-]{87}$/.test(p.authorization), 'the whole header value');
  }
  for (const d of pack.devices) {
    assert.deepEqual(Object.keys(d).sort(), ['endpoint', 'kind', 'messages']);
    assert.equal(d.kind, 'iphone');
    assert.ok(/^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9_-]+$/.test(d.endpoint), 'the address');
    assert.deepEqual(Object.keys(d.messages), ['off', 'unlock', 'login', 'back', 'test']);
    for (const m of Object.values(d.messages)) {
      assert.deepEqual(Object.keys(m).sort(), ['body', 'ttl', 'urgency']);
      assert.equal(Buffer.from(m.body, 'base64').toString('base64'), m.body, 'base64 with its padding');
    }
  }
  return pack;
}

test('the setting: on only with "enabled": true, and absent in a config that never heard of it', () => {
  assert.deepEqual(readPiPackConfig({}), { on: false, problems: [] });
  assert.deepEqual(readPiPackConfig(null), { on: false, problems: [] });
  assert.deepEqual(readPiPackConfig({ piPack: { enabled: true } }), { on: true, problems: [] });
  assert.deepEqual(readPiPackConfig({ piPack: { enabled: false } }), { on: false, problems: [] });
  assert.deepEqual(readPiPackConfig({ piPack: {} }), { on: false, problems: [] });
  for (const value of ['true', 1, 'on', null, [], {}]) {
    const r = readPiPackConfig({ piPack: { enabled: value } });
    assert.equal(r.on, false, JSON.stringify(value));
    assert.equal(r.problems.length, 1, JSON.stringify(value));
  }
  for (const value of [true, 'on', 1, [true]]) {
    const r = readPiPackConfig({ piPack: value });
    assert.equal(r.on, false, JSON.stringify(value));
    assert.equal(r.problems.length, 1, JSON.stringify(value));
  }
  const odd = readPiPackConfig({ piPack: { enabled: true, secretword: 'x' } });
  assert.equal(odd.on, true);
  assert.ok(odd.problems.length === 1 && !odd.problems[0].includes('secretword'), 'a key that is no setting is told of, and not repeated');
  // The template has it, off.
  const example = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));
  assert.deepEqual(example.piPack, { enabled: false });
  assert.deepEqual(readRecoverConfig(example).problems, []);
});

test('the pack holds the iPhones that take notifications now, and no other device', async () => {
  const phone = device('Sam’s iPhone'), second = device('iPhone 2');
  const store = await storeOf(
    phone, second, device('Sam’s iPad'), device('Studio Mac'), device('This device'),
    device('Old iPhone', { revokedAt: 5 }), device('Quiet iPhone', { push: null }), device('iPad, not iPhone')
  );
  const vapid = newVapid();
  const { pack, leftOut } = makePack({ devices: store, vapid, now: NOW });
  assert.deepEqual(pack.devices.map(d => d.endpoint), [phone.row.push.endpoint, second.row.push.endpoint]);
  assert.equal(leftOut, 0);
  asThePiReadsIt(signedPack(pack, vapid), { now: NOW, key: vapid.publicKey });

  // As it is at that moment: one that turned notifications off, or was taken off the list, is gone from the next.
  await store.setPush(phone.row.id, null);
  assert.deepEqual(makePack({ devices: store, vapid, now: NOW }).pack.devices.map(d => d.endpoint), [second.row.push.endpoint]);
  await store.revoke(second.row.id);
  assert.equal(makePack({ devices: store, vapid, now: NOW }).pack, null);
});

test('a phone by another name is one when it was counted from its own page, and an iPad never is', () => {
  const d = name => ({ id: 'a1', name });
  assert.equal(isPhone(d('Pocket')), false);
  assert.equal(isPhone(d('Pocket'), ['a1']), true);
  assert.equal(isPhone(d('Pocket'), ['b2']), false);
  assert.equal(isPhone(d('Sam’s iPad'), ['a1']), false);
  assert.equal(isPhone(d('SAM’S IPHONE')), true);
  assert.equal(isPhone(d('iPhoneless')), false);
});

test('the pack asks the store which phone is counted', async () => {
  const store = await storeOf(device('Pocket', { counted: true }), device('Desk'));
  assert.equal(makePack({ devices: store, vapid: newVapid(), now: NOW }).pack.devices.length, 1);
});

test('each message opens with the phone’s own key to exactly the words, and with no other', async () => {
  const phone = device('Sam’s iPhone'), other = device('iPhone 2');
  const store = await storeOf(phone);
  const { pack } = makePack({ devices: store, vapid: newVapid(), now: NOW });
  const { messages } = pack.devices[0];
  const NOTHING = 'nothing reaches Jarvis: not the Claude app, not Termius.';
  const note = (title, body, at) => ({ web_push: 8030, notification: { title, body, navigate: `${SITE}/${at}`, tag: 'jos-down' } });
  assert.deepEqual(phone.open(messages.off.body), note('The Mac mini is off', `Or it has no network. Check its power and the Wi-Fi. Until it is back, ${NOTHING}`, '#down/off'));
  assert.deepEqual(phone.open(messages.unlock.body), note('The Mac mini needs your password', `It has restarted. Type the password at its keyboard. Until then, ${NOTHING}`, '#down/unlock'));
  assert.deepEqual(phone.open(messages.login.body), note('The Mac mini needs you to log in', `Log in at its keyboard. Jarvis starts after that. Until then, ${NOTHING}`, '#down/login'));
  assert.deepEqual(phone.open(messages.back.body), note('The Mac mini is back', 'It answers again. Jarvis can take a few minutes to start.', '#overview'));
  assert.deepEqual(phone.open(messages.test.body), note('A test from the Pi', 'Nothing is wrong. The Pi sent this by itself, without the Mac mini.', '#overview'));
  assert.deepEqual(Object.fromEntries(Object.entries(messages).map(([k, m]) => [k, [m.ttl, m.urgency]])), {
    off: [86400, 'high'], unlock: [86400, 'high'], login: [86400, 'high'], back: [3600, 'normal'], test: [600, 'high']
  });
  for (const m of Object.values(messages)) assert.throws(() => other.open(m.body));
  // The pack itself says none of it.
  const text = JSON.stringify(pack);
  for (const { title } of Object.values(PI_MESSAGES)) assert.ok(!text.includes(title) && !text.includes(Buffer.from(title).toString('base64').slice(0, 12)));
});

test('a title fits one line of a lock screen, and a name that is no message’s gets the test’s words', () => {
  for (const { title, body } of Object.values(PI_MESSAGES)) assert.ok(title.length <= 32 && body.length <= 150, title);
  for (const name of ['page', 'constructor', '', null]) assert.equal(payloadFor('pi', SITE, name).notification.title, PI_MESSAGES.test.title);
});

test('the passes: eight, edge to edge over seven days, each good at every second of its time', async () => {
  const vapid = newVapid();
  const { pack } = makePack({ devices: await storeOf(device('iPhone')), vapid, now: NOW });
  const made = Math.floor(NOW / 1000);
  assert.equal(pack.made, made);
  assert.equal(pack.passes.length, 8);
  assert.equal(PASSES, 8);
  const ends = pack.passes.map(p => {
    const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(p.authorization);
    assert.ok(key === vapid.publicKey, 'the server’s own public key');
    const claims = verifyVapidJwt(token, vapid.publicKey);
    assert.ok(claims !== null, 'signed with the server’s key');
    assert.deepEqual(Object.keys(claims).sort(), ['aud', 'exp', 'sub']);
    assert.equal(claims.aud, 'https://web.push.apple.com');
    assert.equal(claims.sub, SUBJECT);
    return claims.exp;
  });
  let late = 0, none = 0, out = 0;
  for (let t = made; t < made + WEEK_S; t++) {
    const fit = pack.passes.findLastIndex(p => p.from <= t && t < p.to);
    if (fit < 0) { none++; continue; }
    if (ends[fit] - t > 24 * HOUR_S) late++;  // Apple refuses one that ends later than that
    if (ends[fit] <= t) out++;                // and one that is over
  }
  assert.deepEqual({ late, none, out }, { late: 0, none: 0, out: 0 });
  for (const [i, p] of pack.passes.entries()) {
    assert.ok(p.to - p.from <= 23 * HOUR_S);
    assert.ok(ends[i] >= p.to && ends[i] - p.from <= 24 * HOUR_S);
    // An hour for a clock that is off, at both ends.
    assert.ok(ends[i] - p.from <= 23 * HOUR_S && ends[i] - p.to >= HOUR_S);
  }
  // No longer than was agreed: a pack that was taken is over an hour after its week.
  assert.equal(pack.passes.at(-1).to, made + WEEK_S);
  assert.ok(Math.max(...ends) <= made + WEEK_S + HOUR_S);
});

test('the answer is two lines, and its signature fits exactly the first one’s bytes', async () => {
  const vapid = newVapid(), other = newVapid();
  const path = join(await folder(), PI_PACK_SOCKET);
  await openPackSocket({ path, handler: createPiPackHandler({ devices: await storeOf(device('iPhone')), vapid, now: () => NOW, log: () => {} }) });
  const text = await (await viaSocket(path, { path: '/pi-pack' })).text();
  asThePiReadsIt(text, { now: NOW, key: vapid.publicKey });
  const [line, signature] = text.split('\n');
  const signed = Buffer.from(BEFORE + line);
  assert.equal(signedBy(vapid.publicKey, signed, signature), true);
  // One changed byte, wherever it is: every one of the text before the line, and every 41st after that, and the last.
  for (let i = 0; i < signed.length; i = i < BEFORE.length + 12 ? i + 1 : i === signed.length - 1 ? signed.length : Math.min(i + 41, signed.length - 1)) {
    const changed = Buffer.from(signed);
    changed[i] ^= 1;
    assert.equal(signedBy(vapid.publicKey, changed, signature), false, `byte ${i}`);
  }
  assert.equal(signedBy(vapid.publicKey, line, signature), false, 'not without the text before it');
  assert.equal(signedBy(vapid.publicKey, `${BEFORE}${line}\n`, signature), false, 'its line break is not part of it');
  assert.equal(signedBy(other.publicKey, signed, signature), false, 'another key');
  // Two packs of the same phone, put together: the passes of one with the messages of the other.
  const later = JSON.parse((await (await viaSocket(path, { path: '/pi-pack' })).text()).split('\n')[0]);
  const mixed = JSON.stringify({ ...JSON.parse(line), devices: later.devices });
  assert.equal(signedBy(vapid.publicKey, BEFORE + mixed, signature), false);
});

test('a pass’s signature can’t stand in for the pack’s, and the pack’s for no pass’s', async () => {
  const vapid = newVapid();
  const { pack } = makePack({ devices: await storeOf(device('iPhone')), vapid, now: NOW });
  const [line, signature] = signedPack(pack, vapid).split('\n');
  for (const { authorization } of pack.passes) {
    const token = /^vapid t=([^,]+), k=/.exec(authorization)[1];
    const at = token.lastIndexOf('.');
    const signed = token.slice(0, at), own = token.slice(at + 1);
    assert.equal(signedBy(vapid.publicKey, signed, own), true);
    assert.ok(/^[A-Za-z0-9_.-]+$/.test(signed), 'what a pass signs holds no line break, and what a pack signs does');
    assert.equal(signedBy(vapid.publicKey, BEFORE + line, own), false);
    assert.equal(signedBy(vapid.publicKey, line, own), false);
    assert.equal(verifyVapidJwt(`${signed}.${signature}`, vapid.publicKey), null);
  }
  // Not even for a pack that is a pass's own text.
  const signed = /^vapid t=([^,]+)\.[^.,]+, k=/.exec(pack.passes[0].authorization)[1];
  assert.equal(signedBy(vapid.publicKey, signed, signedPack(signed, vapid).split('\n')[1]), false);
});

test('64 KiB in all, the signature and both line breaks with it: one byte more and there is no pack', async () => {
  const phone = device('iPhone').row, vapid = newVapid();
  const path = join(await folder(), PI_PACK_SOCKET);
  const lines = [];
  await openPackSocket({ path, handler: createPiPackHandler({ devices: { countedIds: () => [], pushTargets: () => [phone] }, vapid, now: () => NOW, log: l => lines.push(l) }) });
  const ask = async length => { phone.push.endpoint = `https://web.push.apple.com/${'A'.repeat(length)}`; return viaSocket(path, { path: '/pi-pack' }); };
  const spare = 64 * 1024 - Buffer.byteLength(await (await ask(1)).text());
  const full = await ask(1 + spare);
  assert.equal(full.status, 200);
  assert.equal(Buffer.byteLength(await full.text()), 64 * 1024);
  const over = await ask(2 + spare);
  assert.equal(over.status, 500);
  assert.equal(await over.text(), '{"error":"failed"}');
  assert.equal(lines.at(-1), 'pi pack: one could not be made');
});

test('each request gets a pack of its own, and none is kept on disk', async () => {
  const dir = await folder();
  const vapid = newVapid();
  const store = await storeOf(device('iPhone'));
  let now = NOW;
  const lines = [];
  const path = join(dir, PI_PACK_SOCKET);
  const o = await openPackSocket({ path, handler: createPiPackHandler({ devices: store, vapid, now: () => now, log: l => lines.push(l) }) });
  assert.equal(o.problem, null);
  const ask = async () => { const r = await viaSocket(path, { path: '/pi-pack' }); assert.equal(r.status, 200); return asThePiReadsIt(await r.text(), { now, key: vapid.publicKey }); };
  const a = await ask();
  now += HOUR_S * 1000;
  const b = await ask();
  assert.equal(b.made, a.made + HOUR_S);
  const bodies = [a, b].flatMap(p => Object.values(p.devices[0].messages).map(m => m.body));
  assert.equal(new Set(bodies).size, 10);
  assert.deepEqual(await readdir(dir), [PI_PACK_SOCKET]);
  assert.deepEqual(lines, ['pi pack: handed out, for 1 iPhone'], 'said once, not each hour');
});

test('the socket answers GET /pi-pack and nothing else', async () => {
  const path = join(await folder(), PI_PACK_SOCKET);
  const o = await openPackSocket({ path, handler: createPiPackHandler({ devices: await storeOf(device('iPhone')), vapid: newVapid(), log: () => {} }) });
  const ok = await viaSocket(path, { path: '/pi-pack' });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  for (const [method, p] of [['POST', '/pi-pack'], ['HEAD', '/pi-pack'], ['PUT', '/pi-pack'], ['DELETE', '/pi-pack'], ['GET', '/'], ['GET', '/pi-pack/'], ['GET', '/pi-pack?x=1'], ['GET', '/pi-pack?v=1'], ['GET', '/pi-pack/1'], ['GET', '/PI-PACK'], ['GET', '//pi-pack'], ['GET', '/api/health'], ['GET', '/devices'], ['POST', '/approve']]) {
    const r = await viaSocket(path, { method, path: p });
    assert.equal(r.status, 404, `${method} ${p}`);
    assert.ok(['', '{"error":"not found"}'].includes(await r.text()));
  }
  // Nor is there a header that asks for the old form.
  const asked = await viaSocket(path, { path: '/pi-pack', headers: { Accept: 'application/json; v=1', 'Accept-Version': '1' } });
  assert.equal(JSON.parse((await asked.text()).split('\n')[0]).v, 2);
});

test('four connections at a time: the next is turned away, and one that ends makes room', async () => {
  const path = join(await folder(), PI_PACK_SOCKET);
  const o = await openPackSocket({ path, handler: createPiPackHandler({ devices: await storeOf(device('iPhone')), vapid: newVapid(), log: () => {} }) });
  const idle = [];
  try {
    for (let i = 0; i < 4; i++) { const s = connect(path); idle.push(s); s.on('error', () => {}); await once(s, 'connect'); }
    await assert.rejects(viaSocket(path, { path: '/pi-pack' }));
    // The fourth that was there is served, and its end makes room.
    const fourth = idle[3], text = [];
    fourth.on('data', c => text.push(c));
    const gone = once(fourth, 'close');
    fourth.write('GET /pi-pack HTTP/1.1\r\nHost: localhost\r\n\r\n');
    await gone;
    assert.ok(Buffer.concat(text).toString().startsWith('HTTP/1.1 200 '));
    let status = null;
    for (let i = 0; i < 50 && status === null; i++) status = await viaSocket(path, { path: '/pi-pack' }).then(r => r.status, () => new Promise(r => { setTimeout(() => r(null), 20); }));
    assert.equal(status, 200);
  } finally { for (const s of idle) s.destroy(); await o.close(); }
});

// A watch on a clock the test moves, with what it logged and what it told the Feed.
function watchOf({ devices, vapid = newVapid(), answer = () => ({ sent: true }) }) {
  const w = { t: NOW, lines: [], told: [] };
  const watch = createPackWatch({ devices, vapid, now: () => w.t, log: l => w.lines.push(l), feed: async words => { w.told.push(words); return answer(); } });
  return Object.assign(w, watch);
}
const MIN = 60e3, HOUR = 60 * MIN;

test('packs are counted: two within 30 minutes are one line a day, and each day its number', async () => {
  const w = watchOf({ devices: await storeOf(device('iPhone')) });
  const SOON = 'pi pack: two were handed out within 30 minutes; the Pi asks once an hour';
  w.handedOut();
  w.t += 30 * MIN;
  w.handedOut();
  assert.deepEqual(w.lines, [], 'one an hour, or one in 30 minutes, is as it should be');
  w.t += 30 * MIN - 1;
  w.handedOut();
  assert.deepEqual(w.lines, [SOON]);
  w.t += MIN;
  w.handedOut();
  assert.deepEqual(w.lines, [SOON], 'said once');
  w.t = NOW + 24 * HOUR - 1;
  await w.pass();
  assert.equal(w.lines.length, 1);
  w.t++;
  await w.pass();
  assert.deepEqual(w.lines.slice(1), ['pi pack: 4 handed out in the last 24 hours']);
  w.t += 5 * MIN;
  await w.pass();
  assert.equal(w.lines.length, 2, 'once a day');
  // A new day: counted from nothing, and told of again.
  w.handedOut();
  w.handedOut();
  assert.equal(w.lines.at(-1), SOON);
  assert.equal(w.lines.length, 3);
  w.t += 24 * HOUR;
  await w.pass();
  assert.equal(w.lines.at(-1), 'pi pack: 2 handed out in the last 24 hours');
  w.t += 24 * HOUR;
  await w.pass();
  assert.equal(w.lines.at(-1), 'pi pack: 0 handed out in the last 24 hours', 'a day without one is said too');
});

test('on, and no iPhone for two hours: one line in the Feed, and the next only after it was well again', async () => {
  const phone = device('iPhone');
  const store = await storeOf(phone, device('iPad'));
  const w = watchOf({ devices: store });
  await w.pass();
  await store.setPush(phone.row.id, null);
  w.t += 9 * HOUR;
  await w.pass();
  assert.deepEqual(w.told, [], 'counted from when it was first seen');
  w.t += 2 * HOUR - 1;
  await w.pass();
  assert.deepEqual(w.told, []);
  w.t++;
  await w.pass();
  w.t += 30 * HOUR;
  await w.pass();
  assert.deepEqual(w.told, [NOBODY_WORDS.phone]);
  await store.setPush(phone.row.id, phone.row.push);
  await w.pass();
  await store.setPush(phone.row.id, null);
  await w.pass();
  w.t += HOUR;
  await w.pass();
  assert.equal(w.told.length, 1, 'two hours again');
  w.t += HOUR;
  await w.pass();
  assert.equal(w.told.length, 2);
});

test('the Feed’s line names a missing push key, goes again until it went, and never twice at once', async () => {
  const store = await storeOf(device('iPhone'));
  for (const [answer, times] of [[{ sent: true }, 1], [{ sent: false, maybe: true }, 1], [{ sent: false }, 3], [null, 3]]) {
    const w = watchOf({ devices: store, vapid: null, answer: () => answer });
    await w.pass();
    w.t += 2 * HOUR;
    for (let i = 0; i < 3; i++) await w.pass();
    assert.deepEqual(w.told, Array(times).fill(NOBODY_WORDS.key), JSON.stringify(answer));
  }
  const broken = watchOf({ devices: store, vapid: null, answer: () => { throw new Error('no feed'); } });
  await broken.pass();
  broken.t += 2 * HOUR;
  await broken.pass();
  await broken.pass();
  assert.equal(broken.told.length, 2);
  // A post that takes longer than the time between two looks.
  let letGo;
  const slow = watchOf({ devices: store, vapid: null, answer: () => new Promise(r => { letGo = r; }) });
  await slow.pass();
  slow.t += 2 * HOUR;
  const first = slow.pass();
  await slow.pass();
  letGo({ sent: true });
  await first;
  await slow.pass();
  assert.equal(slow.told.length, 1);
  // A device list that throws is no iPhone either, and stops nothing.
  const bad = watchOf({ devices: { countedIds: () => [], pushTargets: () => { throw new Error('x'); } } });
  await bad.pass();
  bad.t += 2 * HOUR;
  await bad.pass();
  assert.deepEqual(bad.told, [NOBODY_WORDS.phone]);
});

test('the five-minute look makes nothing: no key signs, and no message is encrypted', async () => {
  const phone = device('iPhone').row;
  const read = [];
  const keys = phone.push.keys;
  Object.defineProperty(phone.push, 'keys', { get: () => { read.push('the phone’s keys'); return keys; } });
  const real = newVapid();
  const vapid = { publicKey: real.publicKey, subject: SUBJECT, get privateKey() { read.push('the push key'); return real.privateKey; } };
  const devices = { countedIds: () => [], pushTargets: () => [phone] };
  const w = watchOf({ devices, vapid });
  for (let i = 0; i < 40; i++) { await w.pass(); w.t += 5 * MIN; }
  assert.deepEqual(w.told, [], 'it sees the phone and the key');
  assert.deepEqual(read, []);
  makePack({ devices, vapid, now: NOW });
  assert.ok(read.includes('the push key') && read.includes('the phone’s keys'), 'and a pack would have been seen');
  // An address the Pi doesn't take is nobody to send to, here as in the pack.
  phone.push.endpoint = 'https://api.push.apple.com/abc';
  await w.pass();
  w.t += 2 * HOUR;
  await w.pass();
  assert.deepEqual(w.told, [NOBODY_WORDS.phone]);
});

test('the start looks at once and every five minutes, counts what its socket hands out, and holds no process open', async () => {
  const path = join(await folder(), PI_PACK_SOCKET);
  const ticks = [], lines = [], told = [];
  let freed = 0;
  const store = await storeOf(device('iPhone'));
  const o = await startPiPack({ on: true, from: { devices: store, vapid: newVapid() }, path, log: l => lines.push(l), feed: async words => { told.push(words); return { sent: true }; }, every: (fn, ms) => { ticks.push({ fn, ms }); return { unref: () => { freed++; } }; } });
  opened.push(o);
  assert.deepEqual(ticks.map(t => t.ms), [PASS_MS]);
  assert.equal(freed, 1);
  assert.equal((await viaSocket(path, { path: '/pi-pack' })).status, 200);
  assert.equal((await viaSocket(path, { path: '/other' })).status, 404);
  assert.deepEqual(lines.slice(1), ['pi pack: handed out, for 1 iPhone'], 'only a pack counts');
  assert.equal((await viaSocket(path, { path: '/pi-pack' })).status, 200);
  assert.deepEqual(lines.slice(1), ['pi pack: handed out, for 1 iPhone', 'pi pack: two were handed out within 30 minutes; the Pi asks once an hour']);

  // With no iPhone: the look at the start begins the two hours, and a later one tells the Feed.
  const t = { now: NOW };
  const real = Date.now;
  const empty = [];
  Date.now = () => t.now;
  try {
    opened.push(await startPiPack({ on: true, from: { devices: await storeOf(device('iPad')), vapid: newVapid() }, path: join(await folder(), PI_PACK_SOCKET), log: () => {}, feed: async words => { told.push(words); return { sent: true }; }, every: fn => { empty.push(fn); return { unref() {} }; } }));
    t.now += 2 * HOUR;
    empty[0]();
  } finally { Date.now = real; }
  assert.deepEqual(told, [NOBODY_WORDS.phone]);
});

test('no iPhone, no push key, or an address that isn’t as expected: 503 and "off"', async () => {
  const wrong = endpoint => { const d = device('iPhone'); d.row.push.endpoint = endpoint; return d; };
  const noKeys = device('iPhone'); noKeys.row.push.keys = { p256dh: 'AAAA', auth: 'AAAA' };
  const cases = [
    ['nobody', await storeOf(device('iPad')), newVapid(), /there is no iPhone to send to$/],
    ['no push key', await storeOf(device('iPhone')), null, /^pi pack: asked for, and there is no push key$/],
    ...await Promise.all([
      'https://api.push.apple.com/abc', 'https://web.push.apple.com/a/b', 'https://web.push.apple.com/abc?x=1', 'https://web.push.apple.com/', 'https://web.push.apple.com/a\nb', 'https://web.push.apple.com/abc\n', 'http://web.push.apple.com/abc', 'https://web.push.apple.com:443/abc'
    ].map(async e => [JSON.stringify(e), await storeOf(wrong(e)), newVapid(), /1 left out/])),
    ['keys that are none', await storeOf(noKeys), newVapid(), /1 left out/]
  ];
  for (const [what, devices, vapid, line] of cases) {
    const lines = [];
    const path = join(await folder(), PI_PACK_SOCKET);
    const o = await openPackSocket({ path, handler: createPiPackHandler({ devices, vapid, log: l => lines.push(l) }) });
    const r = await viaSocket(path, { path: '/pi-pack' });
    assert.equal(r.status, 503, what);
    assert.equal(await r.text(), '{"error":"off"}', what);
    assert.match(lines.join('\n'), line, what);
  }
  // One phone that can't be written to takes nothing from the other.
  const good = device('iPhone');
  const both = makePack({ devices: await storeOf(wrong('https://api.push.apple.com/abc'), good), vapid: newVapid(), now: NOW });
  assert.deepEqual([both.pack.devices.length, both.leftOut], [1, 1]);
});

test('four devices at most, and the largest pack is well under the size the Pi takes', async () => {
  const many = Array.from({ length: 6 }, (_, i) => { const d = device(`iPhone ${i}`).row; d.push.endpoint = `https://web.push.apple.com/${'A'.repeat(900)}${i}`; return d; });
  const vapid = newVapid();
  const { pack } = makePack({ devices: { countedIds: () => [], pushTargets: () => many }, vapid, now: NOW });
  assert.equal(pack.devices.length, 4);
  assert.ok(Buffer.byteLength(signedPack(pack, vapid)) < PI_PACK_MAX / 2);
});

test('nothing secret is in a log line, an error’s answer or a file name, whatever goes wrong', async () => {
  const phone = device('Sam’s iPhone');
  const vapid = newVapid();
  const store = await storeOf(phone);
  const text = JSON.stringify(makePack({ devices: store, vapid, now: NOW }).pack);
  const secrets = [phone.row.push.endpoint, phone.row.push.endpoint.split('/').at(-1), phone.row.push.keys.p256dh, phone.row.push.keys.auth, phone.row.id, 'Sam', vapid.publicKey, 'vapid t=', 'owner@example.com', 'push.apple.com', 'example-tailnet'];
  const clean = (what, where) => { for (const [i, s] of secrets.entries()) assert.ok(!what.includes(s), `secret ${i} in ${where}`); };
  const faults = {
    'the device list throws': { devices: { countedIds: () => [], pushTargets: () => { throw new Error(text); } }, vapid },
    'the push key throws': { devices: store, vapid: { publicKey: vapid.publicKey, subject: SUBJECT, get privateKey() { throw new TypeError(text); } } },
    'the key is none': { devices: store, vapid: { publicKey: vapid.publicKey, subject: SUBJECT, privateKey: text } },
    'all is well': { devices: store, vapid }
  };
  for (const [what, parts] of Object.entries(faults)) {
    const lines = [];
    const was = {};
    for (const k of ['log', 'error', 'warn', 'info', 'debug']) { was[k] = console[k]; console[k] = (...a) => lines.push(a.map(String).join(' ')); }
    const dir = await folder();
    try {
      const o = await startPiPack({ on: true, from: parts, path: join(dir, PI_PACK_SOCKET) });
      opened.push(o);
      const r = await viaSocket(join(dir, PI_PACK_SOCKET), { path: '/pi-pack' });
      const missing = await viaSocket(join(dir, PI_PACK_SOCKET), { path: `/${phone.row.push.keys.auth}` });
      clean(await missing.text(), `${what}: the 404`);
      if (what !== 'all is well') {
        assert.equal(r.status, 500, what);
        assert.equal(await r.text(), '{"error":"failed"}', what);
      }
    } finally { Object.assign(console, was); }
    assert.ok(lines.length >= 2, `${what}: its lines were seen`);
    clean(lines.join('\n'), `${what}: the log`);
    assert.deepEqual(await readdir(dir), [PI_PACK_SOCKET]);
  }
});

test('off means no socket, and one that an earlier run left goes too', async () => {
  const from = { devices: await storeOf(device('iPhone')), vapid: newVapid() };
  for (const [opts, said] of [[{ on: false, from }, 'pi pack: off'], [{ on: true, from: null }, 'pi pack: off, because the chat did not start']]) {
    const dir = await folder();
    const lines = [];
    await deadSocket(join(dir, PI_PACK_SOCKET));
    assert.equal(await startPiPack({ ...opts, path: join(dir, PI_PACK_SOCKET), log: l => lines.push(l), logError: l => lines.push(l) }), null);
    assert.deepEqual(await readdir(dir), []);
    assert.deepEqual(lines, [said]);
  }
});

// A socket file nobody listens on, as a server that was killed leaves it.
async function deadSocket(path) {
  const child = spawn(process.execPath, ['-e', 'require("node:net").createServer().listen(process.argv[1], () => console.log("up"))', path], { stdio: ['ignore', 'pipe', 'ignore'] });
  await once(child.stdout, 'data');
  child.kill('SIGKILL');
  await once(child, 'exit');
  assert.ok((await lstat(path)).isSocket());
}

test('the socket is closed to others, takes the place of one a crash left, and goes with a clean close', async () => {
  const dir = await folder();
  const path = join(dir, PI_PACK_SOCKET);
  const handler = createPiPackHandler({ devices: await storeOf(device('iPhone')), vapid: newVapid(), log: () => {} });
  await deadSocket(path);
  const before = process.umask(0);
  let o;
  try { o = await openPackSocket({ path, handler }); } finally { process.umask(before); }
  assert.equal(o.problem, null);
  const s = await lstat(path);
  assert.ok(s.isSocket());
  assert.equal(s.mode & 0o777, 0o600);
  assert.deepEqual(await readdir(dir), [PI_PACK_SOCKET], 'its first name is gone');
  assert.equal((await viaSocket(path, { path: '/pi-pack' })).status, 200);
  await o.close();
  assert.deepEqual(await readdir(dir), []);

  // One that could not be closed to others never gets its name.
  const loose = await openPackSocket({ path, handler, chmod: p => chmod(p, 0o666) });
  assert.equal(loose.server, null);
  const failed = await openPackSocket({ path, handler, chmod: async () => { throw Object.assign(new Error(path), { code: 'EPERM' }); } });
  assert.equal(failed.problem, 'the socket did not start (EPERM)');
  assert.deepEqual(await readdir(dir), []);
});

test('another program’s file at the path is never removed: not at the start, not when it comes later', async () => {
  const handler = createPiPackHandler({ devices: await storeOf(device('iPhone')), vapid: newVapid(), log: () => {} });
  const from = { devices: await storeOf(device('iPhone')), vapid: newVapid() };
  const tries = async (path, why) => {
    const r = await openPackSocket({ path, handler });
    assert.equal(r.server, null);
    assert.match(r.problem, why);
    for (const on of [true, false]) assert.equal(await startPiPack({ on, from, path, log: () => {}, logError: () => {} }), null);
  };
  // A file, a folder, and a link to a socket.
  const a = join(await folder(), PI_PACK_SOCKET);
  await writeFile(a, 'theirs');
  await tries(a, /something else is at/);
  assert.equal(await readFile(a, 'utf8'), 'theirs');
  const b = join(await folder(), PI_PACK_SOCKET);
  await mkdir(b);
  await tries(b, /something else is at/);
  assert.ok((await lstat(b)).isDirectory());
  const c = await folder();
  await deadSocket(join(c, 'real'));
  await symlink(join(c, 'real'), join(c, PI_PACK_SOCKET));
  await tries(join(c, PI_PACK_SOCKET), /something else is at/);
  assert.deepEqual((await readdir(c)).sort(), [PI_PACK_SOCKET, 'real'].sort());
  // A socket somebody answers on.
  const d = join(await folder(), PI_PACK_SOCKET);
  const live = createServer(s => s.end());
  opened.push({ close: async () => live.close() });
  live.listen(d);
  await once(live, 'listening');
  await tries(d, /a server already answers/);
  assert.ok((await lstat(d)).isSocket());
  live.close();
  // A socket of another user's.
  const e = join(await folder(), PI_PACK_SOCKET);
  await deadSocket(e);
  const other = await openPackSocket({ path: e, handler, uid: process.getuid() + 1 });
  assert.equal(other.server, null);
  assert.ok((await lstat(e)).isSocket());
  // One that turns up while the socket is being made.
  const f = join(await folder(), PI_PACK_SOCKET);
  const raced = await openPackSocket({ path: f, handler, chmod: async (...args) => { await chmod(...args); await writeFile(f, 'theirs'); } });
  assert.equal(raced.problem, 'the socket did not start (EEXIST)');
  assert.equal(await readFile(f, 'utf8'), 'theirs');
  // One that took the socket's place while it ran.
  const g = join(await folder(), PI_PACK_SOCKET);
  const ran = await openPackSocket({ path: g, handler });
  await unlink(g);
  await writeFile(g, 'theirs');
  await ran.close();
  assert.equal(await readFile(g, 'utf8'), 'theirs');
});

test('a folder that is open to others gets no socket', async () => {
  const dir = await folder();
  await chmod(dir, 0o755);
  const r = await openPackSocket({ path: join(dir, PI_PACK_SOCKET), handler: () => {} });
  assert.equal(r.server, null);
  assert.match(r.problem, /not 0700/);
  assert.deepEqual(await readdir(dir), []);
});

test('server.mjs: one socket, only by the setting, and nothing of it on the TCP port or the page', () => {
  const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const src = read('server.mjs');
  assert.ok(src.includes("const piPackSettings = readPiPackConfig(config);\n"));
  assert.ok(src.includes("await startPiPack({ on: piPackSettings.on, from: piPackFrom, path: join(stateDir, PI_PACK_SOCKET), feed: message => sendFeedAlertOnce({ title: 'JarvisOS', message, logKey: 'pi-pack' }) });\n"));
  // The public half of the push key is in the start's line, and the private one in no line.
  assert.ok(src.includes('  if (vapid) console.log(`push: notifications on, public key ${vapid.publicKey}`);\n'));
  assert.ok(!src.includes('vapid.privateKey'));
  assert.ok(src.includes('  piPackFrom = { devices: chatDevices, vapid };\n'));
  assert.equal(src.split('startPiPack(').length, 2, 'started in one place');
  assert.equal(src.split('piPackFrom').length, 4, 'made null, set with the chat, and used once');
  // The TCP port's routes begin here, and none of them knows the pack.
  const tcp = src.slice(src.indexOf('const routes = withHostGuard('));
  assert.ok(tcp.length > 1000 && !/piPack|pi-pack/i.test(tcp));
  for (const name of ['routes.mjs', 'lib/chat-routes.mjs', 'lib/switches-routes.mjs', 'lib/health.mjs', 'lib/static.mjs']) assert.ok(!/piPack|pi-pack/i.test(read(name)), name);
});

test('the page of the down alerts has these words, and the phone’s own files know the addresses and the tag', () => {
  const read = name => readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8');
  const doc = read('docs/readme/when-jarvisos-is-down.md');
  for (const [name, m] of Object.entries(PI_MESSAGES)) {
    assert.ok(doc.includes(`| \`${name}\` | **${m.title}** | ${m.body} | \`/${m.at}\` |`), name);
  }
  const kinds = /const KINDS = \[([^\]]*)\]/.exec(read('web/public/offline.js'))[1];
  for (const { at } of Object.values(PI_MESSAGES)) assert.ok(at === '#overview' || kinds.includes(`'${at.slice('#down/'.length)}'`), at);
  assert.ok(read('web/public/sw.js').includes(`const DOWN_TAG = '${PI_TAG}';`));
});

noLivePort.guardLivePort(test, assert);
