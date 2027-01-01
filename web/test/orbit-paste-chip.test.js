// A tap on the chip of a long paste copies its text (src/lib/orbit/paste-chip.js, PasteChip.jsx). The clipboard
// is a pretend one, and every text is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { copyPaste, SAY_MS, SAYS, sentPaste, sizeWords, unsentPaste } from '../src/lib/orbit/paste-chip.js';
import { startClip, writeClip } from '../src/lib/orbit/copy.js';
import { pasteFile } from '../src/lib/orbit/long-paste.js';
import { pastedText } from '../src/orbit/chatApi.js';

const src = name => readFileSync(new URL(`../src/orbit/${name}`, import.meta.url), 'utf8');
const PASTE = 'The far bed wants less water. '.repeat(400);
class Item { constructor(parts) { this.parts = parts; } }
// A clipboard open only in the tap: a write that begins later is refused, as a phone does it.
function phone({ promises = true, never = false } = {}) {
  const p = { has: null, inTap: false };
  const gate = () => { if (never || !p.inTap) throw new Error('NotAllowedError'); };
  p.nav = { clipboard: {
    async writeText(t) { gate(); p.has = t; },
    async write([item]) { gate(); if (!promises) throw new TypeError('no promise here'); const b = await item.parts['text/plain']; assert.equal(b.type, 'text/plain'); p.has = await b.text(); }
  } };
  p.tap = async o => { p.inTap = true; const done = copyPaste({ nav: p.nav, Item, ...o }); p.inTap = false; return done; };
  return p;
}
const later = v => () => new Promise((ok, no) => setTimeout(() => (v instanceof Error ? no(v) : ok(v)), 5));
const status = n => Object.assign(new Error(`HTTP ${n}`), { status: n });

test('a text the page has is copied in the tap, and nothing is asked of the server', async () => {
  const p = phone();
  assert.equal((await p.tap({ text: PASTE, read: () => assert.fail('asked') })).state, 'copied');
  assert.equal(p.has, PASTE);
});

test('one only the server has: the write begins in the tap and the text comes into it', async () => {
  const p = phone();
  assert.deepEqual(await p.tap({ read: later(PASTE) }), { state: 'copied', held: null });
  assert.equal(p.has, PASTE);
});

test('a browser that takes no text still to come: it is held, and the second tap copies it', async () => {
  for (const o of [{ Item }, { Item: undefined }]) {
    const p = phone({ promises: false });
    const one = await p.tap({ ...o, read: later(PASTE) });
    assert.deepEqual(one, { state: 'again', held: PASTE });
    assert.equal(p.has, null);
    assert.equal((await p.tap({ text: one.held })).state, 'copied');
    assert.equal(p.has, PASTE);
  }
});

test('nothing to copy, no connection, or a clipboard that is shut: each says its own, and nothing is written', async () => {
  for (const [err, state] of [[status(404), 'gone'], [status(410), 'gone'], [status(401), 'refused'], [status(500), 'refused'], [new TypeError('Load failed'), 'offline']]) {
    for (const promises of [true, false]) {
      const p = phone({ promises });
      assert.deepEqual([await p.tap({ read: later(err) }), p.has], [{ state, held: null }, null]);
    }
  }
  assert.deepEqual(await phone({ never: true }).tap({ text: PASTE }), { state: 'refused', held: PASTE }, 'and the next tap needs no server');
  assert.deepEqual(await copyPaste({ nav: {}, Item, read: () => assert.fail('asked') }), { state: 'refused', held: null });
});

test('he copies something else while a text is on its way: the later copy stays, and the chip of the first says nothing', async () => {
  const others = {
    'another chip, its text here': p => p.tap({ text: 'Fern' }),
    'another chip, its text on the server': p => p.tap({ read: later('Fern') }),
    'a button of the page': p => { p.inTap = true; const done = writeClip(p.nav, 'Fern'); p.inTap = false; return done; },
    'words he marked himself': async p => { startClip(); p.has = 'Fern'; }
  };
  for (const [name, other] of Object.entries(others)) for (const promises of [true, false]) {
    const p = phone({ promises });
    let come, over;
    const first = p.tap({ read: signal => { over = signal; return new Promise(ok => { come = ok; }); } });
    const second = other(p);
    assert.equal(over.aborted, true, `${name}: the request ends`);
    // Also when its answer was on the way in already, or the browser can't end a request.
    come(PASTE);
    assert.equal(await first, null, name);
    await second;
    if (promises || !name.endsWith('server')) assert.equal(p.has, 'Fern', name);
  }
  // A tap after one that has come to its end is as the first was.
  const p = phone();
  assert.equal((await p.tap({ read: later(PASTE) })).state, 'copied');
  assert.equal((await p.tap({ read: later('Fern') })).state, 'copied');
  assert.equal(p.has, 'Fern');
});

