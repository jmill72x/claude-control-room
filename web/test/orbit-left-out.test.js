// The line on a photo that could not be read outlives the page's own reload (src/lib/orbit/left-out.js,
// out-box.js, Chat.jsx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDraft } from '../src/lib/orbit/chat-draft.js';
import { createOutBox } from '../src/lib/orbit/out-box.js';
import { createLeftOut, LEFT_OUT_KEY } from '../src/lib/orbit/left-out.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const WORDS = 'Couldn\'t read fern.heic: it took longer than 30 seconds. Add it again';
function tab() {
  const held = new Map();
  const store = { getItem: k => held.get(k) ?? null, setItem: (k, v) => { held.set(k, String(v)); }, removeItem: k => { held.delete(k); } };
  // Each call is the page loaded once more in the same tab.
  return { held, load: () => createOutBox({ draft: createDraft(), lines: createLeftOut({ store: () => store }) }) };
}

test('a photo failed and the page loaded itself again: the line is still there, and at every load after', () => {
  const t = tab();
  const box = t.load();
  box.adding(1); box.leftOut(WORDS, box.pairing()); box.adding(-1);
  for (let i = 0; i < 3; i++) assert.equal(t.load().get().unread, WORDS);
  assert.equal(t.load().used(), false, 'and it is no message: the box is free');
});

test('closed, sent or picked again it is gone for good, and so it is when the device is no longer paired', () => {
  for (const end of [b => b.leftOut(null), b => b.forget()]) {
    const t = tab();
    t.load().leftOut(WORDS);
    const again = t.load();
    end(again);
    assert.equal(again.get().unread, null);
    assert.equal(t.held.size, 0);
    assert.equal(t.load().get().unread, null);
  }
  // A file of an earlier pairing that fails late leaves nothing behind.
  const t = tab(), box = t.load(), was = box.pairing();
  box.forget(); box.leftOut(WORDS, was);
  assert.equal(t.held.size, 0);
});

test('two photos of one pick that fail are both named, and a later pick starts anew', () => {
  const t = tab(), box = t.load();
  box.alsoLeftOut('Couldn\'t read fern.heic: too long.', box.pairing());
  box.alsoLeftOut('Couldn\'t read moss.heic: too long.', box.pairing());
  assert.equal(t.load().get().unread, 'Couldn\'t read fern.heic: too long. Couldn\'t read moss.heic: too long.');
  const was = box.pairing();
  box.forget(); box.alsoLeftOut(WORDS, was);
  assert.equal(box.get().unread, null, 'not from an earlier pairing');
  const chat = src('orbit/Chat.jsx');
  assert.match(chat, /outBox\.alsoLeftOut\(`Couldn't read \$\{file\.name\}/);
});

test('a storage that refuses leaves the line in this page, and what is no line is not said', () => {
  const box = createOutBox({ draft: createDraft(), lines: createLeftOut({ store: () => { throw new Error('no'); } }) });
  box.leftOut(WORDS);
  assert.equal(box.get().unread, WORDS);
  box.leftOut(null); box.forget();
  assert.equal(box.get().unread, null);
  for (const odd of ['', '  ', 7, undefined]) assert.equal(createLeftOut({ store: () => ({ getItem: () => odd }) }).read(), null);
  const t = tab();
  t.held.set(LEFT_OUT_KEY, 'x'.repeat(5000));
  assert.equal(t.load().get().unread.length, 1000);
});

test('the page keeps it in the tab\'s own storage, and the line has a way to close it', () => {
  assert.match(src('orbit/chatDraft.js'), /createOutBox\(\{ draft, lines: leftOut \}\)/);
  assert.match(src('orbit/leftOut.js'), /createLeftOut\(\{ store: \(\) => window\.sessionStorage \}\)/);
  assert.match(src('orbit/Chat.jsx'), /role="alert">\{fileNote\}<\/p>\n\s*<button type="button" className="o-chat-iconbtn" aria-label="Close this line" onClick=\{\(\) => outBox\.leftOut\(null\)\}>×<\/button>/);
});
