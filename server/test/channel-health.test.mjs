// GET /api/health says whether the lead's channel is connected (NEXT §190, the first build
// of retiring Discord): what it answers in each state, to whom, and since when. The channel's
// routes and the page's are both served on loopback ports of their own (the router doesn't
// care what it listens on, and the agents' sandbox allows no Unix socket); every name, time
// and version is invented, and nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandler } from '../routes.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createSocketRouter, HEARTBEAT_FRESH_MS, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { healthAnswer, fromThisMachine } from '../lib/channel-health.mjs';
import { PROXY_HEADERS } from '../lib/proxy-headers.mjs';

const T0 = Date.parse('2026-12-23T12:00:00.000Z');
const iso = ms => new Date(ms).toISOString();
const LOCAL = { headers: { host: '127.0.0.1:8322' } };

// The cases of jarvis's tests/fixtures/hears-cases.json that this server can give, copied:
// the same table its reader (LINE_PROBE in bin/jarvis-start) is held to. Change both together.
const CASES = [
  { name: 'connected', body: '{"ok":true,"channel":{"connected":true,"since":"2026-12-23T12:00:00.000Z","version":"0.4.16"}}', word: 'connected' },
  { name: 'not connected, since is null', body: '{"ok":true,"channel":{"connected":false,"since":null,"version":null}}', word: 'fresh' },
  { name: 'the answer before build 0', body: '{"ok":true}', word: 'silent' },
  { name: 'channel is null', body: '{"ok":true,"channel":null}', word: 'silent' }
];
// What the reader makes of an answer that was a 200: its rule, in the same few steps.
const word = body => {
  const { connected, since } = JSON.parse(body)?.channel ?? {};
  if (connected !== false) return connected === true ? 'connected' : 'silent';
  // Not connected counts only once it has lasted 90 seconds: after each restart of this server the
  // line reads false until the channel tries again.
  return typeof since === 'string' && Date.now() - Date.parse(since) >= 90e3 ? 'disconnected' : 'fresh';
};

