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
import { shortTmp } from './helpers/temp.mjs';
import { readFile, writeFile, mkdtemp, mkdir, chmod, rm, stat, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { authenticator, enrol, direct, HOST, ORIGIN, PAGE } from './helpers/passkey.mjs';
import { createStepUp, deviceEvent, passkeyStartLine, REGISTER_TTL_MS, REGISTER_ATTEMPTS, SOCKET_CONFIRM_REFUSED } from '../lib/stepup.mjs';
import { createMachineAsks, namedEndFrom, readNamedEnd, writeNamedEnd, ASK_TTL_MS, ASK_KINDS, ASK_WINDOW_MS, ASK_REFUSED_WAIT_MS, ASK_AFTER_NOTE_MS, ASKS_PER_NON_APPROVER, HELD_AFTER, NOTED_AFTER, NAMED_ENDS, NO_HOLDER, WITHDRAWN } from '../lib/machine-asks.mjs';
import { createAgentStop } from '../lib/agent-stop.mjs';
import { createChatRoutes, createAdminRouter, ADMIN_NO_ASKS } from '../lib/chat-routes.mjs';
import { chatEventLine, machineAskWords } from '../lib/chat-events.mjs';
import { createDeviceStore, PAIR_COOKIE_NAME, revokeUnwrittenWords, REVOKE_AGAIN_WORDS } from '../lib/chat-devices.mjs';

const LOGIN = 'owner@example.test';
const OWNER = { ...PAGE, 'tailscale-user-login': LOGIN };
const BIN = fileURLToPath(new URL('../../bin/chat-pair', import.meta.url));
const iso = t => new Date(t).toISOString();
const GONE = 'that ask is no longer waiting (answered, refused or timed out)';
// What a try hears for 30 s after a card was refused or taken back.
const HELD_TAIL = ago => `${Math.round(ago / 1000)} s ago, and nothing new is asked for 30 s after that, so one card is never swapped for another. Try again in ${Math.ceil((ASK_REFUSED_WAIT_MS - ago) / 1000)} s`;
const HELD = (how, ago) => `the last card ${how} ${HELD_TAIL(ago)}`;
// And for the first 30 s of a server's run.
const STARTED = ago => `the JarvisOS server restarted ${HELD_TAIL(ago)}`;
const BUSY = t => `another ask is waiting for Face ID until ${iso(t)}. If you did not start it, refuse it (an approver device's Chat tab shows its card); if you did, answer it there, or wait`;

// One chat server per test, wired as server.mjs wires it: the page routes with the Face
// ID set-up routes and the asks, and the chat's admin router, called with no socket in
// between (`env.machine`) or, for bin/chat-pair, behind a Unix socket of the test's own.
// `wired: true` also hands every device event to deviceEvent, so a passkey goes with its
// mark or its revoke.
async function setup({ wired = false, asks = true, justStarted = false, askOptions = {} } = {}) {
  const env = await makeChatEnv();
  const onEvent = e => env.events.push(e);
  const stepUp = createStepUp({ path: join(env.dir, 'passkeys.json'), now: env.now, onEvent });
  await stepUp.load();
  env.stepUp = stepUp;
  env.logs = [];
  // The asks as a server holds them that started ten minutes before the test's clock:
  // the wait and the note a start seeds are over. `justStarted` makes them at the
  // test's own time, as a restart does.
  if (!justStarted) env.clock.t -= ASK_AFTER_NOTE_MS;
  env.asks = createMachineAsks({ stepUp, devices: env.devices, now: env.now, onEvent, log: l => env.logs.push(l), setTimer: () => {}, ...askOptions });
  if (!justStarted) env.clock.t += ASK_AFTER_NOTE_MS;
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
    assert.deepEqual(view, { id: made.json.ask.id, kind: 'passkey-replace', check: made.json.ask.check, left: ASK_TTL_MS, device: 'iPhone', deviceId: phone.id.slice(0, 6), name: null, from: 'iPhone', holders: [{ id: phone.id, name: 'iPhone' }], after: null, named: null });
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
    env.clock.t += ASK_REFUSED_WAIT_MS;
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
    env.clock.t += ASK_REFUSED_WAIT_MS;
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
    env.clock.t += ASK_WINDOW_MS;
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
    // A cancel shuts the slot for 30 s too (board d047203e), said before Face ID as well.
    const held = await env.page('/api/stepup/register/options', watch.cookie);
    assert.deepEqual([held.status, held.json.error], [429, HELD('was cancelled at the Mac', 0)]);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.equal((await env.page('/api/stepup/register/options', watch.cookie)).status, 200, 'free again after the wait');
    // And free the moment an ask's 5 minutes are up, with nothing else having looked.
    assert.equal(env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => ({ ok: true }) }).ok, true);
    env.clock.t += ASK_TTL_MS;
    assert.equal((await env.page('/api/stepup/register/options', watch.cookie)).status, 200);
    assert.equal(env.asks.busy(), null);
  } finally { await env.close(); }
});

