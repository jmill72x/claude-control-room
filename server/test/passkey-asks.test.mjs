// The ways into the state where no device holds a Face ID passkey, and around it
// (boards 0a4fdfbb and 5cf02159; Ultron's 12-08 mediums after 14c24c04). In that state
// the admin socket alone makes approvers and confirms passkeys, so:
//
//   a passkey made once any device holds one, a device's replacement of its own
//   included, is confirmed with Face ID on a holder, never by the socket's code;
//   the approver mark off, or a revoke, of the LAST holder is confirmed with that
//   device's own Face ID; every other off or revoke is done at once.
//
// Plus Ultron's lows on the asks that touch this code (board 66782e2b: L5, L7, L8, L9).
// A software authenticator stands in for Face ID (helpers/passkey.mjs). Every server
// here is the test's own, on its own port, sockets and temp folder; every name and host
// is invented. The asks themselves are in machine-asks.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { authenticator, enrol, direct, HOST, ORIGIN, PAGE } from './helpers/passkey.mjs';
import { createStepUp, deviceEvent, REGISTER_TTL_MS, REGISTER_ATTEMPTS, SOCKET_CONFIRM_REFUSED } from '../lib/stepup.mjs';
import { createMachineAsks, ASK_TTL_MS, ASK_KINDS, NO_HOLDER } from '../lib/machine-asks.mjs';
import { createAgentStop } from '../lib/agent-stop.mjs';
import { createChatRoutes, createAdminRouter, ADMIN_NO_ASKS } from '../lib/chat-routes.mjs';
import { chatEventLine, machineAskWords } from '../lib/chat-events.mjs';
import { createDeviceStore, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';

const LOGIN = 'owner@example.test';
const OWNER = { ...PAGE, 'tailscale-user-login': LOGIN };
const BIN = fileURLToPath(new URL('../../bin/chat-pair', import.meta.url));
const iso = t => new Date(t).toISOString();
const BUSY = t => `another ask is waiting for Face ID until ${iso(t)}. If you did not start it, refuse it (an approver device's Chat tab shows its card); if you did, answer it there, or wait`;

// One chat server per test, wired as server.mjs wires it: the page routes with the Face
// ID set-up routes and the asks, and the chat's admin router, called with no socket in
// between (`env.machine`) or, for bin/chat-pair, behind a Unix socket of the test's own.
// `wired: true` also hands every device event to deviceEvent, so a passkey goes with its
// mark or its revoke.
async function setup({ wired = false, asks = true } = {}) {
  const env = await makeChatEnv();
  const onEvent = e => env.events.push(e);
  const stepUp = createStepUp({ path: join(env.dir, 'passkeys.json'), now: env.now, onEvent });
  await stepUp.load();
  env.stepUp = stepUp;
  env.logs = [];
  env.asks = createMachineAsks({ stepUp, devices: env.devices, now: env.now, onEvent, log: l => env.logs.push(l), setTimer: () => {} });
  const agentStop = createAgentStop({ stepUp, asks: asks ? env.asks : null, socket: { ...env.socket, stopsOk: () => true }, store: env.store, now: env.now, onEvent, log: l => env.logs.push(l), liveRuns: () => [] });
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { chat: { login: LOGIN }, allowedHosts: [HOST] }, now: env.now, onEvent, log: l => env.logs.push(l), pingMs: 60e3, agentStop, machineAsks: asks ? env.asks : null });
  env.extra.push(async (req, res) => { await env.routes.handler(req, res); return true; });
  env.admin = createAdminRouter({ devices: env.devices, onEvent, stepUp, asks: asks ? env.asks : null });
  env.machine = (path, body, method = 'POST') => direct(env.admin, { method, path, body });
  // As server.mjs does from the device store's onEvent: the events not yet handed on.
  let handed = 0;
  env.wire = async () => { for (; handed < env.events.length; handed++) await deviceEvent(stepUp, env.events[handed]); };
  const settle = async v => { if (wired) await env.wire(); return v; };
  env.approver = async name => { const d = await env.pair(name); await env.devices.setApprover(d.id, true); return { ...d, name }; };
  // An approver device with a confirmed passkey.
  env.holder = async name => { const d = await env.approver(name); d.auth = await enrol(stepUp, env.devices, d); return d; };
  env.page = async (path, cookie, body = {}, headers = {}) => settle(await env.call({ method: 'POST', path, headers: { ...OWNER, cookie, ...headers }, body }));
  env.get = (path, cookie) => env.call({ path, headers: { ...OWNER, cookie } });
  env.revoke = async (by, id) => settle(await env.call({ method: 'DELETE', path: `/api/devices/${id}`, headers: { ...OWNER, cookie: by.cookie } }));
  env.off = async which => settle(await env.machine('/admin/approver', { device: which, on: false }));
  // The page's own two steps of a Face ID set-up; answers the second one's response.
  env.setUp = async (dev, auth) => {
    const o = await env.page('/api/stepup/register/options', dev.cookie);
    if (o.status !== 200) return o;
    return env.page('/api/stepup/register', dev.cookie, auth.create({ challenge: o.json.publicKey.challenge }));
  };
  env.challenge = (dev, id) => env.page(`/api/machine-ask/${id}/challenge`, dev.cookie);
  env.confirm = async (dev, id, auth = dev.auth) => {
    const c = await env.challenge(dev, id);
    if (c.status !== 200) return c;
    return env.page(`/api/machine-ask/${id}/confirm`, dev.cookie, auth.get({ challenge: c.json.publicKey.challenge }));
  };
  env.refuse = (dev, id) => env.page(`/api/machine-ask/${id}/refuse`, dev.cookie);
  env.stepStatus = async dev => (await env.get('/api/stepup/status', dev.cookie)).json;
  env.isApprover = name => env.devices.list().find(d => d.name === name)?.approver === true;
  env.active = () => env.devices.list().filter(d => !d.revokedAt).map(d => d.name).sort();
  env.last = kind => env.events.findLast(e => e.kind === kind);
  return env;
}

// ---- 1. a passkey once a device holds one (board 0a4fdfbb) ----

