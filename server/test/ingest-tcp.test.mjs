// The ingest's TCP side: Tailscale Serve puts the whole loopback port on the tailnet,
// and before 2026-11-11 any tailnet device could post a fake cron failure, which
// showed as an alert and was pushed. Since the ingest socket (ingest-socket.test.mjs)
// every ingest post goes there. The TCP port kept the needs-you route for a
// transition behind a loopback guard (lib/local-caller.mjs, config's `ingest.tcp`);
// that route was closed in config on 2026-11-26 and removed after a week with no post
// (board 4f457fe5). Now the TCP port refuses every ingest post unread, from this
// machine too, whatever config says. PROXY_HEADERS moved to lib/proxy-headers.mjs,
// which the local alerts and the board token still use. Every host name, login and
// address here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { PROXY_HEADERS } from '../lib/proxy-headers.mjs';
import { createCache } from '../cache.mjs';
import { createHandler, INGEST_ROUTES } from '../routes.mjs';
import { createNeedsYouStore } from '../lib/needs-you.mjs';

const SERVE_HOST = 'mini.example-tailnet.ts.net';

test('PROXY_HEADERS names what Serve adds and what other proxies add, lower-cased, and cannot be changed', () => {
  for (const name of ['Tailscale-User-Login', 'tailscale-user-name', 'tailscale-user-profile-pic', 'x-forwarded-for', 'forwarded', 'x-real-ip', 'x-forwarded-host', 'x-forwarded-proto', 'tailscale-funnel-request', 'tailscale-headers-info', 'Via']) {
    assert.ok(PROXY_HEADERS.includes(name.toLowerCase()), name);
  }
  // What the common tunnels and front proxies add (board d057ed73, Ultron's 12-05 L2).
  for (const name of ['CF-Connecting-IP', 'CF-Ray', 'CDN-Loop', 'X-Forwarded-Port', 'X-Forwarded-Server', 'True-Client-IP', 'cf-visitor', 'cf-ipcountry', 'x-forwarded-scheme', 'x-forwarded-ssl', 'x-original-forwarded-for', 'x-original-host', 'x-client-ip', 'fly-client-ip', 'fastly-client-ip', 'x-envoy-external-address']) {
    assert.ok(PROXY_HEADERS.includes(name.toLowerCase()), name);
  }
  assert.equal(new Set(PROXY_HEADERS).size, PROXY_HEADERS.length, 'each name once');
  assert.equal(PROXY_HEADERS.length, 27);
  // Nothing a program on this machine sends to this server, or a browser sends by itself.
  for (const name of ['host', 'origin', 'user-agent', 'cookie', 'content-type', 'content-length', 'x-board-token', 'if-match', 'accept', 'referer', 'connection']) {
    assert.ok(!PROXY_HEADERS.includes(name), name);
  }
  for (const name of PROXY_HEADERS) assert.equal(name, name.toLowerCase(), 'Node lower-cases header names');
  assert.ok(Object.isFrozen(PROXY_HEADERS));
});

// ---- the routes ----