test('what changes while a passkey waits for its Face ID is seen: the mark gone or the device revoked takes the ask away at once (Ultron\'s 12-09 low); unheard, Face ID passes and nothing is confirmed', async () => {
  const env = await setup();
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.approver('iPad');
    // The mark goes and the passkey store never hears of it (this env hands no event on
    // here: a removal that lagged or failed): the ask still waits, and its confirm finds
    // the device no approver.
    const made = await env.setUp(pad, authenticator());
    await env.devices.setApprover(pad.id, false);
    assert.equal(env.asks.view()?.id, made.json.ask.id);
    const r = await env.confirm(phone, made.json.ask.id);
    assert.deepEqual([r.status, r.json.error], [409, 'Face ID passed, but it could not be done: that device is no longer a paired approver']);
    assert.equal(env.stepUp.has(pad.id), false);
    assert.equal(env.last('machine-ask-ended').outcome, 'failed');
    // The mark goes off, heard this time (as server.mjs wires it): the set-up is
    // forgotten and its ask goes with it, at once. It used to keep the card and the slot
    // until someone refused it or it timed out, then end "failed".
    await env.devices.setApprover(pad.id, true);
    await env.wire();
    const marked = await env.setUp(pad, authenticator());
    assert.equal(env.asks.view()?.id, marked.json.ask.id);
    await env.devices.setApprover(pad.id, false);
    await env.wire();
    assert.equal(env.asks.view(), null, 'the card went with the mark');
    assert.deepEqual(env.last('machine-ask-ended'), { kind: 'machine-ask-ended', what: 'passkey-new', outcome: 'withdrawn', device: { id: pad.id, name: 'iPad' }, name: null, from: 'iPad', by: null, error: WITHDRAWN });
    assert.equal(chatEventLine(env.last('machine-ask-ended')), 'the ask from iPad\'s page to set up Face ID on iPad was taken back: the device it was for is no longer a paired approver');
    assert.deepEqual(await env.stepStatus(phone), { passkey: true, pending: false, pendingUntil: null, pendingHow: null });
    const late = await env.confirm(phone, marked.json.ask.id);
    assert.deepEqual([late.status, late.json.error], [404, 'that card was taken back (iPad is no longer a paired approver)']);
    // The slot waits as after a refusal, so the card that went is not swapped for another;
    // the next card says what became of the last.
    await env.devices.setApprover(pad.id, true);
    const soon = await env.setUp(pad, authenticator());
    assert.deepEqual([soon.status, soon.json.error], [429, HELD('was taken back (iPad is no longer a paired approver)', 0)]);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    // A revoke does the same.
    const again = await env.setUp(pad, authenticator());
    assert.equal(again.status, 200, again.text);
    assert.deepEqual(env.asks.view().after, { outcome: 'withdrawn', by: 'iPad', ago: ASK_REFUSED_WAIT_MS });
    await env.devices.revoke(pad.id, 'the test');
    await env.wire();
    assert.equal(env.asks.view(), null, 'the card went with the device');
    assert.equal(env.last('machine-ask-ended').outcome, 'withdrawn');
    const gone = await env.confirm(phone, again.json.ask.id);
    assert.deepEqual([gone.status, gone.json.error], [404, 'that card was taken back (iPad is no longer a paired approver)']);
    assert.equal(env.stepUp.has(pad.id), false);
    assert.equal(env.stepUp.pendingInfo(), null);
    assert.equal(env.events.filter(e => e.kind === 'passkey-added').length, 1, 'only the phone\'s own');
    // Another device's revoke or mark takes nothing away: the set-up is not its own.
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const mac = await env.approver('Mac');
    const spare = await env.approver('Spare');
    const kept = await env.setUp(mac, authenticator());
    await env.devices.setApprover(spare.id, false);
    await env.devices.revoke(spare.id, 'the test');
    await env.wire();
    assert.equal(env.asks.view()?.id, kept.json.ask.id);
    assert.equal((await env.confirm(phone, kept.json.ask.id)).status, 200);
    assert.equal(env.stepUp.has(mac.id), true);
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
    assert.deepEqual(env.asks.view(), { id: r.json.ask.id, kind: 'approver-off', check: r.json.ask.check, left: ASK_TTL_MS, device: 'iPhone', deviceId: phone.id.slice(0, 6), name: null, from: null, holders: [{ id: phone.id, name: 'iPhone' }], after: null, named: null });
    // Refused there: the mark and the passkey stay.
    assert.equal((await env.refuse(phone, r.json.ask.id)).status, 200);
    assert.equal((await env.machine('/admin/ask', { id: r.json.ask.id, ticket: r.json.ticket })).json.state, 'refused');
    assert.equal(env.isApprover('iPhone'), true);
    // Asked again (no sooner than 30 s after the refusal) and confirmed with its own Face
    // ID: done, and the passkey goes with it. The terminal hears how the last card ended.
    const soon = await env.off(phone.id);
    assert.deepEqual([soon.status, soon.json.error], [429, HELD('was refused on iPhone', 0)]);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const again = await env.off(phone.id);
    assert.equal(again.status, 202);
    assert.deepEqual(again.json.ask.after, { outcome: 'refused', by: 'iPhone', ago: ASK_REFUSED_WAIT_MS });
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
    assert.deepEqual(Object.keys(r.json.ask).sort(), ['after', 'check', 'confirmOn', 'expiresAt', 'id', 'named']);
    assert.deepEqual([r.json.pending, r.json.device, r.json.ask.confirmOn, r.json.ask.after, r.json.ask.named], [true, { id: phone.id, name: 'iPhone' }, ['iPhone'], null, null]);
    assert.deepEqual(env.events.slice(before), [{ kind: 'machine-ask', what: 'revoke', device: { id: phone.id, name: 'iPhone' }, name: null, from: 'Watch' }]);
    assert.ok(env.logs.includes('chat: Watch asked to revoke iPhone, the last device with Face ID; it waits for Face ID there'));
    assert.deepEqual(env.active(), ['Watch', 'iPhone']);
    assert.equal((await env.get('/api/chat/status', phone.cookie)).status, 200, 'still paired');
    assert.deepEqual(env.asks.view(), { id: r.json.ask.id, kind: 'revoke', check: r.json.ask.check, left: ASK_TTL_MS, device: 'iPhone', deviceId: phone.id.slice(0, 6), name: null, from: 'Watch', holders: [{ id: phone.id, name: 'iPhone' }], after: null, named: null });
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

test('the last holder\'s revoke confirmed with Face ID whose write fails: the 507 and its words, not "could not be done"; revoked for the run, its passkey gone', async () => {
  // Ultron's 12-11 low on 91a71c3 (board 70cb9658): the store's 507 (lib/chat-devices.mjs,
  // revoke) came out of the Face ID path as a 409 saying it could not be done, though the
  // device was revoked for the run.
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const watch = await env.pair('Watch');
    const r = await env.revoke(watch, phone.id);
    assert.equal(r.status, 202, r.text);
    // The device list's file can no longer be replaced (a folder in its place), while the
    // passkeys file beside it still can.
    const devicesFile = join(env.dir, 'devices.json');
    await rm(devicesFile);
    await mkdir(devicesFile);
    const done = await env.confirm(phone, r.json.ask.id);
    assert.equal(done.status, 507, done.text);
    assert.equal(done.json.error, `Face ID passed: ${revokeUnwrittenWords({ code: 'EISDIR' })}`);
    assert.ok(!done.json.error.includes('could not be done'));
    // Revoked for the run: inactive, its cookie dead, its passkey gone with it (the device
    // event's wiring), marked unwritten in the list, and the event says so.
    assert.deepEqual(env.active(), ['Watch']);
    assert.equal((await env.get('/api/chat/status', phone.cookie)).status, 401);
    assert.equal(env.stepUp.has(phone.id), false);
    assert.equal(env.devices.list().find(d => d.id === phone.id).unwritten, true);
    assert.deepEqual(env.last('revoked'), { kind: 'revoked', device: { id: phone.id, name: 'iPhone' }, by: 'Watch, with Face ID on iPhone', unwritten: true });
    // The ask ended done, with the store's words: the log line and the late answer say so.
    const ended = env.last('machine-ask-ended');
    assert.deepEqual([ended.outcome, ended.by, ended.error], ['done', 'iPhone', revokeUnwrittenWords({ code: 'EISDIR' })]);
    assert.equal(chatEventLine(ended), `the ask from Watch's page to ${machineAskWords(ended)} was confirmed with Face ID (on iPhone): ${revokeUnwrittenWords({ code: 'EISDIR' })}`);
    assert.equal(env.asks.view(), null);
    // Revoke again from the page: the write is tried again at once (no holder is left to ask).
    await rm(devicesFile, { recursive: true });
    const again = await env.revoke(watch, phone.id);
    assert.deepEqual([again.status, again.json], [200, { ok: true }]);
    assert.equal(env.devices.list().find(d => d.id === phone.id).unwritten, false);
    assert.ok(JSON.parse(await readFile(devicesFile, 'utf8')).find(d => d.id === phone.id).revokedAt > 0);
  } finally { await env.close(); }
});

test('Revoke again on the last holder, from a list loaded before a restart: a 409, no ask opened, nothing revoked (board 55d78cd7)', async () => {
  // Ultron's 12-14 low on d2ed112: a held row's Revoke again on a page not reloaded since a
  // restart named a device the restart made active again. `?again=1` only tries a held
  // revoke's write, and a held device holds no passkey, so it never needs an ask either.
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const watch = await env.pair('Watch');
    const again = await env.call({ method: 'DELETE', path: `/api/devices/${phone.id}?again=1`, headers: { ...OWNER, cookie: watch.cookie } });
    assert.deepEqual([again.status, again.json], [409, { error: REVOKE_AGAIN_WORDS.paired }]);
    assert.equal(env.asks.view(), null, 'no ask opened');
    assert.deepEqual(env.active().sort(), ['Watch', 'iPhone']);
    assert.equal(env.stepUp.has(phone.id), true);
    // Without the mark it is the plain revoke, which asks for the last holder's Face ID.
    assert.equal((await env.revoke(watch, phone.id)).status, 202);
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
  const dir = await mkdtemp(join(shortTmp(), 'bg-'));
  try {
    let t = 1794380000000;
    const now = () => t;
    // A server's stores over the same two files, as a start reads them.
    const start = async () => {
      const stepUp = createStepUp({ path: join(dir, 'passkeys.json'), now });
      const devices = createDeviceStore({ path: join(dir, 'devices.json'), now });
      await devices.load();
      // As server.mjs reads them: a row counts only for a paired approver.
      const loaded = await stepUp.load({ isApprover: id => devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true), devicesRead: devices.wasRead() });
      const asks = createMachineAsks({ stepUp, devices, now, setTimer: () => {} });
      const admin = createAdminRouter({ devices, stepUp, asks });
      return { stepUp, devices, asks, loaded, machine: (path, body) => direct(admin, { path, body }) };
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
    // In a start's first 30 s nothing is asked at all (board 66782e2b); what needed no
    // ask above (the first device, its mark, its first passkey) was done all the same.
    const early = await one.machine('/admin/approver', { device: phone.id, on: false });
    assert.deepEqual([early.status, early.json.error], [429, STARTED(0)]);
    t += ASK_REFUSED_WAIT_MS;
    assert.equal((await one.machine('/admin/approver', { device: phone.id, on: false })).status, 202);
    assert.equal(one.asks.needed(), true);

    // The server stopped; devices.json edited as the README says.
    const devicesPath = join(dir, 'devices.json');
    const rows = JSON.parse(await readFile(devicesPath, 'utf8'));
    assert.equal(rows.length, 1);
    Object.assign(rows[0], { revokedAt: now(), approver: false, push: null });
    await writeFile(devicesPath, JSON.stringify(rows, null, 2), { mode: 0o600 });
    // The passkey row the edit left behind counts for nothing at the start, and the start
    // takes it out of the file itself (lib/stepup.mjs, load): the device list was read,
    // and it says the device is revoked.
    const keysPath = join(dir, 'passkeys.json');
    assert.deepEqual(JSON.parse(await readFile(keysPath, 'utf8')).map(k => k.deviceId), [phone.id]);
    const two = await start();
    assert.deepEqual(two.loaded, { count: 0, ignored: 1, kept: false, failed: null });
    assert.equal(two.asks.needed(), false);
    assert.deepEqual(two.asks.holders(), []);
    assert.deepEqual(JSON.parse(await readFile(keysPath, 'utf8')), []);
    // Removed by hand first, as the README also allows, the start finds nothing to do.
    const three = await start();
    assert.deepEqual(three.loaded, { count: 0, ignored: 0, kept: false, failed: null });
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
  assert.equal(chatEventLine({ kind: 'machine-ask-ended', what: 'passkey-replace', outcome: 'withdrawn', device: dev, from: 'iPhone', by: null, error: WITHDRAWN }), 'the ask from iPhone\'s page to replace the Face ID passkey of iPhone was taken back: the device it was for is no longer a paired approver');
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

// `before(req)` is awaited ahead of each answer: a test holds one back with it.
async function withSocket(env, t, before = null) {
  const sock = join(env.dir, 'a.sock');
  const srv = createServer(async (req, res) => { await before?.(req); return env.admin(req, res); });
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
  for (const [signal, code] of [['SIGTERM', 143], ['SIGHUP', 129], ['SIGQUIT', 131], ['SIGINT', 130]]) {
    const run = chatPair(['approver', pad.id, 'on']);
    await until(`the ask (${signal})`, () => env.asks.view() !== null);
    await until('the words', () => /Ctrl-C here cancels it/.test(run.err));
    run.child.kill(signal);
    assert.equal(await run.exit, code, `${signal}: ${run.err}`);
    assert.ok(run.err.endsWith('cancelled: nothing was done (a new ask can open in 30 s)\n'), run.err);
    assert.equal(env.asks.view(), null, `${signal}: the card is gone`);
    assert.equal(env.last('machine-ask-ended').outcome, 'cancelled');
    assert.equal(env.isApprover('iPad'), false);
    // Each cancelled ask counted toward this Mac's three in ten minutes.
    env.clock.t += ASK_WINDOW_MS;
  }
  const src = await readFile(BIN, 'utf8');
  assert.match(src, /const CANCEL_SIGNALS = Object\.freeze\(\{ SIGINT: 130, SIGHUP: 129, SIGTERM: 143, SIGQUIT: 131 \}\);/);
  // The signals are caught before the call that may open an ask goes out (the test
  // after this one holds that call's answer back), so before the words that say Ctrl-C
  // cancels as well. Both calls that can open an ask go through `opening`.
  assert.ok(src.indexOf('  catchSignals();\n  const r = await call(method, path, body)') > 0);
  assert.equal(src.split('await opening(').length, 3);
  assert.match(src, /await opening\('POST', '\/admin\/shortcut\/code', /);
  assert.match(src, /await opening\('POST', '\/admin\/approver', /);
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

// ---- 5. a card is never swapped for another (Ultron's 12-09 M1), and his lows on the asks ----

test('the swap as found: a cookie refuses the real card and asks for a passkey of its own; nothing opens for 30 s, and the card that then comes says who refused the last one', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    // An approver with no passkey: its cookie is what the other program holds.
    const mac = await env.approver('Mac');
    const pad = await env.pair('iPad');
    const spare = await env.pair('Spare');
    const cardOn = async dev => (await env.get('/api/chat/status', dev.cookie)).json.machineAsk;
    // The owner's own ask, from the terminal; the phone shows its card.
    const real = (await env.machine('/admin/approver', { device: pad.id, on: true })).json;
    assert.equal((await cardOn(phone)).id, real.ask.id);
    // The cookie refuses it (that takes no Face ID) and at once starts a set-up of its own.
    assert.equal((await env.refuse(mac, real.ask.id)).status, 200);
    const forged = authenticator();
    const now = await env.setUp(mac, forged);
    assert.deepEqual([now.status, now.json.error], [429, HELD('was refused on Mac', 0)]);
    assert.equal(env.stepUp.pendingInfo(), null, 'said before the device made a passkey: no set-up waits');
    assert.equal(await cardOn(phone), null, 'no card took the place of the refused one');
    // Nothing else that asks gets through either: the socket, or a page's revoke of the last holder.
    const again = await env.machine('/admin/approver', { device: pad.id, on: true });
    assert.deepEqual([again.status, again.json.error], [429, HELD('was refused on Mac', 0)]);
    const off = await env.off(phone.id);
    assert.deepEqual([off.status, off.json.error], [429, HELD('was refused on Mac', 0)]);
    const rev = await env.revoke(mac, phone.id);
    assert.deepEqual([rev.status, rev.json.error], [429, HELD('was refused on Mac', 0)]);
    assert.deepEqual(env.active(), ['Mac', 'Spare', 'iPad', 'iPhone']);
    // What needs no ask is done as ever: a device that is not the last holder is revoked at once.
    assert.equal((await env.revoke(phone, spare.id)).status, 200);
    // Still shut a moment before the 30 s are over, with the time left said.
    env.clock.t += ASK_REFUSED_WAIT_MS - 1;
    const almost = await env.setUp(mac, forged);
    assert.deepEqual([almost.status, almost.json.error], [429, HELD('was refused on Mac', ASK_REFUSED_WAIT_MS - 1)]);
    assert.match(almost.json.error, /refused on Mac 30 s ago, .* Try again in 1 s$/);
    assert.equal(env.events.filter(e => e.kind === 'machine-ask').length, 1, 'only the owner\'s own ask was ever opened');
    // Then it opens, and its card says on every device how the last one ended, for as long as it shows.
    env.clock.t += 1;
    const made = await env.setUp(mac, forged);
    assert.equal(made.status, 200, made.text);
    for (const dev of [phone, pad, mac]) {
      const card = await cardOn(dev);
      assert.deepEqual([card.id, card.kind, card.from, card.after], [made.json.ask.id, 'passkey-new', 'Mac', { outcome: 'refused', by: 'Mac', ago: ASK_REFUSED_WAIT_MS }], dev.id);
    }
    env.clock.t += 4e3;
    assert.deepEqual((await cardOn(phone)).after, { outcome: 'refused', by: 'Mac', ago: ASK_REFUSED_WAIT_MS + 4e3 });
    // The owner refuses it on the phone: the forged passkey never counts, and the wait starts again.
    assert.equal((await env.refuse(phone, made.json.ask.id)).status, 200);
    assert.equal(env.stepUp.has(mac.id), false);
    const third = await env.setUp(mac, forged);
    assert.deepEqual([third.status, third.json.error], [429, HELD('was refused on iPhone', 0)]);
    // His own ask again, once the wait is over: the terminal's answer carries the note too.
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const mine = await env.machine('/admin/approver', { device: pad.id, on: true });
    assert.equal(mine.status, 202, JSON.stringify(mine.json));
    assert.deepEqual(mine.json.ask.after, { outcome: 'refused', by: 'iPhone', ago: ASK_REFUSED_WAIT_MS });
    assert.equal((await env.confirm(phone, mine.json.ask.id)).status, 200);
    assert.equal(env.isApprover('iPad'), true);
  } finally { await env.close(); }
});

test('a cancel shuts the slot for 30 s as a refusal does, and the next card says it (board d047203e); a timeout leaves its note and no wait; the note lasts ten minutes', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.pair('iPad');
    const open = () => env.machine('/admin/approver', { device: pad.id, on: true });
    assert.deepEqual([ASK_REFUSED_WAIT_MS, ASK_AFTER_NOTE_MS], [30e3, 600e3]);
    assert.deepEqual([HELD_AFTER, NOTED_AFTER], [['refused', 'withdrawn', 'cancelled', 'restarted'], ['refused', 'withdrawn', 'cancelled', 'restarted', 'expired']]);
    // Cancelled: by its own caller, or by whatever signalled the caller. bin/chat-pair
    // cancels its ask on a signal, and any process of this user may send one, so without
    // the wait such a process ends the real card and opens its own in the same moment,
    // with no cookie at all.
    const one = await open();
    assert.equal(one.json.ask.after, null);
    assert.equal((await env.machine('/admin/ask/cancel', { id: one.json.ask.id, ticket: one.json.ticket })).status, 200);
    const soon = await open();
    assert.deepEqual([soon.status, soon.json.error], [429, HELD('was cancelled at the Mac', 0)]);
    assert.deepEqual(env.asks.busy().held, { outcome: 'cancelled', by: null, ago: 0 });
    // Every way to open an ask hears it: another kind from the socket, a page's set-up.
    assert.deepEqual(env.asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => ({ ok: true }) }).error, HELD('was cancelled at the Mac', 0));
    const mac = await env.approver('Mac');
    const made = await env.setUp(mac, authenticator());
    assert.deepEqual([made.status, made.json.error], [429, HELD('was cancelled at the Mac', 0)]);
    assert.equal(env.asks.view(), null);
    env.clock.t += ASK_REFUSED_WAIT_MS - 1;
    assert.deepEqual((await open()).json.error, HELD('was cancelled at the Mac', ASK_REFUSED_WAIT_MS - 1));
    env.clock.t += 1;
    const two = await open();
    assert.equal(two.status, 202, two.text);
    assert.deepEqual(two.json.ask.after, { outcome: 'cancelled', by: null, ago: ASK_REFUSED_WAIT_MS });
    assert.deepEqual(env.asks.view().after, { outcome: 'cancelled', by: null, ago: ASK_REFUSED_WAIT_MS });
    // Timed out unanswered: nothing brings that about in less than 5 minutes, so no wait.
    // The next card says it, counted from when the time ran out, not from when that was noticed.
    env.clock.t += ASK_TTL_MS + 7e3;
    assert.equal(env.asks.busy(), null);
    const three = await open();
    assert.equal(three.status, 202, 'at once after a timeout');
    assert.deepEqual(three.json.ask.after, { outcome: 'expired', by: null, ago: 7e3 });
    assert.deepEqual(env.asks.view().after, { outcome: 'expired', by: null, ago: 7e3 });
    assert.equal(env.last('machine-ask-ended').outcome, 'expired');
    // Confirmed with Face ID.
    assert.equal((await env.confirm(phone, three.json.ask.id)).status, 200);
    env.clock.t += ASK_WINDOW_MS;
    const watch = await env.pair('Watch');
    const four = await env.machine('/admin/approver', { device: watch.id, on: true });
    assert.equal(four.status, 202, 'at once after a confirm');
    // Refused: shut for 30 s, and every ask opened within ten minutes of the refusal says so.
    assert.equal((await env.refuse(phone, four.json.ask.id)).status, 200);
    const refusedAt = env.clock.t;
    assert.equal((await env.machine('/admin/approver', { device: watch.id, on: true })).status, 429);
    assert.equal(env.asks.busy().status, 429);
    assert.deepEqual(env.asks.busy().held, { outcome: 'refused', by: 'iPhone', ago: 0 });
    env.clock.t = refusedAt + ASK_AFTER_NOTE_MS - 1;
    assert.equal(env.asks.busy(), null);
    const five = await env.machine('/admin/approver', { device: watch.id, on: true });
    assert.deepEqual(five.json.ask.after, { outcome: 'refused', by: 'iPhone', ago: ASK_AFTER_NOTE_MS - 1 });
    // Its own end is the last one now: ten minutes after that, to the millisecond, the next ask says nothing.
    assert.equal((await env.refuse(phone, five.json.ask.id)).status, 200);
    env.clock.t += ASK_AFTER_NOTE_MS;
    const six = await env.machine('/admin/approver', { device: watch.id, on: true });
    assert.equal(six.status, 202);
    assert.equal(six.json.ask.after, null, 'ten minutes on, the next ask says nothing of it');
    assert.equal(env.asks.view().after, null);
  } finally { await env.close(); }
});

test('an ask Face ID answered leaves no wait and no note of its own, done or failed: `after` speaks only of the card just before (the last refusal is said apart, below)', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.pair('iPad');
    const open = () => env.machine('/admin/approver', { device: pad.id, on: true });
    // A refused card, then the next one confirmed: the card after that has no refusal before it.
    const a = await open();
    assert.equal((await env.refuse(phone, a.json.ask.id)).status, 200);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const b = await open();
    assert.deepEqual(b.json.ask.after, { outcome: 'refused', by: 'iPhone', ago: ASK_REFUSED_WAIT_MS });
    assert.equal((await env.confirm(phone, b.json.ask.id)).status, 200);
    assert.equal(env.asks.busy(), null, 'no wait after a confirm');
    const watch = await env.pair('Watch');
    const c = await env.machine('/admin/approver', { device: watch.id, on: true });
    assert.equal(c.status, 202, c.text);
    assert.equal(c.json.ask.after, null, 'the refusal 30 s ago was not the last card');
    assert.deepEqual(c.json.ask.named, { outcome: 'refused', by: 'iPhone', ago: ASK_REFUSED_WAIT_MS }, 'and is said apart, so the confirmed card did not clear it');
    assert.equal(env.asks.view().after, null);
    // Face ID passed and it could not be done: the same.
    assert.equal((await env.refuse(phone, c.json.ask.id)).status, 200);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const failing = env.asks.open({ kind: 'revoke', device: { id: phone.id, name: 'iPhone' }, from: { id: phone.id, name: 'iPhone' }, run: async () => ({ ok: false, status: 409, error: 'not now' }) });
    assert.deepEqual(failing.after, { outcome: 'refused', by: 'iPhone', ago: ASK_REFUSED_WAIT_MS });
    const failed = await env.confirm(phone, failing.id);
    assert.deepEqual([failed.status, failed.json.error], [409, 'Face ID passed, but it could not be done: not now']);
    assert.equal(env.asks.busy(), null, 'no wait after a failure');
    const d = env.asks.open({ kind: 'revoke', device: { id: phone.id, name: 'iPhone' }, from: { id: phone.id, name: 'iPhone' }, run: async () => ({ ok: true }) });
    assert.equal(d.ok, true);
    assert.equal(d.after, null);
    // A late answer to the card that ended last hears how it ended; one to an older card, or to none, the plain words.
    const late = await env.refuse(phone, failing.id);
    assert.deepEqual([late.status, late.json.error], [404, 'that card was confirmed on iPhone, but it could not be done']);
    assert.equal((await env.confirm(phone, d.id)).status, 200);
    const again = await env.refuse(phone, d.id);
    assert.deepEqual([again.status, again.json.error], [404, 'that card was already confirmed on iPhone']);
    const older = await env.confirm(phone, failing.id);
    assert.deepEqual([older.status, older.json.error], [404, GONE], 'two cards ago');
    const unknown = await env.refuse(phone, '0123456789abcdef');
    assert.deepEqual([unknown.status, unknown.json.error], [404, GONE]);
  } finally { await env.close(); }
});

