// What a card is (NEXT §187), joined up as server.mjs joins it: the card's line on the
// page's routes, the approval push's words and its short wait for the exact text, the
// event to the lead, and the log line. Own servers on own sockets; every name, path and
// command is invented, and nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createECDH, randomBytes } from 'node:crypto';
import { createApprovals, shownHash } from '../lib/approvals.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { createChatRoutes, createAdminRouter, cardLineOf } from '../lib/chat-routes.mjs';
import { createPushService, payloadFor, BODIES, CARD_TEXT_MAX_MS, APPROVAL_REPEAT_MS } from '../lib/chat-push.mjs';
import { createCardLines, isCardPush, goingNow, whoNow, CHANGE_WORDS } from '../lib/card-line.mjs';
import { EXACT_WINDOW_AFTER_MS } from '../lib/exact-commands.mjs';
import { checkCard, cardText } from '../lib/events.mjs';
import { stuckCards, cardWaits } from '../lib/approval-wait.mjs';
import { vapidKeys, newVapidKeys, decrypt, b64u } from '../lib/webpush.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3;
const HOME = '/home/owner';
const PAGE_HOST = 'jos.example.test';
const PAGE = { host: PAGE_HOST, origin: `https://${PAGE_HOST}`, 'sec-fetch-site': 'same-origin' };
const READ = 'cat /home/owner/Projects/app/notes.txt';
const WORDS = 'See how far the invented job is';

const call = ({ port, socketPath, method = 'GET', path, headers = {}, body }) => new Promise((resolve, reject) => {
  const raw = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const req = request({ ...(socketPath ? { socketPath } : { host: '127.0.0.1', port }), method, path, headers: { ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': raw.length } : {}), ...headers } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { json = null; } resolve({ status: res.statusCode, text, json }); });
  });
  req.on('error', reject);
  if (raw) req.write(raw);
  req.end();
});

// The chat's parts with a push service whose sends the test reads and whose timers it runs.
async function setup({ exactMode = true, cardWords = undefined, who = () => null, going = () => null, mode = 'on', askerWait = () => 0, names = false } = {}) {
  const env = { clock: { t: 1794380000000 }, logs: [], sent: [], timers: [], said: [], storeEvents: [], who, going };
  env.dir = await mkdtemp(join(tmpdir(), 'card-line-'));
  const now = () => env.clock.t;
  env.store = createChatStore({ dir: join(env.dir, 'chat'), now });
  await env.store.load();
  env.devices = createDeviceStore({ path: join(env.dir, 'devices.json'), now, onEvent: () => {} });
  await env.devices.load();
  env.approvals = createApprovals({ mode, killPath: '/k/approvals-off', exists: () => false, now, onEvent: () => {}, home: HOME, realpath: () => null, isLead: () => true, isLink: () => false, isExecutable: () => false, cards: env.store, bash: 'exact', rules: 'parity', isLeadSession: id => id === 'lead' });
  env.lines = createCardLines({ store: env.store, lead: 'Jarvis', who: p => env.who(p), going: () => env.going(), exactMode: () => exactMode, askerWait, names: () => names, home: HOME, now, log: l => env.said.push(l) });
  env.store.subscribe(e => { env.storeEvents.push(e); if (e?.type === 'permission-closed') env.lines.ended(e.request); });
  env.socket = createSocketRouter({ store: env.store, now, onEvent: () => {}, log: () => {}, pingMs: 60, approvals: env.approvals, verifyRestart: async () => ({ ok: true }) });
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [PAGE_HOST] }, now, onEvent: () => {}, log: l => env.logs.push(l), pingMs: 60, approvals: env.approvals, cardLines: env.lines });
  env.sockPath = join(env.dir, 'c.sock');
  env.adminPath = join(env.dir, 'a.sock');
  env.servers = [createServer((q, s) => env.socket.handler(q, s)), createServer((q, s) => createAdminRouter({ devices: env.devices, onEvent: () => {} })(q, s)), createServer((q, s) => env.routes.handler(q, s))];
  await new Promise(r => env.servers[0].listen(env.sockPath, r));
  await new Promise(r => env.servers[1].listen(env.adminPath, r));
  await new Promise(r => env.servers[2].listen(0, '127.0.0.1', r));
  env.port = env.servers[2].address().port;
  const s = await env.devices.start('phone');
  await env.devices.approve(s.code, { by: 'test' });
  env.phone = `${COOKIE_NAME}=${(await env.devices.status(`${PAIR_COOKIE_NAME}=${s.pairToken}`)).token}`;
  await call({ socketPath: env.adminPath, method: 'POST', path: '/admin/approver', body: { device: 'phone', on: true } });
  const h = await call({ socketPath: env.sockPath, method: 'POST', path: '/v1/hello', body: { pid: 1, relay: 'allow' } });
  env.unix = opts => call({ socketPath: env.sockPath, ...opts, headers: { [SESSION_HEADER]: h.json.token } });
  // The one device that takes pushes, and what the push service was handed for it.
  const e = createECDH('prime256v1');
  e.generateKeys();
  const auth = b64u(randomBytes(16));
  const target = { id: 'd1', name: 'phone', push: { endpoint: `https://web.push.apple.com/${randomBytes(6).toString('hex')}`, expirationTime: null, keys: { p256dh: b64u(e.getPublicKey()), auth }, origin: `https://${PAGE_HOST}` } };
  env.push = createPushService({
    devices: { pushTargets: () => [target], dropPush: async () => true }, store: env.store, socket: { status: () => ({ channelConnected: true, lastHeartbeatAt: env.clock.t }) }, lastStream: () => null,
    vapid: { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' }, now, log: l => env.logs.push(l), startedAt: env.clock.t, checkMs: 3600e3,
    fetchImpl: async (url, init) => { env.sent.push({ url, init }); return { status: 201, arrayBuffer: async () => new ArrayBuffer(0) }; },
    setTimer: (fn, ms) => { const t = { fn, ms, at: env.clock.t + ms, done: false }; env.timers.push(t); return t; },
    clearTimer: t => { t.done = true; }, mono: now,
    cardWords: cardWords === undefined ? { body: () => env.lines.pushBody(), wait: p => env.lines.pushWait(p) } : cardWords
  });
  env.pushes = async () => { await env.push.idle(); return env.sent.map(x => ({ ...JSON.parse(decrypt({ body: x.init.body, uaPrivate: e.getPrivateKey(), authSecret: auth })), headers: x.init.headers })); };
  env.advance = async ms => { env.clock.t += ms; for (const t of env.timers) if (!t.done && t.at <= env.clock.t) { t.done = true; t.fn(); } await env.push.idle(); };
  env.open = (requestId, preview, extra = {}) => env.unix({ method: 'POST', path: '/v1/permission-request', body: { requestId, tool: 'command' in preview ? 'Bash' : 'Read', description: 'Claude Code\'s own words', inputPreview: JSON.stringify(preview), relayedAt: env.clock.t, ...extra } });
  env.report = command => env.approvals.noteExact({ sessionId: 'lead', command });
  env.shown = id => { const p = env.store.permission(id); return shownHash(p.tool, p.description, p.inputPreview, p.exact, p.exactNote); };
  env.tap = (id, behavior, shown = env.shown(id)) => call({ port: env.port, method: 'POST', path: `/api/chat/permission/${id}`, headers: { ...PAGE, cookie: env.phone }, body: { behavior, shown } });
  env.status = async () => (await call({ port: env.port, path: '/api/chat/status', headers: { host: PAGE_HOST, cookie: env.phone } })).json;
  env.close = async () => { env.push.stop(); for (const s2 of env.servers) { s2.closeAllConnections?.(); await new Promise(r => s2.close(r)); } await rm(env.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); };
  return env;
}

