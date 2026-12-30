// Question of the day on the page (src/lib/orbit/story-question.js, StoryQuestion.jsx,
// storyDesk.js; board 4ecc6e0d, NEXT §178): his words, the parts of a long answer, the card's
// words, and a tapped notification. The server's half is server/test/story-question.test.mjs.
// Every question and answer is invented; the storage and the server are the test's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  HOLD_MS, INTERRUPTED, LATE, NO_STORY, OFF_NOTE, PARTS_MAX, PART_MAX, STORY_KEY, TOO_LONG, UNSURE, cleanStory, createStoryDesk, dayWord, goesTo, splitParts, storyLine, storyMark, storyView, timeProblem, timeWord
} from '../src/lib/orbit/story-question.js';
import { createPlainDesk, plainKey } from '../src/lib/orbit/plain-words.js';
import { refOn } from '../src/lib/orbit/ask-about.js';
import { parseRoute } from '../src/lib/orbit/page.js';
import { STORY_IN_CHAT } from '../src/lib/orbit/story-place.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 5, 1, 9, 41).getTime(); // Mon, Jun 1, 2026
const KITE = { id: 'kite', shown: 'a'.repeat(16), text: 'Tell me about a time a kite got away.' };
const CANOE = { id: 'canoe', shown: 'b'.repeat(16), text: 'Tell me about a time a canoe sank.' };
const said = (over = {}) => ({ day: '2026-06-01', mode: 'ask', question: KITE, time: '09:30', zone: 'UTC', skips: 0, to: ['A phone', 'A tablet'], online: true, ...over });
const fail = (status, body = null) => Object.assign(new Error('x'), { status, body });
const tick = () => new Promise(ok => setImmediate(ok));

// A device: its storage outlives the page. `open()` is a page of it, with its own desk.
function device({ story = said(), send = async () => ({ id: 'm_1' }), get = null, set = null } = {}) {
  const kept = new Map();
  const d = {
    now: NOW, story, sent: [], sets: [], send, timers: [], full: false, broken: false,
    get: get ?? (async () => ({ story: d.story })), set: set ?? (async () => ({ story: d.story })),
    storage: {
      getItem: k => { if (d.broken) throw new Error('no storage'); return kept.has(k) ? kept.get(k) : null; },
      setItem: (k, v) => { if (d.broken || d.full) throw new Error('full'); if (!d.drops) kept.set(k, v); },
      removeItem: k => { if (d.broken) throw new Error('no storage'); kept.delete(k); }
    },
    kept: () => (kept.has(STORY_KEY) ? JSON.parse(kept.get(STORY_KEY)).drafts : []),
    raw: v => kept.set(STORY_KEY, v),
    settle: () => { for (const f of d.timers.splice(0)) f(); },
    open() {
      const desk = createStoryDesk({
        api: { get: () => d.get(), set: b => { d.sets.push(b); return d.set(b); }, send: b => { d.sent.push(b); return d.send(b); } },
        store: () => d.storage, now: () => d.now, zone: () => 'Europe/Oslo', setTimer: fn => { d.timers.push(fn); }
      });
      const view = () => storyView(desk.get(), d.now);
      const box = id => view()?.boxes.find(b => b.id === id) ?? null;
      const type = (q, text) => desk.write({ id: q.id, shown: q.shown, question: q.text }, text);
      return { desk, view, box, type, send: async id => { d.settle(); await desk.send(id); d.settle(); } };
    }
  };
  return d;
}
const LONG = Array.from({ length: 1000 }, (_, i) => `Sentence number ${i}.${i % 30 === 29 ? '\n\n' : ' '}`).join('');

// ---- parts ----

test('a long answer in parts: joined they are the text to the letter, each fits, and the cuts are at a paragraph, a sentence or a word', () => {
  const words = 'word '.repeat(3000), solid = 'x'.repeat(12_001), faces = String.fromCodePoint(0x1f600).repeat(6000);
  for (const text of ['Short.', LONG, words, solid, faces, `x${faces}`, 'é'.repeat(5001)]) {
    const parts = splitParts(text);
    assert.equal(parts.join(''), text);
    assert.ok(parts.every(p => p.length <= PART_MAX && p.trim() !== '' && p.isWellFormed()));
  }
  assert.equal(splitParts('Short.').length, 1);
  assert.ok(splitParts(LONG).slice(0, -1).every(p => p.endsWith('.\n\n')));
  assert.ok(splitParts(LONG.replaceAll('\n\n', ' ')).slice(0, -1).every(p => p.endsWith('. ')));
  assert.ok(splitParts(words).slice(0, -1).every(p => p.endsWith('word ')));
  assert.deepEqual([splitParts(''), splitParts('  \n '), splitParts(' '.repeat(PART_MAX * 3))], [[], [], []]);
  assert.ok(splitParts('x'.repeat(PART_MAX * PARTS_MAX)).length === PARTS_MAX);
});

