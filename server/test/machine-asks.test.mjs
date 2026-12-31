// What the admin socket may only ask for (board 14c24c04; Ultron's 12-08 M1 on pairing):
// a pairing code is approved from the socket only while no device is paired
// (lib/chat-devices.mjs, `machine`), and the approver mark and a Shortcut code asked
// there wait for Face ID on an approver device (lib/machine-asks.mjs). A software
// authenticator stands in for Face ID (helpers/passkey.mjs). Every server here is the
// test's own, on its own port, sockets and temp folder; every name and host is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { shortTmp } from './helpers/temp.mjs';
import { readFile, mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { authenticator, enrol, direct, HOST, ORIGIN, PAGE } from './helpers/passkey.mjs';
import { createStepUp, deviceEvent } from '../lib/stepup.mjs';
import { createMachineAsks, purposeOf, ASK_TTL_MS, ASK_KEEP_MS, ASKS_PER_WINDOW, ASKS_PER_OPENER, ASK_WINDOW_MS, ASK_REFUSED_WAIT_MS, ASK_AFTER_NOTE_MS, ASK_KINDS, NO_HOLDER, WITHDRAWN } from '../lib/machine-asks.mjs';
import { createChatRoutes, createAdminRouter, chatRouteName } from '../lib/chat-routes.mjs';
import { createShortcutAdminRouter } from '../lib/shortcut-routes.mjs';
import { createShortcutKeys, KEY_NAME_WORDS, KEYS_MAX } from '../lib/shortcut-keys.mjs';
import { createDeviceStore, MACHINE_APPROVE_REFUSED, PAIR_COOKIE_NAME, PAIR_ATTEMPTS } from '../lib/chat-devices.mjs';
import { chatEventLine, ALERTED_KINDS } from '../lib/chat-events.mjs';
import { LIMITED_KINDS } from '../lib/chat-alert-limit.mjs';

const LOGIN = 'owner@example.test';
const OWNER = { ...PAGE, 'tailscale-user-login': LOGIN };
const BIN = fileURLToPath(new URL('../../bin/chat-pair', import.meta.url));

// One chat server per test: the page routes with the asks, and the admin socket's two
// routers split the way server.mjs splits them, called with no socket in between
// (`env.machine`) or, for bin/chat-pair, behind a Unix socket of the test's own.
async function setup({ wrapStepUp = null, justStarted = false } = {}) {
  const env = await makeChatEnv();
  const onEvent = e => env.events.push(e);
  const stepUp = createStepUp({ path: join(env.dir, 'passkeys.json'), now: env.now, onEvent });
  await stepUp.load();
  env.stepUp = stepUp;
  env.timers = [];
  env.logs = [];
  // The asks as a server holds them that started ten minutes before the test's clock:
  // the wait and the note a start seeds are over. `justStarted` makes them at the
  // test's own time, as a restart does.
  if (!justStarted) env.clock.t -= ASK_AFTER_NOTE_MS;
  env.asks = createMachineAsks({ stepUp: wrapStepUp ? wrapStepUp(stepUp, env) : stepUp, devices: env.devices, now: env.now, onEvent, log: l => env.logs.push(l), setTimer: (fn, ms) => { env.timers.push({ fn, ms }); } });
  if (!justStarted) env.clock.t += ASK_AFTER_NOTE_MS;
  env.keys = createShortcutKeys({ path: join(env.dir, 'shortcut-keys.json'), now: env.now, onEvent, log: () => {} });
  await env.keys.load();
  env.killed = false;
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { chat: { login: LOGIN }, allowedHosts: [HOST] }, now: env.now, onEvent, log: () => {}, pingMs: 60e3, machineAsks: env.asks });
  env.extra.push(async (req, res) => { await env.routes.handler(req, res); return true; });
  const chatAdmin = createAdminRouter({ devices: env.devices, onEvent, stepUp, asks: env.asks });
  const keyAdmin = createShortcutAdminRouter({ keys: env.keys, killed: () => env.killed, asks: env.asks, onEvent });
  env.admin = (req, res) => (keyAdmin.owns(new URL(req.url, 'http://unix').pathname) ? keyAdmin.handler(req, res) : chatAdmin(req, res));
  env.machine = (path, body) => direct(env.admin, { path, body });
  env.approver = async name => { const d = await env.pair(name); await env.devices.setApprover(d.id, true); return { ...d, name }; };
  // An approver device with a confirmed passkey: one that can answer an ask.
  env.holder = async name => { const d = await env.approver(name); d.auth = await enrol(stepUp, env.devices, d); return d; };
  env.page = (path, cookie, body = {}, headers = {}) => env.call({ method: 'POST', path, headers: { ...OWNER, cookie, ...headers }, body });
  env.challenge = (dev, id) => env.page(`/api/machine-ask/${id}/challenge`, dev.cookie);
  env.confirm = async (dev, id, auth = dev.auth) => {
    const c = await env.challenge(dev, id);
    if (c.status !== 200) return c;
    return env.page(`/api/machine-ask/${id}/confirm`, dev.cookie, auth.get({ challenge: c.json.publicKey.challenge }));
  };
  env.status = async dev => (await env.call({ path: '/api/chat/status', headers: { ...OWNER, cookie: dev.cookie } })).json;
  env.isApprover = name => env.devices.list().find(d => d.name === name)?.approver === true;
  env.kinds = () => env.events.map(e => e.kind);
  return env;
}

// ---- 1. a pairing code: the machine approves the first device only ----

test('the device store: the machine approves while nothing is paired, and never after; a refusal counts no try and leaves the pairing waiting', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'ma-'));
  try {
    let t = 1794380000000;
    const devices = createDeviceStore({ path: join(dir, 'devices.json'), now: () => t });
    await devices.load();
    const s1 = await devices.start('first phone');
    assert.equal(s1.first, true, 'nothing is paired: the page is told the machine approves this one');
    assert.deepEqual(await devices.approve(s1.code, { by: 'chat-pair on this machine', machine: true }), { ok: true, name: 'first phone' });
    const first = await devices.status(`${PAIR_COOKIE_NAME}=${s1.pairToken}`);
    assert.equal(first.state, 'paired');

    const s2 = await devices.start('second pad');
    assert.equal(s2.first, false);
    for (let i = 0; i < PAIR_ATTEMPTS + 2; i++) {
      assert.deepEqual(await devices.approve(s2.code, { by: 'chat-pair on this machine', machine: true }), { ok: false, status: 409, paired: true, error: MACHINE_APPROVE_REFUSED }, `try ${i + 1}`);
    }
    assert.equal(devices.pendingCode(), s2.code, 'refused tries are no wrong codes: the pairing still waits');
    assert.equal((await devices.status(`${PAIR_COOKIE_NAME}=${s2.pairToken}`)).state, 'pending');
    // A wrong code from the machine is refused the same way: it learns nothing about the code.
    assert.equal((await devices.approve('NOTITX', { machine: true })).paired, true);
    // The paired device's page approves it (no `machine`).
    assert.equal((await devices.approve(s2.code, { by: 'first phone' })).ok, true);
    assert.equal((await devices.status(`${PAIR_COOKIE_NAME}=${s2.pairToken}`)).state, 'paired');
    assert.equal(devices.list().length, 2);

    // Every device revoked: the way back is the machine again.
    for (const d of devices.list()) await devices.revoke(d.id, 'the test');
    const s3 = await devices.start('new phone');
    assert.equal(s3.first, true);
    assert.equal((await devices.approve(s3.code, { machine: true })).ok, true);
    // `machine` must be exactly true: a store call without it is a paired device's.
    t += 1;
    assert.equal((await devices.status(`${PAIR_COOKIE_NAME}=${s3.pairToken}`)).state, 'paired');
    const s4 = await devices.start('fourth');
    assert.equal((await devices.approve(s4.code, { machine: 'yes' })).ok, true, 'only the admin router says machine: true');
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
});