test('the page gets an open card with its line; the hash a verdict carries does not cover it, so an older page\'s Allow is taken as before', async () => {
  const env = await setup();
  try {
    env.report(READ);
    assert.equal((await env.open('abcde', { command: READ, description: WORDS })).status, 200);
    const open = (await env.status()).openPermission;
    assert.deepEqual(open.line, { v: 1, kind: 'reads', lead: 'Jarvis', who: null, for: WORDS });
    assert.equal(open.exact, READ);
    // Whose it is, found later: the same card, the same hash.
    const before = env.shown('abcde');
    env.who = () => ({ own: true });
    env.going = () => ({ builds: 2, reviews: 0 });
    assert.equal(env.lines.refresh(), 1);
    assert.deepEqual((await env.status()).openPermission.line, { v: 1, kind: 'reads', lead: 'Jarvis', who: 'lead', for: WORDS, builds: 2, reviews: 0 });
    assert.equal(env.shown('abcde'), before);
    // A page that knows nothing of the line sends the hash of what it drew.
    const res = await env.tap('abcde', 'allow', before);
    assert.equal(res.status, 200, res.text);
    assert.equal((await env.status()).openPermission, null);
    // Closed: no line any more, and one log line, with nothing of the command or its words.
    assert.deepEqual(cardLineOf(env.lines, env.store.permission('abcde')), {});
    assert.deepEqual(env.said, ['card-line: request abcde allowed after 0 min: reads, the lead\'s own']);
  } finally { await env.close(); }
});

