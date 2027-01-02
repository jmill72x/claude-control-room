// Web Push for the chat (lib/chat-push.mjs and the /api/push routes): which events
// push, to which devices, the 10 s rule, what is said, deleting a gone
// subscription, alerting on a 403, and the routes. A fake fetch records each push
// and the test decrypts it as the device would. Last, one end to end over a real
// loopback "push service". Every name and message here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createECDH, randomBytes } from 'node:crypto';
import { makeChatEnv, openStream } from './helpers/chat-env.mjs';
import { RECOVER_LINE } from '../lib/recover-command.mjs';
import { createPushService, readPushConfig, payloadFor, BODIES, LIMIT_FALLBACK, CHAT_QUIET_MS, CHAT_REPEAT_MS, OFFLINE_AFTER_MS, APPROVAL_REPEAT_MS, SHORT_REPEAT_MS, SHORT_OVER_MS, SEND_CONCURRENCY, SEND_QUEUE_MAX, ALERT_TTL_S } from '../lib/chat-push.mjs';
import { cardId, createApprovalReminders } from '../lib/approval-wait.mjs';
import { NOT_READ_TEXT } from '../lib/limit-warnings.mjs';
import { BOARD_OFF_WORDS, BOARD_CHANGED_WORDS } from '../lib/board-token-push.mjs';
import { NTFY, ntfyNote } from '../lib/ntfy-note.mjs';
import { notificationOrigin } from '../lib/chat-routes.mjs';
import { vapidKeys, newVapidKeys, decrypt, verifyVapidJwt, b64u } from '../lib/webpush.mjs';

const SEC = 1e3, MIN = 60e3;
const ORIGIN = 'https://mini.example.ts.net';

const receiver = (endpoint = `https://web.push.apple.com/${randomBytes(6).toString('hex')}`) => {
  const e = createECDH('prime256v1');
  e.generateKeys();
  const auth = b64u(randomBytes(16));
  return { priv: e.getPrivateKey(), auth, sub: { endpoint, expirationTime: null, keys: { p256dh: b64u(e.getPublicKey()), auth } } };
};

// A chat env with a push service whose fetch the test controls, and manual timers.
async function pushEnv({ status = () => 201, vapid = true, fetchImpl = null, testHosts = null, config = {}, sendConcurrency, sendQueueMax, mono = null } = {}) {
  const holder = { svc: null };
  const lazy = { on: () => holder.svc?.on() ?? false, publicKey: () => holder.svc?.publicKey() ?? null, testHosts };
  const env = await makeChatEnv({ routes: { push: lazy, config } });
  const sent = [];
  const timers = [];
  const logs = [];
  const events = [];
  const keys = vapid ? { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' } : null;
  holder.svc = createPushService({
    devices: env.devices, store: env.store, socket: env.socket, lastStream: id => env.routes.lastStream(id), vapid: keys,
    now: env.now, mono: mono ?? env.now, log: l => logs.push(l), onEvent: e => events.push(e), testHosts, startedAt: env.clock.t,
    fetchImpl: fetchImpl ?? (async (url, init) => { sent.push({ url, init }); return { status: status(url), arrayBuffer: async () => new ArrayBuffer(0) }; }),
    setTimer: (fn, ms) => { const t = { fn, at: env.clock.t + ms, done: false }; timers.push(t); return t; },
    clearTimer: t => { t.done = true; },
    checkMs: 3600e3, sendConcurrency, sendQueueMax
  });
  const advance = async ms => {
    env.clock.t += ms;
    for (const t of timers) if (!t.done && t.at <= env.clock.t) { t.done = true; t.fn(); }
    await holder.svc.idle();
  };
  const device = async (name, r = receiver()) => {
    const d = await env.pair(name);
    const res = await env.call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: d.cookie, origin: `http://127.0.0.1:${env.port}` }, body: r.sub });
    assert.equal(res.status, 200, res.text);
    return { ...d, r };
  };
  const opened = (d, s) => sent.filter(x => x.url === d.r.sub.endpoint).map(x => ({ ...JSON.parse(decrypt({ body: x.init.body, uaPrivate: d.r.priv, authSecret: d.r.auth })), headers: x.init.headers }));
  const jarvis = text => env.store.append({ from: 'jarvis', kind: 'chat', text, clientId: `r${randomBytes(4).toString('hex')}` });
  const close = async () => { holder.svc.stop(); await env.close(); };
  return { env, svc: holder.svc, sent, logs, events, keys, timers, advance, device, opened, jarvis, close };
}

test('config: push.subject must be a mailto: address', () => {
  assert.deepEqual(readPushConfig({}), { subject: null, problems: [] });
  assert.deepEqual(readPushConfig({ push: { subject: ' mailto:owner@example.com ' } }), { subject: 'mailto:owner@example.com', problems: [] });
  for (const bad of ['owner@example.com', 'mailto:', 'mailto:owner@localhost', 'https://example.com', 'mailto:a b@example.com', 7]) {
    assert.equal(readPushConfig({ push: { subject: bad } }).subject, null, String(bad));
  }
  assert.match(readPushConfig({ push: 'yes' }).problems[0], /object/);
});

test('the payload is declarative Web Push with one of three generic bodies and a navigate to the Chat', () => {
  assert.deepEqual(payloadFor('chat', ORIGIN), { web_push: 8030, notification: { title: 'Jarvis', body: 'New message', navigate: `${ORIGIN}/#chat/new`, app_badge: 1 } });
  assert.equal(payloadFor('approval', null).notification.navigate, '/#chat');
  assert.equal(payloadFor('offline', 'https://x.example/evil').notification.navigate, '/#chat', 'only a bare origin is used');
  assert.equal(payloadFor('chat', 'https://x.example:8443').notification.navigate, 'https://x.example:8443/#chat/new');
  for (const bad of ['http://x.example', 'https://x.example?a=1', 'https://x.example#x', 'https://x_y.example', 'https://u@x.example', 'javascript:alert(1)//', 'https://x.example\n', 'https://X.example', 'https://-x.example', 'https://x.example:', 'https://x.example:123456', 'HTTPS://x.example', 'https://127.0.0.1', 'https://10.0.0.5:8443', 'https://1.2.3.4.5', 'https://x.example.123', 'https://x.-ab']) {
    assert.equal(payloadFor('chat', bad).notification.navigate, '/#chat/new', bad);
  }
  for (const good of ['https://123.example', 'https://host-1.ts.net', 'https://localhost:8443', 'https://x.a1']) {
    assert.equal(payloadFor('chat', good).notification.navigate, `${good}/#chat/new`, good);
  }
  assert.equal(payloadFor('approval', ORIGIN).notification.body, 'Jarvis needs an approval');
  assert.equal(payloadFor('offline', ORIGIN).notification.body, `Jarvis is offline. ${RECOVER_LINE}`);
  // The offline push carries the run sheet's one line (board 98a30b15), word for word.
  assert.ok(payloadFor('offline', ORIGIN).notification.body.endsWith(': cd ~/Projects && ~/Projects/.worktrees/jarvis-release/bin/jarvis-recover'));
});

test('where a tap goes: only an https origin whose host is in allowedHosts is kept, normalised; anything else is null', () => {
  const hosts = new Set(['mini.example.ts.net', 'alt.example.ts.net:8443', 'port.example.ts.net:443']);
  assert.equal(notificationOrigin('https://mini.example.ts.net', hosts), 'https://mini.example.ts.net');
  assert.equal(notificationOrigin('https://MINI.Example.ts.net:443', hosts), 'https://mini.example.ts.net', 'case and the default port are normalised away');
  assert.equal(notificationOrigin('https://alt.example.ts.net:8443', hosts), 'https://alt.example.ts.net:8443');
  assert.equal(notificationOrigin('https://port.example.ts.net', hosts), 'https://port.example.ts.net', 'a name listed with :443 matches the bare origin');
  for (const bad of ['http://mini.example.ts.net', 'https://alt.example.ts.net', 'https://mini.example.ts.net:8443', 'https://evil.example', 'https://user:pw@mini.example.ts.net', 'null', '', 'not a url', 'wss://mini.example.ts.net', null, undefined, 42]) {
    assert.equal(notificationOrigin(bad, hosts), null, String(bad));
  }
  assert.equal(notificationOrigin('https://mini.example.ts.net', new Set()), null, 'no allowedHosts, no origin');
});

