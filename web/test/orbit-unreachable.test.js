// The one screen for when JarvisOS can't be reached (NEXT.md §172): what the service worker
// answers and what it never does, the way back, the pushes beside it, and the screen itself
// (public/sw.js, offline.html, offline.js, offline.css). Both scripts run in a vm with fakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { RUNBOOK_URL, RUNBOOK_LABEL } from '../src/lib/orbit/runbook.js';

const read = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const SW = read('sw.js');
const PATHS = ['/offline.html', '/offline.js', '/offline.css'];
const FILES = Object.fromEntries(PATHS.map(p => [p, read(p.slice(1))]));
const ORIGIN = 'https://jos.example.test';
const POLICY = "default-src 'self'";
const APP = '<!doctype html>the app of this build';

// Cache Storage as far as the worker uses it; one Map per name, bodies as text.
function fakeCaches() {
  const all = new Map();
  return {
    all,
    keys: async () => [...all.keys()],
    delete: async name => all.delete(name),
    open: async name => {
      if (!all.has(name)) all.set(name, new Map());
      const held = all.get(name);
      return {
        match: async path => (held.has(path) ? new Response(held.get(path).body, { headers: held.get(path).headers }) : undefined),
        put: async (path, res) => { held.set(path, { body: await res.text(), headers: Object.fromEntries(res.headers) }); }
      };
    }
  };
}

// A server as the static handler answers: the three files, else the app's page, each with
// the policy header. `state` makes it down (no network), proxied down (Tailscale Serve's
// empty 502) or answering an error of its own.
function world({ src = SW, caches = fakeCaches(), files = FILES } = {}) {
  const w = { caches, state: 'up', app: APP, asked: [], listeners: {}, claimed: 0, skipped: 0, shown: [] };
  w.answer = path => {
    if (w.state === 'down') throw new TypeError('Load failed');
    if (w.state === 'proxy') return new Response(null, { status: 502 });
    const headers = { 'Content-Security-Policy': POLICY, 'Content-Type': 'text/html' };
    if (w.state !== 'up') return new Response('the server said so', { status: w.state, headers });
    return new Response(files[path] ?? w.app, { headers });
  };
  const self = {
    location: { origin: ORIGIN }, crypto: webcrypto,
    addEventListener: (type, fn) => { (w.listeners[type] ??= []).push(fn); },
    skipWaiting: () => { w.skipped++; },
    registration: { showNotification: async title => { w.shown.push(title); } },
    navigator: { setAppBadge: async () => {} },
    clients: { claim: async () => { w.claimed++; }, matchAll: async () => [], openWindow: async () => {} }
  };
  const fetch = async what => {
    const path = new URL(what.url ?? what, ORIGIN).pathname;
    w.asked.push(path);
    return w.answer(path);
  };
  vm.runInNewContext(src, { self, caches, fetch, URL, Response, AbortSignal, Uint8Array, Array, Promise, String, Number, JSON, Object });
  w.fire = async (type, event = {}) => {
    const waited = [];
    let given = null;
    for (const fn of w.listeners[type] ?? []) fn({ waitUntil: p => waited.push(p), respondWith: p => { given = p; p.catch(() => {}); }, ...event });
    const res = given === null ? undefined : await given.then(r => r, err => err);
    await Promise.all(waited);
    return res;
  };
  // undefined: the worker left it to the browser.
  w.open = (path, more = {}) => w.fire('fetch', { request: { method: 'GET', mode: 'navigate', url: new URL(path, ORIGIN).href, ...more } });
  w.load = path => w.open(path, { mode: 'no-cors' });
  w.start = async () => { await w.fire('install'); await w.fire('activate'); return w; };
  w.held = () => [...caches.all.values()].flatMap(m => [...m.keys()]).sort();
  return w;
}
const started = opts => world(opts).start();
const isScreen = async res => { assert.ok(res instanceof Response, String(res)); assert.equal(await res.text(), FILES['/offline.html']); };

test('the worker names the screen\'s three files by their bytes', () => {
  for (const p of PATHS) {
    const hash = createHash('sha256').update(FILES[p]).digest('hex');
    assert.ok(SW.includes(`'${p}': '${hash}'`), `public${p} changed: put ${hash} beside it in SCREEN_FILES (public/sw.js)`);
  }
});

