// The page's one voice note (src/lib/orbit/voice-desk.js): it goes on when Chat is left, its words go
// once and only where they belong, its recording with nothing else, and nothing is sent. Over a made-up
// recorder, Mac and box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createVoiceDesk } from '../src/lib/orbit/voice-desk.js';
import { noteForSend } from '../src/lib/orbit/voice.js';

const KITE = { type: 'story', id: 'kite', shown: 'a', title: 'A kite?' };
const ITEM = { type: 'item', id: 'shed', title: 'The shed' };
const turn = () => new Promise(ok => setImmediate(ok));
const settled = async () => { for (let i = 0; i < 8; i++) await turn(); };

function rig({ mic = async () => null } = {}) {
  const t = { now: 1e6, hidden: false, ref: null, boxes: { message: '', kite: '' }, heard: { state: 'running' }, up: null, taken: true, uploads: 0, sent: [], signal: null, askedOf: null, asked: 0, live: 0, tick: null, recorders: [], naps: [] };
  class Recorder {
    static isTypeSupported() { return true; }
    constructor(stream) { this.stream = stream; this.state = 'inactive'; t.recorders.push(this); }
    start(ms) { this.every = ms; this.state = 'recording'; }
    data(n) { this.ondataavailable({ data: new Blob([new Uint8Array(n)]) }); }
    stop() { this.state = 'inactive'; queueMicrotask(() => this.onstop()); }
  }
  const desk = createVoiceDesk({
    media: () => ({ async getUserMedia() { await mic(); t.live += 1; return { getTracks: () => [{ stop() { t.live -= 1; } }] }; } }),
    Recorder: () => Recorder, hidden: () => t.hidden,
    upload: async (blob, name, signal) => { t.uploads += 1; t.sent.push(blob); t.signal = signal; if (t.up) await t.up; return { id: `note-${t.uploads}`, bytes: 30 }; },
    status: async id => { t.asked += 1; t.askedOf = id; if (t.heard instanceof Error) throw t.heard; return t.heard; },
    over: () => ({ ref: t.ref, replyTo: null }), used: () => t.ref !== null || t.boxes.message !== '', bring: () => false, // (orbit-note-about.test.js has the page's own box)
    keep(q, text) {
      if (t.taken === false) return false;
      const k = q === null ? 'message' : q.id;
      t.boxes[k] = `${t.boxes[k]} ${text}`.trim();
      desk.settle(); // a box tells of its change at once, in the middle of this
      return true;
    },
    now: () => t.now, sleep: ms => new Promise(ok => t.naps.push(() => { t.now += ms; ok(); })),
    every: fn => { t.tick = fn; return 1; }, stopEvery: () => { t.tick = null; }
  });
  const second = async () => { for (const ok of t.naps.splice(0)) ok(); await settled(); };
  const record = async (q = null) => { await desk.start(q); t.now += 3000; t.recorders.at(-1).data(30); };
  return { t, desk, second, record, note: () => desk.get().note };
}

test('left while it is written out: the words are in the message when he is back, with the recording', async () => {
  const { t, desk, second, record, note } = rig();
  await record(); desk.stop(); await settled();
  assert.equal(note().phase, 'transcribing');
  desk.leave(); await second();
  assert.deepEqual([note().phase, desk.noting()], ['transcribing', 'message'], 'it goes on');
  t.heard = { state: 'done', text: 'Buy the oak.', seconds: 3 }; await second();
  assert.deepEqual([t.boxes.message, note().phase, note().merged], ['Buy the oak.', 'ready', true]);
  assert.equal(noteForSend(note(), t.boxes.message).transcribed, true);
  desk.settle(); desk.settle();
  assert.equal(t.boxes.message, 'Buy the oak.', 'once');
});

