// A chat env (chat-env.mjs) with a push service whose fetch the test answers and whose timers
// it moves. `counted` is the service's countedDevices, live: push a device's id into it,
// or pass a function as `countedDevices`. Each push is opened as its device would. Every endpoint
// is invented and nothing leaves the test.
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { makeChatEnv } from './chat-env.mjs';
import { createPushService } from '../../lib/chat-push.mjs';
import { vapidKeys, newVapidKeys, decrypt, b64u } from '../../lib/webpush.mjs';

// `more(env)`: other options of the service that need the env made first (lib/front.mjs's).
export async function makePushEnv({ answer = () => 201, vapid = true, queue = {}, countedDevices = null, more = () => ({}) } = {}) {
  const holder = { svc: null };
  const env = await makeChatEnv({ routes: { push: { on: () => holder.svc?.on() ?? false, publicKey: () => null, testHosts: null }, config: {} } });
  const sent = [], timers = [], logs = [], counted = [];
  const svc = holder.svc = createPushService({
    devices: env.devices, store: env.store, socket: env.socket, lastStream: () => null,
    vapid: vapid ? { ...vapidKeys(newVapidKeys().privateKey), subject: 'mailto:owner@example.com' } : null,
    now: env.now, log: l => logs.push(l), startedAt: env.clock.t, countedDevices: countedDevices ?? counted,
    fetchImpl: async (url, init) => { sent.push({ url, init }); return { status: await answer(url), arrayBuffer: async () => new ArrayBuffer(0) }; },
    setTimer: (fn, ms) => { const t = { fn, at: env.clock.t + ms, done: false }; timers.push(t); return t; },
    clearTimer: t => { t.done = true; }, checkMs: 3600e3, ...queue, ...more(env)
  });
  const device = async name => {
    const e = createECDH('prime256v1');
    e.generateKeys();
    const auth = b64u(randomBytes(16));
    const url = `https://web.push.apple.com/${randomBytes(6).toString('hex')}`;
    const d = await env.pair(name);
    const res = await env.call({ method: 'POST', path: '/api/push/subscription', headers: { cookie: d.cookie, origin: `http://127.0.0.1:${env.port}` }, body: { endpoint: url, expirationTime: null, keys: { p256dh: b64u(e.getPublicKey()), auth } } });
    assert.equal(res.status, 200, res.text);
    return { ...d, url, opened: () => sent.filter(x => x.url === url).map(x => ({ ...JSON.parse(decrypt({ body: x.init.body, uaPrivate: e.getPrivateKey(), authSecret: auth })), headers: x.init.headers })) };
  };
  const advance = async ms => {
    env.clock.t += ms;
    for (const t of timers) if (!t.done && t.at <= env.clock.t) { t.done = true; t.fn(); }
    await svc.idle();
  };
  // A card relayed now, and the wait cardWaits would make of it.
  const card = async requestId => {
    const relayedAt = env.clock.t;
    await env.store.openPermission({ requestId, tool: 'Bash', description: 'x', inputPreview: '{}', relayedAt });
    return { key: `card:${requestId}`, requestId, since: relayedAt };
  };
  return { env, svc, sent, logs, counted, device, advance, card, close: async () => { svc.stop(); await env.close(); } };
}
