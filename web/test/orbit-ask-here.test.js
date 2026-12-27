// A question answered on the Board's open card and in the sheet of an item's name
// (src/lib/orbit/ask-here.js, orbit/AskHere.jsx): what shows of it and when, over the real desk
// (answers.js) and a pretend server. Every item, id and word is invented. What the desk itself holds
// and refuses is orbit-answers.test.js; the drawn page is checked by a real browser before a landing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { ANSWERED, ASKS_YOU, BOARD_ASKS, REPLIED, SHEET_ASKS, YOUR_WORD, askCard, askHere, askMarks, askShape, isMoved } from '../src/lib/orbit/ask-here.js';
import { cardsBehind } from '../src/lib/orbit/name-sheet.js';
import { KEPT_AWAY, KEPT_GONE, NO_ANSWERS, QUESTION_CHANGED, QUESTION_HOLD_MS, createAnswerDesk, questionText, questionsOf } from '../src/lib/orbit/answers.js';
import { createNames, spoken, tagOf } from '../src/lib/orbit/id-names.js';
import { waitingCards } from '../src/lib/orbit/waiting.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const NOW = new Date(2031, 4, 13, 10, 0).getTime();
const ID = n => `c0ffee0${n}-1111-4222-8333-00000000000${n}`;
const pick = (more = {}) => ({ id: ID(1), lane: 'idea', priority: 'P1', tag: 'Garden', title: 'Pick a colour for the gate', text: 'Pick a colour for the gate. The old one flakes.', ask: { kind: 'decide', what: 'Which: (a) moss or (b) slate?', why: 'The tin is bought on Friday.', where: 'here' }, ...more });
const meter = (more = {}) => ({ id: ID(2), lane: 'doing', priority: 'P2', tag: 'Garden', title: 'Read the rain gauge', text: 'x', ask: { kind: 'do', what: 'Read the gauge behind the greenhouse.', where: 'mini' }, ...more });
const print = t => createHash('sha256').update(questionText(t)).digest('hex');
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(ok => setImmediate(ok)); };
const err = (status, body = {}) => Object.assign(new Error(body.error ?? `HTTP ${status}`), { status, body });
const answerTo = (t, choice = 'a', id = 'm_other001') => ({ id, item: t.id, shown: print(t), at: NOW - 60e3, choice, text: null, state: 'delivered', device: 'A tablet', again: false });

function make(items) {
  const s = { items, answers: [], putOff: { today: '2031-05-13', days: 30, items: [] }, sent: [], puts: [], next: null, fail: null, t: NOW, timers: [] };
  s.desk = createAnswerDesk({
    api: {
      list: async () => { if (s.fail) throw s.fail; return { answers: s.answers, online: true, hidden: {}, steps: [], putOff: s.putOff }; },
      send: async body => { s.sent.push(body); if (s.next) { const e = s.next; s.next = null; throw e; } s.answers = [{ ...answerTo(s.items.find(t => t.id === body.about.item), body.about.choice ?? null, 'm_mine0001'), text: body.text || null }]; return { id: 'm_mine0001', seq: 1 }; },
      putOff: async body => { s.puts.push(body); s.putOff = { ...s.putOff, items: body.until === null ? [] : [{ item: body.item, shown: body.shown, until: body.until, back: new Date(`${body.until}T07:00:00`).getTime(), due: '', priority: 'P1' }] }; return { putOff: s.putOff }; }
    },
    clock: () => s.t, newId: () => `c_${s.sent.length}`, setTimer: (fn, ms) => s.timers.push({ fn, at: s.t + ms })
  });
  s.board = next => { s.items = next; s.desk.setQuestions(questionsOf(next)); };
  s.pass = ms => { s.t += ms; for (const x of s.timers.splice(0)) { if (x.at <= s.t) x.fn(); else s.timers.push(x); } };
  s.here = (id = ID(1)) => askHere(s.desk.state, id, s.items.find(t => t.id === id) ?? null, s.t);
  s.marks = () => [...askMarks(s.items, s.desk.state, s.t)].map(([id, m]) => `${id[7]} ${m}`).join();
  s.board(items);
  return s;
}

