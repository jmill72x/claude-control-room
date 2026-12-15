// The Host allowlist (lib/host-guard.mjs): what config may name, which Host
// values pass, and that a request with any other Host gets 421 before a route.
// Every host name here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readAllowedHosts, allowedHostSet, loopbackHostSet, hostAllowed, withHostGuard, TUNNEL_ERROR, FUNNEL_ERROR } from '../lib/host-guard.mjs';
import { PROXY_HEADERS, FUNNEL_HEADER } from '../lib/proxy-headers.mjs';

const mockRes = () => {
  const res = { statusCode: null, headers: {}, body: '', finished: false };
  res.writeHead = (code, hdrs) => { if (res.finished) throw new Error('writeHead twice'); res.statusCode = code; Object.assign(res.headers, hdrs ?? {}); };
  res.end = body => { res.body = body ?? ''; res.finished = true; };
  return res;
};
const req = host => ({ method: 'GET', url: '/api/health', headers: host === undefined ? {} : { host } });

test('config names hosts with or without a port; anything else is a problem, not a name', () => {
  assert.deepEqual(readAllowedHosts({}), { names: [], mode: 'log', problems: [] });
  assert.deepEqual(readAllowedHosts({ allowedHosts: ['Mini.Example-Net.ts.net', 'box.lan:8080'], hostCheck: 'enforce' }),
    { names: ['mini.example-net.ts.net', 'box.lan:8080'], mode: 'enforce', problems: [] });
  for (const v of ['refuse', 'LOG', '', 1, null, true]) {
    const odd = readAllowedHosts({ hostCheck: v });
    assert.equal(odd.mode, 'enforce', `an unknown mode (${JSON.stringify(v)}) enforces, never logs`);
    assert.deepEqual(odd.problems, ['hostCheck must be one of log, enforce; an unknown value enforces']);
  }
  assert.equal(readAllowedHosts({ hostCheck: undefined }).mode, 'log', 'left out is the default');
  const bad = readAllowedHosts({ allowedHosts: ['has space.example', 'a..b', 42, 'x.example:99999', '-lead.example', ''] });
  assert.deepEqual(bad.names, []);
  assert.equal(bad.problems.length, 6);
  assert.match(bad.problems[0], /allowedHosts\[0\]/);
  assert.deepEqual(readAllowedHosts({ allowedHosts: 'mini.example' }).problems, ['allowedHosts is not a list']);
});

test('the set: loopback on this port, each name as given, and the bare form on 80 and 443', () => {
  const set = allowedHostSet(8322, ['mini.example-net.ts.net', 'box.lan:8080']);
  assert.deepEqual([...set].sort(), [
    '127.0.0.1:8322', 'box.lan:8080', 'localhost:8322',
    'mini.example-net.ts.net', 'mini.example-net.ts.net:443', 'mini.example-net.ts.net:80'
  ]);
  assert.ok(hostAllowed('127.0.0.1:8322', set));
  assert.ok(hostAllowed('Mini.Example-Net.ts.net', set), 'a host name has no case');
  assert.ok(hostAllowed('localhost:8322', set));
  assert.ok(!hostAllowed('127.0.0.1', set), 'the port is part of it: a bare loopback Host is not ours');
  assert.ok(!hostAllowed('127.0.0.1:8323', set));
  assert.ok(!hostAllowed('localhost', set));
  assert.ok(!hostAllowed('box.lan', set), 'a name given with a port matches that port only');
  assert.ok(!hostAllowed('attacker.example:8322', set), 'the rebinding case');
  assert.ok(!hostAllowed('', set));
  assert.ok(!hostAllowed(undefined, set));
  assert.ok(!hostAllowed('127.0.0.1:8322.attacker.example', set));
});

