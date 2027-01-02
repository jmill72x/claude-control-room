// Web Push on the page: the key bytes, the key match, what the settings sheet
// says, and the service worker itself, run in a vm with a fake `self`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { keyBytes, sameKey, pushSupport, pushView } from '../src/lib/orbit/push.js';
import { bellHash, messageHash, postHash, parseRoute } from '../src/lib/orbit/page.js';
import { ASK_BODIES } from '../../server/lib/ask-push.mjs';
import { payloadFor } from '../../server/lib/chat-push.mjs';
import { landingTag } from '../../server/lib/landing-push.mjs';

const KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';

test('the key as bytes, and whether a subscription carries it', () => {
  const b = keyBytes(KEY);
  assert.equal(b.length, 65);
  assert.equal(b[0], 4);
  assert.deepEqual([...b], [...Buffer.from(KEY, 'base64url')]);
  assert.ok(sameKey(b.buffer, KEY));
  const other = new Uint8Array(b); other[64] ^= 1;
  assert.equal(sameKey(other.buffer, KEY), false);
  assert.equal(sameKey(null, KEY), false);
  assert.equal(sameKey(new Uint8Array(64).buffer, KEY), false);
  assert.equal(sameKey(b.slice(0, 64).buffer, KEY), false, 'a prefix is not the key');
});

test('support: everything present is ok; iOS outside the home-screen app is told to add the icon', () => {
  assert.equal(pushSupport({ hasWorker: true, hasPush: true, hasNotification: true, standalone: false, ios: false }), 'ok');
  assert.equal(pushSupport({ hasWorker: true, hasPush: false, hasNotification: false, standalone: false, ios: true }), 'home-screen');
  assert.equal(pushSupport({ hasWorker: true, hasPush: false, hasNotification: false, standalone: true, ios: true }), 'unsupported');
  assert.equal(pushSupport({ hasWorker: false, hasPush: false, hasNotification: false, standalone: false, ios: false }), 'unsupported');
});

test('the sheet: the home-screen note, server off, blocked, on (turn off) and off (turn on)', () => {
  assert.match(pushView({ support: 'home-screen' }).text, /home-screen icon/);
  assert.equal(pushView({ support: 'home-screen' }).action, null);
  assert.equal(pushView({ support: 'unsupported' }).action, null);
  assert.match(pushView({ support: 'ok', server: 'off', permission: 'default' }).text, /not set up on the server/);
  assert.equal(pushView({ support: 'ok', server: 'on', permission: 'denied' }).action, null);
  assert.equal(pushView({ support: 'ok', server: 'on', permission: 'granted', subscribed: true }).action, 'off');
  assert.equal(pushView({ support: 'ok', server: 'on', permission: 'granted', subscribed: false }).action, 'on');
  assert.equal(pushView({ support: 'ok', server: 'on', permission: 'default', subscribed: false }).action, 'on');
  for (const v of [pushView({ support: 'ok', server: 'on', permission: 'default' }), pushView({ support: 'ok', server: 'on', permission: 'granted', subscribed: true })]) {
    assert.match(v.text, /never show what a message says/);
  }
});

// ---- the service worker ----

function loadWorker() {
  const listeners = {};
  const shown = [];
  const waited = [];
  const opened = [];
  const posted = [];
  const badges = [];
  const clients = [];
  const self = {
    location: { origin: 'https://mini.example.ts.net' },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    skipWaiting: () => {},
    registration: { showNotification: async (title, opts) => { shown.push(JSON.parse(JSON.stringify({ title, ...opts }))); } },
    navigator: { setAppBadge: async n => { badges.push(n); } },
    clients: {
      claim: async () => {},
      matchAll: async () => clients,
      openWindow: async url => { opened.push(url); }
    }
  };
  const src = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  vm.runInNewContext(src, { self, URL, Promise, String, Number, JSON });
  let waits = 0;
  const fire = async (type, event) => {
    const before = waits;
    const e = { waitUntil: p => { waits++; waited.push(p); }, ...event };
    for (const fn of listeners[type] ?? []) fn(e);
    await Promise.all(waited.splice(0));
    return waits - before;
  };
  return { listeners, shown, opened, posted, badges, clients, fire };
}