test('subscribe stores the Serve name\'s https origin and pushes navigate there; a loopback or unlisted page stores null', async () => {
  const t = await pushEnv({ config: { allowedHosts: ['mini.example.ts.net'] } });
  try {
    const host = 'mini.example.ts.net';
    const subscribe = async (d, r, origin, hostHeader) => t.env.call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: d.cookie, origin, host: hostHeader }, body: r.sub });
    const phone = await t.env.pair('phone');
    const pr = receiver();
    assert.equal((await subscribe(phone, pr, ORIGIN, host)).status, 200);
    const pad = await t.env.pair('pad');
    const qr = receiver();
    assert.equal((await subscribe(pad, qr, 'https://other.example.ts.net', 'other.example.ts.net')).status, 200, 'the guard lets a same-origin write through');
    const laptop = await t.env.pair('laptop');
    const lr = receiver();
    assert.equal((await subscribe(laptop, lr, `http://127.0.0.1:${t.env.port}`, `127.0.0.1:${t.env.port}`)).status, 200);
    const onDisk = JSON.parse(await readFile(join(t.env.dir, 'devices.json'), 'utf8'));
    const originOf = id => onDisk.find(d => d.id === id).push.origin;
    assert.equal(originOf(phone.id), ORIGIN);
    assert.equal(originOf(pad.id), null);
    assert.equal(originOf(laptop.id), null);
    await t.jarvis('hello');
    await t.svc.idle();
    const nav = (d, r) => t.opened({ ...d, r })[0].notification.navigate;
    assert.equal(nav(phone, pr), `${ORIGIN}/#chat/new`);
    assert.equal(nav(pad, qr), '/#chat/new');
    assert.equal(nav(laptop, lr), '/#chat/new');
  } finally { await t.close(); }
});

test('a Jarvis message pushes "New message" to each subscribed device with no stream, and never its text', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    await t.env.pair('laptop'); // paired, never subscribed: nothing goes to it
    await t.jarvis('the secret plan for the launch');
    await t.svc.idle();
    assert.equal(t.sent.length, 2);
    for (const d of [phone, pad]) {
      const [p] = t.opened(d);
      assert.deepEqual({ ...p, headers: undefined }, { web_push: 8030, notification: { title: 'Jarvis', body: 'New message', navigate: '/#chat/new', app_badge: 1 }, headers: undefined }, 'a loopback http page is no origin for a tap');
      assert.equal(p.headers.Urgency, 'normal');
      assert.equal(p.headers.Topic, 'jos-chat');
      assert.equal(p.headers.TTL, '3600');
      const jwt = /vapid t=([^,]+),/.exec(p.headers.Authorization)[1];
      assert.equal(verifyVapidJwt(jwt, t.keys.publicKey).aud, 'https://web.push.apple.com');
    }
    for (const x of t.sent) assert.ok(!x.init.body.toString('latin1').includes('secret'), 'the wire carries ciphertext only');
  } finally { await t.close(); }
});

test('only the lead\'s chat messages push: notices, the owner\'s messages, verdicts and edits never do', async () => {
  const t = await pushEnv();
  try {
    await t.device('phone');
    await t.env.store.append({ from: 'system', kind: 'notice', text: "Jarvis's channel restarted 09:15" });
    await t.env.store.append({ from: 'jarvis', kind: 'notice', text: 'a notice from the lead' });
    await t.env.store.append({ from: 'jeff', kind: 'chat', text: 'hi', clientId: 'c1', state: 'queued' });
    await t.svc.idle();
    assert.equal(t.sent.length, 0);
    const m = await t.jarvis('one');
    await t.svc.idle();
    assert.equal(t.sent.length, 1);
    await t.advance(2 * CHAT_REPEAT_MS);
    await t.env.store.edit(m.id, 'one, edited');
    await t.svc.idle();
    assert.equal(t.sent.length, 1, 'an edit does not push');
  } finally { await t.close(); }
});

test('the 10 s rule: an open stream means no push; one closed under 10 s ago is re-checked at 10 s; a stream reopened since the message means none', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    // The phone is looking: its stream is open. The pad has never streamed.
    const s = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    assert.equal(s.status, 200);
    await t.jarvis('a');
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 0, 'an open stream: no push');
    assert.equal(t.opened(pad).length, 1);
    // The phone goes to the background; a message 3 s later waits for the 10 s.
    await s.close();
    await new Promise(r => setTimeout(r, 20));
    t.env.clock.t += 3 * SEC;
    await t.jarvis('b');
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 0, 'closed 3 s ago: not yet');
    await t.advance(6 * SEC);
    assert.equal(t.opened(phone).length, 0, 'still inside 10 s');
    await t.advance(1 * SEC + 1);
    assert.equal(t.opened(phone).length, 1, 'pushed once the 10 s were up');
    // Again, but the phone comes back before the 10 s: no push for that message.
    const s2 = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    await s2.close();
    await new Promise(r => setTimeout(r, 20));
    await t.advance(2 * CHAT_REPEAT_MS);
    const s3 = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    await s3.close();
    await new Promise(r => setTimeout(r, 20));
    t.env.clock.t += 2 * SEC;
    await t.jarvis('c');
    await t.svc.idle();
    const s4 = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    t.env.clock.t += 1 * SEC;
    await s4.close();
    await new Promise(r => setTimeout(r, 20));
    await t.advance(CHAT_QUIET_MS + SEC);
    assert.equal(t.opened(phone).length, 1, 'the phone saw it: no push');
  } finally { await t.close(); }
});

test('a burst from the lead pushes once a minute per device while it stays away', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    for (const x of ['a', 'b', 'c']) { await t.jarvis(x); t.env.clock.t += SEC; }
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 1);
    await t.advance(CHAT_REPEAT_MS);
    await t.jarvis('d');
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 2, 'a minute later, another');
    // Looked in (a stream opened and closed) after the last push: the next one goes at once.
    const s = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    t.env.clock.t += SEC;
    await s.close();
    await new Promise(r => setTimeout(r, 20));
    t.env.clock.t += CHAT_QUIET_MS;
    await t.jarvis('e');
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 3);
  } finally { await t.close(); }
});

test('a permission request pushes "Jarvis needs an approval", urgent, to every device, even one that is looking', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    const s = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    await t.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'rm -rf the secret folder', inputPreview: 'secret' });
    await t.svc.idle();
    for (const d of [phone, pad]) {
      const got = t.opened(d);
      assert.equal(got.length, 1);
      for (const p of got) {
        assert.equal(p.notification.body, 'Jarvis needs an approval');
        assert.equal(p.headers.Urgency, 'high');
        assert.equal(p.headers.Topic, 'jos-approval');
        assert.ok(!JSON.stringify(p).includes('Bash') && !JSON.stringify(p).includes('secret'));
      }
    }
    await s.close();
  } finally { await t.close(); }
});

// Cards with the night's shorter limit (lib/night-card.mjs), and ordinary ones, on a server an hour up.
async function nightEnv(opts) {
  const t = await pushEnv(opts);
  const away = 2 * MIN, limit = 15 * MIN;
  t.hello = () => t.env.store.setPermissionHold(limit, { refuses: limit, away });
  t.hello();
  t.card = async (requestId, short) => { const p = await t.env.store.openPermission({ requestId, tool: 'Bash', description: 'd', inputPreview: '{}', relayedAt: t.env.clock.t }, { nobodyHere: () => short }); assert.equal(p.away === true, short, requestId); await t.svc.idle(); return p; };
  t.end = p => t.env.store.refusePermission({ id: p.requestId, relayedAt: p.relayedAt, refusedAt: t.env.clock.t, limitMs: p.refuses, unanswered: true, restored: false });
  return t;
}