const mockRes = () => {
  const res = { statusCode: 200, headers: {}, body: '' };
  res.setHeader = (k, v) => { res.headers[k] = v; };
  res.writeHead = (code, hdrs) => { if (res.finished) throw new Error('writeHead twice'); res.statusCode = code; Object.assign(res.headers, hdrs ?? {}); };
  res.end = body => { res.body = body ?? ''; res.finished = true; };
  return res;
};
const call = async (handler, url, body, headers = {}, remoteAddress = '127.0.0.1') => {
  const raw = JSON.stringify(body);
  let read = false;
  const req = {
    method: 'POST', url,
    headers: { host: '127.0.0.1:8322', 'content-type': 'application/json', ...headers },
    socket: { remoteAddress },
    on(evt, fn) { if (evt === 'data') { read = true; fn(Buffer.from(raw)); } if (evt === 'end') fn(); return req; },
    destroy() {}, unpipe() {}, pause() {}
  };
  const res = mockRes();
  await handler(req, res);
  return { res, read };
};
const deps = () => {
  const logged = [];
  const needsYou = createNeedsYouStore({ whoFor: () => null });
  return {
    cache: createCache(),
    todos: { readState: async () => ({ todos: [], revision: null }), save: async l => ({ todos: l, revision: null }) },
    config: { warnThreshold: 85, showAlertBanner: true, present: true },
    needsYou, log: line => logged.push(line), logged
  };
};
const POSTS = [
  ['/api/ingest/crons', [{ name: 'cloud-job', ok: false, last: 'Failed · 1' }], 'ingestCrons'],
  ['/api/ingest/projects', [{ name: 'a-project' }], 'ingestProjects'],
  ['/api/ingest/credits', { balance: 12.5, updatedAt: '2026-11-01' }, 'ingestCredits'],
  ['/api/ingest/coming', { kind: 'land', at: Date.now() + 600e3, count: 1 }, null],
  ['/api/ingest/ready', { do: 'list' }, null],
  ['/api/ingest/owes', { do: 'list' }, null],
  ['/api/ingest/exact-command', { hook_event_name: 'PermissionRequest', session_id: 'a1b2c3d4-0000-4000-8000-000000000009', tool_name: 'Bash', command: 'ls' }, null],
  ['/api/ingest/needs-you', { hook_event_name: 'Notification', session_id: 'a1b2c3d4-0000-4000-8000-000000000009', notification_type: 'permission_prompt' }, 'wait'],
  ['/api/ingest/routine-chat', { kind: 'brief', text: 'All jobs ran clean.' }, null],
  ['/api/ingest/local-alert', { title: 'A job could not start', body: 'See its log.', severity: 'warning' }, null],
  ['/api/ingest/local-alert/clear', { title: 'A job could not start', kind: 'other' }, null],
  ['/api/ingest/project-alert', { source: 'builder', title: 'A job could not start', severity: 'warning', ref: '0123456789abcdef', feed: true }, null]
];
const VIA_SERVE = { host: SERVE_HOST, 'x-forwarded-for': '100.64.0.9', 'x-forwarded-host': SERVE_HOST, 'x-forwarded-proto': 'https', 'tailscale-user-login': 'owner@example.com' };
// What a route stored, if anything: a cache key or a wait. The other routes have no
// way to store anything on this handler (no gate, no chat, no local-alert store).
const stored = (d, key) => (key === 'wait' ? d.needsYou.view(Date.now()).length > 0 : key ? d.cache.get(key, Date.now()).status !== 'unavailable' : false);
const tcpHandler = (d, ingest) => createHandler({ ...d, config: { ...d.config, ...(ingest === undefined ? {} : { ingest }) } });

test('every ingest route is tried here', () => {
  assert.deepEqual(POSTS.map(p => p[0]).sort(), [...INGEST_ROUTES].sort());
});

test('the TCP port refuses every ingest post unread, needs-you included, from this machine with no proxy header too, whatever a leftover ingest key says', async () => {
  for (const ingest of [undefined, { tcp: 'legacy' }, { tcp: 'off' }, {}, { tcp: 'on' }, 'legacy', ['legacy'], null]) {
    for (const [url, body, key] of POSTS) {
      const d = deps();
      const { res, read } = await call(tcpHandler(d, ingest), url, body);
      assert.equal(res.statusCode, 403, `${url} ${JSON.stringify(ingest)}`);
      assert.match(JSON.parse(res.body).error, /Unix socket only/);
      assert.equal(read, false, 'the body is never read');
      assert.equal(stored(d, key), false, url);
      assert.equal(res.headers.Connection, 'close', 'the unread body is never drained');
      assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
    }
  }
});

