// The pace of approval answers (NEXT §209): a tap past the minute's or the hour's limit is
// refused and logged but counts toward no lockout, for a device that may approve; everything
// else a verdict is refused for counts, also when it comes too fast. Over the real routes,
// store, gate and device store, on real sockets in a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApprovals, shownHash, VERDICTS_PER_MINUTE, VERDICTS_PER_HOUR, REFUSALS_FOR_LOCKOUT, LOCKOUT_MS, TOO_FAST_FOR_ALERT, TOO_FAST_WINDOW_MS, TOO_FAST_ALERT_GAP_MS } from '../lib/approvals.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createChatRoutes, VERDICT_BODY_MAX } from '../lib/chat-routes.mjs';
import { chatEventLine, ALERTED_KINDS } from '../lib/chat-events.mjs';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';

const MIN = 60e3;
const HOST = 'jos.example.test';
const PAGE = { host: HOST, origin: `https://${HOST}`, 'sec-fetch-site': 'same-origin' };
const WRONG = '0'.repeat(64);
const idOf = n => `card${String.fromCharCode(97 + Math.floor(n / 25), 97 + (n % 25))}`;

async function setup(t, gate = {}) {
  const env = { clock: { t: 1794380000000 }, events: [], logs: [], next: 0 };
  const dir = await mkdtemp(join(tmpdir(), 'taps-'));
  const now = () => env.clock.t;
  const onEvent = e => env.events.push(e);
  env.store = createChatStore({ dir: join(dir, 'chat'), now });
  await env.store.load();
  env.devices = createDeviceStore({ path: join(dir, 'devices.json'), now, onEvent });
  await env.devices.load();
  // A start of the server: a new gate and new routes, over the same store and devices.
  env.start = () => {
    env.gate = createApprovals({ mode: 'on', rules: 'parity', killPath: join(dir, 'off'), now, onEvent, home: '/home/owner', cards: env.store, ...gate });
    env.gate.noteChannelRelay('allow');
    env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: { status: () => ({}), handler: () => {} }, config: { allowedHosts: [HOST] }, now, onEvent, log: l => env.logs.push(l), approvals: env.gate });
  };
  env.start();
  const server = createServer((q, s) => env.routes.handler(q, s));
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(async () => { server.closeAllConnections(); await new Promise(ok => server.close(ok)); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const pair = env.pair = async (name, approver) => {
    const s = await env.devices.start(name);
    await env.devices.approve(s.code, { by: 'test' });
    const r = await env.devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`);
    if (approver) await env.devices.setApprover(env.devices.list().find(d => d.name === name).id, true);
    return `${COOKIE_NAME}=${r.token}`;
  };
  env.phone = await pair('phone', true);
  env.guest = await pair('guest', false);
  env.card = async () => {
    const requestId = idOf(env.next++);
    const p = await env.store.openPermission({ requestId, tool: 'Read', description: 'read', inputPreview: `{"file_path":"/tmp/${requestId}"}`, relayedAt: now() }, { assess: x => env.gate.assess(x) });
    return { id: requestId, shown: shownHash(p.tool, p.description, p.inputPreview) };
  };
  // `raw` replaces the body; `wait` (a promise) holds the body back after the headers went.
  env.tap = (card, { cookie = env.phone, behavior = 'allow', shown = card.shown, headers = PAGE, raw = JSON.stringify({ behavior, shown }), wait = null } = {}) => new Promise((ok, no) => {
    const q = request({ host: '127.0.0.1', port: server.address().port, method: 'POST', path: `/api/chat/permission/${card.id}`, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw), ...headers, ...(cookie ? { cookie } : {}) } }, s => {
      let text = '';
      s.on('data', c => { text += c; });
      s.on('end', () => ok({ status: s.statusCode, json: JSON.parse(text), retry: s.headers['retry-after'] }));
    });
    q.on('error', no);
    if (wait) { q.flushHeaders(); wait.then(() => q.end(raw)); } else q.end(raw);
  });
  env.alerts = () => env.events.filter(e => e.kind === 'approvals-too-fast');
  env.idOf = name => env.devices.list().find(d => d.name === name).id;
  // A tap whose headers are in and whose body is held back: `go()` lets it finish.
  env.parked = async (card, opts) => {
    let go;
    const answer = env.tap(card, { ...opts, wait: new Promise(ok => { go = ok; }) });
    await new Promise(ok => setTimeout(ok, 50));
    return { go: () => { go(); return answer; } };
  };
  env.locks = () => env.events.filter(e => e.kind === 'approvals-lockout').length;
  // Answers cards until the minute is full.
  env.fill = async (n = VERDICTS_PER_MINUTE, opts = {}) => { for (let i = 0; i < n; i++) assert.equal((await env.tap(await env.card(), opts)).status, 200, `answer ${i + 1}`); };
  return env;
}
const SLOW = seconds => ({ error: `at most 20 answers in a minute from one device: this tap was not taken, and it is not counted as a wrong one. Try again in ${seconds} s`, limit: 'minute', retryAfter: seconds });

test('the limits are 20 a minute and 30 an hour; ten refusals still lock for ten minutes', () => {
  assert.deepEqual([VERDICTS_PER_MINUTE, VERDICTS_PER_HOUR, REFUSALS_FOR_LOCKOUT, LOCKOUT_MS], [20, 30, 10, 10 * MIN]);
});

test('twenty answers in a minute pass; the 21st waits, says for how long, leaves its card open, and is taken once the time is up', async t => {
  const env = await setup(t);
  await env.fill(1);
  env.clock.t += 18e3;
  await env.fill(19);
  const card = await env.card();
  const r = await env.tap(card);
  assert.deepEqual([r.status, r.json, r.retry], [429, SLOW(42), '42']);
  assert.equal(env.store.permission(card.id).state, 'open');
  assert.equal((await env.tap(card, { behavior: 'deny' })).status, 429, 'a Deny waits too');
  env.clock.t += 42e3 - 1;
  assert.equal((await env.tap(card)).json.retryAfter, 1);
  env.clock.t += 1;
  assert.equal((await env.tap(card)).status, 200, 'at the second it named');
  assert.equal(env.store.permission(card.id).state, 'allowed');
});

test('any number of taps that are only too fast never lock a device out, and each is logged', async t => {
  const env = await setup(t);
  await env.fill();
  const card = await env.card();
  for (let i = 0; i < 60; i++) assert.equal((await env.tap(card, { behavior: i % 2 ? 'allow' : 'deny' })).status, 429);
  assert.equal(env.locks(), 0);
  assert.equal(env.logs.filter(l => l === 'chat: a verdict from phone was refused (429: at most 20 answers in a minute from one device); only too fast, so not counted').length, 60);
  assert.equal(env.store.permission(card.id).state, 'open');
  env.clock.t += MIN;
  assert.equal((await env.tap(card)).status, 200);
  // None of them is held against it later either: nine wrong ones do not lock, the tenth does.
  const next = await env.card();
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT - 1; i++) assert.equal((await env.tap(next, { shown: WRONG })).status, 409);
  assert.equal(env.locks(), 0);
  assert.equal((await env.tap(next, { shown: WRONG })).status, 409);
  assert.equal(env.locks(), 1);
});

test('the hour: the 31st answer is refused with the time left, and too many of those lock nothing either', async t => {
  const env = await setup(t);
  await env.fill(20);
  env.clock.t += MIN;
  await env.fill(10);
  const card = await env.card();
  for (let i = 0; i < 25; i++) {
    const r = await env.tap(card);
    assert.deepEqual([r.status, r.json.limit, r.json.retryAfter], [429, 'hour', 3540]);
    assert.match(r.json.error, /^at most 30 answers in an hour from one device: .*Try again in 59 min, or answer on another device or at the Mac mini$/);
  }
  assert.equal(env.locks(), 0);
  env.clock.t += 3540e3;
  assert.equal((await env.tap(await env.card())).status, 200);
});

test('of the two limits the one that ends later is named', async t => {
  const env = await setup(t);
  await env.fill(10);
  env.clock.t += 60 * MIN - 5e3;
  await env.fill(20);
  const r = await env.tap(await env.card());
  assert.deepEqual([r.json.limit, r.json.retryAfter], ['minute', 60], 'the hour frees in 5 s, the minute in 60');
});

test('ten wrong tries lock, also when every one of them comes too fast, and with too-fast right ones in between', async t => {
  for (const mixed of [false, true]) {
    const env = await setup(t);
    await env.fill();
    const card = await env.card();
    for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) {
      assert.equal(env.locks(), 0, `before wrong try ${i + 1}`);
      if (mixed) for (let k = 0; k < 3; k++) assert.equal((await env.tap(card)).status, 429);
      const r = await env.tap(card, { shown: WRONG });
      assert.deepEqual([r.status, r.json], [409, { error: 'the request changed; reload' }]);
    }
    assert.equal(env.locks(), 1);
    const r = await env.tap(card);
    assert.deepEqual([r.status, r.json, r.retry], [429, { error: 'this device is locked out of approvals for a while after too many refused taps', limit: 'lockout', retryAfter: 600 }, '600']);
    env.clock.t += LOCKOUT_MS - 1;
    assert.equal((await env.tap(card)).json.limit, 'lockout');
    env.clock.t += 1;
    assert.equal((await env.tap(await env.card())).status, 200, 'over after ten minutes');
  }
});

test('each thing a verdict is refused for counts when it also comes too fast, and says its own reason', async t => {
  const kinds = {
    'the page\'s name without https': [403, () => ({ headers: { ...PAGE, origin: `http://${HOST}` } })],
    'no origin': [403, () => ({ headers: { host: HOST } })],
    'another site': [403, () => ({ headers: { ...PAGE, 'sec-fetch-site': 'cross-site' } })],
    'neither allow nor deny': [400, () => ({ behavior: 'maybe' })],
    'no hash': [400, () => ({ shown: null })],
    'a wrong hash': [409, () => ({ shown: WRONG })],
    'a wrong hash on a Deny': [409, () => ({ shown: WRONG, behavior: 'deny' })],
    'no JSON': [400, () => ({ raw: '{' })],
    'a body past the size allowed': [413, () => ({ raw: 'x'.repeat(VERDICT_BODY_MAX + 1) })],
    'a request nobody made': [404, () => ({ }), async () => ({ id: 'zzzzz', shown: WRONG })],
    'a card already answered (a tap sent again)': [409, () => ({}), async env => env.last]
  };
  for (const [name, [status, opts, cardOf]] of Object.entries(kinds)) {
    const env = await setup(t);
    await env.fill(VERDICTS_PER_MINUTE - 1);
    env.last = await env.card();
    assert.equal((await env.tap(env.last)).status, 200);
    const card = cardOf ? await cardOf(env) : await env.card();
    assert.equal((await env.tap(await env.card())).json.limit, 'minute', 'the minute is full');
    for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) {
      assert.equal(env.locks(), 0, `${name}: before ${i + 1}`);
      assert.equal((await env.tap(card, opts())).status, status, name);
    }
    assert.equal(env.locks(), 1, name);
  }
});

