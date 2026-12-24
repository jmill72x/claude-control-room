// One device check at a time in a browser (src/lib/orbit/check-claim.js): two tabs over a
// stand-in for the browser's own locks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClaim } from '../src/lib/orbit/check-claim.js';

function browser() {
  const held = new Map(), queue = [];
  const next = () => { const i = queue.findIndex(q => !held.has(q.name)); if (i >= 0) queue.splice(i, 1)[0].go(); };
  const request = (name, opts, fn) => new Promise((done, no) => {
    const go = () => { held.set(name, true); Promise.resolve(fn({ name })).then(v => { held.delete(name); done(v); next(); }, no); };
    if (!held.has(name)) go();
    else if (opts.ifAvailable) Promise.resolve(fn(null)).then(done, no);
    else { const q = { name, go }; queue.push(q); opts.signal?.addEventListener('abort', () => { const i = queue.indexOf(q); if (i >= 0) { queue.splice(i, 1); no(opts.signal.reason); } }); }
  });
  return { request };
}

test('the second tab gets no run while the first has it, and gets one after', async () => {
  const locks = browser();
  const [a, b] = [createClaim(locks), createClaim(locks)];
  assert.equal(await a.take(), true);
  assert.equal(await a.take(), true, 'its own, again');
  assert.equal(await b.take(), false);
  assert.equal(await b.take(20), false, 'and not after a wait either');
  a.drop();
  a.drop();
  assert.equal(await b.take(20), true);
  assert.equal(await a.take(), false);
  b.drop();
});

test('a page that loads again waits for the one it was, and gets the run as that one goes', async () => {
  const locks = browser();
  const [was, is] = [createClaim(locks), createClaim(locks)];
  await was.take();
  const got = is.take(5000);
  was.drop();
  assert.equal(await got, true);
});

test('a browser with no locks, or broken ones, checks as before', async () => {
  assert.equal(await createClaim(undefined).take(), true);
  assert.equal(await createClaim({ request: async () => { throw Object.assign(new Error('x'), { name: 'SecurityError' }); } }).take(), true);
});