// ---- his words ----

test('every change is in the storage at once: a reload, a closed page and a new one have the words, with their question', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  for (const text of ['I', 'It', 'It fell in the sea.']) { p.type(KITE, text); assert.equal(d.kept()[0].text, text); }
  const again = d.open();
  assert.equal(again.view(), null, 'not before the server has said that this device is paired');
  await again.desk.load();
  assert.deepEqual([again.box('kite').text, again.box('kite').note, again.box('kite').canSend], ['It fell in the sea.', null, true]);
  // The day goes on without him: tomorrow's question, a swap, an answer elsewhere, the night, off.
  for (const over of [{ question: CANOE }, { mode: 'answered', question: null, sent: { at: NOW, queued: false }, next: '2026-06-02' }, { mode: 'closed', question: null }, { mode: 'none', question: null }, { mode: 'stopped', question: null, why: 'skips' }, { mode: 'unread', question: null }, { mode: 'skipped', question: null, next: '2026-06-02' }]) {
    d.story = said(over);
    await again.desk.load(); d.settle();
    const b = again.box('kite');
    assert.deepEqual([b.text, b.question, b.today, b.canSend, b.any], ['It fell in the sea.', KITE.text, false, true, true], over.mode ?? 'another');
  }
  d.story = said({ question: CANOE });
  await again.desk.load(); d.settle();
  again.type(CANOE, 'It sank.');
  assert.deepEqual(again.view().boxes.map(b => [b.id, b.today]), [['canoe', true], ['kite', false]]);
  await again.send('kite');
  assert.deepEqual([d.sent.map(s => [s.text, s.ref.id]), d.kept().map(k => k.id)], [[['It fell in the sea.', 'kite']], ['canoe']]);
});

test('a page that can\'t store says so and still sends', async () => {
  for (const how of ['full', 'broken', 'drops']) {
    const d = device();
    d[how] = true;
    const p = d.open();
    await p.desk.load();
    assert.equal(p.view().unkept, false, 'not before there are words');
    p.type(KITE, 'It fell.');
    assert.deepEqual([p.view().unkept, p.box('kite').text], [true, 'It fell.'], how);
    await p.send('kite');
    assert.deepEqual([d.sent[0].text, p.view().boxes[0].text], ['It fell.', '']);
  }
});

test('they leave the box only when the server has them: every refusal keeps them and says why, and Send again is the same message', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell.');
  for (const [err, note] of [[fail(undefined), UNSURE], [fail(409, { error: 'x', stale: true }), LATE], [fail(503, { error: 'the list could not be read' }), 'Not sent. The list could not be read'], [fail(409, { error: 'It is gone.', storyGone: true }), 'Not sent. It is gone.'], [fail(500), 'Not sent: the server answered 500. Your words are still here.']]) {
    d.send = async () => { throw err; };
    await p.send('kite');
    assert.deepEqual([p.box('kite').text, p.box('kite').note, d.kept()[0].text, p.box('kite').canSend], ['It fell.', note, 'It fell.', true]);
    d.now += 60e3;
  }
  d.send = async () => ({ id: 'm_1', duplicate: true });
  await p.send('kite');
  assert.deepEqual([new Set(d.sent.map(s => s.clientId)).size, new Set(d.sent.map(s => s.composedAt)).size, d.sent.map(s => s.confirmed), d.kept()], [1, 1, [false, true, true, true, true, true], []]);
  assert.match(d.sent[0].clientId, /^[A-Za-z0-9_.:-]{1,80}$/);
  assert.deepEqual(d.sent[0].ref, { type: 'story', id: 'kite', shown: KITE.shown });
});

test('words changed after a send that failed are another message', async () => {
  const d = device({ send: async () => { throw fail(undefined); } });
  const p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell.');
  await p.send('kite');
  d.now += 1000;
  p.type(KITE, 'It fell twice.');
  assert.equal(p.box('kite').note, null);
  await p.send('kite');
  assert.ok(d.sent[0].clientId !== d.sent[1].clientId && d.sent[1].composedAt === d.now && d.sent[1].confirmed === false);
});

test('a page that closed in the middle of a send: the words are back, it says so, and Send again is the same message', async () => {
  const d = device({ send: () => new Promise(() => {}) });
  const p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell.');
  d.settle();
  void p.desk.send('kite');
  await tick();
  assert.deepEqual([p.box('kite').label, p.box('kite').canSend], ['Sending…', false]);
  p.type(KITE, 'lost?');
  assert.equal(p.box('kite').text, 'It fell.', 'the box takes nothing while it goes');
  d.send = async () => ({ id: 'm_1' });
  const q = d.open();
  await q.desk.load();
  assert.deepEqual([q.box('kite').text, q.box('kite').note], ['It fell.', INTERRUPTED]);
  await q.send('kite');
  assert.deepEqual([d.sent[0].clientId === d.sent[1].clientId, d.sent[1].confirmed, d.kept()], [true, true, []]);
});

