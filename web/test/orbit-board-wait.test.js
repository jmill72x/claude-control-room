// The board on the page when the Mac mini never answers (src/orbit/useBoard.js): the hook itself over a
// stand-in for React, a server that hangs, and a wait cut short.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const hooks = { slots: [], at: 0, effects: [] };
globalThis.__hooks = hooks;
const REACT = `const h = globalThis.__hooks;
const slot = make => { const i = h.at++; if (!(i in h.slots)) h.slots[i] = make(); return h.slots[i]; };
export const useState = first => { const s = slot(() => ({ v: first })); return [s.v, v => { s.v = typeof v === 'function' ? v(s.v) : v; }]; };
export const useRef = v => slot(() => ({ current: v }));
export const useCallback = fn => slot(() => ({ fn })).fn;
export const useEffect = fn => { slot(() => { h.effects.push(fn); return {}; }); };`;
registerHooks({
  resolve: (name, context, next) => (name === 'react' ? { url: `data:text/javascript,${encodeURIComponent(REACT)}`, shortCircuit: true } : next(name, context))
});
const { useBoard: board, ANSWER_MS, SAVE_MS, LATE_MESSAGE, LOOK, NO_LOOK, STALE_MESSAGE } = await import('../src/orbit/useBoard.js');

const answer = (list, etag) => ({ ok: true, status: 200, headers: new Headers({ ETag: etag }), json: async () => structuredClone(list) });
const ITEMS = [{ id: 'a', text: 'Mend the gate', lane: 'idea' }];
const settle = () => new Promise(done => { setTimeout(done, 60); });

async function page(t, serve) {
  const w = { asked: [], waits: [], reads: [], ends: [] };
  t.after(() => w.ends.forEach(end => end?.())); // first, while the stand-ins are still there
  const set = (name, value) => { const was = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); t.after(() => (was ? Object.defineProperty(globalThis, name, was) : delete globalThis[name])); };
  set('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
  set('window', { addEventListener: () => {}, removeEventListener: () => {} });
  const timeout = AbortSignal.timeout;
  AbortSignal.timeout = ms => { w.waits.push(ms); const c = new AbortController(); setTimeout(() => c.abort(new DOMException('signal timed out', 'TimeoutError')), 15); return c.signal; };
  t.after(() => { AbortSignal.timeout = timeout; });
  // (A read has its own two: until its answer begins, and until it is whole.)
  const clock = globalThis.setTimeout;
  set('setTimeout', (fn, ms, ...rest) => { const long = ms === ANSWER_MS || ms === SAVE_MS; if (long) w.reads.push(ms); return clock(fn, long ? (ms === SAVE_MS ? 45 : 15) : ms, ...rest); });
  // A request that is never answered ends only by its own signal.
  set('fetch', (url, opts = {}) => {
    const method = opts.method ?? 'GET';
    w.asked.push(method);
    w.signal = opts.signal;
    const got = serve(method, w);
    return got !== undefined ? Promise.resolve(got) : new Promise((_, no) => { opts.signal?.addEventListener('abort', () => no(opts.signal.reason)); });
  });
  Object.assign(hooks, { slots: [], at: 0, effects: [] });
  w.board = () => { hooks.at = 0; return board(); };
  w.board();
  w.ends = hooks.effects.map(fn => fn());
  await settle();
  return w;
}
const whole = ms => (_, w) => ({ ...answer(ITEMS, '"1"'), json: () => new Promise((yes, no) => { w.signal.addEventListener('abort', () => no(w.signal.reason)); setTimeout(() => yes(structuredClone(ITEMS)), ms).unref(); }) });
const SOON = { timeout: 5000 }; // (a request that nothing ends would leave the test waiting for good)
const move = list => list.map(x => ({ ...x, lane: 'doing' }));

test('a save that is never answered ends, the board is read again, and the next save goes', SOON, async t => {
  let hang = true;
  const w = await page(t, method => (method === 'GET' ? answer(ITEMS, '"1"') : hang ? undefined : answer(move(ITEMS), '"2"')));
  assert.equal(await w.board().save(move), null);
  assert.deepEqual([w.waits, ANSWER_MS, SAVE_MS], [[SAVE_MS], 30_000, 90_000], 'the whole board goes out and comes back');
  assert.deepEqual(w.asked, ['GET', 'PUT', 'GET']);
  // It may have been taken all the same: nothing here says that it was not.
  assert.equal(w.board().error, LATE_MESSAGE + LOOK);
  assert.doesNotMatch(w.board().error, /not saved/i);
  assert.deepEqual(w.board().todos, ITEMS);
  hang = false;
  assert.equal(await w.board().save(move), true);
  assert.deepEqual([w.board().error, w.board().todos[0].lane], [null, 'doing']);
});

test('saved after all: the page shows the board as it is, not as it was', SOON, async t => {
  let landed = false;
  const w = await page(t, method => { if (method === 'PUT') { landed = true; return undefined; } return answer(landed ? move(ITEMS) : ITEMS, landed ? '"2"' : '"1"'); });
  await w.board().save(move);
  assert.equal(w.board().todos[0].lane, 'doing');
});

test('one that waits behind it is not held for good, and the re-read by itself goes on', SOON, async t => {
  let hang = true;
  const w = await page(t, method => (method === 'PUT' && hang ? undefined : answer(ITEMS, '"1"')));
  const first = w.board().save(move);
  const second = w.board().save(list => list.map(x => ({ ...x, text: 'Mend it' })));
  assert.deepEqual(await Promise.all([first, second]), [null, false]);
  assert.equal(w.board().error, STALE_MESSAGE, 'the later one says that it was not sent');
  hang = false;
  const gets = w.asked.length;
  w.board().reload(); await settle();
  assert.equal(w.asked.length, gets + 1);
});

test('no answer to anything: said, and the list is as it was', SOON, async t => {
  let up = true;
  const w = await page(t, () => (up ? answer(ITEMS, '"1"') : undefined));
  up = false;
  assert.equal(await w.board().save(move), null);
  assert.deepEqual([w.board().error, w.board().todos], [LATE_MESSAGE + NO_LOOK, ITEMS]);
  assert.equal(await w.board().bringBack(['z']), false);
  assert.equal(w.board().error, LATE_MESSAGE + NO_LOOK);
  assert.deepEqual(w.waits, [SAVE_MS, SAVE_MS]);
});

test('refused, it is known: false, and not null', SOON, async t => {
  const w = await page(t, method => (method === 'GET' ? answer(ITEMS, '"1"') : { ...answer(ITEMS, '"1"'), ok: false, status: 500, json: async () => ({ error: 'no room' }) }));
  assert.equal(await w.board().save(move), false);
  assert.equal(w.board().error, 'Not saved: no room');
});

// (30 s are 15 ms here, and 90 s are 45.)
test('a read whose answer began may take longer than 30 seconds', SOON, async t => {
  const w = await page(t, whole(25));
  assert.deepEqual([w.board().error, w.board().todos], [null, ITEMS]);
  assert.deepEqual(w.reads, [ANSWER_MS, SAVE_MS]);
});

test('but not for ever', SOON, async t => {
  const cold = await page(t, whole(4000));
  assert.equal(cold.board().error, 'Could not load the board: JarvisOS did not answer in time.');
});

test('a first read that is never answered says so', SOON, async t => {
  const cold = await page(t, () => undefined);
  assert.equal(cold.board().error, 'Could not load the board: JarvisOS did not answer in time.');
});