test('the very first passkey: the page gets a code and the Mac confirms it, as before; nothing is asked', async () => {
  const env = await setup();
  try {
    const phone = await env.approver('iPhone');
    const auth = authenticator();
    const made = await env.setUp(phone, auth);
    assert.equal(made.status, 200, made.text);
    assert.deepEqual(Object.keys(made.json).sort(), ['code', 'expiresAt']);
    assert.match(made.json.code, /^[A-HJKMNP-Z]{6}$/);
    assert.equal(env.asks.view(), null);
    assert.deepEqual(await env.stepStatus(phone), { passkey: false, pending: true, pendingUntil: env.clock.t + REGISTER_TTL_MS, pendingHow: 'code' });
    const seen = await env.machine('/admin/passkey', undefined, 'GET');
    assert.deepEqual(seen.json.pending, { name: 'iPhone', id: phone.id.slice(0, 6), at: env.clock.t, expiresAt: env.clock.t + REGISTER_TTL_MS, how: 'code' });
    // A wrong code is a wrong code, not a refused try of the socket's.
    const wrong = await env.machine('/admin/passkey', { code: made.json.code === 'ABCDEF' ? 'ABCDEG' : 'ABCDEF', name: 'iPhone' });
    assert.deepEqual([wrong.status, wrong.json], [400, { error: 'wrong code' }]);
    const done = await env.machine('/admin/passkey', { code: made.json.code, name: 'iPhone' });
    assert.deepEqual([done.status, done.json], [200, { ok: true, name: 'iPhone' }]);
    assert.equal(env.stepUp.has(phone.id), true);
    assert.equal(env.last('passkey-added').by, 'chat-pair on this machine');
    assert.ok(!env.events.some(e => e.kind === 'machine-ask' || e.kind === 'machine-refused'));
    assert.deepEqual(await env.stepStatus(phone), { passkey: true, pending: false, pendingUntil: null, pendingHow: null });

    // A passkey on file for a device whose mark is gone (its removal lagging; this env
    // does not wire it) holds nothing: the next one is a first one again, the Mac's to confirm.
    await env.devices.setApprover(phone.id, false);
    assert.equal(env.stepUp.has(phone.id), true);
    assert.equal(env.asks.needed(), false);
    const pad = await env.approver('iPad');
    const next = await env.setUp(pad, authenticator());
    assert.deepEqual(Object.keys(next.json).sort(), ['code', 'expiresAt']);
    const ok = await env.machine('/admin/passkey', { code: next.json.code, name: 'iPad' });
    assert.deepEqual([ok.status, ok.json], [200, { ok: true, name: 'iPad' }]);
    assert.ok(!env.events.some(e => e.kind === 'machine-refused'));
  } finally { await env.close(); }
});

test('the hole as found: a device that holds a passkey makes another, and the socket no longer confirms it over the old one', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    // Whoever holds the phone's cookie makes a passkey of its own for it.
    const forged = authenticator();
    const made = await env.setUp(phone, forged);
    assert.equal(made.status, 200, made.text);
    assert.equal(made.headers['cache-control'], 'no-store');
    // No code comes back: an ask opened instead, for a replacement.
    assert.deepEqual(Object.keys(made.json).sort(), ['ask', 'expiresAt']);
    assert.deepEqual(Object.keys(made.json.ask).sort(), ['check', 'confirmOn', 'id']);
    assert.deepEqual(made.json.ask.confirmOn, ['iPhone']);
    assert.equal(made.json.expiresAt, env.clock.t + ASK_TTL_MS);
    const view = env.asks.view();
    assert.deepEqual(view, { id: made.json.ask.id, kind: 'passkey-replace', check: made.json.ask.check, left: ASK_TTL_MS, device: 'iPhone', deviceId: phone.id.slice(0, 6), name: null, from: 'iPhone', holders: [{ id: phone.id, name: 'iPhone' }] });
    assert.deepEqual(env.last('machine-ask'), { kind: 'machine-ask', what: 'passkey-replace', device: { id: phone.id, name: 'iPhone' }, name: null, from: 'iPhone' });
    // The socket's confirm: refused whatever the code, reported, and no try counted.
    const info = (await env.machine('/admin/passkey', undefined, 'GET')).json.pending;
    assert.deepEqual([info.name, info.how, info.expiresAt], ['iPhone', 'ask', env.clock.t + ASK_TTL_MS]);
    for (let i = 0; i < REGISTER_ATTEMPTS + 2; i++) {
      const before = env.events.length;
      const r = await env.machine('/admin/passkey', { code: 'ABCDEF', name: 'iPhone' });
      assert.deepEqual([r.status, r.json], [409, { error: SOCKET_CONFIRM_REFUSED }], `try ${i + 1}`);
      assert.deepEqual(env.events.slice(before), [{ kind: 'machine-refused', what: 'passkey' }]);
    }
    assert.equal(env.asks.view()?.id, view.id, 'refused tries end nothing: the set-up still waits for Face ID');
    assert.equal((await env.stepStatus(phone)).pendingHow, 'ask');
    // The real passkey still counts, and the forged one does not: it can't confirm itself.
    const self = await env.confirm(phone, view.id, forged);
    assert.deepEqual([self.status, self.json.error], [403, 'that passkey is not this device\'s']);
    assert.equal(env.asks.view()?.id, view.id);
    // Refused on the phone: the set-up is gone, and the old passkey stays the phone's.
    assert.equal((await env.refuse(phone, view.id)).status, 200);
    assert.deepEqual(await env.stepStatus(phone), { passkey: true, pending: false, pendingUntil: null, pendingHow: null });
    assert.equal(env.stepUp.pendingInfo(), null);
    const next = await env.machine('/admin/approver', { device: (await env.pair('iPad')).id, on: true });
    assert.equal((await env.confirm(phone, next.json.ask.id)).status, 200, 'the old passkey still answers');
    assert.equal(env.events.filter(e => e.kind === 'passkey-added').length, 1, 'only the first one, from the enrolment');
  } finally { await env.close(); }
});

test('a replacement is confirmed by the device\'s own old passkey, which stops counting once the new one does', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const old = phone.auth;
    const fresh = authenticator();
    const made = await env.setUp(phone, fresh);
    const done = await env.confirm(phone, made.json.ask.id, old);
    assert.deepEqual([done.status, done.json], [200, { ok: true }]);
    assert.deepEqual(env.last('passkey-added'), { kind: 'passkey-added', device: { id: phone.id, name: 'iPhone' }, by: 'Face ID on iPhone' });
    assert.deepEqual(env.last('machine-ask-ended'), { kind: 'machine-ask-ended', what: 'passkey-replace', outcome: 'done', device: { id: phone.id, name: 'iPhone' }, name: null, from: 'iPhone', by: 'iPhone', error: null });
    assert.deepEqual(await env.stepStatus(phone), { passkey: true, pending: false, pendingUntil: null, pendingHow: null });
    assert.equal(JSON.parse(await readFile(join(env.dir, 'passkeys.json'), 'utf8')).length, 1, 'replaced, not added');
    // The new key answers the next ask; the old one is no longer this device's.
    const pad = await env.pair('iPad');
    const a1 = (await env.machine('/admin/approver', { device: pad.id, on: true })).json.ask;
    const stale = await env.confirm(phone, a1.id, old);
    assert.deepEqual([stale.status, stale.json.error], [403, 'that passkey is not this device\'s']);
    assert.equal((await env.confirm(phone, a1.id, fresh)).status, 200);
  } finally { await env.close(); }
});

