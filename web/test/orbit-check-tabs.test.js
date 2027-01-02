// "Check this iPhone" with a second tab open (src/orbit/deviceCheck.js): the page's own module, loaded
// once for each tab over stand-ins for the window and the shared storage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { PUSH_MS } from '../src/lib/orbit/check-run.js';
import { RUN_KEY } from '../src/lib/orbit/device-check.js';
import { checkHash } from '../src/lib/orbit/page.js';

// Only for a tree with no packages installed: these parts draw nothing.
registerHooks({
  resolve: (name, context, next) => (name === 'react' ? { url: 'data:text/javascript,export const useSyncExternalStore = (_, get) => get();', shortCircuit: true } : next(name, context))
});

const REF = 'cd'.repeat(8);
const store = new Map();
const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); } };
const channels = [];
class Channel {
  constructor(name) { this.name = name; this.hears = []; channels.push(this); }
  addEventListener(_, fn) { this.hears.push(fn); }
  postMessage(data) { for (const c of channels) if (c !== this && c.name === this.name) for (const fn of c.hears) fn({ data }); }
}
function tab() {
  const heard = {};
  const location = { hash: '', origin: 'https://host.example.test', replace(h) { this.hash = h; } };
  const w = { location, localStorage: storage, sessionStorage: storage, innerWidth: 400, innerHeight: 800, navigator: { userAgent: 'x', maxTouchPoints: 0, onLine: true }, addEventListener: (k, fn) => { heard[k] = fn; } };
  w.opened = hash => { location.hash = hash; globalThis.window = w; heard.hashchange(); };
  return w;
}
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
set('BroadcastChannel', Channel);
set('document', { visibilityState: 'visible', activeElement: null, addEventListener: () => {} });
set('navigator', {});
set('fetch', async () => ({ ok: true, status: 200, json: async () => ({ told: true }) }));
const settle = () => new Promise(done => { setTimeout(done, 5); });
async function load(name) {
  const w = tab();
  set('window', w);
  const m = await import(`../src/orbit/deviceCheck.js?${name}`);
  m.watchCheck();
  await settle();
  return { w, m };
}

test('a test notification tapped into another open tab is told to the tab that waits for it', async t => {
  const other = await load('other'); // open since before the check
  const at = Date.now();
  store.set(RUN_KEY, JSON.stringify({ run: 'ab'.repeat(8), stage: 'sent', at, ref: REF, until: at + PUSH_MS, results: {} }));
  const mine = await load('mine');
  t.after(() => mine.m.run.stop()); // (its wait of two minutes would hold this process)
  assert.equal(mine.m.run.get().phase, 'sent');
  // Another check's notification ends nothing.
  other.w.opened(checkHash('ef'.repeat(8)));
  await settle();
  assert.equal(mine.m.run.get().phase, 'sent');
  other.w.opened(checkHash(REF));
  await settle();
  assert.equal(mine.m.run.get().phase, 'done');
  assert.equal(mine.m.run.get().results.push.s, 'ok');
  assert.equal(other.w.location.hash, '#chat', 'and the address goes, as in the tab that waits');
  assert.equal(other.m.run.get().phase, 'idle');
});

test('once the cover broke for good no check starts on that page, and it says so', async t => {
  const { m } = await load('broken');
  t.after(() => m.run.stop());
  m.coverBroke();
  await m.startCheck();
  assert.deepEqual([m.run.get().phase, m.run.get().refused], ['idle', m.BLOCKED.broken]);
  const jsx = await readFile(new URL('../src/orbit/DeviceCheck.jsx', import.meta.url), 'utf8');
  assert.match(jsx, /if \(this\.times <= 2\) this\.setState\(\{ broken: false \}\);\n\s*else coverBroke\(\);/);
});
