// War room slice 2: the Stop button's conversions and the live rows' stop mark
// (src/lib/orbit/stop.js, src/lib/orbit/live.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { toBuf, toB64, creationOptions, requestOptions, registration, assertion, stopQuestion, faceIdError, setupWords, pendingWords, askedWords } from '../src/lib/orbit/stop.js';
import { liveRows } from '../src/lib/orbit/live.js';

test('base64url round trip, padding and the url alphabet', () => {
  for (const bytes of [[], [0], [251, 255], [1, 2, 3, 4, 5], Array.from({ length: 65 }, (_, i) => i * 3)]) {
    const b = toB64(new Uint8Array(bytes).buffer);
    assert.doesNotMatch(b, /[+/=]/);
    assert.deepEqual([...new Uint8Array(toBuf(b))], bytes);
  }
});

test('options become buffers; a made passkey and an answer become base64url', () => {
  const c = creationOptions({ challenge: 'AQID', user: { id: 'BAU', name: 'iPhone' }, excludeCredentials: [{ type: 'public-key', id: 'Bg' }], rp: { id: 'x' } });
  assert.deepEqual([...new Uint8Array(c.challenge)], [1, 2, 3]);
  assert.deepEqual([...new Uint8Array(c.user.id)], [4, 5]);
  assert.deepEqual([...new Uint8Array(c.excludeCredentials[0].id)], [6]);
  const r = requestOptions({ challenge: 'AQID', allowCredentials: [{ type: 'public-key', id: 'Bg' }], userVerification: 'required' });
  assert.equal(r.userVerification, 'required');
  assert.deepEqual([...new Uint8Array(r.allowCredentials[0].id)], [6]);
  const buf = a => new Uint8Array(a).buffer;
  assert.deepEqual(registration({ rawId: buf([1]), response: { clientDataJSON: buf([2]), getAuthenticatorData: () => buf([3]), getPublicKey: () => buf([4]) } }), { credentialId: 'AQ', clientDataJSON: 'Ag', authenticatorData: 'Aw', publicKey: 'BA' });
  assert.throws(() => registration({ rawId: buf([1]), response: { clientDataJSON: buf([2]) } }), /Safari/);
  assert.deepEqual(assertion({ rawId: buf([1]), response: { clientDataJSON: buf([2]), authenticatorData: buf([3]), signature: buf([4]) } }), { credentialId: 'AQ', clientDataJSON: 'Ag', authenticatorData: 'Aw', signature: 'BA' });
});

test('the sheet\'s words and Face ID refusals', () => {
  assert.deepEqual(stopQuestion({ name: 'Pepper', task: 'Build war room slice 2', running: '42 min' }), { title: 'Stop Pepper?', detail: 'Build war room slice 2, running 42 min.' });
  assert.match(faceIdError({ name: 'NotAllowedError' }), /Nothing was sent/);
  assert.match(faceIdError({}), /Nothing was sent/);
});

test('how a made passkey comes to count: on a device that already has Face ID, or, for the first, a code at the Mac mini (board 0a4fdfbb)', () => {
  assert.equal(setupWords('A stop'), 'A stop needs Face ID on this device. Set it up once: make the passkey here, then confirm it on a device that already has Face ID (or, when this is the first device to set it up, with a code at the Mac mini).');
  assert.match(setupWords('A restart'), /^A restart needs Face ID on this device\. /);
  // A set-up made earlier that still waits: where, by the status's `pendingHow`.
  assert.equal(pendingWords('ask', '09:41'), 'A Face ID set-up from this device is waiting for Face ID on a device that already has it until 09:41. Confirm the card in that device\'s Chat tab.');
  assert.equal(pendingWords('code', '09:41'), 'A Face ID set-up from this device is waiting for its code at the Mac mini until 09:41. Confirm it there.');
  // An older server says no `pendingHow`: the code, as it was.
  for (const how of [null, undefined, 'other']) assert.equal(pendingWords(how), 'A Face ID set-up from this device is waiting for its code at the Mac mini. Confirm it there.', String(how));
  assert.equal(pendingWords('ask'), 'A Face ID set-up from this device is waiting for Face ID on a device that already has it. Confirm the card in that device\'s Chat tab.');
  // Right after a set-up the server only asked for.
  assert.equal(askedWords({ check: 'KQTM', where: 'iPhone or iPad' }), 'Now confirm it with Face ID on iPhone or iPad: its Chat tab shows a card for the next 5 minutes, with this check word:');
  assert.equal(askedWords(null), 'Now confirm it with Face ID on a device that already has Face ID: its Chat tab shows a card for the next 5 minutes, with this check word:');
});

test('a live row is stoppable only on the server\'s mark with an id', () => {
  const now = 1794380000000;
  const live = { runs: [
    { id: 'a1b2c3d4e5f60718', agent: 'pepper', start: now - 60e3, last: now, stoppable: true },
    { id: 'b1b2c3d4e5f60718', agent: 'pepper', start: now - 60e3, last: now },
    { agent: 'pepper', start: now - 60e3, last: now, stoppable: true }
  ] };
  const rows = liveRows({ live, roster: { agents: [{ key: 'pepper', name: 'Pepper' }] }, now });
  assert.deepEqual(rows.map(r => r.stoppable), [true, false, false]);
  assert.equal(rows[0].id, 'a1b2c3d4e5f60718');
});
