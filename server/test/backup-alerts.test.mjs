// Backup alerts set up from the phone (lib/backup-topic.mjs, lib/backup-routes.mjs), and
// "Count this iPhone". The Keychain is a stand-in that behaves as `security` does, and ntfy a
// function: nothing here reads or writes a real item or sends anything. The names are made at
// random each run, so no test file holds one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { makePushEnv } from './helpers/push-env.mjs';
import { createStepUp } from '../lib/stepup.mjs';
import { createChatRoutes, chatRouteName } from '../lib/chat-routes.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { createBackupTopic, newTopic, BACKUP_SERVICE, BACKUP_ACCOUNT, KEYCHAIN_TIMEOUT_MS, ACT_MS, ACT_RESERVE_MS, TESTS_PER_WINDOW, TEST_WINDOW_MS, TESTS_PER_DAY, TEST_DAY_MS, ANSWER_MS, ANSWER_MIN_MS, WORDS } from '../lib/backup-topic.mjs';
import { createBackupRoutes, BACKUP_ROUTES, countLine, COUNT_WORDS, isIphone } from '../lib/backup-routes.mjs';
import { createDeviceStore, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { chatEventLine } from '../lib/chat-events.mjs';
import { publish, TOPIC_ARGS } from '../notify.mjs';
import { NTFY, ntfyNote } from '../lib/ntfy-note.mjs';

const HOST = 'jos.example.test';
const ORIGIN = `https://${HOST}`;
const PAGE = { host: HOST, origin: ORIGIN, 'sec-fetch-site': 'same-origin' };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const KC_DIR = mkdtempSync(join(tmpdir(), 'ccr-bk-'));
const KC = join(KC_DIR, 'login.keychain-db');
writeFileSync(KC, '', { mode: 0o600 });

// `security` as it behaves: -i exits 0 whatever became of its command, an add without -U
// refuses an item that is there, the attributes hold dates and never the value.
function fakeKeychain({ clock }) {
  const k = { value: null, mdat: 0, calls: [], find: null, read: null, add: null };
  k.put = v => { k.value = v; k.mdat++; };
  k.run = async (args, input = null, opts = {}) => {
    k.calls.push({ args, input, opts });
    if (args[0] === '-i') {
      if (k.add === 'hang') return { code: 1, stderr: '', timedOut: true };
      const m = /^add-generic-password (-U )?-s ntfy-topic -a jarvis -w ([A-Za-z0-9_-]+) (\S+)\n$/.exec(input);
      assert.ok(m, 'the command is one line in the shape `security -i` reads');
      if (k.add === 'refused' || (!m[1] && k.value !== null)) return { code: 0, stderr: `security: ${input}` };
      k.put(m[2]);
      return { code: 0, stderr: '' };
    }
    assert.deepEqual(args.slice(0, 5), ['find-generic-password', '-s', 'ntfy-topic', '-a', 'jarvis']);
    const w = args.includes('-w');
    const forced = w ? k.read : k.find;
    if (forced !== null) return { stderr: '', stdout: '', ...forced };
    if (k.value === null) return { code: 44, stderr: '', stdout: '' };
    return { code: 0, stderr: '', stdout: w ? `${k.value}\n` : `class: "genp"\n    "acct"<blob>="jarvis"\n    "mdat"<timedate>="${k.mdat}-${clock.t0}Z\\000"\n` };
  };
  return k;
}

function authenticator() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const sha = b => createHash('sha256').update(b).digest();
  const u = b => Buffer.from(b).toString('base64url');
  const credId = randomBytes(16);
  let n = 0;
  const head = flags => { const h = Buffer.alloc(37); sha(Buffer.from(HOST)).copy(h, 0); h[32] = flags; h.writeUInt32BE(n, 33); return h; };
  return {
    create(challenge) {
      const cd = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin: ORIGIN }));
      const len = Buffer.alloc(2); len.writeUInt16BE(credId.length);
      const cose = Buffer.concat([Buffer.from([0x21, 0x58, 0x20]), Buffer.from(jwk.x, 'base64url'), Buffer.from([0x22, 0x58, 0x20]), Buffer.from(jwk.y, 'base64url')]);
      return { clientDataJSON: u(cd), authenticatorData: u(Buffer.concat([head(0x45), Buffer.alloc(16), len, credId, cose])), publicKey: u(publicKey.export({ format: 'der', type: 'spki' })), credentialId: u(credId) };
    },
    get(challenge) {
      n++;
      const cd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin: ORIGIN }));
      const a = head(0x05);
      return { clientDataJSON: u(cd), authenticatorData: u(a), signature: u(sign('sha256', Buffer.concat([a, sha(cd)]), { key: privateKey, dsaEncoding: 'der' })), credentialId: u(credId) };
    }
  };
}

async function setup() {
  const env = await makeChatEnv();
  const stepUp = createStepUp({ path: join(env.dir, 'passkeys.json'), now: env.now });
  await stepUp.load();
  env.stepUp = stepUp;
  env.keychain = fakeKeychain({ clock: { t0: env.clock.t } });
  env.sent = [];
  env.ntfy = { sent: true, reason: null };
  env.logs = [];
  env.feed = []; // the lines the Feed would get
  env.statePath = join(env.dir, 'backup-alerts.json');
  env.newTopicModule = async () => {
    const t = createBackupTopic({ file: createSentStore(env.statePath), run: env.keychain.run, keychain: KC, now: env.now, publish: async m => { env.sent.push(m); return env.ntfy; } });
    await t.load();
    return t;
  };
  env.topic = await env.newTopicModule();
  env.configured = [];
  env.mount = () => {
    const backup = createBackupRoutes({ topic: env.topic, stepUp, devices: env.devices, configured: env.configured, tell: l => env.feed.push(l), log: l => env.logs.push(l) });
    env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [HOST] }, now: env.now, onEvent: e => env.events.push(e), log: l => env.logs.push(l), pingMs: 60e3, backup });
  };
  env.mount();
  env.extra.push(async (req, res) => { await env.routes.handler(req, res); return true; });
  // His answer comes as soon as one may, unless the test says `quick`.
  env.post = (path, dev, body = {}, headers = {}) => { if (path === 'answer' && !env.quick) env.clock.t += ANSWER_MIN_MS; return env.call({ method: 'POST', path: `/api/backup-alerts/${path}`, headers: { ...PAGE, 'user-agent': IPHONE, cookie: dev?.cookie ?? '', ...headers }, body }); };
  env.view = async (dev, ua = IPHONE) => (await env.call({ method: 'GET', path: '/api/backup-alerts', headers: { host: HOST, 'user-agent': ua, cookie: dev?.cookie ?? '' } })).json;
  env.phone = async (name = 'iPhone', { approver = true, faceId = true, push = true } = {}) => {
    const d = await env.pair(name);
    if (approver) await env.devices.setApprover(d.id, true);
    if (push) await env.devices.setPush(d.id, { endpoint: `https://push.example.test/${d.id}`, keys: { p256dh: 'x', auth: 'y' }, origin: ORIGIN });
    const auth = authenticator();
    if (faceId) {
      const o = stepUp.registerOptions({ id: d.id, name }, ORIGIN);
      const r = stepUp.register({ id: d.id, name }, auth.create(o.options.challenge), ORIGIN);
      assert.equal(r.ok, true, r.error);
      assert.equal((await stepUp.confirmMade(r.reg, { by: 'a test', isApprover: () => true })).ok, true);
    }
    return { ...d, name, auth };
  };
  // Face ID for `act`, then the act itself; `as` is what the answer is sent to.
  env.withFaceId = async (dev, act, { version, as = act, extra = {} } = {}) => {
    const c = await env.post('challenge', dev, { do: act, ...(version ? { version } : {}) });
    if (c.status !== 200) return c;
    return env.post(as, dev, { ...dev.auth.get(c.json.publicKey.challenge), ...(version ? { version } : {}), ...extra });
  };
  // Count this iPhone, as its page does: `instead` is what the page said would stop counting.
  env.count = async (dev, { instead } = {}) => env.withFaceId(dev, 'count', { extra: { on: true, instead: instead ?? (await env.view(dev)).others.filter(o => !o.fixed).map(o => o.id) } });
  env.uncount = dev => env.post('count', dev, { on: false });
  return env;
}
const scenario = (name, fn) => test(name, async () => { const env = await setup(); try { await fn(env); } finally { await env.close(); } });