test('sw.js: every push shows a notification inside waitUntil, even one it cannot read', async () => {
  const w = loadWorker();
  const data = obj => ({ json: () => obj });
  assert.equal(await w.fire('push', { data: data({ web_push: 8030, notification: { title: 'Jarvis', body: 'New message', navigate: 'https://mini.example.ts.net/#chat', app_badge: 1 } }) }), 1, 'inside waitUntil');
  await w.fire('push', { data: data({ web_push: 8030, notification: { title: 'Jarvis', body: 'Jarvis needs an approval', navigate: 'https://evil.example/', app_badge: 1 } }) });
  await w.fire('push', { data: { json: () => { throw new Error('not json'); } } });
  await w.fire('push', { data: null });
  assert.equal(w.shown.length, 4);
  assert.deepEqual(w.shown[0], { title: 'Jarvis', body: 'New message', tag: 'jos-chat', data: { url: 'https://mini.example.ts.net/#chat' } });
  assert.equal(w.shown[1].tag, 'jos-approval');
  assert.equal(w.shown[1].data.url, 'https://mini.example.ts.net/#chat', 'only this site\'s #chat, whatever the payload says');
  assert.equal(w.shown[2].title, 'Jarvis');
  assert.equal(w.shown[3].title, 'Jarvis');
  assert.deepEqual(w.badges, [1, 1, 1, 1]);
});

test('sw.js: the line that a message asks him something is filed as a chat message, and a tap opens the Chat', async () => {
  const w = loadWorker();
  for (const body of ASK_BODIES) await w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title: 'Jarvis', body, navigate: '/#chat', app_badge: 1 } }) } });
  assert.deepEqual(w.shown, ASK_BODIES.map(body => ({ title: 'Jarvis', body, tag: 'jos-chat', data: { url: 'https://mini.example.ts.net/#chat' } })));
  assert.equal(w.shown.length, 5);
});

test('sw.js: the list of builds that are ready has its own tag, and a tap opens the Chat at the newest message and nowhere else', async () => {
  const w = loadWorker();
  const site = 'https://mini.example.ts.net';
  const m = { landings: 3, seq: 12, id: 'm_abc123def' }, at = '#chat/12/m_abc123def', now = '#chat/new', tag = landingTag(m.id);
  const push = n => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { ...payloadFor('chat', site, m).notification, ...n } }) } });
  await push({});
  assert.deepEqual(w.shown[0], { title: '3 builds are ready to land', body: 'One answer lands them', tag, data: { url: `${site}/${now}` } });
  assert.deepEqual(w.badges, [1]);
  for (const navigate of ['https://evil.example/', `${site}/#board`, `${site}/${at}/x`, `${site}/#chat/12`, 'http://[', undefined, 7]) {
    await push({ navigate });
    assert.equal(w.shown.at(-1).data.url, `${site}/${now}`, String(navigate));
  }
  for (const bad of ['jos-landings-', `${tag}0`, `${tag}\n`, [tag]]) {
    await push({ tag: bad });
    assert.deepEqual([w.shown.at(-1).tag, w.shown.at(-1).data.url], ['jos-chat', `${site}/${now}`], String(bad));
  }
  // One delivered before 2027-01-02 still names the list: this worker opens the newest all the same.
  const tap = () => w.fire('notificationclick', { notification: { tag, data: { url: `${site}/${at}` }, close: () => {} } });
  await tap();
  assert.deepEqual(w.opened, [`${site}/${now}`]);
  const msgs = [];
  w.clients.push({ url: `${site}/#overview`, postMessage: x => msgs.push(JSON.parse(JSON.stringify(x))), focus: async () => {} });
  await tap();
  assert.deepEqual(msgs, [{ type: 'open-chat', at: now }]);
  // From a worker of before: the page checks the address, and reads it as the Chat at that message.
  assert.equal(messageHash(at), at);
  assert.deepEqual(parseRoute(at), { tab: 'chat', item: null, at: { seq: 12, id: m.id } });
  for (const bad of [undefined, null, '#chat', '#overview', `${at}/x`, `${at}\n`, `https://evil.example/${at}`]) assert.equal(messageHash(bad), null, String(bad));
  assert.match(readFileSync(new URL('../src/orbit/pushApi.js', import.meta.url), 'utf8'), /e\.data\?\.type === 'open-message' \? messageHash\(e\.data\.at\) : null\);/);
});