test('a line that changes something and holds more says so on the card, in the push and in the log', async () => {
  const env = await setup();
  try {
    const MORE = 'rm -f /home/owner/Projects/app/a && ./deploy.sh --prod';
    await env.open('abcde', { command: MORE, description: WORDS });
    assert.equal(env.report(MORE), 'kept');
    assert.deepEqual((await env.status()).openPermission.line, { v: 1, kind: 'changes', what: ['delete'], more: true, lead: 'Jarvis', who: null, for: WORDS });
    assert.deepEqual((await env.pushes()).map(p => p.notification.body), ['Changes something: deletes something, and more it can\'t tell from here. It waits until you answer.']);
    assert.equal((await env.tap('abcde', 'deny')).status, 200);
    assert.deepEqual(env.said, ['card-line: request abcde denied after 0 min: changes (delete, and more), asker not known']);
    // Nothing more beside a sign: no such word.
    await env.advance(APPROVAL_REPEAT_MS);
    const ONLY = 'rm -f /home/owner/Projects/app/a';
    await env.open('fghij', { command: ONLY });
    assert.equal(env.report(ONLY), 'kept');
    assert.deepEqual((await env.status()).openPermission.line, { v: 1, kind: 'changes', what: ['delete'], lead: 'Jarvis', who: null, for: 'Claude Code\'s own words' });
    assert.equal((await env.pushes()).at(-1).notification.body, 'Changes something: deletes something. It waits until you answer.');
    // The event to the lead gets the same word from the card's kind.
    assert.deepEqual(env.lines.kindOf(env.store.permission('fghij')), { kind: 'changes', what: ['delete'], more: false });
  } finally { await env.close(); }
});

test('the mark changes nothing about Allow or Deny: a card marked "changes" or "can\'t tell" offers what it offered, and "only reads" opens no Allow the gate holds shut', async () => {
  const env = await setup();
  try {
    const cmd = 'rm -rf /home/owner/Projects/app/build';
    env.report(cmd);
    await env.open('abcde', { command: cmd });
    const open = (await env.status()).openPermission;
    assert.deepEqual([open.line.kind, open.line.what, open.canAllow], ['changes', ['delete'], true]);
    assert.equal((await env.tap('abcde', 'allow')).status, 200);
  } finally { await env.close(); }
  // Where the page may only deny, a card that only reads is Deny-only like any other.
  const deny = await setup({ mode: 'deny' });
  try {
    deny.report(READ);
    await deny.open('fghij', { command: READ });
    const open = (await deny.status()).openPermission;
    assert.deepEqual([open.line.kind, open.canAllow], ['reads', false]);
    assert.equal((await deny.tap('fghij', 'allow')).status, 403);
    assert.equal(deny.store.permission('fghij').state, 'open', 'and nothing answered it');
    assert.equal((await deny.tap('fghij', 'deny')).status, 200);
  } finally { await deny.close(); }
});

test('with no line to make, the card goes as it always did', async () => {
  const p = { requestId: 'abcde', state: 'open' };
  assert.deepEqual(cardLineOf(null, p), {});
  assert.deepEqual(cardLineOf({ lineOf: () => { throw new Error('x'); } }, p), {});
  assert.deepEqual(cardLineOf({ lineOf: () => null }, p), {});
  assert.deepEqual(cardLineOf({ lineOf: () => 'text' }, p), {});
  assert.deepEqual(cardLineOf({ lineOf: () => ({ v: 1 }) }, { ...p, state: 'allowed' }), {});
  assert.deepEqual(cardLineOf({ lineOf: () => ({ v: 1 }) }, p), { line: { v: 1 } });
});

test('a new Bash card\'s push waits for the exact text, then says the kind in fixed words: nothing of the command or its description', async () => {
  const env = await setup();
  try {
    await env.open('abcde', { command: READ, description: WORDS });
    assert.deepEqual(await env.pushes(), [], 'held for the text');
    assert.deepEqual(env.timers.filter(t => !t.done).map(t => t.ms), [EXACT_WINDOW_AFTER_MS]);
    env.clock.t += 6;
    assert.equal(env.report(READ), 'kept');
    const got = await env.pushes();
    assert.equal(got.length, 1);
    assert.equal(got[0].notification.body, 'Only reads. It waits until you answer.');
    assert.deepEqual([got[0].notification.title, got[0].headers.Urgency, got[0].headers.Topic], ['Jarvis', 'high', 'jos-approval']);
    for (const word of ['cat', 'notes', 'invented', 'Claude Code', 'Bash']) assert.ok(!JSON.stringify(got[0].notification).includes(word), word);
    // The wait is over: its timer does nothing more, and a later change of the card pushes nothing.
    await env.advance(EXACT_WINDOW_AFTER_MS + APPROVAL_REPEAT_MS);
    env.who = () => ({ own: true });
    assert.equal(env.lines.refresh(), 1);
    await env.advance(APPROVAL_REPEAT_MS + 1000);
    assert.equal((await env.pushes()).length, 1);
  } finally { await env.close(); }
});

