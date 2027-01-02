// Which post an alert is about (lib/feed-post.mjs), from the Feed's own files to the address in the
// push. The agents and the posts are made up, and nothing leaves the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createPostFinder, feedAt, JUST_NOW_MS, WAIT_MS } from '../lib/feed-post.mjs';
import { createFeedReader } from '../lib/feed.mjs';
import { createProjectAlerts } from '../lib/project-alerts.mjs';
import { createAlertDeviceLeg } from '../lib/alert-devices.mjs';
import { payloadFor } from '../lib/chat-push.mjs';
import { sendAlert } from '../notify.mjs';
import { closedTmp } from './helpers/temp.mjs';

const T0 = Date.parse('2027-01-01T12:00:00.000Z');
const KEYS = ['lead', 'builder', 'writer'];

// A Feed with a clock of the test's own, read as the server reads it: at most once in 5 s.
async function world(t) {
  const top = await mkdtemp(join(closedTmp(), 'feed-post-'));
  t.after(() => rm(top, { recursive: true, force: true }));
  const dir = join(top, 'feed');
  await mkdir(dir, { mode: 0o700 });
  const w = { now: T0, n: 0 };
  w.feed = createFeedReader({ dir, agents: KEYS, lead: 'lead', now: () => w.now });
  w.post = (agent, at = w.now, extra = {}) => appendFile(join(dir, `${agent}.jsonl`), JSON.stringify({ ts: new Date(at).toISOString(), agent, title: 'A title', text: `Post ${++w.n}`, discord: 'skipped', ...extra }) + '\n', { mode: 0o600 });
  w.find = createPostFinder({ feed: () => w.feed, now: () => w.now });
  w.ids = async () => (await w.feed.read({ fresh: true })).posts.map(p => p.id);
  return w;
}

test('the address is a post\'s id and nothing else, or the Feed', () => {
  const id = '0123456789abcdef';
  assert.equal(feedAt(id), `#feed/post/${id}`);
  assert.equal(feedAt(`${id}-12`), `#feed/post/${id}-12`);
  for (const bad of [null, undefined, '', 7, [id], `${id}\n`, `${id}-0`, `${id}-10000`, id.toUpperCase(), `${id}x`, `../${id}`, 'A title']) assert.equal(feedAt(bad), '#feed', String(bad));
});

test('the post kept just before the alert is found, in a read of its own and not the one from a moment ago', async t => {
  const w = await world(t);
  await w.post('builder', T0 - 3600e3);
  const before = await w.feed.read();
  await w.post('builder'); await w.post('writer');
  w.now += 800;
  assert.equal(await w.feed.read(), before, 'the kept answer has not got it');
  const id = await w.find('builder');
  const posts = (await w.feed.read()).posts;
  assert.equal(posts.find(p => p.id === id).text, 'Post 2');
  assert.equal(posts.length, 3, 'and the page that the tap opens gets that read');
});

test('a read that was on its way already is not trusted to have it', async t => {
  const w = await world(t);
  await w.post('builder', T0 - 3600e3);
  const going = w.feed.read();
  const asked = w.feed.read({ fresh: true });
  await w.post('builder');
  assert.notEqual(await asked, await going);
});

test('no post, an old one, another agent\'s, one from after the alert: the Feed', async t => {
  const w = await world(t);
  assert.equal(await w.find('builder'), null);
  await w.post('builder', T0 - JUST_NOW_MS - 1); await w.post('writer'); await w.post('builder', T0 + 1);
  assert.equal(await w.find('builder'), null);
  assert.equal(await w.find('nobody'), null);
  await w.post('builder', T0 - JUST_NOW_MS);
  assert.match(await w.find('builder'), /^[0-9a-f]{16}$/);
});

test('each post goes with one alert; the same alert again is its newest post; two that could be it are none', async t => {
  const w = await world(t);
  await w.post('builder');
  const one = await w.find('builder');
  assert.equal(await w.find('builder'), null, 'given already');
  w.now += 5000; await w.post('builder');
  const two = await w.find('builder');
  assert.ok(one && two && one !== two);
  assert.deepEqual((await w.ids()).slice(0, 1), [two]);
  w.now += 1000; await w.post('builder'); await w.post('builder');
  assert.equal(await w.find('builder'), null);
  w.now += JUST_NOW_MS + 1; await w.post('builder');
  assert.ok(await w.find('builder'), 'and then it is told again');
});