test('an Allow on a card that config keeps Deny-only counts when it also comes too fast; a Deny on it does not', async t => {
  const env = await setup(t, { patterns: ['cardu'] });
  await env.fill();
  const card = { ...(await env.store.openPermission({ requestId: 'cardu', tool: 'Read', description: 'read', inputPreview: '{"file_path":"/tmp/cardu"}', relayedAt: env.clock.t }, { assess: x => env.gate.assess(x) })), id: 'cardu' };
  card.shown = shownHash(card.tool, card.description, card.inputPreview);
  for (let i = 0; i < 12; i++) assert.equal((await env.tap(card, { behavior: 'deny' })).json.limit, 'minute');
  assert.equal(env.locks(), 0);
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) {
    const r = await env.tap(card);
    assert.equal(r.status, 403);
    assert.match(r.json.error, /Deny-only pattern in config/);
  }
  assert.equal(env.locks(), 1);
});

test('a tap while locked out counts as before, whatever else is wrong with it, and is told the lockout', async t => {
  const env = await setup(t);
  const card = await env.card();
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) await env.tap(card, { shown: WRONG });
  assert.equal(env.locks(), 1);
  env.clock.t += 5 * MIN;
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT - 1; i++) assert.equal((await env.tap(card, { headers: { host: HOST } })).json.limit, 'lockout');
  env.clock.t += 5 * MIN;
  assert.equal(env.locks(), 1);
  assert.equal((await env.tap(await env.card(), { shown: WRONG })).status, 409);
  assert.equal(env.locks(), 2, 'nine while locked out and one after it');
});