test('no exact text within 2 s: the push goes then and says it can\'t tell; a card answered meanwhile gets none', async () => {
  const env = await setup();
  try {
    await env.open('abcde', { command: READ });
    await env.advance(EXACT_WINDOW_AFTER_MS - 1);
    assert.deepEqual(await env.pushes(), []);
    await env.advance(1);
    assert.deepEqual((await env.pushes()).map(p => p.notification.body), ['Can\'t tell from here what it does. It waits until you answer.']);
    assert.equal((await env.tap('abcde', 'deny')).status, 200);
    await env.advance(APPROVAL_REPEAT_MS);
    await env.open('fghij', { command: READ });
    assert.equal((await env.tap('fghij', 'deny')).status, 200);
    await env.advance(EXACT_WINDOW_AFTER_MS + APPROVAL_REPEAT_MS);
    assert.equal((await env.pushes()).length, 1, 'nothing for the one answered inside its wait');
    // A push service that stops takes its waiting pushes with it.
    await env.advance(APPROVAL_REPEAT_MS);
    await env.open('klmno', { command: READ });
    assert.equal(env.timers.filter(t => !t.done && t.ms === EXACT_WINDOW_AFTER_MS).length, 1);
    env.push.stop();
    assert.equal(env.timers.filter(t => !t.done && t.ms === EXACT_WINDOW_AFTER_MS).length, 0);
  } finally { await env.close(); }
});

test('a lead with no plain name: nobody is named, on the card or in the push', async () => {
  const lines = createCardLines({ store: { openPermissions: () => [] }, lead: 'Jar<b>vis', who: () => ({ own: true }), going: () => ({ builds: 2, reviews: 0 }) });
  const line = lines.lineOf({ requestId: 'abcde', tool: 'Read', state: 'open', relayedAt: 1, inputPreview: JSON.stringify({ file_path: '/srv/app/notes.txt' }) });
  assert.deepEqual(line, { v: 1, kind: 'reads', who: null });
});

test('no wait where no text can still come: a report that already spoke, another tool, and Bash cards without the hook', async () => {
  const env = await setup();
  try {
    env.report(READ);
    await env.open('abcde', { command: READ });
    assert.deepEqual((await env.pushes()).map(p => p.notification.body), ['Only reads. It waits until you answer.']);
    assert.equal((await env.tap('abcde', 'deny')).status, 200);
    await env.advance(APPROVAL_REPEAT_MS);
    await env.open('fghij', { file_path: '/home/owner/Projects/app/README.md' });
    assert.equal((await env.pushes()).length, 2, 'a Read card: at once');
    assert.equal(env.timers.filter(t => !t.done && t.ms === EXACT_WINDOW_AFTER_MS).length, 0);
  } finally { await env.close(); }
  const off = await setup({ exactMode: false });
  try {
    await off.open('abcde', { command: READ });
    assert.deepEqual((await off.pushes()).map(p => p.notification.body), ['Can\'t tell from here what it does. It waits until you answer.']);
  } finally { await off.close(); }
});