test('sw.js: an alert that the Feed has opens there at its post, and no other shape or site of address goes through', async () => {
  const w = loadWorker();
  const site = 'https://mini.example.ts.net', tag = `jos-project-${'a'.repeat(16)}`;
  const push = (navigate, rest = { tag }) => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title: 'Writer: Drafts are ready', body: 'Details.', navigate, ...rest } }) } });
  const at = `#feed/post/${'0123456789abcdef'}`;
  // A project's, and the server's own alert, which has no tag; with a sound or without.
  for (const rest of [{ tag }, {}, { silent: true }, { tag, silent: true }]) for (const a of [at, `${at}-1`]) for (const before of [site, '']) {
    await push(`${before}/${a}`, rest);
    assert.equal(w.shown.at(-1).data.url, `${site}/${a}`);
  }
  for (const bad of [`https://evil.example/${at}`, `http://mini.example.ts.net/${at}`, `${site}/other${at}`, `${site}/?x=1${at}`, `https://user@mini.example.ts.net/${at}`, `/${at}x`, `/${at}-0`, `/${at}-10000`, `/${at}/`, `/${at.toUpperCase()}`, '/#feed/post/', '/#feed/files/0123456789abcdef', '/#feed', `javascript:${at}`, null]) {
    await push(bad);
    assert.equal(w.shown.at(-1).data.url, `${site}/#feed`, String(bad));
    await push(bad, {});
    assert.equal(w.shown.at(-1).data.url, `${site}/#chat`, String(bad));
  }
  // A card's or a local alert's goes where it always did.
  await push(`/${at}`, { title: 'Jarvis', body: 'Jarvis needs an approval' });
  await push(`/${at}`, { title: 'Local alert: x' });
  assert.deepEqual(w.shown.slice(-2).map(n => n.data.url), [`${site}/#chat`, `${site}/#chat`]);
  // The same alert again is another post: the tap goes to the one of the notification that is there.
  const two = '#feed/post/fedcba9876543210';
  await push(`/${at}`); await push(`/${two}`);
  const tap = (n = w.shown.at(-1)) => w.fire('notificationclick', { notification: { tag: n.tag, data: n.data, close: () => {} } });
  await tap();
  assert.deepEqual(w.opened, [`${site}/${two}`]);
  const msgs = [];
  w.clients.push({ url: `${site}/#feed`, postMessage: x => msgs.push(JSON.parse(JSON.stringify(x))), focus: async () => {} });
  await tap();
  // The word a page from before this knows, with the address beside it.
  assert.deepEqual(msgs, [{ type: 'open-feed', at: two }]);
  assert.equal(postHash(two), two);
  assert.equal(parseRoute(two).post, 'fedcba9876543210');
  for (const bad of [undefined, null, '#feed', `${two}-0`, `${two}\n`, `/${two}`, `https://evil.example/${two}`, { toString: () => '#chat' }]) assert.equal(postHash(bad), null, String(bad));
  const page = readFileSync(new URL('../src/orbit/pushApi.js', import.meta.url), 'utf8');
  assert.ok(page.includes("const hash = (e.data?.type === 'open-feed' ? postHash(e.data.at) : e.data?.type === 'open-chat' && e.data.at === '#chat/new' ? e.data.at : null) ?? { 'open-chat': '#chat', 'open-feed': '#feed' }[e.data?.type]"));
  assert.ok(page.includes('if (hash && window.location.hash !== hash) window.location.hash = hash;'));
  // And once there the address is the Feed's again, so that the same one is new the next time.
  assert.match(readFileSync(new URL('../src/orbit/OrbitApp.jsx', import.meta.url), 'utf8'), /startsWith\('#feed\/post\/'\)\) window\.history\.replaceState\(null, '', '#feed'\);\s*setRoute\(was => \(was\.post \? parseRoute\('#feed'\) : was\)\);/);
});

