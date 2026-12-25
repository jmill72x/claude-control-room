// In plain words on a board item: the fold, what the server says, the words and the desk
// (src/lib/orbit/plain-words.js; board 76738d41). Every item and reply is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { asks, cleanPlain, createPlainDesk, dateOf, EARLY_MS, foldText, LONG_TEXT, moreMark, REDO, opening, plainKey, plainView, splitNotes, timeOf, TOO_LATE } from '../src/lib/orbit/plain-words.js';

const A = '0a1b2c3d-1111-4222-8333-000000000001', B = '0a1b2c3d-1111-4222-8333-000000000002';
const MADE = '2026-05-01T08:00:00.000Z';
const shed = (extra = {}) => ({ id: A, lane: 'idea', title: 'Paint the shed', text: 'Two coats.', createdAt: MADE, ...extra });
const NOW = new Date(2026, 4, 5, 21, 20).getTime(), MIN = 60e3;
const answer = (extra = {}) => ({ item: A, state: 'ok', made: MADE, explained: null, asked: null, online: true, held: false, ...extra });
const words = (extra = {}) => ({ id: 'm_abc123def', seq: 9, at: NOW - 4 * MIN, editedAt: null, text: 'It paints your shed.', cut: false, more: false, askedAt: NOW - 6 * MIN, changed: null, ...extra });
const asked = (extra = {}) => ({ at: NOW - 6 * MIN, queued: false, again: false, reply: null, ...extra });
const viewOf = (raw, t = shed(), entry = {}) => plainView({ said: cleanPlain(answer(raw), t), busy: false, note: null, ...entry }, t, NOW);

test('a text whose notes are set apart folds them, with no tap and no request', () => {
  const text = 'One line says what waits. Nothing for you to do. Working notes: One line at the top; sha 0a1b.\n\nMore: x.';
  assert.deepEqual(foldText(text, false), { first: 'One line says what waits. Nothing for you to do.', notes: 'One line at the top; sha 0a1b.\n\nMore: x.', whole: false });
  assert.deepEqual(foldText(text, true), foldText(text, false), 'an explanation changes nothing of that');
  assert.equal(opening(text), 'One line says what waits. Nothing for you to do.');
  for (const [t, first] of [['Working notes: x', ''], ['Line\nWorking notes: x', 'Line'], ['Did it (whole).  Working notes:\nx', 'Did it (whole).'], ['See Working notes: y. Done. Working notes: x', 'See Working notes: y. Done.']]) assert.deepEqual(splitNotes(t), { first, notes: 'x' }, t);
  for (const t of ['', null, 'Plain.', 'Look at the Working notes: they are long.', 'Done. working notes: x', 'Done. Working notes:', 'Done. Working notes:  \n', 'Done.Working notes: x', 'Done. Working notes x']) assert.equal(splitNotes(t), null, String(t));
  assert.equal(opening('Working notes: x'), 'Working notes: x');
  assert.equal(opening(null), '');
  // A closed card says that notes follow only where it leaves them out.
  assert.equal(moreMark(shed(), text), '+ notes');
  assert.equal(moreMark(shed({ lane: 'done', ask: { what: 'Which colour?' } }), text), '+ notes');
  assert.equal(moreMark(shed({ ask: { what: 'Which colour?' } }), text), null, 'one that asks him shows its text from the start');
  for (const t of ['Working notes: x', 'Plain.', '', null]) assert.equal(moreMark(shed(), t), null, String(t));
  const at = performance.now();
  splitNotes('see Working notes:'.repeat(5000)); splitNotes(`${' '.repeat(60000)}Working notes: x`);
  assert.ok(performance.now() - at < 2000);
});

test('a long text folds whole only under an explanation that fits it', () => {
  const long = 'a'.repeat(LONG_TEXT + 1);
  assert.deepEqual(foldText(long, true), { first: '', notes: long, whole: true });
  assert.deepEqual(foldText(long, false), { first: long, notes: null, whole: false });
  assert.deepEqual(foldText('a'.repeat(LONG_TEXT), true), { first: 'a'.repeat(LONG_TEXT), notes: null, whole: false });
  // An open item that asks him something folds nothing, whoever wrote what in it.
  for (const text of [long, 'Done. Working notes: x']) assert.deepEqual(foldText(text, true, true), { first: text, notes: null, whole: false });
  const q = { ask: { kind: 'decide', what: 'Which one?' } };
  assert.deepEqual([asks(shed(q)), asks(shed({ ask: { kind: 'word', what: 'Say it' } })), asks(shed({ ...q, lane: 'done' })), asks(shed()), asks(shed({ ask: { kind: 'do', what: ' ' } }))], [true, true, false, false, false]);
});