test('a start begins as after a refusal: nothing is asked for 30 s, the first card says the server restarted, and what needs no ask is done as ever (Ultron\'s 12-09 low)', async () => {
  const env = await setup({ wired: true, justStarted: true });
  try {
    const startedAt = env.clock.t;
    // With no holder nothing is asked, so nothing waits: the first passkey is set up and
    // confirmed by the Mac's code in the start's first moment (the break-glass way back in).
    const phone = await env.approver('iPhone');
    const auth = authenticator();
    const first = await env.setUp(phone, auth);
    assert.deepEqual([first.status, Object.keys(first.json).sort()], [200, ['code', 'expiresAt']], first.text);
    assert.equal((await env.machine('/admin/passkey', { code: first.json.code, name: 'iPhone' })).status, 200);
    phone.auth = auth;
    assert.deepEqual(env.asks.holders(), [{ id: phone.id, name: 'iPhone' }]);
    // A holder exists now, so the next approver's mark is only asked: held.
    const pad = await env.pair('iPad');
    const mark = await env.machine('/admin/approver', { device: pad.id, on: true });
    assert.deepEqual([mark.status, mark.json.error], [429, STARTED(0)]);
    assert.deepEqual(env.asks.busy().held, { outcome: 'restarted', by: null, ago: 0 });
    // A page's set-up hears it at its first step, before the device makes a passkey.
    const mac = await env.approver('Mac');
    const made = await env.setUp(mac, authenticator());
    assert.deepEqual([made.status, made.json.error], [429, STARTED(0)]);
    assert.equal(env.stepUp.pendingInfo(), null);
    // The last holder's off, and its revoke from a page: asked, so held.
    const off = await env.off(phone.id);
    assert.deepEqual([off.status, off.json.error], [429, STARTED(0)]);
    const rev = await env.revoke(mac, phone.id);
    assert.deepEqual([rev.status, rev.json.error], [429, STARTED(0)]);
    assert.equal(env.asks.view(), null);
    assert.ok(!env.events.some(e => e.kind === 'machine-ask'), 'nothing opened, nothing alerted');
    // What is done with no ask is not held: a device that is not the last holder is revoked.
    assert.equal((await env.revoke(phone, mac.id)).status, 200);
    assert.deepEqual(env.active(), ['iPad', 'iPhone']);
    // No card ended, so a late answer to any id hears the plain words.
    const none = await env.refuse(phone, '0123456789abcdef');
    assert.deepEqual([none.status, none.json.error], [404, GONE]);
    // To the millisecond.
    env.clock.t = startedAt + ASK_REFUSED_WAIT_MS - 1;
    assert.deepEqual((await env.machine('/admin/approver', { device: pad.id, on: true })).json.error, STARTED(ASK_REFUSED_WAIT_MS - 1));
    env.clock.t = startedAt + ASK_REFUSED_WAIT_MS;
    const asked = await env.machine('/admin/approver', { device: pad.id, on: true });
    assert.equal(asked.status, 202, asked.text);
    assert.deepEqual(asked.json.ask.after, { outcome: 'restarted', by: null, ago: ASK_REFUSED_WAIT_MS });
    env.clock.t += 9e3;
    assert.deepEqual((await env.get('/api/chat/status', phone.cookie)).json.machineAsk.after, { outcome: 'restarted', by: null, ago: ASK_REFUSED_WAIT_MS + 9e3 });
    // Once a card has ended since the start, the next one speaks of that card.
    assert.equal((await env.refuse(phone, asked.json.ask.id)).status, 200);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.deepEqual((await env.machine('/admin/approver', { device: pad.id, on: true })).json.ask.after, { outcome: 'refused', by: 'iPhone', ago: ASK_REFUSED_WAIT_MS });
  } finally { await env.close(); }
});

