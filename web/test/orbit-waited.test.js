// "Waited a day" on a Needs you card, its Switches row and its notification in the service worker
// (single-pane build 42; src/lib/orbit/waited.js, src/orbit/useWaited.js, public/sw.js). Every id
// and word is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { WAITED_LINE, NO_WAITED, readWaited, hasWaited } from '../src/lib/orbit/waited.js';
import { SWITCH_VIEW, WAITED_ROW, WAITED_ABOUT, switchesView, choiceLabel, doneNote } from '../src/lib/orbit/switches.js';
import { bellHash } from '../src/lib/orbit/page.js';

const A = '0a1b2c3d-1111-4222-8333-000000000001', B = '0a1b2c3d-1111-4222-8333-000000000002';

test('the answer is two short lists of ids, and anything else is none', () => {
  assert.deepEqual(readWaited({ on: true, posts: ['2031-03-05'], asks: [A, B] }), { posts: ['2031-03-05'], asks: [A, B] });
  assert.deepEqual(readWaited({ posts: ['a1', 5, '', null, 'b2'], asks: 'x' }), { posts: ['a1', 'b2'], asks: [] });
  for (const odd of [null, undefined, 'x', 7, [], [{ posts: ['a1'] }]]) assert.deepEqual(readWaited(odd), NO_WAITED, String(odd));
  assert.equal(readWaited({ posts: Array.from({ length: 500 }, (_, i) => `p${i}`) }).posts.length, 200);
  assert.deepEqual(NO_WAITED, { posts: [], asks: [] });
  assert.equal(WAITED_LINE, 'Waited a day');
});

test('which card says it: the draft or the item on the list, and no other', () => {
  const waited = { posts: ['2031-03-05'], asks: [A] };
  assert.equal(hasWaited(waited, { key: 'post:2031-03-05', itemId: null }), true);
  assert.equal(hasWaited(waited, { key: 'post:2031-03-12', itemId: null }), false);
  assert.equal(hasWaited(waited, { key: `item:${A}`, itemId: A }), true);
  assert.equal(hasWaited(waited, { key: `item:${B}`, itemId: B }), false);
  // A reminder's card for an item that asks nothing, a draft named like an item, and other cards.
  assert.equal(hasWaited(waited, { key: `item:${A}`, itemId: A, noAsk: true }), false);
  assert.equal(hasWaited({ posts: [A], asks: ['2031-03-05'] }, { key: `item:${A}`, itemId: A }), false);
  assert.equal(hasWaited({ posts: [A], asks: ['2031-03-05'] }, { key: 'post:2031-03-05', itemId: null }), false);
  for (const card of [{ key: 'post-files', itemId: null }, { key: `push:${A}`, itemId: A }, { key: `alert:${A}`, itemId: null }, { key: `item:${A}`, itemId: null }, {}, null]) assert.equal(hasWaited(waited, card), false, JSON.stringify(card));
  for (const none of [null, undefined, {}, NO_WAITED]) assert.equal(hasWaited(none, { key: `item:${A}`, itemId: A }), false);
});

test('its row in Switches: on from the start, said so, and turned off or on in plain words', () => {
  const row = SWITCH_VIEW.find(r => r.id === WAITED_ROW);
  assert.deepEqual(row, { id: 'waited', name: 'Tell me when something has waited a day', values: [{ value: 'on', words: 'on' }, { value: 'off', words: 'off' }] });
  const view = (value, from) => switchesView({ approver: true, passkey: true, rows: [{ id: 'waited', value, from, can: true, at: null, by: null }] }).rows[0];
  assert.deepEqual(view('on', 'config'), { id: 'waited', name: row.name, value: 'on', state: 'on', source: WAITED_ABOUT, choices: [{ value: 'off', words: 'off' }] });
  assert.match(WAITED_ABOUT, /^On until you turn it off here\. One notification a day at most, between 8 AM and 9 PM/);
  assert.equal(view('off', 'file').source, 'Set at the Mac mini, not from here.');
  assert.deepEqual(view('off', 'file').choices, [{ value: 'on', words: 'on' }]);
  assert.deepEqual(row.values.map(v => choiceLabel(row, v)), ['Turn it on', 'Turn it off']);
  assert.equal(doneNote('waited', 'off'), 'Done: Tell me when something has waited a day is now "off". It counts from now.');
});

// ---- the service worker ----