test('through Serve, or from a tailnet address, the answer is the same refusal', async () => {
  const cases = [
    [VIA_SERVE, '127.0.0.1'],
    [{ 'x-forwarded-for': '100.64.0.9' }, '127.0.0.1'], // a proxy that kept the loopback Host
    [{ 'tailscale-user-login': 'owner@example.com' }, '127.0.0.1'],
    [{ host: SERVE_HOST }, '127.0.0.1'], // no proxy headers but the tailnet name
    [{}, '100.64.0.9']
  ];
  for (const [url, body, key] of POSTS) {
    for (const [headers, address] of cases) {
      const d = deps();
      const { res, read } = await call(tcpHandler(d), url, body, headers, address);
      assert.equal(res.statusCode, 403, `${url} ${JSON.stringify(headers)}`);
      assert.match(JSON.parse(res.body).error, /Unix socket only/);
      assert.equal(read, false);
      assert.equal(stored(d, key), false, url);
    }
  }
});

// Two reasons per route (board 01c73164, Ultron's L3 of 12-04): a post through a proxy
// (Serve, from the tailnet) is told apart from one made on this machine. The line names
// the first proxy header, never its value.
test('a refusal is logged once per route and reason, through a proxy or not, naming no header value or address', async () => {
  const d = deps();
  const h = tcpHandler(d);
  for (let k = 0; k < 5; k++) await call(h, '/api/ingest/needs-you', POSTS[4][1], VIA_SERVE);
  for (let k = 0; k < 5; k++) await call(h, '/api/ingest/crons', [{ name: 'x' }], {}, '100.64.0.9');
  await call(h, '/api/ingest/needs-you', POSTS[4][1]);
  await call(h, '/api/ingest/needs-you', POSTS[4][1]);
  await call(h, '/api/ingest/needs-you', POSTS[4][1], { via: '1.1 proxy.example' });
  const lines = d.logged.filter(l => l.startsWith('ingest:'));
  assert.deepEqual(lines, [
    // Serve's request names Serve's own header, the most specific it carries (Ultron's 12-15 L1 on §106).
    'ingest: refused a post to /api/ingest/needs-you on the TCP port through a proxy (it carried tailscale-user-login; the ingest takes posts on its Unix socket only)',
    'ingest: refused a post to /api/ingest/crons on the TCP port (the ingest takes posts on its Unix socket only)',
    'ingest: refused a post to /api/ingest/needs-you on the TCP port (the ingest takes posts on its Unix socket only)'
  ], 'a tailnet address with no proxy header is this machine\'s reason: Serve always adds one');
  for (const l of d.logged) {
    assert.ok(!l.includes('owner@example.com') && !l.includes('100.64.0.9') && !l.includes(SERVE_HOST) && !l.includes('proxy.example'), l);
  }
  // Every proxy header reads as through a proxy, empty ones too; the answer is the same.
  for (const header of PROXY_HEADERS) {
    const e = deps();
    const { res } = await call(tcpHandler(e), '/api/ingest/exact-command', POSTS[3][1], { [header]: '' });
    assert.equal(res.statusCode, 403);
    assert.match(JSON.parse(res.body).error, /Unix socket only/);
    assert.deepEqual(e.logged, [`ingest: refused a post to /api/ingest/exact-command on the TCP port through a proxy (it carried ${header}; the ingest takes posts on its Unix socket only)`]);
  }
});

// Board 01c73164, Ultron's L1 of 12-04: a refused post is handed on, for the alert.
test('each refused post is handed to onIngestRefusal with its route and whether a proxy brought it, not awaited, and a failing one is logged once', async () => {
  const d = deps();
  const heard = [];
  let fail = false;
  let release;
  const gate = new Promise(r => { release = r; });
  const h = createHandler({ ...d, onIngestRefusal: async seen => { heard.push(seen); if (fail) throw Object.assign(new Error('x'), { code: 'EPIPE' }); await gate; } });
  const { res } = await call(h, '/api/ingest/needs-you', POSTS[4][1], VIA_SERVE);
  assert.equal(res.statusCode, 403, 'answered while the hook is still waiting');
  await call(h, '/api/ingest/exact-command', POSTS[3][1]);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(heard, [{ route: '/api/ingest/needs-you', proxied: true }, { route: '/api/ingest/exact-command', proxied: false }]);
  release();
  fail = true;
  for (let k = 0; k < 3; k++) await call(h, '/api/ingest/crons', [], {});
  await new Promise(r => setImmediate(r));
  assert.equal(d.logged.filter(l => l.includes('alert failed')).length, 1);
  assert.ok(d.logged.includes("ingest: a refused post's alert failed (EPIPE); the refusals are still logged"));
  // Once one works again, the next failure is logged again.
  fail = false;
  await call(h, '/api/ingest/crons', [], {});
  await new Promise(r => setImmediate(r));
  fail = true;
  await call(h, '/api/ingest/crons', [], {});
  await new Promise(r => setImmediate(r));
  assert.equal(d.logged.filter(l => l.includes('alert failed')).length, 2);
  // A GET, or a POST to a route that is not the ingest's, hands nothing on.
  heard.length = 0;
  const get = { method: 'GET', url: '/api/ingest/needs-you', headers: { host: '127.0.0.1:8322' }, socket: { remoteAddress: '127.0.0.1' }, on() { return get; }, destroy() {} };
  await h(get, mockRes());
  await call(h, '/api/ingest/nothing-here', {});
  await new Promise(r => setImmediate(r));
  assert.deepEqual(heard, []);
});