scenario('set up from the phone: Face ID makes a name under the lead\'s own item, a test goes in fixed words, and only his Yes proves it', async env => {
  const dev = await env.phone();
  assert.deepEqual((({ topic, provenAt, test: t, passkey, approver }) => ({ topic, provenAt, t, passkey, approver }))(await env.view(dev)), { topic: 'none', provenAt: null, t: null, passkey: true, approver: true });
  const made = await env.withFaceId(dev, 'make');
  assert.equal(made.status, 200, made.text);
  assert.match(made.json.topic, /^jarvis-[a-z2-7]{26}$/);
  assert.equal(made.headers['cache-control'], 'no-store');
  assert.equal(env.keychain.value, made.json.topic, 'where the lead\'s alert code reads it');
  assert.equal((await env.view(dev)).provenAt, null, 'made is not set up');
  const sent = await env.post('test', dev);
  assert.equal(sent.status, 200, sent.text);
  assert.deepEqual(env.sent, [{ topic: made.json.topic, ntfyTitle: NTFY.backupTest, priority: 'high', timeoutMs: KEYCHAIN_TIMEOUT_MS }]);
  let v = await env.view(dev);
  assert.equal(v.provenAt, null, 'ntfy taking it is not proof');
  assert.deepEqual(v.test, sent.json.test);
  env.clock.t += 60e3;
  assert.equal((await env.post('answer', dev, { id: v.test.id, arrived: true })).status, 200);
  v = await env.view(dev);
  assert.equal(v.provenAt, env.clock.t);
  assert.equal(v.test, null);
  // Kept across a restart.
  env.topic = await env.newTopicModule();
  assert.equal((await env.topic.status()).provenAt, env.clock.t);
});

scenario('No, or a second answer, or one for another test, never proves it; a No takes an earlier proof away', async env => {
  const dev = await env.phone();
  await env.withFaceId(dev, 'make');
  const one = (await env.post('test', dev)).json.test;
  assert.equal((await env.post('answer', dev, { id: 'f'.repeat(16), arrived: true })).status, 409);
  assert.equal((await env.post('answer', dev, { id: one.id })).status, 400);
  assert.equal((await env.post('answer', dev, { id: one.id, arrived: 'yes' })).status, 400);
  assert.equal((await env.view(dev)).provenAt, null);
  await env.post('answer', dev, { id: one.id, arrived: true });
  assert.notEqual((await env.view(dev)).provenAt, null);
  const two = (await env.post('test', dev)).json.test;
  assert.equal((await env.post('answer', dev, { id: one.id, arrived: true })).status, 409);
  assert.equal((await env.post('answer', dev, { id: two.id, arrived: false })).status, 200);
  assert.equal((await env.view(dev)).provenAt, null);
  const late = (await env.post('test', dev)).json.test;
  env.clock.t += ANSWER_MS;
  assert.equal((await env.view(dev)).test, null);
  assert.equal((await env.post('answer', dev, { id: late.id, arrived: true })).status, 409);
});

scenario('a name that is there is never written over by Set up, and says so; another item is never named', async env => {
  const dev = await env.phone();
  const old = newTopic();
  env.keychain.put(old);
  const r = await env.withFaceId(dev, 'make');
  assert.equal(r.status, 409);
  assert.equal(r.json.error, WORDS.exists);
  assert.equal(env.keychain.value, old);
  assert.equal(env.keychain.calls.some(c => c.args[0] === '-i'), false, 'nothing was even tried');
  // One that came to be there between the look and the write: without -U `security` refuses it.
  env.keychain.value = null;
  const run = env.keychain.run;
  const t = createBackupTopic({ file: createSentStore(env.statePath), keychain: KC, now: env.now, publish: async () => env.ntfy, run: async (a, i, o) => { if (a[0] === '-i') { assert.doesNotMatch(i, / -U /); env.keychain.put(old); } return run(a, i, o); } });
  const raced = await t.make();
  assert.deepEqual([raced.ok, raced.error, env.keychain.value], [false, WORDS.exists, old]);
  assert.deepEqual([BACKUP_SERVICE, BACKUP_ACCOUNT], ['ntfy-topic', 'jarvis']);
  assert.equal(TOPIC_ARGS[TOPIC_ARGS.indexOf('-a') + 1], 'claude-control-room', 'this server\'s own topic is another item');
  for (const c of env.keychain.calls) assert.doesNotMatch(`${c.args.join(' ')} ${c.input ?? ''}`, /claude-control-room|pinas|sffl/);
});

scenario('Replace: only the version the page showed, a new name in its place, and nothing of the old one counts', async env => {
  const dev = await env.phone();
  const old = (await env.withFaceId(dev, 'make')).json.topic;
  const t1 = (await env.post('test', dev)).json.test;
  await env.post('answer', dev, { id: t1.id, arrived: true });
  const waiting = (await env.post('test', dev)).json.test;
  const { version } = await env.view(dev);
  assert.equal((await env.withFaceId(dev, 'replace', { version: '0'.repeat(16) })).json.error, WORDS.changed);
  assert.equal(env.keychain.value, old);
  const r = await env.withFaceId(dev, 'replace', { version });
  assert.equal(r.status, 200, r.text);
  assert.notEqual(r.json.topic, old);
  assert.equal(env.keychain.value, r.json.topic);
  const v = await env.view(dev);
  assert.deepEqual([v.provenAt, v.test], [null, null]);
  assert.equal((await env.post('answer', dev, { id: waiting.id, arrived: true })).status, 409, 'a test of the old name proves nothing');
  await env.post('test', dev);
  assert.equal(env.sent.at(-1).topic, r.json.topic, 'the old one is no longer used');
});

scenario('a new name is unproven even where the Keychain says nothing that tells it from the last', async env => {
  const dev = await env.phone();
  const run = env.keychain.run;
  env.topic = createBackupTopic({ file: createSentStore(env.statePath), keychain: KC, now: env.now, publish: async () => env.ntfy, run: async (a, i, o) => { const r = await run(a, i, o); return a[0] !== '-i' && !a.includes('-w') && r.code === 0 ? { ...r, stdout: 'the same' } : r; } });
  env.mount();
  const prove = async () => { const t = (await env.post('test', dev)).json.test; await env.post('answer', dev, { id: t.id, arrived: true }); assert.notEqual((await env.view(dev)).provenAt, null); };
  await env.withFaceId(dev, 'make');
  await prove();
  await env.withFaceId(dev, 'replace', { version: (await env.view(dev)).version });
  assert.equal((await env.view(dev)).provenAt, null);
  await prove();
  env.keychain.value = null;
  assert.equal((await env.view(dev)).provenAt, null, 'gone from the Keychain: nothing is set up');
  await env.withFaceId(dev, 'make');
  assert.equal((await env.view(dev)).provenAt, null);
  assert.equal((await (await env.newTopicModule()).status()).provenAt, null, 'after a restart as well');
});