test('a new passkey on a second approver: asked, confirmed with Face ID on a holder; its own device can refuse but not confirm; a refusal or 5 minutes ends the set-up', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.approver('iPad');
    const auth = authenticator();
    // Refused on the holder: gone at once, and the device may start again.
    const one = await env.setUp(pad, auth);
    assert.equal(one.status, 200, one.text);
    assert.equal(one.text.includes('code'), false, 'no code is sent: the socket would refuse it');
    assert.equal(env.asks.view().kind, 'passkey-new');
    assert.equal(env.asks.view().from, 'iPad');
    assert.deepEqual(await env.stepStatus(pad), { passkey: false, pending: true, pendingUntil: env.clock.t + ASK_TTL_MS, pendingHow: 'ask' });
    assert.ok(env.logs.includes('stop: iPad made a Face ID passkey; waiting for Face ID on a device that has it'));
    // Its own device holds no passkey: no challenge for it, though it may refuse.
    const own = await env.challenge(pad, one.json.ask.id);
    assert.deepEqual([own.status, own.json.error], [403, 'set up Face ID on this device first']);
    // A second set-up over the waiting one is refused, from either device.
    for (const dev of [pad, phone]) {
      const again = await env.page('/api/stepup/register/options', dev.cookie);
      assert.deepEqual([again.status, again.json.error], [409, BUSY(env.clock.t + ASK_TTL_MS)], dev.name);
    }
    assert.equal((await env.refuse(phone, one.json.ask.id)).status, 200);
    assert.deepEqual(await env.stepStatus(pad), { passkey: false, pending: false, pendingUntil: null, pendingHow: null });
    assert.equal(env.stepUp.has(pad.id), false);

    // Unanswered: it ends with its ask, 5 minutes on, not the set-up's own 10.
    const two = await env.setUp(pad, auth);
    assert.equal(two.status, 200, two.text);
    env.clock.t += ASK_TTL_MS - 1;
    assert.equal((await env.stepStatus(pad)).pending, true);
    env.clock.t += 1;
    assert.equal(env.asks.view(), null);
    assert.deepEqual(await env.stepStatus(pad), { passkey: false, pending: false, pendingUntil: null, pendingHow: null });
    assert.equal(env.last('machine-ask-ended').outcome, 'expired');
    assert.equal(env.stepUp.pendingInfo(), null);

    // Its own device refuses it: the same end.
    const three = await env.setUp(pad, auth);
    assert.equal((await env.refuse(pad, three.json.ask.id)).status, 200);
    assert.equal((await env.stepStatus(pad)).pending, false);

    // Confirmed on the phone: the pad holds a passkey, and can answer the next ask itself.
    const four = await env.setUp(pad, auth);
    const done = await env.confirm(phone, four.json.ask.id);
    assert.deepEqual([done.status, done.json], [200, { ok: true }]);
    assert.equal(env.stepUp.has(pad.id), true);
    assert.deepEqual(env.last('passkey-added'), { kind: 'passkey-added', device: { id: pad.id, name: 'iPad' }, by: 'Face ID on iPhone' });
    assert.deepEqual(env.asks.holders().map(d => d.name).sort(), ['iPad', 'iPhone']);
    const watch = await env.pair('Watch');
    const mark = (await env.machine('/admin/approver', { device: watch.id, on: true })).json.ask;
    assert.equal((await env.confirm(pad, mark.id, auth)).status, 200);
  } finally { await env.close(); }
});

test('a passkey made late in its 10 minutes lives as long as its ask, and a set-up whose ask can\'t open is dropped', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.approver('iPad');
    const auth = authenticator();
    const o = await env.page('/api/stepup/register/options', pad.cookie);
    env.clock.t += REGISTER_TTL_MS - 30e3;
    const made = await env.page('/api/stepup/register', pad.cookie, auth.create({ challenge: o.json.publicKey.challenge }));
    assert.equal(made.status, 200, made.text);
    // Past the set-up's own 10 minutes, inside the ask's 5.
    env.clock.t += 2 * 60e3;
    assert.equal((await env.stepStatus(pad)).pendingUntil, made.json.expiresAt);
    assert.equal((await env.confirm(phone, made.json.ask.id)).status, 200);
    assert.equal(env.stepUp.has(pad.id), true);

    // The one slot taken between the options and the made passkey: refused with the slot's
    // words, and the set-up does not wait behind it.
    const watch = await env.approver('Watch');
    const o2 = await env.page('/api/stepup/register/options', watch.cookie);
    assert.equal(o2.status, 200);
    const other = env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => ({ ok: true }) });
    assert.equal(other.ok, true);
    const late = await env.page('/api/stepup/register', watch.cookie, authenticator().create({ challenge: o2.json.publicKey.challenge }));
    assert.deepEqual([late.status, late.json.error], [409, BUSY(env.clock.t + ASK_TTL_MS)]);
    assert.ok(env.logs.some(l => l.startsWith('stop: a Face ID set-up from Watch could not be asked for (another ask is waiting')));
    assert.equal(env.stepUp.pendingInfo(), null, 'dropped: nothing waits for a code the socket would refuse');
    assert.equal((await env.stepStatus(watch)).pending, false);
    // Said before Face ID too, while the slot is taken.
    const early = await env.page('/api/stepup/register/options', watch.cookie);
    assert.deepEqual([early.status, early.json.error], [409, BUSY(env.clock.t + ASK_TTL_MS)]);
    assert.equal(env.asks.cancel(other.id, other.ticket).ok, true);
    assert.equal((await env.page('/api/stepup/register/options', watch.cookie)).status, 200, 'free again at once');
    // And free the moment an ask's 5 minutes are up, with nothing else having looked.
    assert.equal(env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => ({ ok: true }) }).ok, true);
    env.clock.t += ASK_TTL_MS;
    assert.equal((await env.page('/api/stepup/register/options', watch.cookie)).status, 200);
    assert.equal(env.asks.busy(), null);
  } finally { await env.close(); }
});

test('what changes while a passkey waits for its Face ID is seen: the mark gone, the device revoked; Face ID passes and nothing is confirmed', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.approver('iPad');
    const made = await env.setUp(pad, authenticator());
    await env.devices.setApprover(pad.id, false);
    const r = await env.confirm(phone, made.json.ask.id);
    assert.deepEqual([r.status, r.json.error], [409, 'Face ID passed, but it could not be done: that device is no longer a paired approver']);
    assert.equal(env.stepUp.has(pad.id), false);
    assert.equal(env.last('machine-ask-ended').outcome, 'failed');
    // A revoke forgets the set-up (as server.mjs wires it); the ask it left finds nothing.
    await env.devices.setApprover(pad.id, true);
    const again = await env.setUp(pad, authenticator());
    await env.devices.revoke(pad.id, 'the test');
    await env.wire();
    const gone = await env.confirm(phone, again.json.ask.id);
    assert.deepEqual([gone.status, gone.json.error], [409, 'Face ID passed, but it could not be done: that Face ID set-up is no longer waiting']);
    assert.equal(env.stepUp.has(pad.id), false);
    assert.equal(env.events.filter(e => e.kind === 'passkey-added').length, 1, 'only the phone\'s own');
  } finally { await env.close(); }
});