test('a body that can\'t be read, inside the pace, spends an answer and counts as no wrong try, as before', async t => {
  const env = await setup(t);
  const card = await env.card();
  for (let i = 0; i < 12; i++) assert.equal((await env.tap(card, { raw: '{' })).status, 400);
  assert.equal(env.locks(), 0);
  await env.fill(VERDICTS_PER_MINUTE - 12);
  assert.equal((await env.tap(card)).json.limit, 'minute');
});

test('an Allow while the channel delivers Deny only counts when it also comes too fast', async t => {
  const env = await setup(t);
  await env.fill();
  const card = await env.card();
  env.gate.noteChannelRelay('deny');
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) assert.equal((await env.tap(card)).status, 403);
  assert.equal(env.locks(), 1);
});

test('a device that may not approve: its too-fast taps count as they did, the right Denies too', async t => {
  const env = await setup(t);
  await env.fill(VERDICTS_PER_MINUTE, { cookie: env.guest, behavior: 'deny' });
  const card = await env.card();
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) {
    const r = await env.tap(card, { cookie: env.guest, behavior: 'deny' });
    assert.deepEqual([r.status, r.json.limit], [429, 'minute']);
    assert.match(r.json.error, /this tap was not taken\. Try again/, 'and it is not told otherwise');
  }
  assert.deepEqual(env.events.filter(e => e.kind === 'approvals-lockout'), [{ kind: 'approvals-lockout', device: 'guest' }]);
  assert.equal((await env.tap(card)).status, 200, 'the other device still answers');
});

