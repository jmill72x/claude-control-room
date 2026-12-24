// A held message whose uploads the server no longer has (src/lib/orbit/send-files.js; board
// 3076dfea): sent again with its files, or not at all, and never twice. Everything is invented;
// `server` below keeps the real one's rules (server/lib/chat-routes.mjs: the clientId first, then
// the uploads, then the late rule), which chat-page-files.test.mjs runs for real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sendWithFiles, uploadsGone, withoutGone, unsentLine, withPicked, shownFiles, bytesOf, GONE_AGAIN, inTime, READY_MS } from '../src/lib/orbit/send-files.js';
import { MAX_FILES, STALE_SEND_MS, isStaleRefusal } from '../src/lib/orbit/chat.js';

const NOW = new Date(2026, 11, 22, 15, 0).getTime();
const HOUR = 3600e3;
const refusal = (status, body) => Object.assign(new Error(body.error), { status, body });
const photo = (n, over = {}) => ({ name: `p${n}.jpg`, blob: new Blob([`photo ${n}`], { type: 'image/jpeg' }), ...over });
const unreadable = (type = 'image/jpeg') => ({ type, size: 9, arrayBuffer: async () => { throw Object.assign(new Error('gone'), { name: 'NotFoundError' }); } });
const pending = (files, over = {}) => ({ clientId: 'p_one', text: 'The new shelf', at: NOW - 2 * HOUR, replyTo: null, files, attachmentIds: [], voice: null, ...over });

function server({ old = false, now = NOW } = {}) {
  const s = { held: new Map(), stored: new Map(), uploads: [], sends: [], n: 0, failUpload: () => null, afterStore: () => {} };
  s.upload = async (blob, name) => {
    s.uploads.push(name);
    const bad = s.failUpload(s.uploads.length, name);
    if (bad) throw bad;
    const id = `up${++s.n}`;
    s.held.set(id, { name, type: blob.type, words: await blob.text() });
    return { id };
  };
  s.send = async body => {
    s.sends.push(body);
    if (s.stored.has(body.clientId)) return { id: s.stored.get(body.clientId).id, duplicate: true };
    const gone = body.attachmentIds.filter(id => !s.held.has(id));
    if (gone.length > 0) throw refusal(400, { error: 'an attachment id is unknown or belongs to another device', ...(old ? {} : { gone }) });
    if (!body.confirmed && now - body.composedAt > STALE_SEND_MS) throw refusal(409, { error: 'late', stale: true });
    s.stored.set(body.clientId, { id: `m${s.stored.size + 1}`, ...body, files: body.attachmentIds.map(id => s.held.get(id).words) });
    for (const id of body.attachmentIds) s.held.delete(id);
    s.afterStore();
    return { id: s.stored.get(body.clientId).id };
  };
  return s;
}
const go = (s, m, over = {}) => sendWithFiles(m, { confirmed: true, upload: s.upload, send: s.send, patch: p => Object.assign(m, p), ...over });

test('photos the server let go of go up again, and the message goes once, whole and still late', async () => {
  for (const old of [false, true]) {
    const s = server({ old });
    const m = pending([photo(1), photo(2)], { attachmentIds: ['x1', 'x2'] });
    assert.deepEqual(await go(s, m), { id: 'm1' });
    assert.deepEqual(s.uploads, ['p1.jpg', 'p2.jpg']);
    const [stored] = s.stored.values();
    assert.deepEqual([s.stored.size, stored.files, stored.composedAt, stored.confirmed, stored.text], [1, ['photo 1', 'photo 2'], NOW - 2 * HOUR, true, 'The new shelf']);
    assert.deepEqual(m.attachmentIds, ['up1', 'up2'], 'the bubble holds the new ids');
  }
});

test('only the ones it let go of go up again', async () => {
  const s = server();
  s.held.set('kept', { words: 'photo 2' });
  const m = pending([photo(1), photo(2), photo(3)], { attachmentIds: ['x1', 'kept', 'x3'] });
  await go(s, m);
  assert.deepEqual(s.uploads, ['p1.jpg', 'p3.jpg']);
  assert.deepEqual([...s.stored.values()][0].files, ['photo 1', 'photo 2', 'photo 3'], 'in their order');
});