test('in enforce mode the guard answers 421 to any other Host, before the handler runs, and logs each refused Host once', async () => {
  const logged = [];
  let reached = 0;
  const handler = (rq, rs) => { reached++; rs.writeHead(200, {}); rs.end('ok'); };
  const guarded = withHostGuard(handler, allowedHostSet(8322, ['mini.example.ts.net']), { mode: 'enforce', log: l => logged.push(l) });

  for (const host of ['127.0.0.1:8322', 'localhost:8322', 'mini.example.ts.net', 'mini.example.ts.net:443']) {
    const res = mockRes();
    await guarded(req(host), res);
    assert.equal(res.statusCode, 200, host);
  }
  assert.equal(reached, 4);

  for (const host of ['attacker.example:8322', '127.0.0.1', 'mini.example.ts.net:8322', undefined]) {
    const res = mockRes();
    await guarded(req(host), res);
    assert.equal(res.statusCode, 421, String(host));
    assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(res.headers.Connection, 'close');
    assert.deepEqual(JSON.parse(res.body), { error: 'this server does not answer to that Host' });
  }
  assert.equal(reached, 4, 'a refused request never reaches a route');

  // The same bad Host again adds no line; a control character is not printed as itself.
  await guarded(req('attacker.example:8322'), mockRes());
  await guarded(req('evil\u0007.example'), mockRes());
  assert.equal(logged.length, 5);
  assert.match(logged[0], /^host: refused a request for "attacker\.example:8322"/);
  assert.match(logged[3], /no Host/);
  assert.match(logged[4], /"evil\?\.example"/);
  assert.ok(logged.every(l => /allowedHosts/.test(l)), 'every line points at the config key');
});

test('in log mode, the default, an unlisted Host is logged once and the request goes through', async () => {
  const logged = [];
  let reached = 0;
  const handler = (rq, rs) => { reached++; rs.writeHead(200, {}); rs.end('ok'); };
  const guarded = withHostGuard(handler, allowedHostSet(8322), { log: l => logged.push(l) });
  for (const host of ['mini.example.ts.net', 'mini.example.ts.net', '127.0.0.1:8322', undefined]) {
    const res = mockRes();
    await guarded(req(host), res);
    assert.equal(res.statusCode, 200, String(host));
  }
  assert.equal(reached, 4);
  assert.equal(logged.length, 2, 'the listed host and a repeat add no line');
  assert.match(logged[0], /^host: a request for "mini\.example\.ts\.net" is not in allowedHosts \(let through: hostCheck is "log"\)$/);
  assert.match(logged[1], /no Host/);
});

test('the log stops at 20 distinct hosts, so a flood of made-up names fills no disk', async () => {
  const logged = [];
  let reached = 0;
  const guarded = withHostGuard((rq, rs) => { reached++; rs.end(''); }, allowedHostSet(8322), { mode: 'enforce', log: l => logged.push(l) });
  for (let i = 0; i < 60; i++) await guarded(req(`h${i}.example`), mockRes());
  assert.equal(logged.length, 20);
  assert.equal(reached, 0);
});

// ---- board aa99cb32: a loopback Host that came through a proxy (a tunnel that rewrites Host) ----

const proxied = (host, headers) => ({ method: 'GET', url: '/api/health', headers: { host, ...headers } });
const guard = (mode, names = ['mini.example.ts.net'], onProxied = null) => {
  const logged = [];
  const told = [];
  const state = { reached: 0, logged, told };
  const handler = (rq, rs) => { state.reached++; rs.writeHead(200, {}); rs.end('ok'); };
  state.guarded = withHostGuard(handler, allowedHostSet(8322, names), { ...(mode ? { mode } : {}), log: l => logged.push(l), loopback: loopbackHostSet(8322), onProxied: onProxied ?? (what => { told.push(what); }) });
  return state;
};

test('the loopback set is this port\'s two spellings, and the allowed set holds it', () => {
  assert.deepEqual([...loopbackHostSet(8322)], ['127.0.0.1:8322', 'localhost:8322']);
  for (const h of loopbackHostSet(8399)) assert.ok(allowedHostSet(8399, ['mini.example.ts.net']).has(h));
  assert.equal(allowedHostSet(8399).has('127.0.0.1:8322'), false, 'another port\'s is not ours');
});