const listen = handler => new Promise(resolve => { const s = createServer(handler); s.listen(0, '127.0.0.1', () => resolve(s)); });
const ask = (port, { method = 'GET', path = '/api/health', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const raw = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const req = request({ host: '127.0.0.1', port, method, path, agent: false, headers: { ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': raw.length } : {}), ...headers } }, res => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', c => { text += c; });
    res.on('end', () => resolve({ status: res.statusCode, text, json: JSON.parse(text) }));
  });
  req.on('error', reject);
  req.end(raw ?? undefined);
});
const until = async (fn, what) => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > 5000) throw new Error(`timed out waiting for ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
};

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'chan-health-'));
  const clock = { t: T0 - 60e3 };
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t });
  await store.load();
  const socket = createSocketRouter({ store, now: () => clock.t, log: () => {}, pingMs: 60e3, inboundBufferMax: 64 * 1024, verifyRestart: async () => ({ ok: true }) });
  const channel = await listen(socket.handler);
  const page = await listen(createHandler({ cache: null, todos: null, config: null, channelLine: socket.channelLine }));
  const env = { clock, store, socket, channelPort: channel.address().port, token: null, streams: [] };
  env.health = headers => ask(page.address().port, { headers });
  env.channel = async () => (await env.health()).json.channel;
  env.post = (path, body = {}) => ask(env.channelPort, { method: 'POST', path, body, headers: env.token ? { [SESSION_HEADER]: env.token } : {} });
  env.hello = async (body = { pid: 100, version: '0.4.16' }) => { const h = await env.post('/v1/hello', body); assert.equal(h.status, 200); env.token = h.json.token; };
  env.open = async ({ paused = false } = {}) => {
    let up = false;
    const req = request({ host: '127.0.0.1', port: env.channelPort, path: '/v1/inbound', agent: false, headers: { [SESSION_HEADER]: env.token } }, res => { up = true; res.on('error', () => {}); if (!paused) res.resume(); else res.pause(); });
    req.on('error', () => {});
    req.end();
    env.streams.push(req);
    // The headers go with the first line written, so the server's side says it is open.
    await until(() => socket.status().streaming, 'the stream');
    return { req, up: () => up };
  };
  env.done = async () => {
    for (const s of env.streams) s.destroy();
    channel.closeAllConnections(); page.closeAllConnections();
    await Promise.all([channel, page].map(s => new Promise(r => s.close(r))));
    await rm(dir, { recursive: true, force: true });
  };
  return env;
}

test('each case the server can give is byte for byte the one the reader is held to', () => {
  const given = {
    connected: healthAnswer(LOCAL, () => ({ connected: true, since: T0, version: '0.4.16' })),
    'not connected, since is null': healthAnswer(LOCAL, () => ({ connected: false, since: null, version: null })),
    'the answer before build 0': healthAnswer({ headers: { host: 'mini.example.ts.net' } }, () => ({ connected: true, since: T0, version: '0.4.16' })),
    'channel is null': healthAnswer(LOCAL, () => null)
  };
  for (const c of CASES) {
    assert.equal(JSON.stringify(given[c.name]), c.body, c.name);
    assert.equal(word(c.body), c.word, c.name);
  }
});

const THEIRS = join(homedir(), 'Projects', 'jarvis', 'tests', 'fixtures', 'hears-cases.json');
test('the copied cases are still jarvis\'s own', { skip: existsSync(THEIRS) ? false : 'no jarvis checkout with that table on this machine' }, () => {
  const { cases } = JSON.parse(readFileSync(THEIRS, 'utf8'));
  for (const c of CASES) {
    const theirs = cases.find(x => x.name === c.name);
    assert.deepEqual({ status: theirs?.serve?.status, body: theirs?.serve?.body, word: theirs?.word }, { status: 200, body: c.body, word: c.word }, c.name);
  }
});

test('connected is a stream open now: not before hello, not at hello, not after the stream closes; since is when each state began', async () => {
  const env = await setup();
  try {
    const start = env.clock.t;
    assert.deepEqual(await env.channel(), { connected: false, since: iso(start), version: null }, 'never yet: since the server began');
    env.clock.t += 5e3;
    await env.hello();
    assert.equal(env.socket.status().channelConnected, true, 'the chat page\'s own word is looser');
    assert.deepEqual(await env.channel(), { connected: false, since: iso(start), version: null }, 'a hello alone hears nothing');
    env.clock.t = T0;
    await env.post('/v1/heartbeat');
    const s = await env.open();
    assert.equal((await env.health()).text, CASES[0].body);
    // Beats, and the holder's second stream in place of its first, are the same state.
    env.clock.t += 15e3;
    await env.post('/v1/heartbeat');
    await env.open();
    await env.post('/v1/heartbeat');
    env.clock.t += 5e3;
    assert.deepEqual(await env.channel(), { connected: true, since: iso(T0), version: '0.4.16' });
    void s;
    // The stream closes from the channel's side; heartbeats alone are not hearing.
    const closedAt = env.clock.t;
    env.streams.at(-1).destroy();
    await until(() => !env.socket.status().streaming, 'the stream to close');
    env.clock.t += 10e3;
    await env.post('/v1/heartbeat');
    assert.equal(env.socket.status().channelConnected, true);
    assert.deepEqual(await env.channel(), { connected: false, since: iso(closedAt), version: null });
  } finally { await env.done(); }
});

test('a channel that hangs with its stream open reads false 45 s after its last heartbeat, dated to then whenever it is asked', async () => {
  const env = await setup();
  try {
    env.clock.t = T0;
    await env.hello();
    await env.open();
    env.clock.t = T0 + HEARTBEAT_FRESH_MS - 1;
    assert.equal((await env.channel()).connected, true);
    const lapsed = iso(T0 + HEARTBEAT_FRESH_MS);
    assert.equal(HEARTBEAT_FRESH_MS, 45e3, 'the README and the watch\'s words say 45 seconds');
    // Nobody asks for ten minutes, then the channel wakes: false from the lapse until the beat.
    env.clock.t = T0 + 10 * 60e3;
    assert.deepEqual(await env.channel(), { connected: false, since: lapsed, version: null });
    assert.equal(env.socket.status().streaming, true, 'the stream never closed');
    await env.post('/v1/heartbeat');
    assert.deepEqual(await env.channel(), { connected: true, since: iso(env.clock.t), version: '0.4.16' });
  } finally { await env.done(); }
});

// Nobody asks in between, so only the socket's own events can date these.
const quiet = {
  'its waking heartbeat': async env => { env.clock.t = T0 + 5 * 60e3; await env.post('/v1/heartbeat'); env.clock.t += 9e3; return { connected: true, since: iso(T0 + 5 * 60e3), version: '0.4.16' }; },
  'its late bye': async env => { env.clock.t = T0 + 5 * 60e3; await env.post('/v1/bye'); return { connected: false, since: iso(T0 + 45e3), version: null }; },
  'its stream closing late': async env => { env.clock.t = T0 + 5 * 60e3; env.streams[0].destroy(); await until(() => !env.socket.status().streaming, 'the close'); return { connected: false, since: iso(T0 + 45e3), version: null }; },
  'another channel\'s hello': async env => { env.clock.t = T0 + 5 * 60e3; env.token = null; await env.hello({ pid: 200, version: '0.5.0' }); return { connected: false, since: iso(T0 + 45e3), version: null }; },
  'a bye in time': async env => { env.clock.t = T0 + 9e3; await env.post('/v1/bye'); env.clock.t += 60e3; return { connected: false, since: iso(T0 + 9e3), version: null }; },
  'its own hello again': async env => { env.clock.t = T0 + 9e3; await env.hello(); env.clock.t += 9e3; return { connected: false, since: iso(T0 + 9e3), version: null }; },
  'its hello and stream again': async env => { env.clock.t = T0 + 9e3; await env.hello(); await until(() => !env.socket.status().streaming, 'the old stream'); await env.open(); env.clock.t += 9e3; return { connected: true, since: iso(T0 + 9e3), version: '0.4.16' }; }
};
for (const [what, run] of Object.entries(quiet)) {
  test(`unasked in between: ${what} is dated right`, async () => {
    const env = await setup();
    try {
      env.clock.t = T0;
      await env.hello();
      await env.open();
      const expected = await run(env);
      assert.deepEqual(await env.channel(), expected);
    } finally { await env.done(); }
  });
}

test('a channel that stops reading has its stream cut, and reads false from then', async () => {
  const env = await setup();
  try {
    env.clock.t = T0;
    await env.hello();
    await env.open({ paused: true });
    env.clock.t += 7e3;
    for (let i = 0; i < 400 && env.socket.status().streaming; i++) await env.store.append({ from: 'jeff', text: 'x'.repeat(15000), state: 'queued' });
    assert.equal(env.socket.status().streaming, false, 'cut');
    env.clock.t += 7e3;
    assert.deepEqual(await env.channel(), { connected: false, since: iso(T0 + 7e3), version: null });
  } finally { await env.done(); }
});

test('a channel process killed outright, which says no goodbye, reads false at once', async () => {
  const env = await setup();
  let child = null;
  try {
    env.clock.t = T0;
    await env.hello();
    const code = 'const [port, name, token] = process.argv.slice(1); require("node:http").get({ host: "127.0.0.1", port, path: "/v1/inbound", headers: { [name]: token } }, r => r.resume());';
    child = spawn(process.execPath, ['-e', code, String(env.channelPort), SESSION_HEADER, env.token], { stdio: 'ignore' });
    await until(() => env.socket.status().streaming, 'the process\'s stream');
    assert.equal((await env.channel()).connected, true);
    child.kill('SIGKILL');
    // The test's clock stands still, so no heartbeat rule can be what turns it.
    await until(() => !env.socket.status().streaming, 'the system to close it');
    assert.equal((await env.channel()).connected, false);
  } finally { child?.kill('SIGKILL'); await env.done(); }
});

test('only a caller on this machine is told: any proxy header, or a Host that is not loopback, gets the old answer to the byte', async () => {
  const env = await setup();
  try {
    await env.hello();
    await env.open();
    for (const host of ['127.0.0.1:8322', 'localhost:8322', 'LOCALHOST', '127.0.0.1']) assert.equal((await env.health({ Host: host })).json.channel?.connected, true, host);
    // As Tailscale Serve passes a request on: the Serve name, and its own headers.
    const outside = [
      { Host: 'mini.example.ts.net', 'X-Forwarded-For': '100.64.0.9', 'X-Forwarded-Proto': 'https', 'Tailscale-User-Login': 'someone@example.com' },
      { Host: 'mini.example.ts.net' }, { Host: 'mini.example.ts.net:8322' }, { Host: '127.0.0.1.example.com' }, { Host: 'localhost.example.com:8322' }, { Host: '100.64.0.9:8322' },
      ...PROXY_HEADERS.map(name => ({ Host: '127.0.0.1:8322', [name]: name === 'cdn-loop' ? 'x' : '' }))
    ];
    for (const headers of outside) {
      const r = await env.health(headers);
      assert.equal(r.status, 200);
      assert.equal(r.text, '{"ok":true}', JSON.stringify(headers));
    }
    assert.equal(fromThisMachine({ headers: {} }), false, 'no Host');
    assert.equal(fromThisMachine(undefined), false);
  } finally { await env.done(); }
});

test('it always answers 200 with ok true: no chat, a line that throws, one of another shape, and a store that fails at everything', async () => {
  const handler = channelLine => createHandler({ cache: null, todos: null, config: null, ...(channelLine === undefined ? {} : { channelLine }) });
  const odd = [undefined, null, () => null, () => undefined, () => 'connected', () => ({}), () => ({ connected: 'true' }), () => ({ connected: 1 }), () => { throw new Error('broken'); }, 'not a function'];
  for (const [i, line] of odd.entries()) {
    const page = await listen(handler(line));
    try {
      const r = await ask(page.address().port);
      assert.equal(r.status, 200);
      assert.equal(r.text, CASES[3].body, `case ${i}`);
    } finally { page.closeAllConnections(); await new Promise(r => page.close(r)); }
  }
  // Times and versions that are not plain ones are left out; the word still goes.
  for (const since of [NaN, Infinity, 9e15, '2026-12-23', undefined, null]) assert.deepEqual(healthAnswer(LOCAL, () => ({ connected: false, since, version: null })).channel, { connected: false, since: null, version: null });
  for (const version of ['', 'a b', '<b>1</b>', '1'.repeat(41), 'v\n1', 7, undefined]) assert.equal(healthAnswer(LOCAL, () => ({ connected: true, since: T0, version })).channel.version, null, String(version));
  // The real router over a store whose every read and write throws.
  const broken = new Proxy({}, { get: () => { throw new Error('the store is broken'); } });
  const router = createSocketRouter({ store: broken, now: () => T0, log: () => {} });
  assert.deepEqual(healthAnswer(LOCAL, router.channelLine), { ok: true, channel: { connected: false, since: iso(T0), version: null } });
});

const FULL = 'ab12cd3'.padEnd(40, '4');
test('which commit runs and since when: for a caller on this machine alone; what can\'t be read is null, and never a failed answer', async () => {
  const running = () => ({ commit: FULL, startedAt: T0 });
  const line = () => ({ connected: true, since: T0, version: '0.4.16' });
  const said = { commit: 'ab12cd3', startedAt: iso(T0) };
  assert.deepEqual(healthAnswer(LOCAL, line, running), { ok: true, channel: { connected: true, since: iso(T0), version: '0.4.16' }, server: said });
  assert.deepEqual(healthAnswer(LOCAL, () => { throw new Error('x'); }, running), { ok: true, channel: null, server: said }, 'the two parts don\'t cost each other');
  // The readers there are go by these, in this order (LINE_PROBE and the watchdog): what is new comes after.
  assert.ok(JSON.stringify(healthAnswer(LOCAL, line, running)).startsWith(CASES[0].body.slice(0, -1)));
  assert.equal(word(JSON.stringify(healthAnswer(LOCAL, line, running))), 'connected');
  const nothing = { commit: null, startedAt: null };
  for (const [odd, want] of [
    [() => ({ commit: null, startedAt: T0 }), { commit: null, startedAt: iso(T0) }],
    [() => ({ commit: 'ab12cd3', startedAt: 'soon' }), nothing], // not a whole commit
    [() => ({ commit: `${FULL}\n`, startedAt: NaN }), nothing],
    [() => ({ commit: { toString: () => FULL }, startedAt: Infinity }), nothing],
    [() => null, nothing], [() => undefined, nothing], [() => { throw new Error('x'); }, nothing],
    [() => ({ get commit() { throw new Error('x'); }, startedAt: T0 }), nothing]
  ]) assert.deepEqual(healthAnswer(LOCAL, null, odd).server, want, String(odd));
  // Everybody else: to the byte what it was. Nor is it asked for them.
  const never = () => { throw new Error('asked'); };
  for (const headers of [{ host: 'mini.example.ts.net' }, { host: '100.64.0.1:8322' }, {}, ...PROXY_HEADERS.map(h => ({ host: '127.0.0.1:8322', [h]: 'x' }))]) {
    assert.equal(JSON.stringify(healthAnswer({ headers }, never, never)), '{"ok":true}', JSON.stringify(headers));
  }
  // Over the route.
  const page = await listen(createHandler({ cache: null, todos: null, config: null, running }));
  try {
    const port = page.address().port;
    assert.deepEqual((await ask(port)).json, { ok: true, channel: null, server: said });
    assert.equal((await ask(port, { headers: { host: 'mini.example.ts.net' } })).text, '{"ok":true}');
  } finally { page.closeAllConnections(); await new Promise(r => page.close(r)); }
  const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /^ {2}running: \(\) => \(\{ commit: restartLoop\.commit\(\), startedAt: STARTED_AT \}\),$/m, 'what the restart loop read once, at start');
});

test('the server hands the route its own channel socket, read at each ask (source test)', () => {
  const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const api = src.slice(src.indexOf('const api = createHandler({'), src.indexOf('\n});', src.indexOf('const api = createHandler({')));
  assert.match(api, /^ {2}channelLine: \(\) => channelLine\?\.\(\) \?\? null,$/m);
  assert.match(src, /const socketRouter = createSocketRouter\(\{[^\n]*\n {2}channelLine = socketRouter\.channelLine;\n/);
  assert.equal((src.match(/\bchannelLine = /g) ?? []).length, 2, 'declared, and set once');
  assert.ok(src.indexOf('let channelLine = null;') < src.indexOf('const api = createHandler({'));
});