test('the store alone: the code confirms only while no approver holds a passkey; a set-up is confirmed for an ask by its own id only', async () => {
  const env = await setup();
  try {
    const { stepUp, devices } = env;
    const isApprover = id => devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true);
    const phone = await env.holder('iPhone');
    const pad = await env.approver('iPad');
    const make = dev => {
      const o = stepUp.registerOptions(dev, ORIGIN);
      assert.equal(o.ok, true, o.error);
      return stepUp.register(dev, authenticator().create({ challenge: o.options.challenge }), ORIGIN);
    };
    const r = make(pad);
    assert.deepEqual(Object.keys(r).sort(), ['code', 'expiresAt', 'ok', 'reg', 'replaces']);
    assert.match(r.reg, /^[a-f0-9]{16}$/);
    assert.equal(r.replaces, false);
    // The right code and name, with a holder there: refused, and it stays refused.
    for (let i = 0; i < REGISTER_ATTEMPTS + 1; i++) assert.deepEqual(await stepUp.confirm(r.code, { name: 'iPad', isApprover }), { ok: false, status: 409, holder: true, error: SOCKET_CONFIRM_REFUSED });
    // A wrong code and a wrong name are refused the same way: the socket learns nothing
    // about the code, and three of them end nothing.
    for (let i = 0; i < REGISTER_ATTEMPTS + 1; i++) assert.deepEqual(await stepUp.confirm(r.code === 'WRONGX' ? 'WRONGY' : 'WRONGX', { name: 'nobody', isApprover }), { ok: false, status: 409, holder: true, error: SOCKET_CONFIRM_REFUSED });
    assert.equal(stepUp.pendingHow(pad.id), 'code', 'no try was counted and nothing ended');
    // An ask's run names the set-up by its id: another id, or none, confirms nothing.
    for (const bad of ['0123456789abcdef', '', null, undefined, 7, r.code]) assert.deepEqual(await stepUp.confirmMade(bad, { by: 'Face ID on iPhone', isApprover }), { ok: false, status: 404, error: 'that Face ID set-up is no longer waiting' }, String(bad));
    assert.equal(stepUp.handOver('0123456789abcdef', env.clock.t + ASK_TTL_MS), false);
    assert.equal(stepUp.handOver(r.reg, 'soon'), false);
    assert.equal(stepUp.pendingHow(pad.id), 'code');
    assert.equal(stepUp.handOver(r.reg, env.clock.t + ASK_TTL_MS), true);
    assert.equal(stepUp.pendingHow(pad.id), 'ask');
    assert.equal(stepUp.pendingFor(pad.id), env.clock.t + ASK_TTL_MS);
    assert.equal(stepUp.pendingHow(phone.id), null);
    // Another device hears where the one that waits is confirmed.
    const mac = await env.approver('Mac');
    assert.equal(stepUp.registerOptions(mac, ORIGIN).error, 'another device\'s Face ID set-up is waiting for Face ID on a device that already has it; confirm or refuse its card there, or wait 5 minutes');
    assert.equal(stepUp.registerOptions(pad, ORIGIN).error, 'a Face ID set-up from this device is waiting for Face ID on a device that already has it; confirm or refuse its card there, or wait 5 minutes');
    assert.equal(stepUp.abandon('0123456789abcdef'), false);
    assert.equal(stepUp.pendingHow(pad.id), 'ask');
    assert.deepEqual(await stepUp.confirmMade(r.reg, { by: 'Face ID on iPhone', isApprover }), { ok: true, name: 'iPad' });
    assert.equal(stepUp.has(pad.id), true);
    assert.deepEqual(await stepUp.confirmMade(r.reg, { by: 'Face ID on iPhone', isApprover }), { ok: false, status: 404, error: 'that Face ID set-up is no longer waiting' }, 'once');
    // Abandoned: gone, so the same device starts again at once; a holder's own is a replacement.
    const again = make(pad);
    assert.equal(again.replaces, true);
    assert.equal(stepUp.abandon(again.reg), true);
    assert.equal(stepUp.pendingInfo(), null);
    assert.equal(stepUp.abandon(again.reg), false);
    // The mark gone by the time a holder confirms: nothing counts, and the set-up ends there.
    const lost = make(mac);
    await devices.setApprover(mac.id, false);
    assert.deepEqual(await stepUp.confirmMade(lost.reg, { by: 'Face ID on iPhone', isApprover }), { ok: false, status: 403, error: 'that device is no longer a paired approver' });
    assert.equal(stepUp.pendingInfo(), null);
    assert.equal(stepUp.has(mac.id), false);
    await devices.setApprover(mac.id, true);

    // A passkey on file for a device whose mark is gone holds nothing: with every mark
    // off, the next first passkey is the Mac's to confirm again.
    for (const d of [phone, pad]) await devices.setApprover(d.id, false);
    assert.equal(stepUp.has(phone.id), true, 'this env does not wire the passkey\'s removal');
    const first = make(mac);
    assert.deepEqual(await stepUp.confirm(first.code, { name: 'Mac', isApprover }), { ok: true, name: 'Mac' });
    // And a set-up that was handed to an ask is never the code's, whatever became of the holders.
    const held = make(await env.approver('Watch'));
    assert.equal((await stepUp.confirm(held.code, { name: 'Watch', isApprover })).holder, true, 'the Mac holds one now');
    stepUp.handOver(held.reg, env.clock.t + ASK_TTL_MS);
    assert.deepEqual(await stepUp.confirm(held.code, { name: 'Watch', isApprover: id => id !== mac.id && isApprover(id) }), { ok: false, status: 409, holder: true, error: SOCKET_CONFIRM_REFUSED });
  } finally { await env.close(); }
});

// ---- 2. the last holder's mark and revoke (board 5cf02159) ----