test('left during the upload: the same', async () => {
  const { t, desk, second, record, note } = rig();
  let done; t.up = new Promise(ok => { done = ok; });
  await record(); desk.stop(); await settled();
  assert.equal(note().phase, 'uploading');
  desk.leave(); done(); await settled();
  t.heard = { state: 'done', text: 'Buy the oak.' }; await second();
  assert.equal(t.boxes.message, 'Buy the oak.');
});

test('left while it records: the microphone ends at once, and what was recorded is written out', async () => {
  const { t, desk, second, record, note } = rig();
  await record();
  assert.deepEqual([t.live, t.recorders[0].every, note().phase], [1, 1000, 'recording']);
  desk.leave(); await settled();
  assert.deepEqual([t.live, t.tick, note().phase, note().why, note().ms], [0, null, 'transcribing', 'left', 3000]);
  t.heard = { state: 'done', text: 'Half a thought' }; await second();
  assert.equal(t.boxes.message, 'Half a thought');
});

test('left at the microphone\'s question: there is nothing yet, and a late yes opens no microphone', async () => {
  let yes; const { t, desk, note } = rig({ mic: () => new Promise(ok => { yes = ok; }) });
  desk.start(null); await settled();
  assert.equal(note().phase, 'asking');
  desk.leave(); assert.equal(note().phase, 'idle');
  yes(); await settled();
  assert.deepEqual([t.live, t.recorders.length, note().phase], [0, 0, 'idle']);
});

test('the microphone starts only if the page is in sight as it is given, whatever was before', async () => {
  let yes; const mic = () => new Promise(ok => { yes = ok; });
  const { t, desk, note } = rig({ mic });
  desk.start(null); await settled(); t.hidden = true; desk.stop('hidden'); yes(); await settled();
  assert.deepEqual([t.live, t.recorders.length, note().phase, desk.noting()], [0, 0, 'idle', false], 'out of sight: never');
  // Hidden by the browser's own question, say, and back before the answer: one tap records.
  t.hidden = false; desk.start(null); await settled(); t.hidden = true; desk.stop('hidden'); assert.equal(note().phase, 'asking');
  t.hidden = false; yes(); await settled(); assert.deepEqual([t.live, note().phase], [1, 'recording']);
  // Hidden right after the start.
  t.recorders[0].data(30); t.hidden = true; desk.stop('hidden'); await settled();
  assert.deepEqual([t.live, note().phase, note().why], [0, 'transcribing', 'hidden'], 'it ends, and is kept');
  // Hidden and back, but he left Chat meanwhile.
  const b = rig({ mic }); b.desk.start(null); await settled(); b.t.hidden = true; b.desk.stop('hidden'); b.t.hidden = false; b.desk.leave(); yes(); await settled();
  assert.deepEqual([b.t.live, b.t.recorders.length, b.note().phase], [0, 0, 'idle']);
});

test('one that failed with nothing in it is no message: not in Chat, and gone once he left', async () => {
  const no = async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); };
  const a = rig({ mic: no }); await a.desk.start(null);
  assert.deepEqual([a.note().phase, a.desk.noting()], ['failed', false]);
  a.desk.stop('hidden'); assert.equal(a.note().phase, 'failed', 'a look at another app leaves it to be read');
  a.desk.leave(); assert.equal(a.note().phase, 'idle');
  // One with a recording can still go: it stays, and counts.
  const c = rig(); await c.record(); c.desk.stop(); await settled(); c.t.heard = { state: 'failed', problem: 'No words.' }; await c.second();
  c.desk.leave(); assert.deepEqual([c.note().phase, c.desk.noting()], ['failed', 'message']);
});