scenario('a name changed at the Mac is not proven by an earlier test', async env => {
  const dev = await env.phone();
  await env.withFaceId(dev, 'make');
  const t = (await env.post('test', dev)).json.test;
  await env.post('answer', dev, { id: t.id, arrived: true });
  const w = (await env.post('test', dev)).json.test;
  env.keychain.put(newTopic());
  const v = await env.view(dev);
  assert.deepEqual([v.topic, v.provenAt, v.test], ['here', null, null]);
  const a = await env.post('answer', dev, { id: w.id, arrived: true });
  assert.deepEqual([a.status, a.json.error], [409, WORDS.changed]);
});

scenario('the name is shown only for Face ID on an approver device, for that act alone', async env => {
  const dev = await env.phone();
  const topic = (await env.withFaceId(dev, 'make')).json.topic;
  assert.equal((await env.withFaceId(dev, 'show')).json.topic, topic);
  for (const act of ['make', 'show', 'replace']) {
    const r = await env.post(act, dev, { version: (await env.view(dev)).version });
    assert.equal(r.status, 400, `${act} with no Face ID answer`);
    assert.doesNotMatch(r.text, new RegExp(topic));
  }
  // An answer given for one act opens no other.
  const { version } = await env.view(dev);
  assert.equal((await env.withFaceId(dev, 'make', { as: 'show' })).status, 403);
  assert.equal((await env.withFaceId(dev, 'show', { as: 'replace', extra: { version } })).status, 403);
  // Nor twice.
  const c = await env.post('challenge', dev, { do: 'show' });
  const answer = dev.auth.get(c.json.publicKey.challenge);
  assert.equal((await env.post('show', dev, answer)).status, 200);
  assert.equal((await env.post('show', dev, answer)).status, 403);
  // Another device's Face ID is not this one's.
  const plain = await env.phone('Mac', { approver: false, faceId: false });
  const noKey = await env.phone('iPad', { faceId: false });
  assert.equal((await env.post('challenge', plain, { do: 'show' })).status, 403);
  assert.equal((await env.post('challenge', noKey, { do: 'show' })).status, 403);
  const c2 = await env.post('challenge', dev, { do: 'show' });
  assert.equal((await env.post('show', noKey, dev.auth.get(c2.json.publicKey.challenge))).status, 403);
  // Revoked while Face ID was up.
  const c3 = await env.post('challenge', dev, { do: 'show' });
  const late = dev.auth.get(c3.json.publicKey.challenge);
  await env.devices.revoke(dev.id, 'a test');
  assert.equal((await env.post('show', dev, late)).status, 401);
});

scenario('a device that loses its mark while the Keychain is asked is not shown the name', async env => {
  const dev = await env.phone();
  const topic = (await env.withFaceId(dev, 'make')).json.topic;
  const run = env.keychain.run;
  env.keychain.run = null;
  env.topic = createBackupTopic({ file: createSentStore(env.statePath), keychain: KC, now: env.now, publish: async () => env.ntfy, run: async (a, i, o) => { if (a.includes('-w')) await env.devices.setApprover(dev.id, false); return run(a, i, o); } });
  env.mount();
  const r = await env.withFaceId(dev, 'show');
  assert.equal(r.status, 403);
  assert.doesNotMatch(r.text, new RegExp(topic));
});

scenario('the gate: every route refuses a stranger, and every write a Shortcut key, a plain device, another page and a wrong method', async env => {
  const dev = await env.phone();
  const plain = await env.phone('Mac', { approver: false, faceId: false });
  assert.equal((await env.call({ method: 'GET', path: '/api/backup-alerts', headers: { host: HOST } })).status, 401);
  assert.equal((await env.view(plain)).approver, false, 'a plain device may read what is set up');
  for (const path of BACKUP_ROUTES.slice(1)) {
    const act = path.split('/').at(-1);
    const body = { do: 'make', id: 'a'.repeat(16), arrived: true, on: true };
    assert.equal((await env.post(act, null, body)).status, 401, act);
    assert.equal((await env.post(act, plain, body)).status, 403, act);
    assert.equal((await env.post(act, dev, body, { authorization: 'Bearer x' })).status, 403, act);
    assert.equal((await env.post(act, dev, body, { origin: 'https://evil.example' })).status, 403, act);
    assert.equal((await env.post(act, dev, body, { 'sec-fetch-site': 'cross-site' })).status, 403, act);
    assert.equal((await env.call({ method: 'GET', path, headers: { host: HOST, cookie: dev.cookie } })).status, 405, act);
    assert.equal(chatRouteName('POST', path), `POST ${path}`, 'the login\'s refusals name it');
  }
  assert.equal((await env.post('other', dev)).status, 404);
  assert.equal(env.keychain.value, null);
  assert.equal(env.sent.length, 0);
});

scenario('the login comes first: another tailnet user reads and writes nothing', async env => {
  const dev = await env.phone();
  const backup = createBackupRoutes({ topic: env.topic, stepUp: env.stepUp, devices: env.devices });
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [HOST], chat: { login: 'owner@example.test' } }, now: env.now, log: () => {}, pingMs: 60e3, backup });
  assert.equal((await env.post('test', dev)).status, 403);
  assert.equal((await env.view(dev)).topic, undefined);
  const form = { method: 'POST', path: '/api/backup-alerts/test', headers: { ...PAGE, cookie: dev.cookie, 'content-type': 'text/plain' }, body: Buffer.from('{}') };
  assert.equal((await env.call(form)).status, 403, 'before the write guard\'s own 415');
  assert.equal((await env.post('test', dev, {}, { 'tailscale-user-login': 'owner@example.test' })).json.error, WORDS.gone);
});

scenario('a locked or silent Keychain is said plainly, and is never taken for one with no name in it', async env => {
  const dev = await env.phone();
  for (const [forced, words] of [[{ code: 36 }, WORDS.locked], [{ code: 51 }, WORDS.locked], [{ code: 128 }, WORDS.locked], [{ code: 1, timedOut: true }, WORDS.silent], [{ code: 2 }, WORDS.failed]]) {
    env.keychain.find = forced;
    const v = await env.view(dev);
    assert.deepEqual([v.topic, v.why, v.provenAt], ['unknown', words, null]);
    const r = await env.withFaceId(dev, 'make');
    assert.deepEqual([r.status, r.json.error], [503, words]);
  }
  assert.equal(env.keychain.calls.some(c => c.args[0] === '-i'), false);
  // Exit 44 with no Keychain file to look in is not "no name" either.
  const t = createBackupTopic({ file: createSentStore(env.statePath), run: async () => ({ code: 44, stdout: '' }), keychain: join(KC_DIR, 'gone.keychain-db'), publish: async () => env.ntfy });
  assert.equal((await t.status()).topic, 'unknown');
  assert.equal((await t.make()).ok, false);
  // Locked for the value alone: a test and Show say so, and nothing goes out.
  env.keychain.find = null;
  env.keychain.put(newTopic());
  env.keychain.read = { code: 36 };
  assert.equal((await env.post('test', dev)).json.error, WORDS.locked);
  assert.equal((await env.withFaceId(dev, 'show')).json.error, WORDS.locked);
  assert.equal(env.sent.length, 0);
});