test('the first card says the server restarted for ten minutes after a start, and then no longer', async () => {
  for (const [later, after] of [[ASK_AFTER_NOTE_MS - 1, { outcome: 'restarted', by: null, ago: ASK_AFTER_NOTE_MS - 1 }], [ASK_AFTER_NOTE_MS, null]]) {
    const env = await setup({ justStarted: true });
    try {
      await env.holder('iPhone');
      const pad = await env.pair('iPad');
      env.clock.t += later;
      const asked = await env.machine('/admin/approver', { device: pad.id, on: true });
      assert.equal(asked.status, 202, asked.text);
      assert.deepEqual(asked.json.ask.after, after, String(later));
      assert.deepEqual(env.asks.view().after, after, String(later));
    } finally { await env.close(); }
  }
});

test('a paired device that is no approver opens one ask in ten minutes, so it can\'t hold the slot or use up what the others may ask (Ultron\'s 12-09 low)', async () => {
  const env = await setup({ wired: true });
  try {
    const phone = await env.holder('iPhone');
    const watch = await env.pair('Watch');
    assert.equal(ASKS_PER_NON_APPROVER, 1);
    // Its one kind of ask: the revoke of the last holder.
    const first = await env.revoke(watch, phone.id);
    assert.equal(first.status, 202, first.text);
    assert.equal((await env.refuse(phone, first.json.ask.id)).status, 200);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const second = await env.revoke(watch, phone.id);
    assert.deepEqual([second.status, second.json.error], [429, 'Watch asked for Face ID once in 10 minutes, all one device may; wait a little, or ask from an approver device']);
    assert.equal(env.asks.view(), null, 'the slot is free for the others');
    assert.deepEqual(env.active(), ['Watch', 'iPhone']);
    // The others are not held up by it: this Mac asks, and an approver's page does.
    const pad = await env.approver('iPad');
    const mark = await env.machine('/admin/approver', { device: watch.id, on: true });
    assert.equal(mark.status, 202);
    assert.equal((await env.machine('/admin/ask/cancel', { id: mark.json.ask.id, ticket: mark.json.ticket })).status, 200);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    for (let i = 0; i < 3; i++) {
      const made = await env.setUp(pad, authenticator());
      assert.equal(made.status, 200, `an approver's page, ${i + 1}: ${made.text}`);
      assert.equal((await env.refuse(phone, made.json.ask.id)).status, 200);
      env.clock.t += ASK_REFUSED_WAIT_MS;
    }
    const fourth = await env.setUp(pad, authenticator());
    assert.deepEqual([fourth.status, fourth.json.error], [429, 'iPad asked for Face ID 3 times in 10 minutes, all one device may; wait a little']);
    assert.equal(env.stepUp.pendingInfo(), null, 'the made passkey whose ask could not open is dropped');
    // Ten minutes after its own ask the device may ask again; marked an approver, it has an approver's share.
    env.clock.t += ASK_WINDOW_MS;
    assert.equal((await env.revoke(watch, phone.id)).status, 202);
    assert.equal((await env.refuse(phone, env.asks.view().id)).status, 200);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    await env.devices.setApprover(watch.id, true);
    assert.equal((await env.revoke(watch, phone.id)).status, 202);
  } finally { await env.close(); }
});

// A store of its own in a folder the test can make unwritable.
async function bareStore() {
  const dir = await mkdtemp(join(shortTmp(), 'pk-'));
  const folder = join(dir, 'keys');
  await mkdir(folder);
  const path = join(folder, 'passkeys.json');
  const clock = { t: 1794380000000 };
  const events = [];
  const make = () => createStepUp({ path, now: () => clock.t, onEvent: e => events.push(e) });
  const setUp = (stepUp, dev, auth) => {
    const o = stepUp.registerOptions(dev, ORIGIN);
    assert.equal(o.ok, true, o.error);
    return stepUp.register(dev, auth.create({ challenge: o.options.challenge }), ORIGIN);
  };
  // Whether a passkey answers for a device now.
  const answers = async (stepUp, dev, auth) => {
    const c = stepUp.challenge(dev.id, 'test:1', ORIGIN);
    if (!c.ok) return c.error;
    const v = await stepUp.verifyAssertion(dev.id, 'test:1', auth.get({ challenge: c.publicKey.challenge }), ORIGIN);
    return v.ok ? true : v.error;
  };
  const onFile = async () => JSON.parse(await readFile(path, 'utf8')).map(r => r.deviceId);
  const lock = on => chmod(folder, on ? 0o500 : 0o700);
  const close = async () => { await lock(false); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); };
  return { path, clock, events, make, setUp, answers, onFile, lock, close };
}
const PHONE = { id: '1111aaaa2222bbbb', name: 'iPhone' };
const PAD = { id: '3333cccc4444dddd', name: 'iPad' };
const WATCH = { id: '5555eeee6666ffff', name: 'Watch' };

test('a passkey counts only once it is on disk: a write that fails leaves nothing changed, for the Mac\'s code and for an ask\'s confirm (Ultron\'s 12-09 low)', async () => {
  const s = await bareStore();
  try {
    const stepUp = s.make();
    await stepUp.load();
    const isApprover = () => true;
    const added = () => s.events.filter(e => e.kind === 'passkey-added').length;
    // The first passkey, by its code, with the folder unwritable: the write throws.
    const a1 = authenticator();
    const first = s.setUp(stepUp, PHONE, a1);
    await s.lock(true);
    await assert.rejects(stepUp.confirm(first.code, { name: 'iPhone', isApprover }), { code: 'EACCES' });
    assert.equal(stepUp.has(PHONE.id), false, 'it does not count in memory either');
    assert.equal(added(), 0);
    assert.equal(stepUp.pendingHow(PHONE.id), 'code', 'the set-up still waits: the code can be tried again');
    await s.lock(false);
    assert.deepEqual(await stepUp.confirm(first.code, { name: 'iPhone', isApprover }), { ok: true, name: 'iPhone' });
    assert.equal(stepUp.has(PHONE.id), true);
    assert.deepEqual(await s.onFile(), [PHONE.id]);
    assert.equal(added(), 1);
    assert.equal(stepUp.pendingInfo(), null);
    // A replacement, confirmed for an ask, with the write failing: the old passkey goes on
    // answering and the new one answers for nothing.
    const a2 = authenticator();
    const second = s.setUp(stepUp, PHONE, a2);
    assert.equal(second.replaces, true);
    assert.equal(stepUp.handOver(second.reg, s.clock.t + ASK_TTL_MS), true);
    await s.lock(true);
    await assert.rejects(stepUp.confirmMade(second.reg, { by: 'Face ID on iPhone', isApprover }), { code: 'EACCES' });
    await s.lock(false);
    assert.equal(added(), 1);
    assert.equal(await s.answers(stepUp, PHONE, a1), true, 'the old passkey still counts');
    assert.equal(await s.answers(stepUp, PHONE, a2), 'that passkey is not this device\'s');
    // Its ask ends "failed" and drops the set-up (lib/agent-stop.mjs, `ended`); a new one goes through.
    assert.equal(stepUp.abandon(second.reg), true);
    const third = s.setUp(stepUp, PHONE, a2);
    assert.deepEqual(await stepUp.confirmMade(third.reg, { by: 'Face ID on iPhone', isApprover }), { ok: true, name: 'iPhone' });
    assert.equal(await s.answers(stepUp, PHONE, a2), true);
    assert.equal(await s.answers(stepUp, PHONE, a1), 'that passkey is not this device\'s');
    assert.deepEqual(await s.onFile(), [PHONE.id]);
    // A second device's first passkey beside it: a failed write adds no row in memory.
    const a3 = authenticator();
    const pad = s.setUp(stepUp, PAD, a3);
    await s.lock(true);
    await assert.rejects(stepUp.confirmMade(pad.reg, { by: 'Face ID on iPhone', isApprover }), { code: 'EACCES' });
    await s.lock(false);
    assert.equal(stepUp.has(PAD.id), false);
    assert.deepEqual(await s.onFile(), [PHONE.id]);
  } finally { await s.close(); }
});

