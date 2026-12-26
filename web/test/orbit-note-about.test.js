// What a voice note was begun with (src/lib/orbit/note-about.js): a note that failed keeps the thing it is
// about and the message it replies to past another message, and its words come back with them or wait. Over
// the page's own box (chat-draft.js, out-box.js) and a made-up recorder and Mac.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDraft } from '../src/lib/orbit/chat-draft.js';
import { sendBody } from '../src/lib/orbit/chat.js';
import { createOutBox } from '../src/lib/orbit/out-box.js';
import { noteAbout, noteApart } from '../src/lib/orbit/note-about.js';
import { createVoiceDesk } from '../src/lib/orbit/voice-desk.js';
import { mergeTranscript, noteForSend, noteStuck } from '../src/lib/orbit/voice.js';

const SHED = { type: 'item', id: 'shed', title: 'The shed door.', shown: 'a' };
const POND = { type: 'item', id: 'pond', title: 'The pond', shown: 'b' };
const KITE = { type: 'story', id: 'kite', shown: 'a', title: 'A kite?' };
const THREAD = [{ id: 'm_paint', text: 'Blue or green?' }, { id: 'm_pump', text: 'Shall I stop the pump?' }];
const settled = async () => { for (let i = 0; i < 8; i++) await new Promise(ok => setImmediate(ok)); };
const plain = s => s.replace(/[\u2068\u2069]/g, '');

function rig() {
  const t = { now: 1e12, fails: true, uploads: 0, heard: { state: 'done', text: 'Yes, do that.' }, naps: [], messages: THREAD, rec: null };
  const draft = createDraft();
  const box = createOutBox({ draft, setTimer: () => 1, clearTimer: () => {} });
  class Recorder {
    static isTypeSupported() { return true; }
    constructor() { this.state = 'inactive'; t.rec = this; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; queueMicrotask(() => this.onstop()); }
  }
  const desk = createVoiceDesk({
    media: () => ({ getUserMedia: async () => ({ getTracks: () => [] }) }), Recorder: () => Recorder, hidden: () => false,
    upload: async () => { t.uploads += 1; if (t.fails) throw new Error('offline'); return { id: `note-${t.uploads}`, bytes: 30 }; },
    status: async () => t.heard, over: draft.get, used: () => draft.get().ref !== null || draft.get().text !== '', bring: box.over,
    keep(q, text, was, written) { draft.setText(have => mergeTranscript(have, text)); draft.set({ ...(was ? { was } : {}), written }); return true; }, // as keepNote (storyBox.js; orbit-story-row.test.js)
    now: () => t.now, sleep: () => new Promise(ok => t.naps.push(ok)), every: () => 1, stopEvery: () => {}
  });
  draft.subscribe(() => { desk.settle(); box.noting(desk.noting()); });
  desk.subscribe(() => box.noting(desk.noting()));
  const second = async () => { for (const ok of t.naps.splice(0)) ok(); await settled(); };
  const view = () => noteAbout(desk.get().note, draft.get(), { files: draft.get().files.length, messages: t.messages });
  const fail = async (quote = null) => { await desk.start(null, quote); t.rec.ondataavailable({ data: new Blob(['oak']) }); desk.stop(); await settled(); assert.equal(desk.get().note.phase, 'failed'); };
  // As the composer's Send, in its order: a note that is on no Mac stays.
  const sendTyped = text => { draft.setText(text); draft.setText(''); draft.setFiles([]); draft.setReplyTo(null); draft.setRef(null); };
  return { t, draft, box, desk, second, view, fail, sendTyped, note: () => desk.get().note };
}
const over = d => [d.text, d.ref?.id ?? null, d.replyTo];

test('a note about an item, past another message: Try again puts the item back, with its words under it', async () => {
  const { t, draft, box, desk, second, view, fail, sendTyped, note } = rig();
  draft.setRef(SHED); await fail(); t.now += 3600e3;
  assert.equal(view(), null, 'the box says it still');
  sendTyped('Water the ferns.');
  assert.equal(note().phase, 'failed'); assert.equal(noteApart(note(), draft.get()), true);
  assert.deepEqual([plain(view().line), view().waits], ['Recorded about: The shed door. Try again puts that back over the box.', false]);
  assert.equal(box.used(), false, 'the box is free meanwhile');
  t.fails = false; desk.again(); desk.again(); await settled();
  assert.deepEqual([over(draft.get()), box.get().held, box.get().noting, t.uploads], [['', 'shed', null], true, 'message', 2], 'the item first, once, and the tap sends nothing');
  await second();
  assert.deepEqual([over(draft.get()), note().merged, draft.get().ref], [['Yes, do that.', 'shed', null], true, SHED], 'the item as he saw it');
  assert.equal(noteApart(note(), draft.get()), false);
  // Jarvis hears when it was said: an old yes is no answer to a new question.
  const voice = noteForSend(note(), draft.get().text);
  assert.equal(voice.written, 1e12);
  const body = sendBody({ clientId: 'p_1_abcdef', text: 'Yes, do that.', at: t.now, ref: draft.get().ref, written: voice.written }, { confirmed: true });
  assert.deepEqual([body.composedAt, body.ref], [1e12, { type: 'item', id: 'shed', shown: 'a' }]);
  // The note taken off, its words left: they are no newer for it.
  desk.cancel();
  assert.deepEqual([note().phase, draft.get().text, draft.get().written], ['idle', 'Yes, do that.', 1e12]);
  sendTyped('Water the ferns.'); assert.equal(draft.get().written, null);
});