scenario('a save that did not take is said, though `security -i` exits 0; the old name stays in use', async env => {
  const dev = await env.phone();
  env.keychain.add = 'refused';
  assert.equal((await env.withFaceId(dev, 'make')).json.error, WORDS.notStored);
  env.keychain.add = 'hang';
  assert.equal((await env.withFaceId(dev, 'make')).json.error, `${WORDS.silent} ${WORDS.asBefore}`);
  env.keychain.add = null;
  const old = (await env.withFaceId(dev, 'make')).json.topic;
  const t = (await env.post('test', dev)).json.test;
  await env.post('answer', dev, { id: t.id, arrived: true });
  env.keychain.add = 'refused';
  const { version } = await env.view(dev);
  const r = await env.withFaceId(dev, 'replace', { version });
  assert.deepEqual([r.status, r.json.error], [503, WORDS.notStored]);
  assert.equal(env.keychain.value, old);
  assert.notEqual((await env.view(dev)).provenAt, null, 'nothing changed, so its proof stands');
  // Locked: found out before anything is written.
  env.keychain.add = null;
  env.keychain.read = { code: 36 };
  assert.equal((await env.withFaceId(dev, 'replace', { version })).json.error, WORDS.locked);
  assert.equal(env.keychain.value, old);
  // Written, and then unreadable: neither claimed.
  env.keychain.read = null;
  const run = env.keychain.run;
  env.topic = createBackupTopic({ file: createSentStore(env.statePath), keychain: KC, now: env.now, publish: async () => env.ntfy, run: async (a, i, o) => { if (a[0] === '-i') env.keychain.read = { code: 36 }; return run(a, i, o); } });
  env.mount();
  assert.equal((await env.withFaceId(dev, 'replace', { version })).json.error, WORDS.unsure);
});

scenario('a name ntfy would not take is said, and can be replaced', async env => {
  const dev = await env.phone();
  env.keychain.put('two words');
  assert.equal((await env.post('test', dev)).json.error, WORDS.invalid);
  assert.equal((await env.withFaceId(dev, 'show')).json.error, WORDS.invalid);
  assert.equal(env.sent.length, 0);
  assert.equal((await env.withFaceId(dev, 'replace', { version: (await env.view(dev)).version })).status, 200);
});

scenario('ntfy refusing, too many, or no network: each in its own words, and no test waits for an answer', async env => {
  const dev = await env.phone();
  const none = await env.post('test', dev);
  assert.deepEqual([none.status, none.json.error], [409, WORDS.gone]);
  await env.withFaceId(dev, 'make');
  env.ntfy = { sent: false, reason: 'HTTP 403' };
  assert.equal((await env.post('test', dev)).json.error, 'ntfy refused the test (403). Nothing was sent.');
  env.ntfy = { sent: false, reason: 'HTTP 429' };
  assert.equal((await env.post('test', dev)).json.error, WORDS.busy);
  env.ntfy = { sent: false, reason: 'request failed' };
  const r = await env.post('test', dev);
  assert.deepEqual([r.status, r.json.error], [502, WORDS.network]);
  assert.equal((await env.view(dev)).test, null);
  // The real publish, with a stand-in fetch that fails as a dead network does.
  const seen = await publish({ topic: env.keychain.value, ntfyTitle: NTFY.backupTest, fetchImpl: async url => { throw new Error(`getaddrinfo ENOTFOUND ${url}`); } });
  assert.deepEqual(seen, { sent: false, reason: 'request failed' });
});

scenario('tests are few: past the window\'s count they wait', async env => {
  const dev = await env.phone();
  await env.withFaceId(dev, 'make');
  for (let i = 0; i < TESTS_PER_WINDOW; i++) assert.equal((await env.post('test', dev)).status, 200);
  const r = await env.post('test', dev);
  assert.deepEqual([r.status, r.json.error, env.sent.length], [429, WORDS.many, TESTS_PER_WINDOW]);
  env.clock.t += TEST_WINDOW_MS;
  assert.equal((await env.post('test', dev)).status, 200);
});

scenario('and at most 12 in a day, which a restart does not give back, whatever ntfy said to them', async env => {
  assert.equal(TESTS_PER_DAY, 12);
  const dev = await env.phone();
  await env.withFaceId(dev, 'make');
  const restart = async () => { env.topic = await env.newTopicModule(); env.mount(); };
  const from = env.clock.t;
  for (let i = 0; i < TESTS_PER_DAY; i++) {
    env.ntfy = i % 2 ? { sent: false, reason: 'request failed' } : { sent: true, reason: null };
    assert.equal((await env.post('test', dev)).status, i % 2 ? 502 : 200, String(i));
    env.clock.t += TEST_WINDOW_MS;
    if (i === 5) await restart();
  }
  env.ntfy = { sent: true, reason: null };
  // His answers and a new name in between don't either.
  const t = (await env.view(dev)).test;
  assert.equal(t.at, from + (TESTS_PER_DAY - 2) * TEST_WINDOW_MS);
  await env.post('answer', dev, { id: t.id, arrived: true });
  await env.withFaceId(dev, 'replace', { version: (await env.view(dev)).version });
  await restart();
  let r = await env.post('test', dev);
  assert.deepEqual([r.status, r.json.error, env.sent.length], [429, WORDS.day, TESTS_PER_DAY]);
  env.clock.t = from + TEST_DAY_MS;
  r = await env.post('test', dev);
  assert.equal(r.status, 200, 'the first is a day old');
  assert.equal((await env.post('test', dev)).json.error, WORDS.day);
  // A clock that was ahead and is put right holds nothing up.
  writeFileSync(env.statePath, JSON.stringify({ tests: Array(TESTS_PER_DAY).fill(env.clock.t + 365 * TEST_DAY_MS) }));
  await restart();
  assert.equal((await env.post('test', dev)).status, 200);
});

scenario('a test the disk can\'t write down still counts for this run', async env => {
  const dev = await env.phone();
  env.keychain.put(newTopic());
  env.topic = createBackupTopic({ file: { read: async () => ({}), write: async () => { throw new Error('full'); } }, run: env.keychain.run, keychain: KC, now: env.now, publish: async m => { env.sent.push(m); return env.ntfy; } });
  env.mount();
  for (let i = 0; i < TESTS_PER_DAY; i++) { assert.equal((await env.post('test', dev)).status, 200); env.clock.t += TEST_WINDOW_MS; }
  assert.equal((await env.post('test', dev)).json.error, WORDS.day);
});

scenario('an answer sooner than a message can come is a double tap: refused, and the question stands', async env => {
  const dev = await env.phone();
  await env.withFaceId(dev, 'make');
  env.quick = true;
  // The time runs from ntfy's answer: a slow post does not use it up.
  env.topic = createBackupTopic({ file: createSentStore(env.statePath), run: env.keychain.run, keychain: KC, now: env.now, publish: async () => { env.clock.t += 9000; return env.ntfy; } });
  env.mount();
  const t = (await env.post('test', dev)).json.test;
  assert.equal(t.at, env.clock.t);
  for (const arrived of [true, false]) for (const late of [0, ANSWER_MIN_MS - 1]) {
    env.clock.t = t.at + late;
    const r = await env.post('answer', dev, { id: t.id, arrived });
    assert.deepEqual([r.status, r.json.error], [409, WORDS.soon]);
  }
  assert.deepEqual([(await env.view(dev)).provenAt, (await env.view(dev)).test], [null, t]);
  env.clock.t = t.at + ANSWER_MIN_MS;
  assert.equal((await env.post('answer', dev, { id: t.id, arrived: true })).status, 200);
});