test('an upload that fails halfway sends nothing; the next tap uploads only the rest', async () => {
  const s = server();
  s.failUpload = n => (n === 2 ? new TypeError('Load failed') : null);
  const m = pending([photo(1), photo(2), photo(3)], { attachmentIds: ['x1', 'x2', 'x3'] });
  await assert.rejects(go(s, m), /Load failed/);
  assert.deepEqual([s.stored.size, m.attachmentIds], [0, ['up1', null, null]]);
  assert.equal(s.sends.length, 1, 'the one that was told of them, and none with a photo missing');
  s.failUpload = () => null;
  await go(s, m);
  assert.deepEqual(s.uploads, ['p1.jpg', 'p2.jpg', 'p2.jpg', 'p3.jpg']);
  assert.deepEqual([s.stored.size, [...s.stored.values()][0].files], [1, ['photo 1', 'photo 2', 'photo 3']]);
});

test('an answer that is lost, and the tap after it: one message, and no photo goes up again', async () => {
  const s = server();
  s.afterStore = () => { throw new TypeError('Load failed'); };
  const m = pending([photo(1)], { attachmentIds: ['x1'] });
  await assert.rejects(go(s, m), /Load failed/);
  assert.deepEqual(await go(s, m), { id: 'm1', duplicate: true });
  assert.deepEqual([s.stored.size, s.uploads], [1, ['p1.jpg']]);
});

test('a photo this page no longer has: nothing goes up and nothing is sent', async () => {
  for (const blob of [unreadable(), undefined]) {
    const s = server();
    const m = pending([photo(1), photo(2, { blob })], { attachmentIds: ['x1', 'x2'] });
    await assert.rejects(go(s, m), err => err.lost.length === 1 && err.lost[0] === 1 && err.words === null);
    assert.deepEqual([s.uploads, s.stored.size, s.sends.length], [[], 0, 1]);
  }
  // Also one that never went up.
  const s = server();
  await assert.rejects(go(s, pending([photo(1, { blob: unreadable() })])), err => err.lost[0] === 0);
  assert.equal(s.sends.length, 0);
});

test('a first try that finds them gone uploads again, and a late one still waits for the tap', async () => {
  const s = server();
  const m = pending([photo(1)], { attachmentIds: ['x1'] });
  await assert.rejects(go(s, m, { confirmed: false }), isStaleRefusal);
  assert.equal(s.stored.size, 0);
  await go(s, m);
  assert.deepEqual([s.uploads.length, s.stored.size], [1, 1], 'the upload made meanwhile is used');
});

test('gone twice in one try ends it, with words, and the next tap starts anew', async () => {
  const s = server();
  const upload = async (...a) => { const up = await s.upload(...a); s.held.clear(); return up; };
  const m = pending([photo(1)], { attachmentIds: ['x1'] });
  await assert.rejects(go(s, m, { upload }), err => err.message === GONE_AGAIN);
  assert.deepEqual([s.uploads.length, s.stored.size, m.attachmentIds], [1, 0, [null]]);
  await go(s, m);
  assert.equal(s.stored.size, 1);
});

test('a refusal that is about something else is no reason to upload, nor is one for a message with no file', async () => {
  const s = server();
  s.held.set('here', { words: 'photo 1' });
  const no = refusal(400, { error: 'text must be a string of at most 8000 characters' });
  await assert.rejects(go(s, pending([photo(1)], { attachmentIds: ['here'] }), { send: async () => { throw no; } }), err => err === no);
  const odd = refusal(400, { error: 'an attachment id is unknown', gone: [] });
  let sends = 0;
  await assert.rejects(go(s, pending([]), { send: async () => { sends++; throw odd; } }), err => err === odd);
  assert.deepEqual([s.uploads, sends], [[], 1]);
});