// Who asked, by the lead's prompt hook (lib/card-asker.mjs), comes a moment after the card, as
// the exact text does: the one notification waits for both, whichever is first.
test('the push waits for who asked as well as for the exact text, in either order, and goes without the name after half a second', async () => {
  for (const first of ['text', 'name']) {
    let wait = 500;
    const env = await setup({ askerWait: () => wait });
    const name = () => { wait = 0; env.who = () => ({ own: false, run: 'Builder' }); assert.equal(env.lines.refresh(), 1); };
    const text = () => assert.equal(env.report(READ), 'kept');
    try {
      await env.open('abcde', { command: READ });
      await env.status();
      (first === 'text' ? text : name)();
      assert.deepEqual(await env.pushes(), [], `${first} alone does not send it`);
      (first === 'text' ? name : text)();
      assert.deepEqual((await env.pushes()).map(p => p.notification.body), ['Only reads. Only Builder waits until you answer.'], first);
      await env.advance(EXACT_WINDOW_AFTER_MS + APPROVAL_REPEAT_MS);
      assert.equal((await env.pushes()).length, 1, 'one notification a card');
    } finally { await env.close(); }
  }
  const env = await setup({ askerWait: () => 500 });
  try {
    await env.open('abcde', { command: READ });
    await env.status();
    env.report(READ);
    await env.advance(499);
    assert.deepEqual(await env.pushes(), []);
    await env.advance(1);
    assert.deepEqual((await env.pushes()).map(p => p.notification.body), ['Only reads. It waits until you answer.'], 'no name: the push goes as before');
    // A name that comes only now is drawn, and rings nothing.
    env.who = () => ({ own: false, run: 'Builder' });
    assert.equal(env.lines.refresh(), 1);
    await env.advance(APPROVAL_REPEAT_MS);
    assert.equal((await env.pushes()).length, 1);
  } finally { await env.close(); }
  // A wait that fails is no wait, and the one for the text stays.
  for (const exactMode of [false, true]) {
    const bad = await setup({ exactMode, askerWait: () => { throw new Error('invented'); } });
    try {
      await bad.open('abcde', { command: READ });
      assert.equal((await bad.pushes()).length, exactMode ? 0 : 1);
    } finally { await bad.close(); }
  }
});

// A night card refuses itself after two minutes, and may turn back into an ordinary one while its
// notification still waits: one notification all the same, and with the time the card then has.
test('a card with the night\'s two minutes: one push, with the name and its time, also when it gets the ordinary time while the push waits', async () => {
  const LIMIT = 15 * MIN, SHORT = 2 * MIN;
  for (const back of [false, true]) {
    let wait = 500;
    const env = await setup({ askerWait: () => wait });
    try {
      env.store.setPermissionHold(LIMIT, { refuses: LIMIT, away: SHORT });
      await env.advance(61 * MIN);
      env.store.noteChannelAlive();
      const p = await env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'Invented', inputPreview: JSON.stringify({ command: READ }), relayedAt: env.clock.t }, { nobodyHere: () => true });
      assert.equal(p.away, true);
      await env.status();
      if (back) {
        env.store.setPermissionHold(LIMIT, { refuses: LIMIT, away: SHORT });
        assert.equal(p.away, false);
        assert.deepEqual(await env.pushes(), [], 'its redraw does not end the wait');
      }
      env.report(READ);
      assert.deepEqual(await env.pushes(), []);
      wait = 0;
      env.who = () => ({ own: false, run: 'Builder' });
      assert.equal(env.lines.refresh(), 1);
      const got = await env.pushes();
      assert.equal(got.length, 1);
      assert.match(got[0].notification.body, /^Only reads\. Only Builder waits on it until \d+:\d\d [ap]m\.$/);
      assert.equal(got[0].notification.body, env.lines.pushBody());
      assert.equal(env.store.publicPermission(p).refusesAt - p.relayedAt, back ? LIMIT : SHORT);
      env.who = () => null;
      env.lines.refresh();
      if (!back) env.store.setPermissionHold(LIMIT, { refuses: LIMIT, away: SHORT });
      await env.advance(MIN);
      assert.equal((await env.pushes()).length, 1, 'one notification a card');
    } finally { await env.close(); }
  }
});

test('a landing card: the push waits for its text and its name, once, and says what it is and who waits', async () => {
  let wait = 500;
  const env = await setup({ askerWait: () => wait, names: true });
  try {
    const LAND = `${HOME}/Projects/jarvis/bin/commit-check-card ${HOME}/Projects/app --commit 'Invented words' --tree ${'0'.repeat(40)} --land main`;
    await env.open('abcde', { command: LAND });
    await env.status();
    wait = 0;
    env.who = () => ({ own: true });
    assert.equal(env.lines.refresh(), 1);
    assert.deepEqual(await env.pushes(), [], 'the name alone does not send it');
    assert.equal(env.report(LAND), 'kept');
    assert.deepEqual((await env.pushes()).map(p => p.notification.body), ['Lands and pushes a commit. Jarvis waits until you answer.']);
    await env.advance(EXACT_WINDOW_AFTER_MS + APPROVAL_REPEAT_MS);
    assert.equal((await env.pushes()).length, 1);
  } finally { await env.close(); }
});

test('who asked is a label: with it, without it or with a wrong one, the card asks the same, offers the same and takes the same answer', async () => {
  const seen = [];
  for (const who of [null, { own: true }, { own: false, run: 'Builder' }, { own: false, run: null }]) {
    const env = await setup({ who: () => who });
    try {
      env.report(READ);
      await env.open('abcde', { command: READ });
      const { line, messageId: _messageId, ...rest } = (await env.status()).openPermission;
      seen.push({ rest, shown: env.shown('abcde'), kind: line.kind });
      assert.equal((await env.tap('abcde', 'allow')).status, 200);
      assert.equal(env.store.permission('abcde').state, 'allowed');
    } finally { await env.close(); }
  }
  for (const s of seen.slice(1)) assert.deepEqual(s, seen[0]);
});