test('cards with the night\'s shorter limit ring a device once an hour, however many come; an ordinary one rings as ever', async () => {
  const t = await nightEnv();
  try {
    assert.equal(SHORT_REPEAT_MS, 60 * MIN);
    const phone = await t.device('phone'), pad = await t.device('pad');
    const count = () => [t.opened(phone).length, t.opened(pad).length];
    let n = 0;
    const shorts = async ms => { for (const until = t.env.clock.t + ms; t.env.clock.t < until;) { const p = await t.card(`s${n++}`, true); await t.advance(2 * MIN); await t.end(p); } };
    await shorts(58 * MIN);
    assert.deepEqual(count(), [0, 0], 'when it last rang is not on file, so none in the first hour of a server');
    await t.advance(2 * MIN);
    await shorts(60 * MIN);
    assert.deepEqual(count(), [1, 1], 'thirty cards');
    await shorts(2 * MIN);
    assert.deepEqual(count(), [2, 2]);
    // An ordinary card right after a short one, and with one open.
    await t.card('short1', true);
    assert.deepEqual(count(), [2, 2]);
    await t.advance(SEC);
    await t.card('plain1', false);
    assert.deepEqual(count(), [3, 3]);
    await t.advance(APPROVAL_REPEAT_MS);
    await t.card('plain2', false);
    assert.deepEqual(count(), [4, 4], 'and the next');
    await t.advance(APPROVAL_REPEAT_MS + SEC);
    assert.deepEqual(count(), [4, 4], 'nothing rings by itself');
    assert.ok(t.logs.some(l => l.includes('shorter limit rang 0 of 2 devices')));
  } finally { await t.close(); }
});

test('an ordinary card right after a short one that rang waits for the 15 s and no longer', async () => {
  const t = await nightEnv();
  try {
    const phone = await t.device('phone');
    await t.advance(SHORT_REPEAT_MS);
    await t.card('short1', true);
    assert.equal(t.opened(phone).length, 1);
    await t.advance(SEC);
    await t.card('short2', true);
    await t.card('plain1', false);
    assert.equal(t.opened(phone).length, 1);
    await t.advance(APPROVAL_REPEAT_MS);
    assert.equal(t.opened(phone).length, 2);
    await t.advance(APPROVAL_REPEAT_MS);
    assert.equal(t.opened(phone).length, 2);
  } finally { await t.close(); }
});

test('a short card that did not ring and goes back to the ordinary limit rings then, and one that rang does not', async () => {
  const t = await nightEnv();
  try {
    const phone = await t.device('phone');
    await t.advance(SHORT_REPEAT_MS);
    const one = await t.card('short1', true);
    assert.equal(t.svc.shortCard(cardId(one)), true);
    await t.advance(20 * SEC);
    t.hello(); await t.svc.idle();
    assert.equal(t.opened(phone).length, 1, 'it had rung');
    assert.equal(t.svc.shortCard(cardId(one)), false);
    const pad = await t.device('pad');
    const p = await t.card('short2', true);
    assert.deepEqual([t.opened(phone).length, t.opened(pad).length], [1, 1]);
    await t.advance(20 * SEC);
    t.hello(); await t.svc.idle();
    assert.notEqual(p.away, true);
    assert.deepEqual([t.opened(phone).length, t.opened(pad).length], [2, 1], 'the device it had not rung, alone');
    t.env.store.redrawPermission(p); await t.svc.idle();
    await t.advance(APPROVAL_REPEAT_MS);
    assert.equal(t.opened(phone).length, 2, 'once');
  } finally { await t.close(); }
});

test('a push held for an ordinary card does not go for a short one alone, once that card was answered', async () => {
  const t = await nightEnv();
  try {
    const phone = await t.device('phone');
    await t.advance(SHORT_REPEAT_MS);
    await t.card('short1', true);
    await t.advance(SEC);
    const plain = await t.card('plain1', false);
    t.env.store.closePermissionsElsewhere({ upTo: t.env.clock.t + 1, ids: new Set([plain.requestId]) });
    assert.deepEqual(t.env.store.openPermissions().map(p => p.requestId), ['short1']);
    await t.advance(APPROVAL_REPEAT_MS);
    assert.equal(t.opened(phone).length, 1);
  } finally { await t.close(); }
});

test('a card counts as short until two minutes after its refusal time and no longer, with no word from the channel, and whatever the clock was set to', async () => {
  assert.equal(SHORT_OVER_MS, 2 * MIN);
  const steady = { t: 0 };
  const t = await nightEnv({ mono: () => steady.t });
  const pass = ms => { t.env.clock.t += ms; steady.t += ms; };
  try {
    const p = await t.card('short1', true);
    const is = () => [t.svc.shortCard(cardId(p)), t.svc.isShort(p)];
    pass(4 * MIN - 1); t.env.store.openPermissions();
    assert.deepEqual(is(), [true, true]);
    pass(1);
    assert.deepEqual(is(), [false, false], 'nobody said what became of it');
    // The clock set back: the time that passed is what counts. Set ahead: over at once.
    const back = await t.card('short2', true);
    t.env.clock.t -= 3 * 60 * MIN;
    assert.equal(t.svc.isShort(back), true);
    pass(4 * MIN);
    assert.equal(t.svc.isShort(back), false);
    const ahead = await t.card('short3', true);
    t.env.clock.t += 60 * MIN;
    assert.equal(t.svc.isShort(ahead), false);
    assert.equal(t.svc.isShort({ requestId: 'none', relayedAt: 1 }), false);
  } finally { await t.close(); }
});

test('a short card the channel never spoke of again gets its reminder as any other', async () => {
  const t = await nightEnv();
  try {
    const p = await t.card('short1', true), sent = [];
    const r = createApprovalReminders({ short: id => t.svc.shortCard(id), push: async b => { sent.push(b); return { tried: 1, reached: 1, counted: 1 }; }, log: () => {} });
    const wait = [{ key: `card:${p.requestId}`, requestId: p.requestId, since: p.relayedAt, who: 'Inventlead', run: null, own: true, tool: 'Bash' }];
    for (let i = 0; i < 9; i++) { await t.advance(MIN); t.env.store.openPermissions(); await r.step(wait, t.env.clock.t); }
    assert.equal(sent.length, 0, 'none is due before ten minutes');
    await t.advance(MIN); await r.step(wait, t.env.clock.t);
    assert.equal(sent.length, 1);
  } finally { await t.close(); }
});

test('a short card\'s push that never landed does not use up the hour', async () => {
  let status = 500;
  const t = await nightEnv({ status: () => status });
  try {
    const phone = await t.device('phone');
    await t.advance(SHORT_REPEAT_MS);
    await t.card('short1', true);
    status = 201;
    await t.advance(20 * SEC);
    const before = t.opened(phone).length;
    await t.card('short2', true);
    assert.equal(t.opened(phone).length, before + 1);
    await t.advance(20 * SEC);
    await t.card('short3', true);
    assert.equal(t.opened(phone).length, before + 1);
  } finally { await t.close(); }
});

test('a card drawn again (an exact text came, or a mark) pushes nothing more, even past the 15 s window (Ultron\'s N3)', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    await t.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'd', inputPreview: '{"command":"pwd"}' });
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 1);
    await t.advance(APPROVAL_REPEAT_MS + SEC);
    assert.equal(t.env.store.redrawPermission(t.env.store.permission('abcde')), true);
    await t.svc.idle();
    await t.advance(APPROVAL_REPEAT_MS + SEC);
    assert.equal(t.opened(phone).length, 1, 'the change is drawn on open pages only');
  } finally { await t.close(); }
});

test('a request the page cannot answer (late on arrival, or a repeated id) pushes nothing', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    await t.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'd', inputPreview: '{}', relayedAt: 1 });
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 0, 'late');
    assert.equal(t.env.store.permission('abcde').state, 'late');
  } finally { await t.close(); }
});