test('begun for the question: its words go there, whatever stands over the box by then, and its recording nowhere', async () => {
  const { t, desk, second, record, note } = rig();
  t.ref = KITE; await record(KITE); desk.leave(); await settled();
  assert.equal(desk.noting(), 'answer');
  t.ref = ITEM; desk.settle();
  assert.equal(desk.noting(), 'answer', 'nothing is put in the box while it is written out, whatever stands there');
  t.heard = { state: 'done', text: 'It flew off.' }; await second();
  assert.deepEqual([t.boxes, note().phase, desk.get().kept], [{ message: '', kite: 'It flew off.' }, 'idle', true]);
  desk.leave(); assert.equal(desk.get().kept, false, 'said until he leaves Chat again');
});
test('and with nothing over the box its row shows them; under its question the note stays', async () => {
  const a = rig(); a.t.ref = KITE; await a.record(KITE); a.desk.stop(); await settled();
  a.t.ref = null; a.t.heard = { state: 'done', text: 'It flew off.' }; await a.second();
  assert.deepEqual([a.t.boxes.kite, a.note().phase, a.desk.get().kept], ['It flew off.', 'idle', false]);
  const b = rig(); b.t.ref = KITE; await b.record(KITE); b.desk.stop(); await settled();
  b.t.heard = { state: 'done', text: 'It flew off.' }; await b.second();
  assert.deepEqual([b.t.boxes.kite, b.note().phase, b.desk.noting()], ['It flew off.', 'ready', 'answer']);
  b.t.ref = ITEM; b.desk.settle();
  assert.deepEqual([b.note().phase, b.t.boxes.message, b.desk.noting()], ['idle', '', false], 'then another thing: no recording goes with it');
});
test('one that failed stays by the box, whatever stands there, and keeps the box free', async () => {
  const { t, desk, second, record, note } = rig();
  t.ref = KITE; await record(KITE); desk.stop(); await settled();
  t.heard = { state: 'failed', problem: 'No words.' }; await second();
  t.ref = ITEM; desk.settle();
  assert.deepEqual([note().phase, note().problem, desk.noting()], ['failed', 'No words.', false]);
});

test('words that are not taken stay with the note and are tried again with each change; none is written twice', async () => {
  const { t, desk, second, record, note } = rig();
  await record(); desk.stop(); await settled();
  t.taken = false; t.boxes.message = 'Typed.'; t.heard = { state: 'done', text: 'Said.' }; await second();
  assert.deepEqual([note().phase, note().merged, t.boxes.message, noteForSend(note(), 'Typed.')], ['ready', false, 'Typed.', null]);
  desk.settle(); assert.equal(note().merged, false);
  t.taken = true; desk.settle(); desk.settle();
  assert.deepEqual([note().merged, t.boxes.message], [true, 'Typed. Said.']);
});
test('nothing heard: nothing to put anywhere, and the recording can go', async () => {
  const { t, desk, second, record, note } = rig();
  t.taken = false; await record(); desk.stop(); await settled();
  t.heard = { state: 'done', text: '' }; await second();
  assert.deepEqual([note().phase, note().merged, noteForSend(note(), '').transcribed], ['ready', true, false]);
});

test('Remove, and the end of the pairing, end it wherever it is: no words come later', async () => {
  for (const end of ['cancel', 'forget']) {
    const a = rig(); await a.record(); a.desk[end](); await settled();
    assert.deepEqual([a.t.live, a.t.uploads, a.note().phase], [0, 0, 'idle'], end);
    const b = rig(); let done; b.t.up = new Promise(ok => { done = ok; });
    await b.record(); b.desk.stop(); await settled(); b.desk[end](); done(); await settled();
    assert.deepEqual([b.note().phase, b.t.naps.length], ['idle', 0], end);
    const c = rig(); await c.record(); c.desk.stop(); await settled(); c.desk[end]();
    c.t.heard = { state: 'done', text: 'Late.' }; await c.second();
    assert.deepEqual([c.note().phase, c.t.boxes.message, c.desk.noting()], ['idle', '', false], end);
  }
});

const offline = () => ({ then: (ok, no) => no(new Error('offline')) });
// One whose upload failed, with nothing on the Mac.
async function unsent(q = null) {
  const g = rig(); g.t.up = offline(); await g.record(q); g.desk.stop(); await settled();
  assert.equal(g.note().phase, 'failed'); g.t.up = null; return g;
}