test('approver off from the socket: done at once while another holder stays, and only asked for the last holder, whose own Face ID confirms it', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.holder('iPad');
    const mac = await env.approver('Mac');
    // No passkey: at once. A holder while another stays: at once, and its passkey goes.
    for (const d of [mac, pad]) {
      const r = await env.off(d.id);
      assert.deepEqual([r.status, r.json], [200, { ok: true, changed: true, device: { id: d.id, name: d.name, approver: false } }], d.name);
    }
    assert.equal(env.stepUp.has(pad.id), false);
    assert.equal(env.asks.view(), null);
    assert.equal(env.last('approver-changed').by, 'chat-pair on this machine');
    // Already off, unknown, a number: answered as the store answers, nobody asked.
    assert.deepEqual((await env.off(pad.id)).json, { ok: true, changed: false, device: { id: pad.id, name: 'iPad', approver: false } });
    assert.equal((await env.off('nobody')).status, 404);
    assert.equal((await env.off(7)).status, 404);
    assert.equal(env.asks.view(), null);

    // The last holder: asked, nothing done.
    const before = env.events.length;
    const r = await env.off('iPhone');
    assert.equal(r.status, 202, JSON.stringify(r.json));
    assert.equal(r.headers['Cache-Control'], 'no-store');
    assert.deepEqual(Object.keys(r.json).sort(), ['ask', 'device', 'pending', 'ticket']);
    assert.deepEqual(r.json.device, { id: phone.id, name: 'iPhone' });
    assert.deepEqual(r.json.ask.confirmOn, ['iPhone']);
    assert.deepEqual(env.events.slice(before), [{ kind: 'machine-ask', what: 'approver-off', device: { id: phone.id, name: 'iPhone' }, name: null, from: null }]);
    assert.equal(env.isApprover('iPhone'), true);
    assert.equal(env.stepUp.has(phone.id), true);
    assert.deepEqual(env.asks.view(), { id: r.json.ask.id, kind: 'approver-off', check: r.json.ask.check, left: ASK_TTL_MS, device: 'iPhone', deviceId: phone.id.slice(0, 6), name: null, from: null, holders: [{ id: phone.id, name: 'iPhone' }] });
    // Refused there: the mark and the passkey stay.
    assert.equal((await env.refuse(phone, r.json.ask.id)).status, 200);
    assert.equal((await env.machine('/admin/ask', { id: r.json.ask.id, ticket: r.json.ticket })).json.state, 'refused');
    assert.equal(env.isApprover('iPhone'), true);
    // Asked again and confirmed with its own Face ID: done, and the passkey goes with it.
    const again = await env.off(phone.id);
    assert.equal(again.status, 202);
    assert.equal((await env.confirm(phone, again.json.ask.id)).status, 200);
    assert.equal(env.isApprover('iPhone'), false);
    assert.deepEqual(env.last('approver-changed'), { kind: 'approver-changed', device: { id: phone.id, name: 'iPhone' }, on: false, by: 'chat-pair on this machine, with Face ID on iPhone' });
    const out = await env.machine('/admin/ask', { id: again.json.ask.id, ticket: again.json.ticket });
    assert.deepEqual(out.json, { ok: true, state: 'done', result: { ok: true, changed: true, device: { id: phone.id, name: 'iPhone', approver: false } }, error: null, status: null, by: 'iPhone' });
    await env.wire();
    assert.equal(env.stepUp.has(phone.id), false);
    // No holder is left: the socket works alone again, as with a new server (the bootstrap).
    assert.equal(env.asks.needed(), false);
    assert.equal((await env.machine('/admin/approver', { device: mac.id, on: true })).status, 200);
    assert.equal((await env.off(mac.id)).status, 200);
  } finally { await env.close(); }
});

test('two offs at once can\'t each count on the other\'s device: one is done, the other is asked', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.holder('iPad');
    const [a, b] = await Promise.all([env.machine('/admin/approver', { device: phone.id, on: false }), env.machine('/admin/approver', { device: pad.id, on: false })]);
    assert.deepEqual([a.status, b.status].sort(), [200, 202]);
    assert.equal(env.asks.holders().length, 1, 'a holder is left');
    assert.equal(env.asks.view().kind, 'approver-off');
    assert.equal(env.asks.view().device, env.asks.holders()[0].name);
    // The same for a revoke from a page beside an off from the socket.
    const env2 = await setup({ wired: true });
    try {
      const p1 = await env2.holder('iPhone');
      const p2 = await env2.holder('iPad');
      const [x, y] = await Promise.all([env2.revoke(p1, p2.id), env2.machine('/admin/approver', { device: p1.id, on: false })]);
      assert.deepEqual([x.status, y.status].sort(), [200, 202]);
      assert.equal(env2.asks.holders().length, 1);
    } finally { await env2.close(); }
  } finally { await env.close(); }
});

test('a page\'s revoke: any device at once while another holder stays (a lost one too); the last holder only with its own Face ID', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.holder('iPad');
    const watch = await env.pair('Watch');
    const spare = await env.pair('Spare');
    // A device with no passkey, and a holder beside another holder: at once, from any
    // paired page (the pad here stands for a lost one: nothing is asked of it).
    for (const d of [spare, pad]) {
      const r = await env.revoke(watch, d.id);
      assert.deepEqual([r.status, r.json], [200, { ok: true }], d.id);
    }
    assert.deepEqual(env.active(), ['Watch', 'iPhone']);
    assert.equal(env.stepUp.has(pad.id), false);
    assert.deepEqual(env.last('revoked'), { kind: 'revoked', device: { id: pad.id, name: 'iPad' }, by: 'Watch' });
    assert.equal(env.asks.view(), null);
    assert.equal((await env.revoke(watch, pad.id)).status, 404, 'revoked already');
    assert.equal((await env.revoke(watch, '0123456789abcdef')).status, 404);

    // The last holder, from another page: 202, nothing revoked, no ticket to anyone.
    const before = env.events.length;
    const r = await env.revoke(watch, phone.id);
    assert.equal(r.status, 202, r.text);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.deepEqual(Object.keys(r.json).sort(), ['ask', 'device', 'pending']);
    assert.deepEqual(Object.keys(r.json.ask).sort(), ['check', 'confirmOn', 'expiresAt', 'id']);
    assert.deepEqual([r.json.pending, r.json.device, r.json.ask.confirmOn], [true, { id: phone.id, name: 'iPhone' }, ['iPhone']]);
    assert.deepEqual(env.events.slice(before), [{ kind: 'machine-ask', what: 'revoke', device: { id: phone.id, name: 'iPhone' }, name: null, from: 'Watch' }]);
    assert.ok(env.logs.includes('chat: Watch asked to revoke iPhone, the last device with Face ID; it waits for Face ID there'));
    assert.deepEqual(env.active(), ['Watch', 'iPhone']);
    assert.equal((await env.get('/api/chat/status', phone.cookie)).status, 200, 'still paired');
    assert.deepEqual(env.asks.view(), { id: r.json.ask.id, kind: 'revoke', check: r.json.ask.check, left: ASK_TTL_MS, device: 'iPhone', deviceId: phone.id.slice(0, 6), name: null, from: 'Watch', holders: [{ id: phone.id, name: 'iPhone' }] });
    // While it waits: a second ask is refused with the slot's words, and a revoke that
    // needs no ask still goes through.
    const second = await env.revoke(watch, phone.id);
    assert.deepEqual([second.status, second.json.error], [409, BUSY(env.clock.t + ASK_TTL_MS)]);
    const extra = await env.pair('Extra');
    assert.equal((await env.revoke(phone, extra.id)).status, 200);
    // The page that asked is no approver: it can't answer its own ask.
    assert.equal((await env.refuse(watch, r.json.ask.id)).status, 403);
    // Face ID on the phone itself: revoked, said by whom, and its cookie is dead.
    const done = await env.confirm(phone, r.json.ask.id);
    assert.deepEqual([done.status, done.json], [200, { ok: true }]);
    assert.deepEqual(env.active(), ['Watch']);
    assert.deepEqual(env.last('revoked'), { kind: 'revoked', device: { id: phone.id, name: 'iPhone' }, by: 'Watch, with Face ID on iPhone' });
    assert.equal((await env.get('/api/chat/status', phone.cookie)).status, 401);
    assert.equal(env.stepUp.has(phone.id), false);
  } finally { await env.close(); }
});

