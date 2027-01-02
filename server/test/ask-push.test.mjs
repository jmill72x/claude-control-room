// What a push says when the lead's message has answer buttons (lib/ask-push.mjs, and considerChat in
// lib/chat-push.mjs): the five fixed lines, when it is one of them and when "New message", the minute
// rule both ways, a re-send, an approval's push beside it, the wiring, and the whole way over real
// loopback servers. Every message here is invented, and nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createECDH, randomBytes } from 'node:crypto';
import { ASKS_ON, ASK_BODIES, askLine, isAskPush } from '../lib/ask-push.mjs';
import { LETTERS } from '../lib/choice-rule.mjs';
import { createPushService, payloadFor, BODIES, CHAT_QUIET_MS, CHAT_REPEAT_MS } from '../lib/chat-push.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { createRoutineChat } from '../lib/routine-chat.mjs';
import { REPUSH_BODIES } from '../lib/repush.mjs';
import { vapidKeys, newVapidKeys, decrypt, b64u } from '../lib/webpush.mjs';
import { call, makeChatEnv } from './helpers/chat-env.mjs';
import { makePushEnv } from './helpers/push-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const SEC = 1e3;
const NEW = BODIES.chat;
const asks = (n, marker = 'MARKER') => `Which ${marker} colour for the shed?\n\n${[...LETTERS].slice(0, n).map((l, i) => `(${l}) ${marker} shade number ${i + 1}`).join('\n')}`;
const line = n => `Asks you: ${['two', 'three', 'four', 'five', 'six'][n - 2]} choices wait in Chat`;

// makePushEnv with the words joined as server.mjs joins them. `at.seen` is the device's last stream.
async function make(t, { words = null, ...over } = {}) {
  const at = { seen: null, buttons: true };
  const p = await makePushEnv({ ...over, more: env => ({ lastStream: () => at.seen, chatWords: words ?? (() => askLine({ store: env.store, buttons: () => at.buttons })) }) });
  t.after(() => p.close());
  let n = 0;
  const say = async text => { const m = await p.env.store.append({ from: 'jarvis', kind: 'chat', text, clientId: `r${++n}` }); await p.svc.idle(); return m; };
  const wait = ms => p.advance(ms);
  return { ...p, at, say, wait, bodies: d => d.opened().map(x => x.notification.body) };
}

test('the five lines, whole, and nothing else passes for one', () => {
  assert.equal(ASKS_ON, true);
  assert.deepEqual(ASK_BODIES, [
    'Asks you: two choices wait in Chat', 'Asks you: three choices wait in Chat', 'Asks you: four choices wait in Chat',
    'Asks you: five choices wait in Chat', 'Asks you: six choices wait in Chat'
  ]);
  assert.equal(ASK_BODIES.length, LETTERS.length - 1, 'one for each number of choices a message can have');
  assert.ok(Object.isFrozen(ASK_BODIES));
  for (const b of ASK_BODIES) assert.ok(isAskPush(b));
  for (const b of ['Asks you: seven choices wait in Chat', 'Asks you: MARKER', `${ASK_BODIES[0]} `, `${ASK_BODIES[0]}\n`, '', null, undefined, 3, [ASK_BODIES[0]], { body: ASK_BODIES[0] }]) assert.equal(isAskPush(b), false, String(b));
});

test('the payload: a chat push says one of the five or "New message", and no other kind takes them', () => {
  const site = 'https://mini.example.ts.net';
  assert.deepEqual(payloadFor('chat', site, ASK_BODIES[1]), { web_push: 8030, notification: { title: 'Jarvis', body: 'Asks you: three choices wait in Chat', navigate: `${site}/#chat/new`, app_badge: 1 } });
  for (const b of ['MARKER', 'Asks you: MARKER', '', null, undefined, 3, { text: 'MARKER' }]) assert.deepEqual(payloadFor('chat', site, b), { web_push: 8030, notification: { title: 'Jarvis', body: NEW, navigate: `${site}/#chat/new`, app_badge: 1 } });
  assert.equal(payloadFor('approval', site, ASK_BODIES[1]).notification.body, BODIES.approval);
  assert.equal(payloadFor('offline', site, ASK_BODIES[1]).notification.body, BODIES.offline);
});