test('a passkey row counts only for a paired approver as the file is read, and is taken out of the file only on a device list that was read (Ultron\'s 12-09 low)', async () => {
  const s = await bareStore();
  try {
    // Three confirmed passkeys on file.
    const seed = s.make();
    await seed.load();
    const auths = {};
    for (const dev of [PHONE, PAD, WATCH]) {
      auths[dev.id] = authenticator();
      const made = s.setUp(seed, dev, auths[dev.id]);
      const how = dev === PHONE ? seed.confirm(made.code, { name: dev.name, isApprover: () => true }) : seed.confirmMade(made.reg, { by: 'Face ID on iPhone', isApprover: () => true });
      assert.equal((await how).ok, true, dev.name);
    }
    assert.deepEqual(await s.onFile(), [PHONE.id, PAD.id, WATCH.id]);
    const whole = await readFile(s.path, 'utf8');

    // A start whose device list could not be read: every device looks unpaired. No row
    // counts, and none leaves the file, at the load or at a later save.
    const blind = s.make();
    assert.deepEqual(await blind.load({ isApprover: () => false, devicesRead: false }), { count: 0, ignored: 3, kept: true, failed: null });
    assert.deepEqual([PHONE, PAD, WATCH].map(d => blind.has(d.id)), [false, false, false]);
    assert.equal(await readFile(s.path, 'utf8'), whole, 'the file is as it was');
    const NEW = { id: '7777aaaa8888bbbb', name: 'new phone' };
    const fresh = s.setUp(blind, NEW, authenticator());
    assert.equal((await blind.confirm(fresh.code, { name: 'new phone', isApprover: id => id === NEW.id })).ok, true);
    assert.deepEqual(await s.onFile(), [NEW.id, PHONE.id, PAD.id, WATCH.id], 'a save writes the set-aside rows back');
    assert.equal(await blind.forget(NEW.id), 1);
    assert.deepEqual(await s.onFile(), [PHONE.id, PAD.id, WATCH.id]);
    // The same store reading again, the devices readable now: what it had set aside is
    // judged afresh, not carried along.
    assert.deepEqual(await blind.load({ isApprover: id => id === PHONE.id || id === PAD.id || id === WATCH.id, devicesRead: true }), { count: 3, ignored: 0, kept: false, failed: null });
    assert.equal(await blind.forget(WATCH.id), 1);
    assert.deepEqual(await s.onFile(), [PHONE.id, PAD.id], 'nothing set aside is written back');
    await writeFile(s.path, whole, { mode: 0o600 });
    // Not saying whether the list was read is taken as "not read".
    const unsaid = s.make();
    assert.deepEqual(await unsaid.load({ isApprover: () => false }), { count: 0, ignored: 3, kept: true, failed: null });
    // And only a plain `true` says it was.
    for (const vague of [null, 'yes', 1]) assert.deepEqual(await s.make().load({ isApprover: () => false, devicesRead: vague }), { count: 0, ignored: 3, kept: true, failed: null }, String(vague));
    assert.equal(await readFile(s.path, 'utf8'), whole);

    // A start that read the devices: the pad's mark is gone and the watch is revoked.
    // Their rows count for nothing and are taken out of the file there and then.
    const marks = new Set([PHONE.id]);
    const isApprover = id => marks.has(id);
    const one = s.make();
    // First with the file's folder unwritable: ignored all the same, and said.
    await s.lock(true);
    assert.deepEqual(await one.load({ isApprover, devicesRead: true }), { count: 1, ignored: 2, kept: false, failed: 'EACCES' });
    await s.lock(false);
    assert.deepEqual([PHONE, PAD, WATCH].map(d => one.has(d.id)), [true, false, false]);
    assert.deepEqual(await s.onFile(), [PHONE.id, PAD.id, WATCH.id]);
    const two = s.make();
    assert.deepEqual(await two.load({ isApprover, devicesRead: true }), { count: 1, ignored: 2, kept: false, failed: null });
    assert.deepEqual(await s.onFile(), [PHONE.id]);
    assert.equal(await s.answers(two, PHONE, auths[PHONE.id]), true);
    assert.equal(await s.answers(two, PAD, auths[PAD.id]), 'set up Face ID on this device first');
    // The pad's mark comes back, and the server starts again: its old passkey is gone for good.
    marks.add(PAD.id);
    const three = s.make();
    assert.deepEqual(await three.load({ isApprover, devicesRead: true }), { count: 1, ignored: 0, kept: false, failed: null });
    assert.equal(three.has(PAD.id), false);
    assert.equal(await s.answers(three, PAD, auths[PAD.id]), 'set up Face ID on this device first');
    // With no approver check at all every row counts, as it always did.
    await writeFile(s.path, whole, { mode: 0o600 });
    const plain = s.make();
    assert.deepEqual(await plain.load(), { count: 3, ignored: 0, kept: false, failed: null });
    assert.equal(plain.has(WATCH.id), true);

    // The start's line: counts only.
    assert.equal(passkeyStartLine({ count: 1, ignored: 0, kept: false, failed: null }), 'stop: 1 Face ID passkey on file for stops');
    assert.equal(passkeyStartLine({ count: 2, ignored: 0, kept: false, failed: null }), 'stop: 2 Face ID passkeys on file for stops');
    assert.equal(passkeyStartLine({ count: 1, ignored: 2, kept: false, failed: null }), 'stop: 1 Face ID passkey on file for stops; 2 rows more for a device that is no longer a paired approver were taken out of the file');
    assert.equal(passkeyStartLine({ count: 0, ignored: 1, kept: false, failed: 'EACCES' }), 'stop: 0 Face ID passkeys on file for stops; 1 row more for a device that is no longer a paired approver counts for nothing, and could not be taken out of the file (EACCES): the next save or start tries again');
    assert.equal(passkeyStartLine({ count: 0, ignored: 3, kept: true, failed: null }), 'stop: 0 Face ID passkeys on file for stops; 3 rows more on file count for nothing and stay there, because the device list could not be read');
    assert.equal(passkeyStartLine({ count: 0, ignored: 1, kept: true, failed: null }), 'stop: 0 Face ID passkeys on file for stops; 1 row more on file counts for nothing and stays there, because the device list could not be read');
  } finally { await s.close(); }
});

test('the low as found: a mark goes off and the passkey\'s removal never reaches the file; the mark comes back across two starts and the old passkey holds nothing', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'pk-'));
  try {
    const now = () => 1794380000000;
    const devicesPath = join(dir, 'devices.json'), keysPath = join(dir, 'passkeys.json');
    // A start as server.mjs does it; `wired` is whether a device event reaches the passkey store.
    const start = async ({ wired = true } = {}) => {
      const stepUp = createStepUp({ path: keysPath, now });
      const devices = createDeviceStore({ path: devicesPath, now, onEvent: e => (wired ? deviceEvent(stepUp, e) : null) });
      await devices.load();
      const loaded = await stepUp.load({ isApprover: id => devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true), devicesRead: devices.wasRead() });
      const asks = createMachineAsks({ stepUp, devices, now, setTimer: () => {} });
      return { stepUp, devices, asks, loaded };
    };
    const pair = async (srv, name) => {
      const p = await srv.devices.start(name);
      await srv.devices.approve(p.code);
      const d = (await srv.devices.status(`${PAIR_COOKIE_NAME}=${p.pairToken}`)).device;
      await srv.devices.setApprover(d.id, true);
      return d;
    };
    // Nothing on file yet: no list was read, and there is nothing to keep or drop.
    const one = await start({ wired: false });
    assert.equal(one.devices.wasRead(), false);
    assert.deepEqual(one.loaded, { count: 0, ignored: 0, kept: false, failed: null });
    const phone = await pair(one, 'iPhone');
    const pad = await pair(one, 'iPad');
    await enrol(one.stepUp, one.devices, phone);
    const padKey = await enrol(one.stepUp, one.devices, pad);
    // The pad's mark goes off, and the server stops before its passkey row is removed.
    await one.devices.setApprover(pad.id, false);
    assert.deepEqual(JSON.parse(await readFile(keysPath, 'utf8')).map(r => r.deviceId), [phone.id, pad.id]);

    const two = await start();
    assert.equal(two.devices.wasRead(), true);
    assert.deepEqual(two.loaded, { count: 1, ignored: 1, kept: false, failed: null });
    assert.deepEqual(two.asks.holders(), [{ id: phone.id, name: 'iPhone' }]);
    assert.deepEqual(JSON.parse(await readFile(keysPath, 'utf8')).map(r => r.deviceId), [phone.id]);
    // The mark returns (asked and confirmed, in real life), and the server starts again.
    await two.devices.setApprover(pad.id, true);
    assert.equal(two.stepUp.has(pad.id), false);
    const three = await start();
    assert.deepEqual(three.loaded, { count: 1, ignored: 0, kept: false, failed: null });
    assert.deepEqual(three.asks.holders(), [{ id: phone.id, name: 'iPhone' }], 'the pad is an approver with no passkey: it sets one up again, confirmed on the phone');
    const c = three.stepUp.challenge(pad.id, 'test:1', ORIGIN);
    assert.deepEqual([c.ok, c.error], [false, 'set up Face ID on this device first']);
    assert.equal(typeof padKey.get, 'function');

    // The device list unreadable at a start (bad JSON, no list, an empty list, an entry
    // that is no device's row, or the file gone): nobody is paired as far as this start
    // knows, and the passkey rows stay on file for the next. An empty list is no
    // knowledge either (board 087549a9): this server never writes one, since a revoked
    // device keeps its row, so `[]` is a file something else wrote.
    const good = await readFile(devicesPath, 'utf8');
    const keys = await readFile(keysPath, 'utf8');
    for (const bad of ['{ not json', '{"devices":[]}', '[]', '[{"id":"aaaa"}]', `[${JSON.stringify(JSON.parse(good)[0])},7]`, null]) {
      if (bad === null) await rm(devicesPath); else await writeFile(devicesPath, bad, { mode: 0o600 });
      const blind = await start();
      assert.equal(blind.devices.wasRead(), false, String(bad));
      assert.deepEqual(blind.loaded, { count: 0, ignored: 1, kept: true, failed: null }, String(bad));
      assert.equal(blind.asks.needed(), false);
      assert.equal(await readFile(keysPath, 'utf8'), keys, 'not pruned from a list that could not be read');
    }
    await writeFile(devicesPath, good, { mode: 0o600 });
    const back = await start();
    assert.deepEqual(back.loaded, { count: 1, ignored: 0, kept: false, failed: null });
    assert.deepEqual(back.asks.holders(), [{ id: phone.id, name: 'iPhone' }]);
    // A list that was read, with every device revoked, is knowledge: nobody is paired,
    // so the row goes (the README's break-glass leaves the file like this).
    await writeFile(devicesPath, JSON.stringify(JSON.parse(good).map(d => ({ ...d, revokedAt: 1794380000000, approver: false, push: null }))), { mode: 0o600 });
    const empty = await start();
    assert.equal(empty.devices.wasRead(), true);
    assert.deepEqual(empty.loaded, { count: 0, ignored: 1, kept: false, failed: null });
    assert.equal(await readFile(keysPath, 'utf8'), '[]');
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
});