test('a long answer goes in parts: what is stored leaves the box, a failure keeps the rest, and nothing goes twice or missing', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  p.type(KITE, LONG);
  const n = splitParts(LONG).length;
  assert.ok(n >= 4);
  assert.equal(p.box('kite').more, `This is long, so it goes to Jarvis in ${n} parts, one after another.`);
  const stored = new Map();
  let calls = 0;
  d.send = async b => { calls += 1; if (calls === 3) { stored.set(b.clientId, b); throw fail(undefined); } stored.set(b.clientId, b); return { id: 'm_1' }; };
  await p.send('kite');
  assert.equal(p.box('kite').text, splitParts(LONG).slice(2).join(''));
  assert.deepEqual([p.box('kite').more, p.box('kite').note], [`2 of ${n} parts are with Jarvis. The rest is here.`, UNSURE]);
  const q = d.open(); // closed and opened again in between
  await q.desk.load();
  await q.send('kite');
  assert.deepEqual([[...stored.values()].map(b => b.text).join('') === LONG, stored.size, d.kept()], [true, n, []]);
  assert.deepEqual([...stored.values()].map(b => [b.ref.part, b.ref.parts]), Array.from({ length: n }, (_, i) => [i + 1, n]));
});

test('an answer that fits in eight full parts fits: short parts are cut fuller where they must be, and what goes on after a failure is cut the same', async () => {
  const para = n => `${'Then the kite went up. '.repeat(Math.ceil(n / 23)).slice(0, n - 3)}.\n\n`;
  const limit = PART_MAX * PARTS_MAX;
  // Paragraphs of 3,400 letters made parts of one each, so Send stopped at about 27,200.
  const text = para(3400).repeat(12).slice(0, limit);
  assert.equal(text.length, limit);
  for (const n of [27_201, 30_000, 34_001, 38_500, limit]) {
    const some = text.slice(0, n), parts = splitParts(some);
    assert.ok(parts.length <= PARTS_MAX && parts.join('') === some && parts.every(p => p.length <= PART_MAX), String(n));
  }
  // The cuts stay at a paragraph as long as they can.
  assert.ok(splitParts(text.slice(0, 27_201 + 3400)).slice(0, 4).every(p => p.endsWith('\n\n')));
  assert.deepEqual(splitParts(para(3400).repeat(5)), Array(5).fill(para(3400)), 'and one that fits as it was is cut as it was');
  // It fails at each part in turn; a long blank stretch in it is no part and changes no cut.
  const gap = `${para(3400).repeat(2)}${' '.repeat(5600)}Short.\n\n${para(3400).repeat(7)}`.slice(0, limit);
  for (const whole of [text, gap]) {
    const n = splitParts(whole).length;
    assert.ok(n <= PARTS_MAX);
    for (let at = 1; at <= n; at++) {
      const d = device();
      const p = d.open();
      await p.desk.load();
      p.type(KITE, whole);
      assert.equal(p.box('kite').canSend, true);
      const stored = new Map();
      let calls = 0;
      d.send = async b => { calls += 1; if (!stored.has(b.clientId)) stored.set(b.clientId, b.text); if (calls === at) throw fail(undefined); return { id: 'm_1' }; };
      await p.send('kite');
      assert.equal(p.box('kite').canSend, true, 'and the rest fits too');
      await p.send('kite');
      assert.deepEqual([stored.size, [...stored.values()].join('').replace(/ {9,}/g, '') === whole.replace(/ {9,}/g, ''), d.kept()], [n, true, []], String(at));
    }
  }
});

test('blanks after the last word are no part of their own, and are gone with it', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  p.type(KITE, `${'x'.repeat(PART_MAX)}${' '.repeat(7000)}`);
  await p.send('kite');
  assert.deepEqual([d.sent.length, d.kept(), p.box('kite').text], [1, [], '']);
});

test('longer than an answer can be: Send is off, it says so, and the words stay', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  const text = 'x'.repeat(PART_MAX * PARTS_MAX + 1);
  p.type(KITE, text);
  assert.deepEqual([p.box('kite').canSend, p.box('kite').note, p.box('kite').text === text], [false, TOO_LONG, true]);
  await p.send('kite');
  assert.equal(d.sent.length, 0);
  p.type(KITE, text.slice(1));
  assert.equal(p.box('kite').canSend, true);
});

test('two pages of one device show the same words, and one that was sent in the one is gone from the other', async () => {
  const d = device();
  const [p, q] = [d.open(), d.open()];
  await p.desk.load(); await q.desk.load();
  p.type(KITE, 'It fell.');
  q.desk.sync();
  assert.equal(q.box('kite').text, 'It fell.');
  await q.send('kite');
  p.desk.sync();
  assert.deepEqual([p.box('kite').text, d.sent.length], ['', 1]);
});