test('the same item in other words is another: the note waits, says so, and brings back the one it was about', async () => {
  const { t, draft, desk, second, view, fail, sendTyped } = rig();
  const NEW = { ...SHED, shown: 'c' };
  draft.setRef(SHED); await fail(); sendTyped('Water the ferns.'); draft.setRef(NEW); t.fails = false;
  assert.deepEqual([plain(view().line), view().waits], ['Recorded about: The shed door. What it was about has changed since. To try again, send or clear what is in the box first.', true]);
  desk.again(); await settled(); assert.deepEqual([t.uploads, draft.get().ref], [1, NEW]);
  draft.setRef(null); desk.again(); await settled(); draft.setRef(null); draft.setRef(NEW); await second();
  assert.deepEqual(over(draft.get()), ['', 'shed', null]); assert.equal(draft.get().ref, NEW, 'nothing under the new words');
  assert.equal(plain(view().line), 'Recorded about: The shed door. What it was about has changed since. Its words go in the box with that once nothing else is there.');
  // Its own copy, with the old print: the server sees by it that the item changed, and Jarvis is told.
  draft.setRef(null); assert.deepEqual([over(draft.get()), draft.get().ref], [['Yes, do that.', 'shed', null], SHED]);
  // A post has no print; the same post is the same.
  const post = { type: 'post', id: 'p1', title: 'Frost' }, note = { phase: 'failed', blob: {}, about: { ref: post, replyTo: null } };
  assert.equal(noteApart(note, { ref: { ...post, shown: null }, replyTo: null }), false);
});

test('a note that replies to a message keeps the reply the same way', async () => {
  const { t, draft, desk, second, view, fail, sendTyped } = rig();
  draft.setReplyTo('m_paint'); await fail('Blue or green?'); sendTyped('Water the ferns.');
  assert.equal(plain(view().line), 'Recorded as a reply to: Blue or green? Try again puts that back over the box.');
  t.fails = false; desk.again(); await settled(); await second();
  assert.deepEqual(over(draft.get()), ['Yes, do that.', null, 'm_paint']);
});

test('with another thing, reply or words in the box it waits, and nothing of either is mixed', async () => {
  for (const [put, off] of [[d => d.setRef(POND), d => d.setRef(null)], [d => d.setReplyTo('m_pump'), d => d.setReplyTo(null)], [d => d.setText('Hello'), d => d.setText('')], [d => d.setFiles([{}]), d => d.setFiles([])], [d => d.setRef(KITE), d => d.setRef(null)]]) {
    const { t, draft, desk, view, fail, sendTyped } = rig();
    draft.setRef(SHED); await fail(); sendTyped('Water the ferns.'); put(draft); t.fails = false;
    const was = over(draft.get());
    assert.deepEqual([plain(view().line), view().waits], ['Recorded about: The shed door. To try again, send or clear what is in the box first.', true]);
    desk.again(); await settled();
    assert.deepEqual([t.uploads, over(draft.get()), desk.get().note.phase], [1, was, 'failed']);
    off(draft); assert.equal(view().waits, false);
    desk.again(); await settled(); assert.deepEqual([t.uploads, draft.get().ref], [2, SHED]);
  }
});

test('another thing put over the box while it is tried again: the words wait, and come with their own', async () => {
  const { t, draft, desk, second, view, fail, note } = rig();
  draft.setRef(SHED); await fail(); t.fails = false; desk.again(); await settled();
  draft.setRef(POND); await second();
  assert.deepEqual([over(draft.get()), noteStuck(note())], [['', 'pond', null], true]);
  assert.equal(plain(view().line), 'Recorded about: The shed door. Its words go in the box with that once nothing else is there.');
  draft.setRef(null);
  assert.deepEqual([over(draft.get()), note().merged], [['Yes, do that.', 'shed', null], true]);
  // From then on it is his message: what he takes off is off.
  draft.setRef(null); desk.settle();
  assert.deepEqual([over(draft.get()), view()], [['Yes, do that.', null, null], null]);
});