test('the question is the card Needs you makes of the item, word for word and with the same answer', () => {
  const items = [pick(), meter(), pick({ id: ID(3), title: '', text: 'Paint the bench. Soon.' })];
  const theirs = waitingCards({ items, today: '2031-05-13', roster: { agents: [], tagOwners: {} }, toPushEnv: null, alerts: [], acked: [], needsYou: [], now: NOW });
  for (const t of items) {
    const mine = askCard(t), card = [...theirs.due, ...theirs.decide].find(c => c.itemId === t.id);
    for (const k of ['title', 'what', 'why', 'links', 'answer', 'later', 'placeLine']) assert.deepEqual(mine[k], card[k], k);
  }
});

test('only an open item on the board that asks for an answer has one', () => {
  assert.ok(askCard(pick()) && askCard(meter()));
  const none = [null, undefined, {}, pick({ lane: 'done' }), pick({ ask: null }), pick({ ask: undefined }), pick({ ask: { kind: 'decide', what: '  ' } }),
    pick({ ask: { kind: 'word', what: 'Say that the gate may be painted.', why: 'Then it is.' } }), pick({ ask: { kind: 'odd', what: 'x' } }), pick({ id: 'an odd id' })];
  for (const [i, t] of none.entries()) assert.equal(askCard(t), null, String(i));
  // An id of the old shape, 13 digits and a short part, can be answered (its start is no name).
  assert.equal(askCard(pick({ id: '1790000000000-ab12cd34' })).answer.item, '1790000000000-ab12cd34');
});

test('nothing before the first read, nor on a device that may not answer', async () => {
  const s = make([pick()]);
  assert.deepEqual(s.here(), { mode: null }); assert.equal(s.marks(), '');
  for (const status of [401, 403, 404]) {
    s.fail = err(status); await s.desk.load();
    s.desk.setDraft(ID(1), 'moss, I think');
    assert.deepEqual(s.here(), { mode: null }, String(status)); assert.equal(s.marks(), '');
  }
  assert.deepEqual(askHere(undefined, ID(1), pick(), NOW), { mode: null });
});

test('held as it opens, one request a tap, then what was sent; the name says "answered"', async () => {
  const s = make([pick(), meter()]);
  await s.desk.load(); await settle();
  assert.equal(s.marks(), `1 ${ASKS_YOU},2 ${ASKS_YOU}`);
  s.desk.hold(ID(1)); // the card or the sheet opened
  const card = s.here().card;
  assert.equal(s.here().view.hold, true);
  await s.desk.send(card.answer, { choice: 'a' });
  assert.equal(s.sent.length, 0, 'the tap that opened it answers nothing');
  s.pass(QUESTION_HOLD_MS);
  assert.equal(s.here().view.hold, false);
  await Promise.all([s.desk.send(card.answer, { choice: 'a' }), s.desk.send(card.answer, { choice: 'b' })]); await settle();
  assert.equal(s.sent.length, 1);
  assert.deepEqual(s.sent[0].about, { item: ID(1), shown: print(pick()), choice: 'a' });
  const { mode, view } = s.here();
  assert.deepEqual([mode, view.tap], ['answered', '(a)']);
  assert.equal(s.marks(), `1 ${ANSWERED},2 ${ASKS_YOU}`);
  // Answer again opens the box on the card, and the name still says that he answered.
  s.desk.again(ID(1));
  assert.equal(s.here().mode, 'ask'); assert.equal(s.marks(), `1 ${ANSWERED},2 ${ASKS_YOU}`);
});

test('answered on another device meanwhile: shown at the next read; a tap before it is refused, named, and overwrites nothing', async () => {
  const s = make([pick()]);
  await s.desk.load(); await settle();
  s.answers = [answerTo(pick(), 'b')];
  s.next = err(409, { answered: true });
  await s.desk.send(s.here().card.answer, { choice: 'a' }); await settle();
  assert.equal(s.sent.length, 1); assert.equal(s.sent[0].about.replaces, undefined);
  const { mode, view } = s.here();
  assert.deepEqual([mode, view.tap, view.lost], ['answered', '(b)', 'Your (a) was not sent.']);
  assert.equal(s.answers[0].id, 'm_other001');
});