scenario('a Yes counts only from a device that has a passkey, and takes no Face ID; a No may come from any that may approve', async env => {
  const dev = await env.phone();
  const mini = await env.phone('Mac mini', { faceId: false });
  await env.withFaceId(dev, 'make');
  const t = (await env.post('test', mini)).json.test;
  const r = await env.post('answer', mini, { id: t.id, arrived: true });
  assert.deepEqual([r.status, r.json.error], [403, COUNT_WORDS.yes]);
  assert.equal((await env.view(dev)).provenAt, null);
  assert.ok(env.logs.some(l => /a Yes from Mac mini did not go through/.test(l)));
  assert.equal((await env.post('answer', dev, { id: t.id, arrived: true })).status, 200);
  const again = (await env.post('test', dev)).json.test;
  assert.equal((await env.post('answer', mini, { id: again.id, arrived: false })).status, 200);
  assert.equal((await env.view(dev)).provenAt, null);
});

// ---- one limit for an act ----

// A Keychain and an ntfy that each take a while, on a clock the test moves.
function slow({ take, publishTakes = 0, value = newTopic(), keychain = KC }) {
  const s = { t: 0, calls: [], posts: [], value };
  const step = ms => { s.t += ms; };
  const run = async (args, input, { timeoutMs }) => {
    const kind = args[0] === '-i' ? 'write' : args.includes('-w') ? 'read' : 'look';
    s.calls.push({ kind, timeoutMs, at: s.t });
    const ms = take[kind] ?? 0;
    if (ms >= timeoutMs) { step(timeoutMs); return { code: 1, stdout: '', timedOut: true }; }
    step(ms);
    if (kind === 'write') { s.value = / -w (\S+) /.exec(input)[1]; return { code: 0, stdout: '' }; }
    if (s.value === null) return { code: 44, stdout: '' };
    return { code: 0, stdout: kind === 'read' ? s.value : 'attributes' };
  };
  s.topic = createBackupTopic({ file: { read: async () => ({}), write: async () => {} }, run, keychain, readable: async () => true, mono: () => s.t, publish: async m => { s.posts.push(m); step(Math.min(publishTakes, m.timeoutMs)); return publishTakes >= m.timeoutMs ? { sent: false, reason: 'request failed' } : { sent: true }; } });
  return s;
}

test('one act takes about 30 seconds at the most, however slow the Keychain and ntfy are', async () => {
  const forever = 1e9;
  const { version } = await slow({ take: {} }).topic.status();
  for (const [what, value, act] of [['make', null, t => t.make()], ['replace', 'an-old-name', t => t.replace(version)], ['show', 'an-old-name', t => t.show()], ['test', 'an-old-name', t => t.test()], ['test', 'an-old-name', t => t.test(), 15e3]]) {
    for (const take of [{ look: 19e3, read: 19e3, write: 19e3 }, { look: 9e3, read: 9e3, write: 9e3 }, { look: forever }, { read: forever }, { write: forever }, { look: 10e3, write: forever, read: 1 }, {}]) {
      const s = slow({ take, value, publishTakes: forever });
      await act(s.topic);
      assert.ok(s.t <= ACT_MS, `${what} ${JSON.stringify(take)}: ${s.t}`);
      const w = s.calls.findIndex(c => c.kind === 'write');
      if (w >= 0) assert.ok(s.calls.slice(w + 1).some(c => c.kind === 'read' && c.timeoutMs >= ACT_RESERVE_MS / 2), 'a write always leaves time to look at it');
    }
  }
});

test('with too little time left nothing is written or sent, and it says so', async () => {
  const s = slow({ take: { look: 12e3, read: 12e3 }, value: 'an-old-name' });
  const { version } = await s.topic.status();
  s.t = 0;
  assert.deepEqual(await s.topic.replace(version), { ok: false, status: 503, error: `${WORDS.silent} ${WORDS.asBefore}`, code: 'silent' });
  assert.equal(s.value, 'an-old-name');
  assert.equal((await s.topic.test()).error, WORDS.silent);
  assert.equal(s.posts.length, 0);
});

test('the wait behind another act counts: the second one ends when it would have, and starts nothing after that', async () => {
  const s = slow({ take: { look: 1e9 }, value: null });
  const both = await Promise.all([s.topic.make(), s.topic.make(), s.topic.make()]);
  assert.deepEqual(both.map(r => r.error), [WORDS.silent, WORDS.silent, WORDS.silent]);
  assert.ok(s.t <= ACT_MS, String(s.t));
  // An act asked for later has its own time.
  s.calls.length = 0;
  await s.topic.make();
  assert.equal(s.calls[0].timeoutMs, KEYCHAIN_TIMEOUT_MS);
});

test('statuses asked for together share one look; one asked for after a write looks again', async () => {
  let calls = 0, go = () => {}, value = null;
  const wait = new Promise(ok => { go = ok; });
  const run = async (args, input) => {
    if (args[0] === '-i') { value = / -w (\S+) /.exec(input)[1]; return { code: 0 }; }
    if (args.includes('-w')) return { code: 0, stdout: value };
    const was = value;
    if (calls++ === 0) await wait;
    return was === null ? { code: 44, stdout: '' } : { code: 0, stdout: `attributes of ${was}` };
  };
  const t = createBackupTopic({ file: { read: async () => ({}), write: async () => {} }, run, keychain: KC, readable: async () => true, publish: async () => ({ sent: true }) });
  const early = [t.status(), t.status(), t.status()];
  await new Promise(ok => setImmediate(ok));
  assert.equal(calls, 1);
  assert.equal((await t.make()).ok, true);
  const after = await t.status();
  assert.equal(after.topic, 'here', 'not the look that began before the name was made');
  go();
  assert.deepEqual((await Promise.all(early)).map(s => s.topic), ['none', 'none', 'none']);
  const n = calls;
  await t.status();
  assert.equal(calls, n + 1, 'and nothing is kept');
});

test('a Keychain path that is not one word is never handed to `security`', async () => {
  for (const keychain of ['/Users/a b/login.keychain-db', '/tmp/x\ndelete-keychain y', 'login.keychain-db', '/tmp/"x"', '']) {
    let ran = 0;
    const t = createBackupTopic({ file: { read: async () => ({}), write: async () => {} }, run: async () => { ran++; return { code: 0, stdout: 'x' }; }, keychain, readable: async () => true, publish: async () => { ran++; return { sent: true }; } });
    assert.deepEqual([(await t.status()).topic, (await t.status()).why], ['unknown', WORDS.failed]);
    for (const r of [await t.make(), await t.show(), await t.replace('a'.repeat(16)), await t.test()]) assert.equal(r.error, WORDS.failed);
    assert.equal(ran, 0);
  }
});