test('M1 as found: a process of this user pairs itself on loopback with a made-up login, and the admin socket no longer finishes it', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    // The made-up login header on loopback, no Origin (curl): the pairing starts, as before.
    const start = await env.call({ method: 'POST', path: '/api/pair/start', headers: { 'tailscale-user-login': LOGIN }, body: { name: 'not the owner' } });
    assert.equal(start.status, 200, start.text);
    assert.equal(start.json.first, false);
    const pairCookie = start.headers['set-cookie'][0].split(';')[0];
    // The socket's approval: refused, reported, nothing paired, the code not burned.
    const before = env.events.length;
    const r = await env.machine('/admin/approve', { code: start.json.code });
    assert.deepEqual([r.status, r.json], [409, { error: MACHINE_APPROVE_REFUSED }]);
    assert.deepEqual(env.events.slice(before), [{ kind: 'machine-refused', what: 'pairing' }]);
    const st = await env.call({ path: '/api/pair/status', headers: { 'tailscale-user-login': LOGIN, cookie: pairCookie } });
    assert.equal(st.json.state, 'pending');
    assert.equal(st.headers['set-cookie'], undefined, 'no device cookie');
    assert.deepEqual(env.devices.list().map(d => d.name), ['iPhone']);
    // The rest of the chain finds nothing to hold: no such device to mark, and a
    // Shortcut code is only asked for (below), never handed over.
    assert.equal((await env.machine('/admin/approver', { device: 'not the owner', on: true })).status, 404);
    const code = await env.machine('/admin/shortcut/code', { name: 'Mine' });
    assert.equal(code.status, 202);
    assert.equal(code.json.code, undefined);
    assert.equal(env.keys.waiting(), null, 'no code exists until Face ID passes');
    // The owner can still approve a real second device from the phone's page.
    const ok = await env.page('/api/pair/approve', phone.cookie, { code: start.json.code });
    assert.equal(ok.status, 200, ok.text);
  } finally { await env.close(); }
});

test('the first device still pairs from the machine: /admin/approve with nothing paired, a wrong code first', async () => {
  const env = await setup();
  try {
    const start = await env.call({ method: 'POST', path: '/api/pair/start', headers: OWNER, body: { name: 'iPhone' } });
    assert.equal(start.json.first, true);
    assert.equal((await env.machine('/admin/approve', { code: 'NOTITX' })).status, 400);
    const ok = await env.machine('/admin/approve', { code: start.json.code });
    assert.deepEqual([ok.status, ok.json], [200, { ok: true, name: 'iPhone' }]);
    assert.ok(env.events.some(e => e.kind === 'pairing-approved' && e.by === 'chat-pair'));
    assert.ok(!env.kinds().includes('machine-refused'));
    const got = await env.call({ path: '/api/pair/status', headers: { ...OWNER, cookie: start.headers['set-cookie'][0].split(';')[0] } });
    assert.equal(got.json.state, 'paired');
  } finally { await env.close(); }
});

// ---- 2. the approver mark ----

test('approver on, with no passkey anywhere: set from the socket as before (the first approver), and off is direct', async () => {
  const env = await setup();
  try {
    await env.pair('iPhone');
    await env.pair('iPad');
    assert.equal(env.asks.needed(), false);
    const on = await env.machine('/admin/approver', { device: 'iPhone', on: true });
    assert.deepEqual([on.status, on.json.changed, on.json.device.approver], [200, true, true]);
    // An approver with no passkey is nobody to ask: a second mark is direct too.
    const second = await env.machine('/admin/approver', { device: 'iPad', on: true });
    assert.equal(second.status, 200);
    assert.equal(env.asks.view(), null);
    assert.ok(env.events.some(e => e.kind === 'approver-changed' && e.by === 'chat-pair on this machine' && e.device.name === 'iPad'));
    assert.equal((await env.machine('/admin/approver', { device: 'iPad', on: false })).json.changed, true);
    assert.equal((await env.machine('/admin/approver', { device: 'iPad', on: 'yes' })).status, 400);
    // A passkey still on file for a device whose mark is gone (its removal lagging) is
    // nobody to ask either: only a marked device can answer.
    const mac = await env.holder('Mac');
    assert.equal(env.asks.needed(), true);
    await env.devices.setApprover(mac.id, false);
    assert.equal(env.stepUp.has(mac.id), true, 'this env does not wire the passkey\'s removal');
    assert.deepEqual(env.asks.holders(), []);
  } finally { await env.close(); }
});

test('approver on, once an approver has Face ID: the socket only asks, every page shows the card, and Face ID on the approver does it', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.pair('iPad');
    assert.deepEqual(env.asks.holders(), [{ id: phone.id, name: 'iPhone' }]);
    const before = env.events.length;
    const r = await env.machine('/admin/approver', { device: 'iPad', on: true });
    assert.equal(r.status, 202, JSON.stringify(r.json));
    assert.equal(r.headers['Cache-Control'], 'no-store');
    const { ask, ticket } = r.json;
    assert.deepEqual(Object.keys(r.json).sort(), ['ask', 'device', 'pending', 'ticket']);
    assert.deepEqual(r.json.device, { id: pad.id, name: 'iPad' });
    assert.match(ask.id, /^[a-f0-9]{16}$/);
    assert.match(ask.check, /^[A-HJKMNP-Z]{4}$/);
    assert.equal(ask.expiresAt, env.clock.t + ASK_TTL_MS);
    assert.deepEqual(ask.confirmOn, ['iPhone']);
    assert.deepEqual(Object.keys(ask).sort(), ['after', 'check', 'confirmOn', 'expiresAt', 'id', 'named']);
    assert.equal(ask.after, null, 'no card was refused before it');
    assert.equal(ask.named, null);
    assert.ok(ticket.length >= 40);
    // Asked, alerted, and nothing done.
    assert.deepEqual(env.events.slice(before), [{ kind: 'machine-ask', what: 'approver-on', device: { id: pad.id, name: 'iPad' }, name: null, from: null }]);
    assert.equal(env.isApprover('iPad'), false);
    assert.deepEqual((await env.machine('/admin/ask', { id: ask.id, ticket })).json, { ok: true, state: 'waiting', expiresAt: ask.expiresAt });
    // Every paired device's status carries the card's fields, never the ticket.
    for (const dev of [phone, pad]) {
      const s = await env.status(dev);
      assert.deepEqual(s.machineAsk, { id: ask.id, kind: 'approver-on', check: ask.check, left: ASK_TTL_MS, device: 'iPad', deviceId: pad.id.slice(0, 6), name: null, from: null, holders: [{ id: phone.id, name: 'iPhone' }], after: null, named: null });
      assert.ok(!JSON.stringify(s).includes(ticket));
    }
    // The device asked about is no approver: it can neither confirm nor refuse its own mark.
    assert.equal((await env.challenge(pad, ask.id)).status, 403);
    assert.equal((await env.page(`/api/machine-ask/${ask.id}/refuse`, pad.cookie)).status, 403);
    // Face ID on the phone.
    const done = await env.confirm(phone, ask.id);
    assert.deepEqual([done.status, done.json], [200, { ok: true }]);
    assert.equal(done.headers['cache-control'], 'no-store');
    assert.equal(env.isApprover('iPad'), true);
    const changed = env.events.find(e => e.kind === 'approver-changed' && e.device.name === 'iPad');
    assert.equal(changed.by, 'chat-pair on this machine, with Face ID on iPhone');
    assert.deepEqual(env.events.at(-1), { kind: 'machine-ask-ended', what: 'approver-on', outcome: 'done', device: { id: pad.id, name: 'iPad' }, name: null, from: null, by: 'iPhone', error: null });
    assert.equal((await env.status(phone)).machineAsk, null);
    // The caller reads the outcome with its ticket, once.
    const out = await env.machine('/admin/ask', { id: ask.id, ticket });
    assert.deepEqual(out.json, { ok: true, state: 'done', result: { ok: true, changed: true, device: { id: pad.id, name: 'iPad', approver: true } }, error: null, status: null, by: 'iPhone' });
    assert.equal((await env.machine('/admin/ask', { id: ask.id, ticket })).status, 404);
    // A second confirm of the same ask finds nothing waiting.
    assert.equal((await env.challenge(phone, ask.id)).status, 404);
  } finally { await env.close(); }
});

