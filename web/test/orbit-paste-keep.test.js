// What he pasted outlives the page (src/lib/orbit/paste-keep.js), here with a storage and locks that several
// invented pages share. Everything in it is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLOSED, createPasteKeep, inThread, KEEP_MS, KEEP_PREFIX, readRecord, SOON_MS } from '../src/lib/orbit/paste-keep.js';
import { pasteFile } from '../src/lib/orbit/long-paste.js';
import { createDraft, EMPTY_DRAFT } from '../src/lib/orbit/chat-draft.js';
import { createOutBox } from '../src/lib/orbit/out-box.js';
import { sendWithFiles, unsentLine } from '../src/lib/orbit/send-files.js';

const src = name => readFileSync(new URL(`../src/orbit/${name}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 11, 30, 15, 0).getTime(), MIN = 60e3;
const PASTE = 'The far bed wants less water. '.repeat(400);
const photo = { name: 'p1.jpg', blob: new Blob(['x'], { type: 'image/jpeg' }), kind: undefined };
const tick = () => new Promise(ok => setImmediate(ok));

function device() {
  const d = { map: new Map(), full: false, clock: NOW, n: 0, held: new Set() };
  d.store = {
    get length() { return d.map.size; }, key: i => [...d.map.keys()][i] ?? null,
    getItem: k => d.map.get(k) ?? null, removeItem: k => { d.map.delete(k); },
    setItem: (k, v) => { if (d.full) throw new Error('QuotaExceededError'); d.map.set(k, v); }
  };
  const locks = page => ({
    async request(name, opts, fn) {
      const run = fn ?? opts, soft = fn ? opts.ifAvailable : false;
      if (d.held.has(name)) { if (soft) return run(null); throw new Error('a page never waits for a lock here'); }
      d.held.add(name);
      page.locks.add(name);
      try { return await run({ name }); } finally { d.held.delete(name); page.locks.delete(name); }
    }
  });
  // A page: the real draft and box, wired as pasteKeep.js wires them. `end` is the phone ending it.
  d.page = async ({ withLocks = true, listed = [] } = {}) => {
    const p = { locks: new Set(), timers: new Map(), bubbles: [], others: [] };
    let t = 0;
    p.draft = createDraft();
    p.box = createOutBox({ draft: p.draft, setTimer: () => 0, clearTimer: () => {} });
    p.keep = createPasteKeep({ store: () => d.store, locks: withLocks ? locks(p) : null, now: () => d.clock, newId: () => `page${++d.n}`, setTimer: (fn, ms) => { assert.equal(ms, SOON_MS); p.timers.set(++t, fn); return t; }, clearTimer: id => p.timers.delete(id) });
    const look = () => p.keep.boxes(p.draft.get(), p.box.get().aside);
    p.draft.subscribe(look);
    p.box.subscribe(look);
    p.stops = () => { for (const [id, fn] of [...p.timers]) { p.timers.delete(id); fn(); } }; // he stops typing
    p.end = () => { for (const l of p.locks) d.held.delete(l); p.locks.clear(); };
    p.paired = () => p.keep.open({
      bring: (kept, others) => { if (!p.box.bring(kept)) return false; p.others.push(others); return true; },
      back: m => { if (inThread(m, listed)) { p.keep.done(m.clientId); return; } p.bubbles.push(m); }
    });
    await tick();
    await p.paired();
    return p;
  };
  d.records = () => [...d.map].filter(([k]) => k.startsWith(KEEP_PREFIX)).map(([, v]) => JSON.parse(v));
  return d;
}
const message = (over = {}) => ({ clientId: 'p_1_aaaaaa', at: NOW, text: 'See this', replyTo: 'm_plan', ref: null, device: 'phone', voice: null, files: [pasteFile(PASTE)], attachmentIds: [], written: null, ...over });

test('a draft without a paste is never written to the device', async () => {
  const d = device(), p = await d.page();
  p.draft.setText('Water the beds');
  p.draft.setFiles([photo]);
  p.keep.sending(message({ files: [photo] }));
  p.stops();
  assert.equal(d.map.size, 0);
});

test('the page ends with a paste in the box: opened again, all of it is back', async () => {
  const d = device(), one = await d.page();
  one.draft.set({ text: 'See ', replyTo: 'm_plan', ref: { type: 'item', id: 'a1', title: 'Beds' } });
  one.draft.setFiles([pasteFile(PASTE), photo]);
  assert.equal(d.records().length, 1, 'stored as he pastes, not later');
  one.draft.setText('See this');
  assert.equal(d.records()[0].boxes[0].text, 'See ', 'his words a moment after he stops');
  one.keep.flush();
  one.end();
  d.clock += 2 * MIN;
  const two = await d.page();
  const got = two.draft.get();
  assert.deepEqual([got.text, got.replyTo, got.ref, got.written], ['See this', 'm_plan', { type: 'item', id: 'a1', title: 'Beds' }, NOW], 'and counts as written when it was');
  assert.deepEqual([got.files.length, got.files[0].kind, await got.files[0].blob.text()], [1, 'paste', PASTE]);
  assert.deepEqual(two.others, [1], 'the photo is said to be missing');
  assert.equal(d.records().length, 1, 'one record, the new page\'s');
  // And once more.
  two.end();
  assert.equal((await d.page()).draft.get().files[0].text, PASTE);
});

test('a paste with no words of his is not old, however long it lay there', async () => {
  const d = device(), one = await d.page();
  one.draft.setFiles([pasteFile(PASTE)]);
  one.end();
  d.clock += 60 * MIN;
  assert.equal((await d.page()).draft.get().written, null);
});

test('taken out, sent and taken by the server, or discarded: the device has nothing of it any more', async () => {
  const d = device(), p = await d.page();
  p.draft.setFiles([pasteFile(PASTE)]);
  assert.equal(d.map.size, 1);
  p.draft.setFiles([]);
  assert.equal(d.map.size, 0);
  p.keep.sending(message());
  assert.equal(d.map.size, 1);
  p.keep.done('p_1_aaaaaa');
  assert.equal(d.map.size, 0);
});

test('the page ends while it goes: a bubble that did not go, under the id it had, and the server can\'t take it twice', async () => {
  const d = device(), one = await d.page();
  one.keep.sending(message({ files: [photo, pasteFile(PASTE)], voice: null }));
  one.keep.patch('p_1_aaaaaa', { attachmentIds: ['up1', null] });
  one.end();
  d.clock += 20 * MIN;
  const two = await d.page();
  assert.equal(two.bubbles.length, 1);
  const [m] = two.bubbles;
  assert.deepEqual([m.clientId, m.seq, m.at, m.text, m.replyTo, m.failed, m.error], ['p_1_aaaaaa', null, NOW, 'See this', 'm_plan', true, CLOSED]);
  assert.deepEqual(m.attachments.map(a => [a.id, a.name, a.type, a.bytes]), [['up1', 'p1.jpg', 'image/jpeg', 1], [null, 'pasted-text.txt', 'text/plain', PASTE.length]]);
  assert.match(unsentLine(m, d.clock).line, /^Written 3:00 PM, not sent: JarvisOS closed before the Mac said it has this/);
  assert.equal(unsentLine(m, d.clock).action, 'Send now');
  // Send now: the photo is up already, the paste goes up, and the message carries the first tap's time.
  const ups = [], sent = [];
  await sendWithFiles(m, { confirmed: true, upload: async b => { ups.push(await b.text()); return { id: 'up2' }; }, send: async b => { sent.push(b); return { id: 'm1' }; } });
  assert.deepEqual([ups, sent[0].clientId, sent[0].attachmentIds, sent[0].composedAt], [[PASTE], 'p_1_aaaaaa', ['up1', 'up2'], NOW]);
  // A photo the server has let go of meanwhile can't go up again: it is asked for, and nothing goes without it.
  const gone = await sendWithFiles({ ...m, attachmentIds: [null, 'up2'] }, { upload: async () => ({ id: 'x' }), send: async () => assert.fail('sent without its photo') }).catch(e => e);
  assert.deepEqual(gone.lost, [0]);
});

test('one the thread has already does not come back', async () => {
  const d = device(), one = await d.page();
  one.keep.sending(message());
  one.end();
  const stored = { seq: 9, from: 'jeff', meta: { tappedAt: NOW }, attachments: [{}] };
  assert.equal(inThread(message(), [{ ...stored, meta: { tappedAt: NOW + 1 } }, { ...stored, attachments: [] }, { ...stored, from: 'jarvis' }, { ...stored, seq: null }]), false);
  const two = await d.page({ listed: [stored] });
  assert.deepEqual([two.bubbles.length, d.map.size], [0, 0]);
});

test('two pages of one device: neither takes what the other still has', async () => {
  const d = device(), one = await d.page(), two = await d.page();
  one.draft.setFiles([pasteFile(PASTE)]);
  await two.paired();
  assert.equal(two.draft.get().files.length, 0);
  const three = await d.page();
  assert.equal(three.draft.get().files.length, 0);
  one.end();
  await two.paired();
  await three.paired();
  assert.deepEqual([two.draft.get().files.length, three.draft.get().files.length], [1, 0], 'and once it ends, one of them does');
});

test('a browser without locks still brings it back', async () => {
  const d = device(), one = await d.page({ withLocks: false });
  one.draft.setFiles([pasteFile(PASTE)]);
  await one.paired();
  assert.equal(one.box.get().aside, null, 'a page never takes its own');
  assert.equal((await d.page({ withLocks: false })).draft.get().files[0].text, PASTE);
});

test('a box in use by then: what comes back is set aside, and what has no place stays stored', async () => {
  const d = device();
  for (const words of ['one', 'two', 'three']) {
    const p = await d.page({ withLocks: false });
    p.draft.set(EMPTY_DRAFT);
    p.draft.setFiles([pasteFile(`${words} ${PASTE}`)]);
    // Kept as a record of its own, as from three pages that ended.
    const [k] = [...d.map.keys()].slice(-1), v = d.map.get(k);
    d.map.clear();
    d[words] = v;
  }
  for (const words of ['one', 'two', 'three']) d.map.set(`${KEEP_PREFIX}old-${words}`, d[words]);
  const p = await d.page();
  const first = f => f[0].text.split(' ')[0];
  assert.deepEqual([first(p.draft.get().files), first(p.box.get().aside.files)], ['one', 'two']);
  assert.equal(d.map.size, 2);
  assert.match(d.map.get(`${KEEP_PREFIX}old-three`), /three/);
  await p.paired();
  assert.deepEqual([first(p.draft.get().files), d.map.size], ['one', 2], 'none comes twice');
  // The message set aside went: there is a place for the third, the next time Chat is opened.
  p.draft.clear();
  assert.ok(p.box.putBack());
  await p.paired();
  assert.deepEqual([first(p.draft.get().files), first(p.box.get().aside.files), d.map.size], ['two', 'three', 1]);
  // Put back or set aside, it is still kept, with the time it had.
  p.end();
  const next = await d.page();
  assert.deepEqual([next.draft.get().files.length, next.box.get().aside.files.length], [1, 1]);
});

test('no room on the device: it is said, and said no more once there is', async () => {
  const d = device(), p = await d.page();
  let told = 0;
  p.keep.subscribe(() => { told += 1; });
  d.full = true;
  p.draft.setFiles([pasteFile(PASTE)]);
  assert.deepEqual([p.keep.saved(), told], [false, 1]);
  d.full = false;
  p.draft.setText('x');
  p.stops();
  assert.deepEqual([p.keep.saved(), told], [true, 2]);
  // What a page before left stays where it is while this one can't store it itself.
  p.keep.sending(message());
  p.end();
  d.full = true;
  const two = await d.page();
  assert.equal(two.bubbles.length, 1);
  assert.equal(d.records().length, 1);
  await two.paired();
  assert.deepEqual([two.bubbles.length, two.draft.get().files.length, two.box.get().aside], [1, 1, null], 'and comes once');
});

test('his words keep the time they were written, whatever else changes beside them', async () => {
  const d = device(), one = await d.page();
  one.draft.setText('yes');
  one.draft.setFiles([pasteFile(PASTE)]);
  d.clock += 30 * MIN;
  one.draft.setFiles([pasteFile(PASTE), pasteFile(`two ${PASTE}`)]);
  assert.ok(one.box.setAside('Something else'));
  one.end();
  d.clock += MIN;
  assert.deepEqual([d.records()[0].boxes[0].at, (await d.page()).draft.get().written], [NOW, NOW]);
});

test('not known to be paired, the page has nothing of it and the device keeps it; revoked, it goes for good', async () => {
  const d = device(), p = await d.page();
  p.draft.setFiles([pasteFile(PASTE)]);
  p.draft.setText('See this');
  const unpair = () => { p.keep.hide(); p.box.forget(); p.draft.clear(); };
  unpair();
  await tick();
  assert.equal(d.records()[0].boxes[0].text, 'See this', 'what he had just typed too');
  p.draft.setFiles([pasteFile('while nobody is paired')]);
  p.keep.sending(message());
  p.keep.done('p_1_aaaaaa');
  p.keep.sending(message({ clientId: 'p_2_bbbbbb' }));
  assert.deepEqual([d.records().length, d.records()[0].sends], [1, []]);
  p.keep.done('p_2_bbbbbb');
  p.draft.clear();
  await p.paired();
  assert.deepEqual([p.draft.get().text, p.draft.get().files[0].text], ['See this', PASTE]);
  p.keep.forget();
  unpair();
  assert.equal(d.map.size, 0);
  await p.paired();
  assert.equal(p.draft.get().files.length, 0);
});

test('a damaged or old record brings nothing, and is cleared away; what is good beside it comes', async () => {
  const d = device(), one = await d.page();
  one.draft.setFiles([pasteFile(PASTE)]);
  one.keep.sending(message());
  const [raw] = [...d.map.values()];
  one.end();
  assert.equal(readRecord(raw, NOW + KEEP_MS), null);
  const r = JSON.parse(raw);
  assert.equal(readRecord(JSON.stringify({ ...r, boxes: [{ at: NOW, pastes: [] }, { at: NOW, pastes: [7] }, 7] }), NOW).boxes.length, 0);
  assert.equal(readRecord(JSON.stringify({ ...r, sends: [{ ...r.sends[0], files: [{ name: 'p.jpg' }] }, { ...r.sends[0], clientId: 7 }, r.sends[0]] }), NOW).sends.length, 1);
  for (const bad of ['', 'x', '7', 'null', '{"v":2}', '{"v":1}', JSON.stringify({ ...r, v: 2 })]) {
    assert.equal(readRecord(bad, NOW), null, bad.slice(0, 20));
    d.map.clear();
    d.map.set(`${KEEP_PREFIX}old`, bad);
    d.map.set('another.key', 'x');
    const p = await d.page();
    assert.deepEqual([p.draft.get().files.length, p.bubbles.length, [...d.map.keys()]], [0, 0, ['another.key']]);
    p.end();
  }
});

// ---- where it is wired ----

test('the chat tells it of every way a message with a paste goes, ends or changes', () => {
  const chat = src('useChat.js');
  assert.match(chat, /pasteKeep\.sending\(pending\);[^\n]*\n\s*setMessages\(list => \[\.\.\.list, pending\]\)/, 'before the box lets go of it');
  assert.match(chat, /await sendWithFiles\([\s\S]{0,400}?\}\);\n[^\n]*\n\s*pasteKeep\.done\(clientId\);/, 'once the server answered');
  assert.match(chat, /const discard = useCallback\(clientId => \{ pasteKeep\.done\(clientId\);/);
  assert.match(chat, /pasteKeep\.hide\(\);[\s\S]*outBox\.forget\(\);\n\s*draft\.clear\(\);/, 'hidden before the box is emptied');
  assert.equal(chat.match(/story\.forget\(\); pasteKeep\.forget\(\); unpaired\(\);/g).length, 2);
  assert.match(src('pasteKeep.js'), /visibilityState === 'hidden'\) pasteKeep\.flush\(\)/);
});