test('while the rule is on, the push and the line say when the card refuses itself, and while it is off neither names a time', async () => {
  const env = await setup();
  try {
    env.store.setPermissionHold(10 * MIN, { refuses: 15 * MIN });
    env.report(READ);
    await env.open('abcde', { command: READ });
    const at = (await env.status()).openPermission.refusesAt;
    assert.equal(at, env.clock.t + 15 * MIN);
    const clock = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase().replace(/\u202f/g, ' ');
    assert.deepEqual((await env.pushes()).map(p => p.notification.body), [`Only reads. It refuses itself at ${clock}.`]);
    // The rule goes off in the running channel: the card stays, and its words follow.
    env.store.setPermissionHold(10 * MIN, { refuses: null });
    assert.equal('refusesAt' in (await env.status()).openPermission, false);
    assert.equal(env.lines.pushBody(), 'Only reads. It waits until you answer.');
  } finally { await env.close(); }
});

test('two cards open: the push says how many, and neither line counts what goes on', async () => {
  const env = await setup({ who: () => ({ own: true }), going: () => ({ builds: 2, reviews: 1 }) });
  try {
    env.report(READ);
    await env.open('abcde', { command: READ });
    assert.equal((await env.status()).openPermission.line.builds, 2);
    await env.advance(APPROVAL_REPEAT_MS);
    await env.open('fghij', { file_path: '/home/owner/Projects/app/README.md' });
    const got = await env.pushes();
    assert.deepEqual(got.map(p => p.notification.body), ['Only reads. Jarvis waits until you answer.', '2 approvals wait. All only read.']);
    assert.equal('builds' in (await env.status()).openPermission.line, false);
  } finally { await env.close(); }
});

test('words that fail or are not in the fixed shape go as the old line, and a wait that fails or is too long never holds the push back', async () => {
  for (const [name, cardWords, body] of [
    ['a body that throws', { body: () => { throw new Error('x'); }, wait: () => 0 }, BODIES.approval],
    ['a body with a command in it', { body: () => 'Only reads. cat /home/owner/x', wait: () => 0 }, BODIES.approval],
    ['a body that is no text', { body: () => ({ text: 'x' }), wait: () => 0 }, BODIES.approval],
    ['a wait that throws', { body: () => 'Only reads. It waits until you answer.', wait: () => { throw new Error('x'); } }, 'Only reads. It waits until you answer.'],
    ['a wait that is no number', { body: () => null, wait: () => 'soon' }, BODIES.approval],
    ['none given', null, BODIES.approval]
  ]) {
    const env = await setup({ cardWords });
    try {
      await env.open('abcde', { command: READ });
      assert.deepEqual((await env.pushes()).map(p => p.notification.body), [body], name);
    } finally { await env.close(); }
  }
  const long = await setup({ cardWords: { body: () => null, wait: () => 3600e3 } });
  try {
    await long.open('abcde', { command: READ });
    assert.deepEqual(long.timers.filter(t => !t.done).map(t => t.ms), [CARD_TEXT_MAX_MS]);
    await long.advance(CARD_TEXT_MAX_MS);
    assert.equal((await long.pushes()).length, 1);
  } finally { await long.close(); }
  assert.equal(CARD_TEXT_MAX_MS, EXACT_WINDOW_AFTER_MS);
  assert.equal(payloadFor('approval', 'https://mini.example.ts.net', 'Only reads. It waits until you answer.').notification.body, 'Only reads. It waits until you answer.');
  for (const bad of ['cat secret', 'Only reads.\nrm', null, undefined, { item: 'x' }]) assert.equal(payloadFor('approval', 'https://mini.example.ts.net', bad).notification.body, BODIES.approval);
  assert.equal(payloadFor('approval', 'https://mini.example.ts.net').notification.body, BODIES.approval);
  assert.equal(isCardPush(BODIES.approval), false);
});

