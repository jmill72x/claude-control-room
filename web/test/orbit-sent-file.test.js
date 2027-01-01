// A file on a message in Chat never takes the page away (src/lib/orbit/sent-file.js, FileChip.jsx, FileHand.jsx,
// PaperSheet.jsx). The share sheet is a pretend one, and every file is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beginHand, canHand, chipOf, HAND_MS, HAND_SAYS, handOver, ownLink, sentPaper, sentProblem, sentView, SHOWN_MAX, wayOut } from '../src/lib/orbit/sent-file.js';
import { deviceKind } from '../src/lib/orbit/device-check.js';
import { bodyParts, hiddenWords } from '../src/lib/orbit/papers.js';
import { hiddenIn } from '../../server/lib/hidden-chars.mjs';
import { attachmentBytes } from '../src/orbit/chatApi.js';

const src = name => readFileSync(new URL(`../src/orbit/${name}`, import.meta.url), 'utf8');
const MD = { id: 'a1', name: 'garden-plan.md', type: 'text/markdown', bytes: 12_288 };
const TXT = { id: 'a2', name: 'beds.txt', type: 'text/plain', bytes: 900 };
const PDF = { id: 'a3', name: 'shed.pdf', type: 'application/pdf', bytes: 2_411_725 };
const bytes = s => new TextEncoder().encode(s).buffer;
const named = name => Object.assign(new Error(name), { name });
const status = n => Object.assign(new Error(`HTTP ${n}`), { status: n });

test('which way a file leaves: the installed app on an iPhone or iPad never by a link', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  const pad = deviceKind({ userAgent: mac, maxTouchPoints: 5 }), desk = deviceKind({ userAgent: mac, maxTouchPoints: 0 });
  assert.deepEqual([pad, desk], ['ipad', 'mac'], 'an iPad says it is a Mac');
  for (const kind of ['iphone', pad]) {
    assert.equal(wayOut({ kind, standalone: true, can: true }), 'share');
    assert.equal(wayOut({ kind, standalone: true, can: false }), 'none');
    for (const can of [true, false]) assert.equal(wayOut({ kind, standalone: false, can }), 'link', 'a tab of Safari has its own way back');
  }
  for (const kind of [desk, 'other']) for (const standalone of [true, false]) for (const can of [true, false]) assert.equal(wayOut({ kind, standalone, can }), 'link');
});

test('whether the browser shares such a file is asked with one of its name and type, and no answer is a no', () => {
  const asked = [];
  const nav = { share() {}, canShare: d => { asked.push(d.files[0]); return true; } };
  assert.equal(canHand(nav, File, MD), true);
  assert.deepEqual([asked[0].name, asked[0].type], [MD.name, MD.type]);
  for (const none of [{}, { share() {} }, { canShare: () => true }, { share() {}, canShare: () => false }, { share() {}, canShare() { throw new TypeError('no'); } }]) assert.equal(canHand(none, File, MD), false);
});

test('what a tap does, in the chip\'s words and a screen reader\'s', () => {
  for (const way of ['link', 'share', 'none']) for (const a of [MD, TXT]) assert.equal(chipOf(a, way).does, 'open', 'a text opens in the page on any device');
  assert.deepEqual(chipOf(MD, 'share'), { does: 'open', hint: 'Tap to open', label: 'Open garden-plan.md, text file, 12 KB' });
  assert.deepEqual(chipOf(PDF, 'share'), { does: 'share', hint: 'Tap to share', label: 'Share shed.pdf, PDF, 2.3 MB' });
  assert.deepEqual(chipOf(PDF, 'link'), { does: 'link', hint: 'Tap to download', label: 'Download shed.pdf, PDF, 2.3 MB' });
  assert.equal(chipOf(PDF, 'none').does, 'none');
  assert.match(chipOf(PDF, 'none').hint, /on the Mac/);
});

// A share sheet that opens only while a tap counts, as a phone's does.
function phone({ then = async () => {} } = {}) {
  const p = { shared: [], open: true };
  p.nav = { share: async d => { if (!p.open) throw named('NotAllowedError'); p.shared.push(d); return then(); } };
  return p;
}

test('a file that comes in time goes to the share sheet, and only the file', async () => {
  const p = phone();
  let sheet = 0;
  assert.equal(await handOver({ nav: p.nav, File, a: PDF, read: async () => bytes('x y'), onSheet: () => { sheet += 1; } }), null);
  assert.deepEqual(Object.keys(p.shared[0]), ['files']);
  const [f] = p.shared[0].files;
  assert.deepEqual([f.name, f.type, await f.text(), sheet], [PDF.name, PDF.type, 'x y', 1]);
});