test('what the server says is taken for this very item alone, field by field', () => {
  const ok = answer({ explained: words(), asked: asked() });
  const got = cleanPlain(ok, shed());
  assert.deepEqual(got, { explained: { id: 'm_abc123def', seq: 9, at: NOW - 4 * MIN, text: 'It paints your shed.', rest: false, editedAt: null, changed: null }, asked: { at: NOW - 6 * MIN, queued: false, again: false, reply: null }, online: true, held: false });
  for (const raw of [null, 'x', [], {}, { ...ok, item: B }, { ...ok, state: 'x' }, { ...ok, state: 'unread' }]) assert.equal(cleanPlain(raw, shed()), null, JSON.stringify(raw));
  // Made at another time, or gone: nothing of it, though the item can be asked about.
  for (const [raw, t] of [[{ ...ok, made: null }, shed()], [ok, shed({ createdAt: '2026-05-09T08:00:00.000Z' })], [ok, shed({ createdAt: null })], [ok, shed({ createdAt: undefined })], [{ ...ok, state: 'gone' }, shed()]]) assert.deepEqual([cleanPlain(raw, t).explained, cleanPlain(raw, t).asked], [null, null]);
  assert.equal(cleanPlain({ ...ok, made: null }, shed({ createdAt: undefined })).explained.seq, 9, 'an item from before the board kept that time');
  for (const e of [{ id: 'x' }, { id: 'm_abc123def"' }, { seq: 0 }, { seq: '9' }, { at: null }, { text: ' ' }, { text: 7 }]) assert.equal(cleanPlain(answer({ explained: words(e) }), shed()).explained, null, JSON.stringify(e));
  assert.equal(cleanPlain(answer({ explained: words({ changed: 'toString' }) }), shed()).explained.changed, null);
  assert.equal(cleanPlain(answer({ asked: asked({ at: 'x' }) }), shed()).asked, null);
  assert.equal(cleanPlain(answer({ asked: asked({ reply: { id: 'javascript:x', seq: 1, at: 1 } }) }), shed()).asked.reply, null);
});

test('the card: the button, what was asked and when, the explanation with its date, and what is out of date', () => {
  assert.equal(plainView(null, shed(), NOW), null, 'nothing known: no button');
  assert.equal(plainView({ said: cleanPlain(answer(), shed()) }, shed({ id: 'x' }), NOW), null);
  assert.deepEqual([viewOf({}).button, viewOf({}).line, viewOf({}).words], ['In plain words', null, null]);
  const w = viewOf({ asked: asked() });
  assert.deepEqual([w.button, w.line], [null, 'Asked 9:14 PM. Jarvis\'s answer will show here.'], 'no second request while one is open');
  assert.equal(viewOf({ asked: asked(), held: true }).line, 'Asked 9:14 PM. Jarvis\'s answer will show here. An approval card is waiting on you, and he may not answer before you do.');
  assert.equal(viewOf({ asked: asked({ queued: true }), online: false, held: true }).line, 'Asked 9:14 PM. Jarvis\'s answer will show here. He is offline now, and gets it when he is back.');
  assert.deepEqual([viewOf({ asked: asked({ again: true, at: NOW - 40 * MIN }) }).line, viewOf({ asked: asked({ again: true }) }).button], ['Asked 8:40 PM, and no answer for this item has come yet.', 'Ask again']);
  const other = viewOf({ asked: asked({ again: true, reply: { id: 'm_other1234', seq: 12, at: NOW - 4 * MIN } }) });
  assert.deepEqual([other.line, other.link, other.button, other.words], ['Asked 9:14 PM. Jarvis replied 9:16 PM, but not with an explanation.', { href: '#chat/12/m_other1234', text: 'Read it in Chat' }, 'Ask again', null]);
  const e = viewOf({ explained: words() });
  assert.deepEqual([e.words, e.when, e.stale, e.chat, e.line, e.button, e.fits], ['It paints your shed.', 'Jarvis, Tue, May 5, 9:16 PM', null, { href: '#chat/9/m_abc123def', text: 'Open it in Chat' }, null, null, true]);
  assert.deepEqual([e.redo, viewOf({}).redo, viewOf({ asked: asked() }).redo, viewOf({ explained: words(), asked: asked() }).redo, viewOf({ explained: words({ changed: 'words' }) }).redo], ['Not right? Ask again', null, null, null, null]);
  assert.equal(viewOf({ explained: words({ more: true }) }).chat.text, 'Read the rest in Chat');
  assert.equal(viewOf({ explained: words({ editedAt: NOW - MIN }) }).when, 'Jarvis, Tue, May 5, 9:16 PM, edited 9:19 PM');
  for (const [changed, say] of [['words', 'changed'], ['finished', 'was finished'], ['reopened', 'was opened again']]) {
    const v = viewOf({ explained: words({ changed }) });
    assert.deepEqual([v.stale, v.button, v.fits], [`This item ${say} after you asked, so this may be out of date.`, 'Ask again', false]);
  }
  const both = viewOf({ explained: words({ changed: 'words' }), asked: asked({ at: NOW }) });
  assert.deepEqual([both.line, both.button], ['Asked again 9:20 PM. Jarvis\'s answer will show here.', null]);
  assert.deepEqual([timeOf(NOW, NOW), timeOf(NOW - 86400e3, NOW), dateOf(NOW - 365 * 86400e3, NOW)], ['9:20 PM', 'Mon, May 4, 9:20 PM', 'Mon, May 5, 2025, 9:20 PM']);
});

