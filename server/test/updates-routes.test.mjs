// Who may let updates in for a night, and who may turn that off (lib/updates-routes.mjs; NEXT
// §196), through the chat's own router with a software passkey; and how server.mjs wires it.
// Every device and host is invented; nothing listens but a scratch server on a free port.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { authenticator, enrol, HOST, PAGE } from './helpers/passkey.mjs';
import { createChatRoutes } from '../lib/chat-routes.mjs';
import { createStepUp, CHALLENGE_TTL_MS, REGISTER_TTL_MS } from '../lib/stepup.mjs';
import { PAIR_CODE_TTL_MS, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createUpdatesYes, endOf, YES_FILE, YES_WORDS } from '../lib/updates-yes.mjs';
import { createUpdatesRoutes, purposeOf, UPDATES_ROUTES, UPDATES_ROUTE_WORDS } from '../lib/updates-routes.mjs';

const HOUR = 3600e3;
const EVE = new Date(2026, 11, 23, 22, 10).getTime();
const SEVEN = new Date(2026, 11, 24, 7, 0).getTime();
const flush = () => new Promise(r => setTimeout(r, 5));

async function setup() {
  const env = await makeChatEnv();
  env.clock.t = EVE;
  const dir = mkdtempSync(join(tmpdir(), 'updates-routes-'));
  env.path = join(dir, YES_FILE);
  env.stepUp = createStepUp({ path: join(env.dir, 'passkeys.json'), now: env.now });
  await env.stepUp.load();
  env.logs = []; env.feed = []; env.card = true;
  env.yes = createUpdatesYes({ path: env.path, now: env.now, log: l => env.logs.push(l), approver: id => env.devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true) });
  env.yes.load();
  const updates = createUpdatesRoutes({ yes: env.yes, offer: () => (env.card ? endOf(env.now()) : null), stepUp: { challenge: (...a) => env.stepUp.challenge(...a), verifyAssertion: async (...a) => { const v = await env.stepUp.verifyAssertion(...a); env.onVerified?.(); return v; } }, devices: env.devices, feed: l => env.feed.push(l), log: l => env.logs.push(l) });
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [HOST], chat: { login: 'owner@example.test' } }, now: env.now, log: () => {}, pingMs: 60e3, updates });
  env.extra.push(async (req, res) => { await env.routes.handler(req, res); return true; });
  env.post = (what, dev, body = {}, headers = {}, method = 'POST') => env.call({ method, path: `/api/updates/${what}`, headers: { ...PAGE, 'tailscale-user-login': 'owner@example.test', cookie: dev?.cookie ?? '', ...headers }, ...(method === 'GET' ? {} : { body }) });
  env.device = async (name = 'iPhone', { approver = true, faceId = true } = {}) => {
    const d = await env.pair(name);
    if (approver) await env.devices.setApprover(d.id, true);
    return { ...d, name, auth: faceId ? await enrol(env.stepUp, env.devices, { id: d.id, name }) : authenticator() };
  };
  env.allow = async (dev, until = SEVEN) => {
    const c = await env.post('challenge', dev, { until });
    if (c.status !== 200) return c;
    return env.post('allow', dev, { until, ...dev.auth.get({ challenge: c.json.publicKey.challenge }) });
  };
  env.done = async () => { await env.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); };
  return env;
}
const scenario = (name, fn) => test(name, async () => { const env = await setup(); try { await fn(env); } finally { await env.done(); } });

scenario('Face ID on an approver device lets updates in until 7; one tap with no Face ID turns it off', async env => {
  const phone = await env.device('Kitchen iPhone');
  const r = await env.allow(phone);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.ok, r.json.until, r.headers['cache-control']], [true, SEVEN, 'no-store']);
  assert.equal(env.yes.look(), 'on');
  assert.equal(env.yes.current().device, phone.id);
  await flush();
  assert.deepEqual(env.feed, ['Updates may go in without a tap until 7:00 AM: allowed with Face ID on Kitchen iPhone.']);
  const twice = await env.post('challenge', phone, { until: SEVEN });
  assert.deepEqual([twice.status, twice.json.error], [409, YES_WORDS.on]);
  // Any paired device, approver or not.
  const plain = await env.device('Old iPad', { approver: false, faceId: false });
  assert.equal((await env.post('stop', plain, { id: 'ffffffffffffffff' })).status, 409);
  assert.equal((await env.post('stop', plain, { id: 'x' })).status, 400);
  assert.equal(env.yes.look(), 'on');
  const off = await env.post('stop', plain, { id: r.json.id });
  assert.deepEqual([off.status, off.json], [200, { ok: true }]);
  assert.equal(env.yes.look(), 'off');
  await flush();
  assert.equal(env.feed[1], 'Updates wait for a tap again: turned off on Old iPad.');
});

