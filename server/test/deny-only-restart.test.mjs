// A card that went out Deny only after a restart (board 135a8fd5, 2026-12-18): the gate
// tells each change in what a page may offer, the routes send every open page the status
// and the open cards again at once, and the log says on which page a card goes out Deny
// only, and why, in fixed words. The page's own rule (web/src/lib/orbit/chat.js,
// permissionView) is imported and run on what a stream received, so "the page offers
// Allow" is checked the way the page decides it. Every name, path and id is invented;
// nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApprovals, MOMENT_REASONS, INGEST_OFF, NO_EXACT, EXACT_LOST } from '../lib/approvals.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { createChatRoutes, createAdminRouter } from '../lib/chat-routes.mjs';
import { DENY_ONLY_WORDS, DENY_ONLY_HOW, NO_PAGE_OPEN, serverKeys, pageDenyOnly, denyOnlyLine, denyOnlyGroups } from '../lib/deny-only-log.mjs';
import { permissionView } from '../../web/src/lib/orbit/chat.js';

const HOME = '/home/owner';
const noReal = () => null;

// ---- the gate tells each change ----

test('the gate tells its listeners when the channel\'s word changes what a page may offer, once per change, and never for a heartbeat that repeats it', () => {
  const g = createApprovals({ mode: 'on', home: HOME, realpath: noReal });
  const heard = [];
  const stop = g.onChange(c => heard.push(c));
  g.noteChannelRelay('allow');
  assert.deepEqual(heard, [{ mode: 'on', relay: 'allow', test: false }], 'the first hello after a start is a change: the start said deny');
  g.noteChannelRelay('allow');
  g.noteChannelTest(false);
  assert.equal(heard.length, 1, 'the same word again tells nothing');
  g.noteChannelRelay('deny');
  assert.deepEqual(heard.at(-1), { mode: 'deny', relay: 'deny', test: false });
  g.noteChannelRelay('allow');
  g.noteChannelTest(true);
  assert.deepEqual(heard.at(-1), { mode: 'deny', relay: 'allow', test: true }, 'a hello in test mode is a change too');
  g.noteChannelTest(false);
  assert.deepEqual(heard.at(-1), { mode: 'on', relay: 'allow', test: false });
  const count = heard.length;
  stop();
  g.noteChannelRelay('deny');
  assert.equal(heard.length, count, 'a stopped listener hears nothing more');
  // One listener that throws never keeps the next from hearing.
  const h = createApprovals({ mode: 'on', home: HOME, realpath: noReal });
  const second = [];
  h.onChange(() => { throw new Error('boom'); });
  h.onChange(c => second.push(c.mode));
  h.noteChannelRelay('allow');
  assert.deepEqual(second, ['on']);
  assert.equal(typeof h.onChange('not a function'), 'function');
  // In "deny" mode the relay still changes the card's reasons, so it is told.
  const d = createApprovals({ mode: 'deny', home: HOME, realpath: noReal });
  const dHeard = [];
  d.onChange(c => dHeard.push(c));
  d.noteChannelRelay('allow');
  assert.deepEqual(dHeard, [{ mode: 'deny', relay: 'allow', test: false }]);
  // So does the test switch, which adds its own reason whatever the mode.
  d.noteChannelTest(true);
  assert.deepEqual(dHeard.at(-1), { mode: 'deny', relay: 'allow', test: true });
});

// ---- the fixed words ----