test('words go in the box while the time is on its way, and any other tap; only the send of the same answer shuts it', async () => {
  const d = device({ story: said({ time: null }) });
  const p = d.open();
  await p.desk.load();
  for (const tap of [{ time: '09:00' }, { skip: true }, { on: false }]) {
    let done;
    d.set = () => new Promise(ok => { done = ok; });
    d.settle();
    const going = p.desk.tap(tap);
    assert.equal(p.view().held, true, 'the buttons wait');
    for (const text of ['It', 'It fell', 'It fell in the sea.']) { p.type(KITE, text); assert.deepEqual([p.box('kite').text, d.kept()[0].text], [text, text]); }
    d.story = said({ time: '09:00' });
    done({ story: d.story });
    await going;
    assert.deepEqual([p.box('kite').text, d.kept()[0].text], ['It fell in the sea.', 'It fell in the sea.']);
    d.settle();
  }
  // An older answer goes in parts; what he says into today's box meanwhile stays, and so does a refusal's.
  d.story = said({ question: CANOE });
  p.type(KITE, LONG);
  await p.desk.load(); d.settle();
  const gates = [];
  d.send = () => new Promise((ok, no) => { gates.push({ ok, no }); });
  const going = p.desk.send('kite');
  p.type(CANOE, 'It sank');
  p.type(KITE, 'lost?');
  assert.equal(p.box('kite').text, LONG, 'the box of the one that goes takes nothing');
  gates[0].ok({}); await tick();
  p.type(CANOE, 'It sank at once.');
  assert.deepEqual([p.box('canoe').text, d.kept().find(k => k.id === 'canoe').text, p.box('canoe').canSend], ['It sank at once.', 'It sank at once.', false]);
  gates[1].no(fail(undefined)); await going;
  assert.deepEqual([p.box('canoe').text, p.box('kite').text, d.kept().length], ['It sank at once.', splitParts(LONG).slice(2 - 1).join(''), 2]);
});

test('a question called tap, or null, is a question like any other', async () => {
  for (const id of ['tap', 'null']) {
    const it = { ...KITE, id };
    const d = device({ story: said({ question: it }) });
    const p = d.open();
    await p.desk.load();
    p.type(it, 'It fell.');
    let done;
    d.set = () => new Promise(ok => { done = ok; });
    const going = p.desk.tap({ time: '09:00' });
    p.type(it, 'It fell twice.');
    p.desk.sync();
    assert.deepEqual([p.box(id).text, p.box(id).sending], ['It fell twice.', false], id);
    done({ story: d.story }); await going;
    const q = d.open();
    await q.desk.load();
    q.type(it, 'It rose.');
    p.desk.sync();
    assert.equal(p.box(id).text, 'It rose.');
    p.type(it, 'It fell twice.');
    await p.send(id);
    assert.deepEqual([d.sent.map(s => s.text), d.kept()], [['It fell twice.'], []]);
  }
});

test('a page that was out of sight shows what the device has now, and a tap or a letter there costs none of it', async () => {
  const d = device();
  const [p, q] = [d.open(), d.open()];
  await p.desk.load(); await q.desk.load();
  p.type(KITE, 'It');
  q.desk.sync();
  // q goes out of sight; he goes on in p.
  p.type(KITE, 'It fell in the sea, and we swam.');
  p.type(CANOE, 'It sank.');
  // A tap that came before q read again does nothing but show the words.
  await q.desk.send('kite');
  assert.deepEqual([d.sent.length, q.box('kite').text, q.view().held], [0, 'It fell in the sea, and we swam.', true]);
  d.settle();
  p.type(KITE, 'It fell in the sea, and we swam home.');
  q.desk.discard('kite');
  assert.deepEqual([d.kept().length, q.box('kite').text], [2, 'It fell in the sea, and we swam home.']);
  d.settle();
  p.type(KITE, 'It fell in the sea, and we swam home wet.');
  q.desk.sync();
  q.type(KITE, `${q.box('kite').text}!`);
  assert.deepEqual(d.kept().map(k => k.text).sort(), ['It fell in the sea, and we swam home wet.!', 'It sank.']);
  // Words for another question that only the other page knows are never written over.
  p.type(CANOE, 'It sank at once.');
  q.type(KITE, 'Short.');
  assert.deepEqual(d.kept().map(k => k.text).sort(), ['It sank at once.', 'Short.']);
  // What the one sent is not sent again by the other.
  p.desk.sync();
  await p.send('kite');
  await q.send('kite');
  assert.deepEqual([d.sent.length, q.box('kite').text], [1, '']);
});