test('reworded while it is open: his words stay, nothing goes until he has the new ones before him', async () => {
  const s = make([pick()]);
  await s.desk.load(); await settle();
  s.desk.setDraft(ID(1), 'the darker one');
  const before = askShape(s.here());
  s.board([pick({ ask: { kind: 'decide', what: 'Which: (a) slate or (b) moss?' } })]); await settle();
  const now = s.here();
  assert.deepEqual([now.mode, now.view.reworded, now.view.draft, now.view.hold], ['ask', QUESTION_CHANGED, 'the darker one', true]);
  assert.notEqual(askShape(now), before, 'and the buttons near it take no tap');
  s.pass(60e3);
  await s.desk.send(now.card.answer, { choice: 'a' });
  assert.equal(s.sent.length, 0);
  // A new title is a new question too: its hash holds the title.
  const t = make([pick()]); await t.desk.load(); await settle();
  t.board([pick({ title: 'Pick a colour for the door' })]); await settle();
  assert.equal(t.here().view.reworded, QUESTION_CHANGED);
});

test('cleared, finished or archived while it is open: no box, and words he typed stay until he discards them', async () => {
  for (const after of [[pick({ ask: null })], [pick({ lane: 'done' })], []]) {
    const s = make([pick()]);
    await s.desk.load(); await settle();
    assert.equal(s.here().mode, 'ask');
    s.board(after); await settle();
    assert.deepEqual(s.here(), { mode: null }); assert.equal(s.marks(), '');
    s.board([pick()]); s.desk.setDraft(ID(1), 'moss, I think'); s.board(after); await settle();
    assert.deepEqual(s.here(), { mode: 'gone', text: 'moss, I think', note: KEPT_GONE });
    s.desk.discard(ID(1));
    assert.deepEqual(s.here(), { mode: null });
  }
});

test('put off: it says until when, its name does not ask, and Bring back brings the box', async () => {
  const s = make([pick()]);
  await s.desk.load(); await settle();
  assert.equal(await s.desk.notNow(s.here().card.answer, '2031-05-14'), true); await settle();
  assert.deepEqual([s.here().mode, s.here().until, s.here().busy], ['away', '2031-05-14', false]);
  assert.equal(s.marks(), ''); assert.equal(s.sent.length, 0, 'and it is no message');
  // Reworded, or its morning come: the box is back without a tap.
  assert.equal(askHere(s.desk.state, ID(1), pick(), new Date(2031, 4, 14, 7, 1).getTime()).mode, 'ask');
  await s.desk.bringBack(ID(1)); await settle();
  assert.equal(s.here().mode, 'ask'); assert.equal(s.marks(), `1 ${ASKS_YOU}`);
  // One answered on another device since says that, not that it is put off.
  await s.desk.notNow(s.here().card.answer, '2031-05-14'); await settle(); s.answers =[answerTo(pick())]; await s.desk.load(); await settle();
  assert.equal(s.here().mode, 'answered');
});

test('the shape changes with what moves the buttons, never with what he types or with the time', async () => {
  const s = make([pick()]);
  await s.desk.load(); await settle();
  const first = askShape(s.here());
  s.desk.setDraft(ID(1), 'moss'); assert.equal(askShape(s.here()), first);
  s.desk.hold(ID(1)); assert.equal(askShape(s.here()), first);
  s.pass(QUESTION_HOLD_MS); assert.equal(askShape(s.here()), first);
  s.next = err(500); await s.desk.send(s.here().card.answer, { choice: 'a' }); await settle();
  assert.notEqual(askShape(s.here()), first, 'a "Not sent" line');
  await s.desk.send(s.here().card.answer, { confirmed: true }); await settle();
  const said = askShape(s.here());
  assert.equal(s.here().mode, 'answered'); assert.notEqual(said, first);
  s.t += 3 * 86400e3; assert.equal(askShape(s.here()), said);
  s.answers = [{ ...s.answers[0], reply: { id: 'm_reply001', seq: 9, at: NOW, text: 'Moss it is.', n: 1, files: 0, cut: false, editedAt: null } }]; await s.desk.load(); await settle();
  assert.ok(s.here().view.reply); assert.notEqual(askShape(s.here()), said, 'his reply comes in under it');
  // Each of these alone moves the buttons.
  const one = { mode: 'answered', card: askCard(pick()), view: { hidden: [], tap: 'You tapped (a)' } };
  for (const other of [
    { ...one, card: { ...one.card, what: 'Longer words of the question' } }, { ...one, card: { ...one.card, why: '' } },
    { ...one, view: { ...one.view, tap: null } }, { ...one, view: { ...one.view, reworded: QUESTION_CHANGED } }, { ...one, view: { ...one.view, words: 'and his' } }
  ]) assert.notEqual(askShape(other), askShape(one));
  assert.equal(askShape({ mode: null }), askShape({ mode: null }));
  assert.notEqual(askShape({ mode: null }), askShape({ mode: 'away', card: askCard(pick()) }));
});

