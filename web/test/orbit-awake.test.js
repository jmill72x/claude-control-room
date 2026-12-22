// How old what the page holds is, and a page that has just come back (src/lib/orbit/awake.js;
// NEXT §164, L1). The hooks that use it are read as text here; check-stale.mjs runs them in a
// browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tick, readState, OLD_MS, BACK_MS, SLEPT_MS } from '../src/lib/orbit/awake.js';

const T = 1_800_000_000_000;
const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('the clock keeps when the page came back: shown again, or a step no timer takes', () => {
  const was = { now: T, since: T - 9e6 };
  assert.deepEqual(tick(was, T + 1000, false), { now: T + 1000, since: T - 9e6 });
  assert.deepEqual(tick(was, T + 10_500, false), { now: T + 10_500, since: T - 9e6 }, 'the slowest tick of a page in use');
  assert.deepEqual(tick(was, T + 1000, true), { now: T + 1000, since: T + 1000 });
  for (const step of [SLEPT_MS + 1, -SLEPT_MS - 1]) assert.deepEqual(tick(was, T + step, false), { now: T + step, since: T + step });
});

test('a read is good for a few minutes, then old, and between the two only while the page is just back', () => {
  const at = (age, back) => readState(T - age, { now: T, since: T - back });
  assert.deepEqual([at(0, 0), at(OLD_MS, 9e6), at(OLD_MS + 1, 9e6)], ['ok', 'ok', 'old']);
  assert.deepEqual([at(9e6, 0), at(9e6, BACK_MS - 1), at(9e6, BACK_MS)], ['checking', 'checking', 'old']);
  assert.equal(readState(null, { now: T, since: 0 }), 'checking');
});

test('the page keeps the time of each good read, and reads again as it comes back', () => {
  const board = src('orbit/useBoard.js'), dash = src('hooks/useDashboard.js'), app = src('orbit/OrbitApp.jsx');
  // A re-read that finds the same board is a good read too; one that fails is not.
  assert.match(board, /if \(board\.etag && board\.etag === etag\.current\) \{ good\(board\.at\); return; \}/);
  assert.doesNotMatch(/catch \{\n {6}\/\/ A failed background re-read[\s\S]*?\n {4}\}/.exec(board)[0], /good\(|setReadAt/);
  assert.match(board, /etag\.current = res\.headers\.get\('ETag'\) \?\? etag\.current;\n[^\n]*\n {6}good\(at\);/);
  assert.match(dash, /setState\(prev => \(\{ \.\.\.prev, error: String\(err\.message\) \}\)\);/);
  assert.match(app, /useEffect\(\(\) => \{\n {4}if \(since === firstSince\.current\) return;\n {4}refresh\(\);\n {4}reloadBoard\(\);/);
  assert.match(app, /<Overview payload=\{payload\} payloadAt=\{readAt\} since=\{since\} now=\{now\}/);
  assert.match(src('orbit/Overview.jsx'), /<Waiting [^\n]*payloadAt=\{payloadAt\} since=\{since\}/);
  assert.match(src('orbit/Waiting.jsx'), /boardAt: board\.readAt, knownAt: payloadAt,/);
});