test('no server: a page opening gets the one screen, with the page\'s own policy, whatever address it was', async () => {
  for (const state of ['down', 'proxy']) {
    const w = await started();
    w.state = state;
    const before = w.asked.length;
    for (const path of ['/', '/index.html', '/#chat', '/some/client/route?x=1']) {
      const res = await w.open(path);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Content-Security-Policy'), POLICY);
      assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(res.headers.get('Cache-Control'), 'no-store');
      // No address of its own: the browser keeps the one that was being opened.
      assert.equal(res.url, '');
      await isScreen(res);
    }
    assert.equal(w.asked.length, before + 4, 'the address itself, and nothing else, asked for of a server that is not there');
    for (const p of PATHS.slice(1)) assert.equal(await (await w.load(p)).text(), FILES[p], `${p}, asked for by the screen`);
  }
});

test('an answer of the server\'s own passes through, an error too, and its own 502', async () => {
  const w = await started();
  assert.equal(await (await w.open('/')).text(), APP);
  for (const state of [401, 403, 404, 500, 502, 503, 504]) {
    w.state = state;
    const res = await w.open('/');
    assert.equal(res.status, state);
    assert.equal(await res.text(), 'the server said so');
  }
});

test('any other error of the proxy\'s passes through: only its bare 502 means no server', async () => {
  const w = await started();
  for (const status of [403, 404, 500, 503, 504]) {
    w.answer = () => new Response('proxy', { status });
    assert.equal((await w.open('/')).status, status);
  }
});

test('nothing but page openings and the screen\'s two parts is ever answered: not the app, not its assets, not /api', async () => {
  for (const state of ['up', 'down', 'proxy']) {
    const w = await started();
    w.state = state;
    const before = w.asked.length;
    for (const p of ['/', '/index.html', '/assets/index-abc.js', '/build.json', '/sw.js', '/manifest.webmanifest', '/offline.html', '/api/todos', '/api/chat/stream']) assert.equal(await w.load(p), undefined, p);
    for (const p of ['/api', '/api/', '/api/chat/attachments/x']) assert.equal(await w.open(p), undefined, `${p}, opened as a page`);
    assert.equal(await w.open('/', { method: 'POST' }), undefined);
    assert.equal(await w.open('https://other.example/'), undefined);
    assert.equal(await w.open('https://other.example/offline.js', { mode: 'cors' }), undefined);
    assert.equal(w.asked.length, before, 'nor asked for by the worker');
  }
});

test('never a stale app: after many openings and a new build, only the three files are kept, and each opening asks the server', async () => {
  const w = await started();
  for (const app of ['build one', 'build two', 'build three']) {
    w.app = app;
    const before = w.asked.length;
    assert.equal(await (await w.open('/')).text(), app);
    assert.deepEqual(w.asked.slice(before), ['/'], 'the server, and nothing more once the screen is kept');
  }
  assert.deepEqual(w.held(), [...PATHS].sort());
  w.state = 'down';
  await isScreen(await w.open('/'));
});

test('a server without the screen\'s files answers with the app\'s page: that is never kept', async () => {
  const w = await started({ files: {} });
  await w.open('/');
  assert.deepEqual(w.held(), []);
  w.state = 'down';
  assert.ok(await w.open('/') instanceof TypeError, 'the browser\'s own error');
  // An error, or an answer with no policy, is not kept either, whatever its words.
  for (const answer of [p => new Response(FILES[p], { status: 500, headers: { 'Content-Security-Policy': POLICY } }), p => new Response(FILES[p])]) {
    const x = world();
    x.answer = answer;
    await x.start();
    assert.deepEqual(x.held(), []);
  }
});