test('a note begun with nothing over the box goes under nothing else either', async () => {
  const { t, draft, desk, second, view, fail, sendTyped } = rig();
  await fail(); sendTyped('Water the ferns.'); assert.equal(view(), null);
  draft.setRef(POND);
  assert.deepEqual([plain(view().line), view().waits], ['Recorded for a message of its own. To try again, send or clear what is in the box first.', true]);
  desk.again(); await settled(); assert.equal(t.uploads, 1);
  // With the question of the day over the box it goes to the message behind it, as before.
  draft.setRef(KITE); assert.equal(view(), null); draft.setRef(null);
  t.fails = false; desk.again(); await settled(); await second();
  assert.deepEqual(over(draft.get()), ['Yes, do that.', null, null]);
});

test('the message it replied to is gone: it says so, and the words come back marked, not bare', async () => {
  const { t, draft, desk, second, view, fail, sendTyped } = rig();
  draft.setReplyTo('m_paint'); await fail('Blue or green'); sendTyped('Water the ferns.'); t.messages = [];
  assert.deepEqual([plain(view().line), view().lost], ["Recorded as a reply to: Blue or green. That message is gone from this thread, so Jarvis won't be told of it. Try again brings the words back.", true]);
  draft.setText('Hello'); assert.equal(view().waits, true); desk.again(true); await settled();
  assert.deepEqual([t.uploads, draft.get().text], [1, 'Hello'], 'never into words he typed for something else'); draft.setText('');
  t.fails = false; desk.again(view().lost); await settled(); await second();
  assert.deepEqual([over(draft.get()), draft.get().was], [['Yes, do that.', null, null], { title: 'Blue or green', at: 1e12 }]);
  // The reply that is not drawn any more is no reason to wait.
  const b = rig(); b.draft.setReplyTo('m_paint'); await b.fail('Blue or green'); b.t.fails = false; b.desk.again(true); await settled(); await b.second();
  assert.deepEqual([over(b.draft.get()), b.draft.get().was.title], [['Yes, do that.', null, null], 'Blue or green']);
});

test('the recording alone goes only with what it was begun with', async () => {
  const { t, draft, desk, second, fail, sendTyped, note } = rig();
  draft.setRef(SHED); await fail(); sendTyped('Water the ferns.');
  t.fails = false; t.heard = { state: 'done', text: '' }; desk.again(); await settled(); draft.setRef(POND); await second();
  assert.equal(noteApart(note(), draft.get()), true, 'no part of a message about the pond');
  draft.setRef(null); assert.equal(draft.get().ref, SHED); assert.equal(noteApart(note(), draft.get()), false);
});

test('a note that never failed is his as before: what he puts over the box goes with it', async () => {
  const { t, draft, desk, second, view, note } = rig(); t.fails = false;
  await desk.start(null); t.rec.ondataavailable({ data: new Blob(['oak']) }); desk.stop(); await settled();
  draft.setRef(POND); await second();
  assert.deepEqual([over(draft.get()), view(), noteForSend(note(), 'x').written, draft.get().written], [['Yes, do that.', 'pond', null], null, undefined, null]);
});

test('a note that is on no Mac takes no file\'s place, and waits for one', () => {
  const note = { phase: 'failed', for: null, blob: {}, about: { ref: null, replyTo: null, quote: null } };
  const bare = createDraft().get();
  assert.equal(noteAbout(note, bare, { files: 3, messages: [] }), null);
  assert.deepEqual(noteAbout(note, bare, { files: 4, messages: [] }), { waits: true, line: 'A message takes 4 files. Take one off to try again.' });
  assert.equal(noteAbout({ ...note, id: 'x' }, bare, { files: 3, messages: [] }), null);
  const chat = readFileSync(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8');
  // One that is made or on its way takes one, or the fourth file added meanwhile would make a fifth.
  assert.match(chat, /const held = files\.length \+ preparing \+ \(!strayed && \(notePending\(note\) \|\| \(noteHeld && note\.id\)\) \? 1 : 0\);/);
  assert.match(chat, /heldRef\.current = held;/); assert.match(chat, /intake\(list, heldRef\.current\)/);
  assert.match(chat, /disabled=\{begunWith\?\.waits === true\} onClick=\{\(\) => desk\.again\(begunWith\?\.lost === true\)\}>\{AGAIN\}/);
  assert.match(chat, /\{begunWith && <p className="o-chat-sub">\{begunWith\.line\}<\/p>\}/);
  assert.match(chat, /const box = \{ text: plain, files, ref, replyTo: replyTo\?\.id \?\? null \};/);
  assert.match(readFileSync(new URL('../src/orbit/voiceDesk.js', import.meta.url), 'utf8'), /over: draft\.get,[^\n]*\n\s*bring: outBox\.over, keep: keepNote/);
});