scenario('nobody else can: no cookie, no approver mark, no passkey, a Shortcut key, another origin, another login', async env => {
  const phone = await env.device('iPhone');
  const plain = await env.device('Old iPad', { approver: false, faceId: false });
  const mini = await env.device('Mac mini', { faceId: false });
  const body = { until: SEVEN };
  for (const what of ['challenge', 'allow', 'stop']) {
    assert.equal((await env.post(what, null, body)).status, 401, what);
    assert.equal((await env.post(what, phone, body, { authorization: 'Bearer x' })).status, 403, what);
    assert.equal((await env.post(what, phone, body, { origin: 'https://other.example.test' })).status, 403, what);
    assert.equal((await env.post(what, phone, body, { origin: '' })).status, 403, what);
    assert.equal((await env.post(what, phone, body, { 'tailscale-user-login': 'other@example.test' })).status, 403, what);
    assert.ok((await env.post(what, phone, body, {}, 'GET')).status >= 400, what);
  }
  for (const what of ['challenge', 'allow']) { const r = await env.post(what, plain, body); assert.deepEqual([r.status, r.json.error], [403, UPDATES_ROUTE_WORDS.approver]); }
  assert.equal((await env.post('challenge', mini, body)).status, 403);
  assert.ok((await env.post('allow', mini, body)).status >= 400);
  assert.ok((await env.post('allow', phone, body)).status >= 400, 'no Face ID answer');
  assert.equal((await env.post('other', phone, body)).status, 404);
  assert.deepEqual([env.yes.look(), existsSync(env.path)], ['off', false]);
});

scenario('an answer for something else, for another device, used twice, or from a device revoked meanwhile gives nothing', async env => {
  const phone = await env.device('iPhone'), pad = await env.device('iPad');
  const body = { until: SEVEN };
  const other = env.stepUp.challenge(phone.id, 'drill:start', PAGE.origin);
  assert.ok((await env.post('allow', phone, { ...body, ...phone.auth.get({ challenge: other.publicKey.challenge }) })).status >= 400);
  const c = await env.post('challenge', phone, body);
  assert.ok((await env.post('allow', pad, { ...body, ...pad.auth.get({ challenge: c.json.publicKey.challenge }) })).status >= 400);
  assert.equal(env.yes.look(), 'off');
  assert.equal(purposeOf(SEVEN), `updates:let-in:${SEVEN}`);
  // And an answer for this gives nothing else.
  const mine = await env.post('challenge', phone, body);
  const v = await env.stepUp.verifyAssertion(phone.id, 'drill:start', phone.auth.get({ challenge: mine.json.publicKey.challenge }), PAGE.origin);
  assert.equal(v.ok, false);
  const c2 = await env.post('challenge', phone, body);
  const said = { ...body, ...phone.auth.get({ challenge: c2.json.publicKey.challenge }) };
  const real = env.stepUp.verifyAssertion;
  env.stepUp.verifyAssertion = async (...a) => { const r = await real.apply(env.stepUp, a); await env.devices.setApprover(phone.id, false); return r; };
  const late = await env.post('allow', phone, said);
  env.stepUp.verifyAssertion = real;
  assert.deepEqual([late.status, late.json.error], [403, UPDATES_ROUTE_WORDS.approver]);
  assert.equal(env.yes.look(), 'off');
  const ok = await env.allow(pad);
  assert.equal(ok.status, 200);
  await env.post('stop', pad, { id: ok.json.id });
  const c3 = await env.post('challenge', pad, body);
  const once = { ...body, ...pad.auth.get({ challenge: c3.json.publicKey.challenge }) };
  const first = await env.post('allow', pad, once);
  assert.equal(first.status, 200);
  await env.post('stop', pad, { id: first.json.id });
  assert.ok((await env.post('allow', pad, once)).status >= 400, 'a Face ID answer is good once');
  assert.equal(env.yes.look(), 'off');
});

scenario('only on an open card, and only for this night', async env => {
  const phone = await env.device('iPhone');
  for (const until of [undefined, null, 'x', 1.5]) assert.equal((await env.post('challenge', phone, { until })).status, 400, String(until));
  const stale = await env.post('challenge', phone, { until: SEVEN - 24 * HOUR });
  assert.deepEqual([stale.status, stale.json.error], [409, YES_WORDS.stale]);
  assert.equal((await env.post('challenge', phone, { until: SEVEN + 24 * HOUR })).status, 409);
  // The card goes while Face ID is up.
  const c = await env.post('challenge', phone, { until: SEVEN });
  const said = { until: SEVEN, ...phone.auth.get({ challenge: c.json.publicKey.challenge }) };
  env.card = false;
  const none = await env.post('allow', phone, said);
  assert.deepEqual([none.status, none.json.error], [409, UPDATES_ROUTE_WORDS.noCard]);
  assert.equal((await env.post('challenge', phone, { until: SEVEN })).status, 409);
  // And in the moment the answer is being checked.
  env.card = true;
  env.onVerified = () => { env.card = false; };
  const late = await env.allow(phone);
  assert.deepEqual([late.status, late.json.error], [409, UPDATES_ROUTE_WORDS.noCard]);
  assert.equal(env.yes.look(), 'off');
});