test('an upload that failed: one tap takes the same recording, once, and its words to what it was begun for', async () => {
  const { t, desk, second, note } = await unsent();
  assert.deepEqual([note().id ?? null, note().ms, desk.noting()], [null, 3000, 'message']);
  assert.match(note().problem, /could not be uploaded: the Mac did not answer\./);
  desk.leave(); desk.stop('hidden'); desk.settle(); await second(); await second();
  assert.deepEqual([t.uploads, note().phase], [1, 'failed'], 'never by itself, and it stays as he leaves Chat');
  await desk.start(null); assert.equal(t.recorders.length, 1, 'no new note over it');
  desk.again(); desk.again(); await settled(); desk.again(); await settled();
  assert.deepEqual([t.uploads, t.sent[1] === t.sent[0], t.sent[1].size, note().phase], [2, true, 30, 'transcribing'], 'a double tap is one');
  t.heard = { state: 'done', text: 'Buy the oak.' }; await second();
  assert.deepEqual([t.boxes.message, note().phase], ['Buy the oak.', 'ready']);
  desk.again(); await settled(); await second(); desk.settle();
  assert.deepEqual([t.uploads, t.boxes.message], [2, 'Buy the oak.'], 'once it went there is nothing to try');
  desk.cancel(); assert.equal(note().blob, undefined);
});

test('tried again for the question, with another thing over the box: its words go to the question', async () => {
  const { t, desk, second, note } = await unsent(KITE);
  t.ref = ITEM; desk.settle(); assert.equal(desk.noting(), false);
  desk.again(); await settled(); assert.equal(desk.noting(), 'answer');
  t.heard = { state: 'done', text: 'It flew off.' }; await second();
  assert.deepEqual([t.boxes, note().phase], [{ message: '', kite: 'It flew off.' }, 'idle']);
});

test('one he removed, or of a device not paired any more, is gone: no tap and no upload under way brings it back', async () => {
  for (const end of ['cancel', 'forget']) {
    const a = await unsent(); a.desk[end](); a.desk.again(); await settled();
    assert.deepEqual([a.t.uploads, a.note()], [1, { phase: 'idle', for: null }], end);
    const b = await unsent(); let done; b.t.up = new Promise(ok => { done = ok; });
    b.desk.again(); await settled(); assert.equal(b.t.signal.aborted, false);
    b.desk[end](); assert.equal(b.t.signal.aborted, true, 'the upload ends with it'); done(); await settled(); await b.second();
    assert.deepEqual([b.note().phase, b.t.boxes.message, b.t.asked], ['idle', '', 0], end);
  }
});