// ---- the desk ----

const fail = (status, body = null) => Object.assign(new Error('x'), { status, body });
function make({ get = async () => answer(), send = async () => ({ id: 'm_1' }), online = true } = {}) {
  const calls = { get: [], send: [] };
  const s = { now: NOW, get, send };
  const desk = createPlainDesk({ api: { get: (...a) => { calls.get.push(a); return s.get(...a); }, send: b => { calls.send.push(b); return s.send(b); } }, hash: async t => `hash of ${t}`, now: () => s.now, online: () => online });
  return { s, desk, calls, view: (t = shed()) => plainView(desk.get(plainKey(t)), t, s.now) };
}

test('the tap sends an id and a hash, never a word of the item, and only once', async () => {
  let done;
  const { s, desk, calls, view } = make();
  await desk.ask(shed());
  assert.equal(calls.send.length, 0, 'not before the server is known to take it');
  await desk.load(shed());
  s.send = () => new Promise(ok => { done = ok; });
  const first = desk.ask(shed());
  await desk.ask(shed()); await desk.ask(shed());
  assert.equal(view().busy, true);
  s.get = async () => answer({ asked: asked({ at: s.now, queued: true }) });
  done({ id: 'm_1' });
  await first;
  assert.equal(calls.send.length, 1);
  const { clientId, ref, ...rest } = calls.send[0];
  assert.match(clientId, /^p_[0-9a-z]+_[0-9a-z]{6}$/);
  assert.deepEqual([Object.keys(ref), ref.type, ref.id, rest], [['type', 'id', 'shown'], 'item', A, { text: '', composedAt: NOW, plain: true }]);
  assert.deepEqual([view().line, view().busy, view().button], ['Asked 9:20 PM. Jarvis\'s answer will show here.', false, null]);
});

test('asked from another device, or explained already: the card shows how it stands, and no error', async () => {
  const { s, desk, view } = make();
  await desk.load(shed());
  s.get = async () => { throw fail(500); };
  s.send = async () => { throw fail(409, { error: 'You asked already', asked: true, plain: answer({ asked: asked() }) }); };
  await desk.ask(shed());
  assert.deepEqual([view().line, view().note], ['Asked 9:14 PM. Jarvis\'s answer will show here.', null]);
  const b = make(); await b.desk.load(shed());
  b.s.get = b.s.send = async () => { throw fail(409, { error: 'x', explained: true, plain: answer({ explained: words() }) }); };
  await b.desk.ask(shed());
  assert.deepEqual([b.view().words, b.view().note], ['It paints your shed.', null]);
});