test('ntfy answering with a redirect: not followed, and not sent', async () => {
  let followed = 0;
  const server = createServer((req, res) => {
    if (req.url === '/elsewhere') { followed++; res.end('a page'); return; }
    res.writeHead(Number(req.url.slice(1)), { Location: '/elsewhere' });
    res.end();
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  try {
    for (const code of [301, 302, 303, 307, 308]) {
      const r = await publish({ topic: newTopic(), ntfyTitle: NTFY.backupTest, fetchImpl: (url, init) => fetch(`http://127.0.0.1:${server.address().port}/${code}`, init) });
      assert.deepEqual(r, { sent: false, reason: `HTTP ${code}` });
    }
    assert.equal(followed, 0);
  } finally { server.closeAllConnections(); await new Promise(ok => server.close(ok)); }
});

test('the test on his phone is fixed, harmless words: no topic, no link, no order', async () => {
  let got = null;
  const topic = newTopic();
  await publish({ topic, ntfyTitle: NTFY.backupTest, priority: 'high', fetchImpl: async (url, o) => { got = { url, ...o }; return { ok: true, status: 200 }; } });
  assert.deepEqual(got.headers, { Title: 'JarvisOS', Priority: 'high' });
  assert.equal(got.body, 'Backup alert test: details are in JarvisOS.');
  assert.equal(got.body, ntfyNote(NTFY.backupTest));
  assert.equal(got.body.includes(topic), false);
});

scenario('no trace of the name: not in a log line, an event, the chat, the state file, argv, a status or an error', async env => {
  const dev = await env.phone();
  const said = [];
  const keep = {};
  for (const m of ['log', 'error', 'warn']) { keep[m] = console[m]; console[m] = (...a) => said.push(a.map(x => (x instanceof Error ? x.stack : String(x))).join(' ')); }
  const names = [], bodies = [], files = [];
  const post = env.post;
  env.post = async (act, ...rest) => { const r = await post(act, ...rest); if (r.json?.topic) names.push(r.json.topic); else bodies.push(r.text); if (existsSync(env.statePath)) files.push(readFileSync(env.statePath, 'utf8')); return r; };
  try {
    await env.withFaceId(dev, 'make');
    await env.withFaceId(dev, 'show');
    await env.withFaceId(dev, 'make');
    await env.withFaceId(dev, 'replace', { version: (await env.view(dev)).version });
    env.ntfy = { sent: false, reason: 'request failed' };
    await env.post('test', dev);
    env.ntfy = { sent: true, reason: null };
    const t = (await env.post('test', dev)).json.test;
    await env.post('answer', dev, { id: t.id, arrived: true });
    env.keychain.add = 'refused'; // its stderr quotes the whole command
    await env.withFaceId(dev, 'replace', { version: (await env.view(dev)).version });
    bodies.push(JSON.stringify(await env.view(dev)));
  } finally { Object.assign(console, keep); }
  assert.equal(new Set(names).size, 2);
  // The stored one, and every one tried: a name that was not kept is no less a name.
  const tried = env.keychain.calls.map(c => / -w (\S+) /.exec(c.input ?? '')?.[1]).filter(Boolean);
  assert.ok(tried.length >= 3);
  const places = {
    log: env.logs.join('\n'), console: said.join('\n'), events: JSON.stringify(env.events), chat: JSON.stringify(env.store.list({ after: 0, limit: 100 })),
    file: files.join('\n'), argv: JSON.stringify(env.keychain.calls.map(c => c.args)), answers: bodies.join('\n')
  };
  for (const n of [...names, ...tried]) for (const [where, text] of Object.entries(places)) assert.equal(text.includes(n), false, where);
  assert.ok(env.logs.some(l => l === 'backup alerts: iPhone made the private name, with Face ID'), env.logs.join('\n'));
  assert.ok(env.keychain.calls.every(c => c.opts.timeoutMs === KEYCHAIN_TIMEOUT_MS && c.args.at(-1) === (c.args[0] === '-i' ? '-i' : KC)));
});

scenario('an answer that can\'t be saved is not a proof', async env => {
  const dev = await env.phone();
  const real = createSentStore(env.statePath);
  let full = false;
  env.topic = createBackupTopic({ file: { read: real.read, write: async v => { if (full) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); return real.write(v); } }, run: env.keychain.run, keychain: KC, now: env.now, publish: async () => env.ntfy });
  env.mount();
  await env.withFaceId(dev, 'make');
  full = true;
  const t = (await env.post('test', dev)).json.test;
  const r = await env.post('answer', dev, { id: t.id, arrived: true });
  assert.deepEqual([r.status, r.json.error], [507, WORDS.notSaved]);
  assert.equal((await env.view(dev)).provenAt, null);
  full = false;
  assert.equal((await env.post('answer', dev, { id: t.id, arrived: true })).status, 200, 'the question still stands');
});

scenario('a state file that is not this server\'s proves nothing', async env => {
  env.keychain.put(newTopic());
  const { version } = await env.topic.status();
  for (const v of ['[]', '{"proof":true}', `{"proof":{"version":"${version}","at":"now"}}`, `{"proof":{"version":"","at":1}}`]) {
    writeFileSync(env.statePath, v);
    assert.equal((await (await env.newTopicModule()).status()).provenAt, null, v);
  }
  writeFileSync(env.statePath, `{"proof":{"version":"${version}","at":1}}`);
  assert.equal((await (await env.newTopicModule()).status()).provenAt, 1);
});

test('a name: 130 random bits in what ntfy and the lead\'s own check take', () => {
  assert.equal(newTopic(n => { assert.equal(n, 26); return Buffer.alloc(n, 255); }), `jarvis-${'7'.repeat(26)}`);
  assert.equal(new Set(Array.from({ length: 200 }, () => newTopic())).size, 200);
  assert.match(newTopic(), /^[A-Za-z0-9_-]{1,64}$/);
});

// ---- the Keychain call itself ----

test('a `security` that hangs is ended after its time limit; one that ends before its input is read is no crash', { skip: process.platform === 'win32' }, async () => {
  const src = await readFile(new URL('../lib/vapid-store.mjs', import.meta.url), 'utf8');
  assert.match(src, /const SECURITY = '\/usr\/bin\/security';/);
  // The same code with a stand-in program in `security`'s place.
  const slow = join(KC_DIR, 'slow'), quick = join(KC_DIR, 'quick');
  writeFileSync(slow, '#!/bin/sh\ntrap "" TERM\nexec /bin/sleep 20\n'); chmodSync(slow, 0o700);
  writeFileSync(quick, '#!/bin/sh\nexec 0<&-\nexit 3\n'); chmodSync(quick, 0o700);
  const load = async program => {
    const at = join(KC_DIR, `store-${randomBytes(4).toString('hex')}.mjs`);
    writeFileSync(at, src.replace("'/usr/bin/security'", JSON.stringify(program)).replaceAll("from './", `from '${new URL('../lib/', import.meta.url).href}`));
    return import(at);
  };
  const t0 = Date.now();
  const hung = await (await load(slow)).runSecurity(['x'], null, { capture: true, timeoutMs: 300 });
  assert.equal(hung.timedOut, true);
  assert.notEqual(hung.code, 0);
  assert.ok(Date.now() - t0 < 5000);
  const r = await (await load(quick)).runSecurity(['-i'], 'x'.repeat(1 << 20), { capture: true, timeoutMs: 5000 });
  assert.equal(r.code, 3);
  assert.equal(r.timedOut, undefined);
});

// ---- Count this iPhone ----

test('an iPhone by its page: never an iPad, whatever it calls itself, nor a Mac', () => {
  const is = ua => isIphone({ headers: { 'user-agent': ua } });
  assert.equal(is(IPHONE), true);
  for (const ua of [IPAD, IPAD_AS_MAC, `${IPAD} iPhone`, '', undefined, 'curl/8']) assert.equal(is(ua), false, String(ua));
});

scenario('only an iPhone that takes notifications is counted, from its own page, and the row says which', async env => {
  const phone = await env.phone('iPhone', { push: false });
  const pad = await env.phone('iPad');
  for (const ua of [IPAD, IPAD_AS_MAC]) {
    // Before Face ID is asked for, and with an answer to one that an iPhone's page got.
    const c = await env.post('challenge', pad, { do: 'count' });
    for (const r of [await env.post('challenge', pad, { do: 'count' }, { 'user-agent': ua }), await env.post('count', pad, { on: true, ...pad.auth.get(c.json.publicKey.challenge) }, { 'user-agent': ua })]) assert.deepEqual([r.status, r.json.error], [403, COUNT_WORDS.iphone]);
  }
  for (const r of [await env.post('challenge', phone, { do: 'count' }), await env.post('count', phone, { on: true })]) assert.deepEqual([r.status, r.json.error, env.devices.countedIds()], [409, COUNT_WORDS.push, []]);
  await env.devices.setPush(phone.id, { endpoint: 'https://push.example.test/p', keys: { p256dh: 'x', auth: 'y' }, origin: ORIGIN });
  assert.equal((await env.post('count', phone, { on: 'yes' })).status, 400);
  assert.deepEqual((await env.count(phone)).json, { counted: true });
  assert.deepEqual(env.devices.countedIds(), [phone.id]);
  assert.deepEqual((await env.view(phone)).device, { name: 'iPhone', iphone: true, push: true, counted: true, fixed: false });
  const v = await env.view(pad, IPAD_AS_MAC);
  assert.deepEqual([v.device, v.others], [{ name: 'iPad', iphone: false, push: true, counted: false, fixed: false }, [{ id: phone.id, name: 'iPhone', push: true, fixed: false, at: env.devices.list().find(d => d.id === phone.id).createdAt }]]);
  assert.deepEqual((await env.uncount(phone)).json, { counted: false });
  assert.deepEqual(env.devices.countedIds(), []);
});

scenario('a count takes Face ID for that act: a cookie with no passkey, whatever it calls itself, can\'t count itself', async env => {
  const mini = await env.phone('Mac mini', { faceId: false });
  for (const r of [await env.post('challenge', mini, { do: 'count' }), await env.post('count', mini, { on: true, instead: [] })]) assert.ok([400, 403].includes(r.status), r.text);
  const phone = await env.phone();
  assert.equal((await env.post('count', phone, { on: true, instead: [] })).status, 400, 'the iPhone\'s own cookie alone does not either');
  // Another act's answer, a second use, and another device's.
  assert.equal((await env.withFaceId(phone, 'show', { as: 'count', extra: { on: true, instead: [] } })).status, 403);
  assert.equal((await env.withFaceId(phone, 'count', { as: 'show' })).status, 403, 'nor does a count\'s answer show the name');
  const c = await env.post('challenge', phone, { do: 'count' });
  const answer = { ...phone.auth.get(c.json.publicKey.challenge), on: true, instead: [] };
  assert.equal((await env.post('count', mini, answer)).status, 403);
  assert.equal((await env.post('count', phone, answer)).status, 403, 'spent on the other device');
  assert.deepEqual([env.devices.countedIds(), env.feed], [[], []]);
  const c2 = await env.post('challenge', phone, { do: 'count' });
  const good = { ...phone.auth.get(c2.json.publicKey.challenge), on: true, instead: [] };
  assert.equal((await env.post('count', phone, good)).status, 200);
  await env.uncount(phone);
  assert.equal((await env.post('count', phone, good)).status, 403, 'not twice');
  assert.deepEqual(env.devices.countedIds(), []);
});

scenario('one iPhone counts at a time: counting one ends the other, only as the page said, and every page lists who counts', async env => {
  const old = await env.phone('iPhone');
  const phone = await env.phone('New iPhone');
  const pad = await env.phone('iPad');
  await env.count(old);
  assert.deepEqual((await env.view(phone)).others.map(o => [o.id, o.fixed]), [[old.id, false]], 'an iPhone that isn\'t counted is told who is');
  // A page that said nothing of it, or another's name: nothing changes.
  for (const instead of [[], [pad.id], [old.id, pad.id]]) {
    const r = await env.count(phone, { instead });
    assert.deepEqual([r.status, r.json.error, env.devices.countedIds()], [409, COUNT_WORDS.changed, [old.id]]);
  }
  assert.equal((await env.withFaceId(phone, 'count', { extra: { on: true } })).status, 409, 'a page that sends no list said nothing');
  assert.equal((await env.count(phone)).status, 200);
  assert.deepEqual(env.devices.countedIds(), [phone.id]);
  assert.deepEqual([(await env.view(old)).device.counted, (await env.view(old)).others.map(o => o.name)], [false, ['New iPhone']]);
  assert.deepEqual((await env.view(pad)).others.map(o => o.name), ['New iPhone']);
  // Kept so on disk, for the next start.
  await env.devices.load();
  assert.deepEqual(env.devices.countedIds(), [phone.id]);
  // Two on file, from before there could be one alone: each page lists the other, and a count ends it.
  const rows = JSON.parse(await readFile(join(env.dir, 'devices.json'), 'utf8'));
  for (const d of rows) d.counted = [old.id, phone.id].includes(d.id);
  writeFileSync(join(env.dir, 'devices.json'), JSON.stringify(rows));
  await env.devices.load();
  assert.deepEqual([(await env.view(old)).device.counted, (await env.view(old)).others.map(o => o.name)], [true, ['New iPhone']]);
  assert.equal((await env.count(old)).status, 200);
  assert.deepEqual(env.devices.countedIds(), [old.id]);
});

scenario('each change is one line in the Feed, and nothing else is; a Feed that can\'t be written stops nothing', async env => {
  const old = await env.phone('Old iPhone');
  const phone = await env.phone('iPhone');
  await env.count(old);
  await env.count(old); // already so
  await env.count(phone);
  await env.uncount(phone);
  await env.uncount(phone);
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual(env.feed, [
    'Old iPhone is the iPhone that counts now, set with Face ID: an alert it takes is one that reached you.',
    'iPhone is the iPhone that counts now, set with Face ID: an alert it takes is one that reached you. Old iPhone no longer counts.',
    'iPhone no longer counts. No iPhone does now, so the backup by ntfy goes out with every alert that has one.'
  ]);
  assert.ok(env.logs.some(l => l === 'backup alerts: iPhone is counted now, with Face ID (1 counted in all); no longer counted: Old iPhone'), env.logs.join('\n'));
  assert.equal(countLine({ name: 'A', on: true, ended: ['B', 'C'], left: [{ name: 'D', fixed: true }, { name: 'E', fixed: false }] }), 'A is the iPhone that counts now, set with Face ID: an alert it takes is one that reached you. B, C no longer count. Still counted: D (by a setting on the Mac mini), E.');
  for (const tell of [() => { throw new Error('x'); }, async () => { throw new Error('x'); }, () => new Promise(() => {})]) {
    const backup = createBackupRoutes({ topic: env.topic, stepUp: env.stepUp, devices: env.devices, tell, log: () => {} });
    env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [HOST] }, now: env.now, log: () => {}, pingMs: 60e3, backup });
    assert.equal((await env.count(phone)).status, 200);
    assert.equal((await env.uncount(phone)).status, 200);
  }
});