test('one that takes longer than the tap counts is held, and the second tap asks for nothing', async () => {
  const p = phone();
  const one = await handOver({ nav: p.nav, File, a: PDF, read: async () => { p.open = false; return bytes('x'); } });
  assert.equal(one.state, 'again');
  p.open = true;
  assert.equal(await handOver({ nav: p.nav, File, a: PDF, held: one.file, read: () => assert.fail('asked') }), null);
  assert.equal(p.shared[0].files[0], one.file);
  p.open = false;
  assert.equal((await handOver({ nav: p.nav, File, a: PDF, held: one.file })).state, 'refused', 'not "tap again" for ever');
});

test('he closes the sheet: nothing is said. Each thing that went wrong has its own words', async () => {
  const closed = phone({ then: async () => { throw named('AbortError'); } });
  assert.equal(await handOver({ nav: closed.nav, File, a: PDF, read: async () => bytes('x') }), null);
  const odd = phone({ then: async () => { throw named('DataError'); } });
  assert.equal((await handOver({ nav: odd.nav, File, a: PDF, read: async () => bytes('x') })).state, 'refused');
  for (const [err, state] of [[status(404), 'gone'], [status(410), 'gone'], [status(401), 'refused'], [status(500), 'refused'], [new TypeError('Load failed'), 'offline'], [named('TimeoutError'), 'offline']]) {
    const p = phone();
    assert.deepEqual(await handOver({ nav: p.nav, File, a: PDF, read: async () => { throw err; } }), { state, file: null });
    assert.equal(p.shared.length, 0);
  }
  for (const s of ['again', 'gone', 'getting']) assert.ok(HAND_SAYS[s] && !(s in HAND_MS), s);
});

test('he left the thread while it came: no sheet comes up where he is now', async () => {
  const p = phone(), over = new AbortController();
  assert.equal(await handOver({ nav: p.nav, File, a: PDF, over: over.signal, read: async () => { over.abort(); return bytes('x'); } }), null);
  assert.equal(p.shared.length, 0);
});

// The page's window, as much of it as a tap needs: `hit(type, on, more)` is a tap or a key on one thing of the page.
function page() {
  const heard = new Set();
  return {
    heard,
    addEventListener: (t, f, capture) => { assert.equal(capture, true); heard.add([t, f]); },
    removeEventListener: (t, f, capture) => { assert.equal(capture, true); for (const h of heard) if (h[0] === t && h[1] === f) heard.delete(h); },
    hit: (type, on, more = {}) => { for (const [t, f] of [...heard]) if (t === type) f({ type, composedPath: () => [on, 'body'], ...more }); }
  };
}

test('a slow file never opens the share sheet over what he tapped since: any other tap or key makes it wait for a tap of its own', async () => {
  const slow = async (then, held = null) => {
    const p = phone(), view = page(), over = new AbortController();
    const hand = beginHand({ view, own: 'chip', stop: () => over.abort(), over: over.signal });
    const got = await handOver({ nav: p.nav, File, a: PDF, held, over: over.signal, late: hand.late, read: async () => { then(view); return bytes('x'); } });
    hand.end();
    assert.equal(view.heard.size, 0, 'nothing listens on');
    return { got, shared: p.shared.length };
  };
  for (const [type, on, more] of [['pointerdown', 'allow'], ['click', 'allow'], ['keydown', 'body'], ['keydown', 'chip']]) {
    const { got, shared } = await slow(v => v.hit(type, on, more));
    assert.deepEqual([got?.state, shared], ['again', 0], `${type} on ${on}`);
    const p = phone();
    assert.equal(await handOver({ nav: p.nav, File, a: PDF, held: got.file, late: () => true }), null, 'the tap of its own needs no wait');
    assert.equal(p.shared[0].files[0], got.file);
  }
  // The same button again asks for the same, and a key held down is the one that began it.
  for (const then of [() => {}, v => { v.hit('pointerdown', 'chip'); v.hit('click', 'chip'); }, v => v.hit('keydown', 'chip', { repeat: true })]) assert.deepEqual(await slow(then), { got: null, shared: 1 });
});

test('a Share tap ends the one still running on another chip, and no finished one', () => {
  const view = page(), ended = [];
  const begin = name => { const over = new AbortController(); return beginHand({ view, own: name, over: over.signal, stop: () => { ended.push(name); over.abort(); } }); };
  const one = begin('one');
  const two = begin('two');
  assert.deepEqual([ended, view.heard.size], [['one'], 3]);
  one.end(); // the first one's read fails only now: the second still runs
  const three = begin('three');
  assert.deepEqual(ended, ['one', 'two']);
  three.end();
  begin('four').end();
  assert.deepEqual([ended, view.heard.size, two.late()], [['one', 'two'], 0, false]);
});