test('approval pushes: at most one per device each 15 s; one held is pushed at the window\'s end while a request is open', async () => {
  const t = await pushEnv();
  try {
    assert.equal(APPROVAL_REPEAT_MS, 15e3);
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    const count = () => [t.opened(phone).length, t.opened(pad).length];
    await t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.advance(3 * SEC);
    for (const id of ['bbbbb', 'ccccc', 'ddddd']) await t.env.store.openPermission({ requestId: id, tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.deepEqual(count(), [1, 1], 'a burst inside the window is held');
    await t.advance(APPROVAL_REPEAT_MS - 3 * SEC - 1);
    assert.deepEqual(count(), [1, 1], 'not before the 15 s are up');
    await t.advance(1);
    assert.deepEqual(count(), [2, 2], 'one more at the window\'s end, requests being open');
    await t.advance(5 * APPROVAL_REPEAT_MS);
    assert.deepEqual(count(), [2, 2], 'and only one: nothing repeats on its own');
    await t.env.store.openPermission({ requestId: 'eeeee', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.deepEqual(count(), [3, 3], 'a request after the window pushes at once');
    await t.env.store.openPermission({ requestId: 'fffff', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.advance(APPROVAL_REPEAT_MS);
    assert.deepEqual(count(), [4, 4], 'and a second window holds and sends the same way');
    await t.env.store.openPermission({ requestId: 'ggggg', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.ok(t.timers.some(x => !x.done), 'one held');
    t.svc.stop();
    assert.ok(t.timers.every(x => x.done), 'stop clears the held approvals');
  } finally { await t.close(); }
});

test('approval pushes: one held while every request is answered by the window\'s end is never sent', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    await t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.env.store.openPermission({ requestId: 'bbbbb', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 1);
    for (const id of ['aaaaa', 'bbbbb']) assert.equal((await t.env.store.answerPermission(id, 'allow', 'phone')).ok, true);
    await t.advance(APPROVAL_REPEAT_MS);
    assert.equal(t.opened(phone).length, 1);
    // A device revoked while its push was held gets nothing either.
    await t.env.store.openPermission({ requestId: 'ccccc', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 2);
    await t.env.store.openPermission({ requestId: 'ddddd', tool: 'Bash', description: 'x', inputPreview: '' });
    assert.equal((await t.env.devices.revoke(phone.id, 'test')).ok, true);
    await t.advance(APPROVAL_REPEAT_MS);
    assert.equal(t.opened(phone).length, 2);
  } finally { await t.close(); }
});

test('sends are bounded: at most N in flight, a queue of at most M, and one past that is dropped and logged', async () => {
  assert.equal(SEND_CONCURRENCY, 4);
  assert.equal(SEND_QUEUE_MAX, 16);
  const gates = [];
  let inFlight = 0, most = 0, done = 0;
  const fetchImpl = async () => {
    inFlight++; most = Math.max(most, inFlight);
    await new Promise(r => gates.push(r));
    inFlight--; done++;
    return { status: 201, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  const t = await pushEnv({ fetchImpl, sendConcurrency: 1, sendQueueMax: 2 });
  try {
    for (const name of ['phone', 'pad', 'laptop', 'desk']) await t.device(name);
    await t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '' });
    for (let i = 0; i < 20 && gates.length === 0; i++) await new Promise(r => setImmediate(r));
    assert.equal(inFlight, 1, 'one in flight');
    assert.equal(t.svc.sendingNow(), true);
    const dropped = t.logs.filter(l => /pushes are waiting; a approval push to \S+ was dropped/.test(l));
    assert.equal(dropped.length, 1, 'one in flight, two waiting, the fourth dropped');
    while (done < 3) {
      while (gates.length) gates.shift()();
      await new Promise(r => setImmediate(r));
    }
    await t.svc.idle();
    assert.equal(done, 3);
    assert.equal(most, 1, 'never two at once');
    assert.equal(t.svc.sendingNow(), false, 'all of them went');
  } finally { await t.close(); }
});

// A push service the test can stall: while `stalled`, each send waits for its gate.
// With one send at a time and a queue of 2, the fourth device's push is dropped.
async function droppingEnv() {
  const gates = [];
  const urls = [];
  const state = { stalled: true };
  const fetchImpl = async url => {
    if (state.stalled) await new Promise(r => gates.push(r));
    urls.push(url);
    return { status: 201, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  const t = await pushEnv({ fetchImpl, sendConcurrency: 1, sendQueueMax: 2 });
  const devs = [];
  for (const name of ['phone', 'pad', 'laptop', 'desk']) devs.push(await t.device(name));
  const count = d => urls.filter(u => u === d.r.sub.endpoint).length;
  const counts = () => devs.map(count);
  const firstInFlight = async () => { for (let i = 0; i < 20 && gates.length === 0; i++) await new Promise(r => setImmediate(r)); };
  const unstall = async () => { state.stalled = false; while (gates.length) gates.shift()(); await t.svc.idle(); };
  const droppedOne = () => {
    const c = counts();
    assert.equal(c.filter(n => n === 0).length, 1, `one device got nothing: ${c}`);
    return devs[c.indexOf(0)];
  };
  return { t, devs, count, counts, firstInFlight, unstall, droppedOne };
}

test('approvalReached: every device that takes pushes took an approval push queued since then; anything less is no', async () => {
  const bad = new Set();
  const t = await pushEnv({ status: url => (bad.has(url) ? 429 : 201) });
  try {
    const from = t.env.clock.t;
    assert.equal(t.svc.approvalReached(from), false, 'no device');
    const phone = await t.device('A phone');
    const pad = await t.device('A pad');
    assert.equal(t.svc.approvalReached(from), false, 'nothing pushed yet');
    bad.add(pad.r.sub.endpoint);
    await t.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'x', inputPreview: '{}', relayedAt: t.env.clock.t });
    await t.svc.idle();
    assert.equal(t.svc.approvalReached(from), false, 'one device refused it');
    bad.clear();
    await t.advance(APPROVAL_REPEAT_MS);
    await t.env.store.openPermission({ requestId: 'fghij', tool: 'Bash', description: 'x', inputPreview: '{}', relayedAt: t.env.clock.t });
    await t.svc.idle();
    assert.equal(t.svc.approvalReached(t.env.clock.t), true, 'both took it');
    assert.equal(t.svc.approvalReached(from), true, 'a later push tells of an older card too');
    assert.equal(t.svc.approvalReached(t.env.clock.t + 1), false, 'not of a card relayed after it');
    for (const v of [null, undefined, NaN, Infinity, String(from)]) assert.equal(t.svc.approvalReached(v), false, String(v));
    // A chat message's push says nothing of an approval.
    await t.advance(5 * MIN);
    await t.jarvis('hello');
    await t.svc.idle();
    assert.equal(t.svc.approvalReached(t.env.clock.t), false);
    assert.ok(phone.r);
    const late = await t.device('A late phone');
    assert.equal(t.svc.approvalReached(from), false, 'a device paired since was never told');
    assert.ok(late.r);
  } finally { await t.close(); }
  const off = await pushEnv({ vapid: false });
  try { assert.equal(off.svc.approvalReached(0), false, 'push off'); } finally { await off.close(); }
});

test('a dropped approval push starts no 15 s window: a new request inside it pushes to that device at once', async () => {
  const d = await droppingEnv();
  try {
    await d.t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '' });
    await d.firstInFlight();
    await d.unstall();
    assert.equal(d.t.logs.filter(l => /was dropped/.test(l)).length, 1);
    const lost = d.droppedOne();
    await d.t.advance(3 * SEC);
    await d.t.env.store.openPermission({ requestId: 'bbbbb', tool: 'Bash', description: 'x', inputPreview: '' });
    await d.t.svc.idle();
    assert.deepEqual(d.counts(), d.devs.map(() => 1), 'the dropped device is pushed now; the rest are held by their window');
    await d.t.advance(APPROVAL_REPEAT_MS - 3 * SEC);
    assert.deepEqual(d.counts(), d.devs.map(x => x === lost ? 1 : 2), 'the rest get their held push at the window\'s end; the dropped one\'s window began at 3 s');
    await d.t.advance(5 * APPROVAL_REPEAT_MS);
    assert.deepEqual(d.counts(), d.devs.map(x => x === lost ? 1 : 2), 'the retry held from the drop was cancelled by the 3 s push, so nothing more');
  } finally { await d.t.close(); }
});

test('a dropped approval push is held and tried again at the window\'s end while a request is open, and not once all are answered', async () => {
  const d = await droppingEnv();
  try {
    await d.t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '' });
    await d.firstInFlight();
    await d.unstall();
    const lost = d.droppedOne();
    await d.t.advance(APPROVAL_REPEAT_MS - 1);
    assert.equal(d.count(lost), 0, 'not before the 15 s are up');
    await d.t.advance(1);
    assert.deepEqual(d.counts(), d.devs.map(() => 1), 'the dropped device is pushed at the window\'s end, the others not again');
    await d.t.advance(5 * APPROVAL_REPEAT_MS);
    assert.deepEqual(d.counts(), d.devs.map(() => 1), 'and only once');
  } finally { await d.t.close(); }
  const e = await droppingEnv();
  try {
    await e.t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '' });
    await e.firstInFlight();
    await e.unstall();
    const lost = e.droppedOne();
    assert.equal((await e.t.env.store.answerPermission('aaaaa', 'allow', 'phone')).ok, true);
    await e.t.advance(APPROVAL_REPEAT_MS);
    assert.equal(e.count(lost), 0, 'no request open at the window\'s end, no push');
  } finally { await e.t.close(); }
});

test('a dropped "New message" starts no minute: the next message pushes to that device', async () => {
  const d = await droppingEnv();
  try {
    await d.t.jarvis('one');
    await d.firstInFlight();
    await d.unstall();
    assert.equal(d.t.logs.filter(l => /a chat push to \S+ was dropped/.test(l)).length, 1);
    const lost = d.droppedOne();
    await d.t.advance(5 * SEC);
    await d.t.jarvis('two');
    await d.t.svc.idle();
    assert.deepEqual(d.counts(), d.devs.map(() => 1), 'the dropped device is pushed; the rest are inside their minute');
    assert.ok(d.t.timers.every(x => x.done), 'nothing held for a chat push');
  } finally { await d.t.close(); }
});

test('sends are bounded: a limit of 2 runs two at once and sends the rest after, dropping none', async () => {
  const gates = [];
  let inFlight = 0, most = 0;
  const fetchImpl = async () => {
    inFlight++; most = Math.max(most, inFlight);
    await new Promise(r => gates.push(r));
    inFlight--;
    return { status: 201, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  const t = await pushEnv({ fetchImpl, sendConcurrency: 2 });
  try {
    for (const name of ['phone', 'pad', 'laptop', 'desk']) await t.device(name);
    await t.env.store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '' });
    for (let i = 0; i < 20 && gates.length < 2; i++) await new Promise(r => setImmediate(r));
    assert.equal(inFlight, 2);
    let rounds = 0;
    while (rounds++ < 50 && (gates.length || inFlight)) { while (gates.length) gates.shift()(); await new Promise(r => setImmediate(r)); }
    await t.svc.idle();
    assert.equal(most, 2);
    assert.equal(t.logs.filter(l => /dropped/.test(l)).length, 0);
  } finally { await t.close(); }
});

test('offline: one push after 5 minutes without a heartbeat, none before, none again until the channel has come back', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    t.env.channel.connected = false;
    t.env.channel.lastHeartbeatAt = t.env.clock.t;
    t.env.clock.t += OFFLINE_AFTER_MS - SEC;
    t.svc.checkOffline();
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 0);
    t.env.clock.t += SEC;
    t.svc.checkOffline();
    await t.svc.idle();
    const [p] = t.opened(phone);
    assert.equal(p.notification.body, `Jarvis is offline. ${RECOVER_LINE}`);
    assert.equal(p.headers.Urgency, 'normal');
    t.env.clock.t += 30 * MIN;
    t.svc.checkOffline();
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 1, 'once');
    t.env.channel.connected = true;
    t.svc.checkOffline();
    t.env.channel.connected = false;
    t.env.channel.lastHeartbeatAt = t.env.clock.t;
    t.env.clock.t += OFFLINE_AFTER_MS;
    t.svc.checkOffline();
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 2, 'a new outage, a new push');
  } finally { await t.close(); }
});