test('a caller with no device is refused, counted apart and alerted as before', async t => {
  const env = await setup(t);
  const card = await env.card();
  for (let i = 0; i < 30; i++) assert.equal((await env.tap(card, { cookie: i % 2 ? null : `${COOKIE_NAME}=nobody` })).status, 401);
  assert.deepEqual(env.events.filter(e => /^approvals-(anonymous|lockout)$/.test(e.kind)), [{ kind: 'approvals-anonymous', count: 10 }]);
  assert.equal((await env.tap(card)).status, 200);
});

test('a card that changed under a tap that is also too fast: refused for the pace, not counted, nothing answered', async t => {
  const env = await setup(t);
  await env.fill();
  const card = await env.card();
  const p = env.store.permission(card.id);
  p.exact = 'an exact text that came later';
  p.exactGained = true;
  for (let i = 0; i < 15; i++) assert.equal((await env.tap(card)).json.limit, 'minute');
  assert.equal(env.locks(), 0);
  assert.equal(env.logs.filter(l => l.endsWith('; too fast, on a card that changed under it, so not counted')).length, 15);
  assert.ok(!env.logs.some(l => l.includes('only too fast')), 'the pace was not all that was against it');
  assert.equal(env.alerts().length, 1, 'the alert counts these too');
  assert.equal(p.state, 'open');
  env.clock.t += MIN;
  const r = await env.tap(card);
  assert.deepEqual([r.status, r.json.changed], [409, true], 'and in its own time as before');
});