test('one the Mac has: its copy is asked for first, and only one without words is followed by another', async () => {
  const failed = async () => { const g = rig(); await g.record(); g.desk.stop(); await settled(); g.t.heard = { state: 'failed', problem: 'No words.' }; await g.second(); assert.deepEqual([g.note().phase, g.note().id], ['failed', 'note-1']); return g; };
  // The words are there by now.
  const a = await failed(); a.t.heard = { state: 'done', text: 'Buy the oak.' }; a.desk.again(); await settled();
  assert.deepEqual([a.t.uploads, a.t.askedOf, a.t.boxes.message, a.note().phase], [1, 'note-1', 'Buy the oak.', 'ready']);
  // It is still at it.
  const b = await failed(); b.t.heard = { state: 'running' }; b.desk.again(); await settled();
  assert.deepEqual([b.t.uploads, b.note().phase, b.note().id], [1, 'transcribing', 'note-1']);
  // It has none: another copy, whose words count.
  const c = await failed(); c.desk.again(); await settled(); assert.deepEqual([c.t.uploads, c.note().id], [2, 'note-2']);
  c.t.heard = { state: 'done', text: 'Buy the ash.' }; await c.second(); assert.deepEqual([c.t.askedOf, c.t.boxes.message], ['note-2', 'Buy the ash.']);
  // The Mac can't be reached, or the copy does not get there: the first is still there to go alone.
  const d = await failed(); d.t.heard = new Error('offline'); d.desk.again(); await settled();
  assert.deepEqual([d.t.uploads, d.note().phase, d.note().id, d.note().problem], [1, 'failed', 'note-1', 'The Mac could not be reached.']);
  d.t.heard = { state: 'failed' }; d.t.up = offline(); d.desk.again(); await settled();
  assert.deepEqual([d.t.uploads, d.note().phase, d.note().id, Boolean(d.note().blob)], [2, 'failed', 'note-1', true]);
  assert.equal(noteForSend(d.note(), '').id, 'note-1');
  d.t.up = { then: (ok, no) => no(Object.assign(new Error('at most 8 files can wait to be sent'), { status: 429 })) }; d.desk.again(); await settled();
  assert.equal(d.note().problem, 'The note could not be uploaded: at most 8 files can wait to be sent');
  // It expired there.
  const e = await failed(); e.t.heard = Object.assign(new Error('gone'), { status: 404 }); e.t.up = offline(); e.desk.again(); await settled();
  assert.deepEqual([e.t.uploads, e.note().phase, e.note().id ?? null], [2, 'failed', null]);
  assert.equal(noteForSend(e.note(), 'typed'), null, 'what he types goes without it');
});

test('the recording is in the page\'s memory and nowhere else', () => {
  const read = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const code = ['lib/orbit/voice-desk.js', 'lib/orbit/voice.js', 'orbit/voiceDesk.js'].map(f => read(f).replace(/^\s*\/\/.*$/gm, '')).join('\n');
  assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|caches\b|console\.|createObjectURL|FileReader|tell\(|noted\(/);
});

test('a second note does not begin over one that is there; one that never reached the Mac makes room', async () => {
  const { t, desk, second, record, note } = rig();
  await record(); await desk.start(null);
  assert.equal(t.recorders.length, 1);
  desk.stop(); await settled(); await desk.start(null);
  assert.equal(note().phase, 'transcribing');
  t.heard = { state: 'done', text: 'One.' }; await second(); await desk.start(null);
  assert.deepEqual([note().phase, t.recorders.length], ['ready', 1]);
  const gone = rig(); await gone.desk.start(null); gone.desk.stop(); await settled();
  assert.deepEqual([gone.note().phase, gone.note().problem], ['failed', 'Nothing was recorded.']);
  await gone.record(); assert.equal(gone.note().phase, 'recording');
});

test('the 5 minutes, a recorder that breaks, a microphone refused, a request that drops, a note that expired', async () => {
  const cap = rig(); await cap.record(); cap.t.now += 299e3; cap.t.tick(); await settled();
  assert.deepEqual([cap.note().why, cap.note().ms, cap.t.live], ['cap', 300e3, 0]);
  const broke = rig(); await broke.record(); const r = broke.t.recorders[0]; r.onerror(); r.onstop(); await settled();
  assert.deepEqual([broke.t.uploads, broke.t.live, broke.note().phase], [1, 0, 'transcribing'], 'what it had, once');
  const no = rig({ mic: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); } });
  await no.desk.start(null); assert.match(no.note().problem, /may not use the microphone/);
  const drop = rig(); await drop.record(); drop.desk.stop(); await settled();
  drop.t.heard = new Error('offline'); await drop.second(); assert.equal(drop.note().phase, 'transcribing');
  drop.t.heard = Object.assign(new Error('gone'), { status: 404 }); await drop.second();
  assert.deepEqual([drop.note().phase, drop.note().id], ['failed', null]);
  const slow = rig(); await slow.record(); slow.desk.stop(); await settled();
  for (let i = 0; i < 91; i++) await slow.second();
  assert.match(slow.note().problem, /took too long/);
  assert.equal(slow.t.asked, 90);
});