test('offline with no heartbeat ever counts from the server\'s start', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    t.env.channel.connected = false;
    t.env.channel.lastHeartbeatAt = null;
    t.env.clock.t += OFFLINE_AFTER_MS - SEC;
    t.svc.checkOffline();
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 0);
    t.env.clock.t += SEC;
    t.svc.checkOffline();
    await t.svc.idle();
    assert.equal(t.opened(phone).length, 1);
  } finally { await t.close(); }
});

test('a 404 or a 410 deletes that device\'s subscription; a 403 alerts and keeps it; a 500 only logs', async () => {
  const codes = new Map();
  const t = await pushEnv({ status: url => codes.get(url) ?? 201 });
  try {
    const a = await t.device('phone');
    const b = await t.device('pad');
    const c = await t.device('laptop');
    const d = await t.device('desk');
    codes.set(a.r.sub.endpoint, 410);
    codes.set(b.r.sub.endpoint, 404);
    codes.set(c.r.sub.endpoint, 403);
    codes.set(d.r.sub.endpoint, 500);
    await t.env.store.openPermission({ requestId: 'kkkkk', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.equal(t.env.devices.hasPush(a.id), false);
    assert.equal(t.env.devices.hasPush(b.id), false);
    assert.equal(t.env.devices.hasPush(c.id), true);
    assert.equal(t.env.devices.hasPush(d.id), true);
    assert.deepEqual(t.events, [{ kind: 'push-forbidden', device: 'laptop' }]);
    assert.ok(t.logs.some(l => /phone's subscription is gone \(410\)/.test(l)));
    assert.ok(t.logs.some(l => /pad's subscription is gone \(404\)/.test(l)));
    assert.ok(t.logs.some(l => /failed \(500\)/.test(l)));
    for (const l of t.logs) assert.ok(!l.includes('push.apple.com'), 'no endpoint in the log');
    t.sent.length = 0;
    await t.advance(APPROVAL_REPEAT_MS);
    await t.env.store.openPermission({ requestId: 'lllll', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.equal(t.sent.length, 2, 'the deleted ones get nothing more');
  } finally { await t.close(); }
});

test('a gone answer for an old subscription leaves the fresh one the page sent meanwhile', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const t = await pushEnv({ fetchImpl: async () => { await gate; return { status: 410, arrayBuffer: async () => new ArrayBuffer(0) }; } });
  try {
    const phone = await t.device('phone');
    await t.env.store.openPermission({ requestId: 'mmmmm', tool: 'Bash', description: 'x', inputPreview: '' });
    const fresh = receiver();
    assert.equal((await t.env.call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: phone.cookie }, body: fresh.sub })).status, 200);
    release();
    await t.svc.idle();
    assert.equal(t.env.devices.hasPush(phone.id), true);
    assert.equal(t.env.devices.pushTargets()[0].push.endpoint, fresh.sub.endpoint);
  } finally { await t.close(); }
});

test('routes: the key, subscribe and unsubscribe need the cookie and the guards; other push services are refused; a revoke drops the subscription', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.env.pair('phone');
    const r = receiver();
    const call = opts => t.env.call(opts);
    assert.equal((await call({ path: '/api/push/key' })).status, 401);
    const key = await call({ path: '/api/push/key', headers: { cookie: phone.cookie } });
    assert.equal(key.status, 200);
    assert.deepEqual(key.json, { key: t.keys.publicKey, subscribed: false });
    assert.equal(key.headers['cache-control'], 'no-store');
    const post = (body, headers = {}) => call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: phone.cookie, ...headers }, body });
    assert.equal((await call({ method: 'POST', path: '/api/push/subscription', body: r.sub })).status, 401);
    assert.equal((await post(r.sub, { origin: 'https://evil.example' })).status, 403);
    assert.equal((await call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: phone.cookie, 'content-type': 'text/plain' }, body: Buffer.from(JSON.stringify(r.sub)) })).status, 415);
    const fcm = await post({ ...r.sub, endpoint: 'https://fcm.googleapis.com/fcm/send/abc' });
    assert.equal(fcm.status, 400);
    assert.match(fcm.json.error, /Apple's push service only/);
    assert.equal((await post({ ...r.sub, endpoint: 'http://127.0.0.1:9/x' })).status, 400, 'no loopback without the test override');
    assert.equal(t.env.devices.hasPush(phone.id), false);
    assert.equal((await post(r.sub)).status, 200);
    assert.deepEqual((await call({ path: '/api/push/key', headers: { cookie: phone.cookie } })).json.subscribed, true);
    assert.equal((await call({ path: '/api/devices', headers: { cookie: phone.cookie } })).json.devices[0].push, true);
    assert.equal((await call({ method: 'DELETE', path: '/api/push/subscription', headers: { cookie: phone.cookie, origin: 'https://evil.example' } })).status, 403);
    assert.equal((await call({ method: 'DELETE', path: '/api/push/subscription', headers: { cookie: phone.cookie } })).status, 200);
    assert.equal(t.env.devices.hasPush(phone.id), false);
    // A revoke drops it too, for good.
    assert.equal((await post(r.sub)).status, 200);
    const pad = await t.env.pair('pad');
    assert.equal((await call({ method: 'DELETE', path: `/api/devices/${phone.id}`, headers: { cookie: pad.cookie } })).status, 200);
    assert.equal(t.env.devices.pushTargets().length, 0);
    const onDisk = JSON.parse(await readFile(join(t.env.dir, 'devices.json'), 'utf8'));
    assert.equal(onDisk.find(d => d.id === phone.id).push, null, 'the revoked row keeps no subscription on disk');
    await t.env.store.openPermission({ requestId: 'nnnnn', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.equal(t.sent.length, 0);
  } finally { await t.close(); }
});