test('a name says "asks you" or "answered" in the lane\'s place, and its lane again when that ends or the item leaves', async () => {
  const names = createNames({ ask: async short => ({ short, state: 'none' }) });
  const A = ID(1).slice(0, 8), told = [];
  names.subscribe(() => told.push(names.get(A) && spoken(names.get(A))));
  names.setBoard([pick()]); names.watch(A, [A]);
  assert.equal(tagOf(names.get(A)), 'Idea');
  names.setMarks(new Map([[ID(1), ASKS_YOU]])); names.setMarks(new Map([[ID(1), ASKS_YOU]]));
  assert.deepEqual(told, ['Pick a colour for the gate, asks you'], 'drawn once');
  assert.equal(names.get(A).lane, 'Idea', 'the sheet still has the lane');
  names.setMarks(new Map([[ID(1), ANSWERED]])); names.setMarks(new Map());
  assert.deepEqual(told.slice(1), ['Pick a colour for the gate, answered', 'Pick a colour for the gate, Idea']);
  // Gone from the board: not "asks you" while the archive is looked at.
  names.setMarks(new Map([[ID(1), ASKS_YOU]])); names.setBoard([]);
  assert.equal(tagOf(names.get(A)), 'Idea');
});

test('a name says "your word" for an item that waits on it, and "Jarvis replied" once a reply to his answer came', async () => {
  const word = pick({ id: ID(3), ask: { kind: 'word', what: 'That the gate may be painted.', why: 'Then it is.' } });
  const s = make([pick(), word, { ...word, id: ID(4), lane: 'done' }]);
  assert.equal(s.marks(), '', 'nothing before the first read');
  await s.desk.load(); await settle();
  assert.equal(s.marks(), `1 ${ASKS_YOU},3 ${YOUR_WORD}`);
  assert.deepEqual(s.here(ID(3)), { mode: null }, 'and there is no box behind it');
  const reply = { id: 'm_reply001', seq: 9, at: NOW, text: 'Moss, and which finish?', n: 1, files: 0, cut: false, editedAt: null };
  s.answers = [answerTo(pick())]; await s.desk.load(); await settle();
  assert.equal(s.marks(), `1 ${ANSWERED},3 ${YOUR_WORD}`);
  s.answers = [{ ...answerTo(pick()), reply }]; await s.desk.load(); await settle();
  assert.equal(s.marks(), `1 ${REPLIED},3 ${YOUR_WORD}`);
  // Asked anew in other words, it asks him again, reply or not.
  s.board([pick({ ask: { kind: 'decide', what: 'Which finish: (a) matt or (b) gloss?' } }), word]); await settle();
  assert.equal(s.marks(), `1 ${ASKS_YOU},3 ${YOUR_WORD}`);
});

test('put off on another device with words typed here: they show, with the note Needs you has, until he discards them', async () => {
  const s = make([pick()]);
  await s.desk.load(); await settle();
  s.desk.setDraft(ID(1), '  '); s.putOff = { ...s.putOff, items: [{ item: ID(1), shown: print(pick()), until: '2031-05-14', back: new Date(2031, 4, 14, 7).getTime(), due: '', priority: 'P1' }] };
  await s.desk.load(); await settle();
  assert.deepEqual([s.here().mode, s.here().kept], ['away', null]);
  const bare = askShape(s.here());
  s.desk.setDraft(ID(1), 'moss, I think');
  assert.deepEqual([s.here().mode, s.here().kept], ['away', { text: 'moss, I think', note: KEPT_AWAY }]);
  assert.notEqual(askShape(s.here()), bare, 'and they move Bring back');
  s.desk.discard(ID(1));
  assert.equal(s.here().kept, null);
});

test('new words count as read by his own tap alone: any other draw of the card leaves the buttons off', async () => {
  const s = make([pick()]);
  await s.desk.load(); await settle();
  s.board([pick({ ask: { kind: 'decide', what: 'Which: (a) slate or (b) moss?' } })]); await settle(); s.pass(60e3);
  // The item changes its lane: the card is drawn anew there, and asks the desk for nothing.
  s.board([{ ...s.items[0], lane: 'doing' }]); await settle(); s.pass(60e3);
  assert.equal(s.here().view.reworded, QUESTION_CHANGED);
  s.desk.hold(ID(1)); // his tap on its head
  assert.deepEqual([s.here().view.reworded, s.here().view.hold], [null, true]);
  s.pass(QUESTION_HOLD_MS); assert.equal(s.here().view.hold, false);
});