scenario('a counted iPhone can always stop counting itself: with no approver mark, no passkey, no notifications, or a page that says it is no iPhone', async env => {
  const phone = await env.phone();
  await env.count(phone);
  await env.devices.setApprover(phone.id, false);
  await env.stepUp.forget(phone.id);
  await env.devices.setPush(phone.id, null);
  assert.equal((await env.view(phone)).device.counted, true, 'it still counts until he says so');
  assert.equal((await env.post('count', phone, { on: true })).status, 403);
  // The gate that is left: its own cookie, the login, and its own page.
  assert.equal((await env.post('count', phone, { on: false }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await env.post('count', null, { on: false })).status, 401);
  assert.equal((await env.post('count', phone, { on: false }, { authorization: 'Bearer x' })).status, 403);
  assert.deepEqual(env.devices.countedIds(), [phone.id]);
  assert.deepEqual((await env.post('count', phone, { on: false }, { 'user-agent': IPAD_AS_MAC })).json, { counted: false });
  assert.deepEqual(env.devices.countedIds(), []);
  // One device can't stop another.
  const two = await env.phone('Two');
  await env.count(two);
  await env.uncount(phone);
  assert.deepEqual(env.devices.countedIds(), [two.id]);
});

test('an uncount whose write fails holds for the run and says so; a count whose write fails changes nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ccr-count-'));
  let shut = null;
  const store = createDeviceStore({ path: join(dir, 'devices.json'), closed: () => shut });
  await store.load();
  const pair = async name => { const st = await store.start(name); await store.approve(st.code); return (await store.status(`${PAIR_COOKIE_NAME}=${st.pairToken}`)).device.id; };
  const a = await pair('A phone'), b = await pair('B phone');
  await store.setCounted(a, true);
  chmodSync(dir, 0o500);
  try {
    await assert.rejects(store.setCounted(b, true, { instead: [a] }));
    assert.deepEqual(store.countedIds(), [a], 'both as they were');
    const r = await store.setCounted(a, false);
    assert.deepEqual([r.ok, r.changed, r.unwritten, store.countedIds()], [true, true, true, []]);
  } finally { chmodSync(dir, 0o700); }
  assert.equal(JSON.parse(readFileSync(join(dir, 'devices.json'), 'utf8')).find(d => d.id === a).counted, true, 'the file still says so');
  await store.setPush(b, null); // any other write puts it on file
  assert.equal(JSON.parse(readFileSync(join(dir, 'devices.json'), 'utf8')).find(d => d.id === a).counted, false);
  // Pairing closed for the run: no count, and an uncount all the same.
  await store.setCounted(a, true);
  shut = 'closed';
  assert.equal((await store.setCounted(b, true, { instead: [a] })).ok, false);
  assert.deepEqual([(await store.setCounted(a, false)).ok, store.countedIds()], [true, []]);
});