test('one endpoint belongs to one device: subscribing it on another moves it there', async () => {
  const t = await pushEnv();
  try {
    const r = receiver();
    const a = await t.device('phone', r);
    const b = await t.device('pad', r);
    assert.equal(t.env.devices.hasPush(a.id), false);
    assert.equal(t.env.devices.hasPush(b.id), true);
  } finally { await t.close(); }
});

test('with no VAPID key the routes say notifications are not set up, and nothing is sent', async () => {
  const t = await pushEnv({ vapid: false });
  try {
    const phone = await t.env.pair('phone');
    const key = await t.env.call({ path: '/api/push/key', headers: { cookie: phone.cookie } });
    assert.equal(key.status, 503);
    assert.match(key.json.error, /not set up/);
    assert.equal((await t.env.call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: phone.cookie }, body: receiver().sub })).status, 503);
  } finally { await t.close(); }
});

test('end to end: a loopback push service (the test-only host override) receives a push and decrypts it', async () => {
  const got = [];
  const fake = createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => { got.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(201); res.end(); });
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const host = `127.0.0.1:${fake.address().port}`;
  const t = await pushEnv({ fetchImpl: fetch, testHosts: new Set([host]) });
  try {
    const r = receiver(`http://${host}/push/device-1`);
    const phone = await t.device('phone', r);
    await t.jarvis('hello from the lead');
    await t.svc.idle();
    assert.equal(got.length, 1);
    assert.equal(got[0].path, '/push/device-1');
    assert.equal(got[0].headers['content-encoding'], 'aes128gcm');
    assert.equal(got[0].headers.ttl, '3600');
    assert.equal(got[0].headers.topic, 'jos-chat');
    const jwt = /^vapid t=([^,]+), k=/.exec(got[0].headers.authorization)[1];
    assert.equal(verifyVapidJwt(jwt, t.keys.publicKey).aud, `http://${host}`);
    const payload = JSON.parse(decrypt({ body: got[0].body, uaPrivate: r.priv, authSecret: r.auth }));
    assert.equal(payload.notification.body, 'New message');
    assert.ok(phone.id);
  } finally {
    await t.close();
    await new Promise(r => fake.close(r));
  }
});

void BODIES;

test('the VAPID key: read from the Keychain item, derived, and each missing piece is a reason to log', async () => {
  const { loadVapid, readVapidKey } = await import('../lib/chat-push.mjs');
  const priv = newVapidKeys().privateKey;
  const ok = await loadVapid({ config: { push: { subject: 'mailto:owner@example.com' } }, read: async () => priv });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.vapid.publicKey, vapidKeys(priv).publicKey);
  assert.equal(ok.vapid.subject, 'mailto:owner@example.com');
  assert.match((await loadVapid({ config: {}, read: async () => priv })).problems[0], /push\.subject/);
  assert.match((await loadVapid({ config: { push: { subject: 'mailto:owner@example.com' } }, read: async () => null })).problems[0], /vapid-keygen/);
  const bad = await loadVapid({ config: { push: { subject: 'mailto:owner@example.com' } }, read: async () => 'AAAA' });
  assert.equal(bad.vapid, null);
  assert.ok(!bad.problems[0].includes('AAAA'), 'the key never reaches the log');
  // Through the injected `run` only: never the real Keychain.
  const calls = [];
  const fake = (code, stdout = '') => async (args, input, opts) => { calls.push({ args, opts }); return { code, stderr: '', stdout }; };
  assert.equal(await readVapidKey({ run: fake(0, ` ${priv}\n`), keychain: '/k/login.keychain-db' }), priv);
  assert.deepEqual(calls[0].args, ['find-generic-password', '-s', 'claude-control-room', '-a', 'vapid-private-key', '-w', '/k/login.keychain-db']);
  assert.equal(calls[0].opts.capture, true);
  // Exit 44 is "no key" only with the keychain file there to read (Ultron's 12-17 B2).
  assert.equal(await readVapidKey({ run: fake(44), keychain: '/k/login.keychain-db', readable: async () => true }), null);
  await assert.rejects(readVapidKey({ run: fake(44), keychain: '/k/login.keychain-db' }), /exit 44: the keychain file is missing or can't be read/);
  const gone = await loadVapid({ config: { push: { subject: 'mailto:owner@example.com' } }, read: () => readVapidKey({ run: fake(44), keychain: '/k/login.keychain-db', readable: async () => false }) });
  assert.equal(gone.vapid, null);
  assert.match(gone.problems[0], /^the Keychain could not be read \(security could not read the key \(exit 44: the keychain file is missing or can't be read\)\)/);
  assert.equal(await readVapidKey({ run: fake(0, '\n'), keychain: '/k/login.keychain-db' }), null);
  await assert.rejects(readVapidKey({ run: fake(36), keychain: '/k/login.keychain-db' }), /exit 36/);
  const locked = await loadVapid({ config: { push: { subject: 'mailto:owner@example.com' } }, read: () => readVapidKey({ run: fake(36), keychain: '/k/login.keychain-db' }) });
  assert.equal(locked.vapid, null);
  assert.match(locked.problems[0], /^the Keychain could not be read \(security could not read the key \(exit 36\)\)/);
});

// ---- a limit warning (lib/limit-warnings.mjs; the notifier's call) ----

const WARNING = 'Claude session at 80%, resets 5:30 pm';

test('a limit warning\'s payload: its own title, the line as written, a tap to the Overview, no badge', () => {
  assert.deepEqual(payloadFor('limit', ORIGIN, WARNING), { web_push: 8030, notification: { title: 'JarvisOS', body: WARNING, navigate: `${ORIGIN}/#overview` } });
  assert.equal(payloadFor('limit', 'https://x.example/evil', WARNING).notification.navigate, '/#overview', 'only a bare origin is used');
  for (const bad of [null, undefined, 7, '', 'New message', `${WARNING}\nrm -rf the secret folder`, 'Claude session at 80%, resets soon', { toString: () => WARNING }]) {
    assert.equal(payloadFor('limit', ORIGIN, bad).notification.body, LIMIT_FALLBACK, String(bad));
  }
  assert.equal(LIMIT_FALLBACK, 'Claude limit warning');
  // The other kinds take no words from a caller.
  assert.equal(payloadFor('chat', ORIGIN, WARNING).notification.body, 'New message');
  assert.equal(payloadFor('approval', ORIGIN, WARNING).notification.body, 'Jarvis needs an approval');
});

test('a limit warning pushes its line, urgent, to every device at once, even one that is looking, and says how many it reached', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    const s = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    assert.deepEqual(await t.svc.limitWarning(WARNING), { tried: 2, reached: 2, missed: [] });
    for (const d of [phone, pad]) {
      const got = t.opened(d);
      assert.equal(got.length, 1);
      assert.deepEqual(got[0].notification, { title: 'JarvisOS', body: WARNING, navigate: '/#overview' });
      assert.equal(got[0].headers.Urgency, 'high');
      assert.equal(got[0].headers.Topic, 'jos-at-limit');
    }
    assert.ok(t.logs.includes('push: a limit warning went to 2 of 2 devices'));
    // It starts none of the chat's or the approvals' windows: both still push at once.
    t.sent.length = 0;
    await t.env.store.openPermission({ requestId: 'abcde', tool: 'Bash', description: 'x', inputPreview: '' });
    await t.svc.idle();
    assert.equal(t.sent.length, 2);
    await t.jarvis('hello');
    await t.svc.idle();
    assert.deepEqual(t.opened(pad).map(p => p.notification.body), ['Jarvis needs an approval', 'New message']);
    await s.close();
  } finally { await t.close(); }
});

test('the line that the usage readings have stopped goes the same way, urgent, to the devices named, under a Topic of its own', async () => {
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    assert.deepEqual(await t.svc.limitWarning(NOT_READ_TEXT), { tried: 2, reached: 2, missed: [] });
    const [got] = t.opened(phone);
    assert.deepEqual(got.notification, { title: 'JarvisOS', body: NOT_READ_TEXT, navigate: '/#overview' });
    // Not the limit warning's: neither takes the other's place at the push service.
    assert.deepEqual([got.headers.Urgency, got.headers.Topic], ['high', 'jos-no-usage']);
    const only = t.env.devices.list().find(d => d.name === 'pad').id;
    assert.deepEqual(await t.svc.limitWarning(NOT_READ_TEXT, { only: [only] }), { tried: 1, reached: 1, missed: [] });
    assert.deepEqual([t.opened(phone).length, t.opened(pad).length], [1, 2]);
    await t.svc.limitWarning(WARNING);
    assert.equal(t.opened(phone).at(-1).headers.Topic, 'jos-at-limit');
  } finally { await t.close(); }
});