function loadWorker() {
  const listeners = {}, shown = [], waits = [], opened = [], badges = [], clients = [];
  const self = {
    location: { origin: 'https://mini.example.ts.net' },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    skipWaiting: () => {},
    registration: { showNotification: async (title, opts) => { shown.push(JSON.parse(JSON.stringify({ title, ...opts }))); } },
    navigator: { setAppBadge: async n => { badges.push(n); } },
    clients: { claim: async () => {}, matchAll: async () => clients, openWindow: async url => { opened.push(url); } }
  };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL, Promise, String, Number, JSON });
  const fire = async (type, event) => {
    for (const fn of listeners[type] ?? []) fn({ waitUntil: p => { waits.push(p); }, ...event });
    await Promise.all(waits.splice(0));
  };
  return { shown, opened, badges, clients, fire };
}

test('sw.js: something that waited a day has one tag, no sound when it takes its own place, no badge, and opens the Overview whatever the payload says', async () => {
  const w = loadWorker();
  const site = 'https://mini.example.ts.net';
  const push = n => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: { title: 'JarvisOS', body: 'A post has waited a day for your review.', ...n } }) } });
  await push({ tag: 'jos-waited', navigate: `${site}/#overview` });
  assert.deepEqual(w.shown[0], { title: 'JarvisOS', body: 'A post has waited a day for your review.', tag: 'jos-waited', data: { url: `${site}/#overview` } });
  assert.equal(w.badges.length, 0);
  for (const navigate of ['https://evil.example/', `${site}/#chat`, `${site}/#board/00000000-0000-4000-8000-000000000001`, undefined, 7]) {
    await push({ tag: 'jos-waited', navigate });
    assert.equal(w.shown.at(-1).data.url, `${site}/#overview`, String(navigate));
  }
  for (const bad of ['jos-waited-1', 'jos-waite', 'JOS-WAITED', ['jos-waited']]) {
    await push({ tag: bad, navigate: `${site}/#overview` });
    assert.deepEqual([w.shown.at(-1).tag, w.shown.at(-1).data.url], ['jos-chat', `${site}/#chat`], String(bad));
  }
  const tap = url => w.fire('notificationclick', { notification: { tag: 'jos-waited', data: { url }, close: () => {} } });
  await tap(`${site}/#chat`);
  assert.deepEqual(w.opened, [`${site}/#overview`]);
  // An open page is told to go to the Overview, in the words it already takes from a bell.
  const msgs = [];
  w.clients.push({ url: `${site}/#chat`, postMessage: m => msgs.push(JSON.parse(JSON.stringify(m))), focus: async () => {} });
  await tap(undefined);
  assert.deepEqual(msgs, [{ type: 'open-bell', at: '#overview' }]);
  assert.equal(bellHash('#overview'), '#overview');
  assert.equal(w.opened.length, 1);
});

test('sw.js: a chat message, an approval and a bell are as they were', async () => {
  const w = loadWorker();
  const push = n => w.fire('push', { data: { json: () => ({ web_push: 8030, notification: n }) } });
  await push({ title: 'Jarvis', body: 'New message', app_badge: 1 });
  await push({ title: 'Jarvis', body: 'Jarvis needs an approval', app_badge: 1 });
  await push({ title: 'JarvisOS', body: 'x', tag: 'jos-bell-0123456789abcdef' });
  assert.deepEqual(w.shown.map(s => s.tag), ['jos-chat', 'jos-approval', 'jos-bell-0123456789abcdef']);
  assert.deepEqual(w.badges, [1, 1]);
});

// ---- the page's wiring (React components have no unit tests: the source is read) ----

test('Waiting.jsx draws the line in the head of a card that has waited, and not on one he answered', () => {
  const src = readFileSync(new URL('../src/orbit/Waiting.jsx', import.meta.url), 'utf8');
  assert.ok(src.includes("{hasWaited(waited, card) && answered?.mode !== 'answered' && <span className=\"o-wcard-sub o-wcard-waited\">{WAITED_LINE}</span>}"));
  assert.ok(src.includes('const waited = useWaited();'));
  assert.equal(src.split('waited={waited}').length - 1, 1, 'handed to every card where cards are drawn');
  assert.ok(src.indexOf('const waited = useWaited();') < src.indexOf('const draw = c => ('));
});

test('useWaited.js reads once and when the page comes back, never on a timer, and keeps what it had on a failure', () => {
  const src = readFileSync(new URL('../src/orbit/useWaited.js', import.meta.url), 'utf8');
  const code = src.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.equal(/setInterval|setTimeout/.test(code), false);
  assert.ok(code.includes("fetch('/api/waited', { cache: 'no-store', signal: AbortSignal.timeout(WAITED_TIMEOUT_MS) })"));
  assert.ok(code.includes("document.addEventListener('visibilitychange', look);") && code.includes("document.removeEventListener('visibilitychange', look);"));
  assert.ok(code.includes('if (!over && (res.ok || [401, 403, 404].includes(res.status))) setWaited(readWaited(body));'));
});
