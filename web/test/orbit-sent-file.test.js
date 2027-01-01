// A file on a message in Chat never takes the page away (src/lib/orbit/sent-file.js, FileChip.jsx, FileHand.jsx,
// PaperSheet.jsx). The share sheet is a pretend one, and every file is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { canHand, chipOf, HAND_MS, HAND_SAYS, handOver, sentPaper, sentProblem, sentView, SHOWN_MAX, wayOut } from '../src/lib/orbit/sent-file.js';
import { deviceKind } from '../src/lib/orbit/device-check.js';
import { bodyParts } from '../src/lib/orbit/papers.js';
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

test('a text in the page: Markdown by the Files\' reader, any other as it is, and none of it is ever more than text', () => {
  const evil = '# Beds\n\n<script>x()</script>\n\n[a](javascript:x())\n\n| A | B |\n|---|---|\n| 1 | 2 |\n';
  const view = sentView(MD, false);
  assert.deepEqual([view.title, view.folder, view.name], ['garden-plan.md', 'From Jarvis · 12 KB', null]);
  assert.match(sentView(TXT, true).folder, /^From you · /);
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
  assert.match(src('paperNames.js'), /if \(file\) el\.focus\(\{ preventScroll: true \}\);/);
  // A device taken off the list keeps no file of the thread open over its pairing screen.
  assert.match(src('Chat.jsx'), /useEffect\(\(\) => closeSent, \[\]\);/);
});