test('approver on: an unknown device, two of one name and a device already marked are answered before anyone is asked', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    await env.pair('twin');
    await env.pair('twin');
    assert.equal((await env.machine('/admin/approver', { device: 'nobody', on: true })).status, 404);
    assert.equal((await env.machine('/admin/approver', { device: 'twin', on: true })).status, 409);
    assert.equal((await env.machine('/admin/approver', { device: 7, on: true })).status, 404);
    const same = await env.machine('/admin/approver', { device: phone.id, on: true });
    assert.deepEqual([same.status, same.json], [200, { ok: true, changed: false, device: { id: phone.id, name: 'iPhone', approver: true } }]);
    assert.equal(env.asks.view(), null);
    assert.ok(!env.kinds().includes('machine-ask'));
  } finally { await env.close(); }
});

test('the ask is for the device found when it was asked: a second device of that name later does not move it', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.pair('iPad');
    const r = await env.machine('/admin/approver', { device: 'iPad', on: true });
    const other = await env.pair('iPad');
    assert.equal((await env.confirm(phone, r.json.ask.id)).status, 200);
    assert.deepEqual(env.devices.list().filter(d => d.approver).map(d => d.id).sort(), [phone.id, pad.id].sort());
    assert.equal(env.devices.list().find(d => d.id === other.id).approver, false);
  } finally { await env.close(); }
});

// ---- 3. the page's gate, and what a Face ID answer is good for ----

test('the gate: the login, a Shortcut header, no device, a non-approver, another origin, a cross-site fetch, the content type; an approver with no passkey gets no challenge', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const plain = await env.pair('iPad');
    const bare = await env.approver('Mac');
    const { ask } = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    const path = `/api/machine-ask/${ask.id}/challenge`;
    assert.equal((await env.call({ method: 'POST', path, headers: { ...PAGE, cookie: phone.cookie }, body: {} })).status, 403, 'not as the owner');
    assert.equal((await env.page(path, phone.cookie, {}, { authorization: 'Bearer jsk_abc' })).status, 403, 'a Shortcut key confirms nothing');
    assert.equal((await env.page(path, '')).status, 401);
    assert.equal((await env.page(path, plain.cookie)).status, 403);
    assert.equal((await env.page(path, phone.cookie, {}, { origin: 'https://evil.example', host: 'evil.example' })).status, 403);
    assert.equal((await env.page(path, phone.cookie, {}, { origin: `http://${HOST}` })).status, 403);
    assert.equal((await env.page(path, phone.cookie, {}, { 'sec-fetch-site': 'same-site' })).status, 403);
    assert.equal((await env.call({ method: 'POST', path, headers: { ...OWNER, cookie: phone.cookie, 'content-type': 'text/plain' }, body: Buffer.from('{}') })).status, 415);
    const noKey = await env.challenge(bare, ask.id);
    assert.deepEqual([noKey.status, noKey.json.error], [403, 'set up Face ID on this device first']);
    // Each of the three routes is behind it, and nothing else lives under the prefix.
    for (const step of ['confirm', 'refuse']) assert.equal((await env.page(`/api/machine-ask/${ask.id}/${step}`, plain.cookie)).status, 403, step);
    assert.equal((await env.page(`/api/machine-ask/${ask.id}/other`, phone.cookie)).status, 404);
    assert.equal((await env.call({ path, headers: { ...OWNER, cookie: phone.cookie } })).status, 404, 'POST only');
    assert.equal((await env.page('/api/machine-ask/NOT-AN-ID/challenge', phone.cookie)).status, 404);
    assert.equal((await env.page('/api/machine-ask/0123456789abcdef/challenge', phone.cookie)).status, 404, 'no such ask');
    assert.equal(env.asks.view().id, ask.id, 'the ask still waits');
    assert.equal(env.isApprover('iPad'), false);
    // The login's 403 is counted under a fixed route name, never the id as it came.
    assert.equal(chatRouteName('POST', path), 'POST /api/machine-ask/:ask/challenge');
    assert.equal(chatRouteName('POST', `/api/machine-ask/${ask.id}/confirm`), 'POST /api/machine-ask/:ask/confirm');
    assert.equal(chatRouteName('POST', `/api/machine-ask/${ask.id}/refuse`), 'POST /api/machine-ask/:ask/refuse');
    assert.ok(env.routes.owns(path) && !env.routes.owns('/api/machine'));
  } finally { await env.close(); }
});

test('a Face ID answer is good for one ask and one device: not a stop\'s, not another ask\'s, not another device\'s, not twice, not a wrong key', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const mac = await env.holder('Mac');
    await env.pair('iPad');
    const first = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    const confirmPath = id => `/api/machine-ask/${id}/confirm`;
    // A challenge issued for something else (a stop's purpose) does not confirm an ask.
    const stop = env.stepUp.challenge(phone.id, 'stop:a1b2c3d4e5f60718', ORIGIN);
    const wrongPurpose = await env.page(confirmPath(first.ask.id), phone.cookie, phone.auth.get({ challenge: stop.publicKey.challenge }));
    assert.deepEqual([wrongPurpose.status, wrongPurpose.json.error], [403, 'the Face ID check was for something else']);
    // The phone's challenge answered from the Mac's cookie with the Mac's key.
    const c1 = await env.challenge(phone, first.ask.id);
    assert.equal((await env.page(confirmPath(first.ask.id), mac.cookie, mac.auth.get({ challenge: c1.json.publicKey.challenge }))).status, 403);
    // A key that is not this device's.
    const c2 = await env.challenge(phone, first.ask.id);
    assert.equal((await env.page(confirmPath(first.ask.id), phone.cookie, authenticator().get({ challenge: c2.json.publicKey.challenge }))).status, 403);
    // A malformed answer.
    assert.equal((await env.page(confirmPath(first.ask.id), phone.cookie, { clientDataJSON: 'x' })).status, 400);
    assert.equal(env.isApprover('iPad'), false);
    assert.ok(env.logs.some(l => l.startsWith('machine-ask: a Face ID answer from iPhone was refused (')));
    // An answer made for the first ask, kept, and tried on the next one.
    const c3 = await env.challenge(phone, first.ask.id);
    const kept = phone.auth.get({ challenge: c3.json.publicKey.challenge });
    assert.equal((await env.machine('/admin/ask/cancel', { id: first.ask.id, ticket: first.ticket })).status, 200);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const second = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    assert.notEqual(second.ask.id, first.ask.id);
    assert.equal(purposeOf(second.ask.id), `machine-ask:${second.ask.id}`);
    const replay = await env.page(confirmPath(second.ask.id), phone.cookie, kept);
    assert.deepEqual([replay.status, replay.json.error], [403, 'the Face ID check was for something else']);
    assert.equal(env.isApprover('iPad'), false);
    // The right answer works once; the same bytes again find nothing.
    const c4 = await env.challenge(phone, second.ask.id);
    const good = phone.auth.get({ challenge: c4.json.publicKey.challenge });
    assert.equal((await env.page(confirmPath(second.ask.id), phone.cookie, good)).status, 200);
    assert.equal((await env.page(confirmPath(second.ask.id), phone.cookie, good)).status, 404);
    assert.equal(env.isApprover('iPad'), true);
  } finally { await env.close(); }
});