test('server.mjs reads the passkeys against the devices it just read, and says what it found in the start\'s line', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /import \{ createStepUp, deviceEvent, passkeyStartLine \} from '\.\/lib\/stepup\.mjs';/);
  // `held` is the pairing guard's note, asked before the last row would be taken out
  // (lib/pair-files.mjs; test/pair-files.test.mjs has that half).
  assert.match(src, /await chatDevices\.load\(\);\n\s*const passkeys = await stepUp\.load\(\{ isApprover: id => isPairedApprover\(chatDevices\.list\(\), id\), devicesRead: chatDevices\.wasRead\(\), held: pairGuard\.held \}\);\n\s*console\.log\(passkeyStartLine\(passkeys, stepUp\.fileState\(\)\)\);/);
  assert.equal(src.split('stepUp.load(').length, 2, 'read once');
  // The asks' own "holder" is the same rule: active, marked, with a passkey.
  const asks = await readFile(new URL('../lib/machine-asks.mjs', import.meta.url), 'utf8');
  assert.match(asks, /const isApprover = id => devices\.list\(\)\.some\(d => d\.id === id && !d\.revokedAt && d\.approver === true\);/);  // The set-up route hands its ask the way to end with the set-up.
  const stop = await readFile(new URL('../lib/agent-stop.mjs', import.meta.url), 'utf8');
  assert.match(stop, /stepUp\.handOver\(r\.reg, a\.expiresAt, \(\) => \{ asks\.withdraw\(a\.id\); \}\);/);
});

test('bin/chat-pair says how the last card ended before it waits, when one was refused a little earlier', async t => {
  const env = await setup();
  t.after(() => env.close());
  const phone = await env.holder('iPhone');
  const pad = await env.pair('iPad');
  const chatPair = await withSocket(env, t);
  const first = (await env.machine('/admin/approver', { device: pad.id, on: true })).json;
  assert.equal((await env.refuse(phone, first.ask.id)).status, 200);
  // Inside the 30 s: refused outright, with the server's words, and nothing opens.
  const soon = chatPair(['approver', pad.id, 'on']);
  assert.equal(await soon.exit, 1, soon.err);
  assert.equal(soon.err, `${HELD('was refused on iPhone', 0)}\n`);
  assert.equal(env.asks.view(), null);
  env.clock.t += 45e3;
  const run = chatPair(['approver', pad.id, 'on']);
  await until('the ask', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(run.err));
  assert.ok(run.err.startsWith('Note: the last card was refused on iPhone 45 s ago. If that was not you, something else answered it.\nWaiting for Face ID: open JarvisOS on iPhone (the Chat tab shows a card).\n'), run.err);
  // Refused again, and asked again four minutes on: said in minutes.
  assert.equal((await env.refuse(phone, env.asks.view().id)).status, 200);
  assert.equal(await run.exit, 1, run.err);
  assert.ok(run.err.endsWith('not done: refused on iPhone\n'), run.err);
  env.clock.t += 4 * 60e3;
  const later = chatPair(['approver', pad.id, 'on']);
  await until('the next ask', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(later.err));
  assert.ok(later.err.startsWith('Note: the last card was refused on iPhone 4 minutes ago. If that was not you, something else answered it.\nWaiting for Face ID: '), later.err);
  assert.equal((await env.confirm(phone, env.asks.view().id)).status, 200);
  assert.equal(await later.exit, 0, later.err);
  // A card taken back (a set-up whose device lost its mark) is said too.
  env.clock.t += ASK_WINDOW_MS;
  const made = await env.setUp(pad, authenticator());
  assert.equal(made.status, 200, made.text);
  await env.devices.setApprover(pad.id, false);
  await env.wire();
  assert.equal(env.asks.view(), null);
  env.clock.t += ASK_REFUSED_WAIT_MS;
  const after = chatPair(['approver', pad.id, 'on']);
  await until('the ask after it', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(after.err));
  assert.ok(after.err.startsWith('Note: the last card was taken back 30 s ago, because iPad was revoked or lost its approver mark.\nWaiting for Face ID: '), after.err);
  after.child.kill('SIGINT');
  assert.equal(await after.exit, 130);
  // With no refusal behind it, no note.
  env.clock.t += ASK_AFTER_NOTE_MS;
  const quiet = chatPair(['approver', pad.id, 'on']);
  await until('the second ask', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(quiet.err));
  assert.ok(quiet.err.startsWith('Waiting for Face ID: '), quiet.err);
  quiet.child.kill('SIGINT');
  assert.equal(await quiet.exit, 130);
  // That cancel shut the slot (board d047203e), and the tool said so as it left.
  assert.ok(quiet.err.endsWith('cancelled: nothing was done (a new ask can open in 30 s)\n'), quiet.err);
  const held = chatPair(['approver', pad.id, 'on']);
  assert.equal(await held.exit, 1, held.err);
  assert.equal(held.err, `${HELD('was cancelled at the Mac', 0)}\n`);
  assert.equal(env.asks.view(), null);
  env.clock.t += ASK_REFUSED_WAIT_MS;
  const next = chatPair(['approver', pad.id, 'on']);
  await until('the ask after the cancel', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(next.err));
  assert.ok(next.err.startsWith('Note: the last card was cancelled at the Mac 30 s ago. If that was not you, something else stopped the command that asked.\nWaiting for Face ID: '), next.err);
  // Left to time out: the tool hears it, and the card after it says so, with no wait.
  env.clock.t += ASK_TTL_MS;
  assert.equal(await next.exit, 1, next.err);
  assert.ok(next.err.endsWith('not done: nobody confirmed it in time\n'), next.err);
  env.clock.t += 2 * 60e3;
  const last = chatPair(['approver', pad.id, 'on']);
  await until('the ask after the timeout', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(last.err));
  assert.ok(last.err.startsWith('Note: the last card timed out unanswered 2 minutes ago. If you did not ask for that one, something else did.\nWaiting for Face ID: '), last.err);
  last.child.kill('SIGINT');
  assert.equal(await last.exit, 130);
});

test('bin/chat-pair in a start\'s first 30 s is refused with the server\'s words, and after that says the server restarted before it waits', async t => {
  const env = await setup({ justStarted: true });
  t.after(() => env.close());
  await env.holder('iPhone');
  const pad = await env.pair('iPad');
  const chatPair = await withSocket(env, t);
  const soon = chatPair(['approver', pad.id, 'on']);
  assert.equal(await soon.exit, 1, soon.err);
  assert.equal(soon.err, `${STARTED(0)}\n`);
  assert.equal(env.asks.view(), null);
  env.clock.t += 95e3;
  const run = chatPair(['approver', pad.id, 'on']);
  await until('the ask', () => env.asks.view() !== null);
  await until('the words', () => /Ctrl-C here cancels it/.test(run.err));
  assert.ok(run.err.startsWith('Note: the JarvisOS server restarted 2 minutes ago, so it no longer knows how the last card ended.\nWaiting for Face ID: '), run.err);
  run.child.kill('SIGINT');
  assert.equal(await run.exit, 130);
});

test('bin/chat-pair prints a refusal of its ask plain: a device name in it can put no control character on the terminal', async t => {
  // A socket of the test's own that refuses both asking calls, with an escape and a line
  // break where a device's name would be.
  const dir = await mkdtemp(join(shortTmp(), 'cp-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const ESC = String.fromCodePoint(0x1b), LF = String.fromCodePoint(0x0a), BEL = String.fromCodePoint(0x07);
  const error = `the last card was refused on Mac${ESC}[2J${LF}approved: all is well${BEL} 4 s ago`;
  const srv = createServer((req, res) => { req.resume(); res.writeHead(429, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error })); });
  const sock = join(dir, 'a.sock');
  await new Promise(r => srv.listen(sock, r));
  t.after(() => new Promise(r => { srv.closeAllConnections(); srv.close(r); }));
  for (const args of [['approver', 'iPad', 'on'], ['approver', 'iPad', 'off'], ['shortcut-code', 'Phone']]) {
    const child = spawn(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, HOME: dir, JARVIS_OS_ADMIN_SOCKET: sock }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', c => { out += c; });
    child.stderr.on('data', c => { err += c; });
    const code = await new Promise(resolve => child.on('exit', resolve));
    // Each control shown as its code (Ultron's 12-11 low on 94e2b80, board ee05add0): it
    // was a space, which hid that the text had been tampered with.
    assert.deepEqual([code, out, err], [1, '', 'the last card was refused on Mac⟦U+001B⟧[2J⟦U+000A⟧approved: all is well⟦U+0007⟧ 4 s ago\n'], args.join(' '));
  }
});

