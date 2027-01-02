// An alert that the Mac or JarvisOS is down, tapped while the page is open (docs/readme/when-jarvisos-is-down.md):
// when the page loads itself again for the kept screen, and when it leaves everything as it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDown, ASK_MS } from '../src/lib/orbit/down.js';
import { downHash, isDownHash, parseRoute } from '../src/lib/orbit/page.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

function page({ hash = '#down/off', up = false, kept = true, unsent = false } = {}) {
  const p = { hash, unsent, did: [], asked: [], give: null };
  const answer = v => { if (v instanceof Error) throw v; return v; };
  p.down = createDown({
    hash: () => p.hash,
    clear: () => { p.did.push('clear'); p.hash = '#chat'; },
    answers: async ms => { p.asked.push(ms); if (up === 'wait') return new Promise(ok => { p.give = ok; }); return answer(up); },
    kept: async () => answer(kept),
    unsent: () => p.unsent,
    reload: () => p.did.push('reload')
  });
  return p;
}
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

test('the server leaves the question unanswered: the page loads again, which brings the kept screen, with its address still there', async () => {
  for (const up of [false, new Error('took too long')]) {
    const p = page({ up });
    await p.down.look();
    assert.deepEqual([p.did, p.hash, p.asked], [['reload'], '#down/off', [ASK_MS]]);
  }
  assert.equal(ASK_MS, 3_000);
});

test('the server answers, nothing is kept for a load to show, or something is unsent: the page stays, under the address from before', async () => {
  for (const how of [{ up: true }, { kept: false }, { kept: new Error('denied') }, { unsent: true }]) {
    const p = page(how);
    await p.down.look();
    assert.deepEqual([p.did, p.hash], [['clear'], '#chat'], JSON.stringify(how));
  }
  // He began to type while the server was asked.
  const p = page({ up: 'wait' });
  const looking = p.down.look();
  p.unsent = true;
  p.give(false);
  await looking;
  assert.deepEqual(p.did, ['clear']);
});

test('any other address asks nothing; one that changes meanwhile is left alone, and the same one twice is one question', async () => {
  for (const hash of ['', '#overview', '#down', '#chat']) {
    const p = page({ hash });
    await p.down.look();
    assert.deepEqual([p.asked, p.did], [[], []], hash);
  }
  const p = page({ up: 'wait' });
  const one = p.down.look();
  await p.down.look();
  assert.equal(p.asked.length, 1);
  p.hash = '#board';
  await p.down.look();
  p.give(false);
  await one;
  assert.deepEqual([p.did, p.hash], [[], '#board']);
  // Left and over, or answered: the same alert tapped again is a new question.
  p.hash = '#down/off';
  const again = p.down.look();
  assert.equal(p.asked.length, 2);
  p.give(true);
  await again;
  assert.deepEqual([p.did, p.hash], [['clear'], '#chat']);
  p.hash = '#down/off';
  p.down.look();
  assert.equal(p.asked.length, 3);
  // Another alert tapped meanwhile: the later one counts.
  const q = page({ up: 'wait' });
  const first = q.down.look();
  const giveFirst = q.give;
  q.hash = '#down/unlock';
  const second = q.down.look();
  giveFirst(false);
  await first;
  await settle();
  assert.deepEqual(q.did, []);
  q.give(false);
  await second;
  assert.deepEqual(q.did, ['reload']);
});

test('its address: a short word of small letters, which changes no tab', () => {
  for (const ok of ['#down/off', '#down/page', '#down/abcdefghijkl']) assert.equal(downHash(ok), ok);
  for (const bad of ['#down/', '#down', '#down/OFF', '#down/off/', '#down/off\n', '#down/a b', '#down/abcdefghijklm', 'https://other.example/#down/off', null, undefined, 7]) assert.equal(downHash(bad), null, String(bad));
  assert.deepEqual([isDownHash('#down/x'), isDownHash('#down'), isDownHash('#chat'), isDownHash(null)], [true, false, false, false]);
  assert.deepEqual(parseRoute('#down/off'), { tab: 'overview', item: null }, 'a page that opens there with the server up');
  assert.match(src('orbit/OrbitApp.jsx'), /const onChange = \(\) => \{ if \(!isDownHash\(window\.location\.hash\)\) setRoute\(parseRoute\(window\.location\.hash\)\); \};/);
  assert.match(src('orbit/pushApi.js'), /e\.data\?\.type === 'open-down' \? downHash\(e\.data\.at\)/);
});