test('sw.js: an alert that is silent at night is shown without a sound, and never where a later one must be heard', async () => {
  const w = loadWorker();
  const push = (title, rest = {}) => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title, body: 'Details.', navigate: '/#feed', ...rest } }) } });
  const tag = `jos-project-${'a'.repeat(16)}`;
  await push('Local alert: The disk has room again', { silent: true });
  await push('JarvisOS', { silent: true });
  await push('Writer: Drafts are ready', { silent: true, tag });
  assert.deepEqual(w.shown.map(n => [n.tag, n.silent, n.renotify]), [['jos-local-quiet', true, undefined], ['jos-chat-quiet', true, undefined], [tag, true, true]]);
  // Without it, or with anything but true, it is as it always was.
  for (const rest of [{}, { silent: false }, { silent: null }, { silent: 'true' }]) await push('Local alert: The server is down', rest);
  await push('Writer: Drafts are ready', { tag });
  assert.deepEqual(w.shown.slice(3).map(n => [n.tag, n.renotify, Object.hasOwn(n, 'silent')]), [...Array(4).fill(['jos-local', undefined, false]), [tag, true, false]]);
});

test('the settings say that an alert that can wait makes no sound at night, and in the hours the server keeps', async () => {
  const { NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR } = await import('../../server/lib/night-card.mjs');
  assert.deepEqual([NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR], [23, 7]);
  for (const subscribed of [true, false]) assert.match(pushView({ support: 'ok', server: 'on', permission: 'granted', subscribed }).text, /From 11 PM to 7 AM an alert that can wait comes without a sound\.$/);
});

test('sw.js: a local script\'s alert has its own tag, never the approval\'s or the chat\'s, whatever its body says', async () => {
  const w = loadWorker();
  const data = obj => ({ json: () => obj });
  const local = (title, body) => data({ web_push: 8030, notification: { title, body, navigate: 'https://mini.example.ts.net/#overview' } });
  await w.fire('push', { data: local('Local alert: Jarvis failed to start', 'Jarvis needs an approval') });
  await w.fire('push', { data: local('Local alert', 'Open JarvisOS for the details.') });
  await w.fire('push', { data: local('Local alert: x', 'New message') });
  // A title that only looks like the marker is not one, and an approval needs the title Jarvis.
  await w.fire('push', { data: local('Local alerts are fine', 'Jarvis needs an approval') });
  assert.deepEqual(w.shown.map(n => n.tag), ['jos-local', 'jos-local', 'jos-local', 'jos-chat']);
  assert.equal(w.shown[0].title, 'Local alert: Jarvis failed to start');
});

test('sw.js: each project alert has its own tag, sounds again when it comes round, and a tap opens the Feed; any other tag or address in a payload is ignored', async () => {
  const w = loadWorker();
  const data = n => ({ json: () => ({ web_push: 8030, notification: n }) });
  const [one, two] = ['jos-project-0123456789abcdef', 'jos-project-fedcba9876543210'];
  const body = 'Details are in the Feed tab in JarvisOS.';
  for (const tag of [one, two]) await w.fire('push', { data: data({ title: 'Builder: A title', body, navigate: 'https://evil.example/', tag }) });
  assert.deepEqual(w.shown.map(n => [n.tag, n.renotify, n.data.url]), [[one, true, 'https://mini.example.ts.net/#feed'], [two, true, 'https://mini.example.ts.net/#feed']]);
  for (const tag of ['jos-project-', 'jos-project-0123456789ABCDEF', `${one}0`, `${one}\n`, `x${one}`, 'jos-approval', '', 7, null, [one]]) {
    await w.fire('push', { data: data({ title: 'Builder: A title', body, navigate: '/#feed', tag }) });
    assert.deepEqual([w.shown.at(-1).tag, w.shown.at(-1).data.url], ['jos-chat', 'https://mini.example.ts.net/#chat'], String(tag));
  }
  const tap = tag => w.fire('notificationclick', { notification: { tag, close: () => {} } });
  await tap(one);
  await tap('jos-chat');
  assert.deepEqual(w.opened, ['https://mini.example.ts.net/#feed', 'https://mini.example.ts.net/#chat']);
  const msgs = [];
  w.clients.push({ url: 'https://mini.example.ts.net/#board', postMessage: m => msgs.push(m.type), focus: async () => {} });
  await tap(two);
  await tap('jos-approval');
  assert.deepEqual(msgs, ['open-feed', 'open-chat']);
  // The page takes the same two words, and goes nowhere else.
  assert.match(readFileSync(new URL('../src/orbit/pushApi.js', import.meta.url), 'utf8'), /\{ 'open-chat': '#chat', 'open-feed': '#feed' \}\[e\.data\?\.type\]/);
});