test('the last holder revokes itself: asked on its own page, its cookie kept until Face ID; with no holder at all a revoke is as it was', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const r = await env.revoke(phone, phone.id);
    assert.equal(r.status, 202, r.text);
    assert.equal(r.headers['set-cookie'], undefined, 'nothing is revoked yet, so the cookie stays');
    assert.equal(env.asks.view().from, 'iPhone');
    // Unanswered for 5 minutes: nothing happened.
    env.clock.t += ASK_TTL_MS;
    assert.equal(env.asks.view(), null);
    assert.deepEqual(env.active(), ['iPhone']);
    const again = await env.revoke(phone, phone.id);
    assert.equal((await env.confirm(phone, again.json.ask.id)).status, 200);
    assert.deepEqual(env.active(), []);
    assert.equal(env.last('revoked').by, 'iPhone, with Face ID on iPhone');

    // No holder anywhere (a new server, or approvers without Face ID): at once, and a
    // device revoking itself drops its cookie in the answer.
    const pad = await env.approver('iPad');
    const mac = await env.pair('Mac');
    assert.equal(env.asks.needed(), false);
    assert.equal((await env.revoke(mac, pad.id)).status, 200);
    const self = await env.revoke(mac, mac.id);
    assert.equal(self.status, 200);
    assert.match(String(self.headers['set-cookie']), /^__Host-jos=; /);
  } finally { await env.close(); }
});

test('a server with no asks: the page revokes as it did, and the admin router with Face ID but no asks changes no mark and confirms no passkey (Ultron\'s L9)', async () => {
  const env = await setup({ asks: false });
  try {
    // The first device pairs from the machine all the same, and the reads work.
    const s = await env.devices.start('iPhone');
    assert.equal((await env.machine('/admin/approve', { code: s.code })).status, 200);
    assert.equal((await env.devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`)).state, 'paired');
    const phone = await env.approver('iPad');
    assert.equal((await env.machine('/admin/devices', undefined, 'GET')).status, 200);
    assert.equal((await env.machine('/admin/passkey', undefined, 'GET')).status, 200);
    for (const on of [true, false]) {
      const r = await env.machine('/admin/approver', { device: phone.id, on });
      assert.deepEqual([r.status, r.json], [503, { error: ADMIN_NO_ASKS }], String(on));
    }
    assert.equal(env.isApprover('iPad'), true, 'unchanged');
    // The set-up route without the asks still answers a code; the socket confirms none.
    const made = await env.setUp(phone, authenticator());
    assert.equal(typeof made.json.code, 'string');
    const c = await env.machine('/admin/passkey', { code: made.json.code, name: 'iPad' });
    assert.deepEqual([c.status, c.json], [503, { error: ADMIN_NO_ASKS }]);
    assert.equal(env.stepUp.has(phone.id), false);
    // The page's revoke has nobody to ask: direct.
    const other = await env.pair('Mac');
    assert.equal((await env.revoke(phone, other.id)).status, 200);

    // A server with no Face ID at all (neither given): the mark is the socket's both ways.
    const bare = createAdminRouter({ devices: env.devices });
    for (const on of [false, true]) {
      const r = await direct(bare, { path: '/admin/approver', body: { device: phone.id, on } });
      assert.deepEqual([r.status, r.json.changed, r.json.device.approver], [200, true, on], String(on));
    }
    assert.equal((await direct(bare, { path: '/admin/passkey', body: { code: 'ABCDEF', name: 'iPad' } })).status, 404);
  } finally { await env.close(); }
});

test('a set-up route with no asks, beside a router that has them: a later passkey gets a code the socket refuses', async () => {
  const env = await setup();
  try {
    await env.holder('iPhone');
    const pad = await env.approver('iPad');
    const lone = createAgentStop({ stepUp: env.stepUp, socket: { ...env.socket, stopsOk: () => true }, store: env.store, now: env.now, liveRuns: () => [], log: () => {} });
    const ctx = { requireDevice: req => env.devices.authenticate(req.headers.cookie), requireLogin: () => {}, notifyHosts: new Set([HOST]) };
    const viaLone = (path, body) => direct((req, res) => lone.handle(req, res, path, ctx), { path, headers: { ...OWNER, cookie: pad.cookie }, body: body ?? {} });
    const o = await viaLone('/api/stepup/register/options');
    const made = await viaLone('/api/stepup/register', authenticator().create({ challenge: o.json.publicKey.challenge }));
    assert.deepEqual(Object.keys(made.json).sort(), ['code', 'expiresAt']);
    assert.equal(env.asks.view(), null);
    const c = await env.machine('/admin/passkey', { code: made.json.code, name: 'iPad' });
    assert.deepEqual([c.status, c.json], [409, { error: SOCKET_CONFIRM_REFUSED }]);
    assert.equal(env.stepUp.has(pad.id), false);
  } finally { await env.close(); }
});

test('the last holder\'s revoke, confirmed, ends that device\'s open stream with a revoked event, as a plain revoke does', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const watch = await env.pair('Watch');
    let text = '';
    let ended = false;
    const req = request({ host: '127.0.0.1', port: env.port, path: '/api/chat/stream', headers: { ...OWNER, cookie: phone.cookie } });
    const opened = new Promise(resolve => req.on('response', res => { res.setEncoding('utf8'); res.on('data', c => { text += c; }); res.on('end', () => { ended = true; }); resolve(); }));
    req.on('error', () => {});
    req.end();
    await opened;
    const r = await env.revoke(watch, phone.id);
    assert.equal(r.status, 202);
    await until('the ask on the stream', () => text.includes('"kind":"revoke"'));
    assert.equal(ended, false, 'asked, not revoked: the stream stays');
    assert.equal((await env.confirm(phone, r.json.ask.id)).status, 200);
    await until('the stream\'s end', () => ended);
    assert.ok(text.includes('event: revoked\ndata: {"reason":"revoked"}'), text.slice(-200));
    req.destroy();
  } finally { await env.close(); }
});

test('an ask\'s opener that throws while hearing its end changes nothing of the end: the card goes and the end is reported', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const heard = [];
    const a = env.asks.open({ kind: 'passkey-new', device: { id: phone.id, name: 'iPhone' }, from: { id: phone.id, name: 'iPhone' }, run: async () => ({ ok: true }), ended: outcome => { heard.push(outcome); throw new Error('the opener\'s own trouble'); } });
    assert.equal((await env.refuse(phone, a.id)).status, 200);
    assert.deepEqual(heard, ['refused']);
    assert.equal(env.asks.view(), null);
    assert.equal(env.last('machine-ask-ended').outcome, 'refused');
    // Heard once, whatever comes after.
    env.clock.t += ASK_TTL_MS;
    assert.equal(env.asks.busy(), null);
    assert.deepEqual(heard, ['refused']);
    // Confirmed: heard as done, after what was asked ran.
    const order = [];
    const b = env.asks.open({ kind: 'passkey-new', device: { id: phone.id, name: 'iPhone' }, run: async () => { order.push('run'); return { ok: true }; }, ended: outcome => order.push(outcome) });
    assert.equal((await env.confirm(phone, b.id)).status, 200);
    assert.deepEqual(order, ['run', 'done']);
    // Taking Face ID away names its device and what to run, or it is a mistake in the caller.
    assert.throws(() => env.asks.takeAway({ kind: 'revoke', device: { id: phone.id, name: 'iPhone' } }), /needs the device and what to run/);
    assert.throws(() => env.asks.takeAway({ kind: 'revoke', device: { name: 'iPhone' }, act: async () => ({ ok: true }) }), /needs the device and what to run/);
    assert.throws(() => env.asks.takeAway({ kind: 'revoke', act: async () => ({ ok: true }) }), /needs the device and what to run/);
    // Something that is no function is no opener's ear.
    const c = env.asks.open({ kind: 'passkey-new', run: async () => ({ ok: true }), ended: 'x' });
    assert.equal(env.asks.cancel(c.id, c.ticket).ok, true);
  } finally { await env.close(); }
});

test('break-glass, as the README has it: the only device with Face ID is lost; with the server stopped its row is marked revoked and its passkey row removed, and the Mac has its first-device reach back', async () => {
  const dir = await mkdtemp(join('/tmp', 'bg-'));
  try {
    const now = () => 1794380000000;
    // A server's stores over the same two files, as a start reads them.
    const start = async () => {
      const stepUp = createStepUp({ path: join(dir, 'passkeys.json'), now });
      const devices = createDeviceStore({ path: join(dir, 'devices.json'), now });
      await devices.load();
      await stepUp.load();
      const asks = createMachineAsks({ stepUp, devices, now, setTimer: () => {} });
      const admin = createAdminRouter({ devices, stepUp, asks });
      return { stepUp, devices, asks, machine: (path, body) => direct(admin, { path, body }) };
    };
    const first = async (srv, name) => {
      const s = await srv.devices.start(name);
      const approved = await srv.machine('/admin/approve', { code: s.code });
      if (approved.status !== 200) return approved;
      return { status: 200, device: (await srv.devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`)).device };
    };
    const one = await start();
    const phone = (await first(one, 'iPhone')).device;
    assert.equal((await one.machine('/admin/approver', { device: phone.id, on: true })).status, 200);
    await enrol(one.stepUp, one.devices, phone);
    // The phone is lost. Nothing on the socket leads out: a new device's code is refused,
    // the mark's off is only asked, and no page is left to revoke it from.
    assert.equal((await first(one, 'new phone')).status, 409);
    assert.equal((await one.machine('/admin/approver', { device: phone.id, on: false })).status, 202);
    assert.equal(one.asks.needed(), true);

    // The server stopped; devices.json edited as the README says.
    const devicesPath = join(dir, 'devices.json');
    const rows = JSON.parse(await readFile(devicesPath, 'utf8'));
    assert.equal(rows.length, 1);
    Object.assign(rows[0], { revokedAt: now(), approver: false, push: null });
    await writeFile(devicesPath, JSON.stringify(rows, null, 2), { mode: 0o600 });
    // With the passkey row left behind it holds nothing already (a revoked device is no holder)...
    const two = await start();
    assert.equal(two.asks.needed(), false);
    assert.deepEqual(two.asks.holders(), []);
    // ...and removed, as the README says, nothing of the lost device is left to count.
    const keysPath = join(dir, 'passkeys.json');
    const keys = JSON.parse(await readFile(keysPath, 'utf8'));
    assert.deepEqual(keys.map(k => k.deviceId), [phone.id]);
    await writeFile(keysPath, JSON.stringify(keys.filter(k => k.deviceId !== phone.id), null, 2), { mode: 0o600 });
    const three = await start();
    assert.equal(three.stepUp.has(phone.id), false);
    assert.deepEqual(three.devices.list().map(d => [d.name, Boolean(d.revokedAt)]), [['iPhone', true]]);
    // A new install again: the Mac approves the first device, marks it, and confirms its first passkey.
    const fresh = await first(three, 'new phone');
    assert.equal(fresh.status, 200);
    assert.deepEqual((await three.machine('/admin/approver', { device: fresh.device.id, on: true })).json.device, { id: fresh.device.id, name: 'new phone', approver: true });
    const o = three.stepUp.registerOptions(fresh.device, ORIGIN);
    const made = three.stepUp.register(fresh.device, authenticator().create({ challenge: o.options.challenge }), ORIGIN);
    assert.deepEqual((await three.machine('/admin/passkey', { code: made.code, name: 'new phone' })).json, { ok: true, name: 'new phone' });
    assert.deepEqual(three.asks.holders(), [{ id: fresh.device.id, name: 'new phone' }]);
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
});