test('what changes while Face ID is being checked is seen: the mark gone, the ask timed out, the ask refused; nothing is done', async () => {
  // The step-up's check takes a moment; here something happens inside it (`env.during`).
  const wrapStepUp = (stepUp, env) => ({ ...stepUp, verifyAssertion: async (...args) => { const v = await stepUp.verifyAssertion(...args); await env.during?.(); return v; } });
  const env = await setup({ wrapStepUp });
  try {
    const phone = await env.holder('iPhone');
    const mac = await env.approver('Mac');
    await env.pair('iPad');
    const open = async () => (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    // The ask runs out during the check.
    const late = await open();
    env.during = () => { env.clock.t += ASK_TTL_MS; };
    const timedOut = await env.confirm(phone, late.ask.id);
    // The 404 says how that card ended: the page has no card left to say it on
    // (Ultron's 12-09 low; the page's part is web/src/lib/orbit/machine-ask.js, askLost).
    assert.deepEqual([timedOut.status, timedOut.json.error], [404, 'that card timed out']);
    assert.equal(env.isApprover('iPad'), false);
    assert.equal((await env.machine('/admin/ask', { id: late.ask.id, ticket: late.ticket })).json.state, 'expired');
    // Another approver refuses it during the check: the Confirm in flight hears who.
    const no = await open();
    env.during = async () => { assert.equal((await env.page(`/api/machine-ask/${no.ask.id}/refuse`, mac.cookie)).status, 200); };
    const refusedMeanwhile = await env.confirm(phone, no.ask.id);
    assert.deepEqual([refusedMeanwhile.status, refusedMeanwhile.json.error], [404, 'that card was refused on Mac']);
    assert.equal(env.isApprover('iPad'), false);
    assert.deepEqual(env.events.filter(e => e.kind === 'machine-ask-ended').map(e => e.outcome), ['expired', 'refused'], 'each ended once, neither as done');
    assert.equal((await env.machine('/admin/ask', { id: no.ask.id, ticket: no.ticket })).json.by, 'Mac');
    // The device loses its mark during the check: the ask stays for another approver.
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const { ask, ticket } = await open();
    env.during = () => env.devices.setApprover(phone.id, false);
    const r = await env.confirm(phone, ask.id);
    assert.deepEqual([r.status, r.json.error], [403, 'only an approver device can answer an ask']);
    assert.equal(env.isApprover('iPad'), false);
    assert.equal((await env.machine('/admin/ask', { id: ask.id, ticket })).json.state, 'waiting');
  } finally { await env.close(); }
});

// ---- 4. how an ask ends ----

test('refused on an approver device: nothing is done, the caller hears who refused, and the card is gone', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const bare = await env.approver('Mac');
    await env.pair('iPad');
    const { ask, ticket } = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    // An approver refuses without Face ID: saying no needs no passkey.
    const r = await env.page(`/api/machine-ask/${ask.id}/refuse`, bare.cookie);
    assert.deepEqual([r.status, r.json], [200, { ok: true }]);
    assert.equal(env.isApprover('iPad'), false);
    assert.equal((await env.status(phone)).machineAsk, null);
    assert.equal(env.events.at(-1).outcome, 'refused');
    assert.ok(env.logs.includes('machine-ask: Mac refused what was asked (approver-on)'));
    assert.equal((await env.confirm(phone, ask.id)).status, 404, 'a refused ask can\'t be confirmed after');
    assert.deepEqual((await env.machine('/admin/ask', { id: ask.id, ticket })).json, { ok: true, state: 'refused', result: null, error: null, status: null, by: 'Mac' });
  } finally { await env.close(); }
});

test('unanswered for 5 minutes: it expires by the clock and by its timer, and a confirm a moment late does nothing', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    await env.pair('iPad');
    const { ask, ticket } = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    assert.deepEqual(env.timers.map(t => t.ms), [ASK_TTL_MS + 50]);
    const c = await env.challenge(phone, ask.id);
    env.clock.t += ASK_TTL_MS - 1;
    assert.equal(env.asks.view()?.id, ask.id, 'still waiting a millisecond before');
    env.clock.t += 1;
    const late = await env.page(`/api/machine-ask/${ask.id}/confirm`, phone.cookie, phone.auth.get({ challenge: c.json.publicKey.challenge }));
    assert.equal(late.status, 404);
    assert.equal(env.isApprover('iPad'), false);
    assert.equal(env.asks.view(), null);
    assert.equal(env.events.filter(e => e.kind === 'machine-ask-ended').length, 1);
    assert.equal(env.events.at(-1).outcome, 'expired');
    assert.deepEqual((await env.machine('/admin/ask', { id: ask.id, ticket })).json, { ok: true, state: 'expired', result: null, error: null, status: null, by: null });

    // The timer alone ends one too (nobody reads the ask): one event, and the pages are told.
    const next = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    let told = 0;
    env.asks.subscribe(() => { told++; });
    env.clock.t += ASK_TTL_MS;
    env.timers.at(-1).fn();
    assert.equal(told, 1);
    assert.equal(env.events.at(-1).outcome, 'expired');
    // The first ask's timer, firing late, must not touch the one that came after it.
    const third = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    env.timers[0].fn();
    env.timers[1].fn();
    assert.equal(env.asks.view()?.id, third.ask.id);
    // An outcome nobody collects is forgotten after two minutes.
    env.clock.t += ASK_TTL_MS;
    assert.equal(env.asks.view(), null);
    env.clock.t += ASK_KEEP_MS - 1;
    assert.equal((await env.machine('/admin/ask', { id: next.ask.id, ticket: next.ticket })).status, 404, 'an older ask is long gone');
    env.clock.t += 1;
    assert.equal((await env.machine('/admin/ask', { id: third.ask.id, ticket: third.ticket })).status, 404);
  } finally { await env.close(); }
});

test('the ticket: only its holder reads the outcome or cancels; a cancel takes the card away', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    await env.pair('iPad');
    const { ask, ticket } = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    for (const bad of [{ id: ask.id, ticket: 'x'.repeat(ticket.length) }, { id: ask.id }, { id: '0123456789abcdef', ticket }, { id: ask.id, ticket: 7 }, {}, null]) {
      assert.equal((await env.machine('/admin/ask', bad)).status, 404, JSON.stringify(bad));
      assert.equal((await env.machine('/admin/ask/cancel', bad)).status, 404, JSON.stringify(bad));
    }
    assert.equal(env.asks.view()?.id, ask.id);
    const gone = await env.machine('/admin/ask/cancel', { id: ask.id, ticket });
    // The cancel says how long the slot now waits (board d047203e): the terminal prints it.
    assert.deepEqual([gone.status, gone.json], [200, { ok: true, wait: ASK_REFUSED_WAIT_MS }]);
    assert.equal(env.events.at(-1).outcome, 'cancelled');
    assert.equal(env.asks.view(), null);
    const late = await env.confirm(phone, ask.id);
    assert.deepEqual([late.status, late.json.error], [404, 'that card was cancelled at the Mac']);
    assert.equal((await env.machine('/admin/ask', { id: ask.id, ticket })).status, 404);
    // A settled ask can't be cancelled into something else.
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const next = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    await env.page(`/api/machine-ask/${next.ask.id}/refuse`, phone.cookie);
    assert.equal((await env.machine('/admin/ask/cancel', { id: next.ask.id, ticket: next.ticket })).status, 409);
    assert.equal((await env.machine('/admin/ask', { id: next.ask.id, ticket: next.ticket })).json.state, 'refused');
  } finally { await env.close(); }
});