scenario('a pairing, a passkey being set up and an open Face ID check each count as under way, and only for their time', async env => {
  const quiet = () => [env.stepUp.waiting(), env.devices.pairing()];
  const phone = await env.device('iPhone');
  assert.deepEqual(quiet(), [false, false], 'all done');
  env.clock.t += 1000;
  const c = await env.post('challenge', phone, { until: SEVEN });
  assert.deepEqual([c.status, ...quiet()], [200, true, false]);
  await env.post('allow', phone, { until: SEVEN, ...phone.auth.get({ challenge: c.json.publicKey.challenge }) });
  assert.deepEqual(quiet(), [false, false], 'answered');
  // One left open is over with its two minutes.
  env.stepUp.challenge(phone.id, 'x', PAGE.origin);
  env.clock.t += CHALLENGE_TTL_MS;
  assert.equal(env.stepUp.waiting(), true);
  env.clock.t += 1;
  assert.equal(env.stepUp.waiting(), false);
  assert.equal(env.stepUp.registerOptions({ id: phone.id, name: phone.name }, PAGE.origin).ok, true);
  assert.equal(env.stepUp.waiting(), true);
  env.clock.t += REGISTER_TTL_MS;
  assert.equal(env.stepUp.waiting(), false);
  const start = await env.devices.start('Old iPad');
  assert.equal(env.devices.pairing(), true);
  await env.devices.approve(start.code, { by: 'the test' });
  assert.equal(env.devices.pairing(), true, 'its cookie is not handed over yet');
  await env.devices.status(`${PAIR_COOKIE_NAME}=${start.pairToken}`);
  assert.equal(env.devices.pairing(), false);
  await env.devices.start('Old iPad 2');
  env.clock.t += PAIR_CODE_TTL_MS;
  assert.equal(env.devices.pairing(), false, 'its code is over');
});

test('server.mjs: one yes, its file beside the sockets, held until the chat is on; and only the route gives one', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const updatesYes = createUpdatesYes\(\{ path: join\(homedir\(\), '\.local', 'state', 'jarvis-os', YES_FILE\), approver: id => restartHooks\.approver\(id\), onChange: \(\) => restartLoop\.yesChanged\(\) \}\);\nupdatesYes\.load\(\);/);
  assert.match(src, /timedHold: \(\) => 'not-known', approver: \(\) => null \};/);
  assert.match(src, /  yes: updatesYes,\n  timedHold: \(\) => restartHooks\.timedHold\(\),\n  leadHears: \(\) => restartHooks\.leadHears\(\),\n/);
  assert.match(src, /leadHears: \(\) => false, tell/, 'until the chat is up nobody hears');
  assert.match(src, /\n  restartHooks\.leadHears = \(\) => socketRouter\.channelLine\(\)\.connected;\n/);
  assert.match(src, /restartHooks\.timedHold = \(\) => timedHoldOf\(\{\n    cards: \(\) => drillChecks\.cards\(\),\n    drill: \(\) => drill\.busy\(\),\n    recovering: \(\) => recover\.view\(\)\.running !== null,\n    hears: \(\) => socketRouter\.channelLine\(\)\.connected,\n    faceId: \(\) => machineAsks\.view\(\) !== null \|\| stepUp\.waiting\(\) \|\| chatDevices\.pairing\(\)\n  \}\);/);
  assert.match(src, /restartHooks\.approver = id => chatDevices\.list\(\)\.some\(d => d\.id === id && !d\.revokedAt && d\.approver === true\);/);
  assert.match(src, /createUpdatesRoutes\(\{ yes: updatesYes, offer: \(\) => restartLoop\.letInUntil\(\), stepUp, devices: chatDevices,/);
  assert.equal(src.split('createUpdatesYes(').length, 2);
  const lib = new URL('../lib/', import.meta.url);
  for (const f of await readdir(lib)) {
    const code = f.endsWith('.mjs') ? (await readFile(new URL(f, lib), 'utf8')).replace(/^\s*\/\/.*$/gm, '') : '';
    if (/\byes\??\.grant\b/.test(code)) assert.equal(f, 'updates-routes.mjs');
    if (code.includes('updates-until.json')) assert.equal(f, 'updates-yes.mjs');
  }
  assert.deepEqual(UPDATES_ROUTES, ['/api/updates/challenge', '/api/updates/allow', '/api/updates/stop']);
});
