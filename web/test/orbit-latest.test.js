// Only the newest read of this device's own record applies (lib/orbit/latest.js; Ultron's
// 12-11 low on refreshDevice, board 06223c6d).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { latestReads } from '../src/lib/orbit/latest.js';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('two reads that answer out of order: only the newer one applies, whichever lands first', async () => {
  for (const order of [['old', 'new'], ['new', 'old']]) {
    const reads = latestReads();
    const applied = [];
    const old = deferred(), fresh = deferred();
    const a = reads.run(() => old.promise, v => applied.push(v));
    const b = reads.run(() => fresh.promise, v => applied.push(v));
    for (const which of order) (which === 'old' ? old : fresh).resolve({ approver: which === 'new' });
    await Promise.all([a, b]);
    assert.deepEqual(applied, [{ approver: true }], order.join(' then '));
  }
});

test('one read alone applies; a failed read applies nothing and lets no older one through; a take() makes every read in flight stale', async () => {
  const reads = latestReads();
  const applied = [];
  await reads.run(async () => 'one', v => applied.push(v));
  assert.deepEqual(applied, ['one']);
  // The newer read fails: the older answer is still not applied.
  const old = deferred();
  const a = reads.run(() => old.promise, v => applied.push(v));
  const b = reads.run(() => Promise.reject(new Error('offline')), v => applied.push(v));
  old.resolve('stale');
  await Promise.all([a, b]);
  assert.deepEqual(applied, ['one']);
  // A read that throws as it starts is a failed read too.
  await reads.run(() => { throw new Error('no'); }, v => applied.push(v));
  assert.deepEqual(applied, ['one']);
  // A reset (the page unpaired) while a read is out: the read lands and applies nothing.
  const late = deferred();
  const c = reads.run(() => late.promise, v => applied.push(v));
  reads.take();
  late.resolve('after the reset');
  await c;
  assert.deepEqual(applied, ['one']);
  // Tickets taken by hand: only the last is latest.
  const t1 = reads.take();
  const t2 = reads.take();
  assert.deepEqual([reads.latest(t1), reads.latest(t2)], [false, true]);
});

// The hook can't run in a node test: its wiring is pinned in its source instead. Every
// read of this device's record goes through the one latestReads, and so does a reset.
test('useChat reads its device record only through latestReads: the refresh, the first load, and the reset when unpaired', async () => {
  const src = (await readFile(new URL('../src/orbit/useChat.js', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /deviceReadsRef\.current \?\?= latestReads\(\);/);
  assert.match(src, /const refreshDevice = useCallback\(\(\) => \{\n\s*deviceReadsRef\.current\.run\(\(\) => api\.chatStatus\(\), s => \{ if \(aliveRef\.current && s\?\.device\) setDevice\(s\.device\); \}\);\n\s*\}, \[\]\);/);
  assert.match(src, /closeStream\(\);\n\s*deviceReadsRef\.current\.take\(\);\n\s*setDevice\(null\);/);
  assert.match(src, /const ticket = deviceReadsRef\.current\.take\(\);\n\s*const s = await api\.chatStatus\(\);\n\s*if \(!aliveRef\.current\) return;\n\s*if \(deviceReadsRef\.current\.latest\(ticket\)\) setDevice\(s\.device \?\? null\);\n\s*applyStatus\(s\);/);
  // No other way in: setDevice with a status's device appears only in those two places.
  assert.equal(src.split('setDevice(s.device').length - 1, 2);
  // The third status read (a stream's error) applies the status, never the device.
  assert.equal(src.split('api.chatStatus()').length - 1, 3);
});
