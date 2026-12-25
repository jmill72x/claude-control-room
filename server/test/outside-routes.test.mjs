// GET /api/outside (lib/outside-routes.mjs): the Feed's read rule exactly, GET only, uncached; and
// server.mjs's wiring, with where the projects' words may never go (source tests). Every name and
// word is invented; nothing touches :8322 or the real folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createOutsideRoutes, OUTSIDE_PATH } from '../lib/outside-routes.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';

const SERVE = { 'x-forwarded-for': '100.64.0.9', 'x-forwarded-host': 'mini.example-tailnet.ts.net', 'x-forwarded-proto': 'https' };
const VIEW = { status: 'ok', rows: [{ area: 'Garden', owner: 'fern', at: 1, state: 'ok', lines: [{ text: 'Twelve <b>beds</b>.', to: null }] }] };

async function env(t, { devices = true, login = null, read = async () => VIEW, log = () => {} } = {}) {
  const e = await makeChatEnv();
  const routes = createOutsideRoutes({ outside: { read }, devices: devices ? e.devices : null, login, log });
  e.extra.push(async (req, res) => (routes.owns(new URL(req.url, 'http://x').pathname) ? (await routes.handler(req, res), true) : false));
  t.after(() => e.close());
  return e;
}

test('a paired device reads the lines, uncached, as JSON', async t => {
  const e = await env(t);
  const { cookie } = await e.pair('Test phone');
  const r = await e.call({ path: OUTSIDE_PATH, headers: { cookie } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, VIEW);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.match(r.headers['content-type'], /^application\/json/);
});

test('no cookie, a forged one, the wrong login or none are refused, before anything is read', async t => {
  let reads = 0;
  const e = await env(t, { login: 'owner@example.com', read: async () => { reads++; return VIEW; } });
  const { cookie } = await e.pair('Test phone');
  const owner = { ...SERVE, 'tailscale-user-login': 'owner@example.com' };
  for (const [headers, status] of [[owner, 401], [{ ...owner, cookie: 'cr_device=forged' }, 401], [{ ...SERVE, 'tailscale-user-login': 'someone@example.com', cookie }, 403], [{ ...SERVE, cookie }, 403]]) {
    const r = await e.call({ path: OUTSIDE_PATH, headers });
    assert.equal(r.status, status);
    assert.equal(r.json.rows, undefined);
    assert.equal(r.headers['cache-control'], 'no-store');
  }
  assert.equal(reads, 0);
  assert.equal((await e.call({ path: OUTSIDE_PATH, headers: { ...owner, cookie } })).status, 200);
});

test('with the chat off there are no devices, so nobody reads it', async t => {
  const e = await env(t, { devices: false });
  for (const headers of [{}, SERVE]) assert.equal((await e.call({ path: OUTSIDE_PATH, headers })).status, 401);
});

test('GET only; other paths are not its own', async t => {
  const e = await env(t);
  const { cookie } = await e.pair('Test phone');
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await e.call({ method, path: OUTSIDE_PATH, headers: { cookie }, body: {} })).status, 405, method);
  const routes = createOutsideRoutes({ outside: {} });
  assert.deepEqual(['/api/outside', '/api/outsider', '/api/outside/a'].map(routes.owns), [true, false, false]);
});

test('a read that throws is a 500 with fixed words, in the answer and the log', async t => {
  const said = [];
  const e = await env(t, { read: async () => { throw new Error('/private/outside boom'); }, log: (...a) => said.push(a.join(' ')) });
  const { cookie } = await e.pair('Test phone');
  const r = await e.call({ path: OUTSIDE_PATH, headers: { cookie } });
  assert.equal(r.status, 500);
  assert.equal(/private|boom/.test(r.text + said.join()), false);
  assert.equal(said.length, 1);
});

const code = async f => (await readFile(new URL(`../${f}`, import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');

test('server.mjs: the folder is made in the state folder, after that one, and served by the Feed\'s rule', async () => {
  const src = await code('server.mjs');
  const made = src.indexOf('const outsideProblem = await prepareOutside(outsideDir);');
  assert.ok(made > src.indexOf('await chmod(stateDir, 0o700);') && src.indexOf('await chmod(stateDir, 0o700);') > 0);
  assert.ok(made > src.indexOf('  chatDevicesForFeed = chatDevices;'), 'after the chat has its devices');
  assert.match(src, /const outsideDir = join\(stateDir, OUTSIDE_DIR\);/);
  assert.match(src, /createOutside\(\{\n {2}dir: outsideDir, tagOwners: roster\.tagOwners, jobs: roster\.jobs,/);
  assert.match(src, /labels: \(\) => \{ const seen = cache\.get\('crons'\)\.data; return Array\.isArray\(seen\) \? seen\.map\(c => c\.label\) : null; \}/);
  assert.match(src, /createOutsideRoutes\(\{ outside, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\);/);
  const routed = src.indexOf("if (outsideRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return outsideRoutes.handler(req, res);");
  assert.ok(routed > 0 && routed < src.indexOf("if (req.url.startsWith('/api/')) return api(req, res);"), 'before the open routes');
});

test('the words go to that one route and nowhere else: no notification, no event, no dashboard', async () => {
  const src = await code('server.mjs');
  // Everything server.mjs does with it: made, and handed to its routes. The rest are fixed words of the start line.
  const uses = src.split('\n').filter(l => /\boutside\b/.test(l.replace(/'[^']*'/g, '').replace('console.log(`outside: ', '')));
  assert.deepEqual(uses.map(l => l.trim().slice(0, 40)), ['const outside = createOutside({', 'const outsideRoutes = createOutsideRoute']);
  for (const f of ['routes.mjs', ...(await readdir(new URL('../lib/', import.meta.url))).filter(f => f.endsWith('.mjs') && !/^outside(-routes)?\.mjs$/.test(f)).map(f => `lib/${f}`)]) {
    assert.doesNotMatch(await code(f), /lib\/outside|\.\/outside(-routes)?\.mjs|createOutside|OUTSIDE_DIR|api\/outside/, f);
  }
  assert.doesNotMatch(await code('lib/outside.mjs'), /fetch\(|sendAlert|push|events|import [^\n]*(chat|alert|event)/);
});