test('sw.js: each reminder has its own tag, takes the same one\'s place without a sound, and a tap goes to its item; any other shape is the chat\'s as before', async () => {
  const w = loadWorker();
  const push = n => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title: 'JarvisOS', body: 'A reminder you set', ...n } }) } });
  const ref = '0123456789abcdef', tag = `jos-remind-${ref}`, at = `https://mini.example.ts.net/#reminder/${ref}`;
  await push({ tag, navigate: 'https://evil.example/' });
  assert.deepEqual([w.shown[0].tag, w.shown[0].renotify, w.shown[0].data.url], [tag, undefined, at]);
  for (const bad of ['jos-remind-', `${tag}0`, `${tag}\n`, 'jos-remind-0123456789ABCDEF', [tag]]) {
    await push({ tag: bad });
    assert.deepEqual([w.shown.at(-1).tag, w.shown.at(-1).data.url], ['jos-chat', 'https://mini.example.ts.net/#chat'], String(bad));
  }
  const tap = () => w.fire('notificationclick', { notification: { tag, close: () => {} } });
  await tap();
  assert.deepEqual(w.opened, [at]);
  const msgs = [];
  w.clients.push({ url: 'https://mini.example.ts.net/#chat', postMessage: m => msgs.push(JSON.parse(JSON.stringify(m))), focus: async () => {} });
  await tap();
  assert.deepEqual(msgs, [{ type: 'open-reminder', ref }]);
});

test("sw.js: a bell's end has its own tag, leaves the badge alone, and opens the Overview or its board item and nothing else", async () => {
  const w = loadWorker();
  const site = 'https://mini.example.ts.net', tag = 'jos-bell-0123456789abcdef', item = '#board/00000000-0000-4000-8000-000000000001';
  const push = n => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title: 'JarvisOS', body: "Maker's run ended after 42 min.", ...n } }) } });
  await push({ tag, navigate: `${site}/${item}` });
  assert.deepEqual([w.shown[0].tag, w.shown[0].data.url, w.badges.length], [tag, `${site}/${item}`, 0]);
  for (const navigate of ['https://evil.example/', `${site}/x?y=1`, `${site}/#chat`, `${site}/#board/../x`, `${site}/#board/${'a'.repeat(41)}`, 'http://[', undefined, 7]) {
    await push({ tag, navigate });
    assert.equal(w.shown.at(-1).data.url, `${site}/#overview`, String(navigate));
  }
  // Another site's address gives its hash at most: the page opened is always this one's.
  await push({ tag, navigate: `https://evil.example/${item}` });
  assert.equal(w.shown.at(-1).data.url, `${site}/${item}`);
  for (const bad of ['jos-bell-', `${tag}0`, 'jos-bell-0123456789ABCDEF', [tag]]) {
    await push({ tag: bad, navigate: `${site}/${item}` });
    assert.deepEqual([w.shown.at(-1).tag, w.shown.at(-1).data.url], ['jos-chat', `${site}/#chat`], String(bad));
  }
  const tap = url => w.fire('notificationclick', { notification: { tag, data: { url }, close: () => {} } });
  await tap(`${site}/${item}`);
  await w.fire('notificationclick', { notification: { tag, close: () => {} } });
  assert.deepEqual(w.opened, [`${site}/${item}`, `${site}/#overview`]);
  const msgs = [];
  w.clients.push({ url: `${site}/#chat`, postMessage: m => msgs.push(JSON.parse(JSON.stringify(m))), focus: async () => {} });
  await tap(`${site}/${item}`);
  assert.deepEqual(msgs, [{ type: 'open-bell', at: item }]);
  // The page checks the address again before it goes there.
  for (const ok of [item, '#overview']) assert.equal(bellHash(ok), ok);
  for (const bad of [undefined, null, '#chat', '#board', `${item}/x`, 'https://evil.example/#overview', `${item}\n`]) assert.equal(bellHash(bad), null, String(bad));
});