test('one ask at a time, never replaced; at most six in ten minutes, and three of them from this Mac', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    await env.pair('iPad');
    const t0 = env.clock.t;
    const first = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    const second = await env.machine('/admin/shortcut/code', { name: 'Phone' });
    assert.equal(second.status, 409);
    // Whoever hears this may not have started the ask that is waiting (Ultron's 12-08 L5).
    assert.equal(second.json.error, `another ask is waiting for Face ID until ${new Date(env.clock.t + ASK_TTL_MS).toISOString()}. If you did not start it, refuse it (an approver device's Chat tab shows its card); if you did, answer it there, or wait`);
    assert.equal(env.asks.view().id, first.ask.id, 'the card on the page did not change');
    assert.equal(env.asks.view().kind, 'approver-on');
    // A busy slot is no "nobody has Face ID": that refusal has its own alert, not sent here.
    assert.ok(!env.kinds().includes('machine-refused'));
    assert.equal((await env.machine('/admin/ask/cancel', { id: first.ask.id, ticket: first.ticket })).status, 200);
    // A cancel shuts the slot for 30 s (board d047203e), so each ask here is cancelled
    // and waited out: the six open 30 s apart, from `t0` on.
    env.clock.t += ASK_REFUSED_WAIT_MS;
    // The refused try above opened nothing, so it counts toward no limit. This Mac's own
    // share is three (Ultron's 12-09 low): whatever reaches the socket can't use the room
    // a paired device's page needs for its own ask.
    const mine = async () => {
      const r = await env.machine('/admin/approver', { device: 'iPad', on: true });
      if (r.status === 202) { await env.machine('/admin/ask/cancel', { id: r.json.ask.id, ticket: r.json.ticket }); env.clock.t += ASK_REFUSED_WAIT_MS; }
      return r;
    };
    for (let i = 1; i < ASKS_PER_OPENER; i++) assert.equal((await mine()).status, 202, `ask ${i + 1}`);
    const over = await mine();
    assert.deepEqual([over.status, over.json.error], [429, 'this Mac asked for Face ID 3 times in 10 minutes, all one Mac may; wait a little']);
    const code = await env.machine('/admin/shortcut/code', { name: 'Phone' });
    assert.deepEqual([code.status, code.json.error], [429, over.json.error], 'one share for everything the socket asks');
    // Pages have their own: three each, until six were opened in all.
    const page = from => {
      const a = env.asks.open({ kind: 'revoke', device: { id: phone.id, name: 'iPhone' }, from, run: async () => ({ ok: true }) });
      if (a.ok) { assert.equal(env.asks.cancel(a.id, a.ticket).ok, true); env.clock.t += ASK_REFUSED_WAIT_MS; }
      return a;
    };
    const refusal = a => [a.ok, a.status, a.error];
    const mac = await env.approver('Mac');
    const watch = await env.approver('Watch');
    for (let i = 0; i < ASKS_PER_OPENER; i++) assert.equal(page({ id: mac.id, name: 'Mac' }).ok, true, `the Mac's page, ${i + 1}`);
    assert.deepEqual(refusal(page({ id: mac.id, name: 'Mac' })), [false, 429, 'Mac asked for Face ID 3 times in 10 minutes, all one device may; wait a little']);
    assert.equal(ASKS_PER_WINDOW, 2 * ASKS_PER_OPENER);
    assert.deepEqual(refusal(page({ id: watch.id, name: 'Watch' })), [false, 429, 'Face ID was asked for 6 times in 10 minutes; wait a little'], 'a third opener meets the limit for all');
    assert.equal(env.events.filter(e => e.kind === 'machine-ask').length, ASKS_PER_WINDOW, 'each ask alerted once, the refused ones never');
    // The window is each ask's own ten minutes: a moment before the first one's are up
    // all six still count, and at that moment this Mac has room for one again.
    env.clock.t = t0 + ASK_WINDOW_MS - 1;
    assert.equal((await mine()).status, 429);
    assert.equal(page({ id: watch.id, name: 'Watch' }).ok, false);
    env.clock.t = t0 + ASK_WINDOW_MS;
    assert.equal((await mine()).status, 202);
    assert.equal(page({ id: watch.id, name: 'Watch' }).ok, true, 'and by then the second ask has left the window too');
  } finally { await env.close(); }
});

test('an ask that opens or ends reaches an open stream at once, as a status event', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    await env.pair('iPad');
    let text = '';
    const req = request({ host: '127.0.0.1', port: env.port, path: '/api/chat/stream', headers: { ...OWNER, cookie: phone.cookie } });
    const opened = new Promise(resolve => req.on('response', res => { res.setEncoding('utf8'); res.on('data', c => { text += c; }); resolve(); }));
    req.on('error', () => {});
    req.end();
    await opened;
    const until = async (what, fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(fn(), what); };
    const statuses = () => text.split('\n\n').filter(b => b.startsWith('event: status\n')).map(b => JSON.parse(b.slice(b.indexOf('data: ') + 6)));
    await until('the first status', () => statuses().length === 1);
    assert.equal(statuses()[0].machineAsk, null);
    const { ask } = (await env.machine('/admin/approver', { device: 'iPad', on: true })).json;
    await until('the ask on the stream', () => statuses().length === 2);
    assert.equal(statuses()[1].machineAsk.id, ask.id);
    assert.equal(statuses()[1].machineAsk.check, ask.check);
    await env.page(`/api/machine-ask/${ask.id}/refuse`, phone.cookie);
    await until('its end on the stream', () => statuses().length === 3);
    assert.equal(statuses()[2].machineAsk, null);
    req.destroy();
  } finally { await env.close(); }
});

// ---- 5. a Shortcut code ----

test('a Shortcut code: asked, never made by the socket alone; Face ID makes it, and only the ticket\'s holder reads it, once', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    assert.equal((await env.machine('/admin/shortcut/code', { name: '' })).status, 400);
    const bad = await env.machine('/admin/shortcut/code', { name: 'no/slash' });
    assert.deepEqual([bad.status, bad.json.error], [400, KEY_NAME_WORDS]);
    assert.ok(!env.kinds().includes('machine-ask'), 'a bad name asks nobody');
    const r = await env.machine('/admin/shortcut/code', { name: ' Phone ' });
    assert.equal(r.status, 202, JSON.stringify(r.json));
    assert.deepEqual(Object.keys(r.json).sort(), ['ask', 'name', 'pending', 'ticket']);
    assert.deepEqual(Object.keys(r.json.ask).sort(), ['after', 'check', 'confirmOn', 'expiresAt', 'id', 'named']);
    assert.equal(r.json.name, 'Phone', 'the name as the key will carry it');
    assert.equal(r.headers['Cache-Control'], 'no-store');
    assert.deepEqual(env.events.at(-1), { kind: 'machine-ask', what: 'shortcut-code', device: null, name: 'Phone', from: null });
    assert.equal(env.keys.waiting(), null);
    assert.deepEqual((await env.status(phone)).machineAsk, { id: r.json.ask.id, kind: 'shortcut-code', check: r.json.ask.check, left: ASK_TTL_MS, device: null, deviceId: null, name: 'Phone', from: null, holders: [{ id: phone.id, name: 'iPhone' }], after: null, named: null });
    // What is left is counted on the server's clock, for a page whose own may be off.
    env.clock.t += 61e3;
    assert.equal((await env.status(phone)).machineAsk.left, ASK_TTL_MS - 61e3);
    assert.equal((await env.confirm(phone, r.json.ask.id)).status, 200);
    assert.equal(env.keys.waiting().name, 'Phone');
    const made = env.events.find(e => e.kind === 'shortcut-code-made');
    assert.equal(made.by, 'chat-pair on this machine, with Face ID on iPhone');
    // The code goes to the ticket's holder alone, and never into an event or a status.
    const out = (await env.machine('/admin/ask', { id: r.json.ask.id, ticket: r.json.ticket })).json;
    assert.equal(out.state, 'done');
    assert.match(out.result.code, /^[A-HJKMNP-Z]{6}$/);
    assert.equal(out.result.name, 'Phone');
    assert.ok(!JSON.stringify(env.events).includes(out.result.code));
    assert.ok(!JSON.stringify(await env.status(phone)).includes(out.result.code));
    assert.equal((await env.machine('/admin/ask', { id: r.json.ask.id, ticket: r.json.ticket })).status, 404, 'handed over once');
    assert.equal((await env.keys.claim(out.result.code)).ok, true, 'and it is the code the store made');
  } finally { await env.close(); }
});

