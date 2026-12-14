// The Settings sheet's device list: revoked rows left out until asked for, and counted
// (board f590c8c1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceRows, revokedToggle, REVOKED_FORGET_HINT, isHeld, heldDeviceLine, keyLine, keyRows } from '../src/lib/orbit/chat.js';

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

test('a revoke held for this run only is listed whatever the toggle says, not counted as hidden, and says so (board 70cb9658)', () => {
  const held = { id: 'e', name: 'lost pad', revokedAt: T + 2, unwritten: true };
  const rows = [...list, held];
  assert.deepEqual(deviceRows(rows, false), { rows: [list[0], list[2], held], revoked: 2 });
  assert.deepEqual(deviceRows(rows, true), { rows, revoked: 2 });
  // Only the server's own true on a revoked row marks it.
  assert.deepEqual([held, { revokedAt: T, unwritten: 'yes' }, { revokedAt: null, unwritten: true }, { revokedAt: T }, null, undefined].map(isHeld), [true, false, false, false, false, false]);
  assert.deepEqual(deviceRows([{ id: 'x', revokedAt: null, unwritten: true }], false).revoked, 0);
  assert.equal(heldDeviceLine(held, at => `t${at}`), `revoked t${T + 2} for this run only: the device list could not be written, so a restart pairs it again. Revoke again tries the write once more.`);
});

test('a Shortcut key whose revoke is held: its line says so, and it is always listed, after the working keys and before the three gone (board 70cb9658)', () => {
  const when = at => `t${at}`;
  assert.equal(keyLine({ createdAt: 1, revokedAt: 20, unwritten: true }, when), 'revoked t20 for this run only: the keys file could not be written, so a restart brings the key back. Revoke again tries the write once more.');
  assert.equal(keyLine({ createdAt: 1, revokedAt: 20, unwritten: false }, when), 'revoked t20');
  // Four gone keys newer than the held one: the held one is listed all the same.
  const keys = [
    { id: 'h', revokedAt: 5, unwritten: true }, { id: 'a', revokedAt: 10 }, { id: 'b', revokedAt: null }, { id: 'c', revokedAt: 40 }, { id: 'd', revokedAt: 30 }, { id: 'e', revokedAt: 20 }
  ];
  assert.deepEqual(keyRows(keys).map(k => k.id), ['b', 'h', 'c', 'd', 'e']);
  // A held key newer than the gone ones is listed once, and the three gone ones still follow.
  keys[0].revokedAt = 50;
  assert.deepEqual(keyRows(keys).map(k => k.id), ['b', 'h', 'c', 'd', 'e']);
});
