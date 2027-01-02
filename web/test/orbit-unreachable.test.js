// The one screen for when JarvisOS can't be reached (NEXT.md §172): what the service worker
// answers and what it never does, the way back, the pushes beside it, and the screen itself
// (public/sw.js, offline.html, offline.js, offline.css). Both scripts run in a vm with fakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { bellHash, checkHash, downHash, messageHash, reminderHash } from '../src/lib/orbit/page.js';
import { RUNBOOK_URL, RUNBOOK_LABEL } from '../src/lib/orbit/runbook.js';
import { DRILL_KEY, STEPS, MAX_DARK_MS, localText } from '../src/lib/orbit/fire-drill.js';
import { CONTENT_SECURITY_POLICY, createStaticHandler } from '../../server/lib/static.mjs';

const read = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const SW = read('sw.js');
const PATHS = ['/offline.html', '/offline.js', '/offline.css'];
const FILES = Object.fromEntries(PATHS.map(p => [p, read(p.slice(1))]));
const ORIGIN = 'https://jos.example.test';
const POLICY = CONTENT_SECURITY_POLICY;
const APP = '<!doctype html>the app of this build';
// A built page, as Vite writes index.html.
const BUILT = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  .replace('    <script type="module" src="/src/orbit/main.jsx"></script>\n', '')
  .replace('  </head>', '    <script type="module" crossorigin src="/assets/index-abc.js"></script>\n    <link rel="stylesheet" crossorigin href="/assets/index-abc.css">\n  </head>');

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
// empty 502) or answering an error of its own. `cut`: the worker's own requests all fail,
// whatever the server does. `pace` shortens the worker's time limits, and `waits` is told them.
function world({ src = SW, caches = fakeCaches(), files = FILES, cut = false, pace = 1, waits = [] } = {}) {
  const w = { caches, state: 'up', app: APP, cut, asked: [], opts: [], limits: [], listeners: {}, claimed: 0, skipped: 0, shown: [] };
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
  const fetch = async (what, opts) => {
    const path = new URL(what.url ?? what, ORIGIN).pathname;
    w.asked.push(path);
    w.opts.push([what, opts]);
    if (w.cut) throw new TypeError('Load failed');
    return w.answer(path);
  };
  const signals = { timeout: ms => { w.limits.push(ms); return AbortSignal.timeout(ms); } };
  vm.runInNewContext(src, { self, caches, fetch, URL, Response, AbortSignal: signals, Uint8Array, Array, Promise, String, Number, JSON, Object, Error, setTimeout: (fn, ms) => { waits.push(ms); return setTimeout(fn, ms * pace); }, clearTimeout });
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

// ---- a new worker that can't fetch its screen (NEXT §179) ----

const sha = s => createHash('sha256').update(s).digest('hex');
// The worker and the screen of an earlier version, on a device that opened JarvisOS then.
const OLD_FILES = { ...FILES, '/offline.js': `${FILES['/offline.js']}// the version before\n` };
const OLD_SW = SW.replace(sha(FILES['/offline.js']), sha(OLD_FILES['/offline.js']));
const olds = async () => { const caches = fakeCaches(); return { caches, old: await started({ caches, src: OLD_SW, files: OLD_FILES }) }; };
// As the browser does it: a worker whose install fails never takes over, and the one before stays.
async function offered(opts) {
  const w = world(opts);
  const took = await w.fire('install').then(() => true, () => false);
  if (took) await w.fire('activate');
  return { w, took };
}
const shows = async (w, files) => { const was = w.state; w.state = 'down'; const res = await w.open('/'); w.state = was; assert.ok(res instanceof Response, String(res)); assert.equal(await res.text(), files['/offline.html']); assert.equal(await (await w.load('/offline.js')).text(), files['/offline.js']); };

test('a new worker that can\'t fetch its screen fails its install: the older one stays, with its own', async () => {
  const part = { ...FILES }; delete part['/offline.css'];
  for (const [what, how] of [['its requests all fail', { cut: true }], ['the server has none of the three', { files: {} }], ['one of the three is missing', { files: part }], ['the older files are still served', { files: OLD_FILES }]]) {
    const { caches, old } = await olds();
    const { w, took } = await offered({ caches, ...how });
    assert.deepEqual([took, w.claimed], [false, 0], what);
    await shows(old, OLD_FILES);
    // The browser tries again at a later opening: then it has them, takes over and drops the old ones.
    const again = await offered({ caches });
    assert.equal(again.took, true, what);
    assert.deepEqual([...caches.all.keys()].length, 1, what);
    await shows(again.w, FILES);
  }
});

test('with no whole older screen it takes over without one, as before, and the way back never waits for a file', async () => {
  const cut = { cut: true };
  assert.equal((await offered(cut)).took, true, 'a new device');
  for (const spoil of [m => m.delete('/offline.js'), m => m.clear()]) {
    const { caches } = await olds();
    spoil([...caches.all.values()][0]);
    assert.equal((await offered({ caches, ...cut })).took, true, 'the older one is broken: nothing to keep');
  }
  // The same version again, with its screen already kept: nothing to fetch.
  const same = fakeCaches();
  await started({ caches: same });
  assert.equal((await offered({ caches: same, ...cut })).took, true);
  // Another part of the site keeps something of its own.
  const other = fakeCaches();
  const box = await other.open('someone-elses');
  for (const p of PATHS) await box.put(p, new Response('x'));
  assert.equal((await offered({ caches: other, ...cut })).took, true);
  // SCREEN_ON = false from an older screen, with every request of the worker's failing.
  const { caches } = await olds();
  const { w, took } = await offered({ caches, ...cut, src: SW.replace('const SCREEN_ON = true;', 'const SCREEN_ON = false;') });
  assert.deepEqual([took, w.claimed, caches.all.size, w.asked, w.listeners.fetch], [true, 1, 0, [], undefined]);
});

test('a store that stops answering half-way keeps the older worker; one that never answered holds up nothing', { timeout: 20_000 }, async () => {
  const { caches } = await olds();
  const never = () => new Promise(() => {});
  const half = { ...caches, open: async name => (name === [...caches.all.keys()][0] ? caches.open(name) : { match: never, put: never }) };
  assert.equal((await offered({ caches: half, pace: 0.01 })).took, false);
  assert.equal((await offered({ caches: { all: new Map(), keys: never, delete: never, open: never }, pace: 0.01 })).took, true);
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
  await started({ caches, src: SW.replace(sha(FILES['/offline.html']), sha(old)), files: { ...FILES, '/offline.html': old } });
  const w = await started({ caches });
  assert.equal(caches.all.size, 1);
  w.state = 'down';
  await isScreen(await w.open('/'));
});

test('its own requests: a page opening goes on exactly as it came, and the screen\'s files are asked for afresh, with no cookie and a limit', async () => {
  const w = world({ files: {} });
  await w.start();
  assert.deepEqual(w.opts.map(([what]) => what).sort(), [...PATHS].sort());
  for (const [, o] of w.opts) {
    assert.deepEqual([o.cache, o.credentials], ['no-store', 'omit']);
    assert.ok(o.signal instanceof AbortSignal);
  }
  assert.deepEqual(w.limits, [10_000, 10_000, 10_000]);
  w.opts.length = 0;
  const request = { method: 'GET', mode: 'navigate', url: `${ORIGIN}/x?y=1` };
  await w.fire('fetch', { request });
  assert.equal(w.opts[0][0], request, 'the browser\'s own request: its cookies, its redirect and cache rules');
  assert.equal(w.opts[0][1], undefined);
});

test('the headers of the kept screen are this build\'s own, whatever the server once sent with it', async () => {
  const w = world();
  const plain = w.answer;
  w.answer = path => { const r = plain(path); r.headers.set('Content-Security-Policy', "default-src 'none'"); r.headers.set('Content-Type', 'text/plain'); return r; };
  await w.start();
  // One kept by an earlier version with headers of that day, too.
  for (const f of [...w.caches.all.values()][0].values()) f.headers = { 'content-security-policy': "img-src 'none'", 'content-type': 'text/plain' };
  w.state = 'down';
  const serve = createStaticHandler(fileURLToPath(new URL('../public', import.meta.url)));
  for (const p of PATHS) {
    const shown = await (p.endsWith('.html') ? w.open('/') : w.load(p));
    let head;
    await serve({ url: p }, { writeHead: (_, h) => { head = h; }, end: () => {} });
    for (const h of ['Content-Type', 'Content-Security-Policy', 'X-Content-Type-Options']) assert.equal(shown.headers.get(h), head[h], `${p}: ${h}, as the server sends it now (SCREEN_POLICY and SCREEN_TYPES in public/sw.js)`);
  }
});

test('Cache Storage that never answers holds up nothing: the page opens, a new worker takes over, and with no server the browser\'s own error comes', { timeout: 20_000 }, async () => {
  const never = () => new Promise(() => {});
  const opens = { all: new Map(), keys: async () => ['jos-unreachable-old'], delete: never, open: async () => ({ match: never, put: never }) };
  for (const caches of [{ all: new Map(), keys: never, delete: never, open: never }, opens]) {
    const w = await started({ caches, pace: 0.01 });
    assert.deepEqual([w.skipped, w.claimed], [1, 1]);
    // The page itself waits for no cache at all.
    let page = null;
    for (const fn of w.listeners.fetch) fn({ request: { method: 'GET', mode: 'navigate', url: `${ORIGIN}/` }, waitUntil: () => {}, respondWith: p => { page = p; } });
    assert.equal(await (await page).text(), APP);
    assert.equal(await (await w.load('/offline.js')).text(), FILES['/offline.js'], 'from the server');
    w.state = 'down';
    assert.ok(await w.open('/') instanceof TypeError);
    w.state = 'proxy';
    assert.equal((await w.open('/')).status, 502);
    // Its script and its style have a longer limit than a page opening, which waits for its copy.
    const waits = [];
    const slow = world({ caches, pace: 0.01, waits });
    slow.state = 'proxy';
    await slow.open('/');
    assert.deepEqual(waits.splice(0).slice(0, 2), [3_000, 3_000]);
    await slow.load('/offline.js');
    assert.deepEqual(waits, [15_000]);
    const off = await started({ src: SW.replace('const SCREEN_ON = true;', 'const SCREEN_ON = false;'), caches, pace: 0.01 });
    assert.deepEqual([off.skipped, off.claimed], [1, 1], 'nor the way back');
  }
});

// ---- a server that neither answers nor refuses: the Mac off or asleep ----

// The worker's timers go by a clock turned by hand; `page` and `small` say what each request meets. `answered`:
// how long before the opening a page said that the server had answered. `at`: the address that is opened.
async function hung({ page, small = () => new Promise(() => {}), spoil = () => {}, answered = null, at = '/' }) {
  const clock = { now: 0, timers: new Map(), n: 0 };
  const caches = fakeCaches();
  await started({ caches });
  spoil(caches);
  const listeners = {}, asked = [];
  const later = (fn, ms) => { clock.timers.set(++clock.n, { at: clock.now + ms, fn }); return clock.n; };
  // The browser's own hash comes from another thread, and the clock turned by hand could run past it.
  const subtle = { digest: async (_, body) => new Uint8Array(createHash('sha256').update(new Uint8Array(body)).digest()).buffer };
  const self = { location: { origin: ORIGIN }, crypto: { subtle }, addEventListener: (type, fn) => { listeners[type] = fn; } };
  const fetch = (what, opts) => { const path = new URL(what.url ?? what, ORIGIN).pathname; asked.push([path, clock.now, opts]); return path === '/build.json' ? small(clock, later, opts) : page(clock, later); };
  const signals = { timeout: ms => { const c = new AbortController(); later(() => c.abort(), ms); return c.signal; } };
  class ClockDate extends Date { static now() { return 1e12 + clock.now; } }
  vm.runInNewContext(SW, { self, caches, fetch, URL, Response, AbortSignal: signals, Uint8Array, Array, Promise, String, Number, JSON, Object, Error, Date: ClockDate, setTimeout: later, clearTimeout: t => clock.timers.delete(t) });
  const out = { asked, clock, res: undefined, at: null };
  out.noted = 0;
  out.tell = (data, ports = [{ postMessage: m => { assert.equal(m, 'noted'); out.noted++; } }]) => listeners.message({ data, ports });
  out.open = where => { out.res = undefined; listeners.fetch({ request: { method: 'GET', mode: 'navigate', url: `${ORIGIN}${where}` }, waitUntil: () => {}, respondWith: p => p.then(r => r, e => e).then(r => { out.res = r; out.at = clock.now; }) }); };
  if (answered !== null) { out.tell({ type: 'server-answered' }); clock.now = answered; }
  out.open(at);
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
  out.until = async ms => {
    for (;;) {
      await settle();
      const next = [...clock.timers].filter(([, t]) => t.at <= ms).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      clock.timers.delete(next[0]); clock.now = Math.max(clock.now, next[1].at); next[1].fn();
    }
    clock.now = ms;
    return out;
  };
  return out;
}
const SERVED = body => new Response(body, { headers: { 'Content-Security-Policy': POLICY } });
const never = () => new Promise(() => {});
const after = (ms, give) => (clock, later) => new Promise((ok, no) => later(() => { try { ok(give()); } catch (e) { no(e); } }, ms));

test('a Mac that never answers: the screen comes after eight seconds, the kept copy\'s wait beside it', async () => {
  const h = await hung({ page: never });
  await h.until(7_999);
  assert.equal(h.res, undefined, 'not before');
  await h.until(11_000);
  await isScreen(h.res);
  assert.ok(h.at >= 8_000 && h.at <= 9_000, `${h.at}`); // the last second only where the small file's end is late, as in this fake
  assert.deepEqual(h.asked.map(a => a.slice(0, 2)), [['/', 0], ['/build.json', 3_000]]);
  const { cache, credentials } = h.asked[1][2];
  assert.deepEqual([cache, credentials], ['no-store', 'omit']);
});

test('the opening right after the server answered is waited for a minute, well inside WebKit\'s 70 s: a slow line never goes from the screen to the screen', async () => {
  for (const answered of [0, 9_999]) {
    const h = await hung({ page: never, answered });
    await h.until(answered + 59_999);
    assert.equal(h.res, undefined, 'not before');
    await h.until(answered + 70_000);
    await isScreen(h.res);
    assert.ok(h.at - answered >= 60_000 && h.at - answered + 3_000 <= 65_000, `${h.at}`);
    // For that one opening only.
    h.open('/');
    await h.until(answered + 79_000);
    await isScreen(h.res);
  }
  // The page hears that it was noted, and waits for that before it loads.
  const told = await hung({ page: never, answered: 0 });
  assert.equal(told.noted, 1);
  assert.doesNotThrow(() => told.tell({ type: 'server-answered' }, []));
  // The one opening uses it up, also when it is over at once.
  let n = 0;
  const two = await hung({ page: (clock, later) => (n++ === 0 ? Promise.resolve(SERVED(APP)) : never(clock, later)), answered: 0 });
  await two.until(0);
  assert.equal(await two.res.text(), APP);
  two.open('/');
  await two.until(9_000);
  await isScreen(two.res);
  // A slow page comes whole, after far longer than eight seconds.
  const slow = await hung({ page: after(40_000, () => SERVED(APP)), answered: 0 });
  await slow.until(40_000);
  assert.equal(await slow.res.text(), APP);
  // Long ago, or something else said: an opening like any other.
  const old = await hung({ page: never, answered: 10_000 });
  await old.until(19_000);
  await isScreen(old.res);
  for (const data of [null, undefined, 'server-answered', {}, { type: 'other' }]) {
    const h = await hung({ page: never, at: '/api' });
    h.tell(data);
    assert.equal(h.noted, 0);
    h.open('/');
    await h.until(9_000);
    await isScreen(h.res);
  }
});

test('a slow page is waited for: whenever the server answers anything of its own, or the page comes meanwhile', async () => {
  // The small file came, and the page only long after.
  for (const small of [() => Promise.resolve(SERVED('{}')), after(4_900, () => SERVED('{}')), () => Promise.resolve(new Response('no', { status: 404, headers: { 'Content-Security-Policy': POLICY } }))]) {
    const h = await hung({ page: after(200_000, () => SERVED(APP)), small });
    await h.until(199_000);
    assert.equal(h.res, undefined, 'still waited for');
    await h.until(201_000);
    assert.equal(await h.res.text(), APP);
  }
  // The page came first, before the small file was asked for or beside it: also on a phone whose first word to the
  // Mac was lost, which WireGuard says again after 5 to 5.33 s.
  for (const [ms, asks] of [[2_900, 1], [5_400, 2], [7_900, 2]]) {
    const h = await hung({ page: after(ms, () => SERVED(APP)) });
    await h.until(ms);
    assert.equal(await h.res.text(), APP);
    await h.until(300_000);
    assert.equal(h.asked.length, asks);
  }
});

test('an alert\'s address gets the screen at once, with the server up, down or hanging, and asks for nothing', async () => {
  for (const at of ['/#down/off', '/#down/page', '/#down/zzz', '/#down/', '/#down/%3Cb%3E']) {
    const h = await hung({ page: never, at });
    await h.until(0);
    await isScreen(h.res);
    assert.deepEqual([h.at, h.asked], [0, []], at);
  }
  const w = await started();
  await isScreen(await w.open('/#down/login'));
  // Any other address is an opening like any other, and so is this one where no whole screen is kept.
  for (const at of ['/#downtown', '/#chat', '/?x=1', '/down/off', '/x/#down/off']) assert.equal(await (await w.open(at)).text(), APP, at);
  const bare = await hung({ page: () => Promise.resolve(SERVED(APP)), at: '/#down/off', spoil: c => { for (const m of c.all.values()) m.delete('/offline.js'); } });
  await bare.until(0);
  assert.equal(await bare.res.text(), APP);
  // It uses up nothing of what the page said: the opening after it is still waited for.
  const then = await hung({ page: never, answered: 0, at: '/#down/off' });
  await then.until(0);
  then.open('/');
  await then.until(50_000);
  assert.equal(then.res, undefined);
});

test('once its first line is there a page has no limit: a body that takes minutes comes whole', async () => {
  let more;
  const h = await hung({ page: () => Promise.resolve(SERVED(new ReadableStream({ start: c => { more = c; } }))) });
  await h.until(300_000);
  more.enqueue(new TextEncoder().encode(APP)); more.close();
  assert.equal(await h.res.text(), APP);
  assert.equal(h.asked.length, 1);
});

test('a small file that fails, or the proxy\'s bare 502 for it, is no answer of the server\'s', async () => {
  for (const small of [() => Promise.reject(new TypeError('Load failed')), () => Promise.resolve(new Response(null, { status: 502 }))]) {
    const h = await hung({ page: never, small });
    await h.until(8_000);
    await isScreen(h.res);
  }
});

test('a page that fails while it is waited for gets the screen at once, and one that comes after the screen is let go', async () => {
  const h = await hung({ page: after(4_000, () => { throw new TypeError('Load failed'); }) });
  await h.until(4_000);
  await isScreen(h.res);
  let let_go = 0;
  const l = await hung({ page: after(90_000, () => SERVED(new ReadableStream({ cancel: () => { let_go++; } }))) });
  await l.until(100_000);
  await isScreen(l.res);
  assert.equal(let_go, 1);
});

test('nobody there and no whole screen kept: the page is waited for as long as the browser will', async () => {
  const h = await hung({ page: after(80_000, () => SERVED(APP)), spoil: c => { for (const m of c.all.values()) m.delete('/offline.js'); } });
  await h.until(79_000);
  assert.equal(h.res, undefined);
  await h.until(81_000);
  assert.equal(await h.res.text(), APP);
});

test('the phone slept while a page was opening: the server still has its whole time to answer after that', async () => {
  // Every timer is due at once when it wakes, five minutes on; the server is up and answers in a second.
  const h = await hung({ page: never, small: after(1_000, () => SERVED('{}')) });
  h.clock.now = 300_000;
  await h.until(300_000);
  assert.equal(h.asked[1][1], 300_000);
  await h.until(400_000);
  assert.equal(h.res, undefined, 'nobody said it isn\'t answering');
});

test('no preload: WebKit once answered it with an empty page in the home-screen app (bug 236483)', () => {
  assert.doesNotMatch(SW, /navigationPreload|preloadResponse|addRoutes/);
});

// ---- the screen ----

const HTML = FILES['/offline.html'];

test('the screen\'s words, the run sheet\'s one address, and nothing about where this runs', () => {
  assert.match(HTML, /<html lang="en">/);
  assert.match(HTML, /<h1>JarvisOS isn't answering\.<\/h1>\s*<p>It may be updating, or the connection is slow\. Trying again\.<\/p>/);
  const [before, later] = HTML.split('<template id="help-words">');
  assert.doesNotMatch(before, /Check that Tailscale|claude\.ai/, 'only after a minute');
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
  assert.doesNotMatch(FILES['/offline.js'], /innerHTML|insertAdjacentHTML|eval\(|Function\(|sessionStorage|setItem|removeItem|caches|indexedDB/);
  // One thing is read from the device and nothing is written: a fire drill's two times.
  assert.deepEqual(FILES['/offline.js'].match(/\b\w*Storage\b[.\w]*\([^)]*\)/g), [`localStorage.getItem('${DRILL_KEY}')`]);
});

const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test('light and dark: every pair of colours reads (4.5 to 1 or more)', () => {
  const [light, dark] = FILES['/offline.css'].split('@media (prefers-color-scheme: dark)').map(part => Object.fromEntries([...part.matchAll(/--([a-z-]+): (#[0-9A-F]{6})/g)].map(m => [m[1], m[2]])));
  for (const c of [light, dark]) {
    for (const [ink, on] of [['ink', 'bg'], ['heading', 'bg'], ['sub', 'bg'], ['button-ink', 'button']]) assert.ok(contrast(c[ink], c[on]) >= 4.5, `${ink} on ${on}: ${contrast(c[ink], c[on]).toFixed(2)}`);
  }
});

// offline.js with a clock moved by hand. `answer` is what each request gives. `reloaded`: how
// the browser says this page was loaded ('entry', the older 'number', or false). `part` is
// what becomes of each style or script it adds: 'load', 'error', or null for nothing yet.
// `kept`: what the device's storage holds under the fire drill's key (undefined: a browser
// with no storage at all); `s.drill` is what stands in the drill's place, `s.until` its time.
function screen({ path = '/', hash = '#chat', hidden = false, reloaded = false, part = () => 'load', answer = () => { throw new TypeError('Load failed'); }, kept, notes = true } = {}) {
  const s = { now: 1e12, tries: [], timers: new Map(), went: [], help: 0, answer, part, on: {}, body: ['main', 'template'], head: ['/offline.css'], added: [], drill: [], until: null, classes: new Set(), read: [], hash, says: null, told: [] };
  let id = 0;
  // Just enough of a page: an element is what it was made from, and where it sits.
  const node = (tag, attrs) => ({ tag, ...attrs, heard: {}, addEventListener(type, fn) { this.heard[type] = fn; }, getAttribute(n) { return this[n]; }, remove() { for (const at of [s.head, s.body]) { const i = at.indexOf(this); if (i >= 0) at.splice(i, 1); } } });
  const settleNode = el => { const says = el.tag === 'script' || el.rel === 'stylesheet' ? s.part(el) : null; if (says) Promise.resolve().then(() => el.heard[says]?.({})); };
  const into = at => (...els) => { for (const el of els) { at.push(el); s.added.push(el.src ?? el.href ?? el.id); settleNode(el); } };
  const attrsOf = t => Object.fromEntries([...t.matchAll(/([a-z-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
  class DOMParser {
    parseFromString(html, type) {
      assert.equal(type, 'text/html');
      const script = html.match(/<script type="module"[^>]*\ssrc="[^>]*>/)?.[0];
      return {
        querySelector: q => { assert.equal(q, 'script[type="module"][src]'); return script ? node('script', attrsOf(script)) : null; },
        querySelectorAll: q => { assert.equal(q, 'link'); return [...html.matchAll(/<link[^>]*>/g)].map(m => node('link', attrsOf(m[0]))); },
        getElementById: n => (html.includes(`id="${n}"`) ? node('div', { id: n }) : null)
      };
    }
  }
  const performance = { getEntriesByType: t => (reloaded === 'number' ? [] : [{ type: t === 'navigation' && reloaded ? 'reload' : 'navigate' }]), navigation: { type: reloaded === 'number' ? 1 : 0 } };
  const on = where => (type, fn) => { (s.on[`${where}:${type}`] ??= []).push(fn); };
  const document = {
    visibilityState: hidden ? 'hidden' : 'visible',
    addEventListener: on('document'),
    head: { append: into(s.head) }, body: { append: into(s.body) },
    createElement: tag => node(tag, {}),
    importNode: (el, deep) => { assert.equal(deep, true); return el; },
    querySelectorAll: q => {
      assert.equal(q, 'body > main, body > template, link[href="/offline.css"]');
      return [['main', s.body], ['template', s.body], ['/offline.css', s.head]].map(([what, at]) => ({ remove: () => { at.splice(at.indexOf(what), 1); } }));
    },
    querySelector: q => { assert.equal(q, 'main'); return s.body.includes('main') ? { classList: { add: c => s.classes.add(c), remove: c => s.classes.delete(c) } } : null; },
    getElementById: name => (name === 'help' ? { get childElementCount() { return s.help; }, append: () => { s.help++; } }
      : name === 'words' ? (s.body.includes('main') ? { replaceChildren: what => { s.says = what; } } : null)
      : name.startsWith('down-') ? (HTML.includes(`<template id="${name}">`) ? { content: { cloneNode: deep => { assert.equal(deep, true); return name; } } } : null)
      : name === 'drill' ? (s.body.includes('main') ? { append: el => { s.drill.push(el); }, replaceChildren: () => { s.drill.length = 0; } } : null)
        : name === 'drill-words' ? { content: { cloneNode: deep => { assert.equal(deep, true); return { querySelector: q => { assert.equal(q, '.until'); s.until = { textContent: '' }; return s.until; } }; } } }
          : { content: { cloneNode: () => ({}) } })
  };
  const location = { pathname: path, get hash() { return s.hash; }, get href() { return `${ORIGIN}${path}?x=1${s.hash}`; }, reload: () => s.went.push('reload'), replace: to => { s.went.push(to); if (to.startsWith('#')) { s.hash = to; for (const fn of s.on['window:hashchange'] ?? []) fn({}); } } };
  const window = { location, addEventListener: on('window') };
  if (kept !== undefined) window.localStorage = { getItem: key => { s.read.push(key); return typeof kept === 'function' ? kept() : kept; } };
  class FakeDate extends Date { static now() { return s.now; } }
  const signals = { timeout: ms => { const c = new AbortController(); s.timers.set(++id, { at: s.now + ms, fn: () => c.abort() }); return c.signal; } };
  const fetch = (url, opts) => { s.tries.push([url, opts.cache, s.now, opts.signal]); return new Promise((ok, no) => { opts.signal.addEventListener('abort', () => no(new Error('aborted'))); Promise.resolve().then(() => s.answer(url)).then(r => { if (r) ok(r); }, no); }); };
  vm.runInNewContext(FILES['/offline.js'], {
    document, window, fetch, performance, DOMParser, AbortController, AbortSignal: signals, Date: FakeDate, Promise,
    navigator: { serviceWorker: { addEventListener: on('worker'), controller: notes === null ? null : { postMessage: (m, [port]) => { s.told.push([m.type, s.went.length]); if (notes === 'throws') throw new Error('DataCloneError'); if (notes) Promise.resolve().then(() => port.other.onmessage?.({ data: 'noted' })); } } } },
    MessageChannel: class { constructor() { this.port1 = {}; this.port2 = { other: this.port1 }; } },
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
  s.view = to => { document.visibilityState = to; }; // without a word of it
  s.show = async yes => { document.visibilityState = yes ? 'visible' : 'hidden'; await s.say('document', 'visibilitychange'); };
  return s;
}
const ours = (status = 200) => new Response('{}', { status, headers: { 'Content-Security-Policy': POLICY } });

test('it tries at once and every five seconds, and every fifteen after a minute, when the help comes, once', async () => {
  const s = screen();
  await s.pass(59_000);
  assert.deepEqual(s.tries.map(t => (t[2] - 1e12) / 1000), [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
  assert.deepEqual(s.tries[0].slice(0, 2), ['/build.json', 'no-store']);
  assert.equal(s.help, 0);
  await s.pass(1_000);
  assert.equal(s.help, 1, 'at a minute');
  await s.pass(60_000);
  assert.deepEqual(s.tries.slice(12).map(t => (t[2] - 1e12) / 1000), [60, 75, 90, 105, 120]);
  assert.equal(s.help, 1);
  assert.deepEqual(s.went, []);
});

test('once the server itself answers, the same address opens, once; the proxy\'s 502 and a build being written are not it', async () => {
  for (const status of [200, 401, 500, 502, 503]) {
    const s = screen({ answer: () => ours(status) });
    await s.pass(120_000);
    assert.deepEqual([s.went, s.tries.length], [['reload'], 1], String(status));
    assert.deepEqual(s.told, [['server-answered', 0]], 'the worker is told first, so it waits for that load');
  }
  for (const answer of [() => new Response(null, { status: 502 }), () => new Response('', { status: 503 }), () => ours(404)]) {
    const s = screen({ answer });
    await s.pass(29_000);
    assert.deepEqual([s.went, s.tries.length, s.told], [[], 6, []]);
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

test('a server that never answers: each question has thirty seconds, the next goes out beside it, and out of view none is left', async () => {
  const s = screen({ answer: () => null });
  await s.pass(29_000);
  assert.equal(s.tries.length, 6);
  const under = () => s.tries.filter(t => !t[3].aborted).length;
  assert.equal(under(), 6);
  await s.pass(30_000);
  assert.deepEqual([s.tries.length, under()], [12, 6], 'never more than six at a time');
  assert.equal(s.help, 0);
  await s.pass(1_000);
  assert.equal(s.help, 1);
  await s.pass(60_000);
  assert.equal(under(), 2);
  // Hidden meanwhile, and shown again: what was under way is over, and asked anew.
  await s.show(false);
  assert.deepEqual([under(), s.timers.size], [0, 1], 'nothing asked out of view, and the time still runs');
  await s.show(true);
  await s.show(true);
  assert.deepEqual([under(), s.timers.size], [1, 2], 'one question\'s limit, and the next one');
  assert.deepEqual(s.went, []);
});

test('the browser never says that the screen is back in view: the next question goes out by itself all the same', async () => {
  for (const reloaded of [false, 'entry']) {
    const s = screen({ reloaded });
    await s.pass(1_000);
    await s.show(false);
    const n = s.tries.length;
    await s.pass(30_000);
    assert.equal(s.tries.length, n, 'out of view nothing is asked');
    s.view('visible');
    s.answer = serving;
    await s.pass(5_000);
    assert.equal(s.tries.length > n, true);
    if (reloaded) isRunning(s); else assert.deepEqual(s.went, ['reload']);
  }
  // Nor when it went out of view while JarvisOS was starting here, and that failed.
  let give;
  const s = screen({ reloaded: 'entry', answer: url => (url === '/build.json' ? ours() : new Promise(ok => { give = ok; })) });
  await s.pass(1_000);
  await s.show(false);
  give(page('', 500));
  await s.pass(20_000);
  s.view('visible');
  s.answer = serving;
  await s.pass(5_000);
  isRunning(s);
});

test('a line so slow that an answer takes 28 s: the first question\'s answer opens JarvisOS, and the others are ended', async () => {
  let give = null;
  const s = screen({ answer: () => (give === null ? new Promise(ok => { give = ok; }) : null) });
  await s.pass(28_000);
  assert.equal(s.tries.length, 6);
  give(ours());
  await s.pass(0);
  assert.deepEqual(s.went, ['reload']);
  assert.equal(s.tries.slice(1).every(t => t[3].aborted), true);
  await s.pass(300_000);
  assert.deepEqual([s.went, s.tries.length, s.timers.size], [['reload'], 6, 0], 'and nothing starts that load over');
  // Two answers in one moment are one.
  const both = [];
  const t = screen({ answer: () => new Promise(ok => { both.push(ok); }) });
  await t.pass(5_000);
  for (const ok of both) ok(ours());
  await t.pass(60_000);
  assert.deepEqual(t.went, ['reload']);
});

test('it loads once the worker has noted that the server answered, or after a second without a word, and nothing starts again meanwhile', async () => {
  const s = screen({ answer: () => ours(), notes: false });
  await s.pass(999);
  assert.deepEqual([s.went, s.told.length], [[], 1]);
  await s.show(false); await s.show(true); await s.say('window', 'online');
  assert.equal(s.tries.length, 1, 'no second question beside it');
  await s.pass(1);
  assert.deepEqual([s.went, s.timers.size], [['reload'], 0]);
  // With its receipt, at once; and where no worker is this page's, too.
  // And where the word can't be given at all.
  for (const notes of [true, null, 'throws']) {
    const t = screen({ answer: () => ours(), notes });
    await t.pass(0);
    assert.deepEqual([t.went, t.timers.size], [['reload'], 0], String(notes));
  }
  // That load came to nothing, and he comes back to the screen: it asks again.
  await s.show(false); await s.show(true);
  assert.equal(s.tries.length, 2);
});

// ---- what an alert said is wrong (docs/readme/when-jarvisos-is-down.md) ----

// The mini may be back long since, and the phone's own Tailscale be off.
const SAID = 'That is what the alert said. If the Mac looks fine, check that Tailscale is on.';
const DOWN = {
  off: ['The Mac mini is off or has no network.', 'Check its power and the Wi-Fi.', 'Until it is back, nothing reaches Jarvis: not the Claude app, not Termius.', SAID],
  unlock: ['The Mac mini is waiting for your password.', 'It has restarted. Type the password at its keyboard.', 'Until then, nothing reaches Jarvis: not the Claude app, not Termius.', SAID],
  login: ['The Mac mini is waiting for you to log in.', 'Log in at its keyboard. Jarvis starts after that.', 'Until then, nothing reaches Jarvis: not the Claude app, not Termius.', SAID],
  page: ["JarvisOS isn't answering, but the Mac mini is on.", 'Open the Claude app and tell Jarvis.', 'Jarvis should still answer there. Termius works too, if Tailscale is on.'],
  other: ['Something is wrong with the Mac mini or JarvisOS.', 'Check that the Mac mini is on and logged in.', 'If it is, Jarvis should still answer in the Claude app. Termius works too, if Tailscale is on.']
};

test('each kind of alert has its lines, word for word, and only where Jarvis can be reached do they say so', () => {
  const found = Object.fromEntries([...HTML.matchAll(/<template id="down-([a-z]+)">\s*<h1>([^<]+)<\/h1>\s*<p>([^<]+)<\/p>\s*<p class="quiet">([^<]+)<\/p>\s*(?:<p class="quiet">([^<]+)<\/p>\s*)?<\/template>/g)].map(m => [m[1], m.slice(2).filter(Boolean)]));
  assert.deepEqual(found, DOWN);
  assert.equal(HTML.match(/<template id="down-/g).length, 5);
  // Written down for who sends the alerts, in the same words.
  const doc = readFileSync(new URL('../../docs/readme/when-jarvisos-is-down.md', import.meta.url), 'utf8');
  for (const [kind, lines] of Object.entries(DOWN)) {
    if (kind !== 'other') assert.ok(doc.includes(`\`/#down/${kind}\``), kind);
    for (const line of lines) assert.ok(doc.includes(line), line);
  }
  assert.match(HTML, /<\/div>\s*<p class="quiet">JarvisOS opens by itself when it's back\.<\/p>\s*<div id="drill"/, 'under each of them');
});

test('the address picks the words from a fixed list; any other word gets the general ones, and nothing of it is shown', async () => {
  for (const kind of ['off', 'unlock', 'login', 'page']) assert.equal(screen({ hash: `#down/${kind}` }).says, `down-${kind}`);
  for (const bad of ['', 'zzz', 'other', 'off/', 'off?x', 'OFF', 'off%20', 'toString', 'constructor', '<b>x</b>', '../help-words']) assert.equal(screen({ hash: `#down/${bad}` }).says, 'down-other', bad);
  for (const plain of ['', '#chat', '#down', '#downoff', '#overview']) assert.equal(screen({ hash: plain }).says, null, plain);
  assert.doesNotMatch(FILES['/offline.js'], /textContent = (?!new Date)/, 'the one text it sets is a time');
});

test('from an alert\'s address JarvisOS opens at its own, as soon as the server answers', async () => {
  for (const reloaded of [false, 'entry']) {
    const s = screen({ hash: '#down/off', reloaded, answer: () => ours() });
    await s.pass(0);
    assert.deepEqual([s.went, s.told, s.tries.length], [['/'], [['server-answered', 0]], 1]);
    await s.pass(60_000);
    assert.deepEqual(s.went, ['/']);
  }
  const s = screen({ hash: '#down/page' });
  await s.pass(20_000);
  assert.deepEqual(s.went, []);
  s.answer = () => ours();
  await s.pass(5_000);
  assert.deepEqual(s.went, ['/']);
});

test('every other notification tapped while the screen is open goes to the address the page itself would take', async () => {
  const mark = '0123456789abcdef';
  const ats = ['#overview', '#board/abcd1234', '#board/0a1b2c3d-4e5f', '#chat/12/m_abc123def', '#down/off', '#chat', '#board', '#board/short', '#board/ABCD1234', '#overview\n', '#chat/12/m_abc', '#chat/x/m_abc123def', 'https://other.example/#overview', '/#overview', '', undefined, null, 7];
  const kinds = [['open-bell', 'at', bellHash, ats], ['open-message', 'at', messageHash, ats], ['open-down', 'at', downHash, ats],
    ['open-check', 'ref', checkHash, [mark, '0123456789ABCDEF', `${mark}0`, '../x', undefined, null]], ['open-reminder', 'ref', reminderHash, [mark, `${mark}0`, undefined]]];
  for (const [type, key, own, values] of kinds) {
    let taken = 0;
    for (const v of values) {
      const s = screen();
      await s.say('worker', 'message', { data: { type, [key]: v } });
      assert.deepEqual(s.went, own(v) === null ? [] : [own(v)], `${type} ${v}`);
      taken += s.went.length;
    }
    assert.ok(taken > 0, type);
  }
  // Each type the page knows is one the screen knows.
  const typesIn = text => [...new Set([...text.matchAll(/'(open-[a-z]+)'/g)].map(m => m[1]))].sort();
  assert.deepEqual(typesIn(FILES['/offline.js']), typesIn(readFileSync(new URL('../src/orbit/pushApi.js', import.meta.url), 'utf8')));
});

test('an alert tapped while the screen is open says its words there; another tap leaves them, and is where JarvisOS opens', async () => {
  const s = screen();
  assert.equal(s.says, null);
  await s.say('worker', 'message', { data: { type: 'open-down', at: '#down/off' } });
  assert.equal(s.says, 'down-off');
  await s.say('worker', 'message', { data: { type: 'open-down', at: '#down/unlock' } });
  assert.equal(s.says, 'down-unlock');
  for (const at of ['#chat', '/x', '#down/', '#down/a b', '#down/OFF', 'https://other.example/#down/off', undefined]) await s.say('worker', 'message', { data: { type: 'open-down', at } });
  assert.deepEqual(s.went, ['#down/off', '#down/unlock']);
  await s.say('worker', 'message', { data: { type: 'open-chat' } });
  assert.equal(s.says, 'down-unlock');
  s.answer = () => ours();
  await s.pass(5_000);
  assert.deepEqual(s.went.slice(2), ['#chat', 'reload']);
  // Once JarvisOS runs in this page, such an address is its own business.
  const t = screen({ reloaded: 'entry', answer: serving });
  await t.pass(0);
  isRunning(t);
  t.hash = '#down/off';
  await t.say('window', 'hashchange');
  assert.equal(t.says, null);
});

test('a notification tapped while the screen is open: its tab opens once JarvisOS is back, as on the page', async () => {
  const s = screen();
  await s.say('worker', 'message', { data: { type: 'open-chat' } });
  await s.say('worker', 'message', { data: { type: 'open-feed' } });
  await s.say('worker', 'message', { data: { type: 'other' } });
  await s.say('worker', 'message', {});
  assert.deepEqual(s.went, ['#chat', '#feed']);
  // A reminder's goes to its item, by its mark only, and the question of the day's to its card.
  for (const ref of ['0123456789abcdef', '../x', '0123456789ABCDEF', '0123456789abcdef0', undefined]) await s.say('worker', 'message', { data: { type: 'open-reminder', ref } });
  await s.say('worker', 'message', { data: { type: 'open-question' } });
  assert.deepEqual(s.went.slice(2), [reminderHash('0123456789abcdef'), '#question']);
  // An alert's goes to its post, or to the Feed for any other shape of address.
  const post = '#feed/post/0123456789abcdef';
  for (const at of [post, `${post}-2`, `${post}-0`, `${post}x`, `https://evil.example/${post}`, '#chat', undefined]) await s.say('worker', 'message', { data: { type: 'open-feed', at } });
  assert.deepEqual(s.went.slice(4), [post, `${post}-2`, '#feed', '#feed', '#feed', '#feed', '#feed']);
  const map = /\{ 'open-chat': '#chat', 'open-feed': '#feed' \}\[e\.data\?\.type\]/;
  assert.match(readFileSync(new URL('../src/orbit/pushApi.js', import.meta.url), 'utf8'), map);
  assert.match(FILES['/offline.js'], map);
});

// ---- loaded by a reload, and still the screen: JarvisOS starts right here ----

const page = (text = BUILT, status = 200) => new Response(text, { status, headers: { 'Content-Security-Policy': POLICY, 'Content-Type': 'text/html' } });
// The server is up for this page: the small file, and the app's page at any other address.
const serving = url => (url === '/build.json' ? ours() : page());
const isRunning = s => { assert.deepEqual(s.body.map(e => e.id ?? e), ['root']); assert.ok(!s.head.includes('/offline.css')); assert.deepEqual(s.went, [], 'and it went nowhere'); };
const isWaiting = s => { assert.deepEqual(s.body, ['main', 'template']); assert.deepEqual(s.head, ['/offline.css']); assert.deepEqual(s.went, []); };

test('the worker\'s own requests always fail while the server is up: one reload, then JarvisOS, never a loop', async () => {
  const w = await started();
  Object.assign(w, { cut: true, app: BUILT });
  let reloaded = false;
  let reloads = 0;
  for (;;) {
    await isScreen(await w.open('/#chat'));
    const s = screen({ reloaded, answer: serving });
    await s.pass(5_000);
    if (s.went.length === 0) { isRunning(s); break; }
    assert.deepEqual(s.went, ['reload']);
    assert.ok(++reloads < 5, 'round and round');
    reloaded = 'entry';
  }
  assert.equal(reloads, 1);
});

test('it starts JarvisOS at the same address: the page asked for afresh, then its style, then its script, and only then does the screen go', async () => {
  for (const reloaded of ['entry', 'number']) {
    const s = screen({ reloaded, answer: serving, part: () => null });
    await s.pass(5_000);
    assert.deepEqual(s.tries.map(t => t.slice(0, 2)), [['/build.json', 'no-store'], [`${ORIGIN}/?x=1#chat`, 'no-store']]);
    assert.deepEqual(s.added, ['/manifest.webmanifest', '/apple-touch-icon.png', '/assets/index-abc.css', 'root'], 'no script before the style is in');
    assert.ok(s.body.includes('main'), 'the screen still up');
    s.head.at(-1).heard.load();
    await s.pass(0);
    assert.equal(s.added.at(-1), '/assets/index-abc.js');
    assert.ok(s.body.includes('main'));
    // Whatever happens meanwhile, never a second start beside the first.
    await s.show(false); await s.show(true); await s.say('window', 'online');
    assert.equal(s.tries.length, 2);
    // Slow for a minute: the help comes, and it can still arrive.
    await s.pass(60_000);
    assert.equal(s.help, 1);
    s.head.at(-1).heard.load();
    await s.pass(0);
    isRunning(s);
    // From here on this script is silent: JarvisOS has its own.
    const n = s.tries.length;
    await s.show(false); await s.show(true); await s.say('window', 'online');
    await s.say('worker', 'message', { data: { type: 'open-chat' } });
    await s.pass(300_000);
    assert.equal(s.tries.length, n);
    assert.equal(s.timers.size, 0);
    isRunning(s);
  }
});

test('the server drops again while it starts: the screen stays, tries on, and the help comes at a minute', async () => {
  const drops = [
    { answer: url => { if (url === '/build.json') return ours(); throw new TypeError('Load failed'); } },
    { answer: url => (url === '/build.json' ? ours() : new Response(null, { status: 502 })) },
    { answer: url => (url === '/build.json' ? ours() : page('', 500)) },
    { answer: url => (url === '/build.json' ? ours() : new Response(BUILT)) }, // not this server's
    { answer: serving, part: el => (el.tag === 'script' ? 'load' : 'error') },
    { answer: serving, part: el => (el.tag === 'script' ? 'error' : 'load') }
  ];
  for (const [i, d] of drops.entries()) {
    const s = screen({ reloaded: 'entry', ...d });
    await s.pass(59_000);
    isWaiting(s);
    assert.equal(s.help, 0, String(i));
    assert.equal(s.tries.filter(t => t[0] === '/build.json').length, 12, `${i}: every five seconds`);
    await s.pass(60_000);
    isWaiting(s);
    assert.equal(s.help, 1, `${i}: the help`);
    Object.assign(s, { answer: serving, part: () => 'load' });
    await s.pass(15_000);
    isRunning(s);
  }
  // A page that never comes is given up after thirty seconds.
  const s = screen({ reloaded: 'entry', answer: url => (url === '/build.json' ? ours() : null) });
  await s.pass(36_000);
  assert.deepEqual(s.tries.map(t => (t[2] - 1e12) / 1000), [0, 0, 35, 35]);
  isWaiting(s);
});

test('a page of a shape it can\'t start: the screen and the help as ever, and after two minutes a real reload, never sooner', async () => {
  for (const html of ['<!doctype html><div id="root"></div>', BUILT.replace('id="root"', '')]) {
    const s = screen({ reloaded: 'entry', answer: url => (url === '/build.json' ? ours() : page(html)) });
    await s.pass(119_000);
    isWaiting(s);
    assert.equal(s.help, 1);
    await s.pass(46_000);
    assert.deepEqual([s.went, s.timers.size], [['reload'], 0], 'once: the page it brings has a clock of its own');
  }
  // Only for that: a server that sends no page at all is waited for where he is.
  for (const answer of [url => (url === '/build.json' ? ours() : page('', 500)), url => { if (url === '/build.json') return ours(); throw new TypeError('Load failed'); }]) {
    const s = screen({ reloaded: 'entry', answer });
    await s.pass(600_000);
    isWaiting(s);
  }
});

test('a style or a script that never comes: a real reload after two minutes, only while the server answers, and never over JarvisOS', async () => {
  for (const hangs of ['link', 'script']) {
    const s = screen({ reloaded: 'entry', answer: serving, part: el => (el.tag === hangs ? null : 'load') });
    await s.pass(119_000);
    assert.deepEqual([s.went, s.help], [[], 1], hangs);
    // The Mac asleep: nothing to load, so the screen stays and asks on.
    s.answer = () => { throw new TypeError('Load failed'); };
    await s.pass(60_000);
    assert.deepEqual(s.went, [], hangs);
    s.answer = serving;
    await s.pass(15_000);
    assert.deepEqual(s.went, ['reload'], hangs);
    assert.equal(s.added.filter(a => a.endsWith('.js')).length, hangs === 'script' ? 1 : 0, 'never a second one beside it');
  }
  // It comes in the very moment the server is asked: JarvisOS runs, and nothing reloads it.
  const s = screen({ reloaded: 'entry', answer: serving, part: el => (el.tag === 'script' ? null : 'load') });
  await s.pass(119_000);
  s.answer = () => null;
  await s.pass(1_000);
  s.head.at(-1).heard.load();
  await s.pass(300_000);
  isRunning(s);
  assert.equal(s.timers.size, 0);
});

test('a script that didn\'t come is asked for under a new address: the browser holds the first failure for good', async () => {
  let n = 0;
  const s = screen({ reloaded: 'entry', answer: serving, part: el => (el.tag === 'script' && ++n < 3 ? 'error' : 'load') });
  await s.pass(15_000);
  assert.deepEqual(s.added.filter(a => a.endsWith('.js') || a.includes('?')), ['/assets/index-abc.js', '/assets/index-abc.js?try=1', '/assets/index-abc.js?try=2']);
  isRunning(s);
});

test('up, down and up again: after the one reload it waits where it is, and the screen\'s own address still opens the app', async () => {
  const s = screen({ reloaded: 'entry' });
  await s.pass(30_000);
  isWaiting(s);
  s.answer = serving;
  await s.pass(5_000);
  isRunning(s);
  const own = screen({ path: '/offline.html', reloaded: 'entry', answer: serving });
  await own.pass(5_000);
  assert.deepEqual(own.went, ['/']);
});

test('what starting here needs of the app\'s page (index.html): one script, one root, and nothing in its head that the screen lacks', () => {
  const app = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(app, /<body>\s*<div id="root"><\/div>\s*<script type="module" src="\/src\/orbit\/main\.jsx"><\/script>\s*<\/body>/, 'changed: see startHere in public/offline.js');
  const metas = html => [...html.matchAll(/<meta[^>]*>/g)].map(m => m[0]);
  assert.deepEqual(metas(HTML), metas(app));
  assert.equal(HTML.match(/<html[^>]*>/)[0], app.match(/<html[^>]*>/)[0]);
  assert.match(HTML, /<main>[\s\S]*<template id="help-words">/, 'what it takes away');
  const src = new URL('../src/', import.meta.url);
  for (const f of readdirSync(src, { recursive: true }).filter(n => /\.jsx?$/.test(n))) assert.doesNotMatch(readFileSync(new URL(f, src), 'utf8'), /\bimport\(/, `${f}: a second file of the app would break the ?try= address in startHere`);
});

// ---- a fire drill under way (NEXT.md §191) ----

const AT = 1e12; // the screen's clock at its start
const drillAt = (from, len = 8 * 60_000) => localText({ id: '0123456789abcdef', darkAt: AT + from, until: AT + from + len });

test('a fire drill under way: the screen says what to do until its time, and the help waits', async () => {
  const s = screen({ kept: drillAt(-30_000) });
  assert.deepEqual(s.read, [DRILL_KEY], 'read once, under the page\'s own key');
  assert.equal(s.drill.length, 1);
  assert.equal(s.until.textContent, new Date(AT + 450_000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  assert.deepEqual([...s.classes], ['drill']);
  // The retries go on as ever, and "check Tailscale" does not come up over a drill.
  await s.pass(120_000);
  assert.deepEqual(s.tries.slice(0, 3).map(t => (t[2] - AT) / 1000), [0, 5, 10]);
  assert.equal(s.help, 0);
  assert.deepEqual(s.read, [DRILL_KEY]);
  // A minute after its end the words go, whether JarvisOS is back or not, and the help comes.
  await s.pass(450_000 - 120_000 + 59_000);
  assert.equal(s.drill.length, 1);
  await s.pass(1_000);
  assert.deepEqual([s.drill.length, [...s.classes]], [0, []]);
  await s.pass(15_000);
  assert.equal(s.help, 1);
});

test('a fire drill: the server back means the same address opens, as without one', async () => {
  const s = screen({ kept: drillAt(-60_000), answer: () => ours() });
  assert.equal(s.drill.length, 1);
  await s.pass(5_000);
  assert.deepEqual(s.went, ['reload']);
  // Started in this page (a reload that met the worker's screen again): the drill's place goes
  // with the screen, and its timer finds nothing and breaks nothing.
  const again = screen({ kept: drillAt(-60_000), reloaded: 'entry', answer: url => (url === '/build.json' ? ours() : new Response(BUILT, { headers: { 'Content-Security-Policy': POLICY } })) });
  await again.pass(5_000);
  assert.deepEqual(again.body.filter(x => typeof x === 'string'), []);
  await again.pass(10 * 60_000);
  assert.deepEqual(again.went, []);
});

test('nothing kept, something else kept, a drill that is over, too long or not yet near: the plain screen', async () => {
  const cases = {
    'no storage': undefined, 'nothing': null, 'empty': '', 'not JSON': '{', 'a word': '"drill"', 'a list': '[]', 'null': 'null',
    'over': drillAt(-9 * 60_000), 'just over': drillAt(-8 * 60_000), 'far ahead': drillAt(5 * 60_000),
    'too long': drillAt(-60_000, MAX_DARK_MS + 1), 'a day long': drillAt(-60_000, 24 * 3600_000), 'ends before it starts': drillAt(-60_000, -1),
    'times as words': JSON.stringify({ id: 'x', darkAt: String(AT - 1000), until: String(AT + 60_000) }), 'no times': JSON.stringify({ id: '0123456789abcdef' }),
    'storage that throws': () => { throw new Error('denied'); }
  };
  for (const [name, kept] of Object.entries(cases)) {
    const s = screen({ kept });
    assert.deepEqual([s.drill.length, [...s.classes], s.until], [0, [], null], name);
    // And the screen is whole: it tries, and the help comes at a minute.
    await s.pass(60_000);
    assert.equal(s.tries.length, 13, name);
    assert.equal(s.help, 1, name);
  }
  // In the minute before it goes dark (the page reloaded just then) the words are up already.
  assert.equal(screen({ kept: drillAt(59_000) }).drill.length, 1);
  assert.equal(screen({ kept: drillAt(61_000) }).drill.length, 0);
  // No kept time holds the words for longer than ten minutes and one more.
  const long = screen({ kept: drillAt(0, MAX_DARK_MS) });
  assert.equal(long.drill.length, 1);
  await long.pass(MAX_DARK_MS + 60_000);
  assert.equal(long.drill.length, 0);
});

test('the drill\'s words on the kept screen are the page\'s own three steps, and name no address', () => {
  const words = HTML.split('<template id="drill-words">')[1];
  assert.match(HTML, /<div id="drill" role="status"><\/div>\s*<div id="help" role="status"><\/div>/, 'there from the start, so VoiceOver says what is put in it');
  assert.deepEqual([...words.matchAll(/<li>([^<]+)<\/li>/g)].map(m => m[1]), [...STEPS]);
  assert.match(words, /<p class="drill-head">This is your fire drill\. JarvisOS is dark until <span class="until"><\/span> and comes back by itself\.<\/p>/);
  assert.match(words, /<p class="quiet">When it is back, JarvisOS asks what reached you\.<\/p>/);
  assert.doesNotMatch(words, /https?:|claude\.ai|<a\b/);
  assert.match(FILES['/offline.css'], /main\.drill #words p \{ display: none; \}/, '"It may be updating" is not said over a drill');
  assert.match(FILES['/offline.js'], /if \(drilling\) return;/);
});