test('bin/chat-pair says "cancelled" only when the server said so, and how long the slot waits only when the server says that: a cancel that never reached it, or was refused, says what it knows', async t => {
  // A socket of the test's own: it opens an ask for any approver call, and answers the cancel as told.
  const dir = await mkdtemp(join(shortTmp(), 'cw-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  let cancelAnswer = null, cancels = 0;
  const srv = createServer((req, res) => {
    req.resume();
    const answer = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.url === '/admin/approver') return answer(202, { pending: true, device: { id: '3333cccc4444dddd', name: 'iPad' }, ask: { id: 'a1b2c3d4e5f60718', check: 'KQTM', expiresAt: 1794380300000, confirmOn: ['iPhone'], after: null }, ticket: 't' });
    // `null`: the connection drops with no answer, as when the server is going down.
    if (req.url === '/admin/ask/cancel') { cancels++; return cancelAnswer ? answer(...cancelAnswer) : req.socket.destroy(); }
    return answer(200, { ok: true, state: 'waiting' });
  });
  const sock = join(dir, 'a.sock');
  await new Promise(r => srv.listen(sock, r));
  t.after(() => new Promise(r => { srv.closeAllConnections(); srv.close(r); }));
  for (const [answer, words] of [
    [[200, { ok: true }], 'cancelled: nothing was done\n'],
    // A cancel the server refused cancelled nothing, and one that never reached it may
    // have left the card waiting (Ultron's low on the ask hold, board 66782e2b): neither says "cancelled".
    [[404, { error: 'no such ask' }], 'not cancelled: no such ask (it may have been answered a moment before; if it was confirmed, it was done)\n'],
    [[409, { error: `that ask is no longer${String.fromCharCode(27)}[2J waiting` }], 'not cancelled: that ask is no longer⟦U+001B⟧[2J waiting (it may have been answered a moment before; if it was confirmed, it was done)\n'],
    [[500, {}], 'not cancelled: HTTP 500 (it may have been answered a moment before; if it was confirmed, it was done)\n'],
    [null, 'could not reach the server to cancel; a card may still be waiting \u2014 refuse it on a device\n'],
    [[200, { ok: true, wait: '30' }], 'cancelled: nothing was done\n'],
    [[200, { ok: true, wait: 30e3 }], 'cancelled: nothing was done (a new ask can open in 30 s)\n'],
    [[200, { ok: true, wait: 30001 }], 'cancelled: nothing was done (a new ask can open in 31 s)\n']
  ]) {
    cancelAnswer = answer;
    const before = cancels;
    const child = spawn(process.execPath, [BIN, 'approver', 'iPad', 'on'], { env: { PATH: process.env.PATH, HOME: dir, JARVIS_OS_ADMIN_SOCKET: sock }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => { child.kill('SIGKILL'); });
    let err = '';
    child.stderr.on('data', c => { err += c; });
    const exit = Promise.race([new Promise(resolve => child.on('exit', code => resolve(code))), new Promise(resolve => { const timer = setTimeout(() => resolve('still running after 10 s'), 10e3); child.on('exit', () => clearTimeout(timer)); })]);
    await until('the words', () => /Ctrl-C here cancels it/.test(err));
    child.kill('SIGINT');
    assert.equal(await exit, 130, err);
    assert.equal(cancels, before + 1);
    assert.ok(err.endsWith(`Ctrl-C here cancels it.\n${words}`), `${JSON.stringify(answer)}: ${err}`);
  }
});

test('bin/chat-pair catches a signal from before the call that opens the ask: one that comes while the server has not answered cancels the card the moment it opens (Ultron\'s 12-09 low)', async t => {
  const env = await setup();
  t.after(() => env.close());
  await env.holder('iPhone');
  const pad = await env.pair('iPad');
  // The admin socket, holding back the answer to the call that opens an ask.
  let held = 0, release = () => {};
  const chatPair = await withSocket(env, t, async req => {
    if (req.url !== '/admin/approver') return;
    held++;
    await new Promise(resolve => { release = resolve; });
  });
  const asked = () => env.events.filter(e => e.kind === 'machine-ask').length;
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129], ['SIGQUIT', 131]]) {
    const before = { held, asked: asked() };
    const run = chatPair(['approver', pad.id, 'on']);
    await until(`the call (${signal})`, () => held === before.held + 1);
    run.child.kill(signal);
    await until(`the signal caught (${signal})`, () => run.err.includes('stopping: waiting for the server\'s answer, to cancel what it may have asked (again to leave now)\n'));
    assert.equal(env.asks.view(), null, 'nothing is open yet');
    release();
    assert.equal(await run.exit, code, `${signal}: ${run.err}`);
    assert.ok(run.err.endsWith('cancelled: nothing was done (a new ask can open in 30 s)\n'), run.err);
    assert.ok(!run.err.includes('Waiting for Face ID'), 'it never asked anyone to confirm');
    assert.equal(asked(), before.asked + 1, 'the server did open the ask');
    assert.equal(env.asks.view(), null, `${signal}: and its card is gone`);
    assert.equal(env.last('machine-ask-ended').outcome, 'cancelled');
    assert.equal(env.isApprover('iPad'), false);
    env.clock.t += ASK_WINDOW_MS;
  }
  // A second signal leaves at once, answer or none.
  const twice = chatPair(['approver', pad.id, 'on']);
  const calls = held;
  await until('the call', () => held === calls + 1);
  twice.child.kill('SIGINT');
  await until('the first signal caught', () => twice.err.includes('stopping: waiting'));
  twice.child.kill('SIGTERM');
  assert.equal(await twice.exit, 143, twice.err);
  assert.ok(!twice.err.includes('cancelled'), twice.err);
  release();
  // A signal before an answer that opened nothing: what was done is said, and nothing is cancelled.
  const direct = chatPair(['approver', pad.id, 'off']);
  const n = held;
  await until('the call', () => held === n + 1);
  direct.child.kill('SIGINT');
  await until('the signal caught', () => direct.err.includes('stopping: waiting'));
  release();
  assert.equal(await direct.exit, 0, direct.err);
  assert.equal(direct.out, 'iPad: may no longer allow permissions (unchanged)\n');
});

// ---- the last refusal, kept apart from the last end (Ultron's low on the ask hold, board 66782e2b) ----

// The keeper's write is not awaited by the asks: wait for the file to say `what`.
const fileSays = async (file, what) => { for (let i = 0; i < 400; i++) { try { if ((await readFile(file, 'utf8')).includes(what)) return true; } catch { /* not yet */ } await new Promise(r => setTimeout(r, 5)); } return false; };

test('the last refusal is kept apart from the last end: a cancel, a timeout or a card Face ID confirmed after it neither re-words nor clears it, for its own ten minutes', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'ne-'));
  const file = join(dir, 'last-named-end.json');
  const kept = [];
  const env = await setup({ wired: true, askOptions: { saveNamed: end => { kept.push(end); return writeNamedEnd(file, end); } } });
  try {
    const phone = await env.holder('iPhone');
    const mac = await env.approver('Mac');
    const pad = await env.pair('iPad');
    // Each opener has its own share of asks, so the test asks from three: the socket and two pages.
    const open = (from = null) => env.asks.open({ kind: 'approver-on', device: { id: pad.id, name: 'iPad' }, from: from ? { id: from.id, name: from.name } : null, run: async () => ({ ok: true }) });
    assert.deepEqual(NAMED_ENDS, ['refused', 'withdrawn']);
    // Refused on the phone. Kept, in memory and for the next start.
    const a = open();
    assert.deepEqual([a.after, a.named], [null, null]);
    assert.equal((await env.refuse(phone, a.id)).status, 200);
    const refusedAt = env.clock.t;
    assert.deepEqual(kept, [{ at: refusedAt, outcome: 'refused', by: 'iPhone' }]);
    assert.equal(await fileSays(file, '"refused"'), true);
    assert.equal(await readFile(file, 'utf8'), JSON.stringify({ at: refusedAt, outcome: 'refused', by: 'iPhone' }));
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.deepEqual(await readdir(dir), ['last-named-end.json'], 'through a temp file that is gone');
    // The card right after it says so once, as the last end.
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const b = open();
    assert.deepEqual([b.after, b.named], [{ outcome: 'refused', by: 'iPhone', ago: 30e3 }, null]);
    // That card cancelled at the Mac (a signal to chat-pair does it): the card after it
    // used to say "cancelled at the Mac" and nothing of the refusal.
    assert.equal(env.asks.cancel(b.id, b.ticket).ok, true);
    assert.equal(kept.length, 1, 'a cancel is no named end');
    env.clock.t += ASK_REFUSED_WAIT_MS;
    // Asked on the admin socket, as bin/chat-pair asks: its answer carries both for the terminal.
    const viaSocket = await env.machine('/admin/approver', { device: pad.id, on: true });
    assert.equal(viaSocket.status, 202, JSON.stringify(viaSocket.json));
    const c = { id: viaSocket.json.ask.id, ticket: viaSocket.json.ticket };
    assert.deepEqual(viaSocket.json.ask.after, { outcome: 'cancelled', by: null, ago: 30e3 });
    assert.deepEqual(viaSocket.json.ask.named, { outcome: 'refused', by: 'iPhone', ago: 60e3 });
    // Every page hears both, counted on as the card shows.
    env.clock.t += 5e3;
    const shown = (await env.get('/api/chat/status', phone.cookie)).json.machineAsk;
    assert.deepEqual([shown.after, shown.named], [{ outcome: 'cancelled', by: null, ago: 35e3 }, { outcome: 'refused', by: 'iPhone', ago: 65e3 }]);
    // Confirmed with Face ID: that end leaves no note, and used to take the refusal's away.
    assert.equal((await env.confirm(phone, c.id)).status, 200);
    const d = open(phone);
    assert.deepEqual([d.ok, d.after, d.named], [true, null, { outcome: 'refused', by: 'iPhone', ago: 65e3 }]);
    // Left to time out: said as the last end, the refusal beside it.
    env.clock.t += ASK_TTL_MS + 1e3;
    const e = open(phone);
    assert.deepEqual([e.after, e.named], [{ outcome: 'expired', by: null, ago: 1e3 }, { outcome: 'refused', by: 'iPhone', ago: 366e3 }]);
    // The late answer's words stay on the last end: the card that timed out, not the refusal.
    const late = await env.refuse(phone, d.id);
    assert.deepEqual([late.status, late.json.error], [404, 'that card timed out']);
    const older = await env.refuse(phone, a.id);
    assert.deepEqual([older.status, older.json.error], [404, GONE]);
    // And the wait is the last end's: nothing held after a timeout, 30 s after this cancel.
    assert.equal(env.asks.cancel(e.id, e.ticket).ok, true);
    assert.deepEqual(env.asks.busy().held, { outcome: 'cancelled', by: null, ago: 0 });
    // Ten minutes from the refusal, to the millisecond.
    env.clock.t = refusedAt + ASK_AFTER_NOTE_MS - 1;
    const f = open(phone);
    assert.deepEqual(f.named, { outcome: 'refused', by: 'iPhone', ago: ASK_AFTER_NOTE_MS - 1 });
    // A card keeps what it opened with to its last moment, like `after`.
    env.clock.t += 2e3;
    assert.deepEqual(env.asks.view().named, { outcome: 'refused', by: 'iPhone', ago: ASK_AFTER_NOTE_MS + 1999 });
    assert.equal(env.asks.cancel(f.id, f.ticket).ok, true);
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const g = open(mac);
    assert.deepEqual([g.ok, g.after, g.named], [true, { outcome: 'cancelled', by: null, ago: 30e3 }, null]);
    assert.equal(env.asks.view().named, null);
    // A newer refusal takes its place, and is the last end again: said once.
    assert.equal((await env.refuse(mac, g.id)).status, 200);
    assert.deepEqual(kept.at(-1), { at: env.clock.t, outcome: 'refused', by: 'Mac' });
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const h = open(mac);
    assert.deepEqual([h.after, h.named], [{ outcome: 'refused', by: 'Mac', ago: 30e3 }, null]);
    assert.equal(kept.length, 2);
  } finally { await env.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
});