test('taps sent all at once: twenty are taken at most, and a lockout that comes meanwhile stops the ones on their way', async t => {
  const env = await setup(t);
  const cards = [];
  for (let i = 0; i < 26; i++) cards.push(await env.card());
  const got = (await Promise.all(cards.map(c => env.tap(c)))).map(r => r.status);
  assert.deepEqual([got.filter(s => s === 200).length, got.filter(s => s === 429).length], [20, 6]);
  assert.equal(env.locks(), 0);
  env.clock.t += 61 * MIN;
  // One right tap whose body is held back while ten wrong ones lock the device.
  let go;
  const late = env.tap(cards[got.indexOf(429)], { wait: new Promise(ok => { go = ok; }) });
  const target = await env.card();
  await new Promise(ok => setTimeout(ok, 50));
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) await env.tap(target, { shown: WRONG });
  assert.equal(env.locks(), 1);
  go();
  assert.equal((await late).json.limit, 'lockout');
});

test('a device revoked while its tap is on the way gets the 401 of one that is not paired, and answers nothing', async t => {
  for (const behavior of ['allow', 'deny']) for (const full of [false, true]) {
    const env = await setup(t);
    if (full) await env.fill();
    const card = await env.card();
    const late = await env.parked(card, { behavior });
    await env.devices.revoke(env.idOf('phone'), 'test');
    const r = await late.go();
    assert.deepEqual([r.status, r.json], [401, { error: 'this device is not paired' }], `${behavior}, minute full: ${full}`);
    assert.equal(env.store.permission(card.id).state, 'open');
    assert.ok(env.logs.includes('chat: a verdict from phone was refused (401: this device is not paired); it was on its way when the device was revoked'));
    assert.deepEqual([env.locks(), env.alerts().length], [0, 0]);
  }
  // Counted with the refusals that have no device behind them, as any 401 here is.
  const env = await setup(t);
  const card = await env.card();
  const late = [];
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) late.push(await env.parked(card));
  await env.devices.revoke(env.idOf('phone'), 'test');
  for (const l of late) assert.equal((await l.go()).status, 401);
  assert.deepEqual(env.events.filter(e => e.kind === 'approvals-anonymous'), [{ kind: 'approvals-anonymous', count: 10 }]);
});

test('a device whose approver mark goes while its Allow is on the way may not allow; its Deny is still taken', async t => {
  const env = await setup(t);
  const card = await env.card();
  const allow = await env.parked(card);
  const deny = await env.parked(card, { behavior: 'deny' });
  await env.devices.setApprover(env.idOf('phone'), false);
  const r = await allow.go();
  assert.deepEqual([r.status, r.json.error], [403, 'this device may not allow; answer in the terminal at the Mac mini']);
  assert.equal(env.store.permission(card.id).state, 'open');
  assert.equal((await deny.go()).status, 200);
  assert.equal(env.store.permission(card.id).state, 'denied');
  // Too fast as well: from then on it counts, as from any device that may not approve.
  const two = await setup(t);
  await two.fill();
  const next = await two.card();
  const late = [];
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) late.push(await two.parked(next, { behavior: 'deny' }));
  await two.devices.setApprover(two.idOf('phone'), false);
  for (const l of late) assert.equal((await l.go()).status, 429);
  assert.deepEqual([two.locks(), two.alerts().length], [1, 0]);
});