test('a send that did not go says why, and one whose answer was lost shows as asked once it is read', async () => {
  const cases = [[fail(429, { error: '3 items wait for Jarvis\'s words already. Ask again when one has come.', plain: answer() }), '3 items wait for Jarvis\'s words already. Ask again when one has come.'],
    [fail(409, { error: 'That item is not on the board any more, so this was not sent.', refGone: true }), 'That item is not on the board any more, so this was not sent.'],
    [fail(409, { error: 'x', stale: true }), TOO_LATE], [fail(503, { error: 'The board could not be read just now.' }), 'The board could not be read just now.'],
    [fail(400, { error: 'plain is odd' }), 'Not sent: plain is odd. Tap again.'], [fail(502), 'Not sent: HTTP 502. Tap again.'], [new TypeError('Load failed'), 'Not sent: can\'t reach JarvisOS. Tap again.']];
  for (const [err, note] of cases) {
    const { s, desk, view } = make();
    await desk.load(shed());
    s.send = async () => { throw err; };
    await desk.ask(shed());
    assert.deepEqual([view().note, view().button, view().busy], [note, 'In plain words', false]);
  }
  const off = make({ online: false }); await off.desk.load(shed()); off.s.send = async () => { throw new TypeError('x'); };
  await off.desk.ask(shed());
  assert.equal(off.view().note, 'Not sent: you\'re offline. Tap again.');
  const { s, desk, view } = make();
  await desk.load(shed());
  s.send = async () => { s.get = async () => answer({ asked: asked() }); throw new TypeError('x'); };
  await desk.ask(shed());
  assert.deepEqual([view().note, view().line], [null, 'Asked 9:14 PM. Jarvis\'s answer will show here.']);
});

test('Not right? Ask again names the words in sight; they stay, and a second tap sends nothing', async () => {
  const { s, desk, calls, view } = make({ get: async () => answer({ explained: words() }) });
  await desk.load(shed());
  assert.deepEqual([view().redo, view().button], [REDO, null]);
  let done;
  s.send = () => new Promise(ok => { done = ok; });
  const first = desk.ask(shed()); await desk.ask(shed());
  assert.deepEqual([view().busy, view().words], [true, 'It paints your shed.']);
  s.get = async () => { throw new TypeError('x'); };
  await new Promise(r => setImmediate(r));
  done({ id: 'm_2' }); await first;
  assert.deepEqual(calls.send.map(b => [b.text, b.plain]), [['', { again: 'm_abc123def' }]]);
  assert.deepEqual([view().words, view().line, view().redo, view().button, view().fits], ['It paints your shed.', 'Asked again 9:20 PM. Jarvis\'s answer will show here.', null, null, true]);
});

test('a changed item never keeps words that look current, though no read has worked since', async () => {
  const { s, desk, view } = make({ get: async () => answer({ explained: words() }) });
  await desk.load(shed());
  for (const broken of [async () => { throw fail(500); }, async () => { throw new TypeError('x'); }, async () => answer({ state: 'unread' })]) {
    s.get = broken;
    for (const [now, say] of [[shed({ text: 'Three coats.' }), 'changed'], [shed({ title: 'x' }), 'changed'], [shed({ ask: { kind: 'do', what: 'x' } }), 'changed'], [shed({ lane: 'done' }), 'was finished']]) {
      await desk.load(now);
      const v = view(now);
      assert.deepEqual([v.words, v.stale, v.fits, v.button, v.redo], ['It paints your shed.', `This item ${say} after you asked, so this may be out of date.`, false, 'Ask again', null]);
    }
  }
  assert.equal(view().stale, null, 'the copy that was read');
  assert.equal(view(shed({ priority: 'P0', due: '2026-06-01', lane: 'doing' })).stale, null);
  // A tap that is sent does not make the old words current either.
  s.send = async () => ({ id: 'm_2' });
  await desk.ask(shed({ text: 'Three coats.' }));
  assert.ok(view(shed({ text: 'Three coats.' })).stale);
  // A refusal says how the copy that was sent stands: another device asked about it since.
  s.send = async () => { throw fail(409, { error: 'x', explained: true, plain: answer({ explained: words() }) }); };
  await desk.load(shed()); s.get = async () => { throw fail(500); };
  desk.ask(shed({ text: 'Three coats.' })); await new Promise(r => setTimeout(r, 5));
  assert.equal(view(shed({ text: 'Three coats.' })).stale, null);
  // Finished when read, open now.
  s.get = async () => answer({ explained: words() });
  await desk.load(shed({ lane: 'done' }));
  assert.match(view().stale, /was opened again/);
  await desk.load(shed());
  assert.equal(view().stale, null, 'read again');
});