scenario('a revoke says when it was the iPhone that counted', async env => {
  const phone = await env.phone();
  const pad = await env.phone('iPad');
  await env.count(phone);
  await env.devices.revoke(phone.id, 'iPad');
  await env.devices.revoke(pad.id, 'a test');
  const [one, two] = env.events.filter(e => e.kind === 'revoked');
  assert.equal(chatEventLine(one), 'a chat device was revoked: iPhone, the iPhone that counted: it no longer does');
  assert.equal(chatEventLine(two), 'a chat device was revoked: iPad');
});

scenario('a re-paired iPhone is counted again by hand, never by itself', async env => {
  const phone = await env.phone();
  await env.count(phone);
  assert.deepEqual(env.devices.countedIds(), [phone.id]);
  await env.devices.revoke(phone.id, 'a test');
  assert.deepEqual(env.devices.countedIds(), []);
  const again = await env.phone();
  assert.equal((await env.view(again)).device.counted, false);
  assert.deepEqual(env.devices.countedIds(), []);
  await env.count(again);
  assert.deepEqual(env.devices.countedIds(), [again.id]);
  const file = JSON.parse(await readFile(join(env.dir, 'devices.json'), 'utf8').catch(() => 'null'));
  if (file) assert.equal(file.find(d => d.id === phone.id).counted, false, 'the revoked row holds no count');
});

scenario('a device config lists counts beside the marked one, whatever the page does, and the page can say so', async env => {
  const fixed = await env.phone('Desk phone');
  const phone = await env.phone();
  env.configured = [fixed.id];
  env.mount();
  assert.deepEqual((await env.view(fixed)).device, { name: 'Desk phone', iphone: true, push: true, counted: true, fixed: true });
  assert.deepEqual((await env.view(phone)).others.map(o => [o.name, o.fixed]), [['Desk phone', true]]);
  assert.equal((await env.count(phone)).status, 200);
  assert.deepEqual([(await env.view(fixed)).device.counted, (await env.view(phone)).device.counted], [true, true]);
  await env.uncount(phone);
  // Nothing it does to its own mark changes whether it counts, so the Feed is not told that it does.
  await env.count(fixed);
  await new Promise(ok => setImmediate(ok));
  const before = env.feed.length;
  await env.uncount(fixed);
  await new Promise(ok => setImmediate(ok));
  assert.equal((await env.view(fixed)).device.counted, true);
  assert.equal(env.feed.length, before);
  assert.match(env.feed[0], /Still counted: Desk phone \(by a setting on the Mac mini\)\.$/);
  assert.equal(env.feed[1], 'iPhone no longer counts. Still counted: Desk phone (by a setting on the Mac mini).');
});

scenario('a count that can\'t be saved is said, and so is an uncount that holds only for now', async env => {
  const phone = await env.phone();
  let answer = async () => { throw Object.assign(new Error('x'), { code: 'ENOSPC' }); };
  env.devices = Object.assign(Object.create(env.devices), { ...env.devices, setCounted: (...a) => answer(...a) });
  env.mount();
  let r = await env.count(phone);
  assert.deepEqual([r.status, r.json.error, env.feed], [507, COUNT_WORDS.notSaved, []]);
  answer = async () => ({ ok: true, changed: true, ended: [], unwritten: true, code: 'ENOSPC' });
  r = await env.uncount(phone);
  await new Promise(ok => setImmediate(ok));
  assert.deepEqual([r.status, r.json.error, env.feed.length], [507, COUNT_WORDS.notKept, 1]);
});

test('an iPhone counted while the server runs counts from the next alert on', async () => {
  let ids = [];
  const { svc, device, close } = await makePushEnv({ countedDevices: () => ids });
  try {
    const phone = await device('iPhone');
    await device('iPad');
    const alert = { title: 'x', feed: true, severity: 'info', tag: `jos-project-${'a'.repeat(16)}` };
    assert.deepEqual(await svc.projectAlert(alert), { tried: 0, reached: 0, took: 2 });
    ids = [phone.id];
    assert.deepEqual(await svc.projectAlert(alert), { tried: 1, reached: 1, took: 2 });
  } finally { await close(); }
});

test('server.mjs counts both, gives the page\'s module the real ntfy way out, and keeps its file in data', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const countedDevices = \(\) => \[\.\.\.counted\.ids, \.\.\.chatDevices\.countedIds\(\)\];/);
  assert.match(src, /createBackupTopic\(\{ file: backupFile, publish \}\)/);
  assert.match(src, /createSentStore\(join\(HERE, 'data', 'backup-alerts\.json'\)/);
  assert.match(src, /createBackupRoutes\(\{ topic: backupTopic, stepUp, devices: chatDevices, configured: counted\.ids, tell: line => sendFeedAlert\(\{ title: 'JarvisOS', message: oneLine\(line\) \}\),/);
  assert.match(src, /chat = createChatRoutes\(\{[^}]*\bbackup, agentStop,/);
  assert.equal(existsSync(KC), true);
});