test('a GET to an ingest route is a plain 404, as before', async () => {
  const d = deps();
  const req = { method: 'GET', url: '/api/ingest/needs-you', headers: { host: '127.0.0.1:8322' }, socket: { remoteAddress: '127.0.0.1' }, on() { return req; }, destroy() {} };
  const res = mockRes();
  await tcpHandler(d)(req, res);
  assert.equal(res.statusCode, 404);
});

test('the other writes are untouched: the board still takes the tailnet', async () => {
  const d = deps();
  const h = createHandler(d);
  const req = {
    method: 'PUT', url: '/api/todos',
    headers: { host: SERVE_HOST, 'content-type': 'application/json', 'x-forwarded-for': '100.64.0.9', 'tailscale-user-login': 'owner@example.com' },
    socket: { remoteAddress: '127.0.0.1' },
    on(evt, fn) { if (evt === 'data') fn(Buffer.from('[]')); if (evt === 'end') fn(); return req; }, destroy() {}
  };
  const res = mockRes();
  await h(req, res);
  assert.equal(res.statusCode, 200);
});

// Over a real socket: the address is the kernel's, not a mock's.
test('over a real loopback socket: a plain needs-you post from this machine is refused, and so is every other ingest post', async () => {
  const d = deps();
  const server = createServer(tcpHandler(d, { tcp: 'legacy' }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const post = (path, payload, headers) => new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = request({ host: '127.0.0.1', port, method: 'POST', path, agent: false,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers } }, res => {
      let text = '';
      res.on('data', c => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
  try {
    for (const [url, body] of POSTS) {
      const r = await post(url, body, {});
      assert.equal(r.status, 403, url);
      assert.match(JSON.parse(r.text).error, /Unix socket only/);
    }
    assert.equal(d.needsYou.view(Date.now()).length, 0);
    assert.equal(d.cache.get('ingestCrons', Date.now()).status, 'unavailable');
  } finally {
    await new Promise(r => server.close(r));
  }
});

// The old route's pieces are gone, and nothing reaches for them (a merge from an older
// branch could bring one back).
test('the loopback guard is gone and nothing imports it; the old route\'s names are left nowhere in the server', async () => {
  assert.equal(existsSync(new URL('../lib/local-caller.mjs', import.meta.url)), false);
  const files = [new URL('../server.mjs', import.meta.url), new URL('../routes.mjs', import.meta.url)];
  for (const name of await readdir(new URL('../lib/', import.meta.url))) if (name.endsWith('.mjs')) files.push(new URL(`../lib/${name}`, import.meta.url));
  for (const f of files) {
    const src = (await readFile(f, 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
    for (const name of ['local-caller.mjs', 'localCaller', 'onIngestTcp', 'readIngestConfig', 'LEGACY_TCP_ROUTES', 'createLegacyNotice', 'ingestLegacy']) {
      assert.ok(!src.includes(name), `${name} in ${f.pathname.split('/server/')[1]}`);
    }
  }
});