test('a file the server won\'t take is asked for again, in its words; a busy server is not such a refusal', async () => {
  for (const status of [413, 415]) {
    const s = server();
    s.failUpload = n => (n === 2 ? refusal(status, { error: 'the Mac could not convert it' }) : null);
    const m = pending([photo(1), photo(2)]);
    await assert.rejects(go(s, m), err => err.lost.join() === '1' && err.words === 'the Mac could not convert it');
    assert.deepEqual([m.attachmentIds, s.sends.length], [['up1', null], 0]);
  }
  for (const status of [429, 503, 500]) {
    const s = server();
    s.failUpload = () => refusal(status, { error: 'later' });
    await assert.rejects(go(s, pending([photo(1)])), err => err.lost === undefined && err.status === status);
  }
});

test('a voice note is heard again under its new id; not heard, it goes as the audio and the words', async () => {
  const note = { name: 'voice-note.m4a', kind: 'audio', blob: new Blob(['audio'], { type: 'audio/mp4' }) };
  for (const [heard, voice] of [[true, { id: 'up1' }], [false, undefined]]) {
    const s = server();
    const asked = [];
    const m = pending([note, photo(1)], { attachmentIds: ['x1', 'x2'], voice: { id: 'x1' } });
    await go(s, m, { heard: async id => { asked.push(id); return heard; } });
    assert.deepEqual([asked, [...s.stored.values()][0].voice, m.voice], [['up1'], voice, voice ?? null]);
  }
  // Audio that goes alone is no note, and is not listened to.
  await go(server(), pending([note], { attachmentIds: ['x1'] }), { heard: async () => assert.fail('asked') });
});

test('what the refusal names', () => {
  assert.equal(uploadsGone(refusal(400, { error: 'x', gone: ['a'] })), true);
  assert.equal(uploadsGone(refusal(400, { error: 'an attachment id is unknown or belongs to another device' })), true, 'a server from before it');
  for (const e of [refusal(409, { error: 'x', gone: ['a'] }), refusal(400, { error: 'x' }), new TypeError('Load failed'), null]) assert.equal(uploadsGone(e), false);
  assert.deepEqual(withoutGone(['a', 'b', 'c'], ['b']), ['a', null, 'c']);
  for (const none of [undefined, [], ['z']]) assert.deepEqual(withoutGone(['a', 'b'], none), [null, null]);
});

test('the bytes that go up are the page\'s own copy, with their type', async () => {
  const b = new Blob(['x'], { type: 'image/heic' });
  const copy = await bytesOf(b);
  assert.deepEqual([copy === b, copy.type, await copy.text()], [false, 'image/heic', 'x']);
  assert.equal(await bytesOf(unreadable()), null);
});

test('the bubble says what is missing, keeps the words, and has no Send now until it is there', () => {
  const m = (over = {}) => ({ clientId: 'p_one', at: NOW - 2 * HOUR, text: 'The new shelf', failed: true, files: [photo(1), photo(2)], attachmentIds: ['a', 'b'], ...over });
  assert.deepEqual(unsentLine(m({ lost: [0, 1] }), NOW), { line: 'Written 1:00 PM, not sent: this page no longer has its photos. Your words are kept.', action: 'Add the photos again', pick: true });
  assert.deepEqual(unsentLine(m({ lost: [1] }), NOW), { line: 'Written 1:00 PM, not sent: this page no longer has 1 of its 2 files. Your words are kept.', action: 'Add the photo again', pick: true });
  assert.deepEqual(unsentLine(m({ lost: [0], files: [photo(1, { kind: 'pdf' })], text: '' }), NOW), { line: 'Written 1:00 PM, not sent: this page no longer has its file.', action: 'Add the file again', pick: true });
  assert.deepEqual(unsentLine(m({ lost: [0], files: [photo(1)], at: NOW, error: 'the Mac could not convert it. Send a JPEG.' }), NOW), { line: 'Not sent: the Mac could not convert it. Send a JPEG. Your words are kept.', action: 'Choose another photo', pick: true });
  assert.deepEqual(unsentLine(m({ lost: [], picked: true }), NOW), { line: 'Written 1:00 PM. Ready to send.', action: 'Send now', pick: false });
  assert.equal(unsentLine(m({ lost: [1], picked: true }), NOW).action, 'Add the photo again', 'one of two is back');
  assert.deepEqual(unsentLine(m({ picked: true, at: NOW }), NOW), { line: 'Ready to send.', action: 'Send now', pick: false });
  assert.deepEqual(unsentLine(m({ error: 'Load failed' }), NOW), { line: 'Written 1:00 PM, not sent: Load failed', action: 'Send now', pick: false });
});