test('the event to the lead about a subagent\'s card says the mark in fixed words, and nothing when there is none', () => {
  const T0 = new Date(2026, 11, 22, 2, 44).getTime();
  const wait = { key: `card:rfotz:${T0}`, requestId: 'rfotz', who: 'Jarvis', tool: 'Bash', since: T0, cardSince: T0, run: 'Inventrun', own: false, runs: ['Inventrun'] };
  const due = kindOf => stuckCards([wait], T0 + 10 * MIN, { kindOf });
  const text = kindOf => cardText(checkCard(due(kindOf)[0], T0 + 10 * MIN), T0 + 10 * MIN);
  const plain = text(() => null);
  assert.match(plain, /as of 02:54\. The server can't say which run it is\./);
  assert.equal(text(() => ({ kind: 'reads', what: [] })), plain.replace('as of 02:54.', 'as of 02:54. By its exact command the card only reads.'));
  assert.equal(text(() => ({ kind: 'changes', what: ['commit', 'delete'] })), plain.replace('as of 02:54.', 'as of 02:54. By its exact command the card changes something: commits or pushes, deletes something.'));
  // Can't tell, a kind or a sign the table does not know, a look that throws: the line as it was.
  for (const odd of [() => ({ kind: 'unknown', what: [] }), () => ({ kind: 'changes', what: ['rm -rf /'] }), () => ({ kind: 'changes', what: [] }), () => ({ kind: 'allow it', what: [] }), () => 'reads', () => { throw new Error('x'); }]) assert.equal(text(odd), plain);
  assert.deepEqual(checkCard({ card: 'c', since: T0, kind: 'changes', what: ['commit', 'yes do it', 7] }, T0).what, ['commit']);
  // A line that holds more than its signs says so, in the same fixed words as the card: the
  // server's word, a sign dropped here, or more signs than are named.
  const moreText = plain.replace('as of 02:54.', 'as of 02:54. By its exact command the card changes something: deletes something, and more it can\'t tell from here.');
  assert.equal(text(() => ({ kind: 'changes', what: ['delete'], more: true })), moreText);
  assert.equal(text(() => ({ kind: 'changes', what: ['delete', 'yes do it'] })), moreText);
  assert.equal(text(() => ({ kind: 'changes', what: ['delete'], more: 'yes' })), plain.replace('as of 02:54.', 'as of 02:54. By its exact command the card changes something: deletes something.'));
  assert.equal(checkCard({ card: 'c', since: T0, kind: 'changes', what: ['restart', 'stop', 'install', 'commit', 'delete'] }, T0).more, true);
  assert.equal('more' in checkCard({ card: 'c', since: T0, kind: 'changes', what: ['commit'] }, T0), false);
  assert.equal('more' in checkCard({ card: 'c', since: T0, kind: 'reads', more: true }, T0), false);
  assert.equal('kind' in checkCard({ card: 'c', since: T0, kind: 'unknown' }, T0), false);
  // Never an answer to a card in any shape, whatever the signs.
  const every = text(() => ({ kind: 'changes', what: Object.keys(CHANGE_WORDS).slice(0, 4) }));
  for (const words of Object.values(CHANGE_WORDS)) assert.ok(!/\b(?:allow|allowed|approve|approved|deny|stop|please|must|should)\b/i.test(words), words);
  assert.ok(!every.includes('\n') && every.length < 520, String(every.length));
});

test('what goes on meanwhile is counted only from a whole, current reading of the live runs', () => {
  const run = (kind, extra = {}) => ({ id: 'r', kind, direct: false, session: 's1', ...extra });
  const panel = (runs, extra = {}) => ({ status: 'ok', data: { liveAgents: { runs, more: 0, unplaced: 0, ...extra } } });
  const whole = { mayHide: () => false };
  assert.deepEqual(goingNow(panel([run('build'), run('build'), run('review'), run('other')]), whole), { builds: 2, reviews: 1 });
  assert.deepEqual(goingNow(panel([]), whole), { builds: 0, reviews: 0 });
  assert.equal(goingNow(panel([run('build')])), null, 'nothing says the read was whole');
  assert.equal(goingNow(panel([run('build')]), { mayHide: () => true }), null);
  assert.equal(goingNow(panel([run('build')]), { mayHide: () => { throw new Error('x'); } }), null);
  assert.equal(goingNow(panel([run('build')]), { mayHide: () => undefined }), null, 'only a plain no says nothing is hidden');
  assert.equal(goingNow({ ...panel([run('build')]), status: 'stale' }, whole), null);
  assert.equal(goingNow(panel([run('build')], { more: 1 }), whole), null);
  assert.equal(goingNow(panel([run('build')], { more: undefined }), whole), null);
  assert.equal(goingNow(panel([run('build')], { unplaced: 1 }), whole), null, 'a live subagent with no row');
  assert.equal(goingNow(panel([run('build')], { unplaced: null }), whole), null);
  assert.deepEqual(goingNow(panel([run('build', { session: null })], { unplaced: 1 }), whole), { builds: 1, reviews: 0 }, 'the one unplaced is the row with no session');
  assert.equal(goingNow(panel([run('new-kind')]), whole), null);
  assert.equal(goingNow(panel([null]), whole), null);
  for (const bad of [null, undefined, {}, { status: 'ok' }, { status: 'ok', data: {} }, { status: 'ok', data: { liveAgents: { runs: 'x', more: 0, unplaced: 0 } } }]) assert.equal(goingNow(bad, whole), null);
});

test('whose card: the lead\'s own only when no subagent may be it too, a subagent\'s by its one name, else not known', () => {
  const T0 = 1794380000000;
  const p = { requestId: 'abcde', tool: 'Bash', relayedAt: T0 };
  const waitOf = threads => cardWaits([p], { threadsOf: () => threads, leadName: 'Jarvis', typeOf: (sid, key) => key, rosterName: t => ({ ultron: 'Ultron', pepper: 'Pepper' })[t] ?? null })[0];
  const lead = { sessionId: 's1', agent: null }, ultron = { sessionId: 's1', agent: 'ultron' }, pepper = { sessionId: 's1', agent: 'pepper' }, other = { sessionId: 's1', agent: 'someone' };
  assert.deepEqual(whoNow(waitOf([lead])), { own: true });
  assert.equal(whoNow(waitOf([lead, ultron])), null, 'it may be either');
  assert.deepEqual(whoNow(waitOf([ultron]), { kindOf: () => 'review' }), { own: false, run: 'Ultron', runKind: 'review' });
  assert.deepEqual(whoNow(waitOf([ultron, pepper])), { own: false, run: null, runKind: null });
  assert.deepEqual(whoNow(waitOf([other])), { own: false, run: null, runKind: null });
  assert.deepEqual(whoNow(waitOf([ultron]), { kindOf: () => { throw new Error('x'); } }), { own: false, run: 'Ultron', runKind: null });
  assert.equal(whoNow(waitOf(null)), null, 'its threads are not found yet');
  assert.equal(whoNow(waitOf([])), null);
  for (const bad of [null, undefined, 'x', {}, { own: true }, { own: 'yes', runs: [] }]) assert.equal(whoNow(bad), null);
});

test('server.mjs joins the parts: the routes and the push get the lines, a card\'s end is logged, and the restart sign is this service\'s own label', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  assert.match(src, /cardLines = createCardLines\(\{\s*store: chatStore, lead: LEAD_NAME,/);
  assert.match(src, /who: p => cardAsker\.whose\(p, answeredElsewhere\?\.refsOf\(p\.requestId\) \?\? null, whoNow\(cardWaits\(\[p\], \{ threadsOf: id => answeredElsewhere\?\.refsOf\(id\) \?\? null, leadName: LEAD_NAME, typeOf: [^\n]*, rosterName: runName \}\)\[0\], \{ kindOf: \(\) => cardRunKind\(p\) \}\)\),/);
  assert.match(src, /going: \(\) => goingNow\(cache\.get\('sessions', Date\.now\(\)\), \{ mayHide: sessionsMayHideRun \}\),/);
  assert.match(src, /exactMode: \(\) => approvals\.bashMode === 'exact' && approvals\.serverMode\(\) !== 'off',/);
  assert.match(src, /ownLabel: process\.ppid === 1 \? process\.env\.XPC_SERVICE_NAME \?\? null : null\s*\}\);/);
  assert.match(src, /chatStore\.subscribe\(e => \{ if \(e\?\.type === 'permission-closed'\) cardLines\.ended\(e\.request\); \}\);/);
  assert.match(src, /setInterval\(\(\) => \{ try \{ if \(chatStore\.openPermissions\(\)\.length > 0\) cardLines\.refresh\(\); \} catch \{[^}]*\} \}, CARD_LINE_LOOK_MS\)\.unref\(\);/);
  assert.match(src, /const push = createPushService\(\{[^\n]* cardWords: \{ body: \(\) => cardLines\.pushBody\(\), wait: p => cardLines\.pushWait\(p\) \}, /);
  assert.match(src, /chat = createChatRoutes\(\{ store: chatStore, [^\n]*\bapprovals, cardLines, /);
  // Nothing in the gate or the store reads the mark.
  for (const file of ['approvals.mjs', 'chat-store.mjs', 'chat-socket.mjs', 'exact-commands.mjs', 'card-watch.mjs', 'answered-elsewhere.mjs', 'answered-here.mjs']) {
    const lib = await readFile(new URL(`../lib/${file}`, import.meta.url), 'utf8');
    assert.ok(!/card-line|cardLines|cardKind|commandKind/.test(lib), file);
  }
});

guardLivePort(test, assert);