test('the request ends with that signal, or after its twenty seconds', async t => {
  const had = globalThis.fetch;
  t.after(() => { globalThis.fetch = had; });
  globalThis.fetch = (url, o) => new Promise((ok, no) => o.signal.addEventListener('abort', () => no(o.signal.reason)));
  const c = new AbortController(), asked = pastedText('0a1b', c.signal);
  c.abort();
  await assert.rejects(asked, { name: 'AbortError' });
});

test('what a chip says is of the text it was tapped for, and a tap while that comes begins nothing', () => {
  const jsx = src('PasteChip.jsx');
  assert.match(jsx, /const tap = kept\?\.of === text \? kept : null;/);
  assert.match(jsx, /const say = r => setKept\(r && \{ \.\.\.r, of: text \}\);/);
  assert.equal(jsx.match(/setKept\(/g).length, 2, 'said through say alone, and taken away by its time');
  assert.match(jsx, /if \(tap\?\.state === 'getting'\) return;\n[\s\S]{0,300}copyPaste\(\{/);
  assert.match(jsx, /for \(const how of \['copy', 'cut'\]\) document\.addEventListener\(how, startClip\);/);
  // Every other button that copies goes through writeClip.
  for (const f of ['CodeBlock.jsx', 'DatesRow.jsx', 'BackupAlerts.jsx', 'Recover.jsx']) { assert.match(src(f), /writeClip\(window\.navigator, /, f); assert.doesNotMatch(src(f), /clipboard\.write/, f); }
});

test('which files have it: his own pastes, sent or not, and no other', () => {
  const a = { id: 'x', name: 'pasted-text.txt', type: 'text/plain', bytes: 20480 };
  assert.equal(sentPaste({ from: 'jeff' }, a), true);
  assert.equal(sentPaste({ from: 'jarvis' }, a), false);
  for (const other of [{ ...a, name: 'shared-text.txt' }, { ...a, type: 'application/pdf' }, undefined]) assert.equal(sentPaste({ from: 'jeff' }, other), false);
  const m = { files: [{ name: 'p.jpg', kind: undefined }, pasteFile(PASTE)] };
  assert.deepEqual([unsentPaste(m, 0), unsentPaste(m, 1), unsentPaste(m, 2), unsentPaste({}, 0)], [null, PASTE, null, null]);
  assert.match(sizeWords(a, false), /^Pasted text · [\d.]+ KB$/);
  assert.match(sizeWords(a, true), / · uploading…$/);
});

test('the words: each has its room from the start, as bold as it is shown, and what he must do or know stays until the next tap', () => {
  assert.match(src('PasteChip.jsx'), /Object\.values\(SAYS\)\.map\(s => <span key=\{s\} className="o-paste-room" aria-hidden="true">\{s\}<\/span>\)/);
  const css = src('paste-chip.css'), bold = name => new RegExp(`\\.${name} \\{[^}]*font-weight: (\\d+)`).exec(css)?.[1];
  assert.equal(bold('o-paste-room'), bold('o-paste-said'));
  assert.equal(bold('o-paste-room'), '600');
  assert.deepEqual(['again', 'gone', 'getting'].filter(s => s in SAY_MS), []);
});

test('the text comes whole from the route that was there, and an error holds none of it', async t => {
  const had = globalThis.fetch;
  t.after(() => { globalThis.fetch = had; });
  const asked = [];
  globalThis.fetch = async (url, o) => { asked.push([url, o.method, o.cache]); return new Response(`\ufeff${PASTE}\u00e9`); };
  assert.equal(await pastedText('0a1b'), `\ufeff${PASTE}\u00e9`);
  assert.deepEqual(asked, [['/api/chat/attachments/0a1b', undefined, 'no-store']]);
  globalThis.fetch = async () => new Response(PASTE, { status: 410 });
  await assert.rejects(pastedText('0a1b'), e => e.status === 410 && !e.message.includes('water'));
});

test('where it is drawn: three places, and any other file is a chip of its own; Share says what came of it in the same line', () => {
  const chat = src('Chat.jsx');
  assert.equal(chat.match(/<PasteChip /g).length, 3);
  assert.match(chat, /: !isPhotoType\(a\.type\)[\s\S]{0,200}\? <FileChip key=\{a\.id\} a=\{a\} mine=\{mine\} \/>/);
  const jsx = src('PasteChip.jsx');
  assert.match(jsx, /const said = hand\.said \?\? \(tap === null \? null : SAYS\[tap\.state\]\);/);
  assert.ok(jsx.includes('hand.stop();') && jsx.indexOf('hand.stop();') < jsx.indexOf('copyPaste({'), 'a copy ends a Share still on its way');
  assert.match(jsx, /role="status">\{said \?\? ''\}/);
  assert.match(jsx, /aria-label=\{`Copy: \$\{words\}`\}/);
  assert.ok(jsx.indexOf('copyPaste({') < jsx.indexOf('await done'), 'begun before anything is waited for');
  assert.doesNotMatch(jsx, /console\.|dangerouslySetInnerHTML/);
  assert.match(src('paste-chip.css'), /\.o-paste-copy, \.o-paste-down \{[^}]*min-height: 44px; min-width: 44px;/);
});