test('the server\'s reasons map to fixed words; anything else is the page\'s own rules, so no request text reaches the log', () => {
  const cases = [
    [MOMENT_REASONS.relayUnsaid, 'relayUnsaid'], [MOMENT_REASONS.relayDeny, 'relayDeny'], [MOMENT_REASONS.test, 'test'],
    [MOMENT_REASONS.pattern, 'pattern'], [MOMENT_REASONS.hidden, 'hidden'], [MOMENT_REASONS.block, 'block'],
    [MOMENT_REASONS.flood, 'flood'], [MOMENT_REASONS.conflict, 'exact'], [MOMENT_REASONS.evicted, 'exact'],
    [INGEST_OFF, 'ingest'], [NO_EXACT, 'exact'], [EXACT_LOST, 'exactLost'],
    ['the input "secret-token-value" is not one this tool is known to take', 'rules']
  ];
  for (const [reason, key] of cases) assert.deepEqual(serverKeys([reason]), [key], reason.slice(0, 40));
  assert.deepEqual(serverKeys([NO_EXACT, MOMENT_REASONS.conflict, 'a', 'b']), ['exact', 'rules'], 'each word once, in the fixed order');
  assert.deepEqual(serverKeys(null), []);
  const line = denyOnlyLine('abcde', 'opened', [{ names: ['phone'], keys: serverKeys(['it touches "secret-token-value"', MOMENT_REASONS.relayUnsaid]) }]);
  assert.equal(line, `chat: request abcde goes out Deny only (as it opened) on phone: ${DENY_ONLY_WORDS.relayUnsaid}; ${DENY_ONLY_WORDS.rules}`);
  assert.ok(!line.includes('secret'), 'the reason\'s own text never reaches the line');
  for (const how of Object.keys(DENY_ONLY_HOW)) assert.ok(denyOnlyLine('abcde', how, [{ names: ['x'], keys: ['test'] }]).includes(`(${DENY_ONLY_HOW[how]})`));
  assert.ok(denyOnlyLine('abcde', 'sideways', [{ names: ['x'], keys: ['nope'] }]).endsWith(`(${DENY_ONLY_HOW.opened}) on x: ${DENY_ONLY_WORDS.rules}`));
});

test('the log\'s reasons say Deny only exactly when the page does: every mix of the server\'s view, the mark, the status and a window, against the page\'s own permissionView', () => {
  const at = 1794380000000;
  const views = [];
  for (const mode of ['on', 'deny']) {
    for (const denyOnly of [[], [MOMENT_REASONS.relayUnsaid], [MOMENT_REASONS.pattern], ['some guarded rule']]) views.push({ mode, denyOnly });
  }
  let checked = 0;
  for (const v of views) {
    for (const approver of [true, false]) {
      for (const statusMode of ['on', 'deny', 'off', null]) {
        for (const until of [null, at - 1, at + 60e3]) {
          const status = statusMode === null ? null : { mode: statusMode, denyOnlyUntil: until };
          const card = { requestId: 'abcde', state: 'open', relayedAt: at, expiresAt: at + 600e3, mode: v.mode, denyOnly: v.denyOnly, canAllow: v.mode === 'on' && v.denyOnly.length === 0 };
          const page = permissionView(card, at, { approver, approvals: status });
          const keys = pageDenyOnly({ view: card, approver, status, at });
          assert.equal(keys.length === 0, page.canAllow, JSON.stringify({ v, approver, status }));
          checked++;
        }
      }
    }
  }
  assert.equal(checked, 8 * 2 * 4 * 3);
  // Which words, for the cases that matter here.
  const on = { state: 'open', mode: 'on', denyOnly: [] };
  assert.deepEqual(pageDenyOnly({ view: on, approver: true, status: { mode: 'deny', denyOnlyUntil: null }, at }), ['pageStatus'], 'the restart: the server would allow, the page holds the start\'s status');
  assert.deepEqual(pageDenyOnly({ view: on, approver: false, status: { mode: 'on', denyOnlyUntil: null }, at }), ['notApprover']);
  assert.deepEqual(pageDenyOnly({ view: on, approver: true, status: { mode: 'on', denyOnlyUntil: at + 1 }, at }), ['pageWindow']);
  assert.deepEqual(pageDenyOnly({ view: { ...on, mode: 'deny' }, approver: true, status: { mode: 'deny' }, at }), ['serverMode'], 'config or the kill file: the server says so, not the page');
  assert.deepEqual(pageDenyOnly({ view: { ...on, mode: 'deny', denyOnly: [MOMENT_REASONS.relayUnsaid] }, approver: true, status: { mode: 'deny' }, at }), ['relayUnsaid'], 'the relay already says why the mode is deny');
  // Groups: pages with the same reasons share one, a page that may allow is left out, and
  // with no page open the server's reasons stand alone.
  const groups = denyOnlyGroups(on, [{ name: 'mac', approver: false, status: { mode: 'on' } }, { name: 'pad', approver: false, status: { mode: 'on' } }, { name: 'phone', approver: true, status: { mode: 'on' } }], at);
  assert.deepEqual(groups, [{ names: ['mac', 'pad'], keys: ['notApprover'] }]);
  assert.deepEqual(denyOnlyGroups(on, [], at), [], 'no page open and nothing against it: no line');
  assert.deepEqual(denyOnlyGroups({ ...on, denyOnly: [MOMENT_REASONS.relayDeny], mode: 'deny' }, [], at), [{ names: [NO_PAGE_OPEN], keys: ['relayDeny'] }]);
  assert.deepEqual(denyOnlyGroups({ ...on, state: 'expired' }, [{ name: 'mac', approver: false }], at), [], 'only an open card goes out to be answered');
});