// The browser as far as buildWatch.js and downWatch.js use it. Each test loads a fresh copy of the two.
function browser({ hash = '', worker = { postMessage: (_, [port]) => port.other.onmessage?.({ data: 'noted' }) }, build = 'mine' } = {}) {
  const b = { hash, asked: [], did: [], on: {} };
  const fetch = async what => { b.asked.push(what); return new Response(JSON.stringify({ build }), { headers: { 'Content-Type': 'application/json', 'Content-Security-Policy': 'x' } }); };
  const kept = new Map();
  globalThis.__BUILD_ID__ = 'mine';
  globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { other: this.port1 }; } }; // Node's own keeps the test open
  globalThis.fetch = fetch;
  globalThis.document = { visibilityState: 'visible', activeElement: null, addEventListener: () => {} };
  globalThis.window = {
    fetch, navigator: { serviceWorker: { controller: worker } }, addEventListener: (type, fn) => { b.on[type] = fn; },
    location: { get hash() { return b.hash; }, reload: () => b.did.push('reload') },
    history: { replaceState: (_, __, to) => { b.did.push(to); b.hash = to; } },
    sessionStorage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }
  };
  return b;
}
let copy = 0;
const fresh = name => import(`../src/orbit/${name}.js?copy=${++copy}`);
const wait = ms => new Promise(ok => setTimeout(ok, ms));

test('a page that starts at an alert\'s address asks nothing and never loads again: only the address goes back to its own', async () => {
  const b = browser({ hash: '#down/off' });
  const { watchDown } = await fresh('downWatch');
  watchDown();
  await wait(5);
  assert.deepEqual([b.asked, b.did, b.hash], [[], ['#overview'], '#overview']);
  // One that comes later is looked at, and the address from before it comes back.
  b.hash = '#down/off';
  b.on.hashchange({ oldURL: 'https://jos.example.test/#feed' });
  await wait(5);
  assert.deepEqual([b.asked, b.did], [['/build.json'], ['#overview', '#feed']]);
  const plain = browser({ hash: '#chat' });
  (await fresh('downWatch')).watchDown();
  await wait(5);
  assert.deepEqual([plain.asked, plain.did], [[], []]);
});

test('a new build loads the page again at once where the worker takes the word, where it can\'t be given, and where there is none', async () => {
  for (const [what, worker] of [['it notes it', undefined], ['it throws', { postMessage: () => { throw new Error('DataCloneError'); } }], ['none', null]]) {
    const b = browser({ build: 'another', ...(worker === undefined ? {} : { worker }) });
    (await fresh('buildWatch')).watchBuild();
    await wait(100);
    assert.deepEqual(b.did, ['reload'], what);
  }
});

test('the page looks at each change of its address, and only a worker of its own with a whole screen counts', () => {
  const watch = src('orbit/downWatch.js');
  assert.match(src('orbit/main.jsx'), /^watchDown\(\);$/m);
  assert.match(watch, /kept: async \(\) => Boolean\(window\.navigator\.serviceWorker\?\.controller\) && await screenKept\(\)/);
  assert.match(watch, /\.then\(res => res\.headers\.has\('Content-Security-Policy'\)\)/, 'the proxy\'s bare 502 is no answer');
  assert.match(watch, /unsent: \(\) => somethingUnsent\(\)/, 'whatever holds a new build back holds this back');
});

test('a page that loads itself again for a new build tells the worker first, so a slow line doesn\'t show the kept screen', () => {
  assert.match(src('orbit/buildWatch.js'), /postMessage\(\{ type: 'server-answered' \}, \[port2\]\)/);
  assert.match(src('orbit/buildWatch.js'), /await serverAnswered\(\);\s*if \(isBusy\(\)\) \{ later\(WAIT_MS\); return; \}[^\n]*\s*if \(remember\(id\)\) \{ window\.location\.reload\(\); return; \}/, 'what he began to write meanwhile holds it back');
  assert.match(src('orbit/buildWatch.js'), /setTimeout\(ok, TOLD_MS\);/, 'a worker that says nothing holds nothing up');
  assert.match(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), /event\.data\?\.type !== 'server-answered'/);
});
