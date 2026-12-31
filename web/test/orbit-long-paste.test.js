// A paste too long for a message goes as a file, whole (src/lib/orbit/long-paste.js). Everything is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chipWords, cleanPaste, isPaste, KEPT, pasteFile, PASTE_CHECK, PASTE_LINE, PASTED_TWICE, roomFor, takePaste } from '../src/lib/orbit/long-paste.js';
import { fileLabel, isPasted, MAX_FILES, MAX_TEXT, PASTED_NAME, PASTED_TYPE, quoteLine } from '../src/lib/orbit/chat.js';
import { REF_TEXT_MAX } from '../src/lib/orbit/ask-about.js';
import { handPaste, pasteInto } from '../src/lib/orbit/copy.js';
import { sendWithFiles, shownFiles, unsentLine } from '../src/lib/orbit/send-files.js';

const src = name => readFileSync(new URL(`../src/orbit/${name}`, import.meta.url), 'utf8');
const MOST = 100_000;
const garden = size => 'The far bed wants less water. '.repeat(Math.ceil(size / 30)).slice(0, size);
const photo = n => ({ name: `p${n}.jpg`, blob: new Blob(['x'], { type: 'image/jpeg' }) });

test('a paste that does not fit becomes a file with all of it, and says so with its size', async () => {
  const clip = garden(14_200);
  const r = takePaste({ clip, files: [], most: MOST });
  assert.equal(r.note, `14,200 characters: too long for a message, so it goes as a file. ${PASTE_CHECK}`);
  assert.ok(isPaste(r.file));
  assert.deepEqual([r.file.name, r.file.blob.type, await r.file.blob.text()], [PASTED_NAME, PASTED_TYPE, clip]);
  assert.equal(chipWords(r.file), 'Pasted text \u00b7 14,200 characters');
  // One that a message could hold, but not this one any more.
  assert.match(takePaste({ clip: garden(900), most: MOST }).note, /^900 characters: more than still fits in this message, so it goes as a file\./);
  // Ten thousand emoji, no half of one lost.
  const wide = '\u{1F331}'.repeat(10_000);
  assert.equal(await takePaste({ clip: wide, most: MOST }).file.blob.text(), wide);
});

test('the limits: the server\'s size, four files, never the same text twice; nothing is taken then, and the words say why', () => {
  assert.ok(takePaste({ clip: 'x'.repeat(MOST), most: MOST }).file);
  const long = takePaste({ clip: 'x'.repeat(MOST + 1), most: MOST });
  assert.deepEqual([long.file, long.note], [null, 'That is 100,001 characters, and one paste can have 100,000 at most. Nothing was added. Copy it in parts and paste them one after the other.']);
  const full = takePaste({ clip: garden(9000), files: [], held: MAX_FILES, most: MOST });
  assert.deepEqual([full.file, full.note], [null, 'That is 9,000 characters, too long for the box, and this message has its 4 files already. Nothing was added. Send it first, or take a file out, then paste again.']);
  assert.ok(takePaste({ clip: garden(9000), held: MAX_FILES - 1, most: MOST }).file);
  assert.equal(takePaste({ clip: garden(9000), files: [1, 2, 3, 4].map(photo), most: MOST }).file, null, 'counted by itself when nobody says');
  const one = pasteFile(garden(9000));
  assert.deepEqual(takePaste({ clip: garden(9000), files: [one], most: MOST }), { file: null, note: PASTED_TWICE });
  assert.ok(takePaste({ clip: garden(9001), files: [one], most: MOST }).file, 'another one goes beside it');
});

test('a server that says no limit takes no paste: the box refuses as it did', () => {
  for (const most of [undefined, null, 0, true, '100000', NaN]) assert.equal(takePaste({ clip: garden(9000), most }), null, String(most));
  assert.equal(takePaste({ clip: ' \n\t'.repeat(4000), most: MOST }), null, 'nor does a blank one become a file');
});

test('what nobody sees goes, and nothing else does', () => {
  assert.equal(cleanPaste('a\r\nb\rc\u000bd\u0000e\u0007f\tg\u000ch\u007f'), 'a\nb\nc\ndef\tg\u000ch');
  const kept = '  Row 1\u00a0\u2013 "caf\u00e9"\n\n\u{1F331} | a | b |\n';
  assert.equal(cleanPaste(kept), kept, 'spaces at its ends too');
});

test('beside a paste there is a little less room for his own words, for the server\'s line about it', () => {
  assert.equal(roomFor({}), MAX_TEXT);
  assert.equal(roomFor({ files: [photo(1)] }), MAX_TEXT);
  assert.equal(roomFor({ files: [photo(1), pasteFile('x')] }), MAX_TEXT - PASTE_LINE);
  assert.equal(roomFor({ ref: { type: 'item' } }), REF_TEXT_MAX);
  assert.equal(roomFor({ ref: { type: 'item' }, files: [pasteFile('x')] }), REF_TEXT_MAX - PASTE_LINE);
});