test('ten too-fast taps in ten minutes are told once an hour for a device, in fixed words, and lock nothing', async t => {
  assert.deepEqual([TOO_FAST_FOR_ALERT, TOO_FAST_WINDOW_MS, TOO_FAST_ALERT_GAP_MS], [10, 10 * MIN, 60 * MIN]);
  const env = await setup(t);
  const other = await env.pair('tablet', true);
  await env.fill();
  await env.fill(VERDICTS_PER_MINUTE, { cookie: other });
  const card = await env.card();
  const hammer = async (n, opts) => { for (let i = 0; i < n; i++) assert.equal((await env.tap(card, opts)).status, 429); };
  await hammer(9);
  assert.equal(env.alerts().length, 0, 'nine are not told');
  await hammer(1);
  assert.deepEqual(env.alerts(), [{ kind: 'approvals-too-fast', device: 'phone' }]);
  await hammer(40);
  assert.equal(env.alerts().length, 1, 'and told once');
  assert.equal(env.locks(), 0);
  assert.equal(env.store.permission(card.id).state, 'open');
  // Another device has its own count and its own hour.
  await hammer(10, { cookie: other });
  assert.deepEqual(env.alerts().map(e => e.device), ['phone', 'tablet']);
  // The same device again: not before the hour is over.
  const since = env.clock.t;
  const again = async at => { env.clock.t = at; const g = env.gate; for (let i = 0; i < 10; i++) g.noteTooFast(env.idOf('phone'), 'phone'); return env.alerts().filter(e => e.device === 'phone').length; };
  assert.equal(await again(since + TOO_FAST_ALERT_GAP_MS - 1), 1);
  assert.equal(await again(since + TOO_FAST_ALERT_GAP_MS), 2);
  assert.equal(env.gate.check(env.idOf('phone')), null, 'it holds nothing back');
  assert.ok(ALERTED_KINDS.includes('approvals-too-fast'), 'it pushes');
  assert.equal(chatEventLine({ kind: 'approvals-too-fast', device: 'phone' }), 'phone sent 10 answers in 10 minutes that came too fast to be taken; none was taken and nothing is locked. If that was not you, revoke the device under Paired devices in Chat settings');
});

test('ten too-fast taps spread over more than ten minutes are not told', async t => {
  const env = await setup(t);
  for (let i = 0; i < 40; i++) { env.gate.noteTooFast('x', 'phone'); env.clock.t += TOO_FAST_WINDOW_MS / 9; }
  assert.equal(env.alerts().length, 0);
  env.clock.t -= 1;
  for (let i = 0; i < 9; i++) env.gate.noteTooFast('x', 'phone');
  assert.equal(env.alerts().length, 1);
});

test('a verdict\'s body is read up to 4096 bytes, far past what a true one holds', async t => {
  assert.equal(VERDICT_BODY_MAX, 4096);
  const env = await setup(t);
  const card = await env.card();
  const body = JSON.stringify({ behavior: 'allow', shown: card.shown });
  assert.ok(body.length < 128);
  assert.equal((await env.tap(card, { raw: body.padEnd(VERDICT_BODY_MAX + 1) })).status, 413);
  assert.equal(env.store.permission(card.id).state, 'open');
  assert.equal((await env.tap(card, { raw: body.padEnd(VERDICT_BODY_MAX) })).status, 200);
});

test('after a restart: the count of answers and a lockout start afresh, as before, and both rules hold', async t => {
  const env = await setup(t);
  await env.fill();
  const card = await env.card();
  for (let i = 0; i < 12; i++) assert.equal((await env.tap(card)).status, 429);
  env.start();
  assert.equal((await env.tap(card)).status, 200);
  await env.fill(VERDICTS_PER_MINUTE - 1);
  const next = await env.card();
  for (let i = 0; i < 12; i++) assert.equal((await env.tap(next)).json.limit, 'minute');
  assert.equal(env.locks(), 0);
  for (let i = 0; i < REFUSALS_FOR_LOCKOUT; i++) await env.tap(next, { shown: WRONG });
  assert.equal(env.locks(), 1);
});