test('each number of choices has its line; one, seven, none and every doubt say "New message"', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  const says = async text => { await p.wait(2 * CHAT_REPEAT_MS); await p.say(text); return p.bodies(phone).at(-1); };
  for (const n of [2, 3, 4, 5, 6]) assert.equal(await says(asks(n)), line(n));
  let sent = p.sent.length;
  for (const [what, text] of [
    ['a report', 'The shed is painted.'],
    ['a question with no choices', 'Which colour for the shed?'],
    ['one choice', 'Which?\n(a) the red one'],
    ['seven', `${asks(6)}\n(g) one more`],
    ['out of order', 'Which?\n(a) the red one\n(c) the blue one'],
    ['a code block among them', 'Which?\n(a) the red one\n```\nx\n```\n(b) the blue one'],
    ['quoted lines', '> (a) the red one\n> (b) the blue one'],
    ['a bare go-ahead', 'Paint it?\n(a) Yes\n(b) the blue one'],
    ['a C&P', 'Next?\n(a) C&P the shed\n(b) the blue one']
  ]) { assert.equal(await says(text), NEW, what); assert.equal(p.sent.length, ++sent, `${what}: it still goes`); }
});

test('nothing of the message is in the push: no word, no letter, and the same headers as ever', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  await p.say(asks(3));
  const [{ headers, ...payload }] = phone.opened();
  assert.deepEqual(payload, { web_push: 8030, notification: { title: 'Jarvis', body: line(3), navigate: '/#chat/new', app_badge: 1 } });
  assert.deepEqual([headers.Topic, headers.TTL, headers.Urgency], ['jos-chat', '3600', 'normal']);
  assert.ok(!p.logs.join('\n').includes('MARKER'));
});

test('"New message" when there would be no buttons: the row in Switches off, a routine\'s post, or he has written since', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  p.at.buttons = false;
  await p.say(asks(3));
  assert.deepEqual(p.bodies(phone), [NEW]);
  p.at.buttons = true;
  await p.wait(2 * CHAT_REPEAT_MS);
  const r = await createRoutineChat({ store: p.env.store, now: p.env.now, log: () => {} }).post({ kind: 'brief', text: asks(3), id: 'one' });
  assert.equal(r.ok, true);
  await p.svc.idle();
  assert.deepEqual(p.bodies(phone), [NEW, NEW]);
  // The push waits its 10 s, and he answers from another device meanwhile.
  await p.wait(2 * CHAT_REPEAT_MS);
  p.at.seen = p.env.clock.t - 3 * SEC;
  await p.say(asks(3));
  await p.env.store.append({ from: 'jeff', kind: 'chat', text: `And mine. ${asks(2)}`, clientId: 'c1', state: 'queued' });
  await p.wait(CHAT_QUIET_MS);
  assert.deepEqual(p.bodies(phone), [NEW, NEW, NEW]);
});

test('an event or a notice after the question changes nothing, and neither does an open approval card', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  p.at.seen = p.env.clock.t - 3 * SEC;
  await p.say(asks(4));
  await p.env.store.append({ from: 'system', kind: 'notice', text: 'the channel restarted' });
  await p.card('abcde');
  await p.wait(CHAT_QUIET_MS);
  assert.deepEqual(p.bodies(phone).sort(), [line(4), BODIES.approval].sort());
  const topics = Object.fromEntries(phone.opened().map(x => [x.notification.body, x.headers.Topic]));
  assert.notEqual(topics[line(4)], topics[BODIES.approval], 'neither takes the other\'s place');
});