test('a broken or missing screen falls through: the browser\'s own error, or the proxy\'s 502, as with no worker', async () => {
  const spoil = [m => m.delete('/offline.html'), m => m.delete('/offline.js'), m => m.delete('/offline.css'), m => { m.get('/offline.html').body += ' '; }, m => { m.get('/offline.js').body = ''; }];
  for (const s of spoil) {
    const w = await started();
    s([...w.caches.all.values()][0]);
    w.state = 'down';
    assert.ok(await w.open('/') instanceof TypeError);
    assert.ok(await w.load('/offline.js') instanceof TypeError);
    w.state = 'proxy';
    assert.equal((await w.open('/')).status, 502);
    // The next opening that reaches the server mends it.
    w.state = 'up';
    assert.equal(await (await w.open('/')).text(), APP);
    w.state = 'down';
    await isScreen(await w.open('/'));
  }
  // Cache Storage refused altogether.
  const none = { all: new Map(), keys: async () => { throw new Error('no'); }, delete: async () => { throw new Error('no'); }, open: async () => { throw new Error('no'); } };
  const w = await started({ caches: none });
  assert.deepEqual([w.skipped, w.claimed], [1, 1], 'it takes over all the same');
  assert.equal(await (await w.open('/')).text(), APP);
  w.state = 'down';
  assert.ok(await w.open('/') instanceof TypeError);
});

test('a worker put in while the server is away still takes over, and pushes still show', async () => {
  const w = world();
  w.state = 'down';
  await w.start();
  assert.deepEqual([w.skipped, w.claimed, w.held().length], [1, 1, 0]);
  await w.fire('push', { data: { json: () => ({ notification: { title: 'Jarvis', body: 'New message' } }) } });
  assert.deepEqual(w.shown, ['Jarvis']);
});

test('the way back: SCREEN_ON = false leaves no fetch handler, takes over at once, deletes the kept screen and nothing else', async () => {
  const off = SW.replace('const SCREEN_ON = true;', 'const SCREEN_ON = false;');
  assert.notEqual(off, SW, 'the one line the README names');
  const caches = fakeCaches();
  await started({ caches });
  await caches.open('someone-elses');
  assert.equal(caches.all.size, 2);
  const w = await started({ src: off, caches });
  assert.equal(w.listeners.fetch, undefined);
  assert.deepEqual([w.skipped, w.claimed], [1, 1]);
  assert.deepEqual([...caches.all.keys()], ['someone-elses']);
  const fresh = await started({ src: off });
  assert.deepEqual([fresh.asked, fresh.caches.all.size], [[], 0], 'and a new device fetches and keeps nothing');
  assert.deepEqual(Object.keys(w.listeners).sort(), ['activate', 'install', 'notificationclick', 'push'], 'the worker of before');
});

test('a new version of the screen replaces the old one whole', async () => {
  const caches = fakeCaches();
  const old = FILES['/offline.html'].replace('It may be', 'It might be');
  const sha = s => createHash('sha256').update(s).digest('hex');
  await started({ caches, src: SW.replace(sha(FILES['/offline.html']), sha(old)), files: { ...FILES, '/offline.html': old } });
  const w = await started({ caches });
  assert.equal(caches.all.size, 1);
  w.state = 'down';
  await isScreen(await w.open('/'));
});

test('no preload: WebKit once answered it with an empty page in the home-screen app (bug 236483)', () => {
  assert.doesNotMatch(SW, /navigationPreload|preloadResponse|addRoutes/);
});

// ---- the screen ----

const HTML = FILES['/offline.html'];