test('a limit warning that is not in the fixed shape is not sent; with no device, or with push off, it reaches none', async () => {
  const t = await pushEnv();
  try {
    const NONE = { tried: 0, reached: 0, missed: [] };
    assert.deepEqual(await t.svc.limitWarning(WARNING), NONE, 'no device yet');
    assert.ok(t.logs.includes('push: a limit warning went to 0 of 0 devices'));
    await t.device('phone');
    for (const bad of ['rm -rf the secret folder', `${WARNING} and the secret folder`, `${WARNING}\nmore`, '', null, undefined, 7, { toString: () => WARNING }]) {
      assert.deepEqual(await t.svc.limitWarning(bad), NONE);
    }
    assert.equal(t.sent.length, 0);
    assert.equal(t.logs.filter(l => l === 'push: a limit warning that is not in the fixed shape was not sent').length, 8);
    for (const l of t.logs) assert.ok(!l.includes('secret'), 'the refused words stay out of the log');
    assert.deepEqual(await t.svc.limitWarning('Claude week (all models) at 90%, resets Mon 7:00 pm'), { tried: 1, reached: 1, missed: [] });
    assert.ok(t.logs.includes('push: a limit warning went to 1 of 1 device'));
  } finally { await t.close(); }
  const off = await pushEnv({ vapid: false });
  try {
    assert.deepEqual(await off.svc.limitWarning(WARNING), { tried: 0, reached: 0, missed: [] });
    assert.equal(off.sent.length, 0);
    assert.deepEqual(off.logs.filter(l => l.includes('limit warning')), []);
  } finally { await off.close(); }
});

test('a limit warning counts only the devices the push service took it for: a gone, refused or failed one, a send that throws and a dropped one are not', async () => {
  const codes = new Map();
  const t = await pushEnv({ status: url => codes.get(url) ?? 201 });
  try {
    const a = await t.device('phone');
    const b = await t.device('pad');
    const c = await t.device('laptop');
    const d = await t.device('desk');
    codes.set(a.r.sub.endpoint, 410);
    codes.set(b.r.sub.endpoint, 403);
    codes.set(c.r.sub.endpoint, 500);
    // The gone one is not missed (nothing is left to try); the refused and the failed are.
    assert.deepEqual(await t.svc.limitWarning(WARNING), { tried: 4, reached: 1, missed: [b.id, c.id] });
    assert.ok(t.logs.includes('push: a limit warning went to 1 of 4 devices'));
    // A later try names its devices: only those are sent to.
    t.sent.length = 0;
    codes.delete(c.r.sub.endpoint);
    assert.deepEqual(await t.svc.limitWarning(WARNING, { only: [b.id, c.id] }), { tried: 2, reached: 1, missed: [b.id] });
    assert.deepEqual(t.sent.map(x => x.url).sort(), [b.r.sub.endpoint, c.r.sub.endpoint].sort());
    assert.ok(t.logs.includes('push: a limit warning went to 1 of 2 devices'));
    assert.deepEqual(await t.svc.limitWarning(WARNING, { only: [a.id, 'nobody'] }), { tried: 0, reached: 0, missed: [] }, 'a device no longer subscribed is not tried');
    assert.equal((await t.svc.limitWarning(WARNING, { only: null })).tried, 3, 'no list is every device');
    assert.equal((await t.svc.limitWarning(WARNING, { only: d.id })).tried, 3, 'and so is anything that is not a list');
    assert.equal(t.env.devices.hasPush(a.id), false, 'a gone subscription is removed, as for any push');
    assert.ok(t.logs.some(l => /a limit push to laptop failed \(500\)/.test(l)));
  } finally { await t.close(); }
  const thrower = await pushEnv({ fetchImpl: async () => { throw new Error('network down'); } });
  try {
    const phone = await thrower.device('phone');
    assert.deepEqual(await thrower.svc.limitWarning(WARNING), { tried: 1, reached: 0, missed: [phone.id] });
  } finally { await thrower.close(); }
  // A send that fails outright (the device file can't be written while a gone
  // subscription is removed) is logged and not counted.
  const broken = await pushEnv({ status: () => 410 });
  try {
    const phone = await broken.device('phone');
    broken.env.devices.dropPush = async () => { throw new Error('disk full'); };
    assert.deepEqual(await broken.svc.limitWarning(WARNING), { tried: 1, reached: 0, missed: [phone.id] });
    assert.ok(broken.logs.includes('push: a limit push to phone failed (disk full)'));
    assert.ok(broken.logs.includes('push: a limit warning went to 0 of 1 device'));
  } finally { await broken.close(); }
  // One in flight, one waiting, and the third is dropped: two reach the service.
  const gates = [];
  const slow = await pushEnv({ fetchImpl: async () => { await new Promise(r => gates.push(r)); return { status: 201, arrayBuffer: async () => new ArrayBuffer(0) }; }, sendConcurrency: 1, sendQueueMax: 1 });
  try {
    const ids = [];
    for (const name of ['phone', 'pad', 'laptop']) ids.push((await slow.device(name)).id);
    const result = slow.svc.limitWarning(WARNING);
    let settled = null;
    result.then(n => { settled = n; });
    while (settled === null) {
      while (gates.length) gates.shift()();
      await new Promise(r => setImmediate(r));
    }
    assert.equal(settled.reached, 2);
    assert.equal(settled.tried, 3);
    assert.equal(settled.missed.length, 1, 'the dropped one is missed, to be tried again');
    assert.ok(ids.includes(settled.missed[0]));
    assert.equal(slow.logs.filter(l => /a limit push to \S+ was dropped/.test(l)).length, 1);
    assert.ok(slow.logs.includes('push: a limit warning went to 2 of 3 devices'));
  } finally { await slow.close(); }
});

// ---- the board write token's removal (lib/board-token-push.mjs; board a56680f6) ----

test('the board token\'s removal pushes its fixed words alone, urgent, with no Topic and an alert\'s TTL, to every device, looking or not', async () => {
  assert.deepEqual(payloadFor('token-off', ORIGIN), { web_push: 8030, notification: { title: 'JarvisOS', body: BOARD_OFF_WORDS, navigate: `${ORIGIN}/#overview` } });
  // Nothing a caller passes reaches the words.
  for (const body of ['rm -rf the secret folder', { title: 'x', body: 'secret' }, WARNING]) {
    assert.deepEqual(payloadFor('token-off', ORIGIN, body).notification.body, BOARD_OFF_WORDS);
  }
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    const s = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    assert.deepEqual(await t.svc.boardTokenOff('rm -rf the secret folder'), { tried: 2, reached: 2 });
    for (const d of [phone, pad]) {
      const got = t.opened(d);
      assert.equal(got.length, 1);
      assert.deepEqual(got[0].notification, { title: 'JarvisOS', body: BOARD_OFF_WORDS, navigate: '/#overview' });
      assert.equal(got[0].headers.Urgency, 'high');
      assert.equal(got[0].headers.Topic, undefined);
      assert.equal(got[0].headers.TTL, String(ALERT_TTL_S));
    }
    assert.ok(t.logs.includes("push: the board token's removal went to 2 of 2 devices"));
    for (const l of t.logs) assert.ok(!l.includes('secret'));
    await s.close();
  } finally { await t.close(); }
});