test('a Shortcut code with nobody to confirm it is refused and reported: no approver, an approver without Face ID, or a router with no asks', async () => {
  const env = await setup();
  try {
    const none = await env.machine('/admin/shortcut/code', { name: 'Phone' });
    assert.deepEqual([none.status, none.json], [409, { error: NO_HOLDER }]);
    assert.deepEqual(env.events.at(-1), { kind: 'machine-refused', what: 'shortcut-code' });
    const mac = await env.approver('Mac');
    assert.equal((await env.machine('/admin/shortcut/code', { name: 'Phone' })).status, 409);
    // What M1's chain reached for next, turning every mark off first (the passkeys go
    // with the marks): the last holder's off is only asked now (board 5cf02159).
    const phone = await env.holder('iPhone');
    assert.equal((await env.machine('/admin/approver', { device: mac.id, on: false })).status, 200);
    const off = await env.machine('/admin/approver', { device: phone.id, on: false });
    assert.equal(off.status, 202);
    assert.equal(env.asks.needed(), true);
    assert.equal((await env.machine('/admin/ask/cancel', { id: off.json.ask.id, ticket: off.json.ticket })).status, 200);
    // Were the holder gone all the same (the README's break-glass, at the Mac with the
    // server stopped), the socket still makes no code. As server.mjs wires it, a
    // passkey goes with its mark.
    await env.devices.setApprover(phone.id, false);
    await deviceEvent(env.stepUp, { kind: 'approver-changed', on: false, device: { id: phone.id } });
    assert.equal(env.asks.needed(), false);
    assert.equal((await env.machine('/admin/shortcut/code', { name: 'Phone' })).status, 409);
    assert.equal((await env.machine('/admin/approver', { device: phone.id, on: true })).status, 200, 'the mark comes back from the socket (nobody to ask)');
    assert.equal((await env.machine('/admin/shortcut/code', { name: 'Phone' })).status, 409, 'and still no code: the passkey went with the mark');
    assert.equal(env.keys.waiting(), null);
    assert.equal(env.events.filter(e => e.kind === 'machine-refused').length, 4);
    // A router built without the asks (a harness, or a wiring mistake) makes no code either.
    const seen = [];
    const bare = createShortcutAdminRouter({ keys: env.keys, onEvent: e => seen.push(e) });
    const r = await direct(bare.handler, { path: '/admin/shortcut/code', body: { name: 'Phone' } });
    assert.deepEqual([r.status, r.json], [409, { error: NO_HOLDER }]);
    assert.deepEqual(seen, [{ kind: 'machine-refused', what: 'shortcut-code' }]);
    assert.equal(env.keys.waiting(), null);
    // The kill file comes first, as before.
    env.killed = true;
    assert.equal((await env.machine('/admin/shortcut/code', { name: 'Phone' })).status, 503);
  } finally { await env.close(); }
});

test('a Shortcut code confirmed after the kill file came, or with the keys full: Face ID passes, nothing is made, and both sides hear why', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const r = (await env.machine('/admin/shortcut/code', { name: 'Phone' })).json;
    env.killed = true;
    const done = await env.confirm(phone, r.ask.id);
    assert.equal(done.status, 409);
    assert.equal(done.json.error, 'Face ID passed, but it could not be done: Shortcut keys are switched off on the server (remove the kill file first)');
    assert.equal(env.keys.waiting(), null);
    assert.equal(env.asks.view(), null);
    const out = (await env.machine('/admin/ask', { id: r.ask.id, ticket: r.ticket })).json;
    assert.deepEqual(out, { ok: true, state: 'failed', result: null, error: 'Shortcut keys are switched off on the server (remove the kill file first)', status: 503, by: 'iPhone' });
    assert.equal(env.events.at(-1).outcome, 'failed');
    assert.equal(chatEventLine(env.events.at(-1)), 'this Mac\'s ask to make the code for a new Shortcut key (Phone) was confirmed with Face ID but could not be done (on iPhone): Shortcut keys are switched off on the server (remove the kill file first)');
    // The keys full by the time Face ID passes: the store's own refusal, and its status.
    env.killed = false;
    const full = (await env.machine('/admin/shortcut/code', { name: 'Fifth' })).json;
    for (let i = 0; i < KEYS_MAX; i++) assert.equal((await env.keys.claim((await env.keys.mint(`Key ${i}`)).code)).ok, true);
    const refused = await env.confirm(phone, full.ask.id);
    assert.deepEqual([refused.status, refused.json.error], [409, `Face ID passed, but it could not be done: at most ${KEYS_MAX} Shortcut keys can be active; revoke one first`]);
    const why = (await env.machine('/admin/ask', { id: full.ask.id, ticket: full.ticket })).json;
    assert.deepEqual([why.state, why.status, why.by], ['failed', 409, 'iPhone']);
    assert.equal(env.keys.waiting(), null);
  } finally { await env.close(); }
});

test('what an ask runs throws: the ask fails with fixed words, and the next one can open', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    assert.throws(() => env.asks.open({ kind: 'something-else', run: () => ({ ok: true }) }), /needs its kind/);
    assert.throws(() => env.asks.open({ kind: 'approver-on' }), /needs its kind/);
    assert.deepEqual(ASK_KINDS, ['approver-on', 'shortcut-code', 'approver-off', 'revoke', 'passkey-new', 'passkey-replace']);
    const a = env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => { throw Object.assign(new Error('secret detail'), { code: 'EBOOM' }); } });
    const r = await env.confirm(phone, a.id);
    assert.deepEqual([r.status, r.json.error], [409, 'Face ID passed, but it could not be done: the server could not do it']);
    assert.ok(env.logs.includes('machine-ask: what was asked failed (EBOOM)'));
    assert.ok(!JSON.stringify([env.logs, env.events]).includes('secret detail'));
    assert.deepEqual(env.asks.outcome(a.id, a.ticket), { ok: true, state: 'failed', result: null, error: 'the server could not do it', status: 500, by: 'iPhone' });
    // An answer that is no `{ ok: true }` fails the same way.
    const b = env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => null });
    assert.equal((await env.confirm(phone, b.id)).status, 409);
    assert.equal(env.asks.outcome(b.id, b.ticket).state, 'failed');
  } finally { await env.close(); }
});

test('a run of another kind than a revoke that answers a held revoke\'s 507 shape ends failed, not done (board 55d78cd7)', async () => {
  // Ultron's 12-14 low on d2ed112: the done-on-507 path matched the answer's shape only.
  // Only a revoke holds in memory when its write fails; any other kind's 507 is a refusal.
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const held = { ok: false, status: 507, unwritten: true, error: 'held words' };
    const a = env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => held });
    const r = await env.confirm(phone, a.id);
    assert.deepEqual([r.status, r.json.error], [409, 'Face ID passed, but it could not be done: held words']);
    assert.deepEqual(env.asks.outcome(a.id, a.ticket), { ok: true, state: 'failed', result: null, error: 'held words', status: 507, by: 'iPhone' });
    const ended = env.events.filter(e => e.kind === 'machine-ask-ended').at(-1);
    assert.deepEqual([ended.what, ended.outcome], ['shortcut-code', 'failed']);
  } finally { await env.close(); }
});