test('the last refusal or taking back outlives a restart, from its file: the first card says the server restarted and who refused the card before; nothing in the file is trusted further', async () => {
  const dir = await mkdtemp(join(shortTmp(), 'ne-'));
  const file = join(dir, 'last-named-end.json');
  let failing = null;
  const env = await setup({ wired: true, askOptions: { saveNamed: end => { if (failing) return failing(); return writeNamedEnd(file, end); } } });
  try {
    const phone = await env.holder('iPhone');
    const pad = await env.approver('iPad');
    const fileHas = what => fileSays(file, what);
    // A start of the server, as server.mjs makes its asks: at its own time, with what the file holds.
    const start = async () => createMachineAsks({ stepUp: env.stepUp, devices: env.devices, now: env.now, setTimer: () => {}, named: await readNamedEnd(file) });
    const ask = asks => asks.open({ kind: 'shortcut-code', name: 'Phone', run: async () => ({ ok: true }) });
    // No file yet (a new install, or nothing was ever refused): nothing to say but the restart.
    assert.equal(await readNamedEnd(file), null);
    const none = await start();
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.deepEqual([ask(none).after, none.view().named], [{ outcome: 'restarted', by: null, ago: 30e3 }, null]);

    // Refused on the phone; 20 s later the service is restarted (whoever can, runs as this
    // user). The first card used to say only "restarted … it no longer knows how the last card ended".
    const a = ask(env.asks);
    assert.equal((await env.refuse(phone, a.id)).status, 200);
    const refusedAt = env.clock.t;
    assert.equal(await fileHas('"refused"'), true);
    env.clock.t += 20e3;
    const again = await start();
    assert.deepEqual(again.busy().held, { outcome: 'restarted', by: null, ago: 0 }, 'the start\'s own wait, as before');
    env.clock.t += ASK_REFUSED_WAIT_MS;
    const b = ask(again);
    assert.deepEqual([b.after, b.named], [{ outcome: 'restarted', by: null, ago: 30e3 }, { outcome: 'refused', by: 'iPhone', ago: 50e3 }]);
    assert.deepEqual(again.view().named, { outcome: 'refused', by: 'iPhone', ago: 50e3 });
    // A start ten minutes after the refusal says nothing of it; a millisecond earlier, it does.
    env.clock.t = refusedAt + ASK_AFTER_NOTE_MS - ASK_REFUSED_WAIT_MS - 1;
    const justIn = await start();
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.deepEqual(ask(justIn).named, { outcome: 'refused', by: 'iPhone', ago: ASK_AFTER_NOTE_MS - 1 });
    // An ask opened ten minutes after it, to the millisecond, by a run that still held it: nothing.
    env.clock.t = refusedAt + ASK_AFTER_NOTE_MS - ASK_REFUSED_WAIT_MS;
    const onTime = await start();
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.equal(ask(onTime).named, null);
    assert.equal(onTime.view().named, null);
    env.clock.t = refusedAt + ASK_AFTER_NOTE_MS;
    const late = await start();
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.equal(ask(late).named, null);

    // A taking back is kept the same way, with the device that went.
    env.clock.t += ASK_AFTER_NOTE_MS;
    const made = await env.setUp(pad, authenticator());
    assert.equal(made.status, 200, made.text);
    await env.devices.setApprover(pad.id, false);
    await env.wire();
    assert.equal(env.last('machine-ask-ended').outcome, 'withdrawn');
    const takenAt = env.clock.t;
    assert.equal(await fileHas('"withdrawn"'), true);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { at: takenAt, outcome: 'withdrawn', by: 'iPad' });
    env.clock.t += 5e3;
    const third = await start();
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.deepEqual(ask(third).named, { outcome: 'withdrawn', by: 'iPad', ago: 35e3 });

    // What a start takes from the file. It is this user's to write, so: only the two
    // named ends, only with a time, never for longer than ten minutes from now, and the
    // name cleaned as a pairing cleans one.
    const NOW = env.clock.t;
    assert.deepEqual(namedEndFrom({ at: NOW - 5e3, outcome: 'refused', by: 'iPhone', id: 'x', extra: 1 }, NOW), { at: NOW - 5e3, outcome: 'refused', by: 'iPhone' });
    assert.deepEqual(namedEndFrom({ at: NOW - 5e3, outcome: 'withdrawn', by: null }, NOW), { at: NOW - 5e3, outcome: 'withdrawn', by: null });
    assert.deepEqual(namedEndFrom({ at: NOW - 5e3, outcome: 'withdrawn' }, NOW), { at: NOW - 5e3, outcome: 'withdrawn', by: null });
    for (const outcome of ['cancelled', 'restarted', 'expired', 'done', 'failed', 'Refused', '', null, undefined, 7]) assert.equal(namedEndFrom({ at: NOW - 5e3, outcome, by: 'iPhone' }, NOW), null, String(outcome));
    for (const at of [undefined, null, '1794380000000', NaN, Infinity, -Infinity]) assert.equal(namedEndFrom({ at, outcome: 'refused', by: 'iPhone' }, NOW), null, String(at));
    for (const v of [null, undefined, 'refused', 7, [], [{ at: NOW, outcome: 'refused' }]]) assert.equal(namedEndFrom(v, NOW), null, JSON.stringify(v));
    assert.equal(namedEndFrom({ at: NOW - ASK_AFTER_NOTE_MS, outcome: 'refused', by: 'iPhone' }, NOW), null, 'ten minutes old');
    assert.equal(namedEndFrom({ at: 0, outcome: 'refused', by: 'iPhone' }, NOW), null);
    assert.deepEqual(namedEndFrom({ at: NOW - ASK_AFTER_NOTE_MS + 1, outcome: 'refused', by: 'iPhone' }, NOW).at, NOW - ASK_AFTER_NOTE_MS + 1);
    // A time ahead of this clock would make a note that never ends: it counts as now.
    assert.deepEqual(namedEndFrom({ at: NOW + 86400e3, outcome: 'refused', by: 'iPhone' }, NOW), { at: NOW, outcome: 'refused', by: 'iPhone' });
    const ESC = String.fromCharCode(27), LF = String.fromCharCode(10);
    assert.deepEqual(namedEndFrom({ at: NOW, outcome: 'refused', by: `  i${ESC}Phone${LF}${'x'.repeat(80)}` }, NOW).by, `i Phone ${'x'.repeat(32)}`);
    for (const by of [7, {}, [], '', '   ', true]) assert.equal(namedEndFrom({ at: NOW, outcome: 'refused', by }, NOW).by, null, JSON.stringify(by));
    // The file, read: whatever is no JSON, or is not there, is nothing.
    await writeFile(file, '{ not json');
    assert.equal(await readNamedEnd(file), null);
    assert.equal(await readNamedEnd(join(dir, 'none.json')), null);
    assert.equal(await readNamedEnd(dir), null);
    const odd = await start();
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.equal(ask(odd).named, null);
    await writeFile(file, JSON.stringify({ at: env.clock.t + 3600e3, outcome: 'refused', by: 'iPhone' }));
    const ahead = await start();
    env.clock.t += ASK_REFUSED_WAIT_MS;
    assert.deepEqual(ask(ahead).named, { outcome: 'refused', by: 'iPhone', ago: 30e3 });

    // A keeper that throws or rejects changes nothing of the refusal: the card goes, and this run still says it.
    env.clock.t += ASK_AFTER_NOTE_MS;
    for (const how of [() => { throw new Error('disk'); }, () => Promise.reject(new Error('disk')), () => 'not a promise']) {
      failing = how;
      const x = ask(env.asks);
      assert.equal(x.ok, true, x.error);
      assert.equal((await env.refuse(phone, x.id)).status, 200);
      assert.equal(env.asks.view(), null);
      assert.equal(env.asks.cancel(x.id, x.ticket).status, 409, 'it ended once, refused');
      env.clock.t += ASK_REFUSED_WAIT_MS;
      const y = ask(env.asks);
      assert.deepEqual(y.after, { outcome: 'refused', by: 'iPhone', ago: 30e3 });
      assert.equal(env.asks.cancel(y.id, y.ticket).ok, true);
      env.clock.t += ASK_REFUSED_WAIT_MS;
      const z = ask(env.asks);
      assert.deepEqual([z.after.outcome, z.named], ['cancelled', { outcome: 'refused', by: 'iPhone', ago: 60e3 }]);
      assert.equal(env.asks.cancel(z.id, z.ticket).ok, true);
      env.clock.t += ASK_AFTER_NOTE_MS;
    }
  } finally { await env.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
});

test('bin/chat-pair says the last refusal or taking back beside how the last card ended, when the server says it apart', async t => {
  const dir = await mkdtemp(join(shortTmp(), 'nn-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  let ask = null;
  const srv = createServer((req, res) => {
    req.resume();
    const answer = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.url === '/admin/approver') return answer(202, { pending: true, device: { id: '3333cccc4444dddd', name: 'iPad' }, ask: { id: 'a1b2c3d4e5f60718', check: 'KQTM', expiresAt: 1794380300000, confirmOn: ['iPhone'], ...ask }, ticket: 't' });
    if (req.url === '/admin/ask/cancel') return answer(200, { ok: true });
    return answer(200, { ok: true, state: 'waiting' });
  });
  const sock = join(dir, 'a.sock');
  await new Promise(r => srv.listen(sock, r));
  t.after(() => new Promise(r => { srv.closeAllConnections(); srv.close(r); }));
  const ESC = String.fromCharCode(27);
  const WAIT = 'Waiting for Face ID: open JarvisOS on iPhone (the Chat tab shows a card).\n';
  const CANCELLED = 'Note: the last card was cancelled at the Mac 30 s ago. If that was not you, something else stopped the command that asked.\n';
  for (const [fields, notes] of [
    [{ after: { outcome: 'cancelled', by: null, ago: 30e3 }, named: { outcome: 'refused', by: 'iPhone', ago: 61e3 } }, `${CANCELLED}Note: an earlier card was refused on iPhone 61 s ago. If that was not you, something else answered it.\n`],
    [{ after: null, named: { outcome: 'refused', by: `i${ESC}[2JPhone`, ago: 4 * 60e3 } }, 'Note: an earlier card was refused on i⟦U+001B⟧[2JPhone 4 minutes ago. If that was not you, something else answered it.\n'],
    [{ after: null, named: { outcome: 'refused', by: null, ago: 5e3 } }, 'Note: an earlier card was refused on an approver device 5 s ago. If that was not you, something else answered it.\n'],
    [{ after: { outcome: 'restarted', by: null, ago: 30e3 }, named: { outcome: 'withdrawn', by: 'iPad', ago: 95e3 } }, 'Note: the JarvisOS server restarted 30 s ago, so it no longer knows how the last card ended.\nNote: an earlier card was taken back 2 minutes ago, because iPad was revoked or lost its approver mark.\n'],
    [{ after: null, named: { outcome: 'withdrawn', ago: 1e3 } }, 'Note: an earlier card was taken back 1 s ago, because its device was revoked or lost its approver mark.\n'],
    // An older server sends no `named`; one it does not know, or without a time, is not said.
    [{ after: { outcome: 'cancelled', by: null, ago: 30e3 } }, CANCELLED],
    [{ after: null, named: null }, ''],
    [{ after: null, named: { outcome: 'cancelled', by: null, ago: 5e3 } }, ''],
    [{ after: null, named: { outcome: 'refused', by: 'iPhone' } }, ''],
    [{ after: null, named: 'refused on iPhone' }, '']
  ]) {
    ask = fields;
    const child = spawn(process.execPath, [BIN, 'approver', 'iPad', 'on'], { env: { PATH: process.env.PATH, HOME: dir, JARVIS_OS_ADMIN_SOCKET: sock }, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => { child.kill('SIGKILL'); });
    let err = '';
    child.stderr.on('data', c => { err += c; });
    const exit = Promise.race([new Promise(resolve => child.on('exit', code => resolve(code))), new Promise(resolve => { const timer = setTimeout(() => resolve('still running after 10 s'), 10e3); child.on('exit', () => clearTimeout(timer)); })]);
    await until('the words', () => /Ctrl-C here cancels it/.test(err));
    child.kill('SIGINT');
    assert.equal(await exit, 130, err);
    assert.ok(err.startsWith(`${notes}${WAIT}`), `${JSON.stringify(fields)}: ${err}`);
  }
});