test('reading the storage again loses nothing typed here: not with a full disk, a damaged storage, a send on its way, or the note of a closed page', async () => {
  // The disk is full: what stands in the storage is older than what is in the box.
  const d = device();
  const p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell.');
  d.full = true;
  p.type(KITE, 'It fell in the sea.');
  p.desk.sync();
  assert.deepEqual([p.box('kite').text, p.view().unkept, d.kept()[0].text], ['It fell in the sea.', true, 'It fell.']);
  p.type(CANOE, 'It sank.');
  p.desk.sync();
  assert.deepEqual(Object.values(p.desk.get().drafts).map(x => x.text).sort(), ['It fell in the sea.', 'It sank.']);
  d.full = false;
  p.type(CANOE, 'It sank at once.');
  assert.deepEqual([p.view().unkept, d.kept().map(k => k.text).sort()], [false, ['It fell in the sea.', 'It sank at once.']]);
  // Stored again, it is the device's: what another page makes of it counts here too.
  const other = d.open();
  await other.desk.load();
  other.type(KITE, 'It fell in the lake.');
  p.desk.sync();
  assert.equal(p.box('kite').text, 'It fell in the lake.');
  other.type(KITE, 'It fell in the sea.');
  p.desk.sync();
  for (const how of ['broken', 'damaged']) {
    if (how === 'broken') d.broken = true; else d.raw('{');
    p.desk.sync();
    assert.equal(p.box('kite').text, 'It fell in the sea.', how);
    d.broken = false;
  }
  // A send on its way.
  let done;
  d.send = () => new Promise(ok => { done = ok; });
  d.settle();
  p.type(KITE, 'It fell.');
  const going = p.desk.send('kite');
  p.desk.sync();
  assert.deepEqual([p.box('kite').text, p.box('kite').sending], ['It fell.', true]);
  // Another page of the device, opened meanwhile, says what it knows, and says it still when read again.
  const q = d.open();
  await q.desk.load();
  q.desk.sync();
  assert.equal(q.box('kite').note, INTERRUPTED);
  done({}); await going;
  q.desk.sync();
  assert.equal(q.box('kite').text, '');
  // A note is about the words it was said of.
  d.send = async () => { throw fail(undefined); };
  p.type(KITE, 'Once more.');
  await p.send('kite');
  q.desk.sync();
  q.type(KITE, 'Once more, then.');
  p.desk.sync();
  assert.deepEqual([p.box('kite').text, p.box('kite').note], ['Once more, then.', null]);
  // The storage is emptied while parts are on their way: the rest still goes, from here.
  p.type(KITE, LONG);
  const gates = [];
  d.send = () => new Promise(ok => { gates.push(ok); });
  d.settle();
  const n = d.sent.length, long = p.desk.send('kite');
  d.raw('{"v":1,"drafts":[]}');
  p.desk.sync();
  assert.equal(p.box('kite').text, LONG);
  for (let i = 0; i < splitParts(LONG).length; i++) { gates[i]({}); await tick(); }
  await long;
  assert.equal(d.sent.slice(n).map(s => s.text).join(''), LONG);
  // Words this page could not store go when the pairing does, and stand against nothing after it.
  const e = device();
  const [a, b] = [e.open(), e.open()];
  await a.desk.load(); await b.desk.load();
  e.full = true;
  a.type(KITE, 'It fell.');
  a.desk.hide();
  e.full = false;
  await a.desk.load();
  b.type(KITE, 'It rose.');
  a.desk.sync();
  assert.equal(a.box('kite').text, 'It rose.');
});

test('the card reads the storage before the server each time it comes in sight, and each minute there', () => {
  const jsx = src('orbit/StoryQuestion.jsx');
  assert.match(jsx, /if \(!visible\) return undefined;\n[^\n]*\n\s*const look = \(\) => \{ desk\.sync\(\); desk\.load\(\); \};\n\s*look\(\);/);
  assert.match(jsx, /readOnly=\{box\.sending\}/);
});

test('not paired: nothing is drawn and the words wait for the pairing; taken off by the owner, they go for good', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell.');
  const get = d.get;
  for (const status of [401, 403]) {
    d.get = async () => { throw fail(status); };
    await p.desk.load();
    assert.deepEqual([p.view(), Object.keys(p.desk.get().drafts).length, d.kept().length], [null, 0, 1], String(status));
    p.type(KITE, 'x'); p.desk.sync();
    assert.deepEqual([p.view(), Object.keys(p.desk.get().drafts), d.kept()[0].text], [null, [], 'It fell.']);
    d.get = get;
    await p.desk.load();
    assert.equal(p.box('kite').text, 'It fell.');
  }
  // A read that is on its way as the pairing ends puts nothing back.
  let answer;
  d.get = () => new Promise(ok => { answer = ok; });
  const late = p.desk.load();
  p.desk.hide();
  answer({ story: said() });
  await late;
  assert.equal(p.view(), null);
  p.desk.forget();
  assert.deepEqual([p.view(), d.kept()], [null, []]);
});