test('while what was asked is being done, the ask can\'t be refused, cancelled, replaced or timed out: it ends once', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    let release;
    const held = new Promise(resolve => { release = resolve; });
    let ran = 0;
    const a = env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => { ran++; await held; return { ok: true, code: 'ABCDEF' }; } });
    const confirming = env.confirm(phone, a.id);
    for (let i = 0; i < 400 && ran === 0; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(ran, 1);
    assert.equal(env.asks.view(), null, 'no card to tap while it runs');
    assert.equal((await env.page(`/api/machine-ask/${a.id}/refuse`, phone.cookie)).status, 404);
    assert.equal(env.asks.cancel(a.id, a.ticket).status, 409);
    assert.equal(env.asks.withdraw(a.id), false, 'nor taken back by its opener');
    assert.equal(env.asks.outcome(a.id, a.ticket).state, 'waiting', 'the caller keeps waiting');
    assert.equal(env.asks.open({ kind: 'shortcut-code', name: 'Other', run: async () => ({ ok: true }) }).status, 409);
    env.clock.t += ASK_TTL_MS + 1;
    assert.equal(env.asks.view(), null);
    assert.equal(env.events.filter(e => e.kind === 'machine-ask-ended').length, 0, 'not ended by the clock while it runs');
    release();
    assert.equal((await confirming).status, 200);
    assert.deepEqual(env.events.filter(e => e.kind === 'machine-ask-ended').map(e => e.outcome), ['done']);
    assert.equal(env.asks.outcome(a.id, a.ticket).result.code, 'ABCDEF');
    assert.equal(ran, 1);
    // An opener takes back a waiting ask by its id, once: its caller hears why, and nothing ran.
    env.clock.t += ASK_WINDOW_MS;
    const b = env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => { ran++; return { ok: true }; } });
    for (const other of ['0123456789abcdef', a.id, '', null, undefined]) assert.equal(env.asks.withdraw(other), false, String(other));
    assert.equal(env.asks.view().id, b.id);
    assert.equal(env.asks.withdraw(b.id), true);
    assert.equal(env.asks.view(), null);
    assert.equal(env.asks.withdraw(b.id), false, 'once');
    assert.deepEqual(env.asks.outcome(b.id, b.ticket), { ok: true, state: 'withdrawn', result: null, error: WITHDRAWN, status: 409, by: null });
    assert.equal(ran, 1);
    // The slot waits after it, as after a refusal; an ask about no device says "its device".
    assert.equal(env.asks.busy().error, 'the last card was taken back (its device is no longer a paired approver) 0 s ago, and nothing new is asked for 30 s after that, so one card is never swapped for another. Try again in 30 s');
    // A clock set back meanwhile shortens no wait and makes no time negative.
    env.clock.t -= 5e3;
    assert.deepEqual(env.asks.busy().held, { outcome: 'withdrawn', by: null, ago: 0 });
    env.clock.t += 5e3 + ASK_REFUSED_WAIT_MS;
    assert.equal(env.asks.busy(), null);
    const c = env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => ({ ok: true }) });
    assert.deepEqual(c.after, { outcome: 'withdrawn', by: null, ago: ASK_REFUSED_WAIT_MS });
    env.clock.t -= ASK_REFUSED_WAIT_MS + 1e3;
    assert.deepEqual(env.asks.view().after, { outcome: 'withdrawn', by: null, ago: 0 });
  } finally { await env.close(); }
});

// ---- 6. the words, and which of them push ----

test('the events in words: an ask and an outright refusal push, at most one of each kind per 10 minutes; an ask\'s end is a log line', () => {
  for (const kind of ['machine-ask', 'machine-refused']) assert.ok(ALERTED_KINDS.includes(kind), kind);
  assert.ok(!ALERTED_KINDS.includes('machine-ask-ended'), 'what was done alerts itself (approver-changed, shortcut-code-made)');
  assert.equal(LIMITED_KINDS['machine-refused'], 'refused tries on this Mac\'s admin socket');
  assert.equal(LIMITED_KINDS['machine-ask'], 'asks for Face ID from this Mac\'s admin socket or a paired device\'s page', 'six may open in ten minutes; one pushes, the rest are counted');
  assert.equal(chatEventLine({ kind: 'machine-ask', what: 'approver-on', device: { id: 'x', name: 'iPad' }, name: null }),
    'this Mac (chat-pair on its admin socket) asked to let iPad allow permissions; nothing happens unless an approver device confirms it with Face ID in the next 5 minutes. If nobody just ran chat-pair, refuse the card');
  assert.match(chatEventLine({ kind: 'machine-ask', what: 'shortcut-code', device: null, name: 'Phone' }), /asked to make the code for a new Shortcut key \(Phone\); nothing happens unless/);
  assert.match(chatEventLine({ kind: 'machine-ask', what: 'other' }), /asked to do something it may only ask for;/);
  assert.equal(chatEventLine({ kind: 'machine-ask-ended', what: 'approver-on', outcome: 'done', device: { name: 'iPad' }, by: 'iPhone' }), 'this Mac\'s ask to let iPad allow permissions was confirmed with Face ID (on iPhone)');
  assert.equal(chatEventLine({ kind: 'machine-ask-ended', what: 'approver-on', outcome: 'refused', device: { name: 'iPad' }, by: 'iPhone' }), 'this Mac\'s ask to let iPad allow permissions was refused (on iPhone)');
  assert.equal(chatEventLine({ kind: 'machine-ask-ended', what: 'approver-on', outcome: 'expired', device: { name: 'iPad' }, by: null }), 'this Mac\'s ask to let iPad allow permissions timed out unanswered');
  assert.equal(chatEventLine({ kind: 'machine-ask-ended', what: 'approver-on', outcome: 'cancelled', device: { name: 'iPad' } }), 'this Mac\'s ask to let iPad allow permissions was cancelled at the Mac');
  assert.equal(chatEventLine({ kind: 'machine-ask-ended', what: 'approver-on', outcome: 'odd', device: { name: 'iPad' } }), 'this Mac\'s ask to let iPad allow permissions ended');
  assert.match(chatEventLine({ kind: 'machine-refused', what: 'pairing' }), /tried to approve a pairing code and was refused: a device is already paired/);
  assert.match(chatEventLine({ kind: 'machine-refused', what: 'shortcut-code' }), /asked for a Shortcut code and was refused: no approver device has Face ID/);
  // A device name is the device's own words: it can't make a second line.
  const forged = chatEventLine({ kind: 'machine-ask', what: 'approver-on', device: { name: `pad${String.fromCodePoint(0x0a)}chat: all is well` } });
  assert.ok(!forged.includes(String.fromCodePoint(0x0a)));
});

// ---- 7. bin/chat-pair ----