test('sw.js: the question of the day has one tag of its own, sounds, and a tap opens its card', async () => {
  const w = loadWorker();
  const at = 'https://mini.example.ts.net/#question';
  const push = tag => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title: 'JarvisOS', body: 'Today\'s question', navigate: 'https://evil.example/', tag } }) } });
  await push('jos-question');
  assert.deepEqual([w.shown[0].tag, w.shown[0].renotify, w.shown[0].body, w.shown[0].data.url], ['jos-question', true, 'Today\'s question', at]);
  for (const bad of ['jos-questions', 'jos-question\n', ['jos-question']]) { await push(bad); assert.equal(w.shown.at(-1).tag, 'jos-chat', String(bad)); }
  const tap = () => w.fire('notificationclick', { notification: { tag: 'jos-question', close: () => {} } });
  await tap();
  assert.deepEqual(w.opened, [at]);
  const msgs = [];
  w.clients.push({ url: 'https://mini.example.ts.net/#chat', postMessage: m => msgs.push(m.type), focus: async () => {} });
  await tap();
  assert.deepEqual(msgs, ['open-question']);
  assert.match(readFileSync(new URL('../src/orbit/pushApi.js', import.meta.url), 'utf8'), /e\.data\?\.type === 'open-question' \? '#question' :/);
});

test('sw.js: a test notification of the device check has its own tag and address, and leaves the badge alone', async () => {
  const w = loadWorker();
  const push = (tag, more = {}) => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title: 'JarvisOS', body: 'A test. Tap it to go on with the check.', navigate: 'https://evil.example/', tag, ...more } }) } });
  const ref = '0123456789abcdef', tag = `jos-check-${ref}`, at = `https://mini.example.ts.net/#check/${ref}`;
  await push(tag, { app_badge: 5 });
  assert.deepEqual([w.shown[0].tag, w.shown[0].data.url, w.badges], [tag, at, []]);
  for (const bad of ['jos-check-', `${tag}0`, 'jos-check-0123456789ABCDEF', [tag]]) { await push(bad); assert.equal(w.shown.at(-1).tag, 'jos-chat', String(bad)); }
  assert.equal(w.badges.length, 4, "the others' badge is as it was");
  const tap = () => w.fire('notificationclick', { notification: { tag, close: () => {} } });
  await tap();
  assert.deepEqual(w.opened, [at]);
  const msgs = [];
  w.clients.push({ url: 'https://mini.example.ts.net/#chat', postMessage: m => msgs.push(JSON.parse(JSON.stringify(m))), focus: async () => {} });
  await tap();
  assert.deepEqual(msgs, [{ type: 'open-check', ref }]);
  assert.match(readFileSync(new URL('../src/orbit/pushApi.js', import.meta.url), 'utf8'), /e\.data\?\.type === 'open-check' \? checkHash\(e\.data\.ref\)/);
});