test('a send still on its way as the pairing ends: what was stored does not come back', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell.');
  let done;
  d.send = () => new Promise(ok => { done = ok; });
  d.settle();
  const going = p.desk.send('kite');
  p.desk.hide();
  assert.equal(d.kept().length, 1);
  done({ id: 'm_1' });
  await going;
  assert.deepEqual([d.kept(), p.view()], [[], null]);
});

test('switched off, or a server from before this: words that have not gone stay in sight, with no Send', async () => {
  const d = device();
  let p;
  for (const off of [async () => ({ story: null }), async () => { throw fail(404); }]) {
    d.get = async () => ({ story: d.story });
    p = d.open();
    await p.desk.load();
    p.type(KITE, 'It fell.');
    d.get = off;
    await p.desk.load();
    assert.deepEqual([p.box('kite').text, p.box('kite').canSend, p.box('kite').note, p.view().time, p.view().line], ['It fell.', false, OFF_NOTE, null, null]);
    const q = d.open();
    await q.desk.load();
    assert.equal(q.view(), null);
  }
  d.get = async () => { throw fail(undefined); };
  await p.desk.load();
  assert.equal(p.box('kite').text, 'It fell.', 'no answer changes nothing');
});

test('a damaged storage is no trouble: what is whole of it is there', async () => {
  const d = device();
  const good = { id: 'kite', shown: KITE.shown, question: KITE.text, text: 'It fell.', done: 0 };
  for (const [raw, n] of [['{', 0], ['[]', 0], ['{"v":2,"drafts":[]}', 0], [JSON.stringify({ v: 1, drafts: [null, 7, { ...good, id: '../x' }, { ...good, text: 5 }, good] }), 1]]) {
    d.raw(raw);
    const p = d.open();
    await p.desk.load();
    assert.equal(Object.keys(p.desk.get().drafts).length, n, raw);
    p.type(CANOE, 'It sank.');
    assert.equal(d.kept().length, n + 1);
  }
});

test('taken off the list, the words are gone from the page at once, whoever says so first', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  p.type(KITE, 'It fell.');
  p.desk.forget();
  assert.deepEqual([p.view(), Object.keys(p.desk.get().drafts), d.kept()], [null, [], []]);
});

// ---- the buttons ----

test('with words in the box only Send and Discard are there; Discard takes them out of the storage too', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  assert.deepEqual([p.box('kite').any, p.box('kite').canSend], [false, false]);
  p.type(KITE, ' ');
  assert.deepEqual([p.box('kite').any, p.box('kite').canSend], [false, false]);
  p.type(KITE, 'It fell.');
  assert.deepEqual([p.box('kite').any, p.box('kite').words], [true, 2]);
  p.desk.discard('kite');
  assert.deepEqual([d.kept(), p.box('kite').text, p.view().held], [[], '', true]);
  p.type(KITE, 'Again.');
  p.desk.discard('kite');
  assert.equal(p.box('kite').text, 'Again.', 'not with the second tap of a double tap');
  const jsx = src('orbit/StoryQuestion.jsx');
  assert.match(jsx, /\{!box\.any && box\.today && <button [^>]*onClick=\{\(\) => desk\.tap\(\{ swap: true \}\)\}>Swap<\/button>\}/);
  assert.match(jsx, /\{!box\.any && box\.today && <button [^>]*onClick=\{\(\) => desk\.tap\(\{ skip: true \}\)\}>Not today<\/button>\}/);
  assert.doesNotMatch(jsx, /maxLength/, 'a dictation is never cut without a word');
});

test('Swap, Not today, the time, on and off: what is sent, one at a time, and a refusal is said', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load();
  const tap = async w => { d.settle(); return p.desk.tap(w); };
  await tap({ swap: true });
  const { clientId, ...rest } = d.sent[0];
  assert.match(clientId, /^p_[0-9a-z]+_[0-9a-z]{6}$/);
  assert.deepEqual(rest, { text: '', composedAt: NOW, ref: { type: 'story', id: 'kite', swap: true } });
  await tap({ skip: true }); await tap({ skip: false }); await tap({ time: '10:15' }); await tap({ on: false });
  assert.deepEqual(d.sets, [{ skip: true, day: '2026-06-01' }, { skip: false, day: '2026-06-01' }, { time: '10:15', zone: 'Europe/Oslo' }, { on: false }]);
  assert.equal(await p.desk.tap({ skip: true }), false, 'held after a tap');
  d.set = async () => { throw fail(409, { error: 'The card changed since. Look again.', story: said({ mode: 'answered', question: null, sent: { at: NOW, queued: false }, next: '2026-06-02' }) }); };
  d.story = said({ mode: 'answered', question: null, sent: { at: NOW, queued: false }, next: '2026-06-02' });
  assert.equal(await tap({ skip: true }), false);
  assert.deepEqual([p.view().note, p.view().boxes, p.view().line.line], ['Not saved. The card changed since. Look again.', [], 'Your answer went to Jarvis at 9:41 AM. The next question comes tomorrow at 9:30 AM.']);
  let done;
  d.set = () => new Promise(ok => { done = ok; });
  const one = tap({ time: '11:00' }), n = d.sets.length;
  assert.equal(await p.desk.tap({ on: false }), false);
  assert.equal(d.sets.length, n);
  done({ story: d.story }); await one;
});