// The admin routers behind a Unix socket of the test's own, and bin/chat-pair run against it.
async function withSocket(env, t) {
  const sock = join(env.dir, 'a.sock');
  const srv = createServer((req, res) => env.admin(req, res));
  await new Promise(r => srv.listen(sock, r));
  t.after(() => new Promise(r => { srv.closeAllConnections(); srv.close(r); }));
  // A child that waits for Face ID: resolves when it exits; `err` grows as it speaks.
  return args => {
    const child = spawn(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, HOME: env.dir, JARVIS_OS_ADMIN_SOCKET: sock }, stdio: ['ignore', 'pipe', 'pipe'] });
    const run = { out: '', err: '', child };
    child.stdout.on('data', c => { run.out += c; });
    child.stderr.on('data', c => { run.err += c; });
    run.exit = new Promise(resolve => child.on('exit', code => resolve(code)));
    t.after(() => { child.kill('SIGKILL'); });
    return run;
  };
}
const until = async (what, fn, tries = 800) => { for (let i = 0; i < tries && !fn(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(fn(), what); };

test('bin/chat-pair approver … on waits for Face ID, says the check word the card shows, and prints the result; a refusal exits 1', async t => {
  const env = await setup();
  t.after(() => env.close());
  const phone = await env.holder('iPhone');
  const pad = await env.pair('iPad');
  const chatPair = await withSocket(env, t);
  const run = chatPair(['approver', pad.id, 'on']);
  await until('the ask', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(run.err));
  const ask = env.asks.view();
  assert.ok(run.err.includes('Waiting for Face ID: open JarvisOS on iPhone (the Chat tab shows a card).'), run.err);
  assert.ok(run.err.includes(`The card must say: let "iPad" (id ${pad.id.slice(0, 6)}…) allow permissions, with the check word ${ask.check}.`), run.err);
  assert.equal(run.out, '', 'nothing is done yet');
  assert.equal(env.isApprover('iPad'), false);
  assert.equal((await env.confirm(phone, ask.id)).status, 200);
  assert.equal(await run.exit, 0, run.err);
  assert.equal(run.out, 'iPad: may now allow permissions\n');

  // Refused on the page: exit 1, its words, nothing on stdout.
  await env.pair('Watch');
  const no = chatPair(['approver', 'Watch', 'on']);
  await until('the second ask', () => env.asks.view() !== null);
  await env.page(`/api/machine-ask/${env.asks.view().id}/refuse`, phone.cookie);
  assert.equal(await no.exit, 1);
  assert.ok(no.err.endsWith('not done: refused on iPhone\n'), no.err);
  assert.equal(no.out, '');
  assert.equal(env.isApprover('Watch'), false);
});

test('bin/chat-pair shortcut-code prints the code only after Face ID; Ctrl-C cancels the ask; a code for a paired server is refused with the server\'s words', async t => {
  const env = await setup();
  t.after(() => env.close());
  const phone = await env.holder('iPhone');
  const chatPair = await withSocket(env, t);
  const run = chatPair(['shortcut-code', 'Phone']);
  await until('the ask', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(run.err));
  assert.ok(run.err.includes(`The card must say: make a code for the Shortcut key "Phone", with the check word ${env.asks.view().check}.`), run.err);
  assert.equal(env.keys.waiting(), null);
  assert.equal((await env.confirm(phone, env.asks.view().id)).status, 200);
  assert.equal(await run.exit, 0, run.err);
  const code = /^([A-Z]{6}) {2}the code for the Shortcut key Phone: enter it in the Setup Shortcut within 10 minutes\n$/.exec(run.out)?.[1];
  assert.ok(code, run.out);
  assert.equal((await env.keys.claim(code)).ok, true);

  // Ctrl-C while it waits: the card goes, exit 130, nothing made.
  const stopped = chatPair(['shortcut-code', 'Spare']);
  await until('the ask to cancel', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(stopped.err));
  stopped.child.kill('SIGINT');
  assert.equal(await stopped.exit, 130);
  assert.ok(stopped.err.endsWith('cancelled: nothing was done (a new ask can open in 30 s)\n'), stopped.err);
  assert.equal(env.asks.view(), null);
  assert.equal(env.events.at(-1).outcome, 'cancelled');
  assert.equal(env.keys.waiting(), null);

  // `chat-pair <CODE>` with a device paired: exit 1 and where to approve instead.
  const s = await env.devices.start('iPad');
  const pair = chatPair([s.code]);
  assert.equal(await pair.exit, 1);
  assert.equal(pair.err.trim(), MACHINE_APPROVE_REFUSED);
  const listed = chatPair(['--devices']);
  assert.equal(await listed.exit, 0);
  assert.ok(listed.out.endsWith('a pairing is pending: approve its code from a paired device (its Chat tab, the menu, Settings)\n'), listed.out);
});

test('bin/chat-pair approver … on and shortcut-code on the live admin socket refuse without a TTY; off, the reads and a harness socket do not', async () => {
  const home = await mkdtemp(join(shortTmp(), 'cp-'));
  try {
    const state = join(home, '.local', 'state', 'jarvis-os');
    await mkdir(state, { recursive: true });
    const live = join(state, 'admin.sock');
    await writeFile(live, '');
    await symlink(live, join(home, 'link.sock'));
    const run = (args, sock) => spawnSync(process.execPath, [BIN, ...args], { input: '', encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, ...(sock ? { JARVIS_OS_ADMIN_SOCKET: sock } : {}) } });
    for (const sock of [undefined, live, join(home, 'link.sock')]) {
      const on = run(['approver', 'phone', 'on'], sock);
      assert.deepEqual([on.status, on.stderr.trim()], [2, 'chat-pair approver <device> on runs only at a terminal (an interactive TTY) on the live server: Jeff types it himself, never a script or an agent'], String(sock));
      const code = run(['shortcut-code', 'Phone'], sock);
      assert.deepEqual([code.status, code.stderr.trim()], [2, 'chat-pair shortcut-code runs only at a terminal (an interactive TTY) on the live server: Jeff types it himself, never a script or an agent'], String(sock));
      // Not gated: taking the mark away, and the reads (to the connection: a plain file here).
      for (const args of [['approver', 'phone', 'off'], ['shortcuts'], ['--devices'], ['shortcut-revoke', 'Phone']]) assert.match(run(args, sock).stderr, /could not reach the JarvisOS server's admin socket/, args.join(' '));
    }
    // Another socket (a harness's): past the gate, to the connection.
    for (const args of [['approver', 'phone', 'on'], ['shortcut-code', 'Phone']]) assert.match(run(args, join(home, 'harness.sock')).stderr, /could not reach the JarvisOS server's admin socket/, args.join(' '));
    // A made-up HOME does not make the account's own socket "a harness's": the live one
    // is also the one under the home the password database gives (a temp folder here,
    // through a preload; the real home is never named or touched).
    const elsewhere = join(home, 'made-up-home');
    await mkdir(elsewhere);
    const preload = fileURLToPath(new URL('./helpers/fake-account-home.mjs', import.meta.url));
    const asAccount = args => spawnSync(process.execPath, ['--import', preload, BIN, ...args], { input: '', encoding: 'utf8', env: { PATH: process.env.PATH, HOME: elsewhere, FAKE_ACCOUNT_HOME: home, JARVIS_OS_ADMIN_SOCKET: live } });
    for (const args of [['approver', 'phone', 'on'], ['shortcut-code', 'Phone'], ['ABCDEF']]) {
      const r = asAccount(args);
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, /runs only at a terminal \(an interactive TTY\) on the live server/, args.join(' '));
    }
    assert.match(asAccount(['--devices']).stderr, /could not reach/);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// ---- 8. the wiring ----

test('server.mjs: one set of asks for the page and both admin routers, made from the live passkeys and devices; the start says which way the socket works', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /import \{ createMachineAsks, readNamedEnd, writeNamedEnd \} from '\.\/lib\/machine-asks\.mjs';/);
  // With the last refusal or taking back the run before kept, and a keeper for this run's (Ultron's low on the ask hold, board 66782e2b).
  assert.match(src, /const machineAsks = createMachineAsks\(\{\n\s*stepUp, devices: chatDevices, onEvent: chatEvents,\n\s*named: await readNamedEnd\(namedEndPath\),\n\s*saveNamed: end => writeNamedEnd\(namedEndPath, end\)\.catch\(/);
  assert.match(src, /const namedEndPath = join\(chatDir, 'last-named-end\.json'\);/);
  assert.match(src, /createAdminRouter\(\{[^}]*\bstepUp, asks: machineAsks \}\)/);
  assert.match(src, /createShortcutAdminRouter\(\{[^}]*\basks: machineAsks, onEvent: chatEvents \}\)/);
  assert.match(src, /chat = createChatRoutes\(\{[^}]*\bmachineAsks,[^}]*\}\);/);
  assert.equal(src.split('createAdminRouter(').length, 2, 'one admin router');
  assert.equal(src.split('createShortcutAdminRouter(').length, 2, 'one Shortcut admin router');
  // Made after the passkeys and the devices are loaded, before any router that needs it.
  const at = what => { const i = src.indexOf(what); assert.ok(i > 0, what); return i; };
  assert.ok(at('await chatDevices.load();') < at('const machineAsks = ') && at('await stepUp.load({') < at('const machineAsks = '));
  // server.mjs can't be run in a test, so what the new line names must be declared above it.
  for (const name of ['const chatEvents = ', 'const stepUp = ', 'const chatDevices = ']) assert.ok(at(name) < at('const machineAsks = '), name);
  assert.ok(at('const machineAsks = ') < at('chat = createChatRoutes(') && at('const machineAsks = ') < at('const adminRouter = createAdminRouter('));
  assert.match(src, /console\.log\(pairStartLine\(\{ paired: chatDevices\.list\(\)\.filter\(d => !d\.revokedAt\)\.length, holders: machineAsks\.holders\(\)\.length, problems: pairGuard\.problems\(\) \}\)\);/);
  // The admin router hands the store `machine: true`, and only it does.
  const routes = await readFile(new URL('../lib/chat-routes.mjs', import.meta.url), 'utf8');
  assert.equal(routes.split('machine: true').length, 2);
  assert.match(routes, /devices\.approve\(isObject\(body\) \? body\.code : null, \{ by: 'chat-pair on this machine', machine: true \}\)/);
});