// ---- through the routes, on real sockets ----

const call = ({ socketPath, port, method = 'GET', path, headers = {}, body }) => new Promise((resolve, reject) => {
  const raw = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const req = request({
    ...(socketPath ? { socketPath } : { host: '127.0.0.1', port }), method, path,
    headers: { ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': raw.length } : {}), ...headers }
  }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { json = null; } resolve({ status: res.statusCode, json, text }); });
  });
  req.on('error', reject);
  if (raw) req.write(raw);
  req.end();
});

const PAGE_HOST = 'jos.example.test';

// The server as it is just after a restart: the routes are up and the pages may connect,
// but the channel has not said hello yet (`env.hello()` does). The page pings are an hour
// apart, so no ping's status can hide a stale one.
async function setup(opts = {}) {
  const env = { clock: { t: 1794380000000 }, events: [], logs: [], routeLogs: [], streams: [] };
  env.dir = await mkdtemp(join(tmpdir(), 'dor-'));
  const now = () => env.clock.t;
  const onEvent = e => env.events.push(e);
  env.store = createChatStore({ dir: join(env.dir, 'chat'), now });
  await env.store.load();
  env.devices = createDeviceStore({ path: join(env.dir, 'devices.json'), now, onEvent });
  await env.devices.load();
  env.approvals = createApprovals({ mode: 'on', now, onEvent, home: HOME, realpath: noReal, isLead: () => true, isLink: () => false, isExecutable: () => false, cards: env.store, rules: 'parity', hidden: 'allow', ...(opts.gate ?? {}) });
  env.socket = createSocketRouter({ store: env.store, now, onEvent, log: l => env.logs.push(l), pingMs: 60, approvals: env.approvals, verifyRestart: async () => ({ ok: true }) });
  // `hideChanges`: the routes get a gate that tells no change, as before this fix, so the
  // test replays what the page did on 12-18.
  const routesGate = opts.hideChanges ? Object.assign({}, env.approvals, { onChange: undefined }) : env.approvals;
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [PAGE_HOST] }, now, onEvent, log: l => env.routeLogs.push(l), pingMs: 3600e3, approvals: routesGate });
  env.sockPath = join(env.dir, 'c.sock');
  env.adminPath = join(env.dir, 'a.sock');
  env.servers = [createServer((q, s) => env.socket.handler(q, s)), createServer((q, s) => createAdminRouter({ devices: env.devices, onEvent })(q, s)), createServer((q, s) => env.routes.handler(q, s))];
  await new Promise(r => env.servers[0].listen(env.sockPath, r));
  await new Promise(r => env.servers[1].listen(env.adminPath, r));
  await new Promise(r => env.servers[2].listen(0, '127.0.0.1', r));
  env.port = env.servers[2].address().port;
  const pair = async name => {
    const s = await env.devices.start(name);
    await env.devices.approve(s.code, { by: 'test' });
    const r = await env.devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`);
    return `${COOKIE_NAME}=${r.token}`;
  };
  env.phone = await pair('phone');
  env.ipad = await pair('ipad');
  assert.equal((await call({ socketPath: env.adminPath, method: 'POST', path: '/admin/approver', body: { device: 'phone', on: true } })).status, 200);
  env.hello = async (relay = 'allow') => {
    const h = await call({ socketPath: env.sockPath, method: 'POST', path: '/v1/hello', body: { pid: 1, relay, test: false } });
    env.token = h.json.token;
    // The routes send again in a microtask after the hello's notes; let it run.
    await new Promise(r => setImmediate(r));
    return h;
  };
  // A request the page may allow: a Read inside a plain project folder.
  env.open = (requestId, extra = {}) => call({ socketPath: env.sockPath, method: 'POST', path: '/v1/permission-request', headers: { [SESSION_HEADER]: env.token }, body: { requestId, tool: 'Read', description: 'list', inputPreview: JSON.stringify({ file_path: '/home/owner/Projects/app/README.md' }), relayedAt: env.clock.t, ...extra } });
  env.close = async () => {
    for (const s of env.streams) s.destroy();
    for (const s of env.servers) { s.closeAllConnections?.(); await new Promise(r => s.close(r)); }
    await rm(env.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  };
  return env;
}

// A page's stream: `.events()` is what it got so far, as [name, data], in order;
// `.opened` settles once the server has written its first bytes (the stream is then on
// the routes' list).
const pageStream = (env, cookie) => {
  let text = '';
  let opened;
  const openedP = new Promise(r => { opened = r; });
  const q = request({ host: '127.0.0.1', port: env.port, method: 'GET', path: '/api/chat/stream', headers: { cookie } }, res => {
    res.on('data', c => { text += c; if (/event: status/.test(text)) opened(); });
  });
  q.on('error', () => opened());
  q.end();
  env.streams.push(q);
  return {
    opened: openedP,
    events: () => text.split('\n\n').map(b => { const name = /^event: (.+)$/m.exec(b)?.[1]; const data = /^data: (.+)$/m.exec(b)?.[1]; return name && data ? [name, JSON.parse(data)] : null; }).filter(Boolean)
  };
};
// Wait until `check()` is true, for up to 5 s.
const until = async (check, what) => {
  const end = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > end) assert.fail(`waited 5 s for ${what}`);
    await new Promise(r => setTimeout(r, 10));
  }
};
// What the page shows for `requestId` after the events it got: the last status and the
// last copy of the card, judged by the page's own rule.
const pageView = (env, events, requestId, approver) => {
  let status = null;
  let card = null;
  for (const [name, data] of events) {
    if (name === 'status') status = data;
    if ((name === 'permission' || name === 'permission-closed') && data.requestId === requestId) card = data;
  }
  return card ? permissionView(card, env.clock.t, { approver, approvals: status?.approvals ?? null }) : null;
};

test('the restart of 12-18: a page whose stream opened before the channel\'s hello gets the new status at the hello, so a card opened after it offers Allow, and no Deny-only line is logged for the approver', async () => {
  const env = await setup();
  try {
    const phone = pageStream(env, env.phone);
    await phone.opened;
    const first = phone.events().find(([n]) => n === 'status')[1];
    assert.equal(first.approvals.mode, 'deny', 'before the hello the status says Deny only (the server has no word from the channel)');
    await env.hello('allow');
    await until(() => phone.events().filter(([n]) => n === 'status').length >= 2, 'the status sent at the hello');
    assert.equal(phone.events().filter(([n]) => n === 'status').at(-1)[1].approvals.mode, 'on');
    // Ten seconds on, the lead asks (phcxd's case): the card reaches the page.
    env.clock.t += 10e3;
    assert.equal((await env.open('abcde')).status, 200);
    await until(() => phone.events().some(([n, d]) => n === 'permission' && d.requestId === 'abcde'), 'the card');
    const view = pageView(env, phone.events(), 'abcde', true);
    assert.equal(view.canAllow, true, `the page offers Allow; it said: ${JSON.stringify(view.denyOnly)}`);
    assert.ok(env.routeLogs.some(l => /^chat: the approvals changed \(on, relay allow\): the status went again to 1 open page$/.test(l)), env.routeLogs.join('\n'));
    assert.ok(!env.routeLogs.some(l => /request abcde goes out Deny only/.test(l)), 'the phone may allow, so no line');
  } finally { await env.close(); }
});

test('the cause, replayed: without the change sent at the hello, the page keeps the start\'s "deny" status and shows a card the server would allow as Deny only; the new line says so', async () => {
  const env = await setup({ hideChanges: true });
  try {
    const phone = pageStream(env, env.phone);
    await phone.opened;
    await env.hello('allow');
    env.clock.t += 10e3;
    assert.equal((await env.open('phcxd')).status, 200);
    await until(() => phone.events().some(([n, d]) => n === 'permission' && d.requestId === 'phcxd'), 'the card');
    const card = phone.events().find(([n, d]) => n === 'permission' && d.requestId === 'phcxd')[1];
    assert.equal(card.canAllow, true, 'the server would take an Allow');
    const view = pageView(env, phone.events(), 'phcxd', true);
    assert.equal(view.canAllow, false, 'and the page offers Deny only');
    assert.deepEqual(view.denyOnly, ['approvals are Deny only for now']);
    assert.ok(env.routeLogs.includes(`chat: request phcxd goes out Deny only (${DENY_ONLY_HOW.opened}) on phone: ${DENY_ONLY_WORDS.pageStatus}`), env.routeLogs.join('\n'));
    assert.ok(!env.routeLogs.some(l => l.startsWith('chat: the approvals changed')));
  } finally { await env.close(); }
});

test('a card open while the channel says Deny only is sent again when a heartbeat says allow, and upgrades to Allow; each sending is logged with its fixed words', async () => {
  // (A restart's cards come back only at the hello, lib/chat-store.mjs channelHello, so
  // no card is open before it; the relay can still change under an open card.)
  const env = await setup();
  try {
    await env.hello('deny');
    const phone = pageStream(env, env.phone);
    const ipad = pageStream(env, env.ipad);
    await phone.opened;
    await ipad.opened;
    assert.equal((await env.open('fghij')).status, 200);
    await until(() => phone.events().some(([n, d]) => n === 'permission' && d.requestId === 'fghij'), 'the card');
    assert.equal(pageView(env, phone.events(), 'fghij', true).canAllow, false, 'while the relay says deny: Deny only');
    const before = env.routeLogs.find(l => l.includes('request fghij goes out Deny only'));
    assert.equal(before, `chat: request fghij goes out Deny only (${DENY_ONLY_HOW.opened}) on phone: ${DENY_ONLY_WORDS.relayDeny} | ipad: ${DENY_ONLY_WORDS.relayDeny}; ${DENY_ONLY_WORDS.notApprover}`);
    assert.ok(!before.includes('README') && !before.includes('list'), 'no request text');
    const beat = await call({ socketPath: env.sockPath, method: 'POST', path: '/v1/heartbeat', headers: { [SESSION_HEADER]: env.token }, body: { relay: 'allow' } });
    assert.equal(beat.status, 200, beat.text);
    await until(() => phone.events().filter(([n, d]) => n === 'permission' && d.requestId === 'fghij').length >= 2, 'the card sent again');
    const after = pageView(env, phone.events(), 'fghij', true);
    assert.equal(after.canAllow, true, JSON.stringify(after.denyOnly));
    assert.equal(pageView(env, ipad.events(), 'fghij', false).canAllow, false, 'a device with no mark still may not');
    assert.ok(env.routeLogs.some(l => l === 'chat: the approvals changed (on, relay allow): the status and 1 open card went again to 2 open pages'), env.routeLogs.join('\n'));
    const resent = env.routeLogs.filter(l => l.includes(`request fghij goes out Deny only (${DENY_ONLY_HOW.resent})`));
    assert.deepEqual(resent, [`chat: request fghij goes out Deny only (${DENY_ONLY_HOW.resent}) on ipad: ${DENY_ONLY_WORDS.notApprover}`]);
    // The status went before the card, so the page never draws the new card under the old status.
    const names = phone.events().map(([n, d]) => (n === 'permission' ? `card:${d.canAllow}` : n));
    assert.deepEqual(names.slice(-2), ['status', 'card:true']);
    // A card the store is still writing down is not sent again: no page has it yet, and
    // its first send goes out as things are then (as for a redraw).
    const opening = env.store.openPermission({ requestId: 'wwwww', tool: 'Read', description: 'list', inputPreview: JSON.stringify({ file_path: '/home/owner/Projects/app/b.md' }), relayedAt: env.clock.t }, { assess: q => env.approvals.assess(q) });
    assert.equal(env.store.permission('wwwww').messageId, null, 'still being written');
    env.approvals.noteChannelRelay('deny');
    await new Promise(r => setImmediate(r));
    await opening;
    assert.ok(env.routeLogs.includes('chat: the approvals changed (deny, relay deny): the status and 1 open card went again to 2 open pages'), env.routeLogs.join('\n'));
  } finally { await env.close(); }
});

test('Deny-only lines name the page and the reason: a device with no mark, a config pattern (without its text), a page whose stream opens on the card, and no page open', async () => {
  const env = await setup({ gate: { patterns: ['plutonium'] } });
  try {
    await env.hello('allow');
    const ipad = pageStream(env, env.ipad);
    const phone = pageStream(env, env.phone);
    await ipad.opened;
    await phone.opened;
    assert.equal((await env.open('kmnop')).status, 200);
    await until(() => env.routeLogs.some(l => l.includes('request kmnop opened')), 'the open line');
    assert.ok(env.routeLogs.includes(`chat: request kmnop goes out Deny only (${DENY_ONLY_HOW.opened}) on ipad: ${DENY_ONLY_WORDS.notApprover}`), env.routeLogs.join('\n'));
    assert.equal((await env.open('qrstu', { description: 'fetch plutonium notes' })).status, 200);
    await until(() => env.routeLogs.some(l => l.includes('request qrstu goes out')), 'the pattern line');
    const pattern = env.routeLogs.find(l => l.includes('request qrstu goes out'));
    assert.equal(pattern, `chat: request qrstu goes out Deny only (${DENY_ONLY_HOW.opened}) on ipad: ${DENY_ONLY_WORDS.pattern}; ${DENY_ONLY_WORDS.notApprover} | phone: ${DENY_ONLY_WORDS.pattern}`);
    assert.ok(!pattern.includes('plutonium'));
    // A card drawn again (an exact text came, a mark) goes out again, and says so.
    assert.equal(env.store.redrawPermission(env.store.permission('kmnop')), true);
    assert.equal(env.routeLogs.at(-1), `chat: request kmnop goes out Deny only (${DENY_ONLY_HOW.changed}) on ipad: ${DENY_ONLY_WORDS.notApprover}`);
    // A page whose stream opens while the cards are open gets them, and its line.
    const late = pageStream(env, env.ipad);
    await late.opened;
    await until(() => env.routeLogs.filter(l => l.includes(DENY_ONLY_HOW.replayed)).length >= 2, 'the replay lines');
    assert.ok(env.routeLogs.includes(`chat: request kmnop goes out Deny only (${DENY_ONLY_HOW.replayed}) on ipad: ${DENY_ONLY_WORDS.notApprover}`));
    // No page open, and the channel says Deny only: the server's reason alone.
    for (const q of env.streams) q.destroy();
    for (let i = 0; i < 100; i++) {
      const st = await call({ port: env.port, path: '/api/chat/status', headers: { host: PAGE_HOST, cookie: env.phone } });
      if (st.json?.streams === 0) break;
      await new Promise(r => setTimeout(r, 20));
    }
    assert.equal((await call({ socketPath: env.sockPath, method: 'POST', path: '/v1/heartbeat', headers: { [SESSION_HEADER]: env.token }, body: { relay: 'deny' } })).status, 200);
    await new Promise(r => setImmediate(r));
    assert.ok(env.routeLogs.includes('chat: the approvals changed (deny, relay deny): the status and 2 open cards went again to 0 open pages'), env.routeLogs.join('\n'));
    assert.equal((await env.open('vwxyz')).status, 200);
    await until(() => env.routeLogs.some(l => l.includes('request vwxyz goes out')), 'the no-page line');
    assert.ok(env.routeLogs.includes(`chat: request vwxyz goes out Deny only (${DENY_ONLY_HOW.opened}) on ${NO_PAGE_OPEN}: ${DENY_ONLY_WORDS.relayDeny}`), env.routeLogs.join('\n'));
  } finally { await env.close(); }
});