test('the buttons wait a moment when what stands there changes, and not when nothing does', async () => {
  const d = device();
  const p = d.open();
  await p.desk.load(); await p.desk.load();
  assert.equal(p.view().held, false);
  d.story = said({ question: CANOE });
  await p.desk.load();
  assert.equal(p.view().held, true);
  d.settle();
  assert.deepEqual([p.view().held, HOLD_MS >= 500], [false, true]);
});

// ---- the words of the card ----

test('each state in a line of its own, and nothing at night, at the weekend or without questions', () => {
  const l = (over, mode) => storyLine(cleanStory(said({ mode, question: null, ...over })))?.line ?? null;
  const sent = { at: NOW, queued: false }, waiting = { at: NOW, queued: true };
  assert.deepEqual([l({}, 'closed'), l({}, 'none')], [null, null]);
  assert.equal(l({ sent, next: '2026-06-08' }, 'answered'), 'Your answer went to Jarvis at 9:41 AM. The next question comes on Monday at 9:30 AM.');
  assert.equal(l({ sent: waiting, online: false, next: '2026-06-02', time: null }, 'answered'), 'Your answer went to Jarvis at 9:41 AM. Jarvis is away and gets it when he is back. The next question comes tomorrow.');
  assert.equal(l({ next: '2026-06-02' }, 'skipped'), 'Not today. The next question comes tomorrow at 9:30 AM.');
  assert.equal(l({ sent }, 'filing'), 'Jarvis still has to save your answer from Monday. The next question comes after that. If this stays here, tell him in the Chat.');
  assert.equal(l({ sent: waiting, online: false }, 'filing'), 'Jarvis still has to save your answer from Monday. The next question comes after that. Jarvis is away and gets it when he is back.');
  assert.equal(l({ sent: waiting, online: false }, 'swapping'), 'Jarvis is picking another question. Jarvis is away and gets it when he is back.');
  assert.equal(l({}, 'empty'), 'There is no question yet today. Jarvis puts the next one here.');
  assert.equal(l({}, 'unread'), 'Today\'s question can\'t be read just now.');
  assert.equal(l({ why: 'skips' }, 'stopped'), 'The question of the day is paused, after 5 times "Not today" in a row.');
  assert.equal(l({ why: 'off' }, 'stopped'), 'The question of the day is off.');
  assert.deepEqual([dayWord('2026-06-02', '2026-06-01'), dayWord('2026-06-08', '2026-06-05'), timeWord('00:05'), timeWord('12:00'), timeWord('20:59')], ['tomorrow', 'on Monday', '12:05 AM', '12:00 PM', '8:59 PM']);
  assert.deepEqual([timeProblem('06:59'), timeProblem('07:00'), timeProblem('21:00'), timeProblem('')], ['Pick a time between 7 AM and 9 PM.', null, 'Pick a time between 7 AM and 9 PM.', 'Pick a time.']);
  assert.ok(goesTo(['A', 'B']).startsWith('The notification goes to A and B.') && goesTo([]).startsWith('No device gets notifications now'));
});

test('the card: the time is asked for first, the fourth Not today says what the fifth does, and a swap nobody carried out is said', () => {
  const v = over => storyView({ ...NO_STORY, can: true, said: cleanStory(said(over)) }, NOW);
  assert.deepEqual([v({ time: null }).time.first, v({}).time.first, v({}).time.line], [true, false, 'Weekdays at 9:30 AM']);
  // An answer that is never filed holds the next question back: the time, and Turn it off, are there.
  const stuck = v({ mode: 'filing', question: null, sent: { at: NOW, queued: false } });
  assert.deepEqual([stuck.time.show, stuck.time.first, stuck.time.line, stuck.held], [true, false, 'Weekdays at 9:30 AM', false]);
  for (const mode of ['answered', 'skipped', 'filing']) assert.deepEqual([v({ mode, question: null, time: null, next: '2026-06-02' }).time.first, v({ mode, question: null, time: null, next: '2026-06-02' }).time.show], [true, true], 'also once he has answered without picking one');
  assert.deepEqual([v({ skips: 3 }).pause, v({ skips: 4 }).pause], [null, 'One more "Not today" pauses the questions.']);
  assert.deepEqual([v({}).again, v({ kept: true }).again], [null, 'Jarvis has not put another question here yet, so this one is back.']);
  assert.equal(v({ mode: 'closed', question: null }), null);
  assert.equal(storyView(NO_STORY, NOW), null);
});