test('a feed that fails, is not there, or never answers holds no alert up', async () => {
  for (const feed of [() => null, () => { throw new Error('x'); }, () => ({ read: async () => { throw new Error('x'); } }), () => ({ read: async () => ({}) }), () => ({ read: async () => ({ posts: [{ id: '../x', agent: 'builder', at: Date.now() - 5 }] }) })]) {
    assert.equal(await createPostFinder({ feed })('builder'), null);
  }
  let fire = null, cleared = 0;
  const find = createPostFinder({ feed: () => ({ read: () => new Promise(() => {}) }), setTimer: (f, ms) => { assert.equal(ms, WAIT_MS); fire = f; return 1; }, clearTimer: () => { cleared++; } });
  const going = find('builder'); fire();
  assert.equal(await going, null);
  assert.equal(cleared, 1);
});

test('a project\'s alert: from its post to the push; one the Feed has not got whole is never looked for', async t => {
  const w = await world(t);
  const logs = [], sent = [], asked = [];
  const alerts = createProjectAlerts({ push: () => async a => { sent.push(a); return { tried: 1, reached: 1, took: 1 }; }, findPost: a => { asked.push(a); return w.find(a); }, log: l => logs.push(l) });
  const alert = { source: 'builder', name: 'Builder', title: 'Night build', severity: 'warning', ref: 'a'.repeat(16), feed: true };
  await w.post('builder');
  assert.equal((await alerts.post(alert)).devices.reached, 1);
  const [id] = await w.ids();
  const n = payloadFor('project', 'https://mini.example.ts.net', sent[0]).notification;
  assert.equal(n.navigate, `https://mini.example.ts.net/#feed/post/${id}`);
  assert.ok(!JSON.stringify(n).includes('Post 1') && !JSON.stringify(n).includes('A title'), 'no word of the post');
  assert.deepEqual(logs, ['project-alert: builder warning: on, 1 of 1 devices'], 'the log says what it always did');
  w.now += 1000; await w.post('builder');
  await alerts.post({ ...alert, ref: 'b'.repeat(16), feed: false });
  assert.deepEqual([asked, Object.hasOwn(sent[1], 'post')], [['builder'], false]);
  assert.match(payloadFor('project', '', sent[1]).notification.navigate, /^\/#feed$/);
  // A look that fails: the push goes, to the Feed.
  const failing = createProjectAlerts({ push: () => async a => { sent.push(a); return { tried: 1, reached: 1, took: 1 }; }, findPost: async () => { throw new Error('x'); }, log: () => {} });
  assert.equal((await failing.post(alert)).push, 'on');
  assert.equal(Object.hasOwn(sent[2], 'post'), false);
});

test('the server\'s own alert: the post the poster kept, and none when it was sent to Discord or not kept', async t => {
  const w = await world(t);
  const got = [], asked = [];
  const devices = createAlertDeviceLeg({ push: () => async (title, opts) => { got.push(opts); return { tried: 1, reached: 1 }; }, findPost: a => { asked.push(a); return w.find(a); } });
  const send = (discord, feed) => sendAlert({ topic: null, title: 'JarvisOS', message: 'words', feed, ntfy: async () => ({ sent: false }), discord, logError: () => {}, log: () => {}, switchedOff: () => true, devices, counter: null });
  const kept = async () => { await w.post('lead'); return { sent: false, skipped: true, kept: true, reason: null }; };
  await send(kept, 'jarvis');
  assert.deepEqual([asked, got], [['jarvis'], [{ priority: 'default' }]], 'this Feed has no such agent');
  await send(async () => ({ sent: false, reason: 'refused' }), 'jarvis');
  await send(async () => ({ sent: true, reason: null }), 'pepper');
  assert.equal(asked.length, 1);
  const leg = createAlertDeviceLeg({ push: () => async (title, opts) => { got.push(opts); return { tried: 1, reached: 1 }; }, findPost: w.find });
  await leg({ ntfyTitle: null, feed: 'lead' });
  const [id] = await w.ids();
  assert.deepEqual(got.at(-1), { priority: 'default', post: id });
  assert.equal(payloadFor('alert-copy', '', { post: id }).notification.navigate, `/#feed/post/${id}`);
  const failing = createAlertDeviceLeg({ push: () => async () => ({ tried: 1, reached: 1 }), findPost: async () => { throw new Error('x'); } });
  assert.equal((await failing({ feed: 'lead' })).delivered, true);
});

test('server.mjs gives both kinds the one finder, on the Feed\'s own reader', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  for (const l of ['const findPost = createPostFinder({ feed: () => postReader });', 'createAlertDeviceLeg({ push: () => alertCopyPush, findPost })', 'createProjectAlerts({ push: () => projectAlertPush, killed: localAlertsKilled, findPost })', '\npostReader = feedReader;\n']) assert.equal(src.split(l).length, 2, l);
});