test('in enforce mode a loopback Host with any proxy header is refused with 421 before a route; without one it passes', async () => {
  const g = guard('enforce');
  // Every header a proxy adds, each alone, on both loopback spellings; a present header counts even empty.
  for (const name of PROXY_HEADERS) {
    for (const [host, value] of [['127.0.0.1:8322', '203.0.113.9'], ['localhost:8322', ''], ['LOCALHOST:8322', 'x'], [' 127.0.0.1:8322 ', 'x']]) {
      const res = mockRes();
      await g.guarded(proxied(host, { [name]: value }), res);
      assert.equal(res.statusCode, 421, `${name} on ${host}`);
      // Funnel's own header is refused by Funnel's rule, on any Host (below).
      assert.deepEqual(JSON.parse(res.body), { error: name === FUNNEL_HEADER ? FUNNEL_ERROR : TUNNEL_ERROR });
      assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
      assert.equal(res.headers.Connection, 'close');
    }
  }
  assert.equal(g.reached, 0, 'none reached a route');
  // One line for each header name, however many requests, and nothing of the client's in it.
  assert.equal(g.logged.length, PROXY_HEADERS.length);
  assert.equal(g.logged[0], "host: refused a request for a loopback Host that carried a proxy's header (cf-connecting-ip): a tunnel or a proxy that rewrites Host, or a client that set it. A proxy is answered only by a name in allowedHosts");
  assert.ok(g.logged.every(l => !l.includes('203.0.113.9')), 'the header\'s value is never logged');
  // Every one of them was handed on, by its kind and the list's own name for the header.
  assert.equal(g.told.length, PROXY_HEADERS.length * 4);
  assert.deepEqual(g.told[0], { kind: 'loopback', header: 'cf-connecting-ip', enforce: true });
  assert.deepEqual(g.told.filter(t => t.kind === 'funnel'), Array(4).fill({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true }));
  assert.ok(g.told.every(t => PROXY_HEADERS.includes(t.header) && Object.keys(t).length === 3));
  // A program on this machine sends none of them: it passes, as before.
  for (const host of ['127.0.0.1:8322', 'localhost:8322']) {
    const res = mockRes();
    await g.guarded(proxied(host, { 'user-agent': 'curl/8', 'x-board-token': 'x', origin: 'http://127.0.0.1:8322' }), res);
    assert.equal(res.statusCode, 200, host);
  }
  assert.equal(g.reached, 2);
});

test('the Serve name with its proxy headers passes: only a loopback Host is held to the rule', async () => {
  const g = guard('enforce');
  const serve = { 'x-forwarded-for': '100.64.0.7', 'x-forwarded-host': 'mini.example.ts.net', 'x-forwarded-proto': 'https', 'tailscale-user-login': 'owner@example.com' };
  for (const host of ['mini.example.ts.net', 'mini.example.ts.net:443']) {
    const res = mockRes();
    await g.guarded(proxied(host, serve), res);
    assert.equal(res.statusCode, 200, host);
  }
  assert.equal(g.reached, 2);
  assert.deepEqual(g.logged, []);
  assert.deepEqual(g.told, [], 'Serve\'s own requests are told to no one');
  // A name in allowedHosts that only looks like loopback is a name: the rule reads the set, not the words.
  const named = guard('enforce', ['localhost.example.ts.net', 'box.lan:8322']);
  for (const host of ['localhost.example.ts.net', 'box.lan:8322']) {
    const res = mockRes();
    await named.guarded(proxied(host, serve), res);
    assert.equal(res.statusCode, 200, host);
  }
});