test('any fault says "New message", and never costs the push', async t => {
  let n = 0;
  for (const words of [() => { throw new Error('x'); }, () => 'MARKER', () => 7, () => undefined, () => (++n === 1 ? null : 'MARKER')]) {
    const p = await make(t, { words });
    const phone = await p.device('phone');
    await p.say(asks(3));
    await p.say(asks(3));
    assert.deepEqual(p.bodies(phone), [NEW], `${words}: and one a minute, as for any "New message"`);
  }
  const store = { newest: () => [{ from: 'jarvis', kind: 'chat', text: asks(3) }] };
  assert.equal(askLine({ store }), line(3));
  assert.equal(askLine({ store, buttons: () => { throw new Error('x'); } }), null);
  assert.equal(askLine({ store, buttons: () => undefined }), null, 'only a plain yes counts');
  assert.equal(askLine({ store: { newest: () => { throw new Error('x'); } } }), null);
  assert.equal(askLine({ store: { newest: () => [] } }), null);
  assert.equal(askLine({ store: { newest: () => [{ from: 'jarvis', kind: 'chat', text: null }] } }), null);
  assert.equal(askLine({ store, on: false }), null, 'THE WAY BACK');
});

test('the minute: a question gets through once after a "New message", and nothing gets through after a question', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  await p.say('A report.');
  await p.wait(10 * SEC);
  await p.say('Another report.');
  assert.deepEqual(p.bodies(phone), [NEW], 'plain after plain: one a minute, as ever');
  await p.say(asks(3));
  assert.deepEqual(p.bodies(phone), [NEW, line(3)]);
  await p.wait(10 * SEC);
  await p.say(asks(2));
  await p.say('A report.');
  assert.equal(p.sent.length, 2, 'neither a second question nor a plain one');
  // The question's own minute, not the first message's: 55 s after the question.
  await p.wait(45 * SEC);
  await p.say('A report.');
  assert.equal(p.sent.length, 2);
  await p.wait(5 * SEC);
  await p.say('A report.');
  assert.deepEqual(p.bodies(phone), [NEW, line(3), NEW]);
  await p.say(asks(5));
  assert.deepEqual(p.bodies(phone).slice(3), [line(5)], 'and a question after that one again');
});

test('the minute is each device\'s own, and a dropped question uses up nothing', async t => {
  let go;
  const held = new Promise(r => { go = r; });
  const p = await make(t, { answer: () => held.then(() => 201), queue: { sendConcurrency: 1, sendQueueMax: 1 } });
  const all = [await p.device('phone'), await p.device('pad'), await p.device('laptop')];
  await p.env.store.append({ from: 'jarvis', kind: 'chat', text: asks(3), clientId: 'first' }); // one goes, one waits, no room for the third
  assert.deepEqual(p.logs.filter(l => /a chat push to \w+ was dropped/.test(l)).length, 1);
  go();
  await p.svc.idle();
  assert.deepEqual(all.map(d => p.bodies(d).length), [1, 1, 0]);
  await p.say(asks(3));
  assert.deepEqual(all.map(d => p.bodies(d)), [[line(3)], [line(3)], [line(3)]], 'the next one goes to the one it missed');
  const q = await make(t);
  const one = await q.device('phone');
  await q.say('A report.');
  const two = await q.device('pad');
  await q.say(asks(2));
  await q.say(asks(2));
  assert.deepEqual([q.bodies(one), q.bodies(two)], [[NEW, line(2)], [line(2)]]);
});

test('the 10 s rule: the line is of the thread as the push goes, one push for both; a look in between saw the first alone', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  const t0 = p.env.clock.t;
  p.at.seen = t0 - 3 * SEC;
  await p.say('A report.');
  await p.wait(2 * SEC);
  await p.say(asks(3));
  assert.equal(p.sent.length, 0);
  await p.wait(CHAT_QUIET_MS);
  assert.deepEqual(p.bodies(phone), [line(3)]);
  // A report, a look at it, then the question, all while the first push still waits.
  await p.wait(2 * CHAT_REPEAT_MS);
  p.at.seen = p.env.clock.t - 3 * SEC;
  await p.say('A report.');
  await p.wait(2 * SEC);
  p.at.seen = p.env.clock.t;
  await p.wait(1 * SEC);
  await p.say(asks(4));
  await p.wait(5 * SEC);
  assert.equal(p.sent.length, 1, 'seen under 10 s ago');
  await p.wait(5 * SEC);
  assert.deepEqual(p.bodies(phone), [line(3), line(4)]);
  // And one that he saw after the last message is not pushed at all.
  await p.wait(2 * CHAT_REPEAT_MS);
  p.at.seen = p.env.clock.t - 3 * SEC;
  await p.say(asks(4));
  p.at.seen = p.env.clock.t + SEC;
  await p.wait(2 * CHAT_QUIET_MS);
  assert.equal(p.sent.length, 2);
  p.at.seen = 'open';
  await p.say(asks(4));
  assert.equal(p.sent.length, 2, 'he is looking');
});

