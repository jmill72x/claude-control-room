// The Settings sheet's device list: revoked rows left out until asked for, and counted
// (board f590c8c1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceRows, revokedToggle, REVOKED_FORGET_HINT } from '../src/lib/orbit/chat.js';

const T = 1794380000000;
const list = [
  { id: 'a', name: 'iPad', revokedAt: null },
  { id: 'b', name: 'old phone', revokedAt: T },
  { id: 'c', name: 'iPhone' },
  { id: 'd', name: 'old pad', revokedAt: T + 1 }
];

test('revoked rows are left out by default and counted; shown on request, in the server\'s order', () => {
  assert.deepEqual(deviceRows(list, false), { rows: [list[0], list[2]], revoked: 2 });
  assert.deepEqual(deviceRows(list), { rows: [list[0], list[2]], revoked: 2 }, 'nothing asked: left out');
  assert.deepEqual(deviceRows(list, 'yes'), { rows: [list[0], list[2]], revoked: 2 }, 'only true shows them');
  assert.deepEqual(deviceRows(list, true), { rows: list, revoked: 2 });
  assert.deepEqual(deviceRows([list[1]], false), { rows: [], revoked: 1 });
  assert.deepEqual(deviceRows([list[0]], false), { rows: [list[0]], revoked: 0 });
  for (const none of [null, undefined, {}, 'x']) assert.deepEqual(deviceRows(none, true), { rows: [], revoked: 0 });
  assert.deepEqual(deviceRows([null, 3, list[1]], true), { rows: [list[1]], revoked: 1 }, 'an entry that is no row is skipped');
  assert.equal(revokedToggle(2, false), 'Show revoked (2)');
  assert.equal(revokedToggle(1, true), 'Hide revoked (1)');
  assert.match(REVOKED_FORGET_HINT, /bin\/chat-pair forget-revoked/);
});
