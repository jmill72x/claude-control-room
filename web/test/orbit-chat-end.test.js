// The thread keeps its end in sight when the last message grows its buttons (board 0c5390ba):
// followsEnd in src/lib/orbit/chat.js, and how Chat.jsx and useThreadEnd.js use it. What the page does with it is
// seen only in a browser; the source checks here hold the wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { followsEnd, NEAR_END_PX } from '../src/lib/orbit/chat.js';

test('only his own way up leaves the end; the glide down to it and what grows there do not', () => {
  assert.equal(followsEnd(true, { distance: 900, up: false }), true, 'gliding down after a send');
  assert.equal(followsEnd(true, { distance: 900, up: true }), false, 'he went up to read');
  assert.equal(followsEnd(true, { distance: NEAR_END_PX - 1, up: true }), true, 'a small move up is still the end');
  assert.equal(followsEnd(false, { distance: 900, up: false }), false, 'on his way down, not there yet');
  assert.equal(followsEnd(false, { distance: NEAR_END_PX - 1, up: false }), true, 'back at the end');
});

test('a failed message says it grew, and the thread goes to its end only while it follows it', () => {
  const jsx = readFileSync(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8');
  assert.match(jsx, /useEffect\(\(\) => \{ onGrow\(\); \}, \[said\.line, note, onGrow\]\);/);
  assert.match(jsx, /<Unsent m=\{m\} chat=\{chat\} onGrow=\{onGrow\} \/>/);
  assert.match(jsx, /onResult=\{onResult\} onGrow=\{onGrow\} \/>/);
  const hook = readFileSync(new URL('../src/orbit/useThreadEnd.js', import.meta.url), 'utf8');
  assert.match(hook, /const onGrow = useCallback\(\(\) => \{ if \(!first\.current && following\.current\) toEnd\(/);
  assert.match(hook, /window\.addEventListener\('scroll', onScroll, \{ passive: true \}\);/);
});

test('a jump to a message lets go of the end before it scrolls', () => {
  const jsx = readFileSync(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.match(jsx, /leaveEnd\(\);\s*el\.scrollIntoView\(\{ block: 'center'/);
});