test('an edit pushes nothing, whatever it makes of the message; a re-send has its own words', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  const m = await p.say('A report.');
  await p.wait(2 * CHAT_REPEAT_MS);
  assert.equal((await p.env.store.edit(m.id, asks(3))).ok, true);
  await p.svc.idle();
  assert.deepEqual(p.bodies(phone), [NEW]);
  await p.say(asks(3));
  await p.svc.resend('chat');
  assert.deepEqual(p.bodies(phone), [NEW, line(3), REPUSH_BODIES.chat]);
});

test('server.mjs: the push service asks the chat\'s own store, by the row of the buttons', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /createPushService\(\{[^\n]*chatWords: \(\) => askLine\(\{ store: chatStore, buttons: \(\) => switches\.get\('choices'\) !== 'off' \}\)/);
  assert.match(src, /createChoices\(\{ store: chatStore, on: \(\) => switches\.get\('choices'\) !== 'off',/, 'the same row as the buttons themselves');
});

test('end to end: the lead\'s replies over his socket reach a pretend push service, three choices with the new line and a plain one with the old', async t => {
  const got = [];
  const listen = async handler => { const s = createServer(handler); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise(r => s.close(r)); }); return s.address().port; };
  const pushPort = await listen((req, res) => { const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => { got.push(Buffer.concat(chunks)); res.writeHead(201); res.end(); }); });
  const host = `127.0.0.1:${pushPort}`, testHosts = new Set([host]);
  let svc = null;
  const env = await makeChatEnv({ routes: { push: { on: () => svc?.on() ?? false, publicKey: () => null, testHosts }, config: {} } });
  t.after(() => env.close());
  svc = createPushService({
    devices: env.devices, store: env.store, socket: env.socket, lastStream: id => env.routes.lastStream(id), now: env.now, log: () => {}, startedAt: env.clock.t, checkMs: 3600e3, testHosts, fetchImpl: fetch,
    vapid: { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' }, chatWords: () => askLine({ store: env.store })
  });
  t.after(() => svc.stop());
  const e = createECDH('prime256v1'), auth = b64u(randomBytes(16));
  e.generateKeys();
  const phone = await env.pair('phone');
  const on = await env.call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: phone.cookie, origin: `http://127.0.0.1:${env.port}` }, body: { endpoint: `http://${host}/push/1`, expirationTime: null, keys: { p256dh: b64u(e.getPublicKey()), auth } } });
  assert.equal(on.status, 200, on.text);
  const router = createSocketRouter({ store: env.store, now: env.now, onEvent: () => {}, log: () => {} });
  const port = await listen((req, res) => router.handler(req, res));
  const { token } = (await call({ port, method: 'POST', path: '/v1/hello', body: { pid: 1 } })).json;
  const reply = async (clientId, text) => {
    const r = await call({ port, method: 'POST', path: '/v1/reply', headers: { [SESSION_HEADER]: token }, body: { clientId, text } });
    assert.equal(r.status, 200, r.text);
    await svc.idle();
    return got.map(body => decrypt({ body, uaPrivate: e.getPrivateKey(), authSecret: auth }).toString());
  };
  assert.deepEqual((await reply('one', 'MARKER is painted.')).map(x => JSON.parse(x).notification.body), [NEW]);
  const all = await reply('two', asks(3));
  assert.deepEqual(all.map(x => JSON.parse(x).notification.body), [NEW, line(3)]);
  assert.ok(!all.join().includes('MARKER'));
});

guardLivePort(test, assert);