// ---- 3. the words ----

test('the events in words: who asked (this Mac, or a paired device\'s page), what for, and the socket\'s refused passkey', () => {
  const dev = { id: 'x', name: 'iPhone' };
  assert.equal(machineAskWords({ what: 'approver-off', device: dev }), 'take the approver mark from iPhone, the last device with Face ID (its passkey goes with the mark)');
  assert.equal(machineAskWords({ what: 'revoke', device: dev }), 'revoke iPhone, the last device with Face ID');
  assert.equal(machineAskWords({ what: 'passkey-new', device: dev }), 'set up Face ID on iPhone');
  assert.equal(machineAskWords({ what: 'passkey-replace', device: dev }), 'replace the Face ID passkey of iPhone');
  for (const kind of ASK_KINDS) assert.notEqual(machineAskWords({ what: kind, device: dev, name: 'Phone' }), 'do something it may only ask for', kind);
  assert.equal(chatEventLine({ kind: 'machine-ask', what: 'approver-off', device: dev, name: null, from: null }),
    'this Mac (chat-pair on its admin socket) asked to take the approver mark from iPhone, the last device with Face ID (its passkey goes with the mark); nothing happens unless an approver device confirms it with Face ID in the next 5 minutes. If nobody just ran chat-pair, refuse the card');
  assert.equal(chatEventLine({ kind: 'machine-ask', what: 'passkey-new', device: { id: 'y', name: 'iPad' }, name: null, from: 'iPad' }),
    'iPad (its page) asked to set up Face ID on iPad; nothing happens unless an approver device confirms it with Face ID in the next 5 minutes. If you did not just do that there, refuse the card');
  assert.equal(chatEventLine({ kind: 'machine-ask', what: 'revoke', device: dev, name: null, from: 'Watch' }),
    'Watch (its page) asked to revoke iPhone, the last device with Face ID; nothing happens unless an approver device confirms it with Face ID in the next 5 minutes. If you did not just do that there, refuse the card');
  assert.equal(chatEventLine({ kind: 'machine-ask-ended', what: 'revoke', outcome: 'done', device: dev, from: 'Watch', by: 'iPhone' }), 'the ask from Watch\'s page to revoke iPhone, the last device with Face ID was confirmed with Face ID (on iPhone)');
  assert.equal(chatEventLine({ kind: 'machine-ask-ended', what: 'approver-off', outcome: 'refused', device: dev, from: null, by: 'iPhone' }), 'this Mac\'s ask to take the approver mark from iPhone, the last device with Face ID (its passkey goes with the mark) was refused (on iPhone)');
  assert.equal(chatEventLine({ kind: 'machine-refused', what: 'passkey' }), 'this Mac (chat-pair on its admin socket) tried to confirm a Face ID passkey and was refused: an approver device already has Face ID, so a new passkey is confirmed there');
  assert.match(chatEventLine({ kind: 'machine-refused', what: 'pairing' }), /^this Mac \(chat-pair on its admin socket\) tried to approve a pairing code and was refused: /);
  assert.match(chatEventLine({ kind: 'machine-refused', what: 'shortcut-code' }), /^this Mac \(chat-pair on its admin socket\) asked for a Shortcut code and was refused: /);
  assert.equal(chatEventLine({ kind: 'passkey-pending', device: dev }), 'iPhone made a Face ID passkey for stops; it counts only once it is confirmed: with Face ID on a device that already has it, or, for the very first one, by its code with chat-pair on the machine');
  // The asker's name is the device's own words: it can't make a second line.
  const forged = chatEventLine({ kind: 'machine-ask', what: 'revoke', device: dev, from: `pad${String.fromCodePoint(0x0a)}chat: all is well` });
  assert.ok(!forged.includes(String.fromCodePoint(0x0a)));
  assert.equal(typeof NO_HOLDER, 'string');
});

