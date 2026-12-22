// GET /api/review-queue (lib/review-queue-routes.mjs; board 73fbf9a2): the Feed's read rule
// exactly, GET only, uncached, a failed read as fixed words; and server.mjs's wiring (a
// source test). Every name and word is invented; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createReviewQueueRoutes, REVIEW_QUEUE_PATH } from '../lib/review-queue-routes.mjs';
import { pageConfig } from '../routes.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';

const SERVE = { 'x-forwarded-for': '100.64.0.9', 'x-forwarded-host': 'mini.example-tailnet.ts.net', 'x-forwarded-proto': 'https' };
const VIEW = { status: 'ok', reviewUrl: 'https://review.example.com', owner: null, drafts: [{ id: 'a1', title: 'T', text: 'A <b>bold</b> claim', created: 1, editedAt: null, dryRun: false, media: null, held: false }], unreadable: 0, more: 0 };

async function env(t, { devices = true, login = null, read = async () => VIEW, log = () => {} } = {}) {
  const e = await makeChatEnv();
  const routes = createReviewQueueRoutes({ queue: { read }, devices: devices ? e.devices : null, login, log });
  e.extra.push(async (req, res) => (routes.owns(new URL(req.url, 'http://x').pathname) ? (await routes.handler(req, res), true) : false));
  t.after(() => e.close());
  return e;
}

test('a paired device reads the drafts, uncached, as JSON', async t => {
  const e = await env(t);
  const { cookie } = await e.pair('Test phone');
  const r = await e.call({ path: REVIEW_QUEUE_PATH, headers: { cookie } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, VIEW);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.match(r.headers['content-type'], /^application\/json/);
  assert.equal(REVIEW_QUEUE_PATH, '/api/review-queue');
});

test('no cookie, a forged one, the wrong login or none are refused, before anything is read', async t => {
  let reads = 0;
  const e = await env(t, { login: 'owner@example.com', read: async () => { reads++; return VIEW; } });
  const { cookie } = await e.pair('Test phone');
  const owner = { ...SERVE, 'tailscale-user-login': 'owner@example.com' };
  for (const [headers, status] of [[owner, 401], [{ ...owner, cookie: 'cr_device=forged' }, 401], [{ ...SERVE, 'tailscale-user-login': 'someone@example.com', cookie }, 403], [{ ...SERVE, cookie }, 403]]) {
    const r = await e.call({ path: REVIEW_QUEUE_PATH, headers });
    assert.equal(r.status, status);
    assert.equal(r.json.drafts, undefined);
    assert.equal(r.headers['cache-control'], 'no-store');
  }
  assert.equal(reads, 0);
  assert.equal((await e.call({ path: REVIEW_QUEUE_PATH, headers: { ...owner, cookie } })).status, 200);
});

test('with the chat off there are no devices, so nobody reads it, from Serve or the mini', async t => {
  const e = await env(t, { devices: false });
  for (const headers of [{}, SERVE]) assert.equal((await e.call({ path: REVIEW_QUEUE_PATH, headers })).status, 401);
});

test('GET only; other paths are not its own', async t => {
  const e = await env(t);
  const { cookie } = await e.pair('Test phone');
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await e.call({ method, path: REVIEW_QUEUE_PATH, headers: { cookie }, body: {} })).status, 405, method);
  const routes = createReviewQueueRoutes({ queue: {} });
  assert.deepEqual(['/api/review-queue', '/api/review-queuex', '/api/review-queue/a1'].map(routes.owns), [true, false, false]);
});

test('a read that throws is a 500 with fixed words, in the answer and the log', async t => {
  const said = [];
  const e = await env(t, { read: async () => { throw new Error('/private/drafts boom'); }, log: (...a) => said.push(a.join(' ')) });
  const { cookie } = await e.pair('Test phone');
  const r = await e.call({ path: REVIEW_QUEUE_PATH, headers: { cookie } });
  assert.equal(r.status, 500);
  assert.equal(/private|boom/.test(r.text + said.join()), false);
  assert.equal(said.length, 1);
});

test('server.mjs: made from config beside the Feed, with its devices and login, and never in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const from = src.indexOf('const reviewQueueSettings = readReviewQueueConfig(config, roster.agents);');
  assert.ok(from > 0);
  assert.ok(from > src.indexOf('  chatDevicesForFeed = chatDevices;'), 'after the chat has its devices');
  const made = src.slice(from, src.indexOf('boardPageWriter = deviceReadGuard(', from));
  assert.match(made, /const reviewQueue = createReviewQueue\(\{ dir: reviewQueueSettings\.dir, reviewUrl: reviewQueueSettings\.reviewUrl, owner: reviewQueueSettings\.owner \}\);/);
  assert.match(made, /createReviewQueueRoutes\(\{\n {2}queue: reviewQueue,/);
  assert.match(made, /devices: chatDevicesForFeed,\n {2}login: chatSettings\.on \? chatSettings\.login : null\n\}\);/);
  const routed = src.indexOf("if (reviewQueueRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return reviewQueueRoutes.handler(req, res);");
  assert.ok(routed > 0 && routed < src.indexOf("if (req.url.startsWith('/api/')) return api(req, res);"), 'before the open routes');
  // The page's config, which any tailnet device reads, says nothing of it.
  const page = pageConfig({ reviewQueue: { dir: '/x/drafts', reviewUrl: 'https://review.example.com' } }, null);
  assert.equal(/review|drafts/.test(JSON.stringify(page)), false);
  const routes = await readFile(new URL('../routes.mjs', import.meta.url), 'utf8');
  assert.equal(/review-?queue/i.test(routes), false);
});