test('the board token\'s change (board 53607d86, L6) pushes its own fixed words alone, urgent, with no Topic and an alert\'s TTL; push off tries none', async () => {
  assert.deepEqual(payloadFor('token-changed', ORIGIN), { web_push: 8030, notification: { title: 'JarvisOS', body: BOARD_CHANGED_WORDS, navigate: `${ORIGIN}/#overview` } });
  for (const body of ['rm -rf the secret folder', { title: 'x', body: 'secret' }, WARNING]) {
    assert.deepEqual(payloadFor('token-changed', ORIGIN, body).notification.body, BOARD_CHANGED_WORDS);
  }
  const t = await pushEnv();
  try {
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    assert.deepEqual(await t.svc.boardTokenChanged('rm -rf the secret folder'), { tried: 2, reached: 2 });
    for (const d of [phone, pad]) {
      const got = t.opened(d);
      assert.equal(got.length, 1);
      assert.deepEqual(got[0].notification, { title: 'JarvisOS', body: BOARD_CHANGED_WORDS, navigate: '/#overview' });
      assert.equal(got[0].headers.Urgency, 'high');
      assert.equal(got[0].headers.Topic, undefined);
      assert.equal(got[0].headers.TTL, String(ALERT_TTL_S));
    }
    assert.ok(t.logs.includes("push: the board token's change went to 2 of 2 devices"));
  } finally { await t.close(); }
  const off = await pushEnv({ vapid: false });
  try {
    assert.deepEqual(await off.svc.boardTokenChanged(), { tried: 0, reached: 0 });
    assert.equal(off.sent.length, 0);
  } finally { await off.close(); }
});

// ---- an alert's device copy (notify.mjs sendAlert's device leg; board e5157761, M5) ----

test('M5: an alert\'s device copy is ntfy\'s fixed words for its title alone, titled JarvisOS, to the Feed tab; nothing a caller passes reaches the words', () => {
  assert.deepEqual(payloadFor('alert-copy', ORIGIN, { ntfyTitle: NTFY.jobs }), { web_push: 8030, notification: { title: 'JarvisOS', body: ntfyNote(NTFY.jobs), navigate: `${ORIGIN}/#feed` } });
  assert.equal(ntfyNote(NTFY.jobs), 'Job failure: details are in JarvisOS.');
  for (const body of [null, 'rm -rf the secret folder', { ntfyTitle: 'run rm -rf now' }, { ntfyTitle: NTFY.jobs, message: 'secret', body: 'secret' }, { ntfyTitle: { toString: () => NTFY.jobs } }]) {
    const n = payloadFor('alert-copy', ORIGIN, body).notification;
    assert.ok(!JSON.stringify(n).includes('secret') && !JSON.stringify(n).includes('rm -rf'), JSON.stringify(body));
    assert.ok(n.body === ntfyNote(NTFY.jobs) || n.body === ntfyNote(null), n.body);
  }
  assert.equal(payloadFor('alert-copy', ORIGIN, { ntfyTitle: 'not a known title' }).notification.body, ntfyNote(null));
  assert.equal(payloadFor('alert-copy', 'javascript:alert(1)', { ntfyTitle: NTFY.jobs }).notification.navigate, '/#feed');
});

test('M5: alertCopy goes to every device, looking or not, urgent unless low or min, with no Topic and an alert\'s TTL; counts only the devices a push service took it for', async () => {
  const codes = new Map();
  const t = await pushEnv({ status: url => codes.get(url) ?? 201 });
  try {
    assert.deepEqual(await t.svc.alertCopy(NTFY.jobs), { tried: 0, reached: 0 }, 'no device yet');
    const phone = await t.device('phone');
    const pad = await t.device('pad');
    const s = await openStream({ port: t.env.port, headers: { cookie: phone.cookie } });
    assert.deepEqual(await t.svc.alertCopy(NTFY.services, { priority: 'high' }), { tried: 2, reached: 2 });
    for (const d of [phone, pad]) {
      const got = t.opened(d);
      assert.equal(got.length, 1);
      assert.deepEqual(got[0].notification, { title: 'JarvisOS', body: 'Service down: details are in JarvisOS.', navigate: '/#feed' });
      assert.equal(got[0].headers.Urgency, 'high');
      assert.equal(got[0].headers.Topic, undefined);
      assert.equal(got[0].headers.TTL, String(ALERT_TTL_S));
    }
    assert.ok(t.logs.includes("push: an alert's device copy went to 2 of 2 devices"));
    // The post it was kept as, by its id alone; a project's alert the same way, and neither says it in the log.
    const post = '0123456789abcdef', lines = t.logs.length;
    await t.svc.alertCopy(NTFY.services, { post });
    await t.svc.projectAlert({ title: 'Builder: A title', feed: true, severity: 'warning', tag: `jos-project-${post}`, post: `${post}-1` });
    assert.deepEqual(t.opened(pad).slice(-2).map(p => p.notification.navigate), [`/#feed/post/${post}`, `/#feed/post/${post}-1`]);
    assert.ok(!t.logs.slice(lines).some(l => l.includes(post)));
    await t.svc.alertCopy(NTFY.jobs);
    assert.equal(t.opened(phone).at(-1).headers.Urgency, 'high', 'default is urgent');
    for (const priority of ['low', 'min']) {
      await t.svc.alertCopy(NTFY.jobs, { priority });
      assert.equal(t.opened(phone).at(-1).headers.Urgency, 'normal', priority);
    }
    // A 429 (or any refusal) is not reached.
    codes.set(phone.r.sub.endpoint, 429);
    assert.deepEqual(await t.svc.alertCopy(NTFY.jobs), { tried: 2, reached: 1 });
    codes.set(pad.r.sub.endpoint, 500);
    assert.deepEqual(await t.svc.alertCopy(NTFY.jobs), { tried: 2, reached: 0 });
    assert.ok(t.logs.includes("push: an alert's device copy went to 0 of 2 devices"));
    await s.close();
  } finally { await t.close(); }
  const off = await pushEnv({ vapid: false });
  try {
    assert.deepEqual(await off.svc.alertCopy(NTFY.jobs), { tried: 0, reached: 0, off: true });
    assert.equal(off.sent.length, 0);
  } finally { await off.close(); }
});

test('the board token\'s removal counts only the devices the push service took it for; with none, or push off, it tries none', async () => {
  const codes = new Map();
  const t = await pushEnv({ status: url => codes.get(url) ?? 201 });
  try {
    assert.deepEqual(await t.svc.boardTokenOff(), { tried: 0, reached: 0 }, 'no device yet');
    assert.ok(t.logs.includes("push: the board token's removal went to 0 of 0 devices"));
    const a = await t.device('phone');
    const b = await t.device('pad');
    codes.set(a.r.sub.endpoint, 500);
    assert.deepEqual(await t.svc.boardTokenOff(), { tried: 2, reached: 1 });
    assert.ok(t.logs.includes("push: the board token's removal went to 1 of 2 devices"));
    codes.set(b.r.sub.endpoint, 403);
    assert.deepEqual(await t.svc.boardTokenOff(), { tried: 2, reached: 0 });
  } finally { await t.close(); }
  const off = await pushEnv({ vapid: false });
  try {
    // (No device can subscribe while push is off: the route answers 503.)
    assert.deepEqual(await off.svc.boardTokenOff(), { tried: 0, reached: 0 });
    assert.equal(off.sent.length, 0);
    assert.deepEqual(off.logs.filter(l => l.includes('board token')), []);
  } finally { await off.close(); }
});