test('the sheet says that an approval card waits behind it, and where it is', () => {
  const w = (chat, more = {}) => ({ since: NOW, chat, ...more });
  const none = { text: null, to: 'overview' };
  assert.deepEqual(cardsBehind({ waits: [], inChat: null }), none);
  assert.deepEqual(cardsBehind({ waits: [w(true)], inChat: null }), { text: 'An approval card is waiting.', to: 'chat' });
  assert.deepEqual(cardsBehind({ waits: [w(false)], inChat: null }), { text: 'An approval card is waiting.', to: 'overview' });
  assert.deepEqual(cardsBehind({ waits: [w(true), w(false)], inChat: null }), { text: '2 approval cards are waiting.', to: 'chat' });
  // In Chat its own cards count, not the list that is up to 30 s old: one that just came, and one just answered.
  assert.deepEqual(cardsBehind({ waits: [], inChat: 1 }), { text: 'An approval card is waiting.', to: 'chat' });
  assert.deepEqual(cardsBehind({ waits: [w(true)], inChat: 0 }), none);
  assert.deepEqual(cardsBehind({ waits: [w(true, { answer: { state: 'sent' } })], inChat: null }), none, 'his answer is on its way');
  const sheet = src('orbit/IdName.jsx');
  assert.match(sheet, /\{approvals !== null && <div className="o-idsheet-ok"><ApprovalLine text=\{approvals\} onShow=\{once\(\(\) => \{ shut\(\); onApprovals\(\); \}\)\} \/><\/div>\}\n {6}<\/Question><\/div>\n {4}<\/dialog>/);
  assert.match(sheet, /if \(\/\^open-\/\.test\(String\(e\.data\?\.type\)\)\) closeName\(\);/);
  const app = src('orbit/OrbitApp.jsx');
  // One that waits for his Face ID too, for as long as Chat draws it (machine-ask.js, askCard).
  assert.match(app, /const inChat = isChat && chat\.stream === 'open' \? [^\n]*permissionView\(p, now\)\?\.view === 'open'\)\.length \+ \(faceIdCard \? 1 : 0\) : null;/);
  assert.match(app, /faceAsk\.current = noteAsk\(faceAsk\.current, chat\.status\?\.machineAsk \?\? null, now\);\n {2}const faceIdCard = faceAsk\.current !== null && tried\('ask', \(\) => askCard\(faceAsk\.current\.ask, \{ elapsed: now - faceAsk\.current\.at \}\) !== null, true\);/);
});

test('the marks take nothing that he types into, and a done or odd entry is no trouble', () => {
  const state = { ...NO_ANSWERS, can: true };
  const { can, answers, prints, away } = state;
  assert.deepEqual([...askMarks([null, {}, pick({ lane: 'done' }), pick()], { can, answers, prints, away }, NOW)], [[ID(1), ASKS_YOU]]);
  assert.match(src('orbit/idNames.js'), /\[todos, can, answers, prints, away\]\);/);
});