test('Paste the result hands on what did not fit, whole', () => {
  const clip = `${'row ok\n'.repeat(2000)}end`;
  assert.equal(pasteInto({ draft: '', clip, command: 'c' }).over, clip);
  assert.equal('over' in pasteInto({ draft: '', clip: 'row ok', command: 'c' }), false);
  assert.equal(handPaste({ text: '', start: 0, end: 0, clip: garden(MAX_TEXT) }), null, 'what fits goes into the box as ever');
});

test('on its way: the text goes up under its own type, and one the server refuses is never swapped for another file', async () => {
  const up = [], text = garden(9000), sent = [];
  const pending = over => ({ clientId: 'p_1_aaaaaa', text: 'See this', at: 1, files: [photo(1), pasteFile(text)], attachmentIds: [], ...over });
  const go = (m, upload) => sendWithFiles(m, { upload, send: async b => { sent.push(b); return { id: 'm1' }; } });
  await go(pending(), async (blob, name) => { up.push([name, blob.type, await blob.text()]); return { id: `u${up.length}` }; });
  assert.deepEqual(up[1], [PASTED_NAME, PASTED_TYPE, text]);
  assert.deepEqual([sent[0].text, sent[0].attachmentIds], ['See this', ['u1', 'u2']], 'his words alone are the text');
  // A browser that lost what is behind the Blob still has the words.
  const dead = { ...pasteFile(text), blob: { type: PASTED_TYPE, size: 9, arrayBuffer: async () => { throw new Error('gone'); } } };
  up.length = 0;
  await go(pending({ files: [dead] }), async blob => { up.push(await blob.text()); return { id: 'u' }; });
  assert.deepEqual(up, [text]);
  for (const status of [413, 415]) {
    const no = Object.assign(new Error('not that'), { status });
    const err = await go(pending({ files: [pasteFile(text)] }), async () => { throw no; }).catch(e => e);
    assert.ok(err === no && err.lost === undefined, 'it stays with its bubble');
    const other = await go(pending({ files: [photo(1)] }), async () => { throw no; }).catch(e => e);
    assert.deepEqual(other.lost, [0], 'a photo is asked for again, as ever');
  }
  assert.equal(unsentLine({ failed: true, files: [pasteFile(text)], error: 'not that', lost: [], at: Date.now() }).action, 'Retry');
});

test('in the thread it is called Pasted text, by the server\'s name and type together', () => {
  const a = { name: PASTED_NAME, type: PASTED_TYPE };
  assert.equal(fileLabel(a), 'Pasted text');
  for (const other of [{ ...a, type: 'application/pdf' }, { ...a, name: 'notes.txt' }, null]) assert.equal(isPasted(other), false);
  assert.equal(fileLabel({ ...a, name: 'notes.txt' }), 'notes.txt');
  assert.equal(quoteLine({ from: 'jeff', kind: 'chat', text: '', attachments: [a] }), 'Pasted text');
  assert.equal(quoteLine({ from: 'jeff', kind: 'chat', text: '', attachments: [{ name: 'p.jpg', type: 'image/jpeg' }] }), 'Photo');
  assert.deepEqual(shownFiles([pasteFile('caf\u00e9')], ['u1']), [{ id: 'u1', name: PASTED_NAME, type: PASTED_TYPE, bytes: 5 }]);
});

// ---- where it is wired: the components have no tests of their own ----

test('the box: a paste, a dropped text and Paste the result all go this way, and an answer\'s box none of them', () => {
  const chat = src('Chat.jsx');
  assert.match(chat, /takePaste\(\{ clip, files: draft\.get\(\)\.files, held: heldRef\.current, most: chat\.status\?\.paste \}\)/);
  assert.match(chat, /if \(answer\) return; \/\/ no paste is cut[^\n]*\n\s*if \(tooLong\(clip, start, end\)\) e\.preventDefault\(\);/);
  assert.match(chat, /if \(answer \|\| dragHasFiles\(e\.dataTransfer\)\) return;/);
  assert.match(chat, /if \(r\.over !== undefined && asFile\(r\.over\)\) return;/);
  assert.match(chat, /if \(answer \|\| !tooLong\(clip, start, end\)\) addFiles\(files\)/, 'a picture of the text does not hide the text');
  assert.match(chat, /roomFor\(\{ ref, files \}\)/);
  assert.equal(KEPT, 'Kept on this device until it is sent.');
  assert.match(chat, /files\.some\(isPaste\) && <p className="o-chat-sub" role="status">\{pasteKept \? KEPT : NOT_KEPT\}<\/p>/, 'one line under the chip, whether it is kept or not');
  assert.match(src('chatApi.js'), /blob\.type === PASTED_TYPE \? \{ 'X-Jos-Paste': '1' \} : \{\}/);
});
