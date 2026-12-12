// Only an answer newer than the one shown applies, of the reads of this device's own
// record (lib/orbit/latest.js; Ultron's 12-11 lows on refreshDevice, boards 06223c6d
// and 0fa88ee3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { latestReads } from '../src/lib/orbit/latest.js';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('two reads that answer out of order: the older never undoes the newer', async () => {
  // The older lands first: it applies, then the newer replaces it.
  {
    const reads = latestReads();
    const applied = [];
    const old = deferred(), fresh = deferred();
    const a = reads.run(() => old.promise, v => applied.push(v));
    const b = reads.run(() => fresh.promise, v => applied.push(v));
    old.resolve({ approver: false });
    await a;
    fresh.resolve({ approver: true });
    await b;
    assert.deepEqual(applied, [{ approver: false }, { approver: true }], 'old then new');
  }
  // The newer lands first: the older, landing after it, applies nothing.
  {
    const reads = latestReads();
    const applied = [];
    const old = deferred(), fresh = deferred();
    const a = reads.run(() => old.promise, v => applied.push(v));
    const b = reads.run(() => fresh.promise, v => applied.push(v));
    fresh.resolve({ approver: true });
    await b;
    old.resolve({ approver: false });
    await a;
    assert.deepEqual(applied, [{ approver: true }], 'new then old');
  }
});

test('a newer read that fails leaves an older good answer to apply (L2 of 0fa88ee3), and moves nothing', async () => {
  for (const order of [['fail', 'old'], ['old', 'fail']]) {
    const reads = latestReads();
    const applied = [];
    await reads.run(async () => 'first', v => applied.push(v));
    const old = deferred(), failed = deferred();
    const a = reads.run(() => old.promise, v => applied.push(v));
    const b = reads.run(() => failed.promise, v => applied.push(v));
    for (const which of order) {
      if (which === 'fail') { failed.reject(new Error('offline')); await b; } else { old.resolve('the mark given'); await a; }
    }
    assert.deepEqual(applied, ['first', 'the mark given'], order.join(' then '));
  }
  // A read that throws as it starts is a failed read too, and the next one still applies.
  const reads = latestReads();
  const applied = [];
  await reads.run(() => { throw new Error('no'); }, v => applied.push(v));
  await reads.run(async () => 'next', v => applied.push(v));
  assert.deepEqual(applied, ['next']);
});

test('a reset makes every read in flight stale, the older and the newer alike; a read started after it applies', async () => {
  const reads = latestReads();
  const applied = [];
  await reads.run(async () => 'one', v => applied.push(v));
  const old = deferred(), late = deferred();
  const a = reads.run(() => old.promise, v => applied.push(v));
  const b = reads.run(() => late.promise, v => applied.push(v));
  reads.reset();
  late.resolve('after the reset');
  old.resolve('older, after the reset');
  await Promise.all([a, b]);
  assert.deepEqual(applied, ['one']);
  await reads.run(async () => 'paired again', v => applied.push(v));
  assert.deepEqual(applied, ['one', 'paired again']);
});

test('tickets taken by hand: claim applies once, in order, above the floor', () => {
  const reads = latestReads();
  const t1 = reads.take();
  const t2 = reads.take();
  const t3 = reads.take();
  // t2 lands first and applies; t1 is older than it, t2 again is no newer.
  assert.equal(reads.claim(t2), true);
  assert.equal(reads.claim(t1), false);
  assert.equal(reads.claim(t2), false);
  reads.reset();
  assert.equal(reads.claim(t3), false, 'taken before the reset');
  const t4 = reads.take();
  assert.equal(reads.claim(t4), true);
  // A ticket never handed out is no ticket.
  assert.equal(reads.claim(t4 + 1), false);
  assert.equal(reads.claim('5'), false);
});

// The hook can't run in a node test: its wiring is pinned in its source instead. Every
// read of this device's record goes through the one latestReads, and so does a reset.
test('useChat reads its device record only through latestReads: the refresh, the first load, and the reset when unpaired', async () => {
  const src = (await readFile(new URL('../src/orbit/useChat.js', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /deviceReadsRef\.current \?\?= latestReads\(\);/);
  assert.match(src, /const refreshDevice = useCallback\(\(\) => \{\n\s*deviceReadsRef\.current\.run\(\(\) => api\.chatStatus\(\), s => \{ if \(aliveRef\.current && s\?\.device\) setDevice\(s\.device\); \}\);\n\s*\}, \[\]\);/);
  assert.match(src, /closeStream\(\);\n\s*deviceReadsRef\.current\.reset\(\);\n\s*setDevice\(null\);/);
  assert.match(src, /const ticket = deviceReadsRef\.current\.take\(\);\n\s*const s = await api\.chatStatus\(\);\n\s*if \(!aliveRef\.current\) return;\n\s*if \(deviceReadsRef\.current\.claim\(ticket\)\) setDevice\(s\.device \?\? null\);\n\s*applyStatus\(s\);/);
  // No other way in: setDevice with a status's device appears only in those two places.
  assert.equal(src.split('setDevice(s.device').length - 1, 2);
  // The third status read (a stream's error) applies the status, never the device.
  assert.equal(src.split('api.chatStatus()').length - 1, 3);
  // The old API is gone: no `latest(` left to call.
  assert.equal(/deviceReadsRef\.current\.latest\(/.test(src), false);
});