test('one desk for the page: this draws Needs you\'s own box and sends nothing itself', () => {
  assert.equal(BOARD_ASKS && SHEET_ASKS, true);
  const jsx = src('orbit/AskHere.jsx');
  for (const f of ['orbit/AskHere.jsx', 'lib/orbit/ask-here.js']) assert.doesNotMatch(src(f).replace(/^\s*\/\/.*$/gm, ''), /fetch\(|createAnswerDesk|useAnswers|dangerouslySetInnerHTML|localStorage|sessionStorage|(?<!answers)\.(send|notNow)\(/, f);
  assert.match(jsx, /<div ref=\{place\.row\} className="o-here-box"><AnswerBox card=\{card\} answers=\{box\} now=\{now\} onShowWords=\{showWords\} \/><\/div>/);
  // The hold as it comes up; a reworded question keeps its own.
  assert.match(jsx, /useLayoutEffect\(\(\) => \{\n {4}if \(asking && !was\.current && !reworded\) hold\(id\);\n {4}was\.current = asking;/);
  assert.match(jsx, /useHeld\(`\$\{askShape\(here\)\} \$\{named\}`, SETTLE_MS, \{ first: here\.mode !== null \}\)/);
  // The place: over every button, off and with no taps near it while held, and asked at the tap itself.
  assert.match(jsx, /const BUTTONS = el => el\.querySelectorAll\('button, textarea'\);/);
  assert.match(jsx, /const place = usePlace\(QUESTION_HOLD_MS, BUTTONS\);/);
  assert.match(jsx, /const moved = fresh \|\| place\.held;/);
  assert.match(jsx, /state: place\.held \? \{ \.\.\.answers\.state, held: \{ \.\.\.answers\.state\.held, \[id\]: true \} \} : answers\.state,/);
  assert.match(jsx, /send: async \(card, how\) => \{\n\s*if \(!place\.free\(\)\) return undefined;\n\s*const went = await answers\.send\(card, how\);[^\n]*\n\s*if \(went\) proven\('there'\);\n\s*return went;\n\s*\},\n\s*notNow: async \(card, until\) => \(place\.free\(\) \? answers\.notNow\(card, until\) : false\)/);
  assert.match(jsx, /\{here\.mode === 'away' && here\.kept && \([\s\S]*?\{here\.kept\.note\}[\s\S]*?\{here\.kept\.text\}[\s\S]*?answers\.discard\(id\)/);
  // New words are read when his tap opens the card or the sheet, and by no draw of its own.
  assert.match(src('orbit/IdName.jsx'), /useLayoutEffect\(\(\) => \{ holdAnswer\?\.\(view\.id\); \}, \[holdAnswer, view\.id\]\);/);
  assert.match(src('orbit/Board.jsx'), /onToggle=\{\(\) => \{ if \(openId !== String\(t\.id\)\) answers\?\.hold\(t\.id\); setOpenId\(/);
  assert.match(src('orbit/Board.jsx'), /useLayoutEffect\(\(\) => \{ if \(focus && !archived\) holdAnswer\?\.\(focus\); \}, \[focus, archived, holdAnswer\]\);/);
  const app = src('orbit/OrbitApp.jsx');
  assert.equal(app.match(/useAnswers\(\{/g).length, 1);
  assert.match(app, /const onItem = answersEnding\(answers, dueReminders\(reminders\.state, now\), reminders\);\n {2}useMarksOf\(board, answers\);/);
  assert.match(app, /<NameSheet board=\{board\} answers=\{onItem\} now=\{now\} approvals=\{behind\.text\} onApprovals=\{toCard\} /);
  assert.match(app, /<BoardTab [^\n]*\n[^\n]* answers=\{onItem\} now=\{now\} \/>/);
  // Only an open card, under its words; an archived one has none. In the sheet, the board's own copy alone.
  const board = src('orbit/Board.jsx');
  assert.equal(board.match(/<AskHere /g).length, 1);
  assert.match(board, /\{open && \(\n {8}<div className="o-card-body" id=\{bodyId\}>\n {10}<ItemWords [^\n]*\n[^\n]*\n {10}\{BOARD_ASKS && answers && <AskHere id=\{item\.id\} item=\{item\} answers=\{answers\} now=\{now\} \/>\}/);
  assert.match(src('orbit/IdName.jsx'), /\{SHEET_ASKS && answers && <AskHere id=\{view\.id\} item=\{here\} answers=\{answers\} now=\{now\} flat \/>\}\n {8}<div className="o-idsheet-foot">/);
});

test('its colours are the page\'s and the chat\'s own tokens, and the pause covers whatever takes a tap', () => {
  const css = src('orbit/ask-here.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  assert.match(css, /:is\(\.o-card-body, \.o-idsheet-in\):has\(\.o-here-moved\) :is\(button, a, input, textarea, select, label, \[role="button"\]\):not\(\.o-idsheet-close\) \{ pointer-events: none; \}/);
  assert.match(src('orbit/idNames.js'), /const MARKS = \[[^\n]*'\.o-card-body > \.o-here, \.o-card-body > \.o-here \*', '\.o-card-owner/);
  assert.equal(isMoved({ querySelector: sel => (sel === '.o-here-moved' ? {} : null) }), true);
  assert.equal(isMoved({ querySelector: () => null }), false);
  assert.match(src('orbit/IdName.jsx'), /e\.target === e\.currentTarget && !isMoved\(e\.currentTarget\)/);
});
