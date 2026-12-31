// A device taken off the list lets go of what it kept, also when its page was not in view at that moment
// (src/lib/orbit/taken-off.js). Everything here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTakenOff, pairingState } from '../src/lib/orbit/taken-off.js';
import { createPasteKeep, KEEP_PREFIX } from '../src/lib/orbit/paste-keep.js';
import { pasteFile } from '../src/lib/orbit/long-paste.js';
import { createDraft } from '../src/lib/orbit/chat-draft.js';

const src = name => readFileSync(new URL(`../src/orbit/${name}`, import.meta.url), 'utf8');
const PASTE = 'The far bed wants less water. '.repeat(400);

// A page that was closed with a paste in its box, and the one that opens after it.
async function reopened() {
  const map = new Map([['another.key', 'x']]);
  const store = { get length() { return map.size; }, key: i => [...map.keys()][i] ?? null, getItem: k => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); }, removeItem: k => { map.delete(k); } };
  let n = 0;
  const page = () => createPasteKeep({ store: () => store, newId: () => `page${++n}` });
  const before = page(), draft = createDraft();
  await before.open({ bring: () => false, back: () => {} });
  draft.setFiles([pasteFile(PASTE)]);
  before.boxes(draft.get(), null);
  const now = page();
  now.hide(); // as useChat.js does when it finds itself unpaired
  return { now, kept: () => [...map.keys()].filter(k => k.startsWith(KEEP_PREFIX)).length, all: () => [...map.keys()] };
}

test('taken off while its page was closed: the next opening deletes the paste, and nothing else of the device', async () => {
  const d = await reopened();
  assert.equal(d.kept(), 1);
  await createTakenOff({ ask: async () => ({ state: 'revoked', expiresAt: null }), forget: d.now.forget }).look();
  assert.deepEqual(d.all(), ['another.key']);
});

test('any other answer, and none at all, leaves it for the next pairing', async () => {
  const d = await reopened();
  const asks = [...['none', 'pending', 'expired', 'paired'].map(state => async () => ({ state })), async () => null, async () => { throw new Error('offline'); }];
  for (const ask of asks) await createTakenOff({ ask, forget: d.now.forget }).look();
  assert.equal(d.kept(), 1);
});

test('the chat is told of it on whatever tab he is, each time, and of no other answer, until it is gone', () => {
  const calls = [];
  const off = createTakenOff({ ask: async () => null, forget: () => calls.push('storage') });
  const stop = off.tell(() => calls.push('page'));
  for (const answer of [{ state: 'none' }, { state: 'paired' }, null]) off.heard(answer);
  assert.deepEqual(calls, []);
  off.heard({ state: 'revoked' });
  assert.deepEqual(calls, ['storage', 'page'], 'first what is stored: letting go of the page would store the box');
  stop();
  off.heard({ state: 'revoked' });
  assert.deepEqual(calls, ['storage', 'page', 'storage']);
});

test('the pairing screen reads it as a pairing that is no more', () => {
  assert.deepEqual(['revoked', 'none', 'pending', 'expired', 'paired'].map(pairingState), ['none', 'none', 'pending', 'expired', 'paired']);
});

test('where it is wired: a chat that finds itself unpaired looks, and the count of new messages tells what it heard', () => {
  assert.match(src('useChat.js'), /pasteKeep\.hide\(\);[\s\S]{0,700}setPhase\('unpaired'\);\n[^\n]*\n\s*takenOff\.look\(\);\n\s*\}, \[closeStream\]\);/);
  // Not once it is unpaired: unpaired() looks again, and would never stop.
  assert.match(src('useChat.js'), /useEffect\(\(\) => takenOff\.tell\(\(\) => \{ if \(phaseRef\.current !== 'unpaired'\) unpaired\(\); \}\), \[unpaired\]\);/);
  assert.match(src('useChat.js'), /state: pairingState\(r\.state\)/);
  assert.match(src('useUnseen.js'), /const p = await api\.pairStatus\(\);\n\s*takenOff\.heard\(p\);/);
  assert.match(src('takenOff.js'), /ask: pairStatus, forget: \(\) => \{ story\.forget\(\); pasteKeep\.forget\(\); \}/);
});