test('in log mode the same request is logged once and goes through', async () => {
  const g = guard(null);
  for (let i = 0; i < 3; i++) {
    const res = mockRes();
    await g.guarded(proxied('127.0.0.1:8322', { 'x-forwarded-for': '203.0.113.9', via: '1.1 relay' }), res);
    assert.equal(res.statusCode, 200);
  }
  assert.equal(g.reached, 3);
  // Filed under the more specific of the two (Ultron's 12-15 L1 on §106): Via, not X-Forwarded-For.
  assert.deepEqual(g.logged, ["host: a request for a loopback Host carried a proxy's header (via): a tunnel or a proxy that rewrites Host, or a client that set it (let through: hostCheck is \"log\")"]);
  assert.deepEqual(g.told, Array(3).fill({ kind: 'loopback', header: 'via', enforce: false }));
});

test('without the loopback set the guard is the allowlist alone, as before; the proxy lines have a count of their own, so 20 made-up Hosts never silence a tunnel\'s line', async () => {
  const logged = [];
  let reached = 0;
  const plain = withHostGuard((rq, rs) => { reached++; rs.writeHead(200, {}); rs.end('ok'); }, allowedHostSet(8322), { mode: 'enforce', log: l => logged.push(l) });
  const res = mockRes();
  await plain(proxied('127.0.0.1:8322', { 'x-forwarded-for': '203.0.113.9' }), res);
  assert.deepEqual([res.statusCode, reached, logged.length], [200, 1, 0]);
  // Twenty unlisted hosts fill the unlisted Hosts' cap (a twenty-first gets no line); a proxied
  // loopback request after them is refused and still gets its line and its telling (board
  // d057ed73, Ultron's 12-05 L1: the shared cap made it silent for the life of the process).
  const g = guard('enforce');
  for (let i = 0; i < 21; i++) await g.guarded(req(`h${i}.example`), mockRes());
  assert.equal(g.logged.length, 20);
  const late = mockRes();
  await g.guarded(proxied('127.0.0.1:8322', { 'x-forwarded-for': '203.0.113.9' }), late);
  assert.deepEqual([late.statusCode, g.reached, g.logged.length], [421, 0, 21]);
  assert.match(g.logged[20], /^host: refused a request for a loopback Host that carried a proxy's header \(x-forwarded-for\)/);
  assert.deepEqual(g.told, [{ kind: 'loopback', header: 'x-forwarded-for', enforce: true }]);
  // And the other way: every proxy line said leaves the unlisted Hosts their 20.
  const h = guard('enforce');
  for (const name of PROXY_HEADERS) await h.guarded(proxied('127.0.0.1:8322', { [name]: 'x' }), mockRes());
  for (let i = 0; i < 21; i++) await h.guarded(req(`h${i}.example`), mockRes());
  assert.equal(h.logged.length, PROXY_HEADERS.length + 20);
});

test('a request through Tailscale Funnel is refused under enforce whatever its Host, logged once and told each time; under log it is served', async () => {
  const g = guard('enforce');
  const serve = { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'mini.example.ts.net', 'x-forwarded-proto': 'https' };
  // Under the Serve name, where every other rule passes it; a present header counts even empty.
  for (const [host, value] of [['mini.example.ts.net', '?1'], ['mini.example.ts.net:443', ''], ['127.0.0.1:8322', '?1'], ['unlisted.example', '?1']]) {
    const res = mockRes();
    await g.guarded(proxied(host, { ...serve, [FUNNEL_HEADER]: value }), res);
    assert.equal(res.statusCode, 421, host);
    assert.deepEqual(JSON.parse(res.body), { error: FUNNEL_ERROR });
    assert.equal(res.headers.Connection, 'close');
  }
  assert.equal(g.reached, 0);
  assert.deepEqual(g.logged, ['host: refused a request that came through Tailscale Funnel (tailscale-funnel-request): this server answers the tailnet, never the open internet. Funnel is on for a name that reaches this port, or a client set the header']);
  assert.deepEqual(g.told, Array(4).fill({ kind: 'funnel', header: FUNNEL_HEADER, enforce: true }));
  // The same request without Funnel's header is Serve's own, and passes.
  const plain = mockRes();
  await g.guarded(proxied('mini.example.ts.net', serve), plain);
  assert.deepEqual([plain.statusCode, g.reached], [200, 1]);
  // Log mode: one line, served, and a loopback Host is not told a second time as a tunnel.
  const l = guard(null);
  for (const host of ['mini.example.ts.net', '127.0.0.1:8322']) {
    const res = mockRes();
    await l.guarded(proxied(host, { ...serve, [FUNNEL_HEADER]: '?1' }), res);
    assert.equal(res.statusCode, 200, host);
  }
  assert.equal(l.reached, 2);
  assert.deepEqual(l.logged, ['host: a request came through Tailscale Funnel (tailscale-funnel-request): Funnel is on for a name that reaches this port, or a client set the header (let through: hostCheck is "log")']);
  assert.deepEqual(l.told, Array(2).fill({ kind: 'funnel', header: FUNNEL_HEADER, enforce: false }));
  // A guard made without the loopback set (the lead's channel tests) has the Funnel rule too.
  let reached = 0;
  const bare = withHostGuard((rq, rs) => { reached++; rs.writeHead(200, {}); rs.end('ok'); }, allowedHostSet(8322, ['mini.example.ts.net']), { mode: 'enforce', log: () => {} });
  const res = mockRes();
  await bare(proxied('mini.example.ts.net', { [FUNNEL_HEADER]: '?1' }), res);
  assert.deepEqual([res.statusCode, reached], [421, 0]);
});

test('a listener that throws or rejects never fails a request, and the guard does not wait for it', async () => {
  for (const onProxied of [() => { throw new Error('boom'); }, () => Promise.reject(new Error('boom')), () => new Promise(() => {})]) {
    const g = guard('enforce', ['mini.example.ts.net'], onProxied);
    const res = mockRes();
    await g.guarded(proxied('127.0.0.1:8322', { via: '1.1 relay' }), res);
    assert.equal(res.statusCode, 421);
    const funnel = mockRes();
    await g.guarded(proxied('mini.example.ts.net', { [FUNNEL_HEADER]: '?1' }), funnel);
    assert.equal(funnel.statusCode, 421);
    const ok = mockRes();
    await g.guarded(req('127.0.0.1:8322'), ok);
    assert.equal(ok.statusCode, 200);
  }
  // Left out, or not a function: the guard is as it was.
  for (const onProxied of [undefined, null, 'x']) {
    const g = withHostGuard((rq, rs) => { rs.writeHead(200, {}); rs.end('ok'); }, allowedHostSet(8322), { mode: 'enforce', log: () => {}, loopback: loopbackHostSet(8322), onProxied });
    const res = mockRes();
    await g(proxied('127.0.0.1:8322', { via: '1.1 relay' }), res);
    assert.equal(res.statusCode, 421);
  }
});

test('server.mjs gives the guard this port\'s loopback set', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /\}, allowedHostSet\(PORT, hosts\.names\), \{\s*mode: hosts\.mode,\s*loopback: loopbackHostSet\(PORT\),/);
  // And hands each proxied request to the day-limited alert, sent to #pepper with its ntfy
  // title, through the send that throws when neither got it (Ultron's 12-06 low 2 on §79),
  // with a "not sent" line of its own for each kind and header (Ultron's 12-15 low 3 on §105).
  const code = src.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
  assert.match(code, /loopback: loopbackHostSet\(PORT\),\s*onProxied: createTunnelAlert\(\{\s*send: async \(words, key\) => sendAlertOrThrow\(\{ topic: await getTopic\(\), title: 'JarvisOS', message: words, ntfyTitle: NTFY\.tunnel, logKey: `tunnel:\$\{key\}` \}\)\s*\}\)\s*\}\);/);
});