test('a file that is never ready is given up and said, and one that is goes through', async () => {
  assert.equal(READY_MS, 30e3);
  assert.equal(await inTime(Promise.resolve('jpeg')), 'jpeg');
  await assert.rejects(inTime(Promise.reject(new Error('no such file'))), /^Error: no such file$/);
  await assert.rejects(inTime(new Promise(() => {}), 20), /it took longer than 0\.02 seconds\. Add it again$/);
  assert.match(readFileSync(new URL('../src/orbit/photo.js', import.meta.url), 'utf8'), /export const prepareFile = \(file, kind\) => inTime\(ready\(file, kind\)\);/);
});

test('photos picked again take the places of the lost ones; more go after them, up to the limit', () => {
  const m = { files: [photo(1), photo(2), photo(3)], attachmentIds: ['a', 'b', 'c'], lost: [0, 2] };
  const names = r => r.files.map(f => f.name);
  const one = withPicked(m, [photo(8)]);
  assert.deepEqual([names(one), one.attachmentIds, one.lost, one.picked], [['p8.jpg', 'p2.jpg', 'p3.jpg'], [null, 'b', null], [2], true]);
  const more = withPicked(m, [photo(7), photo(8), photo(9), photo(10)]);
  assert.deepEqual([names(more), more.attachmentIds, more.lost], [['p7.jpg', 'p2.jpg', 'p8.jpg', 'p9.jpg'], [null, 'b', null, null], []]);
  assert.equal(more.files.length, MAX_FILES);
  assert.deepEqual(more.attachments, shownFiles(more.files, more.attachmentIds));
  assert.equal(m.files[0].name, 'p1.jpg', 'the bubble it came from is as it was');
  // A voice note is one while its audio is there.
  const note = { files: [{ ...photo(0), kind: 'audio' }, photo(1)], attachmentIds: ['a', 'b'], voice: { id: 'a' } };
  assert.deepEqual([withPicked({ ...note, lost: [1] }, [photo(8)]).voice, withPicked({ ...note, lost: [0] }, [photo(8)]).voice], [{ id: 'a' }, null]);
  assert.equal(unsentLine({ ...note, at: NOW, failed: true, lost: [0] }, NOW).action, 'Add the file again');
});

test('then they go, with the ones that were still there', async () => {
  const s = server();
  s.held.set('b', { words: 'photo 2' });
  const m = pending([photo(1, { blob: unreadable() }), photo(2)], { attachmentIds: [null, 'b'], lost: [0] });
  Object.assign(m, withPicked(m, [photo(8)]));
  await go(s, m);
  assert.deepEqual([...s.stored.values()][0].files, ['photo 8', 'photo 2']);
});

test('one try at a time for a message, and a missing file has no way to send', () => {
  const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  const hook = read('useChat.js'), chat = read('Chat.jsx');
  assert.match(hook, /if \(sendingRef\.current\.has\(clientId\)\) return;\n {4}sendingRef\.current\.add\(clientId\);/, 'before anything awaits');
  assert.match(hook, /\} finally \{\n {6}sendingRef\.current\.delete\(clientId\);\n {4}\}/);
  assert.equal(hook.match(/api\.sendMessage/g).length, 1, 'sent in one place only');
  assert.match(chat, /onClick=\{\(\) => \(said\.pick \? pickRef\.current\.click\(\) : chat\.retry\(m\.clientId\)\)\}/);
});