test('what the server says is checked field by field', () => {
  assert.ok(cleanStory(said()));
  for (const bad of [null, [], {}, said({ mode: 'x' }), said({ day: 'x' }), said({ to: null }), said({ question: null }), said({ question: { ...KITE, id: '../x' } }), said({ question: { ...KITE, shown: 1 } })]) assert.equal(cleanStory(bad), null);
  assert.deepEqual([cleanStory(said({ time: '9' })).time, cleanStory(said({ to: [1, 'x'.repeat(99)] })).to[0].length, cleanStory(said({ mode: 'closed' })).question], [null, 40, null]);
});

test('in the Chat his message says what it is, and no page reads its reference as a thing to open', () => {
  const m = ref => ({ from: 'jeff', kind: 'chat', text: 'x', seq: 1, meta: { ref } });
  assert.equal(storyMark(m({ type: 'story', id: 'kite', swap: false, part: 1, parts: 1 })), 'answered the question of the day');
  assert.equal(storyMark(m({ type: 'story', id: 'kite', swap: false, part: 2, parts: 3 })), 'answered the question of the day, part 2 of 3');
  assert.equal(storyMark(m({ type: 'story', id: 'kite', swap: true })), 'question of the day');
  assert.deepEqual([storyMark(m({ type: 'item' })), storyMark(m(null)), refOn(m({ type: 'story', id: 'kite' }))], [null, null, null]);
});

// ---- the page around it ----

test('it stands under the approval card and over the list, on every tile, and an open card holds it still', () => {
  const w = src('orbit/Waiting.jsx');
  const at = w.search(/\{!STORY_IN_CHAT && !covered && whole && <StoryQuestion now=\{now\} still=\{state\.open !== null\} \/>\}/);
  assert.ok(at > w.indexOf('<HomeCard key=') && at < w.indexOf('{loading ? <p className="o-note">'));
  const jsx = src('orbit/StoryQuestion.jsx');
  assert.match(jsx, /if \(!still \|\| drawn\.current\.mine !== state\.mine \|\| state\.can !== true\) drawn\.current = /);
  assert.match(jsx, /holdReload\('story', state\.busy !== null\)/);
  assert.doesNotMatch(jsx, /dangerouslySetInnerHTML|console\./);
  assert.deepEqual(parseRoute('#question'), { tab: STORY_IN_CHAT ? 'chat' : 'overview', item: null }, 'where the question stands');
});

test('unpaired: the explanations and the story go with the pairing, and only a device taken off the list loses his words', () => {
  const chat = src('orbit/useChat.js');
  assert.match(chat, /plainDesk\.clear\(\);\n\s*story\.hide\(\);\n\s*outBox\.forget\(\);/);
  assert.match(chat, /addEventListener\('revoked', \(\) => \{ story\.forget\(\); pasteKeep\.forget\(\); unpaired\(\); \}\);/);
  // One that takes itself off may close its stream before the event comes.
  assert.match(chat, /if \(device && id === device\.id\) \{ story\.forget\(\); pasteKeep\.forget\(\); unpaired\(\); \}/);
  assert.equal(chat.match(/story\.forget\(\)/g).length, 2);
});

test('the plain-words desk forgets all it read, and an answer on its way is not kept either', async () => {
  const t = { id: '0a1b2c3d-1111-4222-8333-000000000001', lane: 'idea', title: 'Paint', text: 'x', createdAt: '2026-05-01T08:00:00.000Z' };
  const body = { item: t.id, state: 'ok', made: t.createdAt, explained: { id: 'm_abc123def', seq: 1, at: 1, editedAt: null, text: 'It paints.', cut: false, more: false, askedAt: 1, changed: null }, asked: null, online: true, held: false };
  let wait = null;
  const sends = [];
  const desk = createPlainDesk({ api: { get: () => (wait ? new Promise(ok => { wait.push(ok); }) : Promise.resolve(body)), send: async b => { sends.push(b); } }, hash: async x => x });
  let told = 0;
  desk.subscribe(() => { told += 1; });
  await desk.load(t);
  assert.ok(desk.get(plainKey(t)));
  desk.clear();
  assert.deepEqual([desk.get(plainKey(t)), told], [null, 2]);
  wait = [];
  const late = desk.load(t);
  await tick();
  desk.clear();
  wait[0](body);
  await late;
  assert.equal(desk.get(plainKey(t)), null);
  wait = null;
  await desk.load(t);
  assert.ok(desk.get(plainKey(t)), 'paired again it reads as before');
  const ask = desk.ask(t);
  desk.clear();
  await ask;
  assert.deepEqual([desk.get(plainKey(t)), sends], [null, []]);
});