test('what shows as nothing is counted as Files counts it, and is a mark in the name', () => {
  const odd = 'a\u200bb\u202ec\u{E0041}\t\r\n \u{1F468}\u200d\u{1F33E} \u2764\ufe0f end\u00ad\n';
  assert.equal(hiddenIn(odd), 4);
  for (const a of [MD, TXT]) {
    const p = sentPaper(sentView(a, true), a, bytes(odd));
    assert.deepEqual([p.hidden, p.text, hiddenWords(p)], [4, odd, 'has 4 hidden characters']);
  }
  assert.equal(hiddenWords(sentPaper(sentView(TXT, true), TXT, bytes('beds\n'))), null);
  const fake = { ...PDF, name: 'shed\u202efdp.\u200b\u{1F468}\u200d\u{1F33E}.pdf' }, shown = 'shed⟦U+202E⟧fdp.⟦U+200B⟧\u{1F468}\u200d\u{1F33E}.pdf';
  assert.equal(sentView(fake, true).title, shown);
  assert.equal(chipOf(fake, 'share').label, `Share ${shown}, PDF, 2.3 MB`);
  assert.match(src('FileChip.jsx'), /o-chat-pdf-name">\{shownName\(a\)\}/);
});

test('a link to JarvisOS itself is only text in the installed app on an iPhone or iPad, and a link anywhere else', () => {
  const host = 'mini.example.ts.net', app = { kind: 'ipad', standalone: true, host };
  for (const kind of ['ipad', 'iphone']) for (const href of [`http://${host}/`, `https://${host}/api/chat/attachments/0a1b`, `https://MINI.example.ts.net:443/#chat`, `http://${host}./x`]) assert.equal(ownLink(href, { ...app, kind }), true, href);
  for (const href of ['https://example.com/', `https://${host}:8443/`, `https://x.${host}/`, `https://example.com/?u=https://${host}/`, `https://${host}@example.com/`, `mailto:jeff@${host}`, 'nothing']) assert.equal(ownLink(href, app), false, href);
  assert.equal(ownLink('http://127.0.0.1:8322/x', { ...app, host: '127.0.0.1:8322' }), true);
  for (const other of [{ standalone: false }, { kind: 'mac' }, { kind: 'other' }]) assert.equal(ownLink(`https://${host}/`, { ...app, ...other }), false);
  // The one place that draws a link of a message or a file asks.
  assert.match(src('Markdown.jsx'), /return strands\(n\.href\) \? <span key=\{i\}>\{words\}<\/span> : <a key=\{i\} href=\{n\.href\}/);
});

test('a text in the page: Markdown by the Files\' reader, any other as it is, and none of it is ever more than text', () => {
  const evil = '# Beds\n\n<script>x()</script>\n\n[a](javascript:x())\n\n| A | B |\n|---|---|\n| 1 | 2 |\n';
  const view = sentView(MD, false);
  assert.deepEqual([view.title, view.folder, view.name], ['garden-plan.md', 'From Jarvis · 12 KB', null]);
  assert.match(sentView(TXT, true).folder, /^On your message · /);
  const md = sentPaper(view, MD, bytes(evil));
  assert.deepEqual(bodyParts(md).map(p => p.type), ['h', 'md', 'table']);
  assert.equal(md.note, null);
  const plain = sentPaper(sentView(TXT, false), TXT, bytes(evil));
  assert.deepEqual(bodyParts(plain), [{ type: 'plain', text: evil }]);
  assert.deepEqual(bodyParts(sentPaper(view, TXT, bytes(' \n'))), [], 'an empty one is said to be');
  // A name that ends in .md is Markdown too, where the type only says text.
  assert.equal(sentPaper(view, { ...TXT, name: 'Notes.MD' }, bytes('x')).plain, false);
  // The one place that draws a plain part gives it to React as text.
  assert.match(src('Papers.jsx'), /case 'plain': return <pre key=\{i\} className="o-paper-plain">\{p\.text\}<\/pre>;/);
});

test('a very long file: its start to the end of a line, and words that say how much', () => {
  const view = sentView(TXT, false), line = 'The far bed wants less water.\n';
  const long = line.repeat(Math.ceil(SHOWN_MAX / line.length) + 50);
  const p = sentPaper(view, TXT, bytes(long));
  assert.ok(p.text.length <= SHOWN_MAX && p.text.length > SHOWN_MAX - line.length && p.text.endsWith('water.'));
  assert.equal(p.note, `Only the start of this file is shown here: ${p.text.length.toLocaleString('en-US')} of its ${long.length.toLocaleString('en-US')} characters.`);
  assert.equal(sentPaper(view, TXT, bytes(`a\n${'x'.repeat(SHOWN_MAX - 2)}`)).note, null, 'one that just fits');
  // One line longer than all that is shown, cut in the middle of a character of two halves.
  const wide = sentPaper(view, TXT, bytes(`abc${'\u{1F33F}'.repeat(10)}`), 6);
  assert.ok(wide.text.isWellFormed() && wide.text.startsWith('abc\u{1F33F}') && wide.note !== null);
  // A short first line and then a huge one: the cut is at the limit, not after the first line. A break near the end is taken.
  const lone = sentPaper(view, TXT, bytes(`Title\n${'x'.repeat(SHOWN_MAX * 2)}`));
  assert.equal(lone.text.length, SHOWN_MAX);
  assert.equal(sentPaper(view, TXT, bytes(`${'x'.repeat(95)}\n${'y'.repeat(50)}`), 100).text.length, 95);
  assert.equal(sentPaper(view, TXT, bytes(`${'x'.repeat(80)}\n${'y'.repeat(50)}`), 100).text.length, 100);
  // Said over the text and where it ends.
  assert.equal(src('Papers.jsx').match(/\{paper\?\.note && /g).length, 2);
  assert.equal(sentProblem(status(410)), 'This file is no longer kept.');
  assert.match(sentProblem(new TypeError('x')), /could not be reached/);
});

test('the bytes come from the route that was there, and an error holds none of them', async t => {
  const had = globalThis.fetch;
  t.after(() => { globalThis.fetch = had; });
  const asked = [];
  globalThis.fetch = async (url, o) => { asked.push([url, o.method, o.cache, o.signal instanceof AbortSignal]); return new Response('soil'); };
  assert.equal(new TextDecoder().decode(await attachmentBytes('0a1b')), 'soil');
  assert.deepEqual(asked, [['/api/chat/attachments/0a1b', undefined, 'no-store', true]]);
  globalThis.fetch = async () => new Response('soil', { status: 410 });
  await assert.rejects(attachmentBytes('0a1b'), e => e.status === 410 && !e.message.includes('soil'));
});

test('on the page: a link to a file is drawn only where the way out is a link', () => {
  const dir = new URL('../src/orbit/', import.meta.url);
  const links = readdirSync(dir).filter(f => f.endsWith('.jsx')).flatMap(f => src(f).split('\n').filter(l => /href=\{attachmentUrl\(/.test(l)).map(l => [f, l.trim()]));
  assert.deepEqual(links.map(([f]) => f).sort(), ['FileChip.jsx', 'FileHand.jsx', 'PasteChip.jsx']);
  for (const [f, l] of links) { assert.match(l, /^(?:if \((?:does|way) === 'link'\) return|\{way === 'link' &&) <a /, f); assert.match(l, / download=\{/, f); }
  // Nothing else puts a file's address in the view, and no text of a file becomes an address.
  for (const f of readdirSync(dir).filter(f => /\.jsx?$/.test(f))) assert.doesNotMatch(src(f), /window\.open\(|createObjectURL\((?:file|bytes)|location[^\n]*attachmentUrl/, f);
});

test('on the page: the chip opens the one sheet, its Share has the text already, and the focus goes back to the chip', () => {
  assert.match(src('FileChip.jsx'), /aria-haspopup="dialog" aria-label=\{label\} onClick=\{e => openSent\(a, mine, e\.currentTarget\)\}/);
  const sheet = src('PaperSheet.jsx');
  assert.ok(sheet.includes('const read = useSentText(view, file);') && sheet.includes('hand={<FileHand file={file} bytes={read.bytes} />}'));
  assert.ok(sheet.indexOf('{hand}') < sheet.indexOf('>Close</button>'));
  assert.match(src('FileHand.jsx'), /useHand\(file, bytes\)/);
  const hand = src('useHand.js');
  assert.ok(hand.includes('beginHand({ view: window, own: e.currentTarget, stop, over: mine.signal })') && hand.includes('late: hand.late,'));
  assert.match(src('paperNames.js'), /if \(file\) el\.focus\(\{ preventScroll: true \}\);/);
  // A device taken off the list keeps no file of the thread open over its pairing screen.
  assert.match(src('Chat.jsx'), /useEffect\(\(\) => closeSent, \[\]\);/);
});