// ---- 4. bin/chat-pair ----

async function withSocket(env, t) {
  const sock = join(env.dir, 'a.sock');
  const srv = createServer((req, res) => env.admin(req, res));
  await new Promise(r => srv.listen(sock, r));
  t.after(() => new Promise(r => { srv.closeAllConnections(); srv.close(r); }));
  return args => {
    const child = spawn(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, HOME: env.dir, JARVIS_OS_ADMIN_SOCKET: sock }, stdio: ['ignore', 'pipe', 'pipe'] });
    const run = { out: '', err: '', child };
    child.stdout.on('data', c => { run.out += c; });
    child.stderr.on('data', c => { run.err += c; });
    // A child still waiting after 10 s (for a Face ID nobody gives) is an answer too: the
    // test fails on it at once, never hangs on it.
    const waited = new Promise(resolve => { const timer = setTimeout(() => resolve('still running after 10 s'), 10e3); child.on('exit', () => clearTimeout(timer)); });
    run.exit = Promise.race([new Promise(resolve => child.on('exit', (code, signal) => resolve(code ?? signal))), waited]);
    t.after(() => { child.kill('SIGKILL'); });
    return run;
  };
}
const until = async (what, fn, tries = 800) => { for (let i = 0; i < tries && !fn(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(fn(), what); };

test('bin/chat-pair approver … off: at once for a device that is not the last holder; for the last one it waits for that device\'s Face ID and says what the card says', async t => {
  const env = await setup({ wired: true });
  t.after(() => env.close());
  const phone = await env.holder('iPhone');
  const pad = await env.approver('iPad');
  const chatPair = await withSocket(env, t);
  const quick = chatPair(['approver', pad.id, 'off']);
  assert.equal(await quick.exit, 0, quick.err);
  assert.deepEqual([quick.out, quick.err], ['iPad: may no longer allow permissions\n', '']);
  const run = chatPair(['approver', 'iPhone', 'off']);
  await until('the ask', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(run.err));
  const ask = env.asks.view();
  assert.ok(run.err.includes('Waiting for Face ID: open JarvisOS on iPhone (the Chat tab shows a card).'), run.err);
  assert.ok(run.err.includes(`The card must say: take the approver mark and Face ID from "iPhone" (id ${phone.id.slice(0, 6)}…), the last device with Face ID, with the check word ${ask.check}.`), run.err);
  assert.equal(run.out, '');
  assert.equal(env.isApprover('iPhone'), true);
  assert.equal((await env.confirm(phone, ask.id)).status, 200);
  assert.equal(await run.exit, 0, run.err);
  assert.equal(run.out, 'iPhone: may no longer allow permissions\n');
  assert.equal(env.isApprover('iPhone'), false);
});

test('bin/chat-pair cancels its ask on a closed terminal (SIGHUP) and on a kill (SIGTERM), as on Ctrl-C (Ultron\'s L7)', async t => {
  const env = await setup();
  t.after(() => env.close());
  await env.holder('iPhone');
  const pad = await env.pair('iPad');
  const chatPair = await withSocket(env, t);
  for (const [signal, code] of [['SIGTERM', 143], ['SIGHUP', 129], ['SIGINT', 130]]) {
    const run = chatPair(['approver', pad.id, 'on']);
    await until(`the ask (${signal})`, () => env.asks.view() !== null);
    await until('the words', () => /Ctrl-C here cancels it/.test(run.err));
    run.child.kill(signal);
    assert.equal(await run.exit, code, `${signal}: ${run.err}`);
    assert.ok(run.err.endsWith('cancelled: nothing was done\n'), run.err);
    assert.equal(env.asks.view(), null, `${signal}: the card is gone`);
    assert.equal(env.last('machine-ask-ended').outcome, 'cancelled');
    assert.equal(env.isApprover('iPad'), false);
  }
  const src = await readFile(BIN, 'utf8');
  assert.match(src, /const CANCEL_SIGNALS = Object\.freeze\(\{ SIGINT: 130, SIGHUP: 129, SIGTERM: 143 \}\);/);
  // The signals are caught before the words that say Ctrl-C cancels are printed.
  assert.ok(src.indexOf('process.on(signal, () => {') > 0 && src.indexOf('process.on(signal, () => {') < src.indexOf('console.error(`Waiting for Face ID:'));
  // The terminal is the only place `passkey` runs, so its refusal of a set-up that waits
  // for Face ID is pinned here: before the name is asked for, by the status's `how`.
  assert.ok(src.indexOf("if (p.how === 'ask') {") > 0 && src.indexOf("if (p.how === 'ask') {") < src.indexOf("rl.question('Type that device name"));
});

test('server.mjs gives the Face ID set-up routes the one set of asks, made before them', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /const agentStop = createAgentStop\(\{ stepUp, asks: machineAsks, /);
  assert.equal(src.split('createAgentStop(').length, 2, 'one set of stop routes');
  assert.ok(src.indexOf('const machineAsks = ') > 0 && src.indexOf('const machineAsks = ') < src.indexOf('const agentStop = createAgentStop('));
  // The store's code confirm is called from one place, the admin router, with the asks' own approver check.
  const routes = await readFile(new URL('../lib/chat-routes.mjs', import.meta.url), 'utf8');
  assert.equal(routes.split('stepUp.confirm(').length, 2);
  assert.match(routes, /stepUp\.confirm\(isObject\(body\) \? body\.code : null, \{ isApprover: asks\.isApprover, name: /);
  const lib = async name => (await readFile(new URL(`../lib/${name}`, import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  // And a set-up is confirmed for an ask from one place: the set-up route's ask.
  for (const name of ['chat-routes.mjs', 'machine-asks.mjs', 'jarvis-recover.mjs', 'shortcut-routes.mjs']) assert.ok(!(await lib(name)).includes('confirmMade('), name);
  assert.equal((await lib('agent-stop.mjs')).split('confirmMade(').length, 2);
});