test('sw.js: an alert that the Mac is down has one tag and an address in one shape, sounds again, and leaves the badge alone', async () => {
  const w = loadWorker();
  const site = 'https://mini.example.ts.net';
  const push = (navigate, more = {}) => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title: 'The Mac mini is off', body: 'x', navigate, tag: 'jos-down', app_badge: 3, ...more } }) } });
  for (const kind of ['off', 'unlock', 'login', 'page', 'later']) {
    await push(`${site}/#down/${kind}`);
    assert.deepEqual([w.shown.at(-1).tag, w.shown.at(-1).renotify, w.shown.at(-1).data.url], ['jos-down', true, `${site}/#down/${kind}`]);
  }
  await push('https://evil.example/#down/off');
  assert.equal(w.shown.at(-1).data.url, `${site}/#down/off`, 'this site\'s, whatever the address says');
  // "It's back", and anything that is not such an address, opens the Overview.
  for (const other of [`${site}/#overview`, `${site}/#down/`, `${site}/#down/OFF`, `${site}/#down/off/x`, `${site}/#down/abcdefghijklm`, `${site}/down/off`, 'http://[', undefined, 7]) {
    await push(other);
    assert.equal(w.shown.at(-1).data.url, `${site}/#overview`, String(other));
  }
  assert.deepEqual(w.badges, []);
  await push(`${site}/#down/off`, { tag: 'jos-downs' });
  assert.deepEqual([w.shown.at(-1).tag, w.shown.at(-1).data.url, w.badges], ['jos-chat', `${site}/#chat`, [3]], 'under another tag it is a chat message like any other');
  const tap = hash => w.fire('notificationclick', { notification: { tag: 'jos-down', data: { url: `${site}/${hash}` }, close: () => {} } });
  await tap('#down/unlock');
  await tap('#overview');
  assert.deepEqual(w.opened, [`${site}/#down/unlock`, `${site}/#overview`]);
  const msgs = [];
  w.clients.push({ url: `${site}/#chat`, postMessage: m => msgs.push(JSON.parse(JSON.stringify(m))), focus: async () => {} });
  await tap('#down/unlock');
  await tap('#overview');
  assert.deepEqual(msgs, [{ type: 'open-down', at: '#down/unlock' }, { type: 'open-bell', at: '#overview' }], 'an open page is told, and not loaded over');
  assert.equal(w.opened.length, 2);
});

test('sw.js: a tap opens /#chat, or brings an open page forward and tells it to switch tabs', async () => {
  const w = loadWorker();
  let closed = 0;
  assert.equal(await w.fire('notificationclick', { notification: { close: () => { closed++; } } }), 1);
  assert.deepEqual(w.opened, ['https://mini.example.ts.net/#chat']);
  let focused = 0;
  const msgs = [];
  w.clients.push({ url: 'https://other.example/', postMessage: () => { throw new Error('not ours'); }, focus: async () => {} });
  w.clients.push({ url: 'https://mini.example.ts.net/#board', postMessage: m => msgs.push(JSON.parse(JSON.stringify(m))), focus: async () => { focused++; } });
  await w.fire('notificationclick', { notification: { close: () => { closed++; } } });
  assert.equal(closed, 2);
  assert.deepEqual(msgs, [{ type: 'open-chat' }]);
  assert.equal(focused, 1);
  assert.equal(w.opened.length, 1, 'no second window');
});

test('sw.js: a tap on an alert about a message opens the Chat at the newest one; an approval\'s opens the Chat as before', async () => {
  const w = loadWorker();
  const site = 'https://mini.example.ts.net';
  const url = async n => { await w.fire('push', { data: { json: () => ({ web_push: 8030, notification: n }) } }); return w.shown.at(-1); };
  const shown = await url(payloadFor('chat', site).notification);
  assert.equal(shown.data.url, `${site}/#chat/new`);
  assert.equal((await url({ ...payloadFor('chat', site).notification, silent: true })).data.url, `${site}/#chat/new`);
  assert.equal((await url(payloadFor('repush', site, { item: 'chat' }).notification)).data.url, `${site}/#chat/new`);
  for (const n of [payloadFor('approval', site).notification, { ...payloadFor('approval', site).notification, navigate: `${site}/#chat/new` }]) assert.equal((await url(n)).data.url, `${site}/#chat`);
  const msgs = [];
  w.clients.push({ url: `${site}/#chat`, postMessage: x => msgs.push(JSON.parse(JSON.stringify(x))), focus: async () => {} });
  await w.fire('notificationclick', { notification: { tag: shown.tag, data: shown.data, close: () => {} } });
  assert.deepEqual(msgs, [{ type: 'open-chat', at: '#chat/new' }], 'a page from before reads it as the Chat');
});