test('the screen\'s words, the run sheet\'s one address, and nothing about where this runs', () => {
  assert.match(HTML, /<html lang="en">/);
  assert.match(HTML, /<h1>JarvisOS isn't answering\.<\/h1>\s*<p>It may be restarting\. Trying again\.<\/p>/);
  const [before, later] = HTML.split('<template id="help-words">');
  assert.doesNotMatch(before, /Tailscale|claude\.ai/, 'only after a minute');
  assert.match(before, /<div id="help" role="status"><\/div>/, 'there from the start, so VoiceOver says what is put in it');
  assert.match(later, /<p>Check that Tailscale is on\.<\/p>/);
  const link = later.match(/<a href="([^"]+)" target="_blank" rel="noopener noreferrer" aria-label="([^"]+)">([^<]+)</);
  assert.equal(link[1], RUNBOOK_URL);
  assert.equal(link[3], RUNBOOK_LABEL);
  assert.equal(link[2], `${RUNBOOK_LABEL}, the run sheet (opens in a new tab)`, 'as on the page (Runbook.jsx)');
  for (const p of PATHS) assert.doesNotMatch(FILES[p], /ts\.net|tailnet|localhost|127\.0\.0\.1|8322|\/api\b/i, p);
});

test('the screen obeys the page\'s policy: no inline script or style, and nothing from elsewhere', () => {
  assert.doesNotMatch(HTML, /<style|\sstyle=|\son[a-z]+=|javascript:|<img|<iframe|<form|<base|http-equiv/i);
  assert.deepEqual([...HTML.matchAll(/<script[^>]*>([^<]*)<\/script>/g)].map(m => m[0]), ['<script src="/offline.js" defer></script>']);
  assert.deepEqual([...HTML.matchAll(/<link[^>]*>/g)].map(m => m[0]), ['<link rel="stylesheet" href="/offline.css" />']);
  assert.doesNotMatch(FILES['/offline.css'], /url\(|@import/);
  assert.doesNotMatch(FILES['/offline.js'], /innerHTML|insertAdjacentHTML|eval\(|Function\(|Storage|caches|indexedDB/);
});

const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test('light and dark: every pair of colours reads (4.5 to 1 or more)', () => {
  const [light, dark] = FILES['/offline.css'].split('@media (prefers-color-scheme: dark)').map(part => Object.fromEntries([...part.matchAll(/--([a-z-]+): (#[0-9A-F]{6})/g)].map(m => [m[1], m[2]])));
  for (const c of [light, dark]) {
    for (const [ink, on] of [['ink', 'bg'], ['heading', 'bg'], ['sub', 'bg'], ['button-ink', 'button']]) assert.ok(contrast(c[ink], c[on]) >= 4.5, `${ink} on ${on}: ${contrast(c[ink], c[on]).toFixed(2)}`);
  }
});

// offline.js with a clock moved by hand. `answer` is what /build.json gives each time.
function screen({ path = '/', hidden = false, answer = () => { throw new TypeError('Load failed'); } } = {}) {
  const s = { now: 1e12, tries: [], timers: new Map(), went: [], help: 0, answer, on: {} };
  let id = 0;
  const on = where => (type, fn) => { (s.on[`${where}:${type}`] ??= []).push(fn); };
  const document = {
    visibilityState: hidden ? 'hidden' : 'visible',
    addEventListener: on('document'),
    getElementById: name => (name === 'help' ? { get childElementCount() { return s.help; }, append: () => { s.help++; } } : { content: { cloneNode: () => ({}) } })
  };
  const window = { location: { pathname: path, reload: () => s.went.push('reload'), replace: to => s.went.push(to) }, addEventListener: on('window') };
  class FakeDate extends Date { static now() { return s.now; } }
  const fetch = (url, opts) => { s.tries.push([url, opts.cache, s.now]); return new Promise((ok, no) => { opts.signal.addEventListener('abort', () => no(new Error('aborted'))); Promise.resolve().then(() => s.answer()).then(r => { if (r) ok(r); }, no); }); };
  vm.runInNewContext(FILES['/offline.js'], {
    document, window, fetch, AbortController, Date: FakeDate, Promise,
    navigator: { serviceWorker: { addEventListener: on('worker') } },
    setTimeout: (fn, ms) => { s.timers.set(++id, { at: s.now + ms, fn }); return id; },
    clearTimeout: i => { s.timers.delete(i); }
  });
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(ok => setImmediate(ok)); };
  s.pass = async ms => {
    const end = s.now + ms;
    for (;;) {
      await settle();
      const due = [...s.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      s.timers.delete(due[0]); s.now = Math.max(s.now, due[1].at); due[1].fn();
    }
    s.now = end;
  };
  s.say = async (where, type, e = {}) => { for (const fn of s.on[`${where}:${type}`] ?? []) fn(e); await settle(); };
  s.show = async yes => { document.visibilityState = yes ? 'visible' : 'hidden'; await s.say('document', 'visibilitychange'); };
  return s;
}
const ours = (status = 200) => new Response('{}', { status, headers: { 'Content-Security-Policy': POLICY } });

test('it tries every five seconds, and every fifteen after a minute, when the help comes, once', async () => {
  const s = screen();
  await s.pass(59_000);
  assert.deepEqual(s.tries.map(t => (t[2] - 1e12) / 1000), [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
  assert.deepEqual(s.tries[0].slice(0, 2), ['/build.json', 'no-store']);
  assert.equal(s.help, 0);
  await s.pass(1_000);
  assert.equal(s.help, 1, 'at a minute');
  await s.pass(60_000);
  assert.deepEqual(s.tries.slice(12).map(t => (t[2] - 1e12) / 1000), [75, 90, 105, 120]);
  assert.equal(s.help, 1);
  assert.deepEqual(s.went, []);
});

test('once the server itself answers, the same address opens, once; the proxy\'s 502 and a build being written are not it', async () => {
  for (const status of [200, 401, 500, 502, 503]) {
    const s = screen({ answer: () => ours(status) });
    await s.pass(120_000);
    assert.deepEqual([s.went, s.tries.length], [['reload'], 1], String(status));
  }
  for (const answer of [() => new Response(null, { status: 502 }), () => new Response('', { status: 503 }), () => ours(404)]) {
    const s = screen({ answer });
    await s.pass(30_000);
    assert.deepEqual([s.went, s.tries.length], [[], 6]);
    s.answer = () => ours();
    await s.pass(5_000);
    assert.deepEqual(s.went, ['reload']);
  }
  const s = screen({ path: '/offline.html', answer: () => ours() });
  await s.pass(5_000);
  assert.deepEqual(s.went, ['/'], 'the screen\'s own address opens the app, not itself for ever');
});

test('out of view it asks nothing; back in view, or online again, it tries at once', async () => {
  const s = screen({ hidden: true });
  await s.pass(300_000);
  assert.equal(s.tries.length, 0);
  await s.show(true);
  assert.equal(s.tries.length, 1);
  await s.pass(20_000);
  const n = s.tries.length;
  await s.show(false);
  await s.pass(300_000);
  assert.equal(s.tries.length, n);
  await s.say('window', 'online');
  assert.equal(s.tries.length, n, 'nor when the network comes back out of view');
  await s.show(true);
  await s.say('window', 'online');
  await s.say('window', 'pageshow', { persisted: false });
  assert.equal(s.tries.length, n + 2);
  await s.say('window', 'pageshow', { persisted: true });
  assert.equal(s.tries.length, n + 3);
});

test('a server that never answers: a try ends after ten seconds, one at a time, and an old try can\'t speak for a new one', async () => {
  const s = screen({ answer: () => null });
  await s.pass(59_000);
  assert.equal(s.help, 0);
  await s.pass(16_000);
  assert.deepEqual(s.tries.map(t => (t[2] - 1e12) / 1000), [5, 20, 35, 50, 75], 'the fourth ends at a minute, so the next waits fifteen');
  assert.equal(s.help, 1);
  // Hidden mid-try, and shown again: the one that was cut off sets no timer of its own.
  await s.show(false);
  assert.equal(s.timers.size, 0, 'nothing left running out of view');
  await s.show(true);
  await s.show(true);
  assert.equal(s.timers.size, 1, 'one try\'s limit');
  assert.deepEqual(s.went, []);
});

test('a notification tapped while the screen is open: its tab opens once JarvisOS is back, as on the page', async () => {
  const s = screen();
  await s.say('worker', 'message', { data: { type: 'open-chat' } });
  await s.say('worker', 'message', { data: { type: 'open-feed' } });
  await s.say('worker', 'message', { data: { type: 'other' } });
  await s.say('worker', 'message', {});
  assert.deepEqual(s.went, ['#chat', '#feed']);
  const map = /\{ 'open-chat': '#chat', 'open-feed': '#feed' \}\[e\.data\?\.type\]/;
  assert.match(readFileSync(new URL('../src/orbit/pushApi.js', import.meta.url), 'utf8'), map);
  assert.match(FILES['/offline.js'], map);
});