test('answers out of order: an older read never takes back a newer one, or a tap', async () => {
  const { s, desk, view } = make();
  await desk.load(shed());
  let slow;
  s.get = () => new Promise(ok => { slow = ok; });
  const old = desk.load(shed());
  await new Promise(r => setImmediate(r));
  s.get = async () => answer({ asked: asked() });
  const landed = s.get; s.get = async () => { throw new TypeError('x'); };
  await desk.ask(shed());
  slow(answer()); await old;
  assert.equal(view().button, null, 'the tap stands, though the read after it failed');
  s.get = landed; await desk.load(shed());
  s.get = async () => { throw new TypeError('x'); };
  await desk.load(shed());
  assert.equal(view().button, null, 'a read that failed changes nothing');
  s.get = async () => answer({ state: 'unread' });
  await desk.load(shed());
  assert.equal(view().button, null);
  for (const status of [401, 403, 404]) {
    s.get = async () => answer({ explained: words() }); await desk.load(shed());
    assert.equal(view().words, 'It paints your shed.');
    s.get = async () => { throw fail(status); }; await desk.load(shed());
    assert.equal(view(), null, 'not paired, or an older server: nothing of it stays');
  }
});

test('each item and each item under one id has its own, and one no server knows is never asked about', async () => {
  const later = shed({ createdAt: '2026-05-09T08:00:00.000Z' });
  const { s, desk, calls, view } = make();
  s.get = async () => answer({ explained: words() });
  await desk.load(shed());
  assert.equal(view(later), null);
  await desk.load(later);
  assert.deepEqual([view().words, view(later).words, view(later).button], ['It paints your shed.', null, 'In plain words']);
  assert.equal(plainKey(shed({ id: 'approve' })), null);
  await desk.load(shed({ id: 'approve' })); await desk.ask(shed({ id: 'approve' }));
  assert.deepEqual([desk.get(null), calls.get.length, calls.get[0]], [null, 2, [A, `hash of ${JSON.stringify(['about-1', A, 'Paint the shed', 'Two coats.', '', '', ''])}`]]);
});

test('from when an explanation that fits is known, for the fold; an edit keeps it, a change ends it', async () => {
  const { s, desk } = make();
  const since = async (raw, at) => { s.now = at; s.get = async () => answer(raw); await desk.load(shed()); return desk.get(plainKey(shed())).since; };
  assert.equal(await since({}, 1), null);
  assert.equal(await since({ explained: words() }, 2), 2);
  assert.equal(await since({ explained: words({ text: 'New.' }) }, 3), 2);
  assert.equal(await since({ explained: words({ changed: 'words' }) }, 4), null);
  assert.equal(await since({ explained: words() }, 5), 5);
  assert.ok(EARLY_MS <= 1000);
});

test('the board: both kinds of card draw it, the words go through the chat\'s Markdown, and the item\'s stay text', async () => {
  const read = f => readFile(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  const board = await read('Board.jsx'), part = await read('PlainWords.jsx');
  assert.equal(board.match(/<ItemWords item=\{item\} detail=\{detail\} now=\{now\}( added=\{added\})? \/>/g).length, 2);
  assert.ok(!/<p className="o-card-detail">/.test(board));
  assert.ok(board.includes('<Named text={asks(item) ? detail : opening(detail)} flat files={!asks(item)} /></span>'), 'a closed card that asks shows the start of its whole text');
  assert.ok(board.includes('{!open && moreMark(item, detail) && <span className="o-mono o-card-notes">{moreMark(item, detail)}</span>}'));
  assert.match(part, /<Markdown text=\{view\.words\} className="o-md" names=\{files \? true : 'items'\} \/>/);
  assert.ok(!/dangerouslySetInnerHTML|innerHTML/.test(part));
  assert.match(part, /<p className="o-card-detail"><WithNew text=\{first\} at=\{at\.first\} files=\{files\} \/><\/p>/);
  assert.match(part, /hidden=\{!open\}><WithNew text=\{notes\} at=\{at\.notes\} files=\{files\} \/><\/p>/);
  assert.match(part, /const WithNew = [^\n]*<Named text=\{text\} files=\{files\} \/>[^\n]*<mark className="o-moved-new"><Named text=\{text\.slice\(at\)\} files=\{files\} \/><\/mark>/);
  assert.match(part, /foldText\(detail, view\?\.fits === true, asks\(item\)\)/);
  assert.match(part, /\{whole \? FULL_LABEL : NOTES_LABEL\}/);
});
